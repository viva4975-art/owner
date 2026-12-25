import { createHash, randomUUID } from 'node:crypto';
import { siteClosureMap } from './site-closures.js';
import type { Sql, Tx } from '../db/client.js';
import {
  type BillingCycle,
  type DraftLineInput,
  calculateDraft,
  cancellationLines,
  monthBounds,
  monthLabelDe,
  billingPeriod,
  deductionLine,
  monthlyRunLines,
  skontoTerms,
  todayBerlin,
} from '../domain/invoice/calc.js';
import type {
  InvoiceDocument,
  InvoiceFormat,
  InvoiceKind,
  BuyerSnapshot,
  SellerSnapshot,
  PrepaymentReference,
} from '../domain/invoice/types.js';
import type { Cents, Quantity, VatRate } from '../domain/money/money.js';
import { buildBuyerSnapshot, effectiveBilling, getCustomer, getSeller } from './masterdata.js';

export { BusinessError } from './errors.js';
import { BusinessError } from './errors.js';
import { assertVersion } from './crm.js';

export interface InvoiceRow {
  id: string;
  kind: InvoiceKind;
  status: 'draft' | 'issued';
  number: string | null;
  customer_id: string;
  reverse_charge: boolean;
  site_id: string | null;
  invoice_group_id: string | null;
  planned_issue_date: string | null;
  review_required: boolean;
  /** Arbeitsschein aus dem Entwurf angelegt → Ausstellen erst mit unterschriebenem Schein */
  work_report_required: boolean;
  original_invoice_id: string | null;
  /** Storno/Korrektur einer Rechnung von vor der Umstellung (app.legacy_invoices) */
  original_legacy_invoice_id?: string | null;
  issue_date: string | null;
  due_date: string | null;
  period_start: string | null;
  period_end: string | null;
  invoice_format: InvoiceFormat;
  buyer_reference: string | null;
  order_reference: string | null;
  intro_text: string | null;
  closing_text: string | null;
  net_cents: bigint;
  vat_cents: bigint;
  gross_cents: bigint;
  prepaid_cents: bigint;
  payable_cents: bigint;
  seller_snapshot: SellerSnapshot | null;
  buyer_snapshot: BuyerSnapshot | null;
  monthly_run_key: string | null;
  skonto_percent_bp: number | null;
  skonto_days: number | null;
  skonto_date: string | null;
  bill_address: BillAddress | null;
  customer_reference: string | null;
  payment_terms_days: number | null;
  no_skonto: boolean;
  version: number;
  created_at: Date;
  issued_at: Date | null;
}

/** Abweichende Rechnungsadresse je Rechnung (Fortytools „Rechnung bearbeiten“). */
export interface BillAddress {
  name: string;
  name2: string | null;
  contactName: string | null;
  street: string;
  postalCode: string;
  city: string;
}

/** Anschrift im Käufer-Schnappschuss ersetzen (Kundennummer, USt-IdNr., Leitweg-ID bleiben). */
export function applyBillAddress(buyer: BuyerSnapshot, a: BillAddress | null | undefined): BuyerSnapshot {
  if (!a) return buyer;
  return {
    ...buyer,
    name: a.name,
    name2: a.name2,
    contactName: a.contactName,
    street: a.street,
    postalCode: a.postalCode,
    city: a.city,
  };
}

/** Kurzer, fester Schlüssel einer Anschrift (gleiche Anschrift → gleiche Rechnung im Lauf). */
export function billAddressKey(a: BillAddress): string {
  const norm = [a.name, a.name2, a.contactName, a.street, a.postalCode, a.city]
    .map((x) => (x ?? '').trim().toLowerCase())
    .join('|');
  return createHash('sha1').update(norm).digest('hex').slice(0, 12);
}

export function parseBillAddress(v: Record<string, unknown>): BillAddress {
  const t = (k: string) => (typeof v[k] === 'string' ? (v[k] as string).trim() : '');
  const a = {
    name: t('bill_name'),
    name2: t('bill_name2') || null,
    contactName: t('bill_contact') || null,
    street: t('bill_street'),
    postalCode: t('bill_postal_code'),
    city: t('bill_city'),
  };
  if (!a.name || !a.street || !a.postalCode || !a.city)
    throw new BusinessError('Rechnungsadresse: Name, Straße, PLZ und Ort angeben');
  if (!/^\d{5}$/.test(a.postalCode)) throw new BusinessError('Rechnungsadresse: PLZ fünfstellig');
  return a;
}

export interface LineRow {
  id: string;
  position: number;
  description: string;
  detail: string | null;
  quantity_milli: bigint;
  unit_code: string;
  unit_price_cents: bigint;
  net_cents: bigint;
  vat_rate_bp: number;
  source_service_id: string | null;
  service_type_id: string | null;
  service_type_name?: string | null;
  period_start: string | null;
  period_end: string | null;
}

export const toDraftInput = (l: LineRow): DraftLineInput => ({
  description: l.description,
  detail: l.detail,
  quantity: l.quantity_milli as Quantity,
  unitCode: l.unit_code,
  unitPrice: l.unit_price_cents as Cents,
  vatRate: l.vat_rate_bp,
  sourceServiceId: l.source_service_id,
  serviceTypeId: l.service_type_id,
  periodStart: l.period_start ?? null,
  periodEnd: l.period_end ?? null,
});

async function audit(
  tx: Tx | Sql,
  actor: string,
  action: string,
  entityId: string,
  details: Record<string, unknown> = {},
) {
  await tx`insert into app.audit_log (actor, action, entity, entity_id, details)
           values (${actor}, ${action}, 'invoice', ${entityId}, ${tx.json(details as never)})`;
}

// ---------------------------------------------------------------------------
// Lesen
// ---------------------------------------------------------------------------

export async function listInvoices(sql: Sql, filter: { status?: 'draft' | 'issued' } = {}) {
  return sql<
    (InvoiceRow & {
      customer_name: string;
      customer_no: string;
      site_name: string | null;
      original_number: string | null;
      delivery_status: string | null;
    })[]
  >`
    select i.*, c.name as customer_name, c.customer_no, coalesce(s.name, 'Rechnungsgruppe ' || g.name) as site_name,
           coalesce(o.number, lo.number) as original_number,
           (select d.status::text from app.invoice_deliveries d where d.invoice_id = i.id order by d.created_at desc limit 1) as delivery_status
      from app.invoices i
      join app.customers c on c.id = i.customer_id
      left join app.sites s on s.id = i.site_id
      left join app.invoice_groups g on g.id = i.invoice_group_id
      left join app.invoices o on o.id = i.original_invoice_id
      left join app.legacy_invoices lo on lo.id = i.original_legacy_invoice_id
     where ${filter.status ? sql`i.status = ${filter.status}` : sql`true`}
     order by i.status, i.number_year desc nulls first, i.number_seq desc nulls first, i.created_at desc`;
}

export async function getInvoice(sql: Sql | Tx, id: string) {
  const [inv] = await sql<InvoiceRow[]>`select * from app.invoices where id = ${id}`;
  if (!inv) return undefined;
  const lines = await sql<LineRow[]>`
    select l.*, t.name as service_type_name from app.invoice_lines l
      left join app.service_types t on t.id = l.service_type_id
     where l.invoice_id = ${id} order by l.position`;
  const prepayments = await sql<(InvoiceRow & { partial_invoice_id: string })[]>`
    select p.partial_invoice_id, i.* from app.invoice_prepayments p
      join app.invoices i on i.id = p.partial_invoice_id
     where p.final_invoice_id = ${id} order by i.number`;
  const [original] = inv.original_invoice_id
    ? await sql<InvoiceRow[]>`select * from app.invoices where id = ${inv.original_invoice_id}`
    : inv.original_legacy_invoice_id
      ? await sql<InvoiceRow[]>`
          select id, number, issue_date::text as issue_date, 'invoice' as kind, 'issued' as status
            from app.legacy_invoices where id = ${inv.original_legacy_invoice_id}`
      : [];
  const derived = await sql<
    InvoiceRow[]
  >`select * from app.invoices where original_invoice_id = ${id} order by created_at`;
  return { invoice: inv, lines, prepayments, original, derived };
}

// ---------------------------------------------------------------------------
// Entwürfe
// ---------------------------------------------------------------------------

export interface DraftInput {
  customerId: string;
  siteId: string | null;
  kind: 'invoice' | 'partial' | 'final';
  periodStart: string | null;
  periodEnd: string | null;
  orderReference: string | null;
  introText: string | null;
  closingText: string | null;
  lines: DraftLineInput[];
  prepaymentIds?: string[];
  /** § 13b – Steuerschuldnerschaft des Leistungsempfängers (alle Positionen 0 %); ohne Angabe: bisheriger Stand bzw. Kunde */
  reverseCharge?: boolean;
  /** Version, die das Formular geladen hat (Schutz vor Überschreiben aus anderem Tab). */
  expectedVersion?: number | null;
  /** Einzelrechnung: abweichende Anschrift, Kundenreferenz, Zahlungsziel/kein Skonto (undefined = unverändert) */
  billAddress?: BillAddress | null;
  customerReference?: string | null;
  paymentTermsDays?: number | null;
  noSkonto?: boolean;
}

