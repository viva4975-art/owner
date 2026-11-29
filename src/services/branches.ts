import { guessRegion } from '../domain/geo/regions.js';
import type { Sql } from '../db/client.js';
import { BusinessError } from './errors.js';

/**
 * Niederlassungen (Ahmed 29.11.): eine Firma, mehrere Standorte. Kunden, Objekte, Mitarbeitende, Akquise und
 * Ausschreibungen gehören zu einer Niederlassung; leer = Hauptsitz (München). Büro-Rollen wählen oben, welche
 * Niederlassung sie sehen (oder alle). Rechnungen, Nummernkreise, Buchhaltung bleiben gemeinsam.
 */
export interface Branch {
  id: string;
  code: string;
  name: string;
  street: string | null;
  postal_code: string | null;
  city: string | null;
  region: 'BY' | 'BW';
  is_main: boolean;
  phone: string | null;
  email: string | null;
  active: boolean;
}

export const MAIN_BRANCH_ID = '0b7a6c1e-0000-4000-8000-00000000a001';
export const STG_BRANCH_ID = '0b7a6c1e-0000-4000-8000-00000000a002';

/** Rollen, die zwischen Niederlassungen wechseln dürfen (nicht Objektleitung). */
export const BRANCH_ROLES = ['admin', 'buchhaltung', 'personal'] as const;
export const canSwitchBranch = (role: string) => (BRANCH_ROLES as readonly string[]).includes(role);

let cache: { at: number; rows: Branch[] } | null = null;
export async function listBranches(sql: Sql, opts: { all?: boolean } = {}): Promise<Branch[]> {
  if (!cache || Date.now() - cache.at > 60_000) {
    cache = { at: Date.now(), rows: await sql<Branch[]>`select * from app.branches order by sort, name` };
  }
  return opts.all ? cache.rows : cache.rows.filter((b) => b.active);
}
export function clearBranchCache() {
  cache = null;
}

/** Ist ein Datensatz (branch_id leer = Hauptsitz) in der gewählten Niederlassung? null = alle. */
export function inBranch(rowBranch: string | null | undefined, selected: string | null): boolean {
  if (!selected) return true;
  return (rowBranch ?? MAIN_BRANCH_ID) === selected;
}
/** Was zur gewählten Niederlassung gehört: Kunden, Objekte (eigene oder vom Kunden), Mitarbeitende, Lieferanten ohne Bezug bleiben sichtbar. */
export interface BranchScope {
  branch: string;
  cust: Set<string>;
  sites: Set<string>;
  emp: Set<string>;
}
const scopeCache = new Map<string, { at: number; v: BranchScope }>();
export async function branchScope(sql: Sql, branch: string | null): Promise<BranchScope | null> {
  if (!branch) return null;
  const hit = scopeCache.get(branch);
  if (hit && Date.now() - hit.at < 30_000) return hit.v;
  const [cu, si, em] = await Promise.all([
    sql<
      { id: string }[]
    >`select id from app.customers where coalesce(branch_id, ${MAIN_BRANCH_ID}::uuid) = ${branch}::uuid`,
    sql<{ id: string }[]>`select s.id from app.sites s join app.customers c on c.id = s.customer_id
                           where ${sql.unsafe(SITE_BRANCH_SQL)} = ${branch}::uuid`,
    sql<
      { id: string }[]
    >`select id from app.employees where coalesce(branch_id, ${MAIN_BRANCH_ID}::uuid) = ${branch}::uuid`,
  ]);
  const v = {
    branch,
    cust: new Set(cu.map((r) => r.id)),
    sites: new Set(si.map((r) => r.id)),
    emp: new Set(em.map((r) => r.id)),
  };
  scopeCache.set(branch, { at: Date.now(), v });
  return v;
}
export function clearScopeCache() {
  scopeCache.clear();
}
/** Filter für Listen: Zeile gehört zur Niederlassung, wenn Kunde, Objekt oder Mitarbeiter dazu gehört. */
export function rowInBranch(
  sc: BranchScope | null,
  r: { customer_id?: string | null; site_id?: string | null; employee_id?: string | null },
): boolean {
  if (!sc) return true;
  if (r.site_id) return sc.sites.has(r.site_id);
  if (r.customer_id) return sc.cust.has(r.customer_id);
  if (r.employee_id) return sc.emp.has(r.employee_id);
  return sc.branch === MAIN_BRANCH_ID;
}
/** SQL-Bedingung als Text-Parameter: coalesce(col, main) = selected */
export const branchOf = (rowBranch: string | null | undefined) => rowBranch ?? MAIN_BRANCH_ID;

