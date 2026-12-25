import type { Sql } from '../db/client.js';
import { siteClosureMap } from './site-closures.js';
import {
  employerCost,
  ratesFor,
  isManagingDirector,
  type PayBand,
  type PlanCostRates,
} from '../domain/hr/employer-cost.js';
import { autoQuantity, monthBounds } from '../domain/invoice/calc.js';
import { type Cents, lineNet, type Quantity } from '../domain/money/money.js';
import {
  afterExecutionEstimates,
  monthRange,
  revenueLines,
  SPECIAL_SITE_ID,
  subcontractEstimates,
} from './costing.js';
import { BusinessError } from './errors.js';
import { laborFromPayroll } from './costing-labor.js';

/*
 * Plan-Kalkulation (Ahmed 23.10.: „wie eine gesamte Nachkalkulation, nur mit Soll-/Plan-Daten“):
 *   Erlös  = laufende Leistungen (Monatspauschalen, Zyklus-Leistungen anteilig je Monat)
 * − Lohn   = wie Lohnarten („Ist, sonst Plan“, Ahmed 30.10.): erfasste Zeit, sonst Einsatzplan, dazu Zeiten ohne Einsatz,
 *            Urlaub/Krank/Feiertagslohn und Zuschläge; + Arbeitgeberkosten je Person und Monat nach Lohnhöhe
 * − Nachunternehmer laut Bestellung (jeder Monat, auch wenn schon eine Rechnung gebucht ist)
 * − Material pauschal in % vom Erlös (Standard 2 %, Ahmed 27.10.; vorher Ø der letzten 3 Monate)
 */

const CYCLE_MONTHS: Record<string, number> = {
  monatlich: 1,
  zweimonatlich: 2,
  quartalsweise: 3,
  halbjaehrlich: 6,
  jaehrlich: 12,
};

export async function getPlanCostRates(sql: Sql): Promise<PlanCostRates> {
  const [r] = await sql<PlanCostRates[]>`
    select sv_employer_bp, sv_employee_bp, levies_bp, accident_bp, minijob_flat_bp, minijob_limit_cents,
           midijob_upper_cents, absence_bp, material_bp from app.plan_cost_settings where id = 1`;
  return {
    ...r!,
    minijob_limit_cents: BigInt(r!.minijob_limit_cents),
    midijob_upper_cents: BigInt(r!.midijob_upper_cents),
  };
}

export async function savePlanCostRates(sql: Sql, r: PlanCostRates, actor: string) {
  const bp = (v: number, max: number, label: string) => {
    if (!Number.isInteger(v) || v < 0 || v > max)
      throw new BusinessError(`${label}: Wert zwischen 0 und ${max / 100} %`);
    return v;
  };
  if (r.minijob_limit_cents <= 0n || r.midijob_upper_cents <= r.minijob_limit_cents)
    throw new BusinessError('Midijob-Obergrenze muss über der Minijobgrenze liegen');
  await sql`update app.plan_cost_settings set
    sv_employer_bp = ${bp(r.sv_employer_bp, 5000, 'AG-Anteil')}, sv_employee_bp = ${bp(r.sv_employee_bp, 5000, 'AN-Anteil')},
    levies_bp = ${bp(r.levies_bp, 2000, 'Umlagen')}, accident_bp = ${bp(r.accident_bp, 2000, 'Unfallversicherung')},
    minijob_flat_bp = ${bp(r.minijob_flat_bp, 6000, 'Minijob-Pauschale')}, minijob_limit_cents = ${r.minijob_limit_cents},
    midijob_upper_cents = ${r.midijob_upper_cents}, absence_bp = ${bp(r.absence_bp, 5000, 'Ausfall')},
    material_bp = ${bp(r.material_bp, 5000, 'Material')},
    updated_at = now(), updated_by = ${actor} where id = 1`;
  await sql`insert into app.audit_log (actor, action, entity) values (${actor}, 'save', 'plan_cost_settings')`;
}

export interface PlanSiteRow {
  site_id: string;
  site_no: string;
  site_name: string;
  customer_id: string;
  customer_name: string;
  customer_no: string | null;
  manager_user_id: string | null;
  /** Büro/Lager (interner Bereich): Gemeinkosten, nicht im Gesamt der Objekte */
  internal: boolean;
  revenue: bigint;
  minutes: number;
  gross: bigint;
  /** darin Feiertagslohn */
  holiday: bigint;
  employer: bigint;
  labor: bigint;
  subcontractor: bigint;
  /** nur mit Option subMonthly: NU nur aus regelmäßigen (monatlich/wöchentlich) Bestellungen */
  subMonthly?: bigint;
  material: bigint;
  margin: bigint;
  margin_bp: number | null;
}

