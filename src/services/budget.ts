import { randomUUID } from 'node:crypto';
import type { Sql } from '../db/client.js';
import { type BillingCycle, autoQuantity, billingPeriod, monthBounds } from '../domain/invoice/calc.js';
import { employerCost, isManagingDirector } from '../domain/hr/employer-cost.js';
import { addDays, holidayName, isoWeekday } from '../domain/time/holidays.js';
import { schoolFreePeriods } from '../domain/time/school-holidays.js';
import { type Cents, lineNet, type Quantity } from '../domain/money/money.js';
import { laborFromPayroll } from './costing-labor.js';
import { absenceStats, countDays } from './absence-stats.js';
import { siteCosting, SPECIAL_SITE_ID } from './costing.js';
import { BusinessError } from './errors.js';
import { getPlanCostRates, planCosting } from './plan-costing.js';
import { recurringCosts } from './recurring-payments.js';
import { siteClosureMap } from './site-closures.js';

/*
 * Budgetplanung je Jahr (Ahmed 22.11.: „jedes Objekt Umsatzberechnung, die monatlichen und die jährlichen Sachen,
 * filtern nach Objekt, Kunde, Gesamtsummen; alle Kosten planen“).
 *
 * Umsatz je Objekt und Monat:
 *   - laufende Pauschalen im Abrechnungsmonat (monatlich jeden Monat, 2-monatlich … jährlich im Rechnungsmonat)
 *   - Turnus-Leistungen nach Ausführung (2-monatlich … jährlich) voll im Monat ihrer Fälligkeit
 *   - nur aus den Leistungen (Ahmed 26.11.): keine Vorjahreswerte, keine „Sonderleistungen wie Vorjahr“;
 *     einmalige Leistungen und Regie/je Ausführung zählen nicht
 *   - Preiserhöhung über den Lohnkostenanteil ab dem Monat der Tariferhöhung (wenn „weitergeben“)
 * Direkte Kosten je Objekt und Monat wie die Plan-Kalkulation: Lohn laut Einsatzplanung inkl. Arbeitgeberkosten
 * (× Tariferhöhung ab Monat), Nachunternehmer laut Bestellung, Material in % vom Umsatz.
 * Gemeinkosten je Kostenart mit Vorschlag (Objektleitung, Büro, Geschäftsführer aus der Einsatzplanung; Fahrzeuge,
 * Büro, Versicherung … aus wiederkehrenden Zahlungen und Ø Eingangsrechnungen der letzten 12 Monate), von Hand
 * änderbar, nach Umsatz auf die Objekte verteilt. Investitionen werden nicht verteilt (Liquidität, keine Kosten im
 * Sinne der Kalkulation).
 */

export type CostAuto = 'lead' | 'office' | 'gf' | 'special' | 'cost' | 'none';
export const COST_CATS: { key: string; label: string; auto: CostAuto; invest?: boolean }[] = [
  { key: 'objektleitung', label: 'Objektleitung (Lohn + AG-Kosten)', auto: 'lead' },
  { key: 'buero_personal', label: 'Büromitarbeiter (Lohn + AG-Kosten)', auto: 'office' },
  { key: 'geschaeftsfuehrer', label: 'Geschäftsführer', auto: 'gf' },
  { key: 'sonderreinigung', label: 'Sonderreinigung (Lohn + AG-Kosten)', auto: 'special' },
  { key: 'fahrzeuge', label: 'Fahrzeuge (Leasing, Tanken, Reparatur, Versicherung)', auto: 'cost' },
  { key: 'buero', label: 'Büro & Miete (Miete, Nebenkosten, Büromaterial)', auto: 'cost' },
  { key: 'versicherung', label: 'Versicherungen', auto: 'cost' },
  { key: 'it', label: 'IT, Software & Telefon', auto: 'cost' },
  { key: 'beratung', label: 'Steuerberater, Rechtsanwalt, Beratung', auto: 'cost' },
  { key: 'werbung', label: 'Werbung & Akquise', auto: 'cost' },
  { key: 'schulung', label: 'Schulung, Arbeitsschutz, Arbeitskleidung', auto: 'cost' },
  { key: 'bank', label: 'Bank & Zinsen', auto: 'cost' },
  { key: 'sonstiges', label: 'Sonstige Gemeinkosten', auto: 'cost' },
  { key: 'investitionen', label: 'Investitionen (Fahrzeuge, Maschinen, IT)', auto: 'none', invest: true },
];
export const COST_LABEL = Object.fromEntries(COST_CATS.map((c) => [c.key, c.label])) as Record<
  string,
  string
>;

const CYCLE_MONTHS: Record<string, number> = {
  monatlich: 1,
  zweimonatlich: 2,
  quartalsweise: 3,
  halbjaehrlich: 6,
  jaehrlich: 12,
};
const MONTHS = Array.from({ length: 12 }, (_, i) => i);
const zero = () => MONTHS.map(() => 0n);
const mKey = (year: number, i: number) => `${year}-${String(i + 1).padStart(2, '0')}`;
const sum = (a: bigint[]) => a.reduce((x, y) => x + y, 0n);
const round = (num: bigint, den: bigint) =>
  num >= 0n ? (num * 2n + den) / (den * 2n) : -((-num * 2n + den) / (den * 2n));

/** Betrag centgenau nach Gewichten aufteilen (Rest an die größten Reste). */
export function splitBy(total: bigint, weights: bigint[]): bigint[] {
  const s = sum(weights.map((w) => (w > 0n ? w : 0n)));
  if (s === 0n || total === 0n) return weights.map(() => 0n);
  const ws = weights.map((w) => (w > 0n ? w : 0n));
  const neg = total < 0n;
  const t = neg ? -total : total;
  const base = ws.map((w) => (t * w) / s);
  let rest = t - sum(base);
  const order = ws
    .map((w, i) => ({ i, r: (t * w) % s }))
    .sort((a, b) => (b.r > a.r ? 1 : b.r < a.r ? -1 : 0));
  for (const o of order) {
    if (rest <= 0n) break;
    if (ws[o.i] === 0n) continue;
    base[o.i]! += 1n;
    rest -= 1n;
  }
  return neg ? base.map((x) => -x) : base;
}

export interface Budget {
  id: string;
  year: number;
  status: 'entwurf' | 'freigegeben';
  wage_increase_bp: number;
  wage_increase_month: number;
  pass_on: boolean;
  extra_like_prev: boolean;
  allocate: boolean;
  note: string | null;
  computing: boolean;
  compute_error: string | null;
  computed_at: string | null;
  computed_by: string | null;
  approved_at: string | null;
  approved_by: string | null;
  /** Urlaubstage je Vollzeit-Jahr (Standard 30) */
  vacation_days: number;
  /** Kranktage je Vollzeit-Jahr von Hand (null = Ø aus den Daten) */
  sick_days: number | null;
  sick_days_auto: number | null;
  sick_basis: string | null;
  /** Material in % vom Umsatz (Basispunkte, Standard 3 %) */
  material_bp: number;
  /** Objekte ohne Einsätze und ohne NU-Bestellung: Nachunternehmer-Anteil vom Umsatz (Standard 80 %) */
  nu_estimate_bp: number;
}

export interface BudgetCostRow {
  id: string;
  category: string;
  label: string;
  amounts: bigint[];
  suggested: bigint[] | null;
  source: string | null;
  manual: boolean;
  invest: boolean;
  sort: number;
  note: string | null;
}

export interface BudgetAdjustment {
  id: string;
  site_id: string | null;
  customer_id: string | null;
  label: string;
  from_month: number;
  to_month: number;
  revenue_month: bigint;
  cost_month: bigint;
  /** Stunden je Monat von Hand (z. B. neues Objekt ohne Einsatzplanung) × Stundensatz inkl. AG-Kosten */
  hours_month: number;
  wage_cents: bigint;
  /** Stunden ersetzen die Einsatzplanung des Objekts in diesen Monaten */
  replace_plan: boolean;
  /** Nachunternehmerkosten je Monat von Hand (Spalte NU) */
  sub_month: bigint;
  /** ersetzt die NU-Kosten laut Bestellung in diesen Monaten */
  replace_sub: boolean;
  note: string | null;
}

const BUDGET_COLS = (sql: Sql) => sql`
  id, year, status, wage_increase_bp, wage_increase_month, pass_on, extra_like_prev, allocate, note, computing,
  compute_error, computed_at::text, computed_by, approved_at::text, approved_by, vacation_days::float8 as vacation_days,
  sick_days::float8 as sick_days, sick_days_auto::float8 as sick_days_auto, sick_basis,
  material_bp, nu_estimate_bp`;

export async function listBudgets(sql: Sql) {
  return sql<{ id: string; year: number; status: string; computed_at: string | null }[]>`
    select id, year, status, computed_at::text from app.budgets order by year desc`;
}

/**
 * Laufende Berechnungen dieses Server-Prozesses. Die Spalte `computing` allein reicht nicht: Startet der Server mitten in
 * einer Berechnung neu (automatisches Update), bliebe sie für immer auf „läuft“. Maßgeblich ist daher, ob dieser Prozess
 * die Berechnung wirklich ausführt; ein liegengebliebenes Kennzeichen wird beim Lesen zurückgesetzt.
 */
const running = new Map<string, number>();
/** letzter automatischer Versuch je Budget (keine Endlosschleife, wenn die Berechnung scheitert) */
const lastAuto = new Map<string, number>();
const COMPUTE_TIMEOUT_MS = 15 * 60_000;

