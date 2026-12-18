import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Sql } from '../db/client.js';
import { todayBerlin } from '../domain/invoice/calc.js';
import { listLegacyOpenItems, settleOpenItem } from './payments.js';
import { dbAvailable, freshDatabase } from './testing.js';

const available = await dbAvailable();

// Ahmed 18.12.: Gutschrift steht in den Offenen Posten (negativ), ist aber schon verrechnet → als erledigt markieren.
describe.skipIf(!available)('Guthaben in den Offenen Posten ausbuchen (Datenbank)', () => {
  let sql: Sql;
  const cust = randomUUID();
  const today = todayBerlin();
  beforeAll(async () => {
    sql = await freshDatabase();
    await sql`insert into app.customers (id, customer_no, name, street, postal_code, city)
              values (${cust}, '29978', 'Guthaben GmbH', 'Weg 1', '80331', 'München')`;
  });
  afterAll(async () => {
    await sql?.end();
  });

  it('negativer Posten wird ausgeglichen, doppelt absenden ändert nichts', async () => {
    const id = randomUUID();
    for (const [i, no, gross] of [
      [id, '9710001', 10000n],
      [randomUUID(), '9710002', -15000n],
    ] as const)
      await sql`insert into app.legacy_invoices (id, number, issue_date, due_date, customer_id, customer_no, net_cents,
                                                 gross_cents, paid, ft_root_id)
                values (${i}, ${no}, ${today}, ${today}, ${cust}, '29978', ${(gross * 100n) / 119n}, ${gross}, false, 'g1')`;
    const open = (await listLegacyOpenItems(sql, cust)).find((o) => o.invoice_id === id);
    expect(open?.open_cents).toBe(-5000n);
    const p = {
      batchId: randomUUID(),
      invoiceId: id,
      legacy: true,
      amount: -5000n,
      date: today,
      rest: 'offen' as const,
      reference: null,
      actor: 't',
    };
    expect((await settleOpenItem(sql, p)).paid).toBe(-5000n);
    expect((await settleOpenItem(sql, p)).paid).toBe(0n);
    expect((await listLegacyOpenItems(sql, cust)).find((o) => o.invoice_id === id)).toBeUndefined();
    await expect(settleOpenItem(sql, { ...p, batchId: randomUUID(), amount: -100n })).resolves.toEqual({
      paid: 0n,
      skonto: 0n,
    });
  });
});
