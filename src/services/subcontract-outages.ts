import type { Sql, Tx } from '../db/client.js';
import { todayBerlin } from '../domain/invoice/calc.js';
import { formatEuro, type Cents } from '../domain/money/money.js';
import { addDays, holidayName, isoWeekday } from '../domain/time/holidays.js';
import { BusinessError } from './errors.js';
import { addDeduction } from './incoming-deductions.js';
import { uuidFrom } from './photo-stamp.js';
import { DEFAULT_WORK_DAYS, orderClosures } from './subcontract-days.js';

/*
 * Ausfall beim Nachunternehmer (Ahmed 21.12.): Die Objektleitung meldet an der Bestellung, dass der Nachunternehmer an
 * einem Tag (oder von–bis) nicht bzw. nicht vollständig gearbeitet hat. Solange eine Meldung offen ist, ist die
 * Abrechnung der Bestellung gesperrt: NU-Abrechnung (Rechnung erfassen / Gutschrift), Freigabe und Zahlung der
 * Eingangsrechnung. Das Büro bearbeitet die Meldung – Abzug netto (Vorschlag aus der Bestellung) oder kein Abzug – und
 * gibt die Abrechnung damit wieder frei. Ein Abzug mindert die NU-Abrechnung des Monats bzw. wird an einer schon
 * erfassten, unbezahlten Eingangsrechnung als Abzug eingetragen.
 */

export type OutageKind = 'nicht_erschienen' | 'teilweise' | 'zu_spaet' | 'sonstiges';
export const OUTAGE_KIND: Record<OutageKind, string> = {
  nicht_erschienen: 'Nicht erschienen / nicht gereinigt',
  teilweise: 'Nur teilweise gereinigt',
  zu_spaet: 'Zu spät / zu kurz da',
  sonstiges: 'Sonstiges',
};
export type OutageStatus = 'offen' | 'bearbeitet' | 'verworfen';
export const OUTAGE_STATUS: Record<OutageStatus, string> = {
  offen: 'offen – Abrechnung gesperrt',
  bearbeitet: 'bearbeitet',
  verworfen: 'kein Abzug',
};

export interface Outage {
  id: string;
  subcontract_id: string;
  number: string;
  supplier_id: string;
  supplier_name: string;
  site_id: string;
  site_no: string;
  site_name: string;
  date_from: string;
  date_to: string;
  kind: OutageKind;
  note: string | null;
  covered_by_own: boolean;
  photo_ids: string[];
  reported_by: string;
  reported_at: string;
  status: OutageStatus;
  deduction_cents: bigint | null;
  resolution: string | null;
  resolved_by: string | null;
  resolved_at: string | null;
  applied_incoming_id: string | null;
  applied_invoice_no: string | null;
}

export async function listOutages(
  sql: Sql | Tx,
  f: {
    ids?: string[];
    subcontractIds?: string[];
    status?: OutageStatus[];
    siteIds?: string[] | null;
    limit?: number;
  } = {},
) {
  return sql<Outage[]>`
    select o.id, o.subcontract_id, sc.number, sc.supplier_id, sp.name as supplier_name, o.site_id, s.site_no,
           s.name as site_name, o.date_from::text, o.date_to::text, o.kind, o.note, o.covered_by_own,
           o.photo_ids::text[] as photo_ids, o.reported_by, o.reported_at::text, o.status, o.deduction_cents,
           o.resolution, o.resolved_by, o.resolved_at::text, o.applied_incoming_id, i.invoice_no as applied_invoice_no
      from app.subcontract_outages o
      join app.subcontracts sc on sc.id = o.subcontract_id
      join app.suppliers sp on sp.id = sc.supplier_id
      join app.sites s on s.id = o.site_id
      left join app.incoming_invoices i on i.id = o.applied_incoming_id
     where ${f.ids ? sql`o.id = any(${f.ids}::uuid[])` : sql`true`}
       and ${f.subcontractIds ? sql`o.subcontract_id = any(${f.subcontractIds}::uuid[])` : sql`true`}
       and ${f.status ? sql`o.status = any(${f.status}::text[])` : sql`true`}
       and ${f.siteIds ? sql`o.site_id = any(${f.siteIds}::uuid[])` : sql`true`}
     order by (o.status = 'offen') desc, o.date_from desc, o.reported_at desc
     limit ${f.limit ?? 500}`;
}

/** Bestellungen mit offener Ausfallmeldung (Abrechnung gesperrt) → Anzahl offener Meldungen. */
export async function openOutageOrders(sql: Sql | Tx, ids?: string[]) {
  if (ids && !ids.length) return new Map<string, number>();
  const rows = await sql<{ id: string; n: number }[]>`
    select subcontract_id as id, count(*)::int as n from app.subcontract_outages
     where status = 'offen' and ${ids ? sql`subcontract_id = any(${ids}::uuid[])` : sql`true`}
     group by 1`;
  return new Map(rows.map((r) => [r.id, r.n]));
}

