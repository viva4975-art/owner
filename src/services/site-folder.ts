/**
 * Objektordner je Objekt (Runde 23, Ahmed: „zu jedem Objekt einen Objektordner mit vorausgefüllten Daten … sollten
 * Infos fehlen, soll er danach fragen“).
 *
 * Grundlage ist Ahmeds Vorlagenpaket (ZIP „Objektordner-Komplettpaket“, einmal unter Einstellungen hochgeladen, liegt
 * write-once im Archiv). Je Objekt wird es ausgefüllt: Lücken „Objektleitung: ____“ bzw. Tabellenzellen neben einer
 * bekannten Beschriftung bekommen die Objektdaten. Dazu erzeugt die App PDFs aus ihren Daten: Objektstammblatt,
 * Revierplan, Leistungsverzeichnis und Raumbuch aus den eingescannten Unterlagen (Objekt → Dokumente).
 * Was fehlt, steht als Frage auf der Seite (sites.folder_info bzw. Link zur passenden Stelle).
 */
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { Sql } from '../db/client.js';
import { formatDateDe, todayBerlin } from '../domain/invoice/calc.js';
import { renderAttendancePdf } from '../pdf/attendance.js';
import { renderTablePdf } from '../pdf/table.js';
import { BusinessError } from './errors.js';
import { filePath, listFiles } from './uploads.js';
import { freezeDateFields, nationalPhone, replaceOldAddress, replaceOldPlace } from './word-templates.js';
import { listSafetySheets, safeName } from './safety-sheets.js';
import type { Deps } from './workflow.js';
import type { FormDoc } from '../pdf/form-doc.js';
import {
  type PosterContext,
  type PosterDef,
  DEFAULT_POSTERS,
  drawPoster,
  embedSketches,
  fillPlaceholders,
  mergePosters,
  SPUEL_POSTERS,
} from '../pdf/posters.js';

/** Art des Objektordners: Reinigung (Standard) oder Spülküche (Spüldienste in Mensen, Ahmed 23.12.2026) */
export type FolderArt = 'reinigung' | 'spuelkueche';
export const FOLDER_ART_LABEL: Record<FolderArt, string> = {
  reinigung: 'Reinigung',
  spuelkueche: 'Spülküche',
};

export interface FolderInfo {
  ordner_art?: FolderArt;
  bereichsleitung?: string;
  bereichsleitung_tel?: string;
  ersthelfer?: string;
  /** veraltet: die Objektleitung ist jetzt immer Ersthelfer (Ahmed 05.11.2026) */
  ersthelfer_ol?: string;
  /** Wirksamkeitskontrolle der Gefährdungsbeurteilung: Datum (JJJJ-MM-TT) und durchgeführt von */
  gbu_am?: string;
  gbu_durch?: string;
  ansprechpartner?: string;
  ansprechpartner_tel?: string;
  hausmeister?: string;
  krankenhaus?: string;
  sammelplatz?: string;
  feuerloescher?: string;
  verbandkasten?: string;
  notausgang?: string;
  wasser?: string;
  strom?: string;
  brandmelder?: string;
  abfall_platz?: string;
  abfuhrtage?: string;
  putzraum?: string;
  zugang?: string;
  produkte?: string;
  besonderheiten?: string;
}

/** Angaben, die nur für den Objektordner gebraucht werden (alles andere kommt aus den Stammdaten). */
export const FOLDER_QUESTIONS: {
  key: Exclude<keyof FolderInfo, 'ordner_art'>;
  label: string;
  hint: string;
  required: boolean;
  group?: string;
}[] = [
  { key: 'bereichsleitung', label: 'Bereichsleitung', hint: 'Name der Bereichsleitung', required: true },
  { key: 'bereichsleitung_tel', label: 'Telefon Bereichsleitung', hint: 'z. B. 0176 …', required: true },
  {
    key: 'ersthelfer',
    label: 'Weitere Ersthelfer (optional)',
    // Objektleitung ist immer Ersthelfer (Ahmed 05.11.2026); hier nur zusätzliche Personen
    hint: 'nur falls außer der Objektleitung noch jemand Ersthelfer ist',
    required: false,
  },
  {
    key: 'ansprechpartner',
    label: 'Ansprechpartner beim Kunden',
    hint: 'z. B. Hausmeister Maier',
    required: true,
  },
  { key: 'ansprechpartner_tel', label: 'Telefon Ansprechpartner', hint: '', required: true },
  {
    key: 'hausmeister',
    label: 'Hausmeister / Haustechnik',
    hint: 'Name und Telefon, z. B. Hr. Maier 0171 …',
    required: true,
  },
  {
    key: 'krankenhaus',
    label: 'Nächstes Krankenhaus',
    hint: 'wird nach Adresse/PLZ automatisch ermittelt (Notaufnahme) – bei Bedarf ändern',
    required: false,
    group: 'Notfall- und Meldeplan',
  },
  {
    key: 'abfall_platz',
    label: 'Müll-Sammelplatz im Objekt',
    hint: 'z. B. Hof, Tonnenhäuschen',
    required: true,
    group: 'Abfall',
  },
  {
    key: 'zugang',
    label: 'Zugang / Schließung',
    hint: 'z. B. Schlüssel S-…, Alarmanlage Code beim Hausmeister',
    required: false,
  },
  {
    key: 'produkte',
    label: 'Eingesetzte Reinigungsmittel',
    hint: 'für Farbsystem/Dosierung und Hautschutzplan',
    required: false,
  },
  { key: 'besonderheiten', label: 'Besonderheiten', hint: 'z. B. Kita – nur nach 17 Uhr', required: false },
];

/** Firmenweite Angaben für alle Objektordner (Einstellungen → Objektordner-Vorlagen). */
export interface FolderDefaults {
  betriebsarzt?: string;
  hautschutz?: string;
  hautreinigung?: string;
  hautpflege?: string;
  /** Farbsystem und Dosierung: Produkt, Dosierung, Wasser, Hinweis */
  dosierung?: { produkt: string; dosierung: string; wasser: string; hinweis: string }[];
  /** Aushänge: Änderungen an den Vorgaben und eigene Aushänge (src/pdf/posters.ts) */
  aushaenge?: Partial<PosterDef>[];
}

export const DEFAULT_QUESTIONS: {
  key: Exclude<keyof FolderDefaults, 'dosierung' | 'aushaenge'>;
  label: string;
  hint: string;
}[] = [
  { key: 'betriebsarzt', label: 'Betriebsarzt', hint: 'Name / Dienst und Telefon' },
  { key: 'hautschutz', label: 'Hautschutz (vor der Arbeit)', hint: 'Produktname' },
  { key: 'hautreinigung', label: 'Hautreinigung', hint: 'Produktname' },
  { key: 'hautpflege', label: 'Hautpflege (nach der Arbeit)', hint: 'Produktname' },
];

export async function getFolderDefaults(sql: Sql): Promise<FolderDefaults> {
  const [r] = await sql<{ data: FolderDefaults }[]>`select data from app.site_folder_defaults where id = 1`;
  return r?.data ?? {};
}

export async function saveFolderDefaults(sql: Sql, d: FolderDefaults, actor: string) {
  const clean: FolderDefaults = {};
  const prev = await getFolderDefaults(sql);
  if (prev.aushaenge) clean.aushaenge = prev.aushaenge;
  for (const q of DEFAULT_QUESTIONS) {
    const v = d[q.key]?.trim();
    if (v) clean[q.key] = v.slice(0, 300);
  }
  clean.dosierung = (d.dosierung ?? [])
    .map((r) => ({
      produkt: r.produkt.trim().slice(0, 120),
      dosierung: r.dosierung.trim().slice(0, 60),
      wasser: r.wasser.trim().slice(0, 60),
      hinweis: r.hinweis.trim().slice(0, 200),
    }))
    .filter((r) => r.produkt)
    .slice(0, 8);
  await sql`insert into app.site_folder_defaults (id, data, updated_by) values (1, ${sql.json(clean as never)}, ${actor})
            on conflict (id) do update set data = excluded.data, updated_by = excluded.updated_by, updated_at = now()`;
  await sql`insert into app.audit_log (actor, action, entity) values (${actor}, 'folder_defaults', 'company')`;
}

export interface FolderFacts {
  art: FolderArt;
  site: {
    id: string;
    site_no: string;
    name: string;
    street: string | null;
    postal_code: string | null;
    city: string | null;
  };
  customer: { name: string; customer_no: string };
  manager: { name: string; phone: string | null; email: string | null } | null;
  info: FolderInfo;
  /** Ersthelfer: eingetragen bzw. Objektleitung (mit Telefon), sonst null */
  firstAider: string | null;
  defaults: FolderDefaults;
  contact: { name: string; phone: string | null } | null;
  rooms: number;
  services: number;
  plans: number;
  keys: number;
  /** Frühester Beginn der aktiven Leistungen (Leistungsbeginn). */
  start: string | null;
  missing: { label: string; href: string | null; key?: keyof FolderInfo }[];
  /** Büro laut Firmendaten (Anschrift, Telefon) */
  office?: { street: string; postal_code: string; city: string; phone: string } | undefined;
}

/** Telefon des Büros für Aushänge (Firmendaten, national geschrieben). */
export const officePhone = (f: { office?: { phone: string } | undefined }) =>
  f.office?.phone ? nationalPhone(f.office.phone) : '08105 774383-0';

