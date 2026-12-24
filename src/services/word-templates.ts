import { leaveDaysForWeek } from '../domain/time/leave.js';
import { createHash, randomUUID } from 'node:crypto';
import { type Gender, genderOf, genderizeXml, salaryClause, markEmployeeSignature } from './word-gender.js';
import { personGreeting } from '../domain/letter/greeting.js';
import { customerGreeting } from './letters.js';
import { readFile } from 'node:fs/promises';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { Sql } from '../db/client.js';
import { addDays, todayBerlin } from '../domain/invoice/calc.js';
import { plannedDaysPerWeek } from './employee-hours.js';
import { BusinessError } from './errors.js';
import { type FormField, applyFormFields, defaultBoxes, formFieldsOf } from './word-form.js';
import { type FileRow, type UploadConfig, filePath, storeFile } from './uploads.js';
import { companyCity } from './masterdata.js';

/*
 * Word-Vorlagen mit Fortytools-Platzhaltern: ${Mitarbeiter.Vorname}, ${Kunde.Name}, ${Dokument.Datum} …
 * Die .docx wird nur an den Platzhaltern verändert (Layout, Briefkopf, Schrift bleiben). Erzeugte Dokumente werden
 * write-once in der Akte abgelegt (Mitarbeiter, Kunde, Objekt) – Unterschrift auf Papier.
 */

export type Audience = 'mitarbeiter' | 'kunde' | 'objekt' | 'nachunternehmer';
export const AUDIENCE_LABEL: Record<Audience, string> = {
  mitarbeiter: 'Mitarbeiter',
  kunde: 'Kunde',
  objekt: 'Objekt',
  nachunternehmer: 'Nachunternehmer',
};
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export interface WordTemplate {
  id: string;
  code: string | null;
  name: string;
  audience: Audience;
  category: string;
  file_id: string;
  placeholders: string[];
  active: boolean;
  version: number;
}

/** Alle Platzhalter, die ausgefüllt werden (Anzeige in den Einstellungen). */
export const PLACEHOLDERS: Record<string, string[]> = {
  Mitarbeiter: [
    'Anrede',
    'Vorname',
    'Nachname',
    'Straße',
    'PLZ',
    'Ort',
    'Personalnummer',
    'Geburtsdatum',
    'Staatsangehörigkeit',
    'Eintrittsdatum',
    'Austrittsdatum',
    'Wochenstunden',
    'Stundenlohn',
    'Monatsgehalt',
    'Gehalt',
    'Lohngruppe',
    'Urlaubstage',
    'Arbeitstage',
    'Beschäftigungsart',
    'Objekte',
    'Einsatzgebiet',
    'Telefon',
    'E-Mail',
  ],
  Kunde: [
    'Name',
    'Kurzname',
    'Zusatz',
    'Straße',
    'PLZ',
    'Ort',
    'Nummer',
    'E-Mail',
    'Telefon',
    'Ansprechpartner',
  ],
  Objekt: ['Name', 'Nummer', 'Straße', 'PLZ', 'Ort'],
  Firma: ['Name', 'Straße', 'PLZ', 'Ort', 'Telefon', 'E-Mail', 'Geschäftsführer'],
  Dokument: ['Datum', 'Erstelldatum', 'Unterschriftsdatum', 'Frist', 'Ort', 'Nummer', 'Signatur'],
  Vertrag: ['Datum', 'Beginn', 'Ende', 'Befristung bisher', 'Freistellung ab', 'Rückgabe bis'],
  Neu: ['Wochenstunden', 'Stundenlohn', 'Monatsgehalt', 'Lohngruppe', 'Einsatzort', 'Tätigkeit'],
};

/** Beschreibung der Datums-/Vertragsplatzhalter (Ausfüll-Seite, Einstellungen). */
export const PLACEHOLDER_HINT: Record<string, string> = {
  'Dokument.Datum': 'Datum des Schreibens (Briefkopf) – Standard heute',
  'Dokument.Erstelldatum': 'Erstelldatum – Standard heute',
  'Dokument.Unterschriftsdatum': '„<Ort>, den …“ über der Unterschrift – Standard heute',
  'Dokument.Frist': 'Frist für die Rücksendung – Standard heute + 14 Tage',
  'Vertrag.Datum': 'Datum des bestehenden Arbeitsvertrags – Standard Eintrittsdatum',
  'Vertrag.Beginn': 'gilt ab / Beginn – Standard 1. des Folgemonats',
  'Vertrag.Ende': 'Ende / befristet bis / Kündigung zum',
  'Neu.Wochenstunden': 'neue Wochenstunden',
  'Neu.Stundenlohn': 'neuer Stundenlohn (ohne €)',
  'Neu.Monatsgehalt': 'neues Bruttogehalt (ohne €)',
};

/** Platzhalter mit Datum (Ausfüll-Seite zeigt eine Datumsauswahl). */
export const isDateKey = (k: string) =>
  /(datum|beginn|ende|frist|bisher| ab| bis| am)$/i.test(k) && !/^Neu\./.test(k);

const xmlEsc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const xmlUnesc = (s: string) =>
  s.replace(
    /&(amp|lt|gt|quot|apos);/g,
    (_, e: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[e]!,
  );

const PH = /\$\{([^}]{1,80})\}/g;

/**
 * Platzhalter in einem WordprocessingML-Teil ersetzen. Word zerteilt Text oft in mehrere <w:t>-Läufe – deshalb je
 * Absatz: Texte der Läufe aneinanderhängen, Platzhalter im Gesamttext finden, Ersatz in den Lauf schreiben, in dem
 * der Platzhalter beginnt (dessen Formatierung gilt), und die übrigen betroffenen Läufe kürzen.
 */
export function fillXml(xml: string, value: (key: string) => string | null, missing: Set<string>): string {
  return xml.replace(/<w:p[ >][\s\S]*?<\/w:p>/g, (para) => {
    const runs: { start: number; end: number; open: string; text: string }[] = [];
    const re = /(<w:t(?:\s[^>]*)?>)([\s\S]*?)<\/w:t>/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(para)))
      runs.push({ start: m.index, end: m.index + m[0].length, open: m[1]!, text: xmlUnesc(m[2]!) });
    if (!runs.length) return para;
    const full = runs.map((r) => r.text).join('');
    if (!full.includes('${')) return para;
    // Zeichenposition → Lauf
    const owner: number[] = [];
    runs.forEach((r, i) => {
      for (let k = 0; k < r.text.length; k++) owner.push(i);
    });
    const newText = runs.map((r) => r.text.split(''));
    const matches = [...full.matchAll(PH)];
    if (!matches.length) return para;
    for (const mm of matches.reverse()) {
      const key = mm[1]!.trim();
      const v = value(key);
      if (v == null) missing.add(key);
      const repl = v ?? '__________';
      const from = mm.index!;
      const to = from + mm[0].length; // exklusiv
      const first = owner[from]!;
      // Positionen innerhalb der Läufe
      let offset = 0;
      const startInRun: number[] = [];
      runs.forEach((r, i) => {
        startInRun[i] = offset;
        offset += r.text.length;
      });
      for (let i = owner[to - 1]!; i >= first; i--) {
        const rs = startInRun[i]!;
        const a = Math.max(from, rs) - rs;
        const b = Math.min(to, rs + runs[i]!.text.length) - rs;
        newText[i]!.splice(a, b - a, ...(i === first ? [repl] : []));
      }
    }
    let out = '';
    let last = 0;
    runs.forEach((r, i) => {
      const t = newText[i]!.join('');
      const open = /xml:space=/.test(r.open) ? r.open : r.open.replace('<w:t', '<w:t xml:space="preserve"');
      out += para.slice(last, r.start) + `${open}${xmlEsc(t)}</w:t>`;
      last = r.end;
    });
    return out + para.slice(last);
  });
}

