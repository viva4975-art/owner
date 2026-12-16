/**
 * Zyklische Arbeiten (Ahmed 16.12., Vorlage Gemeinde Gräfelfing): Liste zum Abzeichnen je Kunde oder Objekt.
 * Termine immer am n-ten Wochentag des Monats (Standard: erster Freitag). Fällt der Tag auf einen Feiertag, eine
 * Schließzeit des Objekts oder – wenn gewünscht – in die Schulferien, gilt derselbe Wochentag eine Woche später;
 * rutscht er dadurch in den nächsten Monat, entfällt der Termin in diesem Monat (z. B. August bei Schulen).
 */
import { randomUUID } from 'node:crypto';
import type { Sql } from '../db/client.js';
import { formatDateDe, todayBerlin } from '../domain/invoice/calc.js';
import { addDays, holidayName, isoWeekday, type HolidayRegion } from '../domain/time/holidays.js';
import { schoolHoliday } from '../domain/time/school-holidays.js';
import { FormDoc } from '../pdf/form-doc.js';
import { siteRegions } from './branches.js';
import { BusinessError } from './errors.js';
import { getSeller } from './masterdata.js';

export const WEEKDAYS = ['', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag'];
export const NTH = ['', 'erster', 'zweiter', 'dritter', 'vierter', 'letzter'];
const MONTHS = [
  'Januar',
  'Februar',
  'März',
  'April',
  'Mai',
  'Juni',
  'Juli',
  'August',
  'September',
  'Oktober',
  'November',
  'Dezember',
];
export const MONTH_NAMES = MONTHS;

export interface CyclicRule {
  weekday: number; // 1 = Mo … 5 = Fr
  nth: number; // 1–4, 5 = letzter
  skipSchool: boolean;
  skipMonths: number[]; // 1–12
}

export interface CyclicSheet extends CyclicRule {
  customerId: string;
  siteId: string | null;
  tasks: string;
}

/** n-ter Wochentag im Monat (JJJJ-MM). */
function nthWeekday(ym: string, weekday: number, nth: number): string {
  const first = `${ym}-01`;
  const shift = (weekday - isoWeekday(first) + 7) % 7;
  let d = addDays(first, shift);
  if (nth === 5) {
    while (addDays(d, 7).slice(0, 7) === ym) d = addDays(d, 7);
    return d;
  }
  return addDays(d, (nth - 1) * 7);
}

function nextMonth(ym: string): string {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

export interface CyclicDate {
  month: string;
  date: string | null;
  /** warum verschoben bzw. entfallen */
  note?: string | undefined;
}

/** Termine für `months` Monate ab `from` (JJJJ-MM). */
export function cyclicDates(
  rule: CyclicRule,
  from: string,
  months: number,
  o: { region?: HolidayRegion; closures?: { f: string; t: string }[] } = {},
): CyclicDate[] {
  const out: CyclicDate[] = [];
  let ym = from;
  for (let i = 0; i < months; i++, ym = nextMonth(ym)) {
    const m = Number(ym.slice(5, 7));
    if (rule.skipMonths.includes(m)) continue;
    let d = nthWeekday(ym, rule.weekday, rule.nth);
    const reasons: string[] = [];
    for (let k = 0; k < 6; k++) {
      const hol = holidayName(d, o.region);
      const sch = rule.skipSchool ? schoolHoliday(d) : undefined;
      const cl = (o.closures ?? []).some((c) => c.f <= d && d <= c.t);
      if (!hol && !sch && !cl) break;
      reasons.push(hol ?? sch ?? 'Schließzeit');
      // „letzter“ Wochentag: eine Woche früher statt später, damit er im Monat bleibt
      d = addDays(d, rule.nth === 5 ? -7 : 7);
    }
    const blocked =
      holidayName(d, o.region) ||
      (rule.skipSchool && schoolHoliday(d)) ||
      (o.closures ?? []).some((c) => c.f <= d && d <= c.t);
    if (d.slice(0, 7) !== ym || blocked) {
      out.push({ month: ym, date: null, note: reasons[0] ? `entfällt (${reasons[0]})` : 'entfällt' });
      continue;
    }
    out.push({
      month: ym,
      date: d,
      note: reasons.length ? `verschoben (${reasons[0]})` : undefined,
    });
  }
  return out;
}

const DEFAULTS: CyclicRule = { weekday: 5, nth: 1, skipSchool: false, skipMonths: [] };

export async function getCyclicSheet(
  sql: Sql,
  customerId: string,
  siteId: string | null,
): Promise<CyclicSheet> {
  const [r] = await sql<
    { tasks: string; weekday: number; nth: number; skip_school: boolean; skip_months: number[] }[]
  >`select tasks, weekday, nth, skip_school, skip_months from app.cyclic_sheets
     where customer_id = ${customerId} and site_id is not distinct from ${siteId}`;
  return r
    ? {
        customerId,
        siteId,
        tasks: r.tasks,
        weekday: r.weekday,
        nth: r.nth,
        skipSchool: r.skip_school,
        skipMonths: r.skip_months ?? [],
      }
    : { customerId, siteId, tasks: '', ...DEFAULTS };
}

export function parseCyclicInput(b: Record<string, unknown>): CyclicRule & { tasks: string } {
  const num = (v: unknown, lo: number, hi: number, def: number) => {
    const n = Number(v);
    return Number.isInteger(n) && n >= lo && n <= hi ? n : def;
  };
  const arr = (v: unknown) => (Array.isArray(v) ? v : v === undefined ? [] : [v]);
  const tasks = String(b.aufgaben ?? '')
    .replace(/\r/g, '')
    .split('\n')
    .map((l) => l.trimEnd())
    .join('\n')
    .trim();
  if (tasks.length > 4000) throw new BusinessError('Aufgaben: höchstens 4000 Zeichen');
  return {
    tasks,
    weekday: num(b.wochentag, 1, 5, 5),
    nth: num(b.woche, 1, 5, 1),
    skipSchool: b.schulferien === 'on' || b.schulferien === '1',
    skipMonths: [
      ...new Set(
        arr(b.ohne_monat)
          .map((x) => Number(x))
          .filter((x) => x >= 1 && x <= 12),
      ),
    ].sort((a, b) => a - b),
  };
}

export async function saveCyclicSheet(
  sql: Sql,
  customerId: string,
  siteId: string | null,
  v: CyclicRule & { tasks: string },
  actor: string,
) {
  if (siteId) {
    const [s] = await sql`select 1 from app.sites where id = ${siteId} and customer_id = ${customerId}`;
    if (!s) throw new BusinessError('Objekt gehört nicht zu diesem Kunden');
  }
  await sql.begin(async (tx) => {
    const [old] = await tx<{ id: string }[]>`
      select id from app.cyclic_sheets where customer_id = ${customerId} and site_id is not distinct from ${siteId}
      for update`;
    if (old)
      await tx`update app.cyclic_sheets set tasks = ${v.tasks}, weekday = ${v.weekday}, nth = ${v.nth},
                 skip_school = ${v.skipSchool}, skip_months = ${v.skipMonths}::smallint[],
                 updated_by = ${actor}, updated_at = now() where id = ${old.id}`;
    else
      await tx`insert into app.cyclic_sheets (id, customer_id, site_id, tasks, weekday, nth, skip_school,
                 skip_months, updated_by)
               values (${randomUUID()}, ${customerId}, ${siteId}, ${v.tasks}, ${v.weekday}, ${v.nth},
                 ${v.skipSchool}, ${v.skipMonths}::smallint[], ${actor})`;
  });
}

export function ruleLabel(r: CyclicRule): string {
  return `immer ${NTH[r.nth]} ${WEEKDAYS[r.weekday]} im Monat`;
}

/** PDF zum Drucken: Kopf mit Logo, Kunde/Objekt, je Termin ein Block Datum | Arbeiten | Erledigt? | Unterschrift. */
export async function cyclicPdf(
  sql: Sql,
  p: { customerId: string; siteId: string | null; from: string; months: number } & CyclicRule & {
      tasks: string;
    },
): Promise<{ pdf: Uint8Array; name: string }> {
  const [cu] = await sql<
    {
      name: string;
      customer_no: string | null;
      street: string | null;
      postal_code: string | null;
      city: string | null;
      region: HolidayRegion | null;
    }[]
  >`select c.name, c.customer_no, c.street, c.postal_code, c.city, b.region
      from app.customers c left join app.branches b on b.id = c.branch_id where c.id = ${p.customerId}`;
  if (!cu) throw new BusinessError('Kunde nicht gefunden');
  let site: { name: string; site_no: string; addr: string } | null = null;
  let region: HolidayRegion = cu.region === 'BW' ? 'BW' : 'BY';
  let closures: { f: string; t: string }[] = [];
  if (p.siteId) {
    const [s] = await sql<
      {
        name: string;
        site_no: string;
        street: string | null;
        postal_code: string | null;
        city: string | null;
      }[]
    >`select name, site_no, street, postal_code, city from app.sites where id = ${p.siteId}`;
    if (!s) throw new BusinessError('Objekt nicht gefunden');
    site = {
      name: s.name,
      site_no: s.site_no,
      addr: [s.street, [s.postal_code, s.city].filter(Boolean).join(' ')].filter(Boolean).join(', '),
    };
    region = (await siteRegions(sql)).get(p.siteId) ?? 'BY';
    closures = await sql<{ f: string; t: string }[]>`
      select date_from::text as f, date_to::text as t from app.site_closures where site_id = ${p.siteId}`;
  }
  const lines = p.tasks
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length)
    throw new BusinessError('Bitte die zyklischen Arbeiten eintragen (eine Zeile je Bereich)');
  const dates = cyclicDates(p, p.from, p.months, { region, closures }).filter((d) => d.date);
  if (!dates.length) throw new BusinessError('Im gewählten Zeitraum gibt es keinen Termin');
  const seller = await getSeller(sql);
  const ref = site ? site.site_no : (cu.customer_no ?? 'Kunde');
  const doc = await FormDoc.create({
    title: 'Zyklische Arbeiten',
    sideRef: `Zyklische Arbeiten · ${ref}`,
    date: todayBerlin(),
    author: seller.legalName,
    pageNumbers: true,
  });
  const last = dates[dates.length - 1]!.month;
  const span = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
  doc.title('ZYKLISCHE ARBEITEN', `${span(p.from)} – ${span(last)}`);
  const kv: { k: string; v: string; strong?: boolean }[] = [
    { k: 'Kunde', v: `${cu.name}${cu.customer_no ? ` (${cu.customer_no})` : ''}`, strong: true },
  ];
  if (site) {
    kv.push({ k: 'Objekt', v: `${site.name} (${site.site_no})` });
    if (site.addr) kv.push({ k: 'Adresse', v: site.addr });
  }
  kv.push({ k: 'Termin', v: ruleLabel(p) + (p.skipSchool ? ', außerhalb der Schulferien' : '') });
  doc.kvBox(kv);
  doc.table(
    [
      { label: 'Datum', width: 78 },
      { label: 'Zyklische Arbeiten', width: 250 },
      { label: 'Erledigt?', width: 52 },
      { label: 'Unterschrift', width: 118 },
    ],
    dates.map((d) => [
      `${WEEKDAYS[isoWeekday(d.date!)]!.slice(0, 2)} ${formatDateDe(d.date!)}`,
      lines.map((l) => `•  ${l}`).join('\n'),
      '☐ ja',
      '',
    ]),
    { size: 9, rowH: 54 },
  );
  doc.para(
    'Bitte nach Ausführung „Erledigt?“ ankreuzen und abzeichnen. Fällt ein Termin auf einen Feiertag, gilt derselbe Wochentag eine Woche später.',
    { size: 8 },
  );
  const file = `Zyklische_Arbeiten_${ref}_${p.from}.pdf`.replace(/[^\w.\-äöüÄÖÜß]/g, '_');
  return { pdf: await doc.save(), name: file };
}
