import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Sql } from '../db/client.js';
import { todayBerlin } from '../domain/invoice/calc.js';
import { addDays, mondayOf } from '../domain/time/holidays.js';
import { employeeInput, listEmployees, saveEmployee } from './employees.js';
import { timeAnomalies } from './time-anomalies.js';
import { DEMO } from './seed.js';
import { dbAvailable, freshDatabase } from './testing.js';
import {
  changeShiftSeriesFrom,
  getShiftSeries,
  occursOn,
  plannedShifts,
  saveShiftSeries,
  type ShiftSeriesInput,
} from './time.js';

const available = await dbAvailable();

describe('Termin-Wiederholung', () => {
  const base = { weekday: 1, valid_from: '2026-10-05' }; // Montag
  it('wöchentlich, alle 2 Wochen, ausgewählte Monate', () => {
    expect(occursOn({ ...base, recurrence: 'woechentlich', every: 1 }, '2026-10-12')).toBe(true);
    expect(occursOn({ ...base, recurrence: 'woechentlich', every: 1 }, '2026-10-13')).toBe(false);
    expect(occursOn({ ...base, recurrence: 'woechentlich', every: 2 }, '2026-10-12')).toBe(false);
    expect(occursOn({ ...base, recurrence: 'woechentlich', every: 2 }, '2026-10-19')).toBe(true);
    expect(occursOn({ ...base, recurrence: 'woechentlich', months: [11] }, '2026-10-12')).toBe(false);
    expect(occursOn({ ...base, recurrence: 'woechentlich', months: [11] }, '2026-11-02')).toBe(true);
  });
  it('monatlich am selben Tag, alle n Monate; einmalig', () => {
    expect(occursOn({ ...base, recurrence: 'monatlich', every: 1 }, '2026-11-05')).toBe(true);
    expect(occursOn({ ...base, recurrence: 'monatlich', every: 1 }, '2026-11-06')).toBe(false);
    expect(occursOn({ ...base, recurrence: 'monatlich', every: 3 }, '2026-11-05')).toBe(false);
    expect(occursOn({ ...base, recurrence: 'monatlich', every: 3 }, '2027-01-05')).toBe(true);
    expect(occursOn({ ...base, recurrence: 'einmalig' }, '2026-10-05')).toBe(true);
    expect(occursOn({ ...base, recurrence: 'einmalig' }, '2026-10-12')).toBe(false);
  });
});

