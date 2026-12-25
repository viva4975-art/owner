import { sollMinutesFor } from '../domain/time/soll.js';
import type { Sql, Tx } from '../db/client.js';
import { todayBerlin } from '../domain/invoice/calc.js';
import { addDays } from '../domain/time/holidays.js';
import { BusinessError } from './errors.js';

/*
 * Wochenstunden mit Verlauf (Ahmed 07.10.: „kann sich ändern, alte und neue sehen“). Jede Änderung ist ein Eintrag
 * „gültig ab“ in app.employee_hours (nur anhängen; für denselben Tag gilt der zuletzt erfasste Eintrag).
 * employees.weekly_hours ist immer der heute gültige Wert – Änderungen in der Zukunft übernimmt applyDueHours().
 */
export interface HoursRow {
  id: string;
  valid_from: string;
  weekly_hours: string | null;
  /** Arbeitstage pro Woche ab diesem Tag (leer = unverändert) */
  days_per_week: string | null;
  note: string | null;
  recorded_by: string;
  recorded_at: Date;
}

/** Verlauf, neueste zuerst; je Stichtag nur der zuletzt erfasste Eintrag. */
export async function hoursHistory(sql: Sql | Tx, employeeId: string) {
  return sql<HoursRow[]>`
    select distinct on (valid_from) id, valid_from::text, weekly_hours::text, days_per_week::text, note, recorded_by, recorded_at
      from app.employee_hours where employee_id = ${employeeId}
     order by valid_from desc, recorded_at desc`;
}

/** Gültige Wochenstunden je Abschnitt im Zeitraum [from, to]. */
export async function hoursPeriods(sql: Sql, employeeId: string, from: string, to: string) {
  const hist = (await hoursHistory(sql, employeeId)).slice().reverse(); // aufsteigend
  const out: { from: string; to: string; hours: number | null }[] = [];
  if (!hist.length) {
    const [e] = await sql<
      { h: string | null }[]
    >`select weekly_hours::text as h from app.employees where id = ${employeeId}`;
    return [{ from, to, hours: e?.h != null ? Number(e.h) : null }];
  }
  for (let i = 0; i < hist.length; i++) {
    const s = hist[i]!.valid_from;
    const next = hist[i + 1]?.valid_from;
    const segFrom = i === 0 || s < from ? from : s; // vor dem ersten Eintrag gilt der erste
    const segTo = next && addDays(next, -1) < to ? addDays(next, -1) : to;
    if (segFrom > segTo) continue;
    out.push({
      from: segFrom,
      to: segTo,
      hours: hist[i]!.weekly_hours != null ? Number(hist[i]!.weekly_hours) : null,
    });
  }
  return out;
}

/**
 * Arbeitstage pro Woche je Abschnitt im Zeitraum [from, to]. Einträge ohne Tage übernehmen den vorigen Wert,
 * vor dem ersten Eintrag mit Tagen gilt 5 (bzw. der Wert am Mitarbeiter, wenn es gar keinen Verlauf gibt).
 */
export async function daysPeriods(sql: Sql | Tx, employeeId: string, from: string, to: string) {
  // je Stichtag der zuletzt erfasste Eintrag MIT Arbeitstagen (ein späterer Eintrag nur mit Stunden am selben Tag
  // darf die Tage nicht verdecken)
  const withDays = await sql<HoursRow[]>`
    select distinct on (valid_from) id, valid_from::text, weekly_hours::text, days_per_week::text, note, recorded_by, recorded_at
      from app.employee_hours where employee_id = ${employeeId} and days_per_week is not null
     order by valid_from asc, recorded_at desc`;
  if (!withDays.length) {
    const [e] = await sql<
      { d: string }[]
    >`select days_per_week::text as d from app.employees where id = ${employeeId}`;
    return [{ from, to, days: e ? Number(e.d) : 5 }];
  }
  const out: { from: string; to: string; days: number }[] = [];
  let cur = 5;
  let segStart = from;
  for (const h of withDays) {
    const d = Number(h.days_per_week);
    if (h.valid_from <= from) {
      cur = d;
      continue;
    }
    if (h.valid_from > to) break;
    out.push({ from: segStart, to: addDays(h.valid_from, -1), days: cur });
    segStart = h.valid_from;
    cur = d;
  }
  out.push({ from: segStart, to, days: cur });
  return out.filter((s) => s.from <= s.to);
}

/** Soll-Minuten = je Abschnitt Wochenstunden × 4,33 je Monat (anteilig). null, wenn nirgends Stunden hinterlegt sind. */
export async function sollMinutes(sql: Sql, employeeId: string, from: string, to: string) {
  if (from > to) return 0;
  const segs = await hoursPeriods(sql, employeeId, from, to);
  if (segs.every((s) => s.hours == null)) return null;
  return segs.reduce((a, s) => a + sollMinutesFor(s.hours ?? 0, s.from, s.to), 0);
}