async function fixStale(sql: Sql, b: Budget | undefined): Promise<Budget | null> {
  if (!b) return null;
  if (b.computing && !running.has(b.id)) {
    await sql`update app.budgets set computing = false,
                compute_error = coalesce(compute_error, 'Berechnung wurde unterbrochen (Server-Neustart) – bitte neu berechnen')
              where id = ${b.id} and computing`;
    return {
      ...b,
      computing: false,
      compute_error:
        b.compute_error ?? 'Berechnung wurde unterbrochen (Server-Neustart) – bitte neu berechnen',
    };
  }
  return b;
}

export async function getBudget(sql: Sql, year: number): Promise<Budget | null> {
  const [b] = await sql<Budget[]>`select ${BUDGET_COLS(sql)} from app.budgets where year = ${year}`;
  return fixStale(sql, b);
}

async function budgetById(sql: Sql, id: string): Promise<Budget> {
  const [b] = await sql<Budget[]>`select ${BUDGET_COLS(sql)} from app.budgets where id = ${id}`;
  const f = await fixStale(sql, b);
  if (!f) throw new BusinessError('Budget nicht gefunden');
  return f;
}

/** Budget für ein Jahr anlegen (mit allen Kostenarten), vorhandenes zurückgeben. */
export async function ensureBudget(sql: Sql, year: number, actor: string): Promise<Budget> {
  if (!Number.isInteger(year) || year < 2020 || year > 2100) throw new BusinessError('Jahr ungültig');
  const have = await getBudget(sql, year);
  if (have) return have;
  const id = randomUUID();
  await sql.begin(async (tx) => {
    await tx`insert into app.budgets (id, year, created_by) values (${id}, ${year}, ${actor})
             on conflict (year) do nothing`;
    const [b] = await tx<{ id: string }[]>`select id from app.budgets where year = ${year}`;
    if (b!.id !== id) return;
    let sort = 0;
    for (const c of COST_CATS)
      await tx`insert into app.budget_costs (id, budget_id, category, label, amounts, invest, sort)
               values (${randomUUID()}, ${id}, ${c.key}, ${c.label}, ${zero().map(String)}::bigint[], ${!!c.invest}, ${sort++})`;
    await tx`insert into app.audit_log (actor, action, entity, entity_id, details)
             values (${actor}, 'create', 'budget', ${id}, ${sql.json({ year })})`;
  });
  return (await getBudget(sql, year))!;
}

const assertDraft = (b: Budget) => {
  if (b.status !== 'entwurf') throw new BusinessError('Budget ist freigegeben – erst wieder öffnen');
};

export async function saveBudgetSettings(
  sql: Sql,
  id: string,
  s: {
    wage_increase_bp: number;
    wage_increase_month: number;
    pass_on: boolean;
    extra_like_prev: boolean;
    allocate: boolean;
    note: string | null;
    vacation_days?: number;
    sick_days?: number | null;
    material_bp?: number;
    nu_estimate_bp?: number;
  },
  actor: string,
) {
  assertDraft(await budgetById(sql, id));
  if (s.vacation_days != null && !(s.vacation_days >= 0 && s.vacation_days <= 60))
    throw new BusinessError('Urlaubstage: 0 bis 60');
  if (s.sick_days != null && !(s.sick_days >= 0 && s.sick_days <= 100))
    throw new BusinessError('Kranktage: 0 bis 100');
  if (s.vacation_days != null)
    await sql`update app.budgets set vacation_days = ${s.vacation_days}, sick_days = ${s.sick_days ?? null}
              where id = ${id}`;
  if (s.material_bp != null) {
    if (!Number.isInteger(s.material_bp) || s.material_bp < 0 || s.material_bp > 5000)
      throw new BusinessError('Material: 0 bis 50 %');
    await sql`update app.budgets set material_bp = ${s.material_bp} where id = ${id}`;
  }
  if (s.nu_estimate_bp != null) {
    if (!Number.isInteger(s.nu_estimate_bp) || s.nu_estimate_bp < 0 || s.nu_estimate_bp > 10000)
      throw new BusinessError('Nachunternehmer-Anteil: 0 bis 100 %');
    await sql`update app.budgets set nu_estimate_bp = ${s.nu_estimate_bp} where id = ${id}`;
  }
  if (!Number.isInteger(s.wage_increase_bp) || s.wage_increase_bp < 0 || s.wage_increase_bp > 5000)
    throw new BusinessError('Tariferhöhung: 0 bis 50 %');
  if (!Number.isInteger(s.wage_increase_month) || s.wage_increase_month < 1 || s.wage_increase_month > 12)
    throw new BusinessError('Monat der Tariferhöhung ungültig');
  await sql`update app.budgets set wage_increase_bp = ${s.wage_increase_bp},
              wage_increase_month = ${s.wage_increase_month}, pass_on = ${s.pass_on},
              extra_like_prev = ${s.extra_like_prev}, allocate = ${s.allocate}, note = ${s.note},
              updated_at = now() where id = ${id}`;
  await sql`insert into app.audit_log (actor, action, entity, entity_id, details)
            values (${actor}, 'save', 'budget', ${id}, ${sql.json({ ...s })})`;
}

export async function setBudgetStatus(
  sql: Sql,
  id: string,
  status: 'entwurf' | 'freigegeben',
  actor: string,
) {
  const b = await budgetById(sql, id);
  if (status === 'freigegeben') {
    if (!b.computed_at) throw new BusinessError('Bitte das Budget zuerst berechnen');
    if (b.computing) throw new BusinessError('Berechnung läuft noch');
  }
  await sql`update app.budgets set status = ${status},
              approved_at = ${status === 'freigegeben' ? sql`now()` : null},
              approved_by = ${status === 'freigegeben' ? actor : null}, updated_at = now() where id = ${id}`;
  await sql`insert into app.audit_log (actor, action, entity, entity_id, details)
            values (${actor}, ${status === 'freigegeben' ? 'approve' : 'reopen'}, 'budget', ${id}, ${sql.json({ year: b.year })})`;
}

// --------------------------------------------------------------------------------------------- Umsatz je Objekt

export interface SiteRevenue {
  flat: bigint[];
  cycle: bigint[];
  increase: bigint[];
  extra: bigint[];
  prev: bigint[];
  /** nur monatlich abgerechnete Pauschalen (Schalter „nur monatliche Leistungen“) */
  monthly: bigint[];
  monthlyInc: bigint[];
}

/** Umsatz je Objekt und Monat eines Jahres aus den Leistungen, siehe Kopfkommentar. */
export async function budgetRevenue(
  sql: Sql,
  year: number,
  opts: { wageBp: number; wageMonth: number; passOn: boolean },
): Promise<Map<string, SiteRevenue>> {
  const yStart = `${year}-01-01`;
  const yEnd = `${year}-12-31`;
  const services = await sql<
    {
      id: string;
      site_id: string;
      kind: string;
      billing_cycle: string;
      quantity_milli: bigint;
      unit_price_cents: bigint;
      unit_code: string;
      valid_from: string;
      valid_to: string | null;
      work_days: number[] | null;
      hours_per_day_milli: bigint | null;
      labor_bp: number | null;
      done_at: string | null;
      done_any: boolean;
      no_bill_months: number[] | null;
    }[]
  >`
    select ss.id, ss.site_id, ss.kind::text as kind, ss.billing_cycle::text as billing_cycle, ss.quantity_milli,
           ss.unit_price_cents, ss.unit_code, ss.valid_from::text, ss.valid_to::text, ss.work_days,
           ss.hours_per_day_milli, coalesce(ss.labor_share_bp, st.labor_share_bp) as labor_bp, ss.no_bill_months,
           (select max(e.date_from)::text from app.service_executions e where e.service_id = ss.id) as done_at,
           exists (select 1 from app.service_executions e where e.service_id = ss.id) as done_any
      from app.site_services ss join app.sites s on s.id = ss.site_id join app.customers c on c.id = s.customer_id
      left join app.service_types st on st.id = ss.service_type_id
     where (ss.active or ss.ended_auto) and s.active and not c.is_internal
       and ss.valid_from <= ${yEnd} and (ss.valid_to is null or ss.valid_to >= ${yStart})`;
  const closed = await siteClosureMap(sql, [...new Set(services.map((s) => s.site_id))]);
  const out = new Map<string, SiteRevenue>();
  const row = (site: string) => {
    let r = out.get(site);
    if (!r) {
      r = {
        flat: zero(),
        cycle: zero(),
        increase: zero(),
        extra: zero(),
        prev: zero(),
        monthly: zero(),
        monthlyInc: zero(),
      };
      out.set(site, r);
    }
    return r;
  };
  const incStart = mKey(year, opts.wageMonth - 1) + '-01';
  const addInc = (r: SiteRevenue, i: number, net: bigint, sv: (typeof services)[number]) => {
    if (!opts.passOn || !opts.wageBp || !sv.labor_bp || i < opts.wageMonth - 1 || sv.valid_from >= incStart)
      return;
    const v = round(net * BigInt(sv.labor_bp) * BigInt(opts.wageBp), 100_000_000n);
    r.increase[i]! += v;
    if (sv.kind === 'monthly_flat' && sv.billing_cycle === 'monatlich') r.monthlyInc[i]! += v;
  };
  const netOf = (sv: (typeof services)[number], start: string, end: string) => {
    const qty =
      autoQuantity(
        {
          unitCode: sv.unit_code,
          workDays: sv.work_days,
          hoursPerDay: sv.hours_per_day_milli,
          closures: closed.get(sv.site_id) ?? null,
        },
        start,
        end,
        sv.valid_from,
        sv.valid_to,
      ) ?? BigInt(sv.quantity_milli);
    return lineNet(qty as Quantity, BigInt(sv.unit_price_cents) as Cents);
  };
  for (const sv of services) {
    const r = row(sv.site_id);
    const step = CYCLE_MONTHS[sv.billing_cycle];
    const skip = (i: number) => !!sv.no_bill_months?.includes(i + 1);
    if (sv.kind === 'monthly_flat' && step) {
      // laufende Pauschale wie der Monatslauf (Ahmed 23.11.): voller Rechnungsbetrag im Abrechnungsmonat
      // (monatlich jeden Monat, quartalsweise … im Monat der Rechnung), ohne „Monate ohne Rechnung“
      for (const i of MONTHS) {
        if (skip(i)) continue;
        const p = billingPeriod(sv.billing_cycle as BillingCycle, sv.valid_from, mKey(year, i));
        if (!p || sv.valid_from > p.end || (sv.valid_to && sv.valid_to < p.start)) continue;
        const net = netOf(sv, p.start, p.end);
        r.flat[i]! += net;
        if (sv.billing_cycle === 'monatlich') r.monthly[i]! += net;
        addInc(r, i, net, sv);
      }
    } else if (step && step > 1) {
      // nach Ausführung: voller Betrag im Fälligkeitsmonat (letzte Ausführung + Zyklus, sonst Beginn, dann alle n Monate)
      const base = sv.done_at ?? sv.valid_from;
      let idx = Number(base.slice(0, 4)) * 12 + Number(base.slice(5, 7)) - 1 + (sv.done_at ? step : 0);
      const yIdx = year * 12;
      while (idx < yIdx) idx += step;
      for (; idx < yIdx + 12; idx += step) {
        const i = idx - yIdx;
        const { start, end } = monthBounds(mKey(year, i));
        if (sv.valid_to && sv.valid_to < start) break;
        if (sv.valid_from > end || skip(i)) continue;
        const net = netOf(sv, start, end);
        r.cycle[i]! += net;
        addInc(r, i, net, sv);
      }
    }
    // einmalige Leistungen und Regie/je Ausführung zählen im Budget nicht (Ahmed 23.11.)
  }
  for (const [k, r] of out)
    if (![...r.flat, ...r.cycle, ...r.prev, ...r.extra].some((x) => x !== 0n)) out.delete(k);
  return out;
}