export async function folderFacts(sql: Sql, siteId: string): Promise<FolderFacts> {
  const [s] = await sql<
    (FolderFacts['site'] & {
      customer_id: string;
      customer_name: string;
      customer_no: string;
      manager_user_id: string | null;
      folder_info: FolderInfo;
      docs_not_needed: string[];
    })[]
  >`select s.id, s.site_no, s.name, s.street, s.postal_code, s.city, s.customer_id, s.manager_user_id, s.folder_info, s.docs_not_needed,
           c.name as customer_name, c.customer_no
      from app.sites s join app.customers c on c.id = s.customer_id where s.id = ${siteId}`;
  if (!s) throw new BusinessError('Objekt nicht gefunden');
  const [mgr] = s.manager_user_id
    ? await sql<{ name: string; phone: string | null; email: string | null }[]>`
        select name, phone, email from app.manager_contacts where user_id = ${s.manager_user_id}`
    : [];
  const [contact] = await sql<{ name: string; phone: string | null }[]>`
    select trim(coalesce(first_name, '') || ' ' || coalesce(last_name, '')) as name, coalesce(mobile, phone) as phone
      from app.contacts where customer_id = ${s.customer_id} order by created_at limit 1`.catch(() => []);
  const [n] = await sql<
    { rooms: number; services: number; plans: number; keys: number; start: string | null }[]
  >`
    select (select to_char(min(valid_from), 'YYYY-MM-DD') from app.site_services
              where site_id = ${siteId} and active) as start,
           (select count(*) from app.rooms where site_id = ${siteId} and active)::int as rooms,
           (select count(*) from app.site_services where site_id = ${siteId} and active)::int as services,
           (select count(*) from app.shift_plans where site_id = ${siteId}
              and (valid_until is null or valid_until >= current_date))::int as plans,
           (select count(*) from app.keys where site_id = ${siteId} and deleted_at is null)::int as keys`;
  // Sammelplatz, Notausgang, Putzraum nicht mehr gebraucht (Ahmed 05.11.2026): alte Werte werden nirgends mehr gedruckt
  const { sammelplatz: _a, notausgang: _b, putzraum: _c, ...rest } = s.folder_info ?? {};
  const info: FolderInfo = rest;
  const art: FolderArt = info.ordner_art === 'spuelkueche' ? 'spuelkueche' : 'reinigung';
  // Ersthelfer ist immer die Objektleitung (Ahmed 05.11.2026), weitere eingetragene dahinter
  const firstAider =
    [mgr ? [mgr.name, mgr.phone].filter(Boolean).join(', ') : '', info.ersthelfer ?? '']
      .filter(Boolean)
      .join('; ') || null;
  const defaults = await getFolderDefaults(sql);
  const missing: FolderFacts['missing'] = [];
  if (!s.street || !s.city) missing.push({ label: 'Objektadresse', href: `/objekte/${siteId}/bearbeiten` });
  if (!mgr) missing.push({ label: 'Objektleitung zuordnen', href: `/objekte/${siteId}/bearbeiten` });
  else if (!mgr.phone) missing.push({ label: 'Telefon der Objektleitung', href: '/benutzer' });
  const scans = await sql<{ category: string }[]>`
    select distinct l.category from app.file_links l join app.files f on f.id = l.file_id
     where l.entity_type = 'site' and l.entity_id = ${siteId} and l.archived_at is null and f.status = 'complete'`;
  for (const c of art === 'spuelkueche'
    ? ['Leistungsverzeichnis']
    : ['Revierplan', 'Leistungsverzeichnis', 'Raumbuch'])
    if (!scans.some((x) => x.category === c) && !s.docs_not_needed.includes(c))
      missing.push({ label: `${c} (Scan unter Dokumente hochladen)`, href: `/objekte/${siteId}/dokumente` });
  const noDefaults = DEFAULT_QUESTIONS.filter((q) => !defaults[q.key]).map((q) => q.label);
  if (!defaults.dosierung?.length && art === 'reinigung') noDefaults.push('Reinigungsmittel und Dosierung');
  if (!(await listSafetySheets(sql)).length) noDefaults.push('Sicherheitsdatenblätter');
  if (noDefaults.length)
    missing.push({
      label: `Firmenweite Angaben: ${noDefaults.join(', ')} (Einstellungen → Objektordner-Vorlagen)`,
      href: '/einstellungen/objektordner',
    });
  for (const q of FOLDER_QUESTIONS) {
    if (!q.required || info[q.key]?.trim()) continue;
    if ((q.key === 'ansprechpartner' || q.key === 'ansprechpartner_tel') && contact?.name) {
      if (q.key === 'ansprechpartner' || contact.phone) continue;
    }
    missing.push({ label: q.label, href: null, key: q.key });
  }
  return {
    art,
    site: {
      id: s.id,
      site_no: s.site_no,
      name: s.name,
      street: s.street,
      postal_code: s.postal_code,
      city: s.city,
    },
    customer: { name: s.customer_name, customer_no: s.customer_no },
    manager: mgr ?? null,
    info,
    firstAider,
    defaults,
    contact: contact?.name ? contact : null,
    rooms: n!.rooms,
    services: n!.services,
    plans: n!.plans,
    keys: n!.keys,
    start: n!.start,
    missing,
    office: await sql<{ street: string; postal_code: string; city: string; phone: string }[]>`
      select street, postal_code, city, coalesce(phone, '') as phone from app.company where id = 1`.then(
      (r) => r[0],
    ),
  };
}

export async function saveFolderInfo(sql: Sql, siteId: string, info: FolderInfo, actor: string) {
  const clean: FolderInfo = {};
  for (const q of FOLDER_QUESTIONS) {
    const v = info[q.key]?.trim();
    if (v) clean[q.key] = v.slice(0, q.key === 'besonderheiten' ? 2000 : 500);
  }
  // Wirksamkeitskontrolle der GBU wird separat gepflegt und bleibt erhalten
  const [old] = await sql<{ am: string | null; durch: string | null; art: string | null }[]>`
    select folder_info ->> 'gbu_am' as am, folder_info ->> 'gbu_durch' as durch, folder_info ->> 'ordner_art' as art
      from app.sites where id = ${siteId}`;
  if (old?.am) clean.gbu_am = old.am;
  if (old?.durch) clean.gbu_durch = old.durch;
  if (old?.art === 'spuelkueche') clean.ordner_art = 'spuelkueche';
  await sql`update app.sites set folder_info = ${sql.json(clean as never)} where id = ${siteId}`;
  await sql`insert into app.audit_log (actor, action, entity, entity_id) values (${actor}, 'folder_info', 'site', ${siteId})`;
}

/** Art des Objektordners wählen (Reinigung / Spülküche) – bleibt je Objekt gespeichert. */
export async function saveFolderArt(sql: Sql, siteId: string, art: FolderArt, actor: string) {
  if (art !== 'reinigung' && art !== 'spuelkueche') throw new BusinessError('Unbekannte Ordner-Art');
  await sql`update app.sites
               set folder_info = coalesce(folder_info, '{}'::jsonb) || ${sql.json({ ordner_art: art } as never)}
             where id = ${siteId}`;
  await sql`insert into app.audit_log (actor, action, entity, entity_id, details)
            values (${actor}, 'folder_art', 'site', ${siteId}, ${sql.json({ art } as never)})`;
}

/** Wirksamkeitskontrolle der Gefährdungsbeurteilung festhalten (Ahmed 05.11.2026: „Datum und von wem, ohne Unterschrift“). */
export async function saveRiskCheck(sql: Sql, siteId: string, am: string, durch: string, actor: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(am)) throw new BusinessError('Bitte das Datum der Kontrolle angeben');
  if (am > todayBerlin()) throw new BusinessError('Das Datum der Kontrolle darf nicht in der Zukunft liegen');
  const who = durch.trim().slice(0, 200);
  if (!who) throw new BusinessError('Bitte angeben, wer die Kontrolle durchgeführt hat');
  await sql`update app.sites
               set folder_info = coalesce(folder_info, '{}'::jsonb) || jsonb_build_object('gbu_am', ${am}::text, 'gbu_durch', ${who}::text)
             where id = ${siteId}`;
  await sql`insert into app.audit_log (actor, action, entity, entity_id, details)
            values (${actor}, 'gbu_kontrolle', 'site', ${siteId}, ${sql.json({ am, durch: who })})`;
}

/**
 * Wirksamkeitskontrolle für mehrere Objekte eines Kunden auf einmal (Ahmed 05.11.2026: „beim Kunden für alle einmal
 * hinterlegen“). Leeres „durch“ = jeweilige Objektleitung des Objekts. Gibt die Anzahl der Objekte zurück.
 */
export async function saveRiskCheckForCustomer(
  sql: Sql,
  customerId: string,
  siteIds: string[] | null,
  am: string,
  durch: string,
  actor: string,
) {
  const sites = await sql<{ id: string; mgr: string | null }[]>`
    select s.id, m.name as mgr from app.sites s
      left join app.manager_contacts m on m.user_id = s.manager_user_id
     where s.customer_id = ${customerId} and s.active
       and (${siteIds === null} or s.id = any(${siteIds ?? []}::uuid[]))`;
  if (!sites.length) throw new BusinessError('Keine aktiven Objekte gewählt');
  const who = durch.trim();
  const missing = sites.filter((x) => !who && !x.mgr);
  if (missing.length)
    throw new BusinessError(
      `Bei ${missing.length} Objekt(en) ist keine Objektleitung zugeordnet – bitte „durchgeführt von“ eintragen`,
    );
  for (const x of sites) await saveRiskCheck(sql, x.id, am, who || x.mgr!, actor);
  return sites.length;
}

/** Nur „Besonderheiten“ ändern (Kasten in der Objekt-Übersicht, auch Objektleitung; Ahmed 19.10.). */
export async function saveSiteSpecial(sql: Sql, siteId: string, text: string, actor: string) {
  const v = text.trim().slice(0, 2000);
  await sql`update app.sites
               set folder_info = case when ${v} = '' then coalesce(folder_info, '{}'::jsonb) - 'besonderheiten'
                                 else coalesce(folder_info, '{}'::jsonb) || jsonb_build_object('besonderheiten', ${v}::text) end
             where id = ${siteId}`;
  await sql`insert into app.audit_log (actor, action, entity, entity_id, details)
            values (${actor}, 'besonderheiten', 'site', ${siteId}, ${sql.json({ text: v } as never)})`;
}

