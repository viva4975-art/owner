import type { FC } from 'hono/jsx';
import { type HolidayRegion, holidayName } from '../domain/time/holidays.js';
import { todayBerlin } from '../domain/invoice/calc.js';
import { euro } from './layout.js';

/**
 * Regiestunden für mehrere Tage auf einmal (Ahmed 17.12.: „ganzen Monat jeden Montag oder alle Tage gleich, eine
 * Uhrzeit für alles“). Im Arbeitsschein werden daraus im Browser normale Stundenzeilen angelegt – sie lassen sich
 * danach einzeln ändern oder löschen und werden wie bisher gespeichert.
 */

/** Feiertage (Datum JJJJ-MM-TT) vom Vorjahr bis zwei Jahre voraus – für „Feiertage auslassen“ im Browser. */
export function holidaysAround(region: HolidayRegion = 'BY'): string[] {
  const y = Number(todayBerlin().slice(0, 4));
  const out: string[] = [];
  for (let yy = y - 1; yy <= y + 2; yy++) {
    for (let m = 1; m <= 12; m++) {
      for (let d = 1; d <= 31; d++) {
        const date = `${yy}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        if (holidayName(date, region)) out.push(date);
      }
    }
  }
  return out;
}

export const WEEKDAYS: [number, string][] = [
  [1, 'Mo'],
  [2, 'Di'],
  [3, 'Mi'],
  [4, 'Do'],
  [5, 'Fr'],
  [6, 'Sa'],
  [7, 'So'],
];

/** Auswahl der Wochentage (Kästchen, Werte 1 = Montag … 7 = Sonntag). */
export const WeekdayChecks: FC<{ name?: string; idPrefix: string; checked?: number[] }> = ({
  name,
  idPrefix,
  checked = [1, 2, 3, 4, 5],
}) => (
  <div class="wb-days" role="group" aria-label="Wochentage" style="display:flex;flex-wrap:wrap;gap:6px 14px">
    {WEEKDAYS.map(([n, l]) => (
      <label
        class="check"
        for={`${idPrefix}-${n}`}
        style="display:inline-flex;align-items:center;gap:4px;margin:0"
      >
        <input
          id={`${idPrefix}-${n}`}
          type="checkbox"
          data-wd={String(n)}
          {...(name ? { name, value: String(n) } : {})}
          checked={checked.includes(n)}
        />{' '}
        {l}
      </label>
    ))}
  </div>
);

export const RegieBulkPanel: FC<{
  rates: { id: string; description: string; unit_price_cents: bigint }[];
  showPrices: boolean;
  holidays: string[];
}> = ({ rates, showPrices, holidays }) => (
  <div class="card wb-panel" id="wb-panel" hidden data-holidays={holidays.join(',')}>
    <h3 style="margin-top:0">Regiestunden für mehrere Tage anlegen</h3>
    <p class="small mut" style="margin-top:-6px">
      Zeitraum und Wochentage wählen, eine Uhrzeit für alle Tage eingeben – daraus werden unten die einzelnen
      Zeilen angelegt (je Tag und Person). Danach lässt sich jede Zeile noch ändern oder löschen.
    </p>
    <div class="grid">
      <div class={rates.length > 1 ? '' : 'full'}>
        <label for="wb-names">Name(n)</label>
        <input id="wb-names" list="wr-names" placeholder="z. B. Maria Beispiel, Ion Popescu" />
        <div class="small mut">Mehrere Personen mit Komma trennen.</div>
      </div>
      {rates.length > 1 && (
        <div>
          <label for="wb-rate">Regiestundensatz</label>
          <select id="wb-rate" data-nosearch>
            {rates.map((x) => (
              <option value={x.id}>
                {x.description}
                {showPrices ? ` – ${euro(x.unit_price_cents)}` : ''}
              </option>
            ))}
          </select>
        </div>
      )}
      <div>
        <label for="wb-from">Von</label>
        <input id="wb-from" type="date" />
      </div>
      <div>
        <label for="wb-to">Bis</label>
        <input id="wb-to" type="date" />
      </div>
      <div class="full">
        <label>Wochentage</label>
        <WeekdayChecks idPrefix="wb-d" />
        <label class="check" style="margin-top:4px">
          <input id="wb-hol" type="checkbox" checked /> Feiertage auslassen
        </label>
      </div>
      <div>
        <label for="wb-tf">Uhrzeit von</label>
        <input id="wb-tf" type="time" />
      </div>
      <div>
        <label for="wb-tt">Uhrzeit bis</label>
        <input id="wb-tt" type="time" />
      </div>
      <div>
        <label for="wb-brk">Pause (Min.)</label>
        <input id="wb-brk" inputmode="numeric" placeholder="0" />
      </div>
      <div>
        <label for="wb-h">oder Stunden je Tag</label>
        <input id="wb-h" inputmode="decimal" placeholder="z. B. 2,5" />
      </div>
    </div>
    <div class="actions">
      <button type="button" class="btn sm" id="wb-make">
        Zeilen anlegen
      </button>
      <button type="button" class="btn sm sec" id="wb-close">
        Schließen
      </button>
      <span class="small" id="wb-msg" />
    </div>
  </div>
);

export const REGIE_BULK_JS = `
(function(){
  var p=document.getElementById('wb-panel'),open=document.getElementById('wb-open');if(!p||!open)return;
  var wd=document.getElementById('work_date'),wt=document.getElementById('work_date_to');
  var hol={};(p.dataset.holidays||'').split(',').forEach(function(d){if(d)hol[d]=1});
  function $(i){return document.getElementById(i)}
  open.addEventListener('click',function(){p.hidden=!p.hidden;if(!p.hidden){if(!$('wb-from').value&&wd)$('wb-from').value=wd.value;if(!$('wb-to').value)$('wb-to').value=(wt&&wt.value)||(wd&&wd.value)||'';p.scrollIntoView({block:'nearest'});}});
  $('wb-close').addEventListener('click',function(){p.hidden=true});
  function add(d,n){var x=new Date(d+'T12:00:00Z');x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10)}
  function wdOf(d){var w=new Date(d+'T12:00:00Z').getUTCDay();return w===0?7:w}
  $('wb-make').addEventListener('click',function(){
    var msg=$('wb-msg');msg.textContent='';msg.style.color='';
    function err(t){msg.textContent=t;msg.style.color='var(--err,#b42318)'}
    var from=$('wb-from').value,to=$('wb-to').value||from;
    if(!from)return err('Bitte „Von“ angeben.');
    if(to<from)return err('„Bis“ liegt vor „Von“.');
    var days={};p.querySelectorAll('[data-wd]').forEach(function(c){if(c.checked)days[c.dataset.wd]=1});
    if(!Object.keys(days).length)return err('Bitte mindestens einen Wochentag wählen.');
    var tf=$('wb-tf').value,tt=$('wb-tt').value,brk=$('wb-brk').value.trim(),hrs=$('wb-h').value.trim();
    if((tf&&!tt)||(!tf&&tt))return err('Bitte Uhrzeit von und bis angeben.');
    if(tf&&tt&&tf===tt)return err('Beginn und Ende sind gleich.');
    if(!tf&&!hrs)return err('Bitte Uhrzeit oder Stunden je Tag angeben.');
    var dates=[];for(var d=from,i=0;d<=to&&i<400;d=add(d,1),i++){if(!days[wdOf(d)])continue;if($('wb-hol').checked&&hol[d])continue;dates.push(d)}
    if(!dates.length)return err('Im Zeitraum liegt kein passender Tag.');
    var names=$('wb-names').value.split(/[,;\\n]/).map(function(s){return s.trim()}).filter(Boolean);if(!names.length)names=[''];
    if(dates.length*names.length>400)return err('Zu viele Zeilen ('+dates.length*names.length+') – bitte Zeitraum kürzen.');
    // Zeitraum des Arbeitsscheins erweitern, damit alle Tage hineinpassen
    if(wd){var a=dates[0],z=dates[dates.length-1];var cf=wd.value||a,ct=(wt&&wt.value)||cf;if(a<cf)cf=a;if(z>ct)ct=z;wd.value=cf;if(wt)wt.value=ct>cf?ct:'';wd.dispatchEvent(new Event('change',{bubbles:true}));}
    var tb=document.querySelector('#wr-regie tbody'),addBtn=document.getElementById('wr-regie-add');
    Array.prototype.slice.call(tb.querySelectorAll('tr')).forEach(function(tr){var g=function(n){var e=tr.querySelector('[name='+n+']');return e?e.value.trim():''};if(!g('line_person')&&!g('line_qty')&&!g('line_from'))tr.remove()});
    var rate=$('wb-rate')?$('wb-rate').value:'';
    dates.forEach(function(d){names.forEach(function(n){addBtn.click();var tr=tb.lastElementChild;function set(k,v){var e=tr.querySelector('[name='+k+']');if(e)e.value=v}
      set('line_date',d);set('line_person',n);set('line_from',tf);set('line_to',tt);set('line_break',brk);if(rate){var s=tr.querySelector('select[name=line_svc]');if(s)s.value=rate}
      if(tf){var e=tr.querySelector('[name=line_from]');e.dispatchEvent(new Event('input',{bubbles:true}))}else{set('line_qty',hrs);var q=tr.querySelector('[name=line_qty]');q.dispatchEvent(new Event('input',{bubbles:true}))}
    })});
    if(wd)wd.dispatchEvent(new Event('change',{bubbles:true}));
    msg.textContent=dates.length*names.length+' Zeilen angelegt ('+dates.length+' Tage). Bitte unten prüfen und speichern.';
  });
})();`;
