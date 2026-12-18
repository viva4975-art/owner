import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Sql } from '../db/client.js';
import { payrollMonth } from './payroll.js';
import { DEMO } from './seed.js';
import { dbAvailable, freshDatabase } from './testing.js';

const available = await dbAvailable();

// Ahmed 18.12.: Feiertag in Urlaub/unbezahlt = Feiertagslohn, außer Feiertagsarbeit bzw. abgewählt
describe.skipIf(!available)('Feiertag in einer Abwesenheit (Datenbank)', () => {
  let sql: Sql;
  const ids = {
    urlaub: randomUUID(),
    unbez: randomUUID(),
    aus: randomUUID(),
    ohne: randomUUID(),
    fw: randomUUID(),
  };
  const emp = async (id: string, no: string, weekly: number | null = null) =>
    sql`insert into app.employees (id, personnel_no, first_name, last_name, entry_date, hourly_wage_cents, weekly_hours)
        values (${id}, ${no}, 'Test', ${no}, '2024-01-01', 1500, ${weekly})`;
  const shifts = async (id: string, holidayWork = false) => {
    for (let wd = 1; wd <= 5; wd++)
      await sql`insert into app.shift_plans (id, employee_id, site_id, weekday, start_time, end_time, valid_from,
                                             created_at, holiday_work)
                values (${randomUUID()}, ${id}, ${DEMO.siteSchool}, ${wd}, '06:00', '14:00', '2026-01-01',
                        '2026-01-01 12:00+01', ${holidayWork})`;
  };
  const absence = (id: string, kind: string, lfz = true) =>
    sql`insert into app.absences (id, employee_id, kind, start_date, end_date, status, requested_by, holiday_lfz)
        values (${randomUUID()}, ${id}, ${kind}, '2026-12-21', '2026-12-31', 'genehmigt', 't', ${lfz})`;
  beforeAll(async () => {
    sql = await freshDatabase();
    await emp(ids.urlaub, '8801');
    await emp(ids.unbez, '8802');
    await emp(ids.aus, '8803');
    await emp(ids.ohne, '8804', 20);
    await emp(ids.fw, '8805');
    await shifts(ids.urlaub);
    await shifts(ids.unbez);
    await shifts(ids.aus);
    await shifts(ids.fw, true);
    await absence(ids.urlaub, 'urlaub');
    await absence(ids.unbez, 'unbezahlt');
    await absence(ids.aus, 'unbezahlt', false);
    await absence(ids.ohne, 'urlaub');
    await absence(ids.fw, 'urlaub');
  });
  afterAll(async () => {
    await sql?.end();
  });
  const lfz = async (id: string) => (await payrollMonth(sql, '2026-12', id))[0]!.minutes.feiertag_lfz;

  it('Urlaub und unbezahlt frei: Feiertag 25.12. (Fr) nach Einsatzplan bezahlt', async () => {
    expect(await lfz(ids.urlaub)).toBe(480);
    expect(await lfz(ids.unbez)).toBe(480);
  });
  it('abgewählt: kein Feiertagslohn', async () => {
    expect(await lfz(ids.aus)).toBe(0);
  });
  it('ohne Einsatzplan: Wochenstunden ÷ 5', async () => {
    expect(await lfz(ids.ohne)).toBe(240);
  });
  it('Einsatz „auch an Sonn- und Feiertagen“: Tag bleibt Abwesenheit', async () => {
    expect(await lfz(ids.fw)).toBe(0);
  });
});
