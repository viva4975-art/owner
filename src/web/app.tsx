import { hereStore } from './here.js';
import { duringWrite } from '../services/memo.js';
import { registerPayslipRoutes } from './routes-payslips.js';
import { registerWageStatRoutes } from './routes-wage-stat.js';
import { syncExitReturnTasks } from '../services/exit-returns.js';
import { registerLetterRoutes } from './routes-letters.js';
import { registerMaterialRoutes } from './routes-material.js';
import { registerPermissionRoutes } from './routes-permissions.js';
import { registerPrivacyRoutes } from './routes-privacy.js';
import { registerTimeAccountRoutes } from './routes-time-account.js';
import { registerReminderRoutes } from './routes-reminders.js';
import { registerPriceAdjustmentRoutes } from './routes-price-adjustment.js';
import { fileURLToPath } from 'node:url';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono, type Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { csrf } from 'hono/csrf';
import { HTTPException } from 'hono/http-exception';
import type { Child } from 'hono/jsx';
import { registerAssets } from './assets.js';
import { secureHeaders } from 'hono/secure-headers';
import { createHash } from 'node:crypto';
import { verifySession } from '../services/employee-auth.js';
import { BusinessError } from '../services/errors.js';
import {
  type User,
  authenticate,
  ensureBootstrapAdmin,
  fullName,
  getUser,
  linkedEmployee,
  managedSites,
} from '../services/users.js';
import type { Deps } from '../services/workflow.js';
import { cachedChecks } from '../services/watchdog.js';
import { Layout } from './layout.js';
import { canAccess, homeFor, stripForbiddenLinks } from './permissions.js';
import { registerAuthRoutes } from './routes-users.js';
import { registerFileRoutes } from './routes-files.js';
import { registerInvoiceRoutes } from './routes-invoices.js';
import { registerVersandRoutes } from './routes-versand.js';
import { registerMasterdataRoutes } from './routes-masterdata.js';
import { registerMobileRoutes } from './m/routes-mobile.js';
import { registerModuleRoutes } from './routes-modules.js';
import { registerDunningRoutes } from './routes-dunning.js';
import { registerDeviceRoutes } from './routes-devices.js';
import { registerInventoryRoutes } from './routes-inventory.js';
import { registerOfferRoutes } from './routes-offers.js';
import { registerOrderRoutes } from './routes-orders.js';
import { registerFacilityRoutes } from './routes-facility.js';
import { registerSiteExtraRoutes } from './routes-site-extra.js';
import { registerSiteContractRoutes } from './routes-site-contracts.js';
import { registerSignRoutes } from './routes-sign.js';
import { registerHrRoutes } from './routes-hr.js';
import { registerPlanningMonthRoutes } from './routes-planning-month.js';
import { registerReportRoutes } from './routes-reports.js';
import { registerSchoolLeaveRoutes } from './routes-school-leave.js';
import { registerSiteClosureRoutes } from './routes-site-closures.js';
import { registerCyclicRoutes } from './routes-cyclic.js';
import { registerSiteTimesheetRoutes } from './routes-site-timesheet.js';
import { registerAbsenceStatsRoutes } from './routes-absence-stats.js';
import { registerSbQuotaRoutes } from './routes-sb-quota.js';
import { registerTransferRoutes } from './routes-transfer.js';
import { registerBankRoutes } from './routes-bank.js';
import { registerImportRoutes } from './routes-import.js';
import { registerHandoverRoutes } from './routes-handovers.js';
import { registerVehicleRoutes } from './routes-vehicles.js';
import { registerWordTemplateRoutes } from './routes-word-templates.js';
import { registerLegacyInvoiceRoutes } from './routes-legacy-invoices.js';
import { registerFirstAidRoutes } from './routes-first-aid.js';
import { registerTeamRoutes } from './routes-team.js';
import { registerAppPosterRoutes } from './routes-app-poster.js';
import { inboxCount, registerInboxRoutes } from './routes-inbox.js';
import { registerPeekRoutes } from './routes-peek.js';
import { registerHrRequiredRoutes } from './routes-hr-required.js';
import { registerSubcontractorRoutes } from './routes-subcontractors.js';
import { registerNuBillingRoutes } from './routes-nu-billing.js';
import { registerSettingsRoutes } from './routes-settings.js';
import { registerPosterRoutes } from './routes-posters.js';
import { appVersion } from '../services/app-version.js';
import { registerTenderRoutes } from './routes-tenders.js';
import { registerCashbookRoutes } from './routes-cashbook.js';
import { registerLegacyRoutes } from './routes-legacy.js';
import { registerProspectRoutes } from './routes-prospects.js';
import { registerBranchRoutes } from './routes-branches.js';
import { registerApplicantRoutes } from './routes-applicants.js';
import { registerPublicJobRoutes } from './routes-public-jobs.js';
import { registerGlassRoutes } from './routes-glass.js';
import { registerGarageRoutes } from './routes-garage.js';
import { registerDeepCleaningRoutes } from './routes-deep-cleaning.js';
import { registerEigenComplianceRoutes } from './routes-eigen-compliance.js';
import { registerCostCenterRoutes } from './routes-costcenters.js';
import { registerPlanningRoutes } from './routes-planning.js';
import { registerPlanningBoardRoutes } from './routes-planning-board.js';
import { registerCostingDetailRoutes } from './routes-costing-detail.js';
import { registerPurchasingRoutes } from './routes-purchasing.js';
import { registerTimeRoutes } from './routes-time.js';
import { registerTimesheetRoutes } from './routes-timesheet.js';
import { registerQmRoutes } from './routes-qm.js';
import { registerQmOfflineRoutes } from './qm-offline.js';
import { sortCsv } from './csv-sort.js';
import { exportSortStore } from '../domain/export-sort.js';
import { registerStartAppRoutes } from './routes-start-app.js';
import { registerMyTimeRoutes } from './routes-my-time.js';
import { registerQmTeamRoutes } from './routes-qm-team.js';
import { registerOlAppRoutes } from './routes-ol-app.js';
import { expandAddressBlocks } from './address-block.js';
import {
  branchScope,
  type BranchScope,
  canSwitchBranch,
  listBranches,
  rowInBranch,
} from '../services/branches.js';

