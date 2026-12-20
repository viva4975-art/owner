import { halfDayMinutes } from '../domain/time/soll.js';
import type { Sql } from '../db/client.js';
import { todayBerlin } from '../domain/invoice/calc.js';
import { addDays, holidayName, isoWeekday, workingDays } from '../domain/time/holidays.js';
import { leaveDaysPeriods } from './employee-hours.js';
import { LEAVE_DAYS_5DAY } from '../domain/time/leave.js';
import { BusinessError } from './errors.js';
import { uuidOf } from './fortytools-export-import.js';
import { leaveOpening } from './leave-import.js';
import { assertLeaveOverlap } from './leave-overlap.js';
import { plannedShifts } from './time.js';

/** Zwischenspeicher der Urlaubs-Warnungen (leave-warnings.ts) – bei jeder Urlaubsänderung verwerfen. */
const leaveWarningHooks: (() => void)[] = [];
export const onLeaveChange = (fn: () => void) => leaveWarningHooks.push(fn);
export const invalidateLeaveWarnings = () => leaveWarningHooks.forEach((f) => f());

export type AbsenceKind = 'urlaub' | 'krank' | 'kind_krank' | 'unbezahlt' | 'sonstiges';
export type AbsenceStatus = 'beantragt' | 'genehmigt' | 'abgelehnt' | 'storniert';

export const ABSENCE_LABEL: Record<AbsenceKind, string> = {
  urlaub: 'Urlaub',
  krank: 'Krank',
  kind_krank: 'Kind krank',
  unbezahlt: 'Unbezahlt frei',
  sonstiges: 'Sonstiges',
};
export const ABSENCE_STATUS_LABEL: Record<AbsenceStatus, string> = {
  beantragt: 'beantragt',
  genehmigt: 'genehmigt',
  abgelehnt: 'abgelehnt',
  storniert: 'storniert',
};

export interface Absence {
  id: string;
  employee_id: string;
  kind: AbsenceKind;
  start_date: string;
  end_date: string;
  half_day: boolean;
  status: AbsenceStatus;
  note: string | null;
  requested_by: string;
  requested_at: Date;
  decided_by: string | null;
  decided_at: Date | null;
  version: number;
  /** Antragsdatum (Datum der Unterschrift auf dem Urlaubsantrag), leer = nicht erfasst */
  applied_on?: string | null;
  /** „Stunden ohne Einsatz“: Wochenstunden in Minuten und Tage je Woche (leer = nach Einsatzplan) */
  hours_weekly_minutes?: number | null;
  hours_days?: string | number | null;
  /** aus dem Fortytools-Zeitbericht übernommen (steckt im übernommenen Urlaubsstand) */
  ft_import?: boolean;
  /** Objekt/Kostenstelle für Stunden ohne Einsatz */
  site_id?: string | null;
  holiday_lfz?: boolean;
}
export type AbsenceRow = Absence & { employee_name: string; personnel_no: string; days: number };

/** Bezahlt nach Art (änderbar je Tag): Urlaub, Krank, Sonstiges bezahlt; unbezahlt frei und Kind krank nicht
 *  (Kinderkrankengeld zahlt die Krankenkasse, § 45 SGB V – außer der Vertrag sieht Fortzahlung nach § 616 BGB vor). */
export const ABSENCE_PAID: Record<AbsenceKind, boolean> = {
  urlaub: true,
  krank: true,
  kind_krank: false,
  unbezahlt: false,
  sonstiges: true,
};

export interface AbsenceHour {
  id: string;
  absence_id: string;
  employee_id: string;
  work_date: string;
  shift_plan_id: string | null;
  site_id: string | null;
  site_name: string | null;
  plan_from: string | null;
  plan_to: string | null;
  minutes: number;
  paid: boolean;
  manual: boolean;
  version: number;
}

type AbsenceHourRow = {
  id: string;
  absence_id: string;
  employee_id: string;
  work_date: string;
  shift_plan_id: string | null;
  site_id: string | null;
  minutes: number;
  paid: boolean;
};

/**
 * „Stunden ohne Einsatz“ (Ahmed 25.11.): Tage im Zeitraum nach Tagen/Woche – Mo, Di, … der Reihe nach (bei 3 Tagen
 * Mo–Mi, bei 2,5 Mo, Di + halber Mi), ohne Feiertage. Ergebnis je Tag 1 bzw. 0,5.
 */
export function weeklyModeDays(
  from: string,
  to: string,
  daysPerWeek: number,
): { date: string; part: number }[] {
  const out: { date: string; part: number }[] = [];
  const full = Math.floor(daysPerWeek);
  const half = daysPerWeek - full >= 0.5;
  for (let d = from; d <= to; d = addDays(d, 1)) {
    if (holidayName(d)) continue;
    const wd = isoWeekday(d);
    if (wd <= full) out.push({ date: d, part: 1 });
    else if (half && wd === full + 1) out.push({ date: d, part: 0.5 });
  }
  return out;
}

const weeklyOf = (a: Pick<Absence, 'hours_weekly_minutes' | 'hours_days'>) =>
  a.hours_days != null && Number(a.hours_days) > 0 && Number(a.hours_weekly_minutes) > 0
    ? { minutes: Number(a.hours_weekly_minutes), days: Number(a.hours_days) }
    : null;

/** Soll-Stunden einer genehmigten Abwesenheit je Einsatz und Tag nach dem heutigen Einsatzplan. */
function expectedAbsenceRows(
  a: Absence & { weekly_hours: string | null },
  shifts: Awaited<ReturnType<typeof plannedShifts>>,
): AbsenceHourRow[] {
  const paid = ABSENCE_PAID[a.kind];
  const half = (m: number) => (a.half_day ? halfDayMinutes(m) : m);
  const wk = weeklyOf(a);
  if (wk) {
    const perDay = Math.round(wk.minutes / wk.days);
    return weeklyModeDays(a.start_date, a.end_date, wk.days).map((x) => ({
      id: uuidOf(`abs-h:${a.id}:${x.date}:-`),
      absence_id: a.id,
      employee_id: a.employee_id,
      work_date: x.date,
      shift_plan_id: null,
      site_id: a.site_id ?? null,
      minutes: Math.min(960, half(Math.round(perDay * x.part))),
      paid,
    }));
  }
  const mine = shifts.filter(
    (s) =>
      s.plan.employee_id === a.employee_id &&
      s.date >= a.start_date &&
      s.date <= a.end_date &&
      !s.holiday &&
      s.minutes > 0,
  );
  const rows: AbsenceHourRow[] = [];
  if (mine.length) {
    for (const s of mine)
      rows.push({
        id: uuidOf(`abs-h:${a.id}:${s.date}:${s.plan.id}`),
        absence_id: a.id,
        employee_id: a.employee_id,
        work_date: s.date,
        shift_plan_id: s.plan.id,
        site_id: s.plan.site_id,
        minutes: half(s.minutes),
        paid,
      });
  } else if (Number(a.weekly_hours) > 0) {
    const perDay = Math.round((Number(a.weekly_hours) * 60) / 5);
    for (let d = a.start_date; d <= a.end_date; d = addDays(d, 1)) {
      if (workingDays(d, d) === 0) continue;
      rows.push({
        id: uuidOf(`abs-h:${a.id}:${d}:-`),
        absence_id: a.id,
        employee_id: a.employee_id,
        work_date: d,
        shift_plan_id: null,
        site_id: a.site_id ?? null,
        minutes: half(perDay),
        paid,
      });
    }
  }
  return rows;
}

/**
 * Urlaub/Krank-Stunden auf den aktuellen Einsatzplan abgleichen (Ahmed 29.10.: „Audi 2 Tage krank, nur 8,5 Std.“).
 * Bisher wurden die Stunden nur beim Genehmigen aus dem damaligen Plan berechnet – später geplante, geänderte oder
 * gelöschte Einsätze und Vertretungen für den Abwesenheitstag fehlten. Jetzt: je Einsatz die geplanten Stunden des
 * abwesenden Mitarbeiters (auch wenn eine Vertretung/ein Ausfall eingetragen ist), halber Tag = Hälfte, bezahlt laut
 * Art; ohne Einsatzplan Wochenstunden ÷ 5 je Arbeitstag. Von Hand geänderte und importierte Tage (manual) bleiben.
 * Schreibt nur, wenn sich etwas ändert.
 */
