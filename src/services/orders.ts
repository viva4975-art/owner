import { createHash, randomUUID } from 'node:crypto';
import type { Sql, Tx } from '../db/client.js';
import { type DraftLineInput, calculateDraft, formatDateDe, todayBerlin } from '../domain/invoice/calc.js';
import { type Cents, type Quantity } from '../domain/money/money.js';
import { FormDoc } from '../pdf/form-doc.js';
import { renderInvoicePdf } from '../pdf/invoice-pdf.js';
import { assertVersion } from './crm.js';
import { BusinessError } from './errors.js';
import { type LotStatus, awardedLines } from './offers.js';
import { type BillAddress, applyBillAddress, loadDraftPreview, saveDraft } from './invoices.js';
import { buildBuyerSnapshot, getSeller } from './masterdata.js';
import { ensureGeneralSite } from './fortytools-more-import.js';
import { nextYearNumber } from './purchasing.js';
import { type Deps, addAttachment } from './workflow.js';

/*
 * Aufträge (AU-JJJJ-NNNN) und Arbeitsscheine (AS-JJJJ-NNNN).
 *
 * Arbeitsschein: vor Ort ausgefüllt, vom Kunden auf Handy/Tablet unterschrieben → danach unveränderbar (DB-Trigger),
 * PDF mit Unterschrift write-once im Archiv, wird beim Abrechnen automatisch an die Rechnung gehängt.
 */

export type OrderStatus = 'offen' | 'in_arbeit' | 'erledigt' | 'abgerechnet' | 'storniert';
export const ORDER_STATUS: Record<OrderStatus, string> = {
  offen: 'offen',
  in_arbeit: 'in Arbeit',
  erledigt: 'erledigt',
  abgerechnet: 'abgerechnet',
  storniert: 'storniert',
};
export type WorkReportStatus = 'entwurf' | 'unterschrieben' | 'ohne_unterschrift';
export const WR_STATUS: Record<WorkReportStatus, string> = {
  entwurf: 'offen',
  unterschrieben: 'unterschrieben',
  ohne_unterschrift: 'ohne Unterschrift',
};

export interface Order {
  id: string;
  number: string;
  customer_id: string;
  site_id: string | null;
  offer_id: string | null;
  title: string;
  description: string | null;
  order_reference: string | null;
  planned_date: string | null;
  status: OrderStatus;
  net_cents: bigint;
  invoice_id: string | null;
  /** Einzelauftrag: Leistungsort (Text, ohne eigenes Objekt), Termin, eingeteilte Mitarbeitende */
  place: string | null;
  start_time: string | null;
  end_time: string | null;
  employee_ids: string[];
  work_report_required: boolean;
  /** Rechnungsanschrift nur für diesen Auftrag (geht in den Rechnungsentwurf) */
  bill_address: BillAddress | null;
  created_by: string;
  created_at: Date;
  version: number;
}
export interface OrderLine {
  position: number;
  description: string;
  detail: string | null;
  quantity_milli: bigint;
  unit_code: string;
  unit_price_cents: bigint;
  net_cents: bigint;
  vat_rate_bp: number;
  service_type_id: string | null;
  period_start: string | null;
  period_end: string | null;
}
export type OrderRow = Order & {
  customer_name: string;
  site_name: string | null;
  reports: number;
  signed: number;
};

export async function listOrders(
  sql: Sql,
  f: { status?: OrderStatus[]; customerId?: string; siteId?: string } = {},
) {
  return sql<OrderRow[]>`
    select o.*, c.name as customer_name, s.name as site_name,
           (select count(*)::int from app.work_reports w where w.order_id = o.id) as reports,
           (select count(*)::int from app.work_reports w where w.order_id = o.id and w.status <> 'entwurf') as signed
      from app.orders o join app.customers c on c.id = o.customer_id left join app.sites s on s.id = o.site_id
     where ${f.status?.length ? sql`o.status in ${sql(f.status)}` : sql`true`}
       and ${f.customerId ? sql`o.customer_id = ${f.customerId}` : sql`true`}
       and ${f.siteId ? sql`o.site_id = ${f.siteId}` : sql`true`}
     order by (o.status in ('offen', 'in_arbeit')) desc, o.planned_date nulls last, o.number desc`;
}

export async function getOrder(sql: Sql, id: string) {
  const [o] = await sql<Order[]>`
    select *, to_char(start_time, 'HH24:MI') as start_time, to_char(end_time, 'HH24:MI') as end_time
      from app.orders where id = ${id}`;
  if (!o) return undefined;
  const lines = await sql<
    OrderLine[]
  >`select *, period_start::text as period_start, period_end::text as period_end
      from app.order_lines where order_id = ${id} order by position`;
  return { order: o, lines };
}

export interface OrderInput {
  customerId: string;
  siteId: string | null;
  offerId: string | null;
  title: string;
  description: string | null;
  orderReference: string | null;
  plannedDate: string | null;
  lines: DraftLineInput[];
  expectedVersion: number | null;
  place?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  employeeIds?: string[];
  workReportRequired?: boolean;
  billAddress?: BillAddress | null;
}

export async function saveOrder(sql: Sql, id: string, input: OrderInput, actor: string) {
  // Titel ist im Formular weggefallen (Ahmed 15.10.): leer → bisheriger Titel bzw. erste Position
  const autoTitle =
    input.lines
      .map((l) => l.description?.split('\n')[0]?.trim())
      .find((x) => x)
      ?.slice(0, 120) ?? 'Einzelauftrag';
  const hm = /^\d{2}:\d{2}$/;
  if ((input.startTime && !hm.test(input.startTime)) || (input.endTime && !hm.test(input.endTime)))
    throw new BusinessError('Uhrzeit bitte als HH:MM');
  if (input.endTime && !input.startTime) throw new BusinessError('Bitte auch die Uhrzeit „von“ angeben');
  if ((input.startTime || input.employeeIds?.length) && !input.plannedDate)
    throw new BusinessError('Für Termin und Mitarbeiter bitte das Datum angeben');
  const d = calculateDraft(input.lines);
  await sql.begin(async (tx) => {
    const [cur] = await tx<
      { version: number; status: OrderStatus }[]
    >`select version, status from app.orders where id = ${id} for update`;
    assertVersion(cur?.version, input.expectedVersion, 'Der Auftrag');
    if (cur && (cur.status === 'abgerechnet' || cur.status === 'storniert'))
      throw new BusinessError('Abgerechnete/stornierte Aufträge sind abgeschlossen');
    const row = {
      customer_id: input.customerId,
      site_id: input.siteId,
      offer_id: input.offerId,
      ...(input.title.trim() ? { title: input.title.trim() } : cur ? {} : { title: autoTitle }),
      description: input.description,
      order_reference: input.orderReference,
      planned_date: input.plannedDate,
      net_cents: d.net,
      place: input.place?.trim() || null,
      // Uhrzeit nicht mehr im Formular: undefined = unverändert lassen
      ...(input.startTime !== undefined ? { start_time: input.startTime || null } : {}),
      ...(input.endTime !== undefined ? { end_time: input.endTime || null } : {}),
      employee_ids: input.employeeIds ?? [],
      work_report_required: input.workReportRequired ?? false,
      ...(input.billAddress !== undefined
        ? { bill_address: input.billAddress ? tx.json(input.billAddress as never) : null }
        : {}),
    };
    if (cur) await tx`update app.orders set ${tx(row as Record<string, unknown>)} where id = ${id}`;
    else {
      const number = await nextYearNumber(tx, 'order', 'AU-', todayBerlin().slice(0, 4), 4);
      await tx`insert into app.orders ${tx({ id, number, created_by: actor, ...row } as Record<string, unknown>)}`;
    }
    await tx`delete from app.order_lines where order_id = ${id}`;
    if (d.lines.length) {
      await tx`insert into app.order_lines ${tx(
        d.lines.map((l) => ({
          order_id: id,
          position: l.position,
          description: l.description,
          detail: l.detail ?? null,
          quantity_milli: l.quantity,
          unit_code: l.unitCode,
          unit_price_cents: l.unitPrice,
          net_cents: l.netAmount,
          vat_rate_bp: l.vatRate,
          service_type_id: l.serviceTypeId ?? null,
          period_start: l.periodStart ?? null,
          period_end: l.periodStart ? (l.periodEnd ?? l.periodStart) : null,
        })),
      )}`;
    }
    await tx`insert into app.audit_log (actor, action, entity, entity_id) values (${actor}, ${cur ? 'update' : 'create'}, 'order', ${id})`;
  });
  if (input.workReportRequired && input.plannedDate) await ensureOrderWorkReport(sql, id, actor);
}

/**
 * Einzelauftrag mit „Arbeitsschein erforderlich“: Arbeitsschein-Entwurf mit den Positionen (ohne Preise) und den
 * eingeteilten Mitarbeitenden – erscheint sofort in deren App zum Unterschreiben lassen. Ohne Objekt → Objekt
 * „Allgemein“ des Kunden. Ändert sich der Termin/das Team, wird ein noch offener Schein angepasst.
 */