/**
 * Positionen schreiben. `reverseCharge` (§ 13b): true → alle Positionen 0 %, false → 0-%-Positionen werden 19 %,
 * undefined → Steuersätze wie übergeben (Storno/Korrektur übernehmen das Original).
 */
export async function writeLines(
  tx: Tx,
  invoiceId: string,
  raw: DraftLineInput[],
  prepaid: Cents,
  reverseCharge?: boolean,
) {
  const inputs =
    reverseCharge === undefined
      ? raw
      : raw.map((l) => ({
          ...l,
          vatRate: (reverseCharge ? 0 : l.vatRate === 0 ? 1900 : l.vatRate) as DraftLineInput['vatRate'],
        }));
  const d = calculateDraft(inputs, prepaid);
  await tx`delete from app.invoice_lines where invoice_id = ${invoiceId}`;
  if (d.lines.length) {
    await tx`insert into app.invoice_lines ${tx(
      d.lines.map((l) => ({
        invoice_id: invoiceId,
        position: l.position,
        description: l.description,
        detail: l.detail ?? null,
        quantity_milli: l.quantity,
        unit_code: l.unitCode,
        unit_price_cents: l.unitPrice,
        net_cents: l.netAmount,
        vat_rate_bp: l.vatRate,
        source_service_id: l.sourceServiceId ?? null,
        service_type_id: l.serviceTypeId ?? null,
        period_start: l.periodStart ?? null,
        period_end: l.periodStart ? (l.periodEnd ?? l.periodStart) : null,
      })),
    )}`;
    // ohne Auswahl: Leistungsart der Objekt-Leistung übernehmen
    await tx`update app.invoice_lines l set service_type_id = s.service_type_id from app.site_services s
              where l.invoice_id = ${invoiceId} and l.service_type_id is null and s.id = l.source_service_id
                and s.service_type_id is not null`;
  }
  await tx`update app.invoices set net_cents = ${d.net}, vat_cents = ${d.vat}, gross_cents = ${d.gross},
             prepaid_cents = ${d.prepaid}, payable_cents = ${d.payable} where id = ${invoiceId}`;
}

async function prepaidFor(tx: Tx, customerId: string, ids: string[]): Promise<Cents> {
  if (!ids.length) return 0n as Cents;
  const rows = await tx<
    { id: string; gross_cents: bigint; customer_id: string; kind: string; status: string }[]
  >`
    select id, gross_cents, customer_id, kind, status from app.invoices where id in ${tx(ids)}`;
  if (rows.length !== ids.length) throw new BusinessError('Abschlagsrechnung nicht gefunden');
  for (const r of rows) {
    if (r.kind !== 'partial' || r.status !== 'issued' || r.customer_id !== customerId) {
      throw new BusinessError(
        'Nur ausgestellte Abschlagsrechnungen desselben Kunden können verrechnet werden',
      );
    }
  }
  const cancelled =
    await tx`select 1 from app.invoices where kind = 'cancellation' and original_invoice_id in ${tx(ids)}`;
  if (cancelled.length)
    throw new BusinessError('Stornierte Abschlagsrechnungen können nicht verrechnet werden');
  return rows.reduce((a, r) => a + r.gross_cents, 0n) as Cents;
}

/** Legt einen Entwurf an. `id` vom Aufrufer → wiederholtes Absenden erzeugt keinen zweiten Entwurf. */
export async function saveDraft(sql: Sql, id: string, input: DraftInput, actor: string): Promise<string> {
  const customer = await getCustomer(sql, input.customerId);
  if (!customer) throw new BusinessError('Kunde nicht gefunden');
  if (customer.is_internal)
    throw new BusinessError(
      'Interner Bereich (Viva-Deluxe intern): dafür werden keine Rechnungen geschrieben',
    );
  const billing = await effectiveBilling(sql, input.customerId, input.siteId);
  // Leistungszeitraum: nur „von“ = ein Tag (Pflicht beim Ausstellen, siehe issueInvoice)
  if (input.periodStart && !input.periodEnd) input = { ...input, periodEnd: input.periodStart };
  if (input.periodStart && input.periodEnd && input.periodEnd < input.periodStart)
    throw new BusinessError('Leistungszeitraum: „bis“ liegt vor „von“');
  for (const [i, l] of input.lines.entries()) {
    if (l.periodStart && l.periodEnd && l.periodEnd < l.periodStart)
      throw new BusinessError(`Position ${i + 1}: Leistungszeitraum „bis“ liegt vor „von“`);
  }
  if (input.lines.some((l) => l.quantity < 0n)) {
    const net = input.lines.reduce((a, l) => a + (l.quantity * l.unitPrice) / 1000n, 0n);
    if (net <= 0n)
      throw new BusinessError(
        'Mit Minus-Positionen muss die Rechnung insgesamt positiv bleiben – sonst Rechnungskorrektur/Storno verwenden',
      );
  }
  if (input.kind === 'final' && !input.prepaymentIds?.length) {
    throw new BusinessError('Schlussrechnung: bitte mindestens eine Abschlagsrechnung auswählen');
  }
  await sql.begin(async (tx) => {
    const [existing] = await tx<
      { status: string; kind: string; version: number; reverse_charge: boolean }[]
    >`select status, kind, version, reverse_charge from app.invoices where id = ${id} for update`;
    assertVersion(existing?.version, input.expectedVersion, 'Der Rechnungsentwurf');
    const reverseCharge = input.reverseCharge ?? existing?.reverse_charge ?? customer.reverse_charge;
    if (reverseCharge && !customer.vat_id)
      throw new BusinessError(
        '§ 13b: Bitte zuerst die USt-IdNr. des Kunden eintragen (Pflicht in der E-Rechnung bei Steuerschuldnerschaft des Leistungsempfängers).',
      );
    if (existing && existing.status !== 'draft')
      throw new BusinessError('Ausgestellte Rechnungen sind unveränderbar');
    if (existing && !['invoice', 'partial', 'final'].includes(existing.kind)) {
      throw new BusinessError('Storno-/Korrekturentwürfe werden über die Originalrechnung bearbeitet');
    }
    const row = {
      kind: input.kind,
      customer_id: input.customerId,
      site_id: input.siteId,
      period_start: input.periodStart,
      period_end: input.periodEnd,
      order_reference: input.orderReference,
      intro_text: input.introText,
      closing_text: input.closingText,
      invoice_format: billing.format,
      buyer_reference: billing.leitwegId,
      reverse_charge: reverseCharge,
      ...(input.billAddress !== undefined
        ? { bill_address: input.billAddress ? tx.json(input.billAddress as never) : null }
        : {}),
      ...(input.customerReference !== undefined ? { customer_reference: input.customerReference } : {}),
      ...(input.paymentTermsDays !== undefined ? { payment_terms_days: input.paymentTermsDays } : {}),
      ...(input.noSkonto !== undefined ? { no_skonto: input.noSkonto } : {}),
    };
    if (existing) {
      await tx`update app.invoices set ${tx(row as Record<string, unknown>)} where id = ${id}`;
    } else {
      await tx`insert into app.invoices ${tx({ id, ...row } as Record<string, unknown>)}`;
    }
    await tx`delete from app.invoice_prepayments where final_invoice_id = ${id}`;
    const ids = input.kind === 'final' ? (input.prepaymentIds ?? []) : [];
    for (const pid of ids) {
      await tx`insert into app.invoice_prepayments (final_invoice_id, partial_invoice_id) values (${id}, ${pid})`;
    }
    await writeLines(tx, id, input.lines, await prepaidFor(tx, input.customerId, ids), reverseCharge);
    await audit(tx, actor, existing ? 'update_draft' : 'create_draft', id, { kind: input.kind });
  });
  return id;
}

export async function deleteDraft(sql: Sql, id: string, actor: string) {
  await sql.begin(async (tx) => {
    const [inv] = await tx<{ status: string }[]>`select status from app.invoices where id = ${id} for update`;
    if (!inv) return;
    if (inv.status !== 'draft')
      throw new BusinessError('Ausgestellte Rechnungen können nicht gelöscht werden');
    // Verknüpfungen lösen: Arbeitsscheine und Aufträge werden wieder abrechenbar, Anhang-Verweise des Entwurfs
    // entfallen (Dateien bleiben im Archiv)
    await tx`update app.work_reports set invoice_id = null where invoice_id = ${id}`;
    await tx`update app.orders set invoice_id = null, status = 'erledigt' where invoice_id = ${id}`;
    await tx`delete from app.invoice_documents where invoice_id = ${id}`;
    await tx`delete from app.invoices where id = ${id}`;
    await audit(tx, actor, 'delete_draft', id);
  });
}

// ---------------------------------------------------------------------------
// Monatslauf
// ---------------------------------------------------------------------------

export interface MonthlyRunResult {
  created: { invoiceId: string; siteName: string }[];
  /** fehlende Leistungen an einen schon vorhandenen Entwurf des Monats angehängt */
  appended: { invoiceId: string; siteName: string }[];
  skipped: { siteName: string; reason: string }[];
  /** Fehler je Objekt/Gruppe (z. B. fehlende Rechnungsangaben) */
  failed: { siteName: string; reason: string }[];
}

