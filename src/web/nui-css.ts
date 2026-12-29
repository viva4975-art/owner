// Neue Oberfläche (Ahmed 13.11.2026, Vorbild Blink Manager). Gilt nur mit <body class="nui">, also nur wenn im Konto
// „Neue Oberfläche“ gewählt ist (Standard). Ohne die Klasse bleibt alles wie bisher – Rücksprung jederzeit möglich.
// Steht ganz am Ende des Stylesheets und überschreibt die älteren Schichten gezielt.
export const NUI_CSS = `
body.nui{--n-b:#5a0e27;--n-bh:#F7EDF1;--n-t:#1D1D1F;--n-t2:#6E6E73;--n-l:#E5E5EA;--n-bg:#F6F6F8}
body.nui,html.glas body.nui{background:var(--n-bg)!important;background-image:none!important}
body.nui .mainc{background:none!important}
html body.nui .appside.nside,html.glas body.shell.nui .appside.nside{position:fixed;inset:0 auto 0 0;width:248px;background:#fff!important;background-image:none!important;border-right:1px solid var(--n-l);color:var(--n-t);display:flex;flex-direction:column;z-index:40;overflow:hidden;padding:14px 12px 10px;box-shadow:none!important;border-radius:0!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important}
body.nui .nlogo{display:block;padding:2px 8px 12px}
body.nui .nlogo img{height:34px;width:auto;display:block}
body.nui .nrole{display:flex;align-items:center;justify-content:space-between;gap:8px;border:1px solid var(--n-l);border-radius:10px;padding:8px 10px;margin-bottom:10px;color:var(--n-t);text-decoration:none;font-size:13px;line-height:1.25}
body.nui .nrole small{display:block;color:var(--n-t2);font-size:11.5px}
body.nui .nrole:hover{border-color:#d0d0d6;text-decoration:none}
body.nui .nmenu{flex:1;overflow-y:auto;display:flex;flex-direction:column;gap:1px;margin:0 -4px;padding:0 4px}
body.nui .nmenu a{display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:8px;color:var(--n-t);text-decoration:none;font-size:14px;font-weight:500;line-height:1.25}
body.nui .nmenu a .ic{color:var(--n-t2);flex:none}
body.nui .nmenu a:hover{background:#f2f2f5;text-decoration:none}
body.nui .nmenu a.on{background:var(--n-bh);color:var(--n-b);font-weight:600}
body.nui .nmenu a.on .ic{color:var(--n-b)}
body.nui .nbadge{margin-left:auto;background:var(--n-b);color:#fff;border-radius:10px;font-size:11px;padding:1px 7px;font-weight:600}
body.nui .ngrp{margin-top:2px}
body.nui .ngrp>summary{list-style:none;display:flex;align-items:center;justify-content:space-between;cursor:pointer;font-size:11px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--n-t2);padding:12px 10px 5px;border-radius:6px}
body.nui .ngrp>summary::-webkit-details-marker{display:none}
body.nui .ngrp>summary .ic{transform:rotate(-90deg);transition:transform .15s;opacity:.7}
body.nui .ngrp[open]>summary .ic{transform:none}
body.nui .ngrp>summary:hover{color:var(--n-t)}
body.nui .ngrp>a{padding:7px 10px 7px 12px;font-size:13.5px;font-weight:450}
body.nui .side-foot{padding:8px 6px 0}
body.nui .side-foot .env{color:var(--n-t2)}
body.nui .mainc{margin-left:248px}
body.nui .top{background:#fff!important;border-bottom:1px solid var(--n-l)!important;box-shadow:none!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important}
body.nui .top::before{display:none!important}
/* Übersicht als Cockpit: schmaler Bordeaux-Balken, Kennzahlen als weiße Karten darunter */
html body.nui .dhero{background:none!important;box-shadow:none!important;padding:0!important;border-radius:0!important;overflow:visible;color:var(--n-t);margin:0 0 16px}
html body.nui .hx-top{background:linear-gradient(110deg,#4A0B20,var(--n-b) 55%,#7A1A3A);border-radius:16px;padding:18px 22px;align-items:center;color:#fff}
html body.nui .hx-tiles{margin-top:16px;gap:16px}
html body.nui .hx-k{background:#fff!important;border:1px solid var(--n-l)!important;color:var(--n-t)!important;border-radius:16px;padding:16px 18px;box-shadow:0 1px 2px rgba(0,0,0,.03)}
html body.nui a.hx-k:hover{border-color:#cfcfd6!important;box-shadow:0 6px 18px -8px rgba(0,0,0,.18)}
html body.nui .hx-l{color:var(--n-t);font-size:13.5px}
html body.nui .hx-v{font-size:28px;color:var(--n-t)}
html body.nui .hx-s{color:var(--n-t2)}
html body.nui .hx-s.ok{color:#1F9D55}html body.nui .hx-s.bad{color:#D23B3B}html body.nui .hx-s.warn{color:#9A6400}
html body.nui .hx-bar{background:#EEEEF1}html body.nui .hx-bar i{background:var(--n-b)}
html body.nui .hx-spark polyline{stroke:var(--n-b)}html body.nui .hx-spark polygon{fill:rgba(90,14,39,.08)}
@media print{html body.nui .hx-top{background:#fff!important;color:#000}}
/* Cockpit-Zeile (Eingang, Personal, Objekte) */
body.nui .ck-row{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:16px;margin:0 0 16px}
body.nui .ck{background:#fff;border:1px solid var(--n-l);border-radius:16px;padding:16px 18px}
body.nui .ck h3{display:flex;align-items:center;gap:8px;margin:0 0 10px;font-size:15px;font-weight:600}
body.nui .ck h3 a.go{margin-left:auto;color:var(--n-t2)}
body.nui .ck-rings{display:grid;grid-template-columns:1fr 1fr;gap:12px 10px}
body.nui .ck-r{display:flex;align-items:center;gap:10px;color:var(--n-t);text-decoration:none;font-size:13.5px;line-height:1.25}
body.nui .ck-r small{display:block;color:var(--n-t2);font-size:12px}
body.nui .ck-r:hover{text-decoration:none}
body.nui .ring{--p:0;--c:var(--n-b);width:52px;height:52px;border-radius:50%;flex:none;background:conic-gradient(var(--c) calc(var(--p)*1%),#EEEEF1 0);display:grid;place-items:center}
body.nui .ring>span{width:41px;height:41px;border-radius:50%;background:#fff;display:grid;place-items:center;font-weight:650;font-size:15px}
body.nui .ck-tiles{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
body.nui .ck-t{border:1px solid var(--n-l);border-radius:12px;padding:12px 8px;text-align:center;color:var(--n-t);text-decoration:none}
body.nui .ck-t b{display:block;font-size:24px;font-weight:650}
body.nui .ck-t small{color:var(--n-t2);font-size:12px}
body.nui .ck-t:hover{border-color:#cfcfd6;text-decoration:none}
body.nui .ck-list a{display:flex;align-items:center;gap:10px;padding:8px 0;border-top:1px solid var(--n-l);color:var(--n-t);text-decoration:none;font-size:13.5px}
body.nui .ck-list a:first-child{border-top:0}
body.nui .ck-list a:hover{text-decoration:none;color:var(--n-b)}
body.nui .ck-dot{width:30px;height:30px;border-radius:50%;display:grid;place-items:center;flex:none}
body.nui .ck-list .n{margin-left:auto;font-weight:650}
/* Eingang (auch in der bisherigen Oberfläche erreichbar) */
.ib-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 0 14px}
.ib-bar .chip{display:inline-flex;align-items:center;gap:6px;padding:6px 12px;border-radius:999px;background:#EFEFF2;color:#3a3a3f;text-decoration:none;font-size:13.5px;font-weight:500}
.ib-bar .chip .n{font-weight:650;opacity:.8}
.ib-bar .chip.on,html .ib-bar a.chip.on{background:#5a0e27!important;color:#fff!important;border-color:#5a0e27!important}
.ib-list{padding:4px 18px!important}
.ib-groups{display:flex;flex-direction:column;gap:10px}
.ib-grp{padding:0!important;overflow:hidden;overflow:clip!important}
.ib-grp>summary{display:flex;align-items:center;gap:10px;padding:12px 18px!important;cursor:pointer;list-style:none;font-size:15px}
.ib-grp>summary::-webkit-details-marker{display:none}
.ib-grp>summary .ib-dot{width:28px;height:28px}
.ib-grp>summary .ib-n{background:#F7EDF1;color:#5a0e27;border-radius:999px;padding:1px 9px;font-size:12.5px;font-weight:650}
.ib-grp[open]>summary{border-bottom:1px solid #E5E5EA}
.ib-row{display:flex;align-items:center;gap:14px;padding:12px 0;border-top:1px solid #E5E5EA}
.ib-row:first-child{border-top:0}
@media (max-width:760px){.ib-pick~.ib-main{flex-basis:calc(100% - 90px)!important}}
.ib-dot{width:36px;height:36px;border-radius:50%;display:grid;place-items:center;flex:none}
.ib-main{flex:1;min-width:0}
.ib-meta{font-size:12px;color:#6E6E73}
.ib-title{display:block;font-weight:600;color:#1D1D1F;text-decoration:none;font-size:14.5px;margin:1px 0 2px}
.ib-title:hover{color:#5a0e27;text-decoration:none}
.ib-sub{display:flex;flex-wrap:wrap;gap:6px;align-items:center;font-size:12.5px;color:#6E6E73}
.ib-tag{background:#F1F1F4;border-radius:6px;padding:1px 7px;font-size:11.5px;color:#55555a}
.ib-tag.err{background:#FBE5E5;color:#B42323}.ib-tag.warn{background:#FDF2DC;color:#8a5a00}
.ib-who{font-size:12px;color:#55555a;background:#F1F1F4;border-radius:999px;padding:3px 9px;white-space:nowrap;max-width:150px;overflow:hidden;text-overflow:ellipsis}
.ib-st{font-size:11.5px;font-weight:600;border-radius:999px;padding:2px 9px;white-space:nowrap}
.ib-st.new{background:#E6EEFB;color:#2F6FDB}.ib-st.work{background:#FDF2DC;color:#9A6400}
.ib-act{display:flex;gap:6px;align-items:center;flex:none}
.ib-act form{margin:0}
.ib-pick{width:18px;flex:none;display:grid;place-items:center}.ib-pick input{margin:0}
.ib-bulk{display:flex;flex-wrap:wrap;align-items:center;gap:12px;margin:0;padding:10px 18px;border-bottom:1px solid #E5E5EA;min-height:50px;background:#fff;position:sticky;top:57px;z-index:2}.ib-bulk .chk{margin:0}
@media (max-width:760px){.ib-row{flex-wrap:wrap}.ib-main{flex-basis:calc(100% - 50px)}.ib-act{width:100%;justify-content:flex-end}.ib-who{display:none}}
/* „⋮“-Menü in Zeilen */
body.nui details.kb{position:relative;display:inline-block}
body.nui details.kb>summary{list-style:none;cursor:pointer;width:32px;height:32px;border-radius:8px;display:grid;place-items:center;font-size:20px;line-height:1;color:var(--n-t2);border:1px solid transparent}
body.nui details.kb>summary::-webkit-details-marker{display:none}
body.nui details.kb>summary:hover,body.nui details.kb[open]>summary{background:#f2f2f5;border-color:var(--n-l)}
body.nui details.kb .kb-pop{position:absolute;right:0;top:36px;z-index:30;min-width:200px;background:#fff;border:1px solid var(--n-l);border-radius:12px;box-shadow:0 14px 34px rgba(0,0,0,.14);padding:6px;display:flex;flex-direction:column;gap:2px}
body.nui details.kb .kb-pop form{margin:0}
body.nui details.kb .kb-pop .btn{width:100%;justify-content:flex-start;border:0;background:none;color:var(--n-t);box-shadow:none;font-weight:500}
body.nui details.kb .kb-pop .btn:hover{background:#f2f2f5}
body.nui details.kb .kb-pop .btn.danger{color:#D23B3B}
/* Mitarbeiter: Status-Schild, Aktionen, Checkliste (auch bisherige Oberfläche) */
.stage-pill{display:inline-flex;align-items:center;border-radius:999px;padding:3px 10px;font-size:12px;font-weight:600;vertical-align:middle;margin-left:10px}
.stage-pill.st-ok{background:#E3F4EA;color:#1F7A45}.stage-pill.st-warn{background:#FDF2DC;color:#8a5a00}
.stage-pill.st-info{background:#E6EEFB;color:#2F6FDB}.stage-pill.st-err{background:#FBE5E5;color:#B42323}
.stage-pill.st-grey{background:#EFEFF2;color:#55555a}
.emp-head-r{display:flex;gap:8px;align-items:center;margin-left:auto}
.emp-actions .drop{min-width:250px}
.emp-actions .drop a{display:flex!important;align-items:center;gap:9px;justify-content:flex-start!important;text-align:left!important}
.eh-chips .stage-pill,.emp-tags .stage-pill{margin-left:0}
.emp-actions .drop a.danger{color:#B42323}
.emp-actions .stage-form{padding:6px 10px;margin:0}
.emp-actions .stage-form label{font-size:12px;color:#6E6E73;margin:0 0 3px}
.emp-actions .stage-form select{width:100%}
.cl-card .cl-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px}
.cl-card h2{display:flex;align-items:center;gap:8px;font-size:17px}
.cl-bar{height:7px;border-radius:9px;background:#EEEEF1;overflow:hidden;margin-bottom:6px}
.cl-bar i{display:block;height:100%;background:#5a0e27;border-radius:9px}
.cl-list{list-style:none;margin:0;padding:0}
.cl-list li{display:flex;align-items:center;gap:10px;padding:8px 0;border-top:1px solid #EEEEF1;font-size:14px}
.cl-list li:first-child{border-top:0}
.cl-list li.ok .cl-l{color:#8a8a90;text-decoration:line-through}
.cl-f{margin:0;display:inline}
.cl-box{width:20px;height:20px;border-radius:6px;border:1.5px solid #C8C8CE;background:#fff;display:inline-grid;place-items:center;flex:none;padding:0;cursor:pointer;color:#fff}
span.cl-box{cursor:default}
.cl-list li.ok .cl-box{background:#1F9D55;border-color:#1F9D55}
.cl-l{flex:1;min-width:0}
.cl-i{font-size:12px;color:#8a8a90;white-space:nowrap}
.cl-new{display:flex;gap:8px;margin-top:10px}
.cl-new input{flex:1}
/* Stand je Leistung */
.svc-steps{display:flex;flex-wrap:wrap;gap:6px;margin:5px 0 2px}
.svc-step{display:inline-flex;align-items:center;gap:4px;font-size:11.5px;font-weight:500;border-radius:7px;padding:2px 8px}
.svc-step.ok{background:#E3F4EA;color:#1F7A45}.svc-step.now{background:#FDF2DC;color:#8a5a00}
.svc-step.open{background:#F1F1F4;color:#55555a}.svc-step.err{background:#FBE5E5;color:#B42323}
/* Leistungsarten / Preis-Orientierung */
.price-hint{margin-top:6px;background:#F7EDF1;color:#430A1D;border-radius:8px;padding:6px 10px}
.lt-text{margin-top:4px}.lt-text summary{cursor:pointer;color:#6E6E73}.lt-text textarea{margin-top:4px;width:100%}
/* Planung: Soll/Ist je Person, Warnungen */
.pb-soll{display:block;font-size:12px;color:#55555a;margin-top:2px}
.pb-soll.lo b{color:#B42323}.pb-soll.hi b{color:#8a5a00}.pb-soll.ok b{color:#1F7A45}
.pb-sbar{display:block;height:4px;border-radius:4px;background:#EEEEF1;margin-top:3px;overflow:hidden}
.pb-sbar i{display:block;height:100%;background:#1F9D55}
.pb-sbar.lo i{background:#D23B3B}.pb-sbar.hi i{background:#E8A317}
.pb-warn{display:block;margin-top:4px;font-size:11px;line-height:1.25;background:#FBE5E5;color:#B42323;border-radius:6px;padding:2px 6px}
/* Qualifikationen */
.ql-chips{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px}
.ql-chip{display:inline-flex;align-items:center;gap:4px;background:#F1F1F4;border-radius:8px;padding:3px 4px 3px 9px;font-size:13px}
.ql-chip small{color:#6E6E73}.ql-chip.warn{background:#FDF2DC}.ql-chip.err{background:#FBE5E5;color:#B42323}
.ql-x{border:0;background:none;color:#8a8a90;cursor:pointer;font-size:15px;line-height:1;padding:0 4px}
html body form.ql-new{display:flex!important;gap:8px;flex-wrap:wrap;align-items:center}html body form.ql-new>*{margin:0!important}html body form.ql-new input{width:auto!important}html body form.ql-new input[name=name]{flex:1 1 220px!important;min-width:180px}html body form.ql-new input[type=date]{flex:0 0 170px}
/* Formular-Baukasten */
.fb-list{padding:4px 18px!important}
.fb-item{display:flex;align-items:center;gap:14px;padding:12px 0;border-top:1px solid #E5E5EA}
.fb-item:first-child{border-top:0}.fb-item.off{opacity:.55}
.fb-page{margin-top:14px}
.fb-ph{display:flex;gap:8px;align-items:center;margin-bottom:8px}
.fb-ph input{flex:1;font-weight:600}
.fb-pn{font-size:12px;color:#6E6E73;white-space:nowrap}
.fb-row{display:flex;gap:8px;align-items:flex-start;padding:8px 0;border-top:1px solid #EEEEF1}
.fb-row select{width:190px;flex:none}
.fb-main{flex:1;display:flex;flex-direction:column;gap:6px;min-width:0}
.fb-drag{color:#C8C8CE;padding-top:9px}
.fb-req{white-space:nowrap;padding-top:8px}
.ff{margin:0 0 14px}.ff-l{font-weight:500;margin-bottom:6px}
.ff-opts{display:flex;flex-wrap:wrap;gap:6px 16px}
.ff-info{background:#F7EDF1;color:#430A1D;border-radius:10px;padding:10px 12px}
.ff-sig{width:100%;max-width:520px;height:170px;display:block;border:1.5px dashed #C8C8CE;border-radius:10px;background:#fff;touch-action:none;margin-bottom:4px}
@media (max-width:760px){.fb-row{flex-wrap:wrap}.fb-row select{width:100%}.fb-item{flex-wrap:wrap}.fb-item .ib-act{width:100%;justify-content:flex-end}}
@media (max-width:1024px){
  body.nui .mainc{margin-left:0}
  body.nui .appside.nside{transform:translateX(-100%);transition:transform .2s ease}
  body.nui .burger-cb:checked~.appside.nside{transform:none;box-shadow:0 20px 50px rgba(0,0,0,.25)!important}
}
@media print{body.nui .appside.nside{display:none!important}body.nui .mainc{margin-left:0}}

/* Detailseiten: Kopf als Profilkarte (Mitarbeiter), Inhalt der Reiter ohne weißen Rahmen – Karten liegen auf dem Grund */
html body.nui .ent-head{display:block!important;background:#fff;border:1px solid var(--n-l);border-radius:16px;padding:20px 22px 0;margin:0 0 16px;box-shadow:0 1px 2px rgba(0,0,0,.03)}
body.nui .ent-top{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:16px;align-items:center;padding-bottom:16px}
@media (max-width:760px){body.nui .ent-top{grid-template-columns:auto minmax(0,1fr)}body.nui .ent-acts{grid-column:1/-1;margin-left:0}}
body.nui .ent-av{width:58px;height:58px;border-radius:50%;background:var(--n-bh);color:var(--n-b);display:grid;place-items:center;font-weight:650;font-size:20px;flex:none}
body.nui .ent-name{min-width:0}
html body.nui .ent-name h1{margin:0;font-size:24px;line-height:1.2;font-weight:650;color:var(--n-t)}
body.nui .ent-name h1 .no{color:var(--n-t2);font-weight:500;font-size:15px;margin-left:10px}
body.nui .ent-sub{color:var(--n-t2);font-size:13.5px;margin-top:3px}
body.nui .ent-chips{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:8px}
body.nui .ent-chips .eh-tag{background:#F2F2F5;color:var(--n-t);border-radius:999px;padding:2px 10px;font-size:12.5px}
body.nui .ent-acts{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-left:auto}
body.nui .ent-acts>.stage-pill{display:none}
/* Mitarbeiter-Kopf (Ahmed 13.12.): Kontakt als runde Symbole, Rest unter „Weitere ▾“ */
body.nui .ent-acts .ent-ic{width:34px;height:34px;border-radius:999px;border:1px solid var(--n-line,#E5E5EA);background:#fff;display:inline-flex;align-items:center;justify-content:center;color:var(--n-t2,#55555a)}
body.nui .ent-acts .ent-ic:hover{color:#5A0E27;border-color:#5A0E27}
body.nui .ent-acts .newmenu{display:inline-flex}
.emp-actions .drop .drop-btn{display:flex;width:100%;align-items:center;background:none;border:0;padding:7px 10px;border-radius:6px;font:inherit;color:inherit;cursor:pointer;text-align:left}
.emp-actions .drop .drop-btn:hover{background:var(--head,#f4f4f5)}
body.nui .ent-acts .emp-head-r{margin:0}
html body.nui .ent-head .tabs{border-bottom:0!important;background:none!important;border-top:1px solid var(--n-l)!important;margin:0 -22px!important;padding:0 10px!important;width:auto!important;max-width:none!important}
body.nui .ent-chips .stage-pill{margin:0}
html body.nui .entity-layout .tabs a,html body.nui .entity-layout .tabs summary{padding-left:10px;padding-right:10px}
body.nui .emp-hero .eh-top{display:none}
body.nui .emp-hero{padding-top:0}
html body.nui main .tabbody,html.glas body.nui main .tabbody{background:transparent!important;border:0!important;box-shadow:none!important;border-radius:0!important;padding:0!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important}
html body.nui main .tabbody>.tbl,html body.nui main .tabbody>div>.tbl{background:#fff!important;border:1px solid var(--n-l)!important;border-radius:14px!important;overflow:auto}
html body.nui main .tabbody>.card,html body.nui main .tabbody .cols>.card,html body.nui main .tabbody .cols>div>.card{box-shadow:0 1px 2px rgba(0,0,0,.03)!important}
body.nui .tabs a,body.nui .tabs summary{font-size:14px}

/* Objekt-Übersicht schlicht: Gruppen als Karten in zwei Spalten (Ahmed 13.11.: „Objektübersicht alles einfach“) */
body.nui .ent-av-ic{color:var(--n-b)}
body.nui .ent-sub a{color:inherit;text-decoration:underline;text-decoration-color:#d0d0d6;text-underline-offset:2px}
body.nui .ent-chips .eh-tag a{color:inherit}
html body.nui .site-ov{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;align-items:start}
html body.nui .site-ov>*{margin:0!important;min-width:0}
html body.nui .site-ov>:first-child{grid-column:1/-1}
html body.nui .site-ov>section,html body.nui .site-ov>div:not(.tbl){background:#fff;border:1px solid var(--n-l);border-radius:16px;padding:16px 18px!important;box-shadow:0 1px 2px rgba(0,0,0,.03)}
html body.nui .site-ov .panel-title,html body.nui .site-ov .ov-tasks>h2{font-size:15px;margin:0 0 8px!important}
html body.nui .site-ov .ov-tasks .tbl{border:0!important;margin:0 -18px -16px!important;border-radius:0 0 16px 16px!important}
html body.nui .site-ov .calm-cols{grid-template-columns:1fr 1fr}
@media (max-width:900px){html body.nui .site-ov{grid-template-columns:minmax(0,1fr)}}

/* Eingabefelder im neuen Design (Ahmed 13.11.): Beschriftung über dem Feld, zwei Spalten, ruhige graue Felder */
html body.nui main form[method="post" i] .grid:not([hidden]):not([style*="none"]){display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:14px 18px!important;max-width:1100px}
html body.nui main form[method="post" i] .grid>div:not(.chk):not([hidden]):not([style*="none"]){display:flex!important;flex-direction:column;gap:6px;align-items:stretch;grid-column:auto!important}
html body.nui main form[method="post" i] .grid>div:not(.chk):not([hidden]):not([style*="none"])>:not(label){grid-column:auto}
html body.nui main form[method="post" i] .grid>div:has(textarea),html body.nui main form[method="post" i] .grid>div:has(fieldset),html body.nui main form[method="post" i] .grid>div:has(.chips),html body.nui main form[method="post" i] .grid>div:has(table),html body.nui main form[method="post" i] .grid>.full,html body.nui main form[method="post" i] .grid>.formfoot{grid-column:1/-1!important}
html body.nui main form[method="post" i] .grid>.chk:not([hidden]){padding-left:0!important;align-self:end;min-height:42px;display:flex;align-items:center;gap:8px}
html body.nui main form[method="post" i] label{font-size:13px;font-weight:600;color:var(--n-t2);margin:0;letter-spacing:.005em}
html body.nui main form[method="post" i] .chk label,html body.nui main form[method="post" i] label:has(input[type=checkbox]),html body.nui main form[method="post" i] label:has(input[type=radio]){font-size:14.5px;font-weight:500;color:var(--n-t)}
html body.nui main form input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=file]):not([type=submit]):not([type=range]),html body.nui main form select,html body.nui main form textarea{min-height:42px;border-radius:10px!important;border:1px solid #e3e3e8!important;background-color:#f7f7f9!important;font-size:15px;padding:9px 12px;box-shadow:none!important;transition:background .15s,border-color .15s,box-shadow .15s;width:100%}
html body.nui main form textarea{min-height:92px;line-height:1.45}
html body.nui main form input:hover:not(:focus):not([type=checkbox]):not([type=radio]),html body.nui main form select:hover:not(:focus),html body.nui main form textarea:hover:not(:focus){border-color:#d2d2d8!important}
html body.nui main form input:focus:not([type=checkbox]):not([type=radio]),html body.nui main form select:focus,html body.nui main form textarea:focus{background-color:#fff!important;border-color:var(--n-b)!important;box-shadow:0 0 0 3px color-mix(in srgb,var(--n-b) 16%,transparent)!important;outline:0}
html body.nui main form input[type=checkbox],html body.nui main form input[type=radio]{accent-color:var(--n-b);width:18px;height:18px}
html body.nui main form h2.form-section,html body.nui main form[method="post" i]>h3{font-size:16px;font-weight:650;color:var(--n-t);margin:26px 0 12px;padding:0;border:0}
html body.nui main form h2.form-section:first-of-type,html body.nui main form[method="post" i]>h3:first-of-type{margin-top:2px}
html body.nui main form .help,html body.nui main form .hint{font-size:13px;color:var(--n-t2)}
html body.nui main form[method="post" i]>.actions:not(:has(~ :not(input,script,template))):not([hidden]),html body.nui main form[method="post" i]>.formfoot:not([hidden]){position:sticky;bottom:0;z-index:5;background:#fff!important;border-top:1px solid var(--n-l)!important;margin:22px -22px -22px!important;padding:14px 22px!important;border-radius:0 0 16px 16px;gap:8px;flex-wrap:wrap;justify-content:flex-start}
@media (max-width:760px){html body.nui main form[method="post" i] .grid:not([hidden]):not([style*="none"]){grid-template-columns:minmax(0,1fr)!important}html body.nui main form[method="post" i]>.actions:not(:has(~ :not(input,script,template))),html body.nui main form[method="post" i]>.formfoot{margin:18px -16px -16px!important;padding:12px 16px!important}}

/* Schritt für Schritt (Neu anlegen) */
html body.nui main form .wz-off,html body.nui main form[method] .grid>div.wz-off.wz-off,html body.nui main form[method]>.wz-off,html body.nui main form[method] .wz-off{display:none!important}
body.nui .wz-bar{margin:0 0 18px}
body.nui .wz-top{display:flex;align-items:baseline;justify-content:space-between;gap:12px;flex-wrap:wrap}
body.nui .wz-top b{font-size:18px;color:var(--n-t)}
body.nui .wz-top .wz-n{font-size:13px;color:var(--n-t2);font-weight:600;letter-spacing:.02em;text-transform:uppercase}
body.nui .wz-all{background:none;border:0;color:var(--n-b);font-size:13.5px;cursor:pointer;padding:0;text-decoration:underline;text-underline-offset:2px}
body.nui .wz-prog{height:6px;background:#efeff2;border-radius:6px;overflow:hidden;margin:10px 0 12px}
body.nui .wz-prog span{display:block;height:100%;background:var(--n-b);border-radius:6px;transition:width .25s}
body.nui .wz-dots{display:flex;gap:6px;flex-wrap:wrap;list-style:none;margin:0;padding:0}
body.nui .wz-dots button{border:1px solid var(--n-l);background:#fff;color:var(--n-t2);border-radius:999px;padding:4px 11px 4px 6px;font-size:13px;cursor:pointer;display:inline-flex;align-items:center;gap:6px}
body.nui .wz-dots button i{font-style:normal;width:20px;height:20px;border-radius:50%;background:#efeff2;display:grid;place-items:center;font-size:11.5px;font-weight:650}
body.nui .wz-dots button.on{border-color:var(--n-b);color:var(--n-b);background:var(--n-bh)}
body.nui .wz-dots button.on i,body.nui .wz-dots button.done i{background:var(--n-b);color:#fff}
body.nui .wz-nav{display:flex;gap:8px;margin-left:auto}
body.nui .wz-switch{margin:0 0 14px;font-size:13.5px}
@media (max-width:760px){body.nui .wz-dots button span{display:none}body.nui .wz-dots button{padding:4px}body.nui .wz-nav:not(.wz-last){margin-left:0;width:100%}body.nui .wz-nav .btn{flex:1}}

/* Kopfkarte am Handy kompakt (Ahmed 13.11.: „Objekte beim Namen komisch“) */
@media (max-width:760px){
html body.nui .ent-head{padding:14px 16px 0}
body.nui .ent-top{grid-template-columns:auto minmax(0,1fr)!important;gap:10px 12px;align-items:start;padding-bottom:12px}
body.nui .ent-av{width:42px;height:42px;font-size:15px}
body.nui .ent-av svg{width:20px;height:20px}
html body.nui .ent-name h1{font-size:19px;line-height:1.25}
body.nui .ent-name h1 .no{display:block;margin:2px 0 0;font-size:13px}
body.nui .ent-sub{font-size:13px;margin-top:4px}
body.nui .ent-chips{gap:5px;margin-top:8px}
body.nui .ent-chips .eh-tag,body.nui .ent-chips .tag,body.nui .ent-chips .pill{font-size:12px;padding:2px 8px}
body.nui .ent-acts{grid-column:1/-1;margin:0!important;display:flex;flex-wrap:nowrap;gap:6px;justify-content:flex-start}
body.nui .ent-acts>*{flex:0 1 auto}
body.nui .ent-acts .btn,body.nui .ent-acts summary{min-height:36px;padding:6px 12px;font-size:14px;white-space:nowrap}
body.nui .ent-acts>details:last-child,body.nui .ent-acts>.newmenu{margin-left:auto}
html body.nui .ent-head .tabs{margin:0 -16px!important;padding:10px 12px!important;display:flex!important;flex-wrap:wrap!important;gap:6px!important}
html body.nui .ent-head .tabs>a,html body.nui .ent-head .tabs>details>summary{border:1px solid var(--n-l)!important;border-radius:999px!important;padding:5px 11px!important;font-size:13.5px!important;margin:0!important;background:#fff}
html body.nui .ent-head .tabs>a.on{background:var(--n-bh)!important;border-color:var(--n-b)!important;color:var(--n-b)!important;box-shadow:none!important}
html body.nui .ent-head .tabs>a::after{display:none!important}
}

html body.nui main form[method]>.wz-hh,html body.nui main form[method] h2.wz-hh{display:none!important}
html body.nui main form[method="post" i]>label:not([hidden]){display:block;margin:16px 0 6px}
html body.nui main form[method="post" i]>input:not([type=hidden]),html body.nui main form[method="post" i]>textarea,html body.nui main form[method="post" i]>select{max-width:1100px}

/* Objektkopf: Kunde als eigene kleine Karte statt Textzeile (Ahmed 13.11.) */
body.nui .ent-sub .ic{width:14px;height:14px;vertical-align:-2px;color:var(--n-t2);margin-right:2px}
body.nui .ent-cust{display:inline-flex;align-items:center;gap:10px;margin:10px 0 2px;padding:7px 12px;border:1px solid var(--n-l);border-radius:12px;background:#fafafb;color:var(--n-t)!important;text-decoration:none!important;max-width:100%}
body.nui a.ent-cust:hover{border-color:var(--n-b);background:var(--n-bh)}
body.nui .ent-cust small{font-size:11px;font-weight:650;letter-spacing:.06em;text-transform:uppercase;color:var(--n-t2)}
body.nui .ent-cust span{font-size:14px;font-weight:600;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
body.nui .ent-cust em{font-style:normal;font-weight:500;color:var(--n-t2);margin-left:4px}
body.nui .ent-cust .ic{width:14px;height:14px;color:var(--n-t2);flex:none}body.nui .ent-cust .ic:last-child{transform:rotate(-90deg)}
@media (max-width:760px){body.nui .ent-cust{display:flex;margin-top:8px}body.nui .ent-cust span{white-space:normal}}

/* Auswahlfelder überall mit demselben Pfeil; Knöpfe im Formularfuß: Speichern zuerst, Abbrechen/Zurück rechts */
html body.nui main form select:not([multiple]){-webkit-appearance:none;appearance:none;padding-right:36px!important;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%236E6E73' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E")!important;background-repeat:no-repeat!important;background-position:right 12px center!important;background-size:16px!important}
html body.nui main form[method="post" i]>.actions:not(:has(~ :not(input,script,template)))>*,html body.nui main form[method="post" i]>.formfoot>*{order:1}
html body.nui main form[method="post" i]>.actions:not(:has(~ :not(input,script,template)))>button.btn:not(.sec):not(.ghost):not(.danger),html body.nui main form[method="post" i]>.formfoot>button.btn:not(.sec):not(.ghost):not(.danger){order:0}
html body.nui main form[method="post" i]>.actions:not(:has(~ :not(input,script,template)))>a.btn,html body.nui main form[method="post" i]>.formfoot>a.btn{order:3}
html body.nui main form[method="post" i]>.actions:not(:has(~ :not(input,script,template)))>a.btn:first-of-type,html body.nui main form[method="post" i]>.formfoot>a.btn:first-of-type{margin-left:auto}
html body.nui main form[method="post" i]>.actions:not(:has(~ :not(input,script,template)))>.wz-nav,html body.nui main form[method="post" i]>.formfoot>.wz-nav{order:2}

html body.nui main form .cbx-btn{min-height:42px;border-radius:10px!important;border:1px solid #e3e3e8!important;background-color:#f7f7f9!important;font-size:15px}
html body.nui main form .cbx-btn:hover{border-color:#d2d2d8!important}
html body.nui main form .cbx-btn:focus,html body.nui main form .cbx.open .cbx-btn{background-color:#fff!important;border-color:var(--n-b)!important;box-shadow:0 0 0 3px color-mix(in srgb,var(--n-b) 16%,transparent)!important}
html body.nui main form .cbx-pop .cbx-q{min-height:38px;background-color:#fff!important}

/* Handy: Kopfzeile deckend (Inhalt schien durch), Datumsfelder nicht breiter/höher als die Spalte (iOS) */
html.glas body.nui .top,html.glas.scrolled body.nui .top,html.glas.scrolled body.nui .shell .top{background:#fff!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important}
html.glas body.nui .top::before{background:#fff!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important}
html body.nui main form input[type=date],html body.nui main form input[type=datetime-local],html body.nui main form input[type=time],html body.nui main form input[type=month]{-webkit-appearance:none;appearance:none;display:block;box-sizing:border-box;width:100%!important;max-width:100%!important;min-width:0!important;height:42px;line-height:normal;text-align:left}
html body.nui main form input::-webkit-date-and-time-value{text-align:left;margin:0}
html body.nui main form input::-webkit-datetime-edit{padding:0}
html body.nui main form .grid>div{min-width:0}
@media (max-width:760px){html:not(.in-dlg) body.nui main form input:not([type=checkbox]):not([type=radio]),html:not(.in-dlg) body.nui main form select,html:not(.in-dlg) body.nui main form textarea{font-size:16px}}

/* Menü links in Bordeaux wie die Anmeldung (Ahmed 15.11.), ausblendbar, Breite ziehbar */
html{--nw:248px}
html body.nui .appside.nside,html.glas body.shell.nui .appside.nside{width:var(--nw);background:radial-gradient(140% 55% at 0% 0%,#5A0E27 0%,transparent 70%),linear-gradient(180deg,#5c0e27 0%,#3d0a1c 55%,#25060f 100%)!important;border-right:0;color:#fff}
body.nui .mainc{margin-left:var(--nw)}
body.nui .nhead{display:flex;align-items:center;gap:6px}
body.nui .nhead .nlogo{flex:1;min-width:0}
body.nui .nlogo img{height:32px;max-width:100%;object-fit:contain;object-position:left}
body.nui .nhide{flex:none;width:30px;height:30px;border-radius:8px;border:0;background:rgba(255,255,255,.08);color:rgba(255,255,255,.8);display:grid;place-items:center;cursor:pointer;margin-bottom:10px}
body.nui .nhide .ic{transform:rotate(90deg)}
body.nui .nhide:hover{background:rgba(255,255,255,.16);color:#fff}
body.nui .nrole{border-color:rgba(255,255,255,.14);color:#fff;background:rgba(255,255,255,.05)}
body.nui .nrole small{color:rgba(255,255,255,.62)}
body.nui .nrole:hover{border-color:rgba(255,255,255,.3)}
body.nui .nmenu a{color:rgba(255,255,255,.88)}
body.nui .nmenu a .ic{color:rgba(255,255,255,.62)}
body.nui .nmenu a:hover{background:rgba(255,255,255,.08);color:#fff}
body.nui .nmenu a.on{background:rgba(255,255,255,.16);color:#fff}
body.nui .nmenu a.on .ic{color:#fff}
body.nui .nbadge{background:#fff;color:#5A0E27}
body.nui .ngrp>summary{color:rgba(255,255,255,.55)}
body.nui .ngrp>summary:hover{color:#fff}
body.nui .side-foot .env{color:rgba(255,255,255,.5)}
body.nui .nmenu{scrollbar-color:rgba(255,255,255,.25) transparent}
body.nui .nresize{position:absolute;top:0;right:0;width:6px;height:100%;cursor:col-resize;z-index:2}
body.nui .nresize:hover,html.nside-drag body.nui .nresize{background:rgba(255,255,255,.18)}
html.nside-drag,html.nside-drag *{cursor:col-resize!important;user-select:none}
body.nui .nshow{display:none}
html.nside-off body.nui .appside.nside{display:none!important}
html.nside-off body.nui .mainc{margin-left:0}
body.nui .nhdr{display:none;align-items:center;gap:10px;flex:none;margin-right:6px}
html.nside-off body.nui .nhdr{display:inline-flex}
html.nside-off body.nui .nshow{display:grid;place-items:center;width:34px;height:34px;border:1px solid #E5E5EA;border-radius:9px;background:#fff;color:#5a0e27;cursor:pointer;padding:0}
html.nside-off body.nui .nshow:hover{background:#F7EDF1}
body.nui .nshow .ic{transform:rotate(-90deg)}
body.nui .nhdr-logo img{display:block;height:30px;width:auto}
@media (max-width:1024px){body.nui .nresize,body.nui .nhide{display:none}html.nside-off body.nui .nhdr{display:none}html.nside-off body.nui .appside.nside{display:flex!important}body.nui .mainc{margin-left:0}}
@media print{body.nui .nshow{display:none!important}}

/* Kunde → Übersicht: Kästen mit Innenabstand (Überschrift saß auf dem Rahmen) */
html body.nui .info-col>section.panel{padding:16px 18px!important}
html body.nui .info-col>section.panel>.panel-title{margin-top:0}

/* „+ Neu“-Menü: Einträge linksbündig, lange Texte umbrechen */
html body.nui .newmenu .drop a,html body.nui .newmenu .drop button{text-align:left!important;justify-content:flex-start!important;white-space:normal}
html body.nui .newmenu .drop{min-width:240px;max-width:300px}

/* Listen (Kunden, Objekte, Mitarbeiter) nutzen .ent-head für Name + Nummer – dort kein Kartenrahmen */
html body.nui .list .ent-head,html body.nui .row .ent-head{display:flex!important;align-items:baseline;gap:8px;flex-wrap:wrap;background:none!important;border:0!important;border-radius:0!important;padding:0!important;margin:0!important;box-shadow:none!important}
html body.nui .list .ent-name:hover{text-decoration:underline}

/* Häkchen mit langem Text (z. B. Leistung): je Häkchen ein Kasten, Kästchen gleich groß und oben bündig */
html body.nui main form[method="post" i]>.chk:not([hidden]),html body.nui main form[method="post" i]>div>.chk:not([hidden]){display:flex!important;align-items:flex-start;gap:10px;padding:10px 12px!important;margin:8px 0 0!important;border:1px solid var(--n-l);border-radius:10px;background:#fafafb}
html body.nui main form .chk>input[type=checkbox]{flex:none;width:18px!important;height:18px!important;margin:1px 0 0!important;position:static!important}
html body.nui main form .chk>label{margin:0!important;padding:0!important;font-weight:450;color:var(--n-t);font-size:14px;line-height:1.45}
.cl-fold{padding:12px 18px!important}
.cl-fold>summary{cursor:pointer;font-weight:600;display:flex;align-items:center;gap:10px}
.cl-fold>.cl-card{box-shadow:none!important;border:0!important;padding:10px 0 0!important;margin:0!important}
.cl-fold>.cl-card .cl-head{display:none}
html body.nui .hx-k{min-width:0;overflow:hidden}
html body.nui .hx-row{min-width:0}
html body.nui .hx-row>:first-child{min-width:0}
html body.nui .hx-spark{flex:0 1 96px!important;min-width:40px;max-width:40%;height:auto}

/* Formulare kompakter (Ahmed 02.12.: „übersichtlicher, bisschen kleiner“) – überschreibt die Werte oben */
html body.nui main form[method="post" i] .grid:not([hidden]):not([style*="none"]){gap:10px 16px!important;max-width:1100px}
html body.nui main form[method="post" i] .grid>div:not(.chk):not([hidden]):not([style*="none"]){gap:4px}
html body.nui main form[method="post" i] label{font-size:12.5px}
html body.nui main form input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=file]):not([type=submit]):not([type=range]),html body.nui main form select,html body.nui main form textarea,html body.nui main form .cbx-btn{min-height:36px;font-size:14px;padding:6px 10px;border-radius:8px!important}
html body.nui main form input[type=date],html body.nui main form input[type=datetime-local],html body.nui main form input[type=time],html body.nui main form input[type=month]{height:36px}
html body.nui main form textarea{min-height:76px}
html body.nui main form[method="post" i] .grid>.chk:not([hidden]){min-height:36px}
html body.nui main form h2.form-section,html body.nui main form[method="post" i]>h3{font-size:15px;margin:18px 0 8px}
@media (max-width:760px){html:not(.in-dlg) body.nui main form input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=file]):not([type=submit]):not([type=range]),html:not(.in-dlg) body.nui main form select,html:not(.in-dlg) body.nui main form textarea{font-size:16px;min-height:40px}}
body.nui .ngrp.nflat>summary{cursor:default;pointer-events:none}
/* Alles etwas kleiner (Ahmed 02.12., Vorbild Screenshots): Schrift, Überschriften, Tabellen, Knöpfe, Felder, Menü – nur PC */
@media (min-width:761px){
html.glas{--fs-h1:22px;--fs-h2:16px;--fs-h3:14.5px;--fs-kpi:20px;--fs-label:12px}
html body.nui{font-size:14px}
html body.nui main{font-size:14px}
html body.nui .pagehead h1,html body.nui main h1{font-size:22px!important}
html body.nui main h2{font-size:16px!important}
html body.nui main h3{font-size:14.5px!important}
html body.nui main table td,html body.nui main table th{font-size:13px!important;padding-top:7px!important;padding-bottom:7px!important}
html body.nui main .btn{min-height:32px!important;padding:5px 12px!important;font-size:13.5px!important;border-radius:7px!important}
html body.nui main .btn.sm{min-height:28px!important;padding:3px 10px!important;font-size:12.5px!important}
html body.nui main .tabs a{font-size:13.5px!important}
html body.nui .nmenu a{font-size:13.5px;padding:6px 10px}
html body.nui main form input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=file]):not([type=submit]):not([type=range]),html body.nui main form select,html body.nui main form textarea,html body.nui main form .cbx-btn{min-height:32px!important;font-size:13.5px!important;padding:5px 9px!important;border-radius:6px!important;background-color:#fff!important;border:1px solid #d9d9de!important}
html body.nui main form input[type=date],html body.nui main form input[type=time],html body.nui main form input[type=month],html body.nui main form input[type=datetime-local]{height:32px!important}
html body.nui main form input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=file]):not([type=submit]):not([type=range]),html body.nui main form select{height:32px!important}
html body.nui main form textarea{min-height:64px!important;height:auto!important}
html body.nui main form[method="post" i] label{font-size:12.5px!important;font-weight:500!important;color:#3a3a3f!important}
html body.nui main form[method="post" i] .grid:not([hidden]):not([style*="none"]){gap:12px 14px!important}
html body.nui main form[method="post" i] .grid>div:not(.chk):not([hidden]):not([style*="none"]){gap:5px!important}
html body.nui main form[method="post" i] .grid>.chk:not([hidden]){min-height:32px!important}
html body.nui main form h2.form-section,html body.nui main form[method="post" i]>h3{font-size:14px!important;margin:14px 0 6px!important}
}

/* Häkchen-Kästen überall gleich (Ahmed 02.12.: „ohne Skonto“ klebte am Rand) */
html body.nui main form[method="post" i] div.chk:not([hidden]):not([style*="none"]){display:flex!important;align-items:flex-start!important;gap:10px!important;padding:10px 12px!important;border:1px solid var(--n-l);border-radius:10px;background:#fafafb;min-height:0!important;box-sizing:border-box}
html body.nui main form[method="post" i] .grid>div.chk:not([hidden]){align-self:end;margin:0!important}
html body.nui main form[method="post" i] div.chk>input[type=checkbox],html body.nui main form[method="post" i] div.chk>input[type=radio]{flex:none;width:18px!important;height:18px!important;margin:1px 0 0!important;position:static!important}
html body.nui main form[method="post" i] div.chk>label{margin:0!important;padding:0!important;line-height:1.45}

/* Prüfdurchgang Personal (Ahmed 02.12.) */
.emp-head-r{flex-wrap:wrap}
html body .emp-head-r a.btn.danger-t{color:#b42318!important}
@media (max-width:760px){html body.nui .ent-name h1{font-size:21px}
html body.nui .ent-acts,html body.nui .emp-head-r{flex-wrap:wrap;max-width:100%}
html body.nui main table.ts,html body.nui main table.ts-sum{display:block;overflow-x:auto;max-width:100%;-webkit-overflow-scrolling:touch}}
.chip.chip-ph{background:transparent!important;color:var(--n-t2,#6e6e73)!important;border:1px dashed #c9c9cf!important;font-weight:500}
/* Tabellen direkt in Karten nicht an der Kante */
html body.nui main .card>table,html body.nui main .card>.tbl,html body.nui main .card>form>table{width:100%}
html body.nui main .card>table:not(.tbl table) :is(th,td):first-child{padding-left:4px}
html body.nui main .card>table:not(.tbl table) :is(th,td):last-child{padding-right:4px}

/* Kleine Unterformulare (Seitenkarte, aufklappbar, Karte in Karte): Fuß nicht schwebend, ohne Rand-Überhang */
html body.nui main :is(.info-col,.side-col,aside,details,.drop,.cols) form[method="post" i]>:is(.formfoot,.actions):not([hidden]){position:static!important;margin:12px 0 0!important;padding:0!important;border:0!important;background:transparent!important;border-radius:0}

/* Arbeitsschein-Regiestunden: passt ohne Querscrollen (Prüfdurchgang 02.12.) */
html body.nui #wr-regie{table-layout:fixed;width:100%}
html body.nui #wr-regie :is(th,td):not(:first-child){padding-left:3px!important}html body.nui #wr-regie :is(th,td):not(:last-child){padding-right:3px!important}
html body.nui #wr-regie td{width:auto!important;min-width:0!important}
html body.nui #wr-regie input{min-width:0!important;width:100%!important;padding-left:6px!important;padding-right:4px!important;font-size:13px!important}
html body.nui #wr-regie input[type=time]::-webkit-calendar-picker-indicator{display:none}
html body.nui #wr-regie :is(th,td):first-child{width:142px!important}
html body.nui #wr-regie thead th:nth-last-child(1){width:90px!important}
html body.nui #wr-regie thead th:nth-last-child(2){width:58px!important}
html body.nui #wr-regie thead th:nth-last-child(3){width:52px!important}
html body.nui #wr-regie thead th:nth-last-child(4),html body.nui #wr-regie thead th:nth-last-child(5){width:70px!important}
html body.nui #wr-regie td:last-child .btn{padding:0 7px!important;min-width:0}
html.in-dlg main .card{max-width:none!important}

html body.nui main td.r{white-space:nowrap}
html body.nui main a[href^="tel:"]{white-space:nowrap}
html body.nui main form:not([method="post" i]) input:is([type=date],[type=month],[type=time]){max-width:220px}
/* Leistungszeile: Kopieren/Inaktiv als kleine Symbol-Knöpfe statt voller Spalten */
html body.nui .svc-line>.svc-copy{border-left:0!important;width:52px;flex:0 0 52px;align-self:center;height:auto;padding:6px 0;border-radius:8px}
html body.nui .svc-line>.svc-copy button{background:none;border:0;display:flex;flex-direction:column;align-items:center;gap:3px;color:inherit;cursor:pointer;font:inherit}
html body.nui .svc-line>.svc-copy:hover{background:#f4f4f6}
html body.nui .info-col>section.sc>.sc-foot{margin:14px -18px -16px!important;padding:12px 18px 14px!important}
html body.nui main form .cbx-btn,html body.nui main form select{padding-right:30px!important}
/* Datumsfelder außerhalb von Formular-Rastern nicht über die ganze Breite */
html body.nui main form input:is([type=date],[type=month],[type=time]):not(.grid *):not(table *):not(.tp *){max-width:220px!important}

/* Weitere Angaben (eingeklappte Formularteile, Ahmed 02.12.) */
details.more-fields{margin:14px 0 4px;border:1px solid var(--line,#e5e5ea);border-radius:10px;padding:10px 14px;background:#fafafb}
details.more-fields>summary{cursor:pointer;list-style:none;display:flex;gap:8px;align-items:baseline;flex-wrap:wrap}
details.more-fields>summary::-webkit-details-marker{display:none}
details.more-fields>summary::before{content:'▸';color:var(--mut,#6e6e73);transition:transform .15s}
details.more-fields[open]>summary::before{transform:rotate(90deg)}
details.more-fields[open]{background:#fff}
section.next-steps{border-top:2px solid var(--bordeaux,#5a0e27)}
details.emp-all>summary{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;cursor:pointer;list-style:none}
details.emp-all>summary::-webkit-details-marker{display:none}
details.emp-all>summary::before{content:'▸';color:var(--mut,#6e6e73);transition:transform .15s}
details.emp-all[open]>summary::before{transform:rotate(90deg)}
.emp-all-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:6px 24px;margin-top:12px}
.emp-all-grid h4{margin:6px 0 6px;font-size:13px;color:var(--mut,#6e6e73);text-transform:uppercase;letter-spacing:.04em}
.emp-main>details.emp-periods{margin:0 0 12px}
/* volle Breite trotz grid-column:auto der Feldregel (gleiche Spezifität + später) */
html body.nui main form[method="post" i] .grid>div:not(.chk):not([hidden]):not([style*="none"]):is(.full,:has(table),:has(textarea),[style*="grid-column:1/-1"],[style*="grid-column: 1/-1"]){grid-column:1/-1!important}
/* Mehrere Leistungen hinzufügen (Ahmed 02.12.) */
.ms-top{display:grid;grid-template-columns:170px 170px minmax(0,1fr);gap:12px;margin-bottom:14px}
.ms-top label{display:block;font-size:12.5px;font-weight:500;margin-bottom:4px}
.ms-row{border:1px solid var(--line,#e5e5ea);border-radius:12px;padding:12px 14px;margin:0 0 10px;background:#fff;display:flex;flex-direction:column;gap:10px}
.ms-head{display:flex;align-items:center;gap:10px}.ms-type{flex:1;min-width:0}.ms-type select{width:100%}
.ms-no{width:26px;height:26px;border-radius:50%;background:var(--tint-2,#f8eff2);color:var(--bordeaux,#5a0e27);font-weight:600;font-size:13px;display:grid;place-items:center;flex:none}
.ms-del{border:0;background:none;font-size:22px;line-height:1;color:var(--mut,#6e6e73);cursor:pointer;padding:0 4px}.ms-del:hover{color:#b42318}
.ms-block{display:flex;flex-direction:column;gap:6px}.ms-block[hidden]{display:none!important}
.ms-lbl{font-size:12.5px;font-weight:500;color:var(--ink,#1d1d1f)}
/* Knopfgruppe (zusammenhängend, eine Auswahl aktiv) – Vorbild Ahmed 02.12. */
.bgroup{display:inline-flex;flex-wrap:wrap;align-self:flex-start;border:1px solid #d9d9de;border-radius:7px;overflow:hidden;background:#fff}
.bgroup>button{display:inline-flex;align-items:center;gap:6px;border:0;border-left:1px solid #d9d9de;background:#fff;color:#3a3a3f;font:inherit;font-size:13px;font-weight:500;padding:6px 13px;cursor:pointer;line-height:1.3;white-space:nowrap}
.bgroup>button:first-child{border-left:0}
.bgroup>button:hover{background:#f6f4f5}
.bgroup>button.on{background:var(--bordeaux,#5a0e27);color:#fff}
.bgroup>button:focus-visible{outline:2px solid var(--bordeaux,#5a0e27);outline-offset:-2px}
.bgroup>button span{display:inline-flex}
.ms-hint{margin:-4px 0 0}
.ms-fields{display:grid;grid-template-columns:150px 90px 130px 110px minmax(0,1fr);gap:10px;align-items:end}
.ms-fields label{display:flex;flex-direction:column;gap:4px;font-size:12.5px;font-weight:500;margin:0}
.ms-fields input,.ms-fields select{width:100%}
.ms-sum b{font-weight:600;font-size:14px;padding:7px 0;font-variant-numeric:tabular-nums}
.ms-row textarea{min-height:34px;resize:vertical}
.ms-row .bad{border-color:#b42318!important}
.ms-form .formfoot{display:flex;align-items:center;gap:12px}
@media (max-width:700px){.ms-top{grid-template-columns:1fr 1fr}.ms-top p{grid-column:1/-1}.bgroup>button{padding:6px 10px}.ms-fields{grid-template-columns:1fr 1fr}.ms-sum{grid-column:1/-1}.ms-form .formfoot{flex-wrap:wrap;max-width:100%;box-sizing:border-box}#ms-total{order:3;width:100%}}
/* .row mit gap/Ausrichtung war als Zeile gedacht, hatte aber keine Regel → Knopf klebte am Text (Ahmed 02.12.) */
.row[style*="gap"]:not(.list>*),.row[style*="align-items"]:not(.list>*),.row[style*="justify-content"]:not(.list>*){display:flex;flex-wrap:wrap;gap:10px}
.row[style*="gap"]:not(.list>*)>*{margin:0}
.btn+span.small,.btn+span.mut,.btn+small{margin-left:8px}

/* ===== Minimalismus (Ahmed 02.12.): weniger Rahmen, weniger Farbe, Hilfe hinter „?“ ===== */
/* Hilfetexte */
html body.nui main .hlp-txt{display:none!important}
html body.nui main .hlp-open>.hlp-txt{display:block!important;margin-top:4px;padding:6px 9px;background:#f4f4f6;border-radius:6px;color:#55555b!important}
html body.nui main button.hlp{display:inline-grid;place-items:center;width:16px;height:16px;margin-left:6px;padding:0;border:1px solid #c9c9ce;border-radius:50%;background:#fff;color:#8a8a90;font:600 10.5px/1 inherit;cursor:pointer;vertical-align:1px}
html body.nui main button.hlp:hover,html body.nui main .hlp-open button.hlp{border-color:var(--bordeaux,#5a0e27);color:var(--bordeaux,#5a0e27)}
/* Karten: flach, keine Schatten, kein Karte-in-Karte */
html body.nui main :is(.card,section.card,.sc,.panel,.stat-card,.kpi,.skpi){box-shadow:none!important}
html body.nui main :is(.card,section.card,.sc,.panel,.stat-card,.kpi,.skpi):hover{box-shadow:none!important;transform:none!important}
html body.nui main :is(.card,.sc,.panel) :is(.card,.panel):not(details):not(.bs-kpi){border:0!important;background:transparent!important;padding-left:0!important;padding-right:0!important;border-radius:0!important}
html body.nui main :is(.card,.sc,.panel) :is(.card,.panel):not(details)+:is(.card,.panel){border-top:1px solid #ececf0!important}
html body.nui main .card.accent{border-top-width:1px!important}
/* Leer-Hinweise: nur grauer Text, kein Kasten */
html body.nui main :is(.empty,.empty-line,.dash-empty){background:none!important;border:0!important;padding:6px 0!important;color:#8a8a90!important;font-size:13.5px!important}
html body.nui main div:is(.empty,.empty-line)::before,html body.nui main p:is(.empty,.empty-line)::before{display:none!important}
html body.nui main div:is(.empty,.empty-line),html body.nui main p:is(.empty,.empty-line){padding-left:0!important}
/* Status-Schilder: kleiner Punkt + Text statt farbiger Fläche (Tags/Marken bleiben) */
html body.nui main .badge:not(.tag):not(.kind):not(.gp-team):not(.brand):not(.gold):not(.cnt){background:transparent!important;border:0!important;box-shadow:none!important;padding:0 2px!important;font-weight:500!important;display:inline-flex!important;align-items:center;gap:5px;white-space:nowrap}
html body.nui main .badge:not(.tag):not(.kind):not(.gp-team):not(.brand):not(.gold):not(.cnt)::before{content:'';width:6px;height:6px;border-radius:50%;background:currentColor;flex:none;opacity:.85}
html body.nui main .badge:not(.tag):not(.kind):not(.gp-team):not(.brand):not(.gold):not(.cnt):is(.draft,.muted){color:#8a8a90!important}
/* Tags ruhig grau */
html body.nui main .badge.tag,html body.nui main .tag:not(.ok):not(.warn):not(.err):not(.info):not(.draft){background:#f2f2f4!important;color:#44444a!important;border:0!important}
html body.nui main .tag:is(.ok,.warn,.err,.info,.draft){background:transparent!important;border:0!important;padding:0 2px!important;font-weight:500;display:inline-flex;align-items:center;gap:5px;white-space:nowrap}
html body.nui main .tag:is(.ok,.warn,.err,.info,.draft)::before{content:'';width:6px;height:6px;border-radius:50%;background:currentColor;flex:none}
html body.nui main .tag.info{color:#1f4f8a}html body.nui main .tag.draft{color:#8a8a90}
/* Hervorgehobene Beträge ohne Fläche */
html body.nui main .tot>b{background:none!important;padding:0!important;color:var(--ink,#1d1d1f)!important}
/* Seitenköpfe/Absätze: Einleitungstexte unter Titeln dezenter */
html body.nui main .page-head p.small,html body.nui main .page-head>p.mut{max-width:760px;color:#8a8a90}
/* PDF-Verweis neben einer Nummer: eigener kleiner Knopf, nicht angeklebt */
a.pdf{display:inline-block;margin-left:8px;padding:0 6px;border:1px solid #d9d9de;border-radius:5px;font-size:11px;font-weight:600;line-height:18px;color:#55555b;text-decoration:none;vertical-align:1px}
td:has(>a.pdf){white-space:nowrap}
a.pdf:hover{border-color:var(--bordeaux,#5a0e27);color:var(--bordeaux,#5a0e27)}
/* Seitenkopf: höchstens Hauptaktion + eine weitere sichtbar, Rest unter „⋯“ */
html body.nui .pagehead details.kb.ph-more{display:inline-block}

/* Noch ein Stück kleiner (Ahmed 03.12.) – nur PC */
@media (min-width:761px){
html.glas{--fs-h1:20px;--fs-h2:15px;--fs-h3:13.5px;--fs-kpi:18px;--fs-label:11.5px}
html body.nui,html body.nui main{font-size:13px}
html body.nui .pagehead h1,html body.nui main h1{font-size:20px!important}
html body.nui main h2{font-size:15px!important}
html body.nui main h3{font-size:13.5px!important}
html body.nui main table td,html body.nui main table th{font-size:12.5px!important;padding-top:6px!important;padding-bottom:6px!important}
html body.nui main .btn{min-height:30px!important;padding:4px 11px!important;font-size:12.5px!important}
html body.nui main .btn.sm{min-height:26px!important;padding:2px 9px!important;font-size:12px!important}
html body.nui main .tabs a{font-size:12.5px!important}
html body.nui .nmenu a{font-size:12.5px;padding:5px 10px}
html body.nui main form input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=file]):not([type=submit]):not([type=range]),html body.nui main form select,html body.nui main form textarea,html body.nui main form .cbx-btn{min-height:30px!important;font-size:12.5px!important}
html body.nui main form input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=file]):not([type=submit]):not([type=range]),html body.nui main form select,html body.nui main form input[type=date],html body.nui main form input[type=time],html body.nui main form input[type=month],html body.nui main form input[type=datetime-local]{height:30px!important}
html body.nui main form[method="post" i] label{font-size:12px!important}
html body.nui main .card{padding:14px 16px}
}

/* Zeiterfassung (Ahmed 13.12.): Ansicht + Mitarbeiter als kompakte Auswahl in einer Zeile */
form.ze-pick{display:flex!important;gap:8px;flex-wrap:wrap;align-items:center;margin:0}
form.ze-pick select{width:auto!important;max-width:360px;height:32px}
form.ze-pick select.ze-mode{min-width:170px}
`;