export async function ensureOrderWorkReport(
  sql: Sql,
  orderId: string,
  actor: string,
): Promise<string | null> {
  const data = await getOrder(sql, orderId);
  if (!data?.order.planned_date) return null;
  const o = data.order;
  const [existing] = await sql<{ id: string; status: WorkReportStatus }[]>`
    select id, status from app.work_reports where order_id = ${orderId} and cancelled_at is null
     order by created_at limit 1`;
  if (existing) {
    if (existing.status === 'entwurf')
      await sql`update app.work_reports set employee_ids = ${o.employee_ids}::uuid[], work_date = ${o.planned_date},
                       start_time = ${o.start_time}, end_time = ${o.end_time}
                 where id = ${existing.id} and status = 'entwurf'`;
    return existing.id;
  }
  let siteId = o.site_id;
  if (!siteId) {
    const [k] = await sql<
      { customer_no: string }[]
    >`select customer_no from app.customers where id = ${o.customer_id}`;
    siteId = k ? await ensureGeneralSite(sql, k.customer_no, actor) : null;
  }
  if (!siteId) return null;
  const id = stableId(`auftrag-ws:${orderId}`);
  const [gone] = await sql`select 1 from app.work_reports where id = ${id}`;
  if (gone) return id; // storniert → nicht neu anlegen
  await saveWorkReport(
    sql,
    id,
    {
      orderId,
      siteId,
      workDate: o.planned_date!,
      startTime: o.start_time,
      endTime: o.end_time,
      employeeIds: o.employee_ids,
      description: [o.title, o.place ? `Ort: ${o.place}` : null, o.description].filter(Boolean).join('\n'),
      materials: null,
      remarks: null,
      lines: data.lines
        .filter((l) => l.quantity_milli > 0n)
        .map((l) => ({
          description: l.description,
          quantity: l.quantity_milli as Quantity,
          unitCode: l.unit_code,
        })),
      expectedVersion: null,
    },
    actor,
  );
  return id;
}

export interface BillableOrder {
  id: string;
  number: string;
  title: string;
  customer_id: string;
  customer_name: string;
  customer_no: string;
  site_name: string | null;
  place: string | null;
  planned_date: string | null;
  order_reference: string | null;
  status: OrderStatus;
  net_cents: bigint;
  work_report_required: boolean;
  signed: number;
  /** Arbeitsscheine im Entwurf (ohne Pflicht blockieren sie die Rechnung, bis sie abgeschlossen sind) */
  open_reports: number;
  /** Monat des Leistungszeitraums (Ende) – wie die Einzelleistungen in den Entwürfen */
  month: string;
}

/** Einzelaufträge, die noch nicht abgerechnet sind (Entwürfe → „Aus Einzelleistungen erstellen“). */
export async function billableOrders(sql: Sql) {
  return sql<BillableOrder[]>`
    select o.id, o.number, o.title, o.customer_id, c.name as customer_name, c.customer_no, s.name as site_name,
           o.place, o.planned_date, o.order_reference, o.status, o.net_cents, o.work_report_required,
           (select count(*)::int from app.work_reports w
             where w.order_id = o.id and w.status = 'unterschrieben' and w.cancelled_at is null) as signed,
           (select count(*)::int from app.work_reports w
             where w.order_id = o.id and w.status = 'entwurf' and w.cancelled_at is null) as open_reports,
           to_char(coalesce(o.planned_date,
                            (select max(coalesce(l.period_end, l.period_start)) from app.order_lines l where l.order_id = o.id),
                            (o.created_at at time zone 'Europe/Berlin')::date), 'YYYY-MM') as month
      from app.orders o join app.customers c on c.id = o.customer_id left join app.sites s on s.id = o.site_id
     where o.status in ('offen', 'in_arbeit', 'erledigt') and o.invoice_id is null
     order by c.name, o.planned_date nulls last, o.number`;
}

export async function setOrderStatus(
  sql: Sql,
  id: string,
  status: Exclude<OrderStatus, 'abgerechnet'>,
  actor: string,
) {
  const [o] = await sql<{ status: OrderStatus }[]>`select status from app.orders where id = ${id}`;
  if (!o) throw new BusinessError('Auftrag nicht gefunden');
  if (o.status === 'abgerechnet') throw new BusinessError('Auftrag ist abgerechnet');
  // Storno zurücknehmen (versehentlich storniert) → wieder offen
  if (o.status === 'storniert' && status !== 'offen') throw new BusinessError('Auftrag ist storniert');
  await sql`update app.orders set status = ${status} where id = ${id}`;
  await sql`insert into app.audit_log (actor, action, entity, entity_id, details) values (${actor}, 'status', 'order', ${id}, ${sql.json({ status })})`;
}

/** Auftrag aus angenommenem Angebot (einmalige Positionen). Feste ID → nur ein Auftrag je Angebot. */
export async function orderFromOffer(sql: Sql, offerId: string, actor: string): Promise<string> {
  const [{ id }] = (await sql`select md5(${'order:' + offerId})::uuid as id`) as unknown as [{ id: string }];
  const [exists] = await sql`select 1 from app.orders where id = ${id}`;
  if (exists) return id;
  const [o] = await sql<
    {
      status: string;
      customer_id: string;
      site_id: string | null;
      title: string;
      tender_reference: string | null;
      number: string;
    }[]
  >`
    select status::text, customer_id, site_id, title, tender_reference, number from app.offers where id = ${offerId}`;
  if (!o) throw new BusinessError('Angebot nicht gefunden');
  if (o.status !== 'angenommen') throw new BusinessError('Nur aus angenommenen Angeboten');
  const lines = await sql<
    {
      description: string;
      detail: string | null;
      quantity_milli: bigint;
      unit_code: string;
      unit_price_cents: bigint;
      vat_rate_bp: number;
      recurring: boolean;
      alternative: boolean;
      service_type_id: string | null;
      lot_no: number | null;
    }[]
  >`
    select * from app.offer_lines where offer_id = ${offerId} order by position`;
  const lots = await sql<{ lot_no: number; status: LotStatus }[]>`
    select lot_no, status from app.offer_lots where offer_id = ${offerId}`;
  await saveOrder(
    sql,
    id,
    {
      customerId: o.customer_id,
      siteId: o.site_id,
      offerId,
      title: o.title,
      description: `Auftrag gemäß Angebot ${o.number}`,
      orderReference: o.tender_reference,
      plannedDate: null,
      lines: awardedLines(lines, lots)
        .filter((l) => !l.recurring)
        .map((l) => ({
          description: l.description,
          detail: l.detail,
          quantity: l.quantity_milli as Quantity,
          unitCode: l.unit_code,
          unitPrice: l.unit_price_cents as Cents,
          vatRate: l.vat_rate_bp,
          serviceTypeId: l.service_type_id,
        })),
      expectedVersion: null,
    },
    actor,
  );
  return id;
}

/** Auftragsbestätigung als PDF (Rechnungs-Layout ohne Zahlungsteil). */
export async function renderOrderConfirmation(sql: Sql, id: string) {
  const data = await getOrder(sql, id);
  if (!data) throw new BusinessError('Auftrag nicht gefunden');
  const { order: o, lines } = data;
  const d = calculateDraft(
    lines.map((l) => ({
      description: l.description,
      detail: l.detail,
      quantity: l.quantity_milli as Quantity,
      unitCode: l.unit_code,
      unitPrice: l.unit_price_cents as Cents,
      vatRate: l.vat_rate_bp,
    })),
  );
  const seller = await getSeller(sql);
  const buyer = applyBillAddress(await buildBuyerSnapshot(sql, o.customer_id, o.site_id), o.bill_address);
  const date = o.created_at.toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
  const pdf = await renderInvoicePdf(
    {
      kind: 'invoice',
      number: o.number,
      issueDate: date,
      dueDate: date,
      periodStart: null,
      periodEnd: null,
      buyerReference: null,
      orderReference: o.order_reference,
      introText: `vielen Dank für Ihren Auftrag „${o.title}“. Wir bestätigen folgende Leistungen:`,
      closingText: o.description,
      lines: d.lines,
      netTotal: d.net,
      vatTotal: d.vat,
      grossTotal: d.gross,
      prepaidTotal: 0n as Cents,
      payableTotal: d.gross,
      vatBreakdown: d.vatBreakdown,
      seller,
      buyer,
      original: null,
      prepayments: [],
      skonto: null,
    },
    {
      title: `Auftragsbestätigung ${o.number}`,
      info: [
        ['Datum', formatDateDe(date)],
        ['Kundennummer', buyer.customerNo],
        ...(o.order_reference ? ([['Ihre Bestellung', o.order_reference]] as [string, string][]) : []),
        ...(o.planned_date ? ([['Ausführung', formatDateDe(o.planned_date)]] as [string, string][]) : []),
      ],
      terms: 'Die Abrechnung erfolgt nach Ausführung gemäß unterschriebenem Arbeitsschein.',
      closing: 'Für Rückfragen stehen wir Ihnen jederzeit gerne zur Verfügung.',
      qr: false,
    },
  );
  return { pdf, filename: `Auftragsbestaetigung_${o.number}.pdf` };
}

