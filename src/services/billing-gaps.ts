import type { Sql } from '../db/client.js';
import {
  calculateDraft,
  monthBounds,
  monthLabelDe,
  monthlyRunLines,
  todayBerlin,
} from '../domain/invoice/calc.js';
import type { BranchScope } from './branches.js';
import { BusinessError } from './errors.js';
import { releaseVoidedRuns, runMonthly, toRunService, VOIDED_SQL, type RunService } from './invoices.js';
import { siteClosureMap } from './site-closures.js';

/*
 * Vergessene Abrechnungsmonate (Audit 25.12.2026): regelmäßige Leistungen, deren Monat vorbei ist und für die es
 * keine Rechnung (auch keinen Entwurf) gibt. Vor der Umstellung (bis September 2026) rechnete Fortytools ab –
 * diese Monate zählen nicht. Von Hand oder noch in Fortytools geschriebene Rechnungen am Objekt gelten als Abrechnung,
 * sobald ihr Betrag im Monat die fehlenden Leistungen deckt.
 */
export const GAPS_FROM = '2026-10';

export interface BillingGap {
  month: string;
  service_id: string;
  description: string;
  site_id: string;
  site_no: string;
  site_name: string;
  customer_id: string;
  customer_name: string;
  net: bigint;
  /** Nummer der stornierten bzw. voll korrigierten Rechnung (neu abrechnen) */
  voided: string | null;
}

export interface BillingGapMonth {
  month: string;
  label: string;
  net: bigint;
  sites: number;
  rows: BillingGap[];
}

