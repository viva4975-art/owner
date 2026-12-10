import { ABSENCE_COLORS } from '../domain/time/absence-colors.js';
import { ABSENCE_LABEL, type AbsenceKind } from '../services/absences.js';

/**
 * Art der Abwesenheit als Knöpfe mit Farbpunkt (Ahmed 10.12., Vorbild Blink) statt Auswahlliste.
 * Echte Radio-Felder `name="kind"` – Formulare und Prüfungen bleiben gleich; Tastatur: Pfeiltasten.
 */
export const AbsenceKindPicker = (p: { value?: string | undefined; disabled?: boolean; label?: string }) => {
  const kinds = Object.keys(ABSENCE_LABEL) as AbsenceKind[];
  const cur = p.value && kinds.includes(p.value as AbsenceKind) ? p.value : 'urlaub';
  return (
    <fieldset class="akp" disabled={p.disabled}>
      <legend>{p.label ?? 'Art'}</legend>
      <div class="akp-row">
        {kinds.map((k) => (
          <label class="akp-b">
            <input type="radio" name="kind" value={k} checked={k === cur} />
            <span class="akp-dot" style={`background:${ABSENCE_COLORS[k].solid}`} />
            {ABSENCE_LABEL[k]}
          </label>
        ))}
      </div>
    </fieldset>
  );
};

export const AKP_CSS_BASE = `
.akp{border:0;margin:0;padding:0;min-width:0;grid-column:1/-1}
.akp legend{padding:0;margin:0 0 6px;font-size:12.5px;font-weight:500;color:#3a3a3f}
.akp-row{display:flex;flex-wrap:wrap;gap:8px}
.akp-b{position:relative;display:inline-flex!important;align-items:center;gap:8px;padding:7px 14px;border:1px solid #dcdce1;border-radius:9px;background:#fff;font-size:13.5px!important;font-weight:500!important;color:#1d1d1f!important;cursor:pointer;user-select:none;margin:0!important;transition:border-color .15s,box-shadow .15s,background-color .15s}
.akp-b:hover{border-color:#b9b9c0}
.akp-b input{position:absolute;opacity:0;width:1px;height:1px;margin:0;pointer-events:none}
.akp-dot{width:8px;height:8px;border-radius:50%;flex:none}
.akp-b:has(input:checked){border-color:#7d1435;background:#fbf4f6;box-shadow:0 0 0 3px rgba(125,20,53,.12)}
.akp-b:has(input:focus-visible){outline:2px solid #7d1435;outline-offset:2px}
.akp[disabled] .akp-b{opacity:.55;cursor:default}
`;

/**
 * Zeitraum wie Blink (Ahmed 10.12.): ein Feld „Erster Tag → Letzter Tag“, Klick öffnet einen Monatskalender,
 * erster Klick = Beginn, zweiter Klick = Ende. Werte in versteckten Feldern `start`/`end` (JJJJ-MM-TT).
 */
export const DateRangePicker = (p: { start?: string; end?: string; required?: boolean }) => (
  <div class="drp" data-drp>
    <input
      type="hidden"
      name="start"
      id="start"
      value={p.start ?? ''}
      data-req={p.required === false ? '' : '1'}
    />
    <input type="hidden" name="end" id="end" value={p.end ?? ''} />
    <button type="button" class="drp-box" aria-haspopup="dialog">
      <span class="drp-c">
        <small>Erster Tag</small>
        <b data-s>–</b>
      </span>
      <span class="drp-ar">→</span>
      <span class="drp-c">
        <small>Letzter Tag</small>
        <b data-e>–</b>
      </span>
    </button>
    <div class="drp-pop" hidden role="dialog" aria-label="Zeitraum wählen">
      <div class="drp-nav">
        <button type="button" data-prev aria-label="Vormonat">
          ‹
        </button>
        <b data-m></b>
        <button type="button" data-next aria-label="Nächster Monat">
          ›
        </button>
      </div>
      <div class="drp-grid" data-g></div>
      <div class="drp-hint" data-h>
        Ersten Tag wählen
      </div>
      <div class="drp-btns">
        <button type="button" class="btn sec sm" data-cancel>
          Abbrechen
        </button>
        <button type="button" class="btn sm" data-ok>
          Übernehmen
        </button>
      </div>
    </div>
    <div class="drp-err" hidden>
      Bitte Zeitraum wählen.
    </div>
    <script dangerouslySetInnerHTML={{ __html: DRP_JS }} />
  </div>
);