interface RunSite {
  id: string;
  name: string;
  site_no: string;
  street: string | null;
  postal_code: string | null;
  city: string | null;
  customer_id: string;
  order_reference: string | null;
  customer_active: boolean;
  invoice_group_id: string | null;
}

export interface RunService {
  id: string;
  site_id: string;
  kind: 'monthly_flat';
  description: string;
  unit_code: string;
  quantity_milli: bigint;
  unit_price_cents: bigint;
  vat_rate_bp: number;
  valid_from: string;
  valid_to: string | null;
  active: boolean;
  /** nach dem Ende automatisch inaktiv gesetzt */
  ended_auto?: boolean;
  note: string | null;
  billing_cycle: BillingCycle;
  always_unfinished: boolean;
  invoice_group_id: string | null;
  /** Menge nach Arbeitstagen (Einheit Tag/Stunde) */
  work_days?: number[] | null;
  hours_per_day_milli?: bigint | null;
  /** Schließzeiten des Objekts (nachgeladen, `siteClosureMap`) */
  closures?: { from: string; to: string }[] | null;
  /** Monate ohne Rechnung (1–12) */
  no_bill_months?: number[] | null;
  /** Positionsnummer aus dem LV des Kunden */
  lv_pos?: string | null;
  separate_invoice: boolean;
  /** Bestellnummer des Kunden für diese Leistung */
  order_reference?: string | null;
  /** abweichende Rechnungsanschrift der Leistung → eigene Rechnung an diese Anschrift */
  bill_address?: BillAddress | null;
}

interface RunGroup {
  id: string;
  name: string;
  active: boolean;
  combine: boolean;
  buyer_reference: string | null;
  order_reference: string | null;
  intro_text: string | null;
  closing_text: string | null;
}

export interface RunOptions {
  /** nur diese Objekte abrechnen („Leistungen abrechnen“ am Objekt) */
  siteIds?: string[];
  /** Rechnungsdatum, das beim Ausstellen verwendet wird (sonst Ausstellungstag) */
  invoiceDate?: string | null;
}

/**
 * Abrechnungslauf für einen Monat (wie Fortytools „Vorfaktura“): jede fällige Pauschale landet auf genau einer
 * Rechnung. Ziel der Leistung: eigene Rechnung („separat“) → Rechnungsgruppe der Leistung → Rechnungsgruppe des
 * Objekts → Rechnung je Objekt. Zyklen (monatlich … jährlich) über billingPeriod().
 * Idempotent: monthly_run_key je Ziel + Monat und zusätzlich je Leistung + Monat (app.monthly_run_services) –
 * eine Leistung wird je Monat nie zweimal abgerechnet, auch wenn sie das Ziel wechselt.
 */