/** Ersetzt Treffer im Absatztext (auch über mehrere Word-Läufe verteilt); Formatierung des ersten Laufs bleibt. */
export function replaceInParas(xml: string, re: RegExp, repl: (m: RegExpMatchArray) => string): string {
  return xml.replace(/<w:p[ >][\s\S]*?<\/w:p>/g, (para) => {
    const runs: { start: number; end: number; open: string; text: string }[] = [];
    const rr = /(<w:t(?:\s[^>]*)?>)([\s\S]*?)<\/w:t>/g;
    let m: RegExpExecArray | null;
    while ((m = rr.exec(para)))
      runs.push({ start: m.index, end: m.index + m[0].length, open: m[1]!, text: xmlUnesc(m[2]!) });
    if (!runs.length) return para;
    const full = runs.map((r) => r.text).join('');
    const matches = [
      ...full.matchAll(new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g')),
    ];
    if (!matches.length) return para;
    const owner: number[] = [];
    const startInRun: number[] = [];
    let offset = 0;
    runs.forEach((r, i) => {
      startInRun[i] = offset;
      offset += r.text.length;
      for (let k = 0; k < r.text.length; k++) owner.push(i);
    });
    const newText = runs.map((r) => r.text.split(''));
    for (const mm of matches.reverse()) {
      const from = mm.index!;
      const to = from + mm[0].length;
      if (to <= from) continue;
      const first = owner[from]!;
      for (let i = owner[to - 1]!; i >= first; i--) {
        const rs = startInRun[i]!;
        const a = Math.max(from, rs) - rs;
        const b = Math.min(to, rs + runs[i]!.text.length) - rs;
        newText[i]!.splice(a, b - a, ...(i === first ? [repl(mm)] : []));
      }
    }
    let out = '';
    let last = 0;
    runs.forEach((r, i) => {
      const open = /xml:space=/.test(r.open) ? r.open : r.open.replace('<w:t', '<w:t xml:space="preserve"');
      out += para.slice(last, r.start) + `${open}${xmlEsc(newText[i]!.join(''))}</w:t>`;
      last = r.end;
    });
    return out + para.slice(last);
  });
}

/** +49 8105 774383-0 → 08105 774383-0 (Vorlagen schreiben die Nummer national). */
export function nationalPhone(p: string): string {
  return p
    .trim()
    .replace(/^\+49\s*\(0\)\s*/, '0')
    .replace(/^\+49\s*/, '0');
}

/**
 * Alte Büroanschrift (Würmtalstr. 10, 81375 München, Tel. 089 63855496, Fax 089 99753096) steht in vielen hochgeladenen
 * Word-Vorlagen als fester Text. Beim Erzeugen wird sie durch die Firmendaten ersetzt (Umzug nach Gilching, Ahmed 07.12.).
 * Die Fax-Angabe entfällt.
 */
export function replaceOldAddress(
  xml: string,
  co: { street: string; postalCode: string; city: string; phone: string },
): string {
  // Ziffern mit beliebigen Trennzeichen (089/638 554-96, +49 (0)89 63 85 54 96 …)
  const digits = (d: string) => d.split('').join('[\\s./-]*');
  const area = '(?:\\+\\s*49[\\s/()-]*(?:0[\\s)/-]*)?|0)[\\s/()-]*' + digits('89') + '[\\s/)-]*';
  const tel = area + digits('63855496');
  const fax = area + digits('99753096');
  // Prüfung auf den reinen Text: Word teilt Wörter oft auf mehrere Läufe („Würm“ | „talstr. 10“)
  const plain = xml.replace(/<[^>]+>/g, '');
  if (
    !new RegExp(`W(ü|ue|u)rmtal|8\\s*1\\s*3\\s*7\\s*5|${digits('63855496')}|${digits('99753096')}`, 'i').test(
      plain,
    )
  )
    return xml;
  let x = replaceInParas(xml, /W(?:ü|ue|u)rmtal[\s-]*(?:stra(?:ß|ss)e|str\.?)\s*10\b/gi, () => co.street);
  x = replaceInParas(
    x,
    /(?:D[\s-]*)?81375[\s,]*M(?:ü|ue|u)nchen(?:[\s-]+Sendling)?/gi,
    () => `${co.postalCode} ${co.city}`,
  );
  x = replaceInParas(x, new RegExp(`\\s*(?:[·|,;]\\s*)?(?:Tele)?fax\\.?\\s*:?\\s*${fax}`, 'gi'), () => '');
  if (co.phone) x = replaceInParas(x, new RegExp(tel, 'g'), () => nationalPhone(co.phone));
  return x;
}

/** „München, den …“ / „München, im …“ als fester Text → Ort laut Firmendaten (Büro jetzt Gilching, Ahmed 24.12.). */
export function replaceOldPlace(xml: string, city: string): string {
  if (!city || /^m(ü|ue)nchen$/i.test(city.trim())) return xml;
  return replaceInParas(xml, /M(?:ü|ue)nchen(?=,\s*(?:den|am|im)\b|,\s*\d)/g, () => city);
}

const PART = /^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/;

/** Ausgefüllte .docx; `missing` = Platzhalter ohne Wert (werden als Linie ausgegeben). */
/**
 * Word-Datumsfelder (DATE, PRINTDATE …) zeigen beim Öffnen immer das heutige Datum – ein Vertrag hätte nächste Woche
 * ein anderes Datum. Deshalb werden sie beim Erzeugen durch das feste Dokumentdatum ersetzt.
 */
export function freezeDateFields(xml: string, date: string): string {
  const run = (m: string) => {
    const rPr = (/<w:rPr>[\s\S]*?<\/w:rPr>/.exec(m) ?? [''])[0];
    return `<w:r>${rPr}<w:t xml:space="preserve">${xmlEsc(date)}</w:t></w:r>`;
  };
  return xml
    .replace(
      /<w:r>(?:(?!<\/w:r>)[\s\S])*?<w:fldChar w:fldCharType="begin"\/><\/w:r>((?:(?!fldCharType="end")[\s\S])*?)<w:r>(?:(?!<\/w:r>)[\s\S])*?<w:fldChar w:fldCharType="end"\/><\/w:r>/g,
      (m, inner: string) =>
        /<w:instrText[^>]*>\s*(DATE|CREATEDATE|PRINTDATE|SAVEDATE|TIME)\b/.test(inner) ? run(m) : m,
    )
    .replace(
      /<w:fldSimple [^>]*w:instr="\s*(?:DATE|CREATEDATE|PRINTDATE|SAVEDATE|TIME)\b[^"]*"[^>]*>[\s\S]*?<\/w:fldSimple>/g,
      run,
    );
}

