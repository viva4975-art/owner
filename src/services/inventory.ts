import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Sql, Tx } from '../db/client.js';
import { parseEuro, parseQuantity } from '../domain/money/money.js';
import { assertVersion } from './crm.js';
import { BusinessError } from './errors.js';
import { todayBerlin } from '../domain/invoice/calc.js';

/*
 * Lieferanten & Nachunternehmer, Artikel mit Bestand/Nachbestellung, Geräte mit Prüfterminen, Schlüsselbuch.
 * Alle Schreibvorgänge mit fester ID (idempotent) und optimistischer Sperre (version).
 */

const emptyToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);
const optText = z.preprocess(emptyToNull, z.string().trim().nullable().default(null));
const optDate = z.preprocess(emptyToNull, z.iso.date('Datum ungültig').nullable().default(null));
const bool = z.preprocess((v) => v === 'on' || v === 'true' || v === true, z.boolean());

function parse<T extends z.ZodType>(schema: T, body: unknown): z.infer<T> {
  const r = schema.safeParse(body);
  if (!r.success) throw new BusinessError(r.error.issues.map((i) => i.message).join('\n'));
  return r.data;
}

async function upsert(
  sql: Sql,
  table: string,
  id: string,
  data: Record<string, unknown>,
  expectedVersion: number | null,
  label: string,
  actor: string,
) {
  await sql.begin(async (tx) => {
    const [cur] = await tx<
      { version: number }[]
    >`select version from ${tx('app.' + table)} where id = ${id} for update`;
    assertVersion(cur?.version, expectedVersion, label);
    try {
      if (cur)
        await tx`update ${tx('app.' + table)} set ${tx({ ...data, updated_at: new Date() })} where id = ${id}`;
      else await tx`insert into ${tx('app.' + table)} ${tx({ id, ...data })}`;
    } catch (err) {
      if ((err as { code?: string }).code === '23505') throw new BusinessError('Nummer ist bereits vergeben');
      throw err;
    }
    await tx`insert into app.audit_log (actor, action, entity, entity_id) values (${actor}, ${cur ? 'update' : 'create'}, ${table}, ${id})`;
  });
}

async function nextNo(sql: Sql, table: string, col: string, start: number): Promise<string> {
  const [r] = await sql<{ n: string }[]>`
    select (coalesce(max(${sql(col)}::bigint) filter (where ${sql(col)} ~ '^[0-9]+$'), ${start - 1}) + 1)::text as n from ${sql('app.' + table)}`;
  return r!.n;
}

// ---------------------------------------------------------------------------
// Lieferanten & Nachunternehmer
// ---------------------------------------------------------------------------

export interface Supplier {
  id: string;
  supplier_no: string;
  name: string;
  kind: 'lieferant' | 'nachunternehmer';
  street: string | null;
  postal_code: string | null;
  city: string | null;
  email: string | null;
  phone: string | null;
  contact_name: string | null;
  vat_id: string | null;
  iban: string | null;
  bic: string | null;
  payment_terms_days: number;
  exemption_valid_until: string | null;
  clearance_valid_until: string | null;
  notes: string | null;
  active: boolean;
  version: number;
  legal_form?: string | null;
  /** Steuernummer (Pflichtangabe auf Gutschriften) */
  tax_no?: string | null;
  /** Gutschriftverfahren vereinbart ab (leer = Nachunternehmer stellt Rechnungen) */
  self_billing_since?: string | null;
  self_billing_vat?: '13b' | '19' | 'klein' | null;
}

export const supplierInput = z.object({
  supplier_no: z.string().trim().min(1, 'Lieferantennummer fehlt'),
  name: z.string().trim().min(1, 'Name fehlt'),
  kind: z.enum(['lieferant', 'nachunternehmer']),
  legal_form: z.preprocess(
    emptyToNull,
    z
      .enum([
        'einzelunternehmen',
        'kleingewerbe',
        'freiberufler',
        'gbr',
        'ek',
        'ohg',
        'kg',
        'gmbh_co_kg',
        'gmbh',
        'ug',
        'ag',
        'kgaa',
        'eg',
        'sonstige',
      ])
      .nullable()
      .default(null),
  ),
  street: optText,
  postal_code: z.preprocess(
    emptyToNull,
    z
      .string()
      .trim()
      .regex(/^[A-Z0-9][A-Z0-9 -]{2,9}$/i, 'PLZ ungültig (in Deutschland 5 Ziffern)')
      .nullable()
      .default(null),
  ),
  city: optText,
  email: z.preprocess(emptyToNull, z.email('E-Mail ungültig').nullable().default(null)),
  phone: optText,
  contact_name: optText,
  vat_id: z.preprocess(
    (v) => (typeof v === 'string' ? v.replace(/\s/g, '').toUpperCase() || null : v),
    z
      .string()
      .regex(/^[A-Z]{2}[A-Z0-9+*]{2,13}$/, 'USt-IdNr. ungültig (z. B. DE123456789)')
      .nullable()
      .default(null),
  ),
  tax_no: optText,
  iban: z.preprocess(
    (v) => (typeof v === 'string' ? v.replace(/\s/g, '').toUpperCase() || null : v),
    z
      .string()
      .regex(/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/, 'IBAN ungültig')
      .nullable()
      .default(null),
  ),
  bic: optText,
  payment_terms_days: z.coerce.number().int().min(0).max(365),
  exemption_valid_until: optDate,
  clearance_valid_until: optDate,
  notes: optText,
  active: bool,
});

