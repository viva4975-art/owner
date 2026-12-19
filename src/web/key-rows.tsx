/** Eingabe mehrerer Schlüssel (Nummer auf dem Schlüssel, Beschreibung, Anzahl, Kasten-Nr.) – Schlüsselbuch und Objekt. */
import { Icon } from './icons.js';

const KEY_ROWS_JS = `(function(){var tb=document.getElementById('bund-rows'),add=document.getElementById('bund-add');if(!tb||!add)return;
function renum(){Array.prototype.forEach.call(tb.querySelectorAll('tr'),function(tr,i){var c=tr.querySelector('.bund-i');if(c)c.textContent=String(i+1)});
var n=document.getElementById('bund-n');if(n)n.textContent=String(tb.querySelectorAll('tr').length)}
add.addEventListener('click',function(){var last=tb.querySelector('tr:last-child');if(!last)return;var tr=last.cloneNode(true);
Array.prototype.forEach.call(tr.querySelectorAll('input'),function(x){x.value=x.name==='quantity'?'1':''});
var mk=last.querySelector('input[name=key_mark]'),m=mk&&mk.value.match(/^(.*?)(\\d+)$/);
if(m){var nm=tr.querySelector('input[name=key_mark]');var num=String(Number(m[2])+1);while(num.length<m[2].length)num='0'+num;nm.value=m[1]+num}
tb.appendChild(tr);renum();var f=tr.querySelector('input[name=key_mark]');if(f)f.focus()});
tb.addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('.bund-del');if(!b)return;
if(tb.querySelectorAll('tr').length<2){Array.prototype.forEach.call(b.closest('tr').querySelectorAll('input'),function(x){x.value=x.name==='quantity'?'1':''});return}
b.closest('tr').remove();renum()});renum()})();`;

export function KeyRowsInput({ rows = 1 }: { rows?: number }) {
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
          <tbody id="bund-rows">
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
                  <input name="box_slot" maxlength={40} aria-label="Kasten-Nr." />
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