export async function setUserBranch(sql: Sql, userId: string, branchId: string | null) {
  if (branchId) {
    const ok = (await listBranches(sql)).some((b) => b.id === branchId);
    if (!ok) throw new BusinessError('Niederlassung unbekannt');
  }
  await sql`insert into app.user_prefs (user_id, branch_id) values (${userId}, ${branchId})
            on conflict (user_id) do update set branch_id = excluded.branch_id, updated_at = now()`;
}

/** Niederlassung für neue Datensätze: gewählte, sonst Hauptsitz. Prüft, dass sie existiert. */
export async function resolveBranch(sql: Sql, wanted: string | null | undefined, selected: string | null) {
  const id = wanted && /^[0-9a-f-]{36}$/.test(wanted) ? wanted : (selected ?? MAIN_BRANCH_ID);
  const ok = (await listBranches(sql, { all: true })).some((b) => b.id === id);
  return ok ? id : MAIN_BRANCH_ID;
}

/** Region (Feiertage) je Objekt: BW für Objekte in Baden-Württemberg-Niederlassungen (eigene oder des Kunden). */
let regionCache: { at: number; map: Map<string, 'BY' | 'BW'> } | null = null;
export async function siteRegions(sql: Sql): Promise<Map<string, 'BY' | 'BW'>> {
  if (regionCache && Date.now() - regionCache.at < 30_000) return regionCache.map;
  const rows = await sql<{ id: string; region: 'BY' | 'BW' }[]>`
    select s.id, b.region from app.sites s join app.customers c on c.id = s.customer_id
      join app.branches b on b.id = coalesce(s.branch_id, c.branch_id) where b.region <> 'BY'`;
  regionCache = { at: Date.now(), map: new Map(rows.map((r) => [r.id, r.region])) };
  return regionCache.map;
}
export function clearRegionCache() {
  regionCache = null;
}

/** Niederlassung eines Objekts: eigene, sonst die des Kunden, sonst Hauptsitz (SQL-Ausdruck mit s/c). */
export const SITE_BRANCH_SQL = `coalesce(s.branch_id, c.branch_id, '${MAIN_BRANCH_ID}'::uuid)`;

/** Phasen nach monatlichem Vertragsumsatz (vereinfachter Plan Stuttgart, Ahmed 29.11.). */
export const BRANCH_PHASES = [
  {
    no: 1,
    name: 'Start',
    from: 0,
    to: 1_000_000,
    goal: 'Erste Kunden, Objektleitung vor Ort, Abläufe wie München',
  },
  {
    no: 2,
    name: 'Fuß fassen',
    from: 1_000_000,
    to: 3_000_000,
    goal: 'Feste Mannschaft, eigene Vorarbeiter, 10+ Objekte',
  },
  {
    no: 3,
    name: 'Wachsen',
    from: 3_000_000,
    to: 8_000_000,
    goal: 'Erste Ausschreibungen gewinnen, Büro besetzen',
  },
  {
    no: 4,
    name: 'Ausbauen',
    from: 8_000_000,
    to: 20_000_000,
    goal: 'Eigene Niederlassungsleitung, Bereichsleitungen',
  },
  {
    no: 5,
    name: 'Etabliert',
    from: 20_000_000,
    to: Infinity,
    goal: 'Standort trägt sich selbst wie München',
  },
] as const;
export const phaseOf = (monthlyCents: number) =>
  BRANCH_PHASES.find((p) => monthlyCents >= p.from && monthlyCents < p.to) ?? BRANCH_PHASES[0];