export function fillDocx(
  bytes: Uint8Array,
  value: (key: string) => string | null,
  docDate?: string,
  form?: { boxes: Record<number, boolean>; blanks: Record<number, string>; cells?: Record<number, string> },
  person?: { gender: Gender | null; salaried?: boolean },
) {
  const files = unzipSync(bytes);
  if (!files['word/document.xml']) throw new BusinessError('Keine Word-Datei (.docx)');
  const missing = new Set<string>();
  for (const name of Object.keys(files)) {
    if (!PART.test(name)) continue;
    let xml = strFromU8(files[name]!);
    // Kästchen/Lücken zuerst auf der unveränderten Datei – genau wie auf der Ausfüll-Seite gezählt
    if (form && name === 'word/document.xml') xml = applyFormFields(xml, form.boxes, form.blanks, form.cells);
    if (docDate) xml = freezeDateFields(xml, docDate);
    // Mitarbeiter-Dokument: „Arbeitnehmer/in“ passend zur Anrede, Unterschriftsfeld der Person hinterlegt
    if (person?.salaried) xml = salaryClause(xml);
    if (person?.gender) xml = genderizeXml(xml, person.gender);
    if (person && name === 'word/document.xml') xml = markEmployeeSignature(xml);
    const street = value('Firma.Straße');
    if (street)
      xml = replaceOldAddress(xml, {
        street,
        postalCode: value('Firma.PLZ') ?? '',
        city: value('Firma.Ort') ?? '',
        phone: value('Firma.Telefon') ?? '',
      });
    xml = replaceOldPlace(xml, value('Firma.Ort') ?? '');
    files[name] = strToU8(fillXml(xml, value, missing));
  }
  return { data: zipSync(files, { level: 6 }), missing: [...missing] };
}

/** Kästchen und Lücken der Vorlage (Hauptteil) für die Ausfüll-Seite. */
export function formFieldsOfDocx(bytes: Uint8Array): FormField[] {
  const xml = unzipSync(bytes)['word/document.xml'];
  return xml ? formFieldsOf(strFromU8(xml)) : [];
}

export async function templateFormFields(cfg: UploadConfig, storagePath: string) {
  return formFieldsOfDocx(await readFile(filePath(cfg, { storage_path: storagePath } as FileRow)));
}

export function placeholdersOf(bytes: Uint8Array): string[] {
  const files = unzipSync(bytes);
  const out = new Set<string>();
  for (const name of Object.keys(files)) {
    if (!PART.test(name)) continue;
    const text = strFromU8(files[name]!)
      .replace(/<\/w:p>/g, '\n')
      .replace(/<[^>]+>/g, '');
    for (const m of xmlUnesc(text).matchAll(PH)) out.add(m[1]!.trim());
  }
  return [...out].sort();
}

// ------------------------------------------------------------------ Import (einzeln oder ZIP)

const UMLAUT: [RegExp, string][] = [
  [/Ueberlassung/g, 'Überlassung'],
  [/ueberlassung/g, 'überlassung'],
  [/Uebergabe/g, 'Übergabe'],
  [/uebergabe/g, 'übergabe'],
  [/Uebernahme/g, 'Übernahme'],
  [/uebertragung/g, 'übertragung'],
  [/Kuendigung/g, 'Kündigung'],
  [/Schluessel/g, 'Schlüssel'],
  [/Fuehrerschein/g, 'Führerschein'],
  [/Beschaeftigung/g, 'Beschäftigung'],
  [/Verlaengerung/g, 'Verlängerung'],
  [/verlaengerung/g, 'verlängerung'],
  [/Bestaetigung/g, 'Bestätigung'],
  [/bestaetigung/g, 'bestätigung'],
];

/** „VD-AV-2026-V2_Arbeitsvertrag-Reinigungskraft.docx“ → Code „VD-AV-2026-V2“, Name „Arbeitsvertrag Reinigungskraft“. */
export function nameFromFile(file: string): { code: string | null; name: string } {
  const base = file
    .split('/')
    .pop()!
    .replace(/\.docx$/i, '');
  const m = /^(VD-[A-Za-z0-9-]+?)_(.+)$/.exec(base);
  let name = (m ? m[2]! : base.replace(/^VD-/, '').replace(/-20\d\d-V\d+$/, '')).replace(/[-_]+/g, ' ');
  for (const [re, r] of UMLAUT) name = name.replace(re, r);
  return { code: m ? m[1]! : base.startsWith('VD-') ? base : null, name: name.trim() };
}

/** Ablage-Kategorie wie in der Fortytools-Anleitung (Dokumenttypen). */
export function categoryFor(code: string | null, name: string, audience: Audience): string {
  const c = `${code ?? ''} ${name}`.toUpperCase();
  if (audience === 'mitarbeiter') {
    // Personalakte hat nur noch wenige Kategorien (employeeDocCategory): Vertrag & Änderungen, Personalunterlagen …
    if (/UW-|UNTERWEISUNG|BELEHRUNG/.test(c)) return 'Unterweisung';
    if (/NU-KL|ARBEITSKLEIDUNG/.test(c)) return 'Arbeitskleidung';
    if (/SP-|SCHLÜSSEL/.test(c)) return 'Schlüssel';
    if (
      /(^| )VD-AV|ARBEITSVERTRAG|ZV-|ZUSATZVEREINBARUNG|NACHTRAG|VERLÄNGERUNG|VERLAENGERUNG|BEFRISTUNG|AUF-|AUFHEBUNG|KUE-|KÜNDIGUNG|ABMAHNUNG|NU-|ÜBERLASSUNG|DIENSTFAHRZEUG|TANKKARTE|BETRIEBSEIGENTUM/.test(
        c,
      )
    )
      return 'Arbeitsvertrag';
    return 'Personalunterlagen';
  }
  if (audience === 'objekt') {
    if (/ÜBERNAHME|BEGEHUNG/.test(c)) return 'Objektübernahme';
    return 'Sonstiges';
  }
  if (audience === 'kunde') return /AUE-|ÜBERLASSUNG/.test(c) ? 'Vertrag' : 'Schriftverkehr';
  return 'Verträge';
}

function audienceFor(path: string, placeholders: string[]): Audience {
  if (placeholders.some((p) => p.startsWith('Mitarbeiter.'))) return 'mitarbeiter';
  if (placeholders.some((p) => p.startsWith('Objekt.'))) return 'objekt';
  if (placeholders.some((p) => p.startsWith('Kunde.'))) return 'kunde';
  const p = path.toLowerCase();
  if (/objekt/.test(p)) return 'objekt';
  if (/kunde|überlassung|ueberlassung|aue-/.test(p)) return 'kunde';
  if (/nachunternehmer|lieferant/.test(p)) return 'nachunternehmer';
  return 'mitarbeiter';
}

export interface ImportResult {
  created: string[];
  existing: string[];
  skipped: string[];
  /** ältere Fassungen (gleicher Code ohne „-Vn“), die durch die neue ersetzt und deaktiviert wurden */
  replaced: string[];
}

