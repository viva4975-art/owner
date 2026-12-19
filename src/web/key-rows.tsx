/** Eingabe mehrerer Schlüssel (Nummer auf dem Schlüssel, Beschreibung, Anzahl, Kasten-Nr.) – Schlüsselbuch und Objekt. */
import { Icon } from './icons.js';

const KEY_ROWS_JS = `(function(){var tb=document.getElementById('bund-rows'),add=document.getElementById('bund-add');if(!tb||!add)return;
var used={};try{used=JSON.parse(tb.getAttribute('data-used')||'{}')}catch(e){}
function nk(v){var t=String(v||'').replace(/\\s+/g,'').toLowerCase();return /^\\d+$/.test(t)?String(Number(t)):t}
function mode(){var m=document.getElementById('key-mode');return m&&m.value==='bund'?'bund':'einzeln'}
function slots(){return Array.prototype.slice.call(tb.querySelectorAll('input[name=box_slot]'))}
function free(skip){var taken={};slots().forEach(function(x){if(x!==skip&&x.value.trim())taken[nk(x.value)]=1});var n=1;while(used[String(n)]||taken[String(n)])n++;return String(n)}
function check(){var all=slots(),bund=mode()==='bund';all.forEach(function(x,i){var msg='';var v=x.value.trim();
if(v&&!(bund&&i>0)){if(used[nk(v)])msg='Nr. '+v+' ist schon belegt ('+used[nk(v)]+')';else if(!bund){for(var j=0;j<i;j++)if(nk(all[j].value)===nk(v)){msg='doppelt';break}}}
x.style.borderColor=msg?'#c0392b':'';x.title=msg;var w=x.parentNode.querySelector('.slot-msg');if(!w){w=document.createElement('div');w.className='slot-msg small';w.style.color='#c0392b';x.parentNode.appendChild(w)}w.textContent=msg})}
function sync(){var all=slots(),bund=mode()==='bund';all.forEach(function(x,i){if(x.dataset.auto==='1'||!x.value.trim()||(x.readOnly&&!bund)){x.value='';x.dataset.auto='1'}});
all.forEach(function(x,i){if(bund&&i>0){x.value=all[0].value;x.readOnly=true;x.style.opacity='.6'}else{x.readOnly=false;x.style.opacity='';if(x.dataset.auto==='1'){x.value=free(x)}}});check()}
function renum(){Array.prototype.forEach.call(tb.querySelectorAll('tr'),function(tr,i){var c=tr.querySelector('.bund-i');if(c)c.textContent=String(i+1)});
var n=document.getElementById('bund-n');if(n)n.textContent=String(tb.querySelectorAll('tr').length)}
add.addEventListener('click',function(){var last=tb.querySelector('tr:last-child');if(!last)return;var tr=last.cloneNode(true);
Array.prototype.forEach.call(tr.querySelectorAll('input'),function(x){x.value=x.name==='quantity'?'1':''});
var w=tr.querySelector('.slot-msg');if(w)w.remove();var ns=tr.querySelector('input[name=box_slot]');if(ns)ns.dataset.auto='1';
var mk=last.querySelector('input[name=key_mark]'),m=mk&&mk.value.match(/^(.*?)(\\d+)$/);
if(m){var nm=tr.querySelector('input[name=key_mark]');var num=String(Number(m[2])+1);while(num.length<m[2].length)num='0'+num;nm.value=m[1]+num}
tb.appendChild(tr);renum();sync();var f=tr.querySelector('input[name=key_mark]');if(f)f.focus()});
tb.addEventListener('input',function(e){if(e.target.name==='box_slot'){e.target.dataset.auto='0';if(mode()==='bund')sync();else check()}});
tb.addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('.bund-del');if(!b)return;
if(tb.querySelectorAll('tr').length<2){Array.prototype.forEach.call(b.closest('tr').querySelectorAll('input'),function(x){x.value=x.name==='quantity'?'1':''});sync();return}
b.closest('tr').remove();renum();sync()});
document.addEventListener('keymode',sync);
var f=tb.closest('form');if(f)f.addEventListener('submit',function(e){check();var bad=slots().filter(function(x){return x.title});if(bad.length){e.preventDefault();e.stopImmediatePropagation();bad[0].focus();alert('Kasten-Nr. prüfen: '+bad[0].title)}},true);
slots().forEach(function(x){if(!x.value.trim())x.dataset.auto='1'});renum();sync()})();`;

export function KeyRowsInput({ rows = 1, used = {} }: { rows?: number; used?: Record<string, string> }) {
  return (
    <>
      <div class="tbl">
        <table class="keep">
          <thead>
            <tr>
              <th style="width:36px">#</th>
              <th>Nummer auf dem Schlüssel</th>
              <th>Beschreibung (z. B. Tür/Raum)</th>
              <th class="r" style="width:80px">
                Anzahl
              </th>
              <th style="width:130px">Kasten-Nr. (Büro)</th>
              <th style="width:40px" />
            </tr>
          </thead>
          <tbody id="bund-rows" data-used={JSON.stringify(used)}>
            {Array.from({ length: rows }).map(() => (
              <tr>
                <td class="bund-i mut" />
                <td>
                  <input name="key_mark" maxlength={60} aria-label="Nummer auf dem Schlüssel" />
                </td>
                <td>
                  <input name="description" maxlength={200} aria-label="Beschreibung" />
                </td>
                <td>
                  <input name="quantity" type="number" min={1} value="1" aria-label="Anzahl" />
                </td>
                <td>
                  <input name="box_slot" maxlength={40} aria-label="Kasten-Nr." placeholder="automatisch" />
                </td>
                <td>
                  <button
                    type="button"
                    class="btn sm ghost bund-del"
                    title="Zeile entfernen"
                    aria-label="Zeile entfernen"
                  >
                    ×
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button type="button" class="btn sm sec" id="bund-add" style="margin-top:8px">
        <Icon name="plus" size={14} /> weiterer Schlüssel
      </button>
      <script dangerouslySetInnerHTML={{ __html: KEY_ROWS_JS }} />
    </>
  );
}
