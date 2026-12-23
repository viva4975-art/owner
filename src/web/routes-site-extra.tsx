import { listWordTemplates } from '../services/word-templates.js';
import { WordTemplateBox } from './routes-word-templates.js';
import { formatDateDe, todayBerlin } from '../domain/invoice/calc.js';
import { AttendanceForm, attendancePdfForSites, attendanceQuery } from './attendance-form.js';
import { listKeys, nextKeyNo } from '../services/inventory.js';
import { listOffers } from '../services/offers.js';
import { listFiles } from '../services/uploads.js';
import { type Ctx, UUID, assertSite } from './app.js';
import { BusinessError } from '../services/errors.js';
import {
  FOLDER_QUESTIONS,
  type FolderInfo,
  buildFolderPdf,
  buildPostersPdf,
  getPosters,
  sitePosters,
  saveFolderArt,
  FOLDER_ART_LABEL,
  buildFolderZip,
  folderFacts,
  packageInfo,
  saveFolderInfo,
  saveRiskCheck,
  saveSiteSpecial,
} from '../services/site-folder.js';
import { DocFoldAll, FileArea, docOpen } from './files.js';
import { fillHospital } from '../services/hospital.js';
import { buildRiskAssessmentPdf, riskFacts } from '../services/risk-assessment.js';
import { listSafetySheets } from '../services/safety-sheets.js';
import { zipHref } from './routes-files.js';
import { Icon } from './icons.js';
import { raw } from 'hono/html';
import { pictoSvg } from '../pdf/pictos.js';
import { SPUEL_POSTERS } from '../pdf/posters.js';
import { anz, dateDe } from './layout.js';
import { OfferTable } from './pages-offers.js';

/** Dokumentarten am Objekt; die ersten drei sind Pflicht (fehlende werden rot angezeigt). */
export const SITE_DOC_CATEGORIES: { name: string; required: boolean; hint: string }[] = [
  {
    name: 'Raumbuch',
    required: true,
    hint: 'Räume, Flächen, Intervalle (z. B. Excel oder PDF vom Auftraggeber)',
  },
  {
    name: 'Leistungsverzeichnis',
    required: true,
    hint: 'Leistungsbeschreibung / LV aus Vertrag oder Ausschreibung',
  },
  { name: 'Revierplan', required: true, hint: 'Grundrisse mit Revieren der Reinigungskräfte' },
  { name: 'Vertrag', required: false, hint: 'Reinigungsvertrag, Nachträge' },
  { name: 'Fotos', required: false, hint: 'Fotos mit Stempel aus der App (Verwaltung → Foto)' },
  { name: 'Schlüssel', required: false, hint: 'Schlüsselübergabeprotokolle, Schließpläne' },
  { name: 'Sonstiges', required: false, hint: 'Hausordnung, Pläne, Fotos …' },
];