/** Eingangsrechnungen, deren Bestellung eine offene Ausfallmeldung hat → Bestellnummer(n). */
export async function blockedIncoming(sql: Sql | Tx, invoiceIds: string[]) {
  if (!invoiceIds.length) return new Map<string, string>();
  const rows = await sql<{ id: string; numbers: string }[]>`
    select l.invoice_id as id, string_agg(distinct sc.number, ', ') as numbers
      from (select incoming_invoice_id as invoice_id, subcontract_id from app.incoming_invoice_subcontracts
             where incoming_invoice_id = any(${invoiceIds}::uuid[])
            union
            select id, subcontract_id from app.incoming_invoices
             where id = any(${invoiceIds}::uuid[]) and subcontract_id is not null) l
      join app.subcontracts sc on sc.id = l.subcontract_id
     where exists (select 1 from app.subcontract_outages o where o.subcontract_id = l.subcontract_id and o.status = 'offen')
     group by 1`;
  return new Map(rows.map((r) => [r.id, r.numbers]));
}

/** Sperre prüfen (Freigabe, Zahlung, SEPA). */
export async function assertNotBlocked(sql: Sql | Tx, invoiceIds: string[], what: string) {
  const b = await blockedIncoming(sql, invoiceIds);
  if (!b.size) return;
  const nos = await sql<{ id: string; invoice_no: string }[]>`
    select id, invoice_no from app.incoming_invoices where id = any(${[...b.keys()]}::uuid[])`;
  throw new BusinessError(
    `${what} gesperrt – Ausfall beim Nachunternehmer gemeldet, noch nicht bearbeitet: ${nos
      .map((n) => `Rechnung ${n.invoice_no} (Bestellung ${b.get(n.id)})`)
      .join(', ')}. Bitte zuerst an der Bestellung bearbeiten.`,
  );
}

interface OrderInfo {
  id: string;
  number: string;
  status: string;
  site_id: string;
  billing: string;
  frequency: string;
  price_cents: bigint;
  work_days: number[] | null;
  valid_from: string;
  valid_to: string | null;
  sammel: number;
}

async function orderInfo(sql: Sql | Tx, id: string) {
  const [o] = await sql<OrderInfo[]>`
    select sc.id, sc.number, sc.status, sc.site_id, sc.billing, sc.frequency, sc.price_cents, sc.work_days,
           sc.valid_from::text, sc.valid_to::text,
           (select count(*)::int from app.subcontract_sites x where x.subcontract_id = sc.id) as sammel
      from app.subcontracts sc where sc.id = ${id}`;
  return o ?? null;
}

/** Objekte, für die an der Bestellung gemeldet werden kann (Objekt bzw. Objekte der Sammelbestellung). */
export async function outageSites(sql: Sql | Tx, subcontractId: string) {
  return sql<{ id: string; site_no: string; name: string }[]>`
    select s.id, s.site_no, s.name from app.sites s
     where s.id = (select site_id from app.subcontracts where id = ${subcontractId})
        or s.id in (select site_id from app.subcontract_sites where subcontract_id = ${subcontractId})
     order by s.site_no`;
}

export interface OutageInput {
  subcontractId: string;
  siteId: string;
  from: string;
  to: string | null;
  kind: string;
  note: string | null;
  coveredByOwn: boolean;
  photoIds: string[];
}