export async function runMonthly(
  sql: Sql,
  month: string,
  actor: string,
  opts: RunOptions = {},
): Promise<MonthlyRunResult> {
  monthBounds(month); // prüft das Format
  if (opts.invoiceDate && !/^\d{4}-\d{2}-\d{2}$/.test(opts.invoiceDate)) {
    throw new BusinessError('Rechnungsdatum ungültig');
  }
  const sites = await sql<RunSite[]>`
    select s.id, s.name, s.site_no, s.street, s.postal_code, s.city, s.customer_id, s.order_reference,
           c.active as customer_active, s.invoice_group_id
      from app.sites s join app.customers c on c.id = s.customer_id
     where s.active and not c.is_internal and ${opts.siteIds ? (opts.siteIds.length ? sql`s.id in ${sql(opts.siteIds)}` : sql`false`) : sql`true`}
     order by s.site_no`;
  const groups = new Map(
    (
      await sql<
        RunGroup[]
      >`select id, name, active, combine, buyer_reference, order_reference, intro_text, closing_text
                            from app.invoice_groups`
    ).map((g) => [g.id, g]),
  );
  const result: MonthlyRunResult = { created: [], appended: [], skipped: [], failed: [] };

  // Abrechnungseinheiten bilden
  interface Unit {
    key: string;
    label: string;
    customerId: string;
    site: RunSite | null; // Rechnung je Objekt bzw. eigene Rechnung
    group: RunGroup | null; // Rechnungseinstellungen
    combined: boolean; // Sammelrechnung der Gruppe
    billAddress: BillAddress | null; // abweichende Anschrift der Leistung(en)
    items: { site: RunSite; service: RunService; line: DraftLineInput }[];
  }
  const units = new Map<string, Unit>();
  for (const site of sites) {
    if (!site.customer_active) {
      result.skipped.push({ siteName: site.name, reason: 'Kunde inaktiv' });
      continue;
    }
    const services = await sql<RunService[]>`
      select * from app.site_services ss where site_id = ${site.id}
         -- bewusst nicht abzurechnen (Entwürfe → „Vergessene Monate“)
         and not exists (select 1 from app.billing_waivers w where w.service_id = ss.id and w.month = ${month})
       order by sort_order, description`;
    const closures = (await siteClosureMap(sql, [site.id])).get(site.id) ?? null;
    let any = false;
    for (const sv0 of services) {
      const sv = { ...sv0, closures };
      const [line] = monthlyRunLines([toRunService(sv)], month, siteForRun(site));
      if (!line) continue;
      any = true;
      // Rechnungseinstellungen: Gruppe der Leistung (abweichend) → Gruppe des Objekts
      const gid = sv.invoice_group_id ?? site.invoice_group_id;
      const group = gid ? groups.get(gid) : undefined;
      const useGroup = group?.active ? group : null;
      // Sammelrechnung nur bei Gruppen mit „combine“; sonst je Objekt (und je abweichender Gruppe) eine Rechnung
      const addrKey = sv.bill_address ? billAddressKey(sv.bill_address) : null;
      const combined = !sv.separate_invoice && !addrKey && !!useGroup?.combine;
      const key = sv.separate_invoice
        ? `service:${sv.id}`
        : addrKey
          ? `${site.id}|addr:${addrKey}`
          : combined
            ? `group:${useGroup!.id}`
            : useGroup && useGroup.id !== site.invoice_group_id
              ? `${site.id}|${useGroup.id}`
              : site.id;
      const label = sv.separate_invoice
        ? `${site.name} – ${sv.description}`
        : addrKey
          ? `${site.name} – an ${sv.bill_address!.name}`
          : combined
            ? `${useGroup!.name} (Sammelrechnung)`
            : site.name;
      const u = units.get(key) ?? {
        key,
        label,
        customerId: site.customer_id,
        site: combined ? null : site,
        group: useGroup,
        combined,
        billAddress: sv.bill_address ?? null,
        items: [],
      };
      u.items.push({ site, service: sv, line });
      units.set(key, u);
    }
    if (!any) result.skipped.push({ siteName: site.name, reason: 'keine fällige Pauschale' });
  }

  const { start } = monthBounds(month);
  for (const u of units.values()) {
    // Zeitraum der Rechnung = vom frühesten bis spätesten Leistungszeitraum (z. B. quartalsweise)
    const periodEnd = u.items
      .map((i) => billingPeriod(i.service.billing_cycle, i.service.valid_from, month)!.end)
      .reduce((a, b) => (b > a ? b : a), monthBounds(month).end);
    const id = randomUUID();
    try {
      const outcome = await sql.begin(async (tx) => {
        const billed = await tx<{ service_id: string }[]>`
          select service_id from app.monthly_run_services
           where month = ${month} and service_id in ${tx(u.items.map((i) => i.service.id))}`;
        const done = new Set(billed.map((b) => b.service_id));
        const todo = u.items.filter((i) => !done.has(i.service.id));
        if (!todo.length) return { created: false };
        // Rechnungsangaben aus der Gruppe (bei Sammelrechnung ohne Objekt)
        const billing = await effectiveBilling(
          tx as unknown as Sql,
          u.customerId,
          u.site?.id ?? null,
          u.group?.id ?? null,
        );
        const [cust] = await tx<{ reverse_charge: boolean }[]>`
          select reverse_charge from app.customers where id = ${u.customerId}`;
        const rc = !!cust?.reverse_charge;
        // Bestellnummer: haben alle Leistungen dieselbe → Rechnungskopf (BT-13); verschiedene → je Position im Text
        const refs = [...new Set(todo.map((i) => i.service.order_reference?.trim() || ''))];
        const svcRef = refs.length === 1 && refs[0] ? refs[0] : null;
        // offene Monatsabzüge (Ahmed 09.12.): alle bis zum Ende des Abrechnungszeitraums, auch nachgeholte
        const openDed = await tx<
          { id: string; service_id: string; month: string; amount_cents: bigint; reason: string }[]
        >`
          select id, service_id, month, amount_cents, reason from app.service_deductions
           where invoice_id is null and service_id in ${tx(todo.map((i) => i.service.id))}
           order by month, created_at`;
        const dedIds: string[] = [];
        const lines = todo.flatMap((i) => {
          const r = i.service.order_reference?.trim();
          const main =
            !svcRef && r
              ? { ...i.line, detail: [i.line.detail, `Bestellnummer: ${r}`].filter(Boolean).join('\n') }
              : i.line;
          const pe = billingPeriod(i.service.billing_cycle, i.service.valid_from, month)!.end.slice(0, 7);
          const ded = openDed.filter((d) => d.service_id === i.service.id && d.month <= pe);
          dedIds.push(...ded.map((d) => d.id));
          return [main, ...ded.map((d) => deductionLine(d, i.service))];
        });
        const [row] = await tx`
          insert into app.invoices (id, kind, customer_id, site_id, invoice_group_id, period_start, period_end,
                                    invoice_format, buyer_reference, order_reference, intro_text, closing_text,
                                    monthly_run_key, planned_issue_date, review_required, reverse_charge, bill_address)
          values (${id}, 'invoice', ${u.customerId}, ${u.site?.id ?? null}, ${u.group?.id ?? null}, ${start},
                  ${periodEnd}, ${billing.format},
                  ${billing.leitwegId},
                  ${svcRef || u.group?.order_reference || (u.site?.order_reference ?? null)},
                  ${u.group?.intro_text ?? null}, ${u.group?.closing_text ?? null},
                  ${`${u.key}:${month}`}, ${opts.invoiceDate ?? null},
                  ${todo.some((i) => i.service.always_unfinished)}, ${rc},
                  ${u.billAddress ? tx.json(u.billAddress as never) : null})
          on conflict (monthly_run_key) do nothing
          returning id`;
        let target: string = id;
        let appended = false;
        if (!row) {
          // Für dieses Ziel gibt es schon eine Rechnung des Monats, aber diese Leistungen fehlen noch (z. B. erst danach
          // angelegt): offener Entwurf → Positionen anhängen; ausgestellt → eigener Entwurf mit Folgenummer im Schlüssel
          const [ex] = await tx<
            {
              id: string;
              status: string;
              period_end: string | null;
              prepaid_cents: bigint;
              reverse_charge: boolean;
            }[]
          >`
            select id, status, period_end::text, prepaid_cents, reverse_charge from app.invoices
             where monthly_run_key = ${`${u.key}:${month}`} for update`;
          if (ex?.status === 'draft') {
            target = ex.id;
            appended = true;
            const old = await tx<LineRow[]>`
              select * from app.invoice_lines where invoice_id = ${ex.id} order by position`;
            for (const i of todo) {
              await tx`insert into app.monthly_run_services (service_id, month, invoice_id)
                       values (${i.service.id}, ${month}, ${ex.id})`;
            }
            await writeLines(
              tx,
              ex.id,
              [...old.map(toDraftInput), ...lines],
              ex.prepaid_cents as Cents,
              ex.reverse_charge,
            );
            if (!ex.period_end || ex.period_end < periodEnd)
              await tx`update app.invoices set period_end = ${periodEnd} where id = ${ex.id}`;
          } else {
            let n = 2;
            for (;;) {
              const [r2] = await tx`
                insert into app.invoices (id, kind, customer_id, site_id, invoice_group_id, period_start, period_end,
                                          invoice_format, buyer_reference, order_reference, intro_text, closing_text,
                                          monthly_run_key, planned_issue_date, review_required, reverse_charge,
                                          bill_address)
                values (${id}, 'invoice', ${u.customerId}, ${u.site?.id ?? null}, ${u.group?.id ?? null}, ${start},
                        ${periodEnd}, ${billing.format}, ${billing.leitwegId},
                        ${svcRef || u.group?.order_reference || (u.site?.order_reference ?? null)},
                        ${u.group?.intro_text ?? null}, ${u.group?.closing_text ?? null},
                        ${`${u.key}:${month}#${n}`}, ${opts.invoiceDate ?? null},
                        ${todo.some((i) => i.service.always_unfinished)}, ${rc},
                        ${u.billAddress ? tx.json(u.billAddress as never) : null})
                on conflict (monthly_run_key) do nothing returning id`;
              if (r2) break;
              if (++n > 20) return { created: false };
            }
          }
        }
        if (!appended) {
          for (const i of todo) {
            await tx`insert into app.monthly_run_services (service_id, month, invoice_id)
                     values (${i.service.id}, ${month}, ${id})`;
          }
          await writeLines(tx, id, lines, 0n as Cents, rc);
        }
        if (dedIds.length)
          await tx`update app.service_deductions set invoice_id = ${target} where id in ${tx(dedIds)}`;
        await audit(tx, actor, appended ? 'monthly_run_append' : 'monthly_run', target, {
          month,
          ...(u.group ? { invoice_group_id: u.group.id, combined: u.combined } : {}),
          site_ids: [...new Set(todo.map((i) => i.site.id))],
          service_ids: todo.map((i) => i.service.id),
          ...(dedIds.length ? { deduction_ids: dedIds } : {}),
        });
        return { created: true, appended, target };
      });
      if (outcome.created && 'appended' in outcome && outcome.appended)
        result.appended.push({ invoiceId: outcome.target, siteName: u.label });
      else if (outcome.created) result.created.push({ invoiceId: id, siteName: u.label });
      else
        result.skipped.push({
          siteName: u.label,
          reason: `Entwurf/Rechnung für ${monthLabelDe(month)} existiert bereits`,
        });
    } catch (e) {
      // paralleler Lauf hat dieselbe Leistung gerade abgerechnet
      if ((e as { code?: string }).code === '23505') {
        result.skipped.push({
          siteName: u.label,
          reason: `Entwurf/Rechnung für ${monthLabelDe(month)} existiert bereits`,
        });
      } else if (e instanceof BusinessError) {
        // ein fehlerhaftes Objekt hält die anderen nicht auf
        result.failed.push({ siteName: u.label, reason: e.message });
      } else throw e;
    }
  }
  return result;
}

export const toRunService = (s: RunService) => ({
  id: s.id,
  kind: s.kind,
  description: s.description,
  unitCode: s.unit_code,
  quantity: s.quantity_milli as Quantity,
  unitPrice: s.unit_price_cents as Cents,
  vatRate: s.vat_rate_bp,
  validFrom: s.valid_from,
  validTo: s.valid_to,
  // nach dem Ende automatisch inaktiv (ended_auto): letzter Zeitraum wird trotzdem noch abgerechnet
  active: s.active || !!s.ended_auto,
  note: s.note,
  cycle: s.billing_cycle,
  workDays: s.work_days ?? null,
  hoursPerDay: (s.hours_per_day_milli ?? null) as Quantity | null,
  closures: s.closures ?? null,
  noBillMonths: s.no_bill_months ?? null,
  lvPos: s.lv_pos ?? null,
});

const siteForRun = (s: RunSite) => ({
  siteNo: s.site_no,
  name: s.name,
  street: s.street,
  postalCode: s.postal_code,
  city: s.city,
});

/** Rechnung `i` ist ausgestellt und durch Storno/Rechnungskorrektur(en) vollständig auf 0 gebracht. */
export const VOIDED_SQL = (sql: Sql) => sql`(i.status = 'issued' and i.kind in ('invoice', 'partial') and
  i.net_cents + coalesce((select sum(c.net_cents) from app.invoices c
     where c.original_invoice_id = i.id and c.status = 'issued' and c.kind in ('cancellation', 'correction')), 0) <= 0)`;

/**
 * Leistungen eines Objekts, deren Abrechnung im Monat storniert bzw. voll korrigiert wurde, für den Lauf wieder
 * freigeben (Ahmed 30.11.: „Regelmäßige Leistungen abrechnen“ soll sie wieder anbieten). Protokoll `rebill`.
 */
export async function releaseVoidedRuns(sql: Sql, siteId: string, month: string, actor: string) {
  return sql.begin(async (tx) => {
    const rows = await tx<{ service_id: string; invoice_id: string }[]>`
      delete from app.monthly_run_services r using app.site_services ss, app.invoices i
       where r.service_id = ss.id and ss.site_id = ${siteId} and r.month = ${month}
         and i.id = r.invoice_id and ${VOIDED_SQL(tx as unknown as Sql)}
      returning r.service_id, r.invoice_id`;
    for (const inv of new Set(rows.map((r) => r.invoice_id)))
      await audit(tx, actor, 'rebill', inv, {
        months: [month],
        service_ids: rows.filter((r) => r.invoice_id === inv).map((r) => r.service_id),
      });
    return rows.length;
  });
}

/** Was ist für den Monat noch abzurechnen? (Vorschau für „Leistungen abrechnen“ am Objekt) */
export async function billingPreview(sql: Sql, siteId: string, month: string) {
  const [site] = await sql<RunSite[]>`
    select s.id, s.name, s.site_no, s.street, s.postal_code, s.city, s.customer_id, s.order_reference,
           true as customer_active, s.invoice_group_id from app.sites s where s.id = ${siteId}`;
  if (!site) return [];
  const services = await sql<
    (RunService & { billed_invoice: string | null; billed_number: string | null; billed_void: boolean })[]
  >`
    select ss.*, r.invoice_id as billed_invoice, i.number as billed_number,
           coalesce(${VOIDED_SQL(sql)}, false) as billed_void
      from app.site_services ss
      left join app.monthly_run_services r on r.service_id = ss.id and r.month = ${month}
      left join app.invoices i on i.id = r.invoice_id
     where ss.site_id = ${siteId}
       and not exists (select 1 from app.billing_waivers w where w.service_id = ss.id and w.month = ${month})
     order by ss.sort_order, ss.description`;
  const closures = (await siteClosureMap(sql, [siteId])).get(siteId) ?? null;
  return services.flatMap((sv) => {
    const [line] = monthlyRunLines([toRunService({ ...sv, closures })], month, siteForRun(site));
    return line
      ? [
          {
            service: sv,
            line,
            billedInvoice: sv.billed_invoice,
            billedNumber: sv.billed_number,
            billedVoid: sv.billed_void,
          },
        ]
      : [];
  });
}

// ---------------------------------------------------------------------------
// Storno & Korrektur
// ---------------------------------------------------------------------------

async function loadIssuedOriginal(tx: Tx, originalId: string) {
  const [orig] = await tx<InvoiceRow[]>`select * from app.invoices where id = ${originalId} for update`;
  if (!orig) throw new BusinessError('Originalrechnung nicht gefunden');
  if (orig.status !== 'issued')
    throw new BusinessError('Nur ausgestellte Rechnungen können storniert/korrigiert werden');
  if (orig.kind === 'cancellation')
    throw new BusinessError('Eine Stornorechnung kann nicht storniert werden');
  const [cancel] =
    await tx`select id from app.invoices where original_invoice_id = ${originalId} and kind = 'cancellation'`;
  if (cancel) throw new BusinessError('Diese Rechnung wurde bereits storniert');
  if (orig.kind === 'partial') {
    const [used] = await tx`select 1 from app.invoice_prepayments where partial_invoice_id = ${originalId}`;
    if (used) throw new BusinessError('Abschlagsrechnung ist bereits in einer Schlussrechnung verrechnet');
  }
  return orig;
}

/** Stornorechnung: eigene Nummer, Verweis aufs Original, alle Positionen mit negativer Menge. */
export async function createCancellation(sql: Sql, originalId: string, actor: string): Promise<string> {
  return sql.begin(async (tx) => {
    const orig = await loadIssuedOriginal(tx, originalId);
    const origLines = await tx<
      LineRow[]
    >`select * from app.invoice_lines where invoice_id = ${originalId} order by position`;
    const id = randomUUID();
    await tx`insert into app.invoices ${tx({
      id,
      kind: 'cancellation',
      reverse_charge: orig.reverse_charge,
      customer_id: orig.customer_id,
      site_id: orig.site_id,
      invoice_group_id: orig.invoice_group_id,
      original_invoice_id: orig.id,
      period_start: orig.period_start,
      period_end: orig.period_end,
      invoice_format: orig.invoice_format,
      buyer_reference: orig.buyer_reference,
      order_reference: orig.order_reference,
      intro_text: `Hiermit stornieren wir die Rechnung ${orig.number} vom ${orig.issue_date!.split('-').reverse().join('.')} vollständig.`,
    } as Record<string, unknown>)}`;
    // Bei Schlussrechnungen werden auch die verrechneten Abschläge zurückgenommen.
    const prepaid = -orig.prepaid_cents as Cents;
    await writeLines(tx, id, cancellationLines(origLines.map(toDraftInput)), prepaid);
    await audit(tx, actor, 'create_cancellation', id, { original: orig.number });
    return id;
  });
}

/** Rechnungskorrektur über Teilbeträge (z. B. Minderung). Positionen frei, i. d. R. negativ. */
export async function createCorrection(
  sql: Sql,
  originalId: string,
  lines: DraftLineInput[],
  introText: string | null,
  actor: string,
  formId?: string | null,
) {
  if (!lines.length) throw new BusinessError('Korrektur ohne Positionen');
  return sql.begin(async (tx) => {
    // Feste ID je Formular: doppelt absenden legt keinen zweiten Korrekturentwurf an
    if (formId) {
      const [had] = await tx<{ id: string; original_invoice_id: string | null }[]>`
        select id, original_invoice_id from app.invoices where id = ${formId}`;
      if (had) {
        if (had.original_invoice_id !== originalId)
          throw new BusinessError('Formular gehört zu einer anderen Rechnung');
        return had.id;
      }
    }
    const orig = await loadIssuedOriginal(tx, originalId);
    const id = formId ?? randomUUID();
    await tx`insert into app.invoices ${tx({
      id,
      kind: 'correction',
      reverse_charge: orig.reverse_charge,
      customer_id: orig.customer_id,
      site_id: orig.site_id,
      invoice_group_id: orig.invoice_group_id,
      original_invoice_id: orig.id,
      period_start: orig.period_start,
      period_end: orig.period_end,
      invoice_format: orig.invoice_format,
      buyer_reference: orig.buyer_reference,
      order_reference: orig.order_reference,
      intro_text: introText ?? `Korrektur zur Rechnung ${orig.number}:`,
    } as Record<string, unknown>)}`;
    await writeLines(tx, id, lines, 0n as Cents, orig.reverse_charge);
    await audit(tx, actor, 'create_correction', id, { original: orig.number });
    return id;
  });
}

// ---------------------------------------------------------------------------
// Ausstellen
// ---------------------------------------------------------------------------

export function rowToDocument(
  inv: InvoiceRow,
  lines: LineRow[],
  seller: SellerSnapshot,
  buyer: BuyerSnapshot,
  original: { number: string; issueDate: string } | null,
  prepayments: PrepaymentReference[],
  overrides: { number?: string; issueDate?: string; dueDate?: string } = {},
  draftSkonto: { percentBp: number; days: number } | null = null,
): InvoiceDocument {
  const d = calculateDraft(lines.map(toDraftInput), inv.prepaid_cents as Cents);
  const issueDate = overrides.issueDate ?? inv.issue_date ?? '';
  const cfg =
    inv.status === 'issued'
      ? inv.skonto_percent_bp && inv.skonto_days
        ? { percentBp: inv.skonto_percent_bp, days: inv.skonto_days }
        : null
      : draftSkonto && ['invoice', 'partial', 'final'].includes(inv.kind) && inv.payable_cents > 0n
        ? draftSkonto
        : null;
  return {
    kind: inv.kind,
    number: overrides.number ?? inv.number ?? '',
    issueDate,
    dueDate: overrides.dueDate ?? inv.due_date ?? '',
    periodStart: inv.period_start,
    periodEnd: inv.period_end,
    buyerReference: inv.buyer_reference,
    orderReference: inv.order_reference,
    customerReference: inv.customer_reference ?? null,
    introText: inv.intro_text,
    closingText: inv.closing_text,
    lines: d.lines,
    netTotal: inv.net_cents as Cents,
    vatTotal: inv.vat_cents as Cents,
    grossTotal: inv.gross_cents as Cents,
    prepaidTotal: inv.prepaid_cents as Cents,
    payableTotal: inv.payable_cents as Cents,
    vatBreakdown: d.vatBreakdown,
    seller,
    buyer,
    original,
    prepayments,
    // Lastschrift: kein Skonto auf der Rechnung (eingezogen wird der volle Betrag zum Fälligkeitstag)
    skonto:
      cfg && issueDate && !buyer.directDebit
        ? skontoTerms(inv.payable_cents as Cents, cfg.percentBp, cfg.days, issueDate)
        : null,
  };
}

export async function loadDocument(
  sql: Sql,
  id: string,
  overrides: { number?: string; issueDate?: string; dueDate?: string } = {},
) {
  const data = await getInvoice(sql, id);
  if (!data) throw new BusinessError('Rechnung nicht gefunden');
  const { invoice: inv, lines, prepayments, original } = data;
  const seller = inv.seller_snapshot ?? (await getSeller(sql));
  const [rev] =
    inv.status === 'issued'
      ? await sql<{ buyer_snapshot: BuyerSnapshot }[]>`
          select buyer_snapshot from app.invoice_revisions where invoice_id = ${id}
           order by revision desc limit 1`
      : [];
  const buyer =
    rev?.buyer_snapshot ??
    inv.buyer_snapshot ??
    applyBillAddress(
      await buildBuyerSnapshot(sql, inv.customer_id, inv.site_id, inv.invoice_group_id),
      inv.bill_address,
    );
  const draftSkonto =
    inv.status === 'draft' && !inv.no_skonto
      ? (await effectiveBilling(sql, inv.customer_id, inv.site_id, inv.invoice_group_id)).skonto
      : null;
  return rowToDocument(
    inv,
    lines,
    seller,
    buyer,
    original ? { number: original.number!, issueDate: original.issue_date! } : null,
    prepayments.map((p) => ({
      number: p.number!,
      issueDate: p.issue_date!,
      grossAmount: p.gross_cents as Cents,
      netAmount: p.net_cents as Cents,
      vatAmount: p.vat_cents as Cents,
    })),
    overrides,
    draftSkonto,
  );
}

/**
 * Stellt die Rechnung aus: lückenlose Nummer (DB-Funktion), Stammdaten einfrieren.
 * Vorher muss die Vorabprüfung (E-Rechnung gegen KoSIT) bestanden sein – siehe workflow.ts.
 */
export async function issue(sql: Sql, id: string, actor: string, date?: string): Promise<string> {
  const data = await getInvoice(sql, id);
  if (!data) throw new BusinessError('Rechnung nicht gefunden');
  if (data.invoice.status === 'issued') return data.invoice.number!;
  if (data.invoice.review_required) {
    throw new BusinessError(
      'Rechnung ist als „unfertig“ markiert (Leistung mit „immer unfertig“). Bitte Positionen prüfen und „Geprüft“ setzen.',
    );
  }
  const issueDate = date ?? data.invoice.planned_issue_date ?? todayBerlin();
  if (issueDate > todayBerlin()) {
    throw new BusinessError(
      `Rechnungsdatum ${issueDate.split('-').reverse().join('.')} liegt in der Zukunft – Ausstellen ist erst ab diesem Tag möglich (oder Rechnungsdatum ändern).`,
    );
  }
  const seller = await getSeller(sql);
  const buyer = applyBillAddress(
    await buildBuyerSnapshot(
      sql,
      data.invoice.customer_id,
      data.invoice.site_id,
      data.invoice.invoice_group_id,
    ),
    data.invoice.bill_address,
  );
  const [row] = await sql<{ number: string }[]>`
    select app.issue_invoice(${id}, ${issueDate}, ${sql.json(seller as never)}, ${sql.json(buyer as never)}, null) as number`;
  await audit(sql, actor, 'issued_by', id, { number: row!.number });
  return row!.number;
}

/** „Unfertig“-Kennzeichen nach Prüfung entfernen bzw. geplantes Rechnungsdatum ändern (nur Entwürfe). */
export async function markReviewed(sql: Sql, id: string, actor: string) {
  const res =
    await sql`update app.invoices set review_required = false where id = ${id} and status = 'draft' returning id`;
  if (res.length) await audit(sql, actor, 'reviewed', id, {});
}

export async function setPlannedIssueDate(sql: Sql, id: string, date: string | null, actor: string) {
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BusinessError('Rechnungsdatum ungültig');
  const res =
    await sql`update app.invoices set planned_issue_date = ${date} where id = ${id} and status = 'draft' returning id`;
  if (res.length) await audit(sql, actor, 'planned_issue_date', id, { date });
}

/**
 * Rechnung kopieren (Fortytools „Kopieren“): neuer Entwurf mit Kunde, Objekt, Texten, abweichender Anschrift,
 * Referenzen und Positionen – ohne Verknüpfung zu Objekt-Leistungen (keine Doppelabrechnung im Monatslauf).
 * Feste neue ID vom Aufrufer → doppelt klicken legt nur einen Entwurf an.
 */
export async function copyInvoice(sql: Sql, sourceId: string, newId: string, actor: string) {
  const [exists] = await sql`select 1 from app.invoices where id = ${newId}`;
  if (exists) return newId;
  const data = await getInvoice(sql, sourceId);
  if (!data) throw new BusinessError('Rechnung nicht gefunden');
  const s = data.invoice;
  if (!['invoice', 'partial'].includes(s.kind))
    throw new BusinessError('Kopieren nur für Rechnungen und Abschlagsrechnungen');
  await saveDraft(
    sql,
    newId,
    {
      customerId: s.customer_id,
      siteId: s.site_id,
      kind: s.kind as 'invoice' | 'partial',
      periodStart: s.period_start,
      periodEnd: s.period_end,
      orderReference: s.order_reference,
      introText: s.intro_text,
      closingText: s.closing_text,
      lines: data.lines.map((l) => ({ ...toDraftInput(l), sourceServiceId: null })),
      reverseCharge: s.reverse_charge,
      billAddress: s.bill_address,
      customerReference: s.customer_reference,
      paymentTermsDays: s.payment_terms_days,
      noSkonto: s.no_skonto,
    },
    actor,
  );
  await audit(sql, actor, 'copy', newId, { from: sourceId, number: s.number });
  return newId;
}

/** Zusatzangaben für die Entwurfsliste: Anzahl Positionen, Rechnungsempfänger und Objekte (auch bei Sammelrechnungen). */
export interface DraftListInfo {
  pos: number;
  recipient: string;
  places: { site_id: string; name: string; site_no: string; address: string }[];
}
export async function draftListInfo(sql: Sql, ids: string[]): Promise<Map<string, DraftListInfo>> {
  const out = new Map<string, DraftListInfo>();
  if (!ids.length) return out;
  const head = await sql<{ id: string; pos: number; recipient: string }[]>`
    select i.id, (select count(*)::int from app.invoice_lines l where l.invoice_id = i.id) as pos,
           coalesce(nullif(i.bill_address->>'name', ''), nullif(g.bill_name, ''), c.name) as recipient
      from app.invoices i
      join app.customers c on c.id = i.customer_id
      left join app.invoice_groups g on g.id = i.invoice_group_id
     where i.id = any(${ids}::uuid[])`;
  for (const h of head) out.set(h.id, { pos: h.pos, recipient: h.recipient, places: [] });
  const places = await sql<
    { invoice_id: string; site_id: string; name: string; site_no: string; address: string }[]
  >`
    select distinct on (x.invoice_id, s.id) x.invoice_id, s.id as site_id, s.name, s.site_no,
           concat_ws(', ', nullif(s.street, ''), nullif(concat_ws(' ', s.postal_code, s.city), '')) as address
      from (
        select i.id as invoice_id, i.site_id from app.invoices i where i.id = any(${ids}::uuid[]) and i.site_id is not null
        union all
        select l.invoice_id, ss.site_id from app.invoice_lines l
          join app.site_services ss on ss.id = l.source_service_id
         where l.invoice_id = any(${ids}::uuid[])
      ) x
      join app.sites s on s.id = x.site_id
     order by x.invoice_id, s.id`;
  for (const p of places) out.get(p.invoice_id)?.places.push(p);
  return out;
}

/**
 * Objekte je Rechnung (eigene und Rechnungen vor der Umstellung): Objekt im Kopf, sonst die Objekte der Positionen
 * (Sammelrechnung). Für Mahnung, Lieferschein usw.
 */
export async function invoiceSites(sql: Sql, ids: string[]) {
  const out = new Map<string, { site_id: string; name: string; site_no: string; address: string }[]>();
  if (!ids.length) return out;
  const rows = await sql<
    { invoice_id: string; site_id: string; name: string; site_no: string; address: string }[]
  >`
    select distinct on (x.invoice_id, s.id) x.invoice_id, s.id as site_id, s.name, s.site_no,
           concat_ws(', ', nullif(s.street, ''), nullif(concat_ws(' ', s.postal_code, s.city), '')) as address
      from (
        select i.id as invoice_id, i.site_id from app.invoices i where i.id = any(${ids}::uuid[]) and i.site_id is not null
        union all
        select l.invoice_id, ss.site_id from app.invoice_lines l
          join app.site_services ss on ss.id = l.source_service_id
         where l.invoice_id = any(${ids}::uuid[])
        union all
        select l.invoice_id, l.site_id from app.legacy_invoice_lines l
         where l.invoice_id = any(${ids}::uuid[]) and l.site_id is not null
      ) x
      join app.sites s on s.id = x.site_id
     order by x.invoice_id, s.id`;
  for (const r of rows) {
    const list = out.get(r.invoice_id) ?? [];
    list.push(r);
    out.set(r.invoice_id, list);
  }
  return out;
}

/** Entwurf als Dokument für Vorschau/Briefansicht: Rechnungsdatum = geplantes oder heute, Fälligkeit = + Zahlungsziel. */
export async function loadDraftPreview(sql: Sql, id: string) {
  const data = await getInvoice(sql, id);
  if (!data) throw new BusinessError('Rechnung nicht gefunden');
  const inv = data.invoice;
  const issueDate = inv.planned_issue_date ?? todayBerlin();
  const days =
    inv.payment_terms_days ??
    (await effectiveBilling(sql, inv.customer_id, inv.site_id, inv.invoice_group_id)).paymentTermsDays;
  return loadDocument(sql, id, {
    number: 'ENTWURF',
    issueDate,
    dueDate: addDaysIso(issueDate, days),
  });
}
const addDaysIso = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/**
 * Entwurf direkt in der Briefansicht ändern (Ahmed 09.10.: „nicht in die Bearbeitung, direkt Anschrift/Position
 * ändern“): baut den vollständigen Entwurf aus dem gespeicherten Stand und ändert nur das eine Teil – gespeichert wird
 * über `saveDraft` mit denselben Prüfungen und dem Versionsschutz.
 */
export type DraftPatch =
  | { what: 'anschrift'; billAddress: BillAddress | null }
  | { what: 'einleitung' | 'schluss'; text: string | null }
  | {
      what: 'position';
      /** Index der Position (0-basiert), null = neue Position am Ende */
      index: number | null;
      line: Pick<DraftLineInput, 'description' | 'quantity' | 'unitCode' | 'unitPrice'> & {
        serviceTypeId?: string | null;
      };
    }
  | { what: 'position_loeschen'; index: number };

export async function patchDraft(
  sql: Sql,
  id: string,
  patch: DraftPatch,
  expectedVersion: number | null,
  actor: string,
) {
  const data = await getInvoice(sql, id);
  if (!data) throw new BusinessError('Rechnung nicht gefunden');
  const inv = data.invoice;
  if (inv.status !== 'draft') throw new BusinessError('Ausgestellte Rechnungen sind unveränderbar');
  if (!['invoice', 'partial', 'final'].includes(inv.kind))
    throw new BusinessError('Storno-/Korrekturentwürfe werden über die Originalrechnung bearbeitet');
  const lines = data.lines.map(toDraftInput);
  const input: DraftInput = {
    customerId: inv.customer_id,
    siteId: inv.site_id,
    kind: inv.kind as DraftInput['kind'],
    periodStart: inv.period_start,
    periodEnd: inv.period_end,
    orderReference: inv.order_reference,
    introText: inv.intro_text,
    closingText: inv.closing_text,
    lines,
    prepaymentIds: data.prepayments.map((p) => p.partial_invoice_id),
    reverseCharge: inv.reverse_charge,
    expectedVersion,
  };
  if (patch.what === 'anschrift') input.billAddress = patch.billAddress;
  else if (patch.what === 'einleitung') input.introText = patch.text;
  else if (patch.what === 'schluss') input.closingText = patch.text;
  else if (patch.what === 'position') {
    if (!patch.line.description.trim()) throw new BusinessError('Bitte eine Leistungsart wählen');
    if (patch.line.quantity === 0n) throw new BusinessError('Menge darf nicht 0 sein');
    if (patch.line.unitPrice < 0n)
      throw new BusinessError('Einzelpreis darf nicht negativ sein – Menge negativ angeben');
    if (patch.index == null)
      lines.push({ ...patch.line, detail: null, vatRate: inv.reverse_charge ? 0 : 1900 } as DraftLineInput);
    else {
      const old = lines[patch.index];
      if (!old) throw new BusinessError('Position nicht gefunden – bitte Seite neu laden');
      lines[patch.index] = { ...old, ...patch.line };
    }
  } else if (patch.what === 'position_loeschen') {
    if (!lines[patch.index]) throw new BusinessError('Position nicht gefunden – bitte Seite neu laden');
    if (lines.length === 1) throw new BusinessError('Die letzte Position kann nicht gelöscht werden');
    lines.splice(patch.index, 1);
  }
  await saveDraft(sql, id, input, actor);
}

// ---------------------------------------------------------------------------
// Rechnungen von vor der Umstellung (Fortytools): Storno und „neu ausstellen“ in der neuen App
// ---------------------------------------------------------------------------

const LEGACY_UNIT: Record<string, string> = {
  pauschal: 'LS',
  psch: 'LS',
  'psch.': 'LS',
  'std.': 'HUR',
  std: 'HUR',
  'stk.': 'C62',
  stk: 'C62',
  'tg.': 'DAY',
  qm: 'MTK',
  'm²': 'MTK',
};

/** Positionen einer alten Rechnung als Entwurfspositionen (Steuersatz aus Netto/Brutto der Rechnung). */
export async function legacyLines(sql: Sql | Tx, legacyId: string) {
  const [inv] = await sql<
    {
      id: string;
      number: string;
      issue_date: string;
      customer_id: string | null;
      net_cents: bigint;
      gross_cents: bigint;
      customer_reference: string | null;
    }[]
  >`select id, number, issue_date::text as issue_date, customer_id, net_cents, gross_cents, customer_reference
      from app.legacy_invoices where id = ${legacyId}`;
  if (!inv) throw new BusinessError('Rechnung nicht gefunden');
  const rows = await sql<
    {
      title: string | null;
      details: string | null;
      quantity_milli: bigint;
      unit: string | null;
      unit_price_cents: bigint;
      service_type: string | null;
      period_start: string | null;
      period_end: string | null;
      site_id: string | null;
      type_id: string | null;
    }[]
  >`select l.title, l.details, l.quantity_milli, l.unit, l.unit_price_cents, l.service_type,
           l.period_start::text as period_start, l.period_end::text as period_end, l.site_id,
           (select t.id from app.service_types t where lower(t.name) = lower(l.service_type) limit 1) as type_id
      from app.legacy_invoice_lines l where l.invoice_id = ${legacyId} order by l.position`;
  const vat = inv.gross_cents - inv.net_cents;
  const reverseCharge = inv.net_cents !== 0n && vat === 0n;
  const rate =
    reverseCharge || inv.net_cents === 0n
      ? 0
      : Math.abs(Number((vat * 10000n) / inv.net_cents) - 700) <
          Math.abs(Number((vat * 10000n) / inv.net_cents) - 1900)
        ? 700
        : 1900;
  const lines: DraftLineInput[] = rows.map((l) => {
    const title = (l.title || l.service_type || 'Leistung').split('\n');
    return {
      description: title[0]!,
      detail: [title.slice(1).join('\n') || null, l.details].filter(Boolean).join('\n') || null,
      quantity: l.quantity_milli as Quantity,
      unitCode: LEGACY_UNIT[(l.unit ?? '').trim().toLowerCase()] ?? ((l.unit ?? '').trim() ? 'C62' : 'LS'),
      unitPrice: l.unit_price_cents as Cents,
      vatRate: rate as VatRate,
      serviceTypeId: l.type_id,
      periodStart: l.period_start,
      periodEnd: l.period_end,
    };
  });
  const sites = [...new Set(rows.map((r) => r.site_id).filter((x): x is string => !!x))];
  const starts = rows
    .map((r) => r.period_start)
    .filter((x): x is string => !!x)
    .sort();
  const ends = rows
    .map((r) => r.period_end ?? r.period_start)
    .filter((x): x is string => !!x)
    .sort();
  return {
    inv,
    lines,
    reverseCharge,
    siteId: sites.length === 1 ? sites[0]! : null,
    periodStart: starts[0] ?? inv.issue_date,
    periodEnd: ends[ends.length - 1] ?? inv.issue_date,
  };
}

/**
 * Stornorechnung zu einer Rechnung von vor der Umstellung: eigene Nummer aus dem Nummernkreis der App, Verweis auf die
 * alte Rechnungsnummer (BT-25), alle Positionen negativ. Ausgestellt wird wie jede Rechnung (KoSIT, Archiv).
 */
export async function createLegacyCancellation(sql: Sql, legacyId: string, actor: string): Promise<string> {
  return sql.begin(async (tx) => {
    await tx`select id from app.legacy_invoices where id = ${legacyId} for update`;
    const d = await legacyLines(tx, legacyId);
    if (!d.inv.customer_id) throw new BusinessError('Rechnung ist keinem Kunden zugeordnet');
    if (d.inv.gross_cents <= 0n)
      throw new BusinessError('Nur Rechnungen (nicht Storno/Korrektur) können storniert werden');
    if (!d.lines.length) throw new BusinessError('Rechnung hat keine Positionen');
    const [done] = await tx<{ id: string }[]>`
      select id from app.invoices where original_legacy_invoice_id = ${legacyId} and kind = 'cancellation'`;
    if (done) return done.id;
    const billing = await effectiveBilling(tx as unknown as Sql, d.inv.customer_id, d.siteId);
    const id = randomUUID();
    await tx`insert into app.invoices ${tx({
      id,
      kind: 'cancellation',
      reverse_charge: d.reverseCharge,
      customer_id: d.inv.customer_id,
      site_id: d.siteId,
      original_legacy_invoice_id: legacyId,
      period_start: d.periodStart,
      period_end: d.periodEnd,
      invoice_format: billing.format,
      buyer_reference: billing.leitwegId ?? d.inv.customer_reference,
      intro_text: `Hiermit stornieren wir die Rechnung ${d.inv.number} vom ${d.inv.issue_date.split('-').reverse().join('.')} vollständig.`,
    } as Record<string, unknown>)}`;
    await writeLines(tx, id, cancellationLines(d.lines), 0n as Cents);
    await audit(tx, actor, 'create_cancellation', id, { original: d.inv.number, legacy: true });
    return id;
  });
}

/**
 * Rechnungskorrektur „Betrag mindern“ (Ahmed 15.10.: „Rechnungskorrektur und dort minus den Betrag“) – für eigene
 * Rechnungen und Rechnungen von vor der Umstellung. Eingabe = Minderung brutto; daraus netto mit dem Steuersatz der
 * Rechnung (USt rechnet die Rechnung selbst, ±1 Cent). Eigene Nummer, Belegart 384, Verweis auf die Rechnung (BT-25),
 * eine Minus-Position „Minderung zur Rechnung …“ mit Grund. Mindert nach dem Ausstellen den offenen Posten.
 */
export async function createReductionCorrection(
  sql: Sql,
  invoiceId: string,
  p: { grossCents: bigint; reason: string; id?: string },
  actor: string,
): Promise<string> {
  if (p.grossCents <= 0n) throw new BusinessError('Bitte den Betrag der Minderung (brutto) angeben');
  const reason = p.reason.trim();
  // feste ID je Formular → doppelt absenden legt keinen zweiten Entwurf an
  if (p.id) {
    const [done] = await sql`select id from app.invoices where id = ${p.id}`;
    if (done) return p.id;
  }
  if (!reason) throw new BusinessError('Bitte den Grund angeben (steht auf der Rechnungskorrektur)');
  const toNet = (rate: number) =>
    rate === 0 ? p.grossCents : (p.grossCents * 20000n + BigInt(10000 + rate)) / BigInt(2 * (10000 + rate));
  const [lg] = await sql`select 1 from app.legacy_invoices where id = ${invoiceId}`;
  if (!lg) {
    return sql.begin(async (tx) => {
      const orig = await loadIssuedOriginal(tx, invoiceId);
      if (orig.kind === 'correction')
        throw new BusinessError('Eine Rechnungskorrektur kann nicht korrigiert werden');
      const [first] = await tx<
        LineRow[]
      >`select * from app.invoice_lines where invoice_id = ${invoiceId} order by position limit 1`;
      const rate = orig.reverse_charge ? 0 : (first?.vat_rate_bp ?? 1900);
      const net = toNet(rate);
      const [prev] = await tx<{ net: bigint }[]>`
        select coalesce(sum(l.net_cents), 0)::bigint as net
          from app.invoices i join app.invoice_lines l on l.invoice_id = i.id
         where i.original_invoice_id = ${invoiceId} and i.kind = 'correction'`;
      if (net > orig.net_cents + (prev?.net ?? 0n))
        throw new BusinessError('Minderung ist höher als der (noch nicht korrigierte) Betrag der Rechnung');
      const id = p.id ?? randomUUID();
      await tx`insert into app.invoices ${tx({
        id,
        kind: 'correction',
        reverse_charge: orig.reverse_charge,
        customer_id: orig.customer_id,
        site_id: orig.site_id,
        invoice_group_id: orig.invoice_group_id,
        original_invoice_id: orig.id,
        period_start: orig.period_start,
        period_end: orig.period_end,
        invoice_format: orig.invoice_format,
        buyer_reference: orig.buyer_reference,
        order_reference: orig.order_reference,
        intro_text: `Korrektur zur Rechnung ${orig.number} vom ${orig.issue_date!.split('-').reverse().join('.')}:`,
      } as Record<string, unknown>)}`;
      await writeLines(
        tx,
        id,
        [
          {
            description: `Minderung zur Rechnung ${orig.number}`,
            detail: reason,
            quantity: -1000n as Quantity,
            unitCode: 'LS',
            unitPrice: net as Cents,
            vatRate: rate as VatRate,
            serviceTypeId: first?.service_type_id ?? null,
            periodStart: orig.period_start,
            periodEnd: orig.period_end,
          },
        ],
        0n as Cents,
        orig.reverse_charge,
      );
      await audit(tx, actor, 'create_correction', id, { original: orig.number, gross: String(p.grossCents) });
      return id;
    });
  }
  return sql.begin(async (tx) => {
    await tx`select id from app.legacy_invoices where id = ${invoiceId} for update`;
    const d = await legacyLines(tx, invoiceId);
    if (!d.inv.customer_id) throw new BusinessError('Rechnung ist keinem Kunden zugeordnet');
    if (d.inv.gross_cents <= 0n)
      throw new BusinessError('Nur Rechnungen (nicht Storno/Korrektur) können korrigiert werden');
    const first = d.lines[0];
    const rate = d.reverseCharge ? 0 : (first?.vatRate ?? 1900);
    const net = toNet(rate);
    const [prev] = await tx<{ net: bigint }[]>`
      select coalesce(sum(l.net_cents), 0)::bigint as net
        from app.invoices i join app.invoice_lines l on l.invoice_id = i.id
       where i.original_legacy_invoice_id = ${invoiceId}`;
    if (net > d.inv.net_cents + (prev?.net ?? 0n))
      throw new BusinessError('Minderung ist höher als der (noch nicht korrigierte) Betrag der Rechnung');
    const billing = await effectiveBilling(tx as unknown as Sql, d.inv.customer_id, d.siteId);
    const id = p.id ?? randomUUID();
    await tx`insert into app.invoices ${tx({
      id,
      kind: 'correction',
      reverse_charge: d.reverseCharge,
      customer_id: d.inv.customer_id,
      site_id: d.siteId,
      original_legacy_invoice_id: invoiceId,
      period_start: d.periodStart,
      period_end: d.periodEnd,
      invoice_format: billing.format,
      buyer_reference: billing.leitwegId ?? d.inv.customer_reference,
      intro_text: `Korrektur zur Rechnung ${d.inv.number} vom ${d.inv.issue_date.split('-').reverse().join('.')}:`,
    } as Record<string, unknown>)}`;
    await writeLines(
      tx,
      id,
      [
        {
          description: `Minderung zur Rechnung ${d.inv.number}`,
          detail: reason,
          quantity: -1000n as Quantity,
          unitCode: 'LS',
          unitPrice: net as Cents,
          vatRate: rate as VatRate,
          serviceTypeId: first?.serviceTypeId ?? null,
          periodStart: d.periodStart,
          periodEnd: d.periodEnd,
        },
      ],
      0n as Cents,
      d.reverseCharge,
    );
    await audit(tx, actor, 'create_correction', id, {
      original: d.inv.number,
      legacy: true,
      gross: String(p.grossCents),
    });
    return id;
  });
}

/** „Neu ausstellen“: neuer Rechnungsentwurf mit den Positionen der alten Rechnung (zum Ändern vor dem Ausstellen). */
export async function copyLegacyToDraft(
  sql: Sql,
  legacyId: string,
  actor: string,
  formId?: string | null,
): Promise<string> {
  // Feste ID je Formular: doppelt absenden legt keinen zweiten Entwurf an
  if (formId) {
    const [had] = await sql<{ id: string }[]>`select id from app.invoices where id = ${formId}`;
    if (had) return had.id;
  }
  const d = await legacyLines(sql, legacyId);
  if (!d.inv.customer_id) throw new BusinessError('Rechnung ist keinem Kunden zugeordnet');
  const id = formId ?? randomUUID();
  await saveDraft(
    sql,
    id,
    {
      customerId: d.inv.customer_id,
      siteId: d.siteId,
      kind: 'invoice',
      periodStart: d.periodStart,
      periodEnd: d.periodEnd,
      orderReference: null,
      introText: null,
      closingText: null,
      lines: d.lines.map((l) => ({
        ...l,
        quantity: (l.quantity < 0n ? -l.quantity : l.quantity) as Quantity,
      })),
      reverseCharge: d.reverseCharge,
      customerReference: d.inv.customer_reference,
    },
    actor,
  );
  return id;
}

/**
 * Neu abrechnen nach Storno bzw. Rechnungskorrektur über die volle Summe (Ahmed 30.11.): Die Leistungen und
 * Leistungszeiträume der Rechnung werden für den Abrechnungslauf wieder freigegeben und sofort neu als Entwurf
 * abgerechnet – mit den heutigen Einstellungen der Leistungen (z. B. Einheit Woche, LV-Position, neuer Preis).
 * Ausführungen (Einzelleistungen) werden wieder offen und stehen unter Entwürfe → „Aus Einzelleistungen erstellen“.
 * Nur wenn die Rechnung durch ausgestellte Storno-/Korrekturrechnungen vollständig auf 0 gebracht ist.
 */
export async function rebillFromServices(
  sql: Sql,
  id: string,
  actor: string,
): Promise<{ created: string[]; executions: number; months: string[] }> {
  const [inv] = await sql<{ status: string; kind: string; net_cents: bigint; number: string | null }[]>`
    select status, kind, net_cents, number from app.invoices where id = ${id}`;
  if (!inv || inv.status !== 'issued' || !['invoice', 'partial'].includes(inv.kind))
    throw new BusinessError('Nur bei ausgestellten Rechnungen möglich');
  const [cor] = await sql<{ net: bigint }[]>`
    select coalesce(sum(net_cents), 0)::bigint as net from app.invoices
     where original_invoice_id = ${id} and status = 'issued' and kind in ('cancellation', 'correction')`;
  if (BigInt(inv.net_cents) + BigInt(cor!.net) > 0n)
    throw new BusinessError(
      'Die Rechnung ist noch nicht vollständig storniert bzw. korrigiert – erst Storno oder Rechnungskorrektur über die volle Summe ausstellen.',
    );
  const { runs, execs } = await sql.begin(async (tx) => {
    const runs = await tx<{ service_id: string; month: string; site_id: string }[]>`
      delete from app.monthly_run_services r using app.site_services s
       where r.invoice_id = ${id} and s.id = r.service_id
      returning r.service_id, r.month, s.site_id`;
    const execs = await tx`
      update app.service_executions set invoice_id = null where invoice_id = ${id} returning id`;
    await audit(tx, actor, 'rebill', id, {
      months: [...new Set(runs.map((r) => r.month))],
      service_ids: runs.map((r) => r.service_id),
      executions: execs.length,
    });
    return { runs, execs: execs.length };
  });
  const created: string[] = [];
  const months = [...new Set(runs.map((r) => r.month))].sort();
  for (const m of months) {
    const siteIds = [...new Set(runs.filter((r) => r.month === m).map((r) => r.site_id))];
    const res = await runMonthly(sql, m, actor, { siteIds });
    created.push(...res.created.map((x) => x.invoiceId), ...res.appended.map((x) => x.invoiceId));
  }
  return { created: [...new Set(created)], executions: execs, months };
}
