import type { Sql } from '../db/client.js';
import { ZodError } from 'zod';
import { uuidOf } from './fortytools-export-import.js';
import {
  listCustomers,
  listObjects,
  listSitesForGlass,
  suggestSite,
  type GlassCustomer,
  type GlassObject,
  type SiteRow,
} from './glass.js';
import {
  customerInput,
  saveCustomer,
  saveSite,
  siteInput,
  suggestCustomerNo,
  suggestSiteNo,
} from './masterdata.js';

/*
 * Glasreinigung ↔ Stammdaten (Audit 25.12.2026): Die Glas-Kunden und -Objekte aus der alten App werden mit den normalen
 * Kunden/Objekten verbunden oder dort angelegt. Es wird nichts gelöscht und nichts umgehängt: Termine, Bestätigungen,
 * Teilbereiche, Turnus und Wunschmonate hängen am Glas-Objekt und bleiben genau so.
 */

export interface CustomerOpt {
  id: string;
  customer_no: string;
  name: string;
}

const errorText = (e: unknown) =>
  e instanceof ZodError
    ? e.issues.map((i) => i.message).join(', ')
    : e instanceof Error
      ? e.message
      : String(e);

const nameKey = (v: string) =>
  v
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/\b(gmbh|co|kg|ag|mbh|e\.?v\.?|gbr|se|ohg|ug)\b/g, '')
    .replace(/[^a-z0-9äöü]/g, '');

/** Kunde mit gleichem Namen (ohne Rechtsform); sonst genau einer, dessen Name den anderen enthält. */
export function suggestCustomer(name: string, customers: CustomerOpt[]): CustomerOpt | null {
  const key = nameKey(name);
  if (key.length < 3) return null;
  const same = customers.filter((c) => nameKey(c.name) === key);
  if (same.length) return same[0]!;
  const part = customers.filter((c) => {
    const k = nameKey(c.name);
    return k.length >= 5 && key.length >= 5 && (k.includes(key) || key.includes(k));
  });
  return part.length === 1 ? part[0]! : null;
}

/** „Musterstr. 1, 81375 München“ → Teile; null = nicht eindeutig lesbar */
export function splitAddress(a: string | null | undefined) {
  const m = /^\s*(.+?)[,\n]\s*(?:D-)?(\d{5})\s+([^,\n]+)/.exec(a ?? '');
  return m ? { street: m[1]!.trim(), postal_code: m[2]!, city: m[3]!.trim() } : null;
}

export interface GlassMatch {
  customers: {
    k: GlassCustomer & { objects: number };
    suggestion: CustomerOpt | null;
    /** Adresse zum Anlegen (Kunde, sonst erstes Objekt) */
    address: ReturnType<typeof splitAddress>;
  }[];
  objects: {
    o: GlassObject;
    suggestion: SiteRow | null;
    /** Objekte des (verknüpften) Kunden zur Auswahl */
    options: SiteRow[];
    address: ReturnType<typeof splitAddress>;
  }[];
  allCustomers: CustomerOpt[];
}

export async function glassMatch(sql: Sql): Promise<GlassMatch> {
  const [gk, objs, sites, allCustomers] = await Promise.all([
    listCustomers(sql),
    listObjects(sql),
    listSitesForGlass(sql),
    sql<CustomerOpt[]>`
      select id, customer_no, name from app.customers where not coalesce(is_internal, false) order by active desc, name`,
  ]);
  const customers = gk
    .filter((k) => !k.customer_id && k.objects > 0)
    .map((k) => ({
      k,
      suggestion: suggestCustomer(k.name, allCustomers),
      address:
        splitAddress(k.address) ??
        objs
          .filter((o) => o.customer_id === k.id)
          .map((o) => splitAddress(o.address))
          .find(Boolean) ??
        null,
    }));
  const appCust = new Map(gk.map((k) => [k.id, k.customer_id]));
  const sugCust = new Map(customers.map((c) => [c.k.id, c.suggestion?.id ?? null]));
  const taken = new Set(objs.map((o) => o.site_id).filter(Boolean));
  const objects = objs
    .filter((o) => !o.site_id)
    .map((o) => {
      const cid = o.customer_id ? (appCust.get(o.customer_id) ?? sugCust.get(o.customer_id) ?? null) : null;
      return {
        o,
        suggestion: suggestSite(o, sites, cid),
        options: sites.filter((s) => s.active && cid && s.customer_id === cid && !taken.has(s.id)),
        address: splitAddress(o.address),
      };
    });
  return { customers, objects, allCustomers };
}