const DRP_JS = `(function(){document.querySelectorAll('[data-drp]:not([data-ok-init])').forEach(function(w){w.setAttribute('data-ok-init','1');
var si=w.querySelector('[name=start]'),ei=w.querySelector('[name=end]'),box=w.querySelector('.drp-box'),pop=w.querySelector('.drp-pop'),g=w.querySelector('[data-g]'),mEl=w.querySelector('[data-m]'),hEl=w.querySelector('[data-h]'),err=w.querySelector('.drp-err');
var M=['Januar','Februar','März','April','Mai','Juni','Juli','August','September','Oktober','November','Dezember'],WD=['So','Mo','Di','Mi','Do','Fr','Sa'];
function p(s){var a=s.split('-');return new Date(Date.UTC(+a[0],+a[1]-1,+a[2]));}
function iso(d){return d.toISOString().slice(0,10);}
function nice(s){if(!s)return '–';var d=p(s);return WD[d.getUTCDay()]+'., '+s.slice(8,10)+'.'+s.slice(5,7)+'.'+s.slice(0,4);}
function today(){var t=new Date();return iso(new Date(Date.UTC(t.getFullYear(),t.getMonth(),t.getDate())));}
var a=si.value,b=ei.value||si.value,view;
function show(){w.querySelector('[data-s]').textContent=nice(si.value);w.querySelector('[data-e]').textContent=nice(ei.value||si.value);}
function draw(){var y=view.getUTCFullYear(),m=view.getUTCMonth();mEl.textContent=M[m]+' '+y;
 var first=new Date(Date.UTC(y,m,1)),off=(first.getUTCDay()+6)%7,start=new Date(Date.UTC(y,m,1-off)),h='',t=today();
 ['Mo','Di','Mi','Do','Fr','Sa','So'].forEach(function(x){h+='<span class="drp-wd">'+x+'</span>';});
 for(var i=0;i<42;i++){var d=new Date(start.getTime()+i*864e5),s=iso(d),cl='drp-d';if(d.getUTCMonth()!==m)cl+=' o';if(s===t)cl+=' t';if(d.getUTCDay()===0||d.getUTCDay()===6)cl+=' we';
  if(a&&b&&s>=a&&s<=b)cl+=' in';if(s===a)cl+=' a';if(s===b)cl+=' b';h+='<button type="button" class="'+cl+'" data-d="'+s+'">'+d.getUTCDate()+'</button>';}
 g.innerHTML=h;hEl.textContent=!a?'Ersten Tag wählen':(pick===1?'Letzten Tag wählen (oder Übernehmen für einen Tag)':nice(a)+(b&&b!==a?' – '+nice(b):''));}
var pick=0;
function open(){a=si.value;b=ei.value||si.value;view=p(a||today());view=new Date(Date.UTC(view.getUTCFullYear(),view.getUTCMonth(),1));pick=0;pop.hidden=false;w.classList.add('on');draw();}
function close(){pop.hidden=true;w.classList.remove('on');}
box.addEventListener('click',function(){pop.hidden?open():close();});
w.querySelector('[data-prev]').addEventListener('click',function(){view=new Date(Date.UTC(view.getUTCFullYear(),view.getUTCMonth()-1,1));draw();});
w.querySelector('[data-next]').addEventListener('click',function(){view=new Date(Date.UTC(view.getUTCFullYear(),view.getUTCMonth()+1,1));draw();});
g.addEventListener('click',function(e){var x=e.target.closest('[data-d]');if(!x)return;var s=x.dataset.d;
 if(pick===0){a=s;b=s;pick=1;}else{if(s<a){b=a;a=s;}else b=s;pick=0;}draw();});
w.querySelector('[data-cancel]').addEventListener('click',close);
w.querySelector('[data-ok]').addEventListener('click',function(){if(a){si.value=a;ei.value=b||a;si.dispatchEvent(new Event('change',{bubbles:true}));err.hidden=true;window.vdDirty=true;}show();close();});
document.addEventListener('click',function(e){if(!pop.hidden&&e.target.isConnected&&!w.contains(e.target))close();});
document.addEventListener('keydown',function(e){if(e.key==='Escape'&&!pop.hidden){e.stopPropagation();close();}},true);
var f=w.closest('form');if(f&&si.dataset.req)f.addEventListener('submit',function(e){if(!si.value){e.preventDefault();e.stopImmediatePropagation();err.hidden=false;open();}},true);
show();});})();`;

