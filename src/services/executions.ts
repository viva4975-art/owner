import { createHash, randomUUID } from 'node:crypto';
import { siteClosureMap } from './site-closures.js';
import type { Sql } from '../db/client.js';
import {
  type BillingCycle,
  autoQuantity,
  formatDateDe,
  nextDueDate,
  serviceDetail,
  serviceLineText,
  weeksLine,
} from '../domain/invoice/calc.js';
import type { Cents, Quantity, VatRate } from '../domain/money/money.js';
import { BusinessError } from './errors.js';
import { type BillAddress, billAddressKey, writeLines } from './invoices.js';
import { effectiveBilling } from './masterdata.js';

/**
 * Leistungen „je Ausführung“ und „einmalig“ verrichten (wie Fortytools): Leistungen am Objekt ankreuzen, Datum von
 * (bis) setzen → vorgemerkte Ausführung. Unter Rechnungen → Entwürfe werden daraus Rechnungsentwürfe – je Kunde,
 * Objekt oder alle auf einmal. Ziel der Rechnung wie im Monatslauf: eigene Rechnung → Sammelrechnung der Gruppe →
 * Rechnung je Objekt.
 */

/** Feste ID (UUID-v4-Format) aus einem Schlüssel → doppeltes Absenden legt nichts doppelt an. */
const uuidOf = (s: string) => {
  const h = createHash('md5').update(s).digest('hex').split('');
  h[12] = '4';
  h[16] = '89ab'[parseInt(h[16]!, 16) & 3]!;
  const x = h.join('');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
};

export const isPerExecution = (cycle: BillingCycle, kind: string) =>
  cycle === 'einmalig' || cycle === 'je_ausfuehrung' || kind !== 'monthly_flat';
/** Spätestens so viele Tage vor der Fälligkeit erscheint eine Zyklus-Leistung als „fällig“. */
export const DUE_AHEAD_DAYS = 14;

export interface ExecutableService {
  id: string;
  description: string;
  note: string | null;
  billing_cycle: BillingCycle;
  unit_code: string;
  quantity_milli: bigint;
  unit_price_cents: bigint;
  valid_from: string;
  valid_to: string | null;
  work_days: number[] | null;
  hours_per_day_milli: bigint | null;
  /** einmalige Leistung schon verrichtet */
  done_at: string | null;
  open_count: number;
  /** 2-monatlich … jährlich nach Ausführung: nächste Fälligkeit (Beginn bzw. letzte Ausführung + Zyklus) */
  next_due?: string | null;
}

/** Leistungen eines Objekts, die je Ausführung abgerechnet werden. */
export async function executableServices(sql: Sql, siteId: string) {
  const rows = await sql<ExecutableService[]>`
    select v.id, v.description, v.note, v.billing_cycle::text as billing_cycle, v.unit_code, v.quantity_milli,
           v.unit_price_cents, v.valid_from::text as valid_from, v.valid_to::text as valid_to,
           v.work_days, v.hours_per_day_milli,
           (select max(e.date_from)::text from app.service_executions e where e.service_id = v.id) as done_at,
           (select count(*)::int from app.service_executions e where e.service_id = v.id and e.invoice_id is null)
             as open_count
      from app.site_services v
     where v.site_id = ${siteId} and (v.active or v.ended_auto)
       and (v.billing_cycle in ('einmalig', 'je_ausfuehrung') or v.kind <> 'monthly_flat')
     order by v.sort_order, v.description`;
  return rows.map((r) => ({ ...r, next_due: nextDueDate(r.billing_cycle, r.valid_from, r.done_at) }));
}

export interface DueCycleService {
  id: string;
  description: string;
  billing_cycle: BillingCycle;
  site_id: string;
  site_no: string;
  site_name: string;
  customer_name: string;
  next_due: string;
}

/**
 * Nach Ausführung abgerechnete Zyklus-Leistungen (2-monatlich … jährlich), die fällig sind oder in den nächsten
 * Tagen fällig werden und noch keine offene (vorgemerkte) Ausführung haben.
 */