// ---------------------------------------------------------------------------
// Arbeitsscheine
// ---------------------------------------------------------------------------

export interface WorkReport {
  id: string;
  number: string;
  order_id: string | null;
  customer_id: string;
  site_id: string;
  work_date: string;
  /** letzter Tag bei mehrtägigen Arbeiten */
  work_date_to: string | null;
  start_time: string | null;
  end_time: string | null;
  employee_ids: string[];
  description: string | null;
  materials: string | null;
  remarks: string | null;
  /** Einsatzort als Text (Schein ohne eigenes Objekt) */
  place_text: string | null;
  status: WorkReportStatus;
  signed_by_name: string | null;
  signed_at: Date | null;
  signature_path: string | null;
  signature_sha256: string | null;
  no_signature_reason: string | null;
  pdf_path: string | null;
  pdf_sha256: string | null;
  invoice_id: string | null;
  cancelled_at: Date | null;
  cancelled_by: string | null;
  cancel_reason: string | null;
  /** einzeln erledigt (ohne Rechnung) */
  done_at: Date | null;
  done_by: string | null;
  done_note: string | null;
  draft_invoice_id: string | null;
  /** zum Unterschreiben-Lassen zugewiesen (App); leer = alle eingesetzten Mitarbeitenden */
  sign_employee_ids: string[];
  sign_assigned_at: Date | null;
  sign_assigned_by: string | null;
  created_by: string;
  created_at: Date;
  version: number;
}
export interface WorkReportLine {
  position: number;
  description: string;
  quantity_milli: bigint;
  unit_code: string;
  /** Leistung aus dem Katalog des Objekts (Preis eingefroren) */
  service_id: string | null;
  /** Regiestunden: Name der Person */
  person: string | null;
  unit_price_cents: bigint | null;
  /** Datum der Stunden (mehrtägige Arbeitsscheine), sonst null = Datum des Scheins */
  line_date: string | null;
  /** Stundenzeile: Uhrzeit von–bis und Pause (optional, sonst nur Stunden) */
  time_from: string | null;
  time_to: string | null;
  break_minutes: number | null;
}
export type WorkReportRow = WorkReport & {
  customer_name: string;
  site_name: string;
  site_no: string;
  order_number: string | null;
  /** Status der verknüpften Rechnung (draft/issued …) */
  invoice_status: string | null;
  /** Namen der zum Unterschreiben zugewiesenen Personen */
  sign_names: string[];
};

/**
 * Erledigt (Ahmed 18.10.): von Hand als erledigt markiert oder unterschrieben und mit ausgestellter Rechnung
 * abgerechnet. Fehlt die Unterschrift, ist der Schein noch offen.
 */
export const workReportDone = (
  w: Pick<WorkReportRow, 'done_at' | 'status' | 'invoice_status' | 'cancelled_at'>,
) => !w.cancelled_at && (!!w.done_at || (w.status === 'unterschrieben' && w.invoice_status === 'issued'));

const wrSelect = (sql: Sql) => sql`
  select w.*, w.work_date_to::text as work_date_to, to_char(w.start_time, 'HH24:MI') as start_time, to_char(w.end_time, 'HH24:MI') as end_time,
         c.name as customer_name, s.name as site_name, s.site_no, o.number as order_number,
         i.status::text as invoice_status,
         coalesce((select array_agg(e.first_name || ' ' || e.last_name order by e.last_name)
                     from app.employees e where e.id = any(w.sign_employee_ids)), '{}') as sign_names
    from app.work_reports w join app.customers c on c.id = w.customer_id join app.sites s on s.id = w.site_id
    left join app.orders o on o.id = w.order_id left join app.invoices i on i.id = w.invoice_id`;

export async function listWorkReports(
  sql: Sql,
  f: { siteId?: string; orderId?: string; status?: WorkReportStatus[]; unbilled?: boolean } = {},
) {
  return sql<WorkReportRow[]>`
    ${wrSelect(sql)}
     where ${f.siteId ? sql`w.site_id = ${f.siteId}` : sql`true`}
       and ${f.orderId ? sql`w.order_id = ${f.orderId}` : sql`true`}
       and ${f.status?.length ? sql`w.status in ${sql(f.status)}` : sql`true`}
       and ${f.unbilled ? sql`w.invoice_id is null and w.cancelled_at is null and w.done_at is null` : sql`true`}
     order by w.work_date desc, w.number desc`;
}

export async function getWorkReport(sql: Sql, id: string) {
  const [w] = await sql<WorkReportRow[]>`${wrSelect(sql)} where w.id = ${id}`;
  if (!w) return undefined;
  const lines = await sql<
    WorkReportLine[]
  >`select *, line_date::text as line_date, to_char(time_from, 'HH24:MI') as time_from,
                 to_char(time_to, 'HH24:MI') as time_to from app.work_report_lines where work_report_id = ${id} order by position`;
  const employees = w.employee_ids.length
    ? await sql<{ id: string; name: string }[]>`
        select id, first_name || ' ' || last_name as name from app.employees where id in ${sql(w.employee_ids)} order by last_name`
    : [];
  return { report: w, lines, employees };
}

export interface WorkReportInput {
  orderId: string | null;
  siteId: string;
  workDate: string;
  workDateTo?: string | null;
  startTime: string | null;
  endTime: string | null;
  employeeIds: string[];
  description: string | null;
  materials: string | null;
  remarks: string | null;
  /** Einsatzort als Text (nur bei Schein ohne eigenes Objekt) */
  placeText?: string | null;
  lines: {
    description: string;
    quantity: Quantity;
    unitCode: string;
    serviceId?: string | null;
    person?: string | null;
    lineDate?: string | null;
    timeFrom?: string | null;
    timeTo?: string | null;
    breakMinutes?: number | null;
  }[];
  expectedVersion: number | null;
}

export async function saveWorkReport(sql: Sql, id: string, input: WorkReportInput, actor: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.workDate)) throw new BusinessError('Datum ungültig');
  const to = input.workDateTo && input.workDateTo !== input.workDate ? input.workDateTo : null;
  if (to && (!/^\d{4}-\d{2}-\d{2}$/.test(to) || to < input.workDate))
    throw new BusinessError('„bis“ muss am oder nach dem Datum „von“ liegen');
  for (const l of input.lines) {
    if (!l.lineDate) continue;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(l.lineDate)) throw new BusinessError('Datum einer Stundenzeile ungültig');
    if (l.lineDate < input.workDate || l.lineDate > (to ?? input.workDate))
      throw new BusinessError(
        `Datum ${l.lineDate.split('-').reverse().join('.')} liegt außerhalb des Arbeitsscheins (von–bis)`,
      );
  }
  if (input.startTime && input.endTime && input.endTime <= input.startTime)
    throw new BusinessError('Ende muss nach dem Beginn liegen');
  if (!input.description?.trim() && !input.lines.length)
    throw new BusinessError('Bitte ausgeführte Arbeiten beschreiben');
  await sql.begin(async (tx) => {
    const [cur] = await tx<
      { version: number; status: WorkReportStatus }[]
    >`select version, status from app.work_reports where id = ${id} for update`;
    assertVersion(cur?.version, input.expectedVersion, 'Der Arbeitsschein');
    if (cur && cur.status !== 'entwurf')
      throw new BusinessError('Unterschriebene Arbeitsscheine sind unveränderbar');
    const [site] = await tx<
      { customer_id: string }[]
    >`select customer_id from app.sites where id = ${input.siteId}`;
    if (!site) throw new BusinessError('Bitte Objekt wählen');
    if (input.orderId) {
      const [o] = await tx<
        { customer_id: string; status: OrderStatus }[]
      >`select customer_id, status from app.orders where id = ${input.orderId}`;
      if (!o || o.customer_id !== site.customer_id)
        throw new BusinessError('Auftrag gehört zu einem anderen Kunden');
      if (o.status === 'offen')
        await tx`update app.orders set status = 'in_arbeit' where id = ${input.orderId}`;
    }
    const row = {
      order_id: input.orderId,
      customer_id: site.customer_id,
      site_id: input.siteId,
      work_date: input.workDate,
      work_date_to: to,
      start_time: input.startTime,
      end_time: input.endTime,
      employee_ids: input.employeeIds,
      description: input.description,
      materials: input.materials,
      remarks: input.remarks,
      place_text: input.placeText?.trim() ? input.placeText.trim().slice(0, 500) : null,
    };
    if (cur) await tx`update app.work_reports set ${tx(row as Record<string, unknown>)} where id = ${id}`;
    else {
      const number = await nextYearNumber(tx, 'work_report', 'AS-', input.workDate.slice(0, 4), 4);
      await tx`insert into app.work_reports ${tx({ id, number, created_by: actor, ...row } as Record<string, unknown>)}`;
    }
    await tx`delete from app.work_report_lines where work_report_id = ${id}`;
    if (input.lines.length) {
      // Leistung aus dem Katalog: nur Leistungen dieses Objekts, Preis/Einheit wird eingefroren
      const svcIds = [...new Set(input.lines.map((l) => l.serviceId).filter((x): x is string => !!x))];
      const svcs = svcIds.length
        ? await tx<{ id: string; description: string; unit_code: string; unit_price_cents: bigint }[]>`
            select id, description, unit_code, unit_price_cents from app.site_services
             where site_id = ${input.siteId} and id in ${tx(svcIds)}`
        : [];
      const byId = new Map(svcs.map((x) => [x.id, x]));
      await tx`insert into app.work_report_lines ${tx(
        input.lines.map((l, i) => {
          const sv = l.serviceId ? byId.get(l.serviceId) : undefined;
          if (l.serviceId && !sv)
            throw new BusinessError(`Position ${i + 1}: Leistung gehört nicht zu diesem Objekt`);
          return {
            work_report_id: id,
            position: i + 1,
            description: l.description || sv?.description || '',
            quantity_milli: l.quantity,
            unit_code: sv && !l.person ? sv.unit_code : l.unitCode,
            service_id: sv?.id ?? null,
            person: l.person?.trim() || null,
            unit_price_cents: sv ? sv.unit_price_cents : null,
            line_date:
              l.lineDate && l.lineDate !== input.workDate ? l.lineDate : l.lineDate && to ? l.lineDate : null,
            time_from: l.person && l.timeFrom ? l.timeFrom : null,
            time_to: l.person && l.timeTo ? l.timeTo : null,
            break_minutes: l.person && l.timeFrom && l.timeTo ? (l.breakMinutes ?? 0) : null,
          };
        }),
      )}`;
    }
    await tx`insert into app.audit_log (actor, action, entity, entity_id) values (${actor}, ${cur ? 'update' : 'create'}, 'work_report', ${id})`;
  });
}