// --------------------------------------------------------------------------------------------- Gemeinkosten

function costCategoryOf(category: string | null, ccNumber: string | null, text: string): string {
  const t = text.toLowerCase();
  if (category === 'fahrzeuge' || ccNumber === '9100') return 'fahrzeuge';
  if (category === 'versicherung') return 'versicherung';
  if (category === 'bank') return 'bank';
  if (category === 'miete') return 'buero';
  if (ccNumber === '9300') return 'werbung';
  if (ccNumber === '9400') return 'schulung';
  if (/steuerber|rechtsanw|anwalt|kanzlei|beratung|notar|wirtschaftspr/.test(t)) return 'beratung';
  if (
    /telekom|vodafone|\bo2\b|telefon|mobilfunk|software|microsoft|ionos|lizenz|computer|internet|server/.test(
      t,
    )
  )
    return 'it';
  if (/versicher|allianz|devk|ergo|axa|hdi/.test(t)) return 'versicherung';
  if (/miete|nebenkosten|strom|reinigung büro/.test(t)) return 'buero';
  if (ccNumber === '9000') return 'buero';
  return 'sonstiges';
}

async function costSuggestions(sql: Sql, year: number) {
  const res = new Map<string, { amounts: bigint[]; src: string[] }>();
  const add = (cat: string, i: number, v: bigint, src: string) => {
    const e = res.get(cat) ?? { amounts: zero(), src: [] };
    e.amounts[i]! += v;
    if (!e.src.includes(src)) e.src.push(src);
    res.set(cat, e);
  };
  // wiederkehrende Zahlungen mit Kostenstelle, auf das Planjahr fortgeschrieben
  const rec = await recurringCosts(sql, `${year}-01-01`, `${year}-12-31`);
  const recIds = new Set(rec.map((r) => r.recurring_id));
  if (rec.length) {
    const ccs = await sql<{ id: string; number: string }[]>`
      select id, number from app.cost_centers where id = any(${[...new Set(rec.map((r) => r.cost_center_id))]}::uuid[])`;
    for (const r of rec) {
      if (r.category === 'material') continue;
      const cc = ccs.find((x) => x.id === r.cost_center_id)?.number ?? null;
      add(
        costCategoryOf(r.category, cc, `${r.name} ${r.payee}`),
        Number(r.month.slice(5, 7)) - 1,
        r.net,
        'wiederkehrende Zahlungen',
      );
    }
  }
  // Ø Eingangsrechnungen an allgemeinen Kostenstellen der letzten 12 vollen Monate (je Monat gleich)
  const [win] = await sql<{ from: string; to: string }[]>`
    select (date_trunc('month', (now() at time zone 'Europe/Berlin')::date) - interval '12 months')::date::text as from,
           (date_trunc('month', (now() at time zone 'Europe/Berlin')::date) - interval '1 day')::date::text as to`;
  const { from, to } = win!;
  const inc = await sql<{ category: string; number: string; text: string; net: bigint }[]>`
    select a.category, cc.number,
           coalesce(su.name, bt.counterparty_name, '') || ' ' || coalesce(i.note, bt.purpose, '') as text,
           sum(a.net_cents)::bigint as net
      from app.booked_cost_lines a join app.cost_centers cc on cc.id = a.cost_center_id
      left join app.incoming_invoices i on a.source = 'eingang' and i.id = a.ref_id
      left join app.suppliers su on su.id = i.supplier_id
      left join app.bank_transactions bt on a.source = 'bank' and bt.id = a.ref_id
     where a.cost_center_id is not null and a.site_id is null
       and a.category not in ('material', 'umsatzsteuer', 'koerperschaftsteuer')
       and a.month between ${from} and ${to}
     group by 1, 2, 3`;
  const yearly = new Map<string, bigint>();
  for (const r of inc) {
    const cat = costCategoryOf(r.category, r.number, r.text);
    yearly.set(cat, (yearly.get(cat) ?? 0n) + BigInt(r.net));
  }
  const fmt = (d: string) => `${d.slice(5, 7)}/${d.slice(0, 4)}`;
  for (const [cat, total] of yearly) {
    const per = splitBy(
      total,
      MONTHS.map(() => 1n),
    );
    for (const i of MONTHS) add(cat, i, per[i]!, `Ø Eingangsrechnungen ${fmt(from)}–${fmt(to)}`);
  }
  void recIds;
  return res;
}

// --------------------------------------------------------------------------------------------- Berechnung

