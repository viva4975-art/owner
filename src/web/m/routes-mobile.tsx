import { parseBody } from '../../services/instructions.js';
import { GLASS_CSS, GLASS_HEAD_JS } from '../glass-css.js';
import { Icon } from '../icons.js';
import { createTicket } from '../../services/qm.js';
import { saveStampedPhoto, uuidFrom } from '../../services/photo-stamp.js';
import { PDF_JS, PUSH_JS, PushCard, SCOPE_JS, SW_PUSH } from '../push-ui.js';
import { savePushSubscription, vapidKeys } from '../../services/push.js';
import { listPayslips } from '../../services/payslips.js';
import { payslipFile } from '../routes-payslips.js';
import { createHash, randomUUID } from 'node:crypto';
import {
  deviceByToken,
  deviceEvents,
  posFromForm,
  recordDeviceScan,
} from '../../services/device-tracking.js';
import { DeviceScanForm, type ScanSite, lastSeenText } from '../device-scan.js';
import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { Child, FC } from 'hono/jsx';
import { hourBerlin, todayBerlin } from '../../domain/invoice/calc.js';
import { addDays } from '../../domain/time/holidays.js';
import {
  type AbsenceKind,
  ABSENCE_LABEL,
  deleteAbsence,
  getAbsence,
  leaveBalance,
  leaveDaysOf,
  listAbsences,
  requestAbsence,
} from '../../services/absences.js';
import {
  changeOwnPin,
  login,
  pinMustChange,
  signSession,
  verifySession,
} from '../../services/employee-auth.js';
import {
  getRequest,
  originalPdf,
  requestsForEmployee,
  signRequest,
  signedPdf,
} from '../../services/sign-documents.js';
import { BusinessError } from '../../services/errors.js';
import {
  clock,
  clockIn,
  clockOut,
  confirmPlanned,
  hm,
  listEntries,
  netMinutes,
  plannedShifts,
  requestCorrection,
  runningEntry,
  BREAK_AFTER_MINUTES,
  setRunningBreak,
  geoCheckEnabled,
  officeProfiles,
  type GeoInput,
} from '../../services/time.js';
import { type AppEnv, type Ctx, OFFICE_COOKIE, UUID, officeSecret } from '../app.js';
import { getUser, linkedEmployee } from '../../services/users.js';
import { SIGN_JS } from '../routes-orders.js';
import { getWorkReport, signWorkReport, workReportPdf } from '../../services/orders.js';
import { latestSignature, monthToSign, signTimesheet, timesheet } from '../../services/timesheet.js';
import { type Lang, LANGS, LOCALE, isLang, t } from './i18n.js';
import { Ic } from './icons.js';
import { appVersionShort } from '../../services/app-version.js';
import {
  AboutBody,
  Avatar,
  type CompanyInfo,
  LicensesBody,
  PROFILE_CSS,
  PermissionsBody,
  PrivacyBody,
  ProfileBody,
  tourJs,
} from './profile.js';
import { APP_TAB_CSS, AppSwitch, SCROLL_JS } from '../layout.js';
export { Ic } from './icons.js';

const COOKIE = 'vd_m';
const LANG_COOKIE = 'vd_lang';

type PickToday = { siteId: string; time: string };
type SiteOpt = { id: string; name: string; site_no: string; address: string; customer: string };

interface Me {
  id: string;
  personnel_no: string;
  first_name: string;
  last_name: string;
  lang: Lang;
  sites: SiteOpt[];
  /** über die Büro-Anmeldung (Objektleitung/Büro stempeln selbst) – kein eigenes Abmelden in /m */
  office?: boolean;
  /** Art der Zeiterfassung (Zeiterfassung → Einstellungen): alle, nur bestätigen, Stoppuhr, Stoppuhr mit QR */
  timeMode: 'alle' | 'bestaetigen' | 'stoppuhr' | 'qr';
  /** Eintrittsdatum (vorher kein Stempeln) */
  entryDate: string | null;
}

export const CSS = `
@font-face{font-family:Inter;font-weight:100 900;font-display:swap;src:url(/static/inter-latin.woff2) format("woff2")}
:root{--brand:#5A0E27;--brand-d:#5c0e27;--brand-50:#faf3f5;--ink:#1b1f24;--mut:#5b6270;--line:#e2e5ea;--bg:#f4f5f7;--ok:#15803d;--ok-50:#ecfdf3;--err:#b42318;--err-50:#fef3f2;--warn:#b45309;--warn-50:#fffbeb}
*{box-sizing:border-box}
body{margin:0;font:17px/1.45 Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--ink);background:var(--bg);-webkit-text-size-adjust:100%}
header{background:#fff;border-bottom:1px solid var(--line);padding:calc(10px + env(safe-area-inset-top,0px)) 16px 10px;display:flex;align-items:center;gap:12px}
header img{height:30px;width:auto}
header .sp{flex:1}
header a,header button{color:var(--mut);font-size:15px;background:none;border:0;padding:6px;font:inherit;font-size:15px;cursor:pointer;text-decoration:none}
main{max-width:560px;margin:0 auto;padding:16px 16px calc(40px + env(safe-area-inset-bottom,0px));display:flex;flex-direction:column;gap:14px}
h1{font-size:22px;margin:4px 0 0;font-weight:650}
h2{font-size:17px;margin:0 0 10px;font-weight:650}
.card{background:#fff;border:1px solid var(--line);border-radius:12px;padding:16px}
.big{display:flex;align-items:center;justify-content:center;width:100%;min-height:64px;border-radius:12px;border:0;font:inherit;font-size:20px;font-weight:650;cursor:pointer;text-decoration:none}
.go{background:var(--brand);color:#fff}.go:active{background:var(--brand-d)}
.stop{background:#1b1f24;color:#fff}
.sec{background:#fff;color:var(--ink);border:1px solid var(--line);font-size:17px;min-height:52px}
label{display:block;font-size:15px;color:var(--mut);margin:10px 0 6px;font-weight:550}
input,select,textarea{width:100%;font:inherit;font-size:18px;padding:12px;border:1px solid #cfd4db;border-radius:10px;background:#fff;color:var(--ink)}
[hidden]{display:none!important}
input[type=checkbox],input[type=radio]{width:22px;height:22px;flex:none;padding:0;accent-color:var(--brand)}
body:has(details.msheet[open]) .tabbar,body:has(details.qm-sheet[open]) .tabbar,body:has(details.qm-sheet[open]) .apptabs{display:none}
input:focus,select:focus,textarea:focus{outline:3px solid #f3d6df;border-color:var(--brand)}
.chk{display:flex;gap:12px;align-items:flex-start;margin:12px 0}
.chk input{width:26px;height:26px;flex:none;accent-color:var(--brand);margin-top:2px}
.chk label{margin:0;color:var(--ink);font-size:17px}
.run{background:var(--ok-50);border-color:#bbf7d0}
.run .t{font-size:34px;font-weight:700;font-variant-numeric:tabular-nums;color:var(--ok)}
.flash{border-radius:12px;padding:14px 16px;font-weight:550}
.flash.ok{background:var(--ok-50);color:#14532d;border:1px solid #bbf7d0}
.flash.err{background:var(--err-50);color:#7a271a;border:1px solid #fecdca}
.hint{font-size:15px;color:var(--mut);margin:8px 0 0}
.warn{background:var(--warn-50);border-color:#fde68a}
.row{display:flex;justify-content:space-between;gap:12px;padding:10px 0;border-bottom:1px solid var(--line)}
.row:last-child{border-bottom:0}
.row .r{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
.mut{color:var(--mut)}.small{font-size:14px}
.note{font-size:14px;background:#fff8e6;border-left:3px solid #d39b24;padding:6px 10px;margin-top:6px;white-space:pre-line;border-radius:4px}
.pill{display:inline-block;font-size:13px;font-weight:600;border-radius:999px;padding:1px 9px;background:#eef0f3;color:var(--mut)}
.pill.ok{background:var(--ok-50);color:var(--ok)}.pill.warn{background:var(--warn-50);color:var(--warn)}.pill.err{background:var(--err-50);color:var(--err)}
.links{display:grid;gap:10px}
.two{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px}.two input,.two select{width:100%;min-width:0;box-sizing:border-box}
.langs{display:flex;flex-wrap:wrap;gap:8px}
.langs a{padding:8px 12px;border:1px solid var(--line);border-radius:999px;background:#fff;color:var(--ink);text-decoration:none;font-size:15px}
.langs a.on{border-color:var(--brand);color:var(--brand);font-weight:650}
button[disabled]{opacity:.6}
.msheet>summary{list-style:none}.msheet>summary::-webkit-details-marker{display:none}
.msheet[open]{position:fixed;inset:0;z-index:60}
.msheet[open]::before{content:"";position:fixed;inset:0;background:rgba(60,20,35,.28)}
.msheet .panel{position:fixed;left:0;right:0;bottom:0;max-height:88vh;overflow:auto;background:#fff;border-radius:24px 24px 0 0;padding:12px 20px calc(24px + env(safe-area-inset-bottom,0px));box-shadow:0 -10px 30px rgba(60,20,35,.15)}
.msheet .grip{width:48px;height:5px;border-radius:9px;background:#d9cdd2;margin:0 auto 14px}
.msheet[open]>summary.fab{display:none}
.msheet .sh-t{font-size:44px;font-weight:700;text-align:center;font-variant-numeric:tabular-nums;color:#2a1420;line-height:1.1;margin-top:4px}
.msheet .sh-s{text-align:center;color:var(--mut);font-size:15px;margin:4px 0 6px}
.msheet .big svg{width:22px;height:22px;margin-right:8px}
.fab.clk{border:0;cursor:pointer}
.fab.clk.on{width:auto;min-width:64px;padding:0 20px 0 16px;border-radius:32px;gap:8px;font-weight:700;font-size:17px;font-variant-numeric:tabular-nums}
.fab.clk.on svg{width:24px;height:24px}
.brk{margin-top:12px;padding:12px;border-radius:12px;background:rgba(255,255,255,.65);border:1px solid #e3d9dc;text-align:left}
.brk details{margin-top:8px}.brk summary{cursor:pointer;color:#5A0E27;font-weight:600}
button.link{background:none;border:0;color:#5A0E27;font:inherit;font-weight:600;padding:8px 0;cursor:pointer}
#scanner{position:fixed;inset:0;background:#000;z-index:10;display:flex;flex-direction:column}
#scanner[hidden]{display:none}
#scanner video{flex:1;width:100%;object-fit:cover}
#scanner button{margin:16px;margin-bottom:calc(16px + env(safe-area-inset-bottom,0px))}
canvas.sig{width:100%;height:200px;border:2px dashed #cfd4db;border-radius:12px;background:#fff;touch-action:none;display:block}
/* ---- Runde 11: Look wie Fortytools-App, in Viva-Bordeaux ---- */
:root{--ink:#2a1420;--mut:#6f5c64;--line:#e7e2e4;--bg:#f4f4f5}
body{background:#f4f4f5;background-image:linear-gradient(180deg,#f3e2e9 0,#f6ecf0 140px,rgba(244,244,245,0) 320px);background-repeat:no-repeat;min-height:100vh}
header{background:transparent;border:0}
header a,header button{color:var(--mut)}
main{padding-bottom:calc(110px + env(safe-area-inset-bottom,0px))}
.card{background:#fff;border:1px solid #ebe7e9;border-radius:16px;box-shadow:0 1px 2px rgba(24,24,27,.04)}
.big{border-radius:16px}
.sec{background:#fff;border:1px solid #e2dde0}
.stop{background:#5c0e27;color:#fff}.stop:active{background:#470a1e}
.go{background:linear-gradient(135deg,#6E1431,#5A0E27)}
.run{background:rgba(255,255,255,.9)}.run .t{color:#5A0E27}
.hello{font-size:34px;line-height:1.1;font-weight:400;margin:8px 0 4px;color:#2a1420}.hello b{display:block;font-weight:800}
.quick{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:6px 0 2px}
.quick a,.quick button{display:flex;flex-direction:column;align-items:center;gap:6px;text-decoration:none;color:var(--mut);font:inherit;font-size:12.5px;background:none;border:0;padding:0;cursor:pointer;text-align:center}
.quick .qi{width:100%;height:54px;border-radius:999px;background:#fff;display:flex;align-items:center;justify-content:center;box-shadow:0 1px 2px rgba(80,20,40,.06),0 6px 16px rgba(80,20,40,.06);color:#5A0E27}
.quick .qi svg{width:24px;height:24px}
.today{display:flex;align-items:center;gap:10px;margin-top:6px}
.today h2{margin:0;font-size:19px;flex:1}
.stats{display:flex;align-items:center;gap:0;font-size:15px;font-weight:650;color:#2a1420}
.stats span{display:flex;align-items:center;gap:5px;padding:0 10px;white-space:nowrap;border-left:1px solid #e3d3d9}.stats span:first-child{border-left:0}
.stats svg{width:18px;height:18px;color:#5A0E27}
.prog{height:8px;border-radius:999px;background:#ecdde3;overflow:hidden}.prog i{display:block;height:100%;background:linear-gradient(90deg,#b34a6a,#5A0E27);border-radius:999px}
.shift{display:block;text-decoration:none;color:inherit;background:rgba(255,255,255,.82);border-radius:20px;padding:16px 18px;box-shadow:0 1px 2px rgba(80,20,40,.05),0 8px 24px rgba(80,20,40,.06)}
.shift .w{font-size:15px;color:var(--mut);display:flex;justify-content:space-between}
.shift .s{font-size:19px;font-weight:650;margin-top:4px}
.shift.done .w b{color:#15803d}
.shift.open{border:2px solid #f0c8d4}
.shift .confirm{margin-top:10px;padding-top:10px;border-top:1px solid #f0e4e8}
.shift .confirm .chk label{font-size:15px}
.adjust{margin-top:8px}.adjust form{margin-top:8px}
.cfm>summary{list-style:none;text-align:center}.cfm>summary::-webkit-details-marker,.adjust>summary::-webkit-details-marker{display:none}.cfm[open]>summary{display:none}
.adjust>summary{list-style:none;text-align:center;cursor:pointer}.adjust[open]>summary{display:none}
.cfm-q{background:#fbf6f8;border:1px solid #eadfe3;border-radius:12px;padding:12px}.cfm-q>b{display:block;font-size:17px;color:#5A0E27}.cfm-q>p{margin:6px 0 10px;font-size:15px;line-height:1.4}
button.link{background:none;border:0;font:inherit;cursor:pointer;text-decoration:underline}
.fab{position:fixed;right:20px;bottom:calc(92px + env(safe-area-inset-bottom,0px));width:64px;height:64px;border-radius:50%;background:linear-gradient(135deg,#9b2a45,#5A0E27);color:#fff;display:flex;align-items:center;justify-content:center;box-shadow:0 10px 24px rgba(90,14,39,.35);z-index:20;text-decoration:none}
.fab svg{width:30px;height:30px}
.tabbar{position:fixed;left:0;right:0;bottom:0;background:rgba(255,255,255,.96);border-top:1px solid #eadfe3;display:grid;grid-template-columns:repeat(5,1fr);padding:8px 4px calc(8px + env(safe-area-inset-bottom,0px));z-index:15;-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px)}
.tabbar a{display:flex;flex-direction:column;align-items:center;gap:3px;color:#5b4650;text-decoration:none;font-size:12.5px;font-weight:550}
.tabbar a i{display:flex;align-items:center;justify-content:center;width:48px;height:30px;border-radius:999px}
.tabbar a svg{width:22px;height:22px}
.tabbar a.on{color:#5A0E27}.tabbar a.on i{background:#f3dfe6}
.cal{background:rgba(255,255,255,.82);border-radius:20px;padding:14px 12px 10px;box-shadow:0 1px 2px rgba(80,20,40,.05),0 8px 24px rgba(80,20,40,.06)}
.cal-h{display:flex;align-items:center;justify-content:space-between;padding:0 6px 8px}
.cal-h b{font-size:19px}.cal-h .stats{font-size:14px}.cal-h .stats span{padding:0 7px}.cal-h .stats svg{width:16px;height:16px}
.cal-g{display:grid;grid-template-columns:repeat(7,1fr);text-align:center;row-gap:4px}
.cal-g .wd{font-size:12px;color:#a08f96;padding-bottom:6px}
.cal-g a{display:flex;flex-direction:column;align-items:center;gap:3px;padding:6px 0;border-radius:12px;color:#2a1420;text-decoration:none;font-size:17px}
.cal-g a .dt{width:6px;height:6px;border-radius:50%;background:transparent}
.cal-g a.has .dt{background:#c9b3bb}.cal-g a.done .dt{background:#15803d}.cal-g a.abs .dt{background:#d39b1c}
.cal-g a.today{color:#5A0E27;font-weight:750}
.cal-g a.sel{background:#5A0E27;color:#fff}.cal-g a.sel .dt{background:#fff}
.cal-g a.hol{color:#2b6cb0}
.langbtn{display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:0 12px;border:1px solid #e3cdd5;border-radius:22px;color:#5A0E27!important;font-weight:700;text-decoration:none;background:#fff}
.st-l{display:block;font-size:11px;color:#8a7a80;font-weight:500;margin-top:1px}
/* ---- Runde 42: kompakter wie Fortytools ---- */
main{gap:12px;padding-top:6px}
header{padding-top:calc(14px + env(safe-area-inset-top,0px));padding-bottom:6px}
header img{height:26px}
.hello{font-size:30px;line-height:1.15;margin:6px 0 2px;font-weight:400;color:#2a1420}
.hello b{display:inline;font-weight:700}
.quick{grid-template-columns:repeat(3,1fr);gap:12px;margin:2px 0 4px}
.quick .qi{height:50px;box-shadow:0 1px 2px rgba(80,20,40,.05),0 4px 12px rgba(80,20,40,.05)}
.quick .qi svg{width:22px;height:22px}
.quick a,.quick button{font-size:13px;color:#5b4650}
.today{margin-top:4px}.today h2{font-size:18px;font-weight:700}
.stats{font-size:14px}.stats svg{width:17px;height:17px}.st-l{display:none}
.prog{height:6px}
.shift{background:#fff;border-radius:16px;padding:14px 16px;box-shadow:0 1px 2px rgba(80,20,40,.04),0 4px 14px rgba(80,20,40,.05)}
.shift .w{font-size:14px;align-items:center}.shift .w .ic{display:flex;color:#b9a7ae}.shift .w .ic svg{width:22px;height:22px}
.shift.done .w .ic{color:#5A0E27}
.shift .s{font-size:17px;font-weight:650;line-height:1.3;margin-top:2px}
.shift .a{font-size:14px;color:var(--mut);margin-top:6px}
.shift .rec{font-size:14px;font-weight:600;color:#5A0E27;margin-top:8px}
.shift.open{border:1.5px solid #ecc3d0}
.card{border-radius:14px;padding:14px}
h2{font-size:16px}
.big{min-height:56px;font-size:18px;border-radius:14px}
.tabbar{padding-top:6px}.tabbar a{font-size:12px}
.fab{width:60px;height:60px;bottom:calc(84px + env(safe-area-inset-bottom,0px))}
.shift .big{min-height:46px;font-size:16px;border-radius:12px}
.shift .confirm{margin-top:8px;padding-top:8px}.shift .confirm .chk{margin:6px 0 10px}.shift .confirm .chk label{font-size:14px;line-height:1.35}
.shift .confirm .chk input{width:22px;height:22px}
.shift details summary{font-size:14px}.shift .cfm summary.big,.shift .adjust summary.big{font-size:17px}
.pk [hidden]{display:none!important}
.pk[data-step=list] .pk-det,.pk[data-step=go] .pk-list{display:none}
.pk-h{font-size:20px;font-weight:700;text-align:center;margin:0 0 12px;color:#2a1420}
.pk-q{position:sticky;top:-12px;z-index:2;display:flex;align-items:center;gap:8px;background:#f3f1f2;border-radius:12px;padding:0 12px;height:46px;color:var(--mut);box-shadow:0 -12px 0 #fff,0 6px 10px -6px rgba(0,0,0,.06)}
.pk-q svg{width:18px;height:18px;flex:none}
.pk-q input{border:0;background:none;flex:1;font:inherit;font-size:16px;outline:none;min-width:0;padding:0;height:44px;-webkit-appearance:none}
.pk h3{font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:var(--mut);font-weight:600;margin:16px 2px 2px}
.pk-it{display:flex;align-items:center;gap:12px;width:100%;min-height:0;text-align:left;background:#fff;border:0;border-bottom:1px solid var(--line);border-radius:0;padding:11px 2px;font:inherit;color:inherit;cursor:pointer}
.pk-it:active{background:var(--brand-50)}
.pk-ic{width:38px;height:38px;border-radius:50%;background:var(--brand-50);color:var(--brand);display:flex;align-items:center;justify-content:center;flex:none}
.pk-ic svg{width:18px;height:18px}
.pk-tx{flex:1;min-width:0;display:flex;flex-direction:column}
.pk-tx b{font-size:16px;font-weight:600;line-height:1.3}
.pk-tx em{font-style:normal;font-weight:600;color:var(--brand);font-size:13px;margin-left:8px;white-space:nowrap}
.pk-tx small{font-size:13px;color:var(--mut);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pk-go{display:flex;color:#b9aab0}.pk-go svg{width:18px;height:18px}
.pk-hint,.pk-empty{color:var(--mut);font-size:14px;text-align:center;margin:18px 0 6px}
.pk-back{display:inline-flex;align-items:center;gap:4px;background:none;border:0;color:var(--brand);font:inherit;font-size:15px;font-weight:600;padding:4px 0;margin-bottom:10px;cursor:pointer}
.pk-back svg{width:18px;height:18px}
.pk-no{color:var(--mut);font-size:14px;font-weight:600;min-height:1em}
.pk-name{font-size:24px;font-weight:700;line-height:1.25;margin:2px 0 12px;color:#2a1420}
.pk-row{display:flex;align-items:flex-start;gap:10px;color:#3a2e33;font-size:15px;padding:9px 0;border-top:1px solid var(--line)}
.pk-row svg{width:18px;height:18px;color:var(--brand);flex:none;margin-top:2px}
.pk-det .big{margin-top:18px}
/* Rundgang 13.12.: Platz unter dem Stoppuhr-Knopf, Knopf beim Scrollen kurz ausblenden */
body.mshell main{padding-bottom:calc(150px + env(safe-area-inset-bottom,0px))}
.fab{transition:opacity .2s,transform .2s}body.fab-away .fab{opacity:0;transform:scale(.8);pointer-events:none}
.bulk-ok{margin:0 0 4px}
.pchips{display:flex;gap:8px;flex-wrap:wrap}.pchips label{margin:0;flex:1;min-width:60px}
.pchips input{position:absolute;opacity:0;width:1px;height:1px}
.pchips span{display:block;text-align:center;padding:10px 6px;border:1px solid #cfd4db;border-radius:10px;font-size:16px;color:var(--ink);background:#fff}
.pchips input:checked+span{background:var(--brand);border-color:var(--brand);color:#fff}
.cfm-q:has(details.adjust[open])>form{display:none}
.kchips{display:flex;gap:8px;flex-wrap:wrap}.kchips label{margin:0}
.kchips input{position:absolute;opacity:0;width:1px;height:1px}
.kchips span{display:inline-block;padding:9px 14px;border:1px solid #cfd4db;border-radius:999px;font-size:16px;color:var(--ink);background:#fff}
.kchips input:checked+span{background:var(--brand);border-color:var(--brand);color:#fff}
.lv-cost{margin:10px 0 0;font-size:15px;color:var(--ink)}.lv-cost.bad{color:var(--err)}
.legend{display:flex;flex-wrap:wrap;gap:10px 16px;font-size:13px;color:var(--mut);margin-top:10px}
.legend i{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px;vertical-align:middle}
.tl{display:flex;justify-content:space-between;gap:10px;padding:10px 0;border-top:1px solid var(--line)}.tl:first-child{border-top:0}
.tl .r{text-align:right;white-space:nowrap}
.mnav{display:flex;align-items:center;justify-content:space-between;gap:8px}
.mnav a{display:inline-flex;align-items:center;justify-content:center;width:44px;height:44px;border-radius:12px;border:1px solid var(--line);background:#fff;color:var(--ink);text-decoration:none;font-size:20px}
.newb{display:inline-block;background:var(--brand);color:#fff;border-radius:999px;font-size:12px;font-weight:600;padding:2px 8px;margin-left:6px;vertical-align:middle}
`;