/**
 * Arbeitsschein kopieren (Ahmed 12.10.: „für ein anderes oder selbes Objekt“): neuer Entwurf mit Datum, Zeiten,
 * Mitarbeitenden, Arbeiten, Material, Bemerkungen und Positionen. Leistungen aus dem Katalog bleiben nur am selben
 * Objekt verknüpft (an einem anderen Objekt: freier Text, ohne Preis); Auftrag nur am selben Objekt. Mehrtägige
 * Scheine verschieben die Datumsangaben der Stundenzeilen mit. Unterschrift, Fotos und Abrechnung werden nicht übernommen.
 * Feste ID je Formular → doppelt absenden legt nichts doppelt an.
 */
export async function copyWorkReport(
  sql: Sql,
  srcId: string,
  newId: string,
  p: { siteId: string; workDate: string },
  actor: string,
): Promise<string> {
  const [exists] = await sql`select 1 from app.work_reports where id = ${newId}`;
  if (exists) return newId;
  const src = await getWorkReport(sql, srcId);
  if (!src) throw new BusinessError('Arbeitsschein nicht gefunden');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.workDate)) throw new BusinessError('Datum ungültig');
  const w = src.report;
  const same = p.siteId === w.site_id;
  const dayMs = 86_400_000;
  const shift = Math.round((Date.parse(p.workDate) - Date.parse(w.work_date)) / dayMs);
  const move = (d: string | null) =>
    d ? new Date(Date.parse(d) + shift * dayMs).toISOString().slice(0, 10) : null;
  await saveWorkReport(
    sql,
    newId,
    {
      orderId: same ? w.order_id : null,
      siteId: p.siteId,
      workDate: p.workDate,
      workDateTo: move(w.work_date_to),
      startTime: null,
      endTime: null,
      employeeIds: w.employee_ids,
      description: w.description,
      materials: w.materials,
      remarks: w.remarks,
      placeText: same ? w.place_text : null,
      lines: src.lines.map((l) => ({
        description: l.description,
        quantity: l.quantity_milli as Quantity,
        unitCode: l.unit_code,
        serviceId: same ? l.service_id : null,
        person: l.person,
        lineDate: move(l.line_date),
        timeFrom: l.time_from,
        timeTo: l.time_to,
        breakMinutes: l.break_minutes,
      })),
      expectedVersion: null,
    },
    actor,
  );
  await sql`insert into app.audit_log (actor, action, entity, entity_id, details)
            values (${actor}, 'copy', 'work_report', ${newId}, ${sql.json({ from: srcId, number: w.number })})`;
  return newId;
}

/**
 * Verknüpfung eines abgeschlossenen Scheins zu einem Rechnungs-ENTWURF lösen (Anhang-Verweis im Entwurf entfällt,
 * Datei bleibt im Archiv). Ausgestellte Rechnung → Fehler (erst stornieren).
 */
async function releaseFromDraft(tx: Tx, id: string) {
  const [w] = await tx<
    { number: string; invoice_id: string | null; inv_status: string | null; inv_number: string | null }[]
  >`
    select w.number, w.invoice_id, i.status::text as inv_status, i.number as inv_number
      from app.work_reports w left join app.invoices i on i.id = w.invoice_id where w.id = ${id}`;
  if (!w?.invoice_id) return;
  if (w.inv_status !== 'draft')
    throw new BusinessError(
      `Schon abgerechnet (Rechnung ${w.inv_number ?? ''}) – bitte zuerst die Rechnung stornieren bzw. korrigieren`,
    );
  await tx`update app.work_reports set invoice_id = null where id = ${id}`;
  await tx`delete from app.invoice_documents where invoice_id = ${w.invoice_id} and kind = 'attachment'
              and filename = ${`Arbeitsschein_${w.number}.pdf`}`;
}

/**
 * Arbeitsschein löschen. Entwurf: jederzeit. Abgeschlossen (unterschrieben/PDF): nur Admin und nur, solange keine
 * ausgestellte Rechnung daran hängt – aus einem Rechnungsentwurf wird er gelöst. Der vollständige Stand geht ins
 * Protokoll, PDF und Unterschrift bleiben write-once im Archiv. Verknüpfungen zu Tiefgaragen-Terminen werden gelöst.
 */
export async function deleteWorkReport(sql: Sql, id: string, actor: string, opts: { admin?: boolean } = {}) {
  await sql.begin(async (tx) => {
    const [w] = await tx<WorkReport[]>`select * from app.work_reports where id = ${id} for update`;
    if (!w) throw new BusinessError('Arbeitsschein nicht gefunden');
    if (w.status !== 'entwurf') {
      if (!opts.admin)
        throw new BusinessError(
          'Abgeschlossene Arbeitsscheine darf nur ein Admin löschen – sonst bitte stornieren',
        );
      await releaseFromDraft(tx, id);
      await tx`select set_config('app.purge', 'on', true)`;
    }
    const lines =
      await tx`select * from app.work_report_lines where work_report_id = ${id} order by position`;
    for (const t of ['tg_appointments', 'special_service_runs'])
      if ((await tx`select to_regclass(${'app.' + t}) as r`)[0]!.r)
        await tx.unsafe(`update app.${t} set work_report_id = null where work_report_id = $1`, [id]);
    await tx`delete from app.work_reports where id = ${id}`;
    await tx`select set_config('app.purge', 'off', true)`;
    await tx`insert into app.audit_log (actor, action, entity, entity_id, details)
             values (${actor}, 'delete', 'work_report', ${id},
                     ${tx.json(JSON.parse(JSON.stringify({ number: w.number, report: w, lines }, (_k, v) => (typeof v === 'bigint' ? v.toString() : v))))})`;
  });
}

/**
 * Abgeschlossenen Arbeitsschein wieder bearbeiten (Ahmed 09.10.): zurück in den Entwurf. Unterschrift und PDF gelten
 * nicht mehr (Dateien bleiben write-once im Archiv, alter Stand im Protokoll) – danach neu abschließen bzw. vom Kunden
 * neu unterschreiben lassen. Nicht bei storniert oder schon ausgestellter Rechnung; aus einem Rechnungsentwurf wird der
 * Anhang entfernt (die Verknüpfung „Arbeitsschein erforderlich“ bleibt).
 */