/** Budget neu berechnen (Entwurf): Umsatz, direkte Kosten je Objekt/Monat und Vorschläge der Gemeinkosten. */
export async function computeBudget(sql: Sql, id: string, actor: string) {
  const b = await budgetById(sql, id);
  assertDraft(b);
  const year = b.year;
  const rates = await getPlanCostRates(sql);
  const factor = (i: number) =>
    i >= b.wage_increase_month - 1 ? BigInt(10000 + b.wage_increase_bp) : 10000n;
  const inc = (v: bigint, i: number) => round(v * factor(i), 10000n);
  const revenue = await budgetRevenue(sql, year, {
    wageBp: b.wage_increase_bp,
    wageMonth: b.wage_increase_month,
    passOn: b.pass_on,
  });
  const direct = new Map<
    string,
    {
      minutes: number[];
      labor: bigint[];
      gross: bigint[];
      holiday: bigint[];
      sub: bigint[];
      subMonthly: bigint[];
    }
  >();
  const dRow = (site: string) => {
    let r = direct.get(site);
    if (!r) {
      r = {
        minutes: MONTHS.map(() => 0),
        labor: zero(),
        gross: zero(),
        holiday: zero(),
        sub: zero(),
        subMonthly: zero(),
      };
      direct.set(site, r);
    }
    return r;
  };
  const emps = await sql<
    {
      id: string;
      employment_type: string | null;
      tags: string[] | null;
      full_name: string;
      md: string | null;
    }[]
  >`select e.id, e.employment_type::text, e.tags, e.first_name || ' ' || e.last_name as full_name,
           (select managing_director from app.company limit 1) as md from app.employees e`;
  const empMap = new Map(emps.map((e) => [e.id, e]));
  const internal = new Set(
    (
      await sql<{ id: string }[]>`
        select s.id from app.sites s join app.customers c on c.id = s.customer_id
         where c.is_internal and s.id <> ${SPECIAL_SITE_ID}`
    ).map((x) => x.id),
  );
  // Büro (Ahmed 11.12.: „Bürokosten, Objektleiter nie zu Kunde direkt, sondern zu den Gemeinkosten“):
  // Mitarbeitende mit eigenem Benutzerkonto bzw. Tag Büro/Verwaltung/Buchhaltung, Geschäftsführer
  const officeIds = new Set(
    emps
      .filter(
        (e) =>
          isManagingDirector(e.tags, { name: e.full_name, managingDirector: e.md }) ||
          (e.tags ?? []).some((t) => /büro|buero|verwaltung|buchhaltung|geschäftsf/i.test(t)),
      )
      .map((e) => e.id),
  );
  for (const p of await sql<{ employee_id: string }[]>`
    select employee_id from app.profiles where employee_id is not null`)
    officeIds.add(p.employee_id);
  type PersCat = 'lead' | 'office' | 'gf' | 'special';
  const persons = new Map<
    string,
    {
      cat: PersCat;
      name: string;
      personnel_no: string;
      minutes: number[];
      gross: bigint[];
      employer: bigint[];
      amounts: bigint[];
    }
  >();
  for (const i of MONTHS) {
    const month = mKey(year, i);
    const { start, end } = monthBounds(month);
    const plan = await planCosting(
      sql,
      { from: month, to: month },
      { cachedLabor: true, skipGf: true, skipIds: officeIds, subMonthly: true },
    );
    for (const r of plan.rows) {
      // interne Objekte und Sonderreinigung (Ahmed 11.12.: Sonderreiniger ohne eigenen Umsatz → Gemeinkosten)
      if (r.internal || r.site_id === SPECIAL_SITE_ID) continue;
      const d = dRow(r.site_id);
      d.minutes[i]! += r.minutes;
      d.labor[i]! += inc(r.labor, i);
      d.gross[i]! += inc(r.gross, i);
      d.holiday[i]! += inc(r.holiday, i);
      d.sub[i]! += r.subcontractor;
      d.subMonthly[i]! += r.subMonthly ?? 0n;
    }
    // Personal der Gemeinkosten: Objektleitungen (überall), Büro und Geschäftsführer (interne Objekte / ohne Objekt)
    const [others, leads] = await Promise.all([
      laborFromPayroll(sql, start, end, { salaryOnly: true, cached: true }),
      laborFromPayroll(sql, start, end, { salaryOnly: true, cached: true, leads: 'only' }),
    ]);
    const all = [...others.filter((x) => !x.lead), ...leads];
    const byEmp = new Map<string, typeof all>();
    for (const x of all) byEmp.set(x.employee_id, [...(byEmp.get(x.employee_id) ?? []), x]);
    for (const [empId, parts] of byEmp) {
      const e = empMap.get(empId);
      const gross = parts.reduce((a, p) => a + p.gross, 0n);
      if (gross <= 0n) continue;
      const gf = !!e && isManagingDirector(e.tags, { name: e.full_name, managingDirector: e.md });
      const employer = gf
        ? 0n
        : employerCost(
            gross,
            e?.employment_type === 'minijob' ? 'minijob' : e?.employment_type ? 'sv' : null,
            rates,
          ).costCents;
      const isLead = parts.some((p) => p.lead);
      const own =
        isLead || officeIds.has(empId)
          ? parts
          : parts.filter((p) => !p.site_id || internal.has(p.site_id) || p.site_id === SPECIAL_SITE_ID);
      const g = own.reduce((a, p) => a + p.gross, 0n);
      if (g <= 0n) continue;
      const emp = round(employer * g, gross);
      const special = own.reduce((a, p) => a + (p.site_id === SPECIAL_SITE_ID ? p.gross : 0n), 0n);
      const k: PersCat = isLead
        ? 'lead'
        : gf
          ? 'gf'
          : !officeIds.has(empId) && special * 2n >= g
            ? 'special'
            : 'office';
      const pr = persons.get(empId) ?? {
        cat: k,
        name: own[0]!.name || e?.full_name || '',
        personnel_no: own[0]!.personnel_no ?? '',
        minutes: MONTHS.map(() => 0),
        gross: zero(),
        employer: zero(),
        amounts: zero(),
      };
      if (k === 'lead' || (k === 'gf' && pr.cat !== 'lead') || (k === 'special' && pr.cat === 'office'))
        pr.cat = k;
      pr.minutes[i]! += own.reduce((a, p) => a + p.minutes, 0);
      pr.gross[i]! += inc(g, i);
      pr.employer[i]! += inc(emp, i);
      pr.amounts[i]! += inc(g + emp, i);
      persons.set(empId, pr);
    }
  }
  // Ø Kranktage je Vollzeit-Jahr aus den letzten Daten (Vorjahr des Plans, sonst davor)
  const { weekdays: planWeekdays } = countDays(`${year}-01-01`, `${year}-12-31`);
  let sickAuto: number | null = null;
  let sickBasis: string | null = null;
  for (const y of [year - 1, year - 2, year - 3]) {
    const st = await absenceStats(sql, y);
    if (!st.total.heads || !st.total.weekdays) continue;
    sickAuto = Math.round(st.total.sick_rate * planWeekdays * 10) / 10;
    const bis = st.partial ? ` bis ${st.to.slice(8, 10)}.${st.to.slice(5, 7)}.` : '';
    sickBasis =
      `Ø ${y}${bis}: Krankenquote ${(st.total.sick_rate * 100).toLocaleString('de-DE', { maximumFractionDigits: 1 })} %` +
      ` (${st.total.heads} Personen, ${st.total.sick_per_head.toLocaleString('de-DE')} Tage je Vollzeit-Jahr)`;
    break;
  }
  const materialBp = BigInt(rates.material_bp);
  const sites = new Set([...revenue.keys(), ...direct.keys()]);
  const suggestions = await costSuggestions(sql, year);
  const pay = new Map(
    (
      await sql<{ id: string; pay: string | null }[]>`
        select id, case pay_model when 'festgehalt' then 'Festgehalt' when 'tarif' then 'Tariflohn'
                    when 'individuell' then 'Stundenlohn' else null end as pay
          from app.employees where id = any(${[...persons.keys()]}::uuid[])`
    ).map((x) => [x.id, x.pay]),
  );
  await sql.begin(async (tx) => {
    const overrides = new Map(
      (
        await tx<{ employee_id: string; category: string }[]>`
          select employee_id, category from app.budget_person_overrides where budget_id = ${id}`
      ).map((o) => [o.employee_id, o.category]),
    );
    await tx`delete from app.budget_cost_persons where budget_id = ${id}`;
    const prow = [...persons].map(([empId, p]) => ({
      budget_id: id,
      employee_id: empId,
      category: overrides.get(empId) ?? p.cat,
      auto_category: p.cat,
      name: p.name,
      personnel_no: p.personnel_no || null,
      pay: pay.get(empId) ?? null,
      minutes: p.minutes,
      gross: p.gross.map(String),
      employer: p.employer.map(String),
      amounts: p.amounts.map(String),
    }));
    for (let k = 0; k < prow.length; k += 300)
      await tx`insert into app.budget_cost_persons ${tx(prow.slice(k, k + 300))}`;
    await tx`delete from app.budget_site_months where budget_id = ${id}`;
    const rows: Record<string, unknown>[] = [];
    for (const site of sites) {
      const rv = revenue.get(site);
      const d = direct.get(site);
      for (const i of MONTHS) {
        const r = {
          revenue_flat: rv?.flat[i] ?? 0n,
          revenue_cycle: rv?.cycle[i] ?? 0n,
          revenue_extra: rv?.extra[i] ?? 0n,
          revenue_increase: rv?.increase[i] ?? 0n,
          prev_revenue: rv?.prev[i] ?? 0n,
          minutes: d?.minutes[i] ?? 0,
          labor: d?.labor[i] ?? 0n,
          gross: d?.gross[i] ?? 0n,
          holiday: d?.holiday[i] ?? 0n,
          subcontractor: d?.sub[i] ?? 0n,
        };
        const rev = r.revenue_flat + r.revenue_cycle + r.revenue_extra + r.revenue_increase;
        const material = rev > 0n ? round(rev * materialBp, 10000n) : 0n;
        if (!rev && !r.prev_revenue && !r.minutes && !r.labor && !r.subcontractor) continue;
        rows.push({
          budget_id: id,
          site_id: site,
          month: i + 1,
          revenue_flat: String(r.revenue_flat),
          revenue_cycle: String(r.revenue_cycle),
          revenue_extra: String(r.revenue_extra),
          revenue_increase: String(r.revenue_increase),
          revenue_monthly: String(rv?.monthly[i] ?? 0n),
          revenue_monthly_inc: String(rv?.monthlyInc[i] ?? 0n),
          prev_revenue: String(r.prev_revenue),
          minutes: r.minutes,
          labor: String(r.labor),
          labor_gross: String(r.gross),
          labor_holiday: String(r.holiday),
          subcontractor: String(r.subcontractor),
          sub_monthly: String(d?.subMonthly[i] ?? 0n),
          material: String(material),
        });
      }
    }
    for (let k = 0; k < rows.length; k += 500)
      await tx`insert into app.budget_site_months ${tx(rows.slice(k, k + 500))}`;
    const costs = await tx<{ id: string; category: string; manual: boolean }[]>`
      select id, category, manual from app.budget_costs where budget_id = ${id}`;
    for (const c of costs) {
      const def = COST_CATS.find((x) => x.key === c.category);
      if (!def || def.auto === 'none') continue;
      let amounts: bigint[];
      let source: string;
      if (def.auto === 'lead' || def.auto === 'office' || def.auto === 'gf' || def.auto === 'special')
        continue;
      {
        const s = suggestions.get(def.key);
        amounts = s?.amounts ?? zero();
        source = s?.src.join(' + ') ?? 'keine Kosten in den letzten 12 Monaten';
      }
      await tx`update app.budget_costs set suggested = ${amounts.map(String)}::bigint[], source = ${source},
                 amounts = case when manual then amounts else ${amounts.map(String)}::bigint[] end, updated_at = now()
               where id = ${c.id}`;
    }
    await refreshPersonCosts(tx as unknown as Sql, id, year);
    await tx`update app.budgets set sick_days_auto = ${sickAuto}, sick_basis = ${sickBasis} where id = ${id}`;
    await tx`update app.budgets set computed_at = now(), computed_by = ${actor}, compute_error = null,
               updated_at = now() where id = ${id}`;
    await tx`insert into app.audit_log (actor, action, entity, entity_id, details)
             values (${actor}, 'compute', 'budget', ${id}, ${sql.json({ year, sites: sites.size })})`;
  });
}