describe.skipIf(!available)('Terminserien (Planung wie Fortytools)', () => {
  let sql: Sql;
  const anna = randomUUID();
  const ben = randomUUID();
  beforeAll(async () => {
    sql = await freshDatabase();
    for (const [id, no, first] of [
      [anna, '3101', 'Anna'],
      [ben, '3102', 'Ben'],
    ] as const)
      await saveEmployee(
        sql,
        id,
        employeeInput.parse({
          personnel_no: no,
          first_name: first,
          last_name: 'Serie',
          employment_type: 'teilzeit',
          entry_date: '2025-01-01',
          exit_date: '',
          weekly_hours: '20',
          hourly_wage: '15,00',
          phone: '',
          email: '',
          languages: '',
          version: '',
          private_version: '',
        }),
        'test',
      );
  });
  afterAll(async () => {
    await sql?.end();
  });

  const nextMonday = mondayOf(addDays(todayBerlin(), 7));
  const input = (over: Partial<ShiftSeriesInput> = {}): ShiftSeriesInput => ({
    siteId: DEMO.siteSchool,
    employeeIds: [anna, ben],
    recurrence: 'woechentlich',
    every: 1,
    weekdays: [1, 3],
    months: null,
    startTime: '17:00',
    endTime: '19:00',
    breakMinutes: 0,
    validFrom: nextMonday,
    validUntil: null,
    note: 'Treppenhaus',
    planningGroup: 'Team Nord',
    ...over,
  });

  it('je Mitarbeiter × Wochentag ein Einsatz, doppelt speichern legt nichts doppelt an, Ändern behält IDs', async () => {
    const series = randomUUID();
    const ids = await saveShiftSeries(sql, series, input(), 't');
    expect(ids).toHaveLength(4);
    expect(await saveShiftSeries(sql, series, input(), 't')).toEqual(ids);
    const s = (await getShiftSeries(sql, series))!;
    expect(s.weekdays).toEqual([1, 3]);
    expect(s.employeeIds.sort()).toEqual([anna, ben].sort());
    // Ben fällt raus, Freitag kommt dazu → Annas Mo/Mi behalten ihre IDs, Bens Einsätze sind beendet/entfernt
    const ids2 = await saveShiftSeries(sql, series, input({ employeeIds: [anna], weekdays: [1, 3, 5] }), 't');
    expect(ids2.filter((i) => ids.includes(i))).toHaveLength(2);
    const week = await plannedShifts(sql, { from: nextMonday, to: addDays(nextMonday, 6) });
    const mine = week.filter((w) => w.plan.series_id === series);
    expect(mine.map((w) => w.plan.employee_name).every((n) => n.startsWith('Serie, Anna'))).toBe(true);
    expect(mine).toHaveLength(3);
  });

  it('Serie ab Datum ändern: alte endet am Vortag, neue gilt ab dem Datum, doppelt absenden ändert nichts', async () => {
    const series = randomUUID();
    await saveShiftSeries(sql, series, input({ employeeIds: [anna] }), 't');
    const from = addDays(nextMonday, 14);
    const nid = await changeShiftSeriesFrom(
      sql,
      series,
      from,
      input({ employeeIds: [anna], startTime: '18:00' }),
      't',
    );
    expect(nid).not.toBe(series);
    expect(
      await changeShiftSeriesFrom(sql, series, from, input({ employeeIds: [anna], startTime: '18:00' }), 't'),
    ).toBe(nid);
    const before = (await plannedShifts(sql, { from: nextMonday, to: nextMonday })).filter(
      (w) => w.plan.series_id === series,
    );
    expect(before.map((w) => w.plan.start_time.slice(0, 5))).toEqual(['17:00']);
    const after = (await plannedShifts(sql, { from, to: from })).filter(
      (w) => w.plan.series_id === series || w.plan.series_id === nid,
    );
    expect(after.map((w) => w.plan.start_time.slice(0, 5))).toEqual(['18:00']);
  });

  it('offener Termin erscheint nur mit includeOpen (zu planende Einsätze)', async () => {
    const series = randomUUID();
    await saveShiftSeries(sql, series, input({ employeeIds: [null], recurrence: 'einmalig' }), 't');
    const without = await plannedShifts(sql, { from: nextMonday, to: nextMonday });
    expect(without.some((w) => w.plan.series_id === series)).toBe(false);
    const withOpen = await plannedShifts(sql, {
      from: nextMonday,
      to: addDays(nextMonday, 6),
      includeOpen: true,
    });
    const open = withOpen.filter((w) => w.plan.series_id === series);
    expect(open).toHaveLength(1);
    expect(open[0]!.plan.employee_id).toBeNull();
    expect(open[0]!.date).toBe(nextMonday);
  });

  it('alle 2 Wochen und Ende vor Beginn abgelehnt', async () => {
    const series = randomUUID();
    await saveShiftSeries(sql, series, input({ employeeIds: [anna], weekdays: [2], every: 2 }), 't');
    const four = await plannedShifts(sql, { from: nextMonday, to: addDays(nextMonday, 27) });
    expect(four.filter((w) => w.plan.series_id === series)).toHaveLength(2);
    await expect(
      saveShiftSeries(sql, randomUUID(), input({ validUntil: addDays(nextMonday, -1) }), 't'),
    ).rejects.toThrow(/Enddatum/);
  });

  it('einzelne Wochentage mit anderer Zeit', async () => {
    const series = randomUUID();
    await saveShiftSeries(
      sql,
      series,
      input({
        employeeIds: [anna],
        weekdays: [1, 3, 5],
        dayTimes: { 5: { start: '12:00', end: '15:30', breakMinutes: 15 } },
      }),
      't',
    );
    const rows = await sql<{ weekday: number; s: string; e: string; break_minutes: number }[]>`
      select weekday, to_char(start_time, 'HH24:MI') as s, to_char(end_time, 'HH24:MI') as e, break_minutes
        from app.shift_plans where series_id = ${series} order by weekday`;
    expect(rows.map((r) => `${r.weekday} ${r.s}-${r.e} ${r.break_minutes}`)).toEqual([
      '1 17:00-19:00 0',
      '3 17:00-19:00 0',
      '5 12:00-15:30 15',
    ]);
    const got = await getShiftSeries(sql, series);
    expect(got?.startTime).toBe('17:00');
    expect(got?.dayTimes).toEqual({ 5: { start: '12:00', end: '15:30', breakMinutes: 15 } });
    await expect(
      saveShiftSeries(
        sql,
        series,
        input({ dayTimes: { 3: { start: '10:00', end: '09:00', breakMinutes: 0 } } }),
        't',
      ),
    ).rejects.toThrow(/Mi: Ende/);
  });
});

