import { QM_GLUE_JS } from './qm-offline-js.js';
import { PushCard } from './push-ui.js';
import { GLASS_CSS, GLASS_HEAD_JS } from './glass-css.js';
import { timeAnomalies } from '../services/time-anomalies.js';
import { appVersionShort } from '../services/app-version.js';
import {
  AboutBody,
  Avatar,
  type CompanyInfo,
  LicensesBody,
  PROFILE_CSS,
  PermissionsBody,
  ProfileBody,
  tourJs,
} from './m/profile.js';
import { t as mt } from './m/i18n.js';
import { savePushSubscription } from '../services/push.js';
import { plannedAtSites } from '../services/absences.js';
import { fullName, linkedEmployee } from '../services/users.js';
import { canAccess } from './permissions.js';
import { clock, plannedShifts } from '../services/time.js';
import { randomUUID } from 'node:crypto';
import { judgePosition } from '../domain/time/geo.js';
import { SiteOptions } from './site-options.js';
import type { Context } from 'hono';
import type { Child, FC } from 'hono/jsx';
import { hourBerlin, todayBerlin } from '../domain/invoice/calc.js';
import { addDays } from '../domain/time/holidays.js';
import { BusinessError } from '../services/errors.js';
import {
  type QmSite,
  TICKET_PRIO,
  QM_KIND,
  QM_KIND_CHOICE,
  TICKET_STATUS,
  auditRooms,
  auditScore,
  itemsForRoomType,
  ratingPercent,
  QM_SCALE,
  scaleLabel,
  roomMeta,
  roomRatings,
  saveRoomRatings,
  createTicket,
  listQmItems,
  saveQmItem,
  type QmItem,
  type UsageType,
  deleteQmItem,
  deleteUsageType,
  listUsageTypes,
  qmItemUsed,
  saveUsageType,
  usageTypeItemIds,
  listTickets,
  qmAudits,
  qmSites,
  setTicketStatus,
} from '../services/qm.js';
import { WEIGHT_LABEL, deleteQualityCheck, qmSettings, saveQmSettings } from '../services/qm-report.js';
import { type AppEnv, type Ctx, UUID, assertSite } from './app.js';
import { str } from './forms.js';
import { saveStampedPhoto, siteAddress } from '../services/photo-stamp.js';
import {
  deletePhotoGroup,
  groupTitle,
  listPhotoGroups,
  photoTaskId,
  savePhotoGroup,
} from '../services/photo-groups.js';
import { type FileRow, filePath } from '../services/uploads.js';
import { readFile } from 'node:fs/promises';
import { createQualityCheck } from '../services/facility.js';
import { APP_TAB_CSS, SCROLL_JS, AppSwitch, AppTabbar, PageHead, dateDe, anz } from './layout.js';
import { Icon } from './icons.js';
import { CSS as MCSS, Ic } from './m/routes-mobile.js';

/*
 * QM-App (Audit) für Büro und Objektleitung am Handy – Aufbau wie die Fortytools-Audit-App, in Viva-Bordeaux:
 * Übersicht (Begrüßung, Schnellzugriffe, heutige Audits, „+“ → Audit starten / Ticket erstellen), Objekte (nach Kunde
 * aufklappbar, Suche), Objekt-Details (Raumbuch, Tickets, vergangene Audits), Tickets.
 * Die Bewertung der Räume läuft vorerst über die bestehende Qualitätskontrolle (/qualitaet/…).
 */

const QM_CSS = `
.vw-stats{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:6px 0 18px}
.vw-stats .vs{display:flex;flex-direction:column;align-items:center;gap:2px;padding:12px 4px;border-radius:14px;background:#fff;border:1px solid #efe3e7;text-decoration:none;color:#5b4650;font-size:11.5px;text-align:center}
.vw-stats .vs b{font-size:22px;line-height:1}
.vw-stats .run b{color:#1f4f99}.vw-stats .bad b{color:#c0262d}.vw-stats .warn b{color:#a86a00}.vw-stats .brd b{color:#5A0E27}
.vw-stats .zero{opacity:.55}
.vw-sec{margin:0 0 18px}.vw-sec h2{font-size:13px;text-transform:uppercase;letter-spacing:.06em;color:#8a6a76;margin:0 0 8px 2px}
.vw-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.vw-grid a{display:flex;flex-direction:column;gap:8px;align-items:flex-start;padding:14px;border-radius:16px;background:#fff;border:1px solid #ebe7e9;text-decoration:none;color:#2a1420;box-shadow:0 1px 2px rgba(24,24,27,.04);min-width:0}
.vw-grid .vi{width:38px;height:38px;flex:none;border-radius:12px;background:#f6dfe7;color:#5A0E27;display:flex;align-items:center;justify-content:center}
.vw-grid .vi svg{width:20px;height:20px}
.vw-grid a>span:last-child,.vw-grid a>div{min-width:0;flex:1}.vw-grid b{display:block;font-size:15px;hyphens:auto;-webkit-hyphens:auto;overflow-wrap:break-word}.vw-grid small{display:block;color:#8a7a80;font-size:12px;line-height:1.3;margin-top:2px}
.vw-pc{display:flex;align-items:center;justify-content:center;gap:8px;padding:12px;margin:8px 0 20px;color:#5A0E27;font-weight:600;text-decoration:none}.vw-pc svg{width:18px;height:18px}
.vw-out{background:none;border:1px solid #e3cdd5;color:#5A0E27;border-radius:12px;padding:10px 28px;font:inherit;font-weight:600}
@media (max-width:360px){.vw-stats{grid-template-columns:repeat(3,1fr)}}
.qm-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:10px;margin:12px 0}.qm-grid a{display:flex;align-items:center;gap:10px;padding:14px;border-radius:14px;background:#fff;border:1px solid #efe3e7;color:#3b0a1c;font-weight:600;text-decoration:none}.qm-grid a svg{width:22px;height:22px;color:#5A0E27;flex:none}
.quick{flex-wrap:wrap;row-gap:14px}
main.nohead{padding-top:calc(12px + env(safe-area-inset-top,0px))}
.qm-top{display:flex;align-items:center;gap:10px;padding:4px 0 6px}
.qm-top h1{flex:1;text-align:center;font-size:19px;margin:0;color:#2a1420}
.qm-top a{width:36px;height:36px;display:flex;align-items:center;justify-content:center;color:#2a1420}
.qm-top a svg{width:24px;height:24px}
.qm-search{display:flex;align-items:center;gap:10px;background:rgba(255,255,255,.85);border-radius:999px;padding:4px 18px;box-shadow:0 1px 2px rgba(80,20,40,.05)}
.qm-search svg{width:22px;height:22px;color:#5A0E27;flex:none}
.qm-search input{border:0;background:transparent;font-size:17px;padding:12px 0;outline:0}
.qm-cust{background:rgba(255,255,255,.82);border-radius:20px;box-shadow:0 1px 2px rgba(80,20,40,.05),0 8px 24px rgba(80,20,40,.06)}
.qm-cust>summary{list-style:none;display:flex;align-items:center;gap:10px;padding:18px 20px;font-weight:650;font-size:18px;cursor:pointer}
.qm-cust>summary::-webkit-details-marker{display:none}
.qm-cust>summary span{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.qm-cust>summary svg{width:22px;height:22px;transition:transform .15s;flex:none}
.qm-cust[open]>summary svg{transform:rotate(180deg)}
.qm-site{display:flex;gap:14px;align-items:center;padding:10px 20px 14px;text-decoration:none;color:inherit}
.qm-site .bi{width:52px;height:52px;border-radius:50%;background:#f3dfe6;color:#5A0E27;display:flex;align-items:center;justify-content:center;flex:none}
.qm-site .bi svg{width:26px;height:26px}
.qm-site .t{font-size:16px}.qm-site .a{font-size:15px;color:var(--mut);margin-top:2px}
.qm-h{font-size:28px;font-weight:750;margin:6px 0 0;line-height:1.15}
.qm-btns{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.qm-btns a{display:flex;align-items:center;justify-content:center;gap:10px;min-height:58px;border-radius:999px;background:#f3dfe6;color:#2a1420;text-decoration:none;font-size:16px}
.qm-btns a svg{width:22px;height:22px;color:#5A0E27}
.qm-sec{display:flex;justify-content:space-between;align-items:center;margin-top:8px}
.qm-sec h2{margin:0;font-size:19px}
.qm-audit{display:flex;justify-content:space-between;align-items:center;text-decoration:none;color:inherit;background:rgba(255,255,255,.82);border-radius:18px;padding:16px 18px;box-shadow:0 1px 2px rgba(80,20,40,.05),0 8px 24px rgba(80,20,40,.06)}
.qm-row{position:relative}.qm-row .qm-audit{padding-right:52px}
.qm-more{position:absolute;right:8px;top:50%;transform:translateY(-50%)}
.qm-more summary{list-style:none;cursor:pointer;width:36px;height:36px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:20px;color:var(--mut);line-height:1}
.qm-more summary::-webkit-details-marker{display:none}.qm-more[open] summary{background:rgba(90,14,39,.08)}
.qm-more .mn{position:absolute;right:0;top:40px;z-index:30;background:#fff;border-radius:12px;box-shadow:0 8px 28px rgba(0,0,0,.16);min-width:190px;padding:6px;display:flex;flex-direction:column}
.qm-more .mn a,.qm-more .mn button{display:block;text-align:left;padding:10px 12px;border-radius:8px;font-size:15px;color:inherit;text-decoration:none;background:none;border:0;width:100%;font:inherit;cursor:pointer}
.qm-more .mn a:hover,.qm-more .mn button:hover{background:#f6eff1}.qm-more .mn .del{color:#b42318}
.qm-audit b{font-size:18px}.qm-audit .m{font-size:15px;color:var(--mut);margin-top:4px}
.qm-score{font-size:20px;white-space:nowrap;flex:none;font-weight:700;color:#5A0E27}.qm-score.lo{color:#b42318}.qm-score.mid{color:#b45309}.qm-score.hi{color:#15803d}
.qm-empty{text-align:center;color:var(--mut);padding:40px 16px;font-size:17px}
.qm-empty svg{width:64px;height:64px;color:#9b8790;display:block;margin:0 auto 14px}
.qm-sheet{position:fixed;inset:0;z-index:60}
.qm-back{background:none;border:0;padding:0;width:36px;height:36px;display:flex;align-items:center;justify-content:center;color:inherit;cursor:pointer}.qm-back svg{width:24px;height:24px}
.qm-sheet>summary{list-style:none}.qm-sheet>summary::-webkit-details-marker{display:none}
.qm-sheet[open]::before{content:"";position:fixed;inset:0;background:rgba(60,20,35,.25)}
.qm-sheet .panel{position:fixed;left:0;right:0;bottom:0;background:#fff;border-radius:28px 28px 0 0;padding:14px 24px calc(28px + env(safe-area-inset-bottom,0px));box-shadow:0 -10px 30px rgba(60,20,35,.15)}
.qm-sheet .grip{width:56px;height:5px;border-radius:9px;background:#2a1420;margin:0 auto 22px}
.qm-sheet h3{font-size:26px;line-height:1.2;margin:0 0 18px}
.qm-sheet .panel a,.qm-sheet .panel button{display:flex;align-items:center;gap:18px;width:100%;padding:20px 0;border:0;border-bottom:1px solid #f0e4e8;background:none;font:inherit;font-size:18px;color:#2a1420;text-decoration:none;cursor:pointer}
.qm-sheet .panel a:last-child{border-bottom:0}
.qm-sheet .panel svg{width:26px;height:26px}.qm-sheet .panel .ar{margin-left:auto;color:#5A0E27}
.qm-sheet[open]>summary.fab{display:none}
.qm-sheet:not([open]){position:static}.qm-sheet:not([open])>summary{position:fixed}
.qm-ticket{background:rgba(255,255,255,.82);border-radius:18px;padding:14px 18px;box-shadow:0 1px 2px rgba(80,20,40,.05),0 8px 24px rgba(80,20,40,.06)}
.qm-ticket .w{display:flex;justify-content:space-between;gap:8px;font-size:14px;color:var(--mut)}
.qm-ticket .s{font-size:17px;font-weight:650;margin-top:4px}
.qm-ticket form{display:flex;gap:8px;margin-top:10px}.qm-ticket form button{flex:1;min-height:44px;font-size:15px}
.prio-hoch{color:#b42318;font-weight:700}
.qm-room{display:flex;align-items:center;gap:12px;padding:16px 4px;border-bottom:1px solid #eadfe3;text-decoration:none;color:inherit}
.qm-room .t{font-size:18px;font-weight:650}.qm-room .a{font-size:14.5px;color:var(--mut);margin-top:3px}
.qm-room .r{margin-left:auto;display:flex;align-items:center;gap:10px;color:#5A0E27}.qm-room .r svg{width:22px;height:22px}
.qm-room .pc{font-size:15px;font-weight:700}
.qm-item{background:rgba(255,255,255,.85);border-radius:20px;padding:16px 18px;box-shadow:0 1px 2px rgba(80,20,40,.05),0 8px 24px rgba(80,20,40,.06)}
.qm-item .hd{display:flex;align-items:center;gap:10px}.qm-item .hd b{font-size:19px;flex:1}
.qm-item .skip{display:inline-flex;align-items:center;gap:6px;color:#5A0E27;font-size:15px;margin:8px 0 2px}
.qm-item .skip input{width:18px;height:18px;accent-color:#5A0E27}
.scale{display:flex;justify-content:space-between;align-items:center;position:relative;margin:22px 8px 14px}
.scale::before{content:"";position:absolute;left:10px;right:10px;top:50%;height:3px;background:#ead6dd;border-radius:3px}
.scale label{position:relative;margin:0;display:flex;align-items:center;justify-content:center;width:44px;height:44px;cursor:pointer}
.scale input{position:absolute;opacity:0;width:1px;height:1px;margin:0}
.scale span{width:16px;height:16px;border-radius:50%;background:#ddd0d5;display:flex;align-items:center;justify-content:center;font-weight:750;color:#fff;font-size:20px;transition:all .12s}
.scale input:checked+span{width:52px;height:52px;background:linear-gradient(135deg,#b34a6a,#5A0E27)}
.scale input:checked+span::after{content:attr(data-v)}
.slide{margin:14px 4px 6px}
.slide-val{font-size:30px;font-weight:800;color:#5A0E27;text-align:center;line-height:1.1;margin-bottom:8px}
.slide input[type=range]{width:100%;height:44px;-webkit-appearance:none;appearance:none;background:transparent;margin:0}
.slide input[type=range]::-webkit-slider-runnable-track{height:10px;border-radius:9px;background:linear-gradient(90deg,#e7b3c0,#5A0E27)}
.slide input[type=range]::-moz-range-track{height:10px;border-radius:9px;background:linear-gradient(90deg,#e7b3c0,#5A0E27)}
.slide input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:38px;height:38px;border-radius:50%;background:#fff;border:3px solid #5A0E27;margin-top:-14px;box-shadow:0 2px 8px rgba(90,14,39,.3)}
.slide input[type=range]::-moz-range-thumb{width:34px;height:34px;border-radius:50%;background:#fff;border:3px solid #5A0E27}
.slide input[type=range]:not(.set)::-webkit-slider-thumb{border-color:#c9b3bb;background:#f3eef0}
.slide-ends{display:flex;justify-content:space-between;font-size:13px;color:var(--mut);margin-top:2px}
.qm-item.skipped .slide{opacity:.3;pointer-events:none}
.yn{display:flex;justify-content:center;gap:22px;margin:16px 0 8px}
.yn label{margin:0;cursor:pointer;position:relative}.yn input{position:absolute;opacity:0;width:1px;height:1px;margin:0}
.yn span{display:flex;align-items:center;justify-content:center;width:80px;height:80px;border-radius:50%;border:2px solid #d7c3cb;font-size:15px;font-weight:600;color:#5A0E27}
.yn .no span{border-color:#e6a3b4;color:#b42318}
.yn input:checked+span{background:#5A0E27;border-color:#5A0E27;color:#fff}.yn .no input:checked+span{background:#b42318;border-color:#b42318}
.qm-item.skipped .scale,.qm-item.skipped .yn{opacity:.3;pointer-events:none}
.qm-item textarea{margin-top:6px;font-size:16px;border-radius:12px}
.qm-photos{display:flex;align-items:center;gap:14px;margin-top:10px}
.qm-photos label{margin:0;width:84px;height:84px;border-radius:14px;border:1px dashed #d7c3cb;display:flex;align-items:center;justify-content:center;color:#5A0E27;cursor:pointer;flex:none}
.qm-photos label svg{width:34px;height:34px}.qm-photos input{display:none}.qm-taken{font-size:13px;color:#2e7d32;font-weight:600}.qm-photos{flex-wrap:wrap}.qm-photos small{color:var(--mut);font-size:13.5px}
#qmf{display:flex;flex-direction:column;gap:16px}
.qm-note{display:flex;justify-content:space-between;align-items:center;padding:4px 4px 0}.qm-note b{font-size:30px;color:#5A0E27;white-space:nowrap;margin-left:12px}

`;