export async function reopenWorkReport(sql: Sql, id: string, actor: string) {
  await sql.begin(async (tx) => {
    const [w] = await tx<WorkReport[]>`select * from app.work_reports where id = ${id} for update`;
    if (!w) throw new BusinessError('Arbeitsschein nicht gefunden');
    if (w.status === 'entwurf') return;
    if (w.cancelled_at) throw new BusinessError('Stornierte Arbeitsscheine bleiben unverändert');
    const wasDraftInvoice = w.invoice_id;
    await releaseFromDraft(tx, id);
    await tx`select set_config('app.reopen', 'on', true)`;
    await tx`update app.work_reports set status = 'entwurf', signed_by_name = null, signed_at = null,
                    signature_path = null, signature_sha256 = null, no_signature_reason = null,
                    pdf_path = null, pdf_sha256 = null, done_at = null, done_by = null, done_note = null,
                    draft_invoice_id = coalesce(draft_invoice_id, ${wasDraftInvoice})
              where id = ${id}`;
    await tx`select set_config('app.reopen', 'off', true)`;
    await tx`insert into app.audit_log (actor, action, entity, entity_id, details)
             values (${actor}, 'reopen', 'work_report', ${id},
                     ${tx.json({
                       number: w.number,
                       status: w.status,
                       signed_by_name: w.signed_by_name,
                       signed_at: w.signed_at?.toISOString() ?? null,
                       signature_path: w.signature_path,
                       signature_sha256: w.signature_sha256,
                       no_signature_reason: w.no_signature_reason,
                       pdf_path: w.pdf_path,
                       pdf_sha256: w.pdf_sha256,
                     })})`;
  });
}

/** Abgeschlossenen Arbeitsschein stornieren (mit Grund). Aus einem Rechnungsentwurf wird er gelöst. */
export async function cancelWorkReport(sql: Sql, id: string, reason: string, actor: string) {
  if (!reason.trim()) throw new BusinessError('Bitte Grund angeben');
  await sql.begin(async (tx) => {
    const [w] = await tx<{ status: WorkReportStatus; cancelled_at: Date | null }[]>`
      select status, cancelled_at from app.work_reports where id = ${id} for update`;
    if (!w) throw new BusinessError('Arbeitsschein nicht gefunden');
    if (w.cancelled_at) return;
    if (w.status === 'entwurf') throw new BusinessError('Entwürfe bitte löschen');
    await releaseFromDraft(tx, id);
    await tx`update app.work_reports set cancelled_at = now(), cancelled_by = ${actor}, cancel_reason = ${reason.trim()}
               where id = ${id} and cancelled_at is null`;
    await tx`insert into app.audit_log (actor, action, entity, entity_id, details)
              values (${actor}, 'cancel', 'work_report', ${id}, ${tx.json({ reason: reason.trim() })})`;
  });
}

/**
 * Arbeitsschein einzeln „erledigt“ (Ahmed 09.10.): wird nicht (mehr) abgerechnet, z. B. in der Pauschale enthalten
 * oder anders erledigt – fällt aus der Liste „abzurechnen“. Rücknahme möglich. Entwürfe vorher abschließen.
 */
export async function setWorkReportDone(
  sql: Sql,
  id: string,
  done: boolean,
  note: string | null,
  actor: string,
) {
  const [w] = await sql<{ status: WorkReportStatus; invoice_id: string | null; cancelled_at: Date | null }[]>`
    select status, invoice_id, cancelled_at from app.work_reports where id = ${id}`;
  if (!w) throw new BusinessError('Arbeitsschein nicht gefunden');
  if (w.cancelled_at) throw new BusinessError('Storniert');
  if (done && w.status === 'entwurf')
    throw new BusinessError('Bitte zuerst abschließen (Unterschrift oder „ohne Unterschrift“)');
  if (done)
    await sql`update app.work_reports set done_at = now(), done_by = ${actor}, done_note = ${note?.trim() || null}
               where id = ${id} and done_at is null`;
  else
    await sql`update app.work_reports set done_at = null, done_by = null, done_note = null where id = ${id}`;
  await sql`insert into app.audit_log (actor, action, entity, entity_id, details)
            values (${actor}, ${done ? 'done' : 'undone'}, 'work_report', ${id}, ${sql.json({ note: note ?? null })})`;
}

/**
 * Arbeitsschein zum Unterschreiben-Lassen zuweisen (Ahmed 18.10.): erscheint direkt in der App der gewählten
 * Personen. „Ohne Unterschrift“ abgeschlossene Scheine werden dafür wieder geöffnet (alte Fassung bleibt im Archiv).
 * Leere Liste = Zuweisung aufheben (dann wieder alle eingesetzten Mitarbeitenden).
 */
export async function assignWorkReportSigners(sql: Sql, id: string, employeeIds: string[], actor: string) {
  const [w] = await sql<
    { status: WorkReportStatus; cancelled_at: Date | null; number: string; invoice_status: string | null }[]
  >`select w.status, w.cancelled_at, w.number, i.status::text as invoice_status
      from app.work_reports w left join app.invoices i on i.id = w.invoice_id where w.id = ${id}`;
  if (!w) throw new BusinessError('Arbeitsschein nicht gefunden');
  if (w.cancelled_at) throw new BusinessError(`${w.number}: storniert`);
  if (w.status === 'unterschrieben') throw new BusinessError(`${w.number}: schon unterschrieben`);
  const ids = [...new Set(employeeIds)];
  if (ids.length) {
    const ok = await sql<{ id: string }[]>`
      select id from app.employees where id in ${sql(ids)} and status = 'aktiv'`;
    if (ok.length !== ids.length) throw new BusinessError('Mitarbeiter nicht gefunden oder nicht aktiv');
  }
  if (w.status === 'ohne_unterschrift') {
    if (w.invoice_status === 'issued')
      throw new BusinessError(`${w.number}: schon mit ausgestellter Rechnung abgerechnet`);
    if (ids.length) await reopenWorkReport(sql, id, actor);
  }
  await sql`update app.work_reports set sign_employee_ids = ${ids}::uuid[],
                   sign_assigned_at = ${ids.length ? sql`now()` : null}, sign_assigned_by = ${ids.length ? actor : null}
             where id = ${id}`;
  await sql`insert into app.audit_log (actor, action, entity, entity_id, details)
            values (${actor}, 'assign_sign', 'work_report', ${id}, ${sql.json({ employees: ids })})`;
}

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Unterschrift aus dem Canvas: echtes PNG, nicht leer, nicht übergroß. */
export function assertSignaturePng(png: Uint8Array) {
  if (png.byteLength < 200 || png.byteLength > 600_000 || !PNG_MAGIC.every((b, i) => png[i] === b)) {
    throw new BusinessError('Unterschrift fehlt oder ist ungültig – bitte erneut unterschreiben');
  }
}

/**
 * Unterschrift des Kunden speichern. Danach ist der Schein eingefroren; PDF wird erzeugt und archiviert.
 * Doppelt gesendet → keine zweite Unterschrift (nur aus Status „entwurf“).
 */
export async function signWorkReport(
  deps: Deps,
  id: string,
  p: { name: string; png: Uint8Array },
  actor: string,
) {
  const { sql } = deps;
  if (!p.name.trim()) throw new BusinessError('Bitte Namen des Unterzeichners angeben');
  assertSignaturePng(p.png);
  const [w] = await sql<{ status: WorkReportStatus; number: string; work_date: string }[]>`
    select status, number, work_date from app.work_reports where id = ${id}`;
  if (!w) throw new BusinessError('Arbeitsschein nicht gefunden');
  if (w.status !== 'entwurf') return;
  const path = `arbeitsscheine/${w.work_date.slice(0, 4)}/${w.number}/unterschrift-${randomUUID()}.png`;
  const { sha256 } = await deps.archive.put(path, p.png);
  const res = await sql`
    update app.work_reports set status = 'unterschrieben', signed_by_name = ${p.name.trim()}, signed_at = now(),
           signature_path = ${path}, signature_sha256 = ${sha256}
     where id = ${id} and status = 'entwurf' returning id`;
  if (!res.length) return;
  await sql`insert into app.audit_log (actor, action, entity, entity_id, details)
            values (${actor}, 'sign', 'work_report', ${id}, ${sql.json({ signed_by: p.name.trim(), sha256 })})`;
  await archiveWorkReportPdf(deps, id);
  await attachToDraftInvoice(deps, id, actor);
  await autoInvoiceAfterSignature(deps, id);
}

/**
 * Automatik (Ahmed 13.11.): Enthält der Schein eine Leistung mit „Rechnung automatisch vorbereiten“ und hängt er
 * noch an keiner Rechnung, entsteht der Rechnungsentwurf von selbst. Fehler halten die Unterschrift nicht auf.
 */
async function autoInvoiceAfterSignature(deps: Deps, id: string) {
  try {
    const [w] = await deps.sql<{ site_id: string | null }[]>`
      select w.site_id from app.work_reports w
       where w.id = ${id} and w.draft_invoice_id is null and w.invoice_id is null
         and exists (select 1 from app.work_report_lines l join app.site_services s on s.id = l.service_id
                      where l.work_report_id = w.id and s.auto_invoice)`;
    if (!w?.site_id) return;
    await reportsToInvoice(deps, w.site_id, [id], 'automatisch');
  } catch (e) {
    console.error('Automatische Rechnung nach Unterschrift fehlgeschlagen', id, e);
  }
}

