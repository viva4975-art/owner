import { NUI_CSS } from './nui-css.js';
import type { Child, FC } from 'hono/jsx';
import { GLASS_CSS, GLASS_HEAD_JS } from './glass-css.js';
import { formatEuro, type Cents } from '../domain/money/money.js';
import { formatDateDe } from '../domain/invoice/calc.js';
import { CLIENT_JS } from './client.js';
import { APPMODE_JS, PDF_JS, SCOPE_JS } from './push-ui.js';
import type { Role } from '../services/users.js';
import { Icon } from './icons.js';
import { Ic } from './m/icons.js';
import { canAccess, canOpen } from './permissions.js';

/*
 * Erscheinungsbild „Unternehmenssoftware“ (Grundlage, überlagert vom klassischen Stil am Ende), Bordeaux als Akzent
 * (Navigation, Hauptaktion, aktive Zustände), klare Hierarchie, Tabellen mit tabellarischen Ziffern.
 * Aufbau weiterhin wie Fortytools (Hauptmenü mit Untermenüs, „Neu anlegen“, Reiter).
 */
/** Leiste unten in der App – auch in den QM-Seiten genutzt. */
/**
 * Zurück = an dieselbe Stelle (Ahmed 15.10.): In der App scrollt nur der Inhalt (main), das stellt der Browser beim
 * Zurückgehen nicht wieder her. Position je Seite merken und nur bei Zurück/Vor wiederherstellen.
 * „‹ Zurück zu …“ (Brotkrumen) öffnet die zuletzt gesehene Fassung der Liste (Seite, Filter) an derselben Stelle.
 */
export const SCROLL_JS = `document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('a[href]');if(!a||a.origin!==location.origin||!window.crypto||!crypto.randomUUID)return;var m=a.pathname.match(/^\\/zeiterfassung\\/[0-9a-f-]{36}$/);if(m&&/[?&]mitarbeiter=/.test(a.search))a.pathname='/zeiterfassung/'+crypto.randomUUID()},true);
document.addEventListener('click',function(e){document.querySelectorAll('details.appswitch[open]').forEach(function(d){if(!d.contains(e.target))d.open=false})});
(function(){if(window.frameElement)return;try{var nav=performance.getEntriesByType('navigation')[0];var back=nav&&nav.type==='back_forward';
var m=document.querySelector('body.shellbar main');var el=m||document.scrollingElement;var k='vd_sc:'+location.pathname+location.search;
var get=function(){return m?m.scrollTop:window.scrollY};var save=function(){try{sessionStorage.setItem(k,String(get()))}catch(e){}};
var here=location.pathname+location.search;try{sessionStorage.setItem('vd_ls:'+location.pathname,here);if(sessionStorage.getItem('vd_rs')===here){sessionStorage.removeItem('vd_rs');back=true}}catch(e){}
document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('.crumbs a');if(!a||a.origin!==location.origin||a.search)return;try{var l=sessionStorage.getItem('vd_ls:'+a.pathname);if(l&&l.indexOf(a.pathname+'?')===0){a.href=l;sessionStorage.setItem('vd_rs',l)}else if(l===a.pathname){sessionStorage.setItem('vd_rs',l)}}catch(x){}},true);
if(back){var v=+(sessionStorage.getItem(k)||0);if(v){var go=function(){if(m)m.scrollTop=v;else window.scrollTo(0,v)};go();requestAnimationFrame(go);setTimeout(go,120);}}
document.addEventListener('submit',function(e){var f=e.target;if(e.defaultPrevented||!f||(f.getAttribute('method')||'').toLowerCase()!=='post'||f.target||f.hasAttribute('data-noskip'))return;try{history.replaceState({vdSkip:Date.now()},'')}catch(x){}setTimeout(function(){try{if(history.state&&history.state.vdSkip)history.replaceState(null,'')}catch(x){}},5000)});
var skipBack=function(){try{var s=history.state&&history.state.vdSkip;if(s&&Date.now()-s<3600000)history.back()}catch(x){}};skipBack();window.addEventListener('pageshow',function(ev){if(ev.persisted)skipBack()});
var t;(m||window).addEventListener('scroll',function(){clearTimeout(t);t=setTimeout(save,150)},{passive:true});
window.addEventListener('pagehide',save);document.addEventListener('click',function(e){if(e.target.closest&&e.target.closest('a'))save()},true);}catch(e){}})();`;

export const APP_TAB_CSS = `
.to-app{position:fixed;left:50%;transform:translateX(-50%);bottom:calc(14px + env(safe-area-inset-bottom,0px));z-index:80;background:#7d1435;color:#fff!important;padding:12px 22px;border-radius:999px;font-weight:600;text-decoration:none;box-shadow:0 8px 24px rgba(125,20,53,.35)}
body.shellbar{display:flex;flex-direction:column;height:100vh;height:100dvh;min-height:0;overflow:hidden}
body.shellbar>header{flex:none}
body.shellbar>main{flex:1 1 auto;min-height:0;overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior-y:contain}
body.shellbar>.tabbar,body.shellbar>.apptabs{position:static;flex:none}
body.mshell>main{max-width:none;width:100%;margin:0;padding-left:max(16px,calc((100% - 528px)/2));padding-right:max(16px,calc((100% - 528px)/2));padding-bottom:24px}
.appswitch{position:relative;display:inline-block;flex:none}.appswitch>summary{list-style:none;cursor:pointer;display:flex;align-items:center;gap:6px;padding:8px 14px;border-radius:999px;background:#fff;color:#7d1435;font-weight:650;font-size:15px;border:1px solid #ead9df;white-space:nowrap}.appswitch>summary::-webkit-details-marker{display:none}.appswitch>summary:after{content:'';width:7px;height:7px;border-right:2px solid currentColor;border-bottom:2px solid currentColor;transform:rotate(45deg) translateY(-2px)}.appswitch[open]>summary:after{transform:rotate(-135deg) translateY(-2px)}.appswitch .menu{position:absolute;right:0;top:calc(100% + 6px);min-width:200px;background:#fff;border-radius:12px;box-shadow:0 10px 30px rgba(60,10,30,.2);padding:6px;z-index:60}.appswitch .menu a{display:block;padding:13px 14px;border-radius:9px;color:#3b0a1c;text-decoration:none;font-weight:600;font-size:16px}.appswitch .menu a.on{background:#f6e8ed;color:#7d1435}
body.shellbar>header{position:relative;z-index:30}
.qm-hellorow{display:flex;align-items:center;justify-content:space-between;gap:10px}.qm-hellorow .hello{min-width:0}
.apptabs{position:fixed;left:0;right:0;bottom:0;z-index:30;display:flex;background:#fff;border-top:1px solid #efe3e7;padding-bottom:env(safe-area-inset-bottom)}
.apptabs a{flex:1;display:flex;flex-direction:column;align-items:center;gap:2px;padding:8px 2px 10px;font-size:12px;color:#5b4650;text-decoration:none}
.apptabs a i{display:flex;width:44px;height:28px;align-items:center;justify-content:center;border-radius:14px}
.apptabs a svg{width:22px;height:22px}
.apptabs a.on{color:#7d1435;font-weight:600}
.apptabs a.on i{background:#f6dfe7}
`;

