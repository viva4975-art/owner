import type { Sql } from '../db/client.js';
import {
  employerCost,
  isManagingDirector,
  ratesFor,
  type PlanCostRates,
} from '../domain/hr/employer-cost.js';
import { surchargeCents } from '../domain/time/surcharges.js';
import { addDays } from '../domain/time/holidays.js';
import { getAccountingSettings } from './datev.js';
import { payrollMonth, SURCHARGES } from './payroll.js';

/*
 * Lohn der Nachkalkulation aus den Lohnarten (Ahmed 29.10.: „der Lohn soll von den Lohnarten genommen werden“):
 * je Mitarbeiter und Monat dieselben Werte wie Stundenliste & Lohnarten / Lohnexport („Ist, sonst Plan“) –
 * Normal-/Aushilfsstunden, Urlaub, Krank, Feiertagslohn × Stundenlohn bzw. Festgehalt − Abzug unbezahlt, dazu
 * Zuschläge (Nacht, Sonn-/Feiertag, Mehrarbeit). Darauf der Lohnzuschlag für Arbeitgeberanteile (Einstellungen →
 * DATEV/Nachkalkulation; Geschäftsführer ohne). Verteilt auf die Objekte nach den bezahlten Minuten dort.
 */

export interface LaborShare {
  employee_id: string;
  name: string;
  personnel_no: string;
  /** '' = ohne Objekt (z. B. Festgehalt ohne erfasste/geplante Zeit) */
  site_id: string;
  /** bezahlte Minuten an diesem Objekt (Arbeit, Feiertagslohn, bezahlte Abwesenheit) */
  minutes: number;
  wage_cents: bigint;
  wage_assumed: boolean;
  overhead_bp: number;
  /** Lohn laut Lohnarten (ohne Lohnzuschlag) */
  gross: bigint;
  /** Lohn + Lohnzuschlag */
  cost: bigint;
  /** darin Feiertagslohn (Entgeltfortzahlung an Feiertagen, ohne AG-Kosten) */
  holiday: bigint;
  /** Objektleitung (Tag „Objektleitung“ oder Benutzer der Rolle Objektleitung) */
  lead: boolean;
}

/**
 * Objektleitungen (Ahmed 16.11./16.12.): nie bei Kunden-Objekten. Standard: ihr ganzer Lohn bzw. ihr Gehalt beim
 * internen Objekt „Büro“, ohne Stunden. „only“ = nur die
 * Objektleitungen (Seite „Objektleitung“: Kosten in % vom Umsatz ihrer Objekte).
 */
type LeadMode = 'exclude' | 'only';

const months = (from: string, to: string) => {
  const out: string[] = [];
  for (let m = from.slice(0, 7); m <= to.slice(0, 7); m = addDays(`${m}-01`, 32).slice(0, 7)) out.push(m);
  return out;
};

/** Betrag nach Gewichten aufteilen (Rest-Cent an die größten Reste, Summe bleibt exakt). */
function split(total: bigint, weights: [string, number][]): Map<string, bigint> {
  const sum = weights.reduce((a, [, w]) => a + w, 0);
  const out = new Map<string, bigint>();
  if (!sum) return out;
  const parts = weights.map(([k, w]) => {
    const num = total * BigInt(w);
    return { k, base: num / BigInt(sum), rest: num % BigInt(sum) };
  });
  let left = total - parts.reduce((a, p) => a + p.base, 0n);
  parts.sort((a, b) => (b.rest > a.rest ? 1 : b.rest < a.rest ? -1 : 0));
  for (const p of parts) {
    const extra = left > 0n ? 1n : 0n;
    left -= extra;
    out.set(p.k, (out.get(p.k) ?? 0n) + p.base + extra);
  }
  return out;
}

// Startseiten-Ampel: kurz zwischengespeichert (sonst bei jedem Aufruf der Startseite alle Lohnarten neu);
// Nachkalkulation selbst rechnet immer frisch
const caches = new WeakMap<Sql, Map<string, { at: number; rows: Promise<LaborShare[]> }>>();
const CACHE_MS = 2 * 60_000;

