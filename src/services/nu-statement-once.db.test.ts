import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Sql } from '../db/client.js';
import type { Cents } from '../domain/money/money.js';
import { offsetAdvance, saveAdvance } from './advances.js';
import { saveSupplier } from './inventory.js';
import { nuStatement } from './nu-statement.js';
import { saveIncoming } from './purchasing.js';
import { DEMO } from './seed.js';
import { saveSubcontract, setSubcontractStatus } from './subcontractors.js';
import { dbAvailable, freshDatabase } from './testing.js';

const available = await dbAvailable();

// Ahmed 24.12.: einmaliger Auftrag im November, Rechnung vom 15.12. mit Vorschuss – Abrechnung zeigte weiter „offen“
describe.skipIf(!available)('NU-Abrechnung: einmalige Bestellung mit Rechnung im Folgemonat', () => {
  let sql: Sql;
  const nu = randomUUID();
  const once = randomUUID();
  beforeAll(async () => {
    sql = await freshDatabase();
    await saveSupplier(
      sql,
      nu,
      {
        supplier_no: '70531',
        name: 'SN Test',
        kind: 'nachunternehmer',
        payment_terms_days: '14',
        active: 'on',
      },
      null,
      't',
    );
    await saveSubcontract(
      sql,
      once,
      {
        supplierId: nu,
        siteId: DEMO.siteSchool,
        serviceKind: 'Grundreinigung',
        frequency: 'einmalig',
        billing: 'pauschale_einsatz',
        priceCents: 450000n,
        maxHours: null,
        validFrom: '2026-11-10',
        validTo: '2026-11-20',
        description: null,
        note: null,
      },
      't',
    );
    await setSubcontractStatus(sql, once, 'erteilt', 't', { acceptMissing: true });
  });
  afterAll(async () => {
    await sql?.end();
  });

  it('Rechnung vom Dezember zählt als abgerechnet, Vorschuss wird gezeigt', async () => {
    let st = await nuStatement(sql, nu, '2026-11');
    expect(st.lines[0]!.state).toBe('offen');
    const adv = randomUUID();
    await saveAdvance(
      sql,
      adv,
      {
        supplierId: nu,
        subcontractId: once,
        paidOn: '2026-11-15',
        amount: 350000n,
        method: 'ueberweisung',
        purpose: null,
      },
      't',
    );
    const inv = randomUUID();
    await saveIncoming(
      sql,
      inv,
      {
        supplierId: nu,
        invoiceNo: '26059',
        invoiceDate: '2026-12-15',
        dueDate: null,
        serviceMonth: null,
        net: 450000n as Cents,
        vat: 0n as Cents,
        reverseCharge: true,
        category: 'nachunternehmer',
        siteId: null,
        purchaseOrderId: null,
        subcontractId: null,
        links: [{ subcontractId: once, month: '2026-12', net: 450000n }],
        skontoUntil: null,
        skontoPercentBp: null,
        note: null,
        expectedVersion: null,
      },
      't',
    );
    await offsetAdvance(sql, inv, 350000n, 't');
    st = await nuStatement(sql, nu, '2026-11');
    expect(st.lines[0]!.state).toBe('abgerechnet');
    expect(st.lines[0]!.invoices.map((i) => i.invoice_no)).toEqual(['26059']);
    expect(st.billedTotal).toBe(450000n);
    expect(st.advanceOffset).toBe(350000n);
  });
});