const CSS = `${APP_TAB_CSS}
.top .right a.mytime{color:#7d1435;background:#fff;border:1px solid #e6d3da;display:inline-flex;align-items:center;gap:6px;white-space:nowrap}
.top .right a.mytime svg{color:#7d1435}
@font-face{font-family:Inter;font-style:normal;font-weight:100 900;font-display:swap;src:url(/static/inter-latin.woff2) format("woff2");unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD}
@font-face{font-family:Inter;font-style:normal;font-weight:100 900;font-display:swap;src:url(/static/inter-latin-ext.woff2) format("woff2");unicode-range:U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF}
:root{
  --ok:#2d7a4f;--ok-50:#eaf5ee;--warn:#9a6b0c;--warn-50:#fff7e6;--err:#b03030;--err-50:#fdeeee;--info:#1a56cc;--info-50:#eaf1fc;
}
*{box-sizing:border-box}
[hidden]{display:none!important}
.mpick{display:inline-flex;gap:6px;align-items:center;flex-wrap:nowrap}.mpick select.mpick-s{width:auto;min-width:76px;padding-right:28px}
.cbx{position:relative;min-width:0;width:100%}
.cbx-native{position:absolute!important;inset:0;width:100%!important;height:100%!important;opacity:0;pointer-events:none}
.cbx-btn{all:unset;box-sizing:border-box;display:flex;align-items:center;width:100%;padding:0 34px 0 12px;border:1px solid var(--line-2);background:#fff;color:var(--ink);font:inherit;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;position:relative}
.cbx-btn::after{content:"";position:absolute;right:13px;top:50%;width:7px;height:7px;border-right:1.5px solid var(--mut);border-bottom:1.5px solid var(--mut);transform:translateY(-70%) rotate(45deg)}
.cbx-btn.ph{color:var(--faint)}
.cbx-btn:disabled{background:var(--head);cursor:not-allowed;color:var(--mut)}
.cbx.bad .cbx-btn{border-color:var(--err)}
.cbx-pop{position:absolute;z-index:60;left:0;right:0;top:calc(100% + 4px);min-width:260px;background:#fff;border:1px solid var(--line-2);border-radius:12px;box-shadow:0 14px 36px rgba(26,20,16,.16);padding:8px}
.cbx-q{width:100%;height:36px!important;margin-bottom:6px}
.cbx-pop.cbx-up{top:auto;bottom:calc(100% + 4px)}
.sc-sign{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px;align-items:start;margin-bottom:16px}
.sc-sign>.card{margin:0}
.sc-sign:has(>.card:only-child){grid-template-columns:1fr}
.sc-sign .sc-btnrow{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.sc-sign .sc-btnrow>*{margin:0!important;flex:0 0 auto!important;width:auto!important;display:inline-flex!important}
.sc-sign-box{border-left:3px solid var(--bordeaux,#7D1435)}
.sc-sign-box.done{border-left-color:var(--ok,#2e7d32)}
.sc-sign-ways{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px}
.sc-sign-way{border:1px dashed var(--line,#ddd);border-radius:10px;padding:12px;display:flex;flex-direction:column;gap:6px;align-items:flex-start}
.sc-sign-way input[type=file]{max-width:100%}
@media (max-width:900px){.sc-sign,.sc-sign-ways{grid-template-columns:1fr}}
.cbx-list{max-height:320px;overflow:auto;overscroll-behavior:contain}
.cbx-grp{padding:8px 10px 4px;font-size:12px;font-weight:700;color:var(--mut)}
.cbx-opt{padding:8px 10px;border-radius:8px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cbx-opt.in{padding-left:28px;position:relative}
.cbx-opt.in::before{content:"↳";position:absolute;left:12px;color:var(--faint)}
.cbx-opt.act{background:var(--brand-50)}
.cbx-opt.sel{font-weight:650;color:var(--brand)}
.cbx-opt.dis{color:var(--faint);cursor:default}
.cbx-none{padding:10px;color:var(--mut)}
html{-webkit-text-size-adjust:100%}
body{margin:0}
a{color:var(--brand-2);text-decoration:none}a:hover{text-decoration:underline}
.ic{flex:none;vertical-align:-3px}
/* ---- Kopf ---- */
.top .in{margin:0 auto;display:flex;align-items:center}
.top .logo{display:flex;align-items:center;gap:12px;color:var(--ink)}
.top .logo img{width:auto;display:block}
.top .logo:hover{text-decoration:none}
.search{display:flex;align-items:center;margin:0 auto;position:relative}
.search .ic{position:absolute;left:11px}
.search input{padding:0 12px 0 36px}
.search kbd{position:absolute;right:10px;font:600 11px Inter,sans-serif;padding:1px 6px}
.sdrop{position:absolute;top:calc(100% + 6px);left:0;right:0;min-width:min(720px,92vw);max-height:72vh;overflow:auto;background:#fff;border:1px solid var(--line-2);border-radius:10px;box-shadow:0 12px 32px rgba(0,0,0,.14);z-index:60;padding:6px 0;text-align:left}
.sdrop .sd-grp{border-bottom:1px solid var(--line);padding:4px 0}
.sdrop a{display:flex;gap:12px;padding:6px 14px;color:var(--ink);text-decoration:none;font-size:13.5px;line-height:1.35}
.sdrop a:hover,.sdrop a.act{background:var(--head,#f6f3f3)}
.sdrop .sd-type{flex:0 0 112px;text-align:right;font-size:11px;font-weight:600;color:var(--brand,#7D1435);padding-top:2px}
.sdrop .sd-main{flex:1;min-width:0}.sdrop .sd-sub{color:var(--mut);font-size:12.5px}
.sdrop .sd-snip{display:block;color:var(--faint);font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sdrop mark,.search-hit mark{background:#fff1a8;color:inherit;padding:0 1px;border-radius:2px}
.sdrop .sd-more{padding:2px 14px 6px 138px;font-size:12.5px;color:var(--brand,#7D1435)}
.sdrop .sd-all{justify-content:center;font-weight:600;color:var(--brand,#7D1435);padding:8px}
.sdrop .sd-none{padding:10px 14px;color:var(--mut)}
.search-hit{padding:7px 0;border-bottom:1px solid var(--line)}.search-hit:last-child{border-bottom:0}
@media (max-width:700px){.sdrop{position:fixed;left:8px;right:8px;top:58px;min-width:0}.sdrop .sd-type{flex-basis:72px}.sdrop .sd-more{padding-left:98px}}
.top .right{display:flex;align-items:center;margin-left:auto}
.env{font-size:11px;font-weight:700;letter-spacing:.06em;padding:3px 8px;border:1px solid #fde68a}
.env.live{background:var(--ok-50);color:var(--ok);border-color:#bbf7d0}
/* ---- Navigation ---- */
nav.menu{position:sticky;top:0;z-index:20}
nav.menu .in{max-width:1360px;margin:0 auto;display:flex;flex-wrap:wrap}
nav.menu .item>summary,nav.menu a.item{display:flex;align-items:center;gap:4px;cursor:pointer;list-style:none;white-space:nowrap;text-decoration:none;font-size:14px}
nav.menu .item>summary::-webkit-details-marker{display:none}
details.dd{position:relative}details.dd:not([open])>.drop{display:none}details.dd>.drop{max-width:calc(100vw - 24px)}
details.dd>summary{list-style:none}details.dd>summary::-webkit-details-marker{display:none}
details.dd>.drop{position:absolute;left:0;top:100%;min-width:280px;background:#fff;z-index:30}
details.dd>.drop.right{left:auto;right:0}
.brsw-drop{display:flex;flex-direction:column;gap:2px;padding:6px!important;min-width:240px!important}.brsw-drop form{margin:0}html details.dd.brsw>.drop.brsw-drop{background:#fff!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important}
@media (max-width:760px){.brsw summary:not(.br-on) .brsw-name{display:none}details.dd.brsw>.drop{position:fixed;left:12px;right:12px;top:64px;min-width:0!important;z-index:1000;background:#fff}}
.drop a{display:flex;justify-content:space-between;align-items:center;gap:16px;color:var(--ink);text-decoration:none}
.drop .soon{font-size:11px;font-weight:600;color:var(--faint);background:var(--head);border:1px solid var(--line);padding:0 8px}
.drop .sep{border-top:1px solid var(--line);margin:6px 4px}
.drop .cnt{font-size:12px;color:var(--mut)}
/* ---- Seite ---- */
.crumbs{margin-bottom:6px}
.pagehead{display:flex;flex-wrap:wrap;align-items:center;gap:12px 20px}
h1{line-height:1.2;margin:0}
h1 .no{margin-left:4px}
.newform{display:flex;gap:8px;align-items:center;margin-left:auto}
.newform select{width:auto;min-width:150px}
.newform label{margin:0;color:var(--mut);font-size:13px;font-weight:500}
h2{margin:28px 0 12px}
h3{margin:0 0 10px;color:var(--ink)}
h2 .cnt,h3 .cnt{font-weight:500;color:var(--faint)}
.card{background:var(--panel);border:1px solid var(--line);padding:22px;margin-bottom:16px}
.card>h2:first-child,.card>h3:first-child,.card>div>h2:first-child{margin-top:0}
.card.flush{padding:0}.card.flush>.tbl{border:0;border-radius:var(--r);margin:0}
.cols{display:grid;grid-template-columns:minmax(0,3fr) minmax(0,2fr);gap:16px;align-items:start}
.tpl-row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px;align-items:center;padding:8px 0;border-bottom:1px solid var(--line)}.tpl-row:last-child{border-bottom:0}
@media (max-width:700px){.tpl-row{grid-template-columns:1fr}}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:14px 16px}
.cols>*,.grid>*{min-width:0}
/* Formulare wie Fortytools: ein Feld pro Zeile untereinander, Beschriftung links (Ahmed 06.10.2026) */
form .grid{grid-template-columns:minmax(0,1fr);gap:10px;max-width:820px}
form .grid>div:not(.chk){display:grid;grid-template-columns:220px minmax(0,1fr);gap:4px 16px;align-items:center}
form .grid>div:not(.chk)>label{margin:0}
form .grid>div:not(.chk)>:not(label){grid-column:2}
form .grid>div:not(.chk)>textarea{min-height:76px}
form .grid>.chk{padding-left:236px}
form .grid>[style*="grid-column"]{grid-column:auto!important}
.pop form .grid>div:not(.chk),form.inline .grid>div:not(.chk){grid-template-columns:minmax(0,1fr)}
.pop form .grid>div:not(.chk)>:not(label),form.inline .grid>div:not(.chk)>:not(label){grid-column:1}
.pop form .grid>.chk,form.inline .grid>.chk{padding-left:0}
@media (max-width:700px){form .grid>div:not(.chk){grid-template-columns:minmax(0,1fr)}form .grid>div:not(.chk)>:not(label){grid-column:1}form .grid>.chk{padding-left:0}}
.section-title{font-size:12px;font-weight:650;letter-spacing:.06em;text-transform:uppercase;color:var(--mut);margin:24px 0 10px}
/* ---- Reiter ---- */
.tabs{display:flex}
.tabs a,.tabs summary{display:flex;align-items:center;gap:6px;text-decoration:none;cursor:pointer}
.tabs a.on{border-bottom-color:var(--brand)}
.tabs .cnt{font-weight:600;border:1px solid var(--line);color:var(--ink-2);line-height:18px}
/* ---- Tabellen ---- */
table{width:100%;border-collapse:separate;border-spacing:0;background:#fff;font-variant-numeric:tabular-nums}
th,td{padding:12px 14px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}
th{white-space:nowrap;padding-top:10px;padding-bottom:10px}
tbody tr:last-child td{border-bottom:0}
td.r,th.r{text-align:right;white-space:nowrap}
.tbl{border:1px solid var(--line);overflow:auto;background:#fff}
.card .tbl{box-shadow:none;border:0;border-radius:0;margin:0 -22px}
.card .tbl th:first-child,.card .tbl td:first-child{padding-left:22px}.card .tbl th:last-child,.card .tbl td:last-child{padding-right:22px}
td b,td strong{font-weight:600}
/* ---- Formulare ---- */
label{display:block;font-size:12.5px;color:var(--ink-2);margin-bottom:6px;font-weight:550}
input,select,textarea{width:100%;padding:0 12px;border:1px solid var(--line-2);font:inherit;background:#fff;color:var(--ink);transition:border-color .12s,box-shadow .12s}
textarea{min-height:84px;padding:9px 12px;resize:vertical}
input[type=checkbox],input[type=radio]{width:16px;height:16px}
input::placeholder,textarea::placeholder{color:var(--faint)}
.chk{display:flex;gap:8px;align-items:center}.chk label{margin:0;font-weight:500;color:var(--ink)}
.formfoot{display:flex;gap:8px;justify-content:flex-end;margin:22px -22px -22px;padding:14px 22px}
/* ---- Schaltflächen ---- */
.btn{display:inline-flex;align-items:center;font:inherit;cursor:pointer;text-decoration:none;white-space:nowrap;transition:background .12s,border-color .12s,transform .06s}
.btn:active{transform:translateY(1px)}
.btn:hover{text-decoration:none}
.btn[disabled]{opacity:.5;cursor:not-allowed}
.actions{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:14px 0}
.actions form{margin:0}
/* ---- Status ---- */
.badge{display:inline-flex;align-items:center;gap:6px;background:var(--head);color:var(--ink-2);border:1px solid transparent;white-space:nowrap}
.badge.draft::before,.badge.warn::before,.badge.issued::before,.badge.ok::before,.badge.sent::before,.badge.info::before,.badge.failed::before,.badge.err::before{content:"";width:6px;height:6px;border-radius:50%;background:currentColor}
.badge.draft,.badge.warn{background:var(--warn-50);color:var(--warn)}
.badge.issued,.badge.ok{background:var(--ok-50);color:var(--ok)}
.badge.sent,.badge.info{background:var(--info-50);color:var(--info)}
.badge.failed,.badge.err{background:var(--err-50);color:var(--err)}
.badge.kind{background:var(--brand-50);color:var(--brand)}
.badge.tag{font-weight:550}
.flash{display:flex;gap:10px;align-items:flex-start;padding:12px 16px;margin-bottom:16px;white-space:pre-wrap;border:1px solid}
.flash.ok{background:var(--ok-50);color:#14532d;border-color:#bbf7d0}
.exp-sup>summary::-webkit-details-marker{display:none}.exp-sup[open] .exp-tog{display:none}.exp-sup>summary .exp-tog::before{content:'▸ '}
.vs-card .vs-top{display:flex;gap:10px;flex-wrap:wrap;align-items:center;justify-content:space-between;margin-bottom:10px}.vs-card .vs-top select{max-width:300px}
.exp-bulk{display:flex;gap:10px;flex-wrap:wrap;align-items:center;position:sticky;top:8px;z-index:5;margin-bottom:14px}
.flash.warn{background:#fff8e6;color:#7a4b00;border-color:#f3d48a}
.flash.err{background:var(--err-50);color:#7a271a;border-color:#fecdca}
.restore{display:flex;gap:10px;align-items:center;flex-wrap:wrap;background:var(--warn-50);border:1px solid #fde68a;color:#78350f;border-radius:var(--r);padding:10px 14px;margin-bottom:14px;font-size:13.5px}
.restore span{flex:1;min-width:220px}
.empty{border:1px dashed var(--line-2);padding:16px;color:var(--mut)}
.warnbox{background:var(--warn-50);border:1px solid #fde68a;padding:16px 18px;margin-bottom:16px}
.warnbox h3{color:var(--warn)}
.mut{color:var(--mut)}.small{font-size:12.5px}.faint{color:var(--faint)}
.big{font-size:22px;font-weight:650}
.sum{font-weight:650;color:var(--ink)}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:16px;margin-bottom:16px}
.kpi{box-shadow:var(--sh)}
.kpi .l{font-size:12.5px;color:var(--mut);font-weight:550}
.kpi .v{font-size:28px;margin-top:4px;font-variant-numeric:tabular-nums}
.kpi .s{font-size:12.5px;color:var(--mut)}
.kpi a{color:inherit}
/* ---- Rechnungseditor / Summen ---- */
.lines input,.lines select{height:34px;padding:0 8px}
.lines td{padding:6px 8px}
.lines textarea.ln-detail{margin-top:4px;font-size:13px;min-height:38px;padding:6px 8px;resize:vertical;line-height:1.4}
.lines select.ln-type{margin-bottom:4px;font-size:13px;color:var(--mut)}
.right{text-align:right}
.totals{margin-left:auto;max-width:380px;box-shadow:none}
.totals td{border:0;padding:4px 14px}
.totals tr.sum td{font-weight:700;color:var(--ink);border-top:1px solid var(--line);padding-top:8px}
.help{font-size:12.5px;color:var(--mut);margin-top:2px}
.hint{background:var(--info-50);border:1px solid #bfdbfe;color:#1e3a8a;padding:12px 14px;border-radius:var(--r);font-size:13.5px}
.kv{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:6px 18px;margin:0}.kv dd{min-width:0;overflow-wrap:anywhere}.kv dd .badge{white-space:normal}.kv dt{color:var(--mut)}.kv dd{margin:0}
/* ---- Diagramm ---- */
.bars{display:flex;align-items:flex-end;gap:6px;height:160px;border-bottom:1px solid var(--line);padding-top:8px}
.bars div{flex:1;background:var(--brand-100);border-radius:3px 3px 0 0;min-width:6px}
.bars div:hover{background:var(--brand)}
.barlabels{display:flex;gap:6px;font-size:11px;color:var(--mut);margin-top:4px}.barlabels span{flex:1;text-align:center;white-space:nowrap;overflow:visible;min-width:6px}
.planned{max-width:720px}
.person{display:flex;gap:12px;align-items:center;padding:6px 0}
.avatar{width:36px;height:36px;border-radius:50%;background:var(--brand-50);color:var(--brand);display:flex;align-items:center;justify-content:center;font-weight:650;font-size:13px;flex:none;border:1px solid var(--brand-100)}
/* ---- Dateien / Upload ---- */
.drop-zone{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;border:1.5px dashed var(--line-2);border-radius:var(--r);background:var(--head);padding:24px 16px;text-align:center;color:var(--mut);cursor:pointer;transition:background .12s,border-color .12s}
.drop-zone:hover,.drop-zone.over{border-color:var(--brand-2);background:var(--brand-50);color:var(--brand)}
.drop-zone .ic{color:var(--brand)}
.drop-zone b{color:var(--ink)}
.drop-zone input{display:none}.drop-zone input[type=file]{display:none!important}
.files{list-style:none;margin:12px 0 0;padding:0;border:1px solid var(--line);border-radius:var(--r);background:#fff}
.files:empty{display:none}
.files li{display:grid;grid-template-columns:auto 1fr auto;gap:4px 12px;align-items:center;padding:10px 14px;border-bottom:1px solid var(--line)}
.files li:last-child{border-bottom:0}
.files .fic{width:34px;height:34px;border-radius:6px;background:var(--brand-50);color:var(--brand);display:flex;align-items:center;justify-content:center}
.files .nm{font-weight:550;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.files .meta{font-size:12px;color:var(--mut)}
.files .bar{grid-column:2/4;height:6px;border-radius:999px;background:var(--line);overflow:hidden}
.files .bar>i{display:block;height:100%;width:0;background:var(--brand);transition:width .2s}
.files li.done .bar>i{background:var(--ok)}
.files li.error .bar>i{background:var(--err)}
.files .act{display:flex;gap:4px;flex-wrap:wrap;align-items:center;justify-content:flex-end}
.files li>div{min-width:0}
.files details.ren{display:contents}.files details.ren>summary{list-style:none;cursor:pointer}.files details.ren>summary::-webkit-details-marker{display:none}.files details.ren>summary::after{content:none!important}.files details.ren[open]>summary{background:var(--tint-2,#f8eff2)}.files .ren-form{order:99;flex-basis:100%;display:flex;gap:6px;align-items:center;justify-content:flex-end;margin-top:4px}.files .ren-form input[name=name]{flex:1;min-width:160px;max-width:420px;height:30px}
@media (max-width:1400px){.cols .files li{grid-template-columns:auto 1fr}.cols .files .act{grid-column:2;justify-content:flex-start}}
/* ---- Moderne Bausteine: Kopfkarte, Fortschritt, Listen ---- */
.hero{display:flex;flex-wrap:wrap;gap:16px 28px;align-items:center}
.hero .facts{display:flex;flex-wrap:wrap;gap:6px 24px;color:var(--mut);font-size:13px}
.hero .facts b{color:var(--ink);font-weight:600}
.hero .acts{display:flex;gap:8px;flex-wrap:wrap;margin-left:auto}
.status-xl{display:inline-flex;align-items:center;gap:8px;font-weight:650;font-size:14px;padding:6px 14px;border-radius:999px}
.status-xl::before{content:"";width:8px;height:8px;border-radius:50%;background:currentColor}
.status-xl.ok{background:var(--ok-50);color:var(--ok)}.status-xl.warn{background:var(--warn-50);color:var(--warn)}
.status-xl.err{background:var(--err-50);color:var(--err)}.status-xl.off{background:var(--head);color:var(--mut)}
.progress{height:8px;border-radius:999px;background:var(--head);overflow:hidden;min-width:120px}
.progress>i{display:block;height:100%;border-radius:999px;background:var(--ok)}
.progress.warn>i{background:#d39b24}.progress.err>i{background:var(--err)}
.list{border-top:1px solid var(--line);margin:0 -22px}
.list>.row{display:flex;gap:14px;align-items:center;padding:14px 22px;border-bottom:1px solid var(--line)}
.list>.row:last-child{border-bottom:0}
.list>.row:hover{background:#fcfbfa}
.dot{display:inline-block;width:10px;height:10px;border-radius:50%;flex:none;background:var(--line-2);vertical-align:middle}
.dot.ok{background:var(--ok)}.dot.warn{background:#d39b24}.dot.err{background:var(--err)}.dot.info{background:var(--info)}
.list .main{flex:1;min-width:0}.list .main b{font-weight:600}
.list .side{display:flex;gap:10px;align-items:center;flex-wrap:wrap;justify-content:flex-end}
.list .when{font-size:12.5px;color:var(--mut);min-width:110px;text-align:right}
.group-title{font-size:11.5px;font-weight:650;letter-spacing:.06em;text-transform:uppercase;color:var(--faint);margin:22px 0 8px}
.group-title:first-child{margin-top:0}
details.pop{position:relative}
details.pop>summary{list-style:none}details.pop>summary::-webkit-details-marker{display:none}
details.pop>.panel{position:absolute;right:0;top:calc(100% + 6px);z-index:15;background:#fff;border:1px solid var(--line);border-radius:var(--r);box-shadow:var(--sh-2);padding:16px;width:min(340px,86vw)}
details.pop>.panel label{margin-top:10px}
details.pop>.panel .btn{margin-top:12px;width:100%;justify-content:center}
.chips{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px}
.chips a{padding:6px 12px;border:1px solid var(--line-2);background:#fff;color:var(--ink-2);font-size:13px;font-weight:550;text-decoration:none}
.chips a.on{color:#fff}
.chips a .n{opacity:.6;margin-left:4px}
.letters{display:flex;flex-wrap:wrap;gap:2px}
.letters a{min-width:30px;height:30px;padding:0 6px;display:inline-flex;align-items:center;justify-content:center;border-radius:var(--r-sm);color:var(--ink-2);font-weight:550;font-size:13px;text-decoration:none}
.letters a:hover{background:var(--head)}
.letters a.on{background:var(--ink);color:#fff}
.pager{display:flex;gap:4px;align-items:center;justify-content:center;flex-wrap:wrap;margin-top:18px}
.pager a{min-width:36px;height:36px;padding:0 10px;display:inline-flex;align-items:center;justify-content:center;border-radius:var(--r-sm);border:1px solid var(--line-2);background:#fff;color:var(--ink-2);font-weight:550;text-decoration:none}
.pager a:hover{background:var(--head)}
.pager a.on{background:var(--ink);border-color:var(--ink);color:#fff}
.pager .gap{color:var(--faint);padding:0 4px}
.menuitem{display:block;padding:8px 10px;border-radius:var(--r-sm);color:var(--ink);text-decoration:none}
.menuitem:hover{background:var(--brand-50);color:var(--brand);text-decoration:none}
.list.sites .no{width:78px;flex:none}
.list.sites .cust{width:260px;flex:none}
.list.sites .ol{width:210px;flex:none}
.person-chip{display:inline-flex;align-items:center;gap:6px;font-weight:550}
.person-chip .av{width:24px;height:24px;border-radius:50%;background:var(--brand-50);color:var(--brand);font-size:10.5px;font-weight:700;display:inline-flex;align-items:center;justify-content:center}
.gear{display:inline-flex;align-items:center;justify-content:center}
.settings-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:16px}
.settings-grid .card{margin:0}
.settings-grid a.set{display:flex;justify-content:space-between;gap:12px;padding:10px 0;border-top:1px solid var(--line);color:var(--ink);text-decoration:none}
.settings-grid a.set:first-of-type{border-top:0}
.settings-grid a.set:hover b{color:var(--brand)}
.settings-grid a.set span{color:var(--mut);font-size:12.5px}
.op{padding:0;overflow:hidden}
.op-head{display:flex;align-items:center;gap:12px;padding:14px 22px;background:var(--head);border-bottom:1px solid var(--line)}
.op-head .no{font-size:18px;font-weight:700}
.op-head .nm{color:var(--mut);font-size:15px;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.op-head .sum{background:var(--brand-50);color:var(--brand);font-weight:700;padding:4px 12px;border-radius:var(--r-sm)}
.op-cols,.op-row{display:grid;grid-template-columns:1fr 130px 130px;gap:8px;padding:6px 22px;align-items:baseline}
.op-cols{font-size:11.5px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--faint);text-align:right;padding-top:8px}
.op-row .r{text-align:right;font-variant-numeric:tabular-nums}
.op-item{border-top:1px solid var(--line);padding:6px 0 10px}
.op-sumline{border-top:1px dashed var(--line);margin:2px 22px 0;padding:6px 0;color:var(--mut)}
.op-saldo{display:flex;align-items:center;gap:12px;justify-content:flex-end;padding:4px 22px 0}
.op-pay{display:flex;align-items:center;gap:8px;justify-content:flex-end;padding:6px 22px 0;flex-wrap:wrap}.op-pay input{max-width:120px;text-align:right}.op-pay select{max-width:170px}
.inline-details{display:inline-block}.inline-details[open]{display:block;width:100%}.inline-details>summary{list-style:none;cursor:pointer}.inline-details>summary::-webkit-details-marker{display:none}
.ln-days{display:flex;gap:6px 10px;align-items:center;margin-top:4px;flex-wrap:wrap}.ln-days[hidden]{display:none}.ln-wd{display:inline-flex;gap:3px;align-items:center;margin:0;font-size:13px;font-weight:400}.ln-wd input{width:auto;margin:0}.ln-period{display:flex;gap:6px;align-items:center;margin-top:4px;flex-wrap:wrap}.ln-period input{max-width:150px;padding:4px 6px;font-size:13px}
.op-paybar{flex-wrap:wrap;gap:8px 12px;align-items:center}
.op-saldo>span.small{margin-right:auto}
.op-saldo .lbl{font-size:11.5px;letter-spacing:.06em;text-transform:uppercase;color:var(--faint)}
.op input[type=checkbox]{width:20px;height:20px}
.op-bar{position:sticky;bottom:12px;z-index:5;box-shadow:var(--sh-2)}
.danger-zone{border-color:#f3d4d4}
.danger-zone>summary{cursor:pointer;font-weight:600;color:var(--err);list-style:none}
.danger-zone>summary::-webkit-details-marker{display:none}
/* ---- Handy ---- */
#burger{display:none}
@media (max-width:900px){.cols{grid-template-columns:1fr}}
@media (max-width:760px){
  .top .in{height:auto;flex-wrap:wrap;padding:10px 14px;gap:10px}
  .top .logo img{height:30px}
  .search{order:3;flex-basis:100%;max-width:none}
  .search kbd,.usr span{display:none}
  .burgerbtn{display:flex;align-items:center;gap:8px;height:44px;padding:0 16px;font-weight:600;cursor:pointer;color:var(--ink)}
  nav.menu .in{display:none;flex-direction:column;padding:0 0 8px}
  #burger:checked~.in{display:flex}
  details.dd>.drop{position:static;box-shadow:none;border:0;margin:0 12px 8px;border-radius:var(--r)}
  nav.menu{position:static}
  main{padding:16px 14px 56px}
  h1{font-size:21px}
  .newform{margin-left:0}
  .formfoot{margin:16px -16px -16px;padding:12px 16px}
  .card{padding:16px}
  .card .tbl,.list{margin:0 -16px}
  .card .tbl th:first-child,.card .tbl td:first-child,.list>.row{padding-left:16px}
  .list>.row{padding-right:16px;flex-wrap:wrap}
  .list .main{flex:1 1 calc(100% - 30px)}
  .list .side{flex:1 1 100%;justify-content:flex-start;padding-left:24px}
  .list .when{text-align:left;min-width:0}
  .list.sites .no{width:auto}
  .list.sites .cust,.list.sites .ol{width:auto;flex:1 1 45%;padding-left:0}
  .kpis{grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
  .kpi{padding:12px}.kpi .s{display:none}
  .op-cols,.op-row{grid-template-columns:1fr 92px 92px;padding-left:16px;padding-right:16px}
  .op-head,.op-saldo{padding-left:16px;padding-right:16px;flex-wrap:wrap}
  .op-sumline{margin:2px 16px 0}
  .op-bar{position:static}.hint-desk{display:none}
  .kpi .v{font-size:19px}
  .hero .acts{margin-left:0}
}
/* ===================================================================================================
   Klassisches Erscheinungsbild (Ahmed 06.10.2026: „modern wie Fortytools, soll nicht nach KI aussehen“):
   Systemschrift, dunkle Bordeaux-Kopfzeile, weiße Menüleiste, Karteireiter, eckigere Kästen ohne Schatten,
   Tabellenköpfe normal geschrieben, kantige Schilder statt runder Pillen.
   =================================================================================================== */
.search input{border-color:#fff}
.search kbd{font-family:inherit}
.usr,.top .right a{color:#fff}
.env{background:#fff3c4;border-color:#fff3c4;color:#6b4e00}
nav.menu .item>summary .ic{opacity:.7}
details.dd>.drop{margin-top:0}
.drop a{font-weight:400}
.drop .soon{border-radius:3px}
h1 .no{font-size:.72em}
.card{border-radius:3px;box-shadow:none;border-color:var(--line)}
.badge.draft::before,.badge.warn::before,.badge.issued::before,.badge.ok::before,.badge.sent::before,.badge.info::before,.badge.failed::before,.badge.err::before{display:none}
.badge.draft,.badge.warn,.badge.issued,.badge.ok,.badge.sent,.badge.info,.badge.failed,.badge.err{padding-left:7px}
.tbl{border-radius:3px;box-shadow:none}
.empty{border-radius:3px;border-style:solid;background:#f3f4f6;text-align:left}
.list .row:hover{background:#f8f9fb}
/* Karteireiter wie Fortytools */
.tabs .cnt{background:#eef0f3}
.tabbody{background:#fff;padding:20px}
.tabbody>.card:last-child{margin-bottom:0}
/* Formular-Abschnitte */
h2.form-section{font-size:17px;margin:26px 0 12px;padding-bottom:6px;border-bottom:1px solid var(--line)}
h2.form-section:first-of-type{margin-top:4px}
/* Kundenübersicht */
.cust-overview{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:24px;align-items:start}
.cust-overview .main-col>*{margin-bottom:26px}
.panel-title{font-size:22px;margin:0 0 10px;color:#22303f}
.panel-title .cnt{font-size:14px;font-weight:400;color:var(--faint)}
.empty-line{background:#f3f4f6;border:1px solid var(--line);border-radius:3px;padding:12px 16px;color:var(--ink-2)}
.side-col>.panel{background:#fff;border:1px solid var(--line-2);border-radius:3px;margin-bottom:16px}
.side-col .panel-head{margin:0;padding:10px 14px;font-size:16px;border-bottom:1px solid var(--line);font-weight:600}
.side-col .panel>:not(.panel-head){margin-left:14px;margin-right:14px}
.side-col .panel>:last-child{margin-bottom:14px}
.side-card{padding:14px}
.side-card .side-actions{float:right}
.side-card .addr{line-height:1.45;margin-bottom:8px}
.side-card .pin{font-size:12px;margin-left:4px}
.tag{display:inline-block;font-size:12px;font-weight:600;color:#fff;background:#8a96a3}
.map{margin-top:12px;display:grid;gap:6px;justify-items:start}
.map iframe{width:100%;height:240px;border:0;display:block}
.map:has(iframe){margin:0!important}
.bank{position:relative;padding:10px 0;border-bottom:1px solid var(--line);margin-top:6px}
.bank .bank-del{position:static;margin:4px 0 0;text-align:right}
.bank-add{margin-top:12px}
.bank-add>summary{list-style:none;cursor:pointer}.bank-add>summary::-webkit-details-marker{display:none}
.bank-add form{margin-top:10px}
.linkbtn:hover{text-decoration:underline}
.panel-foot{text-align:right;margin-top:8px}
.ledger table{background:#fff}
.ledger th.r .total{background:var(--brand-50);padding:3px 8px;border-radius:3px;color:var(--ink)}
.ledger tbody.ledger-item td{border-bottom:0;padding-top:6px;padding-bottom:4px}
.ledger tbody.ledger-item tr.sub td{font-size:13px;padding-top:2px;padding-bottom:2px}
.ledger tbody.ledger-item tr.sum td{border-top:1px solid var(--line);border-bottom:1px solid var(--line-2);padding-bottom:10px}
.ledger .pdf,.ledger-calm .pdf{font-size:11px;font-weight:600;margin-left:8px;color:var(--mut);border:1px solid var(--line-2);border-radius:3px;padding:0 4px}
.ledger td.neg{color:var(--err);font-weight:600}.ledger td.pos{color:var(--ok)}
.revenue{display:grid;grid-template-columns:minmax(0,1fr) 260px;gap:20px;align-items:start}
.revchart{width:100%;height:auto;display:block}
.revchart .grid-line{stroke:#e3e6ea;stroke-width:1}
.revchart .axis{font-size:11px;fill:#5f6b7a}
.revchart .bar{fill:#c98a9e;stroke:#7D1435;stroke-width:1.2}
.revtable td,.revtable th{padding:6px 10px}
.revtable tr.sum td{background:#f3f4f6}
@media (max-width:1000px){.cust-overview,.revenue{grid-template-columns:minmax(0,1fr)}}
@media (max-width:700px){.tabbody{padding:12px}.tabs a,.tabs summary{padding:8px 10px}}

/* Kunde/Objekt: Infospalte links, Reiter rechts (auf jeder Unterseite sichtbar) */
.entity-layout{display:grid;grid-template-columns:290px minmax(0,1fr);gap:20px;align-items:start}
.info-col>.panel{background:#fff;border:1px solid var(--line-2);border-radius:3px;margin-bottom:14px}
.info-col .panel-head{margin:0;padding:9px 14px;font-size:15px;background:#f3f4f6;border-bottom:1px solid var(--line);font-weight:600}
.info-col .panel>:not(.panel-head):not(.side-actions){margin-left:14px;margin-right:14px}
.info-col .panel>:last-child{margin-bottom:12px}
.info-col .side-card{padding:12px 0}
.info-col .side-card>*{margin-left:14px;margin-right:14px}
.info-col .side-actions{float:right;margin-right:12px}
.info-col .kv{grid-template-columns:auto 1fr;gap:4px 10px;margin-top:8px}
.content-col{min-width:0}
.main-col>*{margin-bottom:26px}
@media (max-width:1000px){.entity-layout{grid-template-columns:minmax(0,1fr)}}

/* ---- Portal-Stil (wie das alte Portal: Lieferanten, Bestellungen) ---- */
.portal .page-head{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;flex-wrap:wrap}
.portal .page-head h1{margin:0;color:var(--ink)}
.portal .eyebrow{margin-bottom:4px}
.portal .page-head .sub{margin-top:2px}
.portal .page-head .acts{display:flex;gap:8px;flex-wrap:wrap}
.due-banner{display:flex;gap:14px;align-items:flex-start;padding:14px 16px;border-radius:12px;border:1px solid;border-left-width:4px;margin-bottom:18px;color:var(--ink)}
.due-banner:hover{text-decoration:none;filter:brightness(.98)}
.due-banner.err{background:var(--err-50);border-color:#f1c4c4;border-left-color:var(--err)}
.due-banner.warn{background:var(--warn-50);border-color:#f3dfae;border-left-color:var(--warn)}
.due-banner .ico{flex:none;width:34px;height:34px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:800;color:#fff;background:var(--err)}
.due-banner.warn .ico{background:var(--warn)}
.due-banner.ok{background:#eef7ea;border-color:#cfe6c4;border-left-color:var(--ok)}.due-banner.ok .ico{background:var(--ok)}
/* Einstellungen wie Fortytools */
.set-wrap{display:grid;grid-template-columns:minmax(0,1fr) 220px;gap:28px;align-items:start}
.set-sec{background:#fff;border:1px solid var(--line);border-radius:12px;padding:6px 20px 10px;margin-bottom:16px;scroll-margin-top:16px}
.set-sec h2{font-size:16px;margin:12px 0 4px}
.set-item{display:flex;flex-direction:column;gap:2px;padding:11px 0;border-top:1px solid var(--line);color:var(--ink)}
.set-sec h2+.set-item{border-top:0}
.set-item b{color:var(--brand);font-weight:600}.set-item span{font-size:13px;color:var(--mut)}
.set-item:hover{text-decoration:none}.set-item:hover b{text-decoration:underline}
.set-toc{position:sticky;top:16px;display:flex;flex-direction:column;gap:2px;border-left:2px solid var(--line);padding-left:14px}
.set-toc-t{font-size:12px;font-weight:700;color:var(--mut);text-transform:uppercase;letter-spacing:.04em;margin-bottom:6px}
.set-toc a{font-size:14px;color:var(--ink-2);padding:3px 0}
summary.gear{list-style:none;cursor:pointer}summary.gear::-webkit-details-marker{display:none}
@media (max-width:860px){.set-wrap{grid-template-columns:1fr}.set-toc{display:none}}
/* Glasreinigung */
.badge.gp-team_a{background:#f4e3e7;color:var(--brand)}.badge.gp-team_b{background:#fbf3dc;color:#8b6914}
.gp-card .lc-head{align-items:flex-start}.gp-date{display:flex;flex-direction:column;align-items:flex-end;min-width:64px}.gp-date b{font-size:18px}.gp-date span{font-size:11px;color:var(--mut)}
.gp-note{margin-top:8px;padding:6px 10px;background:var(--warn-50);border-radius:8px;font-size:13px}
.gp-contacts{display:flex;flex-direction:column;gap:2px;margin-top:6px;font-size:13px}
.gp-group{margin:18px 0 4px;font-size:15px;color:var(--brand,#7d1435)}
.gp-info{background:var(--bg-soft,#f6f5f5);border-radius:8px;padding:10px 12px;font-size:13.5px;margin-top:10px}
.gp-info b{font-weight:600}
.gp-parts{display:flex;flex-wrap:wrap;gap:6px 14px}
.gp-parts label{display:inline-flex;gap:6px;align-items:center;font-weight:400;margin:0}
.gp-acts{display:flex;gap:6px;flex-wrap:wrap;align-items:center}.gp-acts .small{margin-right:auto}
.gp-dayrow{display:grid;grid-template-columns:170px 120px 120px auto;gap:8px;margin-bottom:6px;align-items:center}
.gp-ap{display:grid;grid-template-columns:1.2fr 1fr 1fr 1.2fr;gap:8px;margin-bottom:6px}
.gp-wish{display:flex;flex-direction:column;gap:6px}.gp-months{display:flex;flex-wrap:wrap;gap:4px}
.gp-months label{margin:0}.gp-months input{position:absolute;opacity:0}.gp-months span{display:inline-block;padding:4px 8px;border:1px solid var(--line-2);border-radius:6px;font-size:12px;cursor:pointer}
.gp-months input:checked+span{background:var(--brand);border-color:var(--brand);color:#fff}
.gp-unit{display:flex;justify-content:space-between;gap:12px;align-items:center;padding:8px 0;border-top:1px solid var(--line)}
.gp-pick{display:flex;gap:10px;align-items:center;padding:6px 0;border-top:1px solid var(--line);margin:0}
.gp-calbar .gp-month{min-width:150px;text-align:center}
.gp-cal{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:1px;background:var(--line);border:1px solid var(--line);border-radius:12px;overflow:hidden}
.gp-wd{background:var(--head);font-size:12px;font-weight:700;padding:6px;text-align:center}
.gp-cell{background:#fff;min-height:96px;padding:4px 5px;display:flex;flex-direction:column;gap:2px;font-size:11px}
.gp-cell.out{opacity:.45}.gp-cell.we{background:#faf8f5}.gp-cell.fer{background:#fdf6e3}.gp-cell.today{background:#eaf2fd}.gp-cell.hol{background:#fdecec}
.gp-dn{font-weight:700;color:var(--ink);font-size:12px}.gp-f{display:inline-block;margin-left:4px;font-size:9px;background:#b88c1a;color:#fff;border-radius:3px;padding:0 3px}
.gp-hol{font-size:10px;color:var(--err)}
.gp-ev{display:block;border-left:3px solid var(--faint);padding:1px 4px;background:var(--head);border-radius:3px;color:var(--ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.gp-ev.gp-team_a{border-left-color:var(--brand)}.gp-ev.gp-team_b{border-left-color:#b88c1a}.gp-ev span{color:var(--mut)}
@media print{.menu,.topbar,header,.tabs,.stat-grid,.toolbar,.page-head .acts,.flash{display:none!important}.gp-cell{min-height:80px}}
@media (max-width:760px){.gp-cal{grid-template-columns:repeat(7,minmax(44px,1fr));font-size:9px}.gp-ev span{display:none}.gp-ap,.gp-dayrow{grid-template-columns:1fr 1fr}}
/* Grundreinigung */
.gr-prog{display:flex;align-items:center;gap:12px;margin-bottom:12px;font-size:13px;font-weight:600;color:var(--mut)}.gr-prog .progress{flex:1;height:6px;background:var(--line);border-radius:3px;overflow:hidden}
.gr-prog .progress div{height:100%;background:var(--brand);transition:width .2s}
.gr-step h3{margin-top:0}.gr-floor{display:grid;grid-template-columns:1.2fr 1fr 1fr auto;gap:8px;margin-bottom:6px}
.gr-live{font-size:14px;margin-top:10px}.gr-box{margin-top:12px;padding:12px 14px;border-radius:10px;background:var(--head);font-size:13px;display:flex;flex-direction:column;gap:3px}
.gr-box:empty{display:none}.gr-big{font-size:15px;margin-top:4px}
/* Tiefgarage */
.tg-row{display:flex;justify-content:space-between;gap:10px;align-items:center;flex-wrap:wrap;padding:8px 10px;margin-top:8px;border-radius:8px;background:var(--head)}
.tg-row.ok{background:var(--ok-50)}.tg-row.done{background:#f2f2f2;color:var(--mut)}
/* Bewerber */
.bw-count{display:flex;flex-direction:column;align-items:flex-end;text-align:right}.bw-count span{font-size:10px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:var(--mut)}
.bw-count b{font-size:24px}.bw-chips{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
.bw-kv{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:12px;margin-bottom:12px}
.bw-match{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 0;border-top:1px solid var(--line);color:var(--ink)}
.bw-match:hover{text-decoration:none;background:var(--head)}
.bw-doc{display:flex;gap:10px;align-items:center;padding:6px 0;border-top:1px solid var(--line)}.bw-doc a{flex:1}
.bw-days{display:flex;flex-direction:column;gap:6px}.bw-day{display:grid;grid-template-columns:70px 220px 120px 120px;gap:8px;align-items:center}
.bw-day .chk{margin:0}.badge.gold{background:#fbf3dc;color:#8b6914}.badge.brand{background:var(--brand);color:#fff}
@media (max-width:640px){.bw-day{grid-template-columns:60px 1fr;}.bw-day input[type=time]{grid-column:2}}
/* Akquise */
.ak-funnel{background:#fff;border:1px solid var(--line);border-radius:12px;padding:16px}
.ak-funnel-h{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;font-size:13px;margin-bottom:12px}
.ak-funnel-h>span:first-child{font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--mut)}
.ak-stages{display:grid;grid-template-columns:repeat(4,1fr);gap:6px}
.ak-stage-w{display:flex;flex-direction:column;align-items:center;gap:2px}
.ak-stage{width:100%;display:flex;flex-direction:column;align-items:center;padding:10px 6px;border-radius:10px;border:1px solid var(--line-2);background:var(--head);color:var(--ink)}
.ak-stage:hover{text-decoration:none;filter:brightness(.97)}
.ak-stage b{font-size:24px;line-height:1.1}.ak-stage span{font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;text-align:center}
.ak-stage.info{background:#e6f0fb;border-color:#bcd3f2;color:#1a56cc}.ak-stage.warn{background:var(--warn-50);border-color:#f3dfae;color:var(--warn)}
.ak-stage.ok{background:var(--ok-50);border-color:#bfe3cd;color:var(--ok)}
.ak-arrow{color:var(--faint);font-size:12px}
.ak-funnel-f{display:flex;gap:18px;margin-top:10px;padding-top:8px;border-top:1px dashed var(--line-2);font-size:13px}
.pill.pill-err{border-color:var(--err);color:var(--err)}.pill.pill-warn{border-color:var(--warn);color:var(--warn)}
.list-cards{flex-direction:column}
.ak-over{color:var(--err);font-weight:600}.ak-today{color:var(--warn);font-weight:600}
.ak-types{display:grid;grid-template-columns:repeat(3,1fr);margin-bottom:6px}.ak-types>label>span{display:block;text-align:center}
.ak-acts{list-style:none;padding:0;margin:0}.ak-acts li{display:flex;justify-content:space-between;gap:10px;padding:8px 0;border-top:1px solid var(--line)}
@media (max-width:640px){.ak-types{grid-template-columns:repeat(2,1fr)}.ak-stage b{font-size:20px}}
/* Eigen-Compliance */
.eyebrow.ec-err{color:var(--err)}.eyebrow.ec-warn{color:var(--warn)}.eyebrow.ec-ok{color:var(--ok)}
.ec-group{background:#fff;border:1px solid var(--line);border-radius:12px;margin-bottom:12px;padding:4px 16px}
.ec-group>summary{display:flex;align-items:center;gap:10px;padding:10px 0;cursor:pointer;font-weight:700}
.ec-cat{flex:1}.ec-dot{width:8px;height:8px;border-radius:50%;background:var(--ok)}.ec-dot.err{background:var(--err)}.ec-dot.warn{background:var(--warn)}
.ec-doc{display:grid;grid-template-columns:1fr auto auto;gap:12px;align-items:center;padding:10px 0;border-top:1px solid var(--line)}
.ec-doc.sub{padding-left:14px;border-left:2px solid var(--line);border-top:0}
.ec-name{font-weight:600}.ec-pflicht{margin-left:8px;font-size:10px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--brand);border:1px solid currentColor;border-radius:4px;padding:1px 5px}
.ec-meta{display:flex;flex-wrap:wrap;gap:4px 12px;font-size:12px;color:var(--mut);margin-top:2px}
.ec-valid.err{color:var(--err)}.ec-valid.warn{color:var(--warn)}
.ec-acts{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}
.ec-up,.inline-form{display:inline;margin:0}.ec-up label{margin:0;cursor:pointer}
.linkbtn{background:none;border:0;padding:0;color:var(--brand);font:inherit;cursor:pointer}
.ec-arch{font-size:12px;color:var(--mut);margin-top:4px}.ec-arch summary{cursor:pointer;color:var(--brand)}
.ec-add{display:flex;gap:6px;flex-wrap:wrap;padding:6px 0 10px 14px}.ec-add input{max-width:220px;padding:5px 9px}
.ec-checks{display:flex;flex-direction:column;gap:8px}
.ec-chk{display:grid;grid-template-columns:1fr auto 260px;gap:12px;align-items:center;background:#fff;border:1px solid var(--line);border-radius:10px;padding:10px 14px}
.ec-chk .chk-nein>input:checked+span{background:#fde2e2;color:#8a1c1c}.ec-chk .chk-na>input:checked+span{background:#ececec;color:#444}
.ec-rc{display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--line)}.ec-warn{color:var(--warn)}
@media (max-width:760px){.ec-doc{grid-template-columns:1fr auto}.ec-acts{grid-column:1/-1;justify-content:flex-start}.ec-chk{grid-template-columns:1fr}}
/* Kassenbuch */
.kb-list{display:flex;flex-direction:column;gap:6px}
.kb-day{display:flex;justify-content:space-between;align-items:baseline;gap:12px;flex-wrap:wrap;margin:14px 2px 2px;font-size:13px}
.kb-day-t{font-weight:700;color:var(--ink)}.kb-day-s{display:flex;gap:14px;color:var(--mut)}
.kb-pos{color:var(--ok)}.kb-neg{color:var(--err)}
.kb-row{display:grid;grid-template-columns:74px 1fr auto;gap:14px;align-items:center;background:#fff;border:1px solid var(--line);border-left:3px solid var(--err);border-radius:10px;padding:10px 14px;color:var(--ink)}
.kb-row:hover{text-decoration:none;border-color:var(--line-2)}
.kb-row:has(.kb-amt .kb-pos){border-left-color:var(--ok)}
.kb-row.storno{opacity:.55}.kb-row.storno .kb-desc{text-decoration:line-through}
.kb-date{display:flex;flex-direction:column;font-size:13px}.kb-date span{font-size:11px;color:var(--faint)}
.kb-desc{font-weight:600}.kb-meta{display:flex;gap:10px;flex-wrap:wrap;font-size:12px;color:var(--mut);margin-top:2px}
.kb-has{color:var(--brand)}
.kb-amt{text-align:right;font-weight:700;font-variant-numeric:tabular-nums}.kb-saldo{font-size:12px;font-weight:500;color:var(--mut)}
.kb-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:12px}
.kb-card{background:#fff;border:1px solid var(--line);border-radius:12px;overflow:hidden;color:var(--ink)}
.kb-card:hover{text-decoration:none;border-color:var(--line-2)}
.kb-thumb{height:150px;background:var(--head);display:flex;align-items:center;justify-content:center;font-weight:700;color:var(--mut)}
.kb-thumb img{width:100%;height:100%;object-fit:cover}
.kb-info{padding:10px 12px;display:flex;flex-direction:column;gap:2px}
@media (max-width:640px){.kb-row{grid-template-columns:56px 1fr}.kb-amt{grid-column:2;text-align:left}}
.due-banner .lines{display:flex;flex-direction:column;font-size:13px;color:var(--ink-2);margin-top:2px}
.stat-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr))}
.stat-card{display:flex;flex-direction:column;background:#fff;border:1px solid var(--line);border-radius:14px;color:var(--ink);transition:border-color .15s,box-shadow .15s}
.stat-card:hover{text-decoration:none;border-color:var(--line-2);box-shadow:0 4px 6px -1px rgba(0,0,0,.06)}
.stat-card .stat-num{line-height:1.15}
.stat-card .stat-hint{font-size:12px;color:var(--faint)}
.stat-card.tone-ok .stat-num{color:var(--ok)}.stat-card.tone-err .stat-num{color:var(--err)}
.stat-card.tone-warn .stat-num{color:var(--warn)}.stat-card.tone-brand .stat-num{color:var(--brand)}
.toolbar{display:flex;align-items:center;flex-wrap:wrap;background:#fff;border:1px solid var(--line);border-radius:12px;margin-bottom:16px}
.toolbar .search-input{flex:1;min-width:200px;padding:9px 13px;border:1px solid var(--line-2);font-size:14px}
.pills{display:flex;gap:6px;flex-wrap:wrap}
.pill{border:1px solid var(--line-2);background:#fff;font-size:13px;font-weight:600;color:var(--ink-2)}
.pill span{color:var(--faint);font-weight:500;margin-left:3px}
.pill:hover{text-decoration:none;border-color:var(--ink-2)}
.pill.on{color:#fff}.pill.on span{color:#cfd3d8}
.toggle{display:inline-flex;align-items:center;gap:8px;font-size:13px;color:var(--mut)}
.toggle:hover{text-decoration:none;color:var(--ink)}
.toggle .sw{width:30px;height:17px;border-radius:999px;background:var(--line-2);position:relative;transition:background .15s}
.toggle .sw::after{content:"";position:absolute;top:2px;left:2px;width:13px;height:13px;border-radius:50%;background:#fff;transition:left .15s}
.toggle .sw.on{background:var(--brand)}.toggle .sw.on::after{left:15px}
.list-cards{display:grid;gap:12px;margin-bottom:16px}
.lc{display:block;background:#fff;border:1px solid var(--line);border-radius:14px;padding:16px 20px;color:var(--ink);transition:border-color .15s,box-shadow .15s}
.lc:hover{text-decoration:none;border-color:var(--line-2);box-shadow:0 4px 6px -1px rgba(0,0,0,.06)}
.lc.lc-inactive{background:var(--bg);color:var(--mut)}
.lc.empty{color:var(--mut);text-align:center}
.lc-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px}
.lc-right{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}
.lc-name{font-weight:600;font-size:15px;letter-spacing:-.005em}
.lc-sub{font-size:13px;color:var(--mut);margin-top:2px}
.nu-tag{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;color:var(--brand);background:var(--brand-50);padding:2px 7px;border-radius:4px;margin-right:8px;vertical-align:1px}
.lc-details{display:flex;flex-wrap:wrap;gap:4px 16px;font-size:13px;color:var(--mut);margin-top:8px}
.lc-details span+span::before{content:"·";margin-right:16px;margin-left:-10px;color:var(--faint)}
.lc-foot{margin-top:12px;padding-top:10px;border-top:1px dashed var(--line-2)}
.compl-head{display:flex;justify-content:space-between;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:.04em;color:var(--mut);margin-bottom:5px}
.compl-head b{color:var(--ink)}
.lc .progress{height:6px}
.lc-miss{font-size:12.5px;color:var(--err);margin-top:6px}
.sup-tbl td{vertical-align:top}.sup-name{font-weight:600;color:var(--ink)}.sup-tbl .progress{margin:4px 0 2px}.sup-tbl .compl-head{display:flex;justify-content:space-between;gap:8px}
.lc-exp{font-size:12.5px;color:var(--warn);margin-top:3px}
.badge.muted{background:var(--head);color:var(--mut);border:1px solid var(--line)}
.bs-table{background:#fff;border:1px solid var(--line);border-radius:14px;overflow:hidden;margin-bottom:16px}
.bs-tr{display:grid;grid-template-columns:120px minmax(0,1fr) 170px 130px 170px 170px;gap:14px;align-items:center;padding:11px 16px;border-top:1px solid var(--line);font-size:13px;color:var(--ink)}
@media (max-width:1400px){.bs-tr{grid-template-columns:96px minmax(160px,1fr) 130px 110px 130px 140px;gap:10px}}
a.bs-tr:hover{text-decoration:none;background:var(--head)}
.bs-th{border-top:0;background:var(--head);font-size:12px;font-weight:700;color:var(--mut)}
.bs-tr .r{text-align:right}
.bs-tr.empty{display:block;color:var(--mut);text-align:center}
.bs-sel{display:flex;align-items:center;border-top:1px solid var(--line)}.bs-sel>input{flex:0 0 auto;width:16px;height:16px;margin:0 0 0 14px}.bs-sel>.bs-tr{flex:1;min-width:0;border-top:0}.bs-sel-h{border-top:0;background:var(--head)}.nu-tpl{display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;padding:9px 0;border-top:1px solid var(--line)}.nu-tpl-name{flex:1 1 240px}.nu-tpl label{display:inline-flex;gap:5px;align-items:center;margin:0}.nu-tpl input[type=date]{width:auto}
.bs-nr{font-weight:700;color:var(--brand);font-variant-numeric:tabular-nums;white-space:nowrap}
.bs-sub{display:block;font-size:12px;color:var(--mut)}
.bs-pill{font-size:11px;font-weight:650;padding:3px 9px;border-radius:999px;white-space:nowrap}
.bs-ok{background:var(--ok-50);color:var(--ok)}.bs-info{background:var(--info-50);color:var(--info)}
.bs-warn{background:var(--warn-50);color:var(--warn)}.bs-err{background:var(--err-50);color:var(--err)}
.bs-grey{background:var(--head);color:var(--mut)}
@media (max-width:820px){.bs-tr{grid-template-columns:1fr 1fr}.bs-th{display:none}}

/* ---- Planungstafel wie Fortytools ---- */
.seg{display:inline-flex;border:1px solid var(--line-2);border-radius:8px;overflow:hidden;background:#fff;flex-wrap:wrap}
.seg>a,.seg>label>span{display:inline-block;padding:7px 13px;font-size:13px;font-weight:600;color:var(--ink-2);border-right:1px solid var(--line);cursor:pointer;user-select:none}
.seg>a:last-child,.seg>label:last-child>span{border-right:0}
.seg>a:hover{text-decoration:none;background:var(--head)}
.seg>a.on{background:var(--head);box-shadow:inset 0 -2px 0 var(--brand);color:var(--ink)}
.seg>label{margin:0;display:inline-flex}.seg>label>input{position:absolute;opacity:0;pointer-events:none}
.seg>label>input:checked+span{background:#dcefd3;color:#1f4d1a}
.seg>label>input:focus-visible+span{outline:2px solid var(--brand);outline-offset:-2px}
.seg.big>label>span{padding:9px 22px;font-size:14px}
.ma-filter{position:relative}
.ma-filter>summary{list-style:none;cursor:pointer;border:1px solid var(--line-2);border-radius:8px;padding:7px 12px;font-size:13px;color:var(--mut);background:#fff;min-width:200px}
.ma-filter>summary::-webkit-details-marker{display:none}
.ma-filter .pop{position:absolute;z-index:30;top:calc(100% + 4px);left:0;width:330px;background:#fff;border:1px solid var(--line-2);border-radius:10px;box-shadow:var(--sh-2);padding:10px}
.ma-filter .list{max-height:320px;overflow:auto;margin:8px 0;display:flex;flex-direction:column}
.ma-filter label{display:flex;gap:8px;align-items:center;font-weight:400;font-size:13px;padding:4px 2px;margin:0}
.ma-filter .foot{display:flex;justify-content:space-between;align-items:center}
.pb .page-head h1{font-size:30px}
.pb-sec{background:#fff;border:1px solid var(--line);border-radius:12px;margin-bottom:18px;overflow:auto}
.pb-bar{display:flex;justify-content:space-between;align-items:center;padding:12px 16px;color:#fff;font-size:15px}
.pb-bar span{font-size:13px;opacity:.85}
.pb-bar.light{color:var(--ink);border-bottom:1px solid var(--line)}
.pb-grid{display:grid;min-width:min-content;padding:10px 14px 14px;border-bottom:1px solid var(--line)}
.pb-grid:last-child{border-bottom:0}
.pb-rh{font-weight:700;font-size:14px;padding:8px 6px;border-radius:6px 0 0 6px;display:flex;align-items:center}
.pb-dh{background:var(--head);padding:8px 6px;font-size:12px;color:var(--mut);border-left:1px solid #fff;line-height:1.3}
.pb-dh b{color:var(--ink-2)}
.pb-dh.today{background:#fff3b8}.pb-dh.hol{background:#cfe3f5}.pb-dh.we{color:var(--faint)}
.pb-dh .hn{display:block;font-size:11px;color:#1a4f86;font-weight:600}
.pb-rn{display:flex;flex-direction:column;justify-content:center;padding:6px 8px 6px 2px;font-size:13.5px;border-top:1px solid var(--line);min-height:44px}
.pb-rn a{color:var(--ink);font-weight:500}
.pb-c{border-top:1px solid var(--line);border-left:1px solid var(--line);padding:3px;min-height:44px;display:flex;flex-direction:column;gap:3px}
.pb-ev[draggable=true]{cursor:grab}.pb-ev.dragging{opacity:.45}.pb-c.drop-ok{outline:2px dashed #7d1435;outline-offset:-2px;background:#f7edf1!important}body.pb-dnd .pb-c[data-drop]{transition:background .12s}
.pb-c.hol{background:#eef5fb}.pb-c.today{background:#fffbe6}.pb-c.abs{background:repeating-linear-gradient(135deg,#fff,#fff 6px,#fbeaea 6px,#fbeaea 12px)}
.pb-abs{font-size:11px;color:var(--err);font-weight:600;padding:1px 4px}
.pb-ev{display:block;border-radius:4px;padding:3px 6px;font-size:12px;line-height:1.3;color:#1d1d1f;background:#fff;box-shadow:inset 0 0 0 1px #c9c4c7;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;min-width:0}
.pb-ev:hover{text-decoration:none;filter:brightness(1.08)}
.pb-ev .t{display:block;font-weight:700;overflow:hidden;text-overflow:ellipsis}
.pb-ev .m{display:block;font-size:11px;opacity:.92;overflow:hidden;text-overflow:ellipsis}
.pb-ev.open{background:#8e959e;color:#fff;box-shadow:none}.pb-ev.done{background:#7d1435;color:#fff;box-shadow:none}.pb-ev.changed{background:#fff;box-shadow:none;outline:1.5px dashed #7d1435;outline-offset:-1.5px}
.pb-ev.absent{background:#f6d4d4;color:#7a1f1f;text-decoration:line-through}
.pb-ev .m.a{opacity:.8}
.pb-ev.full,.pb-ev.full .t,.pb-ev.full .m{white-space:normal;overflow-wrap:anywhere}
.pb-sec.drag{cursor:grabbing;user-select:none}
.pb-rh,.pb-rn{position:sticky;left:0;z-index:2;background:#fff}.pb-rh{background:var(--head)}
.ev-dlg{border:0;border-radius:14px;padding:0;width:min(520px,94vw);box-shadow:0 20px 60px rgba(0,0,0,.25)}
.ev-dlg::backdrop{background:rgba(20,10,15,.35)}
.ev-dlg .hd{display:flex;justify-content:space-between;gap:10px;padding:16px 18px;color:#fff;background:#5a0f26}
.ev-dlg .hd.open{background:#8e959e}.ev-dlg .hd.done{background:#7d1435}.ev-dlg .hd.changed{background:#9b4560}.ev-dlg .hd.absent{background:#b3261e}
.ev-dlg .hd h3{margin:2px 0;font-size:18px;color:#fff}.ev-dlg .hd .small{opacity:.9}
.ev-dlg .x{background:none;border:0;color:#fff;font-size:24px;cursor:pointer;line-height:1}
.ev-dlg .bd{padding:10px 18px}
.ev-dlg .r{display:grid;grid-template-columns:120px 1fr;gap:10px;padding:7px 0;border-bottom:1px solid var(--line);font-size:14px}
.ev-dlg .r span{color:var(--mut)}.ev-dlg .r b{font-weight:500;white-space:pre-line}
.ev-dlg .ft{display:flex;flex-wrap:wrap;gap:8px;padding:12px 18px 16px}
/* ---- Termin oder Terminserie planen ---- */
.portal h1 .x{color:var(--brand);font-weight:400;margin-right:6px}
.portal h1 .x:hover{text-decoration:none}
.tp{background:#fff;border:1px solid var(--line);border-radius:12px;padding:8px 0}
.tp-row{display:grid;grid-template-columns:56px minmax(0,1fr);gap:8px;padding:16px 22px 16px 10px;border-bottom:1px solid var(--line)}
.tp-row:last-of-type{border-bottom:0}
.tp-ic{font-size:22px;color:var(--faint);text-align:center;padding-top:4px}
.tp-main{display:flex;flex-direction:column;gap:12px;min-width:0}
.tp-main>select{max-width:640px}
.tp-line{display:flex;gap:14px;align-items:center;flex-wrap:wrap}
.tp-time{display:inline-flex;flex-wrap:wrap;gap:8px;align-items:center;max-width:100%}
.tp-days{display:block}.tp-days summary{cursor:pointer;color:var(--accent,#7D1435);font-size:13px}.tp-daytab{margin-top:6px;border-collapse:collapse;width:auto!important;max-width:100%}.tp-daytab tr{background:none!important}.tp-daytab th{text-align:left;padding:3px 10px 3px 0;font-weight:600;width:34px;vertical-align:middle;border:0}.tp-daytab td{border:0}.tp-daytab td{padding:3px 12px 3px 0;white-space:nowrap}.tp-daytab input[type=time]{width:auto}
.tp-time input[type=date]{width:150px}.tp-time input[type=time]{width:110px}
.tp-dur{font-weight:600;color:var(--ink-2);background:var(--head);border:1px solid var(--line-2);border-radius:6px;padding:6px 10px}
.tp-cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:18px}
.emp-row{display:flex;gap:6px;margin-bottom:6px;align-items:center}.emp-row select{flex:1}
#emp-add{width:100%;justify-content:center}
.tp-foot{display:flex;justify-content:flex-end;align-items:center;gap:10px;background:#eef1f8;margin:8px 0 -8px;padding:14px 22px;border-radius:0 0 12px 12px}
.tp-foot .small{margin-right:auto}
@media (max-width:700px){.tp-row{grid-template-columns:1fr}.tp-ic{display:none}}
.tp-grid{display:grid;grid-template-columns:170px 130px 130px 110px 100px minmax(170px,210px);gap:10px 14px;align-items:end;max-width:900px}
.tp-f{display:flex;flex-direction:column;gap:4px;min-width:0;margin:0;font-weight:400}
.tp-f>span:first-child{font-size:12.5px;color:var(--mut);font-weight:500}
.tp-f input{width:100%!important;max-width:100%!important;margin:0}
.tp-f .chk{display:flex;align-items:center;gap:6px;min-height:20px}.tp-f .chk label{margin:0;font-size:12.5px;color:var(--mut);font-weight:500}
.tp-grid .tp-dur{display:flex;align-items:center;height:42px;box-sizing:border-box;padding:0 10px;white-space:nowrap}
.tp-warn{background:#fff4e5;border:1px solid #f0c27a;border-left:3px solid #d98b00;color:#7a4a00;border-radius:8px;padding:8px 12px;font-size:13.5px}
.tp-cols .chk{display:flex;gap:8px;align-items:flex-start}.tp-cols .chk input{margin-top:2px;flex:0 0 auto}.emp-row{flex-wrap:wrap}.emp-hint{flex-basis:100%;margin:-2px 0 2px 2px}.emp-hint:empty{display:none}.emp-hint.bad{color:#b3261e;font-weight:600}
@media (max-width:1100px){.tp-grid{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media (max-width:560px){.tp-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}

/* ===================================================================================================
   Modernes Erscheinungsbild (Ahmed 06.10.2026, Runde 6: „moderner“, Vorbild: altes Viva-Portal):
   Inter, warmes Off-White, weiße Karten mit feiner Linie und weichem Schatten, Radius 10–14 px,
   Bordeaux nur für Kopfzeile, Hauptknöpfe und Markierungen; Pillen-Schilder, Reiter als Unterstreichung.
   Ersetzt das „klassische“ Erscheinungsbild weiter oben (bleibt als Grundlage stehen).
   =================================================================================================== */
body{font:14px/1.55 Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased;color:var(--ink)}
/* Kopf: Bordeaux mit Logo-Karte, Suche als helle Pille */
.top .logo{border-radius:10px}
/* Menü: weiß, aktiver Punkt unterstrichen */
nav.menu{background:rgba(255,255,255,.95);backdrop-filter:saturate(1.4) blur(8px);-webkit-backdrop-filter:saturate(1.4) blur(8px);border-bottom:1px solid var(--line);box-shadow:0 1px 0 rgba(0,0,0,.02)}
nav.menu .in{padding:0 16px;gap:2px}
nav.menu .item>summary,nav.menu a.item{height:48px;border-radius:0;color:var(--ink-2);font-weight:550;padding:0 14px;border-bottom:2px solid transparent}
nav.menu .item>summary:hover,nav.menu a.item:hover,nav.menu details[open]>summary{background:transparent;color:var(--brand)}
nav.menu .item.on>summary,nav.menu a.item.on{background:transparent;color:var(--brand);border-bottom-color:var(--brand)}
main{padding-top:28px}
h1{color:var(--ink)}
h1 .no{font-weight:500;color:var(--faint)}
h2{letter-spacing:-.01em;color:var(--ink)}
/* Flächen */
.card,.tbl,.kpi,.side-col>.panel{border-radius:14px;border:1px solid var(--line);box-shadow:var(--sh);background:#fff}
.card:hover{box-shadow:var(--sh)}
.kpi .v{font-weight:750;letter-spacing:-.02em}
.empty,.empty-line{border:1px dashed var(--line-2);background:#fff;color:var(--mut)}
/* Knöpfe & Felder */
input,select,textarea{border-color:var(--line-2)}
input:focus,select:focus,textarea:focus{border-color:#b89d6e;box-shadow:0 0 0 3px rgba(184,157,110,.22);outline:none}
/* Tabellen */
th{letter-spacing:0}
/* Schilder als Pillen */
.tag{border-radius:999px;padding:1px 9px}
.tag,.badge.tag{background:#f1f2f5;color:#3f4652;border:1px solid #e2e4e9;font-weight:550}
.tag.ok{background:#eaf5ec;color:#1f6b2c;border-color:#cfe6d4}.tag.warn{background:#fff6e0;color:#8a5a00;border-color:#f0dfb0}.tag.err{background:#fdecec;color:#9b1c1c;border-color:#f3cccc}
.chips a{border-radius:999px}
.chips a.on{background:var(--ink);border-color:var(--ink)}
.tabs .cnt{border-radius:999px}
/* Reiter: Unterstreichung, Inhalt in weißer Karte */
.tabs a,.tabs summary{border:0;border-bottom:2px solid transparent;border-radius:0;color:var(--mut);margin-bottom:-1px;background:transparent}
.tabs a:hover,.tabs summary:hover{color:var(--ink);background:transparent}
.tabs a.on{background:transparent;border:0}
.tabbody{border:1px solid var(--line);border-top:0}
.side-col .panel-head{background:var(--head);border-radius:14px 14px 0 0}
.panel-title{font-weight:700;letter-spacing:-.01em}
.side-card,.info-col,.side-col{overflow-wrap:anywhere}

/* ===================================================================================================
   Runde 9 (Ahmed 06.10.2026: „Design auf jeder Seite neu, modern, schön, nicht wie mit KI“; Vorbilder Planday,
   Blink, zvoove): App-Rahmen mit dunkler Seitenleiste links, schlanke weiße Kopfzeile, ruhige Flächen.
   Regeln: eine Akzentfarbe (Bordeaux) sparsam, Linien statt Schatten, Radius 6–8 px, keine Verläufe,
   klare Typografie (Inter), Zahlen tabellarisch, Tabellen statt Kachel-Flut.
   =================================================================================================== */
:root{
  --brand:#7D1435;--brand-2:#8B2332;--brand-d:#5f0f28;--brand-50:#f8eef1;--brand-100:#f0dbe2;
  --side:#7D1435;--side-2:rgba(255,255,255,.11);--side-ink:#f6e9ed;--side-mut:#e2bcc8;
  --r:8px;--r-sm:6px;--sh:none;--sh-2:0 10px 28px rgba(20,16,14,.14)}
body{background:var(--bg);font-feature-settings:"cv11","ss01","tnum" 0}
body.shell{display:block}
.burger-cb{position:absolute;opacity:0;pointer-events:none}
/* Seitenleiste */
.appside{position:fixed;inset:0 auto 0 0;width:248px;background:linear-gradient(180deg,#821538 0%,#6c1130 100%);color:var(--side-ink);display:flex;flex-direction:column;z-index:40;overflow:hidden}
.side-logo{display:flex;align-items:center;height:64px;padding:0 18px;border-bottom:1px solid rgba(255,255,255,.06)}
.side-logo img{height:34px;width:auto;display:block}
.appside nav.menu{position:static;background:transparent;backdrop-filter:none;-webkit-backdrop-filter:none;border:0;box-shadow:none;flex:1;overflow-y:auto;padding:10px 10px 16px;display:flex;flex-direction:column;gap:1px}
.appside nav.menu a.item,.appside nav.menu .grp>summary{display:flex;align-items:center;gap:11px;min-height:38px;padding:4px 10px;line-height:1.2;border:0;border-radius:6px;color:var(--side-ink);font-weight:500;font-size:14px;cursor:pointer;list-style:none;text-decoration:none;white-space:normal}
.appside nav.menu .grp>summary::-webkit-details-marker{display:none}
.appside nav.menu .grp>summary .ic:last-child{margin-left:auto;opacity:.45;transition:transform .15s}
.appside nav.menu .grp[open]>summary .ic:last-child{transform:rotate(180deg)}
.appside nav.menu a.item .ic,.appside nav.menu .grp>summary .ic:first-child{opacity:.7}
.appside nav.menu a.item:hover,.appside nav.menu .grp>summary:hover{background:var(--side-2);color:#fff;text-decoration:none}
.appside nav.menu a.item.on,.appside nav.menu .grp.on>summary{color:#fff;background:var(--side-2)}
.appside nav.menu a.item.on{box-shadow:inset 3px 0 0 #fff}
.appside nav.menu a.item.on .ic,.appside nav.menu .grp.on>summary .ic:first-child{opacity:1;color:#fff}
.appside nav.menu .sub{display:flex;flex-direction:column;padding:2px 0 6px 39px}
.appside nav.menu .sub a{display:block;padding:6px 10px;border-radius:6px;color:var(--side-mut);font-size:13.5px;line-height:1.3;text-decoration:none}
.appside nav.menu .sub a:hover{color:#fff;background:var(--side-2)}
.appside nav.menu .sub a.on{color:#fff;background:rgba(255,255,255,.16);box-shadow:inset 3px 0 0 #fff;font-weight:550}
.appside nav.menu .sub a.gap{margin-top:6px}
.appside nav.menu .soon{margin-left:6px;font-size:10px;color:var(--side-mut)}
.side-foot{padding:12px 18px;border-top:1px solid rgba(255,255,255,.06)}
.side-foot .env{background:transparent;border:1px solid rgba(255,255,255,.3);color:var(--side-mut);font-size:11px;font-weight:600;padding:2px 9px;border-radius:999px}
.side-foot .env.live{border-color:#3d8a5c;color:#7fd3a0}
.appside nav.menu>*{flex:none}
.pb-bar{background:var(--side)}.pb-bar.light{background:var(--head)}
/* Inhalt rechts daneben */
.shell .mainc{margin-left:248px;min-height:100vh;display:flex;flex-direction:column}
.bare .mainc{min-height:100vh}
/* Kopfzeile: weiß, schlank */
.top{position:sticky;top:0;z-index:30;background:#fff;border-bottom:1px solid var(--line);box-shadow:none}
.top .in{max-width:none;height:56px;padding:0 24px;gap:16px}
.bare .top{background:#fff}
.top .logo{background:transparent;box-shadow:none;padding:0}
.top .logo img{height:32px}
.burgerbtn{display:none;align-items:center;justify-content:center;width:38px;height:38px;border-radius:6px;color:var(--ink-2);cursor:pointer}
.burgerbtn:hover{background:var(--head)}
.search{max-width:520px;flex:1}
.search input{height:36px;border-radius:6px;border:1px solid var(--line);background:var(--head);color:var(--ink)}
.search input::placeholder{color:var(--faint)}
.search input:focus{background:#fff;border-color:var(--line-2);box-shadow:0 0 0 3px rgba(125,20,53,.08)}
.search .ic{color:var(--faint)}
.search kbd{background:#fff;border:1px solid var(--line);color:var(--faint);border-radius:4px}
.top .right{gap:6px}
.gear{color:var(--mut);border-radius:6px;width:36px;height:36px}
.gear:hover{background:var(--head);color:var(--ink)}
.usr{display:flex;align-items:center;gap:8px;padding:4px 8px 4px 4px;border-radius:6px;color:var(--ink-2);font-weight:550}
.usr:hover{background:var(--head)}
.usr .av{width:30px;height:30px;border-radius:50%;background:var(--brand);color:#fff;font-size:12px;font-weight:700;display:inline-flex;align-items:center;justify-content:center}
.env{border-radius:999px}
details.dd>.drop{border-radius:8px;border:1px solid var(--line);box-shadow:var(--sh-2);padding:4px}
.drop a{border-radius:6px;padding:7px 10px}
.drop a:hover{background:var(--head);color:var(--ink)}
/* Seite */
main{max-width:1440px;width:100%;margin:0 auto;padding:24px 28px 72px;flex:1}
h1{font-size:24px;font-weight:700;letter-spacing:-.02em}
h2{font-size:17px;font-weight:650}
h3{font-size:14.5px;font-weight:650}
.pagehead{margin-bottom:16px}
.portal .page-head{margin:0 0 18px}
.portal .page-head h1{font-size:24px;font-weight:700;letter-spacing:-.02em}
.portal .eyebrow{font-size:12px;font-weight:600;color:var(--mut);text-transform:none;letter-spacing:0}
.portal .eyebrow a{color:var(--mut)}.portal .eyebrow a:hover{color:var(--brand)}
.portal .page-head .sub{color:var(--mut);font-size:13px}
.crumbs{font-size:12.5px;font-weight:500;color:var(--mut)}.crumbs a{color:var(--mut)}.crumbs a:hover{color:var(--brand)}
/* Flächen: Linie statt Schatten, kleinere Radien */
.card,.tbl,.kpi,.side-col>.panel,.lc,.toolbar,.stat-card,.ec-group,.ak-funnel,.set-sec,.tp,.pb-sec,.kb-card,.kb-row{border-radius:8px;box-shadow:none;border-color:var(--line)}
.card:hover,.lc:hover,.stat-card:hover{box-shadow:none}
.lc:hover,.kb-row:hover,.kb-card:hover{border-color:var(--line-2);background:#fffefd}
.formfoot{border-radius:0 0 8px 8px}
.empty,.empty-line{border-radius:8px}
.tabbody{border-radius:0 0 8px 8px;box-shadow:none}
/* Kennzahlen: kompakter, ruhiger */
.stat-grid{gap:12px;margin-bottom:16px}
.stat-card{padding:14px 16px;gap:4px}
.stat-card .stat-num{font-size:22px;font-weight:700;letter-spacing:-.01em;font-variant-numeric:tabular-nums}
.stat-card .stat-lbl{font-size:12px;font-weight:550;color:var(--mut)}
.stat-card.on{box-shadow:none;border-color:var(--brand);background:var(--brand-50)}
.toolbar{padding:10px 12px;gap:8px}
.toolbar .search-input{height:36px;border-radius:6px}
/* Knöpfe & Felder */
.btn.danger{border-radius:6px}
input,select,textarea{border-radius:6px;height:38px}
textarea{height:auto}
input:focus,select:focus,textarea:focus,.cbx-btn:focus-visible,.cbx.open .cbx-btn{border-color:var(--brand);box-shadow:0 0 0 3px rgba(125,20,53,.10)}
/* Schilder: dezent, eckiger */
.badge,.pill,.bs-pill{border-radius:4px}
.pill{padding:5px 11px;border-radius:6px}
.pill.on{background:var(--ink);border-color:var(--ink)}
/* Runde 10: Startseite */
.dash{max-width:1280px}
.dash-hero{display:flex;justify-content:space-between;margin:4px 0 20px}
.dash-hero h1{margin:2px 0 0;font-size:26px;letter-spacing:-.01em}
.dash-date{color:var(--mut);font-size:13.5px;font-weight:500}
.dash-quick{display:flex;gap:8px;flex-wrap:wrap}
.dash-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px;margin-bottom:18px}
.kpi{display:flex;flex-direction:column;gap:4px;background:#fff;border:1px solid var(--line);border-radius:10px;padding:16px 18px;color:var(--ink);text-decoration:none;position:relative;overflow:hidden}
.kpi::before{content:"";position:absolute;inset:0 auto 0 0;width:3px;background:var(--brand)}
.kpi:hover{border-color:var(--line-2);text-decoration:none;box-shadow:0 4px 14px rgba(20,16,14,.06)}
.kpi-l{font-size:12.5px;color:var(--mut);font-weight:600;text-transform:uppercase;letter-spacing:.04em}
.kpi-v{font-size:24px;font-weight:700;font-variant-numeric:tabular-nums;letter-spacing:-.01em}
.kpi-s{font-size:12.5px;color:var(--mut)}.kpi-s.bad{color:var(--err)}.kpi-s.good{color:var(--ok)}
.dash-grid{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);gap:18px;align-items:start}
.dash-col{display:flex;flex-direction:column;gap:18px;min-width:0}
.dash-col>.card{margin:0;min-width:0;overflow-x:auto}
.dash-card{padding:18px 20px}
.dh{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px}
.dh h2{margin:0;font-size:15.5px;display:flex;align-items:center;gap:8px}
.dh a{font-size:13px;font-weight:550}
.dh-n{background:var(--brand-50);color:var(--brand);font-size:12px;font-weight:700;border-radius:999px;padding:1px 8px}
table.liq{width:100%;border-collapse:collapse;font-size:13px;font-variant-numeric:tabular-nums}table.liq th{font-size:11px;font-weight:600;color:#8a8085;text-align:left;padding:3px 4px;border-bottom:1px solid #eee;background:none}table.liq th.r,table.liq td.r{text-align:right}table.liq td{padding:4px;border-bottom:1px solid #f3f1f2;white-space:nowrap}
.qbars{display:flex;flex-direction:column;gap:7px;margin:8px 0 14px}.qbar{display:grid;grid-template-columns:minmax(0,190px) 1fr 48px;gap:10px;align-items:center;font-size:13px}.qbar .n{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.qbar .t{position:relative;height:12px;background:#f1f0f1;border-radius:3px}.qbar .t i{position:absolute;left:0;top:0;bottom:0;border-radius:3px}.qbar .t b{position:absolute;top:-3px;bottom:-3px;border-left:1.5px dashed #b91c1c}.qbar .v{text-align:right;font-weight:600;font-variant-numeric:tabular-nums}.qcols{display:flex;gap:6px;align-items:flex-end;height:190px;overflow-x:auto;padding-bottom:4px}.qcol{flex:1 0 36px;max-width:64px;display:flex;flex-direction:column;align-items:center;height:100%;font-size:11px}.qcol .b{position:relative;flex:1;width:70%;background:#f6f5f6;border-radius:3px 3px 0 0}.qcol .b i{position:absolute;left:0;right:0;bottom:0;border-radius:3px 3px 0 0}.qcol .b b{position:absolute;left:-3px;right:-3px;border-top:1.5px dashed #b91c1c}.qcol .v{font-weight:600}.qcol .l{color:var(--mut)}
.dash-list{list-style:none;margin:0;padding:0}
.dash-list li{display:flex;align-items:center;gap:12px;padding:9px 0;border-top:1px solid var(--line)}
.dash-list li:first-child{border-top:0}
.dash-list .dot{width:8px;height:8px;border-radius:50%;background:var(--line-2);flex:none}
.dash-list .dot.err{background:var(--err)}.dash-list .dot.warn{background:#d39b1c}.dash-list .dot.ok{background:var(--ok)}.dash-list .dot.info{background:#5b7fb3}
.dl-main{flex:1;min-width:0}
.dl-main a{color:var(--ink);font-weight:550}
.dl-sub{font-size:12.5px;color:var(--mut);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dl-r{font-size:13px;color:var(--mut);white-space:nowrap}.dl-r.num{color:var(--ink);font-weight:600;font-variant-numeric:tabular-nums}
.dl-check{margin:0}
.chk-btn{width:22px;height:22px;border-radius:50%;border:1.5px solid var(--line-2);background:#fff;color:transparent;font-size:12px;line-height:1;padding:0;cursor:pointer;display:inline-flex;align-items:center;justify-content:center}
.chk-btn:hover{border-color:var(--ok);color:var(--ok)}.chk-btn.err{border-color:var(--err)}.chk-btn.warn{border-color:#d39b1c}
.dash-alert{background:#fdecec;color:var(--err);font-size:13px;font-weight:600;border-radius:6px;padding:6px 10px;margin-bottom:6px}
.dash-empty{color:var(--mut);font-size:13.5px;padding:8px 0}
.dash-more{display:block;font-size:13px;margin-top:8px;color:var(--mut)}
a.dash-more{color:var(--brand)}
.dash-run{display:flex;align-items:center;gap:8px;margin-top:12px;padding-top:12px;border-top:1px dashed var(--line);flex-wrap:wrap}
.dash-run span{font-weight:600;font-size:13.5px;margin-right:auto}
.dash-run input{max-width:170px;height:34px}
.dash-list .avatar{width:30px;height:30px;font-size:11.5px;flex:none}
@media (max-width:1100px){.dash-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.dash-grid{grid-template-columns:minmax(0,1fr)}}
@media (max-width:560px){.dash-kpis{grid-template-columns:1fr}.dash-hero h1{font-size:22px}}
/* Runde 10: Vergütung */
.pay-pick{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:6px 0 12px}
.pay-opt{display:flex;gap:10px;align-items:flex-start;border:1px solid var(--line);border-radius:8px;padding:12px;cursor:pointer;background:#fff;margin:0}
.pay-opt:has(input:checked){border-color:var(--brand);background:var(--brand-50)}
.pay-opt input{margin-top:3px;width:auto;height:auto}
.pay-opt b{display:block;font-size:14px}.pay-opt small{display:block;color:var(--mut);font-size:12.5px;font-weight:400;margin-top:2px}
@media (max-width:760px){.pay-pick{grid-template-columns:1fr}}
/* Runde 13: Hintergrund wie die Handy-App (heller Bordeaux-Schimmer), Karten weiß */
body.shell{background-attachment:fixed}
.form-card h3{font-size:22px;margin:22px 0 10px;color:var(--ink)}
.form-card h3:first-of-type{margin-top:4px}
/* Runde 13: Checkliste Personalakte */
details.doc-cat{margin:0 0 10px}
details.doc-cat>summary{cursor:pointer;padding:4px 0;display:flex;gap:8px;align-items:center;flex-wrap:wrap}
details.doc-cat>summary .tag,details.doc-cat>summary .badge{margin-left:2px}
.doc-fold{display:inline-flex;gap:6px;flex-wrap:wrap}
.doc-check{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:10px}
.doc-check .dc{display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border:1px solid var(--line);border-radius:8px;color:var(--ink);text-decoration:none;background:#fff}
.doc-check .dc:hover{border-color:var(--line-2);text-decoration:none}
.doc-check .dc-i{width:26px;height:26px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-weight:700;flex:none;background:var(--head);color:var(--mut)}
.doc-check .ok .dc-i{background:#e7f6ec;color:var(--ok)}.doc-check .missing{border-color:#f2b8b5;background:#fff6f5}.doc-check .missing .dc-i{background:var(--err);color:#fff}
/* Runde 13: Chips (Tags/Sprachen) wie Fortytools */
.chipin{display:flex;flex-wrap:wrap;gap:6px;align-items:center;min-height:44px;padding:5px 8px;border:1px solid var(--line-2);border-radius:8px;background:#fff;cursor:text}
.chipin:focus-within{border-color:var(--brand);box-shadow:0 0 0 3px rgba(125,20,53,.1)}
.chipin input{border:0!important;box-shadow:none!important;flex:1;min-width:120px;height:30px;padding:0 4px;background:transparent}
.chip{display:inline-flex;align-items:center;gap:4px;background:var(--brand-50);border:1px solid var(--brand-100);color:var(--brand-d);border-radius:6px;padding:3px 4px 3px 9px;font-size:14px;font-weight:550}
.chip button{border:0;background:none;color:var(--brand);font-size:16px;line-height:1;cursor:pointer;padding:0 4px}
.chip.fixed{background:var(--brand);border-color:var(--brand);color:#fff;padding-right:9px}
/* Runde 11: Akzente überall Bordeaux (aktive Reiter, Häkchen, Startseiten-OP) */
.tabs a.on{color:var(--brand)!important;border-color:var(--brand)!important}
.op-table{width:100%;border-collapse:collapse;font-size:13.5px}
.op-table th{font-size:12px;color:var(--mut);font-weight:600;text-align:left;padding:6px 4px;border-bottom:1px solid var(--line)}
.op-table th.r{text-align:right}.op-table thead th:last-child{color:var(--brand);font-size:13px}
.op-table td{padding:7px 4px;border-bottom:1px solid var(--line)}.op-table .r{text-align:right;white-space:nowrap}
.op-table .ok{color:#2f7d3a;font-weight:600}
.op-table{table-layout:auto}.op-table td:first-child{max-width:0;min-width:9em;width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.op-table td:not(:first-child),.op-table th{white-space:nowrap}.op-table tr.op-tot th{border-bottom:0;padding:8px 4px}
.pill-ok,.pill-bad,.pill-sum{display:inline-block;padding:3px 8px;border-radius:5px;font-weight:700;font-size:13px;white-space:nowrap}
.pill-ok{background:#3f9b4a;color:#fff}.pill-bad{background:#c9343a;color:#fff}.pill-sum{background:#fff59a;color:#1a1a1a}
.op-table .num{font-weight:600;font-variant-numeric:tabular-nums}.op-table .bad{color:var(--err);font-weight:600}.op-table .warn{color:#b45309}.op-table .good{color:var(--mut)}
@media (max-width:640px){
  .op-table,.op-table thead,.op-table tbody{display:block}
  .op-table thead tr:first-child{display:none}
  .op-table tr{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:2px 10px;padding:9px 0;border-bottom:1px solid var(--line)}
  .op-table td,.op-table th{padding:0!important;border:0!important;text-align:left!important;max-width:none!important;width:auto!important;min-width:0!important}
  .op-table td:first-child{grid-column:1/-1;white-space:normal!important;overflow:visible!important;font-size:15px;margin-bottom:3px}
  .op-table td[data-l]::before{content:attr(data-l);display:block;font-size:11px;font-weight:500;color:var(--mut)}
  .op-table tr.op-tot{grid-template-columns:repeat(3,auto);justify-content:start;gap:6px}
  .op-table tr.op-tot th:nth-child(-n+2){display:none}
}
/* Runde 10: Bordeaux statt Schwarz für aktive Filter/Pillen/Seitenzahlen */
.chips a.on,.pill.on,.pager a.on,.letters a.on{background:var(--brand);border-color:var(--brand);color:#fff}
.pill.on span,.chips a.on span{color:#f3d7df}
/* Tabellen */
th{font-size:12px;font-weight:600;color:var(--mut);background:var(--head);text-transform:none}
td{font-variant-numeric:tabular-nums}
tbody tr:hover td{background:#fbfaf8}
/* Reiter */
.tabs{border-bottom:1px solid var(--line);margin-bottom:16px}
.tabs a,.tabs summary{font-weight:550}
.tabs a.on{border-bottom:2px solid var(--brand);color:var(--ink);font-weight:650}
.tabs{flex-wrap:nowrap;gap:0}
.tabs a,.tabs summary{padding:9px 10px;font-size:13.5px;white-space:nowrap}
.tabs .cnt{font-size:11px;padding:0 6px;margin-left:4px}
@media (max-width:1024px){.tabs{overflow-x:auto;scrollbar-width:none}.tabs::-webkit-scrollbar{display:none}}
/* Handy: Seitenleiste als Schublade */
.scrim{display:none}
@media (max-width:1024px){
  .appside{transform:translateX(-100%);transition:transform .2s ease;box-shadow:none}
  .shell .mainc{margin-left:0}
  .burgerbtn{display:inline-flex}
  .burger-cb:checked~.appside{transform:none;box-shadow:var(--sh-2)}
  .burger-cb:checked~.scrim{display:block;position:fixed;inset:0;background:rgba(20,16,14,.35);z-index:35}
  .top .in{padding:0 12px}
  .usr-n{display:none}
  main{padding:16px 16px 64px}
}
@media print{.appside,.top,.scrim{display:none!important}.shell .mainc{margin-left:0}.print-logo{display:flex!important}}
.print-logo{display:none;justify-content:space-between;align-items:center;border-bottom:2px solid #7D1435;padding-bottom:6px;margin-bottom:10px;font-size:11px;color:#57534e}.print-logo img{height:38px}
/* Runde 12: Handy/Tablet größer und ruhiger (Vergleich Fortytools) – Reiter umbrechen statt wegscrollen */
@media (max-width:1024px){
  body{font-size:16px}
  .page-head h1,main h1{font-size:30px;line-height:1.15;letter-spacing:-.01em}
  .page-head h1 .no,main h1 .no{font-size:22px}
  .tabs{flex-wrap:wrap;overflow:visible;row-gap:2px}
  .tabs a,.tabs summary{font-size:15.5px;padding:10px 12px}
  .tbl table,table{font-size:15px}
  .card{padding:16px}
  dl dt,dl dd{font-size:15.5px}
  .btn{min-height:42px;font-size:15px}
  input,select,textarea{font-size:16px}
}
@media (max-width:640px){
  .pagehead .newform{flex-wrap:wrap;gap:8px}
  .pagehead .newform select{flex:1;min-width:0}
  .page-head h1,main h1{font-size:28px}
  main{padding:14px 12px 64px}
}
/* Symbol-Knöpfe in Tabellen (bearbeiten/löschen) kompakt, auch am Handy */
.only-m{display:none}
@media (max-width:640px){.hide-m{display:none!important}.only-m{display:inline}.tbl.card td,.tbl.card th{padding-left:10px;padding-right:8px}}
td.acts,th.acts{width:1%;white-space:nowrap;padding-left:4px!important;padding-right:10px!important}
td .btn.icon{min-height:34px;width:34px;height:34px;padding:0;justify-content:center;display:inline-flex;align-items:center}
/* Helle Bordeaux-Flächen an einzelnen Stellen (wie das Hellblau bei Fortytools): Formularfuß, Tabellenköpfe, Hinweise */
/* Mitarbeiter-Kopf */
.emp-hero{padding:0;overflow:hidden}
.eh-top{display:flex;gap:18px;align-items:center;padding:22px 24px;flex-wrap:wrap;background:linear-gradient(120deg,var(--brand-50) 0%,#fff 70%)}
.eh-av{width:64px;height:64px;border-radius:50%;flex:none;display:flex;align-items:center;justify-content:center;font-size:22px;font-weight:700;color:#fff;background:linear-gradient(140deg,#8b2332,#6a1030);box-shadow:0 4px 12px rgba(125,20,53,.25)}
.eh-name{flex:1;min-width:200px}
.eh-name h2{margin:0;font-size:22px;letter-spacing:-.01em}
.eh-sub{color:var(--muted);font-size:14px;margin-top:2px}
.eh-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
.eh-tag{font-size:12px;padding:2px 9px;border-radius:999px;background:#fff;border:1px solid var(--line);color:var(--ink)}
.eh-acts{display:flex;flex-wrap:wrap;gap:8px}
.eh-acts .btn svg{width:15px;height:15px}
.eh-key{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));border-top:1px solid var(--line);background:#fff}
.eh-key>div{display:flex;padding:14px 20px;border-left:1px solid var(--line);min-width:0}
.eh-key>div:first-child{border-left:0}
.eh-key>div>span{display:flex;flex-direction:column;gap:1px;min-width:0;overflow-wrap:anywhere}
.eh-key small{font-size:11.5px;text-transform:uppercase;letter-spacing:.04em;color:var(--muted)}
.eh-key b{font-size:14.5px}
.eh-key .badge{align-self:flex-start}
.eh-facts{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));border-top:1px solid var(--line)}
.eh-facts>div{padding:14px 20px;display:flex;flex-direction:column;gap:2px;border-left:1px solid var(--line)}
.eh-facts>div:first-child{border-left:0}
.eh-facts span{font-size:11.5px;text-transform:uppercase;letter-spacing:.04em;color:var(--muted)}
.eh-facts b{font-size:17px;font-variant-numeric:tabular-nums}
.eh-facts small{font-size:12.5px;color:var(--muted)}
.emp-grid{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(0,1fr);gap:16px;align-items:start}
.emp-main,.emp-side{display:flex;flex-direction:column;gap:16px;min-width:0}
.emp-main .card,.emp-side .card{margin:0}
.eh-sites{list-style:none;margin:0;padding:0}
.eh-sites li{display:flex;align-items:center;gap:8px;padding:8px 0;border-bottom:1px solid var(--line)}
.eh-sites li:last-child{border-bottom:0}
.eh-sites li a{flex:1;font-weight:550}
.eh-sites svg{width:16px;height:16px;color:var(--muted);flex:none}
.eh-info{background:var(--bg-soft,#f6f5f5);border-radius:8px;padding:10px 12px;margin-bottom:0}
@media (max-width:900px){
  .eh-facts,.eh-key{grid-template-columns:repeat(2,minmax(0,1fr))}
  .eh-key>div{border-left:0;border-top:1px solid var(--line)}
  .eh-facts>div{border-left:0;border-top:1px solid var(--line)}
  .emp-grid{grid-template-columns:1fr}
  .eh-acts{width:100%}
}
.person-head{display:flex;align-items:center;gap:14px;flex-wrap:wrap}
.person-head .avatar{width:52px;height:52px;font-size:18px;flex:none}
.person-head .ph-n{flex:1;min-width:180px}
.person-head .ph-n b{font-size:18px;display:block}
.person-head .ph-n .badge{margin-top:6px}
@media (max-width:640px){
  .person-head .ph-edit{width:100%;justify-content:center}
  /* Tabellen als Karten */
  .tbl.stack-m thead{display:none}
  .card .tbl.stack-m{margin:0}
  .list.sites .row{position:relative}.list.sites .row>input[type=checkbox]{position:absolute;right:14px;top:14px;margin:0!important}
  .tbl.stack-m table,.tbl.stack-m tbody,.tbl.stack-m tr,.tbl.stack-m td{display:block;width:100%}
  .tbl.stack-m tr{padding:10px 0;border-bottom:1px solid var(--line)}
  .tbl.stack-m td{border:0!important;padding:2px 12px!important;box-sizing:border-box;text-align:left!important}
  .tbl.stack-m td[data-l]::before{content:attr(data-l) ": ";color:var(--mut);font-size:13px}
  .tbl.stack-m td[data-label]:not(:empty)::before{content:attr(data-label) ": ";color:var(--mut);font-size:13px}
  .cols{grid-template-columns:1fr!important}
  dl.kv{grid-template-columns:minmax(110px,45%) minmax(0,1fr)}dl.kv dt{min-width:0;overflow-wrap:anywhere;hyphens:auto}
}
/* Menüs oben rechts: Text dunkel (sonst weiß auf weiß) */
.top .right .drop{display:flex;flex-direction:column;align-items:stretch}
.top .right .drop a,.top .right .drop button{color:var(--ink);text-align:left;white-space:normal}
.top .right .drop a:hover{color:var(--brand)}
@media (max-width:640px){details.dd>.drop.right{position:fixed;left:12px;right:12px;top:58px;min-width:0}}

/* Übersicht: Firmenlogo oben wie Fortytools */
.dash-hero{flex-wrap:wrap;align-items:center;background:#fff;border:1px solid var(--line);border-radius:12px;padding:18px 22px;gap:18px 28px}
.dash-brand{padding-right:26px;border-right:1px solid var(--line)}
.dash-brand img{display:block;width:300px;max-width:62vw;height:auto}
.dash-hero>div:nth-child(2){flex:1;min-width:220px}
@media (max-width:760px){.dash-brand{border-right:0;padding-right:0;flex-basis:100%}}
/* Datei-Auswahl (Ahmed 07.10.: Standard-Knopf „sieht billig aus“) – als Ablagefläche */
input[type=file]{display:block;height:auto!important;min-height:52px;line-height:1.4;width:100%;max-width:520px;box-sizing:border-box;padding:12px 14px;border:1.5px dashed #d9c3cb;border-radius:10px;background:var(--brand-50);color:var(--mut);font-size:14px;cursor:pointer;transition:border-color .15s,background .15s}
input[type=file]:hover,input[type=file]:focus{border-color:var(--brand);background:#fff;outline:none}
input[type=file]::file-selector-button{border:0;background:var(--brand);color:#fff;padding:8px 16px;border-radius:7px;margin-right:14px;font:600 13.5px/1.2 inherit;cursor:pointer}
input[type=file]::file-selector-button:hover{background:var(--brand-2)}
.fpick{position:relative;display:flex;align-items:center;gap:12px;width:100%;max-width:520px;box-sizing:border-box;padding:10px 14px;border:1.5px dashed var(--line-2);border-radius:10px;background:#fff;color:var(--ink);cursor:pointer;transition:border-color .15s,background .15s;margin:0;font-weight:400}
.fpick:hover,.fpick.over,.fpick:focus-within{border-color:var(--brand);background:var(--brand-50)}
.poster-box{margin-top:14px;padding:14px;border:1px solid var(--line);border-radius:10px;background:var(--tint-2,#f8eff2)}
.poster-head{display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap;margin-bottom:12px}
.poster-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:8px}
.poster-tile{display:flex;align-items:center;gap:10px;padding:10px 12px;background:#fff;border:1px solid var(--line);border-radius:8px;color:var(--ink);text-decoration:none}
.poster-tile:hover{border-color:var(--brand);box-shadow:0 1px 4px rgba(125,20,53,.12)}
.poster-ic{flex:none;display:grid;place-items:center;width:40px;height:40px;border-radius:50%;background:var(--brand);color:#fff}
.poster-t{display:flex;flex-direction:column;min-width:0;flex:1;line-height:1.3}
.poster-dl{flex:none;color:var(--brand)}
.poster-sk{flex:none;width:72px;height:45px;object-fit:contain;border:1px solid var(--line);border-radius:6px;background:#fff}
.fpick .fp-ic{flex:none;display:grid;place-items:center;width:38px;height:38px;border-radius:9px;background:var(--brand-50);color:var(--brand)}
.fpick.has .fp-ic{background:var(--brand);color:#fff}
.fpick .fp-t{display:flex;flex-direction:column;min-width:0;line-height:1.3}
.fpick .fp-t b{font-weight:600;font-size:14px;color:var(--ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fpick .fp-s{font-size:12px;color:var(--mut)}
.fpick .fp-x{margin-left:auto;position:relative;z-index:2;font-size:20px;line-height:1;color:var(--mut);padding:2px 6px;border-radius:6px}
.fpick .fp-x:hover{background:var(--head);color:var(--ink)}
.fpick input[type=file]{position:absolute;inset:0;width:100%;height:100%!important;min-height:0;opacity:0;cursor:pointer;padding:0;margin:0;border:0;max-width:none}
.actions .fpick{width:auto;flex:1 1 260px}
/* sortierbare Spalten */
th.sortable{cursor:pointer;user-select:none;white-space:nowrap}
th.sortable:hover{color:var(--brand)}
th.sortable.asc,th.sortable.desc{color:var(--brand);text-decoration:underline;text-underline-offset:4px}
/* Kunden- und Objektliste */
.ent-av{flex:0 0 42px;width:42px;height:42px;border-radius:50%;background:#f6e9ee;color:var(--brand);display:flex;align-items:center;justify-content:center;font-weight:700;font-size:15px;text-decoration:none}
.ent-head{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}
.ent-name{font-size:16.5px;font-weight:650;color:var(--brand);text-decoration:none;line-height:1.3}
.ent-name:hover{text-decoration:underline}
.ent-no{color:var(--mut);font-size:14px}
.ent-line{display:flex;gap:6px;align-items:flex-start;color:#4b5563;font-size:14px;margin-top:3px}
.ent-line .ic{flex:0 0 14px;margin-top:3px;color:#9ca3af}
.ent-tags{display:flex;gap:5px;flex-wrap:wrap;margin-top:6px}
.ent-open{background:#fff4e5;color:#7a4b00;border-radius:999px;padding:3px 10px;font-size:13.5px;white-space:nowrap}
.ent-open b{color:#5c3700}
.list.sites .no{font-variant-numeric:tabular-nums;color:var(--mut);font-weight:600}
.list.sites .lbl{font-size:11px;text-transform:uppercase;letter-spacing:.04em;color:var(--faint,#9ca3af);font-weight:600;margin-bottom:1px}
.list.sites .cust{font-size:13.5px;color:#4b5563}.list.sites .cust a{color:#374151}
@media (max-width:640px){
  .letters{flex-wrap:nowrap;overflow-x:auto;-webkit-overflow-scrolling:touch;padding-bottom:4px}
  .letters a{flex:0 0 auto}
  .list>.row.ent-row{align-items:flex-start;gap:12px}
  .list>.row.ent-row>.main{flex:1 1 calc(100% - 60px);min-width:0}
  .list>.row.ent-row .side{padding-left:52px;gap:8px}
  .ent-av{flex-basis:40px;width:40px;height:40px}
  .list.sites>.row{display:grid;grid-template-columns:1fr;gap:6px}
  .list.sites>.row>*{padding-left:0!important;width:auto!important}
}
/* Mitarbeiterliste als Karten (wie Fortytools) */
.emp-pager{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin:6px 0 12px;font-size:15px}
.emp-pager select{width:auto;min-width:0}
.emp-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(330px,1fr));gap:12px}
.emp-card{display:flex;gap:14px;border:1px solid var(--line);border-radius:10px;padding:16px;background:#fff;min-width:0}
.emp-card.out{opacity:.65}
.emp-av{flex:0 0 52px;width:52px;height:52px;border-radius:50%;background:#f6e9ee;color:var(--brand);display:flex;align-items:center;justify-content:center;font-weight:700;font-size:18px;text-decoration:none}
.emp-body{flex:1;min-width:0}
.emp-head{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}
.emp-name{font-size:19px;font-weight:650;color:var(--brand);text-decoration:none;line-height:1.25}
.emp-no{color:var(--mut,#6b7280);font-size:15px}
.emp-tags{display:flex;flex-wrap:wrap;gap:5px;margin:6px 0 8px}
.emp-tags .badge{font-size:12px}
.ic-btn{display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border:1px solid #e3e3e8;border-radius:7px;background:#fff;color:#5b5f6a;cursor:pointer;padding:0}.ic-btn:hover{color:#b42318;border-color:#b42318}
.emp-map{font-size:12.5px;color:var(--mut,#6b7280);margin-left:4px;white-space:nowrap}.emp-map:hover{color:var(--brand)}
.emp-warn{background:#fdecec;color:#8a1c1c;border-radius:6px;padding:4px 8px;font-size:13px;margin-bottom:6px}
.emp-contact{list-style:none;margin:0 0 6px;padding:0;display:grid;gap:4px;font-size:14.5px}
.emp-contact li{display:flex;gap:8px;align-items:flex-start;min-width:0}
.emp-contact li>.ic{flex:0 0 15px;margin-top:3px;color:#6b7280}
.emp-contact li>a,.emp-contact li>span{overflow-wrap:anywhere;min-width:0}
.emp-meta{color:#6b7280;font-size:13.5px;line-height:1.5}
.emp-meta .warn{color:#9a6200;font-weight:600}.emp-meta .err{color:var(--err);font-weight:700}
.emp-pages{display:flex;flex-wrap:wrap;gap:6px;justify-content:center;margin-top:16px}
.emp-pages a{min-width:36px;height:36px;display:inline-flex;align-items:center;justify-content:center;border:1px solid var(--line);border-radius:8px;text-decoration:none;color:inherit}
.emp-pages a.on{background:var(--brand);border-color:var(--brand);color:#fff}
@media (max-width:640px){
  .emp-cards{grid-template-columns:1fr}
  .emp-card{padding:14px 12px;gap:12px}
  .emp-av{flex-basis:44px;width:44px;height:44px;font-size:16px}
  .emp-name{font-size:18px}
  .flash{display:block}
}
/* Statistiken */
.stat-filter{display:flex;flex-wrap:wrap;gap:10px 14px;align-items:flex-end}
.stat-filter>div{display:flex;flex-direction:column;min-width:150px}
.stat-filter>div:nth-child(3){min-width:240px;flex:1}
.stat-cols{display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:18px;align-items:start}
@media (max-width:900px){.stat-cols{grid-template-columns:1fr}}
.stat-bars{width:100%;height:auto;display:block}
.stat-bars .grid{stroke:var(--line);stroke-width:1}
.stat-bars .ax{font-size:11px;fill:var(--mut)}
.stat-bars .fill{fill:url(#sbg)}
.stat-bars .prev{fill:#e8c9d3}
.stat-bars .val{font-size:11px;font-weight:600;fill:#5b0f28}
.stat-filter>.stat-presets{display:flex;flex-direction:row;gap:6px;flex-basis:100%;min-width:0}
.stat-presets a{display:inline-block;padding:4px 12px;border:1px solid var(--line);border-radius:999px;background:#fff;font-size:13px;text-decoration:none;color:var(--ink)}
.stat-presets a:hover{border-color:var(--brand);color:var(--brand)}
.stat-head{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:6px}
.legend{font-size:12.5px;color:var(--mut);display:flex;align-items:center;gap:6px}
.legend i{display:inline-block;width:12px;height:12px;border-radius:3px;margin-left:8px}
.lg-now{background:linear-gradient(#a3214a,#6c1130)}.lg-prev{background:#e8c9d3}
.stat-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px;margin:14px 0}
@media (max-width:560px){.stat-kpis{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.stat-kpis .skpi{padding:10px 12px}.stat-kpis .skpi .v{font-size:18px}.stat-kpis .skpi .s{font-size:11.5px}}
.skpi{background:#fff;border:1px solid var(--line);border-radius:12px;padding:14px 16px;border-top:4px solid var(--brand)}
.skpi .l{font-size:12.5px;color:var(--mut);text-transform:uppercase;letter-spacing:.03em}
.skpi .v{font-size:24px;font-weight:700;margin:4px 0 2px;font-variant-numeric:tabular-nums}
.skpi .s{font-size:12.5px;color:var(--mut)}
.skpi.c1{border-top-color:#7d1435;background:linear-gradient(180deg,#fbf3f5,#fff 60%)}
.skpi.c2{border-top-color:#3d5a80}.skpi.c3{border-top-color:#81b29a}.skpi.c4{border-top-color:#f2b134}
.skpi.c5{border-top-color:#e07a5f}
.up{color:#2e7d4f}.down{color:#b3261e}
.donut{display:flex;gap:16px;align-items:center;flex-wrap:wrap;margin-bottom:10px}
.donut .dn-l{font-size:11px;fill:var(--mut)}.donut .dn-v{font-size:16px;font-weight:700;fill:var(--ink)}
.dn-legend{list-style:none;margin:0;padding:0;flex:1;min-width:180px;font-size:13px}
.dn-legend li{display:flex;align-items:center;gap:8px;padding:2px 0}
.dn-legend i{width:10px;height:10px;border-radius:50%;flex:none}
.dn-legend span{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.stat-bars .hit{fill:transparent}
.stat-bars .bar:hover .fill{fill:var(--brand-2)}
.stat-bars .bar:hover .hit{fill:var(--brand-50)}
table.share td{vertical-align:top}
.sharebar{height:4px;background:var(--brand-50);border-radius:2px;margin-top:4px}
.sharebar span{display:block;height:4px;background:var(--brand);border-radius:2px}
.num{font-variant-numeric:tabular-nums;white-space:nowrap}
.share-more{display:none}.share-all .share-more{display:table-row}
/* ---------- App-Rahmen (aus der App geöffnet): kein PC-Menü, Zurück + Titel oben, Leiste unten ---------- */
body.appmode{background:#f4f4f5 linear-gradient(180deg,#f3e2e9 0,#f6ecf0 120px,rgba(244,244,245,0) 300px) no-repeat;font-size:16px;padding-bottom:84px}
.appmode .apphead{position:sticky;top:0;z-index:20;display:flex;align-items:center;gap:8px;padding:10px 12px;padding-top:max(10px,env(safe-area-inset-top));background:rgba(248,237,241,.94);backdrop-filter:blur(8px);border-bottom:1px solid #efe3e7}
.appmode .apphead b{flex:1;text-align:center;font-size:17px;color:#2a1420;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.appmode .ah-btn{width:40px;height:40px;display:flex;align-items:center;justify-content:center;border-radius:12px;color:#7d1435}
.appmode .ah-btn svg{width:24px;height:24px}
.appmode main{max-width:760px;margin:0 auto;padding:14px 14px 24px}
.appmode .card{border-radius:16px}
.appmode .crumbs,.appmode .print-logo{display:none}
.appmode .pagehead h1,.appmode h1{font-size:22px}
.appmode .actions{flex-wrap:wrap}
.appmode input,.appmode select,.appmode textarea{font-size:16px}
.appmode .btn{min-height:44px}
/* App-Rahmen ist schmal (auch am PC): Infospalte über den Inhalt, Reiter umbrechen, Tabellen seitlich scrollen
   (Fund Seitenprüfung 10.10.: Reiter und Tabellen liefen rechts aus dem Inhaltsbereich) */
.appmode .entity-layout{grid-template-columns:minmax(0,1fr)!important}
.appmode .content-col{min-width:0}
.appmode .tabs{flex-wrap:wrap!important;overflow:visible}
.appmode .tbl{overflow-x:auto;max-width:100%}
/* Reiter bei Kunde/Objekt/Mitarbeiter: umbrechen statt rechts aus der Seite zu laufen (Seitenprüfung 10.10.:
   bei 1366 px waren „Offene Posten“ und „Mehr“ abgeschnitten) */
.entity-layout{min-width:0}.entity-layout>*{min-width:0}
.entity-layout .tabs{flex-wrap:wrap!important;overflow:visible!important;row-gap:2px}
/* Knöpfe in Karten nie breiter als die Karte – lange Beschriftung bricht um (QR-Aushang: „Neuen Code erzeugen …“) */
.card .btn{max-width:100%;white-space:normal;text-align:center;height:auto}
/* Kennzahl-Kacheln am Handy: Beschriftung umbrechen, Betrag kleiner statt abgeschnitten (Seitenprüfung 10.10.) */
@media (max-width:560px){.kpi{min-width:0;overflow:visible}.kpi .l{white-space:normal;overflow:visible;text-overflow:clip}
.kpi .v{font-size:17px;white-space:nowrap;overflow:visible}}
@media print{.apptabs,.apphead{display:none}}
/* ---------- Runde 26 (Ahmed 08.10.: „zu viel Rot“): neutraler Hintergrund und graue Tabellenköpfe wie Fortytools,
   Bordeaux nur für Seitenleiste, Knöpfe, aktive Reiter und Hervorhebungen. Die App (/m, /qm) bleibt wie sie ist. ---------- */
body.shell:not(.appmode){background:#eef0f3;background-image:none}
.tbl thead th,table thead th{background:#f3f4f6}
.formfoot{background:#f5f6f8!important;border-top:1px solid #e3e6ea!important}
/* Formularfuß als Zelle in einem Raster (z. B. Zusätzlicher Urlaub): keine graue Fläche, die schräg ins Raster ragt */
.leave-exit{border-left:3px solid var(--ok,#1a7f37)}.leave-exit.neg{border-left-color:var(--err,#b42318)}
.leave-exit-row{display:flex;flex-wrap:wrap;gap:6px 18px;margin-top:10px;font-size:15px}
.grid>.formfoot,.row>.formfoot{grid-column:1/-1;margin:4px 0 0!important;padding:0!important;background:none!important;border:0!important;border-radius:0}
.note-tint,.empty{background:#f7f8fa}
/* Leistungen am Objekt als Zeilen */
.svc-sum{margin-left:auto;font-size:14px;color:var(--ink)}
.svc-group{background:#fff;border:1px solid var(--line);border-radius:10px;margin:12px 0;overflow:hidden}
.svc-head{padding:9px 14px;background:#f3f4f6;font-weight:600;font-size:13px;border-bottom:1px solid var(--line)}
a.svc-row{display:grid;grid-template-columns:minmax(0,1fr) 140px 170px 100px;gap:14px;align-items:start;padding:12px 14px;border-top:1px solid var(--line);color:inherit;text-decoration:none}
.svc-head+a.svc-row,.svc-group>a.svc-row:first-child{border-top:0}
.svc-line{display:flex;align-items:stretch;border-top:1px solid var(--line)}
.svc-line>a.svc-row{flex:1;min-width:0;border-top:0}
.svc-head+.svc-line,.svc-group>.svc-line:first-child{border-top:0}
a.svc-copy{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;width:62px;flex:0 0 62px;font-size:12.5px;color:var(--mut);text-decoration:none;border-left:1px solid var(--line);white-space:nowrap}
a.svc-copy:hover{background:#fafafb;color:var(--brand)}
a.svc-copy svg{width:16px;height:16px}
a.svc-copy span{font-size:10.5px}
.svc-act{margin:0;display:flex;width:62px;flex:0 0 62px;border-left:1px solid var(--line)}
.svc-act button{all:unset;cursor:pointer;flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;color:var(--mut);font-size:12.5px}
.svc-act button:hover{background:#fafafb;color:var(--brand)}
.svc-act svg{width:16px;height:16px}
.svc-act span{font-size:10.5px}
@media (max-width:1300px){a.svc-row{grid-template-columns:minmax(0,1fr) 120px 150px 95px;gap:10px}}
a.svc-row:hover{background:#fafafb}
a.svc-row b{color:var(--brand)}
.svc-note{margin-top:4px;color:#4b5563;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.svc-qty{text-align:right;color:#4b5563;padding-top:2px}
.svc-total{text-align:right;font-weight:700;font-size:15px}
.svc-old{margin-top:8px}.svc-old summary{cursor:pointer;color:var(--mut);font-size:14px;padding:6px 0}
.svc-old .svc-group{opacity:.7}
@media (max-width:760px){a.svc-row{grid-template-columns:1fr auto}.svc-when{grid-column:1}.svc-qty{grid-column:1;text-align:left}.svc-total{grid-row:1;grid-column:2}.svc-note{white-space:normal}}
/* ===================================================================================================
   Design 4 (Ahmed 10.10.: „einheitlich und professionell, nicht vollflächig hellrot“) – gilt zuletzt und
   vereinheitlicht Schrift, Knöpfe, Felder, Karten, Schilder und Aufklapp-Elemente auf allen Seiten.
   Grundfläche neutral; der helle Bordeaux-Ton nur als Schimmer oben hinter den ersten Karten.
   =================================================================================================== */
:root{--bg:#f4f4f5;--panel:#fff;--line:#e7e5e4;--line-2:#d6d3d1;--head:#fafaf9;--ink:#18181b;--ink-2:#3f3f46;--mut:#6b6b72;--faint:#a1a1aa;--tint:#f8eff3;--ring:0 0 0 3px rgba(125,20,53,.13)}
body.shell{background:var(--bg)!important;background-image:none!important}
.shell .mainc{background:linear-gradient(180deg,var(--tint) 0,rgba(248,239,243,.55) 180px,rgba(244,244,245,0) 380px) no-repeat}
.shell main h1{font-size:24px;line-height:1.25;font-weight:700;letter-spacing:-.015em;color:var(--ink)}
.shell main h1 .no{font-size:.66em;font-weight:500;color:var(--faint);margin-left:6px}
.shell main h2{font-size:17px;font-weight:650;letter-spacing:-.005em;color:var(--ink)}
.shell main h3{font-size:15px;font-weight:650;letter-spacing:0;color:var(--ink)}
.shell main .card{background:#fff;border:1px solid var(--line);border-radius:12px;box-shadow:0 1px 2px rgba(24,24,27,.04)}
.shell main .card .card{box-shadow:none}
.shell main .tabbody{background:#fff;border:1px solid var(--line);border-top:0;border-radius:0 0 12px 12px;box-shadow:0 1px 2px rgba(24,24,27,.04)}
.shell main .tabbody>.card:not(.emp-hero),.shell main .tabbody .cols>.card,.shell main .tabbody .cols>div>.card{box-shadow:none}
/* Knöpfe: drei Arten, zwei Größen */
.btn{height:36px;padding:0 14px;border-radius:8px;font-size:14px;font-weight:600;letter-spacing:0;gap:7px;line-height:1;background:var(--brand);border:1px solid var(--brand);color:#fff;box-shadow:0 1px 1px rgba(125,20,53,.18);text-transform:none}
.btn:hover{background:#6a1030;border-color:#6a1030;color:#fff}
.btn.sec{background:#fff;color:var(--ink-2);border-color:var(--line-2);box-shadow:0 1px 1px rgba(0,0,0,.03)}
.btn.sec:hover{background:#fafafa;border-color:var(--faint);color:var(--ink)}
.btn.ghost{background:transparent;border-color:transparent;box-shadow:none;color:var(--ink-2)}
.btn.ghost:hover{background:#f4f4f5}
.btn.danger{background:#fff;color:#b42318;border-color:#f3c3bd;box-shadow:none}
.btn.danger:hover{background:#fef3f2;border-color:#e59a90}
.btn.sm{height:30px;padding:0 11px;font-size:13px;border-radius:7px;gap:6px}
.btn svg,.btn .ic{width:16px;height:16px}
.btn.sm svg,.btn.sm .ic{width:14px;height:14px}
.btn[disabled],.btn:disabled{opacity:.5;cursor:not-allowed}
/* Felder */
.shell main input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=hidden]):not([type=range]):not([type=color]),.shell main select,.shell main textarea{border:1px solid var(--line-2);border-radius:8px;background:#fff;color:var(--ink);font-size:14px;transition:border-color .12s,box-shadow .12s}
.shell main input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=hidden]):not([type=range]):not([type=color]):not(textarea),.shell main select{min-height:38px}
.shell main input:focus,.shell main select:focus,.shell main textarea:focus{outline:none;border-color:var(--brand);box-shadow:var(--ring)}
.cbx-btn{border-color:var(--line-2);border-radius:8px;min-height:38px}
.cbx-btn:focus-visible,.cbx.open .cbx-btn{border-color:var(--brand);box-shadow:var(--ring)}
.shell main label{font-weight:550;color:var(--ink-2)}
input[type=checkbox],input[type=radio]{accent-color:var(--brand)}
/* Schilder */
.badge{border-radius:999px;padding:2px 9px;font-size:12px;font-weight:600;line-height:18px;letter-spacing:0;text-transform:none}
/* Tabellen */
.shell main table th{font-size:12px;font-weight:600;color:var(--mut);letter-spacing:.01em}
.shell main table td{font-variant-numeric:tabular-nums}
/* Aufklappen: einheitlicher Pfeil statt Dreieck (nur schlichte details/summary ohne eigene Gestaltung) */
.shell main details:not([class])>summary:not([class]),.shell main details.card>summary:not([class]),.appmode main details:not([class])>summary:not([class]){list-style:none;cursor:pointer;display:flex;align-items:center;gap:8px;font-weight:600;color:var(--ink-2);padding:4px 0;user-select:none}
.shell main details:not([class])>summary:not([class])::-webkit-details-marker,.shell main details.card>summary:not([class])::-webkit-details-marker,.appmode main details:not([class])>summary:not([class])::-webkit-details-marker{display:none}
.shell main details:not([class])>summary:not([class])::before,.shell main details.card>summary:not([class])::before,.appmode main details:not([class])>summary:not([class])::before{content:"";width:7px;height:7px;flex:none;border-right:1.7px solid var(--mut);border-bottom:1.7px solid var(--mut);transform:rotate(-45deg);transition:transform .15s;margin:0 3px 0 1px}
.shell main details:not([class])[open]>summary:not([class])::before,.shell main details.card[open]>summary:not([class])::before,.appmode main details:not([class])[open]>summary:not([class])::before{transform:rotate(45deg) translate(-1px,-1px)}
.shell main details:not([class])>summary:not([class]):hover,.shell main details.card>summary:not([class]):hover{color:var(--brand)}
/* Hinweise */
.flash{border-radius:10px}
.warnbox{border-radius:12px}
/* Seitenleiste: aktiver Eintrag ruhiger */
.appside .sub a.on{font-weight:600}

.top .right a.gear{color:var(--ink-2)!important;background:transparent}.top .right a.gear:hover{color:var(--brand)!important;background:#f4f4f5}

/* ===================================================================================================
   Ruhe (Ahmed 12.10.2026: „Seiten leerer und aufgeräumter, damit sich neue Mitarbeiter gut fühlen“).
   Kurze Listen statt Tabellen, mehr Luft, gedämpfte Summen-Schilder, seltene Dinge zugeklappt.
   =================================================================================================== */
.calm-list,.calm-cols{list-style:none;margin:0;padding:0}
.calm-list li{padding:7px 0;border-bottom:1px solid var(--line)}.calm-list li:last-child{border-bottom:0}
.calm-cols{columns:3 220px;column-gap:28px}
.calm-cols li{break-inside:avoid;padding:5px 0;border-bottom:1px solid var(--line)}
.more-list{margin-top:6px}.more-list>summary{cursor:pointer;color:var(--brand);font-size:13.5px;font-weight:600;list-style:none;padding:6px 0}
.more-list>summary::-webkit-details-marker{display:none}.more-list[open]>summary{display:none}
.quiet-box{margin-top:22px;padding:10px 14px;border:1px solid var(--line);border-radius:10px;background:#fff}
.quiet-box>summary{cursor:pointer;font-weight:600;font-size:14px;color:var(--ink-2);list-style:none}
.quiet-box>summary::-webkit-details-marker{display:none}
.pill-ok,.pill-bad,.pill-sum{font-weight:600;background:transparent;padding:2px 0}
.pill-ok{color:#2f7d3a}.pill-bad{color:#b4232a}.pill-sum{color:var(--ink)}
.main-col>section+section{margin-top:26px}
.panel-title .op-total{float:right;font-size:15px;font-weight:700;color:var(--ink);margin-top:4px}
#cust-op .panel-foot{display:flex;align-items:center;justify-content:flex-end;gap:12px}
.ledger-calm tr.op-more{display:none}.op-all-toggle:checked~.ledger-calm tr.op-more{display:table-row}
.op-all-toggle:checked~.panel-foot .op-all-lbl{display:none}
.op-all-lbl{cursor:pointer;color:var(--brand);font-weight:600;font-size:13.5px;margin-right:auto}
.ledger-calm td.neg{color:#b4232a;font-weight:600}.ledger-calm .nowrap{white-space:nowrap}
@media (max-width:1000px){
  /* Handy/Tablet: Adresskarte oben, dann Reiter und Inhalt, weitere Seitenkästen (Karte, Bankkonten …) danach */
  .entity-layout>.info-col{display:contents}
  .entity-layout>.info-col>*{order:2}.entity-layout>.info-col>:first-child{order:0}
  .entity-layout>.content-col{order:1}
}
/* Knöpfe wie Fortytools: flach, eckiger, ohne Schatten; lange Beschriftung bricht um statt gequetscht zu werden */
.btn{height:auto;min-height:36px;padding:7px 14px;line-height:1.25;border-radius:6px;box-shadow:none}
.btn.sm{height:auto;min-height:30px;padding:5px 11px;border-radius:5px}
.btn.sec,.btn.danger{box-shadow:none}
/* Aktionsblock wie Fortytools (Ahmed 12.10.: „solche Buttons sind hässlich“): ein durchgehender Bordeaux-Block,
   jede Aktion eine volle Zeile, zentriert, feine Trennlinien. Für Angebot, Rechnung, Entwurf … (class="actstack") */
.actstack{display:flex;flex-direction:column;background:var(--brand);border-radius:8px;overflow:hidden;margin:0 0 16px;box-shadow:0 1px 2px rgba(60,10,25,.12)}
.actstack>*{display:block;width:100%;margin:0!important}
.actstack.actstack>:is(a,button),.actstack.actstack>form>button,.actstack.actstack>details>summary{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;min-height:46px;height:auto;padding:10px 16px;background:transparent;color:#fff;border:0;border-bottom:1px solid rgba(255,255,255,.17);border-radius:0;box-shadow:none;font:inherit;font-size:14.5px;font-weight:600;line-height:1.3;text-align:center;text-decoration:none;cursor:pointer;white-space:normal;list-style:none}
.actstack.actstack>details>summary::-webkit-details-marker{display:none}
.actstack.actstack>:last-child:is(a,button),.actstack.actstack>form:last-child>button,.actstack.actstack>details:last-child:not([open])>summary{border-bottom:0}
.actstack.actstack>:is(a,button):hover,.actstack.actstack>form>button:hover,.actstack.actstack>details>summary:hover{background:rgba(0,0,0,.16);color:#fff;text-decoration:none}
.actstack.actstack>:is(a,button)::after,.actstack.actstack>form>button::after{content:none}
.actstack.actstack :is(a,button,summary) .ic{color:#fff;opacity:.9}
.actstack.actstack>:is(.del,.ghost,.quiet),.actstack.actstack>form>button:is(.del,.ghost,.quiet){color:rgba(255,255,255,.82);font-weight:500}
.actstack.actstack>form>button:disabled{opacity:.5;cursor:not-allowed}
/* aufgeklappte Eingaben (z. B. Kopieren → Objekt/Datum) innerhalb des Blocks hell */
.actstack>details>:not(summary){background:#fff;color:var(--ink);padding:12px 14px;margin:0!important;max-width:none!important;border:0;border-radius:0;box-shadow:none}
.actstack>details[open]>summary{border-bottom:0}
.actstack-note{font-size:13px;color:var(--mut);margin:-6px 0 16px;line-height:1.5}
/* Menü oben (Konto → Menü, Cookie vd_menu): Bordeaux-Leiste mit Aufklapp-Menüs, nur ab Tablet-Breite;
   darunter bleibt die Schublade (☰) wie bisher */
@media (min-width:1025px){
  .menu-top .appside{position:sticky;top:0;inset:auto;width:auto;height:auto;min-height:52px;flex-direction:row;align-items:center;overflow:visible;padding:0 12px 0 0;z-index:41}
  .menu-top .side-logo{height:52px;border:0;padding:0 12px 0 16px;flex:none}
  .menu-top .side-logo img{height:26px}
  .menu-top .side-foot{display:none}
  .menu-top .appside nav.menu{flex-direction:row;flex-wrap:wrap;align-items:center;overflow:visible;padding:6px 0;gap:0;flex:1;min-width:0}
  .menu-top .appside nav.menu a.item,.menu-top .appside nav.menu .grp>summary{min-height:36px;padding:4px 8px;gap:3px;font-size:13px;white-space:nowrap}
  .menu-top .appside nav.menu a.item .ic:first-child,.menu-top .appside nav.menu .grp>summary .ic:first-child{display:none}
  .menu-top .appside nav.menu .grp>summary .ic:last-child{margin-left:2px}
  .menu-top .appside nav.menu a.item.on{box-shadow:inset 0 -2px 0 #fff}
  .menu-top .appside nav.menu .grp{position:relative}
  .menu-top .appside nav.menu .sub{position:absolute;top:calc(100% + 6px);left:0;min-width:240px;padding:6px;background:#fff;border:1px solid var(--line);border-radius:10px;box-shadow:var(--sh-2);z-index:50}
  .menu-top .appside nav.menu .sub a{color:var(--ink-2);white-space:nowrap}
  .menu-top .appside nav.menu .sub a:hover{background:var(--head);color:var(--brand)}
  .menu-top .appside nav.menu .sub a.on{background:var(--brand-50);color:var(--brand);box-shadow:inset 3px 0 0 var(--brand)}
  .menu-top .appside nav.menu .soon{color:var(--faint)}
  .menu-top.shell .mainc{margin-left:0;min-height:calc(100vh - 52px)}
  .menu-top .top{position:static}
  .menu-top .burgerbtn{display:none}
}
/* Konzern-Kopf (Ahmed 12.10.: „bedienerfreundlicher, einfacher, professioneller wie bei einem Konzern“):
   oben weiße Kopfzeile mit farbigem Logo, Suche und Benutzer, darunter die Bordeaux-Menüleiste (bleibt beim Scrollen
   stehen). Grundfläche ruhig grau ohne Farbschimmer. */
.top-logo{display:none}
@media (min-width:1025px){
  body.menu-top{display:flex;flex-direction:column;min-height:100vh}
  .menu-top.shell .mainc{display:contents}
  .menu-top .mainc>.top{order:1}
  .menu-top .appside{order:2;top:0;min-height:46px;box-shadow:0 1px 0 rgba(0,0,0,.08)}
  .menu-top .mainc>:not(.top){order:3}
  .menu-top .side-logo{display:none}
  .menu-top .appside nav.menu{padding:0 0 0 16px}
  .menu-top .appside nav.menu a.item,.menu-top .appside nav.menu .grp>summary{min-height:46px;padding:0 12px;font-size:13.5px;font-weight:500;border-radius:0}
  .menu-top .appside nav.menu a.item.on,.menu-top .appside nav.menu .grp.on>summary{background:rgba(0,0,0,.14);box-shadow:inset 0 -3px 0 #fff}
  .menu-top .top{position:relative;z-index:60;background:#fff;border-bottom:1px solid var(--line)}
  .menu-top .top .in{height:64px;gap:24px;padding:0 20px}
  .menu-top .top-logo{display:flex;align-items:center;flex:none}
  .menu-top .top-logo img{height:38px;width:auto}
  .menu-top .top .search{max-width:520px;margin:0 auto}
}
:root{--bg:#f4f4f5;--tint-2:#f8eff2}
/* Variante D (Ahmed 13.10.): oben heller Bordeaux-Schimmer, nach unten ruhiges Grau; graue Flächen in den Karten
   (Tabellenköpfe, Kartenköpfe, Hinweiskästen) hell-bordeaux, Arbeitsflächen weiß */
html body.shell{background:#f4f4f5 linear-gradient(180deg,#f6e9ee 0,#f7eef2 160px,rgba(244,244,245,0) 420px) no-repeat!important}
.shell .mainc{background:transparent}
.tbl thead th,table thead th,.info-col .panel-head,.svc-head,.revtable tr.sum td,.empty-line,.note-tint,.empty{background:var(--tint-2)}
.empty,.empty-line{border-color:#ecd9e0}
main .dr-list th,main .dr-sum td,main .dr-foot{background:var(--tint-2)}
.shell .mainc{background-image:none}
/* „Neu anlegen“ als Knopf + Menü statt Auswahlliste */
.newmenu{display:flex;gap:6px;align-items:center;margin-left:auto}
.newmenu .newmore>summary{list-style:none;gap:4px}
.newmenu .newmore>summary::-webkit-details-marker{display:none}
.newmenu .newmore .drop{min-width:220px;max-height:60vh;overflow:auto}
.eh-top{background:#fff}
@media (min-width:1025px){.menu-top .dash-brand{display:none}}
/* Sammelaktionen erst zeigen, wenn etwas markiert ist */
main:not(:has(input[name=ids]:checked)) .bulkbar .btn{display:none}
main:has(input[name=ids]:checked) .bulkbar .small.mut{display:none}
@media (max-width:700px){
  .pagehead .newform{width:100%;flex-wrap:nowrap}
  .pagehead .newform select{flex:1 1 auto;min-width:120px;width:auto}
  .pagehead .newform>span,.pagehead .newform .suffix{display:none}
}
/* Angebote: Schnellmarkierung in der Liste (Zusage/Absage/aufgehoben) */
.offer-quick{display:flex;gap:4px;flex-wrap:wrap;margin-top:6px}
.offer-quick button{font-size:11.5px;padding:2px 8px;min-height:0;height:auto;border-radius:999px;background:#fff;border:1px solid var(--line);color:var(--ink-2);box-shadow:none;cursor:pointer}
.offer-quick .q-ok:hover{border-color:#3b6b4d;color:#3b6b4d;background:#eef6f0}
.offer-quick .q-err:hover{border-color:#b42318;color:#b42318;background:#fdeeee}
.offer-quick .q-warn:hover{border-color:#d4a017;color:#8a6500;background:#fdf6e3}
tr.offer-decided td{background:#fcfcfc}
.ls-tabs{display:flex;gap:2px;border-bottom:1px solid var(--line);margin:4px 0 12px;overflow-x:auto}
.ls-tabs a{padding:9px 14px;color:var(--mut);font-weight:600;text-decoration:none;border-bottom:2px solid transparent;margin-bottom:-1px;white-space:nowrap}
.ls-tabs a span{font-size:11px;background:var(--head);border-radius:999px;padding:1px 7px;margin-left:4px;color:var(--mut)}
.ls-tabs a.on{color:var(--brand);border-bottom-color:var(--brand)}.ls-tabs a.on span{background:var(--brand);color:#fff}
.ls-bar{display:flex;flex-wrap:wrap;gap:8px 10px;align-items:center;margin:0 0 10px}
.ls-bar .chips{display:flex;gap:4px;flex-wrap:wrap}.ls-bar .chips a{padding:5px 11px;border:1px solid var(--line-2);border-radius:999px;font-size:13px;color:var(--ink-2);background:#fff;text-decoration:none}
.ls-bar .chips a.on{background:var(--brand);border-color:var(--brand);color:#fff}
.ls-bar .search-input{flex:1 1 200px;max-width:340px}.ls-bar .ls-count{margin-left:auto}
.ls-due summary{cursor:pointer;list-style:none}.ls-due ul{margin:6px 0 0;padding-left:18px}
.sup2 td{vertical-align:top;padding-top:10px;padding-bottom:10px}.sup2 .sup-compl{min-width:170px;max-width:220px}.sup2 .badge{margin-top:3px}
.kpis.kpis-sm .kpi{padding:10px 14px;min-height:0}.kpis.kpis-sm .kpi .v{font-size:20px}.kpis.kpis-sm .kpi .l{font-size:12px}
.bs-mstrip{display:flex;gap:6px;overflow-x:auto;margin:4px 0 12px;padding-bottom:2px}
.bs-mstrip a{position:relative;flex:0 0 auto;display:flex;flex-direction:column;min-width:128px;padding:8px 14px 7px;border:1px solid var(--line-2);border-radius:10px;background:#fff;color:var(--ink);text-decoration:none}
.bs-mstrip a:hover{border-color:var(--brand)}.bs-mstrip a.on{background:var(--brand);border-color:var(--brand);color:#fff}
.bs-ml{font-weight:650;font-size:13.5px;white-space:nowrap}.bs-mh{font-size:11px;color:var(--mut);min-height:14px}.bs-mstrip a.on .bs-mh{color:#f3d9e2}
.bs-mh b{font-weight:600;color:var(--ink-2)}.bs-mh b.late{color:var(--err)}.bs-mstrip a.on .bs-mh b{color:#fff}
.bs-kpis{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px;margin:0 0 14px}
.bs-kpi{display:flex;flex-direction:column;gap:2px;padding:12px 14px;border:1px solid var(--line);border-radius:12px;background:#fff;color:var(--ink);text-decoration:none;border-top:3px solid var(--line-2)}
.bs-kpi:hover{border-color:var(--brand)}.bs-kpi.on{border-color:var(--brand);box-shadow:0 0 0 1px var(--brand) inset;background:var(--tint-2,#f8eff2)}
.bs-kpi.bad{border-top-color:var(--err)}.bs-kpi.warn{border-top-color:var(--warn)}
.bs-kl{font-size:12px;font-weight:600;color:var(--mut)}.bs-kv{font-size:20px;font-weight:700;font-variant-numeric:tabular-nums;white-space:nowrap}.bs-ks{font-size:12px;color:var(--ink-2)}
.bs-bar .bs-allbtn{margin-left:auto;font-size:13px;padding:5px 11px;border-radius:999px;border:1px solid var(--line-2);background:#fff;color:var(--ink-2);text-decoration:none;white-space:nowrap}.bs-bar .bs-allbtn.on{border-color:var(--brand);color:var(--brand)}
.bs-stages{display:flex;gap:4px;flex-wrap:wrap;margin:0 0 10px}.bs-stages a{padding:4px 10px;border:1px solid var(--line-2);border-radius:999px;font-size:12.5px;color:var(--ink-2);background:#fff;text-decoration:none}.bs-stages a.on{background:var(--ink-2);border-color:var(--ink-2);color:#fff}
.bs-listhead{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;margin:4px 0 8px}.bs-listhead>b{font-size:15px}.bs-listacts{margin-left:auto;display:flex;gap:6px;flex-wrap:wrap}
.bs-strow{display:flex;flex-wrap:wrap;gap:4px;align-items:center}
.bs-flag{font-size:11.5px;line-height:1.35;padding:2px 8px;border-radius:6px;border-left:3px solid;background:var(--head);color:var(--ink-2)}
.bs-flag.bad{background:var(--err-50);border-color:var(--err);color:var(--err)}.bs-flag.warn{background:var(--warn-50);border-color:var(--warn);color:#6d4c08}.bs-flag.info{background:var(--info-50);border-color:var(--info);color:#1a3f8c}
.bs-explain{margin:4px 0 12px}.bs-explain summary{cursor:pointer}
.bs-group{padding:0;margin:0 0 12px}details.bs-group>summary{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:12px 16px!important;cursor:pointer;list-style:none}.bs-group>summary::-webkit-details-marker{display:none}.bs-group>summary::before{content:"▸";display:inline-block;width:14px;flex:none;text-align:center;line-height:1;color:var(--mut);transition:transform .15s}.bs-group[open]>summary::before{transform:rotate(90deg)}.bs-group>.bs-table{border:0;border-top:1px solid var(--line);border-radius:0 0 16px 16px;margin:0;overflow:hidden}
@media (max-width:1100px){.bs-kpis{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media (max-width:640px){.bs-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.bs-kpi:first-child{grid-column:1/-1}.bs-bar .bs-allbtn{margin-left:0}.bs-listacts{margin-left:0}}
.ls-hint{font-size:13px;color:var(--ink-2);background:var(--warn-50);border-radius:8px;padding:7px 12px;margin:0 0 10px}
.bs2 .bs-tr{grid-template-columns:118px minmax(0,1fr) 150px 300px;gap:14px;padding:9px 14px}
.bs2 .bs-nr{display:flex;flex-direction:column;gap:2px}.bs-kind{font-size:10.5px;font-weight:600;color:var(--mut);letter-spacing:.02em;text-transform:uppercase}
.bs2 .bs-st{display:flex;flex-direction:column;align-items:flex-start;gap:3px}.bs2 .bs-st .btn{margin-top:2px}
@media (max-width:820px){.bs2 .bs-tr{grid-template-columns:minmax(0,1fr) auto;gap:4px 10px}.bs2 .bs-main{grid-column:1/-1;grid-row:2}.bs2 .bs-amt{grid-column:2;grid-row:1}.bs2 .bs-st{grid-column:1/-1}.bs2 .bs-nr{flex-direction:row;gap:8px;align-items:baseline}.ls-bar .ls-count{margin-left:0}}

.nu-links thead{display:none}.nu-links tbody tr{display:grid;grid-template-columns:minmax(0,1fr) 150px;gap:6px;padding:6px 0;border-bottom:1px solid var(--line)}.nu-links tbody td{padding:0;border:0}.nu-links tbody td:first-child{grid-column:1/-1}.nu-links select[name=link_sc]{width:100%}.nu-links tbody tr{border:1px solid var(--line);border-radius:8px;padding:8px;margin-bottom:8px;background:#fcfcfc}.nu-links tbody td{border:0!important;padding:0!important}
.sc-sum-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px 20px}.sc-sum-grid .l{font-size:11px;text-transform:uppercase;letter-spacing:.04em;color:var(--ink-3,#8a8f98);margin-bottom:2px}.sc-edit>summary{cursor:pointer}.sc-edit>form.card{border:0;box-shadow:none;padding:12px 0 0;margin:0}
.offer-list{max-width:1100px}
.offer-list td{padding-top:7px;padding-bottom:7px;vertical-align:top}
.offer-list .ol-no{white-space:nowrap;width:1%}
.offer-list .ol-main{max-width:520px}
.offer-list .ol-cust{display:block;font-weight:600;color:var(--ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.offer-list .ol-title{display:block;color:var(--ink-2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px}
.offer-list .ol-sum{white-space:nowrap;width:1%}
.offer-list .ol-st{width:1%;white-space:nowrap}
.offer-list .offer-quick{margin-top:4px;flex-wrap:nowrap}
.offer-search{display:flex;gap:8px;align-items:center;flex-wrap:wrap;max-width:1100px;margin:0 0 10px}
.offer-search input[type=search]{max-width:320px;flex:1}
.offer-stats>summary{cursor:pointer;font-weight:600}
@media (max-width:760px){.offer-list{overflow:visible}.offer-list table,.offer-list tbody{display:block;min-width:0;width:100%}
.offer-list thead{display:none}.offer-list tr{display:grid;grid-template-columns:auto 1fr;gap:2px 12px;padding:9px 12px;border-bottom:1px solid var(--line)}
.offer-list td{display:block;padding:0;border:0;width:auto!important;max-width:none;min-width:0}
.offer-list .ol-main{grid-column:2;grid-row:1/3}.offer-list .ol-sum{grid-column:2;text-align:left}
.offer-list .ol-st{grid-column:1/3;white-space:normal;display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:4px}.offer-list .offer-quick{flex-wrap:wrap;margin-top:0}}
/* Bewerber: interne Einschätzung (Farbe) */
.rate-dot{display:inline-block;width:10px;height:10px;border-radius:50%;vertical-align:middle;margin-right:4px;border:1px solid rgba(0,0,0,.12)}
.rate-pick{display:flex;gap:6px;flex-wrap:wrap}
.rate-pick label{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--line);border-radius:999px;padding:4px 10px;cursor:pointer;font-size:13px;background:#fff;font-weight:500}
.rate-pick input{margin:0}
.rate-pick label:has(input:checked){border-color:var(--brand);box-shadow:0 0 0 2px rgba(125,20,53,.12)}
/* App-Rahmen wie eine Handy-App (Ahmed 16.10.: „Übergaben und so sieht aus wie am PC“): Reiter als wischbare Pillen in
   einer Zeile, Tabellen als Karten (APPMODE_JS setzt .appstack und die Beschriftung je Wert) */
.appmode .tabs,.appmode .entity-layout .tabs{flex-wrap:nowrap!important;overflow-x:auto!important;overflow-y:hidden!important;gap:6px;margin:0 -14px 12px;padding:2px 14px 6px;border-bottom:0!important;scrollbar-width:none;-webkit-overflow-scrolling:touch}
.appmode .tabs::-webkit-scrollbar{display:none}
.appmode .tabs a{flex:none;white-space:nowrap;border:1px solid #ead7de!important;border-radius:999px!important;padding:7px 14px!important;background:#fff!important;color:#5d4a52!important;font-size:15px;margin:0!important}
.appmode .tabs a.on{background:#7D1435!important;color:#fff!important;border-color:#7D1435!important}
.appmode .tabs a.on .cnt{background:rgba(255,255,255,.2);color:#fff;border-color:transparent}
.appmode .tabbody{padding:0;border:0;background:transparent}
.appmode .tbl.appstack{overflow:visible;border:0;background:transparent;box-shadow:none}
.appmode .tbl.appstack thead{display:none}
.appmode .tbl.appstack table,.appmode .tbl.appstack tbody,.appmode .tbl.appstack tfoot,.appmode .tbl.appstack tr,.appmode .tbl.appstack td,.appmode .tbl.appstack th{display:block;width:auto}
.appmode .tbl.appstack tr{background:#fff;border:1px solid #eee3e7;border-radius:14px;margin:0 0 10px;padding:10px 4px}
.appmode .tbl.appstack td,.appmode .tbl.appstack tfoot th{border:0!important;padding:3px 12px!important;text-align:left!important;white-space:normal!important;background:transparent!important}
.appmode .tbl.appstack td[data-l]::before{content:attr(data-l);display:block;color:var(--mut);font-size:12px;font-weight:500}
.appmode .tbl.appstack td:first-child{font-weight:600}
.appmode .tbl.appstack td:empty{display:none}
.appmode .tbl.appstack td .btn,.appmode .tbl.appstack td button{margin-top:4px}
.appmode .btnrow,.appmode .actions{gap:8px}
.appmode main>.card,.appmode .tabbody>.card{padding:14px}
/* Vorlagen als Knöpfe (Ahmed 22.10.) */
.tplcat{font-size:11px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:var(--mut);margin:12px 0 6px}
.tplgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:8px}
.tplbtn{display:flex;flex-direction:column;gap:2px;padding:10px 12px;border:1px solid var(--line);border-radius:8px;background:#fff;color:var(--ink);text-decoration:none;font-size:13px;line-height:1.3}
.tplbtn b{font-weight:600}
.tplbtn span{font-size:12px;color:var(--mut)}
.tplbtn:hover{border-color:var(--brand);background:var(--tint-2,#f8eff2);text-decoration:none}
.tplbtn.app{border-color:var(--brand);border-left:3px solid var(--brand)}
/* Zurück-Knopf oben und „Speichern & zurück“ (Ahmed 22.10.) */
.crumbs{display:flex;flex-wrap:wrap;align-items:center;gap:6px 14px}
.crumbs a.crumb-back{display:inline-flex;align-items:center;gap:4px;padding:5px 12px;border:1px solid var(--line);border-radius:6px;background:#fff;color:var(--ink);font-weight:600;font-size:13px;text-decoration:none}
.crumbs a.crumb-back:hover{border-color:var(--brand);color:var(--brand)}
.crumb-trail{color:var(--mut)}
.btn.save-back{margin-left:6px}
/* Drucken / „Als PDF speichern“ aus dem Browser (Ahmed 02.11.: Listen wurden rechts abgeschnitten):
   Querformat, Tabellen auf Seitenbreite, nichts mehr seitlich scrollbar, Knöpfe und mitlaufende Kopfzeile weg */
@page{size:A4 landscape;margin:8mm}
@media print{
html,body,.shell,.shell .mainc,main,.wrap{background:#fff!important;width:auto!important;max-width:none!important;min-width:0!important;overflow:visible!important;box-shadow:none!important}
.tbl,.card,.dash-col>.card,.pb-sec,.sec,[style*="overflow"]{overflow:visible!important;max-height:none!important}
table{width:100%!important;max-width:100%!important;table-layout:auto!important}
th,td{font-size:9px!important;line-height:1.25!important;padding:3px 4px!important;white-space:normal!important}
thead{display:table-header-group}tr{break-inside:avoid}
.sticky-clone,.bulkbar,.crumbs a.crumb-back,button,.btn,details:not([open])>*:not(summary){display:none!important}
*{-webkit-print-color-adjust:exact;print-color-adjust:exact}
}
`;