export async function listSuppliers(sql: Sql) {
  return sql<(Supplier & { exemption_days: number | null; clearance_days: number | null })[]>`
    select s.*, (s.exemption_valid_until - (now() at time zone 'Europe/Berlin')::date)::int as exemption_days,
           (s.clearance_valid_until - (now() at time zone 'Europe/Berlin')::date)::int as clearance_days
      from app.suppliers s order by s.active desc, s.name`;
}

export async function getSupplier(sql: Sql, id: string) {
  const [s] = await sql<Supplier[]>`select * from app.suppliers where id = ${id}`;
  return s;
}

export async function saveSupplier(
  sql: Sql,
  id: string,
  body: unknown,
  expectedVersion: number | null,
  actor: string,
) {
  const parsed = parse(supplierInput, body) as Record<string, unknown>;
  // Felder, die nicht mehr im Formular stehen (Nachweis-Fristen, Ansprechpartner → eigene Reiter), nicht überschreiben
  const b = (body ?? {}) as Record<string, unknown>;
  const keep = new Set(
    ['exemption_valid_until', 'clearance_valid_until', 'contact_name', 'tax_no'].filter((k) => !(k in b)),
  );
  const data = Object.fromEntries(Object.entries(parsed).filter(([k]) => !keep.has(k)));
  await upsert(sql, 'suppliers', id, data as never, expectedVersion, 'Der Lieferant', actor);
}

export const suggestSupplierNo = (sql: Sql) => nextNo(sql, 'suppliers', 'supplier_no', 70001);

/** Nachunternehmer, deren Nachweise in ≤ 30 Tagen ablaufen oder fehlen. */
export async function supplierWarnings(sql: Sql) {
  return sql<
    { id: string; name: string; exemption_valid_until: string | null; clearance_valid_until: string | null }[]
  >`
    select id, name, exemption_valid_until, clearance_valid_until from app.suppliers
     where active and kind = 'nachunternehmer'
       and (exemption_valid_until is null or exemption_valid_until < (now() at time zone 'Europe/Berlin')::date + 30
            or clearance_valid_until is null or clearance_valid_until < (now() at time zone 'Europe/Berlin')::date + 30)
     order by least(coalesce(exemption_valid_until, '1900-01-01'), coalesce(clearance_valid_until, '1900-01-01'))`;
}

// ---------------------------------------------------------------------------
// Artikel & Bestand
// ---------------------------------------------------------------------------

export interface Article {
  id: string;
  article_no: string;
  name: string;
  unit: string;
  stock_milli: bigint;
  min_stock_milli: bigint;
  supplier_id: string | null;
  purchase_price_cents: bigint | null;
  sales_price_cents: bigint | null;
  description: string | null;
  active: boolean;
  version: number;
}

export async function listArticles(sql: Sql, opts: { reorder?: boolean } = {}) {
  return sql<(Article & { supplier_name: string | null })[]>`
    select a.*, s.name as supplier_name from app.articles a left join app.suppliers s on s.id = a.supplier_id
     where ${opts.reorder ? sql`a.active and a.stock_milli <= a.min_stock_milli` : sql`true`}
     order by a.active desc, a.name`;
}

export async function getArticle(sql: Sql, id: string) {
  const [a] = await sql<Article[]>`select * from app.articles where id = ${id}`;
  return a;
}

export async function saveArticle(
  sql: Sql,
  id: string,
  body: Record<string, unknown>,
  expectedVersion: number | null,
  actor: string,
) {
  const s = (k: string) => (typeof body[k] === 'string' ? (body[k] as string).trim() : '');
  if (!s('article_no') || !s('name')) throw new BusinessError('Artikelnummer und Bezeichnung angeben');
  let min: bigint;
  let price: bigint | null = null;
  let sales: bigint | null = null;
  try {
    min = parseQuantity(s('min_stock') || '0');
    if (s('purchase_price')) price = parseEuro(s('purchase_price'));
    if (s('sales_price')) sales = parseEuro(s('sales_price'));
  } catch {
    throw new BusinessError('Mindestbestand, Einkaufs- oder Verkaufspreis ungültig');
  }
  await upsert(
    sql,
    'articles',
    id,
    {
      article_no: s('article_no'),
      name: s('name'),
      unit: s('unit') || 'Stk.',
      min_stock_milli: min,
      supplier_id: s('supplier_id') || null,
      purchase_price_cents: price,
      ...(body.sales_price !== undefined ? { sales_price_cents: sales } : {}),
      ...(body.description !== undefined ? { description: s('description') || null } : {}),
      active: body.active === 'on' || body.active === 'true',
    },
    expectedVersion,
    'Der Artikel',
    actor,
  );
}