/** Berechnung im Hintergrund starten (dauert je nach Anzahl Mitarbeitender einige Sekunden bis Minuten). */
export async function startBudgetCompute(sql: Sql, id: string, actor: string): Promise<Promise<void>> {
  const b = await budgetById(sql, id);
  assertDraft(b);
  if (running.has(id)) throw new BusinessError('Berechnung läuft bereits');
  running.set(id, Date.now());
  await sql`update app.budgets set computing = true, compute_error = null where id = ${id}`;
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error('Berechnung dauerte länger als 15 Minuten und wurde abgebrochen')),
      COMPUTE_TIMEOUT_MS,
    );
  });
  return Promise.race([computeBudget(sql, id, actor), timeout])
    .catch(async (e: unknown) => {
      const msg = e instanceof Error ? e.message : String(e);
      console.error('Budget-Berechnung', msg);
      await sql`update app.budgets set compute_error = ${msg.slice(0, 500)} where id = ${id}`.catch(() => {});
    })
    .finally(() => {
      clearTimeout(timer);
      running.delete(id);
      return sql`update app.budgets set computing = false where id = ${id}`.catch(() => {}).then(() => {});
    });
}

/** Automatisch neu rechnen – höchstens alle 30 Minuten je Budget (scheitert die Berechnung, nicht in Schleife). */
export async function startBudgetAuto(sql: Sql, id: string): Promise<boolean> {
  const last = lastAuto.get(id) ?? 0;
  if (running.has(id) || Date.now() - last < 30 * 60_000) return false;
  lastAuto.set(id, Date.now());
  void (await startBudgetCompute(sql, id, 'automatisch'));
  return true;
}

// --------------------------------------------------------------------------------------------- Gemeinkosten/Anpassungen

/** Personal-Gemeinkosten (Objektleitung, Büro, Geschäftsführer) aus den Personen neu summieren. */
async function refreshPersonCosts(sql: Sql, budgetId: string, year: number) {
  const ps = await sql<{ category: string; amounts: bigint[] }[]>`
    select category, amounts from app.budget_cost_persons where budget_id = ${budgetId}`;
  for (const cat of ['lead', 'office', 'gf', 'special'] as const) {
    const list = ps.filter((p) => p.category === cat);
    const amounts = zero();
    for (const p of list) for (const i of MONTHS) amounts[i]! += BigInt(p.amounts[i]!);
    const n = list.length;
    const source = `Einsatzplanung/Lohnarten ${year} (${n} ${n === 1 ? 'Person' : 'Personen'})`;
    const keys = COST_CATS.filter((c) => c.auto === cat).map((c) => c.key);
    await sql`update app.budget_costs set suggested = ${amounts.map(String)}::bigint[], source = ${source},
                amounts = case when manual then amounts else ${amounts.map(String)}::bigint[] end, updated_at = now()
              where budget_id = ${budgetId} and category = any(${keys})`;
  }
}

export interface BudgetPerson {
  employee_id: string;
  category: 'lead' | 'office' | 'gf' | 'special' | 'none';
  auto_category: 'lead' | 'office' | 'gf' | 'special';
  name: string;
  personnel_no: string | null;
  pay: string | null;
  minutes: number[];
  gross: bigint[];
  employer: bigint[];
  amounts: bigint[];
}

export async function budgetPersons(sql: Sql, budgetId: string): Promise<BudgetPerson[]> {
  const rows = await sql<BudgetPerson[]>`
    select employee_id, category, auto_category, name, personnel_no, pay, minutes, gross, employer, amounts
      from app.budget_cost_persons where budget_id = ${budgetId} order by name`;
  for (const r of rows) {
    r.gross = r.gross.map(BigInt);
    r.employer = r.employer.map(BigInt);
    r.amounts = r.amounts.map(BigInt);
  }
  return rows;
}

/** Person einer anderen Kostenart zuordnen (oder nicht berücksichtigen); gilt sofort und bei jedem Neuberechnen. */
export async function setPersonCategory(
  sql: Sql,
  budgetId: string,
  employeeId: string,
  category: string,
  actor: string,
) {
  if (!['lead', 'office', 'gf', 'special', 'none', 'auto'].includes(category))
    throw new BusinessError('Unbekannte Zuordnung');
  const b = await budgetById(sql, budgetId);
  assertDraft(b);
  await sql.begin(async (tx) => {
    const [p] = await tx<{ auto_category: string; category: string }[]>`
      select auto_category, category from app.budget_cost_persons
       where budget_id = ${budgetId} and employee_id = ${employeeId} for update`;
    if (!p) throw new BusinessError('Person nicht im Budget');
    const cat = category === 'auto' ? p.auto_category : category;
    if (category === 'auto' || cat === p.auto_category)
      await tx`delete from app.budget_person_overrides where budget_id = ${budgetId} and employee_id = ${employeeId}`;
    else
      await tx`insert into app.budget_person_overrides (budget_id, employee_id, category, updated_by)
               values (${budgetId}, ${employeeId}, ${cat}, ${actor})
               on conflict (budget_id, employee_id) do update set category = excluded.category,
                 updated_by = excluded.updated_by, updated_at = now()`;
    await tx`update app.budget_cost_persons set category = ${cat}
              where budget_id = ${budgetId} and employee_id = ${employeeId}`;
    await refreshPersonCosts(tx as unknown as Sql, budgetId, b.year);
    await tx`insert into app.audit_log (actor, action, entity, entity_id, details)
             values (${actor}, 'person_category', 'budget', ${budgetId},
                     ${tx.json({ employee_id: employeeId, alt: p.category, neu: cat })})`;
  });
}

/** Objekt aus dem Budget herausnehmen bzw. wieder aufnehmen (Umsatz und direkte Kosten fallen weg). */
export async function setSiteExcluded(
  sql: Sql,
  budgetId: string,
  siteId: string,
  exclude: boolean,
  reason: string | null,
  actor: string,
) {
  const b = await budgetById(sql, budgetId);
  assertDraft(b);
  if (exclude)
    await sql`insert into app.budget_excluded_sites (budget_id, site_id, reason, created_by)
              values (${budgetId}, ${siteId}, ${reason?.trim().slice(0, 300) || null}, ${actor})
              on conflict (budget_id, site_id) do update set reason = excluded.reason`;
  else await sql`delete from app.budget_excluded_sites where budget_id = ${budgetId} and site_id = ${siteId}`;
  await sql`insert into app.audit_log (actor, action, entity, entity_id, details)
            values (${actor}, ${exclude ? 'site_exclude' : 'site_include'}, 'budget', ${budgetId},
                    ${sql.json({ site_id: siteId, reason })})`;
}

/**
 * Haben sich seit der letzten Berechnung Leistungen, Objekte, Kunden oder Einsätze geändert (z. B. neuer Kunde mit
 * Leistungen ab 01.01.)? Dann rechnet die App das Budget (Entwurf) selbst neu.
 */
/** Stand des Rechenwegs; Entwürfe, die davor berechnet wurden, werden neu berechnet. */
/** Kranktage je Vollzeit-Jahr, wenn nichts eingetragen ist (Ahmed 11.12.: „krank wahrscheinlich 5 Tage“) */
export const SICK_DEFAULT = 5;
const CALC_SINCE = '2026-12-11 19:20';

export async function budgetStale(sql: Sql, b: Budget): Promise<boolean> {
  if (b.status !== 'entwurf' || b.computing) return false;
  if (!b.computed_at) return true;
  // Rechenweg geändert (26.11.: Umsatz nur aus den Leistungen) → ältere Entwürfe einmal neu rechnen
  if (b.computed_at < CALC_SINCE) return true;
  const [r] = await sql<{ stale: boolean }[]>`
    select exists (select 1 from app.site_services where updated_at > ${b.computed_at})
        or exists (select 1 from app.sites where updated_at > ${b.computed_at})
        or exists (select 1 from app.customers where updated_at > ${b.computed_at})
        or exists (select 1 from app.shift_plans where updated_at > ${b.computed_at})
        or exists (select 1 from app.subcontracts where created_at > ${b.computed_at}) as stale`;
  return !!r?.stale;
}

/** Stündlich: Budgets (Entwurf) für dieses und kommende Jahre neu rechnen, wenn sich Grundlagen geändert haben. */
export async function refreshStaleBudgets(sql: Sql, thisYear: number): Promise<number> {
  const list = await sql<{ year: number }[]>`
    select year from app.budgets where status = 'entwurf' and year >= ${thisYear}`;
  let n = 0;
  for (const { year } of list) {
    const b = await getBudget(sql, year);
    if (!b || !(await budgetStale(sql, b))) continue;
    if (await startBudgetAuto(sql, b.id).catch(() => false)) n++;
  }
  return n;
}

const parseAmounts = (a: bigint[]) => {
  if (a.length !== 12) throw new BusinessError('Je Monat ein Betrag');
  for (const v of a) if (v < 0n || v > 100_000_000_00n) throw new BusinessError('Betrag ungültig');
  return a;
};