/** Zu einem Rechnungsentwurf gehörender Schein → PDF nach dem Abschließen gleich an die Rechnung hängen. */
async function attachToDraftInvoice(deps: Deps, id: string, actor: string) {
  const [d] = await deps.sql<{ draft_invoice_id: string | null; status: string | null }[]>`
    select w.draft_invoice_id, i.status::text as status from app.work_reports w
      left join app.invoices i on i.id = w.draft_invoice_id where w.id = ${id}`;
  if (d?.draft_invoice_id && d.status === 'draft') await attachReports(deps, d.draft_invoice_id, [id], actor);
}

export async function closeWithoutSignature(deps: Deps, id: string, reason: string, actor: string) {
  if (!reason.trim()) reason = 'PDF erstellt (ohne Kundenunterschrift)';
  const res = await deps.sql`
    update app.work_reports set status = 'ohne_unterschrift', no_signature_reason = ${reason.trim()}
     where id = ${id} and status = 'entwurf' returning id`;
  if (!res.length) return;
  await deps.sql`insert into app.audit_log (actor, action, entity, entity_id, details)
                 values (${actor}, 'close_unsigned', 'work_report', ${id}, ${deps.sql.json({ reason: reason.trim() })})`;
  await archiveWorkReportPdf(deps, id);
  await attachToDraftInvoice(deps, id, actor);
}

const UNIT: Record<string, string> = { HUR: 'Std.', C62: 'Stk.', LS: 'psch.', MTK: 'm²', DAY: 'Tag' };
const qty = (m: bigint) => (Number(m) / 1000).toLocaleString('de-DE', { maximumFractionDigits: 3 });

/** Ausführungshinweise der am Tag gültigen Leistungen des Objekts (für Arbeitsschein und Mitarbeitende). */
export async function executionNotes(sql: Sql, siteId: string, date: string) {
  return sql<{ description: string; execution_notes: string }[]>`
    select description, execution_notes from app.site_services
     where site_id = ${siteId} and active and execution_notes is not null and execution_notes <> ''
       and valid_from <= ${date} and (valid_to is null or valid_to >= ${date})
     order by sort_order, description`;
}

export async function renderWorkReportPdf(deps: Deps, id: string): Promise<Uint8Array> {
  const data = await getWorkReport(deps.sql, id);
  if (!data) throw new BusinessError('Arbeitsschein nicht gefunden');
  const { report: w, lines, employees } = data;
  const seller = await getSeller(deps.sql);
  const buyer = await buildBuyerSnapshot(deps.sql, w.customer_id, w.site_id);
  const [site] = await deps.sql<{ street: string | null; postal_code: string | null; city: string | null }[]>`
    select street, postal_code, city from app.sites where id = ${w.site_id}`;
  const png = w.signature_path ? await deps.archive.get(w.signature_path) : null;
  const dShort = (d: string) => formatDateDe(d).slice(0, 6) + formatDateDe(d).slice(8);
  const dateText = w.work_date_to
    ? `${formatDateDe(w.work_date).slice(0, 6)} – ${formatDateDe(w.work_date_to)}`
    : formatDateDe(w.work_date);
  const regie = lines.filter((l) => l.person);
  const items = lines.filter((l) => !l.person);
  // Layout wie die alte App (Ahmed 08.10.: Arbeitsscheine AS-2026-1024/1028)
  const d = await FormDoc.create({
    title: `Arbeitsschein ${w.number}`,
    sideRef: `VD-AS Arbeitsschein ${w.number}`,
    date: w.work_date,
    author: seller.legalName,
    ...(w.cancelled_at ? { watermark: 'STORNIERT' } : w.status === 'entwurf' ? { watermark: 'ENTWURF' } : {}),
  });
  d.title('Arbeitsschein', `Nr. ${w.number}`);
  d.infoGrid([
    [w.work_date_to ? 'Zeitraum' : 'Datum', dateText],
    ['Kostenstelle', w.site_no],
    [
      'Abrechnung',
      regie.length ? (items.length ? 'Leistungen + Regiearbeiten' : 'Regiearbeiten') : 'Leistungen',
    ],
    ['Auftrag', w.order_number ?? '-'],
    ['Eingesetzt', employees.length ? `${employees.length} Mitarbeiter` : '-'],
  ]);
  d.twoCols(
    {
      label: 'Kundenanschrift',
      lines: [buyer.name, buyer.name2 ?? '', buyer.street, `${buyer.postalCode} ${buyer.city}`].filter(
        Boolean,
      ),
    },
    w.place_text
      ? {
          label: 'Einsatzort',
          lines: w.place_text
            .split(/\r?\n/)
            .map((x) => x.trim())
            .filter(Boolean),
        }
      : {
          label: 'Objektanschrift',
          lines: [
            w.site_name,
            site?.street ?? '',
            `${site?.postal_code ?? ''} ${site?.city ?? ''}`.trim(),
          ].filter(Boolean),
        },
  );
  if (w.description) {
    d.section('Ausgeführte Arbeiten');
    d.para(w.description);
  }
  if (items.length) {
    d.section('Positionen');
    d.table(
      [
        { label: 'Pos.', width: 32 },
        { label: 'Leistung / Beschreibung', width: 356 },
        { label: 'Menge', width: 110, align: 'right' },
      ],
      items.map((l, i) => [
        `${i + 1}.`,
        l.description,
        `${qty(l.quantity_milli)} ${l.quantity_milli !== 1000n && l.unit_code === 'DAY' ? 'Tage' : (UNIT[l.unit_code] ?? l.unit_code)}`,
      ]),
    );
  }
  if (regie.length || employees.length) {
    d.section('Regie-/Stundennachweis');
    const rows: string[][] = regie.length
      ? [...regie]
          .sort((a, b) => (a.line_date ?? w.work_date).localeCompare(b.line_date ?? w.work_date))
          .map((l) => [
            dShort(l.line_date ?? w.work_date),
            l.person ?? '',
            l.time_from && l.time_to
              ? `${l.time_from}–${l.time_to}${l.break_minutes ? ` (−${l.break_minutes} Min.)` : ''}`
              : '',
            qty(l.quantity_milli),
            l.description === 'Regiestunden' ? (w.description ?? '').split('\n')[0]! : l.description,
          ])
      : employees.map((e) => [dShort(w.work_date), e.name, '', '', '']);
    const total = regie.reduce((a, l) => a + l.quantity_milli, 0n);
    d.table(
      [
        { label: 'Datum', width: 62 },
        { label: 'Mitarbeiter', width: 130 },
        { label: 'Zeit (Pause)', width: 92 },
        { label: 'Std.', width: 44, align: 'right' },
        { label: 'Tätigkeit', width: 170 },
      ],
      [
        ...rows,
        ...(regie.length ? [{ sum: ['Gesamt', '', '', `${qty(total)} Std.`, ''], strong: true }] : []),
      ],
    );
  }
  for (const n of await executionNotes(deps.sql, w.site_id, w.work_date))
    d.muted(`Ausführungshinweis (${n.description}): ${n.execution_notes}`);
  if (w.materials) d.para(`Material: ${w.materials}`);
  if (w.remarks) d.para(`Bemerkungen des Kunden: ${w.remarks}`);
  if (w.status === 'ohne_unterschrift' && !w.no_signature_reason?.startsWith('PDF erstellt'))
    d.muted(`Ohne Unterschrift abgeschlossen: ${w.no_signature_reason}`);
  d.y += 6;
  d.ensure(80); // Abnahmesatz und Unterschrift zusammen halten
  d.muted('Die vorstehenden Arbeiten wurden ordnungsgemäß ausgeführt und abgenommen.');
  const signed = w.status === 'unterschrieben';
  d.signatures('Ort, Datum', 'Unterschrift / Stempel Auftraggeber (Kunde)', {
    ...(signed
      ? {
          leftText: `${site?.city || seller.city}, ${w.signed_at!.toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric' })}`,
          png: png ? await d.embedPng(png) : null,
          rightText: w.signed_by_name ?? '',
        }
      : {}),
  });
  return d.save();
}

async function archiveWorkReportPdf(deps: Deps, id: string) {
  const [w] = await deps.sql<{ number: string; work_date: string; pdf_path: string | null }[]>`
    select number, work_date, pdf_path from app.work_reports where id = ${id}`;
  if (!w || w.pdf_path) return;
  const pdf = await renderWorkReportPdf(deps, id);
  // nach „wieder bearbeiten“ neue Fassung unter eigenem Namen – die alte Datei bleibt write-once im Archiv
  const [{ n }] = (await deps.sql`
    select count(*)::int as n from app.audit_log where entity = 'work_report' and entity_id = ${id} and action = 'reopen'`) as unknown as [
    { n: number },
  ];
  const path = `arbeitsscheine/${w.work_date.slice(0, 4)}/${w.number}/Arbeitsschein_${w.number}${n ? `_Fassung${n + 1}` : ''}.pdf`;
  const { sha256 } = await deps.archive.put(path, pdf);
  await deps.sql`update app.work_reports set pdf_path = ${path}, pdf_sha256 = ${sha256} where id = ${id} and pdf_path is null`;
}