/** .docx einzeln oder ZIP (Ordnerstruktur wie die Fortytools-Vorlagen) übernehmen. Gleiche Datei = nichts doppelt. */
export async function importWordTemplates(
  sql: Sql,
  cfg: UploadConfig,
  uploads: { name: string; data: Uint8Array }[],
  actor: string,
): Promise<ImportResult> {
  const docs: { path: string; data: Uint8Array }[] = [];
  for (const u of uploads) {
    if (/\.zip$/i.test(u.name)) {
      let entries: Record<string, Uint8Array>;
      try {
        entries = unzipSync(u.data);
      } catch {
        throw new BusinessError(`${u.name}: ZIP-Datei lässt sich nicht öffnen`);
      }
      for (const [path, data] of Object.entries(entries))
        if (/\.docx$/i.test(path) && !/(^|\/)(\._|__MACOSX|~\$)/.test(path) && data.length)
          docs.push({ path, data });
    } else if (/\.docx$/i.test(u.name)) docs.push({ path: u.name, data: u.data });
    else
      throw new BusinessError(
        `${u.name}: bitte .docx oder .zip hochladen (alte .doc-Dateien vorher in Word als .docx speichern)`,
      );
  }
  const res: ImportResult = { created: [], existing: [], skipped: [], replaced: [] };
  for (const d of docs) {
    const file = d.path.split('/').pop()!;
    if (/ANLEITUNG/i.test(file)) {
      res.skipped.push(file);
      continue;
    }
    let ph: string[];
    try {
      ph = placeholdersOf(d.data);
    } catch {
      res.skipped.push(file);
      continue;
    }
    const sha = createHash('sha256').update(d.data).digest('hex');
    const [dup] = await sql`select 1 from app.word_templates where sha256 = ${sha}`;
    if (dup) {
      res.existing.push(file);
      continue;
    }
    const { code, name } = nameFromFile(file);
    const audience = audienceFor(d.path, ph);
    const id = randomUUID();
    const f = await storeFile(
      sql,
      cfg,
      {
        id: randomUUID(),
        name: file,
        type: DOCX,
        data: d.data,
        link: { type: 'word_template', id },
        category: null,
      },
      actor,
    );
    await sql`insert into app.word_templates (id, code, name, audience, category, file_id, sha256, placeholders, created_by)
              values (${id}, ${code}, ${name}, ${audience}, ${categoryFor(code, name, audience)}, ${f.id}, ${sha},
                      ${ph}, ${actor}) on conflict (sha256) do nothing`;
    res.created.push(name);
    // neue Fassung (z. B. VD-AV-2026-V3 statt -V2): ältere Fassung wird gelöscht (Ahmed 11.10.), die Datei bleibt im Archiv
    if (code) {
      const old = await dropTemplates(
        sql,
        sql`id <> ${id} and audience = ${audience}
            and regexp_replace(code, '-V[0-9]+$', '') = ${code.replace(/-V\d+$/, '')}`,
      );
      res.replaced.push(...old.map((o) => o.name));
    }
  }
  // Vorlagen ohne Nachfolger, die nicht mehr verwendet werden (Ahmed 10.10.: keine Befristungen mehr; Anwesenheitsliste
  // kommt aus der App) – mit dem Paket ab V5 löschen
  if (docs.some((d) => /-V([5-9]|\d{2,})[_.]/.test(d.path.split('/').pop() ?? ''))) {
    const gone = await dropTemplates(sql, sql`regexp_replace(code, '-V[0-9]+$', '') = any(${RETIRED_CODES})`);
    res.replaced.push(...gone.map((g) => g.name));
  }
  return res;
}

/** Löscht Vorlagen samt Datei-Verknüpfung; die Datei selbst bleibt write-once im Archiv. */
async function dropTemplates(sql: Sql, where: ReturnType<Sql>) {
  const gone = await sql<{ id: string; name: string }[]>`
    delete from app.word_templates where ${where} returning id, name`;
  if (gone.length)
    await sql`delete from app.file_links where entity_type = 'word_template' and entity_id = any(${gone.map((g) => g.id)})`;
  return gone;
}

/** Vorlagen-Codes (ohne „-Vn“), die mit dem Paket V5 entfallen */
export const RETIRED_CODES = ['VD-VB-2026', 'VD-ANS-BV-2026', 'VD-ANW-2026', 'VD-ANW-2027'];

export async function listWordTemplates(sql: Sql, audience?: Audience, all = false) {
  return sql<WordTemplate[]>`
    select * from app.word_templates
     where ${audience ? sql`audience = ${audience}` : sql`true`} and ${all ? sql`true` : sql`active`}
     order by audience, name`;
}

export async function updateWordTemplate(
  sql: Sql,
  id: string,
  p: { name: string; audience: Audience; category: string; active: boolean },
) {
  if (!p.name.trim()) throw new BusinessError('Name fehlt');
  if (!(p.audience in AUDIENCE_LABEL)) throw new BusinessError('Zielgruppe ungültig');
  await sql`update app.word_templates set name = ${p.name.trim()}, audience = ${p.audience},
              category = ${p.category.trim() || 'Sonstiges'}, active = ${p.active} where id = ${id}`;
}

// ------------------------------------------------------------------ Ausfüllen