export const euro = (c: bigint) => formatEuro(c as Cents);
/** „1 Rechnung“ / „3 Rechnungen“ – statt „Rechnung(en)“ */
export const anz = (n: number, eins: string, mehr: string) => `${n} ${n === 1 ? eins : mehr}`;
export const dateDe = (d: string | null | undefined) => (d ? formatDateDe(d) : '–');

interface MenuEntry {
  label: string;
  href: string;
  soon?: boolean;
  sep?: boolean;
  /** nur für die Objektleitung (Büro hat die volle Seite) */
  olOnly?: boolean;
}

/** Hauptmenü wie Fortytools. `soon` = geplant (Seite erklärt, was kommt). */
export const MENU: { key: string; label: string; href?: string; items?: MenuEntry[] }[] = [
  { key: 'home', label: 'Übersicht', href: '/' },
  // Ahmed 07.11.: Menü vereinfacht – 8 statt 11 Hauptpunkte (Angebote zu Kunden, Inventar zu Betrieb, Transfer zu
  // Verwaltung, Planung/Urlaub zu Personal & Zeit). Alte nav-Schlüssel der Seiten laufen über NAV_ALIAS.
  {
    key: 'kunden',
    label: 'Kunden',
    items: [
      { label: 'Kundenliste', href: '/kunden' },
      { label: 'Objekte', href: '/objekte' },
      { label: 'Angebote & Ausschreibungen', href: '/angebote' },
      { label: 'Akquise', href: '/akquise' },
      { label: 'Preisanpassung', href: '/preisanpassung' },
    ],
  },
  {
    key: 'rechnungen',
    label: 'Rechnungen',
    items: [
      { label: 'Entwürfe / Vorfaktura', href: '/rechnungen/entwuerfe' },
      { label: 'Alle Rechnungen', href: '/rechnungen' },
      { label: 'Offene Posten', href: '/offene-posten', sep: true },
      { label: 'Mahnwesen', href: '/mahnungen' },
    ],
  },
  {
    key: 'lieferanten',
    label: 'Einkauf',
    // Drei Punkte (Ahmed 15.11.): Nachunternehmer (Bestellungen je NU), Lieferanten, Abrechnung (NU-Monatsabrechnung,
    // Eingangsrechnungen, Vorschüsse, Zahlungsliste, wiederkehrende Zahlungen als Reiter). Keine eigene Bestellliste mehr.
    items: [
      { label: 'Nachunternehmer', href: '/nachunternehmer' },
      { label: 'Lieferanten', href: '/lieferanten' },
      { label: 'Abrechnung', href: '/nachunternehmer/abrechnung' },
    ],
  },
  {
    key: 'personal',
    label: 'Personal & Zeit',
    items: [
      // Unterseiten als Reiter auf der Seite (SECTION_TABS), nicht im Menü (Ahmed 18.10.)
      { label: 'Mitarbeiter', href: '/personal' },
      { label: 'Mein Team', href: '/team', olOnly: true },
      { label: 'Zeiterfassung', href: '/zeiterfassung' },
      { label: 'Planung', href: '/einsatzplanung' },
      { label: 'Urlaub & Abwesenheiten', href: '/urlaub' },
      { label: 'Bewerber & Stellen', href: '/bewerber', sep: true },
      { label: 'Fehlende Unterlagen', href: '/personal/unterlagen', olOnly: true },
      { label: 'Verbandbuch', href: '/verbandbuch', olOnly: true },
      { label: 'Offene Stellen', href: '/stellen', olOnly: true },
      { label: 'Personalbogen ausfüllen', href: '/qm/personalbogen', olOnly: true },
    ],
  },
  {
    key: 'disposition',
    label: 'Betrieb',
    items: [
      { label: 'Arbeitsscheine', href: '/arbeitsscheine' },
      // Objektleitung: Audits ihrer Objekte mit Auswertungsbericht am PC (Ahmed 04.11.)
      { label: 'Qualitätsberichte', href: '/qualitaet', olOnly: true },
      { label: 'Glasreinigung', href: '/glasreinigung' },
      { label: 'Tiefgaragenreinigung', href: '/tiefgarage' },
      { label: 'Grundreinigung', href: '/grundreinigung' },
      // Objektleitung: Termine ohne Preise (Büro sieht die volle Planung oben)
      { label: 'Grundreinigung', href: '/grundreinigung/objektleitung', olOnly: true },
      { label: 'Artikel & Materialausgabe', href: '/artikel', sep: true },
      { label: 'Geräte', href: '/geraete' },
      { label: 'Schlüsselbuch', href: '/schluessel' },
      { label: 'Fahrzeuge', href: '/fahrzeuge' },
    ],
  },
  {
    key: 'verwaltung',
    label: 'Verwaltung',
    items: [
      // Ahmed 02.12.: zusammengelegt, Unterseiten als Reiter (SECTION_TABS); Bank nur über die Zuordnung
      // (Startseite „Kontostand“, Offene Posten), Einstellungen nur über das Zahnrad oben
      { label: 'Kassenbuch', href: '/kassenbuch' },
      { label: 'Lohn & DATEV', href: '/datev' },
      { label: 'Dokumente & Briefe', href: '/transfer/dokumenteneingang' },
      { label: 'Firma & Compliance', href: '/eigen-compliance' },
    ],
  },
  {
    key: 'auswertungen',
    label: 'Auswertungen',
    items: [
      { label: 'Umsatz & Ausgaben', href: '/auswertungen/statistik' },
      { label: 'Nachkalkulation', href: '/auswertungen/nachkalkulation' },
      { label: 'Budgetplanung', href: '/auswertungen/budget' },
      { label: 'Urlaub & Krankheit', href: '/auswertungen/urlaub' },
    ],
  },
];