// Objekt wählen (Stoppuhr): Liste → Einsatzdetails → starten
const PICK_JS = `(function(){
  var pk=document.currentScript.parentNode;
  var hid=pk.querySelector('input[name=site_id]'),det=pk.querySelector('.pk-det'),q=pk.querySelector('#site-q');
  var all=pk.querySelector('.pk-all'),fix=pk.querySelector('.pk-fix'),hint=pk.querySelector('.pk-hint'),empty=pk.querySelector('.pk-empty');
  var set=function(sel,v){var r=det.querySelector(sel);r.hidden=!v;r.querySelector('.v').textContent=v||'';};
  var filter=function(){
    if(!all||!q)return;
    var v=q.value.trim().toLowerCase(),words=v.split(/\\s+/).filter(Boolean),on=!!all.dataset.few||v.length>=2,n=0;
    all.hidden=!on; if(fix)fix.hidden=v.length>0; if(hint)hint.hidden=on;
    all.querySelectorAll('.pk-it').forEach(function(b){var hit=words.every(function(w){return b.dataset.q.indexOf(w)>=0});b.hidden=!hit;if(hit)n++;});
    if(empty)empty.hidden=n>0;
  };
  pk.addEventListener('click',function(e){
    var it=e.target.closest('.pk-it');
    if(it){
      hid.value=it.dataset.site; det.querySelector('.pk-no').textContent=it.dataset.no; det.querySelector('.pk-name').textContent=it.dataset.name;
      set('.pk-time',it.dataset.time); set('.pk-addr',it.dataset.addr); set('.pk-cust',it.dataset.cust);
      pk.dataset.step='go'; var pn=pk.closest('.panel'); if(pn)pn.scrollTop=0; return;
    }
    if(e.target.closest('.pk-back')){pk.dataset.step='list'; if(q){q.value=''; filter();}}
  });
  if(q){q.addEventListener('input',filter); filter();}
  // ohne gewähltes Objekt nicht absenden
  pk.closest('form').addEventListener('submit',function(e){if(!hid.value){e.preventDefault();e.stopImmediatePropagation();pk.dataset.step='list';}},true);
})();`;

// Formulare robust absenden: bei Funkloch Meldung statt Fehlerseite; gleiche ID → nichts doppelt.
const JS = `
(function(){
  document.addEventListener('submit',function(e){
    var f=e.target;
    // Rückfrage vor „Arbeit beenden“ (Fehltipp kostet sonst einen Nachtrag); früher als geplant → mit Planende
    if(f.dataset.ask&&!f.dataset.asked){
      var n=new Date(),hm=('0'+n.getHours()).slice(-2)+':'+('0'+n.getMinutes()).slice(-2),end=f.dataset.end||'';
      var q=(end&&hm<end?f.dataset.askEarly:f.dataset.ask).replace('{time}',hm).replace('{end}',end);
      if(!confirm(q)){e.preventDefault();return;}
      f.dataset.asked='1';
    }
    // Standort nur im Moment des Stempelns (Einstellung); ohne Erlaubnis/Signal wird trotzdem gestempelt
    if(f.hasAttribute('data-geo')&&!f.dataset.geodone&&navigator.geolocation){
      e.preventDefault(); f.dataset.geodone='1';
      var put=function(n,v){var i=document.createElement('input');i.type='hidden';i.name=n;i.value=v;f.appendChild(i);};
      var go=function(){if(f.requestSubmit)f.requestSubmit();else f.submit();};
      navigator.geolocation.getCurrentPosition(function(p){put('geo_lat',p.coords.latitude);put('geo_lng',p.coords.longitude);put('geo_acc',p.coords.accuracy);go();},
        function(){put('geo_err','1');go();},{enableHighAccuracy:true,timeout:8000,maximumAge:60000});
      return;
    }
    if(!f.hasAttribute('data-net'))return; e.preventDefault();
    var b=f.querySelector('button[type=submit],button:not([type])'); if(b){if(b.disabled)return; b.disabled=true;}
    var ctrl=new AbortController(); var tm=setTimeout(function(){ctrl.abort()},20000);
    fetch(f.action,{method:'POST',body:new URLSearchParams(new FormData(f)),credentials:'same-origin',signal:ctrl.signal,headers:{'Content-Type':'application/x-www-form-urlencoded'}})
      .then(function(r){clearTimeout(tm); location.href=r.url;})
      .catch(function(){clearTimeout(tm); if(b)b.disabled=false; var m=document.getElementById('net'); if(m){m.hidden=false; m.scrollIntoView({block:'center'});}});
  });
  var els=[].slice.call(document.querySelectorAll('[data-since]')),el=els[0];
  if(el){var s=Number(el.getAttribute('data-since'));var tick=function(){var sec=Math.max(0,Math.floor((Date.now()-s)/1000)),m=Math.floor(sec/60);els.forEach(function(x){x.textContent=Math.floor(m/60)+':'+String(m%60).padStart(2,'0')+':'+String(sec%60).padStart(2,'0')})};tick();setInterval(tick,1000);
    var br=document.getElementById('break'); if(br&&!br.dataset.touched){var m=(Date.now()-s)/60000; br.value=m>540?45:m>360?30:0; br.addEventListener('input',function(){br.dataset.touched='1'});}}
  // Stoppuhr-Knopf beim Scrollen kurz ausblenden (verdeckte sonst Knöpfe darunter – Rundgang 13.12.)
  var ft=null;window.addEventListener('scroll',function(){document.body.classList.add('fab-away');clearTimeout(ft);ft=setTimeout(function(){document.body.classList.remove('fab-away')},700)},{passive:true});
  // Installierbare App (Service Worker nur für Offline-Hinweis und Schrift/Logo – keine persönlichen Daten im Cache)
  if('serviceWorker' in navigator){navigator.serviceWorker.register('/m/sw.js',{scope:'/m'}).catch(function(){});}
  var standalone=window.matchMedia('(display-mode: standalone)').matches||navigator.standalone||window.Capacitor;
  var inst=document.getElementById('install'),instOff='';try{instOff=localStorage.getItem('vd_install_hide')||'';}catch(e){}
  // Hinweis „Als App auf den Startbildschirm“ nur bis „Später“ – danach im Profil → App-Berechtigungen (Rundgang 13.12.)
  if(inst){var il=inst.querySelector('.inst-later');if(il)il.onclick=function(){try{localStorage.setItem('vd_install_hide','1');}catch(e){}inst.hidden=true;};}
  if(inst&&!standalone&&!instOff){
    var ios=/iphone|ipad|ipod/i.test(navigator.userAgent);
    if(ios){inst.hidden=false; inst.querySelector('.ios').hidden=false;}
    window.addEventListener('beforeinstallprompt',function(ev){ev.preventDefault(); inst.hidden=false; var b=inst.querySelector('button'); b.hidden=false; b.onclick=function(){ev.prompt(); inst.hidden=true;};});
  }
  // QR-Code am Objekt scannen: in der App nativ (Capacitor), im Browser per BarcodeDetector, sonst Kamera-App
  // Formular nach dem Scannen sofort absenden (Stoppuhr mit QR-Code)
  document.querySelectorAll('.msheet').forEach(function(d){d.addEventListener('click',function(e){if(d.open&&!e.target.closest('.panel')&&!e.target.closest('summary'))d.open=false})});
  var auto=document.querySelector('form[data-autostart]'); if(auto&&auto.requestSubmit)setTimeout(function(){auto.requestSubmit()},150);
  var scans=[].slice.call(document.querySelectorAll('#scan,[data-scan]'));
  if(scans.length){
    var cap=window.Capacitor&&window.Capacitor.Plugins&&window.Capacitor.Plugins.BarcodeScanner;
    var web='BarcodeDetector' in window&&navigator.mediaDevices&&navigator.mediaDevices.getUserMedia;
    var qs='';
    var go=function(v){try{var u=new URL(v,location.href); if(u.origin===location.origin&&/^\\/m\\/o\\/[0-9a-f]{32}$/.test(u.pathname)){location.href=u.pathname+qs;}else if(u.origin===location.origin&&/^\\/g\\/[0-9a-f]{32}$/.test(u.pathname)){location.href='/m'+u.pathname;}}catch(e){}};
    scans.forEach(function(scan){
    var md=scan.getAttribute('data-mode');
    if(scan.id==='scan'&&(cap||web)&&(md==='alle'||md==='qr')){scan.hidden=false;}
    scan.addEventListener('click',function(){
      qs=scan.getAttribute('data-scan')==='start'?'?start=1':'';
      if(!cap&&!web){alert('Kamera-Scan wird auf diesem Gerät nicht unterstützt – bitte die Kamera-App nutzen.');return;}
      if(cap){cap.scan({formats:['QR_CODE']}).then(function(r){if(r&&r.barcodes&&r.barcodes[0])go(r.barcodes[0].rawValue);}).catch(function(){});return;}
      var ov=document.getElementById('scanner'),v=ov.querySelector('video'),stop=false,st=null;
      var end=function(){stop=true; if(st)st.getTracks().forEach(function(t){t.stop()}); ov.hidden=true;};
      ov.querySelector('button').onclick=end; ov.hidden=false;
      navigator.mediaDevices.getUserMedia({video:{facingMode:'environment'}}).then(function(s){st=s; v.srcObject=s; return v.play();}).then(function(){
        var det=new window.BarcodeDetector({formats:['qr_code']});
        (function loop(){if(stop)return; det.detect(v).then(function(c){if(c[0]){end(); go(c[0].rawValue);} else setTimeout(loop,250);}).catch(function(){setTimeout(loop,400);});})();
      }).catch(end);
    });
    });
  }
})();`;

/** Service Worker: Offline-Hinweis und Schrift/Logo aus dem Cache. Seiten mit persönlichen Daten werden NIE gecacht. */
const SW_JS =
  `
var C='vd-m-v1';
self.addEventListener('install',function(e){e.waitUntil(caches.open(C).then(function(c){return c.addAll(['/m/offline','/static/logo.png','/static/inter-latin.woff2','/static/favicon.png']);}).then(function(){return self.skipWaiting();}));});
self.addEventListener('activate',function(e){e.waitUntil(caches.keys().then(function(ks){return Promise.all(ks.filter(function(k){return k!==C;}).map(function(k){return caches.delete(k);}));}).then(function(){return self.clients.claim();}));});
self.addEventListener('fetch',function(e){
  var r=e.request; if(r.method!=='GET')return;
  var u=new URL(r.url); if(u.origin!==location.origin)return;
  if(u.pathname.indexOf('/static/')===0){e.respondWith(caches.match(r).then(function(m){return m||fetch(r);}));return;}
  if(r.mode==='navigate'&&(u.pathname==='/m'||u.pathname.indexOf('/m/')===0)){e.respondWith(fetch(r).catch(function(){return caches.match('/m/offline');}));}
});` + SW_PUSH;

const MLayout: FC<{
  lang: Lang;
  path?: string;
  me?: Me | null;
  flash: { ok?: string | undefined; err?: string | undefined };
  /** Vollbild ohne Leiste (z. B. Stundenliste unterschreiben) */
  full?: boolean;
  children?: Child;
}> = ({ lang, path = '/m', me, flash, full, children }) => (
  <html lang={lang}>
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
      <meta name="theme-color" content="#f8edf1" />
      <title>{`${t(lang, 'app')} · Viva-Deluxe`}</title>
      <link rel="icon" type="image/png" href="/static/favicon.png" />
      <link rel="manifest" href="/m/manifest.webmanifest" />
      <link rel="apple-touch-icon" href="/static/apple-touch-icon.png?v=2" />
      <meta name="apple-mobile-web-app-capable" content="yes" />
      <meta name="mobile-web-app-capable" content="yes" />
      <meta name="apple-mobile-web-app-title" content="Viva-Deluxe" />
      <script dangerouslySetInnerHTML={{ __html: GLASS_HEAD_JS }} />
      <style dangerouslySetInnerHTML={{ __html: CSS + APP_TAB_CSS + PROFILE_CSS + GLASS_CSS }} />
    </head>
    {/* Leiste unten immer sichtbar: Seite als Spalte, nur der Inhalt scrollt (Ahmed 15.10.: „Leiste erst beim Scrollen“) */}
    <body class={me && !full ? 'shellbar mshell' : undefined}>
      <header>
        <a href="/m" aria-label="Start">
          <img src="/static/logo-transparent.png" alt="Viva-Deluxe" width="149" height="30" />
        </a>
        <span class="sp" />
        {/* Sprache gut sichtbar: Globus + Kürzel, große Fläche (Bedientest 10.10.) */}
        <a href={`/m/sprache`} class="langbtn" aria-label={t(lang, 'lang_btn')}>
          <svg
            viewBox="0 0 24 24"
            width="18"
            height="18"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="10" />
            <path d="M2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20" />
          </svg>
          {lang.toUpperCase()}
        </a>
        {me?.office && <AppSwitch active="zeit" />}
        {/* Profil statt „Abmelden“ (Ahmed 15.10., wie Fortytools): Abmelden, App-Tour, Berechtigungen im Profil */}
        {me && (
          <Avatar
            name={`${me.first_name} ${me.last_name}`}
            href={me.office ? '/qm/profil' : '/m/profil'}
            label={t(lang, 'pf_profile')}
          />
        )}
      </header>
      <main>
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
        <div class="flash err" id="net" role="alert" hidden>
          {t(lang, 'offline')}
        </div>
        {children}
      </main>
      {me && !full && (
        <nav class="tabbar">
          {(
            [
              ['/m', 'home', 'nav_home'],
              ['/m/kalender', 'cal', 'nav_calendar'],
              ['/m/stundenzettel', 'times', 'nav_times'],
              ['/m/abwesenheit', 'sun', 'nav_absence'],
              ['/m/dokumente', 'doc', 'q_docs'],
            ] as const
          ).map(([href, ic, key]) => (
            <a href={href} class={(href === '/m' ? path === '/m' : path.startsWith(href)) ? 'on' : ''}>
              <i>
                <Ic n={ic} />
              </i>
              {t(lang, key)}
            </a>
          ))}
        </nav>
      )}
      <script dangerouslySetInnerHTML={{ __html: JS }} />
      <script src="/m/push.js" defer />
      <script dangerouslySetInnerHTML={{ __html: SCROLL_JS }} />
    </body>
  </html>
);

