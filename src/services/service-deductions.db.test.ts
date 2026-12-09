import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Sql } from '../db/client.js';
import { getInvoice, issue, runMonthly } from './invoices.js';
import { saveService, serviceInput } from './masterdata.js';
import { DEMO } from './seed.js';
import { addDeduction, deleteDeduction, listDeductions } from './service-deductions.js';
import { dbAvailable, freshDatabase } from './testing.js';

const available = await dbAvailable();

describe.skipIf(!available)('Monatsabzüge an Leistungen', () => {
  let sql: Sql;
  let svcId: string;
  beforeAll(async () => {
    sql = await freshDatabase();
    svcId = randomUUID();
    await saveService(
      sql,
      svcId,
      DEMO.siteOffice,
      serviceInput.parse({
        kind: 'monthly_flat',
        description: 'Unterhaltsreinigung Abzugstest',
        unit_code: 'LS',
        quantity: '1',
        unit_price: '1000,00',
        vat_rate_bp: '1900',
        valid_from: '2026-01-01',
        valid_to: '',
        note: '',
        billing_cycle: 'monatlich',
        version: '',
      }),
      't',
    );
  });
  afterAll(async () => {
    await sql?.end();
  });
  const invOf = async (month: string) => {
    const [r] = await sql<{ invoice_id: string }[]>`
      select invoice_id from app.monthly_run_services where service_id = ${svcId} and month = ${month}`;
    return r!.invoice_id;
  };
  const add = (month: string, amount: bigint, reason: string, mode?: 'naechste' | 'korrektur') =>
    addDeduction(
      sql,
      { id: randomUUID(), siteId: DEMO.siteOffice, serviceId: svcId, month, amountCents: amount, reason, mode },
      't',
    );

  it('offener Abzug kommt im Monatslauf als Minus-Position auf die Rechnung', async () => {
    const r = await add('2026-03', 5000n, 'Reinigung am 12.03. nicht ausgeführt');
    expect(r.state).toBe('offen');
    await runMonthly(sql, '2026-03', 't', { siteIds: [DEMO.siteOffice] });
    const inv = (await getInvoice(sql, await invOf('2026-03')))!;
    const ded = inv.lines.find((l) => l.description === 'Abzug: Reinigung am 12.03. nicht ausgeführt')!;
    expect(ded.net_cents).toBe(-5000n);
    const [d] = await listDeductions(sql, DEMO.siteOffice);
    expect(d!.invoice_id).toBe(inv.invoice.id);
  });

  it('Entwurf vorhanden → Abzug sofort im Entwurf, Löschen nimmt ihn wieder heraus', async () => {
    await runMonthly(sql, '2026-04', 't', { siteIds: [DEMO.siteOffice] });
    const id = await invOf('2026-04');
    const before = (await getInvoice(sql, id))!.invoice.net_cents;
    const r = await add('2026-04', 2500n, 'zwei Tage ausgefallen');
    expect(r.state).toBe('entwurf');
    expect((await getInvoice(sql, id))!.invoice.net_cents).toBe(before - 2500n);
    const d = (await listDeductions(sql, DEMO.siteOffice)).find((x) => x.month === '2026-04')!;
    await deleteDeduction(sql, d.id, DEMO.siteOffice, 't');
    expect((await getInvoice(sql, id))!.invoice.net_cents).toBe(before);
  });

  it('Monat schon ausgestellt → nächste Rechnung bzw. Rechnungskorrektur', async () => {
    await runMonthly(sql, '2026-05', 't', { siteIds: [DEMO.siteOffice] });
    const may = await invOf('2026-05');
    await issue(sql, may, 't', '2026-05-31');
    const r = await add('2026-05', 3000n, 'Reinigung 24.05. vergessen');
    expect(r.state).toBe('naechste');
    await runMonthly(sql, '2026-06', 't', { siteIds: [DEMO.siteOffice] });
    const june = (await getInvoice(sql, await invOf('2026-06')))!;
    expect(june.lines.some((l) => l.description === 'Abzug: Reinigung 24.05. vergessen')).toBe(true);

    const k = await add('2026-05', 10000n, 'Fenster nicht gereinigt', 'korrektur');
    expect(k.state).toBe('korrektur');
    const corr = (await getInvoice(sql, k.invoiceId!))!;
    expect(corr.invoice.kind).toBe('correction');
    expect(corr.invoice.gross_cents).toBe(-11900n);
  });
});