/** Alte Bereichs-Schlüssel der Seiten → neuer Hauptpunkt (Menü vom 07.11.). */
const NAV_ALIAS: Record<string, string> = {
  angebote: 'kunden',
  inventar: 'disposition',
  transfer: 'verwaltung',
};

/**
 * Zusammengefasste Bereiche (Ahmed 18.10.: „weniger Unterseiten“): ein Menüpunkt, die Seiten darunter als Reiter oben
 * auf der Seite. `also` = weitere Adressen, auf denen der Reiter als aktiv gilt. Reiter erscheinen nur auf genau diesen
 * Adressen (nicht auf Detailseiten) und nur, wenn die Rolle sie öffnen darf.
 */
export const SECTION_TABS: { label: string; href: string; also?: string[] }[][] = [
  [
    {
      label: 'Zeiterfassung',
      href: '/zeiterfassung',
      also: ['/zeiterfassung/mitarbeiter', '/zeiterfassung/liste'],
    },
    { label: 'Auffällige Zeiten', href: '/zeiterfassung/auffaellig' },
    { label: 'Plan/Ist je Monat', href: '/zeiterfassung/monat' },
    { label: 'Stundenliste & Lohnarten', href: '/zeiterfassung/stundenzettel' },
    { label: 'Arbeitszeitkonto', href: '/zeiterfassung/arbeitszeitkonto' },
  ],
  [
    { label: 'Kontoumsätze zuordnen', href: '/transfer/kontoumsaetze' },
    { label: 'Kontoauszug', href: '/transfer/kontoauszug' },
    { label: 'Liquiditätsnachweis', href: '/transfer/liquiditaet' },
  ],
  [
    { label: 'Dokumenteneingang', href: '/transfer/dokumenteneingang' },
    { label: 'Dokumentenversand', href: '/transfer/dokumentenversand' },
    { label: 'Briefe', href: '/verwaltung/briefe' },
  ],
  [
    { label: 'Artikel', href: '/artikel' },
    { label: 'Materialausgabe', href: '/materialausgabe' },
  ],
  [
    { label: 'DATEV-Export', href: '/datev' },
    { label: 'Lohnabrechnungen einlesen', href: '/personal/lohnabrechnungen' },
    { label: 'Verdiensterhebung (Statistik)', href: '/personal/lohnabrechnungen/verdiensterhebung' },
    { label: 'Mitarbeiter-Export Lexware (CSV)', href: '/personal/export.csv' },
  ],
  // Abrechnung: Reiter zeichnet die Seite selbst (mit Zählern); hier nur für die Markierung im Menü
  [
    {
      label: 'Abrechnung',
      href: '/nachunternehmer/abrechnung',
      also: ['/rechnungseingang', '/zahlungsliste', '/zahlungslauf', '/gutschriften'],
    },
  ],
  [
    { label: 'Eigen-Compliance', href: '/eigen-compliance' },
    { label: 'Niederlassungen', href: '/niederlassungen' },
    { label: 'App installieren (QR-Aushang)', href: '/app-aushang' },
    { label: 'Import Fortytools', href: '/transfer/import' },
    { label: 'Import alte App', href: '/transfer/altdaten' },
  ],
  [
    { label: 'Statistiken', href: '/auswertungen/statistik' },
    { label: 'Ausgaben', href: '/auswertungen/ausgaben' },
    { label: 'Umsatz-Vorschau', href: '/auswertungen/vorschau' },
  ],
  [
    { label: 'Nachkalkulation & Kostenstellen', href: '/auswertungen/nachkalkulation' },
    { label: 'Plan-Kalkulation (Soll)', href: '/auswertungen/plankalkulation' },
    { label: 'Objektleitung (% vom Umsatz)', href: '/auswertungen/objektleitung' },
    { label: 'Ø Stundensätze', href: '/auswertungen/stundensaetze' },
  ],
  [
    { label: 'Urlaubskonten', href: '/auswertungen/urlaub' },
    { label: 'Krankheitstage', href: '/auswertungen/krankheit' },
    { label: 'Ausfallzeiten (Kalkulation)', href: '/auswertungen/ausfallzeiten' },
  ],
];