describe.skipIf(!available)('Objektleitung: Einsatz „Büro“ von–bis (Ahmed 29.12.)', () => {
  let sql: Sql;
  const lead = randomUUID();
  beforeAll(async () => {
    sql = await freshDatabase();
    await saveEmployee(
      sql,
      lead,
      employeeInput.parse({
        personnel_no: '3201',
        first_name: 'Lea',
        last_name: 'Leitung',
        employment_type: 'teilzeit',
        entry_date: '2025-01-01',
        exit_date: '',
        weekly_hours: '20',
        tags: 'Objektleitung',
      }),
      'test',
    );
  }, 60_000);
  afterAll(() => sql?.end());

  it('ist planbar, als Objektleitung gekennzeichnet, und der Büro-Einsatz erscheint im Plan', async () => {
    const e = (await listEmployees(sql, { plannable: true })).find((x) => x.id === lead);
    expect(e?.object_lead).toBe(true);
    const [office] = await sql<{ id: string }[]>`select id from app.sites where site_no = 'INT-BUERO'`;
    const monday = mondayOf(addDays(todayBerlin(), 60));
    await saveShiftSeries(
      sql,
      randomUUID(),
      {
        siteId: office!.id,
        employeeIds: [lead],
        recurrence: 'woechentlich',
        every: 1,
        weekdays: [1, 2, 3, 4, 5],
        months: null,
        startTime: '08:00',
        endTime: '16:30',
        breakMinutes: 30,
        validFrom: monday,
        validUntil: null,
        note: null,
        planningGroup: null,
        holidayWork: false,
      },
      'test',
    );
    const plan = await plannedShifts(sql, { from: monday, to: addDays(monday, 6), employeeId: lead });
    expect(plan).toHaveLength(5);
    expect(plan[0]!.minutes).toBe(480);
  });

  it('auf „Büro“ gestempelt und unterwegs = nicht auffällig, am Kunden-Objekt schon', async () => {
    const [office] = await sql<{ id: string }[]>`select id from app.sites where site_no = 'INT-BUERO'`;
    const [other] = await sql<
      { id: string }[]
    >`select id from app.sites where site_no not like 'INT-%' limit 1`;
    const day = addDays(todayBerlin(), -1);
    const add = (site: string, from: string, to: string) => sql`
      insert into app.time_entries (id, employee_id, site_id, work_date, start_at, end_at, break_minutes, source, status, start_geo, start_geo_m, created_by)
      values (${randomUUID()}, ${lead}, ${site}, ${day}, (${day} || ' ' || ${from})::timestamp at time zone 'Europe/Berlin',
              (${day} || ' ' || ${to})::timestamp at time zone 'Europe/Berlin', 0, 'stempel', 'erfasst', 'entfernt', 5000, 'test')`;
    await add(office!.id, '08:00', '10:00');
    await add(other!.id, '11:00', '12:00');
    const r = await timeAnomalies(sql);
    expect(r.map((x) => x.siteId)).toEqual([other!.id]);
  });
});
