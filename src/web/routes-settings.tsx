import { appVersion } from '../services/app-version.js';
import {
  DEFAULT_QUESTIONS,
  type FolderDefaults,
  getFolderDefaults,
  packageInfo,
  saveFolderDefaults,
  savePackage,
} from '../services/site-folder.js';
import { formatDateDe } from '../domain/invoice/calc.js';
import { formatEuro, type Cents } from '../domain/money/money.js';
import {
  duplicateInvoiceNumbers,
  duplicateInvoiceContent,
  listRanges,
  raiseRange,
  rangeLabel,
} from '../services/number-ranges.js';
import {
  listSafetySheets,
  removeSafetySheet,
  safetySheetFile,
  safetySheetsPdf,
  saveSafetySheet,
  sheetOutdated,
} from '../services/safety-sheets.js';
import { todayBerlin } from '../domain/invoice/calc.js';
import { z } from 'zod';
import { BusinessError } from '../services/errors.js';
import type { Role } from '../services/users.js';
import { type Ctx } from './app.js';
import { str } from './forms.js';
import { PageHead } from './layout.js';
import { canOpen } from './permissions.js';

/*
 * Einstellungen: alle Stammlisten und Vorgaben an einer Stelle (Ahmed: „diese Daten separat in den Einstellungen“).
 * Die einzelnen Seiten bleiben, wo sie sind; hier nur der Einstieg, gefiltert nach Rolle.
 */

