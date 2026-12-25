import type { Sql } from '../db/client.js';

/*
 * Standort je Objekt automatisch aus der Adresse (Audit 25.12.2026): Ohne Standort prüft das Stempeln nichts. Der Server
 * sucht die Adresse bei OpenStreetMap (Nominatim, höchstens eine Anfrage je Sekunde) und trägt den Standort ein – nur
 * bei Treffer mit Hausnummer. Von Hand gesetzte (`hand`) bzw. bewusst entfernte (`aus`) Standorte bleiben unverändert;
 * ändert sich die Adresse, wird ein automatischer Standort neu gesucht.
 */

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/** aus der Adresse ermittelte Standorte sind ungenauer (Gebäudemitte) → mindestens dieser Umkreis */
export const AUTO_RADIUS_M = 400;

interface Hit {
  lat: string;
  lon: string;
  address?: { house_number?: string };
}

/** „Musterstr. 11/15“, „Musterstr. 3-5 Haus B“ → erste Hausnummer */
export function firstHouseNumber(street: string): string {
  const m = /^(.*?\D\s*\d+\s*[a-zA-Z]?)(?=$|[\s,/+&–-])/.exec(street.trim());
  return (m?.[1] ?? street).replace(/\s+/g, ' ').trim();
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function findAddress(
  fetcher: Fetch,
  a: { street: string; postal_code: string | null; city: string | null },
): Promise<{ lat: number; lng: number } | null | 'fehler'> {
  const p = new URLSearchParams({
    street: firstHouseNumber(a.street),
    ...(a.postal_code ? { postalcode: a.postal_code } : {}),
    ...(a.city ? { city: a.city } : {}),
    countrycodes: 'de',
    format: 'jsonv2',
    addressdetails: '1',
    limit: '3',
  });
  try {
    const r = await fetcher(`https://nominatim.openstreetmap.org/search?${p}`, {
      signal: AbortSignal.timeout(15_000),
      headers: { 'User-Agent': 'Gebaeudereinigung-App/1.0', Accept: 'application/json' },
    });
    if (!r.ok) return 'fehler';
    const hit = ((await r.json()) as Hit[]).find((h) => h.address?.house_number);
    if (!hit) return null;
    const [lat, lng] = [Number(hit.lat), Number(hit.lon)];
    return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
  } catch {
    return 'fehler';
  }
}

export async function locateSites(
  sql: Sql,
  opts: { fetcher?: Fetch; limit?: number; pauseMs?: number } = {},
): Promise<{ found: number; missing: number }> {
  const fetcher = opts.fetcher ?? fetch;
  const rows = await sql<
    { id: string; street: string; postal_code: string | null; city: string | null; key: string }[]
  >`
    select * from (
      select s.id, s.street, s.postal_code, s.city, s.geo_address, s.geo_lat, s.geo_tried_at,
             lower(concat_ws('|', trim(s.street), trim(s.postal_code), trim(s.city))) as key
        from app.sites s join app.customers c on c.id = s.customer_id
       where s.active and coalesce(s.geo_source, 'adresse') = 'adresse' and s.street ~ '[0-9]'
         and coalesce(s.postal_code, s.city, '') <> '') x
     where geo_address is distinct from key
        or (geo_lat is null and geo_tried_at < now() - interval '60 days')
     order by geo_tried_at nulls first, id limit ${opts.limit ?? 80}`;
  let found = 0;
  let missing = 0;
  let errors = 0;
  for (const [i, r] of rows.entries()) {
    if (i > 0) await wait(opts.pauseMs ?? 1300);
    const pos = await findAddress(fetcher, r);
    if (pos === 'fehler') {
      // Dienst nicht erreichbar bzw. überlastet: nächster Lauf versucht es wieder
      if (++errors >= 3) break;
      continue;
    }
    await sql`update app.sites set geo_lat = ${pos?.lat ?? null}, geo_lng = ${pos?.lng ?? null},
                     geo_source = ${pos ? 'adresse' : null}, geo_address = ${r.key}, geo_tried_at = now(),
                     geo_radius_m = greatest(geo_radius_m, ${pos ? AUTO_RADIUS_M : 0})
               where id = ${r.id} and coalesce(geo_source, 'adresse') = 'adresse'`;
    if (pos) found++;
    else missing++;
  }
  return { found, missing };
}

/** Aktive Objekte ohne Standort (Adresse nicht gefunden oder unvollständig). */
export async function sitesWithoutGeo(sql: Sql) {
  return sql<{ id: string; site_no: string; name: string; address: string; tried: boolean }[]>`
    select s.id, s.site_no, s.name, concat_ws(', ', nullif(s.street, ''), nullif(concat_ws(' ', s.postal_code, s.city), '')) as address,
           s.geo_tried_at is not null as tried
      from app.sites s where s.active and s.geo_lat is null order by s.site_no`;
}
