import { formatDateDe } from '../domain/invoice/calc.js';
import { offerTwinsOf } from '../services/number-ranges.js';
import type { Cents, Quantity } from '../domain/money/money.js';
import { inBranch } from '../services/branches.js';
import { randomUUID } from 'node:crypto';
import { todayBerlin } from '../domain/invoice/calc.js';
import { addDays } from '../domain/time/holidays.js';
import { createStartupPlan } from '../services/site-startup.js';
import { getTender, linkOffer } from '../services/tenders.js';
import { BusinessError } from '../services/errors.js';
import { getCustomer, getSite, listCustomers, listServiceTypes, listSites } from '../services/masterdata.js';
import {
  type OfferRow,
  type OfferStatus,
  OFFER_STATUS,
  acceptIntoSite,
  copyOffer,
  getOffer,
  listOffers,
  offerInvoices,
  offerToInvoiceDraft,
  offerContactFull,
  offerSplitTotals,
  offerStats,
  OFFER_PERIODS,
  type OfferPeriod,
  offerPeriodRange,
  recentCustomers,
  renderOfferPdf,
  saveOffer,
  setOfferStatus,
  setLotStatus,
  type LotStatus,
} from '../services/offers.js';
import { orderFromOffer } from '../services/orders.js';
import { listFiles, unlinkFile } from '../services/uploads.js';
import { type Ctx, UUID } from './app.js';
import { FileArea } from './files.js';
import { arr, parseLines, str } from './forms.js';
import { OfferDetail, OfferEditor, OfferList, toOfferEditorLine } from './pages-offers.js';
import { PageHead, anz } from './layout.js';

const versionOf = (v: unknown) => (typeof v === 'string' && v !== '' ? Number(v) : null);