export async function syncAbsenceHours(
  sql: Sql,
  f: { from?: string; to?: string; employeeId?: string; absenceId?: string },
) {
  const abs = await sql<(Absence & { weekly_hours: string | null })[]>`
    select a.*, a.start_date::text, a.end_date::text, e.weekly_hours::text
      from app.absences a join app.employees e on e.id = a.employee_id
     where a.status = 'genehmigt'
       and ${f.absenceId ? sql`a.id = ${f.absenceId}` : sql`true`}
       and ${f.employeeId ? sql`a.employee_id = ${f.employeeId}` : sql`true`}
       and ${f.to ? sql`a.start_date <= ${f.to}` : sql`true`}
       and ${f.from ? sql`a.end_date >= ${f.from}` : sql`true`}`;
  if (!abs.length) return 0;
  const from = abs.reduce((m, a) => (a.start_date < m ? a.start_date : m), abs[0]!.start_date);
  const to = abs.reduce((m, a) => (a.end_date > m ? a.end_date : m), abs[0]!.end_date);
  const emps = [...new Set(abs.map((a) => a.employee_id))];
  const shifts = await plannedShifts(sql, {
    from,
    to,
    ...(emps.length === 1 ? { employeeId: emps[0]! } : {}),
    originalAssignee: true,
  });
  const existing = await sql<(AbsenceHourRow & { manual: boolean })[]>`
    select id, absence_id, employee_id, work_date::text, shift_plan_id, site_id, minutes, paid, manual
      from app.absence_hours where absence_id in ${sql(abs.map((a) => a.id))}`;
  let changed = 0;
  for (const a of abs) {
    const have = existing.filter((h) => h.absence_id === a.id);
    const manualDays = new Set(have.filter((h) => h.manual).map((h) => h.work_date));
    const want = expectedAbsenceRows(a, shifts).filter((r) => !manualDays.has(r.work_date));
    const auto = have.filter((h) => !h.manual);
    const key = (r: AbsenceHourRow) => `${r.id}|${r.minutes}|${r.paid}|${r.shift_plan_id ?? ''}`;
    const a1 = new Set(auto.map(key));
    if (a1.size === want.length && want.every((r) => a1.has(key(r)))) continue;
    await sql.begin(async (tx) => {
      if (auto.length) await tx`delete from app.absence_hours where id in ${tx(auto.map((h) => h.id))}`;
      if (want.length) await tx`insert into app.absence_hours ${tx(want as never)} on conflict do nothing`;
    });
    changed++;
  }
  return changed;
}

/** Genehmigte Abwesenheit auf die Einsätze übertragen (storniert/abgelehnt → Stunden entfallen). */
export async function applyAbsenceHours(sql: Sql, absenceId: string) {
  const [a] = await sql<{ status: AbsenceStatus }[]>`select status from app.absences where id = ${absenceId}`;
  if (!a) return 0;
  if (a.status !== 'genehmigt') {
    await sql`delete from app.absence_hours where absence_id = ${absenceId}`;
    return 0;
  }
  return syncAbsenceHours(sql, { absenceId });
}

export async function listAbsenceHours(
  sql: Sql,
  f: { absenceId?: string; employeeId?: string; from?: string; to?: string },
) {
  // vorher auf den aktuellen Einsatzplan abgleichen (Stundenliste, Lohnarten, Export sehen immer den neuen Stand)
  await syncAbsenceHours(sql, f);
  return sql<AbsenceHour[]>`
    select h.*, h.work_date::text, s.name as site_name,
           to_char(p.start_time, 'HH24:MI') as plan_from, to_char(p.end_time, 'HH24:MI') as plan_to
      from app.absence_hours h
      join app.absences a on a.id = h.absence_id and a.status = 'genehmigt'
      left join app.sites s on s.id = h.site_id
      left join app.shift_plans p on p.id = h.shift_plan_id
     where ${f.absenceId ? sql`h.absence_id = ${f.absenceId}` : sql`true`}
       and ${f.employeeId ? sql`h.employee_id = ${f.employeeId}` : sql`true`}
       and ${f.from ? sql`h.work_date >= ${f.from}` : sql`true`}
       and ${f.to ? sql`h.work_date <= ${f.to}` : sql`true`}
     order by h.work_date, p.start_time nulls last`;
}

/** Büro: Stunden je Tag/Einsatz ändern (z. B. abweichende Stunden, bezahlt/unbezahlt). */
export async function saveAbsenceHours(
  sql: Sql,
  absenceId: string,
  rows: { id: string; minutes: number; paid: boolean }[],
  actor: string,
) {
  for (const r of rows)
    if (!Number.isInteger(r.minutes) || r.minutes < 0 || r.minutes > 960)
      throw new BusinessError('Stunden je Tag zwischen 0 und 16');
  await sql.begin(async (tx) => {
    for (const r of rows)
      await tx`update app.absence_hours set minutes = ${r.minutes}, paid = ${r.paid}, manual = true
                where id = ${r.id} and absence_id = ${absenceId}
                  and (minutes <> ${r.minutes} or paid <> ${r.paid})`;
    await tx`insert into app.audit_log (actor, action, entity, entity_id, details)
             values (${actor}, 'stunden', 'absence', ${absenceId}, ${tx.json({ rows: rows.length })})`;
  });
}

/** Büro: einen Tag ohne Einsatz von Hand ergänzen (z. B. Urlaub an einem Tag ohne Plan). */
export async function addAbsenceDay(
  sql: Sql,
  absenceId: string,
  p: { date: string; minutes: number; paid: boolean },
) {
  const [a] = await sql<
    Absence[]
  >`select *, start_date::text, end_date::text from app.absences where id = ${absenceId}`;
  if (!a || a.status !== 'genehmigt') throw new BusinessError('Abwesenheit nicht genehmigt');
  if (p.date < a.start_date || p.date > a.end_date) throw new BusinessError('Tag liegt nicht im Zeitraum');
  if (!Number.isInteger(p.minutes) || p.minutes <= 0 || p.minutes > 960)
    throw new BusinessError('Stunden zwischen 0 und 16');
  await sql`insert into app.absence_hours (id, absence_id, employee_id, work_date, minutes, paid, manual)
            values (${uuidOf(`abs-h:${a.id}:${p.date}:-`)}, ${a.id}, ${a.employee_id}, ${p.date}, ${p.minutes}, ${p.paid}, true)
            on conflict do nothing`;
}

/**
 * Urlaubstage eines Zeitraums für diese Person (Ahmed 11.10.: weniger Arbeitstage → weniger Urlaub, aber auch eine
 * Urlaubswoche kostet dann weniger Tage). 5-Tage-Woche: Mo–Fr ohne Feiertage. Weniger Tage: die Wochentage, an denen
 * die Person eingeplant ist (ohne Feiertage); ohne Planung anteilig Mo–Fr × Tage ÷ 5 (auf halbe Tage).
 */
export async function leaveDaysOf(
  sql: Sql,
  employeeId: string,
  from: string,
  to: string,
  halfDay: boolean,
  weeklyDays?: number | string | null,
) {
  if (from > to) return 0;
  if (halfDay) return 0.5;
  if (weeklyDays != null && Number(weeklyDays) > 0)
    return weeklyModeDays(from, to, Number(weeklyDays)).reduce((s, x) => s + x.part, 0);
  let sum = 0;
  for (const seg of await leaveDaysPeriods(sql, employeeId, from, to)) {
    if (seg.days >= 5) {
      sum += workingDays(seg.from, seg.to);
      continue;
    }
    const wds = (
      await sql<{ wd: number }[]>`
        select distinct weekday as wd from app.shift_plans
         where employee_id = ${employeeId} and valid_from <= ${seg.to}
           and (valid_until is null or valid_until >= ${seg.from})`
    ).map((r) => Number(r.wd));
    if (wds.length && wds.length <= Math.ceil(seg.days)) {
      for (let d = seg.from; d <= seg.to; d = addDays(d, 1))
        if (wds.includes(isoWeekday(d)) && !holidayName(d)) sum += 1;
    } else sum += Math.round(((workingDays(seg.from, seg.to) * seg.days) / 5) * 2) / 2;
  }
  if (sum > 0) return sum;
  // Ahmed 09.11.: Urlaub an einem Tag mit Einsatz außerhalb der üblichen Tage (z. B. Samstag) – jeder Tag mit
  // geplantem Einsatz (ohne Feiertag) zählt als Urlaubstag.
  const shifts = await plannedShifts(sql, { from, to, employeeId, originalAssignee: true });
  return new Set(shifts.filter((x) => !x.holiday).map((x) => x.date)).size;
}

/** Tage (Mo–Fr ohne Feiertage Bayern); halber Tag = 0,5. */
export const absenceDays = (a: Pick<Absence, 'start_date' | 'end_date' | 'half_day'>) =>
  a.half_day ? 0.5 : workingDays(a.start_date, a.end_date);