export async function saveCostRow(
  sql: Sql,
  budgetId: string,
  input: { id: string; label: string; category: string; amounts: bigint[]; note: string | null },
  actor: string,
) {
  assertDraft(await budgetById(sql, budgetId));
  const label = input.label.trim();
  if (!label) throw new BusinessError('Bezeichnung fehlt');
  const cat = COST_CATS.find((c) => c.key === input.category);
  if (!cat) throw new BusinessError('Kostenart unbekannt');
  const amounts = parseAmounts(input.amounts);
  const [old] = await sql<{ amounts: bigint[]; suggested: bigint[] | null; budget_id: string }[]>`
    select amounts, suggested, budget_id from app.budget_costs where id = ${input.id}`;
  if (old && old.budget_id !== budgetId) throw new BusinessError('Zeile gehört nicht zu diesem Budget');
  const manual = !old?.suggested || old.suggested.some((v, i) => BigInt(v) !== amounts[i]);
  await sql`
    insert into app.budget_costs (id, budget_id, category, label, amounts, invest, manual, note, sort, updated_by)
    values (${input.id}, ${budgetId}, ${cat.key}, ${label}, ${amounts.map(String)}::bigint[], ${!!cat.invest}, true,
            ${input.note}, 100, ${actor})
    on conflict (id) do update set label = excluded.label, amounts = excluded.amounts, note = excluded.note,
      manual = ${manual}, updated_by = excluded.updated_by, updated_at = now()`;
  await sql`insert into app.audit_log (actor, action, entity, entity_id, details)
            values (${actor}, 'save', 'budget_cost', ${input.id},
                    ${sql.json({ label, alt: old ? sum(old.amounts.map(BigInt)).toString() : null, neu: sum(amounts).toString() })})`;
}

/** Vorschlag wieder übernehmen (Betrag folgt wieder der Berechnung). */
export async function resetCostRow(sql: Sql, budgetId: string, rowId: string, actor: string) {
  assertDraft(await budgetById(sql, budgetId));
  await sql`update app.budget_costs set manual = false, amounts = coalesce(suggested, amounts), updated_by = ${actor},
              updated_at = now() where id = ${rowId} and budget_id = ${budgetId}`;
}

export async function deleteCostRow(sql: Sql, budgetId: string, rowId: string, actor: string) {
  assertDraft(await budgetById(sql, budgetId));
  const [r] = await sql<{ category: string; sort: number; label: string }[]>`
    select category, sort, label from app.budget_costs where id = ${rowId} and budget_id = ${budgetId}`;
  if (!r) return;
  if (r.sort < 100)
    throw new BusinessError('Feste Kostenarten lassen sich nicht löschen – Betrag auf 0 setzen');
  await sql`delete from app.budget_costs where id = ${rowId}`;
  await sql`insert into app.audit_log (actor, action, entity, entity_id, details)
            values (${actor}, 'delete', 'budget_cost', ${rowId}, ${sql.json({ label: r.label })})`;
}

export async function saveAdjustment(
  sql: Sql,
  budgetId: string,
  input: Omit<
    BudgetAdjustment,
    'note' | 'hours_month' | 'wage_cents' | 'replace_plan' | 'sub_month' | 'replace_sub'
  > & {
    note: string | null;
    hours_month?: number;
    wage_cents?: bigint;
    replace_plan?: boolean;
    sub_month?: bigint;
    replace_sub?: boolean;
  },
  actor: string,
) {
  const a = {
    hours_month: 0,
    wage_cents: 0n,
    replace_plan: false,
    sub_month: 0n,
    replace_sub: false,
    ...input,
  };
  assertDraft(await budgetById(sql, budgetId));
  if (!a.label.trim()) throw new BusinessError('Bezeichnung fehlt');
  if (a.from_month < 1 || a.to_month > 12 || a.to_month < a.from_month)
    throw new BusinessError('Monate ungültig');
  if (!(a.hours_month >= 0 && a.hours_month <= 100000)) throw new BusinessError('Stunden je Monat ungültig');
  if (a.hours_month > 0 && a.wage_cents <= 0n) throw new BusinessError('Stundensatz fehlt');
  if (a.sub_month < 0n) throw new BusinessError('Nachunternehmerkosten dürfen nicht negativ sein');
  if (a.revenue_month === 0n && a.cost_month === 0n && !a.hours_month && a.sub_month === 0n && !a.replace_sub)
    throw new BusinessError('Umsatz, Kosten, Nachunternehmer oder Stunden je Monat angeben');
  await sql`
    insert into app.budget_adjustments (id, budget_id, site_id, customer_id, label, from_month, to_month,
      revenue_month, cost_month, hours_month, wage_cents, replace_plan, sub_month, replace_sub, note, created_by)
    values (${a.id}, ${budgetId}, ${a.site_id}, ${a.customer_id}, ${a.label.trim()}, ${a.from_month}, ${a.to_month},
            ${a.revenue_month}, ${a.cost_month}, ${a.hours_month}, ${a.wage_cents},
            ${!!a.site_id && a.replace_plan && a.hours_month > 0}, ${a.sub_month}, ${!!a.site_id && a.replace_sub},
            ${a.note}, ${actor})
    on conflict (id) do nothing`;
  await sql`insert into app.audit_log (actor, action, entity, entity_id, details)
            values (${actor}, 'create', 'budget_adjustment', ${a.id}, ${sql.json({ label: a.label, site: a.site_id })})`;
}

/** Vorschlag Stundensatz für Stunden-Anpassungen: niedrigster aktiver Tariflohn + AG-Kosten (regulär) */
export async function defaultHourRate(sql: Sql): Promise<bigint> {
  const [w] = await sql<{ w: bigint | null }[]>`
    select min(hourly_wage_cents)::bigint as w from app.wage_levels where active`;
  const r = await getPlanCostRates(sql);
  const wage = BigInt(w?.w ?? 0n);
  return round(wage * BigInt(10000 + r.sv_employer_bp + r.levies_bp + r.accident_bp), 10000n);
}

export async function deleteAdjustment(sql: Sql, budgetId: string, adjId: string, actor: string) {
  assertDraft(await budgetById(sql, budgetId));
  await sql`delete from app.budget_adjustments where id = ${adjId} and budget_id = ${budgetId}`;
  await sql`insert into app.audit_log (actor, action, entity, entity_id) values (${actor}, 'delete', 'budget_adjustment', ${adjId})`;
}

// --------------------------------------------------------------------------------------------- Auswertung

export interface BudgetRow {
  /** Objekt-ID oder „ng:<id>“ für Neugeschäft */
  key: string;
  site_id: string | null;
  site_no: string;
  name: string;
  customer_id: string | null;
  customer_name: string;
  customer_no: string | null;
  manager_user_id: string | null;
  newBusiness: boolean;
  flat: bigint[];
  cycle: bigint[];
  extra: bigint[];
  increase: bigint[];
  adjRevenue: bigint[];
  prev: bigint[];
  revenue: bigint[];
  minutes: number[];
  /** Lohn gesamt laut Planung inkl. Feiertag und aller Nebenkosten (= wage + holiday + employer) */
  labor: bigint[];
  /** Lohnkosten (brutto für gearbeitete Stunden) */
  wage: bigint[];
  /** Feiertagslohn (brutto) */
  holiday: bigint[];
  /** Nebenkosten Lohn (Arbeitgeberanteile nur auf die Lohnkosten; Urlaub/Krank/Feiertag inkl. eigener AG-Anteile) */
  employer: bigint[];
  /** brutto aus der Planung (Lohnkosten + Feiertag) – Grundlage der Ausfallzuschläge */
  gross: bigint[];
  /** Ausfallkosten Urlaub / Krankheit (brutto) */
  vacation: bigint[];
  sick: bigint[];
  sub: bigint[];
  /** Nachunternehmer geschätzt (Objekt ohne Einsätze und ohne NU-Bestellung) */
  subEstimated: boolean;
  /** Objekt als Schule markiert: unbezahlte Ferientage abgezogen, kein Urlaubszuschlag */
  school: boolean;
  /** abgezogener Plan-Lohn (inkl. AG-Kosten) für unbezahlte Schulferien */
  schoolCut: bigint[];
  material: bigint[];
  adjCost: bigint[];
  direct: bigint[];
  db: bigint[];
  overhead: bigint[];
  result: bigint[];
}

/** Schulferien je Monat: Anteil der Arbeitstage, die bei Schul-Objekten unbezahlt sind (nach Abzug des Urlaubs) */
export function schoolBudgetFactors(year: number, vacationDays: number) {
  const inSchool = new Set<string>();
  for (const p of schoolFreePeriods())
    for (let d = p.from; d <= p.to; d = addDays(d, 1)) if (d.startsWith(`${year}-`)) inSchool.add(d);
  const work = MONTHS.map(() => 0);
  const sch = MONTHS.map(() => 0);
  for (let d = `${year}-01-01`; d <= `${year}-12-31`; d = addDays(d, 1)) {
    if (isoWeekday(d) > 5 || holidayName(d)) continue;
    const i = Number(d.slice(5, 7)) - 1;
    work[i]!++;
    if (inSchool.has(d)) sch[i]!++;
  }
  const days = sch.reduce((a, b) => a + b, 0);
  const unpaid = Math.max(0, days - vacationDays);
  const u = days > 0 ? unpaid / days : 0;
  return { days, unpaid, factor: MONTHS.map((i) => (work[i]! ? (sch[i]! / work[i]!) * u : 0)) };
}

