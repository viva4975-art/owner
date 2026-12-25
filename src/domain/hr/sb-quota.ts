/*
 * Schwerbehinderten-Pflichtquote (§§ 154–160 SGB IX), je Monat gerechnet wie die Anzeige an die Agentur für Arbeit.
 * - Arbeitsplätze (§ 156): alle Stellen mit Beschäftigten; nicht mit: weniger als 18 Std./Woche, Beschäftigung von
 *   höchstens 8 Wochen, Ausbildungsplätze (§ 157 Abs. 1), Geschäftsführer (Organ, wahlweise mitzählen).
 * - Pflichtplätze (§ 154, § 157): 5 % je Monat; Bruchteile ab 0,5 aufrunden, bei < 60 Arbeitsplätzen im
 *   Jahresdurchschnitt abrunden. < 20 im Durchschnitt = keine Pflicht; < 40 = 1, < 60 = 2 Pflichtplätze.
 * - Besetzt (§ 158, § 159): schwerbehinderte/gleichgestellte Beschäftigte mit mind. 18 Std. (darunter nur mit
 *   Zulassung der BA), Auszubildende zählen doppelt, Mehrfachanrechnung laut Bescheid der BA.
 * - Ausgleichsabgabe (§ 160): je unbesetztem Pflichtplatz und Monat, Höhe nach der Jahres-Beschäftigungsquote.
 */

export interface SbEmployee {
  id: string;
  name: string;
  personnel_no: string;
  /** Beschäftigungszeiten (auch frühere, Austritt = letzter Tag; null = läuft) */
  periods: { from: string; to: string | null }[];
  /** Wochenstunden je Abschnitt (Verlauf) – null = unbekannt */
  hours: { from: string; to: string; hours: number | null }[];
  employment_type: string;
  azubi: boolean;
  gf: boolean;
  disability: SbDisability[];
}

export interface SbDisability {
  kind: 'schwer' | 'gleichgestellt';
  gdb: number;
  valid_from: string;
  valid_to: string | null;
  /** Mehrfachanrechnung laut Bescheid der BA (1–3) */
  factor: number;
  /** Anrechnung trotz weniger als 18 Std. von der BA zugelassen (§ 158 Abs. 2) */
  under18_ok: boolean;
}

export type SbReason = 'unter18' | 'kurz' | 'azubi' | 'gf' | 'stunden_fehlen';

export interface SbMonthPerson {
  id: string;
  /** zählt als Arbeitsplatz */
  counts: boolean;
  reason: SbReason | null;
  hours: number | null;
  /** angerechnete Pflichtplätze (0 = nicht schwerbehindert bzw. nicht anrechenbar) */
  credit: number;
}

export interface SbMonth {
  month: string; // JJJJ-MM
  employed: number;
  places: number;
  excluded: Record<SbReason, number>;
  required: number;
  filled: number;
  open: number;
  persons: SbMonthPerson[];
}

export interface SbRates {
  year: number;
  /** Cent je unbesetztem Pflichtplatz und Monat: Quote 3 % bis < 5 %, 2 % bis < 3 %, > 0 bis < 2 %, 0 % */
  r1: number;
  r2: number;
  r3: number;
  r4: number;
  /** Kleinbetrieb unter 40 bzw. unter 60 Arbeitsplätzen, wenn niemand besetzt ist (§ 160 Abs. 2 S. 2) */
  zero40: number;
  zero60: number;
}

export interface SbResult {
  year: number;
  months: SbMonth[];
  avgPlaces: number;
  avgRequired: number;
  avgFilled: number;
  quota: number;
  /** keine Beschäftigungspflicht (< 20 Arbeitsplätze im Jahresdurchschnitt) */
  noDuty: boolean;
  /** unbesetzte Pflichtplätze im Jahr (Summe der Monate, Mehrbesetzung verrechnet) */
  openMonths: number;
  rate: number;
  rateTier: 1 | 2 | 3 | 4 | 0;
  levyCents: number;
  /** Kleinbetrieb (< 60 Arbeitsplätze im Jahresdurchschnitt): Satz nach besetzten Plätzen statt nach Quote */
  smallEmployer: boolean;
}

const pad = (n: number) => String(n).padStart(2, '0');
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const dayMs = 86_400_000;
const diffDays = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / dayMs) + 1;

/** Pflichtplätze eines Monats (§ 154, § 157 Abs. 2). */
export function requiredPlaces(places: number, avgPlaces: number): number {
  if (avgPlaces < 20) return 0;
  if (avgPlaces < 40) return 1;
  if (avgPlaces < 60) return 2;
  const raw = places * 0.05;
  const whole = Math.floor(raw);
  return raw - whole >= 0.5 - 1e-9 ? whole + 1 : whole;
}

export function rateTier(quota: number, filledAny: boolean): 1 | 2 | 3 | 4 | 0 {
  if (quota >= 0.05) return 0;
  if (quota >= 0.03) return 1;
  if (quota >= 0.02) return 2;
  if (filledAny && quota > 0) return 3;
  return 4;
}