export const DRP_CSS = `
.drp{position:relative;display:inline-block;max-width:100%}
.drp-box{display:inline-flex;align-items:center;gap:14px;border:1px solid #dcdce1;border-radius:10px;background:#fff;padding:7px 14px;cursor:pointer;font:inherit;color:#1d1d1f;text-align:left}
.drp-box:hover,.drp.on .drp-box{border-color:#7d1435;box-shadow:0 0 0 3px rgba(125,20,53,.12)}
.drp-c small{display:block;font-size:11.5px;color:#6e6e73;font-weight:400}
.drp-c b{font-size:14px;font-weight:600;white-space:nowrap}
.drp-ar{color:#8e8e93}
.drp-pop{position:absolute;z-index:40;top:calc(100% + 6px);left:0;width:300px;max-width:calc(100vw - 32px);background:#fff;border:1px solid #e5e5ea;border-radius:14px;box-shadow:0 14px 40px rgba(0,0,0,.16);padding:12px;animation:vdDrop .16s ease}
.drp-pop[hidden]{display:none}
.drp-nav{display:flex;align-items:center;justify-content:space-between;margin-bottom:8px}
.drp-nav button{width:30px;height:30px;border:1px solid #e5e5ea;border-radius:8px;background:#fff;cursor:pointer;font-size:16px;line-height:1}
.drp-nav b{font-size:14px}
.drp-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:2px}
.drp-wd{font-size:11px;color:#8e8e93;text-align:center;padding:4px 0}
.drp-d{height:34px;border:0;background:none;border-radius:8px;font:inherit;font-size:13px;cursor:pointer;color:#1d1d1f}
.drp-d:hover{background:#f4eef1}
.drp-d.o{color:#c7c7cc}.drp-d.we{color:#8e8e93}
.drp-d.t{font-weight:700;text-decoration:underline}
.drp-d.in{background:#f7edf1;border-radius:0}
.drp-d.a,.drp-d.b{background:#811d40;color:#fff;border-radius:8px}
.drp-hint{font-size:12px;color:#6e6e73;margin:8px 2px 0;min-height:16px}
.drp-btns{display:flex;justify-content:flex-end;gap:8px;margin-top:10px}
.drp-err{color:#b42318;font-size:13px;margin-top:4px}
`;

/** Formular im Stil Blink: Abschnitt = Erklärung links, Eingabe rechts (Abwesenheit erstellen) */
export const BKF_CSS = `
.bkf{background:#fff;border:1px solid #e5e5ea;border-radius:14px;padding:4px 20px 0}
html.in-dlg .bkf{border:0;padding:0 4px}
.bkf section{display:grid;grid-template-columns:200px minmax(0,1fr);gap:20px;padding:18px 0;border-top:1px solid #ececf0}
.bkf section:first-of-type{border-top:0}
.bkf-l h4{margin:0 0 4px;font-size:14px;font-weight:600}
.bkf-l p{margin:0;font-size:12.5px;color:#6e6e73;line-height:1.4}
.bkf-r{min-width:0}
.bkf-r>select{max-width:360px}
.bkf .akp{margin:0}.bkf .akp legend{display:none}
.bkf-who{display:inline-flex;align-items:center;gap:10px;font-weight:600;border:1px solid #dcdce1;border-radius:10px;padding:6px 14px 6px 6px}
.bkf-av{width:28px;height:28px;border-radius:14px;background:#f7edf1;color:#811d40;display:grid;place-items:center;font-size:11.5px;font-weight:700}
.bkf textarea{width:100%;min-height:64px}
.bkf .chk{display:flex;gap:8px;align-items:flex-start;font-size:13px;font-weight:400}
.bkf .chk input{width:auto;margin:2px 0 0}
.bkf-foot{display:flex;align-items:center;gap:10px;border-top:1px solid #ececf0;padding:14px 0 16px;margin:0}
@media (max-width:640px){.bkf section{grid-template-columns:1fr;gap:8px}}
html body .btn.ghost:not(.pk-x){background:#fff;border:1px solid #dcdce1;color:#1d1d1f}
html body .btn.ghost:not(.pk-x):hover{border-color:#b9b9c0}
`;

export const AKP_CSS = AKP_CSS_BASE + DRP_CSS + BKF_CSS;
