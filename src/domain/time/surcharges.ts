import { addDays, easterSunday, type HolidayRegion, holidayName, isoWeekday } from './holidays.js';

/*
 * Zuschlagsstunden nach Rahmentarifvertrag Gebäudereinigung (RTV vom 31.10.2019, § 10, allgemeinverbindlich):
 * Nachtarbeit (Standard 22–6 Uhr) 30 % (Vorgabe Viva-Deluxe; RTV: 25 %), Sonntag und Feiertag 80 % (Vorgabe Viva-Deluxe; RTV: 100 %/150 %), 80 % bei
 * regelmäßiger Sonn-/Feiertagsarbeit am selben Arbeitsplatz, Neujahr/Ostersonntag/Pfingstsonntag/1. Mai/Weihnachten 150 % (Viva-Vorgabe).
 * Treffen mehrere Zuschläge zusammen, gilt nur der höchste. Gerechnet wird je Minute der Arbeitszeit ohne Pause,
 * nach Berliner Ortszeit.
 */

export type SurchargeKind = 'nacht' | 'sonntag' | 'feiertag' | 'feiertag_hoch';

export interface SurchargeRates {
  nightFrom: number; // Minuten ab 0:00, z. B. 22 * 60
  nightTo: number; // z. B. 6 * 60
  night: number; // Basispunkte, 2500 = 25 %
  sunday: number;
  sundayRegular: number;
  holiday: number;
  highHoliday: number;
}

export const DEFAULT_RATES: SurchargeRates = {
  nightFrom: 22 * 60,
  nightTo: 6 * 60,
  night: 3000,
  sunday: 8000,
  sundayRegular: 8000,
  holiday: 8000,
  highHoliday: 15000,
};

/** Hohe Feiertage laut RTV: Neujahr, Ostersonntag, Pfingstsonntag, 1. Mai, 25. und 26. Dezember. */
export function isHighHoliday(date: string): boolean {
  const md = date.slice(5);
  if (['01-01', '05-01', '12-25', '12-26'].includes(md)) return true;
  const easter = easterSunday(Number(date.slice(0, 4)));
  return date === easter || date === addDays(easter, 49);
}

const berlin = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Berlin',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** Versatz Berlin gegenüber UTC in Minuten zu einem Zeitpunkt. */
function offsetMin(ms: number): number {
  const p = Object.fromEntries(berlin.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  const local = Date.UTC(+p.year!, +p.month! - 1, +p.day!, +p.hour!, +p.minute!);
  return Math.round((local - Math.floor(ms / 60000) * 60000) / 60000);
}

/**
 * Minuten je Zuschlagsart für eine Arbeitszeit (ohne Pause). Je Minute zählt nur der höchste Zuschlag.
 * `regular` = regelmäßige Sonn-/Feiertagsarbeit am selben Arbeitsplatz (Sonntag 75 % statt 100 %).
 */
export function surchargeMinutes(
  start: Date,
  end: Date,
  breakFrom: Date | null,
  breakTo: Date | null,
  rates: SurchargeRates = DEFAULT_RATES,
  regular = false,
  region: HolidayRegion = 'BY',
): Record<SurchargeKind, number> {
  const out: Record<SurchargeKind, number> = { nacht: 0, sonntag: 0, feiertag: 0, feiertag_hoch: 0 };
  const s = Math.floor(start.getTime() / 60000) * 60000;
  const e = Math.floor(end.getTime() / 60000) * 60000;
  const bf = breakFrom ? breakFrom.getTime() : 0;
  const bt = breakTo ? breakTo.getTime() : 0;
  const o1 = offsetMin(s);
  const sameOffset = o1 === offsetMin(e);
  const sundayRate = regular ? rates.sundayRegular : rates.sunday;
  // Je Tag steht der höchste Zuschlag fest (einmal ohne, einmal mit Nacht) – je Minute nur noch nachsehen.
  type Best = { day: SurchargeKind | null; night: SurchargeKind | null };
  const days = new Map<number, Best>();
  const bestOf = (dayNo: number): Best => {
    const date = new Date(dayNo * 86_400_000).toISOString().slice(0, 10);
    const cands: [SurchargeKind, number][] = [];
    const high = isHighHoliday(date);
    if (high) cands.push(['feiertag_hoch', regular ? sundayRate : rates.highHoliday]);
    else if (holidayName(date, region)) cands.push(['feiertag', regular ? sundayRate : rates.holiday]);
    if (isoWeekday(date) === 7) cands.push(['sonntag', sundayRate]);
    // höchster Zuschlag gewinnt, bei Gleichstand der erste; Satz 0 = Zuschlag gilt hier nicht (z. B. Feiertag ohne
    // Einsatz „auch an Sonn- und Feiertagen“)
    const pick = (list: [SurchargeKind, number][]) => {
      let best: [SurchargeKind, number] | null = null;
      for (const c of list) if (c[1] > 0 && (!best || c[1] > best[1])) best = c;
      return best ? best[0] : null;
    };
    return { day: pick(cands), night: pick([...cands, ['nacht', rates.night]]) };
  };
  const overnight = rates.nightFrom > rates.nightTo;
  for (let t = s; t < e; t += 60000) {
    if (breakFrom && t >= bf && t < bt) continue;
    const min = Math.floor(t / 60000) + (sameOffset ? o1 : offsetMin(t));
    const dayNo = Math.floor(min / 1440);
    const minOfDay = min - dayNo * 1440;
    let d = days.get(dayNo);
    if (!d) days.set(dayNo, (d = bestOf(dayNo)));
    const night = overnight
      ? minOfDay >= rates.nightFrom || minOfDay < rates.nightTo
      : minOfDay >= rates.nightFrom && minOfDay < rates.nightTo;
    const k = night ? d.night : d.day;
    if (k) out[k]++;
  }
  return out;
}

/** Betrag in Cent: Minuten × Stundenlohn × Satz, kaufmännisch gerundet (ganzzahlig, ohne Gleitkomma). */
export function surchargeCents(minutes: number, wageCents: bigint, bp: number): bigint {
  const num = BigInt(minutes) * wageCents * BigInt(bp);
  const den = 60n * 10000n;
  return (num * 2n + den) / (2n * den);
}