const nextMonth = (m: string) => {
  const [y, mo] = m.split('-').map(Number) as [number, number];
  return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`;
};

export async function billingGaps(
  sql: Sql,
  opts: { today?: string; from?: string; siteId?: string; scope?: BranchScope | null } = {},
): Promise<BillingGapMonth[]> {
  const current = (opts.today ?? todayBerlin()).slice(0, 7);
  let from = opts.from ?? GAPS_FROM;
  // höchstens 12 Monate zurück
  const floor = `${Number(current.slice(0, 4)) - 1}-${current.slice(5, 7)}`;
  if (from < floor) from = floor;
  const months: string[] = [];
  for (let m = from; m < current; m = nextMonth(m)) months.push(m);
  if (!months.length) return [];
  const start = monthBounds(months[0]!).start;
  const end = monthBounds(months.at(-1)!).end;

  const services = (
    await sql<
      (RunService & {
        site_no: string;
        site_name: string;
        customer_id: string;
        customer_name: string;
      })[]
    >`
    select ss.*, s.site_no, s.name as site_name, c.id as customer_id, c.name as customer_name
      from app.site_services ss join app.sites s on s.id = ss.site_id join app.customers c on c.id = s.customer_id
     where ss.kind = 'monthly_flat' and (ss.active or ss.ended_auto) and s.active and c.active and not c.is_internal
       and ss.valid_from <= ${end} and (ss.valid_to is null or ss.valid_to >= ${start})
       and ${opts.siteId ? sql`s.id = ${opts.siteId}` : sql`true`}
     order by s.site_no, ss.sort_order, ss.description`
  ).filter((s) => !opts.scope || opts.scope.sites.has(s.site_id));
  if (!services.length) return [];
  const ids = services.map((s) => s.id);
  const siteIds = [...new Set(services.map((s) => s.site_id))];

  const [closures, runs, waivers, linked, loose] = await Promise.all([
    siteClosureMap(sql, siteIds),
    sql<{ service_id: string; month: string; number: string | null; voided: boolean }[]>`
      select r.service_id, r.month, i.number, coalesce(${VOIDED_SQL(sql)}, false) as voided
        from app.monthly_run_services r join app.invoices i on i.id = r.invoice_id
       where r.month >= ${months[0]!} and r.service_id = any(${ids}::uuid[])`,
    sql<{ service_id: string; month: string }[]>`
      select service_id, month from app.billing_waivers where service_id = any(${ids}::uuid[])`,
    // Positionen mit Verknüpfung zur Leistung (z. B. kopierte oder von Hand ergänzte Rechnung)
    sql<{ service_id: string; ps: string; pe: string }[]>`
      select il.source_service_id as service_id, coalesce(il.period_start, i.period_start)::text as ps,
             coalesce(il.period_end, i.period_end, il.period_start, i.period_start)::text as pe
        from app.invoice_lines il join app.invoices i on i.id = il.invoice_id
       where il.source_service_id = any(${ids}::uuid[]) and i.kind in ('invoice', 'partial', 'final')
         and il.net_cents > 0 and not coalesce(${VOIDED_SQL(sql)}, false)
         and coalesce(il.period_end, i.period_end, il.period_start, i.period_start) >= ${start}
         and coalesce(il.period_start, i.period_start) <= ${end}`,
    // Positionen ohne Verknüpfung am Objekt (von Hand geschrieben bzw. noch in Fortytools)
    sql<{ site_id: string; ps: string; pe: string; net: bigint }[]>`
      select s.id as site_id, coalesce(il.period_start, i.period_start)::text as ps,
             coalesce(il.period_end, i.period_end, il.period_start, i.period_start)::text as pe, il.net_cents as net
        from app.invoice_lines il join app.invoices i on i.id = il.invoice_id
        join app.sites s on s.id = i.site_id
          or (i.site_id is null and s.customer_id = i.customer_id and position('(' || s.site_no || ')' in coalesce(il.detail, '')) > 0)
       where il.source_service_id is null and s.id = any(${siteIds}::uuid[])
         and i.kind in ('invoice', 'partial', 'final') and not coalesce(${VOIDED_SQL(sql)}, false)
         and coalesce(il.period_end, i.period_end, il.period_start, i.period_start) >= ${start}
         and coalesce(il.period_start, i.period_start) <= ${end}
      union all
      select l.site_id, coalesce(l.period_start, li.delivery_date, li.issue_date)::text, coalesce(l.period_end, l.period_start, li.delivery_date, li.issue_date)::text,
             l.net_cents
        from app.legacy_invoice_lines l join app.legacy_invoices li on li.id = l.invoice_id
       where l.site_id = any(${siteIds}::uuid[])
         and coalesce(l.period_end, l.period_start, li.delivery_date, li.issue_date) >= ${start}
         and coalesce(l.period_start, li.delivery_date, li.issue_date) <= ${end}`,
  ]);
  const runOf = new Map(runs.map((r) => [`${r.service_id}|${r.month}`, r]));
  const waived = new Set(waivers.map((w) => `${w.service_id}|${w.month}`));

  const out: BillingGapMonth[] = [];
  for (const month of months) {
    const b = monthBounds(month);
    const overlaps = (x: { ps: string; pe: string }) => x.ps <= b.end && x.pe >= b.start;
    const bySite = new Map<string, BillingGap[]>();
    const linkedNow = new Set(linked.filter(overlaps).map((l) => l.service_id));
    for (const sv of services) {
      const key = `${sv.id}|${month}`;
      const run = runOf.get(key);
      if (waived.has(key) || (run && !run.voided) || linkedNow.has(sv.id)) continue;
      const lines = monthlyRunLines(
        [toRunService({ ...sv, closures: closures.get(sv.site_id) ?? null })],
        month,
      );
      if (!lines.length) continue;
      const net = calculateDraft(lines).net as bigint;
      if (net <= 0n) continue;
      const row: BillingGap = {
        month,
        service_id: sv.id,
        description: sv.description,
        site_id: sv.site_id,
        site_no: sv.site_no,
        site_name: sv.site_name,
        customer_id: sv.customer_id,
        customer_name: sv.customer_name,
        net,
        voided: run?.voided ? run.number : null,
      };
      bySite.set(sv.site_id, [...(bySite.get(sv.site_id) ?? []), row]);
    }
    const rows: BillingGap[] = [];
    let sites = 0;
    for (const [siteId, list] of bySite) {
      const need = list.reduce((a, r) => a + r.net, 0n);
      const have = loose
        .filter((l) => l.site_id === siteId && overlaps(l))
        .reduce((a, l) => a + BigInt(l.net), 0n);
      if (have > 0n && have * 100n >= need * 95n) continue; // durch andere Rechnung gedeckt
      rows.push(...list);
      sites++;
    }
    if (rows.length)
      out.push({ month, label: monthLabelDe(month), net: rows.reduce((a, r) => a + r.net, 0n), sites, rows });
  }
  return out.reverse();
}

const parseKeys = (keys: string[]) =>
  keys.flatMap((k) => {
    const m = /^([0-9a-f-]{36})\|(\d{4}-(?:0[1-9]|1[0-2]))$/.exec(k);
    return m ? [{ service_id: m[1]!, month: m[2]! }] : [];
  });

/** Entwürfe für die gewählten Leistungen/Monate anlegen (Monatslauf je Objekt; schon Abgerechnetes bleibt unberührt). */
export async function billGaps(sql: Sql, keys: string[], actor: string) {
  const sel = parseKeys(keys);
  if (!sel.length) throw new BusinessError('Bitte mindestens eine Leistung ankreuzen');
  const sites = await sql<{ id: string; site_id: string }[]>`
    select id, site_id from app.site_services where id = any(${sel.map((s) => s.service_id)}::uuid[])`;
  const siteOf = new Map(sites.map((s) => [s.id, s.site_id]));
  const byMonth = new Map<string, Set<string>>();
  for (const s of sel) {
    const site = siteOf.get(s.service_id);
    if (site) byMonth.set(s.month, (byMonth.get(s.month) ?? new Set()).add(site));
  }
  const created: string[] = [];
  const failed: string[] = [];
  for (const [month, set] of [...byMonth].sort()) {
    for (const site of set) await releaseVoidedRuns(sql, site, month, actor);
    const r = await runMonthly(sql, month, actor, { siteIds: [...set] });
    created.push(...[...r.created, ...r.appended].map((x) => x.invoiceId));
    failed.push(...r.failed.map((f) => `${f.siteName}: ${f.reason}`));
  }
  return { created: [...new Set(created)], failed };
}

/** Bewusst nicht abrechnen (z. B. Leistung nicht erbracht, anders berechnet) – mit Grund, rücknehmbar. */
export async function waiveGaps(sql: Sql, keys: string[], note: string, actor: string) {
  const sel = parseKeys(keys);
  if (!sel.length) throw new BusinessError('Bitte mindestens eine Leistung ankreuzen');
  if (!note.trim()) throw new BusinessError('Bitte kurz angeben, warum nicht abgerechnet wird');
  await sql.begin(async (tx) => {
    for (const s of sel)
      await tx`insert into app.billing_waivers (service_id, month, note, created_by)
               values (${s.service_id}, ${s.month}, ${note.trim().slice(0, 300)}, ${actor}) on conflict do nothing`;
    await tx`insert into app.audit_log (actor, action, entity, details)
             values (${actor}, 'billing_waive', 'site_service', ${tx.json({ items: sel, note: note.trim() } as never)})`;
  });
  return sel.length;
}

export async function unwaiveGap(sql: Sql, key: string, actor: string) {
  const [s] = parseKeys([key]);
  if (!s) throw new BusinessError('Ungültige Angabe');
  await sql.begin(async (tx) => {
    await tx`delete from app.billing_waivers where service_id = ${s.service_id} and month = ${s.month}`;
    await tx`insert into app.audit_log (actor, action, entity, entity_id, details)
             values (${actor}, 'billing_unwaive', 'site_service', ${s.service_id}, ${tx.json({ month: s.month } as never)})`;
  });
}

export async function listWaivers(sql: Sql) {
  return sql<
    {
      service_id: string;
      month: string;
      note: string;
      created_by: string;
      site: string;
      description: string;
    }[]
  >`
    select w.service_id, w.month, w.note, w.created_by, s.name || ' (' || s.site_no || ')' as site, ss.description
      from app.billing_waivers w join app.site_services ss on ss.id = w.service_id join app.sites s on s.id = ss.site_id
     where w.created_at > now() - interval '400 days' order by w.month desc, s.site_no limit 200`;
}