export const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

export type AppEnv = {
  Variables: {
    actor: string;
    user: User;
    sites: string[] | null;
    /** gewählte Niederlassung (null = alle); nur Büro-Rollen, Objektleitung immer null */
    branch?: string | null;
    /** Kunden/Objekte/Mitarbeitende der gewählten Niederlassung (null = alle) */
    scope?: BranchScope | null;
  };
};

/** Objektleitung: nur eigene Objekte. Wirft 403, wenn das Objekt nicht dazugehört. */
export function assertSite(c: Context<AppEnv>, siteId: string | null | undefined) {
  const sites = c.get('sites');
  if (sites && (!siteId || !sites.includes(siteId)))
    throw new HTTPException(403, { message: 'Kein Zugriff auf dieses Objekt' });
}
/** Filtert Zeilen auf die eigenen Objekte (Objektleitung), sonst unverändert. */
export function inScope<T extends { site_id?: string | null }>(c: Context<AppEnv>, rows: T[]): T[] {
  const sites = c.get('sites');
  if (sites) return rows.filter((r) => !!r.site_id && sites.includes(r.site_id));
  // Büro mit gewählter Niederlassung: nur Objekte dieser Niederlassung
  // (ohne Objekt, z. B. Gerät im Lager = Hauptsitz – fehlte vorher in jeder Niederlassung, Ahmed 30.12.)
  const sc = c.get('scope') ?? null;
  return sc ? rows.filter((r) => rowInBranch(sc, { site_id: r.site_id ?? null })) : rows;
}
/** Niederlassung oben gewählt: nur Zeilen dieser Niederlassung (über Objekt, Kunde oder Mitarbeiter). */
export function inBranchScope<
  T extends { customer_id?: string | null; site_id?: string | null; employee_id?: string | null },
>(c: Context<AppEnv>, rows: T[]): T[] {
  const sc = c.get('scope') ?? null;
  return sc ? rows.filter((r) => rowInBranch(sc, r)) : rows;
}
/** Objektleitung sieht nur ihr zugeordnete Aufgaben – Filter für listTasks/Suche; Büro: undefined (alle). */
export function taskViewerOf(c: Context<AppEnv>): { names: string[]; actor: string } | undefined {
  const u = c.get('user');
  if (!u || u.role !== 'objektleitung') return undefined;
  return { names: [u.name, u.login].filter(Boolean), actor: c.get('actor') };
}
/** Cookie, das der Browser auf Touch-Geräten (Handy/Tablet, auch iPad mit Desktop-Kennung) selbst setzt. */
export const TOUCH_COOKIE = 'vd_touch';
/**
 * Handy oder Tablet? Qualitätskontrollen nur dort (Ahmed 14.10.: „nicht am PC, nur in der App“) – Kennung des
 * Browsers bzw. Touch-Cookie (iPadOS meldet sich als Mac). Keine Sicherheitsgrenze, sondern Arbeitsablauf.
 */
export function isTouchDevice(c: Context<AppEnv>): boolean {
  const ua = c.req.header('user-agent') ?? '';
  return /iPhone|iPad|iPod|Android|Mobile/i.test(ua) || getCookie(c, TOUCH_COOKIE) === '1';
}
/**
 * App-Rahmen (Handy-Design für Büro-Seiten): nur, wenn die App geöffnet wurde UND es ein Handy/Tablet ist.
 * Am PC nie – sonst blieb nach einem Klick auf /qm oder /app die „mobile Version“ hängen (Ahmed 19.10.).
 */
export function inAppFrame(c: Context<AppEnv>): boolean {
  return c.req.query('pc') !== '1' && getCookie(c, APP_COOKIE) === '1' && isTouchDevice(c);
}
export const OFFICE_COOKIE = 'vd_s';
export const APP_COOKIE = 'vd_app';
export const officeSecret = (env: Deps['env']) =>
  createHash('sha256')
    .update(`office:${env.SESSION_SECRET ?? `dev-session:${env.APP_BASIC_AUTH}`}`)
    .digest('hex');

export interface Ctx {
  app: Hono<AppEnv>;
  deps: Deps;
  page: (
    c: Context<AppEnv>,
    title: string,
    nav: string,
    body: Child,
    status?: 200 | 403 | 404,
  ) => Response | Promise<Response>;
  /** Post/Redirect/Get: nach jedem Speichern auf eine GET-Seite umleiten → Zurück/Neu laden sendet nichts doppelt. */
  back: (c: Context<AppEnv>, path: string, msg: { ok?: string; fehler?: string }) => Response;
  /** Seitenrahmen mit Reitern, damit andere Module eigene Reiter ergänzen können. */
  shells: {
    employee?: (
      c: Context<AppEnv>,
      active: string,
      body: (e: {
        id: string;
        first_name: string;
        last_name: string;
        personnel_no: string;
      }) => Promise<Child> | Child,
    ) => Promise<Response>;
    site?: (
      c: Context<AppEnv>,
      active: string,
      body: (s: {
        id: string;
        name: string;
        site_no: string;
        customer_id: string;
        clock_token: string;
      }) => Promise<Child> | Child,
    ) => Promise<Response>;
  };
}