export async function dueCycleServices(sql: Sql, today: string, aheadDays = DUE_AHEAD_DAYS) {
  const rows = await sql<
    (Omit<DueCycleService, 'next_due'> & {
      valid_from: string;
      valid_to: string | null;
      done_at: string | null;
    })[]
  >`
    select v.id, v.description, v.billing_cycle::text as billing_cycle, v.site_id, s.site_no, s.name as site_name,
           c.name as customer_name, v.valid_from::text as valid_from, v.valid_to::text as valid_to,
           (select max(e.date_from)::text from app.service_executions e where e.service_id = v.id) as done_at
      from app.site_services v join app.sites s on s.id = v.site_id join app.customers c on c.id = s.customer_id
     where v.active and s.active and c.active and not c.is_internal and v.kind <> 'monthly_flat'
       and v.billing_cycle in ('zweimonatlich', 'quartalsweise', 'halbjaehrlich', 'jaehrlich')
       and not exists (select 1 from app.service_executions e where e.service_id = v.id and e.invoice_id is null)`;
  const limit = new Date(Date.parse(`${today}T12:00:00Z`) + aheadDays * 86_400_000)
    .toISOString()
    .slice(0, 10);
  return rows
    .map((r) => ({ ...r, next_due: nextDueDate(r.billing_cycle, r.valid_from, r.done_at)! }))
    .filter((r) => r.next_due <= limit && (!r.valid_to || r.next_due <= r.valid_to))
    .sort((a, b) => a.next_due.localeCompare(b.next_due));
}

export interface ExecuteInput {
  siteId: string;
  /** Formular-Kennung (einmal je angezeigtem Formular) – macht das Absenden idempotent */
  token: string;
  dateFrom: string;
  dateTo: string | null;
  items: { serviceId: string; quantity: bigint | null }[];
}

export async function executeServices(sql: Sql, p: ExecuteInput, actor: string): Promise<number> {
  if (!p.items.length) throw new BusinessError('Bitte mindestens eine Leistung ankreuzen');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.dateFrom)) throw new BusinessError('Bitte Datum „von“ angeben');
  const to = p.dateTo || p.dateFrom;
  if (to < p.dateFrom) throw new BusinessError('Datum „bis“ liegt vor „von“');
  let n = 0;
  await sql.begin(async (tx) => {
    for (const it of p.items) {
      const [sv] = await tx<
        {
          site_id: string;
          description: string;
          active: boolean;
          billing_cycle: string;
          quantity_milli: bigint;
          unit_price_cents: bigint;
          valid_from: string;
          valid_to: string | null;
          unit_code: string;
          work_days: number[] | null;
          hours_per_day_milli: bigint | null;
        }[]
      >`select site_id, description, (active or ended_auto) as active, billing_cycle::text as billing_cycle, quantity_milli, unit_price_cents,
               valid_from::text as valid_from, valid_to::text as valid_to, unit_code, work_days, hours_per_day_milli
          from app.site_services where id = ${it.serviceId} for update`;
      if (!sv || sv.site_id !== p.siteId) throw new BusinessError('Leistung gehört nicht zu diesem Objekt');
      if (!sv.active) throw new BusinessError(`„${sv.description}“ ist nicht aktiv`);
      if (p.dateFrom < sv.valid_from || (sv.valid_to && to > sv.valid_to))
        throw new BusinessError(
          `„${sv.description}“ gilt vom ${formatDateDe(sv.valid_from)}${sv.valid_to ? ` bis ${formatDateDe(sv.valid_to)}` : ''} – Datum außerhalb`,
        );
      const id = uuidOf(`exec:${p.token}:${it.serviceId}`);
      // Menge nach Arbeitstagen (Leistung je Tag/Stunde mit Wochentagen): leer = aus dem Zeitraum berechnet
      const qty =
        it.quantity ??
        autoQuantity(
          {
            unitCode: sv.unit_code,
            workDays: sv.work_days,
            hoursPerDay: sv.hours_per_day_milli,
            closures: sv.work_days?.length
              ? ((await siteClosureMap(tx, [p.siteId])).get(p.siteId) ?? null)
              : null,
          },
          p.dateFrom,
          to,
          p.dateFrom,
          to,
          'touch',
        ) ??
        sv.quantity_milli;
      if (qty <= 0n) throw new BusinessError(`„${sv.description}“: Menge muss größer 0 sein`);
      const res = await tx`
        insert into app.service_executions (id, service_id, site_id, date_from, date_to, quantity_milli,
                                            unit_price_cents, created_by)
        values (${id}, ${it.serviceId}, ${p.siteId}, ${p.dateFrom}, ${to}, ${qty}, ${sv.unit_price_cents}, ${actor})
        on conflict (id) do nothing`;
      n += res.count;
    }
    await tx`insert into app.audit_log (actor, action, entity, entity_id, details)
             values (${actor}, 'execute_services', 'site', ${p.siteId},
                     ${tx.json({ from: p.dateFrom, to, services: p.items.map((i) => i.serviceId) })})`;
  });
  return n;
}