export interface BranchStats {
  customers: number;
  sites: number;
  employees: number;
  monthly_cents: number;
  offers_open: number;
  offers_open_monthly_cents: number;
  offers_open_net_cents: number;
  prospects_open: number;
  prospects_won: number;
  tenders_open: number;
}

export async function branchStats(sql: Sql, branchId: string): Promise<BranchStats> {
  const main = MAIN_BRANCH_ID;
  const [r] = await sql<BranchStats[]>`
    select
      (select count(*)::int from app.customers c where c.active and c.status = 'kunde'
         and coalesce(c.branch_id, ${main}::uuid) = ${branchId}) as customers,
      (select count(*)::int from app.sites s join app.customers c on c.id = s.customer_id
         where s.active and not coalesce(c.is_internal, false)
           and coalesce(s.branch_id, c.branch_id, ${main}::uuid) = ${branchId}) as sites,
      (select count(*)::int from app.employees e where e.status = 'aktiv'
         and coalesce(e.branch_id, ${main}::uuid) = ${branchId}) as employees,
      (select coalesce(sum(round(x.quantity_milli * x.unit_price_cents / 1000.0)
                / case x.billing_cycle when 'zweimonatlich' then 2 when 'quartalsweise' then 3
                    when 'halbjaehrlich' then 6 when 'jaehrlich' then 12 else 1 end), 0)::bigint
         from app.site_services x join app.sites s on s.id = x.site_id join app.customers c on c.id = s.customer_id
         where x.active and s.active and x.kind = 'monthly_flat' and x.valid_from <= current_date
           and (x.valid_to is null or x.valid_to >= current_date)
           and coalesce(s.branch_id, c.branch_id, ${main}::uuid) = ${branchId}) as monthly_cents,
      (select count(*)::int from app.offers o join app.customers c on c.id = o.customer_id
         left join app.sites s on s.id = o.site_id
         where o.status in ('entwurf','versendet')
           and coalesce(s.branch_id, c.branch_id, ${main}::uuid) = ${branchId}) as offers_open,
      (select coalesce(sum(o.monthly_net_cents),0)::bigint from app.offers o join app.customers c on c.id = o.customer_id
         left join app.sites s on s.id = o.site_id
         where o.status = 'versendet' and coalesce(s.branch_id, c.branch_id, ${main}::uuid) = ${branchId})
         as offers_open_monthly_cents,
      (select coalesce(sum(o.net_cents),0)::bigint from app.offers o join app.customers c on c.id = o.customer_id
         left join app.sites s on s.id = o.site_id
         where o.status = 'versendet' and coalesce(s.branch_id, c.branch_id, ${main}::uuid) = ${branchId})
         as offers_open_net_cents,
      (select count(*)::int from app.prospects p where p.status in ('erstkontakt','interesse_leicht','interesse_stark')
         and coalesce(p.branch_id, ${main}::uuid) = ${branchId}) as prospects_open,
      (select count(*)::int from app.prospects p where p.status = 'gewonnen'
         and coalesce(p.branch_id, ${main}::uuid) = ${branchId}) as prospects_won,
      (select count(*)::int from app.tenders t where t.status in ('neu','pruefen','bearbeitung')
         and coalesce(t.branch_id, ${main}::uuid) = ${branchId}) as tenders_open`;
  return {
    ...r!,
    monthly_cents: Number(r!.monthly_cents),
    offers_open_monthly_cents: Number(r!.offers_open_monthly_cents),
    offers_open_net_cents: Number(r!.offers_open_net_cents),
  };
}

/**
 * 100-Tage-Plan für eine neue Niederlassung in der Reihenfolge, wie ein Konzern einen Standort aufbaut
 * (Ahmed 29.11.): erst Führung vor Ort, dann Vertrieb, Personal erst mit Auftrag, dann Anlauf und Auswertung.
 * Gewerbe/Betriebsnummer/Finanzamt sind schon erledigt und stehen bewusst nicht darin.
 */