export function createApp(deps: Deps) {
  const { env } = deps;
  const app = new Hono<AppEnv>();

  // Schrift, Logo: ohne Anmeldung, lange zwischenspeicherbar (keine Geheimnisse).
  const STATIC_ROOT = fileURLToPath(new URL('../../assets/web/', import.meta.url));
  registerAssets(app);
  app.use('/static/*', async (c, next) => {
    await next();
    if (c.res.status === 200) c.res.headers.set('Cache-Control', 'public, max-age=604800');
  });
  app.use(
    '/static/*',
    serveStatic({ root: STATIC_ROOT, rewriteRequestPath: (p) => p.replace(/^\/static/, '') }),
  );

  // html2canvas (Plakat als JPG) aus node_modules, ohne fremdes CDN.
  const H2C = fileURLToPath(
    new URL('../../node_modules/html2canvas/dist/html2canvas.min.js', import.meta.url),
  );
  app.get('/static/vendor/html2canvas.min.js', async (c) => {
    const { readFile } = await import('node:fs/promises');
    c.header('Content-Type', 'text/javascript; charset=utf-8');
    c.header('Cache-Control', 'public, max-age=604800');
    return c.body(await readFile(H2C));
  });

  // fflate (alle Stellenplakate als ZIP im Browser) aus node_modules.
  const FFLATE = fileURLToPath(new URL('../../node_modules/fflate/umd/index.js', import.meta.url));
  app.get('/static/vendor/fflate.js', async (c) => {
    const { readFile } = await import('node:fs/promises');
    c.header('Content-Type', 'text/javascript; charset=utf-8');
    c.header('Cache-Control', 'public, max-age=604800');
    return c.body(await readFile(FFLATE));
  });

  // pdf.js (Seiten der PDF-Ansicht in der installierten App als Bilder zeichnen; iOS zeigt PDFs im Rahmen nur
  // unvollständig) – aus node_modules (unpdf), ohne fremdes CDN.
  const PDFJS = fileURLToPath(new URL('../../node_modules/unpdf/dist/pdfjs.mjs', import.meta.url));
  app.get('/static/vendor/pdfjs.mjs', async (c) => {
    const { readFile } = await import('node:fs/promises');
    c.header('Content-Type', 'text/javascript; charset=utf-8');
    c.header('Cache-Control', 'public, max-age=604800');
    return c.body(await readFile(PDFJS));
  });

  // Schriften/CMaps für pdf.js: Lexware & Co. betten Standardschriften oft nicht ein – ohne diese Daten nimmt das Handy
  // eine Ersatzschrift mit anderen Breiten, Zahlen laufen dann über die Zellränder.
  const PDFJS_DIR = fileURLToPath(new URL('../../node_modules/pdfjs-dist/', import.meta.url));
  app.get('/static/vendor/pdfjs/:dir{standard_fonts|cmaps}/:file{[A-Za-z0-9_.-]+}', async (c) => {
    const { readFile } = await import('node:fs/promises');
    const file = c.req.param('file');
    if (file.includes('..')) return c.notFound();
    try {
      const data = await readFile(PDFJS_DIR + c.req.param('dir') + '/' + file);
      c.header('Content-Type', 'application/octet-stream');
      c.header('Cache-Control', 'public, max-age=604800');
      return c.body(data);
    } catch {
      return c.notFound();
    }
  });

  // Offene Stellen für die Website – vor secureHeaders/Anmeldung, damit WordPress sie einbinden darf.
  registerPublicJobRoutes(app, deps.sql);

  // Referer nur innerhalb der App (nötig, um nach einem Eingabefehler ins Formular zurückzukehren).
  app.use(secureHeaders({ referrerPolicy: 'same-origin' }));
  // Schutz gegen fremde Formulare. Hinter Caddy sieht die App „http://…“, der Browser schickt „https://…“ als Origin –
  // moderne Browser bestehen über Sec-Fetch-Site, ältere (iPhone/iPad-Safari < 16.4) scheiterten bei jedem Speichern.
  // Deshalb zählt der Rechnername (Host), nicht das Schema.
  app.use(
    csrf({
      origin: (origin, c) => {
        try {
          const host = c.req.header('x-forwarded-host') ?? c.req.header('host');
          return !!host && new URL(origin).host === host;
        } catch {
          return false;
        }
      },
    }),
  );

  app.use((c, next) => hereStore.run(c.req.path, () => next()));

  // Zwischengespeicherte Berechnungen (Lohn, Kalkulation) bei jeder schreibenden Anfrage verwerfen
  app.use(async (c, next) => {
    if (c.req.method === 'GET' || c.req.method === 'HEAD') return next();
    await duringWrite(() => next());
  });

  // Anschrift als ein Textfeld (Ahmed 21.10., wie Fortytools): Formularfeld `<präfix>block` wird beim Lesen des
  // Formulars in die bisherigen Einzelfelder (<präfix>name, name2, contact, street, postal_code, city) zerlegt –
  // die Routen und Prüfungen dahinter bleiben unverändert.
  app.use(async (c, next) => {
    if (c.req.method === 'POST') {
      const orig = c.req.parseBody.bind(c.req);
      const wrapped = async (...a: Parameters<typeof orig>) => expandAddressBlocks(await orig(...a));
      (c.req as unknown as { parseBody: typeof wrapped }).parseBody = wrapped;
    }
    await next();
  });

  // Exporte in der Sortierung der Bildschirm-Tabelle (?sort=<Spalte>&dir=asc|desc, siehe client.ts): Listen-PDFs und
  // Excel sortieren über exportSortStore, CSV wird hier nachträglich umsortiert.
  app.use(async (c, next) => {
    const sortLabel = c.req.method === 'GET' ? c.req.query('sort') : undefined;
    await exportSortStore.run(
      sortLabel ? { label: sortLabel, dir: c.req.query('dir') === 'desc' ? 'desc' : 'asc' } : null,
      () => next(),
    );
    const label = c.req.query('sort');
    const type = c.res.headers.get('content-type') ?? '';
    if (!label || c.req.method !== 'GET' || c.res.status !== 200 || !/text\/csv/i.test(type)) return;
    if (/charset=(windows-1252|iso-8859)/i.test(type)) return; // DATEV o. ä.: festes Format, nicht umsortieren
    const text = await c.res.text();
    const headers = new Headers(c.res.headers);
    headers.delete('content-length');
    c.res = new Response(sortCsv(text, label, c.req.query('dir') === 'desc' ? 'desc' : 'asc'), {
      status: 200,
      headers,
    });
  });

  // Büro-Anmeldung: Sitzungs-Cookie (Formular /anmelden). Basic Auth mit denselben Zugangsdaten nur für
  // automatische Tests/Werkzeuge. Mitarbeiter-Ansicht /m hat eine eigene PIN-Anmeldung.
  const { sql } = deps;
  const secret = officeSecret(env);
  let boot: Promise<unknown> | null = null;
  const basicCache = new Map<string, { id: string; until: number }>();
  const open = (path: string) =>
    path === '/m' ||
    path.startsWith('/m/') ||
    path.startsWith('/np/') ||
    // Offline-Qualitätskontrolle: Hülle + Service Worker ohne Daten (Daten nur über die angemeldeten JSON-Wege)
    path === '/qm/sw.js' ||
    path === '/qm/offline' ||
    /^\/g\/[0-9a-f]{32}$/.test(path) ||
    path === '/anmelden' ||
    path === '/app' ||
    path === '/app/anmelden' ||
    path === '/app/manifest.webmanifest' ||
    path === '/health' ||
    path === '/health/voll' ||
    path === '/health/version' ||
    path.startsWith('/static/') ||
    path.startsWith('/oeffentlich/');
  app.use(async (c, next) => {
    const path = c.req.path;
    if (open(path)) return next();
    // Fehlschlag nicht dauerhaft merken – beim nächsten Aufruf erneut versuchen
    boot ??= ensureBootstrapAdmin(sql, env.APP_BASIC_AUTH).catch((e: unknown) => {
      boot = null;
      throw e;
    });
    await boot;
    let user: User | undefined;
    const sid = verifySession(secret, getCookie(c, OFFICE_COOKIE));
    if (sid) user = await getUser(sql, sid);
    const auth = c.req.header('Authorization');
    if (!user && auth?.startsWith('Basic ')) {
      const key = createHash('sha256').update(auth).digest('hex');
      const hit = basicCache.get(key);
      if (hit && hit.until > Date.now()) user = await getUser(sql, hit.id);
      else {
        const [login, ...pw] = Buffer.from(auth.slice(6), 'base64').toString('utf8').split(':');
        try {
          user = await authenticate(sql, login ?? '', pw.join(':'));
          basicCache.set(key, { id: user.id, until: Date.now() + 5 * 60_000 });
        } catch {
          /* falsch → wie nicht angemeldet */
        }
      }
    }
    if (!user || !user.active) {
      // Abgelaufene Sitzung: nie eine leere Fehlerseite, sondern zur Anmeldung und danach zurück (Ahmed 11.10.).
      // Beim Speichern (POST) geht es zurück auf die Formularseite – die Eingaben stellt der Browser wieder her.
      const expired = !!getCookie(c, OFFICE_COOKIE);
      // Formular abgeschickt (Seitenwechsel) – nicht bei fetch()-Aufrufen wie Uploads oder Suchvorschau
      const mode = c.req.header('sec-fetch-mode');
      const formPost =
        mode === 'navigate' ||
        (!mode && /form-urlencoded|multipart\/form-data/.test(c.req.header('content-type') ?? ''));
      if (!path.startsWith('/api/') && (c.req.method === 'GET' || formPost)) {
        const u = new URL(c.req.url);
        let back = c.req.method === 'GET' ? u.pathname + u.search : '';
        if (!back) {
          try {
            const r = new URL(c.req.header('referer') ?? '');
            if (r.host === u.host) back = r.pathname + r.search;
          } catch {
            /* ohne Herkunft → Startseite */
          }
        }
        const msg =
          c.req.method !== 'GET'
            ? 'Sie waren abgemeldet – bitte neu anmelden. Danach stehen Ihre Eingaben wieder im Formular; bitte noch einmal speichern.'
            : expired
              ? 'Sitzung abgelaufen – bitte neu anmelden.'
              : '';
        const q = new URLSearchParams();
        if (back && back.startsWith('/') && !back.startsWith('//') && !back.startsWith('/anmelden'))
          q.set('next', back);
        if (msg) q.set('fehler', msg);
        if (expired) deleteCookie(c, OFFICE_COOKIE, { path: '/' });
        return c.redirect(`/anmelden${q.size ? `?${q}` : ''}`, 303);
      }
      return c.text('Anmeldung erforderlich', 401);
    }
    if (user.must_change_password && path !== '/konto' && path !== '/abmelden') {
      return c.redirect(
        `/konto?fehler=${encodeURIComponent('Bitte zuerst ein eigenes Passwort festlegen.')}`,
        303,
      );
    }
    c.set('user', user);
    c.set('actor', user.login);
    const [[pref], sites] = await Promise.all([
      sql<{ branch_id: string | null }[]>`select branch_id from app.user_prefs where user_id = ${user.id}`,
      managedSites(sql, user),
    ]);
    c.set('sites', sites);
    c.set('branch', canSwitchBranch(user.role) ? (pref?.branch_id ?? null) : null);
    c.set('scope', await branchScope(deps.sql, c.get('branch') ?? null));
    if (!canAccess(user.role, path)) {
      return page(
        c,
        'Keine Berechtigung',
        '',
        <div class="card">
          <h2 style="margin-top:0">Keine Berechtigung</h2>
          <p>
            Diese Seite ist für Ihre Rolle nicht freigegeben. Bitte bei Bedarf die Geschäftsführung fragen.
          </p>
          <a class="btn sec" href={homeFor(user.role)}>
            Zur Startseite
          </a>
        </div>,
        403,
      );
    }
    await next();
  });
  app.use(async (c, next) => {
    await next();
    // Seiten dürfen im Zurück-Speicher (bfcache) bleiben, müssen aber beim normalen Aufruf frisch sein.
    if (c.res.headers.get('Content-Type')?.startsWith('text/html')) {
      c.res.headers.set('Cache-Control', 'private, no-cache');
    }
  });

  // „Speichern & zurück“ (Ahmed 22.10.): Knopf hängt ?_zurueck=<Übersicht> an; bei Erfolg (Weiterleitung ohne
  // Fehler) geht es zur Übersicht statt zurück ins Formular – Meldung „ok“ wandert mit. Nur eigene Pfade.
  app.use(async (c, next) => {
    await next();
    if (c.req.method !== 'POST') return;
    const to = c.req.query('_zurueck');
    if (!to || !to.startsWith('/') || to.startsWith('//') || to.includes('\\')) return;
    const loc = c.res.headers.get('Location');
    if (!loc || c.res.status < 300 || c.res.status >= 400) return;
    const target = new URL(loc, 'http://x');
    if (target.searchParams.has('fehler')) return;
    const dest = new URL(to, 'http://x');
    const ok = target.searchParams.get('ok');
    if (ok) dest.searchParams.set('ok', ok);
    c.res = c.redirect(dest.pathname + dest.search + dest.hash, 303);
  });

  // Austritt + noch Arbeitskleidung/Schlüssel → Aufgabe für Büro und Objektleitung (Ahmed 27.10.). Nach Änderungen an
  // Personal, Übergaben, Schlüsseln sofort abgleichen (zusätzlich stündlich im Server).
  app.use(async (c, next) => {
    await next();
    if (c.req.method !== 'POST' || c.res.status >= 500) return;
    if (/^\/(personal|uebergaben|schluessel|objekte\/[0-9a-f-]{36}\/schluessel)/.test(c.req.path))
      void syncExitReturnTasks(deps.sql).catch((e) => console.error('Austritt-Rückgabe:', e));
  });

  // Objektleitung: keine Links ins Leere (gesperrte Seiten) – siehe stripForbiddenLinks
  app.use(async (c, next) => {
    await next();
    const role = c.get('user')?.role;
    if (role !== 'objektleitung' || !c.res.headers.get('Content-Type')?.startsWith('text/html')) return;
    const html = await c.res.text();
    const headers = new Headers(c.res.headers);
    headers.delete('Content-Length');
    c.res = new Response(stripForbiddenLinks(html, role), { status: c.res.status, headers });
  });

  // App-Rahmen: Wer die App (/qm) öffnet, sieht danach jede Büro-Seite im App-Design; „?pc=1“ schaltet zurück.
  app.use(async (c, next) => {
    const p = c.req.path;
    const opts = { path: '/', sameSite: 'Lax' as const, secure: env.APP_ENV !== 'dev', maxAge: 365 * 86400 };
    if (c.req.query('pc') === '1') setCookie(c, APP_COOKIE, '0', opts);
    // Personalbogen wird auch am PC ausgefüllt (Ahmed 14.10.) → schaltet den PC nicht in den App-Rahmen
    else if (
      c.req.method === 'GET' &&
      (p === '/qm' || (p.startsWith('/qm/') && !p.startsWith('/qm/personalbogen')) || p === '/app')
    )
      setCookie(c, APP_COOKIE, '1', opts);
    await next();
  });

  // Qualitätskontrolle durchführen nur am Handy/Tablet (Ahmed 14.10.) – Ansehen, Berichte, Löschen bleiben am PC.
  const QK_DO = /^\/(qm\/audit\/(neu|[0-9a-f-]{36}(\/.*)?)|qualitaet\/(neu|[0-9a-f-]{36}(\/abschliessen)?))$/;
  app.use(async (c, next) => {
    const p = c.req.path;
    const doing =
      QK_DO.test(p) && (c.req.method === 'POST' || p.startsWith('/qm/audit/') || p.endsWith('/abschliessen'));
    if (doing && c.get('user') && !isTouchDevice(c))
      throw new BusinessError(
        'Qualitätskontrollen werden in der App am Handy oder Tablet durchgeführt (Qualität → Audit starten).',
      );
    await next();
  });

  async function page(
    c: Context<AppEnv>,
    title: string,
    nav: string,
    body: Child,
    status: 200 | 403 | 404 = 200,
  ) {
    const u = c.get('user') as User | undefined;
    // Zahl am Menüpunkt „Eingang“ (nur neue Oberfläche, am PC)
    const branches = u && canSwitchBranch(u.role) ? await listBranches(deps.sql).catch(() => []) : [];
    const inbox = u && !inAppFrame(c) ? await inboxCount(deps, c).catch(() => 0) : undefined;
    // „Meine Zeiten“ nur bei Konten mit verknüpftem Mitarbeiter (Rundgang 13.12.: sonst Sackgasse)
    const ownTime = u ? !!(await linkedEmployee(deps.sql, u.id).catch(() => null)) : false;
    return c.html(
      '<!doctype html>' +
        String(
          <Layout
            title={title}
            nav={nav}
            env={env.APP_ENV}
            {...(u ? { user: fullName(u), role: u.role } : {})}
            app={inAppFrame(c)}
            noTabs={/^\/(qualitaet|qm\/audit|arbeitsscheine)(\/|$)/.test(c.req.path)}
            path={c.req.path}
            ownTime={ownTime}
            {...(inbox !== undefined ? { inbox } : {})}
            {...(branches.length > 1
              ? {
                  branches: branches.map((b) => ({ id: b.id, name: b.name })),
                  branch: c.get('branch') ?? null,
                }
              : {})}
            flash={{ ok: c.req.query('ok'), err: c.req.query('fehler') }}
          >
            {body}
          </Layout>,
        ),
      status,
    );
  }

  const back: Ctx['back'] = (c, path, msg) => {
    const [beforeHash, hash] = path.split('#');
    const [p, existing] = beforeHash!.split('?');
    const q = new URLSearchParams(existing ?? '');
    q.delete('ok');
    q.delete('fehler');
    for (const [k, v] of Object.entries(msg)) if (v) q.set(k, v);
    const qs = q.toString();
    return c.redirect(`${p}${qs ? `?${qs}` : ''}${hash ? `#${hash}` : ''}`, 303);
  };

  app.onError((err, c) => {
    if (err instanceof HTTPException) {
      // Statt nackter Fehlerseite (weiß, nur „Forbidden“) eine verständliche Seite mit Rückweg (Ahmed 09.10.)
      const status = err.status;
      if (status === 401) return err.getResponse();
      console.warn(`HTTP ${status} ${c.req.method} ${c.req.path}: ${err.message}`);
      const text =
        status === 403 && !err.message
          ? 'Die Sicherheitsprüfung des Formulars ist fehlgeschlagen (z. B. Seite war sehr lange offen oder wurde über eine andere Adresse geöffnet). Bitte die Seite neu laden und erneut speichern.'
          : err.message || `Fehler ${status}`;
      return c.html(
        '<!doctype html>' +
          String(
            <Layout title="Hinweis" nav="" env={env.APP_ENV} flash={{ err: text }}>
              <p>
                Mit „Zurück“ kommen Sie zum Formular – die Eingaben sind dort noch gespeichert.{' '}
                <a href="/">Zur Übersicht</a>
              </p>
            </Layout>,
          ),
        status,
      );
    }
    if (
      err instanceof BusinessError &&
      (err.code === 'no_leave' || err.code === 'leave_overlap') &&
      c.req.method === 'POST'
    ) {
      // Kein Resturlaub (Ahmed 11.10.) bzw. zu viele gleichzeitig am Objekt abwesend (Ahmed 24.11.): nicht ablehnen,
      // sondern nachfragen – „Ja“ sendet dasselbe Formular erneut mit dem passenden Freigabe-Feld.
      const overlap = err.code === 'leave_overlap';
      const flag = overlap ? 'urlaub_ueberschneidung' : 'urlaub_ohne_anspruch';
      return (async () => {
        const body = (await c.req.parseBody().catch(() => ({}))) as Record<string, unknown>;
        const fields = Object.entries(body).filter(([k, v]) => typeof v === 'string' && k !== flag) as [
          string,
          string,
        ][];
        const ref = c.req.header('referer');
        // nach einer Rückfrage ist der Referer die Rückfrage selbst → ursprüngliche Formularseite mitführen
        const prev = typeof body._formref === 'string' && body._formref.startsWith('/') ? body._formref : '';
        const refPath = ref ? new URL(ref).pathname + new URL(ref).search : '';
        const backTo = prev || (refPath && new URL(ref!).pathname !== c.req.path ? refPath : '') || '/';
        const lines = overlap ? err.message.split(' – ').slice(1).join(' – ').split(' · ') : [];
        // Person und Zeitraum nennen (Prüfdurchgang 02.12.)
        const fv = (k: string) => fields.find(([n]) => n === k)?.[1] ?? '';
        let who = '';
        const empId =
          fv('employee_id') ||
          fv('mitarbeiter') ||
          (c.req.path.match(/^\/personal\/([0-9a-f-]{36})/)?.[1] ?? '');
        if (/^[0-9a-f-]{36}$/.test(empId)) {
          const [emp] = await sql<{ n: string }[]>`
            select first_name || ' ' || last_name as n from app.employees where id = ${empId}`.catch(
            () => [],
          );
          if (emp) who = emp.n;
        }
        const de = (d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? d.split('-').reverse().join('.') : '');
        const span = [de(fv('start') || fv('von')), de(fv('end') || fv('bis'))].filter(Boolean).join(' – ');
        return c.html(
          '<!doctype html>' +
            String(
              <Layout
                title={overlap ? 'Zu viele gleichzeitig abwesend' : 'Kein Urlaub mehr verfügbar'}
                nav=""
                env={env.APP_ENV}
              >
                <div class="card" data-dlg-stay style="max-width:680px;border-left:4px solid var(--err)">
                  {overlap ? (
                    <>
                      <h2 style="margin-top:0">Trotzdem genehmigen / eintragen?</h2>
                      {(who || span) && (
                        <p>
                          <b>{who}</b>
                          {who && span ? ' · ' : ''}
                          {span}
                        </p>
                      )}
                      <p>{err.message.split(' – ')[0]}:</p>
                      <ul>
                        {lines.map((l) => (
                          <li>{l}</li>
                        ))}
                      </ul>
                      <p class="small mut">
                        Grenze unter Zeiterfassung → Einstellungen („Gleichzeitig abwesend je Objekt“). Wird
                        trotzdem eingetragen, steht das im Protokoll – Vertretung rechtzeitig planen.
                      </p>
                    </>
                  ) : (
                    <>
                      <h2 style="margin-top:0">Wirklich Urlaub eintragen?</h2>
                      {(who || span) && (
                        <p>
                          <b>{who}</b>
                          {who && span ? ' · ' : ''}
                          {span}
                        </p>
                      )}
                      <p>{err.message}.</p>
                      <p class="small mut">
                        Es steht nicht genug Urlaub zur Verfügung. Wird trotzdem eingetragen, geht das
                        Urlaubskonto ins Minus (Vorgriff auf künftigen Anspruch) – das wird im Protokoll
                        vermerkt. Alternative: als „Unbezahlt frei“ eintragen.
                      </p>
                    </>
                  )}
                  <form method="post" action={c.req.path + (new URL(c.req.url).search || '')}>
                    {fields.map(([k, v]) => (
                      <input type="hidden" name={k} value={v} />
                    ))}
                    <input type="hidden" name={flag} value="1" />
                    {!fields.some(([k]) => k === '_formref') && (
                      <input type="hidden" name="_formref" value={backTo} />
                    )}
                    <div class="actions">
                      <button class="btn">Ja, trotzdem</button>
                      {!overlap &&
                        fv('kind') === 'urlaub' &&
                        fv('half_day') !== '1' &&
                        /^\/(urlaub|personal\/[0-9a-f-]{36}\/abwesenheiten)$/.test(c.req.path) && (
                          <button class="btn sec" name="rest_unbezahlt" value="1" formnovalidate>
                            Nur Resturlaub als Urlaub, Rest unbezahlt
                          </button>
                        )}
                      <a class="btn sec" href={backTo}>
                        Abbrechen
                      </a>
                    </div>
                  </form>
                </div>
              </Layout>,
            ),
          409,
        );
      })();
    }
    if (
      err instanceof BusinessError ||
      (err instanceof RangeError && /keine gültige Zahl|Nachkommastellen/.test(err.message))
    ) {
      // Zurück auf die Seite, von der das Formular kam (inkl. Parameter). Eingaben stellt das
      // Browser-Skript aus dem Tab-Speicher wieder her.
      const ref = c.req.header('referer');
      let target = ref
        ? (() => {
            const u = new URL(ref);
            return u.pathname + u.search;
          })()
        : '/';
      // Formular kam von einer Rückfrage-Seite (gleiche Adresse wie das Ziel) → zurück zur ursprünglichen Formularseite
      if (c.req.method === 'POST' && ref && new URL(ref).pathname === c.req.path)
        return (async () => {
          const body = (await c.req.parseBody().catch(() => ({}))) as Record<string, unknown>;
          if (typeof body._formref === 'string' && /^\/[^/]/.test(body._formref)) target = body._formref;
          return back(c, target, { fehler: err.message });
        })();
      return back(c, target, { fehler: err.message });
    }
    console.error(err);
    return c.html(
      '<!doctype html>' +
        String(
          <Layout
            title="Fehler"
            nav=""
            env={env.APP_ENV}
            flash={{ err: `Unerwarteter Fehler: ${err.message}` }}
          >
            <p>
              Ihre Eingaben sind im Formular noch gespeichert – mit „Zurück“ kommen Sie wieder dorthin.{' '}
              <a href="/">Zur Übersicht</a>
            </p>
          </Layout>,
        ),
      500,
    );
  });

  const ctx: Ctx = { app, deps, page, back, shells: {} };
  registerAuthRoutes(ctx);
  registerMobileRoutes(ctx);
  registerFileRoutes(ctx);
  registerModuleRoutes(ctx);
  registerMasterdataRoutes(ctx);
  registerVersandRoutes(ctx);
  registerInvoiceRoutes(ctx);
  registerOfferRoutes(ctx);
  registerDunningRoutes(ctx);
  registerDeviceRoutes(ctx);
  registerInventoryRoutes(ctx);
  registerMaterialRoutes(ctx);
  registerTimesheetRoutes(ctx);
  registerOlAppRoutes(ctx);
  registerStartAppRoutes(ctx);
  registerMyTimeRoutes(ctx);
  registerQmTeamRoutes(ctx);
  registerQmOfflineRoutes(ctx);
  registerQmRoutes(ctx);
  registerTimeRoutes(ctx);
  registerPlanningBoardRoutes(ctx);
  registerPlanningRoutes(ctx);
  registerCostingDetailRoutes(ctx);
  registerPurchasingRoutes(ctx);
  registerOrderRoutes(ctx);
  registerFacilityRoutes(ctx);
  registerSiteExtraRoutes(ctx);
  registerSiteContractRoutes(ctx);
  registerSignRoutes(ctx);
  registerHrRoutes(ctx);
  registerPlanningMonthRoutes(ctx);
  registerReportRoutes(ctx);
  registerAbsenceStatsRoutes(ctx);
  registerSbQuotaRoutes(ctx);
  registerSchoolLeaveRoutes(ctx);
  registerSiteClosureRoutes(ctx);
  registerCyclicRoutes(ctx);
  registerSiteTimesheetRoutes(ctx);
  registerTransferRoutes(ctx);
  registerBankRoutes(ctx);
  registerImportRoutes(ctx);
  registerHandoverRoutes(ctx);
  registerVehicleRoutes(ctx);
  registerWordTemplateRoutes(ctx);
  registerLegacyInvoiceRoutes(ctx);
  registerHrRequiredRoutes(ctx);
  registerFirstAidRoutes(ctx);
  registerTeamRoutes(ctx);
  registerAppPosterRoutes(ctx);
  registerInboxRoutes(ctx);
  registerPeekRoutes(ctx);
  registerNuBillingRoutes(ctx);
  // Budgetplanung entfernt (16.12.2026) – alte Adressen führen zur Plan-Kalkulation
  ctx.app.get('/auswertungen/budget', (c) => c.redirect('/auswertungen/plankalkulation'));
  ctx.app.get('/auswertungen/budget/*', (c) => c.redirect('/auswertungen/plankalkulation'));
  registerSubcontractorRoutes(ctx);
  registerSettingsRoutes(ctx);
  registerPosterRoutes(ctx);
  registerTenderRoutes(ctx);
  registerCostCenterRoutes(ctx);
  registerPriceAdjustmentRoutes(ctx);
  registerReminderRoutes(ctx);
  // Monatsabschluss entfernt (Ahmed 18.10.); alte Lesezeichen → Startseite
  app.get('/monatsabschluss', (c) => c.redirect('/', 302));
  registerTimeAccountRoutes(ctx);
  registerLetterRoutes(ctx);
  registerPermissionRoutes(ctx);
  registerPrivacyRoutes(ctx);
  registerWageStatRoutes(ctx);
  registerPayslipRoutes(ctx);
  registerCashbookRoutes(ctx);
  registerLegacyRoutes(ctx);
  registerProspectRoutes(ctx);
  registerBranchRoutes(ctx);
  registerApplicantRoutes(ctx);
  registerGlassRoutes(ctx);
  registerGarageRoutes(ctx);
  registerDeepCleaningRoutes(ctx);
  registerEigenComplianceRoutes(ctx);

  app.notFound((c) => {
    // Mitarbeiter-App: nie die Büro-Oberfläche zeigen
    if (/^\/m(\/|$)/.test(c.req.path))
      return c.html(
        '<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Viva-Deluxe</title></head><body style="font:17px system-ui,sans-serif;padding:60px 24px;text-align:center;color:#1d1d1f"><p>Diese Seite gibt es nicht (mehr).</p><p><a href="/m" style="display:inline-block;margin-top:12px;padding:14px 26px;border-radius:12px;background:#5A0E27;color:#fff;text-decoration:none;font-weight:600">Zur Übersicht</a></p></body></html>',
        404,
      );
    return page(
      c,
      'Nicht gefunden',
      '',
      <div class="card">
        Diese Seite gibt es nicht (mehr). <a href="/">Zur Übersicht</a>
      </div>,
      404,
    );
  });

  app.get('/health', (c) => c.text('ok'));
  app.get('/health/version', (c) => c.text(appVersion()));
  // früherer Umschalter Glas/Standard (24.12. entfernt): Cookie löschen, nur noch eine Gestaltung
  app.get('/design/:art{glas|standard}', (c) => {
    const back = c.req.query('zurueck') ?? '/';
    const to = back.startsWith('/') && !back.startsWith('//') ? back : '/';
    c.header('Set-Cookie', 'vd_design=; Path=/; Max-Age=0; SameSite=Lax');
    return c.redirect(to);
  });
  // Für den externen Wächter (UptimeRobot o. ä.): 200 „ok“ nur, wenn alle Störungs-Prüfungen bestehen; sonst 503 mit
  // den Namen der gestörten Prüfungen (keine Einzelheiten nach außen).
  app.get('/health/voll', async (c) => {
    const list = await cachedChecks(deps).catch(() => null);
    const bad = list ? list.filter((x) => !x.ok && x.level === 'rot').map((x) => x.key) : ['datenbank'];
    c.header('Cache-Control', 'no-store');
    return bad.length ? c.text(`STOERUNG: ${bad.join(', ')}`, 503) : c.text('ok');
  });
  return app;
}
