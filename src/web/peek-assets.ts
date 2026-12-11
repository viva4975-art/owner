/** Seitenfenster für Listen (routes-peek.tsx): Stil und Browser-Skript */
export const PEEK_CSS = `
.pk-rows{display:flex;flex-direction:column}
.pk-row{display:grid;grid-template-columns:40px minmax(0,2.2fr) minmax(0,1.5fr) minmax(0,1.3fr) minmax(110px,auto) 18px;gap:14px;align-items:center;padding:10px 12px;border-top:1px solid var(--line,#e5e5ea);cursor:pointer;border-radius:10px;transition:background .15s}
.pk-row:first-child{border-top:0}
.pk-row:hover{background:#faf5f7}
.pk-row.on{background:#f7edf1}
.pk-row .av{width:38px;height:38px;border-radius:19px;background:#f7edf1;color:#811d40;display:grid;place-items:center;font-weight:700;font-size:13px;text-decoration:none}
.pk-row .nm{min-width:0}
.pk-row .nm a{font-weight:600;color:inherit;text-decoration:none;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pk-row .s{display:block;color:#6e6e73;font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pk-row .c{font-size:13.5px;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pk-row .r{justify-self:end;text-align:right;white-space:nowrap;font-size:13.5px}
.pk-row .chev{color:#a1a1aa;transition:transform .18s}
.pk-row.on .chev{transform:rotate(90deg)}
.pk-row .nm a:hover{color:#811d40;text-decoration:underline}
.pk-exp{overflow:hidden;max-height:0;opacity:0;transition:max-height .22s ease,opacity .18s;margin:0 0 6px 52px;border-left:2px solid #811d40;padding:0 14px;background:#fff}
.pk-exp.open{max-height:1400px;opacity:1;padding:8px 14px 12px}
.pk-exp .pk-in{min-height:0}
.pk-exp .pk-h{display:none}
.pk-exp .pk-acts{margin-top:4px}
.pk-exp .pk-load{padding:14px 0;text-align:left}
@media (max-width:760px){.pk-exp{margin-left:0}}
@media (prefers-reduced-motion:reduce){.pk-exp{transition:none}}
.pk-row input[type=checkbox]{width:auto;margin:0}
.pk-row.sel{grid-template-columns:22px 40px minmax(0,2.2fr) minmax(0,1.5fr) minmax(0,1.3fr) minmax(110px,auto) 18px}
.pk-row.out{opacity:.6}
@media (max-width:760px){.pk-row,.pk-row.sel{grid-template-columns:38px minmax(0,1fr) auto}.pk-row .c,.pk-row .chev,.pk-row.sel input{display:none}}
.pk-dr{position:fixed;inset:0;z-index:300;pointer-events:none}
.pk-sh{position:absolute;inset:0;background:rgba(20,20,24,.22);opacity:0;transition:opacity .2s}
.pk-pn{position:absolute;top:0;right:0;bottom:0;width:min(460px,100%);background:#fff;box-shadow:-12px 0 40px rgba(0,0,0,.16);transform:translateX(102%);transition:transform .26s cubic-bezier(.2,.8,.2,1);overflow:auto;padding:calc(18px + env(safe-area-inset-top,0px)) calc(20px + env(safe-area-inset-right,0px)) 20px 20px;display:flex;flex-direction:column}
.pk-dr.open{pointer-events:auto}.pk-dr.open .pk-sh{opacity:1}.pk-dr.open .pk-pn{transform:none}
.pk-in{display:flex;flex-direction:column;min-height:100%}
.pk-h{display:flex;gap:12px;align-items:flex-start;margin-bottom:12px}
.pk-av{flex:0 0 52px;width:52px;height:52px;border-radius:26px;background:#f7edf1;color:#811d40;display:grid;place-items:center;font-weight:700;font-size:17px;text-decoration:none}
.pk-ht{flex:1;min-width:0}.pk-ht h2{font-size:19px;line-height:1.25;margin:2px 0 2px}
.pk-sub{color:#6e6e73;font-size:13px}
.pk-x{border:0;background:#f2f2f4;width:34px;height:34px;border-radius:17px;font-size:20px;line-height:1;cursor:pointer;color:#1d1d1f;flex:0 0 auto}
.pk-warn{background:#fff7e6;border-left:3px solid #b7791f;padding:8px 10px;border-radius:6px;font-size:13px;margin-bottom:10px}
.pk-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px 18px;padding:12px 0;border-top:1px solid #e5e5ea}
.pk-f{min-width:0}.pk-f.w{grid-column:1/-1}
.pk-f small{display:block;color:#6e6e73;font-size:12px}
.pk-f b{font-weight:600;font-size:14px;overflow-wrap:anywhere}
.pk-f.err b{color:#c0392b}
.pk-sec{border-top:1px solid #e5e5ea;padding:12px 0}
.pk-sec h3{font-size:13px;color:#6e6e73;font-weight:600;margin:0 0 6px}
.pk-li{display:block;padding:5px 0;font-size:14px}
.pk-link{color:inherit;text-decoration:none}.pk-link:hover{color:#811d40}
.pk-acts{margin-top:auto;border-top:1px solid #e5e5ea;padding-top:14px;display:flex;flex-wrap:wrap;gap:8px}
.pk-load{color:#6e6e73;padding:40px 0;text-align:center}
@media (prefers-reduced-motion:reduce){.pk-pn,.pk-sh{transition:none}}
`;

export const PEEK_JS = `(function(){
  if(window.frameElement)return;
  // Ahmed 11.12.: Name/Initialen öffnen das Profil, Klick sonst in der Zeile klappt die Kurzansicht darunter auf
  var cur=null;
  function close(){if(!cur)return;var x=cur.nextElementSibling;if(x&&x.classList.contains('pk-exp')){x.classList.remove('open');setTimeout(function(){x.remove();},180);}cur.classList.remove('on');cur.setAttribute('aria-expanded','false');cur=null;}
  function open(row){
    if(cur===row){close();return;}
    close();cur=row;row.classList.add('on');row.setAttribute('aria-expanded','true');
    var box=document.createElement('div');box.className='pk-exp';box.innerHTML='<div class="pk-load">Wird geladen …</div>';
    row.after(box);requestAnimationFrame(function(){box.classList.add('open');});
    fetch(row.dataset.peek,{credentials:'same-origin'}).then(function(r){if(!r.ok)throw 0;return r.text();})
      .then(function(h){if(cur===row)box.innerHTML=h;})
      .catch(function(){location.href=row.dataset.href;});
  }
  document.addEventListener('click',function(e){
    if(e.target.closest&&e.target.closest('.pk-exp [data-peek-close]')){e.preventDefault();close();return;}
    var row=e.target.closest&&e.target.closest('[data-peek]');if(!row)return;
    if(e.target.closest('a,button,input,label,select,summary,details'))return;
    if(e.ctrlKey||e.metaKey||e.shiftKey||e.button){location.href=row.dataset.href;return;}
    e.preventDefault();open(row);
  });
  document.addEventListener('keydown',function(e){
    if(e.key==='Escape'&&cur){close();return;}
    var row=e.target.closest&&e.target.closest('[data-peek]');
    if(row&&e.target===row&&(e.key==='Enter'||e.key===' ')){e.preventDefault();open(row);}
  });
})();`;