export async function listAbsences(
  sql: Sql,
  f: { employeeId?: string; status?: AbsenceStatus[]; from?: string; to?: string } = {},
) {
  const rows = await sql<(Absence & { employee_name: string; personnel_no: string })[]>`
    select a.*, e.last_name || ', ' || e.first_name as employee_name, e.personnel_no
      from app.absences a join app.employees e on e.id = a.employee_id
     where ${f.employeeId ? sql`a.employee_id = ${f.employeeId}` : sql`true`}
       and ${f.status?.length ? sql`a.status in ${sql(f.status)}` : sql`true`}
       and ${f.to ? sql`a.start_date <= ${f.to}` : sql`true`}
       and ${f.from ? sql`a.end_date >= ${f.from}` : sql`true`}
     order by a.start_date desc`;
  const out = rows.map((r) => ({ ...r, days: absenceDays(r) })) as AbsenceRow[];
  // Abwesenheit nur an Tagen außerhalb Mo–Fr (z. B. Samstag mit Einsatz, Ahmed 09.11.): Tage mit geplantem Einsatz zählen
  for (const r of out)
    if (weeklyOf(r))
      r.days = await leaveDaysOf(sql, r.employee_id, r.start_date, r.end_date, r.half_day, r.hours_days);
    // Urlaub wie im Urlaubskonto zählen (Arbeitstage der Person, z. B. 4-Tage-Woche – Prüfdurchgang 02.12.)
    else if (r.kind === 'urlaub')
      r.days = await leaveDaysOf(sql, r.employee_id, r.start_date, r.end_date, r.half_day);
    else if (r.days === 0 && !r.half_day)
      r.days = await leaveDaysOf(sql, r.employee_id, r.start_date, r.end_date, false);
  return out;
}

/**
 * Antrag (Mitarbeiter) oder direkte Erfassung (Büro, z. B. Krankmeldung → sofort genehmigt).
 * Überschneidung mit bestehender Abwesenheit wird abgelehnt.
 */
export async function requestAbsence(
  sql: Sql,
  p: {
    id: string;
    employeeId: string;
    kind: AbsenceKind;
    start: string;
    end: string;
    halfDay: boolean;
    note: string | null;
    actor: string;
    approved?: boolean;
    /** Krank während Urlaub: Urlaub an diesen Tagen kürzen/teilen (§ 9 BUrlG – Krankheit zählt nicht als Urlaub) */
    replaceVacation?: boolean;
    /** Urlaub trotz fehlendem Resturlaub eintragen (nach Rückfrage „wirklich?“, Ahmed 11.10.) */
    allowNoLeave?: boolean;
    /** automatisch eingetragen für die Schulferien (Objekt „Schule“) */
    autoSchool?: boolean;
    /** Antragsdatum (JJJJ-MM-TT), leer = nicht erfasst */
    appliedOn?: string | null;
    /** trotz zu vieler gleichzeitig Abwesender am Objekt eintragen (nach Rückfrage) */
    allowOverlap?: boolean;
    /** Stunden ohne Einsatz: Wochenstunden (Minuten) ÷ Tage/Woche statt Einsatzplan */
    hours?: { weeklyMinutes: number; days: number } | null;
    /** Objekt/Kostenstelle für Stunden ohne Einsatz */
    siteId?: string | null;
    /** Feiertage im Zeitraum als Feiertagslohn bezahlen (Standard ja) */
    holidayLfz?: boolean;
  },
) {
  checkAppliedOn(p.appliedOn);
  checkHours(p.hours);
  const wd = p.hours?.days ?? null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.start) || !/^\d{4}-\d{2}-\d{2}$/.test(p.end))
    throw new BusinessError('Datum ungültig', 'bad_date');
  if (p.end < p.start) throw new BusinessError('„bis“ liegt vor „von“', 'bad_range');
  if (p.halfDay && p.start !== p.end)
    throw new BusinessError('Halber Tag nur für einen einzelnen Tag', 'bad_range');
  if (!(p.kind in ABSENCE_LABEL)) throw new BusinessError('Art ungültig');
  if (
    p.kind === 'urlaub' &&
    (wd != null || absenceDays({ start_date: p.start, end_date: p.end, half_day: p.halfDay }) === 0) &&
    (await leaveDaysOf(sql, p.employeeId, p.start, p.end, p.halfDay, wd)) === 0
  ) {
    throw new BusinessError('Im Zeitraum liegen keine Arbeitstage', 'no_workdays');
  }
  if (p.kind === 'urlaub') {
    const [dup] = await sql`select 1 from app.absences where id = ${p.id}`;
    if (!dup && !p.allowNoLeave)
      await assertLeaveLeft(sql, p.employeeId, p.start, p.end, p.halfDay, false, wd);
  }
  if (p.approved && !p.autoSchool && !p.allowOverlap) {
    const [dup] = await sql`select 1 from app.absences where id = ${p.id}`;
    if (!dup)
      await assertLeaveOverlap(sql, { employeeId: p.employeeId, kind: p.kind, start: p.start, end: p.end });
  }
  const changed: string[] = [];
  await sql.begin(async (tx) => {
    const [exists] = await tx`select 1 from app.absences where id = ${p.id}`;
    if (exists) return;
    await tx`select pg_advisory_xact_lock(hashtext(${'abs:' + p.employeeId}))`;
    if (p.replaceVacation && p.kind === 'krank') {
      const vac = await tx<{ id: string; start_date: string; end_date: string; status: string }[]>`
        select id, start_date::text, end_date::text, status from app.absences
         where employee_id = ${p.employeeId} and kind = 'urlaub' and status in ('beantragt', 'genehmigt')
           and start_date <= ${p.end} and end_date >= ${p.start}`;
      for (const v of vac) {
        const before = v.start_date < p.start ? addDays(p.start, -1) : null;
        const after = v.end_date > p.end ? addDays(p.end, 1) : null;
        if (!before && !after) {
          await tx`update app.absences set status = 'storniert', decided_by = ${p.actor}, decided_at = now(),
                     note = coalesce(note || ' · ', '') || 'ersetzt durch Krankheit' where id = ${v.id}`;
        } else {
          await tx`update app.absences set start_date = ${before ? v.start_date : after!},
                     end_date = ${before ?? v.end_date} where id = ${v.id}`;
          if (before && after) {
            const rest = uuidOf(`abs-split:${v.id}:${p.id}`);
            await tx`
              insert into app.absences (id, employee_id, kind, start_date, end_date, half_day, status, note,
                                        requested_by, decided_by, decided_at)
              select ${rest}, employee_id, kind, ${after}, ${v.end_date}, false, status,
                     coalesce(note || ' · ', '') || 'Rest nach Krankheit', requested_by, decided_by, decided_at
                from app.absences where id = ${v.id}
              on conflict (id) do nothing`;
            changed.push(rest);
          }
        }
        await tx`delete from app.absence_hours where absence_id = ${v.id}`;
        await tx`insert into app.audit_log (actor, action, entity, entity_id, details)
                 values (${p.actor}, 'update', 'absence', ${v.id},
                         ${tx.json({ grund: 'Urlaub durch Krankheit ersetzt (§ 9 BUrlG)', vorher: { start: v.start_date, end: v.end_date }, krank: { start: p.start, end: p.end } })})`;
        changed.push(v.id);
      }
    }
    const [overlap] = await tx<{ start_date: string; end_date: string; kind: string }[]>`
      select start_date, end_date, kind from app.absences
       where employee_id = ${p.employeeId} and status in ('beantragt', 'genehmigt')
         and start_date <= ${p.end} and end_date >= ${p.start}`;
    if (overlap)
      throw new BusinessError(
        overlap.kind === 'urlaub' && p.kind === 'krank'
          ? 'In diesem Zeitraum ist Urlaub eingetragen. Krank im Urlaub zählt nicht als Urlaub (§ 9 BUrlG) – Häkchen „Urlaub an diesen Tagen durch Krank ersetzen“ setzen und erneut speichern.'
          : 'Für diesen Zeitraum gibt es schon eine Abwesenheit',
        'absence_overlap',
      );
    await tx`
      insert into app.absences (id, employee_id, kind, start_date, end_date, half_day, status, note, requested_by,
                                decided_by, decided_at, auto_school, applied_on, hours_weekly_minutes, hours_days, site_id, holiday_lfz)
      values (${p.id}, ${p.employeeId}, ${p.kind}, ${p.start}, ${p.end}, ${p.halfDay}, ${p.approved ? 'genehmigt' : 'beantragt'},
              ${p.note}, ${p.actor}, ${p.approved ? p.actor : null}, ${p.approved ? tx`now()` : null}, ${p.autoSchool ?? false},
              ${p.appliedOn || null}, ${p.hours?.weeklyMinutes ?? null}, ${p.hours?.days ?? null}, ${p.siteId || null},
              ${p.holidayLfz ?? true})`;
    if (p.allowNoLeave && p.kind === 'urlaub' && !p.autoSchool)
      await tx`insert into app.audit_log (actor, action, entity, entity_id, details)
               values (${p.actor}, 'create', 'absence', ${p.id}, ${tx.json({ urlaub_ohne_anspruch: true })})`;
  });
  if (p.kind === 'urlaub') invalidateLeaveWarnings();
  if (p.approved) await applyAbsenceHours(sql, p.id);
  for (const v of changed) await applyAbsenceHours(sql, v);
}