/** Aufschlüsselung einer Zeile der Plan-Kalkulation (Ahmed 26.10.). */
export interface PlanSiteDetail {
  revenue: { service_id: string; title: string; cycle: string; months: number; amount: bigint }[];
  labor: {
    employee_id: string;
    name: string;
    personnel_no: string;
    minutes: number;
    gross: bigint;
    employer: bigint;
    bands: PayBand[];
    fixed: boolean;
    wage_cents: bigint;
    wage_assumed: boolean;
  }[];
  /** ausgestellte Rechnungen mit Leistungszeitraum im Zeitraum (zählen, wenn höher als die Pauschalen) */
  invoices?: {
    id: string;
    legacy: boolean;
    number: string;
    month: string;
    period: string | null;
    net: bigint;
  }[];
  /** eingegangene NU-Rechnungen im Zeitraum (zählen, wenn höher als laut Bestellung) */
  nuInvoices?: { id: string; invoice_no: string; supplier: string; month: string; net: bigint }[];
}

export interface PlanEmployeeRow {
  employee_id: string;
  name: string;
  personnel_no: string;
  employment_type: string | null;
  pay_model: string | null;
  minutes: number;
  gross: bigint;
  employer: bigint;
  bands: PayBand[];
  wage_assumed: boolean;
  /** Beschäftigungsart Minijob, aber geplantes Entgelt eines Monats über der Minijobgrenze */
  minijob_over: boolean;
  /** sozialversicherungspflichtig, aber geplantes Entgelt unter der Minijobgrenze → Plan vermutlich unvollständig */
  low_plan: boolean;
}

/** Cent-genaue Verteilung eines Betrags nach Gewichten (größter Rest). */
function split(total: bigint, weights: number[]): bigint[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (!sum) return weights.map(() => 0n);
  const raw = weights.map((w) => (total * BigInt(w)) / BigInt(sum));
  let rest = total - raw.reduce((a, b) => a + b, 0n);
  const order = weights
    .map((w, i) => ({ i, r: Number((total * BigInt(w)) % BigInt(sum)) }))
    .sort((a, b) => b.r - a.r);
  for (const o of order) {
    if (rest <= 0n) break;
    raw[o.i]! += 1n;
    rest -= 1n;
  }
  return raw;
}