export const suggestArticleNo = (sql: Sql) => nextNo(sql, 'articles', 'article_no', 1001);

/** Zu-/Abgang buchen. Feste ID → doppeltes Absenden bucht nur einmal. Bestand darf nicht negativ werden. */
export async function bookStock(
  sql: Sql,
  id: string,
  articleId: string,
  deltaMilli: bigint,
  reason: string,
  siteId: string | null,
  actor: string,
) {
  if (deltaMilli === 0n) throw new BusinessError('Menge darf nicht 0 sein');
  if (!reason.trim())
    throw new BusinessError('Bitte einen Grund angeben (z. B. Lieferung, Ausgabe an Objekt)');
  await sql.begin(async (tx) => {
    const [done] = await tx`select 1 from app.stock_movements where id = ${id}`;
    if (done) return;
    const [a] = await tx<
      { stock_milli: bigint; purchase_price_cents: bigint | null }[]
    >`select stock_milli, purchase_price_cents from app.articles where id = ${articleId} for update`;
    if (!a) throw new BusinessError('Artikel nicht gefunden');
    if (a.stock_milli + deltaMilli < 0n)
      throw new BusinessError('Bestand würde negativ – bitte Menge prüfen');
    // EK zum Buchungstag festhalten (Nachkalkulation rechnet damit, nicht mit späteren Preisänderungen)
    await tx`insert into app.stock_movements (id, article_id, delta_milli, reason, site_id, created_by, unit_cost_cents)
             values (${id}, ${articleId}, ${deltaMilli}, ${reason.trim()}, ${siteId}, ${actor}, ${a.purchase_price_cents})`;
    await tx`update app.articles set stock_milli = stock_milli + ${deltaMilli}, updated_at = now() where id = ${articleId}`;
  });
}

export async function listMovements(sql: Sql, articleId: string) {
  return sql<
    {
      id: string;
      delta_milli: bigint;
      reason: string;
      site_name: string | null;
      created_by: string;
      created_at: Date;
    }[]
  >`
    select m.*, s.name as site_name from app.stock_movements m left join app.sites s on s.id = m.site_id
     where m.article_id = ${articleId} order by m.created_at desc limit 100`;
}

// ---------------------------------------------------------------------------
// Geräte
// ---------------------------------------------------------------------------

export interface Device {
  id: string;
  inventory_no: string;
  name: string;
  manufacturer: string | null;
  serial_no: string | null;
  site_id: string | null;
  purchase_date: string | null;
  next_inspection: string | null;
  notes: string | null;
  active: boolean;
  version: number;
  kind: string;
  status: string;
  qr_token: string;
}

/** Arten ohne Prüfung nach DGUV V3 (nicht elektrisch) – keine Prüftermine/-warnungen (Ahmed 09.11.) */
export const NO_INSPECTION_KINDS: readonly string[] = ['reinigungswagen'];
export const needsInspection = (kind: string) => !NO_INSPECTION_KINDS.includes(kind);

export const deviceInput = z.object({
  inventory_no: z.string().trim().min(1, 'Inventarnummer fehlt'),
  name: z.string().trim().min(1, 'Bezeichnung fehlt'),
  manufacturer: optText,
  serial_no: optText,
  site_id: z.preprocess(emptyToNull, z.guid().nullable().default(null)),
  purchase_date: optDate,
  next_inspection: optDate,
  notes: optText,
  active: bool,
  kind: z
    .enum([
      'scheuersaugmaschine',
      'staubsauger',
      'nasssauger',
      'wischwagen',
      'reinigungswagen',
      'einscheibenmaschine',
      'hochdruckreiniger',
      'leiter',
      'sonstiges',
    ])
    .default('sonstiges'),
  status: z.enum(['ok', 'defekt', 'reparatur']).default('ok'),
});

export type DeviceListRow = Device & {
  site_name: string | null;
  site_no: string | null;
  days: number | null;
  /** letzter Scan aus der App (Zeitpunkt, wer, Standort) */
  seen_at: Date | null;
  seen_by: string | null;
  seen_lat: string | null;
  seen_lng: string | null;
  seen_days: number | null;
  /** Objektleitung des Standort-Objekts */
  manager_user_id: string | null;
  manager_name: string | null;
  /** Etikett zuletzt gedruckt (null = noch nie) */
  label_printed_at: Date | null;
};

export async function listDevices(sql: Sql) {
  return sql<DeviceListRow[]>`
    select d.*, s.name as site_name, s.site_no, s.manager_user_id,
           (select p.display_name from app.profiles p where p.user_id = s.manager_user_id) as manager_name,
           case when d.kind = 'reinigungswagen' then null else d.next_inspection end as next_inspection,
           case when d.kind = 'reinigungswagen' then null
                else (d.next_inspection - (now() at time zone 'Europe/Berlin')::date)::int end as days,
           e.created_at as seen_at, e.by_name as seen_by, e.lat::text as seen_lat, e.lng::text as seen_lng,
           ((now() at time zone 'Europe/Berlin')::date - (e.created_at at time zone 'Europe/Berlin')::date)::int as seen_days
      from app.devices d left join app.sites s on s.id = d.site_id
      left join lateral (
        select x.created_at, x.by_name, x.lat, x.lng from app.device_events x
         where x.device_id = d.id and x.action in ('hier', 'mitgenommen', 'lager', 'defekt')
         order by x.created_at desc limit 1) e on true
     order by d.active desc, s.site_no nulls last, d.name`;
}

