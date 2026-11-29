import { zipSync } from 'fflate';
import type { Sql } from '../db/client.js';
import { sha256 } from '../archive/store.js';
import { BusinessError } from './errors.js';
import type { Deps } from './workflow.js';

/*
 * Rechnungsarchiv nach Leistungszeitraum (Monat des Leistungsbeginns; ohne Zeitraum: Rechnungsdatum).
 * Belege kommen aus dem write-once-Archiv; beim ZIP wird jede Datei gegen ihre SHA-256 geprüft.
 */

export interface ArchiveRow {
  id: string;
  customer_id?: string | null;
  number: string;
  kind: string;
  issue_date: string;
  period_start: string | null;
  period_end: string | null;
  customer_name: string;
  customer_no: string;
  site_name: string | null;
  net_cents: bigint;
  gross_cents: bigint;
  month: string; // JJJJ-MM des Leistungszeitraums
  docs: { id: string; kind: string; filename: string }[];
  /** Rechnung aus Fortytools (Archiv, nur lesen; PDF liegt in Fortytools) */
  legacy?: boolean;
  due_date: string | null;
  /** offener Betrag heute (null = nicht offen/bezahlt) */
  open_cents: bigint | null;
  /** letzter Versandstatus (eigene Rechnungen) */
  delivery: string | null;
  cancelled: boolean;
}