export const PLAN_PRINCIPLES: { title: string; text: string }[] = [
  {
    title: '1. Führung zuerst',
    text: 'Kunden kaufen einen Ansprechpartner vor Ort. Ohne verantwortliche Person in Stuttgart leidet die Qualität der ersten Objekte – und damit die Referenz.',
  },
  {
    title: '2. Dann Vertrieb',
    text: 'Umsatz trägt alles Weitere. Akquise startet sofort mit Bestandskunden in Baden-Württemberg, Zielkunden-Liste und Ausschreibungen.',
  },
  {
    title: '3. Personal erst mit Auftrag',
    text: 'Bewerberpool früh aufbauen, aber erst einstellen, wenn ein Auftrag sicher ist. Lohn ohne Objekt kostet und die Leute springen ab. Anlauf mit Vorarbeitern aus München, Nachunternehmer als Puffer.',
  },
  {
    title: '4. Anlauf sauber führen',
    text: 'Jedes neue Objekt mit Anlaufplan, Einweisung und früher Qualitätskontrolle – die ersten Objekte sind die Referenz für alle weiteren.',
  },
  {
    title: '5. Messen und nächste Stufe',
    text: 'Nach 100 Tagen Zahlen prüfen (Vertragsumsatz, Deckungsbeitrag, Zuschlagsquote). Erst danach feste Strukturen (Büro, Vorarbeiter vor Ort) aufbauen.',
  },
];

export const DEFAULT_PLAN: { phase: string; title: string; days: number }[] = [
  {
    phase: '1. Führung & Vorbereitung (Tag 1–14)',
    title:
      'Verantwortliche Person für Stuttgart benennen (Objektleitung/Niederlassungsleitung) – Ansprechpartner vor Ort für Kunden',
    days: 7,
  },
  {
    phase: '1. Führung & Vorbereitung (Tag 1–14)',
    title:
      'Zielmarkt festlegen: Zielbranchen (Verwaltung, Schulen/Kitas, Praxen, Wohnungsbau), Gebiet Stuttgart + 30 km',
    days: 10,
  },
  {
    phase: '1. Führung & Vorbereitung (Tag 1–14)',
    title:
      'Preisniveau Stuttgart kalkulieren (Tariflohn, Anfahrt, Zuschlag) – Kalkulationsvorlage für Angebote',
    days: 14,
  },
  {
    phase: '1. Führung & Vorbereitung (Tag 1–14)',
    title: 'Auftritt vor Ort: Telefonnummer, Website-Seite und Google-Unternehmensprofil Stuttgart',
    days: 14,
  },
  {
    phase: '1. Führung & Vorbereitung (Tag 1–14)',
    title: 'In der App: Niederlassung Stuttgart nutzen, Benutzer + Handy-App für die Objektleitung',
    days: 7,
  },
  {
    phase: '2. Vertrieb zuerst (Tag 7–60)',
    title: '100 Zielkunden im Großraum Stuttgart in die Akquise eintragen (Region Stuttgart)',
    days: 21,
  },
  {
    phase: '2. Vertrieb zuerst (Tag 7–60)',
    title:
      'Bestandskunden mit Standorten in Baden-Württemberg ansprechen (schnellster Weg zum ersten Auftrag)',
    days: 21,
  },
  {
    phase: '2. Vertrieb zuerst (Tag 7–60)',
    title: 'Vergabeplattformen Baden-Württemberg beobachten, passende Ausschreibungen vormerken',
    days: 21,
  },
  {
    phase: '2. Vertrieb zuerst (Tag 7–60)',
    title: 'Wochenziel: 10 Kontakte, 3 Besichtigungstermine, 2 Angebote – jeden Montag in der Akquise prüfen',
    days: 30,
  },
  {
    phase: '2. Vertrieb zuerst (Tag 7–60)',
    title: 'Referenzmappe (München-Objekte, ISO 9001/14001, Meisterbetrieb) für Termine und Angebote',
    days: 21,
  },
  {
    phase: '2. Vertrieb zuerst (Tag 7–60)',
    title: 'Angebote innerhalb von 48 Stunden nach Besichtigung abgeben, Wiedervorlage nach 7 Tagen',
    days: 60,
  },
  {
    phase: '3. Personal nach Auftrag (Tag 30–90)',
    title: 'Bewerberpool aufbauen (Stellenplakat, Website, Empfehlungen) – noch nicht einstellen',
    days: 45,
  },
  {
    phase: '3. Personal nach Auftrag (Tag 30–90)',
    title: 'Anlauf-Team festlegen: Vorarbeiter/Springer aus München für die ersten Wochen',
    days: 45,
  },
  {
    phase: '3. Personal nach Auftrag (Tag 30–90)',
    title: 'Nachunternehmer-Partner in Stuttgart als Puffer suchen (Nachweise vollständig)',
    days: 60,
  },
  {
    phase: '3. Personal nach Auftrag (Tag 30–90)',
    title: 'Einstellen erst mit Zusage: 2–4 Wochen vor Leistungsbeginn aus dem Bewerberpool',
    days: 90,
  },
  {
    phase: '4. Anlauf erste Objekte (ab Zusage)',
    title: 'Anlaufplan Objektübernahme je neuem Objekt anlegen (Begehung, Schlüssel, Raumbuch)',
    days: 70,
  },
  {
    phase: '4. Anlauf erste Objekte (ab Zusage)',
    title: 'Einweisung + Unterweisung der neuen Kräfte am Objekt, Handy-App und QR-Code',
    days: 75,
  },
  {
    phase: '4. Anlauf erste Objekte (ab Zusage)',
    title: 'Erste Qualitätskontrolle 2 Wochen nach Start, Kundengespräch nach 30 Tagen',
    days: 90,
  },
  {
    phase: '5. Auswerten & nächste Stufe (Tag 90–100)',
    title: 'Nachkalkulation je Objekt prüfen (Deckungsbeitrag mindestens wie München)',
    days: 95,
  },
  {
    phase: '5. Auswerten & nächste Stufe (Tag 90–100)',
    title:
      'Bilanz 100 Tage: Vertragsumsatz, Angebote, Zuschlagsquote – nächste Phase und Einstellungen festlegen',
    days: 100,
  },
];

