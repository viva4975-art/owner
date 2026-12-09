import { type Cents, type Quantity, type VatRate, divRoundHalfUp, lineNet, sum } from '../money/money.js';
import type { SkontoTerms } from './types.js';
import { computeTotals } from '../money/totals.js';
import { holidayName, isoWeekday } from '../time/holidays.js';

export interface DraftLineInput {
  description: string;
  detail?: string | null;
  quantity: Quantity;
  unitCode: string;
  unitPrice: Cents;
  vatRate: VatRate;
  sourceServiceId?: string | null;
  /** Leistungsart (Stammliste) */
  serviceTypeId?: string | null;
  /** Leistungszeitraum der Position (BT-134/135), z. B. je Bestellung bei Einzelrechnungen */
  periodStart?: string | null;
  periodEnd?: string | null;
}

export interface DraftLine extends DraftLineInput {
  position: number;
  netAmount: Cents;
}

export interface DraftTotals {
  lines: DraftLine[];
  net: Cents;
  vat: Cents;
  gross: Cents;
  prepaid: Cents;
  payable: Cents;
  vatBreakdown: { vatRate: VatRate; taxableAmount: Cents; taxAmount: Cents }[];
}

/** Berechnet Positionen und Summen eines Entwurfs. `prepaid` = verrechnete Abschläge (brutto). */
export function calculateDraft(inputs: readonly DraftLineInput[], prepaid: Cents = 0n as Cents): DraftTotals {
  const t = computeTotals(inputs);
  const lines = inputs.map((l, i) => ({
    ...l,
    position: i + 1,
    netAmount: lineNet(l.quantity, l.unitPrice),
  }));
  return {
    lines,
    net: t.netTotal,
    vat: t.vatTotal,
    gross: t.grossTotal,
    prepaid,
    payable: (t.grossTotal - prepaid) as Cents,
    vatBreakdown: t.vat,
  };
}

/**
 * Stornopositionen: dieselben Positionen mit negativer Menge. Einzelpreise bleiben positiv
 * (EN 16931 verbietet negative Preise, BR-27). Ergebnis hebt das Original Cent-genau auf.
 */
export function cancellationLines(original: readonly DraftLineInput[]): DraftLineInput[] {
  return original.map((l) => ({ ...l, quantity: -l.quantity as Quantity }));
}

/** Summe der verrechneten Abschläge (brutto). */
export function prepaidTotal(partials: readonly { grossAmount: Cents }[]): Cents {
  return sum(partials.map((p) => p.grossAmount));
}

export interface ServiceForRun {
  id: string;
  kind: 'monthly_flat' | 'special' | 'hourly';
  description: string;
  unitCode: string;
  quantity: Quantity;
  unitPrice: Cents;
  vatRate: VatRate;
  validFrom: string;
  validTo: string | null;
  active: boolean;
  note?: string | null;
  /** Abrechnungszyklus (Standard monatlich); fällig ab dem Monat von validFrom im Abstand des Zyklus */
  cycle?: BillingCycle;
  /** Einheit Tag/Stunde/Woche: Menge = Arbeitstage (ISO-Wochentage 1–7) im Zeitraum ohne Feiertage (× Std. je Tag)
   *  bzw. bei Woche die Kalenderwochen mit mindestens einem Leistungstag */
  workDays?: readonly number[] | null;
  hoursPerDay?: Quantity | null;
  /** Schließzeiten des Objekts – Tage zählen bei „nach Arbeitstagen“ nicht */
  closures?: readonly { from: string; to: string }[] | null;
  /** Monate (1–12) ohne Rechnung, z. B. Schule im August – fällige Zeiträume in diesen Monaten entfallen */
  noBillMonths?: readonly number[] | null;
  /** Positionsnummer aus dem Leistungsverzeichnis des Kunden (z. B. „1.1.1“) – steht vor dem Text */
  lvPos?: string | null;
}

/** Einheiten, deren Menge sich aus den Wochentagen berechnen lässt. */
export const AUTO_QTY_UNITS = ['DAY', 'HUR', 'WEE'] as const;
export const isAutoQtyUnit = (u: string) => (AUTO_QTY_UNITS as readonly string[]).includes(u);