/** Etiketten als gedruckt vermerken (nur Vermerk, ändert sonst nichts am Gerät) */
export async function markLabelsPrinted(sql: Sql, ids: string[], actor: string) {
  const list = ids.filter((x) => /^[0-9a-f-]{36}$/i.test(x)).slice(0, 1000);
  if (!list.length) return 0;
  const rows = await sql`
    update app.devices set label_printed_at = now(), label_printed_by = ${actor}
     where id = any(${sql.array(list)}::uuid[]) returning id`;
  await sql`insert into app.audit_log (actor, action, entity, entity_id, details)
            values (${actor}, 'label_printed', 'devices', null, ${sql.json({ ids: list })})`;
  return rows.length;
}

export async function getDevice(sql: Sql, id: string) {
  const [d] = await sql<Device[]>`select * from app.devices where id = ${id}`;
  return d;
}

export async function saveDevice(
  sql: Sql,
  id: string,
  body: unknown,
  expectedVersion: number | null,
  actor: string,
) {
  const v = parse(deviceInput, body);
  // Reinigungswagen haben keine DGUV-Prüfung (Ahmed 09.11.) – Datum nie speichern
  if (NO_INSPECTION_KINDS.includes(v.kind)) v.next_inspection = null;
  await upsert(sql, 'devices', id, v, expectedVersion, 'Das Gerät', actor);
}

export const suggestInventoryNo = (sql: Sql) => nextNo(sql, 'devices', 'inventory_no', 5001);

// ---------------------------------------------------------------------------
// Schlüsselbuch
// ---------------------------------------------------------------------------

export interface KeyRow {
  id: string;
  key_no: string;
  site_id: string;
  description: string;
  quantity: number;
  holder_employee_id: string | null;
  holder_supplier_id: string | null;
  issued_at: string | null;
  notes: string | null;
  /** Platz im Schlüsselkasten im Büro (Haken-/Fach-Nr.) */
  box_slot: string | null;
  /** Nummer, die auf dem Schlüssel steht (Prägung/Schließanlage) */
  key_mark: string | null;
  /** Name des Bundes, wenn mehrere Schlüssel zusammen erfasst wurden */
  bundle: string | null;
  version: number;
  /** Als verloren gemeldet (nicht ausgebbar, bis „gefunden“ gebucht ist) */
  lost_at: string | null;
  lost_note: string | null;
  lost_by: string | null;
}

export const keyInput = z.object({
  key_no: z.string().trim().max(60).optional().default(''),
  site_id: z.guid('Bitte ein Objekt wählen'),
  description: z.string().trim().min(1, 'Beschreibung fehlt (z. B. Haupteingang, Generalschlüssel)'),
  quantity: z.coerce.number().int().min(1),
  notes: optText,
  box_slot: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
    z.string().trim().max(40, 'Schlüsselkasten-Nr. zu lang').nullable().default(null),
  ),
  key_mark: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
    z.string().trim().max(60, 'Nummer auf dem Schlüssel zu lang').nullable().default(null),
  ),
  bundle: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
    z.string().trim().max(80, 'Name des Bundes zu lang').nullable().default(null),
  ),
});

export async function listKeys(sql: Sql) {
  return sql<(KeyRow & { site_name: string; site_no: string; holder_name: string | null })[]>`
    select k.*, s.name as site_name, s.site_no,
           case when e.id is not null then e.last_name || ', ' || e.first_name
                when sp.id is not null then sp.name || ' (NU)' end as holder_name
      from app.keys k join app.sites s on s.id = k.site_id left join app.employees e on e.id = k.holder_employee_id
      left join app.suppliers sp on sp.id = k.holder_supplier_id
     where k.deleted_at is null
     order by s.site_no, k.key_no`;
}

/** Nächste freie Schlüsselnummer S-<Objektnr.>-NN (gelöschte Nummern werden nicht wieder vergeben). */
export async function nextKeyNo(sql: Sql | Tx, siteId: string): Promise<string> {
  const [s] = await sql<{ site_no: string }[]>`select site_no from app.sites where id = ${siteId}`;
  if (!s) throw new BusinessError('Objekt nicht gefunden');
  const prefix = `S-${s.site_no}-`;
  const rows = await sql<{ key_no: string }[]>`
    select key_no from app.keys where key_no like ${prefix.replace(/[%_\\]/g, '\\$&') + '%'}`;
  let max = 0;
  for (const r of rows) {
    const n = Number(r.key_no.slice(prefix.length));
    if (Number.isInteger(n) && n > max) max = n;
  }
  return `${prefix}${String(max + 1).padStart(2, '0')}`;
}