/** Satz je unbesetztem Pflichtplatz und Monat im Kleinbetrieb (§ 160 Abs. 2 S. 2 SGB IX). */
export function smallEmployerRate(avgPlaces: number, avgFilled: number, r: SbRates): number {
  if (avgPlaces < 40) return avgFilled >= 1 ? 0 : avgFilled > 0 ? r.r1 : r.zero40;
  return avgFilled >= 2 ? 0 : avgFilled >= 1 ? r.r1 : avgFilled > 0 ? r.r2 : r.zero60;
}

/**
 * Rechnet ein Jahr (bis `until`, z. B. heute im laufenden Jahr). Personen werden je Monat gezählt, wenn sie an
 * mindestens einem Tag des Monats beschäftigt waren; Stunden = Stand am letzten Beschäftigungstag im Monat.
 */
export function sbQuota(
  year: number,
  emps: SbEmployee[],
  rates: SbRates,
  opts: { until?: string; countGf?: boolean } = {},
): SbResult {
  const months: SbMonth[] = [];
  const lastMonth =
    opts.until && opts.until.slice(0, 4) === String(year) ? Number(opts.until.slice(5, 7)) : 12;
  for (let m = 1; m <= lastMonth; m++) {
    const start = `${year}-${pad(m)}-01`;
    const end = `${year}-${pad(m)}-${pad(lastDay(year, m))}`;
    const excluded: Record<SbReason, number> = { unter18: 0, kurz: 0, azubi: 0, gf: 0, stunden_fehlen: 0 };
    const persons: SbMonthPerson[] = [];
    let employed = 0;
    let places = 0;
    let filled = 0;
    for (const e of emps) {
      const per = e.periods.find((p) => p.from <= end && (p.to === null || p.to >= start));
      if (!per) continue;
      employed++;
      const lastEmp = per.to && per.to < end ? per.to : end;
      const seg = e.hours.find((h) => h.from <= lastEmp && h.to >= lastEmp) ?? e.hours[e.hours.length - 1];
      let hrs = seg?.hours ?? null;
      if (hrs === null && e.employment_type === 'vollzeit') hrs = 39;
      const short = per.to !== null && diffDays(per.from, per.to) <= 56;
      let reason: SbReason | null = null;
      if (e.azubi) reason = 'azubi';
      else if (e.gf && !opts.countGf) reason = 'gf';
      else if (short) reason = 'kurz';
      else if (hrs === null) reason = e.employment_type === 'minijob' ? 'unter18' : 'stunden_fehlen';
      else if (hrs < 18) reason = 'unter18';
      // „Stunden fehlen“: zählt mit (Annahme: mind. 18 Std.), wird aber angezeigt
      const counts = reason === null || reason === 'stunden_fehlen';
      if (reason) excluded[reason]++;
      if (counts) places++;
      const d = e.disability.find((x) => x.valid_from <= end && (x.valid_to === null || x.valid_to >= start));
      let credit = 0;
      if (d && (hrs === null || hrs >= 18 || d.under18_ok || e.azubi)) {
        credit = Math.max(1, Math.min(3, d.factor));
        if (e.azubi) credit = Math.max(2, credit);
      }
      filled += credit;
      persons.push({ id: e.id, counts, reason, hours: hrs, credit });
    }
    months.push({
      month: `${year}-${pad(m)}`,
      employed,
      places,
      excluded,
      required: 0,
      filled,
      open: 0,
      persons,
    });
  }
  // Jahresdurchschnitt wird immer über 12 Monate gebildet (§ 157: „jahresdurchschnittlich monatlich“);
  // im laufenden Jahr über die bisherigen Monate (Hochrechnung).
  const n = months.length || 1;
  const avgPlaces = months.reduce((s, x) => s + x.places, 0) / n;
  for (const x of months) {
    x.required = requiredPlaces(x.places, avgPlaces);
    x.open = Math.max(0, x.required - x.filled);
  }
  const avgRequired = months.reduce((s, x) => s + x.required, 0) / n;
  const avgFilled = months.reduce((s, x) => s + x.filled, 0) / n;
  const quota = avgPlaces > 0 ? avgFilled / avgPlaces : 0;
  const noDuty = avgPlaces < 20;
  const smallEmployer = !noDuty && avgPlaces < 60;
  // Abgabe über das Jahr: Summe Pflichtplätze − Summe besetzt (Mehrbesetzung eines Monats gleicht aus)
  const openMonths = Math.max(
    0,
    months.reduce((s, x) => s + x.required, 0) - months.reduce((s, x) => s + x.filled, 0),
  );
  const tier = noDuty || smallEmployer ? 0 : rateTier(quota, avgFilled > 0);
  const rate = smallEmployer
    ? smallEmployerRate(avgPlaces, avgFilled, rates)
    : tier === 1
      ? rates.r1
      : tier === 2
        ? rates.r2
        : tier === 3
          ? rates.r3
          : tier === 4
            ? rates.r4
            : 0;
  return {
    year,
    months,
    avgPlaces,
    avgRequired,
    avgFilled,
    quota,
    noDuty,
    openMonths,
    rate,
    rateTier: tier,
    levyCents: openMonths * rate,
    smallEmployer,
  };
}