/** Leistungstag: Wochentag gewählt, kein Feiertag, keine Schließzeit. */
function serviceDay(d: string, set: Set<number>, closures?: readonly { from: string; to: string }[] | null) {
  return set.has(isoWeekday(d)) && !holidayName(d) && !closures?.some((c) => c.from <= d && d <= c.to);
}

/**
 * Kalenderwochen (Mo–So) für die Abrechnung „je Woche“ (Ahmed 30.11., Prüfung HumanHome: KW 45–48 = 4 Wochen).
 * - `thursday` (Abrechnungszeitraum): eine Woche gehört zu dem Zeitraum, der ihren Donnerstag enthält (ISO-Regel) –
 *   so zählt jede Woche nur in einem Monat, auch wenn sie über den Monatswechsel geht.
 * - `touch` (frei gewählter Zeitraum, z. B. „Leistungen verrichten“): jede Woche mit einem Leistungstag im Zeitraum.
 * Gezählt wird nur, wenn in der Woche mindestens ein Leistungstag innerhalb der Gültigkeit liegt.
 */
export function serviceWeeks(
  start: string,
  end: string,
  days: readonly number[],
  closures?: readonly { from: string; to: string }[] | null,
  validFrom: string = start,
  validTo: string | null = end,
  mode: 'thursday' | 'touch' = 'thursday',
): string[] {
  const set = new Set(days);
  // Montag der Woche von start
  let mon = addDays(start, 1 - isoWeekday(start));
  const out: string[] = [];
  for (; mon <= end; mon = addDays(mon, 7)) {
    const thu = addDays(mon, 3);
    if (mode === 'thursday' && (thu < start || thu > end)) continue;
    let ok = false;
    for (let i = 0; i < 7 && !ok; i++) {
      const d = addDays(mon, i);
      if (d < validFrom || (validTo && d > validTo)) continue;
      if (mode === 'touch' && (d < start || d > end)) continue;
      ok = serviceDay(d, set, closures);
    }
    if (ok) out.push(mon);
  }
  return out;
}

export function countServiceWeeks(...args: Parameters<typeof serviceWeeks>): number {
  return serviceWeeks(...args).length;
}

/** ISO-Kalenderwoche und -Jahr eines Datums (Woche gehört zum Jahr ihres Donnerstags). */
export function isoWeekOf(d: string): { year: number; week: number } {
  const thu = addDays(d, 4 - isoWeekday(d));
  const year = Number(thu.slice(0, 4));
  const jan4 = `${year}-01-04`;
  const mon1 = addDays(jan4, 1 - isoWeekday(jan4));
  const diff = Math.round((Date.parse(`${thu}T00:00:00Z`) - Date.parse(`${mon1}T00:00:00Z`)) / 86400000);
  return { year, week: Math.floor(diff / 7) + 1 };
}

/**
 * Kalenderwochen als Text („KW 45–48“, „KW 45, 47–48“, über den Jahreswechsel „KW 52/2026–1/2027“).
 * Erwartet die Montage der Wochen (aufsteigend).
 */
export function formatWeeks(mondays: readonly string[]): string {
  if (!mondays.length) return '';
  const w = mondays.map((m) => ({ ...isoWeekOf(m), mon: m }));
  const multiYear = new Set(w.map((x) => x.year)).size > 1;
  const lbl = (x: { year: number; week: number }) => (multiYear ? `${x.week}/${x.year}` : String(x.week));
  const parts: string[] = [];
  let a = w[0]!;
  let b = w[0]!;
  for (const x of w.slice(1)) {
    if (x.mon === addDays(b.mon, 7)) b = x;
    else {
      parts.push(a === b ? lbl(a) : `${lbl(a)}–${lbl(b)}`);
      a = b = x;
    }
  }
  parts.push(a === b ? lbl(a) : `${lbl(a)}–${lbl(b)}`);
  return `KW ${parts.join(', ')}`;
}

/** Zeile „KW 45–48 (4 Wochen)“ für Leistungen je Woche mit Wochentagen, sonst null. */
export function weeksLine(
  s: {
    unitCode: string;
    workDays?: readonly number[] | null;
    closures?: readonly { from: string; to: string }[] | null;
  },
  start: string,
  end: string,
  validFrom: string = start,
  validTo: string | null = end,
  mode: 'thursday' | 'touch' = 'thursday',
): string | null {
  if (s.unitCode !== 'WEE' || !s.workDays?.length) return null;
  const mondays = serviceWeeks(start, end, s.workDays, s.closures, validFrom, validTo, mode);
  if (!mondays.length) return null;
  return `${formatWeeks(mondays)} (${mondays.length} ${mondays.length === 1 ? 'Woche' : 'Wochen'})`;
}