export interface OpenExecution {
  id: string;
  service_id: string;
  site_id: string;
  date_from: string;
  date_to: string;
  quantity_milli: bigint;
  unit_price_cents: bigint;
  description: string;
  unit_code: string;
  note: string | null;
  site_no: string;
  site_name: string;
  customer_id: string;
  customer_no: string;
  customer_name: string;
  created_by: string;
}

export async function listOpenExecutions(sql: Sql, f: { siteId?: string } = {}) {
  return sql<OpenExecution[]>`
    select e.id, e.service_id, e.site_id, e.date_from::text as date_from, e.date_to::text as date_to,
           e.quantity_milli, e.unit_price_cents, v.description, v.lv_pos, v.unit_code, v.note, s.site_no, s.name as site_name,
           c.id as customer_id, c.customer_no, c.name as customer_name, e.created_by
      from app.service_executions e
      join app.site_services v on v.id = e.service_id
      join app.sites s on s.id = e.site_id
      join app.customers c on c.id = s.customer_id
     where e.invoice_id is null and ${f.siteId ? sql`e.site_id = ${f.siteId}` : sql`true`}
     order by c.name, s.site_no, e.date_from`;
}

/**
 * Einmalige Leistungen, die noch nie verrichtet wurden – erscheinen direkt unter „Aus Einzelleistungen erstellen“
 * (ohne vorher „Leistungen verrichten“). ID = `svc:<Leistung>`; Datum = Beginn (bzw. Ende) der Leistung.
 */
export async function pendingOnceServices(sql: Sql): Promise<OpenExecution[]> {
  return sql<OpenExecution[]>`
    select 'svc:' || v.id as id, v.id as service_id, v.site_id, v.valid_from::text as date_from,
           coalesce(v.valid_to, v.valid_from)::text as date_to, v.quantity_milli, v.unit_price_cents,
           v.description, v.unit_code, v.note, s.site_no, s.name as site_name,
           c.id as customer_id, c.customer_no, c.name as customer_name, '' as created_by
      from app.site_services v
      join app.sites s on s.id = v.site_id
      join app.customers c on c.id = s.customer_id
     where (v.active or v.ended_auto) and v.billing_cycle = 'einmalig' and not c.is_internal and v.quantity_milli > 0
       and not exists (select 1 from app.service_executions e where e.service_id = v.id)
     order by c.name, s.site_no, v.valid_from`;
}

/**
 * Auswahl aus „Aus Einzelleistungen“: `svc:<Leistung>` (einmalige Leistung ohne Ausführung) wird jetzt verrichtet
 * (feste ID je Leistung → doppelt absenden legt nichts doppelt an). Gibt die Ausführungs-IDs zurück.
 */