export interface PlanItem {
  id: string;
  phase: string;
  title: string;
  sort: number;
  owner: string | null;
  due_on: string | null;
  done_at: Date | null;
  done_by: string | null;
  note: string | null;
}

export async function listPlan(sql: Sql, branchId: string): Promise<PlanItem[]> {
  return sql<PlanItem[]>`select id, phase, title, sort, owner, due_on::text, done_at, done_by, note
                          from app.branch_plan_items where branch_id = ${branchId} order by sort, created_at`;
}

/** Legt die Standard-Liste an (nur wenn noch keine da ist). Feste IDs aus Niederlassung + Nr. → nichts doppelt. */
export async function seedPlan(sql: Sql, branchId: string, start: string, actor: string) {
  const [row] = await sql<{ n: number }[]>`
    select count(*)::int as n from app.branch_plan_items where branch_id = ${branchId}`;
  if ((row?.n ?? 0) > 0) return 0;
  let i = 0;
  for (const p of DEFAULT_PLAN) {
    i++;
    await sql`insert into app.branch_plan_items (id, branch_id, phase, title, sort, due_on)
              values (md5(${branchId + ':plan:' + i})::uuid, ${branchId}, ${p.phase}, ${p.title}, ${i},
                      ${start}::date + ${p.days}::int)
              on conflict (id) do nothing`;
  }
  await sql`insert into app.audit_log (actor, action, entity, entity_id, details)
            values (${actor}, 'plan_seed', 'branch', ${branchId}, ${sql.json({ start, items: i })})`;
  return i;
}