/** Standort aus dem Stempel-Formular: nicht abgefragt → undefined, verweigert/kein Signal → null. */
const geoOf = (b: Record<string, unknown>): GeoInput => {
  if (b.geo_err === '1') return null;
  const lat = Number(b.geo_lat);
  const lng = Number(b.geo_lng);
  const acc = Number(b.geo_acc);
  if (typeof b.geo_lat !== 'string' || !Number.isFinite(lat) || !Number.isFinite(lng)) return undefined;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng, acc: Number.isFinite(acc) && acc >= 0 ? acc : 9999 };
};

/** Touch-Gerät (Handy/Tablet) im Cookie merken – Qualitätskontrolle nur dort (app.tsx isTouchDevice). */
const TOUCH_JS =
  "try{if(window.matchMedia&&matchMedia('(pointer: coarse)').matches&&document.cookie.indexOf('vd_touch=1')<0)document.cookie='vd_touch=1; path=/; max-age=31536000; SameSite=Lax'}catch(e){}\n";

export function registerMobileRoutes({ app, deps, back }: Ctx) {
  const { sql, env } = deps;
  const secret =
    env.SESSION_SECRET ?? createHash('sha256').update(`dev-session:${env.APP_BASIC_AUTH}`).digest('hex');
  const secure = env.APP_ENV !== 'dev';

  // Angemeldet mit dem Geburtsdatum → erst eigene PIN festlegen, vorher keine andere Seite (Ahmed 17.10.)
  const PIN_FREE =
    /^\/m\/(pin|abmelden|anmelden|sprache|datenschutz|manifest\.webmanifest|sw\.js|push\.js|offline|pdf)(\/|$)/;
  const pinGate = async (c: Context<AppEnv>, next: () => Promise<void>) => {
    if (!PIN_FREE.test(c.req.path)) {
      const id = verifySession(secret, getCookie(c, COOKIE));
      if (id && (await pinMustChange(sql, id))) return c.redirect('/m/pin', 303);
    }
    await next();
  };
  app.use('/m', pinGate);
  app.use('/m/*', pinGate);

  const langOf = (c: Context<AppEnv>, me?: Me | null): Lang => {
    const q = getCookie(c, LANG_COOKIE);
    if (isLang(q)) return q;
    return me?.lang ?? 'de';
  };

  const loadMe = async (c: Context<AppEnv>): Promise<Me | null> => {
    let id = verifySession(secret, getCookie(c, COOKIE));
    let office = false;
    if (!id) {
      // Büro-/Objektleitungs-Anmeldung mit verknüpftem Mitarbeiter → eigene Zeiterfassung ohne PIN
      const uid = verifySession(officeSecret(env), getCookie(c, OFFICE_COOKIE));
      const u = uid ? await getUser(sql, uid) : undefined;
      if (u?.active) {
        id = await linkedEmployee(sql, u.id);
        office = !!id;
      }
    }
    if (!id) return null;
    const [e] = await sql<
      {
        id: string;
        personnel_no: string;
        first_name: string;
        last_name: string;
        app_language: string;
        status: string;
        time_mode: Me['timeMode'];
        entry_date: string | null;
      }[]
    >`
      select id, personnel_no, first_name, last_name, app_language, status, time_mode, entry_date
        from app.employees where id = ${id}`;
    if (!e || e.status !== 'aktiv') return null;
    const sites = await sql<SiteOpt[]>`
      select s.id, s.name, s.site_no,
             concat_ws(', ', nullif(s.street, ''), nullif(concat_ws(' ', s.postal_code, s.city), '')) as address,
             coalesce(cu.name, '') as customer
        from app.sites s left join app.customers cu on cu.id = s.customer_id
       where s.active
         and (exists (select 1 from app.employee_sites es where es.employee_id = ${id} and es.site_id = s.id)
              -- Vertretung heute/morgen: fremdes Objekt vorübergehend auswählbar
              or exists (select 1 from app.shift_exceptions x join app.shift_plans p on p.id = x.shift_plan_id
                          where x.substitute_employee_id = ${id} and p.site_id = s.id and x.kind <> 'ausfall'
                            and x.work_date between (now() at time zone 'Europe/Berlin')::date
                                                and (now() at time zone 'Europe/Berlin')::date + 1)
              -- Büro/Objektleitung: alle Objekte, die sie sehen (Stoppuhr ohne Einsatz)
              or (${office} and exists (select 1 from ${officeProfiles(sql, id)} pr
                                         where pr.role <> 'objektleitung' or s.manager_user_id = pr.user_id
                                            or s.site_no = 'INT-BUERO')))
       order by s.name`;
    return {
      id: e.id,
      personnel_no: e.personnel_no,
      first_name: e.first_name,
      last_name: e.last_name,
      lang: isLang(e.app_language) ? e.app_language : 'de',
      sites,
      office,
      timeMode: e.time_mode ?? 'alle',
      entryDate: e.entry_date,
    };
  };

  const render = (
    c: Context<AppEnv>,
    lang: Lang,
    me: Me | null,
    body: Child,
    opts: { full?: boolean } = {},
  ) =>
    c.html(
      '<!doctype html>' +
        String(
          <MLayout
            lang={lang}
            path={c.req.path}
            me={me}
            full={!!opts.full}
            flash={{ ok: c.req.query('ok'), err: c.req.query('fehler') }}
          >
            {body}
          </MLayout>,
        ),
    );

  /** Fachliche Fehler in der Sprache des Mitarbeiters zurück auf die Seite. */
  const guard = async (c: Context<AppEnv>, lang: Lang, path: string, fn: () => Promise<Response>) => {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof BusinessError) {
        const msg = err.code ? t(lang, `e_${err.code}`, err.params) : err.message;
        return back(c, path, { fehler: msg });
      }
      throw err;
    }
  };

  const safeNext = (n: unknown) => (typeof n === 'string' && /^\/m(\/[\w/-]*)?$/.test(n) ? n : '/m');
  const monthName = (lang: Lang, m: string) =>
    new Date(`${m}-15T12:00:00Z`).toLocaleDateString(LOCALE[lang], {
      timeZone: 'UTC',
      month: 'long',
      year: 'numeric',
    });
  const dayLabel = (lang: Lang, d: string) =>
    new Date(`${d}T12:00:00Z`).toLocaleDateString(LOCALE[lang], {
      timeZone: 'UTC',
      weekday: 'short',
      day: '2-digit',
      month: '2-digit',
    });

  // ---------------------------------------------------------------- Anmeldung

  const LangPicker: FC<{ lang: Lang; next: string }> = ({ lang, next }) => (
    <div class="langs" aria-label={t(lang, 'language')}>
      {(Object.keys(LANGS) as Lang[]).map((l) => (
        <a
          href={`/m/sprache?l=${l}&next=${encodeURIComponent(next)}`}
          class={l === lang ? 'on' : ''}
          lang={l}
        >
          {LANGS[l]}
        </a>
      ))}
    </div>
  );

  app.post('/m/anmelden', async (c) => {
    const b = await c.req.parseBody();
    const lang = langOf(c);
    const next = safeNext(b.next);
    try {
      const e = await login(sql, String(b.personnel_no ?? ''), String(b.pin ?? ''));
      setCookie(c, COOKIE, signSession(secret, e.id), {
        httpOnly: true,
        secure,
        sameSite: 'Lax',
        path: '/',
        maxAge: 14 * 86400,
      });
      if (!getCookie(c, LANG_COOKIE) && isLang(e.language))
        setCookie(c, LANG_COOKIE, e.language, { path: '/', maxAge: 365 * 86400, sameSite: 'Lax', secure });
      return c.redirect(next, 303);
    } catch (err) {
      if (err instanceof BusinessError) {
        const msg = /Fehlversuche/.test(err.message) ? t(lang, 'e_locked') : t(lang, 'e_login');
        return c.redirect(
          `/m?fehler=${encodeURIComponent(msg)}${next !== '/m' ? `&next=${encodeURIComponent(next)}` : ''}`,
          303,
        );
      }
      throw err;
    }
  });

  // ---------------------------------------------------------------- eigene PIN festlegen
  const pinError = (lang: Lang, msg: string) =>
    /überein/.test(msg)
      ? t(lang, 'pin_e_repeat')
      : /Geburtsdatum/.test(msg)
        ? t(lang, 'pin_e_birth')
        : t(lang, 'pin_e_rules');

  app.get('/m/pin', async (c) => {
    const me = await loadMe(c);
    if (!me) return c.redirect('/m', 303);
    const lang = langOf(c, me);
    const must = !me.office && (await pinMustChange(sql, me.id));
    return render(
      c,
      lang,
      me,
      <>
        <h1>{t(lang, must ? 'pin_title' : 'pin_change')}</h1>
        {must && <div class="card note">{t(lang, 'pin_text')}</div>}
        <form method="post" action="/m/pin" class="card" autocomplete="off">
          <label for="pin1">{t(lang, 'pin_new')}</label>
          <input
            id="pin1"
            name="pin"
            type="password"
            inputmode="numeric"
            pattern="[0-9]{4,6}"
            minlength={4}
            maxlength={6}
            autocomplete="new-password"
            required
          />
          <label for="pin2">{t(lang, 'pin_repeat')}</label>
          <input
            id="pin2"
            name="pin2"
            type="password"
            inputmode="numeric"
            pattern="[0-9]{4,6}"
            minlength={4}
            maxlength={6}
            autocomplete="new-password"
            required
          />
          <p class="hint">{t(lang, 'pin_hint')}</p>
          <button class="big go" id="pin-save">
            {t(lang, 'pin_save')}
          </button>
        </form>
        {must ? (
          <form method="post" action="/m/abmelden">
            <button class="big sec">{t(lang, 'logout')}</button>
          </form>
        ) : (
          <a class="big sec" href="/m/profil">
            {t(lang, 'back')}
          </a>
        )}
      </>,
      { full: must },
    );
  });

  app.post('/m/pin', async (c) => {
    const me = await loadMe(c);
    if (!me || me.office) return c.redirect('/m', 303);
    const lang = langOf(c, me);
    const b = await c.req.parseBody();
    try {
      await changeOwnPin(sql, me.id, String(b.pin ?? ''), String(b.pin2 ?? ''));
    } catch (err) {
      if (err instanceof BusinessError)
        return c.redirect(`/m/pin?fehler=${encodeURIComponent(pinError(lang, err.message))}`, 303);
      throw err;
    }
    return c.redirect(`/m?ok=${encodeURIComponent(t(lang, 'pin_saved'))}`, 303);
  });

  app.post('/m/abmelden', (c) => {
    deleteCookie(c, COOKIE, { path: '/' });
    return c.redirect('/m', 303);
  });

  // ---------------------------------------------------------------- Profil (Ahmed 15.10., wie Fortytools)

  const companyInfo = async (): Promise<CompanyInfo> => {
    const [co] = await sql<CompanyInfo[]>`
      select legal_name, street, postal_code, city, phone, email, managing_director from app.company limit 1`;
    return (
      co ?? {
        legal_name: 'Viva-Deluxe Gebäudereinigung GmbH',
        street: null,
        postal_code: null,
        city: null,
        phone: null,
        email: null,
        managing_director: null,
      }
    );
  };
  const SubHead: FC<{ title: string; back: string }> = ({ title, back }) => (
    <div class="qm-top" style="display:flex;align-items:center;gap:10px">
      <a href={back} aria-label="←" style="color:#2a1420;display:flex">
        <Ic n="back" />
      </a>
      <h1 style="margin:0;font-size:20px">{title}</h1>
    </div>
  );

  app.get('/m/profil', async (c) => {
    const me = await loadMe(c);
    if (!me) return c.redirect('/m');
    if (me.office) return c.redirect('/qm/profil');
    const lang = langOf(c, me);
    const tx = (k: string) => t(lang, k);
    const [e] = await sql<{ email: string | null }[]>`select email from app.employees where id = ${me.id}`;
    return render(
      c,
      lang,
      me,
      <>
        <SubHead title={tx('pf_profile')} back="/m" />
        <ProfileBody
          tx={tx}
          name={`${me.first_name} ${me.last_name}`}
          email={e?.email ?? null}
          company={`${(await companyInfo()).legal_name} · ${tx('personnel_no')} ${me.personnel_no}`}
          base="/m"
          logout="/m/abmelden"
          extra={[
            { href: '/m/sprache?next=/m/profil', label: tx('language') },
            ...(me.office ? [] : [{ href: '/m/pin', label: tx('pin_change') }]),
          ]}
        />
      </>,
    );
  });

  app.get('/m/profil/berechtigungen', async (c) => {
    const me = await loadMe(c);
    if (!me) return c.redirect('/m');
    const lang = langOf(c, me);
    const tx = (k: string) => t(lang, k);
    return render(
      c,
      lang,
      me,
      <>
        <SubHead title={tx('pf_perms')} back="/m/profil" />
        <div hidden>
          <PushCard
            save="/m/push/abo"
            on={tx('push_on')}
            done={tx('push_done')}
            blocked={tx('push_blocked')}
          />
        </div>
        <PermissionsBody tx={tx} pushSave="/m/push/abo" />
        <div class="card">
          <b>{tx('install')}</b>
          <p class="hint" style="margin:6px 0 0">
            iPhone: {tx('install_ios')}
            <br />
            Android: Chrome → ⋮ → „{tx('install')}“
          </p>
        </div>
      </>,
    );
  });

  app.get('/m/profil/app', async (c) => {
    const me = await loadMe(c);
    if (!me) return c.redirect('/m');
    const lang = langOf(c, me);
    const tx = (k: string) => t(lang, k);
    return render(
      c,
      lang,
      me,
      <>
        <SubHead title={tx('pf_about')} back="/m/profil" />
        <AboutBody tx={tx} base="/m" version={appVersionShort()} privacy="/m/datenschutz" />
      </>,
    );
  });

  app.get('/m/profil/lizenzen', async (c) => {
    const me = await loadMe(c);
    const lang = langOf(c, me);
    return render(
      c,
      lang,
      me,
      <>
        <SubHead title={t(lang, 'pf_licenses')} back="/m/profil/app" />
        <LicensesBody />
      </>,
    );
  });

  /** Datenschutzhinweise – öffentlich (auch Adresse für App Store / Google Play). */
  app.get('/m/datenschutz', async (c) => {
    const me = await loadMe(c);
    const lang = langOf(c, me);
    return render(
      c,
      lang,
      me,
      <>
        {me && <SubHead title={t(lang, 'pf_privacy')} back="/m/profil/app" />}
        <PrivacyBody co={await companyInfo()} />
      </>,
    );
  });

  app.get('/m/sprache', async (c) => {
    const l = c.req.query('l');
    const me = await loadMe(c);
    const next = safeNext(c.req.query('next'));
    if (isLang(l)) {
      setCookie(c, LANG_COOKIE, l, { path: '/', maxAge: 365 * 86400, sameSite: 'Lax', secure });
      if (me) await sql`update app.employees set app_language = ${l} where id = ${me.id}`;
      return c.redirect(`${next}?ok=${encodeURIComponent(t(l, 'msg_lang'))}`, 303);
    }
    const lang = langOf(c, me);
    return render(
      c,
      lang,
      me,
      <>
        <h1>{t(lang, 'language')}</h1>
        <LangPicker lang={lang} next={next} />
        <a class="big sec" href={next}>
          {t(lang, 'back')}
        </a>
      </>,
    );
  });

  // ---------------------------------------------------------------- Startseite

  /** „Soll als Ist“: Zeit des geplanten Einsatzes bestätigen (Häkchen Pflicht), direkt in der Einsatz-Karte. */
  const ConfirmBox: FC<{
    lang: Lang;
    s: {
      plan: {
        id: string;
        start_time: string;
        end_time: string;
        site_name: string;
        site_id: string;
        break_minutes: number;
      };
      date: string;
    };
  }> = ({ lang, s }) => {
    const k = `${s.plan.id}-${s.date}`;
    return (
      // Zwei Schritte (Ahmed 15.10.): „Zeiten bestätigen“ → Rückfrage „Stimmt die Zeit?“ → Ja / Bearbeiten
      <details class="confirm cfm">
        <summary class="big go">✓ {t(lang, 'confirm_btn')}</summary>
        <div class="cfm-q">
          <b>{t(lang, 'confirm_q')}</b>
          <p>
            {t(lang, 'confirm_text', {
              day: dayLabel(lang, s.date),
              from: s.plan.start_time,
              to: s.plan.end_time,
              site: s.plan.site_name,
            })}
          </p>
          <form method="post" action="/m/bestaetigen" data-net>
            <input type="hidden" name="plan_id" value={s.plan.id} />
            <input type="hidden" name="date" value={s.date} />
            <input type="hidden" name="confirm" value="1" />
            <button class="big go">{t(lang, 'confirm_yes')}</button>
          </form>
          <details class="adjust">
            <summary class="big sec">{t(lang, 'confirm_edit')}</summary>
            <form method="post" action="/m/bestaetigen" data-net>
              <input type="hidden" name="plan_id" value={s.plan.id} />
              <input type="hidden" name="date" value={s.date} />
              <input type="hidden" name="site_id" value={s.plan.site_id} />
              <input type="hidden" name="adjust" value="1" />
              <input type="hidden" name="id" value={randomUUID()} />
              <p class="hint">{t(lang, 'adjust_hint')}</p>
              <div class="two">
                <div>
                  <label for={`af-${k}`}>{t(lang, 'from')}</label>
                  <input id={`af-${k}`} type="time" name="start" value={s.plan.start_time} required />
                </div>
                <div>
                  <label for={`at-${k}`}>{t(lang, 'to')}</label>
                  <input id={`at-${k}`} type="time" name="end" value={s.plan.end_time} required />
                </div>
              </div>
              <label>{t(lang, 'break')}</label>
              <div class="pchips" role="radiogroup">
                {[0, 15, 30, 45, 60].map((m) => (
                  <label>
                    <input
                      type="radio"
                      name="break_minutes"
                      value={String(m)}
                      checked={
                        m ===
                        ([0, 15, 30, 45, 60].includes(s.plan.break_minutes ?? 0)
                          ? (s.plan.break_minutes ?? 0)
                          : 0)
                      }
                    />
                    <span>{m} Min.</span>
                  </label>
                ))}
              </div>
              <div style="height:10px" />
              <button class="big go">{t(lang, 'adjust_send')}</button>
            </form>
          </details>
        </div>
      </details>
    );
  };

  /**
   * Startpunkt der Stoppuhr: gespeichert wird auf die Minute genau, angezeigt wird ab dem Antippen (sonst stünden direkt
   * nach dem Start schon bis zu 59 Sekunden da – Ahmed 16.10.).
   */
  const sinceOf = (r: { start_at: Date; recorded_at: Date }) => {
    const rec = r.recorded_at.getTime();
    return rec > r.start_at.getTime() && rec - r.start_at.getTime() < 60000 ? rec : r.start_at.getTime();
  };

  /**
   * Objekt wählen wie Fortytools (Ahmed 17.10., Video), aber in einem Fenster: oben Suche, darunter „Heute geplant“,
   * „Zuletzt“ und (bei wenigen Objekten bzw. beim Suchen) alle Objekte; Antippen → Einsatzdetails mit großem
   * „Zeiterfassung starten“. Steht das Objekt fest (heutiger Einsatz, einziges Objekt, QR-Code), geht es direkt zu
   * den Details – „Anderes Objekt“ führt zur Liste zurück.
   */
  const SitePicker: FC<{
    lang: Lang;
    me: Me;
    siteId?: string | undefined;
    fixed: boolean;
    today: PickToday[];
    recent: string[];
  }> = ({ lang, me, siteId, fixed, today, recent }) => {
    const byId = new Map(me.sites.map((x) => [x.id, x]));
    const pre = siteId ? byId.get(siteId) : undefined;
    const todayIds = new Set(today.map((x) => x.siteId));
    const recentSites = recent
      .filter((id) => !todayIds.has(id))
      .map((id) => byId.get(id))
      .filter((x): x is SiteOpt => !!x)
      .slice(0, 3);
    const few = me.sites.length <= 12;
    const choose = !fixed && me.sites.length > 1;
    const Item: FC<{ s: SiteOpt; time?: string | undefined; all?: boolean }> = ({ s, time, all }) => (
      <button
        type="button"
        class="pk-it"
        data-site={s.id}
        data-name={s.name}
        data-no={s.site_no}
        data-addr={s.address}
        data-cust={s.customer}
        data-time={time ?? ''}
        data-q={all ? `${s.site_no} ${s.name} ${s.customer} ${s.address}`.toLowerCase() : undefined}
      >
        <span class="pk-ic">
          <Ic n={time ? 'clock' : 'pin'} />
        </span>
        <span class="pk-tx">
          <b>
            {s.name}
            {time && <em>{time}</em>}
          </b>
          <small>{[s.site_no, s.address || s.customer].filter(Boolean).join(' · ')}</small>
        </span>
        <span class="pk-go">
          <Ic n="next" />
        </span>
      </button>
    );
    const preTime = pre ? today.find((x) => x.siteId === pre.id)?.time : undefined;
    return (
      <div class="pk" data-step={pre ? 'go' : 'list'}>
        <input type="hidden" name="site_id" value={pre?.id ?? ''} />
        {choose && (
          <div class="pk-list">
            <div class="pk-h">{t(lang, 'pick_title')}</div>
            <label class="pk-q">
              <Ic n="search" />
              <input
                type="search"
                id="site-q"
                placeholder={t(lang, 'pick_search')}
                autocomplete="off"
                aria-label={t(lang, 'pick_search')}
              />
            </label>
            <div class="pk-fix">
              {today.length > 0 && (
                <section>
                  <h3>{t(lang, 'pick_today')}</h3>
                  {today.map((x) => {
                    const s = byId.get(x.siteId);
                    return s ? <Item s={s} time={x.time} /> : null;
                  })}
                </section>
              )}
              {recentSites.length > 0 && (
                <section>
                  <h3>{t(lang, 'pick_recent')}</h3>
                  {recentSites.map((s) => (
                    <Item s={s} />
                  ))}
                </section>
              )}
            </div>
            <section class="pk-all" data-few={few ? '1' : undefined}>
              <h3>{t(lang, 'pick_all')}</h3>
              {me.sites.map((s) => (
                <Item s={s} all />
              ))}
              <p class="pk-empty" hidden>
                {t(lang, 'pick_none')}
              </p>
            </section>
            {!few && <p class="pk-hint">{t(lang, 'pick_hint', { n: me.sites.length })}</p>}
          </div>
        )}
        <div class="pk-det">
          {choose && (
            <button type="button" class="pk-back">
              <Ic n="back" /> {t(lang, 'pick_other')}
            </button>
          )}
          <div class="pk-no">{pre?.site_no ?? ''}</div>
          <div class="pk-name">{pre?.name ?? ''}</div>
          <div class="pk-row pk-time" hidden={!preTime}>
            <Ic n="clock" /> <span class="v">{preTime ?? ''}</span>
          </div>
          <div class="pk-row pk-addr" hidden={!pre?.address}>
            <Ic n="pin" /> <span class="v">{pre?.address ?? ''}</span>
          </div>
          <div class="pk-row pk-cust" hidden={!pre?.customer}>
            <Ic n="building" /> <span class="v">{pre?.customer ?? ''}</span>
          </div>
          <button class="big go" id="clock-start">
            <Ic n="play" /> {t(lang, 'pick_start')}
          </button>
        </div>
        <script dangerouslySetInnerHTML={{ __html: PICK_JS }} />
      </div>
    );
  };

  /** zuletzt besuchte Objekte (eigene Zeiten der letzten 60 Tage, neueste zuerst) */
  const recentSites = async (employeeId: string) =>
    (
      await sql<{ site_id: string }[]>`
        select site_id from app.time_entries
         where employee_id = ${employeeId} and work_date >= (now() at time zone 'Europe/Berlin')::date - 60
         group by site_id order by max(start_at) desc limit 5`
    ).map((r) => r.site_id);

  const ClockCard: FC<{
    lang: Lang;
    me: Me;
    running: Awaited<ReturnType<typeof runningEntry>>;
    siteId?: string | undefined;
    viaQr?: boolean;
    /** Standort beim Stempeln abfragen (Einstellung Zeiterfassung) */
    geo?: boolean;
    /** geplantes Ende des laufenden Einsatzes (HH:MM) – Rückfrage bei früherem Beenden */
    planEnd?: string | undefined;
    /** QR-Code des Objekts (Modus „Stoppuhr mit QR“) */
    token?: string;
    /** nach dem Scannen sofort starten */
    autostart?: boolean;
    /** heute geplante Einsätze (Objekt + Zeit) – oben in der Auswahl */
    today?: PickToday[];
    /** zuletzt besuchte Objekte */
    recent?: string[];
  }> = ({ lang, me, running, siteId, viaQr, geo, planEnd, token, autostart, today, recent }) => {
    // Stoppuhr wie Fortytools (Ahmed 15.10.): runder Bordeaux-Knopf unten rechts, Antippen öffnet ein Fenster von unten
    const label = running ? t(lang, 'clock_out') : t(lang, 'clock_in');
    if (!running && me.timeMode === 'qr' && !token)
      return (
        <button type="button" class="fab clk" data-scan="start" aria-label={t(lang, 'qr_start')}>
          <Ic n="watch" />
        </button>
      );
    return (
      <details class="msheet" open={!!token || autostart}>
        <summary class={`fab clk${running ? ' on' : ''}`} aria-label={label}>
          <Ic n="watch" />
          {running && (
            <span class="t" data-since={String(sinceOf(running))}>
              {hm(running.gross_minutes)}
            </span>
          )}
        </summary>
        <div class="panel">
          <div class="grip" />
          {running ? (
            <>
              <div class="sh-t">
                <span data-since={String(sinceOf(running))}>{hm(running.gross_minutes)}</span>
              </div>
              <div class="sh-s">
                {t(lang, 'running', { time: clock(running.start_at) })} · {running.site_name}
              </div>
              {(() => {
                // Pause: vom Mitarbeiter geändert → so; geplante Pause (Mitte des Einsatzes) → so;
                // sonst automatisch nach 4 Std. (30 Min. ab 6 Std.)
                const mine = !!running.break_start_at && !running.break_auto;
                const planned = !mine && !!running.break_start_at && running.break_minutes > 0;
                const from =
                  mine || planned
                    ? running.break_start_at!
                    : new Date(running.start_at.getTime() + BREAK_AFTER_MINUTES * 60000);
                const min = mine || planned ? running.break_minutes : 30;
                const to = new Date(from.getTime() + min * 60000);
                return (
                  <div class="brk" data-break-at={String(from.getTime())} data-break-min={String(min)}>
                    <b>
                      {min
                        ? t(lang, mine ? 'break_mine' : 'break_auto', {
                            from: clock(from),
                            to: clock(to),
                            min: String(min),
                          })
                        : t(lang, 'break_none')}
                    </b>
                    {!mine && <p class="hint">{t(lang, planned ? 'break_plan_hint' : 'break_rule')}</p>}
                    {min > 0 && (
                      <form method="post" action="/m/pause" data-net style="margin-top:6px">
                        <input type="hidden" name="start" value={clock(from)} />
                        <input type="hidden" name="minutes" value="0" />
                        <button class="link">{t(lang, 'break_decline')}</button>
                      </form>
                    )}
                    <details>
                      <summary>{t(lang, 'break_change')}</summary>
                      <form method="post" action="/m/pause" data-net>
                        <div class="two">
                          <div>
                            <label for="bfrom">{t(lang, 'break_from')}</label>
                            <input id="bfrom" type="time" name="start" value={clock(from)} required />
                          </div>
                          <div>
                            <label for="blen">{t(lang, 'break_len')}</label>
                            <select id="blen" name="minutes">
                              {[0, 15, 30, 45, 60].map((m) => (
                                <option value={String(m)} selected={m === min}>
                                  {m ? `${m} Min.` : t(lang, 'break_none')}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                        <button class="big sec">{t(lang, 'break_save')}</button>
                      </form>
                    </details>
                    <button
                      type="button"
                      class="link"
                      id="remind"
                      hidden
                      data-text={t(lang, 'remind_text', { from: clock(from), min: String(min) })}
                    >
                      <Icon name="bell" size={16} /> {t(lang, 'remind_on')}
                    </button>
                  </div>
                );
              })()}
              <form
                method="post"
                action="/m/aus"
                data-net
                data-geo={geo ? '1' : undefined}
                data-ask={t(lang, 'confirm_out')}
                data-ask-early={t(lang, 'confirm_out_early')}
                data-end={planEnd ?? ''}
                style="margin-top:14px"
              >
                <button class="big stop" id="clock-stop">
                  <Ic n="stop" /> {t(lang, 'clock_out')}
                </button>
              </form>
              <script dangerouslySetInnerHTML={{ __html: REMIND_JS }} />
            </>
          ) : (
            <form
              method="post"
              action="/m/ein"
              data-net
              data-geo={geo ? '1' : undefined}
              data-autostart={autostart ? '1' : undefined}
            >
              <input type="hidden" name="id" value={randomUUID()} />
              <input type="hidden" name="qr" value={viaQr ? '1' : ''} />
              {token && <input type="hidden" name="token" value={token} />}
              <SitePicker
                lang={lang}
                me={me}
                siteId={siteId}
                fixed={!!viaQr}
                today={today ?? []}
                recent={recent ?? []}
              />
            </form>
          )}
        </div>
      </details>
    );
  };

  app.get('/m', async (c) => {
    const me = await loadMe(c);
    const lang = langOf(c, me);
    if (!me) {
      // eine Anmeldemaske für alle (Ahmed 16.10.) – /app erkennt Personalnummer oder Benutzername
      const q = new URLSearchParams({ wahl: '1' });
      const next = safeNext(c.req.query('next'));
      if (next !== '/m') q.set('next', next);
      if (c.req.query('fehler')) q.set('fehler', c.req.query('fehler')!);
      return c.redirect(`/app?${q}`, 302);
    }
    const today = todayBerlin();
    const [running, shifts, times, docs] = await Promise.all([
      runningEntry(sql, me.id),
      plannedShifts(sql, { from: addDays(today, -7), to: today, employeeId: me.id }),
      listEntries(sql, { employeeId: me.id, from: addDays(today, -7) }),
      requestsForEmployee(sql, me.id),
    ]);
    const openDocs = docs.filter((d) => d.status === 'offen');
    // Arbeitsscheine, denen die Person zugeordnet ist: vor Ort vom Kunden unterschreiben lassen
    const wsOpen = await sql<{ id: string; number: string; work_date: string; site_name: string | null }[]>`
      select w.id, w.number, w.work_date, s.name as site_name
        from app.work_reports w left join app.sites s on s.id = w.site_id
       where w.status = 'entwurf' and w.cancelled_at is null
         and (${me.id}::uuid = any(w.sign_employee_ids)
              or (cardinality(w.sign_employee_ids) = 0 and ${me.id}::uuid = any(w.employee_ids)))
       order by cardinality(w.sign_employee_ids) = 0, w.work_date, w.number`;
    // Einzelaufträge, für die die Person eingeteilt ist (gestern bis 14 Tage voraus)
    const myOrders = await sql<
      {
        id: string;
        number: string;
        title: string;
        planned_date: string;
        start_time: string | null;
        end_time: string | null;
        place: string | null;
        description: string | null;
        site_name: string | null;
        customer_name: string;
      }[]
    >`select o.id, o.number, o.title, o.planned_date, to_char(o.start_time, 'HH24:MI') as start_time,
             to_char(o.end_time, 'HH24:MI') as end_time, o.place, o.description, s.name as site_name,
             c.name as customer_name
        from app.orders o join app.customers c on c.id = o.customer_id left join app.sites s on s.id = o.site_id
       where o.status in ('offen', 'in_arbeit') and ${me.id}::uuid = any(o.employee_ids)
         and o.planned_date between ${addDays(today, -1)} and ${addDays(today, 14)}
       order by o.planned_date, o.start_time nulls last`;
    // Neue Unterweisung/Dokument: beim Öffnen der App direkt zum Lesen und Unterschreiben (bis „Später“ für heute)
    if (openDocs.length && getCookie(c, 'm_doc_later') !== today)
      return c.redirect(`/m/dokumente/${openDocs[0]!.id}?zuerst=1`);
    // Stundenzettel zum Unterschreiben (am Monatsende bzw. Vormonat), nur wenn Zeiten da und nicht unterschrieben
    const signMonth = monthToSign(today);
    const sheet = await timesheet(sql, me.id, signMonth);
    const lastSig = await latestSignature(sql, me.id, signMonth);
    const sheetOpen =
      sheet.rows.some((r) => r.workMinutes || r.absenceMinutes) && lastSig?.sheet_hash !== sheet.hash;
    // Unterschreiben erst am Monatsende (letzter Tag) bzw. in den ersten 7 Tagen des Folgemonats – dann als
    // Vollbild, bevor die App weitergeht (Ahmed 15.10.); „Später“ nur für heute, damit Stempeln nie blockiert ist
    const sheetDue = sheetOpen && (signMonth === today.slice(0, 7) || Number(today.slice(8, 10)) <= 7);
    if (sheetDue && getCookie(c, 'm_sheet_later') !== today)
      return c.redirect(`/m/stundenzettel?monat=${signMonth}&zuerst=1`);
    const nowHm = new Date().toLocaleTimeString('de-DE', {
      timeZone: 'Europe/Berlin',
      hour: '2-digit',
      minute: '2-digit',
    });
    // Feiertag ohne Feiertagsarbeit = frei (Audit 25.12.)
    const freeToday = shifts.find((s) => s.date === today && s.holiday && !s.entry && !s.absence)?.holiday;
    const todays = shifts.filter((s) => s.date === today && !s.absence && !(s.holiday && !s.entry));
    const notes = await siteNotes(todays.map((s) => s.plan.site_id));
    const mayConfirm = me.timeMode === 'alle' || me.timeMode === 'bestaetigen';
    const pastToConfirm = mayConfirm
      ? shifts.filter((s) => !s.entry && !s.absence && !s.holiday && s.date < today)
      : [];
    const presetSite = todays.find((s) => !s.entry)?.plan.site_id;
    // nur abgeschlossene Zeiten zählen als erledigt (laufende Stempelung nicht – Bedientest 10.10.)
    const doneToday = todays.filter((s) => s.entry && s.entry.end_at).length;
    const todayTimes = times.filter((e) => e.work_date === today && e.status !== 'abgelehnt');
    const workedToday = todayTimes.reduce((a, e) => a + (e.end_at ? netMinutes(e) : e.gross_minutes), 0);
    const breakToday = todayTimes.reduce((a, e) => a + (e.end_at ? e.break_minutes : 0), 0);
    const hour = hourBerlin();
    const greetKey = hour < 11 ? 'greet_morning' : hour < 18 ? 'greet_day' : 'greet_evening';
    return render(
      c,
      lang,
      me,
      <>
        <div class="hello">
          {/* nur der erste Vorname (Rundgang 13.12.: Doppelnamen brauchten zwei Zeilen) */}
          {t(lang, greetKey)} <b>{me.first_name.trim().split(/\s+/)[0]}!</b>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:0 0 12px">
          <a class="big sec" href="/m/krank" style="margin:0;font-size:14px;padding:10px 8px;color:#B42323">
            {t(lang, 'sick_report')}
          </a>
          <a class="big sec" href="/m/problem" style="margin:0;font-size:14px;padding:10px 8px">
            {t(lang, 'problem_report')}
          </a>
        </div>
        {/* Arbeitsscheine zum Unterschreiben-Lassen direkt oben (Ahmed 18.10.): einer → großer Knopf, mehrere → wählen */}
        {wsOpen.length === 1 && (
          <a class="big go" href={`/m/arbeitsscheine/${wsOpen[0]!.id}`} style="font-size:17px">
            <Icon name="sign" size={16} /> {t(lang, 'ws_one', { nr: wsOpen[0]!.number })}
            {wsOpen[0]!.site_name && (
              <span style="display:block;font-size:13px;font-weight:400;opacity:.9">
                {wsOpen[0]!.site_name}
              </span>
            )}
          </a>
        )}
        {wsOpen.length > 1 && (
          <>
            <div class="today">
              <h2>{t(lang, 'ws_open')}</h2>
            </div>
            {wsOpen.map((w) => (
              <a
                class="shift open"
                href={`/m/arbeitsscheine/${w.id}`}
                style="display:block;text-decoration:none"
              >
                <div class="w">
                  <span>
                    {dayLabel(lang, w.work_date)} · {w.number}
                  </span>
                  <Icon name="sign" size={16} />
                </div>
                <div class="s">{w.site_name ?? ''}</div>
              </a>
            ))}
          </>
        )}
        <div id="scanner" hidden>
          <video playsinline muted></video>
          <button type="button" class="big sec">
            {t(lang, 'scan_cancel')}
          </button>
        </div>
        <div id="clock" />
        {!running && me.entryDate && me.entryDate > today && (
          <div class="card">
            {t(lang, 'not_started_card', { date: me.entryDate.split('-').reverse().join('.') })}
          </div>
        )}
        {(running || me.timeMode !== 'bestaetigen') &&
          !(me.entryDate && me.entryDate > today && !running) && (
            <ClockCard
              geo={await geoCheckEnabled(sql)}
              lang={lang}
              me={me}
              // Objekt nicht mehr wählen (Ahmed 15.10.): heutiger Einsatz bzw. einziges Objekt; nur ohne Einsatz fragen
              siteId={presetSite ?? (me.sites.length === 1 ? me.sites[0]!.id : undefined)}
              today={todays
                .filter((x) => !x.entry)
                .map((x) => ({
                  siteId: x.plan.site_id,
                  time: `${x.plan.start_time.slice(0, 5)}–${x.plan.end_time.slice(0, 5)}`,
                }))}
              recent={running ? [] : await recentSites(me.id)}
              running={running}
              planEnd={
                running ? todays.find((x) => x.plan.site_id === running.site_id)?.plan.end_time : undefined
              }
            />
          )}
        {sheetDue && (
          <a class="big go" href={`/m/stundenzettel?monat=${signMonth}`} style="font-size:18px">
            <Icon name="sign" size={16} /> {t(lang, 'sheet_sign_open', { month: monthName(lang, signMonth) })}
          </a>
        )}
        {openDocs.length > 0 && (
          <a class="big go" href="/m/dokumente" style="font-size:18px">
            <Icon name="sign" size={16} /> {t(lang, 'docs_open', { n: openDocs.length })}
          </a>
        )}
        {myOrders.length > 0 && (
          <>
            <div class="today">
              <h2>{t(lang, 'orders_next')}</h2>
            </div>
            {myOrders.map((o) => (
              <div class="shift">
                <div class="w">
                  <span>
                    {dayLabel(lang, o.planned_date)}
                    {o.start_time && ` · ${o.start_time}${o.end_time ? `–${o.end_time}` : ''}`}
                  </span>
                  <span class="small">{o.number}</span>
                </div>
                <div class="s">
                  <b>{o.title}</b> · {o.customer_name}
                </div>
                {(o.place || o.site_name) && <div class="s">{o.place ?? o.site_name}</div>}
                {o.description && (
                  <div class="s" style="white-space:pre-line">
                    {o.description}
                  </div>
                )}
              </div>
            ))}
          </>
        )}
        <div class="today">
          <h2>{t(lang, 'today_short')}</h2>
          <div class="stats">
            <span title={t(lang, 'stat_shifts')}>
              <Ic n="watch" />
              {doneToday} / {todays.length}
              <small class="st-l">{t(lang, 'stat_shifts')}</small>
            </span>
            <span title={t(lang, 'stat_hours')}>
              <Ic n="clock" />
              {hm(workedToday)}h<small class="st-l">{t(lang, 'stat_hours')}</small>
            </span>
            <span title={t(lang, 'stat_break')}>
              <Ic n="coffee" />
              {hm(breakToday)}h<small class="st-l">{t(lang, 'stat_break')}</small>
            </span>
          </div>
        </div>
        <div class="prog">
          <i style={`width:${todays.length ? Math.round((doneToday / todays.length) * 100) : 0}%`} />
        </div>
        {todays.length === 0 && (
          <div class="card mut">{freeToday ? t(lang, 'holiday_free') : t(lang, 'no_plan')}</div>
        )}
        {todays.map((s) => (
          <div class={`shift${s.entry ? ' done' : ''}`}>
            <div class="w">
              <span>
                {dayLabel(lang, s.date)} · {s.plan.start_time}–{s.plan.end_time}
              </span>
              <span class="ic" title={s.entry ? t(lang, `st_${s.entry.status}`) : undefined}>
                <Ic n={s.entry?.end_at ? 'check' : 'watch'} />
              </span>
            </div>
            <div class="s">
              {s.plan.site_no ? `${s.plan.site_no} – ` : ''}
              {s.plan.site_name}
            </div>
            {s.plan.site_address && <div class="a">{s.plan.site_address}</div>}
            {s.entry && (
              // erfasste Zeit statt nur der Planzeit zeigen (Ahmed 16.10.)
              <div class="rec">
                {s.entry.end_at
                  ? `✓ ${clock(s.entry.start_at)}–${clock(s.entry.end_at)} · ${t(lang, `st_${s.entry.status}`)}`
                  : `▶ ${t(lang, 'running', { time: clock(s.entry.start_at) })}`}
              </div>
            )}
            {notes.get(s.plan.site_id) && <div class="note">{notes.get(s.plan.site_id)}</div>}
            {mayConfirm && !s.entry && s.plan.end_time <= nowHm && <ConfirmBox lang={lang} s={s} />}
          </div>
        ))}
        {pastToConfirm.length > 0 && (
          <>
            <div class="today">
              <h2>{t(lang, 'confirm_open')}</h2>
            </div>
            {/* mehrere offene Tage auf einmal bestätigen (Rundgang 13.12.) */}
            {pastToConfirm.length > 1 && (
              <form
                method="post"
                action="/m/bestaetigen-alle"
                class="bulk-ok"
                data-net
                onsubmit={`return confirm(${JSON.stringify(t(lang, 'confirm_all_q', { n: pastToConfirm.length }))})`}
              >
                {pastToConfirm.map((s) => (
                  <input type="hidden" name="item" value={`${s.plan.id}|${s.date}`} />
                ))}
                <button class="big go">✓ {t(lang, 'confirm_all', { n: pastToConfirm.length })}</button>
              </form>
            )}
            {pastToConfirm.map((s) => (
              <div class="shift open">
                <div class="w">
                  <span>
                    {dayLabel(lang, s.date)} · {s.plan.start_time}–{s.plan.end_time}
                  </span>
                </div>
                <div class="s">{s.plan.site_name}</div>
                <ConfirmBox lang={lang} s={s} />
              </div>
            ))}
          </>
        )}
        <PushCard
          save="/m/push/abo"
          on={t(lang, 'push_on')}
          done={t(lang, 'push_done')}
          blocked={t(lang, 'push_blocked')}
          later={t(lang, 'sheet_later')}
          hide={t(lang, 'hide_btn')}
        />
        <script
          dangerouslySetInnerHTML={{
            __html: tourJs(
              'vd_tour_m',
              [
                { sel: '.shift', text: t(lang, 'tour_1') },
                { sel: 'details.cfm', text: t(lang, 'tour_2') },
                { sel: 'summary.fab', text: t(lang, 'tour_3') },
                { sel: '.tabbar', text: t(lang, 'tour_4') },
                { sel: '.langbtn', text: t(lang, 'tour_lang') },
                { sel: 'header .avatar', text: t(lang, 'tour_5') },
              ],
              { next: t(lang, 'tour_next'), skip: t(lang, 'tour_skip'), done: t(lang, 'tour_done') },
            ),
          }}
        />
        <div class="card" id="install" hidden>
          <button type="button" class="big sec" hidden>
            {t(lang, 'install')}
          </button>
          <p class="hint ios" hidden>
            {t(lang, 'install')}: {t(lang, 'install_ios')}
          </p>
          <button type="button" class="link inst-later" style="width:100%;padding:10px;color:var(--mut)">
            {t(lang, 'hide_btn')}
          </button>
        </div>
      </>,
    );
  });

  // Seiten hinter der Anmeldung
  const requireMe = async (c: Context<AppEnv>) => {
    const me = await loadMe(c);
    if (!me) {
      const lang = langOf(c);
      return {
        me: null,
        res: c.redirect(
          `/m?next=${encodeURIComponent(c.req.path)}&fehler=${encodeURIComponent(t(lang, 'e_session'))}`,
          303,
        ),
      };
    }
    return { me, res: null };
  };

  // QR-Code am Objekt
  /** Einsatzort-Notizen des Kunden je Objekt (Kunde → Zusatzinformationen). */
  const siteNotes = async (ids: string[]) => {
    const rows = ids.length
      ? await sql<{ id: string; site_notes: string | null }[]>`
          select s.id, c.site_notes from app.sites s join app.customers c on c.id = s.customer_id
           where s.id in ${sql([...new Set(ids)])}`
      : [];
    return new Map(rows.filter((r) => r.site_notes).map((r) => [r.id, r.site_notes!] as const));
  };

  app.get('/m/o/:token{[0-9a-f]{32}}', async (c) => {
    const { me, res } = await requireMe(c);
    if (!me) return res!;
    const lang = langOf(c, me);
    const [site] = await sql<
      { id: string; name: string }[]
    >`select id, name from app.sites where clock_token = ${c.req.param('token')} and active`;
    if (!site) return back(c, '/m', { fehler: t(lang, 'e_unknown_site') });
    const running = await runningEntry(sql, me.id);
    return render(
      c,
      lang,
      me,
      <>
        <h1>{site.name}</h1>
        {(await siteNotes([site.id])).get(site.id) && (
          <div class="card note">{(await siteNotes([site.id])).get(site.id)}</div>
        )}
        <ClockCard
          lang={lang}
          me={me}
          running={running}
          siteId={site.id}
          viaQr
          token={c.req.param('token')}
          autostart={c.req.query('start') === '1' && !running}
          geo={await geoCheckEnabled(sql)}
        />
        <a class="big sec" href="/m">
          {t(lang, 'back')}
        </a>
      </>,
    );
  });

  // Gerät mit QR-Etikett gescannt (Stufe 1, Ahmed 19.10.): Standort melden, defekt melden
  app.get('/m/g/:token{[0-9a-f]{32}}', async (c) => {
    const { me, res } = await requireMe(c);
    if (!me) return res!;
    const lang = langOf(c, me);
    const d = await deviceByToken(sql, c.req.param('token'));
    if (!d || !d.active) return back(c, '/m', { fehler: t(lang, 'dev_unknown') });
    const [last] = await deviceEvents(sql, d.id, 1);
    const sites: ScanSite[] = me.sites.map((s) => ({ id: s.id, name: s.name, site_no: s.site_no }));
    if (d.site_id && !sites.some((s) => s.id === d.site_id))
      sites.unshift({ id: d.site_id, name: d.site_name ?? '', site_no: d.site_no ?? '' });
    const [today] = await sql<{ site_id: string }[]>`
      select p.site_id from app.shift_plans p
       where p.employee_id = ${me.id} and p.weekday = extract(isodow from (now() at time zone 'Europe/Berlin'))::int
         and p.valid_from <= (now() at time zone 'Europe/Berlin')::date
         and (p.valid_until is null or p.valid_until >= (now() at time zone 'Europe/Berlin')::date)
       order by p.start_time limit 1`;
    return render(
      c,
      lang,
      me,
      <DeviceScanForm
        action={`/m/g/${d.qr_token}`}
        formId={randomUUID()}
        device={d}
        sites={sites}
        preSite={today?.site_id ?? d.site_id}
        last={lastSeenText(last)}
        L={(k) => t(lang, k)}
      />,
    );
  });

  app.post('/m/g/:token{[0-9a-f]{32}}', async (c) => {
    const { me, res } = await requireMe(c);
    if (!me) return res!;
    const lang = langOf(c, me);
    const token = c.req.param('token');
    return guard(c, lang, `/m/g/${token}`, async () => {
      const d = await deviceByToken(sql, token);
      if (!d || !d.active) throw new BusinessError(t(lang, 'dev_unknown'));
      const b = await c.req.parseBody();
      const formId = typeof b.form_id === 'string' && /^[0-9a-f-]{36}$/.test(b.form_id) ? b.form_id : null;
      if (!formId) throw new BusinessError('Formular ungültig – bitte neu laden');
      const siteId = typeof b.site_id === 'string' && b.site_id ? b.site_id : null;
      if (siteId && siteId !== d.site_id && !me.sites.some((s) => s.id === siteId))
        throw new BusinessError(t(lang, 'e_unknown_site'));
      const f = b.foto instanceof File && b.foto.size > 0 ? b.foto : null;
      await recordDeviceScan(
        sql,
        { dir: deps.env.FILES_DIR, maxBytes: deps.env.UPLOAD_MAX_BYTES },
        {
          id: formId,
          deviceId: d.id,
          action: String(b.action ?? ''),
          siteId,
          note: typeof b.note === 'string' ? b.note : null,
          pos: posFromForm(b),
          photo: f ? { data: new Uint8Array(await f.arrayBuffer()), name: f.name, type: f.type } : null,
          by: `${me.first_name} ${me.last_name}`,
          employeeId: me.id,
          actor: `m:${me.personnel_no}`,
        },
      );
      return back(c, '/m', { ok: t(lang, 'dev_saved') });
    });
  });

  app.post('/m/ein', async (c) => {
    const { me, res } = await requireMe(c);
    if (!me) return res!;
    const lang = langOf(c, me);
    const b = await c.req.parseBody();
    const ref = c.req.header('referer');
    const from = ref ? new URL(ref).pathname : '/m';
    return guard(c, lang, from, async () => {
      const id = typeof b.id === 'string' && /^[0-9a-f-]{36}$/.test(b.id) ? b.id : randomUUID();
      let siteId = String(b.site_id ?? '');
      if (me.timeMode === 'bestaetigen') throw new BusinessError(t(lang, 'confirm_open'));
      if (me.timeMode === 'qr') {
        const [s] = await sql<{ id: string }[]>`
          select id from app.sites where clock_token = ${String(b.token ?? '')} and active`;
        if (!s) throw new BusinessError(t(lang, 'qr_required'));
        siteId = s.id;
      }
      await clockIn(sql, {
        id,
        employeeId: me.id,
        siteId,
        viaQr: b.qr === '1',
        actor: `m:${me.personnel_no}`,
        geo: geoOf(b),
      });
      const e = await runningEntry(sql, me.id);
      return back(c, '/m', { ok: t(lang, 'msg_in', { time: clock(e?.start_at ?? new Date()) }) });
    });
  });

  app.post('/m/aus', async (c) => {
    const { me, res } = await requireMe(c);
    if (!me) return res!;
    const lang = langOf(c, me);
    const b = await c.req.parseBody();
    return guard(c, lang, '/m', async () => {
      await clockOut(sql, {
        employeeId: me.id,
        // ohne Angabe: automatische bzw. vorher in der App geänderte Pause
        breakMinutes:
          typeof b.break_minutes === 'string' && b.break_minutes.trim() !== ''
            ? Number(b.break_minutes) || 0
            : null,
        actor: `m:${me.personnel_no}`,
        geo: geoOf(b),
      });
      const today = await listEntries(sql, {
        employeeId: me.id,
        from: todayBerlin(),
        to: todayBerlin(),
        status: ['erfasst', 'freigegeben'],
      });
      return back(c, '/m', {
        ok: t(lang, 'msg_out', { dur: hm(today.reduce((s, e) => s + netMinutes(e), 0)) }),
      });
    });
  });

  // ---------------------------------------------------------------- Kalender

  app.get('/m/kalender', async (c) => {
    const { me, res } = await requireMe(c);
    if (!me) return res!;
    const lang = langOf(c, me);
    const today = todayBerlin();
    const q = c.req.query('tag');
    const sel = q && /^\d{4}-\d{2}-\d{2}$/.test(q) ? q : today;
    const first = `${today.slice(0, 7)}-01`;
    const months = [first.slice(0, 7), addDays(addDays(first, 32).slice(0, 8) + '01', 0).slice(0, 7)];
    const end = addDays(`${addDays(`${months[1]}-01`, 32).slice(0, 7)}-01`, -1);
    const [shifts, entries] = await Promise.all([
      plannedShifts(sql, { from: first, to: end, employeeId: me.id }),
      listEntries(sql, { employeeId: me.id, from: first, to: end }),
    ]);
    const wd = Array.from({ length: 7 }, (_, i) =>
      new Date(Date.UTC(2026, 9, 5 + i)).toLocaleDateString(LOCALE[lang], {
        timeZone: 'UTC',
        weekday: 'short',
      }),
    );
    const daySel = shifts.filter((x) => x.date === sel);
    const nowHm = new Date().toLocaleTimeString('de-DE', {
      timeZone: 'Europe/Berlin',
      hour: '2-digit',
      minute: '2-digit',
    });
    return render(
      c,
      lang,
      me,
      <>
        <h1>{t(lang, 'nav_calendar')}</h1>
        <h2>{dayLabel(lang, sel)}</h2>
        {daySel.length === 0 && <div class="card mut">{t(lang, 'cal_none')}</div>}
        {daySel.map((s2) => (
          <div class={`shift${s2.entry ? ' done' : ''}`}>
            <div class="w">
              <span>
                {s2.plan.start_time}–{s2.plan.end_time}
              </span>
              {s2.entry ? (
                <b>✓ {t(lang, `st_${s2.entry.status}`)}</b>
              ) : s2.absence ? (
                <b style="color:#b45309">{t(lang, s2.absence)}</b>
              ) : s2.holiday ? (
                <b style="color:#1d5fa8">{t(lang, 'holiday_free')}</b>
              ) : null}
            </div>
            <div class="s">{s2.plan.site_name}</div>
            {!s2.entry &&
              !s2.absence &&
              !s2.holiday &&
              sel >= addDays(today, -7) &&
              (sel < today || (sel === today && s2.plan.end_time <= nowHm)) && (
                <ConfirmBox lang={lang} s={s2} />
              )}
          </div>
        ))}
        {months.map((m) => {
          const ms = shifts.filter((x) => x.date.startsWith(m) && !(x.holiday && !x.entry));
          const free = shifts.filter((x) => x.date.startsWith(m) && x.holiday);
          const me2 = entries.filter(
            (e) => e.work_date.startsWith(m) && e.status !== 'abgelehnt' && e.end_at,
          );
          const startDow = (new Date(`${m}-01T12:00:00Z`).getUTCDay() + 6) % 7;
          const days = Number(addDays(`${addDays(`${m}-01`, 32).slice(0, 7)}-01`, -1).slice(8));
          return (
            <div class="cal">
              <div class="cal-h">
                <b>{monthName(lang, m).split(' ')[0]}</b>
                <div class="stats">
                  <span>
                    <Ic n="watch" />
                    {ms.filter((x) => x.entry).length} / {ms.length}
                  </span>
                  <span>
                    <Ic n="clock" />
                    {hm(me2.reduce((a, e) => a + netMinutes(e), 0))}h
                  </span>
                  <span>
                    <Ic n="coffee" />
                    {hm(me2.reduce((a, e) => a + e.break_minutes, 0))}h
                  </span>
                </div>
              </div>
              <div class="cal-g">
                {wd.map((w) => (
                  <div class="wd">{w}</div>
                ))}
                {Array.from({ length: startDow }, () => (
                  <div />
                ))}
                {Array.from({ length: days }, (_, i) => {
                  const d = `${m}-${String(i + 1).padStart(2, '0')}`;
                  const ds = ms.filter((x) => x.date === d);
                  const cls = [
                    ds.length
                      ? ds.some((x) => x.absence)
                        ? 'abs'
                        : ds.every((x) => x.entry)
                          ? 'done'
                          : 'has'
                      : '',
                    d === today ? 'today' : '',
                    d === sel ? 'sel' : '',
                    free.some((x) => x.date === d) ? 'hol' : '',
                  ]
                    .filter(Boolean)
                    .join(' ');
                  return (
                    <a href={`/m/kalender?tag=${d}`} class={cls}>
                      {i + 1}
                      <span class="dt" />
                    </a>
                  );
                })}
              </div>
            </div>
          );
        })}
        {/* Legende der Punkte (Rundgang 13.12.) */}
        <div class="legend">
          <span>
            <i style="background:#c9b3bb" />
            {t(lang, 'leg_planned')}
          </span>
          <span>
            <i style="background:#15803d" />
            {t(lang, 'leg_done')}
          </span>
          <span>
            <i style="background:#d39b1c" />
            {t(lang, 'leg_absent')}
          </span>
          <span style="color:#2b6cb0">{t(lang, 'leg_holiday')}</span>
        </div>
      </>,
    );
  });

  // ---------------------------------------------------------------- Stundenzettel

  app.get('/m/stundenzettel', async (c) => {
    const { me, res } = await requireMe(c);
    if (!me) return res!;
    const lang = langOf(c, me);
    const q = c.req.query('monat');
    const today = todayBerlin();
    // „Zeiten“ zeigt die eigenen Zeiten des Monats (Rundgang 13.12.); ohne Angabe der laufende Monat
    const month = q && /^\d{4}-\d{2}$/.test(q) && q <= today.slice(0, 7) ? q : today.slice(0, 7);
    const [sheet, sig, monthEntries] = await Promise.all([
      timesheet(sql, me.id, month),
      latestSignature(sql, me.id, month),
      listEntries(sql, { employeeId: me.id, from: `${month}-01`, to: addDays(`${month}-28`, 4) }),
    ]);
    const signedNow = sig?.sheet_hash === sheet.hash;
    const tt = sheet.totals;
    // erst ab dem letzten Tag des Monats unterschreiben (Ahmed 15.10.)
    const complete = month < today.slice(0, 7) || monthToSign(today) === month;
    const hasData = sheet.rows.some((r) => r.workMinutes || r.absenceMinutes);
    const first = c.req.query('zuerst') === '1' && !signedNow && complete && hasData;
    // Nachträge mit Stand (wartet auf Freigabe / abgelehnt) – sonst sahen Mitarbeitende nicht, was daraus wurde
    const pending = monthEntries.filter(
      (e) => e.work_date.startsWith(month) && e.source === 'nachtrag' && e.status !== 'freigegeben',
    );
    const shiftMonth = (m: string, d: number) => {
      const [y, mm] = m.split('-').map(Number) as [number, number];
      const dt = new Date(Date.UTC(y, mm - 1 + d, 1));
      return dt.toISOString().slice(0, 7);
    };
    const prev = shiftMonth(month, -1);
    const next = shiftMonth(month, 1);
    return render(
      c,
      lang,
      me,
      <>
        {first ? (
          <h1>{t(lang, 'sheet_title', { month: monthName(lang, month) })}</h1>
        ) : (
          <>
            <h1>{t(lang, 'times_title')}</h1>
            <div class="mnav">
              <a href={`/m/stundenzettel?monat=${prev}`} aria-label={t(lang, 'month_prev')}>
                ‹
              </a>
              <b>{monthName(lang, month)}</b>
              {next <= today.slice(0, 7) ? (
                <a href={`/m/stundenzettel?monat=${next}`} aria-label={t(lang, 'month_next')}>
                  ›
                </a>
              ) : (
                <span style="width:44px" />
              )}
            </div>
          </>
        )}
        {pending.length > 0 && (
          <div class="card">
            <h2>{t(lang, 'nt_title')}</h2>
            {pending.map((e) => (
              <div class="tl">
                <div>
                  {dayLabel(lang, e.work_date)}
                  <div class="small mut">
                    {e.site_name} · {clock(e.start_at)}–{clock(e.end_at)}
                  </div>
                </div>
                <div class="r">
                  <span class={`pill ${e.status === 'beantragt' ? 'warn' : 'err'}`}>
                    {t(lang, e.status === 'beantragt' ? 'nt_wait' : 'nt_rejected')}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
        {first && (
          <div class="card note" style="font-size:17px">
            <b>{t(lang, 'sheet_must', { month: monthName(lang, month) })}</b>
          </div>
        )}
        <div class="card">
          {!hasData && <div class="mut">{t(lang, 'no_times_month')}</div>}
          {sheet.rows
            .filter((r) => r.workMinutes || r.absenceMinutes || r.start)
            .map((r) => (
              <div class="row">
                <div>
                  {dayLabel(lang, r.date)}
                  <div class="small mut">
                    {r.site ?? ''}
                    {r.start && ` · ${r.start}–${r.end ?? '…'}`}
                    {r.breakFrom && ` · ${t(lang, 'col_break')} ${r.breakFrom}–${r.breakTo}`}
                    {r.absence && ` · ${t(lang, r.absence)}`}
                  </div>
                </div>
                <div class="r">
                  {hm(r.workMinutes || r.absenceMinutes)} {t(lang, 'col_hours')}
                </div>
              </div>
            ))}
          <div class="row">
            <div>{t(lang, 'sum_work')}</div>
            <div class="r">
              <b>{hm(tt.work)}</b>
            </div>
          </div>
          {tt.vacation > 0 && (
            <div class="row">
              <div>{t(lang, 'sum_vac')}</div>
              <div class="r">{hm(tt.vacation)}</div>
            </div>
          )}
          {tt.sick > 0 && (
            <div class="row">
              <div>{t(lang, 'sum_sick')}</div>
              <div class="r">{hm(tt.sick)}</div>
            </div>
          )}
          {tt.unpaid > 0 && (
            <div class="row">
              <div>{t(lang, 'sum_unpaid')}</div>
              <div class="r">{hm(tt.unpaid)}</div>
            </div>
          )}
          <div class="row">
            <div>
              <b>{t(lang, 'sum_paid')}</b>
            </div>
            <div class="r">
              <b>{hm(tt.paid)}</b>
            </div>
          </div>
        </div>
        {signedNow ? (
          <div class="card run">
            <b>
              ✓{' '}
              {t(lang, 'sheet_signed', {
                date: sig!.signed_at.toLocaleString(LOCALE[lang], {
                  timeZone: 'Europe/Berlin',
                  dateStyle: 'medium',
                  timeStyle: 'short',
                }),
              })}
            </b>
          </div>
        ) : !hasData ? null : !complete ? (
          <p class="hint">{t(lang, 'sheet_from')}</p>
        ) : (
          <form method="post" action={`/m/stundenzettel?monat=${month}`} class="card">
            {sig && (
              <p class="hint" style="color:var(--err)">
                {t(lang, 'sheet_changed')}
              </p>
            )}
            <div class="chk">
              <input type="checkbox" id="ok" name="read" value="1" required />
              <label for="ok">{t(lang, 'sheet_confirm')}</label>
            </div>
            <label>{t(lang, 'doc_sign_here')}</label>
            <canvas id="sig" class="sig"></canvas>
            <input type="hidden" id="sig-png" name="png" />
            <p class="hint" id="sig-hint" style="color:var(--err)" hidden>
              {t(lang, 'e_signature')}
            </p>
            <div class="two" style="margin-top:12px">
              <button type="button" class="big sec" id="sig-clear">
                {t(lang, 'doc_clear')}
              </button>
              <button class="big go">{t(lang, 'doc_sign_btn')}</button>
            </div>
          </form>
        )}
        {first ? (
          <form method="post" action="/m/stundenzettel/spaeter" style="margin:0">
            <button class="link" style="width:100%;padding:12px;color:var(--mut)">
              {t(lang, 'sheet_later')}
            </button>
          </form>
        ) : (
          <a class="big sec" href="/m">
            {t(lang, 'back')}
          </a>
        )}
        {!signedNow && complete && hasData && <script dangerouslySetInnerHTML={{ __html: SIGN_JS }} />}
      </>,
      { full: first },
    );
  });

  app.post('/m/stundenzettel/spaeter', (c) => {
    setCookie(c, 'm_sheet_later', todayBerlin(), {
      path: '/m',
      maxAge: 86400,
      sameSite: 'Lax',
      secure,
      httpOnly: true,
    });
    return c.redirect('/m', 303);
  });

  app.post('/m/stundenzettel', async (c) => {
    const { me, res } = await requireMe(c);
    if (!me) return res!;
    const lang = langOf(c, me);
    const q = c.req.query('monat') ?? '';
    const month = /^\d{4}-\d{2}$/.test(q) ? q : monthToSign();
    const b = await c.req.parseBody();
    return guard(c, lang, `/m/stundenzettel?monat=${month}`, async () => {
      const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(b.png ?? ''));
      if (!m) throw new BusinessError('Unterschrift fehlt', 'signature');
      await signTimesheet(deps, {
        employeeId: me.id,
        month,
        png: new Uint8Array(Buffer.from(m[1]!, 'base64')),
        confirmed: b.read === '1',
        ip: c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ?? null,
        userAgent: c.req.header('user-agent') ?? null,
      });
      return back(c, `/m/stundenzettel?monat=${month}`, { ok: t(lang, 'msg_sheet_signed') });
    });
  });

  app.post('/m/pause', async (c) => {
    const { me, res } = await requireMe(c);
    if (!me) return res!;
    const lang = langOf(c, me);
    const b = await c.req.parseBody();
    return guard(c, lang, '/m', async () => {
      await setRunningBreak(sql, {
        employeeId: me.id,
        start: String(b.start ?? ''),
        minutes: Number(b.minutes ?? 0) || 0,
        actor: `m:${me.personnel_no}`,
      });
      return back(c, '/m', { ok: t(lang, 'msg_break') });
    });
  });

  app.post('/m/bestaetigen', async (c) => {
    const { me, res } = await requireMe(c);
    if (!me) return res!;
    const lang = langOf(c, me);
    const b = await c.req.parseBody();
    return guard(c, lang, '/m', async () => {
      if (b.adjust === '1') {
        await requestCorrection(sql, {
          id: typeof b.id === 'string' && /^[0-9a-f-]{36}$/.test(b.id) ? b.id : randomUUID(),
          employeeId: me.id,
          siteId: String(b.site_id ?? ''),
          date: String(b.date ?? ''),
          start: String(b.start ?? ''),
          end: String(b.end ?? ''),
          breakMinutes: Number(b.break_minutes ?? 0) || 0,
          reason: 'Zeit beim Bestätigen angepasst (App)',
          actor: `m:${me.personnel_no}`,
        });
        return back(c, '/m', { ok: t(lang, 'msg_sent') });
      }
      await confirmPlanned(sql, {
        employeeId: me.id,
        planId: String(b.plan_id ?? ''),
        date: String(b.date ?? ''),
        confirmed: b.confirm === '1',
        actor: `m:${me.personnel_no}`,
      });
      return back(c, '/m', { ok: t(lang, 'msg_confirmed') });
    });
  });

  // Mehrere offene Tage auf einmal bestätigen (Rundgang 13.12.): jeder Tag wie „Ja, stimmt“, Fehler je Tag gesammelt
  app.post('/m/bestaetigen-alle', async (c) => {
    const { me, res } = await requireMe(c);
    if (!me) return res!;
    const lang = langOf(c, me);
    const b = await c.req.parseBody({ all: true });
    const items = ([] as unknown[])
      .concat(b.item ?? [])
      .map(String)
      .slice(0, 40);
    let ok = 0;
    const errs: string[] = [];
    for (const it of items) {
      const [planId, date] = it.split('|');
      if (!planId || !date || !/^[0-9a-f-]{36}$/.test(planId) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      try {
        await confirmPlanned(sql, {
          employeeId: me.id,
          planId,
          date,
          confirmed: true,
          actor: `m:${me.personnel_no}`,
        });
        ok++;
      } catch (err) {
        if (!(err instanceof BusinessError)) throw err;
        errs.push(
          `${dayLabel(lang, date)}: ${err.code ? t(lang, `e_${err.code}`, err.params) : err.message}`,
        );
      }
    }
    return back(c, '/m', {
      ...(ok ? { ok: t(lang, 'msg_confirmed_n', { n: ok }) } : {}),
      ...(errs.length ? { fehler: errs.join(' · ') } : {}),
    });
  });

  // ---------------------------------------------------------------- Nachtrag

  // Nachtragen nur noch über die Objektleitung (Ahmed 15.10.) – in der App „Zeit anpassen“ am Einsatz
  app.get('/m/nachtrag', (c) => c.redirect('/m'));

  app.post('/m/nachtrag', (c) => c.redirect('/m', 303));

  // ---------------------------------------------------------------- Abwesenheit

  app.get('/m/abwesenheit', async (c) => {
    const { me, res } = await requireMe(c);
    if (!me) return res!;
    const lang = langOf(c, me);
    const year = Number(todayBerlin().slice(0, 4));
    const [bal, list] = await Promise.all([
      leaveBalance(sql, me.id, year),
      listAbsences(sql, { employeeId: me.id, from: `${year - 1}-12-01` }),
    ]);
    return render(
      c,
      lang,
      me,
      <>
        <h1>{t(lang, 'leave_title')}</h1>
        <div class="card">
          {bal.rest < 0
            ? t(lang, 'leave_rest_neg', { year, n: String(-bal.rest).replace('.', ',') })
            : t(lang, 'leave_rest', { year, n: String(bal.rest).replace('.', ',') })}
        </div>
        {/* Krank nur noch über „Krank melden“ (Rundgang 13.12.: war doppelt) */}
        <a class="big sec" href="/m/krank" style="color:#B42323;min-height:48px;font-size:16px">
          {t(lang, 'sick_report')} →
        </a>
        <form
          method="post"
          action="/m/abwesenheit"
          class="card"
          data-net
          id="lv-form"
          data-rest={String(bal.rest)}
        >
          <input type="hidden" name="id" value={randomUUID()} />
          <label>{t(lang, 'kind')}</label>
          <div class="kchips" role="radiogroup">
            {(Object.keys(ABSENCE_LABEL) as AbsenceKind[])
              .filter((k) => k !== 'krank')
              .map((k, i) => (
                <label>
                  <input type="radio" name="kind" value={k} checked={i === 0} />
                  <span>{t(lang, k)}</span>
                </label>
              ))}
          </div>
          <div class="two">
            <div>
              <label for="from">{t(lang, 'from')}</label>
              <input id="from" type="date" name="start" required />
            </div>
            <div>
              <label for="to">{t(lang, 'to')}</label>
              <input id="to" type="date" name="end" required />
            </div>
          </div>
          <div class="chk">
            <input type="checkbox" id="half" name="half_day" value="1" />
            <label for="half">{t(lang, 'half_day')}</label>
          </div>
          <p class="lv-cost" id="lv-cost" hidden />
          <div style="height:14px" />
          <button class="big go">{t(lang, 'send')}</button>
        </form>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){var f=document.getElementById('lv-form');if(!f)return;var o=document.getElementById('lv-cost'),seq=0;
var T=${JSON.stringify({
              cost: t(lang, 'leave_cost', { n: '{n}', rest: '{rest}' }),
              neg: t(lang, 'leave_cost_neg', { n: '{n}', rest: '{rest}' }),
            })};
function u(){var k=(f.querySelector('input[name=kind]:checked')||{}).value,a=f.start.value,b=f.end.value||a,h=f.half_day.checked?1:0;
if(k!=='urlaub'||!a){o.hidden=true;return}var my=++seq;
fetch('/m/abwesenheit/tage?von='+a+'&bis='+b+'&halb='+h,{credentials:'same-origin'}).then(function(r){return r.json()}).then(function(d){if(my!==seq)return;
var rest=Number(f.dataset.rest)-d.days;var fmt=function(n){return String(n).replace('.',',')};
o.textContent=(rest<0?T.neg:T.cost).replace('{n}',fmt(d.days)).replace('{rest}',fmt(rest<0?-rest:rest));o.className='lv-cost'+(rest<0?' bad':'');o.hidden=false}).catch(function(){o.hidden=true})}
f.addEventListener('change',u);f.addEventListener('input',u);})();`,
          }}
        />
        <div class="card">
          <h2>{t(lang, 'my_absences')}</h2>
          {list.length === 0 && <div class="mut">{t(lang, 'none')}</div>}
          {list.map((a) => (
            <div class="row">
              <div>
                {t(lang, a.kind)}
                <div class="small mut">
                  {dayLabel(lang, a.start_date)} – {dayLabel(lang, a.end_date)}
                </div>
              </div>
              <div class="r">
                <span
                  class={`pill ${a.status === 'genehmigt' ? 'ok' : a.status === 'beantragt' ? 'warn' : 'err'}`}
                >
                  {t(lang, `ab_${a.status}`)}
                </span>
                {a.status === 'beantragt' && (
                  <form
                    method="post"
                    action={`/m/abwesenheit/${a.id}/zurueck`}
                    onsubmit={`return confirm(${JSON.stringify(t(lang, 'abs_withdraw_q'))})`}
                    style="margin-top:6px"
                  >
                    <button class="link">{t(lang, 'abs_withdraw')}</button>
                  </form>
                )}
              </div>
            </div>
          ))}
        </div>
        <a class="big sec" href="/m">
          {t(lang, 'back')}
        </a>
      </>,
    );
  });

  // Urlaubstage eines Zeitraums für die Anzeige „kostet n Urlaubstage“ (Rundgang 13.12.)
  app.get('/m/abwesenheit/tage', async (c) => {
    const me = await loadMe(c);
    if (!me) return c.json({ days: 0 }, 401);
    const von = c.req.query('von') ?? '';
    const bis = c.req.query('bis') ?? von;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(von) || !/^\d{4}-\d{2}-\d{2}$/.test(bis)) return c.json({ days: 0 });
    const days = await leaveDaysOf(sql, me.id, von, bis, c.req.query('halb') === '1');
    return c.json({ days });
  });

  app.post('/m/abwesenheit', async (c) => {
    const { me, res } = await requireMe(c);
    if (!me) return res!;
    const lang = langOf(c, me);
    const b = await c.req.parseBody();
    return guard(c, lang, '/m/abwesenheit', async () => {
      const kind = String(b.kind) as AbsenceKind;
      if (!(kind in ABSENCE_LABEL)) throw new BusinessError('Art ungültig', 'bad_range');
      await requestAbsence(sql, {
        id: typeof b.id === 'string' && /^[0-9a-f-]{36}$/.test(b.id) ? b.id : randomUUID(),
        employeeId: me.id,
        kind,
        start: String(b.start ?? ''),
        end: String(b.end ?? ''),
        halfDay: b.half_day === '1',
        note: null,
        actor: `m:${me.personnel_no}`,
        appliedOn: todayBerlin(), // Antrag in der App = heute gestellt
      });
      return back(c, '/m/abwesenheit', { ok: t(lang, 'msg_absence') });
    });
  });

  // ---- Krank melden (Ahmed 13.11., Vorbild Blink): sofort eingetragen, Objektleitung bekommt „Vertretung einplanen“
  app.get('/m/krank', async (c) => {
    const { me, res } = await requireMe(c);
    if (!me) return res!;
    const lang = langOf(c, me);
    const today = todayBerlin();
    const from = /^\d{4}-\d{2}-\d{2}$/.test(c.req.query('von') ?? '') ? c.req.query('von')! : today;
    const to0 = /^\d{4}-\d{2}-\d{2}$/.test(c.req.query('bis') ?? '') ? c.req.query('bis')! : from;
    const to = to0 < from ? from : to0;
    const shifts = (await plannedShifts(sql, { from, to, employeeId: me.id })).filter((x) => !x.holiday);
    return render(
      c,
      lang,
      me,
      <>
        <h1>{t(lang, 'sick_report')}</h1>
        <form method="get" action="/m/krank" class="card">
          <div class="two">
            <div>
              <label for="von">{t(lang, 'sick_from')}</label>
              <input id="von" type="date" name="von" value={from} onchange="this.form.submit()" />
            </div>
            <div>
              <label for="bis">{t(lang, 'sick_until')}</label>
              <input id="bis" type="date" name="bis" value={to} min={from} onchange="this.form.submit()" />
            </div>
          </div>
        </form>
        <div class="card">
          <h2>{t(lang, 'sick_shifts')}</h2>
          {shifts.length === 0 && <div class="mut">{t(lang, 'sick_no_shifts')}</div>}
          {shifts.map((x) => (
            <div class="row">
              <div>
                {dayLabel(lang, x.date)} · {x.plan.start_time.slice(0, 5)}–{x.plan.end_time.slice(0, 5)}
                <div class="small mut">{x.plan.site_name}</div>
              </div>
            </div>
          ))}
        </div>
        <form method="post" action="/m/krank" class="card" data-net>
          <input type="hidden" name="id" value={randomUUID()} />
          <input type="hidden" name="start" value={from} />
          <input type="hidden" name="end" value={to} />
          <label for="note">{t(lang, 'sick_note')}</label>
          <textarea id="note" name="note" rows={2} maxlength={300} />
          <p class="hint">{t(lang, 'sick_info')}</p>
          <button class="big go">{t(lang, 'sick_send')}</button>
        </form>
        <a class="big sec" href="/m">
          {t(lang, 'back')}
        </a>
      </>,
    );
  });

  app.post('/m/krank', async (c) => {
    const { me, res } = await requireMe(c);
    if (!me) return res!;
    const lang = langOf(c, me);
    const b = await c.req.parseBody();
    return guard(c, lang, '/m/krank', async () => {
      const id = typeof b.id === 'string' && /^[0-9a-f-]{36}$/.test(b.id) ? b.id : randomUUID();
      const start = String(b.start ?? '');
      const end = String(b.end ?? '');
      const note = typeof b.note === 'string' && b.note.trim() ? b.note.trim().slice(0, 300) : null;
      const [had] = await sql`select 1 from app.absences where id = ${id}`;
      if (!had)
        await requestAbsence(sql, {
          id,
          employeeId: me.id,
          kind: 'krank',
          start,
          end,
          halfDay: false,
          note,
          actor: `m:${me.personnel_no}`,
          approved: true, // Krankmeldung braucht keine Genehmigung
          replaceVacation: true, // § 9 BUrlG: Krankheit zählt nicht als Urlaub
          appliedOn: todayBerlin(),
        });
      // je betroffenem Objekt eine Aufgabe „Vertretung einplanen“ für die Objektleitung (feste ID, nichts doppelt)
      const shifts = (await plannedShifts(sql, { from: start, to: end, employeeId: me.id })).filter(
        (x) => !x.holiday,
      );
      const bySite = new Map<string, { name: string; days: string[] }>();
      for (const x of shifts) {
        const cur = bySite.get(x.plan.site_id) ?? { name: x.plan.site_name, days: [] };
        cur.days.push(x.date);
        bySite.set(x.plan.site_id, cur);
      }
      const de = (d: string) => d.split('-').reverse().slice(0, 2).join('.') + '.';
      for (const [siteId, v] of bySite) {
        await sql`
          insert into app.tasks (id, title, description, due_date, assignee, entity_type, entity_id, created_by)
          select md5(${`krank:${id}:${siteId}`})::uuid,
                 ${`Vertretung einplanen: ${me.first_name} ${me.last_name} krank (${v.name})`},
                 ${`Einsätze: ${v.days.map(de).join(', ')}${note ? `\nNachricht: ${note}` : ''}`},
                 ${v.days[0]!}::date, a.login, 'site', ${siteId}, ${`m:${me.personnel_no}`}
            from app.sites s left join app.user_accounts a on a.id = s.manager_user_id where s.id = ${siteId}
          on conflict (id) do nothing`;
      }
      return back(c, '/m', { ok: t(lang, 'msg_sick') });
    });
  });

  // ---- Problem melden: Ticket am Objekt für die Objektleitung (Material fehlt, Gerät defekt …)
  app.get('/m/problem', async (c) => {
    const { me, res } = await requireMe(c);
    if (!me) return res!;
    const lang = langOf(c, me);
    // eigene Meldungen der letzten 60 Tage mit Stand (Rundgang 13.12.)
    const mine = await sql<
      { number: string; title: string; status: string; site_name: string; day: string }[]
    >`select t.number, t.title, t.status::text as status, s.name as site_name,
             to_char(t.created_at at time zone 'Europe/Berlin', 'YYYY-MM-DD') as day
        from app.site_tickets t join app.sites s on s.id = t.site_id
       where t.created_by = ${`m:${me.personnel_no}`} and t.created_at > now() - interval '60 days'
       order by t.created_at desc limit 20`;
    return render(
      c,
      lang,
      me,
      <>
        <h1>{t(lang, 'problem_report')}</h1>
        {/* ohne data-net: Fotos gehen mit (Rundgang 13.12.) */}
        <form method="post" action="/m/problem" class="card" enctype="multipart/form-data">
          <input type="hidden" name="id" value={randomUUID()} />
          <label for="site">{t(lang, 'problem_site')}</label>
          <select id="site" name="site_id" required>
            {me.sites.map((x) => (
              <option value={x.id}>
                {x.name} ({x.site_no})
              </option>
            ))}
          </select>
          <label for="what" style="margin-top:10px">
            {t(lang, 'problem_what')}
          </label>
          <textarea
            id="what"
            name="text"
            rows={3}
            maxlength={500}
            required
            placeholder={t(lang, 'problem_ph')}
          />
          {/* das echte Feld liegt unsichtbar über der Fläche (sonst englischer „Choose Files“-Knopf) */}
          <div style="position:relative;margin-top:12px;border:1.5px dashed #cfcfd6;border-radius:12px;padding:14px;text-align:center;font-weight:600">
            <span id="pfoto-n">+ {t(lang, 'problem_photo')}</span>
            <input
              id="pfoto"
              type="file"
              name="foto"
              accept="image/*"
              multiple
              aria-label={t(lang, 'problem_photo')}
              style="position:absolute;inset:0;width:100%;height:100%;opacity:0;margin:0"
              onchange="var n=this.files.length,s=document.getElementById('pfoto-n');s.dataset.t=s.dataset.t||s.textContent;s.textContent=n?'✓ '+n+' · '+s.dataset.t.slice(2):s.dataset.t"
            />
          </div>
          <div style="height:12px" />
          <button class="big go">{t(lang, 'problem_send')}</button>
        </form>
        {mine.length > 0 && (
          <div class="card">
            <h2>{t(lang, 'problem_mine')}</h2>
            {mine.map((r) => (
              <div class="tl">
                <div>
                  {r.title}
                  <div class="small mut">
                    {r.number} · {r.site_name} · {dayLabel(lang, r.day)}
                  </div>
                </div>
                <div class="r">
                  <span class={`pill ${r.status === 'erledigt' ? 'ok' : 'warn'}`}>
                    {t(
                      lang,
                      r.status === 'erledigt' ? 'tk_done' : r.status === 'in_arbeit' ? 'tk_work' : 'tk_open',
                    )}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
        <a class="big sec" href="/m">
          {t(lang, 'back')}
        </a>
      </>,
    );
  });

  app.post('/m/problem', async (c) => {
    const { me, res } = await requireMe(c);
    if (!me) return res!;
    const lang = langOf(c, me);
    const b = await c.req.parseBody({ all: true });
    return guard(c, lang, '/m/problem', async () => {
      const siteId = String(b.site_id ?? '');
      const site = me.sites.find((x) => x.id === siteId);
      if (!site) throw new BusinessError('Objekt nicht gefunden', 'bad_range');
      const text = String(b.text ?? '').trim();
      const title = text.split('\n')[0]!.slice(0, 120) || 'Meldung aus der App';
      const ticketId = typeof b.id === 'string' && /^[0-9a-f-]{36}$/.test(b.id) ? b.id : randomUUID();
      const photos = ([] as unknown[])
        .concat(b.foto ?? [])
        .filter((f): f is File => f instanceof File && f.size > 0)
        .slice(0, 5);
      await createTicket(
        sql,
        ticketId,
        {
          siteId,
          roomId: null,
          title,
          description: `${text}\n— gemeldet von ${me.first_name} ${me.last_name} (App)${
            photos.length ? `\nFotos: ${photos.length} (Objekt → Dokumente → Fotos)` : ''
          }`,
          priority: 'normal',
        },
        `m:${me.personnel_no}`,
      );
      // Fotos mit Stempel (Objekt, Zeit, Name) beim Objekt unter „Fotos“; feste ID je Meldung + Foto
      for (const [i, f] of photos.entries()) {
        await saveStampedPhoto(
          sql,
          { dir: deps.env.FILES_DIR, maxBytes: deps.env.UPLOAD_MAX_BYTES },
          {
            id: uuidFrom(`problem:${ticketId}:${i}`),
            data: new Uint8Array(await f.arrayBuffer()),
            name: `Meldung_${i + 1}.jpg`,
            type: f.type,
            link: { type: 'site', id: siteId },
            category: 'Fotos',
            source: 'foto',
            siteId,
            info: {
              site: `${site.site_no} · ${site.name}`,
              address: site.address || null,
              at: new Date(),
              by: `${me.first_name} ${me.last_name}`,
              geo: null,
              distanceM: null,
              lat: null,
              lng: null,
              note: title,
            },
            accuracy: null,
            actor: `m:${me.personnel_no}`,
          },
        ).catch(() => undefined);
      }
      return back(c, '/m/problem', { ok: t(lang, 'msg_problem') });
    });
  });

  // Eigenen, noch nicht entschiedenen Antrag zurückziehen (Bedientest 10.10.)
  app.post(`/m/abwesenheit/:id{${UUID}}/zurueck`, async (c) => {
    const { me, res } = await requireMe(c);
    if (!me) return res!;
    const lang = langOf(c, me);
    const a = await getAbsence(sql, c.req.param('id'));
    if (a && a.employee_id === me.id && a.status === 'beantragt')
      await deleteAbsence(sql, a.id, `m:${me.personnel_no}`);
    return back(c, '/m/abwesenheit', { ok: t(lang, 'abs_withdrawn') });
  });

  // ---------------------------------------------------------------- Installierbare App (PWA)

  app.get('/m/manifest.webmanifest', (c) =>
    c.body(
      JSON.stringify({
        // Eine App für alle (Ahmed 16.10.): Bereich = ganze Seite, sonst öffnen sich Verwaltung/Qualität (/qm) und
        // Büro-Seiten im Browserfenster mit „X“ statt in der App
        name: 'Viva-Deluxe',
        short_name: 'Viva-Deluxe',
        description: 'App der Viva-Deluxe Gebäudereinigung GmbH für Mitarbeitende, Objektleitung und Büro',
        lang: 'de',
        id: '/m',
        start_url: '/m',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#f4f5f7',
        theme_color: '#5A0E27',
        icons: [
          { src: '/static/app-icon-192.png?v=2', sizes: '192x192', type: 'image/png' },
          { src: '/static/app-icon-512.png?v=2', sizes: '512x512', type: 'image/png' },
          {
            src: '/static/app-icon-maskable-512.png?v=2',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      }),
      200,
      { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'no-cache' },
    ),
  );

  // ---------------------------------------------------------------- Push-Nachrichten
  app.get('/m/push.js', (c) =>
    c.body(TOUCH_JS + PDF_JS + PUSH_JS + SCOPE_JS, 200, {
      'Content-Type': 'text/javascript; charset=utf-8',
      'Cache-Control': 'no-cache',
    }),
  );
  app.get('/m/push/key', async (c) =>
    c.text((await vapidKeys(sql, env)).publicKey, 200, { 'Cache-Control': 'no-store' }),
  );
  app.post('/m/push/abo', async (c) => {
    const me = await loadMe(c);
    if (!me) return c.text('Nicht angemeldet', 401);
    await savePushSubscription(
      sql,
      await c.req.json(),
      { employeeId: me.id },
      c.req.header('user-agent') ?? null,
    );
    return c.json({ ok: true });
  });

  app.get('/m/sw.js', (c) =>
    c.body(SW_JS, 200, {
      'Content-Type': 'text/javascript; charset=utf-8',
      'Cache-Control': 'no-cache',
      'Service-Worker-Allowed': '/m',
    }),
  );

  app.get('/m/offline', (c) =>
    c.html(
      '<!doctype html>' +
        String(
          <MLayout lang="de" flash={{}}>
            <div class="card warn">
              <h2>Keine Verbindung</h2>
              <p class="mut">
                No connection · Fără conexiune · Bağlantı yok · Brak połączenia · Nema veze · Няма връзка
              </p>
              <a class="big sec" href="/m">
                ↻
              </a>
              <a class="big sec" href="/qm/offline">
                Qualitätskontrolle offline
              </a>
            </div>
          </MLayout>,
        ),
    ),
  );

  // ---------------------------------------------------------------- Dokumente unterschreiben

  app.get('/m/dokumente', async (c) => {
    const { me, res } = await requireMe(c);
    if (!me) return res!;
    const lang = langOf(c, me);
    const docs = await requestsForEmployee(sql, me.id);
    const slips = await listPayslips(sql, { employeeId: me.id, releasedOnly: true });
    return render(
      c,
      lang,
      me,
      <>
        <h1>{t(lang, 'docs')}</h1>
        {slips.length > 0 && (
          <div class="card">
            <b>{t(lang, 'payslips')}</b>
            {slips.slice(0, 24).map((s) => (
              <a
                class="row"
                href={`/m/lohn/${s.file_id}`}
                target="_blank"
                rel="noopener"
                style="color:inherit;text-decoration:none"
              >
                <div>
                  {monthName(lang, s.month)}
                  {!s.viewed_at && <span class="newb">{t(lang, 'badge_new')}</span>}
                </div>
                <div class="r">{s.viewed_at ? <span class="pill ok">✓</span> : null}</div>
              </a>
            ))}
          </div>
        )}
        {slips.length === 0 && docs.length === 0 && <div class="card mut">{t(lang, 'docs_none')}</div>}
        <div class="card" hidden={docs.length === 0}>
          <b>{t(lang, 'docs_sign')}</b>
          {docs.map((d) => (
            <a class="row" href={`/m/dokumente/${d.id}`} style="color:inherit;text-decoration:none">
              <div>
                <b>{d.title}</b>
                {d.due_date && d.status === 'offen' && (
                  <div class="small mut">{t(lang, 'doc_due', { date: dayLabel(lang, d.due_date) })}</div>
                )}
              </div>
              <div class="r">
                {d.status === 'offen' ? (
                  <span class="pill warn">
                    <Icon name="sign" size={13} /> {t(lang, 'doc_todo')}
                  </span>
                ) : (
                  <span class="pill ok">✓ {t(lang, 'doc_done')}</span>
                )}
              </div>
            </a>
          ))}
        </div>
        <a class="big sec" href="/m">
          {t(lang, 'back')}
        </a>
      </>,
    );
  });

  app.get('/m/lohn/:id{[0-9a-f-]{36}}', async (c) => {
    const { me, res } = await requireMe(c);
    if (!me) return res!;
    const f = await payslipFile({ app, deps, back } as unknown as Ctx, me.id, c.req.param('id'));
    if (!f) return c.redirect('/m/dokumente');
    return new Response(f.data, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${f.name.replace(/[^\w.-]/g, '_')}"`,
        'Cache-Control': 'private, no-store',
      },
    });
  });

  app.get('/m/dokumente/:id{[0-9a-f-]{36}}', async (c) => {
    const { me, res } = await requireMe(c);
    if (!me) return res!;
    const lang = langOf(c, me);
    const d = await getRequest(sql, c.req.param('id'));
    if (!d || d.employee_id !== me.id || d.status === 'zurueckgezogen') return c.redirect('/m/dokumente');
    const signedAt = d.signed_at?.toLocaleString(LOCALE[lang], {
      timeZone: 'Europe/Berlin',
      dateStyle: 'medium',
      timeStyle: 'short',
    });
    return render(
      c,
      lang,
      me,
      <>
        {c.req.query('zuerst') === '1' && d.status === 'offen' && (
          <div class="card" style="border-left:4px solid #5A0E27">
            <b>{t(lang, 'doc_first')}</b>
          </div>
        )}
        <h1>{d.title}</h1>
        {d.description && (
          <p class="mut" style="margin:0">
            {d.description}
          </p>
        )}
        {d.body ? (
          <div class="card ub-text" lang="de">
            {parseBody(d.body).map((b) =>
              b.kind === 'h' ? (
                <h3>{b.text}</h3>
              ) : b.kind === 'li' ? (
                <p class="ub-li">{b.text}</p>
              ) : (
                <p>{b.text}</p>
              ),
            )}
            <a href={`/m/dokumente/${d.id}/dokument.pdf`} target="_blank" rel="noopener" class="ub-pdf">
              <Icon name="pdf" size={14} /> {t(lang, 'doc_open_pdf')}
            </a>
          </div>
        ) : (
          <a class="big sec" href={`/m/dokumente/${d.id}/dokument.pdf`} target="_blank" rel="noopener">
            <Icon name="pdf" size={16} /> {t(lang, 'doc_open_pdf')}
          </a>
        )}
        <style
          dangerouslySetInnerHTML={{
            __html:
              '.ub-text{font-size:16px;line-height:1.5}.ub-text h3{font-size:17px;margin:14px 0 6px;color:#5A0E27}.ub-text h3:first-child{margin-top:0}.ub-text p{margin:0 0 8px}.ub-li{position:relative;padding-left:18px}.ub-li::before{content:"";position:absolute;left:4px;top:.6em;width:6px;height:6px;border-radius:3px;background:#5A0E27}.ub-pdf{display:inline-flex;gap:6px;align-items:center;margin-top:6px;font-size:13px;color:#5A0E27}',
          }}
        />
        {d.status === 'unterschrieben' ? (
          <div class="card run">
            <b>✓ {t(lang, 'doc_signed', { date: signedAt ?? '' })}</b>
          </div>
        ) : (
          <form method="post" action={`/m/dokumente/${d.id}`} class="card">
            <div class="chk">
              <input type="checkbox" id="read" name="read" value="1" required />
              <label for="read">{t(lang, 'doc_read')}</label>
            </div>
            <label>{t(lang, 'doc_sign_here')}</label>
            <canvas id="sig" class="sig"></canvas>
            <input type="hidden" id="sig-png" name="png" />
            <p class="hint" id="sig-hint" style="color:var(--err)" hidden>
              {t(lang, 'e_signature')}
            </p>
            <div class="two" style="margin-top:12px">
              <button type="button" class="big sec" id="sig-clear">
                {t(lang, 'doc_clear')}
              </button>
              <button class="big go">{t(lang, 'doc_sign_btn')}</button>
            </div>
          </form>
        )}
        {c.req.query('zuerst') === '1' && d.status === 'offen' ? (
          <form method="post" action="/m/dokumente/spaeter" style="margin:0">
            <button class="big sec">{t(lang, 'doc_later')}</button>
          </form>
        ) : (
          <a class="big sec" href="/m/dokumente">
            {t(lang, 'back')}
          </a>
        )}
        {d.status === 'offen' && <script dangerouslySetInnerHTML={{ __html: SIGN_JS }} />}
      </>,
    );
  });

  // ---- Arbeitsschein vor Ort vom Kunden unterschreiben lassen (nur zugeordnete Mitarbeitende)
  const myReport = async (id: string, empId: string) => {
    const data = await getWorkReport(sql, id);
    if (!data || data.report.cancelled_at) return null;
    const r = data.report;
    // zugewiesen (Ahmed 18.10.) – sonst wie bisher alle eingesetzten Mitarbeitenden
    const mine = r.sign_employee_ids.length
      ? r.sign_employee_ids.includes(empId)
      : r.employee_ids.includes(empId);
    if (!mine) return null;
    return data;
  };
  // Wie Blink (Ahmed 10.12.): erst den echten Arbeitsschein (PDF) im Vollbild ansehen, dann eigene Unterschriftsseite
  app.get('/m/arbeitsscheine/:id{[0-9a-f-]{36}}', async (c) => {
    const { me, res } = await requireMe(c);
    if (!me) return res!;
    const lang = langOf(c, me);
    const data = await myReport(c.req.param('id'), me.id);
    if (!data) return c.redirect('/m');
    const { report: w, lines } = data;
    const done = w.status !== 'entwurf';
    const what =
      lines.find((l) => !l.person && l.description)?.description?.split('\n')[0] ??
      w.description?.split('\n')[0] ??
      w.site_name;
    const signedAt = w.signed_at
      ? w.signed_at.toLocaleString('de-DE', {
          timeZone: 'Europe/Berlin',
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })
      : null;
    const pdf = `/m/arbeitsscheine/${w.id}/arbeitsschein.pdf?v=${w.version}`;
    return render(
      c,
      lang,
      me,
      <>
        <div class="wsv" lang="de">
          <div class="wsv-top">
            <a href="/m" class="wsv-x" aria-label={t(lang, 'back')}>
              <svg
                viewBox="0 0 24 24"
                width="26"
                height="26"
                fill="none"
                stroke="currentColor"
                stroke-width="2.2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M6 9l6 6 6-6" />
              </svg>
            </a>
            <span class="wsv-t">
              {w.number} · {w.customer_name}
            </span>
            <span class={`wsv-pill ${done ? 'done' : ''}`}>{done ? 'Erledigt' : 'Offen'}</span>
          </div>
          <div id="view" class="wsv-doc" data-pdf={pdf}>
            <div class="wait">Arbeitsschein wird geladen …</div>
          </div>
          {done ? (
            <div class="wsv-foot">
              {w.signature_path ? (
                <div class="wsv-sigcard">
                  <img src={`/m/arbeitsscheine/${w.id}/unterschrift.png`} alt="Unterschrift" />
                  <div class="wsv-sigline" />
                  <b>{w.signed_by_name}</b>
                  {signedAt && <span class="mut small"> · {signedAt}</span>}
                </div>
              ) : (
                <div class="wsv-sigcard">
                  <b>Abgeschlossen ohne Unterschrift</b>
                </div>
              )}
            </div>
          ) : (
            <div class="wsv-foot">
              <button type="button" class="wsv-go" id="wss-open">
                Arbeitsschein unterschreiben
              </button>
            </div>
          )}
        </div>
        {!done && (
          <div class="wss" id="wss" hidden lang="de">
            <form method="post" action={`/m/arbeitsscheine/${w.id}`} class="wss-in">
              <div class="wss-head">
                <button type="button" class="wsv-x" id="wss-close" aria-label="Zurück">
                  <svg
                    viewBox="0 0 24 24"
                    width="24"
                    height="24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2.2"
                    stroke-linecap="round"
                    aria-hidden="true"
                  >
                    <path d="M6 6l12 12M18 6L6 18" />
                  </svg>
                </button>
                <div class="wss-ti">
                  <b>{w.customer_name}</b>
                  <span>{what}</span>
                </div>
                <span class="wsv-pill">Offen</span>
              </div>
              <div class="wss-pad">
                <canvas id="sig" class="wss-cv"></canvas>
                <div class="wss-line" />
                <input
                  id="name"
                  name="name"
                  required
                  autocomplete="name"
                  class="wss-name"
                  placeholder="Name des Kunden eintragen"
                  aria-label="Name des Kunden (Unterzeichner)"
                />
              </div>
              <input type="hidden" id="sig-png" name="png" />
              <p class="wss-hint" id="sig-hint" hidden>
                Bitte im Feld unterschreiben.
              </p>
              <p class="wss-legal">
                Mit der Unterschrift bestätigen Sie, dass die Leistungen erbracht wurden. Der Arbeitsschein
                wird danach als PDF unveränderbar gespeichert.
              </p>
              <p class="wss-rot">Tipp: Handy quer halten – mehr Platz zum Unterschreiben.</p>
              <div class="wss-btns">
                <button type="button" class="big sec" id="sig-clear">
                  Löschen
                </button>
                <button class="big go">Unterschreiben</button>
              </div>
            </form>
          </div>
        )}
        <style dangerouslySetInnerHTML={{ __html: WSV_CSS }} />
        <script dangerouslySetInnerHTML={{ __html: WSV_JS }} />
        <script type="module" dangerouslySetInnerHTML={{ __html: WSV_PDF_JS }} />
        {!done && <script dangerouslySetInnerHTML={{ __html: SIGN_JS }} />}
      </>,
      { full: true },
    );
  });

  app.get('/m/arbeitsscheine/:id{[0-9a-f-]{36}}/unterschrift.png', async (c) => {
    const { me, res } = await requireMe(c);
    if (!me) return res!;
    const data = await myReport(c.req.param('id'), me.id);
    if (!data?.report.signature_path) return c.notFound();
    return new Response(await deps.archive.get(data.report.signature_path), {
      headers: { 'Content-Type': 'image/png', 'Cache-Control': 'private, no-store' },
    });
  });

  app.get('/m/arbeitsscheine/:id{[0-9a-f-]{36}}/arbeitsschein.pdf', async (c) => {
    const { me, res } = await requireMe(c);
    if (!me) return res!;
    const data = await myReport(c.req.param('id'), me.id);
    if (!data) return c.notFound();
    return new Response(await workReportPdf(deps, data.report.id), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="Arbeitsschein_${data.report.number}.pdf"`,
        'Cache-Control': 'private, no-store',
      },
    });
  });

  app.post('/m/arbeitsscheine/:id{[0-9a-f-]{36}}', async (c) => {
    const { me, res } = await requireMe(c);
    if (!me) return res!;
    const lang = langOf(c, me);
    const id = c.req.param('id');
    if (!(await myReport(id, me.id))) return c.redirect('/m');
    const b = await c.req.parseBody();
    return guard(c, lang, `/m/arbeitsscheine/${id}`, async () => {
      const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(b.png ?? ''));
      if (!m) throw new BusinessError('Unterschrift fehlt', 'signature');
      await signWorkReport(
        deps,
        id,
        { name: String(b.name ?? ''), png: new Uint8Array(Buffer.from(m[1]!, 'base64')) },
        `app:${me.personnel_no}`,
      );
      return back(c, `/m/arbeitsscheine/${id}`, { ok: t(lang, 'msg_signed') });
    });
  });

  // „Später erinnern“: heute nicht mehr automatisch öffnen (morgen wieder)
  app.post('/m/dokumente/spaeter', async (c) => {
    const { me, res } = await requireMe(c);
    if (!me) return res!;
    setCookie(c, 'm_doc_later', todayBerlin(), {
      path: '/m',
      httpOnly: true,
      sameSite: 'Lax',
      maxAge: 60 * 60 * 24,
    });
    return c.redirect('/m');
  });

  app.get('/m/dokumente/:id{[0-9a-f-]{36}}/dokument.pdf', async (c) => {
    const { me, res } = await requireMe(c);
    if (!me) return res!;
    const d = await getRequest(sql, c.req.param('id'));
    if (!d || d.employee_id !== me.id || d.status === 'zurueckgezogen') return c.notFound();
    const pdf = d.signed_pdf_path ? await signedPdf(deps, d.id) : await originalPdf(deps, d.document_id);
    return new Response(pdf, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': 'inline; filename="dokument.pdf"',
        'Cache-Control': 'private, no-store',
      },
    });
  });

  app.post('/m/dokumente/:id{[0-9a-f-]{36}}', async (c) => {
    const { me, res } = await requireMe(c);
    if (!me) return res!;
    const lang = langOf(c, me);
    const id = c.req.param('id');
    const b = await c.req.parseBody();
    return guard(c, lang, `/m/dokumente/${id}`, async () => {
      const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(b.png ?? ''));
      if (!m) throw new BusinessError('Unterschrift fehlt', 'signature');
      await signRequest(deps, id, me.id, {
        png: new Uint8Array(Buffer.from(m[1]!, 'base64')),
        confirmed: b.read === '1',
        ip: c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ?? null,
        userAgent: c.req.header('user-agent') ?? null,
      });
      // weitere offene Dokumente gleich anschließen
      const next = (await requestsForEmployee(sql, me.id)).find((r) => r.status === 'offen');
      return back(c, next ? `/m/dokumente/${next.id}?zuerst=1` : '/m', { ok: t(lang, 'msg_signed') });
    });
  });
}

/** Erinnerung an die Pause (Browser-Benachrichtigung, solange die App offen ist). */
const REMIND_JS = `
(function(){
  var b=document.getElementById('remind'),box=document.querySelector('[data-break-at]');
  if(!b||!box||!('Notification' in window))return;
  var at=Number(box.getAttribute('data-break-at')),min=Number(box.getAttribute('data-break-min'));
  if(!min||at<Date.now())return;
  function plan(){var ms=at-Date.now()-5*60000;setTimeout(function(){
    var txt=b.getAttribute('data-text');
    if(navigator.serviceWorker&&navigator.serviceWorker.ready){navigator.serviceWorker.ready.then(function(r){r.showNotification('Viva-Deluxe',{body:txt,tag:'pause'})}).catch(function(){new Notification('Viva-Deluxe',{body:txt})})}
    else new Notification('Viva-Deluxe',{body:txt});
  },Math.max(0,ms));}
  if(Notification.permission==='granted'){plan();return;}
  if(Notification.permission==='denied')return;
  b.hidden=false;
  b.addEventListener('click',function(){Notification.requestPermission().then(function(p){if(p==='granted'){b.hidden=true;plan();}})});
})();`;

/** Arbeitsschein in der App: PDF-Vorschau + Unterschriftsseite (Ahmed 10.12., wie Blink) */
const WSV_CSS = `
.wsv{position:fixed;inset:0;z-index:50;display:flex;flex-direction:column;background:#eef0f3;padding-top:env(safe-area-inset-top)}
.wsv-top{display:flex;align-items:center;gap:10px;padding:8px 12px;background:#fff;border-bottom:1px solid #e5e5ea}
.wsv-x{display:inline-flex;align-items:center;justify-content:center;width:40px;height:40px;border-radius:20px;border:0;background:transparent;color:#1d1d1f;padding:0;flex:0 0 auto}
.wsv-t{flex:1;min-width:0;font-size:14px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wsv-pill{flex:0 0 auto;display:inline-flex;align-items:center;gap:6px;padding:5px 12px;border-radius:999px;background:#f0f0f3;color:#3a3a3c;font-size:13px;font-weight:600}
.wsv-pill::before{content:"";width:7px;height:7px;border-radius:4px;background:#8e8e93}
.wsv-pill.done{background:#1f9d55;color:#fff}.wsv-pill.done::before{display:none}
.wsv-doc{flex:1;overflow:auto;-webkit-overflow-scrolling:touch;padding:12px 8px 20px;display:flex;flex-direction:column;align-items:center;gap:10px}
.wsv-doc canvas{width:100%;max-width:900px;height:auto;background:#fff;box-shadow:0 2px 10px rgba(0,0,0,.12);border-radius:4px}
.wsv-doc iframe{width:100%;flex:1;min-height:70vh;border:0;background:#fff}
.wsv-doc .wait{margin:40px auto;color:#6e6e73}
.wsv-foot{padding:10px 14px calc(12px + env(safe-area-inset-bottom));background:#fff;border-top:1px solid #e5e5ea}
.wsv-go{display:block;width:100%;height:56px;border:0;border-radius:16px;background:#5A0E27;color:#fff;font-size:18px;font-weight:600;box-shadow:0 6px 18px rgba(90,14,39,.28)}
.wsv-go:active{transform:scale(.98)}
.wsv-sigcard{text-align:left}
.wsv-sigcard img{display:block;max-height:90px;max-width:100%;margin:0 0 -6px}
.wsv-sigline{height:1px;background:#1d1d1f;margin:0 0 6px}
.wss{position:fixed;inset:0;z-index:60;background:#fff;display:flex;animation:wssIn .22s ease}
.wss[hidden]{display:none}
@keyframes wssIn{from{opacity:0;transform:translateY(16px)}to{opacity:1;transform:none}}
.wss-in{flex:1;display:flex;flex-direction:column;padding:calc(8px + env(safe-area-inset-top)) calc(16px + env(safe-area-inset-right)) calc(12px + env(safe-area-inset-bottom)) calc(16px + env(safe-area-inset-left));margin:0;min-height:0}
.wss-head{display:flex;align-items:flex-start;gap:10px}
.wss-ti{flex:1;min-width:0;display:flex;flex-direction:column}
.wss-ti b{font-size:19px;line-height:1.25}
.wss-ti span{color:#6e6e73;font-size:14px}
.wss-pad{position:relative;flex:1;min-height:200px;margin:8px 0 4px;display:flex;flex-direction:column}
.wss-cv{flex:1;width:100%;min-height:160px;touch-action:none;background:transparent;border:0;border-radius:0}
.wss-line{height:1.5px;background:#1d1d1f;margin:0 0 6px}
.wss-name{border:0!important;background:transparent!important;font-size:18px!important;font-weight:600;padding:2px 0!important;height:auto!important;box-shadow:none!important;outline:none}
.wss-name:focus{box-shadow:none!important;border:0!important;outline:none!important}
.wss-hint{color:#b42318;margin:4px 0;font-size:14px}
.wss-legal{color:#6e6e73;font-size:12px;margin:4px 0}
.wss-rot{color:#6e6e73;font-size:12px;margin:0 0 6px}
.wss-btns{display:grid;grid-template-columns:1fr 2fr;gap:10px}
@media (orientation:landscape){.wss-rot{display:none}.wss-legal{font-size:11px}.wss-btns{grid-template-columns:160px 240px;justify-content:end}}
body.wss-on{overflow:hidden}
main>.flash:not([hidden]){position:fixed;left:12px;right:12px;top:calc(60px + env(safe-area-inset-top));z-index:70;box-shadow:0 6px 20px rgba(0,0,0,.15)}
`;
const WSV_JS = `
(function(){
  var o=document.getElementById('wss-open'),s=document.getElementById('wss');
  if(!o||!s)return;
  function show(){s.hidden=false;document.body.classList.add('wss-on');
    try{var el=document.documentElement;if(el.requestFullscreen&&!document.fullscreenElement)el.requestFullscreen().then(function(){if(screen.orientation&&screen.orientation.lock)screen.orientation.lock('landscape').catch(function(){});}).catch(function(){});}catch(e){}
    setTimeout(function(){window.dispatchEvent(new Event('resize'));},30);
  }
  function hide(){s.hidden=true;document.body.classList.remove('wss-on');
    try{if(screen.orientation&&screen.orientation.unlock)screen.orientation.unlock();if(document.fullscreenElement&&document.exitFullscreen)document.exitFullscreen();}catch(e){}}
  o.addEventListener('click',show);
  document.getElementById('wss-close').addEventListener('click',hide);
  var hint=document.getElementById('sig-hint');
  if(document.querySelector('main>.flash.err:not([hidden])'))show();
})();`;
const WSV_PDF_JS = `
const view=document.getElementById('view');
const u=view&&view.dataset.pdf;
function frame(){view.innerHTML='';const f=document.createElement('iframe');f.src=u;f.title='Arbeitsschein';view.appendChild(f);}
if(u){(async()=>{try{
  const r=await fetch(u,{credentials:'same-origin'});if(!r.ok)throw new Error(r.status);
  const data=new Uint8Array(await r.arrayBuffer());
  const pdfjs=await import('/static/vendor/pdfjs.mjs');
  const doc=await pdfjs.getDocument({data,isEvalSupported:false,useSystemFonts:false,standardFontDataUrl:'/static/vendor/pdfjs/standard_fonts/',cMapUrl:'/static/vendor/pdfjs/cmaps/',cMapPacked:true}).promise;
  view.innerHTML='';
  const w=Math.min(view.clientWidth-16,900),dpr=Math.min((window.devicePixelRatio||1)*1.5,4);
  for(let i=1;i<=doc.numPages;i++){
    const page=await doc.getPage(i);const v0=page.getViewport({scale:1});
    let sc=(w/v0.width)*dpr;const area=v0.width*v0.height*sc*sc;if(area>1e7)sc*=Math.sqrt(1e7/area);
    const vp=page.getViewport({scale:sc});const cv=document.createElement('canvas');cv.width=Math.floor(vp.width);cv.height=Math.floor(vp.height);view.appendChild(cv);
    await page.render({canvasContext:cv.getContext('2d'),viewport:vp}).promise;
  }
}catch(e){frame();}})();}
`;