export async function resolveExecutionIds(sql: Sql, ids: string[], actor: string): Promise<string[]> {
  const out: string[] = [];
  for (const raw of ids) {
    if (!raw.startsWith('svc:')) {
      out.push(raw);
      continue;
    }
    const serviceId = raw.slice(4);
    const [sv] = await sql<{ site_id: string; valid_from: string; valid_to: string | null }[]>`
      select site_id, valid_from::text as valid_from, valid_to::text as valid_to
        from app.site_services where id = ${serviceId} and billing_cycle = 'einmalig'`;
    if (!sv) throw new BusinessError('Leistung nicht gefunden');
    await executeServices(
      sql,
      {
        siteId: sv.site_id,
        token: 'once',
        dateFrom: sv.valid_from,
        dateTo: sv.valid_to ?? sv.valid_from,
        items: [{ serviceId, quantity: null }],
      },
      actor,
    );
    out.push(uuidOf(`exec:once:${serviceId}`));
  }
  return out;
}

/** Vorgemerkte (noch nicht abgerechnete) Ausführung zurücknehmen. */
export async function deleteExecution(sql: Sql, id: string, actor: string) {
  const res = await sql`delete from app.service_executions where id = ${id} and invoice_id is null`;
  if (!res.count) throw new BusinessError('Ausführung steht schon auf einer Rechnung – dort Entwurf löschen');
  await sql`insert into app.audit_log (actor, action, entity, entity_id) values (${actor}, 'delete', 'service_execution', ${id})`;
}

/**
 * Rechnungsentwürfe aus vorgemerkten Ausführungen. Gruppierung wie Monatslauf. Jede Ausführung landet höchstens
 * auf einem Entwurf (Zeilensperre + invoice_id). Gibt die erzeugten Entwürfe zurück.
 */