/**
 * Änderung der Wochenstunden festhalten (in derselben Transaktion wie das Speichern des Mitarbeiters).
 * Gültig ab heute oder in der Vergangenheit → employees.weekly_hours wird gesetzt; in der Zukunft → erst ab dem Tag.
 */
export async function recordHoursChange(
  tx: Sql | Tx,
  employeeId: string,
  hours: number | null,
  validFrom: string,
  actor: string,
  note: string | null = null,
  daysPerWeek: number | null = null,
) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(validFrom)) throw new BusinessError('„Gültig ab“ ist kein Datum');
  await tx`insert into app.employee_hours (employee_id, valid_from, weekly_hours, days_per_week, note, recorded_by)
          values (${employeeId}, ${validFrom}, ${hours}, ${daysPerWeek}, ${note}, ${actor})`;
  await applyDueHours(tx, employeeId);
}

/** employees.weekly_hours auf den heute gültigen Wert setzen (beim Start, stündlich und nach jeder Änderung). */
export async function applyDueHours(sql: Sql | Tx, employeeId?: string) {
  const today = todayBerlin();
  const r = await sql`
    with cur as (
      select distinct on (employee_id) employee_id, weekly_hours
        from app.employee_hours
       where valid_from <= ${today} and ${employeeId ? sql`employee_id = ${employeeId}` : sql`true`}
       order by employee_id, valid_from desc, recorded_at desc)
    update app.employees e set weekly_hours = cur.weekly_hours, version = e.version + 1, updated_at = now()
      from cur where cur.employee_id = e.id and e.weekly_hours is distinct from cur.weekly_hours
    returning e.id`;
  // Arbeitstage: zuletzt gültiger Eintrag mit Tagen
  const d = await sql`
    with cur as (
      select distinct on (employee_id) employee_id, days_per_week
        from app.employee_hours
       where valid_from <= ${today} and days_per_week is not null
         and ${employeeId ? sql`employee_id = ${employeeId}` : sql`true`}
       order by employee_id, valid_from desc, recorded_at desc)
    update app.employees e set days_per_week = cur.days_per_week, version = e.version + 1, updated_at = now()
      from cur where cur.employee_id = e.id and e.days_per_week is distinct from cur.days_per_week
    returning e.id`;
  return r.length + d.length;
}

/**
 * Arbeitstage je Woche aus der Einsatzplanung eines Zeitraums (Ahmed 12.10.: „je nachdem, wie viele Tage er eingesetzt
 * ist“): je Wochentag mit eigenem Einsatz 1 Tag (alle 2 Wochen = ½, monatlich ≈ ¼), gleiche Wochentage an mehreren
 * Objekten zählen einmal; auf halbe Tage gerundet, höchstens 6. Ohne Einsatz → null.
 */
export async function plannedDaysPerWeek(sql: Sql | Tx, employeeId: string, from: string, to: string) {
  const rows = await sql<{ weekday: number; recurrence: string | null; every: number | null }[]>`
    select weekday, recurrence, every from app.shift_plans
     where employee_id = ${employeeId} and valid_from <= ${to} and (valid_until is null or valid_until >= ${from})
       and coalesce(recurrence, 'woechentlich') <> 'einmalig'`;
  if (!rows.length) return null;
  const perDay = new Map<number, number>();
  for (const r of rows) {
    const every = Math.max(1, Number(r.every ?? 1));
    const w = r.recurrence === 'monatlich' ? 12 / 52 / every : 1 / every;
    perDay.set(Number(r.weekday), Math.max(perDay.get(Number(r.weekday)) ?? 0, w));
  }
  const sum = [...perDay.values()].reduce((a, b) => a + b, 0);
  return Math.min(6, Math.max(0.5, Math.round(sum * 2) / 2));
}

interface PlanDayRow {
  weekday: number;
  recurrence: string | null;
  every: number | null;
  valid_from: string;
  valid_until: string | null;
}

/** Alle wiederkehrenden Einsätze einer Person (einmal je Berechnung geladen statt je Monat). */
const planDayRows = (sql: Sql | Tx, employeeId: string) => sql<PlanDayRow[]>`
  select weekday, recurrence, every, valid_from::text, valid_until::text from app.shift_plans
   where employee_id = ${employeeId} and coalesce(recurrence, 'woechentlich') <> 'einmalig'`;

/**
 * Arbeitstage/Woche eines Monats für den Urlaub (Ahmed 25.11.: anteilig): je Kalendertag die an diesem Tag geltenden
 * Wochentage mit Einsatz (alle n Wochen = 1/n, monatlich ≈ ¼), Durchschnitt über die Tage des Monats. So zählt ein
 * Wechsel der Wochentage mitten im Monat nur anteilig (bis 15. Mo/Mi/Fr, danach Di/Do = ≈ 2,5 statt 5).
 */