/** Aufbau wie Fortytools: Gruppen mit Beschreibung je Eintrag, rechts Inhaltsverzeichnis. */
const SECTIONS: { id: string; title: string; items: [string, string, string][] }[] = [
  {
    id: 'meine-daten',
    title: 'Meine Daten',
    items: [['Mein Konto & Passwort', '/konto', 'Eigenes Passwort ändern, Anmeldedaten.']],
  },
  {
    id: 'mandantendaten',
    title: 'Mandantendaten',
    items: [
      [
        'Firmendaten & Bankverbindungen',
        '/einstellungen/firma',
        'Anschrift, Steuernummer, USt-ID, Handelsregister, Kontakt und Bankkonten – erscheinen auf Rechnungen, Mahnungen und in der E-Rechnung.',
      ],
      [
        'E-Mail-Versand prüfen',
        '/einstellungen/email',
        'Zeigt, ob der Mail-Zugang (SMTP) eingerichtet ist und ob Test- oder Echtbetrieb gilt; Test-E-Mail senden.',
      ],
      [
        'Systemzustand & Ausfallmeldung',
        '/einstellungen/system',
        'Datenbank, E-Rechnungs-Prüfung, Speicherplatz, tägliche Sicherung, Mail und Archiv-Kopie – Störungen kommen per E-Mail.',
      ],
      [
        'Datenschutz: Verzeichnis der Verarbeitungstätigkeiten',
        '/einstellungen/datenschutz',
        'Verzeichnis nach Art. 30 DSGVO aus der App erzeugt (Zeiterfassung, Standort, Fotos, Krankheit, Bank, Push …) – als PDF.',
      ],
      [
        'Revisionssicheres Archiv (S3)',
        '/einstellungen/archiv',
        'Gesperrte Kopie aller Belege im S3-Speicher mit Object Lock (10 Jahre, GoBD) – Stand, Fehler, jetzt sichern.',
      ],
      [
        'Erinnerungen per E-Mail',
        '/einstellungen/erinnerungen',
        'Tägliche Sammel-Mail mit allen Fristen (Aufenthaltstitel, NU-Nachweise, HU, Ausschreibungen, Aufgaben, Skonto, fehlende Zeiten).',
      ],
      [
        'Glückwünsche an Mitarbeitende',
        '/einstellungen/glueckwuensche',
        'Automatische E-Mail zum Geburtstag und Firmenjubiläum im Namen des Teams und der Geschäftsführung (von info@).',
      ],
      [
        'Bankabruf (Enable Banking)',
        '/einstellungen/bankabruf',
        'Münchner Bank und Targobank verbinden: Umsätze und Kontostand automatisch abrufen (statt Kontoauszug hochladen).',
      ],
      [
        'Nummernkreise',
        '/einstellungen/nummernkreise',
        'Nächste Rechnungs-, Angebots- und Mahnungsnummer anzeigen und vor dem Umstieg anheben (nie senken).',
      ],
    ],
  },
  {
    id: 'benutzer',
    title: 'Benutzer & Gruppen',
    items: [
      [
        'Benutzer & Rechte',
        '/benutzer',
        'Zugänge anlegen und sperren, Rollen (Admin, Buchhaltung, Personal, Objektleitung), Objekte der Objektleitung.',
      ],
      [
        'Rechte der Benutzergruppen',
        '/einstellungen/rechte',
        'Je Gruppe (Buchhaltung, Personal, Objektleitung) festlegen, welche Bereiche sie sehen und bearbeiten darf.',
      ],
    ],
  },
  {
    id: 'grundeinstellungen',
    title: 'Grundeinstellungen',
    items: [
      [
        'DATEV-Konten & Nachkalkulation',
        '/datev',
        'Berater-/Mandantennummer, Kontenrahmen, Erlös- und Aufwandskonten, Lohnzuschläge je Beschäftigungsart, Ziel-Deckungsbeitrag.',
      ],
      [
        'Kostenstellen',
        '/einstellungen/kostenstellen',
        'Allgemeine Kostenstellen (Verwaltung, Fahrzeuge, Lager …) neben den Objekten.',
      ],
    ],
  },
  {
    id: 'vorgaben',
    title: 'Vorgaben & Einstellungen',
    items: [
      [
        'Leistungsarten',
        '/einstellungen/leistungsarten',
        'Stammliste der Leistungen am Objekt mit Lohnkostenanteil-Vorgabe.',
      ],
      [
        'Mahnstufen & Gebühren',
        '/mahnungen/einstellungen',
        'Zahlungserinnerung und Mahnstufen, Fristen, Mahngebühren und Verzugspauschale.',
      ],
      [
        'Tariflöhne',
        '/personal/lohnstufen',
        'Tariflohn je Lohngruppe (z. B. Tariflohn 1 = 15,00 €, Tariflohn 6 Glasreiniger = 18,40 €); bei jedem Mitarbeiter auswählbar.',
      ],
      [
        'Zuschläge & Lohnarten',
        '/zeiterfassung/lohnarten/einstellungen',
        'Nacht-, Sonntags- und Feiertagszuschläge (RTV Gebäudereinigung) und Lohnart-Nummern für den Lohnexport.',
      ],
      [
        'Zeiterfassung & Mindestlohn',
        '/zeiterfassung/einstellungen',
        'Branchen-Mindestlohn, Prüfungen nach MiLoG/ArbZG, Regeln für Nachträge.',
      ],
    ],
  },
  {
    id: 'dokumente',
    title: 'Dokumenteneinstellungen',
    items: [
      [
        'Briefvorlagen für Kunden',
        '/kunden/vorlagen',
        'Vorlagen für Serienbriefe und Schriftverkehr an Kunden.',
      ],
      [
        'Dokumentvorlagen Mitarbeiter',
        '/personal/vorlagen',
        'Bescheinigungen, Unterweisungen und Serienbriefe mit Platzhaltern.',
      ],
      [
        'Unterweisungen (Textvorlagen)',
        '/einstellungen/unterweisungen',
        'Unterweisungen zum Auswählen (Arbeitsschutz, Gefahrstoffe, Hautschutz, Leitern …) – Text ändern, eigene anlegen; in der App direkt lesen und unterschreiben.',
      ],
      [
        'Word-Vorlagen',
        '/einstellungen/word-vorlagen',
        'Arbeitsverträge, Nutzungsüberlassungen, Protokolle als Word-Datei mit Platzhaltern (wie Fortytools) – ZIP hochladen, beim Mitarbeiter/Kunden/Objekt ausfüllen.',
      ],
      [
        'Objektordner-Vorlagen',
        '/einstellungen/objektordner',
        'Paket „Objektordner-Komplettpaket“ (ZIP) – wird je Objekt automatisch mit den Objektdaten ausgefüllt.',
      ],
      [
        'Aushänge für den Putzraum',
        '/einstellungen/objektordner/aushaenge',
        'Notfall, Farbsystem, Hautschutz, Reinigungswagen, Wäsche, Putzraum … – Texte ändern, Schritte löschen oder hinzufügen, eigene Aushänge.',
      ],
    ],
  },
  {
    id: 'disposition',
    title: 'Disposition-Einstellungen',
    items: [
      [
        'Nutzungsarten (Raumarten)',
        '/einstellungen/nutzungsarten',
        'Raumarten für das Raumbuch und welche Kontrollgegenstände je Nutzungsart im Audit geprüft werden.',
      ],
      [
        'Kontrollgegenstände',
        '/einstellungen/kontrollgegenstaende',
        'Was im Audit bewertet wird: Punkte 1 bis 5 oder Ja/Nein.',
      ],
      [
        'Arbeitskleidung: Bestand, Artikel & Größen',
        '/arbeitskleidung',
        'Bestand je Artikel und Größe (Zugang, Inventur), Preise, PSA-Kennzeichen und Mindestbestand.',
      ],
      [
        'Gegenstände für Übergaben',
        '/einstellungen/uebergabe-gegenstaende',
        'Auswahlliste für Übergaben: Diensthandy, Tankkarte, Transponder …',
      ],
    ],
  },
];