export async function addPlanItem(
  sql: Sql,
  branchId: string,
  input: { id: string; phase: string; title: string; due_on: string | null; owner: string | null },
) {
  const title = input.title.trim();
  if (!title) throw new BusinessError('Bitte einen Schritt eintragen');
  await sql`insert into app.branch_plan_items (id, branch_id, phase, title, sort, due_on, owner)
            values (${input.id}, ${branchId}, ${input.phase.trim() || 'Weitere Schritte'}, ${title.slice(0, 200)},
                    (select coalesce(max(sort),0)+1 from app.branch_plan_items where branch_id = ${branchId}),
                    ${input.due_on}, ${input.owner})
            on conflict (id) do nothing`;
}

export async function setPlanDone(sql: Sql, itemId: string, done: boolean, actor: string) {
  await sql`update app.branch_plan_items
               set done_at = ${done ? sql`now()` : null}, done_by = ${done ? actor : null}
             where id = ${itemId}`;
  await sql`insert into app.audit_log (actor, action, entity, entity_id, details)
            values (${actor}, ${done ? 'plan_done' : 'plan_undone'}, 'branch_plan_item', ${itemId}, ${sql.json({})})`;
}

export async function updatePlanItem(
  sql: Sql,
  itemId: string,
  input: { owner: string | null; due_on: string | null; note: string | null },
) {
  await sql`update app.branch_plan_items set owner = ${input.owner}, due_on = ${input.due_on},
              note = ${input.note ? input.note.slice(0, 500) : null} where id = ${itemId}`;
}

export async function deletePlanItem(sql: Sql, itemId: string, actor: string) {
  const [row] = await sql`delete from app.branch_plan_items where id = ${itemId} returning *`;
  if (row)
    await sql`insert into app.audit_log (actor, action, entity, entity_id, details)
              values (${actor}, 'delete', 'branch_plan_item', ${itemId}, ${sql.json(row as never)})`;
}

export async function saveBranch(
  sql: Sql,
  id: string,
  input: {
    name: string;
    street: string | null;
    postal_code: string | null;
    city: string | null;
    phone: string | null;
    email: string | null;
    region: 'BY' | 'BW';
    active: boolean;
  },
  actor: string,
) {
  if (!input.name.trim()) throw new BusinessError('Name fehlt');
  await sql`update app.branches set name = ${input.name.trim()}, street = ${input.street}, postal_code = ${input.postal_code},
              city = ${input.city}, phone = ${input.phone}, email = ${input.email}, region = ${input.region},
              active = ${input.active || false} where id = ${id}`;
  await sql`insert into app.audit_log (actor, action, entity, entity_id, details)
            values (${actor}, 'update', 'branch', ${id}, ${sql.json(input as never)})`;
  clearBranchCache();
  regionCache = null;
}

/**
 * Niederlassung aus PLZ/Ort: PLZ 68–79 und 88–89 (Baden-Württemberg) bzw. Ort/Region mit dem Namen einer
 * Niederlassung → diese, sonst Hauptsitz. Nur Vorschlag beim Anlegen; im Formular jederzeit änderbar.
 */
export function branchForPlace(
  branches: Branch[],
  p: { postal?: string | null; city?: string | null; region?: string | null },
): string {
  const main = branches.find((b) => b.is_main)?.id ?? MAIN_BRANCH_ID;
  const text = `${p.region ?? ''} ${p.city ?? ''}`.toLowerCase();
  for (const b of branches) if (!b.is_main && text.includes(b.name.toLowerCase())) return b.id;
  const plz = /\b(\d{5})\b/.exec(`${p.postal ?? ''} ${p.city ?? ''}`)?.[1];
  const regionOfPlz = plz ? guessRegion(plz) : null;
  if (regionOfPlz) for (const b of branches) if (!b.is_main && regionOfPlz === b.name) return b.id;
  const two = plz ? Number(plz.slice(0, 2)) : NaN;
  if ((two >= 68 && two <= 79) || two === 88 || two === 89) {
    const bw = branches.find((b) => b.region === 'BW' && b.active);
    if (bw) return bw.id;
  }
  return main;
}