export interface BudgetData {
  budget: Budget;
  rows: BudgetRow[];
  costs: BudgetCostRow[];
  adjustments: BudgetAdjustment[];
  /** Gemeinkosten je Monat (ohne Investitionen) */
  overhead: bigint[];
  invest: bigint[];
  /** Ausfallzeiten: Tage und Zuschläge auf den Lohn (Basispunkte) */
  absence: {
    workdays: number;
    holidays: number;
    vacation_days: number;
    sick_days: number;
    sick_auto: number | null;
    basis: string | null;
    present: number;
    vacation_bp: number;
    sick_bp: number;
    /** Schulferien-Arbeitstage im Jahr und davon unbezahlt (nach Urlaub) */
    school_days: number;
    school_unpaid: number;
  };
  /** herausgenommene Objekte (Umsatz/Kosten zählen nicht) */
  excluded: {
    site_id: string;
    site_no: string;
    name: string;
    customer_name: string;
    reason: string | null;
    revenue: bigint;
    direct: bigint;
  }[];
}

export async function budgetData(
  sql: Sql,
  year: number,
  opts: { onlyMonthly?: boolean } = {},
): Promise<BudgetData | null> {
  const budget = await getBudget(sql, year);
  if (!budget) return null;
  const [months, costs, adjustments, sites, excl] = await Promise.all([
    sql<
      {
        site_id: string;
        month: number;
        revenue_flat: bigint;
        revenue_cycle: bigint;
        revenue_extra: bigint;
        revenue_increase: bigint;
        revenue_monthly: bigint | null;
        revenue_monthly_inc: bigint | null;
        prev_revenue: bigint;
        minutes: number;
        labor: bigint;
        labor_gross: bigint;
        labor_holiday: bigint;
        subcontractor: bigint;
        sub_monthly: bigint | null;
        material: bigint;
      }[]
    >`select * from app.budget_site_months where budget_id = ${budget.id}`,
    sql<BudgetCostRow[]>`
      select id, category, label, amounts, suggested, source, manual, invest, sort, note
        from app.budget_costs where budget_id = ${budget.id} order by sort, label`,
    sql<BudgetAdjustment[]>`
      select id, site_id, customer_id, label, from_month, to_month, revenue_month, cost_month,
             hours_month::float8 as hours_month, wage_cents, replace_plan, sub_month, replace_sub, note
        from app.budget_adjustments where budget_id = ${budget.id} order by created_at`,
    sql<
      {
        id: string;
        site_no: string;
        name: string;
        customer_id: string;
        customer_name: string;
        customer_no: string | null;
        manager_user_id: string | null;
        school: boolean;
        school_done: boolean;
      }[]
    >`select s.id, s.site_no, s.name, s.customer_id, s.manager_user_id, c.name as customer_name, c.customer_no,
             coalesce(s.school_closure, false) as school,
             -- schon eingetragene Schulferien (unbezahlt) stecken im Plan-Lohn → nicht noch einmal abziehen
             (s.school_closure and exists (
               select 1 from app.absences a
                where a.auto_school and a.kind = 'unbezahlt' and a.status <> 'storniert'
                  and a.end_date >= ${`${year}-01-01`}::date and a.start_date <= ${`${year}-12-31`}::date
                  and a.employee_id in (select p.employee_id from app.shift_plans p where p.site_id = s.id))) as school_done
        from app.sites s join app.customers c on c.id = s.customer_id`,
    sql<{ site_id: string; reason: string | null }[]>`
      select site_id, reason from app.budget_excluded_sites where budget_id = ${budget.id}`,
  ]);
  const exclMap = new Map(excl.map((e) => [e.site_id, e.reason]));
  const exclSum = new Map<string, { revenue: bigint; direct: bigint }>();
  for (const c of costs) {
    c.amounts = c.amounts.map(BigInt);
    c.suggested = c.suggested ? c.suggested.map(BigInt) : null;
  }
  for (const a of adjustments) {
    a.revenue_month = BigInt(a.revenue_month);
    a.cost_month = BigInt(a.cost_month);
    a.wage_cents = BigInt(a.wage_cents);
    a.sub_month = BigInt(a.sub_month);
  }
  const siteMap = new Map(sites.map((s) => [s.id, s]));
  const custName = new Map(sites.map((s) => [s.customer_id, [s.customer_name, s.customer_no] as const]));
  const map = new Map<string, BudgetRow>();
  const blank = (key: string, init: Partial<BudgetRow>): BudgetRow => ({
    key,
    site_id: null,
    site_no: '',
    name: '',
    customer_id: null,
    customer_name: '',
    customer_no: null,
    manager_user_id: null,
    newBusiness: false,
    flat: zero(),
    cycle: zero(),
    extra: zero(),
    increase: zero(),
    adjRevenue: zero(),
    prev: zero(),
    revenue: zero(),
    minutes: MONTHS.map(() => 0),
    labor: zero(),
    wage: zero(),
    holiday: zero(),
    employer: zero(),
    gross: zero(),
    vacation: zero(),
    sick: zero(),
    sub: zero(),
    subEstimated: false,
    school: false,
    schoolCut: zero(),
    material: zero(),
    adjCost: zero(),
    direct: zero(),
    db: zero(),
    overhead: zero(),
    result: zero(),
    ...init,
  });
  const siteRow = (id: string) => {
    let r = map.get(id);
    if (!r) {
      const s = siteMap.get(id);
      r = blank(id, {
        site_id: id,
        site_no: s?.site_no ?? '',
        name: s?.name ?? '(gelöscht)',
        customer_id: s?.customer_id ?? null,
        customer_name: s?.customer_name ?? '',
        customer_no: s?.customer_no ?? null,
        manager_user_id: s?.manager_user_id ?? null,
      });
      map.set(id, r);
    }
    return r;
  };
  for (const m of months) {
    if (exclMap.has(m.site_id)) {
      const e = exclSum.get(m.site_id) ?? { revenue: 0n, direct: 0n };
      e.revenue += BigInt(m.revenue_flat) + BigInt(m.revenue_cycle) + BigInt(m.revenue_increase);
      e.direct += BigInt(m.labor) + BigInt(m.subcontractor) + BigInt(m.material);
      exclSum.set(m.site_id, e);
      continue;
    }
    const r = siteRow(m.site_id);
    const i = m.month - 1;
    if (opts.onlyMonthly) {
      // Schalter „nur monatliche Leistungen“ (Ahmed 11.12.): ohne Turnus/jährlich/quartalsweise; ältere Stände
      // ohne getrennten Wert nehmen die Pauschalen
      r.flat[i] = BigInt(m.revenue_monthly ?? m.revenue_flat);
      r.cycle[i] = 0n;
      r.increase[i] =
        m.revenue_monthly == null ? BigInt(m.revenue_increase) : BigInt(m.revenue_monthly_inc ?? 0);
    } else {
      r.flat[i] = BigInt(m.revenue_flat);
      r.cycle[i] = BigInt(m.revenue_cycle);
      // „Sonderleistungen wie Vorjahr“ und Vorjahreswerte gibt es nicht mehr (Ahmed 26.11.) – alte Stände ignorieren
      r.increase[i] = BigInt(m.revenue_increase);
    }
    r.minutes[i] = m.minutes;
    r.labor[i] = BigInt(m.labor);
    r.gross[i] = BigInt(m.labor_gross);
    r.holiday[i] = BigInt(m.labor_holiday);
    // Schalter „nur monatliche“: auch NU nur aus regelmäßigen Bestellungen (Ahmed 11.12.)
    r.sub[i] = BigInt(opts.onlyMonthly && m.sub_monthly != null ? m.sub_monthly : m.subcontractor);
    r.material[i] = BigInt(m.material);
  }
  // Stunden von Hand, die die Einsatzplanung ersetzen: geplante Stunden/Lohn dieser Monate erst leeren
  for (const a of adjustments)
    if (a.site_id && a.replace_plan && !exclMap.has(a.site_id)) {
      const r = siteRow(a.site_id);
      for (let i = a.from_month - 1; i < a.to_month; i++) {
        r.labor[i] = 0n;
        r.gross[i] = 0n;
        r.holiday[i] = 0n;
        r.minutes[i] = 0;
      }
    }
  // NU-Kosten von Hand, die die Bestellungen ersetzen: NU dieser Monate erst leeren
  for (const a of adjustments)
    if (a.site_id && a.replace_sub && !exclMap.has(a.site_id)) {
      const r = siteRow(a.site_id);
      for (let i = a.from_month - 1; i < a.to_month; i++) r.sub[i] = 0n;
    }
  for (const a of adjustments) {
    let r: BudgetRow;
    if (a.site_id && exclMap.has(a.site_id)) continue;
    if (a.site_id) r = siteRow(a.site_id);
    else {
      const [cn, cno] = (a.customer_id && custName.get(a.customer_id)) || ['', null];
      r = blank(`ng:${a.id}`, {
        name: a.label,
        newBusiness: true,
        customer_id: a.customer_id,
        customer_name: cn || 'Neugeschäft',
        customer_no: cno,
        site_no: 'NEU',
      });
      map.set(r.key, r);
    }
    const hoursCost = a.hours_month
      ? round(BigInt(Math.round(a.hours_month * 100)) * a.wage_cents, 100n)
      : 0n;
    for (let i = a.from_month - 1; i < a.to_month; i++) {
      r.adjRevenue[i]! += a.revenue_month;
      r.adjCost[i]! += a.cost_month;
      r.sub[i]! += a.sub_month;
      // Stundensatz inkl. AG-Kosten: Anteil Lohn/Nebenkosten unbekannt → zählt als Lohnkosten
      r.labor[i]! += hoursCost;
      r.gross[i]! += hoursCost;
      r.minutes[i]! += Math.round(a.hours_month * 60);
    }
  }
  // Ausfallzeiten: Zuschlag auf den Lohn = Ausfalltage ÷ Anwesenheitstage (Feiertage sind im Plan schon bezahlt)
  const days = countDays(`${year}-01-01`, `${year}-12-31`);
  const vacDays = Number(budget.vacation_days);
  const sickDays = Number(budget.sick_days ?? SICK_DEFAULT);
  const present = days.weekdays - days.holidays - vacDays - sickDays;
  const bpOf = (d: number) => (present > 0 ? Math.round((d / present) * 10000) : 0);
  const absence = {
    workdays: days.weekdays,
    holidays: days.holidays,
    vacation_days: vacDays,
    sick_days: sickDays,
    sick_auto: budget.sick_days_auto == null ? null : Number(budget.sick_days_auto),
    basis: budget.sick_basis,
    present,
    vacation_bp: bpOf(vacDays),
    sick_bp: bpOf(sickDays),
    school_days: 0,
    school_unpaid: 0,
  };
  // Schulen (Objekt als Schule markiert, Ahmed 11.12.): in den Schulferien ruht die Arbeit – der Resturlaub wird dort
  // genommen, der Rest ist unbezahlt. Plan-Lohn an Schul-Objekten wird um die unbezahlten Ferientage gekürzt
  // (Anteil Ferientage des Monats × unbezahlter Anteil), Urlaub kostet dort nichts extra (liegt in den Ferien).
  const school = schoolBudgetFactors(year, vacDays);
  for (const r of map.values()) {
    const st = r.site_id ? siteMap.get(r.site_id) : undefined;
    if (!st?.school) continue;
    r.school = true;
    if (st.school_done) continue;
    for (const i of MONTHS) {
      const f = school.factor[i]!;
      if (!f || !r.labor[i]) continue;
      const k = BigInt(Math.round(f * 10000));
      const labor = r.labor[i]!;
      const cut = round(labor * k, 10000n);
      r.labor[i] = labor - cut;
      if (r.gross[i]! > 0n && labor > 0n) r.gross[i] = r.gross[i]! - round(r.gross[i]! * cut, labor);
      if (r.holiday[i]! > r.gross[i]!) r.holiday[i] = r.gross[i]!;
      r.minutes[i] = Math.round(r.minutes[i]! * (1 - f));
      r.schoolCut[i] = cut;
    }
  }
  absence.school_days = school.days;
  absence.school_unpaid = school.unpaid;
  const rows = [...map.values()];
  const materialBp = BigInt(budget.material_bp ?? 300);
  const nuBp = BigInt(budget.nu_estimate_bp ?? 8000);
  for (const r of rows) {
    for (const i of MONTHS)
      r.revenue[i] = r.flat[i]! + r.cycle[i]! + r.extra[i]! + r.increase[i]! + r.adjRevenue[i]!;
    // Objekte ohne Einsätze und ohne NU-Bestellung (z. B. Tiefgarage, Glas): Nachunternehmer = 80 % vom Umsatz
    // (Ahmed 11.12.), Rest bleibt für uns bzw. Gemeinkosten – dann auch kein Material
    r.subEstimated =
      !!r.site_id &&
      nuBp > 0n &&
      sum(r.revenue) > 0n &&
      r.minutes.every((x) => !x) &&
      r.labor.every((x) => !x) &&
      r.sub.every((x) => !x);
    for (const i of MONTHS) {
      const rev = r.revenue[i]!;
      if (r.subEstimated) {
        r.sub[i] = rev > 0n ? round(rev * nuBp, 10000n) : 0n;
        r.material[i] = 0n;
      } else if (r.site_id) r.material[i] = rev > 0n ? round(rev * materialBp, 10000n) : 0n;
      // Lohn aufteilen: Lohnkosten, Feiertag, Urlaub, Krank (brutto) + Nebenkosten (AG-Anteile auf alles)
      const labor = r.labor[i]!;
      const gross = r.gross[i]! > 0n && r.gross[i]! <= labor ? r.gross[i]! : labor;
      const holiday = r.holiday[i]! <= gross ? r.holiday[i]! : 0n;
      const vacBp = r.school ? 0 : absence.vacation_bp;
      const vacG = round(gross * BigInt(vacBp), 10000n);
      const sickG = round(gross * BigInt(absence.sick_bp), 10000n);
      const totalPers = labor + round(labor * BigInt(vacBp + absence.sick_bp), 10000n);
      // Arbeitgeberanteile nach Brutto aufteilen (Ahmed 11.12.): Anteil für Urlaub, Krank, Feiertag steckt in diesen
      // Spalten, „Nebenkosten Lohn“ nur noch auf die Lohnkosten
      const ag = totalPers - gross - vacG - sickG;
      const base = gross + vacG + sickG;
      const agOf = (g: bigint) => (base > 0n && ag > 0n ? round(ag * g, base) : 0n);
      const agVac = agOf(vacG);
      const agSick = agOf(sickG);
      const agHol = agOf(holiday);
      r.vacation[i] = vacG + agVac;
      r.sick[i] = sickG + agSick;
      r.holiday[i] = holiday + agHol;
      r.wage[i] = gross - holiday;
      r.employer[i] = ag - agVac - agSick - agHol;
      // labor = Lohnkosten + Feiertag + Nebenkosten; labor + vacation + sick = Personal gesamt
      r.labor[i] = r.wage[i]! + r.holiday[i]! + r.employer[i]!;
      r.direct[i] = r.labor[i]! + r.vacation[i]! + r.sick[i]! + r.sub[i]! + r.material[i]! + r.adjCost[i]!;
      r.db[i] = r.revenue[i]! - r.direct[i]!;
    }
  }
  const overhead = zero();
  const invest = zero();
  for (const c of costs) for (const i of MONTHS) (c.invest ? invest : overhead)[i]! += c.amounts[i]!;
  // Gemeinkosten nach Umsatz des Monats auf die Objekte verteilen
  if (budget.allocate)
    for (const i of MONTHS) {
      const parts = splitBy(
        overhead[i]!,
        rows.map((r) => r.revenue[i]!),
      );
      rows.forEach((r, k) => (r.overhead[i] = parts[k]!));
    }
  for (const r of rows) for (const i of MONTHS) r.result[i] = r.db[i]! - r.overhead[i]!;
  rows.sort((a, b) =>
    a.newBusiness === b.newBusiness ? a.site_no.localeCompare(b.site_no) : a.newBusiness ? 1 : -1,
  );
  const excluded = [...exclMap].map(([site_id, reason]) => {
    const st = siteMap.get(site_id);
    const e = exclSum.get(site_id) ?? { revenue: 0n, direct: 0n };
    return {
      site_id,
      site_no: st?.site_no ?? '',
      name: st?.name ?? '(gelöscht)',
      customer_name: st?.customer_name ?? '',
      reason,
      ...e,
    };
  });
  excluded.sort((a, b) => a.site_no.localeCompare(b.site_no));
  return { budget, rows, costs, adjustments, overhead, invest, absence, excluded };
}

