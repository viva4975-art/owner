import type { Sql } from '../db/client.js';
import { BusinessError } from './errors.js';

/*
 * Nummernkreise anzeigen und anheben (Einstellungen → Nummernkreise, nur Admin). Senken ist ausgeschlossen: eine schon
 * vergebene Nummer darf nie ein zweites Mal entstehen (Rechnungen: § 14 Abs. 4 Nr. 4 UStG – einmalige Nummer).
 */

const LABEL: Record<string, string> = {
  invoice: 'Rechnungen (auch Storno/Korrektur)',
  offer: 'Angebote',
  dunning: 'Mahnungen',
  payment_run: 'Zahlungsläufe (SEPA)',
};

const YEARLY: Record<string, string> = {
  handover: 'Übergaben',
  order: 'Aufträge',
  payment_run: 'Zahlungsläufe',
  po: 'Bestellungen / NU-Aufträge',
  quality_check: 'Qualitätskontrollen',
  site_ticket: 'Tickets',
  work_report: 'Arbeitsscheine',
  cash: 'Kassenbelege',
  dunning: 'Mahnungen',
};

export const rangeLabel = (key: string) => {
  if (LABEL[key]) return LABEL[key];
  const m = /^([a-z_]+?)[_:-]?(\d{4})$/.exec(key);
  return m ? `${YEARLY[m[1]!] ?? m[1]} ${m[2]}` : key;
};

const ORDER = ['invoice', 'offer', 'dunning'];

export interface RangeRow {
  key: string;
  prefix: string;
  next_value: bigint;
  updated_at: Date;
  /** höchste bereits vergebene Nummer (nur Rechnungen/Angebote bekannt) */
  used_max: bigint | null;
}

export async function listRanges(sql: Sql): Promise<RangeRow[]> {
  const rows = await sql<
    Omit<RangeRow, 'used_max'>[]
  >`select key, prefix, next_value, updated_at from app.number_ranges order by key`;
  const [inv] = await sql<{ m: bigint | null }[]>`select max(number_seq)::bigint as m from app.invoices`;
  const [legacy] = await sql<{ m: bigint | null }[]>`
    select max(number::bigint) as m from app.legacy_invoices where number ~ '^[0-9]{1,15}$'`;
  const [off] = await sql<{ m: bigint | null }[]>`
    select max(number::bigint) as m from app.offers where number ~ '^[0-9]{1,15}$'`;
  const maxOf = (...v: (bigint | null | undefined)[]) =>
    v.reduce<bigint | null>((a, b) => (b != null && (a == null || b > a) ? b : a), null);
  rows.sort((a, b) => {
    const ia = ORDER.indexOf(a.key);
    const ib = ORDER.indexOf(b.key);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.key.localeCompare(b.key);
  });
  return rows.map((r) => ({
    ...r,
    used_max: r.key === 'invoice' ? maxOf(inv?.m, legacy?.m) : r.key === 'offer' ? maxOf(off?.m) : null,
  }));
}

/** Nächste Nummer anheben (nie senken, nie unter eine vergebene Nummer). */
export async function raiseRange(sql: Sql, key: string, next: bigint, actor: string) {
  const r = (await listRanges(sql)).find((x) => x.key === key);
  if (!r) throw new BusinessError('Nummernkreis nicht gefunden');
  if (next <= r.next_value)
    throw new BusinessError(
      `Nummernkreise können nur angehoben werden (derzeit nächste Nr. ${r.next_value})`,
    );
  if (r.used_max != null && next <= r.used_max)
    throw new BusinessError(`Nummer ${r.used_max} ist schon vergeben – bitte höher wählen`);
  const res = await sql`update app.number_ranges set next_value = ${next}, updated_at = now()
                         where key = ${key} and next_value < ${next} returning key`;
  if (!res.length) throw new BusinessError('Wurde zwischenzeitlich geändert – bitte neu laden');
  await sql`insert into app.audit_log (actor, action, entity, entity_id, details)
            values (${actor}, 'raise_number_range', 'number_ranges', null,
                    ${sql.json({ key, from: String(r.next_value), to: String(next) })})`;
}

export interface DuplicateInvoiceNumber {
  number: string;
  own: { id: string; date: string | null; customer: string | null; gross_cents: bigint; kind: string }[];
  legacy: { id: string; date: string | null; customer: string | null; gross_cents: bigint }[];
}

/**
 * Rechnungsnummern, die doppelt vorkommen: eine eigene (ausgestellte) Rechnung und eine Rechnung aus Fortytools mit
 * derselben Nummer (innerhalb der eigenen Rechnungen verhindert die Datenbank Doppelte schon).
 */
