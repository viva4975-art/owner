import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Sql } from '../db/client.js';
import { billGaps, billingGaps, unwaiveGap, waiveGaps } from './billing-gaps.js';
import { runMonthly } from './invoices.js';
import { DEMO } from './seed.js';
import { dbAvailable, freshDatabase } from './testing.js';

const available = await dbAvailable();

describe.skipIf(!available)('Vergessene Abrechnungsmonate', () => {
  let sql: Sql;
  beforeAll(async () => {
    sql = await freshDatabase();
  });
  afterAll(async () => {
    await sql?.end();
  });
  const hq = async (today = '2026-12-10') =>
    (await billingGaps(sql, { today, siteId: DEMO.siteHq })).map((m) => m.month);

  it('nur abgelaufene Monate ab der Umstellung, abgerechnete fallen weg', async () => {
    expect(await hq('2026-10-31')).toEqual([]);
    expect(await hq()).toEqual(['2026-11', '2026-10']);
    await runMonthly(sql, '2026-10', 't', { siteIds: [DEMO.siteHq] });
    expect(await hq()).toEqual(['2026-11']);
  });

  it('bewusst nicht abrechnen: Monatslauf lässt aus, Vermerk rücknehmbar; dann Entwurf erstellen', async () => {
    const [m] = await billingGaps(sql, { today: '2026-12-10', siteId: DEMO.siteHq });
    const keys = m!.rows.map((r) => `${r.service_id}|${r.month}`);
    await expect(waiveGaps(sql, keys, ' ', 't')).rejects.toThrow(/warum/i);
    await waiveGaps(sql, keys, 'anders berechnet', 't');
    expect(await hq()).toEqual([]);
    expect((await runMonthly(sql, '2026-11', 't', { siteIds: [DEMO.siteHq] })).created).toHaveLength(0);
    for (const k of keys) await unwaiveGap(sql, k, 't');
    expect(await hq()).toEqual(['2026-11']);
    const r = await billGaps(sql, keys, 't');
    expect(r.created).toHaveLength(1);
    expect(await hq()).toEqual([]);
    expect((await billGaps(sql, keys, 't')).created).toHaveLength(0);
  });

  it('von Hand oder in Fortytools geschriebene Rechnung am Objekt deckt den Monat', async () => {
    const [m] = await billingGaps(sql, { today: '2027-01-05', siteId: DEMO.siteHq });
    expect(m!.month).toBe('2026-12');
    const inv = randomUUID();
    await sql`insert into app.legacy_invoices (id, number, issue_date, customer_id, net_cents, gross_cents, paid)
              select ${inv}, 'FT-1', '2026-12-28', customer_id, ${m!.net}, ${m!.net}, false from app.sites where id = ${DEMO.siteHq}`;
    await sql`insert into app.legacy_invoice_lines (id, invoice_id, position, quantity_milli, unit_price_cents, net_cents, period_start, period_end, site_id)
              values (${randomUUID()}, ${inv}, 1, 1000, ${m!.net}, ${m!.net}, '2026-12-01', '2026-12-31', ${DEMO.siteHq})`;
    expect(await billingGaps(sql, { today: '2027-01-05', siteId: DEMO.siteHq })).toEqual([]);
  });
});