/** Objekt-Reiter Angebote, Dokumente und Schlüssel. */
export function registerSiteExtraRoutes({ app, deps, shells, back }: Ctx) {
  const { sql, env } = deps;

  // ------------------------------------------------------------------ Objektordner
  app.get(`/objekte/:id{${UUID}}/objektordner`, (c) =>
    shells.site!(c, 'objektordner', async (s) => {
      const f = await folderFacts(sql, s.id);
      const pkg = await packageInfo(sql);
      const asks = f.missing.filter((m) => m.key);
      const sdbCount = (await listSafetySheets(sql)).length;
      const spuel = f.art === 'spuelkueche';
      const posters = await sitePosters(sql, f.art);
      const canEditPosters = ['admin', 'buchhaltung', 'personal'].includes(c.get('user').role);
      const [{ workers } = { workers: 0 }] = await sql<{ workers: number }[]>`
        select count(distinct employee_id)::int as workers from app.shift_plans
         where site_id = ${s.id} and employee_id is not null and (valid_until is null or valid_until >= current_date)`;
      const links = f.missing.filter((m) => !m.key);
      const risk = await riskFacts(sql, s.id, f.art);
      return (
        <>
          <form
            method="post"
            action={`/objekte/${s.id}/objektordner/art`}
            class="card"
            style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;padding:10px 14px"
          >
            <b>Art des Objektordners:</b>
            <div class="bgroup" role="group" aria-label="Art des Objektordners">
              {(['reinigung', 'spuelkueche'] as const).map((a) => (
                <button
                  type="submit"
                  name="art"
                  value={a}
                  class={f.art === a ? 'on' : ''}
                  aria-pressed={f.art === a ? 'true' : 'false'}
                  data-noback
                >
                  {FOLDER_ART_LABEL[a]}
                </button>
              ))}
            </div>
            <span class="small mut">
              {spuel
                ? 'Spüldienst in der Mensa: Gefährdungsbeurteilung, Aushänge, Leistungsbeschreibung und Hygiene für die Spülküche.'
                : 'Unterhaltsreinigung: Aushänge für den Putzraum, Raumbuch, Revierplan und die Vorlagen aus dem Paket.'}
            </span>
          </form>
          <div class="card">
            <div class="actions" style="margin-top:0;justify-content:space-between">
              <div>
                <h3 style="margin:0">
                  {spuel ? 'Objektordner Spülküche' : 'Objektordner'} für {s.name}
                </h3>
                <div class="small mut">
                  Ein PDF zum Ausdrucken mit allen Unterlagen, Aushängen und der Anwesenheitsliste – fertig
                  ausgefüllt, Register-Nummern am Rand.
                </div>
              </div>
              <div class="actions" style="margin:0">
                <a class="btn" href={`/objekte/${s.id}/objektordner.pdf`} target="_blank">
                  <Icon name="download" /> Objektordner als PDF (zum Drucken)
                </a>
                {!spuel && (
                  <a class="btn sec sm" href={`/objekte/${s.id}/objektordner.zip`}>
                    Word-Dateien (ZIP)
                  </a>
                )}
              </div>
            </div>
            {posters.length > 0 && (
              <details class="poster-box fold-sec">
                <summary>
                  <b>{spuel ? 'Aushänge für die Spülküche' : 'Aushänge für den Putzraum'}</b>{' '}
                  <span class="small mut">({posters.length} Aushänge)</span>
                </summary>
                <div class="poster-head">
                  <div class="small mut">
                    Mit den Angaben dieses Objekts – gesamt oder einzeln zum Aushängen.
                  </div>
                  <a class="btn sec" href={`/objekte/${s.id}/aushang/alle.pdf`} target="_blank">
                    <Icon name="download" /> Alle Aushänge ({posters.length} Seiten)
                  </a>
                </div>
                <div class="poster-grid">
                  {posters.map((p) => (
                    <a class="poster-tile" href={`/objekte/${s.id}/aushang/${p.key}.pdf`} target="_blank">
                      {p.sketch ? (
                        <img
                          class="poster-sk"
                          src={`/aushaenge/skizze/${p.sketch}.png`}
                          alt=""
                          loading="lazy"
                        />
                      ) : (
                        <span class="poster-ic">{raw(pictoSvg(p.icon, 26))}</span>
                      )}
                      <span class="poster-t">
                        <b>{p.title}</b>
                        <span class="small mut">
                          {p.steps.length} Schritte{p.sketch ? ' · Skizze' : ''}
                        </span>
                      </span>
                      <span class="poster-dl" title="PDF herunterladen">
                        <Icon name="download" />
                      </span>
                    </a>
                  ))}
                </div>
                <div class="actions" style="margin:8px 0 0">
                  {sdbCount > 0 && (
                    <a class="btn sec sm" href="/sicherheitsdatenblaetter.pdf" target="_blank">
                      <Icon name="download" /> Sicherheitsdatenblätter ({sdbCount})
                    </a>
                  )}
                  {canEditPosters && !spuel && (
                    <a class="small" href="/einstellungen/objektordner/aushaenge" style="align-self:center">
                      Texte der Aushänge ändern
                    </a>
                  )}
                </div>
              </details>
            )}
            {posters.length === 0 && sdbCount > 0 && (
              <div class="actions">
                <a class="btn sec sm" href="/sicherheitsdatenblaetter.pdf" target="_blank">
                  <Icon name="download" /> Sicherheitsdatenblätter ({sdbCount})
                </a>
              </div>
            )}
            <details class="poster-box fold-sec" open={!f.info.gbu_am}>
              <summary>
                <b>Gefährdungsbeurteilung</b>{' '}
                <span class="small mut">
                  {f.info.gbu_am
                    ? `(Kontrolle am ${formatDateDe(f.info.gbu_am)})`
                    : '(Wirksamkeitskontrolle noch nicht eingetragen)'}
                </span>
              </summary>
              <div class="poster-head">
                <div>
                  <div class="small mut">
                    {spuel
                      ? 'Für den Spüldienst in der Spülküche – steht als eigener Abschnitt im Objektordner-PDF.'
                      : 'Automatisch aus den Leistungen des Objekts – steht als eigener Abschnitt im Objektordner-PDF.'}{' '}
                    Beurteilte Tätigkeiten:{' '}
                    {risk.modules.map((m) => `${m.module.title} (${m.reason})`).join(' · ')}. Neue
                    Leistungsart am Objekt = beim nächsten Erstellen automatisch dabei.
                  </div>
                </div>
                <a class="btn sec" href={`/objekte/${s.id}/gefaehrdungsbeurteilung.pdf`} target="_blank">
                  <Icon name="download" /> Gefährdungsbeurteilung (PDF)
                </a>
              </div>
              <form
                method="post"
                action={`/objekte/${s.id}/gefaehrdungsbeurteilung/kontrolle`}
                class="row"
                style="gap:8px;align-items:end;flex-wrap:wrap;margin-top:10px"
              >
                <div>
                  <label for="gbu-am" class="small">
                    Wirksamkeitskontrolle am
                  </label>
                  <input id="gbu-am" type="date" name="am" value={f.info.gbu_am ?? ''} required />
                </div>
                <div style="flex:1;min-width:200px">
                  <label for="gbu-durch" class="small">
                    durchgeführt von
                  </label>
                  <input
                    id="gbu-durch"
                    name="durch"
                    value={f.info.gbu_durch ?? f.manager?.name ?? ''}
                    required
                    maxlength={200}
                  />
                </div>
                <button class="btn sm" data-noback>
                  Speichern
                </button>
                <div class="small mut" style="flex-basis:100%">
                  {f.info.gbu_am
                    ? `Steht so in der Gefährdungsbeurteilung: Kontrolle am ${formatDateDe(f.info.gbu_am)} durch ${f.info.gbu_durch ?? '–'}, Maßnahmen umgesetzt und wirksam.`
                    : 'Noch nicht eingetragen – nach der Begehung Datum und Person eintragen, dann steht es in der Gefährdungsbeurteilung (ohne Unterschrift).'}
                </div>
              </form>
            </details>
            <details class="poster-box fold-sec">
              <summary>
                <b>Anwesenheitsliste</b> <span class="small mut">(zwei Monate je Seite)</span>
              </summary>
              <AttendanceForm action={`/objekte/${s.id}/anwesenheit.pdf`} />
            </details>
            {!pkg && !spuel && (
              <div class="flash warn" style="margin-bottom:0">
                Das Vorlagenpaket (ZIP „Objektordner-Komplettpaket“) ist noch nicht hochgeladen – unter{' '}
                <a href="/einstellungen/objektordner">Einstellungen → Objektordner-Vorlagen</a>. Bis dahin
                enthält der Ordner nur die PDFs aus der App.
              </div>
            )}
          </div>
          {f.missing.length > 0 ? (
            <div class="flash warn">
              <b>Es fehlen noch {f.missing.length} Angaben</b> – solange sie fehlen, lässt der Ordner die
              betreffenden Zeilen weg (es bleibt nichts zum Ausfüllen von Hand).
              {links.length > 0 && (
                <ul style="margin:6px 0 0 18px">
                  {links.map((m) => (
                    <li>{m.href ? <a href={m.href}>{m.label}</a> : m.label}</li>
                  ))}
                </ul>
              )}
            </div>
          ) : (
            <div class="flash ok">Alle Angaben für den Objektordner sind vorhanden.</div>
          )}
          <details class="card fold-sec" open={asks.length > 0} id="angaben">
            <summary>
              <b>Angaben für den Objektordner</b>{' '}
              <span class="small mut">
                {asks.length > 0 ? `(${asks.length} fehlen)` : '(Kontakte, Notfall, Abfall, Sonstiges)'}
              </span>
            </summary>
            <form method="post" action={`/objekte/${s.id}/objektordner`}>
              {asks.length > 0 && (
                <p class="small" style="margin-top:0;color:var(--err)">
                  Bitte ausfüllen: {asks.map((m) => m.label).join(', ')}
                </p>
              )}
              {['Kontakte', 'Notfall- und Meldeplan', 'Abfall', 'Sonstiges'].map((g) => (
                <>
                  <div class="group-title">{g}</div>
                  <div class="grid">
                    {FOLDER_QUESTIONS.filter((q) => (q.group ?? 'Kontakte') === g).map((q) => (
                      <div>
                        <label for={`fi-${q.key}`}>
                          {q.label}
                          {q.required && !f.info[q.key] && asks.some((m) => m.key === q.key) ? ' *' : ''}
                        </label>
                        <input
                          id={`fi-${q.key}`}
                          name={q.key}
                          value={f.info[q.key] ?? ''}
                          placeholder={
                            q.key === 'ansprechpartner' && f.contact
                              ? `aus Kontakten: ${f.contact.name}`
                              : q.key === 'ansprechpartner_tel' && f.contact?.phone
                                ? `aus Kontakten: ${f.contact.phone}`
                                : q.hint
                          }
                          style={asks.some((m) => m.key === q.key) ? 'border-color:var(--err)' : ''}
                        />
                        {q.key === 'krankenhaus' && (
                          <button
                            class="btn ghost sm"
                            type="submit"
                            formaction={`/objekte/${s.id}/objektordner/krankenhaus`}
                            formnovalidate
                          >
                            {f.info.krankenhaus ? 'Neu ermitteln' : 'Automatisch ermitteln'}
                          </button>
                        )}
                        {q.key === 'ersthelfer' && (
                          <div class="small">
                            Ersthelfer ist automatisch die Objektleitung
                            {f.manager ? ` (${f.manager.name})` : ' – noch keine Objektleitung zugeordnet'}.
                          </div>
                        )}
                        {q.key === 'ersthelfer' && (
                          <div class="small mut">
                            {anz(workers, 'Reinigungskraft', 'Reinigungskräfte')} eingeplant. Ein Ersthelfer
                            ist Pflicht, sobald 2 oder mehr Beschäftigte gleichzeitig arbeiten (bis 20
                            Personen 1, darüber 10 %; § 26 DGUV Vorschrift 1) – sonst reicht der Notruf 112.
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </>
              ))}
              <div class="formfoot">
                <button class="btn">Speichern</button>
              </div>
            </form>
          </details>
          <div class="card small">
            <b>Bereits aus der App übernommen:</b> Objekt, Adresse, Kunde, Objektleitung
            {f.manager
              ? ` (${f.manager.name}${f.manager.phone ? `, ${f.manager.phone}` : ''})`
              : ' – fehlt'}, {f.rooms} Räume, {f.services} Leistungen, {f.plans} Einsätze, {f.keys} Schlüssel.
          </div>
        </>
      );
    }),
  );

  app.post(`/objekte/:id{${UUID}}/objektordner`, async (c) => {
    const id = c.req.param('id');
    assertSite(c, id);
    const b = await c.req.parseBody();
    const info: FolderInfo = {};
    for (const q of FOLDER_QUESTIONS) if (typeof b[q.key] === 'string') info[q.key] = b[q.key] as string;
    await saveFolderInfo(sql, id, info, c.get('actor'));
    return back(c, `/objekte/${id}/objektordner`, { ok: 'Angaben gespeichert.' });
  });

  app.post(`/objekte/:id{${UUID}}/objektordner/art`, async (c) => {
    const id = c.req.param('id');
    assertSite(c, id);
    const b = await c.req.parseBody();
    const art = b.art === 'spuelkueche' ? 'spuelkueche' : 'reinigung';
    await saveFolderArt(sql, id, art, c.get('actor'));
    return back(c, `/objekte/${id}/objektordner`, { ok: `Objektordner: ${FOLDER_ART_LABEL[art]}.` });
  });

  app.post(`/objekte/:id{${UUID}}/objektordner/besonderheiten`, async (c) => {
    const id = c.req.param('id');
    assertSite(c, id);
    const b = await c.req.parseBody();
    await saveSiteSpecial(
      sql,
      id,
      typeof b.besonderheiten === 'string' ? b.besonderheiten : '',
      c.get('actor'),
    );
    return back(c, `/objekte/${id}#besonderheiten`, { ok: 'Besonderheiten gespeichert.' });
  });

  app.post(`/objekte/:id{${UUID}}/objektordner/krankenhaus`, async (c) => {
    const id = c.req.param('id');
    assertSite(c, id);
    const text = await fillHospital(sql, id, c.get('actor'), { force: true });
    return back(
      c,
      `/objekte/${id}/objektordner`,
      text
        ? { ok: `Nächstes Krankenhaus: ${text} – bitte einmal prüfen.` }
        : {
            fehler:
              'Kein Krankenhaus gefunden (Adresse prüfen oder Internetverbindung) – bitte von Hand eintragen.',
          },
    );
  });

  app.get(`/objekte/:id{${UUID}}/aushang/:file`, async (c) => {
    const id = c.req.param('id');
    assertSite(c, id);
    const key = c.req.param('file').replace(/\.pdf$/, '');
    if (key !== 'alle' && ![...(await getPosters(sql)), ...SPUEL_POSTERS].some((p) => p.key === key))
      return c.notFound();
    if (key === 'alle' || key === 'notfall') await fillHospital(sql, id, c.get('actor'));
    const r = await buildPostersPdf(deps, id, key === 'alle' ? undefined : key);
    return c.body(r.pdf as Uint8Array<ArrayBuffer>, 200, {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(r.name)}`,
      'Cache-Control': 'private, no-store',
    });
  });

  app.get(`/objekte/:id{${UUID}}/objektordner.zip`, async (c) => {
    const id = c.req.param('id');
    assertSite(c, id);
    await fillHospital(sql, id, c.get('actor'));
    const r = await buildFolderZip(deps, id);
    return c.body(r.zip as Uint8Array<ArrayBuffer>, 200, {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(r.name)}`,
      'Cache-Control': 'private, no-store',
    });
  });

  app.get(`/objekte/:id{${UUID}}/objektordner.pdf`, async (c) => {
    const id = c.req.param('id');
    assertSite(c, id);
    await fillHospital(sql, id, c.get('actor'));
    const q = c.req.query('art');
    const r = await buildFolderPdf(deps, id, q === 'spuelkueche' || q === 'reinigung' ? q : undefined);
    return c.body(r.pdf as Uint8Array<ArrayBuffer>, 200, {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(r.name)}`,
      'Cache-Control': 'private, no-store',
    });
  });

  app.post(`/objekte/:id{${UUID}}/gefaehrdungsbeurteilung/kontrolle`, async (c) => {
    const id = c.req.param('id');
    assertSite(c, id);
    const b = await c.req.parseBody();
    await saveRiskCheck(
      sql,
      id,
      typeof b.am === 'string' ? b.am : '',
      typeof b.durch === 'string' ? b.durch : '',
      c.get('actor'),
    );
    return back(c, `/objekte/${id}/objektordner`, { ok: 'Wirksamkeitskontrolle gespeichert.' });
  });

  /** Gefährdungsbeurteilung des Objekts (Ahmed 05.11.2026) – auch im Objektordner-PDF/ZIP enthalten */
  app.get(`/objekte/:id{${UUID}}/gefaehrdungsbeurteilung.pdf`, async (c) => {
    const id = c.req.param('id');
    assertSite(c, id);
    const q = c.req.query('art');
    const art = q === 'spuelkueche' || q === 'reinigung' ? q : (await folderFacts(sql, id)).art;
    const r = await buildRiskAssessmentPdf(deps, id, art);
    return c.body(r.pdf as Uint8Array<ArrayBuffer>, 200, {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(r.name)}`,
      'Cache-Control': 'private, no-store',
    });
  });

  /** Anwesenheitsliste: zwei Monate nebeneinander je Seite (Ahmed 10.10.) */
  app.get(`/objekte/:id{${UUID}}/anwesenheit.pdf`, async (c) => {
    const id = c.req.param('id');
    assertSite(c, id);
    const { month, pages } = attendanceQuery((k) => c.req.query(k));
    const pdf = await attendancePdfForSites(sql, [id], month, pages);
    const [f] = await sql<{ site_no: string }[]>`select site_no from app.sites where id = ${id}`;
    return c.body(pdf as Uint8Array<ArrayBuffer>, 200, {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="Anwesenheitsliste_${f?.site_no ?? 'Objekt'}_${month}.pdf"`,
      'Cache-Control': 'private, no-store',
    });
  });

  // ------------------------------------------------------------------ Angebote
  app.get(`/objekte/:id{${UUID}}/angebote`, (c) =>
    shells.site!(c, 'angebote', async (s) => (
      <>
        <div class="actions" style="margin-top:0">
          <a class="btn sm" href={`/neu?typ=angebot&kunde=${s.customer_id}&objekt=${s.id}`}>
            + Angebot für dieses Objekt
          </a>
        </div>
        <OfferTable rows={await listOffers(sql, { siteId: s.id })} showCustomer={false} />
        <p class="small mut">
          Das Objekt steht auf dem Angebot über der Anrede („Objekt: Name (Nr.), Adresse“).
        </p>
      </>
    )),
  );

  // ------------------------------------------------------------------ Dokumente
  // Pflichtdokument je Objekt abwählen („nicht nötig“) bzw. wieder als Pflicht führen (Ahmed 17.10.)
  app.post(`/objekte/:id{${UUID}}/dokumente/pflicht`, async (c) => {
    const id = c.req.param('id');
    assertSite(c, id);
    const b = await c.req.parseBody();
    const cat = String(b.category ?? '');
    if (!SITE_DOC_CATEGORIES.some((k) => k.required && k.name === cat))
      throw new BusinessError('Unbekannte Dokumentart');
    const needed = b.needed === '1';
    await sql.begin(async (tx) => {
      await tx`update app.sites set docs_not_needed = ${
        needed
          ? tx`array_remove(docs_not_needed, ${cat})`
          : tx`array_append(array_remove(docs_not_needed, ${cat}), ${cat})`
      } where id = ${id}`;
      await tx`insert into app.audit_log (actor, action, entity, entity_id, details)
               values (${c.get('actor')}, ${needed ? 'doc_required' : 'doc_not_needed'}, 'site', ${id},
                       ${tx.json({ category: cat })})`;
    });
    return back(c, `/objekte/${id}/dokumente#kat-${cat}`, {
      ok: needed ? `${cat} ist wieder Pflicht.` : `${cat} ist für dieses Objekt nicht nötig.`,
    });
  });

  app.get(`/objekte/:id{${UUID}}/dokumente`, (c) =>
    shells.site!(c, 'dokumente', async (s) => {
      const files = await listFiles(sql, { type: 'site', id: s.id });
      const known = new Set(SITE_DOC_CATEGORIES.map((k) => k.name));
      const [{ docs_not_needed: notNeeded } = { docs_not_needed: [] as string[] }] = await sql<
        { docs_not_needed: string[] }[]
      >`select docs_not_needed from app.sites where id = ${s.id}`;
      const isRequired = (k: (typeof SITE_DOC_CATEGORIES)[number]) =>
        k.required && !notNeeded.includes(k.name);
      const missing = SITE_DOC_CATEGORIES.filter(
        (k) => isRequired(k) && !files.some((f) => f.category === k.name),
      );
      const other = files.filter((f) => !f.category || !known.has(f.category));
      return (
        <>
          <div class="actions" style="margin-top:0">
            {files.length > 0 && (
              <a class="btn sm sec" href={zipHref('site', s.id, `Objekt_${s.site_no}`)}>
                Alle als ZIP herunterladen
              </a>
            )}
            <a class="btn sm sec" href={`/brief?an=objekt&id=${s.id}`}>
              Freien Brief schreiben
            </a>
            {c.get('user').role !== 'objektleitung' && (
              <>
                <a class="btn sm sec" href={`/objekte/${s.id}/vertrag?art=reinigung`}>
                  Reinigungsvertrag erstellen
                </a>
                <a class="btn sm sec" href={`/objekte/${s.id}/vertrag?art=aue`}>
                  Arbeitnehmerüberlassungsvertrag erstellen
                </a>
              </>
            )}
          </div>
          {c.get('user').role !== 'objektleitung' && (
            <div class="actions" style="margin-top:0">
              <a class="btn sm sec" href={`/zyklisch?kunde=${s.customer_id}&objekt=${s.id}`}>
                Zyklische Arbeiten (Liste zum Abzeichnen)
              </a>
            </div>
          )}
          <details class="card doc-cat">
            <summary>
              <b>Anwesenheitsliste drucken</b>{' '}
              <span class="mut small">(zwei Monate je Seite, z. B. für den Kunden)</span>
            </summary>
            <AttendanceForm action={`/objekte/${s.id}/anwesenheit.pdf`} />
          </details>
          {missing.length > 0 ? (
            <div class="flash warn">
              Pflichtdokumente fehlen: <b>{missing.map((m) => m.name).join(', ')}</b>
            </div>
          ) : (
            <div class="flash ok">Alle Pflichtdokumente sind vorhanden.</div>
          )}
          <div style="margin:0 0 8px">
            <DocFoldAll />
          </div>
          {SITE_DOC_CATEGORIES.map((k) => {
            const list = files.filter((f) => f.category === k.name);
            return (
              <details class="doc-cat card" id={`kat-${k.name}`} open={docOpen(list.length)}>
                <summary>
                  <b>{k.name}</b> <span class="mut small">({list.length})</span>
                  {k.required &&
                    (list.length ? (
                      <span class="tag ok">vorhanden</span>
                    ) : isRequired(k) ? (
                      <span class="tag err">Pflicht – fehlt</span>
                    ) : (
                      <span class="tag">nicht nötig</span>
                    ))}
                </summary>
                {k.required && !list.length && (
                  <form method="post" action={`/objekte/${s.id}/dokumente/pflicht`} style="margin:0 0 6px">
                    <input type="hidden" name="category" value={k.name} />
                    <input type="hidden" name="needed" value={isRequired(k) ? '' : '1'} />
                    <button class="btn sm ghost">
                      {isRequired(k) ? 'Für dieses Objekt nicht nötig' : 'Wieder als Pflicht führen'}
                    </button>
                  </form>
                )}
                <p class="small mut" style="margin:0 0 6px">
                  {k.hint}
                </p>
                <FileArea
                  link={{ type: 'site', id: s.id }}
                  files={list}
                  category={k.name}
                  title={`${k.name} hochladen`}
                  hint="PDF, Excel, Bilder – auch große Dateien"
                  maxBytes={env.UPLOAD_MAX_BYTES}
                />
              </details>
            );
          })}
          {other.length > 0 && (
            <details class="doc-cat card" open={docOpen(other.length)}>
              <summary>
                <b>Weitere Dateien</b> <span class="mut small">({other.length})</span>
              </summary>
              <FileArea
                link={{ type: 'site', id: s.id }}
                files={other}
                maxBytes={env.UPLOAD_MAX_BYTES}
                listOnly
              />
            </details>
          )}
          <p class="small mut">
            Dateien werden unveränderbar abgelegt (Prüfsumme SHA-256). Neue Fassung = neue Datei.
          </p>
          <WordTemplateBox
            templates={[
              ...(await listWordTemplates(sql, 'objekt')),
              ...(c.get('sites') ? [] : await listWordTemplates(sql, 'kunde')),
            ]}
            target={{ type: 'site', id: s.id }}
          />
        </>
      );
    }),
  );

  // ------------------------------------------------------------------ Schlüssel
  app.get(`/objekte/:id{${UUID}}/schluessel`, (c) =>
    shells.site!(c, 'schluessel', async (s) => {
      const keys = (await listKeys(sql)).filter((k) => k.site_id === s.id);
      const employees = await sql<{ id: string; name: string; here: boolean }[]>`
        select e.id, e.last_name || ', ' || coalesce(e.first_name, '') as name,
               exists (select 1 from app.employee_sites es where es.employee_id = e.id and es.site_id = ${s.id}) as here
          from app.employees e where e.status = 'aktiv'
           -- Objektleitung: nur Leute dieses Objekts (zugeordnet oder eingeplant)
           and (${c.get('sites') === null}
                or exists (select 1 from app.employee_sites es where es.employee_id = e.id and es.site_id = ${s.id})
                or exists (select 1 from app.shift_plans sp where sp.employee_id = e.id and sp.site_id = ${s.id}
                             and (sp.valid_until is null or sp.valid_until >= ${todayBerlin()})))
         order by 3 desc, e.last_name, e.first_name`;
      const back = `/objekte/${s.id}/schluessel`;
      const nextNo = await nextKeyNo(sql, s.id);
      const out = keys.filter((k) => k.holder_employee_id || k.holder_supplier_id).length;
      const lost = keys.filter((k) => k.lost_at).length;
      return (
        <>
          <p class="mut" style="margin-top:0">
            {keys.length} Schlüssel, davon {out} ausgegeben
            {lost > 0 && (
              <>
                {' '}
                und <b style="color:var(--danger,#b42318)">{lost} verloren</b>
              </>
            )}
            . Jede Ausgabe, Rückgabe und jeder Verlust wird unveränderbar protokolliert.
          </p>
          <div class="tbl">
            <table>
              <thead>
                <tr>
                  <th>Interne Nr.</th>
                  <th>Beschreibung</th>
                  <th class="r">Anzahl</th>
                  <th>Bei</th>
                  <th>Ausgabe / Rückgabe</th>
                </tr>
              </thead>
              <tbody>
                {keys.map((k) => (
                  <tr>
                    <td>
                      <a href={`/schluessel/${k.id}`}>
                        <b>{k.key_no}</b>
                      </a>
                    </td>
                    <td>
                      {k.description}
                      {k.key_mark && <div class="small mut">Nr. auf dem Schlüssel: {k.key_mark}</div>}
                      {k.notes && <div class="small mut">{k.notes}</div>}
                    </td>
                    <td class="r">{k.quantity}</td>
                    <td>
                      {k.lost_at ? (
                        <>
                          <span class="tag err">verloren</span>
                          <div class="small mut">seit {dateDe(k.lost_at)}</div>
                        </>
                      ) : k.holder_name ? (
                        <>
                          <span class="tag warn">{k.holder_name}</span>
                          <div class="small mut">seit {dateDe(k.issued_at)}</div>
                        </>
                      ) : (
                        <>
                          <span class="tag ok">im Büro</span>
                          <div class="small mut">
                            {k.box_slot ? (
                              `Kasten Nr. ${k.box_slot}`
                            ) : (
                              <span style="color:var(--warn,#b54708)">Kasten-Nr. fehlt</span>
                            )}
                          </div>
                        </>
                      )}
                    </td>
                    <td>
                      <form
                        method="post"
                        action={`/schluessel/${k.id}/buchen`}
                        style="display:flex;gap:6px;align-items:center;margin:0"
                      >
                        <input type="hidden" name="back" value={back} />
                        <input type="hidden" name="at" value={todayBerlin()} />
                        {k.lost_at ? (
                          <a class="btn sm sec" href={`/schluessel/${k.id}`}>
                            Wiedergefunden …
                          </a>
                        ) : k.holder_employee_id || k.holder_supplier_id ? (
                          <button class="btn sm sec" name="action" value="rueckgabe">
                            Rückgabe heute
                          </button>
                        ) : (
                          <>
                            <select name="employee_id" required aria-label="Mitarbeiter">
                              <option value="">– an … –</option>
                              {employees.map((e) => (
                                <option value={e.id}>
                                  {e.name}
                                  {e.here ? '' : ' (anderes Objekt)'}
                                </option>
                              ))}
                            </select>
                            <button class="btn sm" name="action" value="ausgabe">
                              Ausgeben
                            </button>
                          </>
                        )}
                      </form>
                    </td>
                  </tr>
                ))}
                {!keys.length && (
                  <tr>
                    <td colspan={5} class="mut">
                      Noch keine Schlüssel für dieses Objekt.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div class="actions" id="neu" style="margin-top:14px">
            <a class="btn" href={`/schluessel/neu?objekt=${s.id}&zurueck=${encodeURIComponent(back)}`}>
              <Icon name="plus" size={14} /> Schlüssel erfassen
            </a>
            <span class="small mut">Einzelne Schlüssel oder ein Bund – nächste interne Nummer: {nextNo}</span>
          </div>
        </>
      );
    }),
  );
}