const companyInput = z.object({
  legal_name: z.string().trim().min(1, 'Firmenname fehlt'),
  street: z.string().trim().min(1, 'Straße fehlt'),
  postal_code: z
    .string()
    .trim()
    .regex(/^\d{5}$/, 'PLZ muss 5-stellig sein'),
  city: z.string().trim().min(1, 'Ort fehlt'),
  vat_id: z
    .string()
    .trim()
    .regex(/^DE\d{9}$/, 'USt-ID: DE + 9 Ziffern'),
  tax_number: z.string().trim().nullable(),
  register_court: z.string().trim().nullable(),
  register_number: z.string().trim().nullable(),
  managing_director: z.string().trim().nullable(),
  managing_director_email: z.email('E-Mail der Geschäftsführung ungültig').nullable(),
  phone: z.string().trim().nullable(),
  fax: z.string().trim().nullable(),
  email: z.email('E-Mail ungültig'),
  website: z.string().trim().nullable(),
  job_whatsapp: z.string().trim().nullable(),
  aue_permit_date: z.iso.date('Datum der AÜ-Erlaubnis ungültig').nullable(),
  aue_permit_file_no: z.string().trim().nullable(),
  aue_permit_authority: z.string().trim().nullable(),
  aue_permit_valid_until: z.iso.date('„gültig bis“ ungültig').nullable(),
  aue_permit_unlimited: z.boolean(),
});

const ibanOk = (iban: string) => {
  const s = iban.replace(/\s/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s)) return false;
  const r = (s.slice(4) + s.slice(0, 4)).replace(/[A-Z]/g, (ch) => String(ch.charCodeAt(0) - 55));
  let m = 0;
  for (const d of r) m = (m * 10 + Number(d)) % 97;
  return m === 1;
};