/** Nächste Nummer je Objekt (für die Vorbelegung im Formular). */
export async function nextKeyNos(sql: Sql): Promise<Record<string, string>> {
  const rows = await sql<{ id: string; site_no: string; max: number | null }[]>`
    select s.id, s.site_no,
           max(case when substring(k.key_no from length('S-' || s.site_no || '-') + 1) ~ '^[0-9]+$'
                    then substring(k.key_no from length('S-' || s.site_no || '-') + 1)::int end) as max
      from app.sites s left join app.keys k on k.key_no like 'S-' || s.site_no || '-%'
     group by s.id, s.site_no`;
  return Object.fromEntries(
    rows.map((r) => [r.id, `S-${r.site_no}-${String((r.max ?? 0) + 1).padStart(2, '0')}`]),
  );
}

/**
 * Schlüssel löschen: ausgegebene erst zurückbuchen. Ohne Protokoll ganz weg, sonst nur ausgeblendet (Nachweis bleibt).
 */
export async function deleteKey(sql: Sql, id: string, actor: string) {
  await sql.begin(async (tx) => {
    const [k] = await tx<
      (KeyRow & { deleted_at: Date | null })[]
    >`select * from app.keys where id = ${id} for update`;
    if (!k || k.deleted_at) throw new BusinessError('Schlüssel nicht gefunden');
    // Ausgegebene (z. B. Test-Schlüssel) werden vor dem Löschen automatisch zurückgebucht
    if (k.holder_employee_id || k.holder_supplier_id)
      await keyActionTx(tx, id, 'rueckgabe', null, todayBerlin(), 'Rückgabe beim Löschen', actor);
    const [{ n }] =
      (await tx`select count(*)::int as n from app.key_log where key_id = ${id}`) as unknown as [
        { n: number },
      ];
    const used = (
      await tx`select 1 from app.handovers where items @> ${tx.json([{ key_id: id }] as never)} limit 1`
    ).length;
    if (n || used) await tx`update app.keys set deleted_at = now(), deleted_by = ${actor} where id = ${id}`;
    else await tx`delete from app.keys where id = ${id}`;
    await tx`insert into app.audit_log (actor, action, entity, entity_id, details)
             values (${actor}, 'delete', 'keys', ${id}, ${tx.json({ stand: k as never, nur_ausgeblendet: !!(n || used) })})`;
  });
}

/** Kasten-Nr. vergleichbar machen: Zahlen ohne führende Nullen, sonst klein und ohne Leerzeichen. */
export const slotKey = (v: string) => {
  const t = v.trim().replace(/\s+/g, '').toLowerCase();
  return /^\d+$/.test(t) ? String(Number(t)) : t;
};

/** Belegte Plätze im Schlüsselkasten (nicht gelöschte Schlüssel): Kasten-Nr. → interne Schlüsselnummer. */
export async function usedBoxSlots(sql: Sql | Tx, excludeId?: string): Promise<Record<string, string>> {
  const rows = await sql<{ box_slot: string; key_no: string }[]>`
    select box_slot, key_no from app.keys
     where deleted_at is null and box_slot is not null and btrim(box_slot) <> ''
       and id <> ${excludeId ?? '00000000-0000-0000-0000-000000000000'}`;
  const out: Record<string, string> = {};
  for (const r of rows) out[slotKey(r.box_slot)] ??= r.key_no;
  return out;
}

/** Nächste freie Kasten-Nr. (kleinste freie Zahl ab 1). */
export function nextFreeSlot(used: Record<string, string> | Set<string>): string {
  const has = (k: string) => (used instanceof Set ? used.has(k) : k in used);
  let n = 1;
  while (has(String(n))) n++;
  return String(n);
}

async function assertSlotFree(sql: Sql | Tx, slot: string | null, excludeId?: string) {
  if (!slot) return;
  const used = await usedBoxSlots(sql, excludeId);
  const hit = used[slotKey(slot)];
  if (hit)
    throw new BusinessError(
      `Kasten-Nr. ${slot} ist schon belegt (${hit}) – nächste freie Nr.: ${nextFreeSlot(used)}`,
    );
}

export async function getKey(sql: Sql, id: string) {
  const [k] = await sql<KeyRow[]>`select * from app.keys where id = ${id}`;
  return k;
}

export async function saveKey(
  sql: Sql,
  id: string,
  body: unknown,
  expectedVersion: number | null,
  actor: string,
) {
  const data = parse(keyInput, body);
  const [cur] = await sql<
    {
      key_no: string;
      site_id: string;
      box_slot: string | null;
      key_mark: string | null;
      bundle: string | null;
    }[]
  >`select key_no, site_id, box_slot, key_mark, bundle from app.keys where id = ${id}`;
  // Interne Schlüsselnummer vergibt immer die App (nicht bearbeitbar): bleibt am selben Objekt, sonst neu
  data.key_no = cur && cur.site_id === data.site_id ? cur.key_no : await nextKeyNo(sql, data.site_id);
  // Formulare ohne das Feld (z. B. ältere) lassen den Kasten-Platz unverändert
  const hasSlot = !!body && typeof body === 'object' && 'box_slot' in (body as object);
  if (!hasSlot && cur) data.box_slot = cur.box_slot;
  const newSlot = (data.box_slot as string | null | undefined)?.trim() || null;
  if (newSlot && (!cur?.box_slot || slotKey(cur.box_slot) !== slotKey(newSlot)))
    await assertSlotFree(sql, newSlot, id);
  const has = (f: string) => !!body && typeof body === 'object' && f in (body as object);
  if (!has('key_mark') && cur) data.key_mark = cur.key_mark;
  if (!has('bundle') && cur) data.bundle = cur.bundle;
  await upsert(sql, 'keys', id, data, expectedVersion, 'Der Schlüssel', actor);
}