const SectionTabs: FC<{ path: string; role: Role }> = ({ path, role }) => {
  const hit = (t: { href: string; also?: string[] }) => t.href === path || !!t.also?.includes(path);
  const group = SECTION_TABS.find((g) => g.some(hit));
  if (!group) return null;
  const tabs = group.filter((t) => canOpen(role, t.href));
  if (tabs.length < 2) return null;
  return (
    <nav class="tabs sectabs" aria-label="Bereich">
      {tabs.map((t) => (
        <a href={t.href} class={hit(t) ? 'on' : ''}>
          {t.label}
        </a>
      ))}
    </nav>
  );
};

/** Symbole der Seitenleiste je Hauptbereich */
const MENU_ICON: Record<string, string> = {
  home: 'home',
  kunden: 'user',
  angebote: 'file',
  rechnungen: 'euro',
  lieferanten: 'clip',
  personal: 'user',
  disposition: 'calendar',
  verwaltung: 'shield',
  auswertungen: 'clock',
};

/**
 * Neue Oberfläche (Ahmed 13.11., Vorbild Blink Manager): Menü links, oben die Tagesarbeit, darunter klappbare Gruppen.
 * Objektleitung bekommt „Meine Objekte“/„Mein Team“. Adressen und Rechte bleiben; gefiltert über canOpen.
 */