export const QmLayout: FC<{
  path: string;
  title: string;
  flash: { ok?: string; err?: string };
  /** mit Mitarbeiter verknüpft → „Meine Zeit“ im Menü */
  ownTime?: boolean;
  /** angemeldeter Benutzer (Initialen oben rechts → Profil) */
  userName?: string;
  children?: Child;
}> = ({ path, title, flash, ownTime = false, userName, children }) => (
  <html lang="de">
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
      <meta name="theme-color" content="#f8edf1" />
      <title>{`${title} · Qualität · Viva-Deluxe`}</title>
      <link rel="icon" type="image/png" href="/static/favicon.png" />
      <link rel="manifest" href="/m/manifest.webmanifest" />
      <link rel="apple-touch-icon" href="/static/apple-touch-icon.png?v=2" />
      <meta name="apple-mobile-web-app-capable" content="yes" />
      <script dangerouslySetInnerHTML={{ __html: GLASS_HEAD_JS }} />
      <style dangerouslySetInnerHTML={{ __html: MCSS + QM_CSS + APP_TAB_CSS + PROFILE_CSS + GLASS_CSS }} />
      <script src="/m/push.js" defer />
    </head>
    <body class="shellbar mshell">
      {/* Kopfzeile mit Logo und „Büro“-Menü wie in der Mitarbeiter-App (Ahmed 15.10.); nicht während Audit/Personalbogen */}
      {!/^\/qm\/(audit|personalbogen)\//.test(path) && (
        <header>
          <a href="/qm" aria-label="Start">
            <img src="/static/logo-transparent.png" alt="Viva-Deluxe" width="149" height="30" />
          </a>
          <span class="sp" />
          <AppSwitch
            active={/^\/qm\/(qualitaet|audit|tickets)/.test(path) ? 'qualitaet' : 'verwaltung'}
            ownTime={ownTime}
          />
          {userName && <Avatar name={userName} href="/qm/profil" label="Profil" />}
        </header>
      )}
      {/* ohne Kopfzeile (Audit, Personalbogen) selbst unter der Statusleiste/Notch beginnen */}
      <main class={/^\/qm\/(audit|personalbogen)\//.test(path) ? 'nohead' : undefined}>
        {flash.ok && (
          <div class="flash ok" role="status">
            {flash.ok}
          </div>
        )}
        {flash.err && (
          <div class="flash err" role="alert">
            {flash.err}
          </div>
        )}
        {children}
      </main>
      {/* während einer Kontrolle keine Leiste unten (Ahmed 15.10.) */}
      {!/^\/qm\/(audit\/|personalbogen\/|unterweisungen\/neu)/.test(path) && <AppTabbar path={path} />}
      <script dangerouslySetInnerHTML={{ __html: SCROLL_JS }} />
      {/* Qualitätskontrolle auch ohne Empfang (Service Worker, Objekte aufs Handy, Speichern bei fehlendem Netz) */}
      <script dangerouslySetInnerHTML={{ __html: QM_GLUE_JS }} />
    </body>
  </html>
);

/** „+“ unten rechts mit Auswahl wie Fortytools: Audit starten / Ticket erstellen. */
const Fab: FC<{ siteId?: string }> = ({ siteId }) => (
  <details class="qm-sheet">
    <summary class="fab" aria-label="Neu">
      <Ic n="plus" />
    </summary>
    <div class="panel">
      <div class="grip" />
      <h3>Was möchten Sie als nächstes erledigen?</h3>
      {siteId ? (
        <form method="post" action="/qm/audit/neu" style="margin:0">
          <input type="hidden" name="id" value={randomUUID()} />
          <input type="hidden" name="site_id" value={siteId} />
          <button>
            <Ic n="list" /> Audit starten{' '}
            <span class="ar">
              <Ic n="arrow" />
            </span>
          </button>
        </form>
      ) : (
        <a href="/qm/objekte?start=1">
          <Ic n="list" /> Audit starten{' '}
          <span class="ar">
            <Ic n="arrow" />
          </span>
        </a>
      )}
      <a href={`/qm/tickets/neu${siteId ? `?objekt=${siteId}` : ''}`}>
        <Ic n="ticket" /> Ticket erstellen{' '}
        <span class="ar">
          <Ic n="arrow" />
        </span>
      </a>
    </div>
    <script
      dangerouslySetInnerHTML={{
        __html:
          "document.querySelectorAll('.qm-sheet').forEach(function(d){d.addEventListener('click',function(e){if(d.open&&!e.target.closest('.panel')&&!e.target.closest('summary')){d.open=false}})});",
      }}
    />
  </details>
);

const scoreCls = (p: number | null) => (p == null ? '' : p >= 90 ? 'hi' : p >= 75 ? 'mid' : 'lo');
const dayMonth = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString('de-DE', { timeZone: 'UTC', day: 'numeric', month: 'short' });