export const yearSum = (a: bigint[]) => sum(a);

// --------------------------------------------------------------------------------------------- Soll/Ist

export interface ActualMonth {
  month: number;
  revenue: bigint;
  direct: bigint;
  overhead: bigint;
}

/**
 * Ist je Monat (Nachkalkulation) für die abgeschlossenen Monate des Jahres: je Objekt Erlös und direkte Kosten, dazu
 * Gemeinkosten (allgemeine Kostenstellen, interne Objekte wie Büro, Objektleitungen).
 */
export async function budgetActuals(sql: Sql, year: number, today: string) {
  const lastFull =
    Number(today.slice(0, 4)) > year
      ? 12
      : Number(today.slice(0, 4)) < year
        ? 0
        : Number(today.slice(5, 7)) - 1;
  const perSite = new Map<string, { revenue: bigint[]; direct: bigint[] }>();
  const months: ActualMonth[] = [];
  for (let i = 0; i < lastFull; i++) {
    const month = mKey(year, i);
    const { start, end } = monthBounds(month);
    const [{ rows, general }, leads] = await Promise.all([
      siteCosting(sql, month, undefined, { cachedLabor: true }),
      laborFromPayroll(sql, start, end, { cached: true, leads: 'only' }),
    ]);
    let rev = 0n;
    let dir = 0n;
    let oh = general.reduce((a, g) => a + g.total, 0n) + leads.reduce((a, l) => a + l.cost, 0n);
    for (const r of rows) {
      const cost = r.labor + r.material + r.subcontractor + r.equipment + r.other;
      if (r.internal) {
        // Lohn von Objektleitungen an internen Objekten steckt schon in „leads“
        oh += cost;
        continue;
      }
      rev += r.revenue;
      dir += cost;
      const p = perSite.get(r.site_id) ?? { revenue: zero(), direct: zero() };
      p.revenue[i]! += r.revenue;
      p.direct[i]! += cost;
      perSite.set(r.site_id, p);
    }
    const leadInternal = leads.filter(
      (l) => l.site_id && rows.some((r) => r.internal && r.site_id === l.site_id),
    );
    oh -= leadInternal.reduce((a, l) => a + l.cost, 0n);
    months.push({ month: i + 1, revenue: rev, direct: dir, overhead: oh });
  }
  return { months, perSite, lastFull };
}