export interface KeyBundleRow {
  key_mark: string | null;
  description: string;
  quantity: number;
  box_slot: string | null;
}

/**
 * Mehrere Schlüssel auf einmal anlegen (z. B. ein Bund für ein Objekt). Jeder bekommt die nächste interne
 * Nummer S-<Objektnr.>-NN, die Nummer auf dem Schlüssel wird mitgespeichert. Feste IDs je Formular + Zeile →
 * doppelt absenden legt nichts doppelt an. Optional gleich an eine Person ausgeben.
 */
export async function createKeyBundle(
  sql: Sql,
  formId: string,
  siteId: string,
  bundle: string | null,
  rows: KeyBundleRow[],
  issueTo: string | null,
  issueAt: string,
  actor: string,
  mode: 'einzeln' | 'bund' = 'einzeln',
): Promise<{ created: number; keyNos: string[] }> {
  const clean = rows
    .map((r) => ({
      key_mark: r.key_mark?.trim() || null,
      description: r.description.trim(),
      quantity: Number.isInteger(r.quantity) && r.quantity > 0 ? r.quantity : 1,
      box_slot: r.box_slot?.trim() || null,
    }))
    .filter((r) => r.key_mark || r.description);
  if (!clean.length) throw new BusinessError('Bitte mindestens einen Schlüssel eintragen');
  if (clean.length > 200) throw new BusinessError('Höchstens 200 Schlüssel auf einmal');
  const name = bundle?.trim() || null;
  for (const [i, r] of clean.entries()) {
    if (!r.description)
      r.description = name
        ? `${name}${r.key_mark ? '' : ` (${i + 1})`}`
        : r.key_mark
          ? `Schlüssel ${r.key_mark}`
          : 'Schlüssel';
    if ((r.key_mark ?? '').length > 60) throw new BusinessError(`Zeile ${i + 1}: Nummer zu lang`);
    if ((r.box_slot ?? '').length > 40) throw new BusinessError(`Zeile ${i + 1}: Kasten-Nr. zu lang`);
  }
  if (mode === 'einzeln') {
    const ds = clean
      .map((r) => r.box_slot)
      .filter((v, i, a): v is string => !!v && a.findIndex((x) => x && slotKey(x) === slotKey(v)) !== i);
    if (ds.length) throw new BusinessError(`Kasten-Nr. doppelt eingetragen: ${[...new Set(ds)].join(', ')}`);
  }
  const dup = clean.map((r) => r.key_mark).filter((m, i, a) => m && a.indexOf(m) !== i);
  if (dup.length) throw new BusinessError(`Nummer doppelt eingetragen: ${[...new Set(dup)].join(', ')}`);
  const uuidFrom = (t: string) => {
    const h = createHash('md5').update(t).digest('hex');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
  };
  const keyNos: string[] = [];
  let created = 0;
  if (mode === 'bund') {
    // Schlüsselbund: alle Schlüssel zusammen unter EINER internen Nummer
    const id = uuidFrom(`keybund:${formId}:bund`);
    const marks = clean.map((r) => r.key_mark).filter((m): m is string => !!m);
    const mark = marks.join(', ').slice(0, 500) || null;
    const qty = clean.reduce((a, r) => a + r.quantity, 0);
    let slot = clean.find((r) => r.box_slot)?.box_slot ?? null;
    const desc = name ?? 'Schlüsselbund';
    const notes = clean
      .map(
        (r) =>
          `${r.key_mark ? `${r.key_mark} – ` : ''}${r.description}${r.quantity > 1 ? ` (${r.quantity}×)` : ''}`,
      )
      .join('\n');
    await sql.begin(async (tx) => {
      await tx`select id from app.sites where id = ${siteId} for update`;
      const [ex] = await tx<{ key_no: string }[]>`select key_no from app.keys where id = ${id}`;
      if (ex) {
        keyNos.push(ex.key_no);
        return;
      }
      await tx`select pg_advisory_xact_lock(hashtext('app.keys.box_slot'))`;
      if (slot) await assertSlotFree(tx, slot);
      else slot = nextFreeSlot(await usedBoxSlots(tx));
      const keyNo = await nextKeyNo(tx, siteId);
      await tx`insert into app.keys (id, key_no, site_id, description, quantity, box_slot, key_mark, bundle, notes)
               values (${id}, ${keyNo}, ${siteId}, ${desc}, ${qty}, ${slot}, ${mark}, ${name ?? desc}, ${notes})`;
      if (issueTo) await keyActionTx(tx, id, 'ausgabe', issueTo, issueAt, `Bund ${desc}`, actor);
      keyNos.push(keyNo);
      created = 1;
      await tx`insert into app.audit_log (actor, action, entity, entity_id, details)
               values (${actor}, 'create', 'keys', ${siteId}, ${tx.json({ bund: desc, schluessel: keyNos, anzahl: qty, nummern: marks, ausgabe_an: issueTo })})`;
    });
    return { created, keyNos };
  }
  await sql.begin(async (tx) => {
    await tx`select id from app.sites where id = ${siteId} for update`;
    await tx`select pg_advisory_xact_lock(hashtext('app.keys.box_slot'))`;
    const used = await usedBoxSlots(tx);
    for (const [i, r] of clean.entries()) {
      const id = uuidFrom(`keybund:${formId}:${i}`);
      const [ex] = await tx<{ key_no: string }[]>`select key_no from app.keys where id = ${id}`;
      if (ex) {
        keyNos.push(ex.key_no);
        continue;
      }
      if (r.box_slot) {
        const hit = used[slotKey(r.box_slot)];
        if (hit)
          throw new BusinessError(
            `Zeile ${i + 1}: Kasten-Nr. ${r.box_slot} ist schon belegt (${hit}) – nächste freie Nr.: ${nextFreeSlot(used)}`,
          );
      } else r.box_slot = nextFreeSlot(used);
      const keyNo = await nextKeyNo(tx, siteId);
      used[slotKey(r.box_slot)] = keyNo;
      await tx`insert into app.keys (id, key_no, site_id, description, quantity, box_slot, key_mark, bundle)
               values (${id}, ${keyNo}, ${siteId}, ${r.description}, ${r.quantity}, ${r.box_slot}, ${r.key_mark}, ${name})`;
      if (issueTo)
        await keyActionTx(tx, id, 'ausgabe', issueTo, issueAt, name ? `Bund ${name}` : null, actor);
      keyNos.push(keyNo);
      created++;
    }
    if (created)
      await tx`insert into app.audit_log (actor, action, entity, entity_id, details)
               values (${actor}, 'create', 'keys', ${siteId}, ${tx.json({ bund: name, schluessel: keyNos, ausgabe_an: issueTo })})`;
  });
  return { created, keyNos };
}