export function laborFromPayroll(
  sql: Sql,
  from: string,
  to: string,
  opts: { cached?: boolean; salaryOnly?: boolean; leads?: LeadMode } = {},
): Promise<LaborShare[]> {
  return rawLabor(sql, from, to, opts).then(async (rows) => {
    if (opts.leads === 'only') return rows.filter((r) => r.lead);
    if (!rows.some((r) => r.lead)) return rows;
    // Ahmed 16.12.: Lohn/Gehalt der Objektleitungen komplett beim internen Objekt „Büro“ (INT-BUERO) – ohne Stunden,
    // nie bei Kunden-Objekten
    const [office] = await sql<{ id: string }[]>`
      select s.id from app.sites s join app.customers c on c.id = s.customer_id
       where c.is_internal order by (s.site_no = 'INT-BUERO') desc, s.site_no limit 1`;
    const site = office?.id ?? '';
    const out = rows.filter((r) => !r.lead);
    const byEmp = new Map<string, LaborShare>();
    for (const r of rows) {
      if (!r.lead) continue;
      const x = byEmp.get(r.employee_id) ?? {
        ...r,
        site_id: site,
        minutes: 0,
        gross: 0n,
        cost: 0n,
        holiday: 0n,
      };
      x.gross += r.gross;
      x.cost += r.cost;
      x.holiday += r.holiday;
      byEmp.set(r.employee_id, x);
    }
    for (const x of byEmp.values()) {
      x.overhead_bp = x.gross > 0n ? Number(((x.cost - x.gross) * 10000n) / x.gross) : 0;
      out.push(x);
    }
    return out;
  });
}