/** Frühere Fassungen eines Arbeitsscheins (vor „wieder bearbeiten“): unterschriebene bzw. abgeschlossene PDFs bleiben
 *  write-once im Archiv und sind hier abrufbar (Ahmed 09.11.). Ältestes zuerst, Nummer = Fassung 1, 2 … */
export interface WorkReportVersion {
  n: number;
  pdfPath: string;
  signedBy: string | null;
  signedAt: string | null;
  noSignatureReason: string | null;
  reopenedAt: Date;
  reopenedBy: string;
}

export async function workReportVersions(sql: Sql, id: string): Promise<WorkReportVersion[]> {
  const rows = await sql<{ details: Record<string, string | null>; at: Date; actor: string }[]>`
    select details, at, actor from app.audit_log
     where entity = 'work_report' and entity_id = ${id} and action = 'reopen' order by at, id`;
  return rows
    .map((r, i) => ({
      n: i + 1,
      pdfPath: r.details?.pdf_path ?? '',
      signedBy: r.details?.signed_by_name ?? null,
      signedAt: r.details?.signed_at ?? null,
      noSignatureReason: r.details?.no_signature_reason ?? null,
      reopenedAt: r.at,
      reopenedBy: r.actor,
    }))
    .filter((v) => v.pdfPath);
}

export async function workReportPdf(deps: Deps, id: string): Promise<Uint8Array> {
  const [w] = await deps.sql<
    { pdf_path: string | null }[]
  >`select pdf_path from app.work_reports where id = ${id}`;
  if (!w) throw new BusinessError('Arbeitsschein nicht gefunden');
  const [c] = await deps.sql<
    { cancelled: boolean }[]
  >`select cancelled_at is not null as cancelled from app.work_reports where id = ${id}`;
  return w.pdf_path && !c?.cancelled ? deps.archive.get(w.pdf_path) : renderWorkReportPdf(deps, id);
}

// ---------------------------------------------------------------------------
// Abrechnung
// ---------------------------------------------------------------------------

/** Arbeitsscheine, die zu einer Rechnung gehören (aus dem Entwurf angelegt oder angehängt). */
export async function invoiceWorkReports(sql: Sql, invoiceId: string) {
  return sql<
    {
      id: string;
      number: string;
      status: WorkReportStatus;
      signed_by_name: string | null;
      signed_at: Date | null;
      cancelled: boolean;
      attached: boolean;
    }[]
  >`select id, number, status, signed_by_name, signed_at, cancelled_at is not null as cancelled,
           invoice_id is not null as attached
      from app.work_reports where draft_invoice_id = ${invoiceId} or invoice_id = ${invoiceId}
     order by created_at`;
}

const stableId = (key: string) => {
  const h = createHash('md5').update(key).digest('hex').split('');
  h[12] = '4';
  h[16] = '89ab'[parseInt(h[16]!, 16) % 4]!;
  const s = h.join('');
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
};

/**
 * Arbeitsschein aus einem Rechnungsentwurf (Ahmed 09.10.): Objekt, Zeitraum und Positionen werden übernommen, der
 * Schein ist mit dem Entwurf verknüpft. Ab jetzt lässt sich die Rechnung erst ausstellen, wenn der Schein vom Kunden
 * unterschrieben ist (das PDF hängt dann an der Rechnung). Doppelt geklickt → derselbe Schein.
 */
export async function workReportFromInvoice(sql: Sql, invoiceId: string, actor: string): Promise<string> {
  const [inv] = await sql<
    { status: string; site_id: string | null; period_start: string | null; period_end: string | null }[]
  >`select status::text as status, site_id, period_start, period_end from app.invoices where id = ${invoiceId}`;
  if (!inv) throw new BusinessError('Rechnung nicht gefunden');
  if (inv.status !== 'draft') throw new BusinessError('Nur für Rechnungsentwürfe');
  const linked = await invoiceWorkReports(sql, invoiceId);
  const open = linked.find((w) => !w.cancelled);
  if (open) {
    await sql`update app.invoices set work_report_required = true where id = ${invoiceId} and status = 'draft'`;
    return open.id;
  }
  const lines = await sql<
    {
      description: string;
      quantity_milli: bigint;
      unit_code: string;
      source_service_id: string | null;
      service_site: string | null;
    }[]
  >`select l.description, l.quantity_milli, l.unit_code, l.source_service_id, ss.site_id as service_site
      from app.invoice_lines l left join app.site_services ss on ss.id = l.source_service_id
     where l.invoice_id = ${invoiceId} order by l.position`;
  const siteId = inv.site_id ?? lines.find((l) => l.service_site)?.service_site ?? null;
  if (!siteId)
    throw new BusinessError(
      'Bitte im Entwurf zuerst ein Objekt wählen (Entwurf bearbeiten) – der Arbeitsschein gehört zu einem Objekt.',
    );
  const date = inv.period_start ?? todayBerlin();
  const id = stableId(`ws-aus-rechnung:${invoiceId}:${linked.length}`);
  await saveWorkReport(
    sql,
    id,
    {
      orderId: null,
      siteId,
      workDate: date,
      workDateTo: inv.period_end && inv.period_end > date ? inv.period_end : null,
      startTime: null,
      endTime: null,
      employeeIds: [],
      description: null,
      materials: null,
      remarks: null,
      lines: lines
        .filter((l) => l.quantity_milli > 0n)
        .map((l) => ({
          description: l.description,
          quantity: l.quantity_milli as Quantity,
          unitCode: l.unit_code,
          serviceId: l.service_site === siteId ? l.source_service_id : null,
        })),
      expectedVersion: null,
    },
    actor,
  ).catch(async (e) => {
    // doppelt gesendet: der Schein existiert schon
    const [w] = await sql`select 1 from app.work_reports where id = ${id}`;
    if (!w) throw e;
  });
  await sql`update app.work_reports set draft_invoice_id = ${invoiceId} where id = ${id} and status = 'entwurf'`;
  await sql`update app.invoices set work_report_required = true where id = ${invoiceId} and status = 'draft'`;
  await sql`insert into app.audit_log (actor, action, entity, entity_id, details)
            values (${actor}, 'work_report_required', 'invoice', ${invoiceId}, ${sql.json({ work_report_id: id })})`;
  return id;
}

/** Pflicht „unterschriebener Arbeitsschein“ für einen Entwurf aufheben (mit Grund, Protokoll). */
export async function dropWorkReportRequirement(sql: Sql, invoiceId: string, reason: string, actor: string) {
  if (!reason.trim()) throw new BusinessError('Bitte Grund angeben');
  const res = await sql`update app.invoices set work_report_required = false
                         where id = ${invoiceId} and status = 'draft' and work_report_required returning id`;
  if (res.length)
    await sql`insert into app.audit_log (actor, action, entity, entity_id, details)
              values (${actor}, 'work_report_not_required', 'invoice', ${invoiceId}, ${sql.json({ reason: reason.trim() })})`;
}

/** Abgeschlossene Arbeitsscheine an einen Rechnungsentwurf hängen (PDF als Anlage, Schein als abgerechnet markieren). */
async function attachReports(deps: Deps, invoiceId: string, reportIds: string[], actor: string) {
  for (const rid of reportIds) {
    const [w] = await deps.sql<
      { number: string; status: WorkReportStatus; invoice_id: string | null; cancelled_at: Date | null }[]
    >`select number, status, invoice_id, cancelled_at from app.work_reports where id = ${rid}`;
    if (!w || w.status === 'entwurf' || w.invoice_id || w.cancelled_at) continue;
    const pdf = await workReportPdf(deps, rid);
    await addAttachment(deps, invoiceId, `Arbeitsschein_${w.number}.pdf`, 'application/pdf', pdf, actor);
    await deps.sql`update app.work_reports set invoice_id = ${invoiceId} where id = ${rid} and invoice_id is null`;
  }
}

const minPeriod = (ls: OrderLine[]) =>
  ls
    .map((l) => l.period_start)
    .filter((x): x is string => !!x)
    .sort()[0] ?? null;
const maxPeriod = (ls: OrderLine[]) =>
  ls
    .map((l) => l.period_end ?? l.period_start)
    .filter((x): x is string => !!x)
    .sort()
    .at(-1) ?? null;