export async function duplicateInvoiceNumbers(sql: Sql): Promise<DuplicateInvoiceNumber[]> {
  const rows = await sql<
    {
      number: string;
      src: 'own' | 'legacy';
      id: string;
      date: string | null;
      customer: string | null;
      gross_cents: bigint;
      kind: string;
    }[]
  >`
    with dup as (
      select i.number from app.invoices i join app.legacy_invoices l on l.number = i.number where i.number is not null)
    select i.number, 'own' as src, i.id, i.issue_date::text as date, c.name as customer, i.gross_cents, i.kind::text as kind
      from app.invoices i left join app.customers c on c.id = i.customer_id where i.number in (select number from dup)
    union all
    select l.number, 'legacy', l.id, l.issue_date::text, coalesce(c.name, l.customer_no), l.gross_cents, 'legacy'
      from app.legacy_invoices l left join app.customers c on c.id = l.customer_id where l.number in (select number from dup)
    order by 1, 2 desc`;
  const out = new Map<string, DuplicateInvoiceNumber>();
  for (const r of rows) {
    const d = out.get(r.number) ?? { number: r.number, own: [], legacy: [] };
    if (r.src === 'own') d.own.push(r);
    else d.legacy.push(r);
    out.set(r.number, d);
  }
  return [...out.values()];
}

export interface InvoiceTwin {
  customer: string;
  period: string;
  gross_cents: bigint;
  invoices: { id: string; number: string; date: string }[];
}

/** Ausgestellte Rechnungen (nicht storniert/korrigiert) mit gleichem Kunden, Betrag und Leistungszeitraum. */
export async function duplicateInvoiceContent(sql: Sql): Promise<InvoiceTwin[]> {
  const rows = await sql<
    {
      customer: string;
      ps: string | null;
      pe: string | null;
      gross_cents: bigint;
      inv: { id: string; number: string; date: string }[];
    }[]
  >`
    with live as (
      select i.* from app.invoices i
       where i.status <> 'draft' and i.number is not null and i.kind not in ('cancellation', 'correction')
         and not exists (select 1 from app.invoices s where s.original_invoice_id = i.id and s.kind = 'cancellation'
                          and s.status <> 'draft'))
    select coalesce(c.name, '–') as customer, l.period_start::text as ps, l.period_end::text as pe, l.gross_cents,
           jsonb_agg(jsonb_build_object('id', l.id, 'number', l.number, 'date', l.issue_date::text) order by l.number) as inv
      from live l left join app.customers c on c.id = l.customer_id
     where l.issue_date >= current_date - 400
     group by c.name, l.customer_id, l.period_start, l.period_end, l.gross_cents
    having count(*) > 1
     order by max(l.issue_date) desc`;
  return rows.map((r) => ({
    customer: r.customer,
    period: r.ps ? `${fmt(r.ps)}${r.pe && r.pe !== r.ps ? `–${fmt(r.pe)}` : ''}` : '–',
    gross_cents: BigInt(r.gross_cents),
    invoices: r.inv,
  }));
}

const fmt = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;

/** Für einen Entwurf: schon ausgestellte, nicht stornierte Rechnungen mit gleichem Kunden, Betrag und Zeitraum. */
export async function invoiceTwinsOf(
  sql: Sql,
  invoiceId: string,
): Promise<{ id: string; number: string; date: string }[]> {
  return sql<{ id: string; number: string; date: string }[]>`
    select o.id, o.number, o.issue_date::text as date
      from app.invoices d join app.invoices o
        on o.customer_id = d.customer_id and o.gross_cents = d.gross_cents
       and o.period_start is not distinct from d.period_start and o.period_end is not distinct from d.period_end
     where d.id = ${invoiceId} and o.id <> d.id and o.status <> 'draft' and o.number is not null
       and o.kind = d.kind and d.kind not in ('cancellation', 'correction') and d.gross_cents <> 0
       and not exists (select 1 from app.invoices s where s.original_invoice_id = o.id and s.kind = 'cancellation'
                        and s.status <> 'draft')
     order by o.issue_date desc limit 5`;
}

/** Angebote desselben Kunden mit gleichem Nettobetrag in den letzten 180 Tagen (nicht abgelehnt/aufgehoben). */
export async function offerTwinsOf(
  sql: Sql,
  offerId: string,
): Promise<{ id: string; number: string; date: string }[]> {
  return sql<{ id: string; number: string; date: string }[]>`
    select o.id, o.number, o.offer_date::text as date
      from app.offers d join app.offers o on o.customer_id = d.customer_id and o.net_cents = d.net_cents
     where d.id = ${offerId} and o.id <> d.id and d.net_cents <> 0 and o.status::text not in ('abgelehnt', 'zurueckgezogen', 'aufgehoben')
       and o.offer_date >= d.offer_date - 180 and o.id is distinct from d.predecessor_id and d.id is distinct from o.predecessor_id
     order by o.offer_date desc limit 5`;
}