export function registerOfferRoutes({ app, deps, page, back }: Ctx) {
  const { sql, env } = deps;

  app.get('/angebote', async (c) => {
    const zr = (c.req.query('zeitraum') ?? '12m') as OfferPeriod;
    const period: OfferPeriod = zr in OFFER_PERIODS ? zr : '12m';
    const br = c.get('branch') ?? null;
    const [allRaw, stats, custBr] = await Promise.all([
      listOffers(sql),
      offerStats(sql, offerPeriodRange(period, todayBerlin())),
      br
        ? sql<{ id: string; b: string | null }[]>`
            select o.id, coalesce(s.branch_id, c.branch_id) as b from app.offers o
              join app.customers c on c.id = o.customer_id left join app.sites s on s.id = o.site_id`
        : Promise.resolve([] as { id: string; b: string | null }[]),
    ]);
    const obr = new Map(custBr.map((x) => [x.id, x.b]));
    const all = br ? allRaw.filter((o) => inBranch(obr.get(o.id), br)) : allRaw;
    const view = c.req.query('ansicht');
    const status = c.req.query('status');
    let rows = [...all];
    let active = 'offen';
    let title = 'Angebote';
    if (view === 'fristen') return c.redirect('/ausschreibungen');
    if (view === 'fristen-alt') {
      active = 'fristen';
      title = 'Abgabefristen';
      rows = all
        .filter((o) => o.status === 'entwurf' && o.submission_deadline)
        .sort((a, b) => a.submission_deadline!.getTime() - b.submission_deadline!.getTime());
    } else if (status === 'alle') {
      active = 'alle';
    } else if (status && status in OFFER_STATUS) {
      active = status;
      rows = all.filter((o) => o.status === status);
    } else {
      rows = all.filter((o) => o.status === 'entwurf' || o.status === 'versendet');
    }
    const q = (c.req.query('q') ?? '').trim();
    if (q) {
      const words = q.toLowerCase().split(/\s+/);
      rows = rows.filter((o) => {
        const hay = [o.number, o.title, o.customer_name, o.customer_no, o.tender_reference, o.object_text]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return words.every((w) => hay.includes(w));
      });
    }
    const [t] = await sql<{ n: number }[]>`
      select count(*)::int as n from app.tenders where status in ('neu', 'pruefen', 'bearbeitung')`;
    return page(
      c,
      title,
      'angebote',
      <OfferList
        rows={rows}
        all={all}
        active={active}
        title={title}
        stats={stats}
        tenders={t?.n ?? 0}
        period={period}
        q={q}
        page={Number(c.req.query('seite')) || 1}
        ret={(() => {
          const u = new URL(c.req.url);
          return u.pathname + u.search;
        })()}
      />,
    );
  });

  // Angebot anlegen wie Fortytools: Kunde suchen (Nummer oder Name), zuletzt bearbeitete Kunden, dann wählen:
  // Angebot schreiben oder Ausschreibung vormerken (Fristen, Link).
  app.get('/angebote/neu', async (c) => {
    const [customers, recent] = await Promise.all([
      // auch ehemalige Kunden (Ahmed 15.10.: „ehemaliger Kunde wird nicht ausgewählt“)
      listCustomers(sql),
      recentCustomers(sql, c.get('actor'), 12),
    ]);
    return page(
      c,
      'Angebot anlegen',
      'angebote',
      <>
        <PageHead title="Angebot anlegen" crumbs={[['Angebote', '/angebote']]} />
        <div class="cols" style="grid-template-columns:minmax(0,2fr) minmax(0,1fr)">
          <form method="get" action="/angebote/anlegen" class="card">
            <h3 style="margin-top:0">Kunde auswählen</h3>
            <div class="grid">
              <div>
                <label for="kunde_suche">Kunde suchen</label>
                <input
                  id="kunde_suche"
                  name="kunde_suche"
                  list="kunden-liste"
                  autocomplete="off"
                  required
                  autofocus
                  placeholder="Kundennummer oder Name"
                />
                <datalist id="kunden-liste">
                  {customers.map((x) => (
                    <option value={`${x.customer_no} · ${x.name}`}>
                      {x.active ? '' : 'ehemaliger Kunde'}
                    </option>
                  ))}
                </datalist>
              </div>
              <div>
                <label>Was möchten Sie anlegen?</label>
                <div>
                  <label class="chk" style="display:flex;gap:6px;align-items:center;font-weight:normal">
                    <input type="radio" name="art" value="angebot" checked /> Angebot schreiben
                  </label>
                  <label class="chk" style="display:flex;gap:6px;align-items:center;font-weight:normal">
                    <input type="radio" name="art" value="ausschreibung" /> Ausschreibung vormerken
                    (Abgabefrist, Bieterfragen, Link zur Plattform)
                  </label>
                </div>
              </div>
            </div>
            <p class="help">
              Sie können Kunden per Kundennummer oder über den Namen auswählen. Neuer Auftraggeber?{' '}
              <a href="/kunden/neu?interessent=1">Interessent anlegen</a>
            </p>
            <div class="actions">
              <button class="btn">Anlegen</button>
            </div>
          </form>
          <section class="card" style="background:var(--bg)">
            <h3 style="margin-top:0">Einen der zuletzt bearbeiteten Kunden auswählen</h3>
            {recent.length === 0 && <p class="mut small">Noch keine.</p>}
            {recent.map((r) => (
              <div style="margin:3px 0">
                <a href={`/angebote/anlegen?kunde=${r.id}`}>{r.name}</a>{' '}
                <span class="small faint">{r.customer_no}</span>
              </div>
            ))}
          </section>
        </div>
      </>,
    );
  });

  app.get('/angebote/anlegen', async (c) => {
    const q = c.req.query();
    const art = q.art === 'ausschreibung' ? 'ausschreibung' : 'angebot';
    let customerId = q.kunde && /^[0-9a-f-]{36}$/.test(q.kunde) ? q.kunde : null;
    if (!customerId && q.kunde_suche) {
      const term = q.kunde_suche.split(' · ')[0]!.trim();
      const [hit] = await sql<{ id: string }[]>`
        select id from app.customers
         where (customer_no = ${term} or name ilike ${q.kunde_suche.trim()} or name ilike ${`%${term}%`})
         order by (customer_no = ${term}) desc, active desc, name limit 2`;
      customerId = hit?.id ?? null;
    }
    if (!customerId)
      return back(c, '/angebote/neu', { fehler: 'Kunde nicht gefunden – bitte aus der Liste wählen.' });
    return c.redirect(
      art === 'ausschreibung'
        ? `/ausschreibungen/${randomUUID()}?kunde=${customerId}`
        : `/angebote/${randomUUID()}/bearbeiten?kunde=${customerId}`,
    );
  });

  app.get(`/angebote/:id{${UUID}}/bearbeiten`, async (c) => {
    const id = c.req.param('id');
    const data = await getOffer(sql, id);
    if (data && data.offer.status !== 'entwurf') {
      return back(c, `/angebote/${id}`, {
        fehler: 'Abgegebene Angebote sind nicht mehr änderbar – bitte kopieren.',
      });
    }
    const o: Partial<OfferRow> = data?.offer ?? { offer_date: todayBerlin() };
    const q = c.req.query();
    if (q.kunde !== undefined) o.customer_id = q.kunde;
    if (q.objekt !== undefined) o.site_id = q.objekt || null;
    // Angebot aus einer Ausschreibung: Titel, Vergabenummer, Plattform und Frist übernehmen
    const tender = !data && q.ausschreibung ? await getTender(sql, q.ausschreibung) : undefined;
    if (tender) {
      o.title = tender.title;
      o.tender_reference = tender.reference_no;
      o.tender_platform = tender.platform;
      o.submission_deadline = tender.deadline_at;
      if (tender.customer_id) o.customer_id = tender.customer_id;
    }
    const [customers, recent] = await Promise.all([
      listCustomers(sql),
      data ? Promise.resolve([]) : recentCustomers(sql, c.get('actor')),
    ]);
    const sites = o.customer_id ? await listSites(sql, o.customer_id) : [];
    if (o.site_id && !sites.some((s) => s.id === o.site_id)) o.site_id = null;
    return page(
      c,
      data ? `Angebot ${data.offer.number}` : 'Neues Angebot',
      'angebote',
      <OfferEditor
        id={id}
        o={o}
        lines={(data?.lines ?? []).map(toOfferEditorLine)}
        customers={customers}
        sites={sites}
        isNew={!data}
        recent={recent}
        tenderId={tender?.id ?? null}
        types={await listServiceTypes(sql)}
        lots={data?.lots ?? []}
      />,
    );
  });

  app.post(`/angebote/:id{${UUID}}`, async (c) => {
    const id = c.req.param('id');
    const body = await c.req.parseBody({ all: true });
    const rec = arr(body, 'rec');
    const desc = arr(body, 'desc');
    // „wiederkehrend“ gehört zur gleichen Zeile wie die Beschreibung; leere Zeilen fallen in parseLines raus.
    const keep = desc.map((d, i) => d.trim() !== '' || (arr(body, 'price')[i] ?? '').trim() !== '');
    // Bits: 1 monatlich, 2 Alternative, 4 jährlich (0 = einmalig)
    const kinds = rec.filter((_, i) => keep[i]).map((v) => Number(v) || 0);
    const lotNos = arr(body, 'lot')
      .filter((_, i) => keep[i])
      .map((v) => (v.trim() ? Number(v.trim()) : null));
    const lines = parseLines(body).map((l, i) => ({
      ...l,
      recurring: ((kinds[i] ?? 0) & 1) === 1,
      alternative: ((kinds[i] ?? 0) & 2) === 2,
      yearly: ((kinds[i] ?? 0) & 4) === 4,
      lot: lotNos[i] ?? null,
    }));
    const lotTitles: Record<number, string> = {};
    for (const [k, v] of Object.entries(body))
      if (/^lot_title_\d+$/.test(k) && typeof v === 'string') lotTitles[Number(k.slice(10))] = v;
    const offerDate = str(body, 'offer_date');
    if (!offerDate) throw new BusinessError('Angebotsdatum fehlt');
    const deadline = str(body, 'submission_deadline');
    if (deadline && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(deadline))
      throw new BusinessError('Abgabefrist ungültig');
    await saveOffer(
      sql,
      id,
      {
        customerId: str(body, 'customer_id') ?? '',
        siteId: str(body, 'site_id'),
        objectText: str(body, 'object_text'),
        title: str(body, 'title') ?? '',
        tenderReference: str(body, 'tender_reference'),
        tenderPlatform: str(body, 'tender_platform'),
        submissionDeadline: deadline,
        offerDate,
        validUntil: str(body, 'valid_until'),
        introText: str(body, 'intro_text'),
        closingText: str(body, 'closing_text'),
        lines,
        lotTitles,
        expectedVersion: versionOf(body.version),
      },
      c.get('actor'),
    );
    const tenderId = str(body, 'tender_id');
    if (tenderId && /^[0-9a-f-]{36}$/.test(tenderId)) await linkOffer(sql, tenderId, id);
    return back(c, `/angebote/${id}`, { ok: 'Angebot gespeichert.' });
  });

  app.get(`/angebote/:id{${UUID}}`, async (c) => {
    const id = c.req.param('id');
    const data = await getOffer(sql, id);
    if (!data) return c.redirect(`/angebote/${id}/bearbeiten`);
    const { offer: o, lines } = data;
    const [customer, site, sites, files, history, invoices] = await Promise.all([
      getCustomer(sql, o.customer_id),
      o.site_id ? getSite(sql, o.site_id) : Promise.resolve(undefined),
      listSites(sql, o.customer_id),
      listFiles(sql, { type: 'offer', id }),
      sql<{ at: Date; actor: string; action: string; details: unknown }[]>`
        select at, actor, action, details from app.audit_log where entity = 'offer' and entity_id = ${id} order by at desc limit 30`,
      offerInvoices(sql, id),
    ]);
    const contactFull = await offerContactFull(sql, o.created_by);
    const contact = contactFull.name;
    const [predecessor] = o.predecessor_id
      ? await sql<
          { id: string; number: string }[]
        >`select id, number from app.offers where id = ${o.predecessor_id}`
      : [];
    const [successor] = await sql<{ id: string; number: string }[]>`
      select id, number from app.offers where predecessor_id = ${id}`;
    const twins = await offerTwinsOf(sql, id);
    return page(
      c,
      `Angebot ${o.number}`,
      'angebote',
      <>
        {twins.length > 0 && (
          <div class="flash warn">
            <span>
              Mögliches Doppel: Für diesen Kunden gibt es schon{' '}
              {twins.map((t, i) => (
                <>
                  {i > 0 && ', '}
                  <a href={`/angebote/${t.id}`}>Angebot {t.number}</a> vom {formatDateDe(t.date)}
                </>
              ))}{' '}
              mit gleichem Nettobetrag. Bitte prüfen, bevor es versendet wird.
            </span>
          </div>
        )}
        <OfferDetail
          o={o}
          lines={lines}
          lots={data.lots}
          customer={customer!}
          site={site ?? null}
          sites={sites}
          fileCount={files.length}
          files={
            <FileArea
              link={{ type: 'offer', id }}
              files={files}
              category="Ausschreibungsunterlagen"
              title="Ausschreibungsunterlagen hierher ziehen"
              maxBytes={env.UPLOAD_MAX_BYTES}
              action={(f) => (
                <form
                  method="post"
                  action={`/angebote/${id}/dateien/${f.id}/loeschen`}
                  style="display:inline"
                >
                  <button
                    class="btn sm danger"
                    data-confirm={`„${f.original_name}“ aus dem Angebot löschen?`}
                  >
                    Löschen
                  </button>
                </form>
              )}
            />
          }
          history={history}
          invoices={invoices}
          today={todayBerlin()}
          contact={contact}
          contactPhone={contactFull.phone}
          contactEmail={contactFull.email}
          split={offerSplitTotals(lines, (i) => ({
            description: lines[i]!.description,
            detail: null,
            quantity: lines[i]!.quantity_milli as Quantity,
            unitCode: lines[i]!.unit_code,
            unitPrice: lines[i]!.unit_price_cents as Cents,
            vatRate: lines[i]!.vat_rate_bp,
          }))}
          related={{ predecessor: predecessor ?? null, successor: successor ?? null }}
        />
      </>,
    );
  });

  app.get(`/angebote/:id{${UUID}}/angebot.pdf`, async (c) => {
    const { pdf, filename } = await renderOfferPdf(sql, c.req.param('id'));
    return new Response(pdf, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${filename}"`,
        'Cache-Control': 'private, no-cache',
      },
    });
  });

  app.post(`/angebote/:id{${UUID}}/status`, async (c) => {
    const id = c.req.param('id');
    const b = await c.req.parseBody();
    const status = String(b.status ?? '') as OfferStatus;
    if (!(status in OFFER_STATUS)) throw new BusinessError('Ungültiger Status');
    // Schnellmarkierung aus der Liste: zurück in die Liste (nur eigene Pfade)
    const ret =
      typeof b.zurueck === 'string' && b.zurueck.startsWith('/angebote') && !b.zurueck.startsWith('//')
        ? b.zurueck
        : `/angebote/${id}`;
    await setOfferStatus(sql, id, status, c.get('actor'));
    const msg: Record<string, string> = {
      versendet: 'Angebot als abgegeben markiert.',
      angenommen: 'Zusage erfasst – jetzt ins Objekt übernehmen oder Rechnungsentwurf erstellen.',
      abgelehnt: 'Absage erfasst.',
      aufgehoben: 'Als aufgehoben markiert (zählt nicht in der Zuschlagsquote).',
      zurueckgezogen: 'Angebot zurückgezogen.',
    };
    return back(c, ret, { ok: msg[status] ?? 'Status geändert.' });
  });

  // Datei am Angebot löschen (Ahmed 01.12.): nur die Verknüpfung entfällt, Stand im Protokoll (file_unlink)
  app.post(`/angebote/:id{${UUID}}/dateien/:fid{${UUID}}/loeschen`, async (c) => {
    const id = c.req.param('id');
    const gone = await unlinkFile(sql, { type: 'offer', id }, c.req.param('fid'), c.get('actor'));
    return back(c, `/angebote/${id}#dateien`, { ok: gone ? 'Datei gelöscht.' : 'Keine Änderung.' });
  });

  app.post(`/angebote/:id{${UUID}}/los`, async (c) => {
    const id = c.req.param('id');
    const b = await c.req.parseBody();
    const lot = Number(b.lot);
    const status = String(b.status ?? '') as LotStatus;
    if (!Number.isInteger(lot)) throw new BusinessError('Ungültiges Los');
    await setLotStatus(sql, id, lot, status, c.get('actor'));
    return back(c, `/angebote/${id}`, { ok: `Los ${lot}: Status gespeichert.` });
  });

  app.post(`/angebote/:id{${UUID}}/folgeangebot`, async (c) => {
    const newId = await copyOffer(sql, c.req.param('id'), c.get('actor'), { followUp: true });
    return back(c, `/angebote/${newId}/bearbeiten`, {
      ok: 'Folgeangebot angelegt. Sobald es versendet ist, gilt das vorige Angebot als zurückgezogen.',
    });
  });

  app.post(`/angebote/:id{${UUID}}/kopieren`, async (c) => {
    const newId = await copyOffer(sql, c.req.param('id'), c.get('actor'));
    return back(c, `/angebote/${newId}/bearbeiten`, { ok: 'Kopie als neuer Entwurf angelegt.' });
  });

  app.post(`/angebote/:id{${UUID}}/objekt`, async (c) => {
    const id = c.req.param('id');
    const body = await c.req.parseBody({ all: true });
    const siteId = str(body, 'site_id');
    const from = str(body, 'valid_from');
    if (!siteId || !from) throw new BusinessError('Bitte Objekt und Leistungsbeginn wählen');
    const n = await acceptIntoSite(sql, id, siteId, from, c.get('actor'));
    // Gleich mit erledigen (Ahmed 13.11.: „alles soll zusammenhängen“) – feste IDs, nichts doppelt
    const extra: string[] = [];
    if (str(body, 'anlauf') === '1') {
      await createStartupPlan(sql, siteId, from, c.get('actor'));
      extra.push('Anlaufplan');
    }
    const [site] = await sql<{ site_no: string; name: string; login: string | null }[]>`
      select s.site_no, s.name, a.login from app.sites s left join app.user_accounts a on a.id = s.manager_user_id
       where s.id = ${siteId}`;
    const task = async (key: string, title: string, desc: string, due: string) => {
      await sql`
        insert into app.tasks (id, title, description, due_date, assignee, entity_type, entity_id, created_by)
        values (md5(${`angebot:${id}:${key}`})::uuid, ${title}, ${desc}, ${due}, ${site?.login ?? null}, 'site',
                ${siteId}, ${c.get('actor')})
        on conflict (id) do nothing`;
    };
    if (str(body, 'planen') === '1' && site) {
      const due = addDays(from, -7) < todayBerlin() ? todayBerlin() : addDays(from, -7);
      await task(
        'planen',
        `Einsätze planen: ${site.name} (${site.site_no})`,
        `Leistungsbeginn ${from.split('-').reverse().join('.')} – Einsätze und Personal einplanen.`,
        due,
      );
      extra.push('Aufgabe Einsätze planen');
    }
    if (str(body, 'nu') === '1' && site) {
      await task(
        'nu',
        `Nachunternehmer beauftragen: ${site.name} (${site.site_no})`,
        'Bestellung an den Nachunternehmer anlegen (Einkauf → Bestellungen) und unterschreiben lassen.',
        addDays(from, -10) < todayBerlin() ? todayBerlin() : addDays(from, -10),
      );
      extra.push('Aufgabe Nachunternehmer');
    }
    // Interessent mit Zuschlag wird Kunde
    await sql`update app.customers set status = 'kunde'
               where id = (select customer_id from app.offers where id = ${id}) and status = 'interessent'`;
    return back(c, `/objekte/${siteId}/leistungen`, {
      ok:
        (n
          ? `${anz(n, 'Leistung', 'Leistungen')} aus dem Angebot übernommen.`
          : 'Leistungen waren bereits übernommen – nichts doppelt angelegt.') +
        (extra.length ? ` Dazu: ${extra.join(', ')}.` : ''),
    });
  });

  app.post(`/angebote/:id{${UUID}}/auftrag`, async (c) => {
    const orderId = await orderFromOffer(sql, c.req.param('id'), c.get('actor'));
    return back(c, `/auftraege/${orderId}`, { ok: 'Auftrag aus dem Angebot angelegt.' });
  });

  app.post(`/angebote/:id{${UUID}}/rechnung`, async (c) => {
    const invId = await offerToInvoiceDraft(sql, c.req.param('id'), c.get('actor'));
    return back(c, `/rechnungen/${invId}`, { ok: 'Rechnungsentwurf aus dem Angebot erstellt.' });
  });
}