export async function draftsFromExecutions(
  sql: Sql,
  ids: string[],
  invoiceDate: string | null,
  actor: string,
): Promise<string[]> {
  if (!ids.length) throw new BusinessError('Bitte mindestens eine Ausführung auswählen');
  if (invoiceDate && !/^\d{4}-\d{2}-\d{2}$/.test(invoiceDate))
    throw new BusinessError('Rechnungsdatum ungültig');
  const created: string[] = [];
  await sql.begin(async (tx) => {
    const rows = await tx<
      (OpenExecution & {
        street: string | null;
        postal_code: string | null;
        city: string | null;
        site_group: string | null;
        sv_group: string | null;
        separate_invoice: boolean;
        bill_address: BillAddress | null;
        group_active: boolean | null;
        group_combine: boolean | null;
        group_name: string | null;
        order_reference: string | null;
        sv_order_reference: string | null;
        lv_pos: string | null;
        work_days: number[] | null;
        intro_text: string | null;
        closing_text: string | null;
        reverse_charge: boolean;
      })[]
    >`
      select e.id, e.service_id, e.site_id, e.date_from::text as date_from, e.date_to::text as date_to,
             e.quantity_milli, e.unit_price_cents, v.description, v.lv_pos, v.work_days, v.unit_code, v.note, s.site_no,
             s.name as site_name, s.street, s.postal_code, s.city, c.id as customer_id, c.customer_no,
             c.name as customer_name, e.created_by, s.invoice_group_id as site_group, v.invoice_group_id as sv_group,
             v.separate_invoice, v.bill_address, g.active as group_active, g.combine as group_combine, g.name as group_name,
             coalesce(g.order_reference, s.order_reference) as order_reference, v.order_reference as sv_order_reference,
             g.intro_text, g.closing_text,
             c.reverse_charge
        from app.service_executions e
        join app.site_services v on v.id = e.service_id
        join app.sites s on s.id = e.site_id
        join app.customers c on c.id = s.customer_id
        left join app.invoice_groups g on g.id = coalesce(v.invoice_group_id, s.invoice_group_id)
       where e.id in ${tx(ids)} and e.invoice_id is null
       order by s.site_no, e.date_from, e.created_at, v.sort_order, v.description
         for update of e`;
    type Row = (typeof rows)[number];
    const closures = await siteClosureMap(tx, [...new Set(rows.map((r) => r.site_id))]);
    const units = new Map<string, Row[]>();
    for (const r of rows) {
      const gid = r.sv_group ?? r.site_group;
      const useGroup = r.group_active ? gid : null;
      const addrKey = r.bill_address ? billAddressKey(r.bill_address) : null;
      const combined = !r.separate_invoice && !addrKey && !!useGroup && !!r.group_combine;
      const key = r.separate_invoice
        ? `service:${r.service_id}:${r.id}`
        : addrKey
          ? `${r.site_id}|addr:${addrKey}`
          : combined
            ? `group:${useGroup}`
            : useGroup && useGroup !== r.site_group
              ? `${r.site_id}|${useGroup}`
              : r.site_id;
      units.set(key, [...(units.get(key) ?? []), r]);
    }
    for (const [key, items] of units) {
      const first = items[0]!;
      const combined = key.startsWith('group:');
      const groupId = (first.group_active ? (first.sv_group ?? first.site_group) : null) ?? null;
      const billing = await effectiveBilling(
        tx as unknown as Sql,
        first.customer_id,
        combined ? null : first.site_id,
        groupId,
      );
      const id = randomUUID();
      const start = items.map((i) => i.date_from).reduce((a, b) => (b < a ? b : a));
      const end = items.map((i) => i.date_to).reduce((a, b) => (b > a ? b : a));
      // Bestellnummer der Leistung: einheitlich → Rechnungskopf, verschieden → je Position
      const refs = [...new Set(items.map((i) => i.sv_order_reference?.trim() || ''))];
      const svcRef = refs.length === 1 && refs[0] ? refs[0] : null;
      await tx`
        insert into app.invoices (id, kind, customer_id, site_id, invoice_group_id, period_start, period_end,
                                  invoice_format, buyer_reference, order_reference, intro_text, closing_text,
                                  planned_issue_date, reverse_charge, bill_address)
        values (${id}, 'invoice', ${first.customer_id}, ${combined ? null : first.site_id}, ${groupId}, ${start}, ${end},
                ${billing.format}, ${billing.leitwegId}, ${svcRef ?? first.order_reference}, ${first.intro_text},
                ${first.closing_text}, ${invoiceDate}, ${first.reverse_charge},
                ${first.bill_address ? tx.json(first.bill_address as never) : null})`;
      await writeLines(
        tx,
        id,
        items.map((i) => ({
          description: serviceLineText(i.description, i.lv_pos),
          detail: [
            serviceDetail(
              i.note,
              {
                siteNo: i.site_no,
                name: i.site_name,
                street: i.street,
                postalCode: i.postal_code,
                city: i.city,
              },
              i.date_from,
              i.date_to,
            ),
            weeksLine(
              { unitCode: i.unit_code, workDays: i.work_days, closures: closures.get(i.site_id) ?? null },
              i.date_from,
              i.date_to,
              i.date_from,
              i.date_to,
              'touch',
            ),
            !svcRef && i.sv_order_reference ? `Bestellnummer: ${i.sv_order_reference}` : null,
          ]
            .filter(Boolean)
            .join('\n'),
          quantity: i.quantity_milli as Quantity,
          unitCode: i.unit_code,
          unitPrice: i.unit_price_cents as Cents,
          vatRate: 1900 as VatRate,
          sourceServiceId: i.service_id,
        })),
        0n as Cents,
        first.reverse_charge,
      );
      await tx`update app.service_executions set invoice_id = ${id} where id in ${tx(items.map((i) => i.id))}`;
      await tx`insert into app.audit_log (actor, action, entity, entity_id, details)
               values (${actor}, 'draft_from_executions', 'invoice', ${id}, ${tx.json({ executions: items.map((i) => i.id) })})`;
      created.push(id);
    }
  });
  return created;
}