/** Meldung der Objektleitung. Feste ID je Formular → doppelt absenden legt nichts doppelt an. */
export async function reportOutage(
  sql: Sql,
  id: string,
  p: OutageInput,
  actor: string,
  scope: string[] | null,
) {
  const [dup] = await sql`select 1 from app.subcontract_outages where id = ${id}`;
  if (dup) return false;
  const o = await orderInfo(sql, p.subcontractId);
  if (!o) throw new BusinessError('Bestellung nicht gefunden');
  if (o.status !== 'erteilt' && o.status !== 'beendet')
    throw new BusinessError(
      'Ausfall nur bei erteilten Bestellungen meldbar (Anfrage ist noch nicht freigegeben)',
    );
  const sites = await outageSites(sql, o.id);
  if (!sites.some((s) => s.id === p.siteId))
    throw new BusinessError('Objekt gehört nicht zu dieser Bestellung');
  if (scope && !scope.includes(p.siteId)) throw new BusinessError('Kein Zugriff auf dieses Objekt');
  if (!(p.kind in OUTAGE_KIND)) throw new BusinessError('Bitte angeben, was passiert ist');
  const to = p.to || p.from;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.from) || !/^\d{4}-\d{2}-\d{2}$/.test(to))
    throw new BusinessError('Bitte Datum angeben');
  if (to < p.from) throw new BusinessError('„bis“ liegt vor „von“');
  const today = todayBerlin();
  if (p.from < addDays(today, -62)) throw new BusinessError('Meldung höchstens 2 Monate rückwirkend');
  if (to > addDays(today, 14)) throw new BusinessError('Höchstens 14 Tage im Voraus melden');
  if (p.from < o.valid_from || (o.valid_to && to > o.valid_to))
    throw new BusinessError('Datum liegt außerhalb des Zeitraums der Bestellung');
  if (p.kind === 'sonstiges' && !p.note?.trim()) throw new BusinessError('Bitte kurz beschreiben, was war');
  await sql.begin(async (tx) => {
    await tx`insert into app.subcontract_outages
               (id, subcontract_id, site_id, date_from, date_to, kind, note, covered_by_own, photo_ids, reported_by)
             values (${id}, ${o.id}, ${p.siteId}, ${p.from}, ${to}, ${p.kind}, ${p.note?.trim() || null},
                     ${p.coveredByOwn}, ${p.photoIds}::uuid[], ${actor})
             on conflict (id) do nothing`;
    await tx`insert into app.audit_log (actor, action, entity, entity_id, details)
             values (${actor}, 'outage_report', 'subcontract', ${o.id},
                     ${tx.json({ id, from: p.from, to, kind: p.kind, site: p.siteId })})`;
  });
  return true;
}

const euro = (c: bigint) => formatEuro(c as Cents);
const monthOf = (d: string) => d.slice(0, 7);
const lastOfMonth = (m: string) =>
  new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).toISOString().slice(0, 10);

/**
 * Vorschlag für den Abzug (netto) aus der Bestellung:
 *  - „je Tag“: Preis × betroffene Arbeitstage (ohne Feiertage/Schließzeiten),
 *  - Pauschale je Monat (regelmäßig, kein Sammelobjekt-Preis): Preis × betroffene Arbeitstage ÷ Arbeitstage im Monat,
 *  - sonst null (Betrag von Hand).
 */
export async function suggestDeduction(
  sql: Sql | Tx,
  outage: Pick<Outage, 'subcontract_id' | 'date_from' | 'date_to'>,
): Promise<{ amount: bigint; calc: string } | null> {
  const o = await orderInfo(sql, outage.subcontract_id);
  if (!o) return null;
  if (o.billing !== 'tag' && !(o.billing === 'pauschale_monat' && o.sammel === 0)) return null;
  if (o.billing === 'pauschale_monat' && !['monatlich', 'woechentlich'].includes(o.frequency)) return null;
  const closures = await orderClosures(sql as Sql, [o.id]);
  const days = new Set(o.work_days?.length ? o.work_days : DEFAULT_WORK_DAYS);
  const isWork = (d: string) =>
    days.has(isoWeekday(d)) &&
    !holidayName(d) &&
    !closures.some((c) => c.date_from <= d && d <= c.date_to) &&
    d >= o.valid_from &&
    (!o.valid_to || d <= o.valid_to);
  const priceOf = async (m: string) => {
    const [p] = await sql<{ price_cents: bigint }[]>`
      select price_cents from app.subcontract_prices where subcontract_id = ${o.id} and valid_from_month <= ${`${m}-01`}::date
       order by valid_from_month desc limit 1`;
    return BigInt(p?.price_cents ?? o.price_cents);
  };
  // je Monat rechnen (Preisnachtrag, Arbeitstage im Monat)
  const months = new Map<string, number>();
  for (let d = outage.date_from; d <= outage.date_to; d = addDays(d, 1))
    if (isWork(d)) months.set(monthOf(d), (months.get(monthOf(d)) ?? 0) + 1);
  if (!months.size) return { amount: 0n, calc: 'keine Arbeitstage laut Bestellung im Zeitraum' };
  let total = 0n;
  const parts: string[] = [];
  for (const [m, n] of months) {
    const price = await priceOf(m);
    if (o.billing === 'tag') {
      total += price * BigInt(n);
      parts.push(`${n} ${n === 1 ? 'Tag' : 'Tage'} × ${euro(price)}`);
    } else {
      let all = 0;
      for (let d = `${m}-01`; d <= lastOfMonth(m); d = addDays(d, 1)) if (isWork(d)) all++;
      if (!all) continue;
      const amt = (price * BigInt(n) * 2n + BigInt(all)) / (2n * BigInt(all));
      total += amt;
      parts.push(`${euro(price)} × ${n} von ${all} Arbeitstagen (${m.slice(5, 7)}/${m.slice(0, 4)})`);
    }
  }
  return { amount: total, calc: parts.join(' + ') };
}