export async function archiveYear(
  sql: Sql,
  year: number,
  q: string | null = null,
  by: 'leistung' | 'datum' = 'leistung',
  /** nur Kunden dieser Niederlassung (null = alle) */
  custIds: Set<string> | null = null,
) {
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new BusinessError('Jahr ungültig');
  // Mit Suchbegriff über alle Jahre suchen (Ahmed: „man findet die Rechnungen nach Rechnungsnummer nicht“ –
  // die Suche war auf das gewählte Jahr beschränkt). Leerzeichen in Nummern werden ignoriert.
  q = q?.trim() || null;
  const like = `%${(q ?? '').replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
  const numLike = `%${(q ?? '').replace(/\s+/g, '').replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
  const inYear = (col: ReturnType<typeof sql>) => (q ? sql`true` : sql`extract(year from ${col}) = ${year}`);
  const rows = await sql<ArchiveRow[]>`
    select i.id, i.customer_id, i.number, i.kind::text, i.issue_date, i.period_start, i.period_end, c.name as customer_name,
           c.customer_no, s.name as site_name, i.net_cents, i.gross_cents, i.due_date,
           (select o.open_cents from app.open_items o where o.invoice_id = i.id and o.open_cents <> 0) as open_cents,
           (select d.status::text from app.invoice_deliveries d where d.invoice_id = i.id
             order by d.created_at desc limit 1) as delivery,
           exists (select 1 from app.invoices x where x.original_invoice_id = i.id and x.kind = 'cancellation'
                     and x.status = 'issued') as cancelled,
           to_char(${by === 'datum' ? sql`i.issue_date` : sql`coalesce(i.period_start, i.issue_date)`}, 'YYYY-MM') as month,
           coalesce((select json_agg(json_build_object('id', d.id, 'kind', d.kind, 'filename', d.filename) order by d.kind)
                       from app.invoice_documents d where d.invoice_id = i.id and d.kind <> 'validation_report'), '[]') as docs
      from app.invoices i join app.customers c on c.id = i.customer_id left join app.sites s on s.id = i.site_id
     where i.status = 'issued'
       and ${inYear(by === 'datum' ? sql`i.issue_date` : sql`coalesce(i.period_start, i.issue_date)`)}
       and (${q}::text is null or c.name ilike ${like} or i.number ilike ${numLike} or c.customer_no ilike ${like}
            or coalesce(s.name, '') ilike ${like} or coalesce(s.site_no, '') ilike ${like}
            or coalesce(i.order_reference, '') ilike ${like} or coalesce(i.buyer_reference, '') ilike ${like}
            or coalesce(i.buyer_snapshot ->> 'name', '') ilike ${like})
     order by month desc, i.number desc`;
  // Rechnungen aus Fortytools (Import) gehören in dieselbe Liste
  const legacy = await sql<ArchiveRow[]>`
    with l as (
      select l.*, c.name as cname, c.customer_no as cno,
             (select min(x.period_start) from app.legacy_invoice_lines x where x.invoice_id = l.id) as ps,
             (select max(x.period_end) from app.legacy_invoice_lines x where x.invoice_id = l.id) as pe,
             (select string_agg(distinct s.name, ', ') from app.legacy_invoice_lines x join app.sites s on s.id = x.site_id
               where x.invoice_id = l.id) as sites
        from app.legacy_invoices l left join app.customers c on c.id = l.customer_id)
    select id, customer_id, number, 'fortytools' as kind, issue_date, ps as period_start, pe as period_end,
           coalesce(cname, 'Kunde ' || coalesce(customer_no, '?')) as customer_name, coalesce(cno, customer_no, '') as customer_no,
           sites as site_name, net_cents, gross_cents, due_date,
           (select o.open_cents from app.legacy_open_items o where o.invoice_id = l.id) as open_cents,
           null::text as delivery, false as cancelled,
           to_char(${by === 'datum' ? sql`issue_date` : sql`coalesce(ps, issue_date)`}, 'YYYY-MM') as month,
           '[]'::json as docs, true as legacy
      from l
     where ${inYear(by === 'datum' ? sql`issue_date` : sql`coalesce(ps, issue_date)`)}
       and (${q}::text is null or coalesce(cname, '') ilike ${like} or number ilike ${numLike}
            or coalesce(cno, customer_no, '') ilike ${like} or coalesce(sites, '') ilike ${like}
            or coalesce(customer_reference, '') ilike ${like})`;
  rows.push(...legacy);
  if (custIds) {
    const keep = rows.filter((r) => r.customer_id && custIds.has(r.customer_id));
    rows.length = 0;
    rows.push(...keep);
  }
  rows.sort(
    (a, b) => b.month.localeCompare(a.month) || b.number.localeCompare(a.number, 'de', { numeric: true }),
  );
  const months = new Map<string, { month: string; rows: ArchiveRow[]; net: bigint; gross: bigint }>();
  for (const r of rows) {
    const m = months.get(r.month) ?? { month: r.month, rows: [], net: 0n, gross: 0n };
    m.rows.push(r);
    m.net += r.net_cents;
    m.gross += r.gross_cents;
    months.set(r.month, m);
  }
  const years = await sql<{ y: number }[]>`
    select y from (
      select extract(year from coalesce(period_start, issue_date))::int as y from app.invoices where status = 'issued'
      union
      select extract(year from coalesce((select min(x.period_start) from app.legacy_invoice_lines x where x.invoice_id = l.id),
                                        l.issue_date))::int from app.legacy_invoices l
      union
      select extract(year from issue_date)::int from app.legacy_invoices) t
     order by y desc`;
  return { months: [...months.values()], years: years.map((y) => y.y) };
}

/** ZIP eines Leistungsmonats: je Rechnung PDF, ZUGFeRD, XRechnung und Anlagen; Integritätsprüfung je Datei. */
export async function archiveMonthZip(deps: Deps, month: string): Promise<Uint8Array> {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new BusinessError('Monat ungültig');
  const docs = await deps.sql<
    { number: string; kind: string; filename: string; storage_path: string; sha256: string }[]
  >`
    select i.number, d.kind::text, d.filename, d.storage_path, d.sha256
      from app.invoices i join app.invoice_documents d on d.invoice_id = i.id
     where i.status = 'issued' and to_char(coalesce(i.period_start, i.issue_date), 'YYYY-MM') = ${month}
       and d.kind <> 'validation_report'
     order by i.number, d.kind, d.filename`;
  if (!docs.length) throw new BusinessError('Keine Belege in diesem Monat');
  const files: Record<string, Uint8Array> = {};
  for (const d of docs) {
    const bytes = await deps.archive.get(d.storage_path);
    if (sha256(bytes) !== d.sha256) throw new Error(`Integritätsfehler: ${d.filename} wurde verändert`);
    files[`${d.number}/${d.filename}`] = bytes;
  }
  // bereits komprimierte PDFs nicht erneut packen (schneller, gleich groß)
  return zipSync(files, { level: 0 });
}

/**
 * ZIP für den Steuerberater (Ahmed 19.11.): alle Rechnungen eines Monats bzw. Jahres – nach Leistungszeitraum oder
 * Rechnungsdatum – in EINER verkleinerten PDF (Schrift und Briefpapier nur einmal eingebettet, aus den
 * Rechnungsdaten neu gesetzt) plus Excel-Liste. Die Originale bleiben unverändert im Archiv.
 */
export async function archiveTaxZip(
  deps: Deps,
  o: { year: number; month: string | null; by: 'leistung' | 'datum' },
): Promise<{ zip: Uint8Array; name: string }> {
  const { months } = await archiveYear(deps.sql, o.year, null, o.by);
  const rows = months
    .filter((m) => !o.month || m.month === o.month)
    .flatMap((m) => m.rows)
    .sort(
      (a, b) =>
        a.issue_date.localeCompare(b.issue_date) || a.number.localeCompare(b.number, 'de', { numeric: true }),
    );
  if (!rows.length) throw new BusinessError('Keine Rechnungen in diesem Zeitraum');
  const { createDesign2Target } = await import('../pdf/invoice-design2.js');
  const { renderInvoicePdf } = await import('../pdf/invoice-pdf.js');
  const { loadDocument } = await import('./invoices.js');
  const { renderLegacyInvoicePdf } = await import('./fortytools-xml-import.js');
  const into = await createDesign2Target();
  for (const r of rows) {
    if (r.legacy) await renderLegacyInvoicePdf(deps.sql, r.id, into);
    else await renderInvoicePdf(await loadDocument(deps.sql, r.id), { into });
  }
  const label = o.month ?? String(o.year);
  const basis = o.by === 'datum' ? 'Rechnungsdatum' : 'Leistungszeitraum';
  into.pdf.setTitle(`Rechnungen ${label} (${basis})`);
  const pdf = await into.pdf.save({ useObjectStreams: true });

  const { writeXlsx } = await import('../domain/sheet/xlsx-write.js');
  const eur = (c: bigint | null) => (c == null ? null : { n: Number(c) / 100, fmt: 'eur' as const });
  const de = (d: string | null) => (d ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : '');
  const art = (r: ArchiveRow) =>
    r.legacy
      ? r.gross_cents < 0n
        ? 'Rechnungskorrektur'
        : 'Rechnung'
      : ({
          invoice: 'Rechnung',
          cancellation: 'Stornorechnung',
          correction: 'Rechnungskorrektur',
          partial: 'Abschlagsrechnung',
          final: 'Schlussrechnung',
        }[r.kind] ?? r.kind);
  const status = (r: ArchiveRow) =>
    r.cancelled ? 'storniert' : r.gross_cents <= 0n ? 'verrechnet' : r.open_cents ? 'offen' : 'bezahlt';
  const sum = (f: (r: ArchiveRow) => bigint) => rows.reduce((a, r) => a + f(r), 0n);
  const xlsx = writeXlsx([
    {
      name: 'Rechnungen',
      title: [`Ausgangsrechnungen ${label} – nach ${basis}`, `${rows.length} Belege`],
      header: [
        'Rechnungsnr.',
        'Art',
        'Rechnungsdatum',
        'Fällig',
        'Leistung von',
        'Leistung bis',
        'Kundennr.',
        'Kunde',
        'Objekt',
        'Netto €',
        'USt €',
        'Brutto €',
        'Offen €',
        'Status',
      ],
      rows: rows.map((r) => [
        r.number,
        art(r),
        de(r.issue_date),
        de(r.due_date),
        de(r.period_start),
        de(r.period_end),
        r.customer_no,
        r.customer_name,
        r.site_name ?? '',
        eur(r.net_cents),
        eur(r.gross_cents - r.net_cents),
        eur(r.gross_cents),
        eur(r.open_cents ?? 0n),
        status(r),
      ]),
      footer: [
        [
          'Summe',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          eur(sum((r) => r.net_cents)),
          eur(sum((r) => r.gross_cents - r.net_cents)),
          eur(sum((r) => r.gross_cents)),
          eur(sum((r) => r.open_cents ?? 0n)),
          '',
        ],
      ],
      widths: [14, 18, 13, 11, 12, 12, 10, 34, 30, 13, 12, 13, 12, 11],
    },
  ]);
  const base = `Rechnungen_${label}_${basis}`;
  const zip = zipSync(
    { [`${base}.pdf`]: [pdf, { level: 6 }], [`${base}.xlsx`]: [xlsx, { level: 0 }] },
    { level: 6 },
  );
  return { zip, name: `${base}.zip` };
}