export function registerSettingsRoutes({ app, deps, page, back }: Ctx) {
  app.get('/einstellungen/objektordner', async (c) => {
    const p = await packageInfo(deps.sql);
    const fd = await getFolderDefaults(deps.sql);
    const sds = await listSafetySheets(deps.sql);
    const today = todayBerlin();
    const dos = [...(fd.dosierung ?? [])];
    while (dos.length < 6) dos.push({ produkt: '', dosierung: '', wasser: '', hinweis: '' });
    return page(
      c,
      'Objektordner-Vorlagen',
      '',
      <>
        <PageHead title="Objektordner-Vorlagen" crumbs={[['Einstellungen', '/einstellungen']]} />
        <div class="card" style="max-width:760px">
          <b>Aushänge für den Putzraum</b>
          <div class="small mut">
            Notfall & Kontakte, Farbsystem & Dosierung, Hautschutz, Sanitärreinigung, Reinigungswagen, Mopps &
            Tücher waschen, Ordnung im Putzraum – mit Piktogrammen, je Objekt ausgefüllt.
          </div>
          <div class="actions" style="margin-bottom:0">
            <a class="btn sec sm" href="/einstellungen/objektordner/aushaenge">
              Texte ändern, Aushänge hinzufügen
            </a>
          </div>
        </div>
        <form
          method="post"
          action="/einstellungen/objektordner"
          enctype="multipart/form-data"
          class="card"
          style="max-width:760px"
        >
          <p style="margin-top:0">
            {p ? (
              <>
                Aktuell: <b>{p.file_name}</b> (hochgeladen{' '}
                {p.uploaded_at.toLocaleDateString('de-DE', {
                  timeZone: 'Europe/Berlin',
                  day: '2-digit',
                  month: '2-digit',
                  year: 'numeric',
                })}{' '}
                von {p.uploaded_by})
              </>
            ) : (
              'Noch kein Paket hochgeladen.'
            )}
          </p>
          <p class="small mut">
            ZIP mit den Ordnern 01_Aushang-Putzraum … 06_Nachweise-im-Objekt und dem Inhaltsverzeichnis. In
            den Word-Dateien werden Lücken wie „Objektleitung: ____“ und Tabellenfelder neben „Objekt“,
            „Kunde“, „Objektleitung“, „Bereichsleitung“, „Ansprechpartner Kunde“, „Ersthelfer im Objekt“,
            „Tel“ je Objekt ausgefüllt. Neue Fassung hochladen ersetzt die alte (die alte bleibt im Archiv).
          </p>
          <input type="file" name="datei" accept=".zip" required aria-label="ZIP-Datei" />
          <div class="formfoot">
            <button class="btn">Hochladen</button>
          </div>
        </form>
        <form method="post" action="/einstellungen/objektordner/angaben" class="card" style="max-width:980px">
          <h3 style="margin-top:0">Angaben für alle Objektordner</h3>
          <p class="small mut" style="margin-top:0">
            Stehen im Hautschutzplan und im Aushang „Farbsystem und Dosierung“ jedes Objekts. Objektbezogene
            Angaben (Notfall, Abfall, Kontakte) stehen je Objekt unter Objekt → Objektordner.
          </p>
          <div class="grid">
            {DEFAULT_QUESTIONS.map((q) => (
              <div>
                <label for={`fd-${q.key}`}>{q.label}</label>
                <input id={`fd-${q.key}`} name={q.key} value={fd[q.key] ?? ''} placeholder={q.hint} />
              </div>
            ))}
          </div>
          <div class="group-title">Reinigungsmittel und Dosierung</div>
          <div class="tbl">
            <table>
              <thead>
                <tr>
                  <th>Produkt</th>
                  <th>Dosierung</th>
                  <th>Wasser</th>
                  <th>Hinweis</th>
                </tr>
              </thead>
              <tbody>
                {dos.map((r) => (
                  <tr>
                    <td>
                      <input name="d_produkt" value={r.produkt} placeholder="z. B. Sanitärreiniger sauer" />
                    </td>
                    <td>
                      <input name="d_dosierung" value={r.dosierung} placeholder="z. B. 20 ml" />
                    </td>
                    <td>
                      <input name="d_wasser" value={r.wasser} placeholder="z. B. 8 l" />
                    </td>
                    <td>
                      <input name="d_hinweis" value={r.hinweis} placeholder="z. B. nur Sanitär (rot/gelb)" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div class="formfoot">
            <button class="btn">Speichern</button>
          </div>
        </form>
        <div class="card" style="max-width:980px" id="sdb">
          <h3 style="margin-top:0">Sicherheitsdatenblätter</h3>
          <p class="small mut" style="margin-top:0">
            Je eingesetztem Reinigungsmittel das aktuelle Sicherheitsdatenblatt des Herstellers (PDF, bekommen
            Sie vom Lieferanten bzw. auf dessen Internetseite). Sie liegen automatisch in jedem Objektordner
            (PDF und ZIP) und sind unter Objekt → Objektordner einzeln druckbar. Die Beschäftigten müssen
            Zugang dazu haben (§ 14 GefStoffV). Gleicher Produktname = neue Fassung ersetzt die alte.
          </p>
          {sds.length === 0 ? (
            <p class="empty">Noch keine Sicherheitsdatenblätter hochgeladen.</p>
          ) : (
            <div class="tbl">
              <table>
                <thead>
                  <tr>
                    <th>Produkt</th>
                    <th>Hersteller</th>
                    <th>Fassung vom</th>
                    <th>Datei</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {sds.map((x) => (
                    <tr>
                      <td>
                        <b>{x.product}</b>
                      </td>
                      <td>{x.manufacturer ?? '–'}</td>
                      <td>
                        {x.issued_on ? x.issued_on.split('-').reverse().join('.') : '–'}
                        {sheetOutdated(x.issued_on, today) && (
                          <div class="small" style="color:var(--err)">
                            älter als 3 Jahre – aktuelle Fassung anfordern
                          </div>
                        )}
                      </td>
                      <td>
                        <a href={`/sicherheitsdatenblaetter/${x.id}`} target="_blank">
                          {x.file_name}
                        </a>
                      </td>
                      <td>
                        <form
                          method="post"
                          action={`/einstellungen/objektordner/sdb/${x.id}/entfernen`}
                          data-confirm={`Sicherheitsdatenblatt „${x.product}“ entfernen?`}
                        >
                          <button class="btn sm ghost">Entfernen</button>
                        </form>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <form method="post" action="/einstellungen/objektordner/sdb" enctype="multipart/form-data">
            <div class="grid">
              <div>
                <label for="sdb-produkt">Produkt</label>
                <input id="sdb-produkt" name="produkt" required placeholder="z. B. Unterhaltsreiniger …" />
              </div>
              <div>
                <label for="sdb-hersteller">Hersteller / Lieferant</label>
                <input id="sdb-hersteller" name="hersteller" placeholder="z. B. mstore" />
              </div>
              <div>
                <label for="sdb-datum">Fassung vom</label>
                <input id="sdb-datum" name="datum" type="date" />
              </div>
              <div>
                <label for="sdb-datei">Sicherheitsdatenblatt (PDF)</label>
                <input id="sdb-datei" type="file" name="datei" accept=".pdf,application/pdf" required />
              </div>
            </div>
            <div class="formfoot">
              <button class="btn">Hochladen</button>
            </div>
          </form>
        </div>
      </>,
    );
  });

  app.post('/einstellungen/objektordner/sdb', async (c) => {
    const b = await c.req.parseBody();
    const f = b.datei;
    if (!(f instanceof File) || !f.size) throw new BusinessError('Bitte PDF-Datei wählen');
    await saveSafetySheet(
      deps,
      {
        product: String(b.produkt ?? ''),
        manufacturer: String(b.hersteller ?? ''),
        issuedOn: String(b.datum ?? ''),
        bytes: new Uint8Array(await f.arrayBuffer()),
        fileName: f.name,
      },
      c.get('actor'),
    );
    return back(c, '/einstellungen/objektordner#sdb', { ok: 'Sicherheitsdatenblatt gespeichert.' });
  });

  app.post('/einstellungen/objektordner/sdb/:id{[0-9a-f-]{36}}/entfernen', async (c) => {
    await removeSafetySheet(deps.sql, c.req.param('id'), c.get('actor'));
    return back(c, '/einstellungen/objektordner#sdb', { ok: 'Sicherheitsdatenblatt entfernt.' });
  });

  // für alle Rollen lesbar (auch Objektleitung) – Beschäftigte müssen Zugang haben
  app.get('/sicherheitsdatenblaetter.pdf', async (c) => {
    const pdf = await safetySheetsPdf(deps);
    if (!pdf) throw new BusinessError('Noch keine Sicherheitsdatenblätter hochgeladen');
    return c.body(pdf as Uint8Array<ArrayBuffer>, 200, {
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'inline; filename="Sicherheitsdatenblaetter.pdf"',
      'Cache-Control': 'private, no-store',
    });
  });

  app.get('/sicherheitsdatenblaetter/:id{[0-9a-f-]{36}}', async (c) => {
    const r = await safetySheetFile(deps, c.req.param('id'));
    return c.body(r.bytes as Uint8Array<ArrayBuffer>, 200, {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(r.name)}`,
      'Cache-Control': 'private, no-store',
    });
  });

  app.post('/einstellungen/objektordner/angaben', async (c) => {
    const b = await c.req.parseBody({ all: true });
    const one = (k: string) => (typeof b[k] === 'string' ? (b[k] as string) : undefined);
    const all = (k: string) => ([] as unknown[]).concat(b[k] ?? []).map((x) => String(x));
    const prod = all('d_produkt');
    const dz = all('d_dosierung');
    const wa = all('d_wasser');
    const hi = all('d_hinweis');
    const d: FolderDefaults = {
      dosierung: prod.map((produkt, i) => ({
        produkt,
        dosierung: dz[i] ?? '',
        wasser: wa[i] ?? '',
        hinweis: hi[i] ?? '',
      })),
    };
    for (const q of DEFAULT_QUESTIONS) {
      const v = one(q.key);
      if (v !== undefined) d[q.key] = v;
    }
    await saveFolderDefaults(deps.sql, d, c.get('actor'));
    return back(c, '/einstellungen/objektordner', { ok: 'Angaben für alle Objektordner gespeichert.' });
  });

  app.post('/einstellungen/objektordner', async (c) => {
    const b = await c.req.parseBody();
    const f = b.datei;
    if (!(f instanceof File) || !f.size) throw new BusinessError('Bitte ZIP-Datei wählen');
    const n = await savePackage(deps, new Uint8Array(await f.arrayBuffer()), f.name, c.get('actor'));
    return back(c, '/einstellungen/objektordner', { ok: `Paket gespeichert (${n} Dateien).` });
  });

  const { sql } = deps;

  app.get('/einstellungen', async (c) => {
    const role = c.get('user').role as Role;
    const sections = SECTIONS.map((s) => ({
      ...s,
      items: s.items.filter(([, href]) => canOpen(role, href)),
    })).filter((s) => s.items.length);
    const [co] = await sql<{ legal_name: string }[]>`select legal_name from app.company where id = 1`;
    return page(
      c,
      'Einstellungen',
      '',
      <>
        <PageHead title={`Einstellungen für ${co?.legal_name ?? 'die Firma'}`} />
        <p class="small mut" style="margin-top:-6px">
          App-Stand: {appVersion()}
        </p>
        {/* Suche (Rundgang 13.12.: Seite ist sehr lang) – filtert Einträge nach Name und Beschreibung */}
        <input
          id="set-q"
          type="search"
          placeholder="Einstellung suchen … (z. B. Lohnart, Mahnung, Vorlage)"
          aria-label="Einstellung suchen"
          autocomplete="off"
          style="max-width:480px;margin:0 0 14px"
        />
        <p class="mut small" id="set-none" hidden>
          Keine Einstellung gefunden.
        </p>
        <div class="set-wrap">
          <div class="set-main">
            {sections.map((s) => (
              <section id={s.id} class="set-sec">
                <h2>{s.title}</h2>
                {s.items.map(([label, href, hint]) => (
                  <a class="set-item" href={href}>
                    <b>{label}</b>
                    <span>{hint}</span>
                  </a>
                ))}
              </section>
            ))}
          </div>
          <aside class="set-toc" aria-label="Inhalt">
            <div class="set-toc-t">Inhalt</div>
            {sections.map((s) => (
              <a href={`#${s.id}`}>{s.title}</a>
            ))}
          </aside>
        </div>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){var q=document.getElementById('set-q'),none=document.getElementById('set-none');if(!q)return;
var n=function(x){return x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'')};
q.addEventListener('input',function(){var w=n(q.value).split(' ').filter(Boolean),any=false;
document.querySelectorAll('.set-sec').forEach(function(sec){var vis=0;sec.querySelectorAll('.set-item').forEach(function(a){var ok=w.every(function(t){return n(a.textContent).indexOf(t)>=0||n(sec.querySelector('h2').textContent).indexOf(t)>=0});a.hidden=!ok;if(ok)vis++});sec.hidden=!vis;if(vis)any=true});
none.hidden=any||!w.length;});
q.addEventListener('keydown',function(e){if(e.key==='Enter'){var a=document.querySelector('.set-item:not([hidden])');if(a){e.preventDefault();location.href=a.href}}});})();`,
          }}
        />
      </>,
    );
  });

  app.get('/einstellungen/nummernkreise', async (c) => {
    const rows = await listRanges(sql);
    const dups = await duplicateInvoiceNumbers(sql);
    const twins = await duplicateInvoiceContent(sql);
    return page(
      c,
      'Nummernkreise',
      'einstellungen',
      <>
        <PageHead title="Nummernkreise" crumbs={[['Einstellungen', '/einstellungen']]} />
        <div class="flash warn">
          <span>
            Jede Rechnungsnummer darf nur einmal vergeben werden (§ 14 Abs. 4 Nr. 4 UStG). Nummernkreise
            lassen sich deshalb nur <b>anheben</b>. Vor dem Umstieg: in Fortytools die „nächste Nummer“
            ablesen, hier eintragen – danach in Fortytools keine Rechnungen oder Angebote mehr schreiben.
          </span>
        </div>
        {dups.length > 0 ? (
          <div class="card" style="border-color:#c0392b">
            <h2 style="margin-top:0;color:#b42318">Doppelte Rechnungsnummern ({dups.length})</h2>
            <p class="small">
              Diese Nummern gibt es als Rechnung aus der App <b>und</b> als Rechnung aus Fortytools. Eine
              Nummer darf nur einmal vergeben sein. Lösung: die Rechnung, die zuletzt geschrieben wurde (meist
              die aus Fortytools, wenn dort nach der Umstellung noch Rechnungen erstellt wurden), stornieren
              und mit neuer Nummer neu ausstellen; den Kunden informieren. Die App vergibt diese Nummern nicht
              mehr.
            </p>
            <div class="tbl">
              <table>
                <thead>
                  <tr>
                    <th>Nummer</th>
                    <th>Rechnung in der App</th>
                    <th>Rechnung aus Fortytools</th>
                  </tr>
                </thead>
                <tbody>
                  {dups.map((d) => (
                    <tr>
                      <td>
                        <b>{d.number}</b>
                      </td>
                      <td>
                        {d.own.map((o) => (
                          <div>
                            <a href={`/rechnungen/${o.id}`}>
                              {o.date ? formatDateDe(o.date) : '–'} · {o.customer ?? '–'} ·{' '}
                              {formatEuro(o.gross_cents as Cents)}
                            </a>
                          </div>
                        ))}
                      </td>
                      <td>
                        {d.legacy.map((o) => (
                          <div>
                            <a href={`/rechnungen/${o.id}`}>
                              {o.date ? formatDateDe(o.date) : '–'} · {o.customer ?? '–'} ·{' '}
                              {formatEuro(o.gross_cents as Cents)}
                            </a>
                          </div>
                        ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div class="flash ok">
            <span>Keine doppelten Rechnungsnummern zwischen App und Fortytools gefunden.</span>
          </div>
        )}
        {twins.length > 0 && (
          <div class="card" style="border-color:#d97706">
            <h2 style="margin-top:0">Möglicherweise doppelt abgerechnet ({twins.length})</h2>
            <p class="small">
              Ausgestellte Rechnungen mit gleichem Kunden, gleichem Betrag und gleichem Leistungszeitraum
              (ohne Storno). Prüfen – war es ein Versehen, die spätere stornieren.
            </p>
            <div class="tbl">
              <table>
                <thead>
                  <tr>
                    <th>Kunde</th>
                    <th>Leistungszeitraum</th>
                    <th class="r">Brutto</th>
                    <th>Rechnungen</th>
                  </tr>
                </thead>
                <tbody>
                  {twins.map((t) => (
                    <tr>
                      <td>{t.customer}</td>
                      <td>{t.period}</td>
                      <td class="r">{formatEuro(t.gross_cents as Cents)}</td>
                      <td>
                        {t.invoices.map((i) => (
                          <div>
                            <a href={`/rechnungen/${i.id}`}>{i.number}</a> vom {formatDateDe(i.date)}
                          </div>
                        ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
        <div class="card">
          <div class="tbl">
            <table>
              <thead>
                <tr>
                  <th>Nummernkreis</th>
                  <th>Präfix</th>
                  <th class="r">höchste vergebene</th>
                  <th class="r">nächste Nummer</th>
                  <th>anheben auf</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr>
                    <td>
                      {rangeLabel(r.key)}
                      <div class="small faint">{r.key}</div>
                    </td>
                    <td>{r.prefix || '–'}</td>
                    <td class="r">{r.used_max != null ? String(r.used_max) : '–'}</td>
                    <td class="r">
                      <b>
                        {r.prefix}
                        {String(r.next_value)}
                      </b>
                    </td>
                    <td>
                      <form
                        method="post"
                        action="/einstellungen/nummernkreise"
                        class="actions"
                        style="margin:0;flex-wrap:nowrap"
                        onsubmit="return confirm('Nummernkreis anheben? Das lässt sich nicht rückgängig machen.')"
                      >
                        <input type="hidden" name="key" value={r.key} />
                        <input
                          name="next"
                          inputmode="numeric"
                          pattern="[0-9]+"
                          style="max-width:140px"
                          placeholder={String(r.next_value + 1n)}
                          aria-label="neue nächste Nummer"
                        />
                        <button class="btn sec sm">Anheben</button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </>,
    );
  });

  app.post('/einstellungen/nummernkreise', async (c) => {
    const b = await c.req.parseBody({ all: true });
    const key = str(b, 'key') ?? '';
    const next = str(b, 'next') ?? '';
    if (!/^\d{1,15}$/.test(next)) throw new BusinessError('Bitte eine ganze Zahl eintragen');
    await raiseRange(sql, key, BigInt(next), c.get('actor'));
    return back(c, '/einstellungen/nummernkreise', { ok: `Nächste Nummer ist jetzt ${next}.` });
  });

  app.get('/einstellungen/firma', async (c) => {
    const [co] = await sql<Record<string, unknown>[]>`select * from app.company where id = 1`;
    const accts = (
      (co?.bank_accounts as { name: string; iban: string; bic: string; primary?: boolean }[]) ?? []
    ).concat([{ name: '', iban: '', bic: '' }]);
    const v = (k: string) => (co?.[k] as string | null) ?? '';
    const field = (k: string, label: string, req = false) => (
      <div>
        <label for={k}>{label}</label>
        <input id={k} name={k} value={v(k)} required={req} />
      </div>
    );
    return page(
      c,
      'Firmendaten',
      '',
      <>
        <PageHead title="Firmendaten & Bankverbindungen" crumbs={[['Einstellungen', '/einstellungen']]} />
        <form method="post" action="/einstellungen/firma" class="card" style="max-width:980px">
          <div class="group-title">Anschrift (Absender auf Rechnungen, Mahnungen, E-Rechnung)</div>
          <div class="grid">
            {field('legal_name', 'Firmenname', true)}
            {field('street', 'Straße', true)}
            {field('postal_code', 'PLZ', true)}
            {field('city', 'Ort', true)}
          </div>
          <div class="group-title">Steuer & Register</div>
          <div class="grid">
            {field('vat_id', 'USt-ID', true)}
            {field('tax_number', 'Steuernummer')}
            {field('register_court', 'Registergericht')}
            {field('register_number', 'Handelsregister-Nr.')}
            {field('managing_director', 'Geschäftsführung')}
            {field('managing_director_email', 'E-Mail Geschäftsführung')}
          </div>
          <div class="group-title">Kontakt</div>
          <div class="grid">
            {field('phone', 'Telefon')}
            {field('fax', 'Fax')}
            {field('email', 'E-Mail', true)}
            {field('website', 'Website')}
            {field('job_whatsapp', 'Handy-/WhatsApp-Nummer für Stellenplakate')}
          </div>
          <div class="group-title">Erlaubnis zur Arbeitnehmerüberlassung (§ 1 AÜG)</div>
          <div class="grid">
            <div>
              <label for="aue_permit_date">Erteilt am</label>
              <input id="aue_permit_date" type="date" name="aue_permit_date" value={v('aue_permit_date')} />
            </div>
            {field('aue_permit_file_no', 'Aktenzeichen')}
            {field('aue_permit_authority', 'Erteilt durch (z. B. Agentur für Arbeit Nürnberg)')}
            <div>
              <label for="aue_permit_valid_until">Gültig bis</label>
              <input
                id="aue_permit_valid_until"
                type="date"
                name="aue_permit_valid_until"
                value={v('aue_permit_valid_until')}
              />
            </div>
            <div>
              <label>
                <input
                  type="checkbox"
                  name="aue_permit_unlimited"
                  value="1"
                  checked={!!co?.aue_permit_unlimited}
                />{' '}
                unbefristet erteilt
              </label>
            </div>
          </div>
          <p class="small mut">
            Steht automatisch in den Word-Vorlagen „Arbeitnehmerüberlassung“ (Platzhalter
            Firma.AÜ_Erlaubnis_…). Die Erlaubnis gilt zunächst ein Jahr; Verlängerung spätestens drei Monate
            vor Ablauf beantragen (§ 2 Abs. 4 AÜG) – die App erinnert 100 Tage vorher. Unbefristet frühestens
            nach drei Jahren (§ 2 Abs. 5 AÜG).
          </p>
          <div class="group-title">Bankverbindungen (erste = Hauptkonto, steht im GiroCode)</div>
          {accts.map((a, i) => (
            <div class="grid" style="margin-bottom:10px">
              <div>
                <label>Bank</label>
                <input name="bank_name" value={a.name} aria-label={`Bank ${i + 1}`} />
              </div>
              <div>
                <label>IBAN</label>
                <input name="bank_iban" value={a.iban} aria-label={`IBAN ${i + 1}`} />
              </div>
              <div>
                <label>BIC</label>
                <input name="bank_bic" value={a.bic} aria-label={`BIC ${i + 1}`} />
              </div>
            </div>
          ))}
          <p class="small mut">
            Hinweis: Das Briefpapier (Kopf/Fuß der PDFs) ist ein Bild und enthält die Adresse selbst – bei
            Umzug bitte auch das neue Briefpapier hinterlegen (Grafiker, 300 dpi). Leere Bankzeile = Konto
            entfernen.
          </p>
          <div class="formfoot">
            <button class="btn">Speichern</button>
          </div>
        </form>
      </>,
    );
  });

  app.post('/einstellungen/firma', async (c) => {
    const b = await c.req.parseBody({ all: true });
    const opt = (k: string) => str(b, k);
    const parsed = companyInput.safeParse({
      legal_name: opt('legal_name') ?? '',
      street: opt('street') ?? '',
      postal_code: opt('postal_code') ?? '',
      city: opt('city') ?? '',
      vat_id: (opt('vat_id') ?? '').replace(/\s/g, '').toUpperCase(),
      tax_number: opt('tax_number'),
      register_court: opt('register_court'),
      register_number: opt('register_number'),
      managing_director: opt('managing_director'),
      managing_director_email: opt('managing_director_email'),
      phone: opt('phone'),
      fax: opt('fax'),
      email: opt('email') ?? '',
      website: opt('website'),
      job_whatsapp: opt('job_whatsapp'),
      aue_permit_date: opt('aue_permit_date'),
      aue_permit_file_no: opt('aue_permit_file_no'),
      aue_permit_authority: opt('aue_permit_authority'),
      aue_permit_valid_until: str(b, 'aue_permit_unlimited') ? null : opt('aue_permit_valid_until'),
      aue_permit_unlimited: !!str(b, 'aue_permit_unlimited'),
    });
    if (!parsed.success)
      return back(c, '/einstellungen/firma', {
        fehler: parsed.error.issues.map((i) => i.message).join('\n'),
      });
    const all = (k: string) => ([] as unknown[]).concat(b[k] ?? []).map((x) => String(x).trim());
    const names = all('bank_name');
    const ibans = all('bank_iban');
    const bics = all('bank_bic');
    const accounts: { name: string; iban: string; bic: string; primary: boolean }[] = [];
    try {
      ibans.forEach((iban, i) => {
        if (!iban && !names[i]) return;
        const clean = iban.replace(/\s/g, '').toUpperCase();
        if (!ibanOk(clean)) throw new BusinessError(`IBAN ungültig: ${iban}`);
        if (!/^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test((bics[i] ?? '').toUpperCase()))
          throw new BusinessError(`BIC ungültig bei ${names[i] || iban}`);
        accounts.push({
          name: names[i] || 'Bank',
          iban: clean.replace(/(.{4})/g, '$1 ').trim(),
          bic: bics[i]!.toUpperCase(),
          primary: accounts.length === 0,
        });
      });
      if (!accounts.length) throw new BusinessError('Mindestens eine Bankverbindung angeben');
    } catch (e) {
      if (e instanceof BusinessError) return back(c, '/einstellungen/firma', { fehler: e.message });
      throw e;
    }
    await sql.begin(async (tx) => {
      await tx`update app.company set ${tx({ ...parsed.data, bank_accounts: tx.json(accounts as never) } as Record<string, unknown>)},
                      updated_at = now() where id = 1`;
      await tx`insert into app.audit_log (actor, action, entity, details)
               values (${c.get('actor')}, 'update', 'company', ${tx.json({ ...parsed.data, bank_accounts: accounts } as never)})`;
    });
    return back(c, '/einstellungen/firma', { ok: 'Firmendaten gespeichert. Gilt für neue Rechnungen.' });
  });
}
