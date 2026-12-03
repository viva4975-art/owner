import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Sql } from '../db/client.js';
import { parseEuro, parseQuantity } from '../domain/money/money.js';
import { issue, saveDraft } from './invoices.js';
import { duplicateInvoiceContent, duplicateInvoiceNumbers, invoiceTwinsOf } from './number-ranges.js';
import { DEMO } from './seed.js';
import { dbAvailable, freshDatabase } from './testing.js';

const available = await dbAvailable();

describe.skipIf(!available)('Doppelte Rechnungsnummern / Doppelrechnungen', () => {
  let sql: Sql;
  beforeAll(async () => {
    sql = await freshDatabase();
  });
  afterAll(async () => {
    await sql?.end();
  });

  const draft = () =>
    saveDraft(
      sql,
      randomUUID(),
      {
        customerId: DEMO.authority,
        siteId: DEMO.siteSchool,
        kind: 'invoice',
        periodStart: '2026-08-01',
        periodEnd: '2026-08-31',
        orderReference: null,
        introText: null,
        closingText: null,
        lines: [
          {
            description: 'Unterhaltsreinigung',
            quantity: parseQuantity('1'),
            unitCode: 'MON',
            unitPrice: parseEuro('250,00'),
            vatRate: 1900,
          },
        ],
      },
      'test',
    );

  it('überspringt Nummern, die schon als übernommene Rechnung existieren', async () => {
    const [r] = await sql<{ next_value: string; prefix: string }[]>`
      select next_value::text, prefix from app.number_ranges where key = 'invoice'`;
    const taken = `${r!.prefix}${r!.next_value}`;
    await sql`insert into app.legacy_invoices (id, number, issue_date, net_cents, gross_cents, paid)
              values (${randomUUID()}, ${taken}, '2026-09-01', 100, 119, false)`;
    const no = await issue(sql, await draft(), 'test', '2026-10-01');
    expect(no).not.toBe(taken);
    expect(Number(no)).toBe(Number(r!.next_value) + 1);
    expect(await duplicateInvoiceNumbers(sql)).toEqual([]);
  });

  it('erkennt gleiche Rechnung (Kunde, Betrag, Zeitraum)', async () => {
    const second = await draft();
    const twins = await invoiceTwinsOf(sql, second);
    expect(twins.length).toBeGreaterThan(0);
    await issue(sql, second, 'test', '2026-10-01');
    const dup = await duplicateInvoiceContent(sql);
    expect(dup.some((d) => d.invoices.length >= 2)).toBe(true);
  });
});