export type KeyAction = 'ausgabe' | 'rueckgabe' | 'verlust' | 'gefunden';
export const KEY_ACTION_LABEL: Record<string, string> = {
  ausgabe: 'Ausgabe an',
  rueckgabe: 'Rückgabe von',
  verlust: 'Verlust',
  gefunden: 'Wiedergefunden',
};

/** Ausgabe / Rückgabe / Verlust / Wiedergefunden – immer mit Protokolleintrag (unveränderbar). */
export async function keyAction(
  sql: Sql,
  keyId: string,
  action: KeyAction,
  employeeId: string | null,
  at: string,
  note: string | null,
  actor: string,
  supplierId: string | null = null,
) {
  await sql.begin((tx) => keyActionTx(tx, keyId, action, employeeId, at, note, actor, supplierId));
}

/** Wie keyAction, innerhalb einer laufenden Transaktion (z. B. Übergabe mit Unterschrift). */
export async function keyActionTx(
  tx: Tx,
  keyId: string,
  action: KeyAction,
  employeeId: string | null,
  at: string,
  note: string | null,
  actor: string,
  supplierId: string | null = null,
) {
  const [k] = await tx<KeyRow[]>`select * from app.keys where id = ${keyId} for update`;
  if (!k || (k as { deleted_at?: Date | null }).deleted_at)
    throw new BusinessError('Schlüssel nicht gefunden');
  if (action === 'ausgabe') {
    if (!employeeId && !supplierId) throw new BusinessError('Bitte Mitarbeiter wählen');
    if (k.lost_at)
      throw new BusinessError(
        `Schlüssel ${k.key_no} ist als verloren gemeldet – erst „Wiedergefunden“ buchen`,
      );
    if (k.holder_employee_id || k.holder_supplier_id)
      throw new BusinessError(`Schlüssel ${k.key_no} ist bereits ausgegeben – zuerst Rückgabe buchen`);
    await tx`update app.keys set holder_employee_id = ${employeeId}, holder_supplier_id = ${employeeId ? null : supplierId},
                    issued_at = ${at} where id = ${keyId}`;
  } else if (action === 'gefunden') {
    if (!k.lost_at) throw new BusinessError(`Schlüssel ${k.key_no} ist nicht als verloren gemeldet`);
    employeeId = null;
    supplierId = null;
    await tx`update app.keys set lost_at = null, lost_note = null, lost_by = null where id = ${keyId}`;
  } else if (action === 'verlust' && !k.holder_employee_id && !k.holder_supplier_id) {
    // Verlust im Büro/Tresor (kein Inhaber)
    if (k.lost_at) throw new BusinessError(`Schlüssel ${k.key_no} ist bereits als verloren gemeldet`);
    employeeId = null;
    supplierId = null;
    await tx`update app.keys set lost_at = ${at}, lost_note = ${note}, lost_by = ${actor} where id = ${keyId}`;
  } else {
    if (!k.holder_employee_id && !k.holder_supplier_id)
      throw new BusinessError(`Schlüssel ${k.key_no} ist nicht ausgegeben`);
    employeeId = k.holder_employee_id;
    supplierId = k.holder_supplier_id;
    await tx`update app.keys set holder_employee_id = null, holder_supplier_id = null, issued_at = null where id = ${keyId}`;
    if (action === 'verlust')
      await tx`update app.keys set lost_at = ${at}, lost_note = ${note}, lost_by = ${actor} where id = ${keyId}`;
  }
  await tx`insert into app.key_log (key_id, action, employee_id, supplier_id, at, note, created_by)
           values (${keyId}, ${action}, ${employeeId}, ${employeeId ? null : supplierId}, ${at}, ${note}, ${actor})`;
}