export function registerQmRoutes({ app, deps, back, page }: Ctx) {
  const { sql } = deps;
  const render = async (c: Context<AppEnv>, title: string, body: Child) =>
    c.html(
      '<!doctype html>' +
        String(
          <QmLayout
            ownTime={!!(await linkedEmployee(sql, c.get('user').id))}
            userName={fullName(c.get('user'))}
            path={c.req.query('start') === '1' ? '/qm/qualitaet' : c.req.path}
            title={title}
            flash={{ ok: c.req.query('ok') ?? '', err: c.req.query('fehler') ?? '' }}
          >
            {body}
          </QmLayout>,
        ),
    );

  // ---------------------------------------------------------------- Profil (Ahmed 15.10., wie Fortytools)
  const tx = (k: string) => mt('de', k);
  const ProfTop: FC<{ title: string; back: string }> = ({ title, back }) => (
    <div class="qm-top">
      <a href={back} aria-label="Zurück">
        <Ic n="back" />
      </a>
      <h1>{title}</h1>
      <span style="width:36px" />
    </div>
  );
  app.get('/qm/profil', async (c) => {
    const u = c.get('user');
    const [co] = await sql<Pick<CompanyInfo, 'legal_name'>[]>`select legal_name from app.company limit 1`;
    return render(
      c,
      'Profil',
      <>
        <ProfTop title="Profil" back="/qm" />
        <ProfileBody
          tx={tx}
          name={fullName(u)}
          email={u.email}
          company={co?.legal_name ?? ''}
          base="/qm"
          logout="/abmelden"
          extra={[{ href: '/konto', label: 'Passwort ändern' }]}
        />
      </>,
    );
  });
  app.get('/qm/profil/berechtigungen', async (c) =>
    render(
      c,
      'App-Berechtigungen',
      <>
        <ProfTop title="App-Berechtigungen" back="/qm/profil" />
        <div hidden>
          <PushCard
            save="/qm/push/abo"
            on="Benachrichtigungen einschalten"
            done="Benachrichtigungen sind eingeschaltet"
            blocked="Im Browser blockiert – in den Einstellungen erlauben."
          />
        </div>
        <PermissionsBody tx={tx} pushSave="/qm/push/abo" />
      </>,
    ),
  );
  app.get('/qm/profil/app', async (c) =>
    render(
      c,
      'Über die App',
      <>
        <ProfTop title="Über die App" back="/qm/profil" />
        <AboutBody tx={tx} base="/qm" version={appVersionShort()} privacy="/m/datenschutz" />
      </>,
    ),
  );
  app.get('/qm/profil/lizenzen', async (c) =>
    render(
      c,
      'Lizenzen',
      <>
        <ProfTop title="Lizenzen" back="/qm/profil/app" />
        <LicensesBody />
      </>,
    ),
  );

  app.post('/qm/push/abo', async (c) => {
    const u = c.get('user');
    await savePushSubscription(
      sql,
      await c.req.json(),
      { userId: u.id, employeeId: (await linkedEmployee(sql, u.id)) ?? null },
      c.req.header('user-agent') ?? null,
    );
    return c.json({ ok: true });
  });

  app.get('/qm', async (c) => {
    const u = c.get('user');
    const today = todayBerlin();
    const scope = c.get('sites');
    const noSites = scope !== null && scope.length === 0;
    const siteCond = scope === null ? sql`true` : noSites ? sql`false` : sql`site_id in ${sql(scope)}`;
    // Abwesenheiten nur von Leuten, die an den eigenen Objekten eingeplant sind (nicht nur zugeordnet)
    const empCond = (from: ReturnType<typeof sql> | string, to: ReturnType<typeof sql> | string) =>
      scope === null
        ? sql`true`
        : noSites
          ? sql`false`
          : plannedAtSites(sql, sql`a.employee_id`, scope, from, to);
    const [[n], shifts] = await Promise.all([
      sql<{ running: number; corrections: number; absent: number; requests: number }[]>`
        select (select count(*)::int from app.time_entries where end_at is null and status <> 'abgelehnt' and ${siteCond}) as running,
               (select count(*)::int from app.time_entries where status = 'beantragt' and ${siteCond}) as corrections,
               (select count(distinct a.employee_id)::int from app.absences a where a.status = 'genehmigt'
                   and ${today}::date between a.start_date and a.end_date and ${empCond(today, today)}) as absent,
               (select count(*)::int from app.absences a where a.status = 'beantragt'
                   and ${empCond(sql`a.start_date`, sql`a.end_date`)}) as requests`,
      plannedShifts(sql, { from: today, to: today }),
    ]);
    // Plan/Ist stark abweichend oder nicht am Objekt gestempelt (letzte 14 Tage, noch nicht geprüft)
    const odd = canAccess(u.role, '/zeiterfassung/auffaellig')
      ? (await timeAnomalies(sql, { managerUserId: u.role === 'objektleitung' ? u.id : undefined })).length
      : 0;
    const now = clock(new Date());
    const missing = shifts.filter(
      (s) =>
        (scope === null || scope.includes(s.plan.site_id)) &&
        !s.absence &&
        !s.holiday &&
        !s.entry &&
        s.exception?.kind !== 'ausfall' &&
        s.plan.start_time <= now,
    ).length;
    const hour = hourBerlin();
    const first = fullName(u).split(' ')[0]!;
    const can = (href: string) => canAccess(u.role, href.split('?')[0]!);
    const Section = ({
      title,
      items,
    }: {
      title: string;
      items: (readonly [string, string, string, string])[];
    }) => {
      const list = items.filter(([href]) => can(href));
      if (!list.length) return null;
      return (
        <section class="vw-sec">
          <h2>{title}</h2>
          <div class="vw-grid">
            {list.map(([href, ic, label, sub]) => (
              <a href={href}>
                <span class="vi">
                  <Ic n={ic} />
                </span>
                <span>
                  <b>{label}</b>
                  <small>{sub}</small>
                </span>
              </a>
            ))}
          </div>
        </section>
      );
    };
    return render(
      c,
      'Verwaltung',
      <>
        <div class="qm-hellorow">
          <div class="hello">
            {hour < 11 ? 'Guten Morgen ' : hour < 18 ? 'Guten Tag ' : 'Guten Abend '}
            <b>{first.charAt(0).toUpperCase() + first.slice(1)}!</b>
          </div>
        </div>
        <div class="vw-stats">
          {(
            [
              ['/qm/zeiten', 'run', n!.running, 'im Einsatz'],
              ['/qm/zeiten', 'bad', missing, 'nicht gestempelt'],
              ['/qm/team', 'warn', n!.absent, 'abwesend'],
              ['/qm/team', 'brd', n!.requests, 'Anträge'],
              ['/qm/zeiten', 'brd', n!.corrections, 'Nachträge'],
              ['/zeiterfassung/auffaellig', 'bad', odd, 'auffällig'],
            ] as const
          ).map(([href, cls, v, label]) => (
            <a href={href} class={`vs ${cls}${v ? '' : ' zero'}`}>
              <b>{v}</b>
              <span>{label}</span>
            </a>
          ))}
        </div>
        <PushCard
          save="/qm/push/abo"
          on="Benachrichtigungen einschalten"
          done="Benachrichtigungen sind eingeschaltet"
          blocked="Benachrichtigungen sind blockiert – in den Einstellungen des Handys erlauben."
        />
        <script
          dangerouslySetInnerHTML={{
            __html: tourJs(
              'vd_tour_qm',
              [
                {
                  sel: '.vw-stats',
                  text: 'Heute auf einen Blick: wer im Einsatz ist, wer nicht gestempelt hat, Anträge und Nachträge.',
                },
                {
                  sel: '.vw-sec',
                  text: 'Darunter alle Bereiche: Team, Zeiten, Urlaub, Planung, Objekte, Dokumente und Formulare.',
                },
                { sel: '.apptabs', text: 'Unten schnell zu Übersicht, Team, Zeiten und Objekten.' },
                {
                  sel: 'details.appswitch',
                  text: 'Hier wechselst du zwischen Meine Zeit, Qualität und Verwaltung.',
                },
                {
                  sel: 'header .avatar',
                  text: 'Deine Initialen: Profil, App-Tour, Berechtigungen, Passwort und Abmelden.',
                },
              ],
              { next: 'Weiter', skip: 'Überspringen', done: 'Fertig' },
            ),
          }}
        />
        <Section
          title="Team & Zeiten"
          items={[
            ['/qm/team', 'users', 'Team', 'Kontakt, Einsätze, Abwesenheiten'],
            ['/qm/zeiten', 'clock', 'Zeiten heute', 'Wer ist da, Nachträge freigeben'],
            ['/qm/abwesenheit/neu', 'sun', 'Urlaub / Krank', 'für Mitarbeitende eintragen'],
            ['/einsatzplanung', 'cal', 'Planung', 'Einsätze, Vertretung'],
          ]}
        />
        <Section
          title="Objekte & Dokumente"
          items={[
            ['/qm/foto', 'cam', 'Foto', 'mit Stempel, Objekt optional'],
            ['/geraete', 'qr', 'Geräte', 'Standort, Defekte, Etiketten'],
            ['/qm/objekte', 'building', 'Objekte', 'Schlüssel, Ordner, Raumbuch'],
            ...(canAccess(c.get('user').role, '/personal/dokumente')
              ? ([['/qm/unterweisungen', 'doc', 'Unterweisungen', 'verteilen, Unterschriften']] as const)
              : []),
            ['/kunden', 'home', 'Kunden', 'Kontakte, Objekte'],
          ]}
        />
        <Section
          title="Formulare"
          items={[
            ['/qm/personalbogen', 'doc', 'Personalbogen', 'neue Mitarbeitende, 7 Sprachen'],
            ['/qm/nu-bestellungen', 'building', 'NU-Bestellungen', 'Anfragen, Ausfall melden'],
            ['/qm/nu-auftrag', 'building', 'NU-Auftrag', 'beim Büro anfragen'],
            ['/qm/nu-unterschrift', 'doc', 'NU unterschreiben', 'Bestellung am Handy unterschreiben lassen'],
            ['/arbeitsscheine', 'times', 'Arbeitsschein', 'erstellen, unterschreiben'],
            ['/app-aushang', 'doc', 'App-Aushang', 'QR-Code zum Installieren zeigen'],
          ]}
        />
        {/* Abmelden direkt in der App (gemeinsam genutzte Tablets; Bedientest 10.10.) */}
        <form method="post" action="/abmelden" style="margin:0 0 24px;text-align:center">
          <button class="vw-out">Abmelden</button>
        </form>
      </>,
    );
  });

  /** Audit-Zeile mit Menü „⋮“: öffnen, Bericht, löschen (Ahmed 15.10.) */
  const AuditRow: FC<{
    a: { id: string; status: string; rated: number; items: number; score_percent: number | null };
    title: Child;
    sub: Child;
    admin: boolean;
  }> = ({ a, title, sub, admin }) => {
    const href = a.status === 'entwurf' ? `/qm/audit/${a.id}` : `/qualitaet/${a.id}`;
    return (
      <div class="qm-row">
        <a class="qm-audit" href={href}>
          <div>
            <b>{title}</b>
            <div class="m">{sub}</div>
          </div>
          <span class={`qm-score ${scoreCls(a.score_percent)}`}>
            {a.score_percent != null ? `${a.score_percent} %` : '–'}
          </span>
        </a>
        <details class="qm-more">
          <summary aria-label="Mehr">⋮</summary>
          <div class="mn">
            <a href={href}>{a.status === 'entwurf' ? 'Weiter bewerten' : 'Öffnen'}</a>
            {a.status !== 'entwurf' && (
              <a href={`/qualitaet/${a.id}/auswertung.pdf`}>Auswertungsbericht (PDF)</a>
            )}
            {(a.status === 'entwurf' || admin) && (
              <form method="post" action={`/qm/audit/${a.id}/loeschen`}>
                <button
                  class="del"
                  data-confirm={
                    a.status === 'entwurf'
                      ? 'Dieses Audit löschen?'
                      : 'Abgeschlossenes Audit löschen? Prüfbericht und Fotos bleiben im Archiv.'
                  }
                >
                  Löschen
                </button>
              </form>
            )}
          </div>
        </details>
      </div>
    );
  };

  app.post(`/qm/audit/:id{${UUID}}/loeschen`, async (c) => {
    const qc = await loadAudit(c, c.req.param('id'));
    const ref = c.req.header('referer');
    const to =
      ref && new URL(ref).pathname.startsWith('/qm')
        ? new URL(ref).pathname + new URL(ref).search
        : '/qm/qualitaet';
    if (!qc) return back(c, to, { fehler: 'Audit nicht gefunden.' });
    try {
      await deleteQualityCheck(sql, qc.id, { admin: c.get('user').role === 'admin', actor: c.get('actor') });
    } catch (e) {
      if (e instanceof BusinessError) return back(c, to, { fehler: e.message });
      throw e;
    }
    return back(c, to, { ok: 'Audit gelöscht.' });
  });

  app.get('/qm/qualitaet', async (c) => {
    const u = c.get('user');
    const today = todayBerlin();
    // angefangene Audits ohne bewerteten Raum zählen nicht (Ahmed 15.10.: „zurück = kein Entwurf“)
    const audits = (await qmAudits(sql, { siteIds: c.get('sites'), date: today })).filter(
      (a) => a.status !== 'entwurf' || a.rated > 0,
    );
    const hour = hourBerlin();
    const first = fullName(u).split(' ')[0]!;
    return render(
      c,
      'Qualität',
      <>
        <div class="qm-hellorow">
          <div class="hello">
            {hour < 11 ? 'Guten Morgen ' : hour < 18 ? 'Guten Tag ' : 'Guten Abend '}
            <b>{first.charAt(0).toUpperCase() + first.slice(1)}!</b>
          </div>
        </div>
        {audits.length === 0 ? (
          <div class="qm-empty">
            <Ic n="party" />
            Sie haben heute keine Audits abgeschlossen. Starten Sie Ihr erstes Audit.
          </div>
        ) : (
          <>
            <div class="qm-sec">
              <h2>Heute</h2>
            </div>
            {audits.map((a) => (
              <AuditRow
                a={a}
                admin={u.role === 'admin'}
                title={a.site_name}
                sub={`${a.rated} von ${a.items} Räumen · ${a.status === 'entwurf' ? 'in Arbeit' : 'abgeschlossen'}`}
              />
            ))}
          </>
        )}
        <a class="big sec" href="/qm/offline" style="margin-top:14px">
          Ohne Netz prüfen (Offline-Audits)
        </a>
        <Fab />
      </>,
    );
  });

  app.get('/qm/objekte', async (c) => {
    const q = c.req.query('q') ?? '';
    const start = c.req.query('start') === '1';
    const sites = await qmSites(sql, c.get('sites'), q);
    const groups = new Map<string, QmSite[]>();
    for (const s of sites) groups.set(s.customer_id, [...(groups.get(s.customer_id) ?? []), s]);
    return render(
      c,
      'Einsatzorte',
      <>
        <div class="qm-top">
          <h1>{start ? 'Audit starten – Objekt wählen' : 'Einsatzorte'}</h1>
        </div>
        <form method="get" class="qm-search">
          <Ic n="search" />
          {start && <input type="hidden" name="start" value="1" />}
          <input name="q" value={q} placeholder="Kundenname, Adresse, Objekt …" aria-label="Suche" />
        </form>
        {sites.length === 0 && <div class="qm-empty">Keine Objekte gefunden.</div>}
        {[...groups.values()].map((list) => (
          <details class="qm-cust" open={!!q || groups.size === 1}>
            <summary>
              <span>
                {list[0]!.customer_no} - {list[0]!.customer_name}
              </span>
              <Ic n="chev" />
            </summary>
            {list.map((s) =>
              start ? (
                <form method="post" action="/qm/audit/neu" style="margin:0">
                  <input type="hidden" name="id" value={randomUUID()} />
                  <input type="hidden" name="site_id" value={s.id} />
                  <button
                    class="qm-site"
                    style="background:none;border:0;width:100%;text-align:left;font:inherit"
                  >
                    <span class="bi">
                      <Ic n="building" />
                    </span>
                    <span>
                      <div class="t">
                        {s.site_no} - {s.name}
                      </div>
                      <div class="a">
                        {[s.street, [s.postal_code, s.city].filter(Boolean).join(' ')]
                          .filter(Boolean)
                          .join(', ')}
                      </div>
                    </span>
                  </button>
                </form>
              ) : (
                <a class="qm-site" href={`/qm/objekt/${s.id}`}>
                  <span class="bi">
                    <Ic n="building" />
                  </span>
                  <span>
                    <div class="t">
                      {s.site_no} - {s.name}
                    </div>
                    <div class="a">
                      {[s.street, [s.postal_code, s.city].filter(Boolean).join(' ')]
                        .filter(Boolean)
                        .join(', ')}
                    </div>
                  </span>
                </a>
              ),
            )}
          </details>
        ))}
      </>,
    );
  });

  app.get(`/qm/objekt/:id{${UUID}}`, async (c) => {
    const id = c.req.param('id');
    assertSite(c, id);
    const [s] = await qmSites(sql, [id]);
    if (!s) return c.notFound();
    const audits = await qmAudits(sql, { siteId: id, siteIds: c.get('sites') });
    return render(
      c,
      s.name,
      <>
        <div class="qm-top">
          <a href="/qm/objekte" aria-label="zurück">
            <Ic n="back" />
          </a>
          <h1>Objekt Details</h1>
          <span style="width:36px" />
        </div>
        <div>
          <div class="qm-h">
            {s.site_no} - {s.name}
          </div>
          <div class="mut" style="margin-top:6px">
            {[s.street, [s.postal_code, s.city].filter(Boolean).join(' ')].filter(Boolean).join(', ')}
          </div>
        </div>
        <div class="qm-btns">
          <a href={`/objekte/${id}/raumbuch`}>
            <Ic n="list" /> Raumbuch ({s.rooms})
          </a>
          <a href={`/qm/tickets?objekt=${id}`}>
            <Ic n="ticket" /> Tickets ({s.open_tickets})
          </a>
        </div>
        <div class="qm-grid">
          {(
            [
              [`/objekte/${id}/einsaetze`, 'cal', 'Einsätze'],
              [`/objekte/${id}/dokumente`, 'doc', 'Dokumente'],
              [`/objekte/${id}/notizen`, 'list', 'Notizen'],
              [`/objekte/${id}/leistungen`, 'times', 'Leistungen & Preise'],
              [`/objekte/${id}`, 'monitor', 'Objekt am PC öffnen'],
              [`/objekte/${id}/zeiten`, 'clock', 'Zeiten'],
              [`/objekte/${id}/schluessel`, 'list', 'Schlüssel'],
              [`/objekte/${id}/uebergaben`, 'doc', 'Übergabe / Unterweisung'],
              [`/objekte/${id}/objektordner`, 'building', 'Objektordner'],
              [`/arbeitsscheine/${randomUUID()}?objekt=${id}`, 'times', 'Arbeitsschein'],
              [`/qm/personalbogen?objekt=${id}`, 'doc', 'Personalbogen'],
              [`/qm/nu-auftrag?objekt=${id}`, 'building', 'NU-Auftrag anfragen'],
              [`/qm/nu-bestellungen`, 'building', 'NU-Bestellungen / Ausfall melden'],
            ] as const
          )
            .filter(([href]) => canAccess(c.get('user').role, href.split('?')[0]!))
            .map(([href, ic, label]) => (
              <a href={href}>
                <Ic n={ic} />
                <span>{label}</span>
              </a>
            ))}
        </div>
        <div class="qm-sec">
          <h2>Vergangene Audits</h2>
        </div>
        {audits.length === 0 && <div class="qm-empty">Noch keine Audits für dieses Objekt.</div>}
        {audits.map((a) => (
          <AuditRow
            a={a}
            admin={c.get('user').role === 'admin'}
            title={dayMonth(a.check_date)}
            sub={`${a.rated} von ${a.items} Räumen${a.status === 'entwurf' ? ' · in Arbeit' : ''}`}
          />
        ))}
        <Fab siteId={id} />
      </>,
    );
  });

  // ------------------------------------------------------------ Audit Raum für Raum
  // Übertragung aus der Offline-Qualitätskontrolle (Kopf X-Offline-Sync): Antwort als JSON statt Weiterleitung
  const offlineSync = (c: Context<AppEnv>) => c.req.header('x-offline-sync') === '1';
  const asJson = async (c: Context<AppEnv>, fn: () => Promise<Response>) => {
    if (!offlineSync(c)) return fn();
    try {
      const res = await fn();
      if (res.status === 409) return res;
      return c.json({ ok: true });
    } catch (e) {
      if (e instanceof BusinessError) return c.json({ ok: false, error: e.message }, 400);
      throw e;
    }
  };

  app.post('/qm/audit/neu', (c) =>
    asJson(c, async () => {
      const b = await c.req.parseBody({ all: true });
      const id = str(b, 'id') ?? '';
      const siteId = str(b, 'site_id') ?? '';
      if (!/^[0-9a-f-]{36}$/.test(id) || !/^[0-9a-f-]{36}$/.test(siteId))
        throw new BusinessError('Bitte Objekt wählen');
      assertSite(c, siteId);
      const u = c.get('user');
      // offline begonnen: Datum des Audits vom Handy (nicht in der Zukunft, höchstens 30 Tage zurück)
      const today = todayBerlin();
      const d = str(b, 'datum') ?? '';
      const checkDate =
        offlineSync(c) && /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= today && d >= addDays(today, -30) ? d : today;
      await createQualityCheck(
        sql,
        id,
        { siteId, checkDate, inspector: u.name || u.login, attendee: null },
        c.get('actor'),
      );
      return c.redirect(`/qm/audit/${id}`, 303);
    }),
  );

  const loadAudit = async (c: Context<AppEnv>, id: string) => {
    const [qc] = await sql<
      {
        id: string;
        site_id: string;
        status: string;
        check_date: string;
        number: string;
        site_name: string;
        site_no: string;
      }[]
    >`
      select q.id, q.site_id, q.status::text, q.check_date::text, q.number, s.name as site_name, s.site_no
        from app.quality_checks q join app.sites s on s.id = q.site_id where q.id = ${id}`;
    if (qc) assertSite(c, qc.site_id);
    return qc;
  };

  app.get(`/qm/audit/:id{${UUID}}`, async (c) => {
    const qc = await loadAudit(c, c.req.param('id'));
    if (!qc) return c.notFound();
    const q = c.req.query('q') ?? '';
    const rooms = await auditRooms(sql, qc.id, qc.site_id, q);
    const score = await auditScore(sql, qc.id);
    const done = rooms.filter((r) => r.rated > 0).length;
    return render(
      c,
      qc.site_name,
      <>
        <div class="qm-top">
          {/* zurück: leeres Audit wird verworfen, man bleibt im Bereich Qualität */}
          <form method="post" action={`/qm/audit/${qc.id}/zurueck`} style="margin:0">
            <button class="qm-back" aria-label="zurück">
              <Ic n="back" />
            </button>
          </form>
          <h1>
            {qc.site_no} - {qc.site_name}
          </h1>
          <span style="width:36px" />
        </div>
        <div
          id="qm-audit-data"
          hidden
          data-json={JSON.stringify({
            id: qc.id,
            siteId: qc.site_id,
            siteNo: qc.site_no,
            siteName: qc.site_name,
            date: qc.check_date,
            rated: Object.fromEntries(rooms.filter((r) => r.rated > 0).map((r) => [r.id, r.score ?? null])),
          })}
        />
        <div class="qm-note">
          <span class="mut">
            {qc.number} · {done} von {rooms.length} Räumen
          </span>
          <b>{score != null ? `${score} %` : '–'}</b>
        </div>
        <form method="get" class="qm-search">
          <Ic n="search" />
          <input name="q" value={q} placeholder="z. B. Name, Raum, Stockwerk …" aria-label="Suche" />
        </form>
        <div class="qm-sec">
          <h2>Räume</h2>
        </div>
        {rooms.length === 0 && (
          <div class="qm-empty">
            Kein Raumbuch für dieses Objekt. Bitte am PC unter Objekt → Raumbuch die Räume anlegen.
          </div>
        )}
        <div>
          {rooms.map((r) => (
            <a class="qm-room" href={`/qm/audit/${qc.id}/raum/${r.id}`}>
              <div>
                <div class="t">{r.name}</div>
                <div class="a">{roomMeta(r)}</div>
              </div>
              <span class="r">
                {r.score != null && (
                  <span class={`pc qm-score ${r.score >= 90 ? 'hi' : r.score >= 75 ? 'mid' : 'lo'}`}>
                    {r.score} %
                  </span>
                )}
                <Ic n="arrow" />
              </span>
            </a>
          ))}
        </div>
        {qc.status === 'entwurf' && done > 0 && (
          <a class="big go" href={`/qualitaet/${qc.id}/abschliessen`}>
            Audit beenden
          </a>
        )}
      </>,
    );
  });

  app.post(`/qm/audit/:id{${UUID}}/zurueck`, async (c) => {
    const qc = await loadAudit(c, c.req.param('id'));
    if (!qc) return c.redirect('/qm/qualitaet', 303);
    const [r] = await sql<{ n: number }[]>`
      select count(*)::int as n from app.quality_check_ratings where check_id = ${qc.id}`;
    if (qc.status === 'entwurf' && !r?.n)
      await deleteQualityCheck(sql, qc.id, { admin: false, actor: c.get('actor') });
    return c.redirect('/qm/qualitaet', 303);
  });

  app.get(`/qm/audit/:id{${UUID}}/raum/:room{${UUID}}`, async (c) => {
    const qc = await loadAudit(c, c.req.param('id'));
    if (!qc) return c.notFound();
    const [room] = (await auditRooms(sql, qc.id, qc.site_id)).filter((r) => r.id === c.req.param('room'));
    if (!room) return c.notFound();
    const [items, existing] = await Promise.all([
      itemsForRoomType(sql, room.room_type_id),
      roomRatings(sql, qc.id, room.id),
    ]);
    const val = new Map(existing.map((e) => [e.item_id, e]));
    const locked = qc.status !== 'entwurf';
    return render(
      c,
      room.name,
      <>
        <div class="qm-top">
          <a href={`/qm/audit/${qc.id}`} aria-label="zurück">
            <Ic n="back" />
          </a>
          <h1>
            {room.name}
            <div class="small mut" style="font-weight:400">
              {roomMeta(room)}
            </div>
          </h1>
          <a
            href={`/qm/tickets/neu?objekt=${qc.site_id}&raum=${room.id}`}
            style="width:auto;color:#5A0E27;font-size:15px"
          >
            + Ticket
          </a>
        </div>
        {!locked && (
          <div
            id="qm-room-data"
            hidden
            data-json={JSON.stringify({
              audit: qc.id,
              site: qc.site_id,
              room: room.id,
              siteNo: qc.site_no,
              siteName: qc.site_name,
              date: qc.check_date,
            })}
          />
        )}
        <div class="qm-note">
          <span>Gesamtnote</span>
          <b id="gnote">{room.score != null ? `${room.score} %` : '0 %'}</b>
        </div>
        <form
          method="post"
          action={`/qm/audit/${qc.id}/raum/${room.id}`}
          enctype="multipart/form-data"
          id="qmf"
        >
          {items.map((it) => {
            const e = val.get(it.id);
            return (
              <div class={`qm-item${e?.skipped ? ' skipped' : ''}`} data-item>
                <div class="hd">
                  <b>{it.name}</b>
                  {e && !e.skipped && e.value != null && (
                    <span class="mut">{scaleLabel(it.kind, e.value)}</span>
                  )}
                </div>
                <label class="skip">
                  <input
                    type="checkbox"
                    name={`s_${it.id}`}
                    value="1"
                    checked={!!e?.skipped}
                    disabled={locked}
                  />{' '}
                  Überspringen
                </label>
                {it.kind === 'note' || it.kind === 'punkte' || it.kind === 'gms' ? (
                  // Schieberegler wie eine Skala (Ahmed 15.10.); Wert erst gesetzt, wenn bewegt
                  (() => {
                    const opts = QM_SCALE[it.kind];
                    const idx = e?.value != null ? opts.findIndex((o) => o.v === e.value) : -1;
                    return (
                      <div class="slide" data-slide>
                        <input
                          type="hidden"
                          name={`v_${it.id}`}
                          value={idx >= 0 ? String(opts[idx]!.v) : ''}
                        />
                        <div class="slide-val" data-out>
                          {idx >= 0 ? opts[idx]!.label : '–'}
                        </div>
                        <input
                          type="range"
                          min="0"
                          max={String(opts.length - 1)}
                          step="1"
                          value={String(idx >= 0 ? idx : Math.floor((opts.length - 1) / 2))}
                          class={idx >= 0 ? 'set' : ''}
                          data-opts={JSON.stringify(opts.map((o) => [o.v, o.label, o.pct]))}
                          disabled={locked}
                          aria-label={it.name}
                        />
                        <div class="slide-ends">
                          <span>{opts[0]!.label}</span>
                          <span>{opts[opts.length - 1]!.label}</span>
                        </div>
                      </div>
                    );
                  })()
                ) : (
                  <div class="yn">
                    {QM_SCALE[it.kind].map((o) => (
                      <label class={o.pct === 0 ? 'no' : ''}>
                        <input
                          type="radio"
                          name={`v_${it.id}`}
                          value={String(o.v)}
                          data-pct={String(o.pct)}
                          checked={e?.value === o.v}
                          disabled={locked}
                        />
                        <span>{o.label}</span>
                      </label>
                    ))}
                  </div>
                )}
                <textarea
                  name={`n_${it.id}`}
                  rows={3}
                  placeholder="Bitte geben Sie einen Grund für Ihre Bewertung an. Dies kann jedes Feedback sein, positiv oder negativ."
                  disabled={locked}
                >
                  {e?.note ?? ''}
                </textarea>
                <div class="qm-photos" data-photos>
                  {!locked && (
                    <label title="Foto aufnehmen">
                      <Ic n="plus" />
                      <input type="file" name={`f_${it.id}`} accept="image/*" capture="environment" />
                    </label>
                  )}
                  <small>
                    {e?.photo_ids.length ? `${anz(e.photo_ids.length, 'Foto', 'Fotos')} gespeichert · ` : ''}
                    Bis zu 5 Fotos mit der Kamera aufnehmen
                  </small>
                </div>
              </div>
            );
          })}
          <input type="hidden" name="geo_lat" />
          <input type="hidden" name="geo_lng" />
          <input type="hidden" name="geo_acc" />
          {!locked && (
            <p class="small mut" id="geo-hint">
              Fotos erhalten Zeitpunkt und Standort (Nachweis der Kontrolle vor Ort).
            </p>
          )}
          {!locked && <button class="big go">Speichern &amp; zur Raumübersicht</button>}
          {!locked && (
            <button class="big sec" name="beenden" value="1">
              Speichern &amp; Audit beenden
            </button>
          )}
        </form>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){var f=document.getElementById('qmf');if(!f)return;
function pctOf(d){var r=d.querySelector('input[type=radio]:checked');if(r)return Number(r.getAttribute('data-pct'));var sl=d.querySelector('[data-slide] input[type=range]');if(sl&&sl.classList.contains('set')){var o=JSON.parse(sl.getAttribute('data-opts'))[Number(sl.value)];return o?o[2]:null}return null}
function upd(){var s=0,n=0;f.querySelectorAll('[data-item]').forEach(function(d){var sk=d.querySelector('input[type=checkbox]');d.classList.toggle('skipped',sk&&sk.checked);if(sk&&sk.checked)return;var p=pctOf(d);if(p!=null){s+=p;n++}});document.getElementById('gnote').textContent=(n?Math.round(s/n):0)+' %'}
f.querySelectorAll('[data-slide]').forEach(function(w){var sl=w.querySelector('input[type=range]'),h=w.querySelector('input[type=hidden]'),out=w.querySelector('[data-out]');var opts=JSON.parse(sl.getAttribute('data-opts'));function set(){var o=opts[Number(sl.value)];sl.classList.add('set');h.value=String(o[0]);out.textContent=o[1];upd()}sl.addEventListener('input',set);sl.addEventListener('change',set);sl.addEventListener('pointerdown',function(){if(!sl.classList.contains('set'))setTimeout(set,0)})});
f.addEventListener('change',upd);
function geo(){if(!navigator.geolocation)return;navigator.geolocation.getCurrentPosition(function(p){f.geo_lat.value=p.coords.latitude.toFixed(5);f.geo_lng.value=p.coords.longitude.toFixed(5);f.geo_acc.value=Math.round(p.coords.accuracy)},function(){var h=document.getElementById('geo-hint');if(h)h.textContent='Standort nicht freigegeben – Fotos werden ohne Standort gespeichert.'},{enableHighAccuracy:true,timeout:15000,maximumAge:60000})}
geo();
function bind(i){i.addEventListener('change',function(){var box=i.closest('[data-photos]');if(!i.files.length)return;var n=box.querySelectorAll('input[type=file]').length;var lab=i.parentNode;var keep=document.createElement('span');keep.className='qm-taken';keep.textContent='\u2713 Foto '+n;i.style.display='none';keep.appendChild(i);box.insertBefore(keep,lab);geo();if(n>=5){lab.style.display='none';return}var ni=document.createElement('input');ni.type='file';ni.name=i.name;ni.accept='image/*';ni.setAttribute('capture','environment');lab.appendChild(ni);bind(ni)})}
f.querySelectorAll('[data-photos] input[type=file]').forEach(bind);})();`,
          }}
        />
      </>,
    );
  });

  app.post(`/qm/audit/:id{${UUID}}/raum/:room{${UUID}}`, (c) => asJson(c, () => saveRoomPost(c)));
  const saveRoomPost = async (c: Context<AppEnv>) => {
    const qc = await loadAudit(c, c.req.param('id') ?? '');
    // Handy überträgt, das Audit wurde in der App aber gelöscht: als JSON melden (sonst „Sitzung abgelaufen“ für immer)
    if (!qc)
      return offlineSync(c)
        ? c.json(
            { ok: false, closed: true, gone: 'audit', error: 'Das Audit wurde in der App gelöscht' },
            409,
          )
        : c.notFound();
    const roomId = c.req.param('room') ?? '';
    const rooms = await auditRooms(sql, qc.id, qc.site_id);
    const room = rooms.find((r) => r.id === roomId);
    if (!room)
      return offlineSync(c)
        ? c.json(
            { ok: false, closed: true, gone: 'room', error: 'Den Raum gibt es im Audit nicht mehr' },
            409,
          )
        : c.notFound();
    // Handy überträgt einen Raum, das Audit ist aber schon abgeschlossen (Ahmed 21.12.: „wieso Fehler?“):
    // melden, ob der Raum schon bewertet auf dem Server liegt – dann ist nichts verloren.
    if (offlineSync(c) && qc.status !== 'entwurf') {
      const [r] = await sql<{ n: number }[]>`
        select count(*)::int as n from app.quality_check_ratings where check_id = ${qc.id} and room_id = ${roomId}`;
      return c.json(
        { ok: false, closed: true, onServer: (r?.n ?? 0) > 0, error: 'Das Audit ist abgeschlossen' },
        409,
      );
    }
    const items = await itemsForRoomType(sql, room.room_type_id);
    const b = await c.req.parseBody({ all: true });
    const cfg = { dir: deps.env.FILES_DIR, maxBytes: deps.env.UPLOAD_MAX_BYTES };
    // Standort beim Fotografieren (aus dem Browser) → Kennzeichen je Foto
    const num = (k: string) => {
      const v = Number(str(b, k));
      return str(b, k) && Number.isFinite(v) ? v : null;
    };
    const [lat, lng, acc] = [num('geo_lat'), num('geo_lng'), num('geo_acc')];
    const pos =
      lat != null && lng != null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
        ? { lat, lng, acc: acc ?? 9999 }
        : null;
    const [sg] = await sql<
      {
        lat: string | null;
        lng: string | null;
        radius: number;
        site_no: string;
        name: string;
        street: string | null;
        postal_code: string | null;
        city: string | null;
      }[]
    >`
      select geo_lat::text as lat, geo_lng::text as lng, geo_radius_m as radius, site_no, name, street, postal_code, city
        from app.sites where id = ${qc.site_id}`;
    const judged = judgePosition(
      {
        lat: sg?.lat != null ? Number(sg.lat) : null,
        lng: sg?.lng != null ? Number(sg.lng) : null,
        radius: sg?.radius ?? 250,
      },
      pos,
    );
    const ratings = [];
    for (const it of items) {
      const skipped = str(b, `s_${it.id}`) === '1';
      const raw = str(b, `v_${it.id}`);
      const value = raw && QM_SCALE[it.kind].some((o) => String(o.v) === raw) ? Number(raw) : null;
      const note = str(b, `n_${it.id}`);
      const files = ([] as unknown[])
        .concat(b[`f_${it.id}`] ?? [])
        .filter((f): f is File => f instanceof File && f.size > 0);
      // offline: feste Foto-IDs und Aufnahmezeit vom Handy (gleiche Reihenfolge wie die Dateien)
      const pids = ([] as unknown[]).concat(b[`pid_${it.id}`] ?? []).map(String);
      const fts = ([] as unknown[]).concat(b[`ft_${it.id}`] ?? []).map(String);
      if (!skipped && value == null && !note && !files.length) continue; // nicht bewertet
      // Foto ohne Bewertung ging früher still verloren (Ahmed 04.11.: „nicht alle Bilder im Bericht“)
      if (!skipped && value == null)
        throw new BusinessError(
          `${it.name}: bitte bewerten oder überspringen (Foto/Bemerkung wird sonst nicht gespeichert)`,
        );
      if (files.length > 5) throw new BusinessError(`${it.name}: höchstens 5 Fotos`);
      const photoIds: string[] = [];
      for (const [fi, f] of files.entries()) {
        if (!/^image\//.test(f.type)) throw new BusinessError('Nur Fotos (Bilder) hochladen');
        const pid = pids[fi] ?? '';
        const fid = offlineSync(c) && /^[0-9a-f-]{36}$/.test(pid) ? pid : randomUUID();
        const ft = new Date(fts[fi] ?? '');
        const takenAt =
          offlineSync(c) &&
          !Number.isNaN(ft.getTime()) &&
          ft.getTime() <= Date.now() + 5 * 60_000 &&
          ft.getTime() >= Date.now() - 31 * 86_400_000
            ? ft
            : new Date();
        // Stempel mit Logo, Objekt, Serverzeit, Standort und Name (Ahmed 18.10.); Original write-once daneben
        await saveStampedPhoto(sql, cfg, {
          id: fid,
          data: new Uint8Array(await f.arrayBuffer()),
          name: f.name || 'foto.jpg',
          type: f.type,
          link: { type: 'quality_check', id: qc.id },
          category: `Audit ${room.name} – ${it.name}`.slice(0, 120),
          source: 'qm',
          siteId: qc.site_id,
          info: {
            site: sg ? `${sg.site_no} · ${sg.name}` : null,
            address: sg ? siteAddress(sg) : null,
            at: takenAt,
            by: fullName(c.get('user')),
            geo: judged.status,
            distanceM: judged.distance,
            lat: pos?.lat ?? null,
            lng: pos?.lng ?? null,
          },
          accuracy: judged.accuracy,
          actor: c.get('actor'),
        });
        await sql`insert into app.qm_photo_tags (file_id, check_id, geo, geo_m, geo_acc_m, lat, lng, created_by)
                  values (${fid}, ${qc.id}, ${judged.status}, ${judged.distance}, ${judged.accuracy},
                          ${pos ? pos.lat.toFixed(5) : null}, ${pos ? pos.lng.toFixed(5) : null}, ${c.get('actor')})
                  on conflict (file_id) do nothing`;
        photoIds.push(fid);
      }
      ratings.push({ itemId: it.id, value, skipped, note, photoIds });
    }
    await saveRoomRatings(sql, { checkId: qc.id, roomId, ratings, actor: c.get('actor') });
    const kindOf = new Map(items.map((i) => [i.id, i.kind]));
    const pct = ratings
      .filter((r) => !r.skipped && r.value)
      .map((r) => ratingPercent(r.value!, kindOf.get(r.itemId)));
    const msg = pct.length
      ? `${room.name}: ${Math.round(pct.reduce((a, x) => a + x, 0) / pct.length)} %`
      : 'Gespeichert.';
    // danach in die Raumübersicht (Ahmed 15.10.) bzw. direkt zum Abschluss
    if (str(b, 'beenden') === '1') return back(c, `/qualitaet/${qc.id}/abschliessen`, { ok: msg });
    return back(c, `/qm/audit/${qc.id}`, { ok: msg });
  };

  // ------------------------------------------------------------ Foto mit Stempel (Ahmed 18.10.)
  const FOTO_MAX = 50;
  // Unabhängig vom heutigen Einsatz: Objekt wählbar, aber nicht nötig. Ohne Objekt → Dokumenteneingang.
  app.get('/qm/foto', async (c) => {
    const sites = await qmSites(sql, c.get('sites'));
    const pre = c.req.query('objekt') ?? '';
    const groups = await listPhotoGroups(sql, {
      createdBy: c.get('user').role === 'objektleitung' ? c.get('actor') : undefined,
      siteIds: c.get('sites'),
      limit: 15,
    });
    return render(
      c,
      'Foto',
      <>
        <div class="qm-top">
          <a href="/qm" aria-label="zurück">
            <Ic n="back" />
          </a>
          <h1>Foto</h1>
          <span style="width:36px" />
        </div>
        <form method="post" action="/qm/foto" enctype="multipart/form-data" class="card" id="fotof">
          <input type="hidden" name="form_id" value={randomUUID()} />
          <input type="hidden" name="geo_lat" />
          <input type="hidden" name="geo_lng" />
          <input type="hidden" name="geo_acc" />
          <label for="fobj">Objekt (optional)</label>
          <select id="fobj" name="site_id">
            <option value="">– ohne Objekt –</option>
            <SiteOptions sites={sites} selected={pre} />
          </select>
          <label for="fplace">Ort / Adresse (optional)</label>
          <input
            id="fplace"
            name="place"
            maxLength={200}
            placeholder="z. B. Musterstr. 5, Treppenhaus 2. OG"
          />
          <label for="fnote">Schaden / Bemerkung (optional)</label>
          <input id="fnote" name="note" maxLength={300} placeholder="z. B. Urin im Aufzug" />
          <p class="small mut" style="margin:4px 0 0">
            Alle Fotos dieses Vorgangs werden eine Gruppe: Das Büro bekommt eine Aufgabe mit einem PDF, über
            jedem Foto stehen Ort, Bemerkung, Datum und Uhrzeit, Name und Standort.
          </p>
          <div class="fot-box" data-fotos>
            <div class="fot-list" />
            <input type="file" name="foto" accept="image/*" multiple hidden class="fot-store" />
            <div class="fot-add">
              <label>
                <Ic n="cam" />
                <span>Foto aufnehmen</span>
                <input type="file" accept="image/*" capture="environment" class="fot-pick" />
              </label>
              <label>
                <Ic n="plus" />
                <span>Aus Galerie (mehrere)</span>
                <input type="file" accept="image/*" multiple class="fot-pick" />
              </label>
            </div>
            <small class="mut fot-count">bis {FOTO_MAX} Fotos auf einmal</small>
          </div>
          <p class="small mut" id="geo-hint">
            Der Standort wird mitgeschickt und steht im PDF über den Fotos.
          </p>
          <button class="big go" id="fsave" disabled>
            Fotos speichern
          </button>
        </form>
        {groups.length > 0 && (
          <section class="card">
            <h2 style="margin-top:0">Zuletzt gespeichert</h2>
            {groups.map((g) => (
              <div class="fgrp">
                <div class="fgrp-h">
                  <div>
                    <b>{groupTitle(g)}</b>
                    <div class="small mut">
                      {dateDe(todayBerlin(g.created_at))} · {anz(g.photo_count, 'Foto', 'Fotos')} · Aufgabe im
                      Büro
                    </div>
                  </div>
                  <a class="btn sm sec" href={`/fotos/${g.id}/pdf`} target="_blank">
                    PDF
                  </a>
                </div>
                <div class="foto-grid">
                  {g.photos.slice(0, 8).map((id) => (
                    <a href={`/qm/foto/bild/${id}`} target="_blank">
                      <img src={`/qm/foto/bild/${id}`} alt="Foto" loading="lazy" />
                    </a>
                  ))}
                </div>
                <form method="post" action={`/qm/foto/gruppe/${g.id}/loeschen`} style="margin:6px 0 0">
                  <button
                    class="vw-out"
                    data-confirm="Diese Fotogruppe löschen? Die Aufgabe im Büro verschwindet mit."
                  >
                    Gruppe löschen
                  </button>
                </form>
              </div>
            ))}
          </section>
        )}
        <style>{`.fot-box{margin-top:14px;display:flex;flex-direction:column;gap:10px}.fot-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(84px,1fr));gap:8px}.fot-list:empty{display:none}.fot-t{position:relative;aspect-ratio:1;border-radius:10px;overflow:hidden;border:1px solid #eadfe3}.fot-t img{width:100%;height:100%;object-fit:cover;display:block}.fot-t button{position:absolute;top:3px;right:3px;width:26px;height:26px;border-radius:13px;border:0;background:rgba(0,0,0,.6);color:#fff;font-size:16px;line-height:1}.fot-add{display:grid;grid-template-columns:1fr 1fr;gap:8px}.fot-add label{margin:0;display:flex;flex-direction:column;align-items:center;gap:6px;padding:14px 8px;border:1.5px dashed #d7c3cb;border-radius:12px;color:#5A0E27;font-weight:600;font-size:14px;text-align:center;cursor:pointer}.fot-add svg{width:28px;height:28px}.fot-add input{display:none}.fgrp{border-top:1px solid #eee3e7;padding:12px 0}.fgrp:first-of-type{border-top:0;padding-top:0}.fgrp-h{display:flex;justify-content:space-between;gap:10px;align-items:flex-start;margin-bottom:8px}.foto-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(72px,1fr));gap:6px}.foto-grid a{display:block;color:inherit;text-decoration:none;font-size:12.5px}.foto-grid img{width:100%;aspect-ratio:1;object-fit:cover;border-radius:10px;border:1px solid #eadfe3;display:block;margin-bottom:4px}`}</style>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){var f=document.getElementById('fotof');if(!f)return;var btn=document.getElementById('fsave');
function geo(){if(!navigator.geolocation)return;navigator.geolocation.getCurrentPosition(function(p){f.geo_lat.value=p.coords.latitude.toFixed(5);f.geo_lng.value=p.coords.longitude.toFixed(5);f.geo_acc.value=Math.round(p.coords.accuracy)},function(){var h=document.getElementById('geo-hint');if(h)h.textContent='Standort nicht freigegeben – Fotos werden ohne Standort gespeichert.'},{enableHighAccuracy:true,timeout:15000,maximumAge:60000})}
geo();
var box=f.querySelector('[data-fotos]'),store=box.querySelector('.fot-store'),list=box.querySelector('.fot-list'),cnt=box.querySelector('.fot-count'),files=[],busy=0,MAX=${FOTO_MAX};
function sync(){try{var dt=new DataTransfer();files.forEach(function(x){dt.items.add(x)});store.files=dt.files}catch(e){}list.innerHTML='';files.forEach(function(x,i){var d=document.createElement('div');d.className='fot-t';var im=document.createElement('img');im.src=URL.createObjectURL(x);var b=document.createElement('button');b.type='button';b.textContent='\\u00d7';b.setAttribute('aria-label','entfernen');b.onclick=function(){files.splice(i,1);sync()};d.appendChild(im);d.appendChild(b);list.appendChild(d)});var n=files.length;btn.disabled=!n||busy>0;btn.textContent=busy>0?'Fotos werden vorbereitet \\u2026':n===1?'1 Foto speichern':n?n+' Fotos speichern':'Fotos speichern';cnt.textContent=n?n+' von h\\u00f6chstens '+MAX+' Fotos':'bis '+MAX+' Fotos auf einmal';box.querySelectorAll('.fot-add label').forEach(function(l){l.style.display=n>=MAX?'none':''})}
function shrink(x,cb){var img=new Image();img.onload=function(){var m=2000,w=img.naturalWidth,h=img.naturalHeight,r=Math.min(1,m/Math.max(w,h));var c=document.createElement('canvas');c.width=Math.round(w*r);c.height=Math.round(h*r);c.getContext('2d').drawImage(img,0,0,c.width,c.height);c.toBlob(function(b){cb(b?new File([b],(x.name||'foto').replace(/\\.[^.]*$/,'')+'.jpg',{type:'image/jpeg'}):x)},'image/jpeg',0.88)};img.onerror=function(){cb(x)};img.src=URL.createObjectURL(x)}
box.querySelectorAll('.fot-pick').forEach(function(p){p.addEventListener('change',function(){[].slice.call(p.files).forEach(function(x){if(files.length+busy>=MAX)return;busy++;shrink(x,function(g){busy--;if(files.length<MAX)files.push(g);sync()})});p.value='';geo();sync()})});
f.addEventListener('submit',function(){btn.textContent='Wird hochgeladen \\u2026'});sync();})();`,
          }}
        />
      </>,
    );
  });

  app.post('/qm/foto', async (c) => {
    const b = await c.req.parseBody({ all: true });
    const formId = str(b, 'form_id') ?? '';
    if (!/^[0-9a-f-]{36}$/.test(formId)) throw new BusinessError('Formular ungültig – bitte neu laden');
    const siteId = str(b, 'site_id');
    if (siteId && !/^[0-9a-f-]{36}$/.test(siteId)) throw new BusinessError('Objekt ungültig');
    if (siteId) assertSite(c, siteId);
    const files = ([] as unknown[])
      .concat(b.foto ?? [])
      .filter((f): f is File => f instanceof File && f.size > 0);
    if (!files.length) return back(c, '/qm/foto', { fehler: 'Bitte ein Foto aufnehmen.' });
    if (files.length > FOTO_MAX) throw new BusinessError(`Höchstens ${FOTO_MAX} Fotos auf einmal`);
    const num = (k: string) => {
      const v = Number(str(b, k));
      return str(b, k) && Number.isFinite(v) ? v : null;
    };
    const [lat, lng, acc] = [num('geo_lat'), num('geo_lng'), num('geo_acc')];
    const pos =
      lat != null && lng != null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
        ? { lat, lng, acc: acc ?? 9999 }
        : null;
    const [sg] = siteId
      ? await sql<
          {
            lat: string | null;
            lng: string | null;
            radius: number;
            site_no: string;
            name: string;
            street: string | null;
            postal_code: string | null;
            city: string | null;
          }[]
        >`select geo_lat::text as lat, geo_lng::text as lng, geo_radius_m as radius, site_no, name, street,
                 postal_code, city from app.sites where id = ${siteId}`
      : [];
    if (siteId && !sg) throw new BusinessError('Objekt nicht gefunden');
    const judged = sg
      ? judgePosition(
          {
            lat: sg.lat != null ? Number(sg.lat) : null,
            lng: sg.lng != null ? Number(sg.lng) : null,
            radius: sg.radius,
          },
          pos,
        )
      : { status: null, distance: null, accuracy: pos ? Math.round(pos.acc) : null };
    const cfg = { dir: deps.env.FILES_DIR, maxBytes: deps.env.UPLOAD_MAX_BYTES };
    const r = await savePhotoGroup(sql, cfg, {
      id: formId,
      siteId: sg ? siteId! : null,
      siteLabel: sg ? `${sg.site_no} · ${sg.name}` : null,
      address: sg ? siteAddress(sg) : null,
      place: str(b, 'place')?.trim().slice(0, 200) || null,
      note: str(b, 'note')?.trim().slice(0, 300) || null,
      files: await Promise.all(
        files.map(async (f) => ({ data: new Uint8Array(await f.arrayBuffer()), name: f.name, type: f.type })),
      ),
      by: fullName(c.get('user')),
      geo: judged.status,
      distanceM: judged.distance,
      accuracy: judged.accuracy,
      lat: pos?.lat ?? null,
      lng: pos?.lng ?? null,
      actor: c.get('actor'),
    });
    const to = `/qm/foto${siteId ? `?objekt=${siteId}` : ''}`;
    if (r.failed.length)
      return back(c, to, {
        fehler: `${r.saved ? `${anz(r.saved, 'Foto', 'Fotos')} als PDF gespeichert, Aufgabe im Büro. ` : ''}Nicht gespeichert: ${r.failed.join(', ')}.`,
      });
    return back(c, to, { ok: `${anz(r.saved, 'Foto', 'Fotos')} als PDF gespeichert, Aufgabe im Büro.` });
  });

  /** Einzelnes gestempeltes Foto (ohne eigene Verknüpfung): Büro alle, Objektleitung eigene Objekte bzw. eigene Fotos. */
  app.get(`/qm/foto/bild/:id{${UUID}}`, async (c) => {
    const [p] = await sql<{ site_id: string | null; created_by: string }[]>`
      select site_id, created_by from app.photo_stamps where file_id = ${c.req.param('id')}`;
    if (!p) return c.notFound();
    const scope = c.get('sites');
    if (scope !== null && p.created_by !== c.get('actor') && !(p.site_id && scope.includes(p.site_id)))
      return c.notFound();
    const [f] = await sql<FileRow[]>`select * from app.files where id = ${c.req.param('id')}`;
    if (!f) return c.notFound();
    const data = await readFile(
      filePath({ dir: deps.env.FILES_DIR, maxBytes: deps.env.UPLOAD_MAX_BYTES }, f),
    );
    return c.body(data, 200, { 'Content-Type': f.content_type, 'Cache-Control': 'private, max-age=86400' });
  });

  app.post(`/qm/foto/gruppe/:id{${UUID}}/loeschen`, async (c) => {
    const [g] = await sql<{ site_id: string | null; created_by: string }[]>`
      select site_id, created_by from app.photo_groups where id = ${c.req.param('id')}`;
    const ref = c.req.header('referer');
    const to = ref ? new URL(ref).pathname + new URL(ref).search : '/qm/foto';
    if (!g) return back(c, to, { fehler: 'Fotogruppe nicht gefunden.' });
    const scope = c.get('sites');
    if (scope !== null && g.created_by !== c.get('actor') && !(g.site_id && scope.includes(g.site_id)))
      return back(c, to, { fehler: 'Keine Berechtigung.' });
    await deletePhotoGroup(sql, c.req.param('id'), c.get('actor'));
    return back(c, to, { ok: 'Fotogruppe gelöscht.' });
  });

  // Fotogruppe im Büro (Aufgabe für Admin, Ahmed 18.10.): Büro-Rollen alle, Objektleitung nur eigene Gruppen
  const loadGroup = async (c: Context<AppEnv>) => {
    const [g] = await sql<
      {
        id: string;
        site_id: string | null;
        site_no: string | null;
        site_name: string | null;
        place: string | null;
        note: string | null;
        photo_count: number;
        pdf_file_id: string | null;
        created_by: string;
        created_at: Date;
        deleted_at: Date | null;
        task_status: string | null;
        photos: string[];
      }[]
    >`
      select g.id, g.site_id, s.site_no, s.name as site_name, g.place, g.note, g.photo_count, g.pdf_file_id,
             g.created_by, g.created_at, g.deleted_at,
             (select t.status::text from app.tasks t where t.id = ${photoTaskId(c.req.param('id') ?? '')})
               as task_status,
             coalesce((select array_agg(p.file_id order by p.taken_at, p.file_id) from app.photo_stamps p
                        where p.group_id = g.id), '{}') as photos
        from app.photo_groups g left join app.sites s on s.id = g.site_id where g.id = ${c.req.param('id') ?? ''}`;
    if (!g || g.deleted_at) return null;
    if (c.get('user').role === 'objektleitung' && g.created_by !== c.get('actor')) return null;
    return g;
  };

  app.get(`/fotos/:id{${UUID}}`, async (c) => {
    const g = await loadGroup(c);
    if (!g) return c.notFound();
    const done = g.task_status === 'done';
    return page(
      c,
      'Fotos',
      'kunden',
      <>
        <PageHead title={`Fotos: ${groupTitle(g)}`} crumbs={[['Aufgaben', '/aufgaben']]} />
        <div class="card">
          <p style="margin-top:0">
            {anz(g.photo_count, 'Foto', 'Fotos')} · aufgenommen am {dateDe(todayBerlin(g.created_at))}
            {g.task_status ? ` · Aufgabe ${done ? 'erledigt' : 'offen'}` : ''}
          </p>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px">
            {g.pdf_file_id && (
              <a class="btn" href={`/fotos/${g.id}/pdf`} target="_blank">
                PDF mit allen Fotos
              </a>
            )}
            {g.task_status && (
              <form method="post" action={`/aufgaben/${photoTaskId(g.id)}/erledigt`}>
                <input type="hidden" name="done" value={done ? '0' : '1'} />
                <button class="btn sec">{done ? 'Wieder öffnen' : '✓ Erledigt'}</button>
              </form>
            )}
            {(done || !g.task_status) && (
              <form method="post" action={`/fotos/${g.id}/loeschen`}>
                <button
                  class="btn sec"
                  data-confirm="Fotos und Aufgabe löschen? Die Fotos bleiben nur im Archiv (Nachweis)."
                >
                  Fotos löschen
                </button>
              </form>
            )}
          </div>
          {g.task_status === 'open' && (
            <p class="small mut">Löschen ist möglich, sobald die Aufgabe erledigt ist.</p>
          )}
          <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:8px">
            {g.photos.map((id) => (
              <a href={`/qm/foto/bild/${id}`} target="_blank">
                <img
                  src={`/qm/foto/bild/${id}`}
                  alt="Foto"
                  loading="lazy"
                  style="width:100%;aspect-ratio:1;object-fit:cover;border-radius:8px;border:1px solid var(--line)"
                />
              </a>
            ))}
          </div>
        </div>
      </>,
    );
  });

  app.get(`/fotos/:id{${UUID}}/pdf`, async (c) => {
    const g = await loadGroup(c);
    if (!g?.pdf_file_id) return c.notFound();
    const [f] = await sql<FileRow[]>`select * from app.files where id = ${g.pdf_file_id}`;
    if (!f) return c.notFound();
    const data = await readFile(
      filePath({ dir: deps.env.FILES_DIR, maxBytes: deps.env.UPLOAD_MAX_BYTES }, f),
    );
    return c.body(data, 200, {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${f.original_name.replace(/[^\w.-]/g, '_')}"`,
      'Cache-Control': 'private, no-cache',
    });
  });

  app.post(`/fotos/:id{${UUID}}/loeschen`, async (c) => {
    const g = await loadGroup(c);
    if (!g) return back(c, '/aufgaben', { fehler: 'Fotogruppe nicht gefunden.' });
    if (g.task_status === 'open')
      return back(c, `/fotos/${g.id}`, { fehler: 'Erst die Aufgabe als erledigt markieren, dann löschen.' });
    await deletePhotoGroup(sql, g.id, c.get('actor'));
    return back(c, '/aufgaben?status=done', { ok: 'Fotos gelöscht.' });
  });

  // ------------------------------------------------------------ Tickets
  app.get('/qm/tickets', async (c) => {
    const siteId = c.req.query('objekt');
    if (siteId) assertSite(c, siteId);
    const all = c.req.query('status') === 'alle';
    const tickets = await listTickets(sql, {
      siteIds: c.get('sites'),
      ...(siteId && /^[0-9a-f-]{36}$/.test(siteId) ? { siteId } : {}),
      status: all ? 'alle' : 'offen',
    });
    const qs = (o: Record<string, string>) =>
      `?${new URLSearchParams({ ...(siteId ? { objekt: siteId } : {}), ...o })}`;
    return render(
      c,
      'Tickets',
      <>
        <div class="qm-top">
          {siteId ? (
            <a href={`/qm/objekt/${siteId}`} aria-label="zurück">
              <Ic n="back" />
            </a>
          ) : (
            <span style="width:36px" />
          )}
          <h1>Tickets</h1>
          <span style="width:36px" />
        </div>
        <div class="langs">
          <a href={qs({})} class={all ? '' : 'on'}>
            offen
          </a>
          <a href={qs({ status: 'alle' })} class={all ? 'on' : ''}>
            alle
          </a>
        </div>
        {tickets.length === 0 && <div class="qm-empty">Keine {all ? '' : 'offenen '}Tickets.</div>}
        {tickets.map((t) => (
          <div class="qm-ticket">
            <div class="w">
              <span>
                {t.number} · {dateDe(t.created_at.toISOString().slice(0, 10))}
              </span>
              <span class={t.priority === 'hoch' ? 'prio-hoch' : ''}>
                {TICKET_STATUS[t.status]}
                {t.priority !== 'normal' && ` · ${TICKET_PRIO[t.priority]}`}
              </span>
            </div>
            <div class="s">{t.title}</div>
            <div class="small mut">
              {t.site_no} - {t.site_name}
              {t.room_label && ` · ${t.room_label}`}
            </div>
            {t.description && (
              <div class="small" style="margin-top:6px;white-space:pre-line">
                {t.description}
              </div>
            )}
            {t.status !== 'erledigt' && (
              <form method="post" action={`/qm/tickets/${t.id}/status`}>
                {t.status === 'offen' && (
                  <button class="big sec" name="status" value="in_arbeit">
                    in Arbeit
                  </button>
                )}
                <button class="big go" name="status" value="erledigt">
                  ✓ erledigt
                </button>
              </form>
            )}
          </div>
        ))}
        <a
          class="fab"
          href={`/qm/tickets/neu${siteId ? `?objekt=${siteId}` : ''}`}
          aria-label="Ticket erstellen"
        >
          <Ic n="plus" />
        </a>
      </>,
    );
  });

  app.get('/qm/tickets/neu', async (c) => {
    const siteId = c.req.query('objekt') ?? '';
    const roomPre = c.req.query('raum') ?? '';
    const sites = await qmSites(sql, c.get('sites'));
    const rooms = /^[0-9a-f-]{36}$/.test(siteId)
      ? await sql<{ id: string; label: string }[]>`
          select r.id, concat_ws(' · ', nullif(r.building, ''), nullif(r.building_part, ''), nullif(r.floor, ''), concat_ws(' ', r.room_no, r.name)) as label
            from app.rooms r where r.site_id = ${siteId} and r.active
           order by r.building nulls first, r.building_part nulls first, r.floor nulls first, r.sort_order, r.room_no nulls last, r.name`
      : [];
    return render(
      c,
      'Ticket erstellen',
      <>
        <div class="qm-top">
          <a href={siteId ? `/qm/objekt/${siteId}` : '/qm/tickets'} aria-label="zurück">
            <Ic n="back" />
          </a>
          <h1>Ticket erstellen</h1>
          <span style="width:36px" />
        </div>
        <form method="get" class="card">
          <label for="obj">Objekt</label>
          <select id="obj" name="objekt" onchange="this.form.submit()" required>
            <option value="">– Objekt wählen –</option>
            <SiteOptions sites={sites} selected={siteId} />
          </select>
        </form>
        {siteId && (
          <form method="post" action="/qm/tickets" class="card">
            <input type="hidden" name="id" value={randomUUID()} />
            <input type="hidden" name="site_id" value={siteId} />
            {rooms.length > 0 && (
              <>
                <label for="room">Raum (optional)</label>
                <select id="room" name="room_id">
                  <option value="">– ganzes Objekt –</option>
                  {rooms.map((r) => (
                    <option value={r.id} selected={r.id === roomPre}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </>
            )}
            <label for="title">Worum geht es? *</label>
            <input id="title" name="title" required placeholder="z. B. Papierhandtücher fehlen WC 1. OG" />
            <label for="desc">Beschreibung</label>
            <textarea id="desc" name="description" rows={4} />
            <label for="prio">Priorität</label>
            <select id="prio" name="priority">
              {Object.entries(TICKET_PRIO).map(([k, v]) => (
                <option value={k} selected={k === 'normal'}>
                  {v}
                </option>
              ))}
            </select>
            <div style="height:14px" />
            <button class="big go">Ticket speichern</button>
          </form>
        )}
      </>,
    );
  });

  app.post('/qm/tickets', async (c) => {
    const b = await c.req.parseBody({ all: true });
    const siteId = str(b, 'site_id') ?? '';
    const id = str(b, 'id') ?? '';
    if (!/^[0-9a-f-]{36}$/.test(siteId) || !/^[0-9a-f-]{36}$/.test(id))
      throw new BusinessError('Bitte Objekt wählen');
    assertSite(c, siteId);
    await createTicket(
      sql,
      id,
      {
        siteId,
        roomId: str(b, 'room_id'),
        title: str(b, 'title') ?? '',
        description: str(b, 'description'),
        priority: str(b, 'priority') ?? 'normal',
      },
      c.get('actor'),
    );
    return back(c, `/qm/tickets?objekt=${siteId}`, { ok: 'Ticket gespeichert.' });
  });

  app.post(`/qm/tickets/:id{${UUID}}/status`, async (c) => {
    const b = await c.req.parseBody({ all: true });
    const [t] = await sql<
      { site_id: string }[]
    >`select site_id from app.site_tickets where id = ${c.req.param('id')}`;
    if (!t) return c.notFound();
    assertSite(c, t.site_id);
    await setTicketStatus(sql, c.req.param('id'), str(b, 'status') ?? '', c.get('actor'));
    const ref = c.req.header('referer');
    return back(c, ref ? new URL(ref).pathname + new URL(ref).search : '/qm/tickets', {
      ok: 'Ticket aktualisiert.',
    });
  });

  // ------------------------------------------------------------ Einstellungen (am PC) – wie Fortytools
  const versionOf = (v: unknown) => (typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : null);
  const KG = '/einstellungen/kontrollgegenstaende';
  const NA = '/einstellungen/nutzungsarten';
  app.get('/einstellungen/qualitaet', (c) => c.redirect(KG, 301));

  const QmTabs: FC<{ on: 'kg' | 'na' }> = ({ on }) => (
    <nav class="tabs" style="margin-bottom:14px">
      <a href={KG} class={on === 'kg' ? 'on' : ''}>
        Kontrollgegenstände
      </a>
      <a href={NA} class={on === 'na' ? 'on' : ''}>
        Nutzungsarten
      </a>
    </nav>
  );

  const ItemForm: FC<{ it: QmItem | null; used: boolean }> = ({ it, used }) => (
    <form
      method="post"
      action={`${KG}/${it?.id ?? randomUUID()}`}
      class="card form-card"
      style="max-width:720px"
    >
      <h3>{it ? 'Kontrollgegenstand bearbeiten' : 'Kontrollgegenstand anlegen'}</h3>
      <div class="grid">
        <label for="kg-name">Name *</label>
        <input id="kg-name" name="name" required value={it?.name ?? ''} placeholder="z. B. Lichtschalter" />
        <label for="kg-kind">Bewertungsmodus *</label>
        <select id="kg-kind" name="kind" data-nosearch disabled={used}>
          {QM_KIND_CHOICE.map((k) => (
            <option value={k} selected={(it?.kind ?? 'punkte') === k}>
              {QM_KIND[k]}
            </option>
          ))}
        </select>
        {used && <input type="hidden" name="kind" value={it!.kind} />}
        <label for="kg-weight">Gewichtung *</label>
        <select id="kg-weight" name="weight" data-nosearch>
          {[1, 2, 3, 4, 5].map((w) => (
            <option value={String(w)} selected={(it?.weight ?? 2) === w}>
              {w} – {WEIGHT_LABEL[w]}
              {w === 1
                ? ' (z. B. Steckdosen, Heizkörper)'
                : w === 4
                  ? ' (z. B. Boden, Waschbecken)'
                  : w === 5
                    ? ' (z. B. WC/Urinal)'
                    : ''}
            </option>
          ))}
        </select>
        <label for="kg-area">Leistungsbereich</label>
        <input
          id="kg-area"
          name="area_group"
          list="kg-areas"
          value={it?.area_group ?? ''}
          placeholder="z. B. Obenarbeiten, Sanitär und Nassbereiche, Bodenreinigung"
        />
        <datalist id="kg-areas">
          {['Obenarbeiten', 'Sanitär und Nassbereiche', 'Bodenreinigung', 'Sonderbereiche', 'Allgemein'].map(
            (a) => (
              <option value={a} />
            ),
          )}
        </datalist>
        <label for="kg-desc">Tätigkeit / Beschreibung</label>
        <textarea id="kg-desc" name="description" rows={2} placeholder="steht im Auswertungsbericht">
          {it?.description ?? ''}
        </textarea>
        {it && (
          <>
            <label for="kg-so">Reihenfolge</label>
            <input id="kg-so" name="sort_order" value={String(it.sort_order)} inputmode="numeric" />
            <label for="kg-act">aktiv</label>
            <input id="kg-act" type="checkbox" name="active" checked={it.active} style="width:auto" />
          </>
        )}
      </div>
      {used && (
        <p class="small mut">
          Bereits in Audits bewertet – der Bewertungsmodus bleibt deshalb fest (sonst stimmen alte Ergebnisse
          nicht mehr).
        </p>
      )}
      {!it && <input type="hidden" name="active" value="on" />}
      <div class="formfoot">
        {it && (
          <a class="btn ghost" href={KG}>
            Abbrechen
          </a>
        )}
        <button class="btn">{it ? 'Speichern' : 'Kontrollgegenstand hinzufügen'}</button>
      </div>
    </form>
  );

  app.get(KG, async (c) => {
    const items = await listQmItems(sql);
    const qs = await qmSettings(sql);
    const used = new Set(
      (await sql<{ item_id: string }[]>`select distinct item_id from app.quality_check_ratings`).map(
        (r) => r.item_id,
      ),
    );
    return page(
      c,
      'Kontrollgegenstände',
      'einstellungen',
      <>
        <PageHead title="Kontrollgegenstände" crumbs={[['Einstellungen', '/einstellungen']]}>
          <a class="btn" href="#anlegen">
            Kontrollgegenstand anlegen
          </a>
        </PageHead>
        <QmTabs on="kg" />
        <p class="mut" style="max-width:860px">
          Was im Audit je Raum bewertet wird. Welche Gegenstände in einem Raum geprüft werden, legen Sie unter{' '}
          <a href={NA}>Nutzungsarten</a> fest. <b>Gewichtung</b> wie bei Neumann &amp; Neumann: Ein Raum wird
          als gewichteter Durchschnitt bewertet – ein nicht gereinigter Boden (4) zieht das Ergebnis stärker
          herunter als eine vergessene Steckdose (1); die Top 10 Verbesserungspotentiale sind danach sortiert.
          Die Gewichtung wird je Bewertung festgehalten, spätere Änderungen verändern alte Audits nicht.
          Prozent im Ergebnis: Note 1 = 100 % … 6 = 0 %; Gut 100 %, Mittel 50 %, Schlecht 0 %; Ja 100 %, Nein
          0 %; Punkte 5 = 100 % … 1 = 0 %.
        </p>
        <div class="tbl card" style="max-width:860px;padding:0">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Leistungsbereich</th>
                <th>Gewichtung</th>
                <th>Bewertungsmodus</th>
                <th class="acts"></th>
              </tr>
            </thead>
            <tbody>
              {items.map((it) => (
                <tr class={it.active ? '' : 'mut'}>
                  <td>
                    {it.name}
                    {!it.active && (
                      <span class="badge" style="margin-left:6px">
                        inaktiv
                      </span>
                    )}
                  </td>
                  <td>{it.area_group ?? <span class="mut">–</span>}</td>
                  <td>
                    <span class={`badge${it.weight >= 4 ? ' err' : it.weight === 3 ? ' warn' : ''}`}>
                      {it.weight} · {WEIGHT_LABEL[it.weight]}
                    </span>
                  </td>
                  <td>{QM_KIND[it.kind]}</td>
                  <td class="r acts">
                    <a
                      class="btn sm sec icon"
                      href={`${KG}/${it.id}`}
                      title="bearbeiten"
                      aria-label="bearbeiten"
                    >
                      <Icon name="pencil" size={15} />
                    </a>{' '}
                    {used.has(it.id) ? (
                      <button
                        class="btn sm sec icon"
                        disabled
                        title="in Audits verwendet – nur deaktivieren möglich"
                        aria-label="löschen nicht möglich"
                      >
                        <Icon name="trash" size={15} />
                      </button>
                    ) : (
                      <form
                        method="post"
                        action={`${KG}/${it.id}/loeschen`}
                        style="display:inline"
                        data-confirm={`„${it.name}“ löschen?`}
                      >
                        <button class="btn sm sec icon" title="löschen" aria-label="löschen">
                          <Icon name="trash" size={15} />
                        </button>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <form
          method="post"
          action={`${KG}/schwellwerte`}
          class="card actions"
          style="max-width:860px;align-items:flex-end"
        >
          <div>
            <label for="qs-low">Schwellwert (Mangel darunter)</label>
            <input
              id="qs-low"
              name="low"
              type="number"
              min="1"
              max="99"
              value={String(qs.threshold_low)}
              style="width:90px"
            />{' '}
            %
          </div>
          <div>
            <label for="qs-target">Zielbereich ab</label>
            <input
              id="qs-target"
              name="target"
              type="number"
              min="2"
              max="100"
              value={String(qs.threshold_target)}
              style="width:90px"
            />{' '}
            %
          </div>
          <button class="btn sec">Schwellwerte speichern</button>
          <span class="small mut" style="flex-basis:100%">
            Für Auswertungsbericht und Statistik: Ampel rot unter dem Schwellwert, gelb bis zum Zielbereich,
            grün im Zielbereich.
          </span>
        </form>
        <div id="anlegen" style="margin-top:22px">
          <ItemForm it={null} used={false} />
        </div>
      </>,
    );
  });

  app.get(`${KG}/:id{${UUID}}`, async (c) => {
    const it = (await listQmItems(sql)).find((i) => i.id === c.req.param('id'));
    if (!it) return c.notFound();
    return page(
      c,
      it.name,
      'einstellungen',
      <>
        <PageHead
          title={it.name}
          crumbs={[
            ['Einstellungen', '/einstellungen'],
            ['Kontrollgegenstände', KG],
          ]}
        />
        <ItemForm it={it} used={await qmItemUsed(sql, it.id)} />
      </>,
    );
  });

  app.post(`${KG}/:id{${UUID}}`, async (c) => {
    const b = await c.req.parseBody({ all: true });
    const so = str(b, 'sort_order');
    await saveQmItem(sql, c.req.param('id'), {
      name: str(b, 'name') ?? '',
      kind: str(b, 'kind') ?? 'punkte',
      active: b.active === 'on',
      sortOrder: so && /^\d{1,5}$/.test(so) ? Number(so) : null,
      description: str(b, 'description'),
      areaGroup: str(b, 'area_group'),
      weight: /^[1-5]$/.test(str(b, 'weight') ?? '') ? Number(str(b, 'weight')) : 2,
    });
    return back(c, KG, { ok: 'Kontrollgegenstand gespeichert.' });
  });

  app.post(`${KG}/schwellwerte`, async (c) => {
    const b = await c.req.parseBody();
    await saveQmSettings(sql, Number(b.low), Number(b.target));
    return back(c, KG, { ok: 'Schwellwerte gespeichert.' });
  });

  app.post(`${KG}/:id{${UUID}}/loeschen`, async (c) => {
    await deleteQmItem(sql, c.req.param('id'));
    return back(c, KG, { ok: 'Kontrollgegenstand gelöscht.' });
  });

  // Nutzungsarten (= Raumarten im Raumbuch) mit ihren Kontrollgegenständen
  const UsageForm: FC<{ t: UsageType | null; items: QmItem[]; sel: string[] }> = ({ t, items, sel }) => {
    const opts = items.filter((i) => i.active || sel.includes(i.id));
    const Row: FC<{ v: string }> = ({ v }) => (
      <div class="kg-row" style="display:flex;gap:8px;margin-bottom:8px">
        <select name="item" data-nosearch style="flex:1" aria-label="Kontrollgegenstand">
          {opts.map((i) => (
            <option value={i.id} selected={i.id === v}>
              {i.name}
            </option>
          ))}
        </select>
        <button type="button" class="btn sec icon" data-kg-del title="entfernen" aria-label="entfernen">
          <Icon name="trash" size={16} />
        </button>
      </div>
    );
    return (
      <form
        method="post"
        action={`${NA}/${t?.id ?? randomUUID()}`}
        class="card form-card"
        style="max-width:720px"
      >
        <h3>{t ? 'Nutzungsart bearbeiten' : 'Nutzungsart anlegen'}</h3>
        <input type="hidden" name="version" value={t ? String(t.version) : ''} />
        <div class="grid">
          <label for="na-name">Name *</label>
          <input
            id="na-name"
            name="name"
            required
            value={t?.name ?? ''}
            placeholder="z. B. Besprechungsraum"
          />
          {t && (
            <>
              <label for="na-act">aktiv</label>
              <input id="na-act" type="checkbox" name="active" checked={t.active} style="width:auto" />
            </>
          )}
        </div>
        {!t && <input type="hidden" name="active" value="on" />}
        <h4 style="margin:18px 0 8px">Kontrollgegenstände *</h4>
        <div data-kg-list>
          {(sel.length ? sel : [opts[0]?.id ?? '']).map((v) => (
            <Row v={v} />
          ))}
        </div>
        <button type="button" class="btn sec" data-kg-add>
          Kontrollgegenstand hinzufügen
        </button>
        <div class="formfoot">
          {t && (
            <a class="btn ghost" href={NA}>
              Abbrechen
            </a>
          )}
          <button class="btn">{t ? 'Speichern' : 'Nutzungsart hinzufügen'}</button>
        </div>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(f){var l=f.querySelector('[data-kg-list]');f.querySelector('[data-kg-add]').addEventListener('click',function(){var r=l.querySelector('.kg-row');var n=r.cloneNode(true);var s=n.querySelector('select');var used={};l.querySelectorAll('select').forEach(function(x){used[x.value]=1});for(var i=0;i<s.options.length;i++){if(!used[s.options[i].value]){s.selectedIndex=i;break}}l.appendChild(n);s.focus()});l.addEventListener('click',function(e){var b=e.target.closest('[data-kg-del]');if(!b)return;if(l.querySelectorAll('.kg-row').length>1)b.closest('.kg-row').remove()})})(document.currentScript.closest('form'));`,
          }}
        />
      </form>
    );
  };

  app.get(NA, async (c) => {
    const [types, items] = await Promise.all([listUsageTypes(sql), listQmItems(sql)]);
    return page(
      c,
      'Nutzungsarten',
      'einstellungen',
      <>
        <PageHead title="Nutzungsarten" crumbs={[['Einstellungen', '/einstellungen']]}>
          <a class="btn" href="#anlegen">
            Nutzungsart anlegen
          </a>
        </PageHead>
        <QmTabs on="na" />
        <p class="mut" style="max-width:860px">
          Nutzungsart = Raumart im Raumbuch der Objekte (Klassenzimmer, Sanitäranlagen, Flur …). Je
          Nutzungsart legen Sie fest, welche Kontrollgegenstände im Audit geprüft werden.
        </p>
        <div class="tbl card" style="max-width:860px;padding:0">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th class="r">
                  <span class="hide-m">Kontrollgegenstände</span>
                  <span class="only-m">Gegenst.</span>
                </th>
                <th class="r">
                  <span class="hide-m">Anzahl Räume</span>
                  <span class="only-m">Räume</span>
                </th>
                <th class="r hide-m">Objekte</th>
                <th class="acts"></th>
              </tr>
            </thead>
            <tbody>
              {types.map((t) => (
                <tr class={t.active ? '' : 'mut'}>
                  <td>
                    {t.name}
                    {!t.active && (
                      <span class="badge" style="margin-left:6px">
                        inaktiv
                      </span>
                    )}
                  </td>
                  <td class="r">{t.items || <span class="mut">alle</span>}</td>
                  <td class="r">{t.rooms}</td>
                  <td class="r hide-m">{t.sites}</td>
                  <td class="r acts">
                    <a
                      class="btn sm sec icon"
                      href={`${NA}/${t.id}`}
                      title="bearbeiten"
                      aria-label="bearbeiten"
                    >
                      <Icon name="pencil" size={15} />
                    </a>{' '}
                    {t.rooms ? (
                      <button
                        class="btn sm sec icon"
                        disabled
                        title="im Raumbuch verwendet – nur deaktivieren möglich"
                        aria-label="löschen nicht möglich"
                      >
                        <Icon name="trash" size={15} />
                      </button>
                    ) : (
                      <form
                        method="post"
                        action={`${NA}/${t.id}/loeschen`}
                        style="display:inline"
                        data-confirm={`Nutzungsart „${t.name}“ löschen?`}
                      >
                        <button class="btn sm sec icon" title="löschen" aria-label="löschen">
                          <Icon name="trash" size={15} />
                        </button>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p class="small mut">
          „alle“ = keine Auswahl getroffen, im Audit werden dann alle aktiven Gegenstände geprüft.
        </p>
        <div id="anlegen" style="margin-top:22px">
          <UsageForm t={null} items={items} sel={[]} />
        </div>
      </>,
    );
  });

  app.get(`${NA}/:id{${UUID}}`, async (c) => {
    const t = (await listUsageTypes(sql)).find((x) => x.id === c.req.param('id'));
    if (!t) return c.notFound();
    const [items, sel] = await Promise.all([listQmItems(sql), usageTypeItemIds(sql, t.id)]);
    return page(
      c,
      t.name,
      'einstellungen',
      <>
        <PageHead
          title={t.name}
          crumbs={[
            ['Einstellungen', '/einstellungen'],
            ['Nutzungsarten', NA],
          ]}
        />
        <UsageForm t={t} items={items} sel={sel} />
      </>,
    );
  });

  app.post(`${NA}/:id{${UUID}}`, async (c) => {
    const b = await c.req.parseBody({ all: true });
    const v = b.item;
    await saveUsageType(sql, c.req.param('id'), {
      name: str(b, 'name') ?? '',
      active: b.active === 'on',
      itemIds: (Array.isArray(v) ? v : v ? [v] : []).map(String),
      expectedVersion: versionOf(b.version),
    });
    return back(c, NA, { ok: 'Nutzungsart gespeichert.' });
  });

  app.post(`${NA}/:id{${UUID}}/loeschen`, async (c) => {
    await deleteUsageType(sql, c.req.param('id'));
    return back(c, NA, { ok: 'Nutzungsart gelöscht.' });
  });
}
