import { randomUUID } from 'node:crypto';
import { PDFDocument } from '@cantoo/pdf-lib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Sql } from '../db/client.js';
import { schoolHoliday } from '../domain/time/school-holidays.js';
import { BLANK_PERSON, leavePlanNotes, renderLeavePlanPdf } from '../pdf/leave-plan.js';
import { leavePlanEmployees, leavePlanPeople } from './leave-plan.js';
import { dbAvailable, freshDatabase } from './testing.js';

it('Sommerferien 2027 beginnen laut Ferienordnung am 02.08.', () => {
  expect(schoolHoliday('2027-07-30')).toBeUndefined();
  expect(schoolHoliday('2027-08-02')).toBe('Sommerferien 2027');
  const n = leavePlanNotes(2027);
  expect(n.school).toContain('02.08.–13.09. Sommerferien');
  expect(n.school).toContain('bis 08.01. Weihnachtsferien');
  expect(n.school).toContain('17.11. Buß- und Bettag');
  expect(n.holidays).toContain('27.05. Fronleichnam');
});

it('je Person genau eine Seite, auch bei langen Angaben', async () => {
  const long = { ...BLANK_PERSON, name: 'Lang'.repeat(30), sites: Array(20).fill('Grundschule Musterstadt') };
  const pdf = await PDFDocument.load(
    await renderLeavePlanPdf({ year: 2027, people: [long, BLANK_PERSON], company: 'Test' }),
  );
  expect(pdf.getPageCount()).toBe(2);
});

const available = await dbAvailable();
describe.skipIf(!available)('Urlaubsplanung (Datenbank)', () => {
  let sql: Sql;
  const [anna, ben, weg] = [randomUUID(), randomUUID(), randomUUID()];
  let s1 = '';
  let s2 = '';
  beforeAll(async () => {
    sql = await freshDatabase();
    const sites = await sql<{ id: string }[]>`select id from app.sites where active order by site_no limit 2`;
    [s1, s2] = [sites[0]!.id, sites[1]!.id];
    const add = (id: string, no: string, exit: string | null) =>
      sql`insert into app.employees (id, personnel_no, first_name, last_name, entry_date, exit_date)
          values (${id}, ${no}, 'Test', ${'Plan' + no}, '2024-01-01', ${exit})`;
    await add(anna, '7901', null);
    await add(ben, '7902', null);
    await add(weg, '7903', '2026-12-31');
    const plan = (e: string, s: string, wd: number, until: string | null) =>
      sql`insert into app.shift_plans (id, employee_id, site_id, weekday, start_time, end_time, valid_from, valid_until)
          values (${randomUUID()}, ${e}, ${s}, ${wd}, '06:00', '08:00', '2026-01-01', ${until})`;
    await plan(anna, s1, 1, null);
    await plan(anna, s1, 6, null);
    await plan(anna, s2, 2, '2026-06-30');
    await plan(ben, s2, 1, null);
    await plan(weg, s1, 1, '2026-12-31');
  });
  afterAll(async () => sql?.end());

  it('Objektleitung bekommt nur Leute, die im Jahr an ihren Objekten eingeplant sind', async () => {
    const l1 = await leavePlanEmployees(sql, { year: 2027, siteIds: [s1] });
    expect(l1.map((e) => e.personnel_no)).toEqual(['7901']);
    expect(l1[0]!.weekend).toEqual([6]);
    expect((await leavePlanEmployees(sql, { year: 2027, siteIds: [s2] })).map((e) => e.personnel_no)).toEqual(
      ['7902'],
    );
    expect(await leavePlanEmployees(sql, { year: 2027, siteIds: [] })).toEqual([]);
    const [p] = await leavePlanPeople(sql, l1, 2027, true);
    expect(p).toMatchObject({ personnelNo: '7901', weekendDays: [6] });
    expect(p!.entitlement).toBe(12); // 2 Arbeitstage/Woche: 30 × 2 ÷ 5
  });
});
