import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Sql } from '../db/client.js';
import { payrollLexwareAscii, payrollMonth, unpaidDeduction } from './payroll.js';
import { DEMO } from './seed.js';
import { dbAvailable, freshDatabase } from './testing.js';

const available = await dbAvailable();

it('Gehaltsabzug unbezahlt: Gehalt ÷ Soll × Ausfall, höchstens das Gehalt', () => {
  expect(unpaidDeduction(58500n, 360, 2520, null)).toBe(8357n);
  expect(unpaidDeduction(58500n, 3000, 2520, null)).toBe(58500n);
  expect(unpaidDeduction(58500n, 0, 2520, null)).toBe(0n);
  // ohne Einsatzplan: Stundensatz aus dem Gehalt
  expect(unpaidDeduction(58500n, 360, 0, 1351n)).toBe(8106n);
});

describe.skipIf(!available)('Lohnexport mit Abwesenheiten (Datenbank)', () => {
  let sql: Sql;
  const hourly = randomUUID();
  const mini = randomUUID();
  const plans: Record<string, string[]> = { [hourly]: [], [mini]: [] };
  const absence = async (
    emp: string,
    kind: string,
    from: string,
    to: string,
    days: [string, number][],
    paid: boolean,
    half = false,
  ) => {
    const id = randomUUID();
    await sql`insert into app.absences (id, employee_id, kind, start_date, end_date, half_day, status, requested_by)
              values (${id}, ${emp}, ${kind}, ${from}, ${to}, ${half}, 'genehmigt', 't')`;
    for (const [d, min] of days) {
      const wd = (new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7;
      await sql`insert into app.absence_hours (id, absence_id, employee_id, work_date, shift_plan_id, site_id, minutes, paid)
                values (${randomUUID()}, ${id}, ${emp}, ${d}, ${plans[emp]![wd]!}, ${DEMO.siteSchool}, ${min}, ${paid})`;
    }
  };
  beforeAll(async () => {
    sql = await freshDatabase();
    await sql`insert into app.employees (id, personnel_no, first_name, last_name, entry_date, hourly_wage_cents)
              values (${hourly}, '7701', 'Stunden', 'Lohn', '2024-01-01', 1500)`;
    await sql`insert into app.employees (id, personnel_no, first_name, last_name, entry_date, employment_type, pay_model,
                                         monthly_salary_cents, weekly_hours)
              values (${mini}, '7702', 'Mini', 'Gehalt', '2024-01-01', 'minijob', 'festgehalt', 58500, 10)`;
    for (const [emp, st, en] of [
      [hourly, '06:00', '14:00'],
      [mini, '10:00', '12:00'],
    ] as const)
      for (let wd = 1; wd <= 5; wd++) {
        const id = randomUUID();
        plans[emp]![wd - 1] = id;
        await sql`insert into app.shift_plans (id, employee_id, site_id, weekday, start_time, end_time, valid_from, created_at)
                  values (${id}, ${emp}, ${DEMO.siteSchool}, ${wd}, ${st}, ${en}, '2026-01-01', '2026-01-01 12:00+01')`;
      }
    // Stundenlohn: Mo 02.11. Urlaub ganzer Tag, Di 03.11. halber Tag
    await absence(hourly, 'urlaub', '2026-11-02', '2026-11-02', [['2026-11-02', 480]], true);
    await absence(hourly, 'urlaub', '2026-11-03', '2026-11-03', [['2026-11-03', 240]], true, true);
    // Minijob mit 585 € Festgehalt: 3 Tage unbezahlt
    await absence(
      mini,
      'unbezahlt',
      '2026-11-04',
      '2026-11-06',
      [
        ['2026-11-04', 120],
        ['2026-11-05', 120],
        ['2026-11-06', 120],
      ],
      false,
    );
  });
  afterAll(async () => {
    await sql?.end();
  });

  it('Plan bis Monatsende: Urlaub wird von den Normalstunden abgezogen (auch halber Tag)', async () => {
    const [r] = await payrollMonth(sql, '2026-11', hourly, { cutoff: '2026-10-31' });
    // 21 Arbeitstage × 8 Std. = 168 Std.; davon 12 Std. Urlaub
    expect(r!.minutes.urlaub).toBe(720);
    expect(r!.minutes.normal).toBe(168 * 60 - 720);
    expect(r!.unpaidDeductionCents).toBe(0n);
  });

  it('Festgehalt mit unbezahlter Abwesenheit: Abzug als eigene Lohnart (Minusbetrag)', async () => {
    const [r] = await payrollMonth(sql, '2026-11', mini, { cutoff: '2026-10-31' });
    expect(r!.salary).toEqual({ type: 'aushilfsgehalt', cents: 58500n });
    expect(r!.unpaidMinutes).toBe(360);
    // 585 € ÷ (21 × 2 Std.) × 6 Std. = 83,57 €
    expect(r!.unpaidDeductionCents).toBe(8357n);
    const { text } = payrollLexwareAscii(
      [r!],
      { wage_type_numbers: { aushilfsgehalt: '400', unbezahlt: '990' }, overtime_bp: 2500 } as never,
      '2026-11',
    );
    expect(text).toBe('2026;11;7702;400;585,00\r\n2026;11;7702;990;-83,57\r\n');
  });

  it('Ist, sonst Plan: erfasste Zeit ersetzt den Plan, ohne Zeit zählt der Plan', async () => {
    // Do 05.11.: statt 8 Std. Plan nur 6 Std. erfasst; Fr 06.11.: Nachtrag offen → zählt der Plan
    const add = (day: string, h: number, status: string) =>
      sql`insert into app.time_entries (id, employee_id, site_id, work_date, start_at, end_at, break_minutes, source, status, created_by)
          values (${randomUUID()}, ${hourly}, ${DEMO.siteSchool}, ${day},
                  (${day}::date + time '06:00') at time zone 'Europe/Berlin',
                  (${day}::date + time '06:00' + make_interval(hours => ${h})) at time zone 'Europe/Berlin', 0, 'buero', ${status}, 't')`;
    await add('2026-11-05', 6, 'erfasst');
    await add('2026-11-06', 5, 'beantragt');
    const [r] = await payrollMonth(sql, '2026-11', hourly, { fillPlan: true });
    // 168 Std. Plan − 12 Std. Urlaub − 2 Std. weniger am 05.11. (Nachtrag 06.11. zählt noch nicht)
    expect(r!.minutes.urlaub).toBe(720);
    expect(r!.minutes.normal).toBe(168 * 60 - 720 - 120);
    const [ist] = await payrollMonth(sql, '2026-11', hourly);
    expect(ist!.minutes.normal).toBe(6 * 60);
  });

  it('Zeit an einem Abwesenheitstag zählt nicht zusätzlich (Abwesenheit geht vor)', async () => {
    // Mi 04.11. unbezahlt, trotzdem „Soll als Ist“ erfasst → Tag nicht doppelt
    await sql`insert into app.time_entries (id, employee_id, site_id, work_date, start_at, end_at, break_minutes, source, status, created_by)
              values (${randomUUID()}, ${mini}, ${DEMO.siteSchool}, '2026-11-04',
                      '2026-11-04 10:00+01', '2026-11-04 12:00+01', 0, 'buero', 'erfasst', 't')`;
    const [r] = await payrollMonth(sql, '2026-11', mini, { fillPlan: true });
    expect(r!.minutes.normal).toBe(21 * 120 - 360);
    expect(r!.unpaidMinutes).toBe(360);
    expect(r!.absenceConflictMinutes).toBe(120);
  });

  it('Festgehalt und krank: Krank-Stunden als Lohnart, Gehalt um den Anteil gemindert, Summe gleich', async () => {
    // Mo 09.11. + Di 10.11. krank je 2 Std. (bezahlt)
    await absence(
      mini,
      'krank',
      '2026-11-09',
      '2026-11-10',
      [
        ['2026-11-09', 120],
        ['2026-11-10', 120],
      ],
      true,
    );
    const [r] = await payrollMonth(sql, '2026-11', mini, { cutoff: '2026-10-31' });
    expect(r!.minutes.krank).toBe(240);
    // 585 € ÷ 42 Std. × 4 Std. = 55,71 €
    expect(r!.salarySickCents).toBe(5571n);
    const { text } = payrollLexwareAscii(
      [r!],
      {
        wage_type_numbers: { aushilfsgehalt: '400', unbezahlt: '990', krank: '300' },
        overtime_bp: 2500,
      } as never,
      '2026-11',
    );
    expect(text).toBe('2026;11;7702;400;529,29\r\n2026;11;7702;990;-83,57\r\n2026;11;7702;300;4,00\r\n');
  });

  it('Festgehalt und Urlaub: Urlaubs-Stunden als Lohnart, Gehalt = Rest (Krank und Urlaub getrennt)', async () => {
    // Krank 09./10.11. aus dem Test davor, dazu Urlaub Do 12.11. 2 Std.
    await absence(mini, 'urlaub', '2026-11-12', '2026-11-12', [['2026-11-12', 120]], true);
    const [r] = await payrollMonth(sql, '2026-11', mini, { cutoff: '2026-10-31' });
    expect(r!.minutes.urlaub).toBe(120);
    // Urlaub halb so viele Stunden wie Krank (4 Std.) → halber Betrag (±1 Cent Rundung)
    expect(Number(r!.salarySickCents - 2n * r!.salaryVacationCents)).toBeLessThanOrEqual(1);
    const { text } = payrollLexwareAscii(
      [r!],
      {
        wage_type_numbers: { aushilfsgehalt: '400', unbezahlt: '990', krank: '300', urlaub: '200' },
        overtime_bp: 2500,
      } as never,
      '2026-11',
    );
    const rest = r!.salary!.cents - r!.salarySickCents - r!.salaryVacationCents;
    expect(text).toContain(`2026;11;7702;400;${rest / 100n},${String(rest % 100n).padStart(2, '0')}`);
    expect(text).toContain('2026;11;7702;200;2,00');
    expect(text).toContain('2026;11;7702;300;4,00');
  });
});