/**
 * Auswahl übernehmen: `neu` legt Kunde bzw. Objekt in den Stammdaten an (feste ID aus dem Glas-Datensatz → doppelt
 * absenden legt nichts doppelt an). Nur Datensätze ohne Verknüpfung werden angefasst.
 */
export async function applyGlassMatch(
  sql: Sql,
  p: { customers: Record<string, string>; objects: Record<string, string> },
  actor: string,
) {
  const res = { linkedCustomers: 0, newCustomers: 0, linkedSites: 0, newSites: 0, errors: [] as string[] };
  const m = await glassMatch(sql);
  for (const { k, address } of m.customers) {
    const choice = p.customers[k.id];
    if (!choice) continue;
    try {
      let cid = choice;
      if (choice === 'neu') {
        if (!address) throw new Error('Adresse unvollständig (Straße, PLZ Ort)');
        cid = uuidOf(`glass-kunde:${k.id}`);
        const [had] = await sql`select 1 from app.customers where id = ${cid}`;
        if (!had) {
          await saveCustomer(
            sql,
            cid,
            customerInput.parse({
              customer_no: await suggestCustomerNo(sql),
              name: k.name,
              ...address,
              status: 'kunde',
              invoice_emails: '',
              invoice_format: 'zugferd',
            }),
            actor,
          );
          res.newCustomers++;
        }
      } else res.linkedCustomers++;
      await sql`update app.glass_customers set customer_id = ${cid} where id = ${k.id} and customer_id is null`;
    } catch (e) {
      res.errors.push(`${k.name}: ${errorText(e)}`);
    }
  }
  const linked = new Map(
    (
      await sql<{ id: string; customer_id: string | null }[]>`select id, customer_id from app.glass_customers`
    ).map((r) => [r.id, r.customer_id]),
  );
  for (const { o, address } of m.objects) {
    const choice = p.objects[o.id];
    if (!choice) continue;
    try {
      let sid = choice;
      if (choice === 'neu') {
        const cid = o.customer_id ? linked.get(o.customer_id) : null;
        if (!cid) throw new Error('zuerst den Kunden verbinden');
        if (!address) throw new Error('Adresse unvollständig (Straße, PLZ Ort)');
        sid = uuidOf(`glass-objekt:${o.id}`);
        const [had] = await sql`select 1 from app.sites where id = ${sid}`;
        if (!had) {
          const no = await suggestSiteNo(sql, cid);
          if (!no) throw new Error('keine Objektnummer ableitbar – Objekt bitte von Hand anlegen');
          await saveSite(
            sql,
            sid,
            siteInput.parse({ customer_id: cid, site_no: no, name: o.name, ...address }),
            actor,
          );
          res.newSites++;
        }
      } else res.linkedSites++;
      await sql`update app.glass_objects set site_id = ${sid} where id = ${o.id} and site_id is null`;
    } catch (e) {
      res.errors.push(`${o.name}: ${errorText(e)}`);
    }
  }
  await sql`insert into app.audit_log (actor, action, entity, details)
            values (${actor}, 'glass_match', 'glass_objects', ${sql.json({ ...res, choices: p } as never)})`;
  return res;
}

/** Glas-Kunde zum Kunden eines Stammdaten-Objekts (vorhandener oder neu, für „Objekt aus den Stammdaten“). */
export async function glassCustomerForSite(sql: Sql, siteId: string): Promise<string> {
  const [c] = await sql<{ id: string; name: string; address: string }[]>`
    select c.id, c.name, concat_ws(', ', nullif(c.street, ''), nullif(concat_ws(' ', c.postal_code, c.city), '')) as address
      from app.sites s join app.customers c on c.id = s.customer_id where s.id = ${siteId}`;
  if (!c) throw new Error('Objekt nicht gefunden');
  const [k] = await sql<{ id: string }[]>`
    select id from app.glass_customers where customer_id = ${c.id} order by created_at limit 1`;
  if (k) return k.id;
  const id = uuidOf(`glass-kunde-app:${c.id}`);
  await sql`insert into app.glass_customers (id, name, address, customer_id)
            values (${id}, ${c.name}, ${c.address || null}, ${c.id}) on conflict (id) do nothing`;
  return id;
}