/**
 * Büro bearbeitet die Meldung: „bearbeitet“ mit Abzug netto (0 = kein Abzug) oder „verworfen“ (nicht berechtigt).
 * Danach ist die Abrechnung frei, sobald keine Meldung der Bestellung mehr offen ist. Abzug > 0: ist zur Bestellung
 * und zum Monat schon eine unbezahlte Eingangsrechnung erfasst, kommt er dort als Abzug hinzu; sonst mindert er die
 * NU-Abrechnung des Monats.
 */
export async function resolveOutage(
  sql: Sql,
  id: string,
  p: { decision: 'bearbeitet' | 'verworfen'; deduction: bigint | null; resolution: string | null },
  actor: string,
) {
  const [o] = await listOutages(sql, { ids: [id] });
  if (!o) throw new BusinessError('Meldung nicht gefunden');
  if (o.status !== 'offen') return { invoiceNo: null as string | null, paid: false };
  const deduction = p.decision === 'bearbeitet' ? (p.deduction ?? 0n) : 0n;
  if (deduction < 0n) throw new BusinessError('Abzug darf nicht negativ sein');
  if (p.decision === 'verworfen' && !p.resolution?.trim())
    throw new BusinessError('Bitte kurz begründen, warum kein Abzug');
  // schon erfasste Rechnung zur Bestellung im Monat des Ausfalls?
  const month = `${monthOf(o.date_from)}-01`;
  const [inv] = await sql<{ id: string; invoice_no: string; status: string }[]>`
    select i.id, i.invoice_no, i.status::text from app.incoming_invoices i
     where i.status <> 'abgelehnt'
       and (exists (select 1 from app.incoming_invoice_subcontracts l
                     where l.incoming_invoice_id = i.id and l.subcontract_id = ${o.subcontract_id}
                       and l.period_month = ${month}::date)
            or (i.subcontract_id = ${o.subcontract_id} and i.service_month = ${month}::date))
     order by i.invoice_date desc limit 1`;
  let applied: string | null = null;
  if (deduction > 0n && inv && (inv.status === 'erfasst' || inv.status === 'freigegeben')) {
    await addDeduction(
      sql,
      uuidFrom(`outage:${id}`),
      inv.id,
      {
        kind: 'nicht_gereinigt',
        reason:
          `Ausfall ${o.date_from === o.date_to ? o.date_from.split('-').reverse().join('.') : `${o.date_from.split('-').reverse().join('.')}–${o.date_to.split('-').reverse().join('.')}`} (${OUTAGE_KIND[o.kind]})${p.resolution?.trim() ? ` – ${p.resolution.trim()}` : ''}`.slice(
            0,
            300,
          ),
        from: o.date_from,
        to: o.date_to,
        amount: deduction,
        isGross: false,
      },
      actor,
    );
    applied = inv.id;
  }
  await sql`
    update app.subcontract_outages set status = ${p.decision}, deduction_cents = ${p.decision === 'bearbeitet' ? deduction : null},
           resolution = ${p.resolution?.trim() || null}, resolved_by = ${actor}, resolved_at = now(),
           applied_incoming_id = ${applied}
     where id = ${id} and status = 'offen'`;
  await sql`insert into app.audit_log (actor, action, entity, entity_id, details)
            values (${actor}, 'outage_resolve', 'subcontract', ${o.subcontract_id},
                    ${sql.json({ id, decision: p.decision, deduction: String(deduction), applied })})`;
  return {
    invoiceNo: applied ? (inv?.invoice_no ?? null) : null,
    paid: deduction > 0n && !!inv && inv.status === 'bezahlt',
  };
}

/** Abzüge aus bearbeiteten Meldungen, die noch nicht an einer Rechnung stehen – je Bestellung und Monat (JJJJ-MM). */
export async function pendingOutageDeductions(sql: Sql | Tx, ids: string[]) {
  if (!ids.length) return new Map<string, { amount: bigint; text: string }>();
  const rows = await sql<{ subcontract_id: string; month: string; amount: bigint; days: string }[]>`
    select subcontract_id, to_char(date_from, 'YYYY-MM') as month, sum(deduction_cents)::bigint as amount,
           string_agg(to_char(date_from, 'DD.MM.') || case when date_to > date_from then '–' || to_char(date_to, 'DD.MM.') else '' end, ', '
                      order by date_from) as days
      from app.subcontract_outages
     where status = 'bearbeitet' and coalesce(deduction_cents, 0) > 0 and applied_incoming_id is null
       and subcontract_id = any(${ids}::uuid[])
     group by 1, 2`;
  return new Map(
    rows.map((r) => [`${r.subcontract_id}|${r.month}`, { amount: BigInt(r.amount), text: r.days }]),
  );
}