/**
 * Menge „automatisch nach Wochentagen“ (Einheit Tag, Std. oder Woche) für den Zeitraum start–end, beschränkt auf
 * die Gültigkeit; null = feste Menge (keine Wochentage bzw. andere Einheit).
 */
export function autoQuantity(
  s: {
    unitCode: string;
    workDays?: readonly number[] | null;
    hoursPerDay?: bigint | null;
    closures?: readonly { from: string; to: string }[] | null;
  },
  start: string,
  end: string,
  validFrom: string = start,
  validTo: string | null = end,
  weekMode: 'thursday' | 'touch' = 'thursday',
): bigint | null {
  if (!s.workDays?.length || !isAutoQtyUnit(s.unitCode)) return null;
  if (s.unitCode === 'WEE')
    return (
      BigInt(countServiceWeeks(start, end, s.workDays, s.closures, validFrom, validTo, weekMode)) * 1000n
    );
  const from = validFrom > start ? validFrom : start;
  const to = validTo && validTo < end ? validTo : end;
  if (to < from) return 0n;
  const { days } = countWorkDays(from, to, s.workDays, s.closures);
  return BigInt(days) * (s.unitCode === 'HUR' ? BigInt(s.hoursPerDay ?? 0n) : 1000n);
}

/** Text der Position mit LV-Positionsnummer davor („1.1.1 Reinigung Büro“). */
export const serviceLineText = (description: string, lvPos?: string | null) =>
  lvPos?.trim() ? `${lvPos.trim()} ${description}` : description;

/** Arbeitstage zwischen from und to (einschließlich) an den Wochentagen, ohne Feiertage (Bayern). */
export function countWorkDays(
  from: string,
  to: string,
  days: readonly number[],
  /** Schließzeiten des Objekts (Ahmed 30.10.) – diese Tage zählen nicht */
  closures?: readonly { from: string; to: string }[] | null,
) {
  const set = new Set(days);
  let n = 0;
  let holidays = 0;
  let closed = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) {
    if (!set.has(isoWeekday(d))) continue;
    if (holidayName(d)) holidays++;
    else if (closures?.some((c) => c.from <= d && d <= c.to)) closed++;
    else n++;
  }
  return { days: n, holidays, closed };
}

/** Menge einer Leistung „nach Arbeitstagen“ für den Zeitraum (Gültigkeit beachtet), sonst die feste Menge. */
export function serviceQuantity(s: ServiceForRun, start: string, end: string): Quantity {
  const q = autoQuantity(s, start, end, s.validFrom, s.validTo);
  return (q ?? s.quantity) as Quantity;
}

export type BillingCycle =
  | 'monatlich'
  | 'zweimonatlich'
  | 'quartalsweise'
  | 'halbjaehrlich'
  | 'jaehrlich'
  | 'einmalig'
  | 'je_ausfuehrung';
/** Regelmäßige Zyklen (Monatslauf); „einmalig“ und „je Ausführung“ werden über „Leistungen verrichten“ abgerechnet. */
export type PeriodicCycle = Exclude<BillingCycle, 'einmalig' | 'je_ausfuehrung'>;
export const isPeriodic = (c: BillingCycle): c is PeriodicCycle => c !== 'einmalig' && c !== 'je_ausfuehrung';
export const CYCLE_MONTHS: Record<PeriodicCycle, number> = {
  monatlich: 1,
  zweimonatlich: 2,
  quartalsweise: 3,
  halbjaehrlich: 6,
  jaehrlich: 12,
};
export const CYCLE_LABEL: Record<BillingCycle, string> = {
  monatlich: 'monatlich',
  zweimonatlich: 'alle 2 Monate',
  quartalsweise: 'quartalsweise',
  halbjaehrlich: 'halbjährlich',
  jaehrlich: 'jährlich',
  einmalig: 'einmalig',
  je_ausfuehrung: 'je Ausführung',
};