const de = (d: string | null | undefined) => (d ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : '');
/** Betrag ohne Währungszeichen – die Vorlagen schreiben „EUR“ bzw. „€“ selbst dahinter. */
const numDe = (c: bigint | number) =>
  (Number(c) / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

async function companyValues(sql: Sql) {
  const [co] = await sql<
    {
      legal_name: string;
      street: string;
      postal_code: string;
      city: string;
      phone: string | null;
      email: string | null;
      managing_director: string | null;
      aue_permit_date: string | null;
      aue_permit_file_no: string | null;
      aue_permit_authority: string | null;
      aue_permit_valid_until: string | null;
      aue_permit_unlimited: boolean | null;
    }[]
  >`select legal_name, street, postal_code, city, phone, email, managing_director, aue_permit_date, aue_permit_file_no,
           aue_permit_authority, aue_permit_valid_until, aue_permit_unlimited
      from app.company where id = 1`;
  const de = (d: string | null | undefined) => (d ? d.split('-').reverse().join('.') : '');
  return {
    'Firma.Name': co?.legal_name ?? '',
    'Firma.Straße': co?.street ?? '',
    'Firma.PLZ': co?.postal_code ?? '',
    'Firma.Ort': co?.city ?? '',
    'Firma.Telefon': co?.phone ?? '',
    'Firma.E-Mail': co?.email ?? '',
    'Firma.Geschäftsführer': co?.managing_director ?? '',
    // Erlaubnis zur Arbeitnehmerüberlassung (Einstellungen → Firmendaten)
    'Firma.AÜ_Erlaubnis_Datum': de(co?.aue_permit_date),
    'Firma.AÜ_Erlaubnis_Aktenzeichen': co?.aue_permit_file_no ?? '',
    'Firma.AÜ_Erlaubnis_Behörde': co?.aue_permit_authority || 'die Bundesagentur für Arbeit',
    'Firma.AÜ_Erlaubnis_gültig_bis': co?.aue_permit_unlimited
      ? 'unbefristet'
      : de(co?.aue_permit_valid_until),
  };
}

const EMPLOYMENT: Record<string, string> = {
  vollzeit: 'Vollzeit',
  teilzeit: 'Teilzeit',
  minijob: 'Minijob',
  werkstudent: 'Werkstudent',
  aushilfe: 'Aushilfe',
};

async function employeeValues(
  sql: Sql,
  id: string,
): Promise<{ v: Record<string, string>; notes: string[]; salaried: boolean }> {
  const [e] = await sql<
    {
      salutation: string | null;
      first_name: string;
      last_name: string;
      personnel_no: string;
      entry_date: string;
      exit_date: string | null;
      weekly_hours: string | null;
      employment_type: string;
      phone: string | null;
      mobile: string | null;
      email: string | null;
      street: string | null;
      postal_code: string | null;
      city: string | null;
      birth_date: string | null;
      monthly_salary_cents: bigint | null;
      pay_model: string | null;
      hourly_wage_cents: bigint | null;
      level_wage_cents: bigint | null;
      wage_level: string | null;
      days_per_week: string | null;
      days_auto: boolean;
      nationality: string | null;
      birth_place: string | null;
      marital_status: string | null;
      tax_id: string | null;
      social_security_no: string | null;
      health_insurance: string | null;
      iban: string | null;
      tags: string[] | null;
    }[]
  >`
    select e.salutation, e.first_name, e.last_name, e.personnel_no, e.entry_date::text, e.exit_date::text,
           e.weekly_hours::text, e.employment_type, e.phone, e.mobile, e.email,
           p.street, p.postal_code, p.city, p.birth_date::text, e.monthly_salary_cents, p.nationality,
           e.days_per_week::text, e.days_auto, p.birth_place, p.marital_status, p.tax_id, p.social_security_no,
           p.health_insurance, p.iban, e.tags,
           e.pay_model, e.hourly_wage_cents,
           (select w.name from app.wage_levels w where w.id = e.wage_level_id and e.pay_model is distinct from 'individuell') as wage_level,
           (select w.hourly_wage_cents from app.wage_levels w where w.id = e.wage_level_id) as level_wage_cents
      from app.employees e left join app.employee_private p on p.employee_id = e.id where e.id = ${id}`;
  if (!e) throw new BusinessError('Mitarbeiter nicht gefunden');
  // Arbeitstage wie der Urlaub im System: automatisch aus der Einsatzplanung (nächste 3 Monate), sonst Stammdaten
  const today = todayBerlin();
  const planned = e.days_auto ? await plannedDaysPerWeek(sql, id, today, addDays(today, 90)) : null;
  const workDays = planned ?? (e.days_per_week ? Number(e.days_per_week) : null);
  const sites = await sql<{ name: string; manager: string | null; place: string }[]>`
    select s.name, concat_ws(', ', s.name, nullif(trim(s.street), ''), nullif(trim(concat_ws(' ', s.postal_code, s.city)), '')) as place,
           (select concat_ws(' · ', mc.name, mc.phone) from app.manager_contacts mc
                     where mc.user_id = s.manager_user_id) as manager
      from app.employee_sites es join app.sites s on s.id = es.site_id
     where es.employee_id = ${id} and s.active order by s.name`;
  // Einsatz in Schulobjekten (Anlage 3 ja/nein): zugeordnete oder laufend/künftig eingeplante Objekte
  const [school] = await sql<{ any: boolean; school: boolean }[]>`
    select count(*) > 0 as any, coalesce(bool_or(s.school_closure), false) as school
      from app.sites s
     where s.active and s.id in (
       select site_id from app.employee_sites where employee_id = ${id}
       union select site_id from app.shift_plans
              where employee_id = ${id} and (valid_until is null or valid_until >= current_date))`;
  // dynamisch: absences.ts hängt (über Abwesenheiten/Einsätze) indirekt an diesem Modul
  const { leaveBalance } = await import('./absences.js');
  const rest = await leaveBalance(sql, id, Number(todayBerlin().slice(0, 4)))
    .then((b) => `${String(b.rest).replace('.', ',')} Tage`)
    .catch(() => '');
  const tags = (e.tags ?? []).map((t) => t.toLowerCase());
  const job = tags.includes('objektleitung')
    ? 'Objektleitung'
    : tags.some((t) => t.startsWith('vorarbeit'))
      ? 'Vorarbeiter/in'
      : tags.some((t) => t.startsWith('glas'))
        ? 'Glas- und Gebäudereinigung'
        : 'Reinigungskraft';
  const hours = e.weekly_hours ? String(Number(e.weekly_hours)).replace('.', ',') : '';
  // Vergütung je Vergütungsart (Ahmed 10.10.: „Gehalt/Stundenlohn wird nicht übernommen“ – bei Mitarbeitenden ohne
  // hinterlegte Vergütung blieb das Feld leer, bei Stundenlöhnern stand der Stundenlohn als Monatsgehalt im OL-Vertrag)
  const notes: string[] = [];
  const weekly = e.weekly_hours ? Number(e.weekly_hours) : 0;
  let hourly: bigint | null =
    e.pay_model === 'individuell'
      ? e.hourly_wage_cents
      : e.pay_model === 'tarif'
        ? e.level_wage_cents
        : e.pay_model === 'festgehalt'
          ? null
          : (e.hourly_wage_cents ?? e.level_wage_cents);
  let level = e.wage_level;
  let monthly: bigint | null = e.pay_model === 'festgehalt' ? e.monthly_salary_cents : null;
  if (e.pay_model === 'festgehalt' && monthly != null && weekly > 0) {
    // Stundensatz wie in Nachkalkulation/Mindestlohn-Prüfung: Gehalt ÷ 4,33 ÷ Wochenstunden
    hourly = BigInt(Math.round(Number(monthly) / 4.33 / weekly));
    notes.push(
      `Festgehalt: Im Arbeitsvertrag steht das Monatsgehalt statt eines Stundenlohns. Umgerechnet ${numDe(hourly)} €/Std. (Gehalt ÷ 4,33 ÷ Wochenstunden) – muss mindestens dem Branchen-Mindestlohn entsprechen.`,
    );
  }
  if (hourly == null && e.pay_model !== 'festgehalt') {
    const [low] = await sql<{ name: string; hourly_wage_cents: bigint }[]>`
      select name, hourly_wage_cents from app.wage_levels where active order by hourly_wage_cents limit 1`;
    if (low) {
      hourly = low.hourly_wage_cents;
      level = low.name;
      notes.push(
        `Beim Mitarbeiter ist keine Vergütung hinterlegt – vorbelegt mit ${low.name} (${numDe(low.hourly_wage_cents)} €/Std.). Bitte prüfen und in den Stammdaten nachtragen.`,
      );
    } else notes.push('Beim Mitarbeiter ist keine Vergütung hinterlegt – Lohn bitte unten eintragen.');
  }
  if (monthly == null && hourly != null && weekly > 0) {
    // Monat = Wochenstunden × 4,33 (wie Soll/Arbeitszeitkonto)
    monthly = BigInt(Math.round(Number(hourly) * weekly * 4.33));
    notes.push(
      'Monatsgehalt aus Stundenlohn × Wochenstunden × 4,33 errechnet (nur für Verträge mit Monatsgehalt).',
    );
  }
  if (!weekly && e.employment_type !== 'minijob') notes.push('Wochenstunden fehlen in den Stammdaten.');
  const wage = hourly != null ? numDe(hourly) : '';
  const salary = monthly != null ? numDe(monthly) : '';
  const v = {
    'Mitarbeiter.Anrede': e.salutation ?? '',
    // Briefanrede passend zur Anrede (sonst neutral mit vollem Namen)
    'Mitarbeiter.Briefanrede': personGreeting(e).replace(/,$/, ''),
    'Mitarbeiter.Vorname': e.first_name,
    'Mitarbeiter.Nachname': e.last_name,
    'Mitarbeiter.Straße': e.street ?? '',
    'Mitarbeiter.PLZ': e.postal_code ?? '',
    'Mitarbeiter.Ort': e.city ?? '',
    'Mitarbeiter.Personalnummer': e.personnel_no,
    'Mitarbeiter.Geburtsdatum': de(e.birth_date),
    'Mitarbeiter.Eintrittsdatum': de(e.entry_date),
    'Mitarbeiter.Austrittsdatum': de(e.exit_date),
    'Mitarbeiter.Staatsangehörigkeit': e.nationality ?? '',
    'Mitarbeiter.Wochenstunden': hours,
    // Beträge ohne „€“ (die Vorlage schreibt „EUR“ dahinter); Gehalt = Monatsgehalt, sonst Stundenlohn
    'Mitarbeiter.Gehalt': salary,
    'Mitarbeiter.Monatsgehalt': salary,
    'Mitarbeiter.Stundenlohn': wage,
    'Mitarbeiter.Lohngruppe': level ?? '',
    // Urlaub laut Rahmentarifvertrag: 30 Tage bei 5-Tage-Woche, anteilig nach Arbeitstagen
    'Mitarbeiter.Urlaubstage': String(leaveDaysForWeek(workDays ?? 5)).replace('.', ','),
    'Mitarbeiter.Arbeitstage': workDays ? String(workDays).replace('.', ',') : '',
    // nur intern für die Ausfüll-Seite: woher die Arbeitstage stammen
    'Mitarbeiter.ArbeitstageQuelle': planned !== null ? 'plan' : e.days_per_week ? 'stamm' : '',
    'Mitarbeiter.Beschäftigungsart': EMPLOYMENT[e.employment_type] ?? e.employment_type,
    'Mitarbeiter.Objekte': sites.map((s) => s.name).join(', '),
    // nur intern für Kästchen-Vorbelegung: 'ja' / 'nein' / '' (noch kein Objekt bekannt)
    'Mitarbeiter.Schulobjekt': school?.any ? (school.school ? 'ja' : 'nein') : '',
    // Unterweisung: Objekt auswählbar (Ausfüll-Seite), bei genau einem Objekt vorbelegt, sonst offen zum Nachtragen
    'Unterweisung.Objekt': sites.length === 1 ? sites[0]!.place : '',
    'Mitarbeiter.Einsatzgebiet': sites.map((s) => s.name).join(', '),
    'Mitarbeiter.Telefon': e.mobile ?? e.phone ?? '',
    'Mitarbeiter.E-Mail': e.email ?? '',
    // für Felder neben Beschriftungen (Personalstammblatt usw.; Personalakte nur Admin/Personal)
    'Mitarbeiter.Geburtsort': e.birth_place ?? '',
    'Mitarbeiter.Familienstand': e.marital_status ?? '',
    'Mitarbeiter.SV-Nummer': e.social_security_no ?? '',
    'Mitarbeiter.Steuer-ID': e.tax_id ?? '',
    'Mitarbeiter.Krankenkasse': e.health_insurance ?? '',
    'Mitarbeiter.IBAN': (e.iban ?? '').replace(/(.{4})(?=.)/g, '$1 '),
    'Mitarbeiter.Tätigkeit': job,
    'Mitarbeiter.Objektleitung': [...new Set(sites.map((s) => s.manager).filter(Boolean))].join(', '),
    'Mitarbeiter.Resturlaub': rest,
  };
  return { v, notes, salaried: e.pay_model === 'festgehalt' };
}

async function customerValues(sql: Sql, id: string): Promise<Record<string, string>> {
  const [c] = await sql<
    {
      name: string;
      name2: string | null;
      street: string;
      postal_code: string;
      city: string;
      customer_no: string;
      contact_name: string | null;
      contact_email: string | null;
      contact_phone: string | null;
      invoice_emails: string[];
    }[]
  >`select name, name2, street, postal_code, city, customer_no, contact_name, contact_email, contact_phone, invoice_emails
      from app.customers where id = ${id}`;
  if (!c) throw new BusinessError('Kunde nicht gefunden');
  return {
    'Kunde.Name': c.name,
    'Kunde.Kurzname': c.name,
    'Kunde.Zusatz': c.name2 ?? '',
    'Kunde.Straße': c.street,
    'Kunde.PLZ': c.postal_code,
    'Kunde.Ort': c.city,
    'Kunde.Nummer': c.customer_no,
    'Kunde.E-Mail': c.contact_email ?? c.invoice_emails[0] ?? '',
    'Kunde.Telefon': c.contact_phone ?? '',
    'Kunde.Ansprechpartner': c.contact_name ?? '',
    // „Sehr geehrte Frau …“ aus dem Ansprechpartner (Anrede notfalls aus den Kontakten), sonst „Damen und Herren“
    'Kunde.Briefanrede': (await customerGreeting(sql, id, c.contact_name)).replace(/,$/, ''),
  };
}

async function siteValues(sql: Sql, id: string): Promise<{ v: Record<string, string>; customerId: string }> {
  const [s] = await sql<
    {
      name: string;
      site_no: string;
      street: string | null;
      postal_code: string | null;
      city: string | null;
      customer_id: string;
      manager: string | null;
    }[]
  >`select name, site_no, street, postal_code, city, customer_id,
           (select concat_ws(' · ', mc.name, mc.phone) from app.manager_contacts mc where mc.user_id = s.manager_user_id) as manager
      from app.sites s where id = ${id}`;
  if (!s) throw new BusinessError('Objekt nicht gefunden');
  return {
    customerId: s.customer_id,
    v: {
      'Objekt.Name': s.name,
      'Objekt.Nummer': s.site_no,
      'Objekt.Straße': s.street ?? '',
      'Objekt.PLZ': s.postal_code ?? '',
      'Objekt.Ort': s.city ?? '',
      'Objekt.Objektleitung': s.manager ?? '',
    },
  };
}

export type WordTarget = { type: 'employee' | 'customer' | 'site'; id: string };

async function loadTemplate(sql: Sql, templateId: string, target: WordTarget) {
  const [t] = await sql<(WordTemplate & { storage_path: string })[]>`
    select t.*, f.storage_path from app.word_templates t join app.files f on f.id = t.file_id where t.id = ${templateId}`;
  if (!t) throw new BusinessError('Vorlage nicht gefunden');
  const want: Record<WordTarget['type'], Audience[]> = {
    employee: ['mitarbeiter'],
    customer: ['kunde'],
    site: ['objekt', 'kunde'],
  };
  if (!want[target.type].includes(t.audience))
    throw new BusinessError(
      `Diese Vorlage ist für ${AUDIENCE_LABEL[t.audience]}, nicht für diesen Datensatz`,
    );
  return t;
}

const isoAdd = (iso: string, days: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const firstOfNextMonth = (iso: string) => {
  const d = new Date(`${iso.slice(0, 7)}-01T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + 1);
  return d.toISOString().slice(0, 10);
};

/**
 * Vorbelegung aller Platzhalter (Ausfüll-Seite): Werte aus Firma, Mitarbeiter/Kunde/Objekt und sinnvolle Daten
 * (heute, 1. des Folgemonats …). Datumswerte als TT.MM.JJJJ.
 */
export async function templateValues(
  sql: Sql,
  target: WordTarget,
  p: { actorName: string; fileId: string },
): Promise<{ values: Record<string, string>; suffix: string; notes: string[]; salaried: boolean }> {
  const today = todayBerlin();
  let notes: string[] = [];
  let salaried = false;
  let values: Record<string, string> = {
    ...(await companyValues(sql)),
    'Dokument.Datum': de(today),
    'Dokument.Erstelldatum': de(today),
    'Dokument.Unterschriftsdatum': de(today),
    'Unterweisung.Datum': de(today),
    'Dokument.Frist': de(isoAdd(today, 14)),
    'Dokument.Ort': (await companyCity(sql)) || 'Gilching',
    'Dokument.Signatur': p.actorName,
    'Dokument.Nummer': p.fileId.slice(0, 8).toUpperCase(),
    'Vertrag.Beginn': de(firstOfNextMonth(today)),
  };
  let suffix: string;
  if (target.type === 'employee') {
    const r = await employeeValues(sql, target.id);
    const v = r.v;
    notes = r.notes;
    salaried = r.salaried;
    values = { ...values, ...v, 'Vertrag.Datum': v['Mitarbeiter.Eintrittsdatum'] ?? '' };
    if (v['Mitarbeiter.Austrittsdatum']) values['Vertrag.Ende'] = v['Mitarbeiter.Austrittsdatum'];
    suffix = v['Mitarbeiter.Nachname'] ?? '';
  } else if (target.type === 'customer') {
    values = { ...values, ...(await customerValues(sql, target.id)) };
    suffix = values['Kunde.Nummer'] ?? '';
  } else {
    const s = await siteValues(sql, target.id);
    values = { ...values, ...(await customerValues(sql, s.customerId)), ...s.v };
    suffix = values['Objekt.Nummer'] ?? '';
  }
  return { values, suffix, notes, salaried };
}

/** Eingabe der Ausfüll-Seite übernehmen: Datum aus <input type=date> (JJJJ-MM-TT) → TT.MM.JJJJ. */
export function normalizeOverride(key: string, v: string): string {
  const t = v.trim().slice(0, 500);
  return isDateKey(key) && /^\d{4}-\d{2}-\d{2}$/.test(t) ? de(t) : t;
}

/** TT.MM.JJJJ → JJJJ-MM-TT (für die Datumsauswahl). */
export const isoOfDe = (v: string) => {
  const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(v);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
};

/** Arbeitsvertrag (nicht Änderung/Nachtrag): beim Ausfüllen werden die Arbeitstage pro Woche abgefragt (Ahmed 06.11.). */
export const asksWorkDays = (t: { name: string; code?: string | null; audience: string }) =>
  t.audience === 'mitarbeiter' &&
  (/arbeitsvertrag/i.test(t.name) || /^VD-AV-/i.test(t.code ?? '')) &&
  !/änderung|nachtrag|zusatz/i.test(t.name);

/** Arbeitstage-Eingabe „2,5“ → 2.5 (0,5–7 in halben Tagen), sonst null */
export function parseWorkDays(v: string): number | null {
  const n = Number(v.trim().replace(',', '.'));
  return Number.isFinite(n) && n >= 0.5 && n <= 7 && Number.isInteger(n * 2) ? n : null;
}

export async function getTemplateFor(sql: Sql, templateId: string, target: WordTarget) {
  return loadTemplate(sql, templateId, target);
}

/**
 * Vorlage ausfüllen, ohne sie abzulegen (Ahmed 10.10.: Entwürfe aus Word nicht als gespeichertes Dokument zeigen) –
 * die Datei geht direkt als Download an den Browser; in die Akte kommt später der Scan der unterschriebenen Fassung.
 * Das Erstellen wird protokolliert (ohne Datei).
 */
export async function fillWordTemplate(
  sql: Sql,
  cfg: UploadConfig,
  p: {
    templateId: string;
    target: WordTarget;
    fileId: string;
    actorName: string;
    overrides?: Record<string, string>;
    form?: { boxes: Record<number, boolean>; blanks: Record<number, string>; cells?: Record<number, string> };
  },
  actor?: string,
): Promise<{
  name: string;
  data: Uint8Array;
  missing: string[];
  template: { id: string; name: string; category: string };
}> {
  const t = await loadTemplate(sql, p.templateId, p.target);
  const today = todayBerlin();
  const base = await templateValues(sql, p.target, p);
  const values: Record<string, string> = { ...base.values };
  for (const [k, v] of Object.entries(p.overrides ?? {})) values[k] = normalizeOverride(k, v);
  const bytes = await readFile(filePath(cfg, { storage_path: t.storage_path } as FileRow));
  // leere Werte wie fehlende: Linie zum Ausfüllen von Hand; Word-Datumsfelder werden fest
  const { data, missing } = fillDocx(
    bytes,
    (k) => (values[k] ? values[k]! : null),
    values['Dokument.Datum'] || de(today),
    p.form,
    p.target.type === 'employee'
      ? { gender: genderOf(values['Mitarbeiter.Anrede']), salaried: base.salaried }
      : undefined,
  );
  const typ = t.name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
  const suffix = base.suffix;
  const name = `${typ}_${today}${suffix ? `_${suffix.replace(/[^\p{L}\p{N}]+/gu, '-')}` : ''}.docx`;
  // Gegenprobe (Ahmed 23.10.: „es kommen keine Kreuze an“): jedes angekreuzte Kästchen muss im Ergebnis stehen
  const before = formFieldsOfDocx(bytes).filter((f) => f.kind === 'box');
  const after = formFieldsOfDocx(data).filter((f) => f.kind === 'box');
  const wanted = Object.entries(p.form?.boxes ?? {})
    .filter(([, on]) => on)
    .map(([i]) => Number(i));
  const label = (i: number) => before.find((f) => f.index === i)?.label ?? `Kästchen ${i + 1}`;
  const lost = wanted.filter((i) => !after.find((f) => f.index === i)?.checked);
  if (actor)
    await sql`insert into app.audit_log (actor, action, entity, entity_id, details)
              values (${actor}, 'word_template', ${p.target.type}, ${p.target.id},
                      ${sql.json({
                        template: t.name,
                        template_id: t.id,
                        download: name,
                        boxes_on: wanted.map(label),
                        boxes_lost: lost.map(label),
                      })})`;
  if (lost.length)
    throw new BusinessError(
      `Diese Kreuze ließen sich nicht ins Dokument setzen: ${lost.map(label).join(' · ')}. Bitte die Vorlage (Word-Datei) an den Support schicken.`,
    );
  return { name, data, missing, template: { id: t.id, name: t.name, category: t.category } };
}

/**
 * Vorlage ausfüllen und in der Akte ablegen (write-once; für Skripte/Tests). Die Oberfläche lädt nur noch herunter
 * (`fillWordTemplate`). `fileId` → doppelt aufrufen legt nichts doppelt an.
 */
export async function generateFromWordTemplate(
  sql: Sql,
  cfg: UploadConfig,
  p: {
    templateId: string;
    target: WordTarget;
    fileId: string;
    actorName: string;
    overrides?: Record<string, string>;
    /** Kästchen (Index → angekreuzt) und Lücken (Index → Text) der Ausfüll-Seite */
    form?: { boxes: Record<number, boolean>; blanks: Record<number, string>; cells?: Record<number, string> };
  },
  actor: string,
): Promise<{ file: FileRow; missing: string[] }> {
  const [exists] = await sql<FileRow[]>`select * from app.files where id = ${p.fileId}`;
  if (exists) return { file: exists, missing: [] };
  const { name, data, missing, template: t } = await fillWordTemplate(sql, cfg, p);
  const file = await storeFile(
    sql,
    cfg,
    {
      id: p.fileId,
      name,
      type: DOCX,
      data,
      link: p.target,
      // beim Mitarbeiter als Entwurf ablegen: zählt erst der Scan der unterschriebenen Fassung (Ahmed 08.10.)
      category: p.target.type === 'employee' ? 'Entwurf (aus Vorlage)' : t.category,
    },
    actor,
  );
  await sql`insert into app.audit_log (actor, action, entity, entity_id, details)
            values (${actor}, 'word_template', ${p.target.type}, ${p.target.id},
                    ${sql.json({ template: t.name, template_id: t.id, file: file.id })})`;
  return { file, missing };
}

/** Text der Word-Datei (Absätze; Tabellenzellen durch „ · “ getrennt) – für PDFs ohne Word-Programm. */
export function docxText(bytes: Uint8Array): string[] {
  const files = unzipSync(bytes);
  const xml = files['word/document.xml'];
  if (!xml) throw new BusinessError('Keine Word-Datei (.docx)');
  const s = strFromU8(xml)
    .replace(/<w:tab\/>/g, '\t')
    .replace(/<w:br[^>]*\/>/g, '\n')
    .replace(/<\/w:tc>/g, ' · ')
    .replace(/<\/w:p>/g, '\u0001');
  return xmlUnesc(s.replace(/<[^>]+>/g, ''))
    .split('\u0001')
    .map((p) =>
      p
        .replace(/( · )+$/g, '')
        .replace(/[ \t]+/g, ' ')
        .trim(),
    )
    .filter(Boolean);
}

/**
 * Unterweisung/Dokument aus einer eigenen Word-Vorlage als PDF auf dem Briefpapier (Ahmed: „unsere Vorlagen“):
 * Firmen- und Dokumentangaben werden ausgefüllt, Mitarbeiter-Platzhalter bleiben als Linie (ein PDF für alle;
 * Name, Zeitpunkt und Unterschrift stehen auf dem Nachweisblatt je Person). Formatierungen aus Word (Tabellen,
 * Bilder) werden vereinfacht – bei aufwendigen Vorlagen besser als PDF hochladen.
 */
export async function wordTemplatePdf(
  sql: Sql,
  cfg: UploadConfig,
  templateId: string,
): Promise<{ title: string; pdf: Uint8Array; category: string }> {
  const [t] = await sql<(WordTemplate & { storage_path: string })[]>`
    select t.*, f.storage_path from app.word_templates t join app.files f on f.id = t.file_id
     where t.id = ${templateId} and t.audience = 'mitarbeiter'`;
  if (!t) throw new BusinessError('Vorlage nicht gefunden (nur Mitarbeiter-Vorlagen)');
  const today = todayBerlin();
  const values: Record<string, string> = {
    ...(await companyValues(sql)),
    'Dokument.Datum': de(today),
    'Dokument.Erstelldatum': de(today),
    'Dokument.Unterschriftsdatum': de(today),
    'Unterweisung.Datum': de(today),
    'Dokument.Ort': (await companyCity(sql)) || 'Gilching',
  };
  const bytes = await readFile(filePath(cfg, { storage_path: t.storage_path } as FileRow));
  // Themen „für alle“ ankreuzen, Zusatzmodule nicht (Ahmed 21.10.)
  const boxes = defaultBoxes(formFieldsOfDocx(bytes), {});
  const { data } = fillDocx(bytes, (k) => values[k] ?? null, de(today), { boxes, blanks: {} });
  const paras = docxText(data);
  const { renderLetterPdf } = await import('../pdf/invoice-pdf.js');
  const { getSeller } = await import('./masterdata.js');
  const seller = await getSeller(sql);
  const pdf = await renderLetterPdf({
    title: t.name,
    date: today,
    info: [['Datum', de(today)]],
    seller,
    buyer: {
      customerNo: '',
      name: 'An alle Mitarbeitenden',
      name2: null,
      street: '',
      postalCode: '',
      city: '',
      countryCode: 'DE',
      vatId: null,
      leitwegId: null,
      supplierNo: null,
      email: null,
      contactName: null,
      site: null,
    },
    greeting: null,
    intro: paras[0] ?? '',
    columns: [],
    rows: [],
    sums: [],
    total: null,
    paragraphs: paras.slice(1),
  });
  return { title: t.name, pdf, category: t.category };
}

/**
 * Ausgefüllte Word-Datei direkt als PDF (Ahmed 22.10.: „direkt eine PDF erstellen“): Absätze, Tabellen, Zellfarben und
 * Kästchen über denselben Leser wie das Objektordner-PDF, gesetzt auf das Briefpapier. Bilder/Kopfzeilen aus Word
 * entfallen (Briefpapier ersetzt sie); bei sehr aufwendigen Vorlagen weiter als Word herunterladen.
 */
export async function filledDocxPdf(
  data: Uint8Array,
  title: string,
  date = todayBerlin(),
): Promise<Uint8Array> {
  const xml = unzipSync(data)['word/document.xml'];
  if (!xml) throw new BusinessError('Keine Word-Datei (.docx)');
  const { FormDoc } = await import('../pdf/form-doc.js');
  const { parseDocx, renderDocx } = await import('../pdf/docx-render.js');
  const d = await FormDoc.create({
    title,
    sideRef: title,
    date,
    author: 'Viva-Deluxe Gebäudereinigung GmbH',
  });
  renderDocx(d, parseDocx(strFromU8(xml)));
  return d.save();
}

/** Was beim letzten Erstellen dieser Vorlage für diesen Datensatz angekreuzt ankam (Anzeige auf der Ausfüll-Seite). */
export async function lastWordFill(sql: Sql, target: WordTarget, templateId: string) {
  const [r] = await sql<{ at: Date; actor: string; on: string[] | null }[]>`
    select at, actor, details->'boxes_on' as on from app.audit_log
     where action = 'word_template' and entity = ${target.type} and entity_id = ${target.id}
       and details->>'template_id' = ${templateId}
     order by at desc limit 1`;
  return r ?? null;
}