/**
 * Urlaub nur bis zum Resturlaub, Rest automatisch „Unbezahlt frei“ (Ahmed 18.12.). Tag für Tag: solange der Resturlaub
 * des Jahres reicht Urlaub, danach unbezahlt (je Jahr; im neuen Jahr gilt der neue Anspruch). Tage ohne Arbeit
 * (Wochenende, Feiertag) gehören zum vorigen Abschnitt. Erste Abwesenheit bekommt `p.id`, weitere feste IDs daraus.
 */
export async function requestVacationUpToLeave(
  sql: Sql,
  p: Parameters<typeof requestAbsence>[1],
): Promise<{ kind: AbsenceKind; start: string; end: string; days: number }[]> {
  if (p.kind !== 'urlaub' || p.halfDay) {
    await requestAbsence(sql, p);
    return [];
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.start) || !/^\d{4}-\d{2}-\d{2}$/.test(p.end) || p.end < p.start)
    throw new BusinessError('Zeitraum ungültig', 'bad_range');
  if (addDays(p.start, 400) < p.end)
    throw new BusinessError('Zeitraum zu lang (höchstens 400 Tage)', 'bad_range');
  const pieceId = (i: number) => (i === 0 ? p.id : uuidOf(`abs-rest:${p.id}:${i}`));
  const [dup] = await sql`select 1 from app.absences where id = ${p.id}`;
  if (dup) return [];
  const wd = p.hours?.days ?? null;
  const rest = new Map<number, number>();
  const used = new Map<number, number>();
  const cum = new Map<number, number>();
  const pieces: { kind: AbsenceKind; start: string; end: string; days: number }[] = [];
  const exhausted = new Set<number>();
  for (let d = p.start; d <= p.end; d = addDays(d, 1)) {
    const y = Number(d.slice(0, 4));
    if (!rest.has(y)) rest.set(y, (await leaveBalance(sql, p.employeeId, y)).rest);
    const yStart = p.start > `${y}-01-01` ? p.start : `${y}-01-01`;
    const total = await leaveDaysOf(sql, p.employeeId, yStart, d, false, wd);
    const cost = total - (cum.get(y) ?? 0);
    cum.set(y, total);
    let kind: AbsenceKind;
    if (cost <= 0) kind = pieces.at(-1)?.kind ?? ((rest.get(y) ?? 0) > 0 ? 'urlaub' : 'unbezahlt');
    else if (!exhausted.has(y) && (used.get(y) ?? 0) + cost <= (rest.get(y) ?? 0)) {
      kind = 'urlaub';
      used.set(y, (used.get(y) ?? 0) + cost);
    } else {
      exhausted.add(y);
      kind = 'unbezahlt';
    }
    const last = pieces.at(-1);
    if (last && last.kind === kind) {
      last.end = d;
      last.days += Math.max(0, cost);
    } else pieces.push({ kind, start: d, end: d, days: Math.max(0, cost) });
  }
  // Urlaubs-Abschnitt ohne Arbeitstag (z. B. nur Wochenende vor dem unbezahlten Teil) → unbezahlt, zusammenfassen
  for (const x of pieces) if (x.kind === 'urlaub' && x.days === 0) x.kind = 'unbezahlt';
  for (let i = pieces.length - 1; i > 0; i--)
    if (pieces[i]!.kind === pieces[i - 1]!.kind) {
      pieces[i - 1]!.end = pieces[i]!.end;
      pieces[i - 1]!.days += pieces[i]!.days;
      pieces.splice(i, 1);
    }
  if (p.approved && !p.allowOverlap)
    await assertLeaveOverlap(sql, { employeeId: p.employeeId, kind: 'urlaub', start: p.start, end: p.end });
  for (const [i, x] of pieces.entries())
    await requestAbsence(sql, {
      ...p,
      id: pieceId(i),
      kind: x.kind,
      start: x.start,
      end: x.end,
      allowNoLeave: false,
      allowOverlap: true,
      note:
        x.kind === 'unbezahlt'
          ? [p.note, 'Rest ohne Urlaubsanspruch (unbezahlt)'].filter(Boolean).join(' · ')
          : p.note,
    });
  return pieces;
}

function checkHours(h: { weeklyMinutes: number; days: number } | null | undefined) {
  if (!h) return;
  if (!Number.isInteger(h.weeklyMinutes) || h.weeklyMinutes < 1 || h.weeklyMinutes > 4800)
    throw new BusinessError('Wochenstunden zwischen 0 und 80');
  if (!(h.days > 0 && h.days <= 7) || Math.round(h.days * 2) !== h.days * 2)
    throw new BusinessError('Tage je Woche zwischen 0,5 und 7 (halbe Tage möglich)');
}

function checkAppliedOn(v: string | null | undefined) {
  if (!v) return;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new BusinessError('Antragsdatum ungültig', 'bad_date');
  if (v > todayBerlin()) throw new BusinessError('Antragsdatum liegt in der Zukunft', 'bad_date');
}

/** Datum für den gedruckten Antrag: erfasstes Antragsdatum, sonst 5 Tage vor Beginn (Ahmed 28.10.). */
export const applicationDate = (a: { applied_on?: string | null; start_date: string }) =>
  a.applied_on || addDays(a.start_date, -5);

export async function getAbsence(sql: Sql, id: string) {
  const [a] = await sql<(Absence & { employee_name: string })[]>`
    select a.*, a.start_date::text, a.end_date::text, a.applied_on::text, e.last_name || ', ' || e.first_name as employee_name
      from app.absences a join app.employees e on e.id = a.employee_id where a.id = ${id}`;
  return a;
}

/**
 * Büro ändert eine Abwesenheit (Art, Zeitraum, halber Tag, Notiz). Stunden je Einsatz werden neu berechnet
 * (von Hand geänderte Stunden gehen dabei verloren). Altstand steht im Protokoll.
 */