function rawLabor(
  sql: Sql,
  from: string,
  to: string,
  opts: { cached?: boolean; salaryOnly?: boolean },
): Promise<LaborShare[]> {
  if (!opts.cached) return computeLabor(sql, from, to, !!opts.salaryOnly);
  const cache = caches.get(sql) ?? new Map<string, { at: number; rows: Promise<LaborShare[]> }>();
  caches.set(sql, cache);
  const key = `${from}|${to}|${opts.salaryOnly ? 1 : 0}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.rows;
  const rows = computeLabor(sql, from, to, !!opts.salaryOnly);
  cache.set(key, { at: Date.now(), rows });
  rows.catch(() => cache.delete(key));
  for (const [k, v] of cache) if (Date.now() - v.at >= CACHE_MS) cache.delete(k);
  return rows;
}

/** salaryOnly (Plan-Kalkulation, Ahmed 16.11.): Festgehalt zählt nur als Gehalt – keine Zuschläge/Mehrarbeit. */
async function computeLabor(sql: Sql, from: string, to: string, salaryOnly = false): Promise<LaborShare[]> {
  const settings = await getAccountingSettings(sql);
  const [emps, [co], [mw], [rt]] = await Promise.all([
    sql<
      {
        id: string;
        full_name: string;
        employment_type: string | null;
        weekly_hours: number | null;
        tags: string[] | null;
        lead: boolean;
      }[]
    >`select e.id, e.first_name || ' ' || e.last_name as full_name, e.employment_type::text,
             e.weekly_hours::float as weekly_hours, e.tags,
             (exists (select 1 from unnest(e.tags) t where lower(t) like 'objektleit%')
               or exists (select 1 from app.profiles pr where pr.employee_id = e.id and pr.role = 'objektleitung')) as lead
        from app.employees e`,
    sql<{ md: string | null }[]>`select managing_director as md from app.company limit 1`,
    sql<{ w: bigint | null }[]>`select min(hourly_wage_cents)::bigint as w from app.wage_levels where active`,
    sql<PlanCostRates[]>`
      select sv_employer_bp, sv_employee_bp, levies_bp, accident_bp, minijob_flat_bp, minijob_limit_cents,
             midijob_upper_cents, absence_bp, material_bp from app.plan_cost_settings where id = 1`,
  ]);
  const rates: PlanCostRates | null = rt
    ? {
        ...rt,
        minijob_limit_cents: BigInt(rt.minijob_limit_cents),
        midijob_upper_cents: BigInt(rt.midijob_upper_cents),
      }
    : null;
  const empOf = new Map(emps.map((e) => [e.id, e]));
  const overheadOf = (id: string) => {
    const e = empOf.get(id);
    if (!e) return settings.overhead_parttime_bp;
    if (isManagingDirector(e.tags, { name: e.full_name, managingDirector: co?.md })) return 0;
    if (e.employment_type === 'minijob') return settings.overhead_minijob_bp;
    const hours = e.weekly_hours ?? (e.employment_type === 'vollzeit' ? 40 : 0);
    return hours > 30 ? settings.overhead_fulltime_bp : settings.overhead_parttime_bp;
  };
  const acc = new Map<string, LaborShare>();
  for (const month of months(from, to)) {
    for (const r of await payrollMonth(sql, month, undefined, { fillPlan: true })) {
      const wage = r.wage_cents ?? mw?.w ?? 0n;
      const m = r.minutes;
      let gross: bigint;
      if (r.salary)
        // Festgehalt: Urlaubsabgeltung mit dem Stundensatz aus dem Gehalt (effective_wage_cents)
        gross =
          r.salary.cents - r.unpaidDeductionCents + (BigInt(m.urlaubsabgeltung) * wage * 2n + 60n) / 120n;
      else {
        const paid = m.normal + m.aushilfslohn + m.urlaub + m.krank + m.feiertag_lfz + m.urlaubsabgeltung;
        gross = (BigInt(paid) * wage * 2n + 60n) / 120n;
      }
      // Zuschläge wie im Lohnexport; ohne hinterlegten Lohn mit dem angenommenen Tariflohn
      if (!(salaryOnly && r.salary)) {
        for (const k of SURCHARGES)
          gross += r.wage_cents ? r.surchargeCents[k] : surchargeCents(m[k], wage, r.bp[k]);
        gross += r.wage_cents ? r.overtimeCents : 0n;
      }
      // Arbeitgeberkosten wie Plan-Kalkulation (Ahmed 11.12.: „bei Lohn dürfte es zwischen Plan und Ist keine
      // Unterschiede geben“): je Person und Monat nach Lohnhöhe (Minijob/Midijob/regulär), Geschäftsführer ohne;
      // nur ohne hinterlegte Sätze der alte pauschale Lohnzuschlag
      const e = empOf.get(r.employee_id);
      const gf = !!e && isManagingDirector(e.tags, { name: e.full_name, managingDirector: co?.md });
      let cost: bigint;
      if (rates) {
        const kind = e?.employment_type === 'minijob' ? 'minijob' : e?.employment_type ? 'sv' : null;
        cost = gross + (gf ? 0n : employerCost(gross, kind, ratesFor(rates, month)).costCents);
      } else cost = (gross * BigInt(10000 + overheadOf(r.employee_id)) * 2n + 10000n) / 20000n;
      const bp = gross > 0n ? Number(((cost - gross) * 10000n) / gross) : 0;
      // Feiertagslohn (Budget: eigene Spalte „Feiertag“)
      const base = m.normal + m.aushilfslohn + m.urlaub + m.krank + m.feiertag_lfz;
      const holiday = r.salary
        ? base > 0
          ? ((r.salary.cents - r.unpaidDeductionCents) * BigInt(m.feiertag_lfz)) / BigInt(base)
          : 0n
        : (BigInt(m.feiertag_lfz) * wage * 2n + 60n) / 120n;
      const weights = Object.entries(r.siteMinutes).filter(([, v]) => v > 0);
      if (!weights.length) weights.push(['', 1]);
      const g = split(gross, weights);
      const c = split(cost, weights);
      const h = split(holiday > 0n ? holiday : 0n, weights);
      for (const [site, min] of weights) {
        const key = `${r.employee_id}|${site}`;
        const x = acc.get(key) ?? {
          employee_id: r.employee_id,
          name: r.name,
          personnel_no: r.personnel_no,
          site_id: site,
          minutes: 0,
          wage_cents: wage,
          wage_assumed: !r.salary && r.wage_cents === null,
          overhead_bp: bp,
          gross: 0n,
          cost: 0n,
          holiday: 0n,
          lead: !!empOf.get(r.employee_id)?.lead,
        };
        // Festgehalt (Plan): Stunden zählen nicht als Plan-Stunden des Objekts
        x.minutes += r.siteMinutes[site] && !(salaryOnly && r.salary) ? min : 0;
        x.gross += g.get(site) ?? 0n;
        x.cost += c.get(site) ?? 0n;
        x.holiday += h.get(site) ?? 0n;
        acc.set(key, x);
      }
    }
  }
  return [...acc.values()];
}