function monthsOf(from: string, to: string): string[] {
  const out: string[] = [];
  for (let m = from; m <= to;) {
    out.push(m);
    const [y, mo] = m.split('-').map(Number) as [number, number];
    m = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`;
  }
  return out;
}

export async function planCosting(
  sql: Sql,
  period: { from: string; to: string },
  opts: { cachedLabor?: boolean; skipGf?: boolean; skipIds?: Set<string>; subMonthly?: boolean } = {},
) {
  const months = monthsOf(period.from, period.to);
  const from = monthRange(period.from).from;
  const to = monthRange(period.to).to;
  const rates = await getPlanCostRates(sql);
  const [sites, services, emps] = await Promise.all([
    sql<
      {
        id: string;
        site_no: string;
        name: string;
        customer_id: string;
        customer_name: string;
        customer_no: string | null;
        manager_user_id: string | null;
        active: boolean;
        internal: boolean;
      }[]
    >`
      select s.id, s.site_no, s.name, s.customer_id, s.manager_user_id, s.active, c.name as customer_name, c.customer_no,
             coalesce(c.is_internal, false) and s.id <> ${SPECIAL_SITE_ID} as internal
        from app.sites s join app.customers c on c.id = s.customer_id order by s.site_no`,
    sql<
      {
        site_id: string;
        quantity_milli: bigint;
        unit_price_cents: bigint;
        billing_cycle: string;
        valid_from: string;
        valid_to: string | null;
        unit_code: string;
        work_days: number[] | null;
        hours_per_day_milli: bigint | null;
        no_bill_months: number[] | null;
        id: string;
        title: string;
      }[]
    >`
      select ss.id, ss.description as title, ss.site_id, ss.quantity_milli, ss.unit_price_cents, ss.billing_cycle::text as billing_cycle,
             ss.valid_from::text, ss.valid_to::text, ss.unit_code, ss.work_days, ss.hours_per_day_milli,
             ss.no_bill_months
        from app.site_services ss join app.sites s on s.id = ss.site_id join app.customers c on c.id = s.customer_id
       where ss.active and not c.is_internal
         -- nur laufende Pauschalen; Arbeiten „nach Ausführung“ (Glas, Grundreinigung …) zählen erst in der
         -- Nachkalkulation, wenn sie abgerechnet sind (Leistungszeitraum im Monat)
         and ss.kind = 'monthly_flat'
         and ss.valid_from <= ${to} and (ss.valid_to is null or ss.valid_to >= ${from})`,
    sql<
      {
        id: string;
        name: string;
        personnel_no: string;
        employment_type: string | null;
        pay_model: string | null;
        monthly_salary_cents: bigint | null;
        wage: bigint | null;
        min_wage: bigint | null;
        tags: string[] | null;
        full_name: string;
        md: string | null;
      }[]
    >`
      select e.id, e.last_name || ', ' || e.first_name as name, e.first_name || ' ' || e.last_name as full_name,
             (select managing_director from app.company limit 1) as md, e.personnel_no, e.employment_type::text,
             e.pay_model, e.monthly_salary_cents, app.effective_wage_cents(e)::bigint as wage, e.tags,
             (select min(w.hourly_wage_cents) from app.wage_levels w where w.active)::bigint as min_wage
        from app.employees e`,
  ]);
  const siteMap = new Map(sites.map((s) => [s.id, s]));
  const details = new Map<string, PlanSiteDetail>();
  const detail = (siteId: string) => {
    let d = details.get(siteId);
    if (!d) {
      d = { revenue: [], labor: [] };
      details.set(siteId, d);
    }
    return d;
  };
  const acc = new Map<string, Omit<PlanSiteRow, 'margin' | 'margin_bp' | 'labor'>>();
  const row = (siteId: string) => {
    let r = acc.get(siteId);
    if (!r) {
      const s = siteMap.get(siteId)!;
      r = {
        site_id: s.id,
        site_no: s.site_no,
        site_name: s.name,
        customer_id: s.customer_id,
        customer_name: s.customer_name,
        customer_no: s.customer_no,
        manager_user_id: s.manager_user_id,
        internal: s.internal,
        revenue: 0n,
        minutes: 0,
        gross: 0n,
        holiday: 0n,
        employer: 0n,
        subcontractor: 0n,
        material: 0n,
      };
      acc.set(siteId, r);
    }
    return r;
  };
  // Erlös: Pauschalen je Monat, Zyklus-Leistungen anteilig (Rechnungsbetrag ÷ Monate des Zyklus)
  const closedMap = await siteClosureMap(
    sql,
    services.map((s) => s.site_id),
  );
  const planRev = new Map<string, bigint>();
  for (const m of months) {
    const { start, end } = monthBounds(m);
    for (const sv of services) {
      if (sv.valid_from > end || (sv.valid_to && sv.valid_to < start) || !siteMap.has(sv.site_id)) continue;
      // Monate ohne Rechnung (z. B. Schule im August) – nur bei monatlicher Abrechnung eindeutig
      if (sv.billing_cycle === 'monatlich' && sv.no_bill_months?.includes(Number(m.slice(5, 7)))) continue;
      // nach Arbeitstagen: Menge des Monats
      const qty =
        autoQuantity(
          {
            unitCode: sv.unit_code,
            workDays: sv.work_days,
            hoursPerDay: sv.hours_per_day_milli,
            closures: closedMap.get(sv.site_id) ?? null,
          },
          start,
          end,
          sv.valid_from,
          sv.valid_to,
        ) ?? BigInt(sv.quantity_milli);
      const net = lineNet(qty as Quantity, BigInt(sv.unit_price_cents) as Cents);
      const cm = BigInt(CYCLE_MONTHS[sv.billing_cycle] ?? 1);
      const share = (net + cm / 2n) / cm;
      row(sv.site_id).revenue += share;
      planRev.set(`${sv.site_id}|${m}`, (planRev.get(`${sv.site_id}|${m}`) ?? 0n) + share);
      const d = detail(sv.site_id).revenue;
      const it = d.find((x) => x.service_id === sv.id);
      if (it) {
        it.amount += share;
        it.months += 1;
      } else
        d.push({ service_id: sv.id, title: sv.title, cycle: sv.billing_cycle, months: 1, amount: share });
    }
  }
  // Geschriebene Rechnungen (Ahmed 16.11.: „Rechnung schon geschrieben, Plan zeigt ohne Erlöse“): je Objekt und Monat
  // zählt der höhere Wert aus laufenden Pauschalen und den ausgestellten Rechnungen mit Leistungszeitraum im Monat
  // (eigene und übernommene, wie Nachkalkulation) – Sonder-/Einzelleistungen kommen so dazu, Pauschalen nicht doppelt.
  for (const m of months) {
    const { start, end } = monthBounds(m);
    const inv = new Map<string, bigint>();
    for (const l of await revenueLines(sql, start, end)) {
      if (!l.site_id || !siteMap.has(l.site_id)) continue;
      inv.set(l.site_id, (inv.get(l.site_id) ?? 0n) + l.net);
      const d = detail(l.site_id);
      (d.invoices ??= []).push({
        id: l.invoice_id,
        legacy: l.legacy,
        number: l.number,
        month: m,
        period: l.period,
        net: l.net,
      });
    }
    for (const [site, net] of inv) {
      const plan = planRev.get(`${site}|${m}`) ?? 0n;
      if (net > plan) row(site).revenue += net - plan;
    }
  }
  // Vorgemerkte Einzelleistungen (Ahmed 16.12.: „für den Abrechnungsmonat sollten sie berücksichtigt werden“):
  // verrichtete Leistungen ohne ausgestellte Rechnung (offen oder nur im Entwurf) zählen zusätzlich im Monat ihres
  // Leistungszeitraums (mehrere Monate: tageweise verteilt). Ausgestellte stecken schon in den Rechnungen oben.
  if (months.length) {
    const { start } = monthBounds(months[0]!);
    const { end } = monthBounds(months[months.length - 1]!);
    const execs = await sql<
      {
        service_id: string;
        site_id: string;
        title: string;
        date_from: string;
        date_to: string;
        qty: string;
        price: string;
      }[]
    >`
      select x.service_id, x.site_id, sv.description as title, x.date_from::text, x.date_to::text,
             x.quantity_milli::text as qty, x.unit_price_cents::text as price
        from app.service_executions x join app.site_services sv on sv.id = x.service_id
        left join app.invoices i on i.id = x.invoice_id
       where (x.invoice_id is null or i.status = 'draft') and x.date_to >= ${start} and x.date_from <= ${end}`;
    const dayMs = 86_400_000;
    for (const x of execs) {
      if (!siteMap.has(x.site_id)) continue;
      const net = lineNet(BigInt(x.qty) as Quantity, BigInt(x.price) as Cents) as bigint;
      const a = Date.parse(x.date_from);
      const total = Math.round((Date.parse(x.date_to) - a) / dayMs) + 1;
      let given = 0n;
      for (const m of months) {
        const b = monthBounds(m);
        const lo = Math.max(a, Date.parse(b.start));
        const hi = Math.min(Date.parse(x.date_to), Date.parse(b.end));
        if (hi < lo) continue;
        const days = Math.round((hi - lo) / dayMs) + 1;
        const last = hi === Date.parse(x.date_to);
        const share = last ? net - given : (net * BigInt(days)) / BigInt(total);
        if (!last) given += share;
        row(x.site_id).revenue += share;
        const d = detail(x.site_id).revenue;
        const it = d.find((y) => y.service_id === x.service_id && y.cycle === 'vorgemerkt');
        if (it) {
          it.amount += share;
          it.months += 1;
        } else
          d.push({ service_id: x.service_id, title: x.title, cycle: 'vorgemerkt', months: 1, amount: share });
      }
    }
  }
  // Lohn wie Lohnarten / Nachkalkulation (Ahmed 30.10.): je Einsatz Ist, sonst Plan; Zeiten ohne Einsatz zählen mit,
  // Urlaub/Krank/Feiertagslohn und Zuschläge wie im Lohnexport. Arbeitgeberkosten je Person und Monat nach Lohnhöhe.
  const empMap = new Map(emps.map((e) => [e.id, e]));
  const empAcc = new Map<string, PlanEmployeeRow>();
  for (const m of months) {
    const { start, end } = monthBounds(m);
    const mr = ratesFor(rates, m);
    const byEmp = new Map<string, { site: string; minutes: number; gross: bigint; holiday: bigint }[]>();
    for (const sh of await laborFromPayroll(sql, start, end, {
      salaryOnly: true,
      cached: !!opts.cachedLabor,
    })) {
      const l = byEmp.get(sh.employee_id) ?? [];
      l.push({ site: sh.site_id, minutes: sh.minutes, gross: sh.gross, holiday: sh.holiday });
      byEmp.set(sh.employee_id, l);
    }
    for (const [empId, parts] of byEmp) {
      const e = empMap.get(empId);
      if (!e) continue;
      const wage = BigInt(e.wage ?? e.min_wage ?? 0);
      const fixed = e.pay_model === 'festgehalt' && e.monthly_salary_cents;
      const gf = isManagingDirector(e.tags, { name: e.full_name, managingDirector: e.md });
      // Budget: Geschäftsführer nur in den Gemeinkosten, nicht im Lohn der Objekte (sonst doppelt)
      if ((gf && opts.skipGf) || opts.skipIds?.has(empId)) continue;
      const gross = parts.reduce((a, p) => a + p.gross, 0n);
      const { band, costCents } = gf
        ? { band: 'gf' as const, costCents: 0n }
        : employerCost(
            gross,
            e.employment_type === 'minijob' ? 'minijob' : e.employment_type ? 'sv' : null,
            mr,
          );
      // Arbeitgeberkosten nach Lohnanteil je Objekt; Anteil „ohne Objekt“ fällt weg (wie in der Nachkalkulation)
      const shown = parts.filter((p) => p.site && siteMap.has(p.site));
      const minutes = shown.reduce((a, p) => a + p.minutes, 0);
      const gw = parts.map((p) => Number(p.gross > 0n ? p.gross : 0n));
      const cAll = split(costCents, gw.some((x) => x > 0) ? gw : parts.map((p) => p.minutes || 1));
      const sitesOf = shown.map((p) => p.site);
      const w = shown.map((p) => p.minutes);
      const g = shown.map((p) => p.gross);
      const c = shown.map((p) => cAll[parts.indexOf(p)]!);
      sitesOf.forEach((id, i) => {
        const r = row(id);
        r.minutes += w[i]!;
        r.gross += g[i]!;
        r.holiday += shown[i]!.holiday;
        r.employer += c[i]!;
        const dl = detail(id).labor;
        const it = dl.find((x) => x.employee_id === empId);
        if (it) {
          it.minutes += w[i]!;
          it.gross += g[i]!;
          it.employer += c[i]!;
          if (!it.bands.includes(band)) it.bands.push(band);
        } else
          dl.push({
            employee_id: empId,
            name: e.name,
            personnel_no: e.personnel_no,
            minutes: w[i]!,
            gross: g[i]!,
            employer: c[i]!,
            bands: [band],
            fixed: !!fixed,
            wage_cents: wage,
            wage_assumed: !fixed && e.wage === null,
          });
      });
      const ea = empAcc.get(empId) ?? {
        employee_id: empId,
        name: e.name,
        personnel_no: e.personnel_no,
        employment_type: e.employment_type,
        pay_model: e.pay_model,
        minutes: 0,
        gross: 0n,
        employer: 0n,
        bands: [],
        wage_assumed: !fixed && e.wage === null,
        minijob_over: false,
        low_plan: false,
      };
      ea.minutes += minutes;
      ea.gross += gross;
      ea.employer += costCents;
      if (!ea.bands.includes(band)) ea.bands.push(band);
      if (e.employment_type === 'minijob' && gross > mr.minijob_limit_cents) ea.minijob_over = true;
      if (!gf && e.employment_type && e.employment_type !== 'minijob' && gross <= mr.minijob_limit_cents)
        ea.low_plan = true;
      empAcc.set(empId, ea);
    }
  }
  // Nachunternehmer je Objekt und Monat (Ahmed 16.11.: „er hat Rechnung gestellt, muss rein“): laut Bestellung
  // (regelmäßige wie bisher, einmalige/nach Ausführung im Monat des Endes bzw. Beginns) – ist im Monat eine höhere
  // NU-Rechnung eingegangen (Kostenstelle, Leistungsmonat), zählt die Rechnung. So nichts doppelt.
  const nuEst = new Map<string, bigint>();
  for (const m of months) {
    const { start, end } = monthBounds(m);
    for (const e of await subcontractEstimates(sql, start, end, undefined, { plan: true }))
      nuEst.set(`${e.site_id}|${m}`, (nuEst.get(`${e.site_id}|${m}`) ?? 0n) + BigInt(e.cost));
  }
  const nuMon = new Map<string, bigint>();
  if (opts.subMonthly)
    for (const m of months) {
      const { start, end } = monthBounds(m);
      for (const e of await subcontractEstimates(sql, start, end, undefined, {
        plan: true,
        recurringOnly: true,
      }))
        nuMon.set(`${e.site_id}|${m}`, (nuMon.get(`${e.site_id}|${m}`) ?? 0n) + BigInt(e.cost));
    }
  // Bestellungen nach Ausführung (einmalig, quartalsweise …), auch Sammelbestellungen (Ahmed 16.11.)
  for (const [k, v] of await afterExecutionEstimates(sql, months, { plan: true }))
    nuEst.set(k, (nuEst.get(k) ?? 0n) + v);
  const invRows = await sql<
    { id: string; invoice_no: string; supplier: string; site_id: string; mon: string; net: bigint }[]
  >`
    select l.ref_id as id, coalesce(i.invoice_no, 'Kontoumsatz') as invoice_no,
           coalesce(su.name, t.counterparty_name, '') as supplier, l.site_id, to_char(l.month, 'YYYY-MM') as mon,
           sum(l.net_cents)::bigint as net
      from app.booked_cost_lines l
      left join app.incoming_invoices i on l.source = 'eingang' and i.id = l.ref_id
      left join app.suppliers su on su.id = i.supplier_id
      left join app.bank_transactions t on l.source = 'bank' and t.id = l.ref_id
     where l.category = 'nachunternehmer' and l.site_id is not null and l.month between ${from} and ${to}
     group by 1, 2, 3, l.site_id, l.month
     order by l.month, 2`;
  const nuInv = new Map<string, bigint>();
  for (const v of invRows) {
    nuInv.set(`${v.site_id}|${v.mon}`, (nuInv.get(`${v.site_id}|${v.mon}`) ?? 0n) + BigInt(v.net));
    if (siteMap.has(v.site_id)) {
      const d = detail(v.site_id);
      (d.nuInvoices ??= []).push({
        id: v.id,
        invoice_no: v.invoice_no,
        supplier: v.supplier,
        month: v.mon,
        net: BigInt(v.net),
      });
    }
  }
  for (const k of new Set([...nuEst.keys(), ...nuInv.keys()])) {
    const site = k.split('|')[0]!;
    if (!siteMap.has(site)) continue;
    const est = nuEst.get(k) ?? 0n;
    const inv = nuInv.get(k) ?? 0n;
    row(site).subcontractor += inv > est ? inv : est;
    if (opts.subMonthly) {
      // nur regelmäßige: höhere Rechnung nur, wenn die ganze Schätzung aus regelmäßigen Bestellungen stammt
      const mon = nuMon.get(k) ?? 0n;
      const r = row(site);
      r.subMonthly = (r.subMonthly ?? 0n) + (mon === est && inv > est ? inv : mon);
    }
  }
  // Material pauschal: Erlös × Satz, kaufmännisch auf Cent
  for (const r of acc.values())
    if (r.revenue > 0n) r.material = (r.revenue * BigInt(rates.material_bp) + 5000n) / 10000n;
  const rows: PlanSiteRow[] = [...acc.values()]
    .filter((r) => r.revenue || r.minutes || r.gross || r.subcontractor || r.material)
    .map((r) => {
      const labor = r.gross + r.employer;
      const margin = r.revenue - labor - r.subcontractor - r.material;
      return {
        ...r,
        labor,
        margin,
        margin_bp: r.revenue !== 0n ? Number((margin * 10000n) / r.revenue) : null,
      };
    })
    .sort((a, b) => a.site_no.localeCompare(b.site_no));
  const employees = [...empAcc.values()].sort((a, b) => a.name.localeCompare(b.name, 'de'));
  for (const d of details.values()) {
    d.revenue.sort((a, b) => a.title.localeCompare(b.title, 'de'));
    d.labor.sort((a, b) => Number(b.gross + b.employer - a.gross - a.employer));
  }
  return {
    rows,
    employees,
    details,
    rates,
    months: months.length,
  };
}