/**
 * Mehrere Schlüssel auf einmal einer anderen Person übergeben (z. B. Objektleitung ausgeschieden):
 * je Schlüssel Rückgabe vom bisherigen Inhaber (falls ausgegeben) und Ausgabe an die neue Person –
 * beides im Protokoll. Verlorene Schlüssel werden übersprungen. Alles in einer Transaktion.
 */
export async function transferKeys(
  sql: Sql,
  keyIds: string[],
  employeeId: string | null,
  supplierId: string | null,
  at: string,
  actor: string,
): Promise<{ moved: number; skipped: string[] }> {
  if (!employeeId && !supplierId) throw new BusinessError('Bitte wählen, wer die Schlüssel bekommt');
  if (!keyIds.length) throw new BusinessError('Bitte mindestens einen Schlüssel markieren');
  const [to] = employeeId
    ? await sql<
        { name: string }[]
      >`select first_name || ' ' || last_name as name from app.employees where id = ${employeeId}`
    : await sql<{ name: string }[]>`select name from app.suppliers where id = ${supplierId}`;
  if (!to) throw new BusinessError('Empfänger nicht gefunden');
  const skipped: string[] = [];
  let moved = 0;
  await sql.begin(async (tx) => {
    for (const id of [...new Set(keyIds)]) {
      const [k] = await tx<
        (KeyRow & { deleted_at: Date | null; from_name: string | null })[]
      >`select k.*, coalesce(e.first_name || ' ' || e.last_name, sp.name) as from_name
          from app.keys k left join app.employees e on e.id = k.holder_employee_id
          left join app.suppliers sp on sp.id = k.holder_supplier_id
         where k.id = ${id}`;
      if (!k || k.deleted_at) continue;
      if (k.lost_at) {
        skipped.push(`${k.key_no} (verloren)`);
        continue;
      }
      if (
        (employeeId && k.holder_employee_id === employeeId) ||
        (supplierId && k.holder_supplier_id === supplierId)
      ) {
        skipped.push(`${k.key_no} (hat ${to.name} schon)`);
        continue;
      }
      if (k.holder_employee_id || k.holder_supplier_id)
        await keyActionTx(tx, id, 'rueckgabe', null, at, `Übergabe an ${to.name}`, actor);
      await keyActionTx(
        tx,
        id,
        'ausgabe',
        employeeId,
        at,
        k.from_name ? `übernommen von ${k.from_name}` : null,
        actor,
        supplierId,
      );
      moved++;
    }
  });
  return { moved, skipped };
}

/** Platz im Schlüsselkasten setzen (z. B. bei der Rückgabe), mit Protokoll. */
export async function setKeyBoxSlot(sql: Sql, keyId: string, slot: string | null, actor: string) {
  const v = slot?.trim() ? slot.trim().slice(0, 40) : null;
  const [k] = await sql<{ box_slot: string | null }[]>`select box_slot from app.keys where id = ${keyId}`;
  if (!k || k.box_slot === v) return;
  if (v && (!k.box_slot || slotKey(k.box_slot) !== slotKey(v))) await assertSlotFree(sql, v, keyId);
  await sql`update app.keys set box_slot = ${v} where id = ${keyId}`;
  await sql`insert into app.audit_log (actor, action, entity, entity_id, details)
            values (${actor}, 'update', 'keys', ${keyId}, ${sql.json({ box_slot_alt: k.box_slot, box_slot: v })})`;
}

export async function keyLog(sql: Sql, keyId: string) {
  return sql<
    {
      action: string;
      at: string;
      note: string | null;
      employee_name: string | null;
      created_by: string;
      created_at: Date;
    }[]
  >`
    select l.action, l.at, l.note, l.created_by, l.created_at,
           case when e.id is not null then e.last_name || ', ' || e.first_name
                when sp.id is not null then sp.name || ' (Nachunternehmer)' end as employee_name
      from app.key_log l left join app.employees e on e.id = l.employee_id
      left join app.suppliers sp on sp.id = l.supplier_id
     where l.key_id = ${keyId} order by l.created_at desc`;
}
