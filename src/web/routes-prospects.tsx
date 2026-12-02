import { randomUUID } from 'node:crypto';
import { todayBerlin } from '../domain/invoice/calc.js';
import {
  ACTIVITY_KIND,
  type ActivityKind,
  PROSPECT_STATUS,
  type Prospect,
  type ProspectStatus,
  addActivity,
  deleteActivity,
  deleteProspect,
  dueState,
  getProspect,
  importProspects,
  isClosed,
  listProspects,
  saveProspect,
} from '../services/prospects.js';
import { toCsv } from '../services/reports.js';
import { BusinessError } from '../services/errors.js';
import { SheetError, readSheet } from '../domain/sheet/sheet.js';
import { applyBranch, canSwitchBranch, inBranch, listBranches } from '../services/branches.js';
import { BranchField } from './branch-field.js';
import { type Ctx, UUID } from './app.js';
import { str } from './forms.js';
import { dateDe } from './layout.js';
import { REGIONS, regionOf } from '../domain/geo/regions.js';

const PAGE = 50;
const STATUSES = Object.keys(PROSPECT_STATUS) as ProspectStatus[];
const nowLocal = () =>
  new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Berlin' }).slice(0, 16).replace(' ', 'T');
const dtDe = (d: Date) =>
  d.toLocaleString('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'medium', timeStyle: 'short' });

/** Offener Lead ohne eine einzige Aktivität (Ahmed 08.11.: „die ohne Aktivität direkt sehen“). */
const noActivity = (p: Prospect) => p.contact_count === 0 && !isClosed(p.status);
const matchFilter = (p: Prospect, f: string, isDue: (p: Prospect) => boolean) =>
  f === 'due' ? isDue(p) : f === 'ohne' ? noActivity(p) : f ? p.status === f : true;

/** Region-Filter (Ahmed 23.11.): Name der Region oder „ohne“. */
const matchRegion = (p: Prospect, r: string) => !r || (r === 'ohne' ? !regionOf(p) : regionOf(p) === r);
const regionCounts = (ps: Prospect[]) => {
  const m = new Map<string, number>();
  for (const p of ps) {
    const r = regionOf(p) ?? '';
    m.set(r, (m.get(r) ?? 0) + 1);
  }
  const names = [...new Set([...Object.keys(REGIONS), ...[...m.keys()].filter(Boolean)])];
  return { names: names.sort((a, b) => a.localeCompare(b, 'de')), m };
};

const Badge = ({ s }: { s: ProspectStatus }) => (
  <span class={`badge ${PROSPECT_STATUS[s].tone}`}>{PROSPECT_STATUS[s].label}</span>
);

/** Akquise wie die alte App: Pipeline, Funnel, Wiedervorlage, Aktivitäten. */
export function registerProspectRoutes({ app, deps, page, back }: Ctx) {
  const { sql } = deps;

  // CSV-Export (Ahmed 08.11.): gleiche Suche und gleicher Filter wie die Liste
  app.get('/akquise.csv', async (c) => {
    const today = todayBerlin();
    const q = (c.req.query('q') ?? '').trim().toLowerCase();
    const f = c.req.query('filter') ?? '';
    const rg = c.req.query('region') ?? '';
    const isDue = (p: Prospect) => !!p.followup_on && p.followup_on <= today && !isClosed(p.status);
    const rows = (await listProspects(sql))
      .filter((p) => inBranch(p.branch_id, c.get('branch') ?? null))
      .filter(
        (p) =>
          !q || [p.company, p.contact, p.city, p.object].some((v) => (v ?? '').toLowerCase().includes(q)),
      )
      .filter((p) => matchRegion(p, rg))
      .filter((p) => matchFilter(p, f, isDue));
    const body = toCsv(
      [
        'Firma',
        'Ansprechpartner',
        'Telefon',
        'E-Mail',
        'Ort',
        'Region',
        'Objekt',
        'Quelle',
        'Status',
        'Wiedervorlage',
        'Grund Wiedervorlage',
        'Aktivitäten',
        'Letzte Aktivität',
        'Letzte Aktivität am',
        'Letzte Notiz',
        'Angelegt am',
      ],
      rows.map((p) => [
        p.company,
        p.contact ?? '',
        p.phone ?? '',
        p.email ?? '',
        p.city ?? '',
        regionOf(p) ?? '',
        p.object ?? '',
        p.source ?? '',
        PROSPECT_STATUS[p.status]?.label ?? p.status,
        p.followup_on ? dateDe(p.followup_on) : '',
        p.followup_reason ?? '',
        p.contact_count,
        p.last_kind ? ACTIVITY_KIND[p.last_kind] : '',
        p.last_at ? dtDe(p.last_at) : '',
        (p.last_note ?? '').replace(/\s+/g, ' ').trim(),
        dtDe(p.created_at),
      ]),
    );
    return c.body(body, 200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="akquise_${today}.csv"`,
      'Cache-Control': 'no-store',
    });
  });

  app.post('/akquise/import', async (c) => {
    const b = await c.req.parseBody();
    const file = b.datei;
    if (!(file instanceof File) || !file.size)
      throw new BusinessError('Bitte eine CSV- oder Excel-Datei wählen');
    if (file.size > 10 * 1024 * 1024) throw new BusinessError('Datei zu groß (max. 10 MB)');
    let rows: string[][];
    try {
      rows = readSheet(new Uint8Array(await file.arrayBuffer())).rows;
    } catch (e) {
      if (e instanceof SheetError) throw new BusinessError(e.message);
      throw e;
    }
    const r = await importProspects(
      sql,
      rows,
      { update: b.aktualisieren === '1', branch: c.get('branch') ?? null },
      c.get('actor'),
    );
    const parts = [
      `${r.created} neu`,
      r.updated ? `${r.updated} aktualisiert` : '',
      r.skipped ? `${r.skipped} schon vorhanden (übersprungen)` : '',
    ].filter(Boolean);
    const errs = r.errors.length
      ? ` · ${r.errors.length} Zeile(n) nicht übernommen: ${r.errors
          .slice(0, 8)
          .map((e) => `Zeile ${e.row}: ${e.text}`)
          .join('; ')}${r.errors.length > 8 ? ' …' : ''}`
      : '';
    const unk = r.unknownColumns.length ? ` · nicht übernommene Spalten: ${r.unknownColumns.join(', ')}` : '';
    return back(c, '/akquise', {
      [r.errors.length ? 'fehler' : 'ok']: `Import: ${parts.join(', ')}${errs}${unk}`,
    });
  });

  app.get('/akquise', async (c) => {
    const today = todayBerlin();
    const q = (c.req.query('q') ?? '').trim().toLowerCase();
    const f = c.req.query('filter') ?? '';
    const rg = c.req.query('region') ?? '';
    const pg = Math.max(1, Number(c.req.query('seite') ?? 1) || 1);
    const searched = (await listProspects(sql)).filter(
      (p) =>
        inBranch(p.branch_id, c.get('branch') ?? null) &&
        (!q || [p.company, p.contact, p.city, p.object].some((v) => (v ?? '').toLowerCase().includes(q))),
    );
    const rc = regionCounts(searched);
    const all = searched.filter((p) => matchRegion(p, rg));
    const n = (s: ProspectStatus) => all.filter((p) => p.status === s).length;
    const overdue = all.filter((p) => dueState(p, today) === 'overdue').length;
    const todayN = all.filter((p) => dueState(p, today) === 'today').length;
    const isDue = (p: Prospect) => !!p.followup_on && p.followup_on <= today && !isClosed(p.status);
    const list = all.filter((p) => matchFilter(p, f, isDue));
    const noAct = all.filter((p) => noActivity(p)).length;
    const shown = list.slice((pg - 1) * PAGE, pg * PAGE);
    const won = n('gewonnen');
    const lost = n('verloren');
    const nope = n('kein_interesse');
    const active = n('erstkontakt') + n('interesse_stark') + n('interesse_leicht');
    const conv = won + lost ? Math.round((won / (won + lost)) * 100) : 0;
    const link = (o: { filter?: string; seite?: number }) => {
      const p = new URLSearchParams();
      if (q) p.set('q', q);
      if (rg) p.set('region', rg);
      if (o.filter) p.set('filter', o.filter);
      if (o.seite && o.seite > 1) p.set('seite', String(o.seite));
      const s = p.toString();
      return `/akquise${s ? `?${s}` : ''}`;
    };
    const tile = (key: string, num: number, lbl: string, tone = '') => (
      <a
        class={`stat-card${tone ? ` tone-${tone}` : ''}${f === key ? ' on' : ''}`}
        href={link({ filter: f === key ? '' : key })}
      >
        <div class="stat-num">{num}</div>
        <div class="stat-lbl">{lbl}</div>
      </a>
    );
    const stage = (s: ProspectStatus, last = false) => (
      <div class="ak-stage-w">
        <a class={`ak-stage ${PROSPECT_STATUS[s].tone}`} href={link({ filter: s })}>
          <b>{n(s)}</b>
          <span>{PROSPECT_STATUS[s].label}</span>
        </a>
        {!last && <span class="ak-arrow">↓</span>}
      </div>
    );
    return page(
      c,
      'Akquise',
      'kunden',
      <div class="portal">
        <div class="page-head">
          <div>
            <div class="eyebrow">Vertrieb</div>
            <h1>Akquise</h1>
            <div class="sub">
              {all.length} Einträge in der Pipeline · {overdue + todayN} fällig heute oder überfällig
            </div>
          </div>
          <div class="acts">
            <a class="btn sec" href="/akquise?import=1#import">
              Importieren
            </a>
            <a class="btn sec" href={link({ filter: f }).replace('/akquise', '/akquise.csv')}>
              CSV exportieren
            </a>
            <a class="btn" href={`/akquise/${randomUUID()}`}>
              + Neue Akquise
            </a>
          </div>
        </div>
        <div class="stat-grid">
          {tile('', all.length, 'In Pipeline')}
          {tile('due', overdue + todayN, 'Heute / überfällig', 'err')}
          {tile('ohne', noAct, 'Ohne Aktivität', 'warn')}
          {tile('gewonnen', won, 'Gewonnen', 'ok')}
        </div>
        <form class="toolbar" method="get" action="/akquise">
          {f && <input type="hidden" name="filter" value={f} />}
          <input
            class="search-input"
            type="search"
            name="q"
            value={q}
            placeholder="Suche nach Firma, Ansprechpartner, Ort…"
          />
          <select name="region" aria-label="Region" data-nosearch data-autosubmit>
            <option value="">Alle Regionen ({searched.length})</option>
            {rc.names.map((r) => (
              <option value={r} selected={rg === r}>
                {r} ({rc.m.get(r) ?? 0})
              </option>
            ))}
            <option value="ohne" selected={rg === 'ohne'}>
              ohne Region ({rc.m.get('') ?? 0})
            </option>
          </select>
        </form>
        {c.req.query('import') === '1' && (
          <div class="card ak-import" id="import">
            <h3 style="margin-top:0">Importieren (CSV oder Excel)</h3>
            <form method="post" action="/akquise/import" enctype="multipart/form-data" data-noback>
              <p class="small mut" style="margin-top:6px">
                Erste Zeile = Spaltenüberschriften. Erkannt werden: <b>Firma</b> (Pflicht), Ansprechpartner,
                Telefon, E-Mail, Ort, Region (leer = aus dem Ort), Objekt, Quelle, Status (z. B. Erstkontakt,
                Leichtes/Starkes Interesse, Kein Interesse, Gewonnen, Verloren – leer = Erstkontakt),
                Wiedervorlage (TT.MM.JJJJ), Grund Wiedervorlage, Notiz. Die Datei aus „CSV exportieren“ passt
                direkt. Gleiche Firma + Ort wird nicht doppelt angelegt.
              </p>
              <input type="file" name="datei" accept=".csv,.xlsx,text/csv" required aria-label="Datei" />
              <label class="chk" style="margin-top:8px">
                <input type="checkbox" name="aktualisieren" value="1" /> vorhandene Einträge mit den Angaben
                aus der Datei aktualisieren (leere Zellen ändern nichts)
              </label>
              <div class="actions" style="margin-bottom:0">
                <button class="btn">Importieren</button>
                <a class="btn sec" href="/akquise">
                  Abbrechen
                </a>
              </div>
            </form>
          </div>
        )}
        <div class="ak-funnel">
          <div class="ak-funnel-h">
            <span>Pipeline · Funnel</span>
            <span>
              Aktive Leads: <b>{active}</b> ·{' '}
              <span class="kb-pos">
                Gewonnen: <b>{won}</b>
              </span>{' '}
              · Conversion: <b>{conv}%</b> <span class="mut">(gewonnen/entschieden)</span>
            </span>
          </div>
          <div class="ak-stages">
            {stage('erstkontakt')}
            {stage('interesse_leicht')}
            {stage('interesse_stark')}
            {stage('gewonnen', true)}
          </div>
          {lost + nope > 0 && (
            <div class="ak-funnel-f">
              <span class="kb-neg">
                Verloren: <b>{lost}</b>
              </span>
              <span>
                Kein Interesse: <b>{nope}</b>
              </span>
            </div>
          )}
        </div>
        <div class="pills" style="margin:14px 0">
          <a class={`pill${!f ? ' on' : ''}`} href={link({})}>
            Alle <span>{all.length}</span>
          </a>
          <a
            class={`pill${f === 'due' ? ' on' : ''}${overdue ? ' pill-err' : ''}`}
            href={link({ filter: 'due' })}
          >
            Heute / Überfällig <span>{overdue + todayN}</span>
          </a>
          <a
            class={`pill${f === 'ohne' ? ' on' : ''}${noAct ? ' pill-warn' : ''}`}
            href={link({ filter: 'ohne' })}
          >
            Ohne Aktivität <span>{noAct}</span>
          </a>
          {STATUSES.map((s) => (
            <a class={`pill${f === s ? ' on' : ''}`} href={link({ filter: s })}>
              {PROSPECT_STATUS[s].label} <span>{n(s)}</span>
            </a>
          ))}
        </div>
        {shown.length === 0 ? (
          <div class="empty">Keine Einträge in dieser Kategorie</div>
        ) : (
          <div class="list-cards">
            {shown.map((p) => {
              const d = dueState(p, today);
              return (
                <a class="lc" href={`/akquise/${p.id}`}>
                  <div class="lc-head">
                    <div>
                      <span class="lc-name">{p.company || '(ohne Firma)'}</span>
                      {p.contact && <div class="lc-sub">{p.contact}</div>}
                    </div>
                    <div class="lc-right">
                      <Badge s={p.status} />
                    </div>
                  </div>
                  <div class="lc-details">
                    {p.city && <span>{p.city}</span>}
                    {regionOf(p) && regionOf(p) !== p.city && <span class="badge">Region {regionOf(p)}</span>}
                    {p.phone && <span>{p.phone}</span>}
                    {p.object && <span>{p.object}</span>}
                    {noActivity(p) && <span class="badge warn">noch keine Aktivität</span>}
                    {p.contact_count > 0 && (
                      <span>
                        {p.contact_count} Aktivität{p.contact_count === 1 ? '' : 'en'}
                      </span>
                    )}
                    {p.followup_on && (
                      <span class={d === 'overdue' ? 'ak-over' : d === 'today' ? 'ak-today' : ''}>
                        Wiedervorlage {dateDe(p.followup_on)}
                        {d === 'overdue' ? ' (überfällig)' : d === 'today' ? ' (heute!)' : ''}
                      </span>
                    )}
                  </div>
                  {p.last_kind && p.last_at && (
                    <div class="lc-foot small mut">
                      Zuletzt: {ACTIVITY_KIND[p.last_kind]} am{' '}
                      {p.last_at.toLocaleDateString('de-DE', {
                        timeZone: 'Europe/Berlin',
                        day: '2-digit',
                        month: '2-digit',
                        year: 'numeric',
                      })}
                      {p.last_note && ` · ${p.last_note.slice(0, 60)}${p.last_note.length > 60 ? '…' : ''}`}
                    </div>
                  )}
                </a>
              );
            })}
          </div>
        )}
        {list.length > PAGE && (
          <div class="pager">
            {pg > 1 && <a href={link({ filter: f, seite: pg - 1 })}>‹ zurück</a>}
            <span>
              {(pg - 1) * PAGE + 1}–{Math.min(pg * PAGE, list.length)} von {list.length}
            </span>
            {pg * PAGE < list.length && <a href={link({ filter: f, seite: pg + 1 })}>weiter ›</a>}
          </div>
        )}
      </div>,
    );
  });

  app.get(`/akquise/:id{${UUID}}`, async (c) => {
    const id = c.req.param('id');
    const data = await getProspect(sql, id);
    const branches = canSwitchBranch(c.get('user').role) ? await listBranches(sql) : [];
    const p = data?.p;
    return page(
      c,
      p ? p.company : 'Neue Akquise',
      'kunden',
      <div class="portal">
        <div class="page-head">
          <div>
            <div class="eyebrow">
              <a href="/akquise">Akquise</a>
            </div>
            <h1>{p ? p.company : 'Neue Akquise'}</h1>
            {p && (
              <div class="sub">
                <Badge s={p.status} />
                {p.followup_on && ` · Wiedervorlage ${dateDe(p.followup_on)}`}
              </div>
            )}
          </div>
        </div>
        <div class="cols">
          <form method="post" action={`/akquise/${id}`} class="card">
            <input type="hidden" name="version" value={String(p?.version ?? '')} />
            <div class="grid">
              <div>
                <label for="firma">Firma *</label>
                <input id="firma" name="firma" value={p?.company ?? ''} required />
              </div>
              <div>
                <label for="asp">Ansprechpartner</label>
                <input id="asp" name="asp" value={p?.contact ?? ''} />
              </div>
              <div>
                <label for="tel">Telefon</label>
                <input id="tel" name="tel" type="tel" value={p?.phone ?? ''} />
              </div>
              <div>
                <label for="mail">E-Mail</label>
                <input id="mail" name="mail" type="email" value={p?.email ?? ''} />
              </div>
              <div>
                <label for="ort">Ort</label>
                <input id="ort" name="ort" value={p?.city ?? ''} />
              </div>
              <div>
                <label for="region">Region</label>
                <input
                  id="region"
                  name="region"
                  list="regionen"
                  value={p?.region ?? ''}
                  placeholder={p ? `automatisch: ${regionOf({ city: p.city }) ?? '–'}` : 'leer = aus dem Ort'}
                />
                <datalist id="regionen">
                  {Object.keys(REGIONS).map((r) => (
                    <option value={r} />
                  ))}
                </datalist>
              </div>
              {branches.length > 1 && (
                <div>
                  <BranchField
                    branches={branches}
                    value={p?.branch_id}
                    selected={c.get('branch')}
                    isNew={!p}
                  />
                </div>
              )}
              <div>
                <label for="quelle">Quelle</label>
                <input
                  id="quelle"
                  name="quelle"
                  value={p?.source ?? ''}
                  placeholder="Kaltakquise, Empfehlung…"
                />
              </div>
              <div>
                <label for="objekt">Objekt</label>
                <input
                  id="objekt"
                  name="objekt"
                  value={p?.object ?? ''}
                  placeholder="Was soll gereinigt werden?"
                />
              </div>
              <div>
                <label for="status">Status</label>
                <select id="status" name="status" data-nosearch>
                  {STATUSES.map((s) => (
                    <option value={s} selected={(p?.status ?? 'erstkontakt') === s}>
                      {PROSPECT_STATUS[s].label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label for="wv">Wiedervorlage</label>
                <input id="wv" name="wv" type="date" value={p?.followup_on ?? ''} />
              </div>
              <div>
                <label for="grund">Grund für Wiedervorlage</label>
                <input
                  id="grund"
                  name="grund"
                  value={p?.followup_reason ?? ''}
                  placeholder="z.B. Angebot nachfassen"
                />
              </div>
            </div>
            <div class="formfoot">
              <button class="btn">Speichern</button>
              <a class="btn sec" href="/akquise">
                Abbrechen
              </a>
            </div>
          </form>
          <div>
            {p ? (
              <>
                <form method="post" action={`/akquise/${id}/aktivitaet`} class="card">
                  <h3>Aktivität zu {p.company}</h3>
                  <input type="hidden" name="aid" value={randomUUID()} />
                  <label>Typ</label>
                  <div class="seg ak-types">
                    {(Object.keys(ACTIVITY_KIND) as ActivityKind[]).map((k, i) => (
                      <label>
                        <input type="radio" name="typ" value={k} checked={i === 0} />
                        <span>{ACTIVITY_KIND[k]}</span>
                      </label>
                    ))}
                  </div>
                  <div class="grid">
                    <div>
                      <label for="at">Datum / Zeit</label>
                      <input id="at" name="at" type="datetime-local" value={nowLocal()} required />
                    </div>
                    <div>
                      <label for="ns">Neuer Status (optional)</label>
                      <select id="ns" name="neuer_status" data-nosearch>
                        <option value="">— nicht ändern —</option>
                        {STATUSES.map((s) => (
                          <option value={s}>{PROSPECT_STATUS[s].label}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <label for="notiz">Notiz (was besprochen, Ergebnis, nächste Schritte)</label>
                  <textarea
                    id="notiz"
                    name="notiz"
                    rows={4}
                    placeholder="z.B. Angebot zugesagt, ruft nächste Woche zurück…"
                  />
                  <label for="wv2">Wiedervorlage aktualisieren (optional)</label>
                  <input id="wv2" name="wv" type="date" />
                  <div class="formfoot">
                    <button class="btn">Speichern</button>
                  </div>
                </form>
                <div class="card">
                  <h3>Aktivitäten ({data!.acts.length})</h3>
                  {data!.acts.length === 0 ? (
                    <p class="small mut">Noch keine Aktivitäten erfasst</p>
                  ) : (
                    <ul class="ak-acts">
                      {data!.acts.map((a) => (
                        <li>
                          <div>
                            <b>{ACTIVITY_KIND[a.kind]}</b> <span class="small mut">{dtDe(a.at)}</span>
                            {a.note && <div class="small">{a.note}</div>}
                          </div>
                          <form
                            method="post"
                            action={`/akquise/${id}/aktivitaet/${a.id}/loeschen`}
                            class="inline-form"
                          >
                            <button
                              class="btn sm danger"
                              data-confirm="Diese Aktivität löschen?"
                              title="löschen"
                            >
                              ✕
                            </button>
                          </form>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <form method="post" action={`/akquise/${id}/loeschen`} style="margin-top:8px">
                  <button class="btn sm danger" data-confirm="Diesen Akquise-Eintrag wirklich löschen?">
                    Löschen
                  </button>
                </form>
              </>
            ) : (
              <div class="card small mut">Aktivitäten können nach dem Speichern erfasst werden.</div>
            )}
          </div>
        </div>
      </div>,
    );
  });

  app.post(`/akquise/:id{${UUID}}`, async (c) => {
    const id = c.req.param('id');
    const b = await c.req.parseBody({ all: true });
    const existed = !!(await getProspect(sql, id));
    await saveProspect(
      sql,
      id,
      {
        company: str(b, 'firma') ?? '',
        contact: str(b, 'asp'),
        phone: str(b, 'tel'),
        email: str(b, 'mail'),
        city: str(b, 'ort'),
        region: str(b, 'region'),
        source: str(b, 'quelle'),
        object: str(b, 'objekt'),
        status: str(b, 'status') ?? 'erstkontakt',
        followupOn: str(b, 'wv'),
        followupReason: str(b, 'grund'),
        expectedVersion: str(b, 'version') ? Number(str(b, 'version')) : null,
      },
      c.get('actor'),
    );
    await applyBranch(
      sql,
      'prospects',
      id,
      str(b, 'branch_id') ?? undefined,
      c.get('branch') ?? null,
      !existed,
    );
    return back(c, existed ? '/akquise' : `/akquise/${id}`, { ok: existed ? 'Aktualisiert' : 'Gespeichert' });
  });

  app.post(`/akquise/:id{${UUID}}/aktivitaet`, async (c) => {
    const id = c.req.param('id');
    const b = await c.req.parseBody({ all: true });
    const aid = str(b, 'aid');
    await addActivity(
      sql,
      id,
      {
        id: aid && /^[0-9a-f-]{36}$/.test(aid) ? aid : randomUUID(),
        kind: str(b, 'typ') ?? 'notiz',
        at: str(b, 'at') ?? '',
        note: str(b, 'notiz'),
        newStatus: str(b, 'neuer_status'),
        followupOn: str(b, 'wv'),
      },
      c.get('actor'),
    );
    return back(c, `/akquise/${id}`, { ok: 'Aktivität gespeichert' });
  });

  app.post(`/akquise/:id{${UUID}}/aktivitaet/:aid{${UUID}}/loeschen`, async (c) => {
    await deleteActivity(sql, c.req.param('id'), c.req.param('aid'));
    return back(c, `/akquise/${c.req.param('id')}`, { ok: 'Aktivität gelöscht' });
  });

  app.post(`/akquise/:id{${UUID}}/loeschen`, async (c) => {
    await deleteProspect(sql, c.req.param('id'), c.get('actor'));
    return back(c, '/akquise', { ok: 'Gelöscht' });
  });
}