export async function updateAbsence(
  sql: Sql,
  id: string,
  p: {
    kind: AbsenceKind;
    start: string;
    end: string;
    halfDay: boolean;
    note: string | null;
    expectedVersion: number | null;
    allowNoLeave?: boolean;
    allowOverlap?: boolean;
    /** undefined = unverändert, '' / null = leeren */
    appliedOn?: string | null;
    /** undefined = unverändert, null = nach Einsatzplan */
    hours?: { weeklyMinutes: number; days: number } | null;
    siteId?: string | null;
    /** Feiertage im Zeitraum als Feiertagslohn bezahlen (Standard ja) */
    holidayLfz?: boolean;
  },
  actor: string,
) {
  checkAppliedOn(p.appliedOn);
  checkHours(p.hours);
  const a = await getAbsence(sql, id);
  if (!a) throw new BusinessError('Abwesenheit nicht gefunden');
  if (!['beantragt', 'genehmigt'].includes(a.status))
    throw new BusinessError('Abgelehnte oder stornierte Abwesenheiten können nicht geändert werden');
  if (p.expectedVersion !== null && p.expectedVersion !== a.version)
    throw new BusinessError('Die Abwesenheit wurde zwischenzeitlich geändert – bitte neu laden.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.start) || !/^\d{4}-\d{2}-\d{2}$/.test(p.end))
    throw new BusinessError('Datum ungültig');
  if (p.end < p.start) throw new BusinessError('„bis“ liegt vor „von“');
  if (p.halfDay && p.start !== p.end) throw new BusinessError('Halber Tag nur für einen einzelnen Tag');
  if (!(p.kind in ABSENCE_LABEL)) throw new BusinessError('Art ungültig');
  if (
    a.status === 'genehmigt' &&
    !p.allowOverlap &&
    (p.start < a.start_date || p.end > a.end_date || p.kind !== a.kind)
  )
    await assertLeaveOverlap(sql, {
      employeeId: a.employee_id,
      kind: p.kind,
      start: p.start,
      end: p.end,
      excludeAbsenceId: id,
    });
  if (p.kind === 'urlaub' && !p.allowNoLeave) {
    // Rest + bisherige Tage dieser Abwesenheit (sie sind im Rest schon abgezogen, falls Urlaub)
    for (let y = Number(p.start.slice(0, 4)); y <= Number(p.end.slice(0, 4)); y++) {
      const clip = (s: string, e: string) =>
        [s > `${y}-01-01` ? s : `${y}-01-01`, e < `${y}-12-31` ? e : `${y}-12-31`] as const;
      const [ns, ne] = clip(p.start, p.end);
      const newWd = p.hours === undefined ? a.hours_days : (p.hours?.days ?? null);
      const need = await leaveDaysOf(sql, a.employee_id, ns, ne, p.halfDay, newWd);
      if (!need) continue;
      const [os, oe] = clip(a.start_date, a.end_date);
      const old =
        a.kind === 'urlaub' && os <= oe
          ? await leaveDaysOf(sql, a.employee_id, os, oe, a.half_day, a.hours_days)
          : 0;
      // verkürzen/beenden braucht keinen zusätzlichen Anspruch (auch wenn das Konto schon im Minus ist)
      if (need <= old) continue;
      const bal = await leaveBalance(sql, a.employee_id, y);
      if (bal.rest + old < need)
        throw new BusinessError(
          `Kein ausreichender Urlaubsanspruch ${y}: Rest ${String(bal.rest + old).replace('.', ',')} Tage, benötigt ${String(need).replace('.', ',')} Tage`,
          'no_leave',
          { rest: String(bal.rest + old).replace('.', ','), days: String(need).replace('.', ',') },
        );
    }
  }
  await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext(${'abs:' + a.employee_id}))`;
    const [overlap] = await tx`
      select 1 from app.absences
       where employee_id = ${a.employee_id} and id <> ${id} and status in ('beantragt', 'genehmigt')
         and start_date <= ${p.end} and end_date >= ${p.start}`;
    if (overlap) throw new BusinessError('Für diesen Zeitraum gibt es schon eine andere Abwesenheit');
    await tx`update app.absences set kind = ${p.kind}, start_date = ${p.start}, end_date = ${p.end},
               half_day = ${p.halfDay}, note = ${p.note}
               ${p.appliedOn === undefined ? tx`` : tx`, applied_on = ${p.appliedOn || null}`}
               ${p.hours === undefined ? tx`` : tx`, hours_weekly_minutes = ${p.hours?.weeklyMinutes ?? null}, hours_days = ${p.hours?.days ?? null}`}
               ${p.siteId === undefined ? tx`` : tx`, site_id = ${p.siteId || null}`}
               ${p.holidayLfz === undefined ? tx`` : tx`, holiday_lfz = ${p.holidayLfz}`} where id = ${id}`;
    await tx`delete from app.absence_hours where absence_id = ${id}`;
    await tx`insert into app.audit_log (actor, action, entity, entity_id, details)
             values (${actor}, 'update', 'absence', ${id},
                     ${tx.json({ vorher: { kind: a.kind, start: a.start_date, end: a.end_date, half_day: a.half_day, note: a.note, applied_on: a.applied_on ?? null, hours_weekly_minutes: a.hours_weekly_minutes ?? null, hours_days: a.hours_days ?? null, site_id: a.site_id ?? null }, ...(p.allowNoLeave && p.kind === 'urlaub' ? { urlaub_ohne_anspruch: true } : {}) })})`;
  });
  invalidateLeaveWarnings();
  await applyAbsenceHours(sql, id);
}

/** Büro löscht eine falsch erfasste Abwesenheit ganz (samt Stunden je Einsatz). Inhalt steht im Protokoll. */
export async function deleteAbsence(sql: Sql, id: string, actor: string) {
  const a = await getAbsence(sql, id);
  if (!a) return;
  invalidateLeaveWarnings();
  await sql.begin(async (tx) => {
    await tx`delete from app.absence_hours where absence_id = ${id}`;
    await tx`delete from app.absences where id = ${id}`;
    await tx`insert into app.audit_log (actor, action, entity, entity_id, details)
             values (${actor}, 'delete', 'absence', ${id},
                     ${tx.json({ employee_id: a.employee_id, kind: a.kind, start: a.start_date, end: a.end_date, half_day: a.half_day, status: a.status, note: a.note })})`;
  });
}

export async function decideAbsence(
  sql: Sql,
  id: string,
  status: 'genehmigt' | 'abgelehnt' | 'storniert',
  actor: string,
  allowNoLeave = false,
  allowOverlap = false,
) {
  const [a] = await sql<Absence[]>`select * from app.absences where id = ${id}`;
  if (!a) throw new BusinessError('Abwesenheit nicht gefunden');
  const allowed: Record<AbsenceStatus, AbsenceStatus[]> = {
    beantragt: ['genehmigt', 'abgelehnt', 'storniert'],
    genehmigt: ['storniert'],
    abgelehnt: [],
    storniert: [],
  };
  if (a.status === status) return;
  // Genehmigen nur mit ausreichendem Urlaubsanspruch (der Antrag ist im Rest schon als „beantragt“ abgezogen)
  if (status === 'genehmigt' && a.kind === 'urlaub' && !allowNoLeave)
    await assertLeaveLeft(sql, a.employee_id, a.start_date, a.end_date, a.half_day, true, a.hours_days);
  if (status === 'genehmigt' && a.status === 'beantragt' && !allowOverlap)
    await assertLeaveOverlap(sql, {
      employeeId: a.employee_id,
      kind: a.kind,
      start: a.start_date,
      end: a.end_date,
      excludeAbsenceId: id,
    });
  if (!allowed[a.status].includes(status))
    throw new BusinessError(
      `„${ABSENCE_STATUS_LABEL[a.status]}“ kann nicht zu „${ABSENCE_STATUS_LABEL[status]}“ werden`,
    );
  await sql`update app.absences set status = ${status}, decided_by = ${actor}, decided_at = now() where id = ${id} and status = ${a.status}`;
  await sql`insert into app.audit_log (actor, action, entity, entity_id, details) values (${actor}, 'status', 'absence', ${id}, ${sql.json({ status, ...(allowNoLeave && status === 'genehmigt' && a.kind === 'urlaub' ? { urlaub_ohne_anspruch: true } : {}) })})`;
  if (a.kind === 'urlaub') invalidateLeaveWarnings();
  await applyAbsenceHours(sql, id);
}

/**
 * Urlaub nur mit Anspruch: je betroffenem Jahr Rest (Anspruch + Übertrag − genommen − beantragt) ≥ beantragte Tage.
 * `included` = der Antrag ist im Rest schon als „beantragt“ enthalten (beim Genehmigen).
 */
export async function assertLeaveLeft(
  sql: Sql,
  employeeId: string,
  start: string,
  end: string,
  halfDay: boolean,
  included: boolean,
  weeklyDays?: number | string | null,
) {
  for (let y = Number(start.slice(0, 4)); y <= Number(end.slice(0, 4)); y++) {
    const s = start > `${y}-01-01` ? start : `${y}-01-01`;
    const t = end < `${y}-12-31` ? end : `${y}-12-31`;
    const days = await leaveDaysOf(sql, employeeId, s, t, halfDay, weeklyDays);
    if (!days) continue;
    const bal = await leaveBalance(sql, employeeId, y);
    const left = bal.rest + (included ? days : 0);
    if (left < days)
      throw new BusinessError(
        `Kein ausreichender Urlaubsanspruch ${y}: Rest ${String(left).replace('.', ',')} Tage, beantragt ${String(days).replace('.', ',')} Tage`,
        'no_leave',
        { rest: String(left).replace('.', ','), days: String(days).replace('.', ',') },
      );
  }
}

/** Urlaubskonto im Kalenderjahr: Anspruch (anteilig bei Ein-/Austritt), genommen, beantragt, Rest. */
export interface LeaveBalance {
  entitlement: number;
  taken: number;
  requested: number;
  rest: number;
  /** Resturlaub aus dem Vorjahr (nur bei „Resturlaub übertragen“) */
  carried: number;
  /** davon zum 31.03. verfallen (nicht bis dahin genommen) */
  carriedExpired: number;
  /** Stand aus Fortytools übernommen (Stichtag); eigene Abwesenheiten zählen erst danach */
  openingAsOf?: string;
  /** zusätzlicher Urlaub (im Anspruch enthalten, app.leave_extra) */
  extra: number;
  /** ausgezahlte Urlaubstage (Urlaubsabgeltung § 7 Abs. 4 BUrlG, app.leave_payouts) – mindern den Rest */
  paidOut: number;
}

/**
 * Urlaubskonto eines Jahres. Resturlaub verfällt zum 31.12. (Ahmed 30.10., § 7 Abs. 3 S. 1 BUrlG); seit 10.11. zählt
 * auch kein aus Fortytools übernommener Resturlaub des Vorjahres mehr. ACHTUNG (BAG 19.02.2019, 9 AZR 541/15): Verfall nur, wenn der Arbeitgeber
 * rechtzeitig zum Urlaub aufgefordert und auf den Verfall hingewiesen hat – die Anzeige ist nur ein Rechenwert.
 */
export async function leaveBalance(
  sql: Sql,
  employeeId: string,
  year: number,
  /** Vorschau: so rechnen, als ob die Person an diesem Tag austritt (Urlaub danach zählt nicht) */
  exitAt?: string,
): Promise<LeaveBalance> {
  const op = await leaveOpening(sql, employeeId, year);
  if (op && op.taken != null) {
    // Stand aus Fortytools: Anspruch/Resturlaub/genommen bis Stichtag, verfallener Rest so wie dort gerechnet
    const after = await baseBalance(sql, employeeId, year, addDays(op.as_of, 1), exitAt);
    // Anspruch immer selbst gerechnet (30 Tage RTV × Arbeitstage laut Einsatzplanung ÷ 5), nie aus Fortytools;
    // der Fortytools-Anspruch dient nur dazu, den dort verfallenen Resturlaub nachzurechnen
    const entitlement = after.entitlement;
    const ftEntitlement = op.entitlement ?? entitlement;
    // Resturlaub aus dem Vorjahr zählt nicht mehr (Ahmed 10.11.) – auch nicht der aus Fortytools übernommene. Was in
    // Fortytools bis zum Stichtag aus dem Vorjahres-Rest genommen wurde, mindert den Anspruch dieses Jahres nicht.
    const ftCarried = op.carried ?? 0;
    const ftExpired =
      op.available != null ? Math.max(0, ftCarried + ftEntitlement - op.taken - op.available) : 0;
    const fromCarry = Math.min(op.taken, Math.max(0, ftCarried - ftExpired));
    const taken = op.taken - fromCarry + after.taken;
    const paidOut = await leavePaidOutDays(sql, employeeId, year);
    return {
      entitlement,
      taken,
      requested: after.requested,
      rest: entitlement - taken - after.requested - paidOut,
      carried: 0,
      carriedExpired: 0,
      openingAsOf: op.as_of,
      extra: after.extra,
      paidOut,
    };
  }
  const base = await baseBalance(sql, employeeId, year, undefined, exitAt);
  // Resturlaub verfällt zum 31.12. – kein Übertrag ins Folgejahr (Ahmed 30.10.). Nur ein aus Fortytools übernommener
  // Resturlaub (Zweig oben) zählt noch.
  const carried = 0;
  const expired = 0;
  const paidOut = await leavePaidOutDays(sql, employeeId, year);
  const rest = base.entitlement + carried - expired - base.taken - base.requested - paidOut;
  return {
    entitlement: base.entitlement,
    taken: base.taken,
    requested: base.requested,
    rest,
    carried,
    carriedExpired: expired,
    extra: base.extra,
    paidOut,
  };
}

/** Letzter voller Beschäftigungsmonat (1–12) bis `to`: endet `to` nicht am Monatsletzten, zählt der Monat nicht. */
const lastFullMonth = (to: string) => Number(to.slice(5, 7)) - (addDays(to, 1).slice(8) === '01' ? 0 : 1);

/** `countFrom`: Abwesenheiten erst ab diesem Tag zählen (nach einem übernommenen Stand) */
async function baseBalance(sql: Sql, employeeId: string, year: number, countFrom?: string, exitAt?: string) {
  const [e] = await sql<{ entry_date: string; exit_date: string | null }[]>`
    select entry_date, exit_date from app.employees where id = ${employeeId}`;
  if (!e) throw new BusinessError('Mitarbeiter nicht gefunden');
  if (exitAt && (!e.exit_date || exitAt < e.exit_date)) e.exit_date = exitAt;
  const yStart0 = `${year}-01-01`;
  const yEnd = `${year}-12-31`;
  const from = e.entry_date > yStart0 ? e.entry_date : yStart0;
  const to = e.exit_date && e.exit_date < yEnd ? e.exit_date : yEnd;
  // anteilig: volle Beschäftigungsmonate (§ 5 BUrlG vereinfacht), auf halbe Tage gerundet
  // nur volle Beschäftigungsmonate (§ 5 BUrlG): angebrochener Ein- und Austrittsmonat zählen nicht
  // (Ahmed 25.11.: Austritt 07.12. → Dezember zählt nicht)
  const months =
    from > to ? 0 : lastFullMonth(to) - Number(from.slice(5, 7)) + 1 - (from.slice(8) !== '01' ? 1 : 0);
  // Rahmentarifvertrag: 30 Tage bei 5-Tage-Woche für alle (Ahmed 12.10.) – nicht mehr je Mitarbeiter eingetragen
  const full = LEAVE_DAYS_5DAY;
  // Anspruch gilt für 5 Arbeitstage/Woche; je Beschäftigungsmonat anteilig nach den dann gültigen Arbeitstagen
  // (Wechsel im Monat: tageweise gewichtet). Vor einer Änderung erworbener Urlaub bleibt so erhalten.
  let entitlement: number;
  const segs = from <= to ? await leaveDaysPeriods(sql, employeeId, from, to) : [];
  if (segs.every((g) => g.days === 5))
    entitlement =
      from === yStart0 && to === yEnd ? full : Math.round(((full * Math.max(0, months)) / 12) * 2) / 2;
  else {
    const firstFull = from.slice(8) !== '01' ? Number(from.slice(5, 7)) + 1 : Number(from.slice(5, 7));
    let factorSum = 0;
    for (let m = firstFull; m <= lastFullMonth(to); m++) {
      const ms = `${year}-${String(m).padStart(2, '0')}-01`;
      const me = addDays(m === 12 ? `${year + 1}-01-01` : `${year}-${String(m + 1).padStart(2, '0')}-01`, -1);
      let w = 0;
      let n = 0;
      for (const g of segs) {
        const a = g.from > ms ? g.from : ms;
        const b = g.to < me ? g.to : me;
        if (a > b) continue;
        const len =
          Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000) + 1;
        w += (g.days / 5) * len;
        n += len;
      }
      factorSum += n ? w / n : 0;
    }
    entitlement = Math.round(((full * factorSum) / 12) * 2) / 2;
  }
  // Ahmed 26.10.: rein anteilig (Monate × Arbeitstage), ohne Untergrenze gesetzlicher Mindesturlaub (§ 5 BUrlG) –
  // rechtliches Risiko siehe CLAUDE.md.
  // zusätzlicher Urlaub (Ahmed 17.10.) – kommt zum gerechneten Anspruch dazu, wird nicht anteilig gekürzt
  const extra = await leaveExtraDays(sql, employeeId, year);
  entitlement = Math.round((entitlement + extra) * 2) / 2;
  const yStart = countFrom && countFrom > yStart0 ? countFrom : yStart0;
  if (yStart > yEnd || yStart > to) return { entitlement, taken: 0, requested: 0, takenQ1: 0, extra };
  const list = await listAbsences(sql, { employeeId, from: yStart, to: yEnd });
  const inYear = (a: AbsenceRow, until = to) =>
    leaveDaysOf(
      sql,
      employeeId,
      a.start_date < yStart ? yStart : a.start_date,
      a.end_date > until ? until : a.end_date,
      a.half_day,
      a.hours_days,
    );
  let taken = 0;
  let requested = 0;
  let takenQ1 = 0;
  for (const a of list) {
    if (a.kind !== 'urlaub' || a.start_date > to) continue;
    if (a.status === 'genehmigt') {
      taken += await inYear(a);
      if (a.start_date <= `${year}-03-31`)
        takenQ1 += await inYear(a, to < `${year}-03-31` ? to : `${year}-03-31`);
    } else if (a.status === 'beantragt') requested += await inYear(a);
  }
  // Ahmed 18.12.: in der App nachgetragener Urlaub vor dem Fortytools-Stichtag zählt auch – nur die aus dem
  // Fortytools-Zeitbericht übernommenen (ft_import) stecken schon im übernommenen Stand.
  if (countFrom && countFrom > yStart0) {
    const before = addDays(countFrom, -1);
    const until = before < to ? before : to;
    // nur, was nach dem Stichtag eingetragen/genehmigt wurde – davor in der App erfasster Urlaub (Parallelbetrieb)
    // steht auch in Fortytools
    const late = new Set(
      (
        await sql<{ id: string }[]>`
          select id from app.absences
           where employee_id = ${employeeId} and kind = 'urlaub' and not ft_import
             and start_date < ${countFrom} and end_date >= ${yStart0}
             and (status = 'beantragt' or (decided_at at time zone 'Europe/Berlin')::date >= ${countFrom})`
      ).map((r) => r.id),
    );
    const early = late.size
      ? (await listAbsences(sql, { employeeId, from: yStart0, to: until })).filter(
          (a) => late.has(a.id) && a.start_date <= until,
        )
      : [];
    for (const a of early) {
      const d = await leaveDaysOf(
        sql,
        employeeId,
        a.start_date < yStart0 ? yStart0 : a.start_date,
        a.end_date > until ? until : a.end_date,
        a.half_day,
        a.hours_days,
      );
      if (a.status === 'genehmigt') {
        taken += d;
        if (a.start_date <= `${year}-03-31`)
          takenQ1 += await leaveDaysOf(
            sql,
            employeeId,
            a.start_date < yStart0 ? yStart0 : a.start_date,
            [a.end_date, until, `${year}-03-31`].sort()[0]!,
            a.half_day,
            a.hours_days,
          );
      } else if (a.status === 'beantragt') requested += d;
    }
  }
  return { entitlement, taken, requested, takenQ1, extra };
}

export interface LeaveExtra {
  id: string;
  year: number;
  days: number;
  reason: string;
  created_by: string;
  created_at: string;
}

async function leaveExtraDays(sql: Sql, employeeId: string, year: number): Promise<number> {
  const [r] = await sql<{ d: string | null }[]>`
    select sum(days)::text as d from app.leave_extra where employee_id = ${employeeId} and year = ${year}`;
  return r?.d ? Number(r.d) : 0;
}

export async function listLeaveExtra(sql: Sql, employeeId: string): Promise<LeaveExtra[]> {
  const rows = await sql<(Omit<LeaveExtra, 'days'> & { days: string })[]>`
    select id, year, days::text as days, reason, created_by, created_at::text as created_at
      from app.leave_extra where employee_id = ${employeeId} order by year desc, created_at desc`;
  return rows.map((r) => ({ ...r, days: Number(r.days) }));
}

/** Zusätzlichen Urlaub eintragen (Ahmed 17.10.); feste ID je Formular → doppelt absenden legt nichts doppelt an. */
export async function addLeaveExtra(
  sql: Sql,
  p: { id: string; employeeId: string; year: number; days: number; reason: string; actor: string },
) {
  if (
    !Number.isFinite(p.days) ||
    p.days === 0 ||
    Math.abs(p.days) > 60 ||
    Math.round(p.days * 2) !== p.days * 2
  )
    throw new BusinessError('Tage: halbe oder ganze Tage, z. B. 5 oder 2,5 (minus zum Abziehen)');
  if (!Number.isInteger(p.year) || p.year < 2000 || p.year > 2100) throw new BusinessError('Jahr ungültig');
  const reason = p.reason.trim();
  if (!reason) throw new BusinessError('Bitte einen Grund angeben (z. B. Schwerbehinderung § 208 SGB IX)');
  await sql.begin(async (tx) => {
    const r = await tx`
      insert into app.leave_extra (id, employee_id, year, days, reason, created_by)
      values (${p.id}, ${p.employeeId}, ${p.year}, ${p.days}, ${reason}, ${p.actor})
      on conflict (id) do nothing returning id`;
    if (r.length)
      await tx`insert into app.audit_log (actor, action, entity, entity_id, details)
               values (${p.actor}, 'create', 'leave_extra', ${p.id},
                       ${tx.json({ employee_id: p.employeeId, year: p.year, days: p.days, reason })})`;
  });
  invalidateLeaveWarnings();
}

async function leavePaidOutDays(sql: Sql, employeeId: string, year: number): Promise<number> {
  const [r] = await sql<{ d: string | null }[]>`
    select sum(days)::text as d from app.leave_payouts where employee_id = ${employeeId} and leave_year = ${year}`;
  return r?.d ? Number(r.d) : 0;
}

export interface LeavePayout {
  id: string;
  leave_year: number;
  payout_month: string;
  days: number;
  minutes_per_day: number;
  site_id: string | null;
  site_name: string | null;
  note: string | null;
  created_by: string;
  created_at: string;
}

export async function listLeavePayouts(sql: Sql, employeeId: string): Promise<LeavePayout[]> {
  const rows = await sql<(Omit<LeavePayout, 'days'> & { days: string })[]>`
    select p.id, p.leave_year, p.payout_month, p.days::text as days, p.minutes_per_day, p.site_id,
           case when s.id is null then null else s.name || ' (' || s.site_no || ')' end as site_name,
           p.note, p.created_by, p.created_at::text as created_at
      from app.leave_payouts p left join app.sites s on s.id = p.site_id
     where p.employee_id = ${employeeId} order by p.payout_month desc, p.created_at desc`;
  return rows.map((r) => ({ ...r, days: Number(r.days) }));
}

/**
 * Urlaubsabgeltung (§ 7 Abs. 4 BUrlG, Ahmed 25.11.): nicht genommener Urlaub wird bei Austritt ausgezahlt –
 * Tage × Stunden je Tag als Lohnart „Urlaubsabgeltung“ im Abrechnungsmonat, Kosten auf das gewählte Objekt.
 * Mindert den Resturlaub des Urlaubsjahres. Feste ID je Formular → doppelt absenden legt nichts doppelt an.
 */
export async function addLeavePayout(
  sql: Sql,
  p: {
    id: string;
    employeeId: string;
    leaveYear: number;
    month: string;
    days: number;
    minutesPerDay: number;
    siteId: string | null;
    note: string;
    actor: string;
  },
) {
  if (!Number.isFinite(p.days) || p.days <= 0 || p.days > 60 || Math.round(p.days * 2) !== p.days * 2)
    throw new BusinessError('Tage: halbe oder ganze Tage, z. B. 5 oder 2,5');
  if (!Number.isInteger(p.minutesPerDay) || p.minutesPerDay < 1 || p.minutesPerDay > 1440)
    throw new BusinessError('Stunden je Tag: z. B. 8 oder 4,5');
  if (!Number.isInteger(p.leaveYear) || p.leaveYear < 2000 || p.leaveYear > 2100)
    throw new BusinessError('Urlaubsjahr ungültig');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(p.month)) throw new BusinessError('Abrechnungsmonat ungültig');
  const [e] = await sql<{ exit_date: string | null }[]>`
    select exit_date::text from app.employees where id = ${p.employeeId}`;
  if (!e) throw new BusinessError('Mitarbeiter nicht gefunden');
  if (p.siteId) {
    const [s] = await sql`select 1 from app.sites where id = ${p.siteId}`;
    if (!s) throw new BusinessError('Objekt nicht gefunden');
  }
  const note = p.note.trim() || null;
  await sql.begin(async (tx) => {
    const r = await tx`
      insert into app.leave_payouts (id, employee_id, leave_year, payout_month, days, minutes_per_day, site_id, note, created_by)
      values (${p.id}, ${p.employeeId}, ${p.leaveYear}, ${p.month}, ${p.days}, ${p.minutesPerDay}, ${p.siteId},
              ${note}, ${p.actor})
      on conflict (id) do nothing returning id`;
    if (r.length)
      await tx`insert into app.audit_log (actor, action, entity, entity_id, details)
               values (${p.actor}, 'create', 'leave_payout', ${p.id},
                       ${tx.json({
                         employee_id: p.employeeId,
                         leave_year: p.leaveYear,
                         month: p.month,
                         days: p.days,
                         minutes_per_day: p.minutesPerDay,
                         site_id: p.siteId,
                         note,
                       })})`;
  });
  invalidateLeaveWarnings();
}

export async function deleteLeavePayout(sql: Sql, id: string, employeeId: string, actor: string) {
  await sql.begin(async (tx) => {
    const [r] = await tx<
      { leave_year: number; payout_month: string; days: string; minutes_per_day: number }[]
    >`
      delete from app.leave_payouts where id = ${id} and employee_id = ${employeeId}
      returning leave_year, payout_month, days::text as days, minutes_per_day`;
    if (r)
      await tx`insert into app.audit_log (actor, action, entity, entity_id, details)
               values (${actor}, 'delete', 'leave_payout', ${id},
                       ${tx.json({ employee_id: employeeId, ...r, days: Number(r.days) })})`;
  });
  invalidateLeaveWarnings();
}

export async function deleteLeaveExtra(sql: Sql, id: string, employeeId: string, actor: string) {
  await sql.begin(async (tx) => {
    const [r] = await tx<{ year: number; days: string; reason: string }[]>`
      delete from app.leave_extra where id = ${id} and employee_id = ${employeeId}
      returning year, days::text as days, reason`;
    if (r)
      await tx`insert into app.audit_log (actor, action, entity, entity_id, details)
               values (${actor}, 'delete', 'leave_extra', ${id},
                       ${tx.json({ employee_id: employeeId, year: r.year, days: Number(r.days), reason: r.reason })})`;
  });
  invalidateLeaveWarnings();
}

export interface AbsentNow {
  employee_id: string;
  name: string;
  kind: AbsenceKind;
  start_date: string;
  end_date: string;
  half_day: boolean;
  sites: string[];
}

type Frag = ReturnType<Sql>;

/**
 * Objektleitung: Ist die Person im Zeitraum an einem ihrer Objekte eingeplant (wiederkehrender Einsatz oder
 * Vertretung)? Grundlage für Abwesenheiten – Krankheit/Urlaub nur von Leuten, die bei ihr eingeplant sind, nicht von
 * allen, die irgendwann dem Objekt zugeordnet wurden (Ahmed 09.10.).
 */
export const plannedAtSites = (
  sql: Sql,
  emp: Frag,
  siteIds: string[],
  from: Frag | string,
  to: Frag | string,
) =>
  sql`(exists (select 1 from app.shift_plans p
                where p.employee_id = ${emp} and p.site_id = any(${siteIds}::uuid[])
                  and p.valid_from <= ${to}::date and (p.valid_until is null or p.valid_until >= ${from}::date))
       or exists (select 1 from app.shift_exceptions x join app.shift_plans p on p.id = x.shift_plan_id
                   where x.substitute_employee_id = ${emp} and p.site_id = any(${siteIds}::uuid[])
                     and x.work_date between ${from}::date and ${to}::date))`;

/**
 * Abwesend im Zeitraum (genehmigt) – für „heute abwesend“ und „demnächst“ (z. B. Urlaub eine Woche vorher). Mit den
 * Objekten der Person; `siteIds` begrenzt auf Mitarbeitende, die während der Abwesenheit an diesen Objekten eingeplant
 * sind (Objektleitung: nur eigene Leute, Objekte nur die eigenen).
 * Art wird angezeigt (auch „krank“ – Vorgesetzte dürfen die Arbeitsunfähigkeit kennen, die Diagnose wird nie erfasst).
 */
export async function absentBetween(sql: Sql, from: string, to: string, siteIds: string[] | null) {
  const sites =
    siteIds === null
      ? sql`coalesce((select array_agg(s.name order by s.name) from app.employee_sites es
                       join app.sites s on s.id = es.site_id where es.employee_id = e.id), '{}')`
      : sql`coalesce((select array_agg(distinct s.name) from app.shift_plans p join app.sites s on s.id = p.site_id
                       where p.employee_id = e.id and p.site_id = any(${siteIds}::uuid[])
                         and p.valid_from <= least(a.end_date, ${to}::date)
                         and (p.valid_until is null or p.valid_until >= greatest(a.start_date, ${from}::date))), '{}')`;
  const rows = await sql<AbsentNow[]>`
    select a.employee_id, e.first_name || ' ' || e.last_name as name, a.kind, a.start_date::text,
           a.end_date::text, a.half_day, ${sites} as sites
      from app.absences a join app.employees e on e.id = a.employee_id
     where a.status = 'genehmigt' and a.start_date <= ${to} and a.end_date >= ${from}
       and ${
         siteIds === null
           ? sql`true`
           : plannedAtSites(
               sql,
               sql`e.id`,
               siteIds,
               sql`greatest(a.start_date, ${from}::date)`,
               sql`least(a.end_date, ${to}::date)`,
             )
       }
     order by a.start_date, e.last_name`;
  return mergeAbsent(rows);
}

/** Nur Wochenende/Feiertage zwischen zwei Tagen (ausschließlich) → gilt als durchgehend. */
function onlyFreeDaysBetween(end: string, start: string): boolean {
  for (let d = addDays(end, 1); d < start; d = addDays(d, 1))
    if (isoWeekday(d) < 6 && !holidayName(d)) return false;
  return true;
}

/**
 * Lückenlose Abwesenheiten gleicher Art einer Person zu einem Eintrag zusammenfassen (Ahmed 20.10.: „Krank bis 22.10.,
 * 23.10., 24.10.–02.11.“ erschien dreimal) – auch über Wochenende/Feiertage hinweg. Nur Anzeige, Daten bleiben getrennt.
 */
export function mergeAbsent(rows: AbsentNow[]): AbsentNow[] {
  const sorted = [...rows].sort(
    (a, b) =>
      a.employee_id.localeCompare(b.employee_id) ||
      a.kind.localeCompare(b.kind) ||
      a.start_date.localeCompare(b.start_date),
  );
  const out: AbsentNow[] = [];
  for (const r of sorted) {
    const prev = out.at(-1);
    if (
      prev &&
      prev.employee_id === r.employee_id &&
      prev.kind === r.kind &&
      (r.start_date <= prev.end_date || onlyFreeDaysBetween(prev.end_date, r.start_date))
    ) {
      if (r.end_date > prev.end_date) prev.end_date = r.end_date;
      prev.half_day = false;
      prev.sites = [...new Set([...prev.sites, ...r.sites])];
    } else out.push({ ...r, sites: [...r.sites] });
  }
  return out.sort((a, b) => a.start_date.localeCompare(b.start_date) || a.name.localeCompare(b.name));
}

/** Wer ist am Tag abwesend (genehmigt)? */
export const absentOn = (sql: Sql, day: string, siteIds: string[] | null) =>
  absentBetween(sql, day, day, siteIds);

/**
 * Vorschau Urlaub bei Austritt zum Ende des laufenden Monats (Ahmed 22.10.): Anspruch anteilig (§ 5 BUrlG),
 * genommen bis dahin, Rest. Rest > 0 = Abgeltung (§ 7 Abs. 4 BUrlG), Rest < 0 = zu viel genommen – zurückfordern
 * geht in der Regel nicht (§ 5 Abs. 3 BUrlG), deshalb vorher planen.
 */
/** Aufschlüsselung des Urlaubsanspruchs je vollem Beschäftigungsmonat (zum Nachvollziehen). */
export async function leaveBreakdown(sql: Sql, employeeId: string, year: number, until?: string) {
  const [e] = await sql<{ entry_date: string; exit_date: string | null; days_auto: boolean }[]>`
    select entry_date::text, exit_date::text, days_auto from app.employees where id = ${employeeId}`;
  if (!e) return null;
  const yS = `${year}-01-01`;
  const yE = `${year}-12-31`;
  let end = e.exit_date && e.exit_date < yE ? e.exit_date : yE;
  if (until && until < end) end = until;
  const from = e.entry_date > yS ? e.entry_date : yS;
  if (from > end) return { auto: e.days_auto, months: [] };
  const segs = await leaveDaysPeriods(sql, employeeId, from, end);
  const firstFull = from.slice(8) !== '01' ? Number(from.slice(5, 7)) + 1 : Number(from.slice(5, 7));
  const months: { month: string; days: number; leave: number; weekdays: string }[] = [];
  const WD = ['', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
  for (let m = firstFull; m <= lastFullMonth(end); m++) {
    const ms = `${year}-${String(m).padStart(2, '0')}-01`;
    const me = addDays(m === 12 ? `${year + 1}-01-01` : `${year}-${String(m + 1).padStart(2, '0')}-01`, -1);
    let w = 0;
    let n = 0;
    for (const g of segs) {
      const a = g.from > ms ? g.from : ms;
      const b = g.to < me ? g.to : me;
      if (a > b) continue;
      const len = Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000) + 1;
      w += g.days * len;
      n += len;
    }
    const days = n ? Math.round((w / n) * 100) / 100 : 0;
    const wds = e.days_auto
      ? (
          await sql<{ wd: number }[]>`
            select distinct weekday as wd from app.shift_plans
             where employee_id = ${employeeId} and valid_from <= ${me} and (valid_until is null or valid_until >= ${ms})
               and coalesce(recurrence, 'woechentlich') <> 'einmalig' order by 1`
        )
          .map((r) => WD[Number(r.wd)])
          .join(' ')
      : '';
    months.push({
      month: ms.slice(0, 7),
      days,
      leave: Math.round(((LEAVE_DAYS_5DAY * days) / 5 / 12) * 100) / 100,
      weekdays: wds,
    });
  }
  return { auto: e.days_auto, months };
}

export async function leaveExitPreview(sql: Sql, employeeId: string, exitAt?: string) {
  const today = todayBerlin();
  const [y, m] = today.split('-').map(Number) as [number, number];
  let at = exitAt ?? addDays(m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`, -1);
  const [e] = await sql<{ entry_date: string; exit_date: string | null }[]>`
    select entry_date::text, exit_date::text from app.employees where id = ${employeeId}`;
  if (!e) return null;
  const fixed = !exitAt && !!e.exit_date && e.exit_date >= `${y}-01-01`;
  if (fixed) at = e.exit_date!;
  if (e.entry_date > at || (e.exit_date && e.exit_date < `${at.slice(0, 4)}-01-01`)) return null;
  const b = await leaveBalance(sql, employeeId, Number(at.slice(0, 4)), at);
  const yEnd = at.slice(0, 4) + '-12-31';
  const later = await sql<
    { start_date: string; end_date: string; half_day: boolean; hours_days: string | null }[]
  >`
    select start_date::text, end_date::text, half_day, hours_days::text from app.absences
     where employee_id = ${employeeId} and kind = 'urlaub'
       and status in ('genehmigt', 'beantragt') and end_date > ${at} and start_date <= ${yEnd}
     order by start_date`;
  // Urlaubstage nach dem Austrittstag (zählen nicht, z. B. 12.11.–04.12. bei Austritt 23.11.)
  let laterDays = 0;
  let laterUntil: string | null = null;
  for (const r of later) {
    const from = r.start_date > at ? r.start_date : addDays(at, 1);
    const to = r.end_date < yEnd ? r.end_date : yEnd;
    laterDays += await leaveDaysOf(sql, employeeId, from, to, r.half_day, r.hours_days);
    if (!laterUntil || to > laterUntil) laterUntil = to;
  }
  return {
    at,
    fixed,
    ...b,
    laterLeave: later.length,
    laterDays: Math.round(laterDays * 100) / 100,
    laterUntil,
  };
}