/**
 * Wird die Leistung automatisch im Monatslauf (im Voraus je Zyklus) abgerechnet? Nur Pauschalen mit regelmäßigem
 * Zyklus. 2-monatlich … jährlich werden standardmäßig nach Ausführung abgerechnet (Ahmed 09.10.) – Art „special“.
 */
export const billsInMonthlyRun = (kind: string, cycle: BillingCycle) =>
  kind === 'monthly_flat' && isPeriodic(cycle);

/** Nächste Fälligkeit einer nach Ausführung abgerechneten Zyklus-Leistung: Beginn bzw. letzte Ausführung + n Monate. */
export function nextDueDate(cycle: BillingCycle, validFrom: string, lastDone: string | null): string | null {
  if (!isPeriodic(cycle) || cycle === 'monatlich') return null;
  if (!lastDone) return validFrom;
  const n = CYCLE_MONTHS[cycle];
  const [y, m, d] = lastDone.split('-').map(Number) as [number, number, number];
  const idx = y * 12 + (m - 1) + n;
  const ny = Math.floor(idx / 12);
  const nm = (idx % 12) + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${String(nm).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

const monthIndex = (m: string) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1;
const monthOf = (i: number) => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;

/**
 * Abrechnungszeitraum einer Leistung, wenn sie im Abrechnungsmonat fällig ist (sonst null).
 * Fällig im Monat des Leistungsbeginns und danach alle n Monate; der Zeitraum umfasst n Monate
 * (z. B. quartalsweise ab 01.02.: Feb–Apr, Mai–Jul …).
 */
export function billingPeriod(
  cycle: BillingCycle,
  validFrom: string,
  month: string,
): { start: string; end: string } | null {
  if (!isPeriodic(cycle)) return null;
  const n = CYCLE_MONTHS[cycle];
  const diff = monthIndex(month) - monthIndex(validFrom.slice(0, 7));
  if (diff < 0 || diff % n !== 0) return null;
  return { start: monthBounds(month).start, end: monthBounds(monthOf(monthIndex(month) + n - 1)).end };
}

export interface SiteForRun {
  siteNo: string;
  name: string;
  street: string | null;
  postalCode: string | null;
  city: string | null;
}

/**
 * Positionstext wie bei Fortytools:
 *   Unterhaltsreinigung
 *   3.099,86 € + 5,07% Tariflohnerhöhung ab 01.01.2026   ← Zusatztext der Leistung
 *   Objekt: Baubüro VE30 (2000201)
 *   Richelstr. 1c, 80634 München
 *   01.09.2026 bis 30.09.2026
 */
export function serviceDetail(
  note: string | null | undefined,
  site: SiteForRun | null,
  start: string,
  end: string,
): string {
  const place = site
    ? [site.street, [site.postalCode, site.city].filter(Boolean).join(' ')].filter(Boolean).join(', ')
    : '';
  return [
    note?.trim() || null,
    site ? `Objekt: ${site.name} (${site.siteNo})` : null,
    place || null,
    `${formatDateDe(start)} bis ${formatDateDe(end)}`,
  ]
    .filter(Boolean)
    .join('\n');
}

/** Abrechnungslauf: aktive Pauschalen, die im Abrechnungsmonat fällig und im Zeitraum gültig sind. */
export function monthlyRunLines(
  services: readonly ServiceForRun[],
  month: string,
  site: SiteForRun | null = null,
): DraftLineInput[] {
  return services.flatMap((s) => {
    if (!s.active || s.kind !== 'monthly_flat') return [];
    const p = billingPeriod(s.cycle ?? 'monatlich', s.validFrom, month);
    if (!p || s.validFrom > p.end || (s.validTo && s.validTo < p.start)) return [];
    if (s.noBillMonths?.includes(Number(month.slice(5, 7)))) return [];
    const quantity = serviceQuantity(s, p.start, p.end);
    if (quantity <= 0n) return [];
    const kw = weeksLine(s, p.start, p.end, s.validFrom, s.validTo ?? null);
    return [
      {
        description: serviceLineText(s.description, s.lvPos),
        detail: [serviceDetail(s.note, site, p.start, p.end), kw].filter(Boolean).join('\n'),
        quantity,
        unitCode: s.unitCode,
        unitPrice: s.unitPrice,
        vatRate: s.vatRate,
        sourceServiceId: s.id,
      },
    ];
  });
}

/** "2026-09" → { start: "2026-09-01", end: "2026-09-30" } */
export function monthBounds(month: string): { start: string; end: string } {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m) throw new RangeError(`Ungültiger Monat: ${month}`);
  const year = Number(m[1]);
  const mon = Number(m[2]);
  if (mon < 1 || mon > 12) throw new RangeError(`Ungültiger Monat: ${month}`);
  const last = new Date(Date.UTC(year, mon, 0)).getUTCDate();
  return { start: `${m[1]}-${m[2]}-01`, end: `${m[1]}-${m[2]}-${String(last).padStart(2, '0')}` };
}

export function formatDateDe(iso: string): string {
  const [y, mo, d] = iso.split('-');
  return `${d}.${mo}.${y}`;
}

const MONTHS_DE = [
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

export function monthLabelDe(month: string): string {
  const [y, m] = month.split('-');
  return `${MONTHS_DE[Number(m) - 1] ?? m} ${y}`;
}

/** Heutiges Datum in Deutschland (YYYY-MM-DD), unabhängig von der Server-Zeitzone. */
export function todayBerlin(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(now);
}

/** Datum + Tage (YYYY-MM-DD, kalendarisch, ohne Zeitzonenfehler). */
export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Skonto auf den Zahlbetrag (brutto), kaufmännisch gerundet.
 * Fortytools-Beispiel: 3 % von 3.875,89 € = 116,28 €, Zahlbetrag 3.759,61 €.
 */
export function skontoTerms(payable: Cents, percentBp: number, days: number, issueDate: string): SkontoTerms {
  const amount = divRoundHalfUp(payable * BigInt(percentBp), 10_000n) as Cents;
  return { percentBp, days, date: addDays(issueDate, days), amount, payable: (payable - amount) as Cents };
}

/** 300 → "3", 250 → "2,5" */
export function percentDe(bp: number): string {
  const int = Math.trunc(bp / 100);
  const frac = String(bp % 100)
    .padStart(2, '0')
    .replace(/0+$/, '');
  return frac ? `${int},${frac}` : String(int);
}

/** Aktuelle Stunde in Berlin (0–23). Fund 07.10.: toLocaleString liefert „08 Uhr“ → Number() = NaN → immer „Guten Abend“. */
export function hourBerlin(now: Date = new Date()): number {
  const h = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', hour: 'numeric', hourCycle: 'h23' })
    .formatToParts(now)
    .find((p) => p.type === 'hour')?.value;
  return Number(h ?? 0);
}

/**
 * Titel einer übernommenen Leistung: In Fortytools steht als Positionstitel oft der Objektname – dann gilt die
 * Leistungsart (sonst „Unterhaltsreinigung“), damit auf der Rechnung unter „Leistung“ nicht das Objekt steht.
 */
export function serviceTitle(
  title: string | null | undefined,
  siteName: string | null | undefined,
  typeName: string | null | undefined,
  fallback = 'Unterhaltsreinigung',
): string {
  const norm = (x: string) => x.toLowerCase().replace(/\s+/g, ' ').trim();
  const t = (title ?? '').split('\n')[0]!.trim();
  const isSite = !!siteName && !!t && norm(t) === norm(siteName);
  return (!t || isSite ? typeName?.trim() || fallback : t).slice(0, 200);
}

/**
 * Minus-Position für einen Monatsabzug an einer Leistung (Ahmed 09.12.: Reinigung ausgefallen). Positiver Preis,
 * Menge −1 (E-Rechnung BR-27: kein negativer Preis), Leistungszeitraum = Monat des Abzugs.
 */
export function deductionLine(
  d: { month: string; amount_cents: bigint; reason: string },
  sv: { id: string; description: string; vat_rate_bp: number },
): DraftLineInput {
  const { start, end } = monthBounds(d.month);
  return {
    description: `Abzug: ${d.reason.trim()}`,
    detail: `${sv.description} · ${monthLabelDe(d.month)}`,
    quantity: -1000n as Quantity,
    unitCode: 'LS',
    unitPrice: d.amount_cents as Cents,
    vatRate: sv.vat_rate_bp as VatRate,
    sourceServiceId: sv.id,
    periodStart: start,
    periodEnd: end,
  };
}