type NuiItem = { label: string; href: string; icon?: string; badge?: 'eingang' };
type NuiGroup = { label: string; icon: string; items: NuiItem[]; flat?: boolean };
const NUI_TOP: NuiItem[] = [
  { label: 'Übersicht', href: '/', icon: 'home' },
  { label: 'Eingang', href: '/eingang', icon: 'inbox', badge: 'eingang' },
  { label: 'Planung', href: '/einsatzplanung', icon: 'calendar' },
  { label: 'Zeiten & Freigabe', href: '/zeiterfassung', icon: 'clock' },
  { label: 'Arbeitsscheine', href: '/arbeitsscheine', icon: 'clipboard' },
];
const NUI_GROUPS: NuiGroup[] = [
  {
    label: 'Kunden & Aufträge',
    icon: 'building',
    items: [
      { label: 'Kunden', href: '/kunden' },
      { label: 'Objekte', href: '/objekte' },
      { label: 'Angebote & Ausschreibungen', href: '/angebote' },
      { label: 'Akquise', href: '/akquise' },
      { label: 'Preisanpassung', href: '/preisanpassung' },
    ],
  },
  {
    label: 'Personal',
    icon: 'users',
    items: [
      { label: 'Mitarbeiter', href: '/personal' },
      { label: 'Urlaub & Abwesenheiten', href: '/urlaub' },
      { label: 'Bewerber & Stellen', href: '/bewerber' },
    ],
  },
  {
    label: 'Rechnungen & Zahlungen',
    icon: 'euro',
    items: [
      { label: 'Entwürfe / Vorfaktura', href: '/rechnungen/entwuerfe' },
      { label: 'Alle Rechnungen', href: '/rechnungen' },
      { label: 'Offene Posten', href: '/offene-posten' },
      { label: 'Mahnwesen', href: '/mahnungen' },
    ],
  },
  {
    label: 'Einkauf & Nachunternehmer',
    icon: 'cart',
    items: [
      { label: 'Nachunternehmer', href: '/nachunternehmer' },
      { label: 'Lieferanten', href: '/lieferanten' },
      { label: 'Abrechnung', href: '/nachunternehmer/abrechnung' },
    ],
  },
  {
    label: 'Betrieb',
    icon: 'tool',
    items: [
      { label: 'Glasreinigung', href: '/glasreinigung' },
      { label: 'Tiefgaragenreinigung', href: '/tiefgarage' },
      { label: 'Grundreinigung', href: '/grundreinigung' },
      { label: 'Artikel & Materialausgabe', href: '/artikel' },
      { label: 'Geräte', href: '/geraete' },
      { label: 'Schlüsselbuch', href: '/schluessel' },
      { label: 'Fahrzeuge', href: '/fahrzeuge' },
    ],
  },
  {
    label: 'Auswertungen',
    icon: 'chart',
    items: [
      { label: 'Umsatz & Ausgaben', href: '/auswertungen/statistik' },
      { label: 'Nachkalkulation', href: '/auswertungen/nachkalkulation' },
      { label: 'Budgetplanung', href: '/auswertungen/budget' },
      { label: 'Urlaub & Krankheit', href: '/auswertungen/urlaub' },
    ],
  },
  {
    label: 'Verwaltung',
    icon: 'shield',
    items: [
      { label: 'Kassenbuch', href: '/kassenbuch' },
      { label: 'Lohn & DATEV', href: '/datev' },
      { label: 'Dokumente & Briefe', href: '/transfer/dokumenteneingang' },
      { label: 'Firma & Compliance', href: '/eigen-compliance' },
    ],
  },
];
/**
 * Menü „aufgabenorientiert“ (Ahmed 02.12.): oben die tägliche Arbeit, Geld und Verkauf immer offen,
 * Stammdaten/Sonderdienste/Auswertungen/Verwaltung zugeklappt. Umschaltbar auf das bisherige Menü
 * (Benutzermenü → „Bisheriges Menü“, app.user_prefs.menu_style).
 */
