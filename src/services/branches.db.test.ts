import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Sql } from '../db/client.js';
import { holidayName } from '../domain/time/holidays.js';
import {
  MAIN_BRANCH_ID,
  STG_BRANCH_ID,
  applyBranch,
  branchScope,
  branchStats,
  listPlan,
  rowInBranch,
  seedPlan,
  setPlanDone,
  siteRegions,
  clearRegionCache,
} from './branches.js';
import { filteredSites } from './site-list.js';
import { parseSiteFilter } from './site-list.js';
import { DEMO } from './seed.js';
import { dbAvailable, freshDatabase } from './testing.js';
import { plannedShifts, saveShiftPlan } from './time.js';

const available = await dbAvailable();

// Ahmed 29.11.: Stuttgart als Niederlassung – gleiche App, Filter je Niederlassung, Feiertage BW.
describe.skipIf(!available)('Niederlassungen (Datenbank)', () => {
  let sql: Sql;
  beforeAll(async () => {
    sql = await freshDatabase();
  });
  afterAll(async () => {
    await sql?.end();
  });

  it('ohne Objekt (z. B. Gerät im Lager) zählt zum Hauptsitz, nicht zu Stuttgart', async () => {
    const muc = await branchScope(sql, MAIN_BRANCH_ID);
    const stg = await branchScope(sql, STG_BRANCH_ID);
    expect(rowInBranch(muc, { site_id: null })).toBe(true);
    expect(rowInBranch(stg, { site_id: null })).toBe(false);
    expect(rowInBranch(null, { site_id: null })).toBe(true);
  });

  it('Bestand gehört zu München; Objekt folgt dem Kunden nach Stuttgart', async () => {
    const all = await filteredSites(sql, null, { ...parseSiteFilter(() => undefined), status: null });
    const muc = await filteredSites(sql, null, {
      ...parseSiteFilter(() => undefined),
      status: null,
      branch: MAIN_BRANCH_ID,
    });
    expect(muc.rows.length).toBe(all.rows.length);
    const [site] = await sql<
      { customer_id: string }[]
    >`select customer_id from app.sites where id = ${DEMO.siteSchool}`;
    await applyBranch(sql, 'customers', site!.customer_id, STG_BRANCH_ID, null, false);
    const stg = await filteredSites(sql, null, {
      ...parseSiteFilter(() => undefined),
      status: null,
      branch: STG_BRANCH_ID,
    });
    expect(stg.rows.some((r) => r.id === DEMO.siteSchool)).toBe(true);
    // Objekt ausdrücklich München → bleibt München
    await applyBranch(sql, 'sites', DEMO.siteSchool, MAIN_BRANCH_ID, null, false);
    const stg2 = await filteredSites(sql, null, {
      ...parseSiteFilter(() => undefined),
      status: null,
      branch: STG_BRANCH_ID,
    });
    expect(stg2.rows.some((r) => r.id === DEMO.siteSchool)).toBe(false);
    // „wie Kunde“
    await applyBranch(sql, 'sites', DEMO.siteSchool, '', null, false);
    clearRegionCache();
    expect((await siteRegions(sql)).get(DEMO.siteSchool)).toBe('BW');
  });

  it('Feiertag 15.08. gilt in Bayern, nicht in Stuttgart', async () => {
    expect(holidayName('2027-08-15')).toBe('Mariä Himmelfahrt');
    expect(holidayName('2027-08-15', 'BW')).toBeUndefined();
    expect(holidayName('2027-10-03', 'BW')).toBe('Tag der Deutschen Einheit');
    const emp = randomUUID();
    await sql`insert into app.employees (id, personnel_no, first_name, last_name, entry_date, hourly_wage_cents, weekly_hours, employment_type)
              values (${emp}, '3301', 'Test', 'Stuttgart', '2024-01-01', 1500, 10, 'teilzeit')`;
    const e = { id: emp };
    await saveShiftPlan(
      sql,
      randomUUID(),
      {
        employeeId: e.id,
        siteId: DEMO.siteSchool,
        weekdays: [1],
        startTime: '08:00',
        endTime: '10:00',
        breakMinutes: 0,
        validFrom: '2033-08-01',
        validUntil: null,
        note: null,
      },
      'test',
    );
    // 15.08.2033 ist ein Montag: Einsatz an einem BW-Objekt ist kein Feiertag
    const sh = await plannedShifts(sql, { from: '2033-08-15', to: '2033-08-15', siteId: DEMO.siteSchool });
    expect(sh.length).toBeGreaterThan(0);
    expect(sh.every((x) => !x.holiday)).toBe(true);
  });

  it('Kennzahlen und 100-Tage-Plan', async () => {
    const s = await branchStats(sql, STG_BRANCH_ID);
    expect(s.sites).toBeGreaterThan(0);
    expect(await seedPlan(sql, STG_BRANCH_ID, '2026-12-01', 'test')).toBeGreaterThan(10);
    expect(await seedPlan(sql, STG_BRANCH_ID, '2026-12-01', 'test')).toBe(0);
    const plan = await listPlan(sql, STG_BRANCH_ID);
    await setPlanDone(sql, plan[0]!.id, true, 'test');
    expect((await listPlan(sql, STG_BRANCH_ID))[0]!.done_at).not.toBeNull();
  });
});