// ------------------------------------------------------------------ Word-Lücken füllen

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const unesc = (s: string) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
const plain = (xml: string) => unesc(xml.replace(/<[^>]+>/g, '')).trim();
const normLabel = (t: string) =>
  t
    .toLowerCase()
    .replace(/[:*]+\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Werte je kanonischem Schlüssel. „<key>|tel“ = Telefon zur Person; in einer Tabellenzelle ohne eigene „Tel.“-Lücke
 * werden Name und Telefon zusammen eingesetzt.
 */
export function folderValues(f: FolderFacts): Record<string, string> {
  const addr = [f.site.street, [f.site.postal_code, f.site.city].filter(Boolean).join(' ')]
    .filter(Boolean)
    .join(', ');
  const today = formatDateDe(todayBerlin());
  const v: Record<string, string> = {
    objekt: `${f.site.name} (${f.site.site_no})`,
    'objekt / objekt-nr.': `${f.site.name} / ${f.site.site_no}`,
    'objekt / adresse': addr ? `${f.site.name}, ${addr}` : f.site.name,
    'objekt-nr.': f.site.site_no,
    objektname: f.site.name,
    adresse: addr,
    kunde: `${f.customer.name} (${f.customer.customer_no})`,
    auftraggeber: f.customer.name,
    'angelegt am': today,
    erstellt: f.manager ? `${today} / ${f.manager.name}` : today,
  };
  if (f.start) v.leistungsbeginn = formatDateDe(f.start);
  if (f.manager) {
    v.objektleitung = f.manager.name;
    if (f.manager.phone) v['objektleitung|tel'] = f.manager.phone;
  }
  const i = f.info;
  if (i.bereichsleitung) v.bereichsleitung = i.bereichsleitung;
  if (i.bereichsleitung_tel) v['bereichsleitung|tel'] = i.bereichsleitung_tel;
  if (f.firstAider) v.ersthelfer = f.firstAider;
  const ap = i.ansprechpartner || f.contact?.name;
  const apTel = i.ansprechpartner_tel || f.contact?.phone;
  if (ap) v.ansprechpartner = ap;
  if (apTel) v['ansprechpartner|tel'] = apTel;
  for (const k of ['hausmeister', 'krankenhaus', 'abfall_platz'] as const) if (i[k]) v[k] = i[k];
  // Stand des Ordners = heute (er wird aus den aktuellen Daten erzeugt)
  v['letzte überprüfung'] = today;
  const d = f.defaults;
  if (d.betriebsarzt) v.betriebsarzt = d.betriebsarzt;
  if (d.hautschutz) v.hautschutz = d.hautschutz;
  if (d.hautreinigung) v.hautreinigung = d.hautreinigung;
  if (d.hautpflege) v.hautpflege = d.hautpflege;
  return v;
}

/** Beschriftung in den Vorlagen → kanonischer Schlüssel (Reihenfolge zählt). */
const LABEL_RULES: [RegExp, string][] = [
  [/^objekt\s*\/\s*objekt-?\s*(nr\.?|nummer)$/, 'objekt / objekt-nr.'],
  [/^objekt\s*\/\s*(adresse|anschrift)$/, 'objekt / adresse'],
  [/^(objekt\s*\/\s*liegenschaft|liegenschaft|objektname|objektbezeichnung)$/, 'objektname'],
  [/^objekt-?\s*(nr\.?|nummer)$/, 'objekt-nr.'],
  [/^objekt$/, 'objekt'],
  [/^((objekt)?adresse|anschrift)(\s+(des\s+)?objekts?)?$|^(anschrift|adresse) objekt$/, 'adresse'],
  [/^kunde$/, 'kunde'],
  [/^auftraggeber$/, 'auftraggeber'],
  [/^objektleitung(\s+viva-deluxe)?$|^objektleiter(in)?$/, 'objektleitung'],
  [/^bereichsleitung$|^bereichsleiter(in)?$/, 'bereichsleitung'],
  [/^ansprechpartner(in)?(\s+(beim\s+|des\s+)?kunden?)?$/, 'ansprechpartner'],
  [/^ersthelfer(in)?(\s+im\s+objekt)?$/, 'ersthelfer'],
  [/^angelegt am$|^erstellt am$/, 'angelegt am'],
  [/^erstellt am\s*\/\s*durch$/, 'erstellt'],
  [/^leistungsbeginn$|^beginn der reinigung$|^vertragsbeginn$/, 'leistungsbeginn'],
  [/^(lage\s+)?putzraum$/, 'putzraum'],
  [/^hausmeister(\s*\/\s*haustechnik)?(\s+des\s+objekts)?$|^haustechnik$/, 'hausmeister'],
  [/^n(ä|ae)chstes krankenhaus$/, 'krankenhaus'],
  [/^sammelplatz im objekt$|^m(ü|ue)ll-?sammelplatz$/, 'abfall_platz'],
  [/^sammelplatz$/, 'sammelplatz'],
  [/^n(ä|ae)chster feuerl(ö|oe)scher$/, 'feuerloescher'],
  [/^n(ä|ae)chster verbandkasten$/, 'verbandkasten'],
  [/^n(ä|ae)chster notausgang$/, 'notausgang'],
  [/^hauptabsperrung wasser$/, 'wasser'],
  [/^hauptschalter strom$/, 'strom'],
  [/^brandmelderzentrale$/, 'brandmelder'],
  [/^abfuhrtage$/, 'abfuhrtage'],
  [/^letzte (ü|ue)berpr(ü|ue)fung$/, 'letzte überprüfung'],
  [/^(mitwirkung\s+)?betriebsarzt$/, 'betriebsarzt'],
  [/^hautschutz$/, 'hautschutz'],
  [/^hautreinigung$/, 'hautreinigung'],
  [/^hautpflege$/, 'hautpflege'],
  [/^tel\.?$|^telefon$/, 'tel'],
];
export const canonLabel = (label: string) => {
  const k = normLabel(label);
  return LABEL_RULES.find(([re]) => re.test(k))?.[1] ?? '';
};

/** Wert zur Beschriftung; `withTel` = Telefon anhängen (keine eigene Tel.-Lücke daneben). */
const lookup = (values: Record<string, string>, key: string, prev: string, withTel: boolean) => {
  if (key === 'tel') return prev ? values[`${prev}|tel`] : undefined;
  const v = values[key];
  const tel = values[`${key}|tel`];
  if (!v) return undefined;
  return withTel && tel ? `${v}, ${tel}` : v;
};

/** Unterstrich-Läufe im XML-Abschnitt der Reihe nach mit den Werten füllen, übrige Läufe leeren. */
function replaceUnderscores(xml: string, ...vals: (string | undefined)[]): string {
  let n = 0;
  return xml.replace(
    /(<w:t(?:\s[^>]*)?>)([^<]*)(<\/w:t>)/g,
    (m, open: string, text: string, close: string) => {
      if (!/_{3,}/.test(text)) return m;
      const t = text.replace(/_{3,}/g, (u) => {
        const val = vals[n++];
        return val === undefined ? (n > vals.length ? '' : u) : esc(val);
      });
      return `${open.includes('xml:space') ? open : open.replace('<w:t', '<w:t xml:space="preserve"')}${t}${close}`;
    },
  );
}

/** Leere Tabellenzelle mit Text füllen (Format des ersten Absatzes bleibt). */
function fillEmptyCell(cell: string, value: string): string {
  const run = `<w:r><w:t xml:space="preserve">${esc(value)}</w:t></w:r>`;
  const i = cell.indexOf('</w:p>');
  if (i < 0) return cell.replace(/<w:p\/>/, `<w:p>${run}</w:p>`);
  return `${cell.slice(0, i)}${run}${cell.slice(i)}`;
}

export function fillFolderXml(xml: string, values: Record<string, string>): { xml: string; filled: number } {
  let filled = 0;
  // 1) Tabellenzeilen: Beschriftung | Lücke (Unterstriche oder leer)
  let out = xml.replace(/<w:tr[ >][\s\S]*?<\/w:tr>/g, (row) => {
    const found = [...row.matchAll(/<w:tc>[\s\S]*?<\/w:tc>|<w:tc [\s\S]*?<\/w:tc>/g)];
    if (found.length < 2) return row;
    const cells = found.map((m) => m[0]);
    let prev = '';
    for (let i = 0; i + 1 < cells.length; i++) {
      const label = plain(cells[i]!);
      const next = plain(cells[i + 1]!);
      if (!label || label.length > 60 || /_{3,}/.test(label)) continue;
      const key = canonLabel(label);
      if (!key) continue;
      // „Name ____ Tel.: ____“ in einer Zelle → Name und Telefon getrennt
      const telGap = /^_{3,}\s*tel(\.|efon)?:?\s*_{3,}$/i.test(next);
      const val = lookup(values, key, prev, !telGap);
      if (key !== 'tel') prev = key;
      if (!val) continue;
      if (telGap) cells[i + 1] = replaceUnderscores(cells[i + 1]!, val, values[`${key}|tel`]);
      else if (/^_{3,}$/.test(next)) cells[i + 1] = replaceUnderscores(cells[i + 1]!, val);
      else if (next === '' && !/<w:drawing/.test(cells[i + 1]!))
        cells[i + 1] = fillEmptyCell(cells[i + 1]!, val);
      else continue;
      filled++;
    }
    // Zellen an ihrer Position ersetzen (gleich aussehende leere Zellen nicht verwechseln)
    let outRow = '';
    let pos = 0;
    found.forEach((m, i) => {
      outRow += row.slice(pos, m.index) + cells[i];
      pos = m.index! + m[0].length;
    });
    return outRow + row.slice(pos);
  });
  // 2) Absätze „Beschriftung: ____“ (Kontaktkarten: „Tel:“ in der nächsten Zeile gehört zur Person davor)
  let prev = '';
  out = out.replace(/<w:p[ >][\s\S]*?<\/w:p>/g, (p) => {
    const text = plain(p);
    const m = /^(.{2,40}?):\s*_{3,}\s*$/.exec(text);
    if (!m) {
      const k = /^(.{2,40}?):/.exec(text)?.[1];
      if (k) {
        const c = canonLabel(k);
        if (c !== 'tel') prev = c;
      }
      return p;
    }
    const key = canonLabel(m[1]!);
    const val = key ? lookup(values, key, prev, false) : undefined;
    if (key !== 'tel') prev = key;
    if (!val) return p;
    filled++;
    return replaceUnderscores(p, val);
  });
  return { xml: out, filled };
}

const GAP = /_{3,}/;
const TBL = /<w:tbl(?:\s[^>]*)?>(?:(?!<w:tbl[ >])[\s\S])*?<\/w:tbl>/g;
const TR = /<w:tr[ >](?:(?!<w:tr[ >])[\s\S])*?<\/w:tr>/g;
const TC = /<w:tc[ >][\s\S]*?<\/w:tc>/g;
const PARA = /<w:p[ >](?:(?!<w:p[ >])[\s\S])*?<\/w:p>/g;
const cellTexts = (xml: string) => [...xml.matchAll(TC)].map((m) => plain(m[0]));

/** „Farbsystem und Dosierung“: leere Zeilen der Tabelle Produkt | Dosierung | Wasser | Hinweis der Reihe nach füllen. */
export function fillDosageTable(xml: string, rows: NonNullable<FolderDefaults['dosierung']>): string {
  if (!rows.length) return xml;
  return xml.replace(TBL, (t) => {
    const head = cellTexts((t.match(TR) ?? [''])[0]!).map((c) => c.toLowerCase());
    if (!head.includes('produkt') || !head.includes('dosierung')) return t;
    let n = 0;
    return t.replace(TR, (r) => {
      const cells = [...r.matchAll(TC)];
      if (!cells.length || !cells.every((c) => /^(_{3,})?$/.test(plain(c[0])))) return r;
      const row = rows[n++];
      if (!row) return r;
      const vals = head.map((h) =>
        h === 'produkt'
          ? row.produkt
          : h === 'dosierung'
            ? row.dosierung
            : h === 'wasser'
              ? row.wasser
              : h === 'hinweis'
                ? row.hinweis
                : '',
      );
      let out = '';
      let pos = 0;
      cells.forEach((c, i) => {
        const cell = c[0];
        const v = vals[i] ?? '';
        const filled = /_{3,}/.test(plain(cell))
          ? replaceUnderscores(cell, v)
          : v
            ? fillEmptyCell(cell, v)
            : cell;
        out += r.slice(pos, c.index) + filled;
        pos = c.index! + cell.length;
      });
      return out + r.slice(pos);
    });
  });
}

/**
 * Objektordner = fertige Unterlage (Ahmed 10.10.: „alles bereits ausgefüllt, Unterschriften und sowas weg“):
 * Unterschriftsblöcke („Datum, Objektleitung“ …), Kenntnisnahme-Listen und -Überschriften entfernen; Zeilen und Absätze,
 * in denen nach dem Ausfüllen noch eine Lücke „____“ steht, fallen weg (statt einer Linie zum Ausfüllen von Hand).
 */
export function cleanFolderXml(xml: string): string {
  const sig = (c: string) => /^(ort,\s*)?datum\s*,|^unterschrift/i.test(c);
  let out = xml.replace(TBL, (t) => {
    const cells = cellTexts(t);
    const filled = cells.filter(Boolean);
    if (filled.length && filled.every(sig)) return '';
    if (cells.some((c) => /^unterschrift(en)?$/i.test(c))) return '';
    return t;
  });
  out = out.replace(TR, (r) => (GAP.test(plain(r)) ? '' : r));
  // Abhak-Spalten (☐ / „Erledigt“) leeren – der Aushang ist eine Regel-Liste, kein Formular
  out = out.replace(TC, (c) =>
    /^([☐□]\s*)+$|^erledigt$/i.test(plain(c)) ? c.replace(/<w:r[ >][\s\S]*?<\/w:r>/g, '') : c,
  );
  out = out.replace(TBL, (t) => (/<w:tr[ >]/.test(t) ? t : ''));
  out = out.replace(PARA, (p) => {
    const t = plain(p);
    if (GAP.test(t) || /^\d*\s*kenntnisnahme$/i.test(t) || /^datum,\s+\S/i.test(t))
      return p.replace(/<w:r[ >][\s\S]*?<\/w:r>/g, '').replace(/<w:pBdr>[\s\S]*?<\/w:pBdr>/, '');
    return p;
  });
  return out;
}

/** Word-XML eines Ordner-Dokuments: Objektdaten einsetzen, Datumsfelder fest, Lücken und Unterschriften entfernen. */
export function prepareFolderXml(xml: string, values: Record<string, string>, f: FolderFacts): string {
  const base = f.office
    ? replaceOldAddress(xml, {
        street: f.office.street,
        postalCode: f.office.postal_code,
        city: f.office.city,
        phone: f.office.phone,
      })
    : xml;
  const placed = f.office ? replaceOldPlace(base, f.office.city) : base;
  const filled = fillFolderXml(fillDosageTable(placed, f.defaults.dosierung ?? []), values).xml;
  return cleanFolderXml(freezeDateFields(filled, formatDateDe(todayBerlin())));
}

// ------------------------------------------------------------------ Vorlagenpaket

export async function savePackage(deps: Deps, bytes: Uint8Array, fileName: string, actor: string) {
  if (bytes.length > 100 * 1024 * 1024) throw new BusinessError('Datei zu groß (höchstens 100 MB)');
  let names: string[];
  try {
    names = Object.keys(unzipSync(bytes));
  } catch {
    throw new BusinessError('Keine ZIP-Datei');
  }
  if (!names.some((n) => /\.docx$/i.test(n))) throw new BusinessError('ZIP enthält keine Word-Dateien');
  const sha = createHash('sha256').update(bytes).digest('hex');
  const path = `objektordner/${sha}.zip`;
  try {
    await deps.archive.put(path, bytes);
  } catch {
    /* gleiche Datei schon im Archiv (write-once) */
  }
  await deps.sql`
    insert into app.site_folder_package (id, storage_path, sha256, file_name, uploaded_by)
    values (1, ${path}, ${sha}, ${fileName.slice(0, 200)}, ${actor})
    on conflict (id) do update set storage_path = excluded.storage_path, sha256 = excluded.sha256,
      file_name = excluded.file_name, uploaded_by = excluded.uploaded_by, uploaded_at = now()`;
  return names.filter((n) => !/(^|\/)(__MACOSX|\._|\.DS_Store)/.test(n) && !n.endsWith('/')).length;
}

export async function packageInfo(sql: Sql) {
  const [p] = await sql<
    { file_name: string; uploaded_at: Date; uploaded_by: string; storage_path: string }[]
  >`
    select file_name, uploaded_at, uploaded_by, storage_path from app.site_folder_package where id = 1`;
  return p ?? null;
}

const safe = (s: string) =>
  s
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim();

/** Objektordner als ZIP: Vorlagen ausgefüllt + PDFs aus der App. */
/**
 * Revierplan, Leistungsverzeichnis und Raumbuch kommen aus den eingescannten Unterlagen des Objekts (Ahmed 10.10.:
 * „aus dem Scan genommen, keine eigene Vorlage“) – Objekt → Dokumente, jeweils die aktuellen (nicht archivierten) Dateien.
 */
export const FOLDER_SCANS = [
  { category: 'Revierplan', title: 'Revierplan', dir: '04_LV-und-Revierplan' },
  { category: 'Leistungsverzeichnis', title: 'Leistungsverzeichnis', dir: '04_LV-und-Revierplan' },
  { category: 'Raumbuch', title: 'Raumbuch', dir: '05_Reinigungsplaene' },
] as const;

export async function folderScans(deps: Deps, siteId: string, art: FolderArt = 'reinigung') {
  const files = await listFiles(deps.sql, { type: 'site', id: siteId });
  const cfg = { dir: deps.env.FILES_DIR, maxBytes: deps.env.UPLOAD_MAX_BYTES };
  const [site] = await deps.sql<{ docs_not_needed: string[] }[]>`
    select docs_not_needed from app.sites where id = ${siteId}`;
  const notNeeded = new Set(site?.docs_not_needed ?? []);
  // „nicht nötig“ markiert und nichts hochgeladen → keine Seite „Noch nicht hinterlegt“
  const scans = FOLDER_SCANS.filter(
    (s) =>
      (art === 'reinigung' || s.category === 'Leistungsverzeichnis') &&
      (!notNeeded.has(s.category) || files.some((f) => f.category === s.category && !f.archived_at)),
  );
  return Promise.all(
    scans.map(async (s) => ({
      ...s,
      files: await Promise.all(
        files
          .filter((f) => f.category === s.category && !f.archived_at)
          .map(async (f) => ({
            name: f.original_name,
            type: f.content_type,
            data: new Uint8Array(await readFile(filePath(cfg, f))),
          })),
      ),
    })),
  );
}

export async function buildFolderZip(deps: Deps, siteId: string) {
  const { sql } = deps;
  const f = await folderFacts(sql, siteId);
  const values = folderValues(f);
  const out: Record<string, Uint8Array> = {};
  const pkg = await packageInfo(sql);
  let root = '';
  if (pkg) {
    const files = unzipSync(await deps.archive.get(pkg.storage_path));
    const names = Object.keys(files).filter(
      (n) => !/(^|\/)(__MACOSX|\._|\.DS_Store)/.test(n) && !n.endsWith('/'),
    );
    // gemeinsamen Oberordner („22_Objektordner-Komplettpaket/“) weglassen
    const first = names[0]?.split('/')[0] ?? '';
    if (first && names.every((n) => n.startsWith(`${first}/`))) root = `${first}/`;
    const mw = /m(ü|ue)nchner\s*wohnen/i.test(f.customer.name);
    for (const n of names) {
      const rel = n.slice(root.length);
      if (SKIP_IN_FOLDER.test(rel) || /inhaltsverzeichnis/i.test(rel)) continue;
      if (/^01_/.test(rel) && POSTER_DUP.test(rel)) continue;
      if (/muenchner-wohnen|münchner-wohnen/i.test(rel) && !mw) continue;
      let data = files[n]!;
      if (/\.docx$/i.test(n)) {
        try {
          const doc = unzipSync(data);
          for (const part of Object.keys(doc)) {
            if (!/^word\/(document|header\d*|footer\d*)\.xml$/.test(part)) continue;
            // Datumsfelder (DATE) zeigen sonst beim Öffnen immer „heute“ → festes Datum; Lücken/Unterschriften weg
            doc[part] = strToU8(prepareFolderXml(strFromU8(doc[part]!), values, f));
          }
          data = zipSync(doc, { level: 6 });
        } catch {
          /* defekte Datei unverändert übernehmen */
        }
      }
      out[rel] = data;
    }
  }
  const tag = `${f.site.site_no} ${f.site.name}`;
  // Objektstammblatt
  const kv: [string, string][] = [
    ['Objekt', `${f.site.name} (${f.site.site_no})`],
    ['Adresse', values.adresse ?? ''],
    ['Kunde', values.kunde ?? ''],
    [
      'Objektleitung',
      f.manager ? `${f.manager.name}${f.manager.phone ? `, ${f.manager.phone}` : ''}` : '– fehlt –',
    ],
    [
      'Bereichsleitung',
      [f.info.bereichsleitung, f.info.bereichsleitung_tel].filter(Boolean).join(', ') || '– fehlt –',
    ],
    [
      'Ansprechpartner Kunde',
      [values.ansprechpartner, values['ansprechpartner|tel']].filter(Boolean).join(', ') || '– fehlt –',
    ],
    ['Ersthelfer im Objekt', f.firstAider ?? '– fehlt –'],
    ['Zugang / Schließung', f.info.zugang ?? ''],
    ['Reinigungsmittel', f.info.produkte ?? ''],
    ['Besonderheiten', f.info.besonderheiten ?? ''],
    ['Hausmeister / Haustechnik', f.info.hausmeister ?? ''],
    ['Nächstes Krankenhaus', f.info.krankenhaus ?? ''],
    ['Müll-Sammelplatz', f.info.abfall_platz ?? ''],
    ['Schlüssel im Schlüsselbuch', String(f.keys)],
    ['Notruf / Polizei / Giftnotruf', '112 / 110 / 089 19240'],
  ];
  out['03_Objektunterlagen/Objektstammblatt.pdf'] = await renderTablePdf({
    title: `Objektstammblatt ${f.site.name}`,
    subtitle: `Objekt ${f.site.site_no} · Stand ${formatDateDe(todayBerlin())}`,
    columns: [
      { label: 'Angabe', width: 170 },
      { label: 'Wert', width: 330, wrap: true },
    ],
    rows: kv,
    fontSize: 9.5,
  });
  // Revierplan, Leistungsverzeichnis, Raumbuch: die eingescannten Unterlagen des Objekts
  for (const sc of await folderScans(deps, siteId))
    for (const file of sc.files) {
      const n = safe(file.name);
      out[`${sc.dir}/${n.toLowerCase().startsWith(sc.title.toLowerCase()) ? n : `${sc.title}_${n}`}`] =
        file.data;
    }
  // Anwesenheitsliste: aktueller und nächster Monat auf einer Seite
  for (const sd of await listSafetySheets(sql)) {
    try {
      out[`07_Sicherheitsdatenblaetter/SDB_${safeName(sd.product)}.pdf`] = await deps.archive.get(
        sd.storage_path,
      );
    } catch {
      /* Datei fehlt im Archiv – überspringen */
    }
  }
  {
    const { buildRiskAssessmentPdf } = await import('./risk-assessment.js');
    out[`00_Gefaehrdungsbeurteilung/Gefaehrdungsbeurteilung_${safeName(f.site.site_no)}.pdf`] = (
      await buildRiskAssessmentPdf(deps, siteId)
    ).pdf;
  }
  try {
    out['01_Aushaenge_Putzraum/Aushaenge_Putzraum.pdf'] = (await buildPostersPdf(deps, siteId)).pdf;
  } catch {
    /* kein Aushang eingeschaltet */
  }
  out['06_Nachweise/Anwesenheitsliste.pdf'] = await renderAttendancePdf({
    site: { name: f.site.name, site_no: f.site.site_no, address: values.adresse ?? null },
    customer: f.customer.name,
    month: todayBerlin().slice(0, 7),
    pages: 2,
    company: 'Viva-Deluxe Gebäudereinigung GmbH',
  });
  const zip = zipSync(out, { level: 6 });
  return { zip, name: `Objektordner_${safe(tag)}.zip`, withPackage: !!pkg, facts: f };
}

// ------------------------------------------------------------------ Objektordner als ein PDF (Ahmed 09.10.)

/**
 * Nicht aus dem Paket: Muster für Revierplan/LV/Raumbuch (kommen als Scan), Anwesenheitslisten (aus der App), leere
 * Formulare und Nachweislisten (Reklamation, Übernahmeprotokoll, Abfallkonzept zum Abstimmen mit dem Kunden,
 * Arbeitszeit-/Stundennachweis – laufen über die App:
 * Tickets, Anlaufplan, Zeiterfassung, Arbeitsscheine) und das fertige Aushang-PDF mit Unterschriftszeilen (die
 * Aushänge werden aus den Word-Quellen erzeugt).
 */
const SKIP_IN_FOLDER =
  /revierplan_muster|muster[ _-]?revierplan|anwesenheitsliste|VD-ANW-|VD-FB-0?3_|VD-FB-0?7_|VD-AZN-|VD-SN-|VD-FB-34_|abfallkonzept|A_Aushaenge|fertig-zum-Ausdrucken|reklamation|(ü|ue)bernahmeprotokoll|kontaktkarten|gef(ä|ae)hrdungsbeurteilung/i;

/**
 * Aushänge aus dem Paket, die die App selbst (mit Piktogrammen und Objektdaten) erzeugt – nicht doppelt aufnehmen.
 * Kontaktkarten, Abfalltrennung und Betriebsanweisungen bleiben aus dem Paket.
 */
const POSTER_DUP =
  /farbsystem|dosier|notruf|meldekette|notfall|hautschutz|ordnung[ _-]*im[ _-]*putzraum|putzraum[ _-]*ordnung/i;

/** Sicherheitsdatenblätter im Paket (Ordner 04_ oder am Dateinamen erkennbar) */
const PKG_SDB = /^04_|sicherheitsdatenbl|(^|[/_ -])sdb[_ -]/i;

const FOLDER_SECTIONS: [RegExp, string][] = [
  [/^01_/, 'Aushänge im Putzraum'],
  [/^02_/, 'Arbeitsanweisungen'],
  [/^03_/, 'Objektunterlagen und Formulare'],
  [/^05_/, 'Reinigungspläne'],
  [/^06_/, 'Nachweise im Objekt'],
];

/** „OBJEKTBEGEHUNGSPROTOKOLL“ → „Objektbegehungsprotokoll“ fürs Inhaltsverzeichnis. */
const niceTitle = (t: string) =>
  t === t.toUpperCase() && /[A-ZÄÖÜ]{4}/.test(t)
    ? t
        .toLowerCase()
        .replace(/(^|[\s(–-]\s*)(\p{L})/gu, (_m, a: string, b: string) => a + b.toUpperCase())
        .replace(/\b(Zur|Und|Im|Der|Die|Das|Für|Von|Mit)\b/g, (w) => w.toLowerCase())
    : t;

const titleFromFile = (n: string) =>
  (n.split('/').pop() ?? n)
    .replace(/\.(docx|pdf)$/i, '')
    .replace(/^VD-[A-Z]+-[\dA-Z-]*?V?\d*_/, '')
    .replace(/^[A-C]_/, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\bue\b/g, 'ü')
    .trim();

/**
 * Objektordner als ein druckfertiges PDF: Deckblatt, Inhaltsverzeichnis, Objektstammblatt mit Kontakten, Leistungs-
 * verzeichnis (ohne Preise), Reinigungsplan, Revierplan, danach Ahmeds Vorlagen (Word-Dateien mit eingesetzten
 * Objektdaten; Unterschriftsfelder und offene Lücken entfernt) und die Anwesenheitsliste.
 */
/** Leistungsbeschreibung für die Mitarbeitenden im Spüldienst (allgemein, ergänzt das LV des Auftraggebers). */
const SPUEL_LB: [string, string[]][] = [
  [
    'Weißgeschirr (Teller, Schüsseln, Tassen, Gläser, Besteck, Tabletts)',
    [
      'Rücklauf an der Geschirrrückgabe bzw. am Abräumband laufend annehmen, Rückstau vermeiden.',
      'Speisereste, Servietten und Verpackungen trennen und in die vorgesehenen Behälter geben.',
      'Geschirr sortieren, vorspülen und in passenden Körben durch die Spülmaschine geben.',
      'Sauberes Geschirr kontrollieren (sauber, trocken, ohne Flecken), bei Bedarf nachspülen.',
      'Sauberes Geschirr trocken an die Ausgabe bzw. in die Regale und Tellerspender bringen.',
    ],
  ],
  [
    'Schwarzgeschirr (Töpfe, Pfannen, Bleche, GN-Behälter, Küchenutensilien)',
    [
      'Annehmen, entleeren, einweichen und von Hand oder in der Topfspülmaschine spülen.',
      'Trocken und geordnet an den Lagerplatz der Küche zurückstellen.',
    ],
  ],
  [
    'Spülküche und Maschinen',
    [
      'Spülmaschine vor Schichtbeginn vorbereiten (Siebe, Filter, Tanks, Reiniger- und Klarspülerstand) und nach Schichtende entleeren und reinigen.',
      'Spültische, Abräumband, Wagen und Regale reinigen, Bodenabläufe und Rinnen frei halten.',
      'Boden der Spülküche am Schichtende reinigen, Abfall zum Sammelplatz bringen.',
      'Störungen, Schäden und fehlendes Material sofort an Vorarbeiter bzw. Objektleitung melden.',
    ],
  ],
  [
    'Vorarbeiter/in',
    [
      'Arbeitseinteilung in der Schicht, Ansprechpartner/in für die Küchenleitung des Auftraggebers.',
      'Kontrolle von Sauberkeit, Hygiene und Maschinenbetrieb, Einweisung neuer Kräfte.',
      'Anwesenheit eintragen, Ausfälle sofort der Objektleitung melden.',
    ],
  ],
];

const SPUEL_HYG: [string, string[]][] = [
  [
    'Vor dem ersten Einsatz',
    [
      'Belehrung nach § 43 Infektionsschutzgesetz durch das Gesundheitsamt bzw. einen beauftragten Arzt (Bescheinigung nicht älter als 3 Monate bei Beginn) – Kopie in der Personalakte.',
      'Einweisung an der Spülmaschine und in die Abläufe der Küche, Arbeitsschutzunterweisung (§ 12 ArbSchG).',
    ],
  ],
  [
    'Regelmäßig',
    [
      'Belehrung durch den Arbeitgeber alle 2 Jahre (§ 43 Abs. 4 IfSG), mit Unterschrift dokumentiert.',
      'Hygieneschulung mindestens einmal im Jahr (VO (EG) 852/2004, Anhang II Kapitel XII).',
      'Arbeitsschutzunterweisung mindestens einmal im Jahr.',
    ],
  ],
  [
    'Tätigkeitsverbot (§ 42 IfSG)',
    [
      'Nicht arbeiten bei Durchfall, Erbrechen, ansteckender Gelbsucht, infizierten Wunden oder Hauterkrankungen, bei denen Erreger übertragen werden können – sofort der Objektleitung melden.',
    ],
  ],
  [
    'Persönliche Hygiene',
    [
      'Saubere Arbeitskleidung, Haare zusammengebunden, kein Schmuck an Händen und Unterarmen.',
      'Hände waschen vor Arbeitsbeginn, nach Pausen, nach dem WC und vor dem Umgang mit sauberem Geschirr.',
      'Unrein (Annahme) und rein (Ausgabe) strikt trennen; Essen, Trinken und Rauchen nur im Pausenbereich.',
    ],
  ],
];

export async function buildFolderPdf(deps: Deps, siteId: string, artParam?: FolderArt) {
  const { sql } = deps;
  const { FormDoc, FORM_Y } = await import('../pdf/form-doc.js');
  const { parseDocx, docxTitle, renderDocx } = await import('../pdf/docx-render.js');
  const { PDFDocument } = await import('@cantoo/pdf-lib');
  const f = await folderFacts(sql, siteId);
  const art: FolderArt = artParam ?? f.art;
  const spuel = art === 'spuelkueche';
  const values = folderValues(f);
  const today = todayBerlin();
  const tag = `${f.site.site_no} ${f.site.name}`;
  const ordner = spuel ? 'Objektordner Spülküche' : 'Objektordner';
  const d = await FormDoc.create({
    title: `${ordner} ${tag}`,
    sideRef: `${ordner} ${tag}`,
    date: today,
    author: 'Viva-Deluxe Gebäudereinigung GmbH',
  });
  const toc: { section?: string; title: string; page: number }[] = [];
  const chapter = (title: string, section?: string) => {
    d.newPage();
    if (section && !toc.some((t) => t.section === section))
      toc.push({ section, title: section, page: d.pdf.getPageCount() });
    toc.push({ title, page: d.pdf.getPageCount() });
  };
  const addr = values.adresse ?? '';
  const mgr = f.manager ? [f.manager.name, f.manager.phone].filter(Boolean).join(', ') : '– bitte zuordnen –';
  const bl = [f.info.bereichsleitung, f.info.bereichsleitung_tel].filter(Boolean).join(', ') || '–';
  const ap = [values.ansprechpartner, values['ansprechpartner|tel']].filter(Boolean).join(', ') || '–';

  let coverY: number;
  // Deckblatt: Bordeaux-Fläche mit hellem Logo, darunter die wichtigsten Kontakte
  {
    const { rgb } = await import('@cantoo/pdf-lib');
    const { readFile } = await import('node:fs/promises');
    d.pdf.removePage(0);
    await d.loadLogo();
    d.newPage({ plain: true });
    const pg = d.page;
    const H = FORM_Y.H;
    const band = 372;
    pg.drawRectangle({ x: 0, y: H - band, width: pg.getWidth(), height: band, color: rgb(0.49, 0.08, 0.21) });
    // feine Linie als Abschluss
    pg.drawRectangle({ x: 0, y: H - band - 5, width: pg.getWidth(), height: 5, color: rgb(0.62, 0.2, 0.33) });
    const light = await d.pdf.embedPng(
      await readFile(new URL('../../assets/web/logo-slogan-hell.png', import.meta.url)),
    );
    const lw = 260;
    pg.drawImage(light, {
      x: 48.5,
      y: H - 46 - (light.height / light.width) * lw,
      width: lw,
      height: (light.height / light.width) * lw,
    });
    const white = rgb(1, 1, 1);
    const soft = rgb(0.96, 0.86, 0.9);
    let y = 196;
    d.cap(ordner, 48.5, y, { size: 10, color: soft });
    y += 34;
    for (const l of d.wrap(f.site.name, 498, 30, true).slice(0, 3)) {
      d.text(l, 48.5, y, { size: 30, bold: true, color: white });
      y += 36;
    }
    y += 2;
    d.text(d.fit(`Objekt ${f.site.site_no}${addr ? `  ·  ${addr}` : ''}`, 498, 12), 48.5, y, {
      size: 12,
      color: soft,
    });
    y += 19;
    d.text(d.fit(`Kunde: ${f.customer.name} (${f.customer.customer_no})`, 498, 12), 48.5, y, {
      size: 12,
      color: soft,
    });
    d.y = band + 34;
    d.kvBox([
      { k: 'Objektleitung', v: mgr, strong: true },
      { k: 'Bereichsleitung', v: bl },
      { k: 'Ansprechpartner Kunde', v: ap },
      ...(f.firstAider ? [{ k: 'Ersthelfer im Objekt', v: f.firstAider }] : []),
    ]);
    d.tiles([
      { label: 'NOTRUF / FEUERWEHR', value: '112', accent: true },
      { label: 'POLIZEI', value: '110' },
      { label: 'GIFTNOTRUF', value: '089 19240' },
      { label: 'BÜRO VIVA-DELUXE', value: officePhone(f) },
    ]);
    d.muted(
      `Stand ${formatDateDe(today)} · Dieser Ordner bleibt im Objekt (${spuel ? 'Spülküche' : 'Putzraum'}). Die aktuelle Fassung gibt es jederzeit in der App unter Objekt → Objektordner.`,
    );
    coverY = d.y;
  }
  // Inhaltsverzeichnis (wird am Ende gefüllt)
  d.newPage();
  const tocPage = d.pdf.getPageCount() - 1;

  // 1. Objektstammblatt
  chapter('Objektstammblatt und Kontakte', 'Objekt');
  d.title('Objektstammblatt', f.site.site_no);
  d.kvBox([
    { k: 'Objekt', v: `${f.site.name} (${f.site.site_no})`, strong: true },
    { k: 'Adresse', v: addr || '–' },
    { k: 'Kunde', v: `${f.customer.name} (${f.customer.customer_no})` },
    { k: 'Objektleitung', v: mgr },
    { k: 'Bereichsleitung', v: bl },
    { k: 'Ansprechpartner Kunde', v: ap },
    { k: 'Ersthelfer im Objekt', v: f.firstAider ?? '–' },
    { k: 'Zugang / Schließung', v: f.info.zugang ?? '–' },
    { k: spuel ? 'Spül- und Reinigungsmittel' : 'Reinigungsmittel', v: f.info.produkte ?? '–' },
    { k: 'Schlüssel', v: String(f.keys) },
  ]);
  const notfall: { k: string; v: string }[] = (
    [
      ['Hausmeister / Haustechnik', f.info.hausmeister],
      ['Nächstes Krankenhaus', f.info.krankenhaus],
      ['Müll-Sammelplatz', f.info.abfall_platz],
    ] as [string, string | undefined][]
  )
    .filter(([, v]) => v)
    .map(([k, v]) => ({ k, v: v! }));
  if (notfall.length) {
    d.section('Notfall und Haustechnik');
    d.kvBox(notfall);
  }
  if (f.info.besonderheiten) d.noteBox('Besonderheiten', [f.info.besonderheiten]);
  d.section('Notrufnummern');
  d.tiles([
    { label: 'NOTRUF / FEUERWEHR', value: '112', accent: true },
    { label: 'POLIZEI', value: '110' },
    { label: 'GIFTNOTRUF MÜNCHEN', value: '089 19240' },
    { label: 'BÜRO VIVA-DELUXE', value: officePhone(f) },
  ]);

  // 1b. Gefährdungsbeurteilung je Objekt, aus den Leistungsarten erzeugt (Ahmed 05.11.2026)
  {
    const { riskFacts, drawRiskAssessment } = await import('./risk-assessment.js');
    // im Querformat (Ahmed 05.11.); danach geht der Ordner im Hochformat weiter
    d.landscape = true;
    chapter('Gefährdungsbeurteilung', 'Gefährdungsbeurteilung');
    drawRiskAssessment(d, f, await riskFacts(sql, siteId, art), today);
    d.landscape = false;
  }

  // 2.–4. Revierplan, Leistungsverzeichnis, Raumbuch: eingescannte Unterlagen des Objekts (keine eigene Vorlage)
  const { embedImageFile } = await import('../pdf/image-page.js');
  for (const sc of await folderScans(deps, siteId, art)) {
    const pdfs = sc.files.filter((x) => /pdf/i.test(x.type) || /\.pdf$/i.test(x.name));
    const images = sc.files.filter((x) => /^image\/(png|jpe?g)$/i.test(x.type));
    const other = sc.files.filter((x) => !pdfs.includes(x) && !images.includes(x));
    let started = false;
    const start = () => {
      if (started) return;
      started = true;
      toc.push({ title: sc.title, page: d.pdf.getPageCount() + 1 });
    };
    for (const file of pdfs) {
      try {
        const src = await PDFDocument.load(file.data, { ignoreEncryption: true });
        const pages = await d.pdf.copyPages(src, src.getPageIndices());
        if (!pages.length) continue;
        start();
        for (const pg of pages) d.pdf.addPage(pg);
        d.page = d.pdf.getPage(d.pdf.getPageCount() - 1);
      } catch {
        other.push(file);
      }
    }
    for (const file of images) {
      start();
      await embedImageFile(d.pdf, file.data, file.type);
      d.page = d.pdf.getPage(d.pdf.getPageCount() - 1);
    }
    if (!started || other.length) {
      chapter(started ? `${sc.title} (weitere Dateien)` : sc.title);
      d.title(sc.title, f.site.site_no);
      if (!started && !other.length)
        d.noteBox('Noch nicht hinterlegt', [
          `Bitte den ${sc.title} des Kunden einscannen und in der App unter Objekt → Dokumente (Kategorie „${sc.category}“) hochladen. Danach erscheint er hier automatisch.`,
        ]);
      else
        d.noteBox('Als Datei hinterlegt', [
          'Diese Unterlagen liegen nicht als PDF oder Bild vor und können hier nicht abgedruckt werden. Sie sind im Objektordner-ZIP enthalten bzw. in der App unter Objekt → Dokumente abrufbar:',
          ...other.map((x) => `• ${x.name}`),
        ]);
    }
  }

  // 4a. Spülküche: Leistungsbeschreibung und Hygiene (Ahmed 23.12.2026)
  if (spuel) {
    chapter('Leistungsbeschreibung Spüldienst', 'Spüldienst');
    d.title('Leistungsbeschreibung Spüldienst', f.site.site_no);
    d.muted(`Objekt ${f.site.name} · gilt zusammen mit dem Leistungsverzeichnis des Auftraggebers`);
    for (const [h, items] of SPUEL_LB) {
      d.section(h);
      for (const t of items) d.para(`•  ${t}`, { indent: 4 });
    }
    chapter('Hygiene und Belehrung', 'Spüldienst');
    d.title('Hygiene und Belehrung', f.site.site_no);
    for (const [h, items] of SPUEL_HYG) {
      d.section(h);
      for (const t of items) d.para(`•  ${t}`, { indent: 4 });
    }
  }

  // 4b. Aushänge im Putzraum bzw. in der Spülküche (aus der App, mit Piktogrammen)
  {
    const posters = await sitePosters(sql, art);
    const sec = spuel ? 'Aushänge in der Spülküche' : 'Aushänge im Putzraum';
    if (posters.length) {
      toc.push({
        section: sec,
        title: sec,
        page: d.pdf.getPageCount() + 1,
      });
      for (const t of await drawSitePosters(d, f, posters, today)) toc.push(t);
    }
  }

  // 5. Vorlagen aus dem Paket
  const pkgSdb: { title: string; data: Uint8Array }[] = [];
  const pkg = await packageInfo(sql);
  // Vorlagenpaket ist für die Reinigung – im Spülküchen-Ordner nur dessen Sicherheitsdatenblätter
  if (pkg) {
    const files = unzipSync(await deps.archive.get(pkg.storage_path));
    const names = Object.keys(files)
      .filter((n) => !/(^|\/)(__MACOSX|\._|\.DS_Store)/.test(n) && !n.endsWith('/'))
      .sort((a, b) => a.localeCompare(b, 'de'));
    const first = names[0]?.split('/')[0] ?? '';
    const root = first && names.every((n) => n.startsWith(`${first}/`)) ? `${first}/` : '';
    const mw = /m(ü|ue)nchner\s*wohnen/i.test(f.customer.name);
    for (const n of names) {
      const rel = n.slice(root.length);
      if (PKG_SDB.test(rel) && /\.pdf$/i.test(rel)) {
        pkgSdb.push({ title: titleFromFile(rel), data: files[n]! });
        continue;
      }
      if (spuel) continue;
      const section = FOLDER_SECTIONS.find(([re]) => re.test(rel))?.[1];
      if (!section) continue;
      if (/inhaltsverzeichnis/i.test(rel) || SKIP_IN_FOLDER.test(rel)) continue;
      if (/^01_/.test(rel) && POSTER_DUP.test(rel)) continue;
      if (/muenchner-wohnen|münchner-wohnen/i.test(rel) && !mw) continue;
      try {
        if (/\.docx$/i.test(rel)) {
          const doc = unzipSync(files[n]!);
          const xml = doc['word/document.xml'];
          if (!xml) continue;
          const blocks = parseDocx(prepareFolderXml(strFromU8(xml), values, f));
          if (/^01_/.test(rel) && POSTER_DUP.test(docxTitle(blocks) ?? '')) continue;
          chapter(niceTitle(docxTitle(blocks) ?? titleFromFile(rel)), section);
          d.muted(`Objekt ${f.site.site_no} · ${f.site.name}`);
          renderDocx(d, blocks);
        } else if (/\.pdf$/i.test(rel)) {
          const src = await PDFDocument.load(files[n]!, { ignoreEncryption: true });
          const pages = await d.pdf.copyPages(src, src.getPageIndices());
          if (!pages.length) continue;
          if (!toc.some((t) => t.section === section))
            toc.push({ section, title: section, page: d.pdf.getPageCount() + 1 });
          toc.push({
            title: /aushaenge|aushänge/i.test(rel)
              ? 'Ordnung im Putzraum und Betriebsanweisungen'
              : titleFromFile(rel),
            page: d.pdf.getPageCount() + 1,
          });
          for (const p of pages) d.pdf.addPage(p);
          // nächster Inhalt beginnt auf einer eigenen Seite
          d.page = d.pdf.getPage(d.pdf.getPageCount() - 1);
        }
      } catch {
        /* nicht lesbare Datei überspringen */
      }
    }
  }

  // 5b. Sicherheitsdatenblätter der Reinigungsmittel (§ 14 GefStoffV: für die Beschäftigten zugänglich) –
  // hochgeladen unter Einstellungen → Objektordner-Vorlagen, dazu PDFs aus dem Paket (Ordner 04_)
  const sdbSources: { title: string; load: () => Promise<Uint8Array> }[] = [
    ...(await listSafetySheets(sql)).map((sd) => ({
      title: `${sd.product}${sd.manufacturer ? ` (${sd.manufacturer})` : ''}`,
      load: () => deps.archive.get(sd.storage_path),
    })),
    ...pkgSdb.map((x) => ({ title: x.title, load: async () => x.data })),
  ];
  for (const sd of sdbSources) {
    try {
      const src = await PDFDocument.load(await sd.load(), { ignoreEncryption: true });
      const pages = await d.pdf.copyPages(src, src.getPageIndices());
      if (!pages.length) continue;
      if (!toc.some((t) => t.section === 'Sicherheitsdatenblätter'))
        toc.push({
          section: 'Sicherheitsdatenblätter',
          title: 'Sicherheitsdatenblätter',
          page: d.pdf.getPageCount() + 1,
        });
      toc.push({ title: sd.title, page: d.pdf.getPageCount() + 1 });
      for (const p of pages) d.pdf.addPage(p);
      d.page = d.pdf.getPage(d.pdf.getPageCount() - 1);
    } catch {
      /* nicht lesbares PDF überspringen */
    }
  }

  // 6. Anwesenheitsliste (einzige Liste zum Ausfüllen vor Ort)
  // Anwesenheitsliste: aktueller und nächster Monat nebeneinander (A4 quer)
  {
    const att = await PDFDocument.load(
      await renderAttendancePdf({
        site: { name: f.site.name, site_no: f.site.site_no, address: addr || null },
        customer: f.customer.name,
        month: today.slice(0, 7),
        pages: 2,
        company: 'Viva-Deluxe Gebäudereinigung GmbH',
      }),
    );
    if (!toc.some((t) => t.section === 'Nachweise im Objekt'))
      toc.push({
        section: 'Nachweise im Objekt',
        title: 'Nachweise im Objekt',
        page: d.pdf.getPageCount() + 1,
      });
    toc.push({ title: 'Anwesenheitsliste (je zwei Monate)', page: d.pdf.getPageCount() + 1 });
    for (const pg of await d.pdf.copyPages(att, att.getPageIndices())) d.pdf.addPage(pg);
    d.page = d.pdf.getPage(d.pdf.getPageCount() - 1);
  }
  // Inhaltsverzeichnis füllen: Abschnitte mit Register-Nummer (wie die Laschen am Rand)
  const { rgb } = await import('@cantoo/pdf-lib');
  const BORD = rgb(0.49, 0.08, 0.21);
  const sections = toc.filter((t) => t.section && t.title === t.section);
  d.page = d.pdf.getPage(tocPage);
  d.y = FORM_Y.TOP;
  d.title('Inhalt', `${f.site.site_no} · ${f.site.name}`.slice(0, 60));
  let reg = 0;
  for (const t of toc) {
    if (t.section && t.title === t.section) {
      reg++;
      if (d.y > FORM_Y.BOTTOM - 40) break;
      d.y += 8;
      d.page.drawRectangle({ x: 48.5, y: FORM_Y.H - d.y - 18, width: 22, height: 18, color: BORD });
      const n = String(reg);
      d.text(n, 48.5 + 11 - d.width(n, 10, true) / 2, d.y + 13, {
        size: 10,
        bold: true,
        color: rgb(1, 1, 1),
      });
      d.text(t.section, 78, d.y + 13, { size: 11, bold: true, color: BORD });
      d.right(String(t.page), 546.5, d.y + 13, { size: 9.5, bold: true, color: BORD });
      d.y += 24;
      continue;
    }
    if (d.y > FORM_Y.BOTTOM - 10) break;
    const label = d.fit(t.title, 400, 9.5);
    d.text(label, 78, d.y + 9, { size: 9.5 });
    d.right(String(t.page), 546.5, d.y + 9, { size: 9.5 });
    d.line(78 + d.width(label, 9.5) + 6, 546.5 - d.width(String(t.page), 9.5) - 6, d.y + 9, undefined, 0.3);
    d.y += 15;
  }
  // Deckblatt: „In diesem Ordner“ mit den Register-Nummern
  {
    const cover = d.pdf.getPage(0);
    d.page = cover;
    let y = coverY + 14;
    d.cap('In diesem Ordner', 48.5, y, { size: 7 });
    y += 10;
    const colW = 249;
    sections.forEach((t, i) => {
      const x = 48.5 + (i % 2) * colW;
      const yy = y + Math.floor(i / 2) * 26;
      cover.drawRectangle({ x, y: FORM_Y.H - yy - 18, width: 22, height: 18, color: BORD });
      const n = String(i + 1);
      d.text(n, x + 11 - d.width(n, 10, true) / 2, yy + 13, { size: 10, bold: true, color: rgb(1, 1, 1) });
      d.text(d.fit(t.section ?? '', colW - 40, 10.5), x + 30, yy + 13, { size: 10.5, bold: true });
    });
  }
  // Registerlaschen am rechten Rand: je Abschnitt eine Lasche mit Nummer, versetzt untereinander
  const starts = sections.map((t) => t.page).sort((x, y) => x - y);
  const tabH = Math.min(64, 560 / Math.max(1, starts.length));
  d.pdf.getPages().forEach((pg, i) => {
    const pageNo = i + 1;
    let idx = -1;
    starts.forEach((st, j) => {
      if (st <= pageNo) idx = j;
    });
    if (idx < 0) return;
    const { width, height } = pg.getSize();
    const top = 96 + idx * tabH;
    pg.drawRectangle({ x: width - 16, y: height - top - tabH + 4, width: 16, height: tabH - 4, color: BORD });
    const n = String(idx + 1);
    pg.drawText(n, {
      x: width - 8 - d.bold.widthOfTextAtSize(n, 10) / 2,
      y: height - top - tabH / 2 - 2,
      size: 10,
      font: d.bold,
      color: rgb(1, 1, 1),
    });
  });
  return {
    pdf: await d.save(),
    name: `${spuel ? 'Objektordner_Spuelkueche' : 'Objektordner'}_${safe(tag)}.pdf`,
    facts: f,
    withPackage: !!pkg,
  };
}

// ------------------------------------------------------------------ Aushänge (Piktogramme, Ahmed 14.10.)

/** Alle Aushänge (Vorgaben + firmenweite Änderungen aus Einstellungen → Objektordner-Vorlagen → Aushänge). */
export async function getPosters(sql: Sql): Promise<PosterDef[]> {
  return mergePosters((await getFolderDefaults(sql)).aushaenge);
}

/**
 * Aushänge je Ordner-Art: Reinigung = alle eingeschalteten; Spülküche = Notfall und Hautschutzplan (aus den
 * Einstellungen) und die Spülküchen-Aushänge.
 */
export async function sitePosters(sql: Sql, art: FolderArt): Promise<PosterDef[]> {
  const all = (await getPosters(sql)).filter((p) => p.active);
  if (art === 'reinigung') return all;
  return [...all.filter((p) => p.key === 'notfall' || p.key === 'hautschutz'), ...SPUEL_POSTERS];
}

/** Aushänge speichern (nur die Aushang-Texte; übrige Angaben bleiben). */
export async function savePosters(sql: Sql, list: PosterDef[], actor: string) {
  // nur Abweichungen von der Vorgabe speichern – sonst kämen spätere Verbesserungen der Standardtexte nie an
  const same = (a: PosterDef, b: PosterDef) => JSON.stringify(a) === JSON.stringify(b);
  const aushaenge = list.map(trimPoster).filter((p) => {
    const def = DEFAULT_POSTERS.find((x) => x.key === p.key);
    return !def || !same(trimPoster({ ...def }), p);
  });
  const data = { ...(await getFolderDefaults(sql)), aushaenge };
  await sql`insert into app.site_folder_defaults (id, data, updated_by) values (1, ${sql.json(data as never)}, ${actor})
            on conflict (id) do update set data = excluded.data, updated_by = excluded.updated_by, updated_at = now()`;
  await sql`insert into app.audit_log (actor, action, entity) values (${actor}, 'aushaenge', 'company')`;
}

const trimPoster = (p: PosterDef): PosterDef => ({
  ...p,
  title: p.title.trim().slice(0, 80) || 'Aushang',
  intro: p.intro.trim().slice(0, 400),
  note: p.note.trim().slice(0, 500),
  steps: p.steps
    .map((x) => ({ ...x, title: x.title.trim().slice(0, 80), text: x.text.trim().slice(0, 300) }))
    .filter((x) => x.title)
    .slice(0, 14),
  dos: p.dos
    .map((x) => x.trim().slice(0, 120))
    .filter(Boolean)
    .slice(0, 6),
  donts: p.donts
    .map((x) => x.trim().slice(0, 120))
    .filter(Boolean)
    .slice(0, 6),
});

function posterContext(f: FolderFacts, values: Record<string, string>, date: string): PosterContext {
  const addr = values.adresse ?? '';
  const join = (...x: (string | undefined)[]) => x.filter(Boolean).join('  ·  ');
  const contacts: PosterContext['contacts'] = [
    { label: 'Objektleitung', value: join(values.objektleitung, values['objektleitung|tel']), icon: 'user' },
    {
      label: 'Bereichsleitung',
      value: join(values.bereichsleitung, values['bereichsleitung|tel']),
      icon: 'user',
    },
    { label: 'Ersthelfer im Objekt', value: f.firstAider ?? '', icon: 'cross' },
    { label: 'Nächstes Krankenhaus', value: f.info.krankenhaus ?? '', icon: 'house' },
    { label: 'Hausmeister / Haustechnik', value: f.info.hausmeister ?? '', icon: 'key' },
    {
      label: 'Ansprechpartner Kunde',
      value: join(values.ansprechpartner, values['ansprechpartner|tel']),
      icon: 'phone',
    },
    { label: 'Betriebsarzt', value: f.defaults.betriebsarzt ?? '', icon: 'cross' },
    { label: 'Büro Viva-Deluxe', value: officePhone(f), icon: 'phone' },
  ];
  return {
    siteName: f.site.name,
    siteNo: f.site.site_no,
    address: addr,
    date,
    vals: {
      objekt: f.site.name,
      adresse: addr,
      objektleitung: values.objektleitung,
      objektleitung_tel: values['objektleitung|tel'],
      abfall_platz: f.info.abfall_platz,
      hautschutz: f.defaults.hautschutz,
      hautreinigung: f.defaults.hautreinigung,
      hautpflege: f.defaults.hautpflege,
      betriebsarzt: f.defaults.betriebsarzt,
    },
    contacts,
    dosage: f.defaults.dosierung ?? [],
  };
}

/** Aushänge eines Objekts in ein vorhandenes Dokument zeichnen (je Aushang eine Seite); gibt die Titel zurück. */
async function drawSitePosters(d: FormDoc, f: FolderFacts, posters: PosterDef[], date: string) {
  const ctx = posterContext(f, folderValues(f), date);
  const used = posters.flatMap((p) => (p.sketch ? [p.sketch] : []));
  if (used.length) ctx.sketches = await embedSketches(d.pdf, used);
  await d.loadLogo();
  const done: { title: string; page: number }[] = [];
  for (const p of posters) {
    drawPoster(d, p, ctx);
    done.push({ title: fillPlaceholders(p.title, ctx.vals), page: d.pdf.getPageCount() });
  }
  return done;
}

/**
 * Aushänge fürs Objekt als ein PDF (Ahmed 14.10.: „alle Aushänge in einen Button“): alle eingeschalteten, oder mit
 * `key` nur einer (auch ausgeschaltete – Vorschau in den Einstellungen).
 */
export async function buildPostersPdf(deps: Deps, siteId: string, key?: string, art?: FolderArt) {
  const { FormDoc } = await import('../pdf/form-doc.js');
  const f = await folderFacts(deps.sql, siteId);
  const a = art ?? f.art;
  const all = [...(await getPosters(deps.sql)), ...SPUEL_POSTERS];
  const list = key ? all.filter((p) => p.key === key) : await sitePosters(deps.sql, a);
  if (!list.length)
    throw new BusinessError('Kein Aushang eingeschaltet (Einstellungen → Objektordner-Vorlagen)');
  const today = todayBerlin();
  const title =
    list.length === 1 ? list[0]!.title : a === 'spuelkueche' ? 'Aushänge Spülküche' : 'Aushänge Putzraum';
  const d = await FormDoc.create({
    title: `${title} – ${f.site.name}`,
    sideRef: `${title} · ${f.site.site_no}`,
    date: today,
    author: 'Viva-Deluxe Gebäudereinigung GmbH',
    plain: true,
  });
  const first = d.page;
  await drawSitePosters(d, f, list, today);
  d.pdf.removePage(d.pdf.getPages().indexOf(first));
  return { pdf: await d.save(), name: `${safe(title)}_${safe(f.site.site_no)}.pdf` };
}