/** Rechnungsentwurf aus Auftrag; abgeschlossene Arbeitsscheine werden angehängt. Nur einmal je Auftrag. */
export async function orderToInvoice(
  deps: Deps,
  orderId: string,
  actor: string,
  opts: { preview?: boolean } = {},
): Promise<string> {
  const { sql } = deps;
  const data = await getOrder(sql, orderId);
  if (!data) throw new BusinessError('Auftrag nicht gefunden');
  const { order: o, lines } = data;
  if (o.invoice_id) return o.invoice_id;
  if (o.status === 'storniert') throw new BusinessError('Auftrag ist storniert');
  if (!lines.length) throw new BusinessError('Auftrag hat keine Positionen mit Preisen');
  const open = (await listWorkReports(sql, { orderId, status: ['entwurf'] })).filter((w) => !w.cancelled_at);
  // mit Arbeitsschein-Pflicht darf der Entwurf schon entstehen – Ausstellen erst nach der Unterschrift
  if (open.length && !o.work_report_required && !opts.preview)
    throw new BusinessError(`Arbeitsschein ${open[0]!.number} ist noch nicht unterschrieben/abgeschlossen`);
  const [{ id }] = (await sql`select md5(${'order-invoice:' + orderId})::uuid as id`) as unknown as [
    { id: string },
  ];
  await saveDraft(
    sql,
    id,
    {
      customerId: o.customer_id,
      siteId: o.site_id,
      kind: 'invoice',
      periodStart: o.planned_date ?? minPeriod(lines),
      periodEnd: o.planned_date ?? maxPeriod(lines),
      orderReference: o.order_reference,
      introText: `Gemäß Auftrag ${o.number} („${o.title}“)${o.place ? `, Objekt ${o.place},` : ''} berechnen wir:`,
      closingText: null,
      lines: lines.map((l) => ({
        description: l.description,
        detail: l.detail,
        quantity: l.quantity_milli as Quantity,
        unitCode: l.unit_code,
        unitPrice: l.unit_price_cents as Cents,
        vatRate: l.vat_rate_bp,
        serviceTypeId: l.service_type_id,
        ...(l.period_start ? { periodStart: l.period_start, periodEnd: l.period_end ?? l.period_start } : {}),
      })),
      ...(o.bill_address ? { billAddress: o.bill_address } : {}),
    },
    actor,
  );
  const reports = await listWorkReports(sql, {
    orderId,
    status: ['unterschrieben', 'ohne_unterschrift'],
    unbilled: true,
  });
  await attachReports(
    deps,
    id,
    reports.map((r) => r.id),
    actor,
  );
  if (o.work_report_required) {
    await sql`update app.invoices set work_report_required = true where id = ${id} and status = 'draft'`;
    await sql`update app.work_reports set draft_invoice_id = ${id}
               where order_id = ${orderId} and cancelled_at is null and invoice_id is null`;
  }
  await sql`update app.orders set status = 'abgerechnet', invoice_id = ${id} where id = ${orderId} and invoice_id is null`;
  await sql`insert into app.audit_log (actor, action, entity, entity_id, details) values (${actor}, 'to_invoice', 'order', ${orderId}, ${sql.json({ invoice_id: id })})`;
  return id;
}

/**
 * PDF-Vorschau der Rechnung, die aus dem Auftrag entstehen würde (Ahmed 15.10.): derselbe Weg wie „Rechnung erstellen“,
 * aber in einer Transaktion, die danach zurückgerollt wird – es entsteht kein Entwurf, der Auftrag bleibt offen.
 */
export async function previewOrderInvoicePdf(deps: Deps, orderId: string): Promise<Uint8Array> {
  const rollback = new Error('vorschau');
  let pdf: Uint8Array | null = null;
  try {
    await deps.sql.begin(async (tx) => {
      // verschachtelte Transaktionen (saveDraft) laufen als Sicherungspunkt
      const inner = Object.assign(tx, {
        begin: (fn: (t: Tx) => Promise<unknown>) => tx.savepoint(fn),
      }) as unknown as Sql;
      const id = await orderToInvoice({ ...deps, sql: inner }, orderId, 'vorschau', { preview: true });
      pdf = await renderInvoicePdf(await loadDraftPreview(inner, id), { watermark: 'ENTWURF' });
      throw rollback;
    });
  } catch (e) {
    if (e !== rollback) throw e;
  }
  if (!pdf) throw new BusinessError('Vorschau nicht möglich');
  return pdf;
}

/**
 * Regiearbeiten ohne Auftrag abrechnen: ausgewählte Arbeitsscheine eines Objekts → ein Rechnungsentwurf.
 * Stunden erhalten den Regiestundensatz des Objekts, andere Positionen werden zum Ausfüllen mit 0,00 € übernommen.
 */
export async function reportsToInvoice(
  deps: Deps,
  siteId: string,
  reportIds: string[],
  actor: string,
): Promise<string> {
  const { sql } = deps;
  if (!reportIds.length) throw new BusinessError('Bitte Arbeitsscheine auswählen');
  const reports = (
    await listWorkReports(sql, { siteId, status: ['unterschrieben', 'ohne_unterschrift'], unbilled: true })
  ).filter((r) => reportIds.includes(r.id));
  if (reports.length !== new Set(reportIds).size)
    throw new BusinessError('Mindestens ein Schein ist nicht abgeschlossen oder schon abgerechnet');
  const [rate] = await sql<{ unit_price_cents: bigint; vat_rate_bp: number }[]>`
    select unit_price_cents, vat_rate_bp from app.site_services where site_id = ${siteId} and kind = 'hourly' and active
     order by sort_order limit 1`;
  const lines: DraftLineInput[] = [];
  for (const r of reports.sort((a, b) => a.work_date.localeCompare(b.work_date))) {
    const rl = await sql<
      WorkReportLine[]
    >`select *, line_date::text as line_date from app.work_report_lines where work_report_id = ${r.id} order by position`;
    // Regiestunden je Person werden zusammengefasst (Ahmed 09.10.: „die Leute sollen nicht einzeln darauf kommen“) –
    // eine Position je Schein und Tätigkeit mit der Summe der Stunden; die Namen stehen im angehängten Arbeitsschein.
    const groups = new Map<string, { l: WorkReportLine; qty: bigint; from: string; to: string }>();
    const items: { l: WorkReportLine; qty: bigint; from: string | null; to: string | null }[] = [];
    for (const l of rl) {
      if (!l.person) {
        items.push({ l, qty: l.quantity_milli, from: l.line_date, to: l.line_date });
        continue;
      }
      const d = l.line_date ?? r.work_date;
      const key = `${l.description}|${l.unit_code}|${l.unit_price_cents ?? ''}`;
      const g = groups.get(key);
      if (!g) {
        const entry = { l, qty: l.quantity_milli, from: d, to: d };
        groups.set(key, entry);
        items.push(entry);
      } else {
        g.qty += l.quantity_milli;
        if (d < g.from) g.from = d;
        if (d > g.to) g.to = d;
      }
    }
    for (const { l, qty, from, to } of items) {
      const dateText = from
        ? from === to
          ? `vom ${formatDateDe(from)}`
          : `vom ${formatDateDe(from)} bis ${formatDateDe(to!)}`
        : `vom ${formatDateDe(r.work_date)}${r.work_date_to ? ` bis ${formatDateDe(r.work_date_to)}` : ''}`;
      lines.push({
        description: l.description,
        detail: `Arbeitsschein ${r.number} ${dateText}`,
        quantity: qty as Quantity,
        unitCode: l.unit_code,
        // Leistung aus dem Katalog: eingefrorener Preis; Stunden: Regiestundensatz des Objekts
        unitPrice: (l.unit_price_cents ??
          (l.unit_code === 'HUR' && rate ? rate.unit_price_cents : 0n)) as Cents,
        vatRate: rate?.vat_rate_bp ?? 1900,
        sourceServiceId: null,
        periodStart: from ?? r.work_date,
        periodEnd: to ?? r.work_date_to ?? r.work_date,
      });
    }
  }
  if (!lines.length) throw new BusinessError('Die Arbeitsscheine enthalten keine Positionen');
  const [site] = await sql<
    { customer_id: string; order_reference: string | null }[]
  >`select customer_id, order_reference from app.sites where id = ${siteId}`;
  const id = randomUUID();
  await saveDraft(
    sql,
    id,
    {
      customerId: site!.customer_id,
      siteId,
      kind: 'invoice',
      periodStart: reports[0]!.work_date,
      periodEnd: reports.reduce(
        (m, r) => ((r.work_date_to ?? r.work_date) > m ? (r.work_date_to ?? r.work_date) : m),
        reports[0]!.work_date,
      ),
      orderReference: site!.order_reference,
      introText: 'Für die folgenden Regiearbeiten (Leistungsnachweise anbei) berechnen wir:',
      closingText: null,
      lines,
    },
    actor,
  );
  await attachReports(
    deps,
    id,
    reports.map((r) => r.id),
    actor,
  );
  return id;
}