export async function monthDaysPerWeek(
  sql: Sql | Tx,
  employeeId: string,
  from: string,
  to: string,
  plans?: PlanDayRow[],
) {
  const all = plans ?? (await planDayRows(sql, employeeId));
  const rows = all.filter((r) => r.valid_from <= to && (!r.valid_until || r.valid_until >= from));
  if (!rows.length) return null;
  // Tage vor dem ersten bzw. nach dem letzten Einsatz überhaupt zählen nicht mit (wie Monate ohne Einsatz)
  const a = all.reduce((m, r) => (r.valid_from < m ? r.valid_from : m), all[0]!.valid_from);
  const open = all.some((r) => !r.valid_until);
  const b = all.reduce<string>((m, r) => (r.valid_until && r.valid_until > m ? r.valid_until : m), '');
  const lo = a > from ? a : from;
  const hi = !open && b && b < to ? b : to;
  let sum = 0;
  let n = 0;
  for (let d = lo; d <= hi; d = addDays(d, 1)) {
    n++;
    // an diesem Tag geltende Wochentage (je Wochentag der höchste Anteil) = Arbeitstage/Woche an diesem Tag
    const per = new Map<number, number>();
    for (const r of rows) {
      if (r.valid_from > d || (r.valid_until && r.valid_until < d)) continue;
      const every = Math.max(1, Number(r.every ?? 1));
      const w = r.recurrence === 'monatlich' ? 12 / 52 / every : 1 / every;
      per.set(Number(r.weekday), Math.max(per.get(Number(r.weekday)) ?? 0, w));
    }
    for (const w of per.values()) sum += w;
  }
  if (!n) return null;
  return Math.min(7, Math.round((sum / n) * 100) / 100);
}

/**
 * Arbeitstage je Abschnitt für den Urlaub: von Hand in den Stammdaten gesetzt (`days_auto = false`) → Verlauf wie
 * bisher; sonst je Kalendermonat aus der Einsatzplanung (Monat ohne Einsatz = wie der nächstgelegene geplante Monat, ganz ohne Einsatz 5).
 */
/** Arbeitstage/Woche für den Urlaubsanspruch; im Ruhenszeitraum 0 (kein Urlaub, BAG 9 AZR 315/17, Ahmed 24.11.) */
export async function leaveDaysPeriods(sql: Sql | Tx, employeeId: string, from: string, to: string) {
  const segs = await leaveDaysPeriodsRaw(sql, employeeId, from, to);
  if (!segs.length) return segs;
  const rest = await sql<{ start_date: string; end_date: string }[]>`
    select start_date::text, end_date::text from app.employee_rest_periods
     where employee_id = ${employeeId} and start_date <= ${to} and end_date >= ${from} order by start_date`;
  if (!rest.length) return segs;
  const out: { from: string; to: string; days: number }[] = [];
  for (const g of segs) {
    let cur = g.from;
    for (const r of rest) {
      if (r.end_date < cur || r.start_date > g.to) continue;
      if (r.start_date > cur) out.push({ from: cur, to: addDays(r.start_date, -1), days: g.days });
      const e = r.end_date < g.to ? r.end_date : g.to;
      out.push({ from: r.start_date > cur ? r.start_date : cur, to: e, days: 0 });
      cur = addDays(e, 1);
    }
    if (cur <= g.to) out.push({ from: cur, to: g.to, days: g.days });
  }
  return out;
}

async function leaveDaysPeriodsRaw(sql: Sql | Tx, employeeId: string, from: string, to: string) {
  if (from > to) return [];
  const [e] = await sql<
    { days_auto: boolean }[]
  >`select days_auto from app.employees where id = ${employeeId}`;
  if (e && !e.days_auto) return daysPeriods(sql, employeeId, from, to);
  const plans = await planDayRows(sql, employeeId);
  const months: { from: string; to: string; days: number | null }[] = [];
  let ms = `${from.slice(0, 7)}-01`;
  while (ms <= to) {
    const [y, m] = ms.split('-').map(Number) as [number, number];
    const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
    const me = addDays(next, -1);
    months.push({
      from: ms < from ? from : ms,
      to: me > to ? to : me,
      days: await monthDaysPerWeek(sql, employeeId, ms, me, plans),
    });
    ms = next;
  }
  // Monat ohne Einsatz (Plan fängt später an, Lücke, Schulferien): wie der nächstgelegene geplante Monat – vorher
  // der erste geplante, danach der letzte (Ahmed 26.10.: „2× wöchentlich hat 25,5 Tage?“). Ganz ohne Einsatz: 5.
  // Wer vorher wirklich mehr Tage gearbeitet hat, bekommt die Arbeitstage fest in den Stammdaten.
  const first = months.find((x) => x.days !== null);
  let last: number | null = first ? first.days : null;
  const out: { from: string; to: string; days: number }[] = [];
  for (const x of months) {
    if (x.days !== null) last = x.days;
    const days = x.days ?? last ?? 5;
    const prev = out[out.length - 1];
    if (prev && prev.days === days && addDays(prev.to, 1) === x.from) prev.to = x.to;
    else out.push({ from: x.from, to: x.to, days });
  }
  return out;
}
