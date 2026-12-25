import { absenceCss } from '../domain/time/absence-colors.js';
import { AKP_CSS } from './absence-kind-picker.js';

/**
 * Flüssige Bedienung (Ahmed 10.12.: „so schön und smooth, alles öffnet sich viel flüssiger“).
 * Nur Übergänge und Feinheiten – keine Änderung an Aufbau, Rechten oder Daten. Gilt nach allen anderen Stilen.
 * Bei „Bewegung reduzieren“ (Betriebssystem) wird alles abgeschaltet.
 */
export const SMOOTH_CSS = `
/* Seitenwechsel: kurzes Überblenden statt weißem Aufblitzen (Chrome/Edge, Safari ab 18.2). Kopf und Menü bleiben stehen. */
@view-transition{navigation:auto}
::view-transition-old(root),::view-transition-new(root){animation-duration:.17s;animation-timing-function:ease-out}
header.top{view-transition-name:vd-top}
.nside{view-transition-name:vd-side}
::view-transition-group(vd-top),::view-transition-group(vd-side),::view-transition-old(vd-top),::view-transition-new(vd-top),::view-transition-old(vd-side),::view-transition-new(vd-side){animation:none}
html.in-dlg header.top,html.in-dlg .nside{view-transition-name:none}

/* Eingabe-Fenster: Hintergrund blendet ein, Fenster gleitet leicht nach oben, Inhalt erscheint erst fertig geladen. */
.vdlg-ov{animation:vdOvIn .2s ease-out both;background:rgba(24,18,22,.38)!important}
.vdlg{animation:vdPop .26s cubic-bezier(.2,.85,.25,1) both;box-shadow:0 30px 80px -12px rgba(30,10,20,.32),0 0 0 1px rgba(0,0,0,.04)!important;border-radius:16px!important}
.vdlg-ov.closing{animation:vdOvOut .17s ease-in both}
.vdlg-ov.closing .vdlg{animation:vdPopOut .17s ease-in both}
.vdlg iframe{transition:height .22s cubic-bezier(.2,.85,.25,1),opacity .2s ease}
.vdlg.loading iframe{opacity:0}
.vdlg-sk{display:none;position:absolute;inset:0;padding:22px 60px 22px 24px;pointer-events:none}
.vdlg.loading .vdlg-sk{display:block}
.vdlg-sk i{display:block;height:12px;border-radius:6px;margin:0 0 16px;background:linear-gradient(90deg,#f0eef0 0%,#f8f6f8 40%,#f0eef0 80%);background-size:200% 100%;animation:vdShim 1.1s linear infinite}
.vdlg-sk i:first-child{width:40%;height:18px;margin-bottom:26px}
.vdlg-sk i:nth-child(2){width:85%}.vdlg-sk i:nth-child(3){width:70%}.vdlg-sk i:nth-child(4){width:90%}.vdlg-sk i:nth-child(5){width:55%}
.vdlg-x{transition:background-color .15s,transform .15s}
.vdlg-x:hover{transform:rotate(90deg)}
@keyframes vdOvIn{from{opacity:0}to{opacity:1}}
@keyframes vdOvOut{from{opacity:1}to{opacity:0}}
@keyframes vdPop{from{opacity:0;transform:translateY(14px) scale(.975)}to{opacity:1;transform:none}}
@keyframes vdPopOut{from{opacity:1;transform:none}to{opacity:0;transform:translateY(8px) scale(.985)}}
@keyframes vdShim{from{background-position:200% 0}to{background-position:-200% 0}}

/* Im Fenster: Titelzeile oben fest mit Linie (wie Kopf eines Dialogs), Knopfleiste unten fest. */
html.in-dlg main{padding-top:0!important}
html.in-dlg .pagehead{position:sticky;top:0;z-index:30;background:#fff;margin:0 -56px 16px -22px!important;padding:15px 56px 13px 22px;border-bottom:1px solid #ececf0}
html.dlg-narrow .pagehead{margin:0 -52px 16px -20px!important;padding:15px 52px 13px 20px}
html.in-dlg .formfoot{background:#fff!important;border-top:1px solid #ececf0!important}

/* Aufklappen: Menüs, Auswahllisten, Aufklapper blenden weich ein. */
details[open]>:not(summary){animation:vdDrop .18s cubic-bezier(.2,.85,.25,1)}
.cbx-pop,.sdrop,.drop,.nuimenu,.um-menu,[role=menu],[role=listbox]{animation:vdDrop .16s cubic-bezier(.2,.85,.25,1)}
@keyframes vdDrop{from{opacity:0;transform:translateY(-4px)}to{opacity:1;transform:none}}
details>summary::marker{transition:transform .15s}

/* Knöpfe, Reiter, Links: sanfte Rückmeldung. */
.btn,button,a.chip,.chip,.tabs a,.seg a,.seg button,.pill{transition:background-color .15s ease,border-color .15s ease,color .15s ease,box-shadow .15s ease,transform .1s ease}
.btn:active,button:active{transform:scale(.98)}
input,select,textarea,.cbx-btn{transition:border-color .15s ease,box-shadow .15s ease,background-color .15s ease}
tbody tr{transition:background-color .12s ease}
.card{transition:box-shadow .18s ease,border-color .18s ease}

/* Meldungen oben gleiten herein. */
.flash,.notice,.alert{animation:vdDrop .24s cubic-bezier(.2,.85,.25,1)}

/* Planungstafel: Einsatzkarten wie Kärtchen – Zeit oben, Stunden rechts, Objekt fett, farbige Kante links. */
.pb-ev{border-radius:7px!important;padding:5px 7px 5px 9px!important;background:#fff!important;color:#1d1d1f!important;box-shadow:inset 3px 0 0 #b8b2b6,inset 0 0 0 1px #e4e1e3!important;transition:box-shadow .15s ease,transform .12s ease!important}
.pb-ev:hover{filter:none!important;transform:translateY(-1px);box-shadow:inset 3px 0 0 #b8b2b6,inset 0 0 0 1px #d4d0d3,0 4px 10px -4px rgba(30,10,20,.18)!important}
.pb-ev .pb-tp{display:flex;justify-content:space-between;gap:6px;font-size:11px;color:#55555a;font-variant-numeric:tabular-nums}
.pb-ev .pb-tp .h{color:#8a8a90;flex:none}
.pb-ev .t{font-weight:600!important;font-size:12.5px;margin-top:1px}
.pb-ev .m.a{color:#8a8a90;opacity:1!important}
.pb-ev.done{background:#fbf5f7!important;color:#1d1d1f!important;box-shadow:inset 3px 0 0 #5A0E27,inset 0 0 0 1px #ecd9e0!important}
.pb-ev.done:hover{box-shadow:inset 3px 0 0 #5A0E27,inset 0 0 0 1px #e2c6d0,0 4px 10px -4px rgba(30,10,20,.18)!important}
.pb-ev.open{background:#f4f4f6!important;color:#55555a!important;box-shadow:inset 3px 0 0 #c9c9cf,inset 0 0 0 1px #e4e4e8!important}
.pb-ev.changed{outline:0!important;background:#fff!important;box-shadow:inset 3px 0 0 #c9879d,inset 0 0 0 1px #e9cfd8!important;background-image:repeating-linear-gradient(135deg,transparent 0 6px,rgba(90,14,39,.04) 6px 12px)!important}
.pb-ev.absent{background:#fdf1f1!important;color:#8f2a2a!important;box-shadow:inset 3px 0 0 #d64545,inset 0 0 0 1px #f2d2d2!important}
.pb-ev.free{background:#f4f4f6!important;color:#6e6e73!important;box-shadow:inset 3px 0 0 #dcdce1,inset 0 0 0 1px #ececf0!important}
.pb-legend .pb-ev:hover{transform:none}
/* Kalkulation: eine Zeile je Objekt (Audit 25.12.) */
.cost-sub{display:flex;gap:4px 8px;align-items:center;flex-wrap:nowrap;margin-top:1px;max-width:230px}
.cost-sub .cs-k{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.cost-sub a{white-space:nowrap;flex:none}
html.glas .cost-sub .cost-flag{display:inline-block;margin:0;white-space:nowrap;flex:none;font-size:11px;padding:0 7px}
.cost-tbl.no-c6 tr>:nth-child(6):not([colspan]),.cost-tbl.no-c8 tr>:nth-child(8):not([colspan]){display:none}
.cost-tbl td:first-child{min-width:170px;max-width:246px}
html.glas main .cost-tbl th{white-space:normal;hyphens:auto;vertical-align:bottom;line-height:1.25}
html.glas main .cost-tbl td{font-size:12px}
html.glas main .cost-tbl td,html.glas main .cost-tbl th{padding-left:8px!important;padding-right:8px!important}
html.glas main .cost-tbl td.r .hh{display:inline}
html.glas main .cost-tbl td.r .hh-l{display:none}
.cost-tbl .hh-ist::before{content:"/ ";font-weight:400;color:var(--mut)}
@media(max-width:760px){html.glas body.nui main .badge:not(table *){white-space:normal!important}main .btn{max-width:100%;white-space:normal}}
.ib-top .ib-list{padding:0!important}
html.glas .ib-bar .chip.on .n{color:#fff!important}
.pb-g{border-top:1px solid var(--line)}
.pb-g>summary{display:flex;gap:12px;align-items:center;padding:10px 14px;cursor:pointer;position:sticky;left:0;background:#fff}
.pb-g>summary span{color:var(--mut);font-size:12.5px}
.pb-g>summary .pb-need{color:#b42323;font-weight:600}
.pb-load{padding:14px;color:var(--mut)}
.site-line{display:none}
@media(max-width:1000px){.site-line{display:flex!important;flex-wrap:wrap;gap:4px 14px;font-size:14px;margin:0 0 10px;color:var(--mut)}.site-lay>.info-col>:first-child{order:2!important}}
/* Reiter am Handy: eine wischbare Zeile statt drei bis vier Zeilen (Audit 25.12.) */
@media(max-width:760px){html.glas body.nui main .tabs:has(>a){display:flex!important;flex-wrap:nowrap!important;overflow-x:auto!important;scrollbar-width:none;-webkit-overflow-scrolling:touch}html.glas body.nui main .tabs:has(>details){flex-wrap:wrap!important;overflow:visible!important}html.glas body.nui main .tabs>*{flex:none;white-space:nowrap}main .tabs::-webkit-scrollbar{display:none}}
@media(max-width:760px){html.glas body.nui main .tbl.stack-m table.list{margin:0!important}}
.gaps{margin:0 0 16px}
.gaps h3{display:flex;gap:8px;align-items:center;margin:0 0 4px}
.gaps>details{border-top:1px solid var(--line)}
.gaps>details>summary{display:flex;gap:14px;align-items:center;padding:9px 2px;cursor:pointer}
.gaps>details>summary .r{margin-left:auto;font-variant-numeric:tabular-nums}
.gaps-act{display:flex;gap:14px;align-items:flex-start;flex-wrap:wrap;padding:10px 0 12px}
.gaps-no[open]{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.gaps-no>summary{cursor:pointer;padding:6px 0;color:var(--mut)}
.gaps-no input{min-width:260px}
.gaps-wr{display:flex;gap:10px;align-items:center;justify-content:space-between;padding:4px 0}
/* Abwesenheitsarten: überall dieselbe Farbe */
${absenceCss(
  (k) => `html.glas body main .badge.kind.ab-${k}`,
  (c) => `background:${c.tint}!important;color:${c.ink}!important;border-radius:999px;padding:1px 9px`,
)}
${absenceCss(
  (k) => `.absdot.${k}`,
  (c) => `display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px;background:${c.solid}`,
)}
/* Kopfzeile: Titel links, Knöpfe immer rechts (Audit 25.12.) */
.pagehead>h1{margin-right:auto!important}
.pagehead>h1~*{margin-left:0!important}
.portal .eyebrow{text-transform:none;letter-spacing:0;font-size:13px;margin-bottom:4px}
.portal .eyebrow a:first-child{display:inline-flex;padding:5px 12px;border:1px solid var(--line);border-radius:6px;background:#fff;color:var(--ink);font-weight:600;text-decoration:none}
.portal .eyebrow a:first-child::before{content:"‹ Zurück zu\\00a0"}
.portal .page-head{align-items:flex-start!important}
.ts-hint{display:inline-block;margin-left:6px;vertical-align:top}
.ts-hint>summary{cursor:pointer;color:var(--warn);font-weight:600}
.icon-lnk{display:inline-flex;padding:4px;border-radius:6px;color:var(--mut)}
.icon-lnk:hover{color:var(--g-acc);background:var(--tint-2)}

${AKP_CSS}
/* Einsatz erstellen: Feld „Dauer“ so hoch wie die Zeitfelder daneben. */
body.nui .tp-grid .tp-dur{height:30px;font-size:13px}
/* Kleine Auswahllisten als Knöpfe (client.ts chipSel) – gleiche Optik wie die Abwesenheitsarten. */
select.chipsel-native{position:absolute!important;opacity:0!important;pointer-events:none!important;width:1px!important;height:1px!important;min-height:0!important;padding:0!important;border:0!important;margin:0!important}
.chipsel{display:flex;flex-wrap:wrap;gap:6px;min-width:0}
.chipsel .chip-b{display:inline-flex;align-items:center;min-height:32px;padding:5px 13px;border:1px solid #dcdce1;border-radius:9px;background:#fff;color:#1d1d1f;font:inherit;font-size:13px;font-weight:500;cursor:pointer;box-shadow:none;transition:border-color .15s,box-shadow .15s,background-color .15s}
.chipsel .chip-b:hover:not(:disabled){border-color:#b9b9c0;background:#fff}
.chipsel .chip-b.on{border-color:#5A0E27;background:#fbf4f6;color:#5a1229;box-shadow:0 0 0 3px rgba(90,14,39,.12)}
.chipsel .chip-b:disabled{opacity:.5;cursor:default}
.chipsel .chip-b:focus-visible{outline:2px solid #5A0E27;outline-offset:2px}
.chipsel .chip-b:active{transform:scale(.97)}
@media (prefers-reduced-motion:reduce){
  @view-transition{navigation:none}
  *,*::before,*::after{animation-duration:.001s!important;animation-iteration-count:1!important;transition-duration:.001s!important}
  .vdlg-sk i{animation:none}
}
@media print{@view-transition{navigation:none}}
`;
