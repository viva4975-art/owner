import type { Context } from 'hono';
import { todayBerlin } from '../domain/invoice/calc.js';
import {
  MONTH_NAMES,
  NTH,
  WEEKDAYS,
  cyclicPdf,
  getCyclicSheet,
  parseCyclicInput,
  saveCyclicSheet,
} from '../services/cyclic-tasks.js';
import { BusinessError } from '../services/errors.js';
import { assertSite, type AppEnv, type Ctx } from './app.js';
import { PageHead } from './layout.js';

/*
 * Zyklische Arbeiten (Ahmed 16.12.): je Kunde oder Objekt eine Liste der Arbeiten, die regelmäßig erledigt und
 * abgezeichnet werden (z. B. Gräfelfing: Lagerräume, Geräteraum). Termin immer am n-ten Wochentag des Monats,
 * Feiertage werden übersprungen. Erreichbar über Kunde/Objekt → Dokumente.
 */
const UUID_RE = /^[0-9a-f-]{36}$/;

export function registerCyclicRoutes({ app, deps, page, back }: Ctx) {
  const { sql } = deps;

  async function target(c: Context<AppEnv>, kunde?: string, objekt?: string) {
    let customerId = kunde && UUID_RE.test(kunde) ? kunde : '';
    const siteId = objekt && UUID_RE.test(objekt) ? objekt : null;
    if (siteId) {
      assertSite(c, siteId);
      const [s] = await sql<
        { customer_id: string }[]
      >`select customer_id from app.sites where id = ${siteId}`;
      if (!s) throw new BusinessError('Objekt nicht gefunden');
      customerId = s.customer_id;
    } else if (c.get('sites') !== null) throw new BusinessError('Nur das Büro');
    if (!customerId) throw new BusinessError('Kunde fehlt');
    return { customerId, siteId };
  }
  const url = (t: { customerId: string; siteId: string | null }) =>
    `/zyklisch?kunde=${t.customerId}${t.siteId ? `&objekt=${t.siteId}` : ''}`;

  app.get('/zyklisch', async (c) => {
    const t = await target(c, c.req.query('kunde'), c.req.query('objekt'));
    const s = await getCyclicSheet(sql, t.customerId, t.siteId);
    const [cu] = await sql<{ name: string; customer_no: string | null }[]>`
      select name, customer_no from app.customers where id = ${t.customerId}`;
    const sites =
      c.get('sites') === null
        ? await sql<{ id: string; site_no: string; name: string; street: string | null }[]>`
            select id, site_no, name, street from app.sites
             where customer_id = ${t.customerId} and active order by site_no`
        : [];
    const site = t.siteId
      ? (
          await sql<
            { site_no: string; name: string }[]
          >`select site_no, name from app.sites where id = ${t.siteId}`
        )[0]
      : undefined;
    const crumbs: [string, string][] = site
      ? [
          ['Objekte', '/objekte'],
          [`${site.site_no} · ${site.name}`, `/objekte/${t.siteId}/dokumente`],
        ]
      : [
          ['Kunden', '/kunden'],
          [cu?.name ?? 'Kunde', `/kunden/${t.customerId}/dokumente`],
        ];
    return page(
      c,
      'Zyklische Arbeiten',
      site ? 'objekte' : 'kunden',
      <>
        <PageHead title="Zyklische Arbeiten" crumbs={crumbs} />
        <div class="card" style="max-width:900px">
          {c.get('sites') === null && (
            <form method="get" action="/zyklisch" class="actions" style="margin-top:0;align-items:end">
              <input type="hidden" name="kunde" value={t.customerId} />
              <label>
                Liste für
                <select name="objekt" data-autosubmit>
                  <option value="">Kunde {cu?.name} (ohne Objekt)</option>
                  {sites.map((x) => (
                    <option value={x.id} selected={x.id === t.siteId}>
                      {x.site_no} · {x.name}
                      {x.street ? ` – ${x.street}` : ''}
                    </option>
                  ))}
                </select>
              </label>
            </form>
          )}
          <p class="help">
            Eine Zeile je Bereich, z. B. „Schule: UG Lager Nr. 117, R124“. Die Liste wird je Kunde bzw. Objekt
            gespeichert. Termin immer am gewählten Wochentag; fällt er auf einen Feiertag oder eine
            Schließzeit des Objekts, gilt derselbe Wochentag eine Woche später.
          </p>
          <form method="post" action={url(t)} data-noback>
            <label for="zy-aufg">Zyklische Arbeiten *</label>
            <textarea id="zy-aufg" name="aufgaben" rows={6} maxlength={4000} required>
              {s.tasks}
            </textarea>
            <div class="grid" style="margin-top:10px">
              <label>
                Woche im Monat
                <select name="woche" data-nochips>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option value={n} selected={n === s.nth}>
                      {NTH[n]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Wochentag
                <select name="wochentag" data-nochips>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option value={n} selected={n === s.weekday}>
                      {WEEKDAYS[n]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                ab Monat
                <input type="month" name="ab" value={todayBerlin().slice(0, 7)} required />
              </label>
              <label>
                Anzahl Monate
                <select name="monate" data-nochips>
                  {[3, 6, 12].map((n) => (
                    <option value={n} selected={n === 12}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label class="chk" style="margin-top:8px">
              <input type="checkbox" name="schulferien" checked={s.skipSchool} /> nicht in den Schulferien
              (Bayern) – dann eine Woche später, sonst entfällt der Monat
            </label>
            <div style="margin-top:8px">
              <div class="small mut">Monate ohne Termin</div>
              <div class="actions" style="margin-top:4px;gap:10px">
                {MONTH_NAMES.map((m, i) => (
                  <label class="chk">
                    <input
                      type="checkbox"
                      name="ohne_monat"
                      value={i + 1}
                      checked={s.skipMonths.includes(i + 1)}
                    />{' '}
                    {m.slice(0, 3)}
                  </label>
                ))}
              </div>
            </div>
            <div class="actions">
              <button class="btn" formaction={`${url(t)}&pdf=1`} formtarget="_blank" data-resubmit>
                Speichern &amp; PDF drucken
              </button>
              <button class="btn sec">Nur speichern</button>
            </div>
          </form>
        </div>
      </>,
    );
  });

  app.post('/zyklisch', async (c) => {
    const t = await target(c, c.req.query('kunde'), c.req.query('objekt'));
    const b = await c.req.parseBody({ all: true });
    try {
      const v = parseCyclicInput(b);
      await saveCyclicSheet(sql, t.customerId, t.siteId, v, c.get('actor'));
      if (c.req.query('pdf') === '1') {
        const ab = String(b.ab ?? '');
        const from = /^\d{4}-\d{2}$/.test(ab) ? ab : todayBerlin().slice(0, 7);
        const months = Math.min(24, Math.max(1, Number(b.monate) || 12));
        const { pdf, name } = await cyclicPdf(sql, { ...t, ...v, from, months });
        return c.body(pdf as Uint8Array<ArrayBuffer>, 200, {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `inline; filename="${name}"`,
          'Cache-Control': 'private, no-store',
        });
      }
    } catch (e) {
      if (e instanceof BusinessError) return back(c, url(t), { fehler: e.message });
      throw e;
    }
    return back(c, url(t), { ok: 'Gespeichert.' });
  });
}