const NUI2_TOP: NuiItem[] = [
  { label: 'Übersicht', href: '/', icon: 'home' },
  { label: 'Eingang', href: '/eingang', icon: 'inbox', badge: 'eingang' },
  { label: 'Planung', href: '/einsatzplanung', icon: 'calendar' },
  { label: 'Zeiten & Freigabe', href: '/zeiterfassung', icon: 'clock' },
  { label: 'Arbeitsscheine', href: '/arbeitsscheine', icon: 'clipboard' },
  { label: 'Qualität', href: '/qualitaet', icon: 'check2' },
  { label: 'Mitarbeiter', href: '/personal', icon: 'users' },
];
const NUI2_GROUPS: NuiGroup[] = [
  {
    label: 'Geld',
    icon: 'euro',
    flat: true,
    items: [
      { label: 'Rechnungen', href: '/rechnungen', icon: 'euro' },
      { label: 'Entwürfe', href: '/rechnungen/entwuerfe', icon: 'file' },
      { label: 'Offene Posten', href: '/offene-posten', icon: 'inbox' },
      { label: 'Mahnwesen', href: '/mahnungen', icon: 'shield' },
      { label: 'Abrechnung Einkauf', href: '/nachunternehmer/abrechnung', icon: 'cart' },
    ],
  },
  {
    label: 'Verkauf',
    icon: 'file',
    flat: true,
    items: [
      { label: 'Angebote & Ausschreibungen', href: '/angebote', icon: 'file' },
      { label: 'Akquise', href: '/akquise', icon: 'users' },
    ],
  },
  {
    label: 'Stammdaten',
    icon: 'building',
    items: [
      { label: 'Kunden', href: '/kunden' },
      { label: 'Objekte', href: '/objekte' },
      { label: 'Nachunternehmer', href: '/nachunternehmer' },
      { label: 'Lieferanten', href: '/lieferanten' },
      { label: 'Urlaub & Abwesenheiten', href: '/urlaub' },
      { label: 'Bewerber & Stellen', href: '/bewerber' },
      { label: 'Artikel & Materialausgabe', href: '/artikel' },
      { label: 'Geräte', href: '/geraete' },
      { label: 'Schlüsselbuch', href: '/schluessel' },
      { label: 'Fahrzeuge', href: '/fahrzeuge' },
      { label: 'Preisanpassung', href: '/preisanpassung' },
    ],
  },
  {
    label: 'Sonderdienste',
    icon: 'tool',
    items: [
      { label: 'Glasreinigung', href: '/glasreinigung' },
      { label: 'Tiefgaragenreinigung', href: '/tiefgarage' },
      { label: 'Grundreinigung', href: '/grundreinigung' },
    ],
  },
  ...NUI_GROUPS.filter((g) => g.label === 'Auswertungen' || g.label === 'Verwaltung'),
];
const NUI_OL_TOP: NuiItem[] = [
  { label: 'Übersicht', href: '/', icon: 'home' },
  { label: 'Eingang', href: '/eingang', icon: 'inbox', badge: 'eingang' },
  { label: 'Meine Objekte', href: '/objekte', icon: 'building' },
  { label: 'Mein Team', href: '/team', icon: 'users' },
  { label: 'Planung', href: '/einsatzplanung', icon: 'calendar' },
  { label: 'Zeiten', href: '/zeiterfassung', icon: 'clock' },
  { label: 'Arbeitsscheine', href: '/arbeitsscheine', icon: 'clipboard' },
  { label: 'Qualität', href: '/qualitaet', icon: 'check2' },
];
const NUI_OL_GROUPS: NuiGroup[] = [
  {
    label: 'Weiteres',
    icon: 'menu',
    items: [
      { label: 'Urlaub & Abwesenheiten', href: '/urlaub' },
      { label: 'Fehlende Unterlagen', href: '/personal/unterlagen' },
      { label: 'Verbandbuch', href: '/verbandbuch' },
      { label: 'Offene Stellen', href: '/stellen' },
      { label: 'Personalbogen ausfüllen', href: '/qm/personalbogen' },
      { label: 'Glasreinigung', href: '/glasreinigung' },
      { label: 'Tiefgaragenreinigung', href: '/tiefgarage' },
      { label: 'Grundreinigung', href: '/grundreinigung/objektleitung' },
      { label: 'Geräte', href: '/geraete' },
      { label: 'Schlüsselbuch', href: '/schluessel' },
    ],
  },
];

/** Noch nicht gebaute Seiten der neuen Oberfläche (werden ausgeblendet, bis es sie gibt). */
const NUI_SOON = new Set<string>([]);

/** Welcher Menüpunkt passt am besten zur Adresse (längster Treffer, Bereichs-Reiter zählen mit). */
function nuiActive(path0: string, hrefs: string[]): string | null {
  // Unterseiten eines Nachunternehmers (/lieferanten/<id>/nachweise …) gehören zu „Nachunternehmer“
  const path =
    /^\/lieferanten\/[0-9a-f-]{36}\/(nachweise|auftraege|vorschuesse|ansprechpartner|dokumente)/.test(path0)
      ? '/nachunternehmer/x'
      : path0;
  let best: string | null = null;
  let len = -1;
  for (const h of hrefs) {
    const also = SECTION_TABS.find((g) => g.some((t) => t.href === h))?.flatMap((t) => [
      t.href,
      ...(t.also ?? []),
    ]);
    const hit =
      h === '/'
        ? path === '/'
        : path === h ||
          path.startsWith(h + '/') ||
          !!also?.some((a) => path === a || path.startsWith(a + '/'));
    if (hit && h.length > len) {
      best = h;
      len = h.length;
    }
  }
  return best;
}

const NuiSide: FC<{
  role: Role;
  path: string;
  user?: string | undefined;
  env: string;
  inbox?: number | undefined;
  oldMenu?: boolean | undefined;
}> = ({ role, path, env, inbox, oldMenu }) => {
  const ol = role === 'objektleitung';
  const ok = (i: NuiItem) => !NUI_SOON.has(i.href) && canOpen(role, i.href);
  const top = (ol ? NUI_OL_TOP : oldMenu ? NUI_TOP : NUI2_TOP).filter(ok);
  const groups = (ol ? NUI_OL_GROUPS : oldMenu ? NUI_GROUPS : NUI2_GROUPS)
    .map((g) => ({ ...g, items: g.items.filter(ok) }))
    .filter((g) => g.items.length > 0);
  const act = nuiActive(
    path,
    [...top, ...groups.flatMap((g) => g.items)].map((i) => i.href),
  );
  return (
    <>
      <aside class="appside nside" aria-label="Navigation">
        <div class="nhead">
          <a class="nlogo" href="/" aria-label="Viva-Deluxe – Übersicht">
            <img
              src="/static/logo-hell.png"
              alt="Viva-Deluxe Gebäudereinigung GmbH"
              width="179"
              height="36"
            />
          </a>
          <button
            type="button"
            class="nhide"
            data-nside-hide
            title="Menü ausblenden"
            aria-label="Menü ausblenden"
          >
            <Icon name="chevron" size={16} />
          </button>
        </div>
        <nav class="nmenu" aria-label="Hauptmenü">
          {top.map((i) => (
            <a href={i.href} class={act === i.href ? 'on' : ''}>
              <Icon name={i.icon ?? 'file'} size={18} />
              <span>{i.label}</span>
              {i.badge === 'eingang' && inbox ? <b class="nbadge">{inbox}</b> : null}
            </a>
          ))}
          {groups.map((g) => {
            const open = g.flat || g.items.some((i) => i.href === act);
            return (
              <details class={g.flat ? 'ngrp nflat' : 'ngrp'} open={open}>
                <summary>
                  <span>{g.label}</span>
                  {!g.flat && <Icon name="chevron" size={14} />}
                </summary>
                {g.items.map((i) => (
                  <a href={i.href} class={act === i.href ? 'on' : ''}>
                    {g.flat && <Icon name={i.icon ?? 'file'} size={18} />}
                    <span>{i.label}</span>
                  </a>
                ))}
              </details>
            );
          })}
        </nav>
        {env !== 'live' && (
          <div class="side-foot">
            <span class="env">{env === 'test' ? 'Testbetrieb' : 'Lokal'}</span>
          </div>
        )}
        <div class="nresize" data-nside-resize title="Breite ziehen (Doppelklick = Standard)" />
      </aside>
      <script dangerouslySetInnerHTML={{ __html: NSIDE_JS }} />
    </>
  );
};

/**
 * Bearbeiten/Anlegen im Fenster über der Seite (Ahmed 02.12., wie „Rechnung versenden“ in anderen Programmen):
 * Links auf …/neu, …/bearbeiten, ?bearbeiten=, ?kopie= und Arbeitsscheine öffnen ein Fenster mit der Seite als iframe
 * (dort ohne Menü/Kopf, Klasse in-dlg). Verlässt das Fenster die Eingabe (Speichern → Liste/Detail), schließt es und die
 * Seite dahinter geht dorthin bzw. lädt neu. Abschalten je Link mit data-nodlg. Nur PC-Oberfläche, nicht in der App.
 */
const DLG_JS = `(function(){if(window.frameElement||!document.body.classList.contains('shell'))return;
var UU='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
var RE=new RegExp('(/(neu|bearbeiten)(/|\\\\?|$)|[?&](bearbeiten|kopie)=|^/(arbeitsscheine|einsatzplanung)/'+UU+'/?(\\\\?|#|$)|^/zeiterfassung/'+UU+'\\\\?|/(notizen|leistungen|raumbuch)/'+UU+'/?(\\\\?|#|$)|/leistungen/mehrere$|[?&]neu=1)');
var BIG=/^\\/(einsatzplanung|objekte\\/[^/]+\\/leistungen|rechnungen|angebote|auftraege|arbeitsscheine|bestellungen|subunternehmer|nachunternehmer|formulare)\\//;
function want(u){return RE.test(u.pathname+u.search)&&!/^\\/(qm|m|app)(\\/|$)/.test(u.pathname)&&!/\\.(pdf|csv|xlsx|zip|docx)$/i.test(u.pathname)}
var ov=null,fr=null,loads=0,start='';
function close(go){if(!ov)return;var cw=null;try{cw=fr.contentWindow}catch(e){}
if(go!=='force'&&cw&&cw.vdDirty&&cw.vdDirty()&&!confirm('Ungespeicherte Änderungen verwerfen?'))return;
var sub=loads>1;ov.remove();ov=null;fr=null;document.documentElement.classList.remove('dlg-open');
if(typeof go==='string'&&go!=='force'){var u=new URL(go,location.href);var pp=location.pathname.replace(/\\/+$/,'');var deep=pp.split('/').length>=3&&(u.pathname===pp||u.pathname.indexOf(pp+'/')===0);if(deep||u.pathname+u.search===location.pathname+location.search)location.reload();else location.href=u.href}
else if(sub)location.reload()}
window.vdDlgClose=close;
function open(href){if(ov)return;loads=0;start=new URL(href,location.href).pathname;
ov=document.createElement('div');ov.className='vdlg-ov';var su=new URL(href,location.href);var big=BIG.test(start)||(start==='/neu'&&/typ=(rechnung|angebot|arbeitsschein|auftrag|einzelauftrag|bestellung)/.test(su.search));ov.innerHTML='<div class="vdlg'+(big?' big':'')+'" role="dialog" aria-modal="true"><button type="button" class="vdlg-x" aria-label="Schließen">×</button><iframe data-vd-dlg="'+(big?'breit':'schmal')+'" title="Eingabe"></iframe></div>';
fr=ov.querySelector('iframe');ov.querySelector('.vdlg-x').onclick=function(){close()};
ov.addEventListener('mousedown',function(e){if(e.target===ov)close()});
fr.addEventListener('load',function(){loads++;var w,u;try{w=fr.contentWindow;u=new URL(w.location.href)}catch(e){return}
if(!want(u)){close(u.href);return}
try{var d=w.document;var h=d.querySelector('.pagehead h1,h1');if(h)ov.querySelector('.vdlg').setAttribute('aria-label',h.textContent);
d.addEventListener('keydown',function(e){if(e.key==='Escape')close()});
d.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('a');if(!a)return;
if(a.matches('.crumb-back,[data-dlg-close]')||/^\\s*(Abbrechen|Zurück)\\s*$/.test(a.textContent||'')){e.preventDefault();close()}},true);
var fit=function(){if(!fr)return;var hh=d.documentElement.scrollHeight;fr.style.height=Math.min(hh+4,window.innerHeight-24)+'px'};fit();
if(w.ResizeObserver)new w.ResizeObserver(fit).observe(d.body)}catch(e){}});
fr.src=href;document.body.appendChild(ov);document.documentElement.classList.add('dlg-open')}
document.addEventListener('keydown',function(e){if(e.key==='Escape'&&ov)close()});
document.addEventListener('click',function(e){if(e.defaultPrevented||e.button||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
var a=e.target.closest&&e.target.closest('a[href]');if(!a||a.target||a.hasAttribute('download')||a.closest('[data-nodlg]')||a.origin!==location.origin)return;
var u=new URL(a.href);if(!want(u))return;e.preventDefault();var dd=a.closest('details[open]');if(dd)dd.open=false;open(a.href)});})();`;

/** Eingabe-Fenster (DLG_JS): Hülle auf der Seite und schlanke Seite im iframe. */
const DLG_CSS = `
.vdlg-ov{position:fixed;inset:0;z-index:1000;background:rgba(20,16,20,.42);display:flex;align-items:flex-start;justify-content:center;padding:12px 16px;overflow:auto;animation:vdlgIn .14s ease-out}
.vdlg{position:relative;width:min(680px,100%);background:#fff!important;backdrop-filter:none!important;-webkit-backdrop-filter:none!important;border-radius:14px;box-shadow:0 24px 60px rgba(0,0,0,.25);overflow:hidden}
.vdlg.big{width:min(1180px,100%)}
.vdlg iframe{display:block;width:100%;height:60vh;border:0;background:#fff}
.vdlg-x{position:absolute;top:10px;right:12px;z-index:2;width:34px;height:34px;border-radius:50%;border:0;background:#f2f2f5;color:#333;font-size:22px;line-height:1;cursor:pointer}
.vdlg-x:hover{background:#e6e6ea}
html.dlg-open{overflow:hidden}
@keyframes vdlgIn{from{opacity:0}to{opacity:1}}
@media (max-width:700px){.vdlg-ov{padding:0}.vdlg,.vdlg.big{width:100%;min-height:100%;border-radius:0}}
@media (prefers-reduced-motion:reduce){.vdlg-ov{animation:none}}
html.in-dlg,html.in-dlg body,html.in-dlg body.shell,html.in-dlg body.nui,html.in-dlg .mainc,html.in-dlg main{background:#fff!important;background-image:none!important}
html.in-dlg body::before,html.in-dlg body::after{display:none!important}
html.in-dlg main:not(:has(>.card~.card))>.card{border:0!important;box-shadow:none!important;padding:0!important;background:none!important}
html.in-dlg .appside,html.in-dlg .nside,html.in-dlg header.top,html.in-dlg .print-logo,html.in-dlg .sectabs,html.in-dlg .to-app,html.in-dlg .crumbs,html.in-dlg .scrim,html.in-dlg .burger-cb{display:none!important}
html.in-dlg .shell .mainc,html.in-dlg body .mainc{margin-left:0!important;min-height:0!important;background:none!important}
html.in-dlg main{padding:18px 56px 18px 22px!important;max-width:none!important;margin:0!important}
html.in-dlg .pagehead{margin-top:0!important}
html.in-dlg .pagehead h1{font-size:20px!important}
html.in-dlg .formfoot{bottom:0!important}
html.in-dlg body main form .cbx-btn,html.in-dlg body main form select{padding-right:30px!important}
html.in-dlg main h1{font-size:20px!important;line-height:1.25}
@media (max-width:640px){.vdlg-x{top:12px;right:14px}}
html.in-dlg .portal>.page-head .eyebrow,html.in-dlg .portal>.page-head .x{display:none!important}
.tp-lbl{display:block;font-size:12px;color:var(--mut,#6e6e73);margin:0 0 3px}
html.in-dlg .entity-layout>.info-col,html.in-dlg .entity-layout .tabs,html.in-dlg .pagehead .newmenu,html.in-dlg .side-col{display:none!important}
html.in-dlg .entity-layout{display:block!important}
html.dlg-narrow body main form[method="post" i] .grid:not([hidden]):not([style*="none"]){grid-template-columns:minmax(0,1fr)!important;max-width:none!important}
html.dlg-narrow body main form .grid>*{grid-column:1/-1!important}
html.dlg-narrow main{padding:16px 52px 16px 20px!important}
html.in-dlg body main form input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=file]):not([type=submit]):not([type=range]),html.in-dlg body main form select,html.in-dlg body main form textarea,html.in-dlg body main form .cbx-btn{min-height:32px!important;height:auto;font-size:13.5px!important;padding:5px 9px!important;border-radius:6px!important;background-color:#fff!important;border:1px solid #d9d9de!important}
html.in-dlg body main form input[type=date],html.in-dlg body main form input[type=time],html.in-dlg body main form input[type=month],html.in-dlg body main form input[type=datetime-local]{height:32px!important}
html.in-dlg body main form input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=file]):not([type=submit]):not([type=range]),html.in-dlg body main form select{height:32px!important}
html.in-dlg body main form textarea{min-height:64px!important;height:auto!important}
html.in-dlg body main form label{font-size:12.5px!important;font-weight:500!important;color:#3a3a3f!important}
html.in-dlg body main form[method="post" i] .grid:not([hidden]):not([style*="none"]){gap:12px 14px!important}
html.in-dlg body main form[method="post" i] .grid>div:not(.chk):not([hidden]):not([style*="none"]){gap:5px!important}
html.in-dlg body main form .grid>.chk{min-height:0!important}
html.in-dlg body main form h2.form-section,html.in-dlg body main form[method="post" i]>h3{font-size:14px!important;margin:14px 0 6px!important}
html.in-dlg .pagehead h1{font-size:17px!important}
html.in-dlg .formfoot .btn{min-height:32px;padding:5px 14px;font-size:13.5px}
`;