async function guessBranch(sql: Sql, table: string, id: string): Promise<string> {
  const branches = await listBranches(sql, { all: true });
  let p: { postal?: string | null; city?: string | null; region?: string | null } = {};
  if (table === 'customers')
    [p = {}] = await sql<{ postal: string | null; city: string | null }[]>`
      select postal_code as postal, city from app.customers where id = ${id}`;
  else if (table === 'employees')
    [p = {}] = await sql<{ postal: string | null; city: string | null }[]>`
      select postal_code as postal, city from app.employee_private where employee_id = ${id}`;
  else if (table === 'prospects')
    [p = {}] = await sql<{ city: string | null; region: string | null }[]>`
      select city, coalesce(region, '') as region from app.prospects where id = ${id}`;
  return branchForPlace(branches, p);
}

const BRANCH_TABLES = ['customers', 'sites', 'employees', 'prospects', 'tenders'] as const;
/**
 * Niederlassung nach dem Speichern setzen: Formularwert (Auswahl) geht vor; ohne Feld bekommt ein neuer Datensatz
 * die oben gewählte Niederlassung (bei Objekten sonst leer = wie Kunde). Bestehende ohne Feld bleiben unverändert.
 */
export async function applyBranch(
  sql: Sql,
  table: (typeof BRANCH_TABLES)[number],
  id: string,
  formValue: string | null | undefined,
  selected: string | null,
  isNew: boolean,
) {
  if (!(BRANCH_TABLES as readonly string[]).includes(table)) return;
  clearScopeCache();
  let target: string | null | undefined;
  if (formValue === 'auto' || (isNew && !selected && (formValue === undefined || formValue === null))) {
    // „Alle Niederlassungen“ gewählt: nach PLZ/Ort des Datensatzes (Ahmed 29.11.)
    if (table === 'sites') return; // Objekte folgen dem Kunden
    target = await guessBranch(sql, table, id);
  } else if (formValue !== undefined && formValue !== null) {
    if (formValue === '') target = table === 'sites' ? null : MAIN_BRANCH_ID;
    else if ((await listBranches(sql, { all: true })).some((b) => b.id === formValue)) target = formValue;
  } else if (isNew && selected) target = selected;
  if (target === undefined) return;
  regionCache = null;
  await sql`update ${sql('app.' + table)} set branch_id = ${target} where id = ${id}
              and branch_id is distinct from ${target}`;
}

/** Aufgaben der Niederlassung: über verknüpften Kunden/Objekt/Mitarbeiter/Rechnung/Ausschreibung; ohne Bezug = Hauptsitz. */
export async function tasksInBranch<T extends { entity_type: string | null; entity_id: string | null }>(
  sql: Sql,
  sc: BranchScope | null,
  tasks: T[],
): Promise<T[]> {
  if (!sc) return tasks;
  const inv = tasks.filter((t) => t.entity_type === 'invoice' && t.entity_id).map((t) => t.entity_id!);
  const ten = tasks.filter((t) => t.entity_type === 'tender' && t.entity_id).map((t) => t.entity_id!);
  const [ir, tr] = await Promise.all([
    inv.length
      ? sql<
          { id: string; customer_id: string }[]
        >`select id, customer_id from app.invoices where id = any(${inv}::uuid[])`
      : [],
    ten.length
      ? sql<
          { id: string; branch_id: string | null }[]
        >`select id, branch_id from app.tenders where id = any(${ten}::uuid[])`
      : [],
  ]);
  const invCust = new Map(ir.map((r) => [r.id, r.customer_id]));
  const tenBr = new Map(tr.map((r) => [r.id, r.branch_id ?? MAIN_BRANCH_ID]));
  return tasks.filter((t) => {
    const id = t.entity_id;
    switch (t.entity_type) {
      case 'customer':
        return !!id && sc.cust.has(id);
      case 'site':
        return !!id && sc.sites.has(id);
      case 'employee':
        return !!id && sc.emp.has(id);
      case 'invoice':
        return !!id && sc.cust.has(invCust.get(id) ?? '');
      case 'tender':
        return !!id && tenBr.get(id) === sc.branch;
      default:
        return sc.branch === MAIN_BRANCH_ID;
    }
  });
}