/** Menü links: gespeicherte Breite / ausgeblendet sofort beim Laden setzen (kein Springen). */
const NSIDE_HEAD_JS = `(function(){try{if(window.frameElement&&window.frameElement.hasAttribute('data-vd-dlg'))document.documentElement.classList.add('in-dlg');if(window.frameElement.getAttribute('data-vd-dlg')==='schmal')document.documentElement.classList.add('dlg-narrow');}catch(e){}try{var w=+localStorage.getItem('vd_nw');if(w>=200&&w<=420)document.documentElement.style.setProperty('--nw',w+'px');if(localStorage.getItem('vd_nhide')==='1')document.documentElement.classList.add('nside-off');}catch(e){}})();`;

/** Menü links: ausblenden/einblenden, Breite ziehen, Scrollstelle merken und aktiven Punkt sichtbar halten. */
const NSIDE_JS = `(function(){var d=document.documentElement,side=document.querySelector('.nside'),m=side&&side.querySelector('.nmenu');if(!side)return;
function set(k,v){try{if(v==null)localStorage.removeItem(k);else localStorage.setItem(k,v)}catch(e){}}
document.addEventListener('click',function(e){var t=e.target&&e.target.closest?e.target:null;if(!t)return;
if(t.closest('[data-nside-hide]')){d.classList.add('nside-off');set('vd_nhide','1')}
else if(t.closest('[data-nside-show]')){d.classList.remove('nside-off');set('vd_nhide',null)}});
var r=side.querySelector('[data-nside-resize]');if(r){r.addEventListener('pointerdown',function(e){e.preventDefault();r.setPointerCapture(e.pointerId);d.classList.add('nside-drag');
function mv(ev){var w=Math.max(200,Math.min(420,ev.clientX));d.style.setProperty('--nw',w+'px')}
function up(ev){r.removeEventListener('pointermove',mv);r.removeEventListener('pointerup',up);d.classList.remove('nside-drag');var w=Math.max(200,Math.min(420,ev.clientX));set('vd_nw',String(w))}
r.addEventListener('pointermove',mv);r.addEventListener('pointerup',up)});
r.addEventListener('dblclick',function(){d.style.removeProperty('--nw');set('vd_nw',null)})}
if(m){var k='vd_nscroll';try{var y=sessionStorage.getItem(k);if(y!=null)m.scrollTop=+y}catch(e){}
var on=m.querySelector('a.on');if(on){var a=on.getBoundingClientRect(),b=m.getBoundingClientRect();if(a.top<b.top+8||a.bottom>b.bottom-8)m.scrollTop+=a.top-b.top-b.height/3}
var t;m.addEventListener('scroll',function(){clearTimeout(t);t=setTimeout(function(){try{sessionStorage.setItem(k,String(m.scrollTop))}catch(e){}},80)},{passive:true});
m.addEventListener('click',function(){try{sessionStorage.setItem(k,String(m.scrollTop))}catch(e){}})}})();`;

export function initials(name: string): string {
  return name
    .split(/[\s,]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');
}

export const Layout: FC<{
  title: string;
  nav: string;
  env: string;
  user?: string;
  role?: Role;
  /** ohne Menü/Suche (Anmeldeseite) */
  bare?: boolean;
  /** aus der App geöffnet: App-Rahmen (Zurück, Titel, Leiste unten) statt PC-Menü */
  app?: boolean;
  /** App-Rahmen ohne Leiste unten (während einer Qualitätskontrolle) */
  noTabs?: boolean;
  /** Hauptmenü als Leiste oben statt Seitenleiste links (Cookie vd_menu) */
  menuTop?: boolean;
  /** aktuelle Adresse (für die Bereichs-Reiter) */
  path?: string;
  /** neue Oberfläche (Menü links mit Gruppen, Ahmed 13.11.) */
  uiNew?: boolean;
  /** bisheriges Menü der neuen Oberfläche statt des aufgabenorientierten (Ahmed 02.12.) */
  oldMenu?: boolean;
  /** Anzahl offener Einträge im Eingang (Zahl am Menüpunkt) */
  inbox?: number;
  /** Niederlassungen zum Wechseln (nur Büro-Rollen) und die gewählte (null = alle) */
  branches?: { id: string; name: string }[];
  branch?: string | null;
  flash?: { ok?: string | undefined; err?: string | undefined };
  children?: Child;
}> = ({
  title,
  nav: navIn,
  env,
  user,
  role,
  bare,
  app,
  noTabs,
  menuTop: menuTopIn,
  path,
  uiNew,
  oldMenu,
  inbox,
  branches,
  branch,
  flash,
  children,
}) => {
  const nav = NAV_ALIAS[navIn] ?? navIn;
  const nui = !!uiNew && !bare && !!role;
  const menuTop = !nui && menuTopIn;
  const menu = role
    ? MENU.map((m) => ({
        ...m,
        items: m.items?.filter(
          (i) =>
            canOpen(role, i.href) &&
            (!i.olOnly || role === 'objektleitung') &&
            // geplante Bereiche nur fürs Büro einblenden
            (!i.soon || role === 'admin' || role === 'buchhaltung'),
        ),
      }))
        // Auswertungen braucht die Objektleitung nicht (Ahmed 14.10.); Dienste-Liste bleibt über Planung erreichbar
        .filter((m) => !(m.key === 'auswertungen' && role === 'objektleitung'))
        .filter((m) => (m.href ? canAccess(role, m.href) : (m.items?.length ?? 0) > 0))
    : [];
  const search = !!role && canAccess(role, '/suche');
  return (
    <html lang="de">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="format-detection" content="telephone=no" />
        <title>{`${title} · Viva-Deluxe`}</title>
        <link rel="icon" type="image/png" href="/static/favicon.png" />
        <link rel="apple-touch-icon" href="/static/apple-touch-icon.png?v=2" />
        <meta name="apple-mobile-web-app-title" content="Viva-Deluxe" />
        {app && <link rel="manifest" href="/m/manifest.webmanifest" />}
        <link
          rel="preload"
          href="/static/inter-latin.woff2"
          as="font"
          type="font/woff2"
          crossorigin="anonymous"
        />
        <script dangerouslySetInnerHTML={{ __html: GLASS_HEAD_JS }} />
        <script dangerouslySetInnerHTML={{ __html: NSIDE_HEAD_JS }} />
        <style dangerouslySetInnerHTML={{ __html: CSS + GLASS_CSS + NUI_CSS + DLG_CSS }} />
      </head>
      {app ? (
        <body class="appmode shellbar">
          <header class="apphead">
            <a
              href="/qm"
              class="ah-btn"
              aria-label="Zurück"
              onclick="if(history.length>1){history.back();return false}"
            >
              <Ic n="back" />
            </a>
            <b>{title}</b>
            <a href="/qm" class="ah-btn" aria-label="Übersicht">
              <Ic n="home" />
            </a>
          </header>
          <main>
            {role && path && <SectionTabs path={path} role={role} />}
            {flash?.ok && (
              <div class="flash ok" role="status">
                <Icon name="check" />
                <span>{flash.ok}</span>
              </div>
            )}
            {flash?.err && (
              <div class="flash err" role="alert">
                <Icon name="alert" />
                <span>{flash.err}</span>
              </div>
            )}
            {children}
          </main>
          {!noTabs && <AppTabbar />}
          <script dangerouslySetInnerHTML={{ __html: CLIENT_JS }} />
          <script dangerouslySetInnerHTML={{ __html: PDF_JS + APPMODE_JS + SCOPE_JS }} />
          <script dangerouslySetInnerHTML={{ __html: SCROLL_JS }} />
        </body>
      ) : (
        <body class={bare ? 'bare' : nui ? 'shell nui' : menuTop ? 'shell menu-top' : 'shell'}>
          <input type="checkbox" id="burger" class="burger-cb" aria-hidden="true" />
          {nui && role && (
            <NuiSide role={role} path={path ?? '/'} user={user} env={env} inbox={inbox} oldMenu={oldMenu} />
          )}
          {!bare && !nui && (
            <aside class="appside" aria-label="Navigation">
              <a class="side-logo" href="/" aria-label="Viva-Deluxe – Übersicht">
                <img
                  src="/static/logo-hell.png"
                  alt="Viva-Deluxe Gebäudereinigung GmbH"
                  width="149"
                  height="34"
                />
              </a>
              <nav class="menu" aria-label="Hauptmenü">
                {menu.map((m) =>
                  m.href ? (
                    <a class={`item${nav === m.key ? ' on' : ''}`} href={m.href}>
                      <Icon name={MENU_ICON[m.key] ?? 'file'} size={18} />
                      <span>{m.label}</span>
                    </a>
                  ) : (
                    <details class={`grp item${nav === m.key ? ' on' : ''}`} open={!menuTop && nav === m.key}>
                      <summary>
                        <Icon name={MENU_ICON[m.key] ?? 'file'} size={18} />
                        <span>{m.label}</span>
                        <Icon name="chevron" size={14} />
                      </summary>
                      <div class="sub">
                        {(m.items ?? []).map((i) => (
                          <a
                            href={i.href}
                            class={i.sep ? 'gap' : ''}
                            data-also={
                              SECTION_TABS.find(
                                (g) => g[0]?.href === i.href || g.some((t) => t.href === i.href),
                              )
                                ?.flatMap((t) => [t.href, ...(t.also ?? [])])
                                .join(' ') || undefined
                            }
                          >
                            {i.label}
                            {i.soon && <span class="soon">bald</span>}
                          </a>
                        ))}
                      </div>
                    </details>
                  ),
                )}
              </nav>
              <script
                dangerouslySetInnerHTML={{
                  __html: `(function(){var p=location.pathname,best=null,len=0,top=document.body.classList.contains('menu-top');document.querySelectorAll('.appside .sub a[href]').forEach(function(a){var h=a.getAttribute('href').split('?')[0];if((p===h||p.indexOf(h+'/')===0)&&h.length>len){best=a;len=h.length}var al=(a.getAttribute('data-also')||'').split(' ');if(al.indexOf(p)>=0&&p.length>len){best=a;len=p.length}});if(best){best.classList.add('on');var d=best.closest('details');if(d){document.querySelectorAll('.appside .item.on').forEach(function(o){o.classList.remove('on')});d.classList.add('on');if(!top)d.open=true}}if(top){var g=[].slice.call(document.querySelectorAll('.appside .grp'));var mq=window.matchMedia('(min-width:1025px)');g.forEach(function(d){d.querySelector('summary').addEventListener('click',function(){if(mq.matches)g.forEach(function(o){if(o!==d)o.open=false})})});document.addEventListener('click',function(e){if(mq.matches&&!e.target.closest('.appside .grp'))g.forEach(function(o){o.open=false})});document.addEventListener('keydown',function(e){if(e.key==='Escape')g.forEach(function(o){o.open=false})})}})();`,
                }}
              />
              {env !== 'live' && (
                <div class="side-foot">
                  <span class="env">{env === 'test' ? 'Testbetrieb' : 'Lokal'}</span>
                </div>
              )}
            </aside>
          )}
          {!bare && <label for="burger" class="scrim" aria-hidden="true" />}
          <div class="mainc">
            <header class="top">
              <div class="in">
                {bare ? (
                  <a class="logo" href="/" aria-label="Viva-Deluxe – Übersicht">
                    <img
                      src="/static/logo.png"
                      alt="Viva-Deluxe Gebäudereinigung GmbH"
                      width="179"
                      height="36"
                    />
                  </a>
                ) : (
                  <>
                    <label for="burger" class="burgerbtn" aria-label="Menü">
                      <Icon name="menu" />
                    </label>
                    {nui && (
                      <span class="nhdr">
                        <button
                          type="button"
                          class="nshow"
                          data-nside-show
                          title="Menü einblenden"
                          aria-label="Menü einblenden"
                        >
                          <Icon name="chevron" size={18} />
                        </button>
                        <a class="nhdr-logo" href="/" aria-label="Viva-Deluxe – Übersicht">
                          <img
                            src="/static/logo.png"
                            alt="Viva-Deluxe Gebäudereinigung GmbH"
                            width="150"
                            height="30"
                          />
                        </a>
                      </span>
                    )}
                    {menuTop && (
                      <a class="top-logo" href="/" aria-label="Viva-Deluxe – Übersicht">
                        <img
                          src="/static/logo.png"
                          alt="Viva-Deluxe Gebäudereinigung GmbH"
                          width="179"
                          height="36"
                        />
                      </a>
                    )}
                  </>
                )}
                {search ? (
                  <form class="search" action="/suche" method="get" role="search">
                    <Icon name="search" />
                    <input
                      id="q"
                      name="q"
                      placeholder={
                        role === 'objektleitung'
                          ? 'Suchen: Objekte, Arbeitsscheine, Aufgaben, Notizen …'
                          : 'Suchen: Kunden, Objekte, Rechnungen, Mitarbeiter, Dokumente …'
                      }
                      minlength={2}
                      aria-label="Suchen"
                      data-short="Suchen …"
                    />
                    <kbd>/</kbd>
                  </form>
                ) : (
                  <span style="flex:1" />
                )}
                <div class="right">
                  {bare && env !== 'live' && <span class="env">{env === 'test' ? 'TEST' : 'LOKAL'}</span>}
                  {user && branches && branches.length > 1 && (
                    <details class="dd brsw">
                      <summary
                        class={`btn sm sec${branch ? ' br-on' : ''}`}
                        title="Niederlassung wechseln – Listen zeigen dann nur diese Niederlassung"
                      >
                        <Icon name="pin" size={15} />{' '}
                        <span class="brsw-name">
                          {branches.find((b) => b.id === branch)?.name ?? 'Alle Niederlassungen'}
                        </span>{' '}
                        <span class="hide-m">▾</span>
                      </summary>
                      <div class="drop right brsw-drop">
                        {[{ id: '', name: 'Alle Niederlassungen' }, ...branches].map((b) => (
                          <form method="post" action="/niederlassung/wechseln">
                            <input type="hidden" name="branch" value={b.id} />
                            <input type="hidden" name="zurueck" value={path ?? '/'} />
                            <button
                              class="btn ghost"
                              style="width:100%;justify-content:flex-start"
                              aria-current={(branch ?? '') === b.id ? 'true' : undefined}
                            >
                              {(branch ?? '') === b.id ? '✓ ' : ''}
                              {b.name}
                            </button>
                          </form>
                        ))}
                        <a
                          class="btn ghost"
                          style="width:100%;justify-content:flex-start"
                          href="/niederlassungen"
                        >
                          Niederlassungen & Aufbau …
                        </a>
                      </div>
                    </details>
                  )}
                  {user && (
                    <a
                      class="btn sm sec mytime"
                      href="/zeiterfassung/meine"
                      title="Eigene Arbeitszeit ansehen und ändern"
                    >
                      <Icon name="clock" size={16} /> <span class="hide-m">Meine Zeiten</span>
                    </a>
                  )}
                  {/* Zahnrad = nur Firmeneinstellungen; Konto/Abmelden im Benutzermenü (Bedientest 10.10.: war doppelt) */}
                  {user && role && canOpen(role as Role, '/einstellungen') && (
                    <a
                      class="gear"
                      href="/einstellungen"
                      title="Einstellungen für die Firma"
                      aria-label="Einstellungen"
                    >
                      <Icon name="settings" size={20} />
                    </a>
                  )}
                  {user && (
                    <details class="dd">
                      <summary class="usr" style="cursor:pointer">
                        <span class="av">{initials(user)}</span>
                        <span class="usr-n">{user}</span>
                      </summary>
                      <div class="drop right">
                        <a href="/konto">Mein Konto / Passwort</a>
                        <a href="/konto/darstellung">Darstellung (Glas, Farbe)</a>
                        {!nui && (
                          <form method="post" action="/konto/menue" style="margin:0" class="menu-pos">
                            <input type="hidden" name="pos" value={menuTop ? 'links' : 'oben'} />
                            <input type="hidden" name="zurueck" value="" data-here />
                            <button class="btn ghost" style="width:100%;justify-content:flex-start">
                              {menuTop ? 'Menü links anzeigen' : 'Menü oben anzeigen'}
                            </button>
                          </form>
                        )}
                        {nui && role !== 'objektleitung' && (
                          <form method="post" action="/konto/menuestil" style="margin:0">
                            <input type="hidden" name="stil" value={oldMenu ? 'neu' : 'bisher'} />
                            <input type="hidden" name="zurueck" value="" data-here />
                            <button class="btn ghost" style="width:100%;justify-content:flex-start">
                              {oldMenu ? 'Neues Menü (nach Aufgaben)' : 'Bisheriges Menü'}
                            </button>
                          </form>
                        )}
                        <form method="post" action="/konto/oberflaeche" style="margin:0">
                          <input type="hidden" name="ui" value={nui ? 'alt' : 'neu'} />
                          <input type="hidden" name="zurueck" value="" data-here />
                          <button class="btn ghost" style="width:100%;justify-content:flex-start">
                            {nui ? 'Bisherige Oberfläche' : 'Neue Oberfläche'}
                          </button>
                        </form>
                        {role === 'admin' && <a href="/benutzer">Benutzer & Rechte</a>}
                        <div class="sep" />
                        <form method="post" action="/abmelden" style="margin:0">
                          <button class="btn ghost" style="width:100%;justify-content:flex-start">
                            Abmelden
                          </button>
                        </form>
                      </div>
                    </details>
                  )}
                </div>
              </div>
            </header>
            <main>
              <div class="print-logo">
                <img src="/static/logo-transparent.png" alt="Viva-Deluxe" />
                <span>Viva-Deluxe Gebäudereinigung GmbH</span>
              </div>
              {role && path && <SectionTabs path={path} role={role} />}
              {flash?.ok && (
                <div class="flash ok" role="status">
                  <Icon name="check" />
                  <span>{flash.ok}</span>
                </div>
              )}
              {flash?.err && (
                <div class="flash err" role="alert">
                  <Icon name="alert" />
                  <span>{flash.err}</span>
                </div>
              )}
              {children}
            </main>
          </div>
          {/* aus der App in die PC-Ansicht gewechselt: Knopf zurück – nur in der installierten App (Store-App oder
              „Zum Home-Bildschirm“), nicht im Handy-Browser (Ahmed 15.10.) */}
          <a id="to-app" class="to-app" href="/qm" hidden>
            ← Zurück zur App
          </a>
          <script
            dangerouslySetInnerHTML={{
              __html:
                "(function(){var a=document.getElementById('to-app');if(a&&(window.Capacitor||matchMedia('(display-mode: standalone)').matches||navigator.standalone))a.hidden=false})();",
            }}
          />
          <script dangerouslySetInnerHTML={{ __html: CLIENT_JS }} />
          <script dangerouslySetInnerHTML={{ __html: SCROLL_JS }} />
          {!bare && <script dangerouslySetInnerHTML={{ __html: DLG_JS }} />}
        </body>
      )}
    </html>
  );
};

/** Bereiche der App für Objektleitung & Büro: oben umschalten, unten die Leiste des Bereichs. */
export type AppMode = 'zeit' | 'qualitaet' | 'verwaltung';

const APP_TABS: Record<'qualitaet' | 'verwaltung', (readonly [string, string, string])[]> = {
  verwaltung: [
    ['/qm', 'home', 'Übersicht'],
    ['/qm/team', 'users', 'Team'],
    ['/qm/zeiten', 'clock', 'Zeiten'],
    ['/qm/objekte', 'building', 'Objekte'],
  ],
  qualitaet: [
    ['/qm/qualitaet', 'list', 'Audits'],
    ['/qm/objekte?start=1', 'building', 'Objekte'],
    ['/qm/tickets', 'ticket', 'Tickets'],
  ],
};

export const appModeOf = (path: string): 'qualitaet' | 'verwaltung' =>
  /^\/(qm\/(qualitaet|audit|tickets)|qualitaet)/.test(path) ? 'qualitaet' : 'verwaltung';

export const AppTabbar: FC<{ path?: string }> = ({ path = '' }) => (
  <nav class="apptabs">
    {APP_TABS[appModeOf(path)].map(([href, ic, label]) => {
      const h = href.split('?')[0]!;
      const on = h === '/qm' ? path === '/qm' : path.startsWith(h) && !href.includes('?');
      return (
        <a href={href} class={on ? 'on' : ''}>
          <i>
            <Ic n={ic} />
          </i>
          {label}
        </a>
      );
    })}
  </nav>
);

/** Knopf oben mit Untermenü: Meine Zeit · Qualität · Verwaltung (statt Leiste, Ahmed 15.10.) */
export const AppSwitch: FC<{ active: AppMode; ownTime?: boolean }> = ({ active, ownTime = true }) => {
  const items = [
    // „Meine Zeit“ nur mit verknüpftem Mitarbeiter – sonst landet man auf der PIN-Anmeldung (Bedientest 10.10.)
    ...(ownTime ? ([['zeit', '/m', 'Meine Zeit']] as const) : []),
    ['qualitaet', '/qm/qualitaet', 'Qualität'],
    ['verwaltung', '/qm', 'Verwaltung'],
  ] as const;
  return (
    <details class="appswitch">
      <summary aria-label="Bereich wechseln">
        {active === 'zeit' ? 'Büro' : active === 'qualitaet' ? 'Qualität' : 'Verwaltung'}
      </summary>
      <div class="menu">
        {items.map(([k, href, label]) => (
          <a href={href} class={k === active ? 'on' : ''}>
            {label}
          </a>
        ))}
      </div>
    </details>
  );
};

/** „+ Objekt anlegen“ als Hauptknopf, weitere Arten im kleinen Menü daneben (statt Auswahlliste + „Anlegen“). */
export const NewMenu: FC<{
  create: {
    options: [string, string][];
    selected?: string;
    suffix?: string;
    context?: Record<string, string>;
  };
}> = ({ create }) => {
  const href = (v: string) => `/neu?${new URLSearchParams({ typ: v, ...(create.context ?? {}) }).toString()}`;
  const main = create.options.find(([v]) => v === create.selected);
  if (!main) {
    // keine eindeutige Hauptaktion (Kunde, Objekt …): ein Knopf „+ Neu“ mit Auswahl
    return (
      <div class="newmenu">
        <details class="dd newmore">
          <summary class="btn" title={create.suffix ? `Neu anlegen ${create.suffix}` : 'Neu anlegen'}>
            <Icon name="plus" /> Neu <Icon name="chevron" size={14} />
          </summary>
          <div class="drop right">
            {create.options.map(([v, l]) => (
              <a href={href(v)}>{l}</a>
            ))}
          </div>
        </details>
      </div>
    );
  }
  const rest = create.options.filter(([v]) => v !== main[0]);
  return (
    <div class="newmenu">
      <a class="btn" href={href(main[0])} title={create.suffix ? `${main[1]} ${create.suffix}` : undefined}>
        <Icon name="plus" /> {main[1]} anlegen
      </a>
      {rest.length > 0 && (
        <details class="dd newmore">
          <summary class="btn sec" aria-label="Weitere Aktionen" title="Weitere Aktionen">
            Weitere Aktionen <Icon name="chevron" size={14} />
          </summary>
          <div class="drop right">
            {rest.map(([v, l]) => (
              <a href={href(v)}>{l}</a>
            ))}
          </div>
        </details>
      )}
    </div>
  );
};

/** Seitentitel + „Neu anlegen: [Auswahl] Los“ wie Fortytools. */
/** Seitenzahlen unter Listen (25 je Seite usw.). */
export const Pager: FC<{ cur: number; pages: number; url: (n: number) => string }> = ({ cur, pages, url }) =>
  pages > 1 ? (
    <div class="pager">
      {cur > 1 && <a href={url(cur - 1)}>‹ Zurück</a>}
      {Array.from({ length: pages }, (_, i) => i + 1)
        .filter((n) => n === 1 || n === pages || Math.abs(n - cur) <= 2)
        .map((n, i, arr) => (
          <>
            {i > 0 && n - arr[i - 1]! > 1 && <span class="gap">…</span>}
            <a href={url(n)} class={n === cur ? 'on' : ''}>
              {n}
            </a>
          </>
        ))}
      {cur < pages && <a href={url(cur + 1)}>Vor ›</a>}
    </div>
  ) : null;

export const PageHead: FC<{
  title: string;
  no?: string | null | undefined;
  crumbs?: [string, string][];
  create?: {
    options: [string, string][];
    selected?: string;
    suffix?: string;
    context?: Record<string, string>;
  };
  children?: Child;
}> = ({ title, no, crumbs, create, children }) => (
  <>
    {crumbs && crumbs.length > 0 && (
      <div class="crumbs">
        <a class="crumb-back" href={crumbs[crumbs.length - 1]![1]}>
          ‹ Zurück zu {crumbs[crumbs.length - 1]![0]}
        </a>
        {crumbs.length > 1 && (
          <span class="crumb-trail">
            {crumbs.map(([label, href], i) => (
              <>
                {i > 0 && ' / '}
                <a href={href}>{label}</a>
              </>
            ))}
          </span>
        )}
      </div>
    )}
    <div class="pagehead">
      <h1>
        {title}
        {no && <span class="no">{no}</span>}
      </h1>
      {children}
      {create && <NewMenu create={create} />}
    </div>
  </>
);

export interface Tab {
  label: string;
  href: string;
  count?: number | undefined;
  key: string;
}

/** Reiter wie Fortytools; weitere Reiter unter „Mehr“. */
export const Tabs: FC<{ tabs: Tab[]; more?: Tab[]; active: string }> = ({ tabs, more, active }) => {
  const activeInMore = more?.find((t) => t.key === active);
  return (
    <div class="tabs">
      {tabs.map((t) => (
        <a href={t.href} class={t.key === active ? 'on' : ''}>
          {t.label}
          {t.count !== undefined && <span class="cnt">{t.count}</span>}
        </a>
      ))}
      {activeInMore && (
        <a href={activeInMore.href} class="on">
          {activeInMore.label}
          {activeInMore.count !== undefined && <span class="cnt">{activeInMore.count}</span>}
        </a>
      )}
      {more && more.length > 0 && (
        <details class="dd">
          <summary>
            Mehr <Icon name="chevron" size={14} />
          </summary>
          <div class="drop">
            {more.map((t) => (
              <a href={t.href}>
                {t.label}
                {t.count !== undefined && <span class="cnt">{t.count}</span>}
              </a>
            ))}
          </div>
        </details>
      )}
    </div>
  );
};

export const NEW_OPTIONS: [string, string][] = [
  ['rechnung', 'Rechnung'],
  ['angebot', 'Angebot'],
  ['kunde', 'Kunde'],
  ['objekt', 'Objekt'],
  ['mitarbeiter', 'Mitarbeiter'],
  ['aufgabe', 'Aufgabe'],
];

export const STATUS_LABEL: Record<string, string> = {
  draft: 'Entwurf',
  issued: 'Ausgestellt',
  sent: 'Versendet',
  pending: 'Versand läuft',
  failed: 'Versand fehlgeschlagen',
};

export const FORMAT_LABEL: Record<string, string> = {
  pdf: 'PDF',
  zugferd: 'ZUGFeRD',
  xrechnung: 'XRechnung + PDF',
};

export const SERVICE_KIND_LABEL: Record<string, string> = {
  monthly_flat: 'Pauschale (regelmäßig)',
  special: 'Sonderleistung',
  hourly: 'Regiestunden',
};

/** 1536 → "1,5 KB", 2.3e9 → "2,1 GB" */
export function fileSize(bytes: number): string {
  const u = ['B', 'KB', 'MB', 'GB'];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toLocaleString('de-DE', { maximumFractionDigits: i === 0 ? 0 : 1 })} ${u[i]}`;
}
