import { LEGAL_FORMS } from '../services/subcontractors.js';
import { SiteOptions } from './site-options.js';
import { randomUUID } from 'node:crypto';
import { todayBerlin } from '../domain/invoice/calc.js';
import { parseQuantity } from '../domain/money/money.js';
import { listEmployees } from '../services/employees.js';
import { BusinessError } from '../services/errors.js';
import {
  type Supplier,
  bookStock,
  getArticle,
  getDevice,
  getKey,
  getSupplier,
  deleteKey,
  keyAction,
  nextKeyNos,
  keyLog,
  listArticles,
  listKeys,
  listMovements,
  listSuppliers,
  KEY_ACTION_LABEL,
  type KeyAction,
  saveArticle,
  saveDevice,
  saveKey,
  setKeyBoxSlot,
  createKeyBundle,
  transferKeys,
  saveSupplier,
  suggestArticleNo,
  suggestInventoryNo,
  suggestSupplierNo,
} from '../services/inventory.js';
import { DEVICE_KINDS, DEVICE_STATUS } from '../services/device-tracking.js';
import { PO_STATUS, listOrders } from '../services/purchasing.js';
import { listSites } from '../services/masterdata.js';
import { listFiles } from '../services/uploads.js';
import { type Ctx, UUID, assertSite, inScope } from './app.js';
import { FileArea } from './files.js';
import { centsToInput, milliToInput } from './forms.js';
import { Icon } from './icons.js';
import { PageHead, Tabs, dateDe, euro } from './layout.js';
import { Field } from './pages-masterdata.js';

const versionOf = (v: unknown) => (typeof v === 'string' && v !== '' ? Number(v) : null);

const Check = ({ name, label, checked }: { name: string; label: string; checked: boolean }) => (
  <div class="chk" style="align-self:end;height:38px">
    <input type="checkbox" id={name} name={name} checked={checked} />
    <label for={name}>{label}</label>
  </div>
);

/** Rücksprung auf die Schlüssel-Seite eines Objekts (nur diese Adresse wird akzeptiert). */
const siteBack = (v: unknown) =>
  typeof v === 'string' &&
  /^(\/objekte\/[0-9a-f-]{36}\/schluessel|\/schluessel|\/personal\/[0-9a-f-]{36}\/uebergaben\/schluessel)$/.test(
    v,
  )
    ? v
    : null;

/** Interne Schlüsselnummer folgt dem Objekt, solange sie nicht von Hand geändert wurde. */
const KEYNO_JS = `
(function(){var f=document.getElementById('key_no'),s=document.getElementById('site_id');if(!f||!s)return;
var m=JSON.parse(f.getAttribute('data-next')||'{}'),auto=f.value===''||Object.values(m).indexOf(f.value)>=0;
f.addEventListener('input',function(){auto=f.value===''});
s.addEventListener('change',function(){if(auto&&m[s.value]){f.value=m[s.value];}});
if(f.value===''&&m[s.value])f.value=m[s.value];})();`;

/** Bund: Zeilen hinzufügen/entfernen. */
const BUND_JS = `(function(){var tb=document.getElementById('bund-rows'),add=document.getElementById('bund-add');if(!tb||!add)return;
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

const KEYS_BULK_JS = `(function(){var all=document.getElementById('keys-all'),n=document.getElementById('keys-n');
function picks(){return Array.prototype.slice.call(document.querySelectorAll('input.key-pick'))}
function upd(){var c=picks().filter(function(x){return x.checked}).length;if(n)n.textContent=c+' markiert';
if(all){all.checked=c>0&&c===picks().length;all.indeterminate=c>0&&c<picks().length}}
if(all)all.addEventListener('change',function(){picks().forEach(function(x){x.checked=all.checked});upd()});
document.addEventListener('change',function(e){if(e.target&&e.target.classList&&e.target.classList.contains('key-pick'))upd()});
var f=document.getElementById('keys-bulk');if(f)f.addEventListener('submit',function(e){
if(!picks().some(function(x){return x.checked})){e.preventDefault();alert('Bitte mindestens einen Schlüssel markieren.');return}
var s=e.submitter;if(s&&s.value==='uebergeben'&&!document.getElementById('kb-to').value){e.preventDefault();alert('Bitte wählen, wer die Schlüssel bekommt.')}});
upd();window.addEventListener('pageshow',upd)})();`;

export function registerInventoryRoutes({ app, deps, page, back }: Ctx) {
  const { sql, env } = deps;

  // ================================================================== Lieferanten & Nachunternehmer

  // Liste „Lieferanten & Nachunternehmer“: routes-subcontractors.tsx (Karten wie im alten Portal)
  app.get(`/lieferanten/:id{${UUID}}`, async (c) => {
    const id = c.req.param('id');
    const s = await getSupplier(sql, id);
    if (!s) return c.redirect(`/lieferanten/${id}/bearbeiten`);
    // Nachunternehmer: Seite mit Reitern (Übersicht, Nachweise, Aufträge, Ansprechpartner, Dokumente)
    if (s.kind === 'nachunternehmer') return c.redirect(`/lieferanten/${id}/nachweise`);
    const files = await listFiles(sql, { type: 'supplier', id });
    const articles = (await listArticles(sql)).filter((a) => a.supplier_id === id);
    // Bestellungen je Lieferant (Ahmed 15.11.: keine eigene Bestellliste mehr)
    const pos = await listOrders(sql, { supplierId: id });
    return page(
      c,
      s.name,
      'lieferanten',
      <>
        <PageHead title={s.name} no={s.supplier_no} crumbs={[['Lieferanten', '/lieferanten']]}>
          <a class="btn sec" href={`/lieferanten/${id}/bearbeiten`} style="margin-left:auto">
            Bearbeiten
          </a>
        </PageHead>
        <div class="cols">
          <div>
            <div class="card">
              <h3>Nachweise & Dokumente</h3>
              <p class="small mut" style="margin-top:0">
                Freistellungsbescheinigung, Unbedenklichkeitsbescheinigungen (Krankenkasse, BG),
                Mindestlohnerklärung, Verträge.
              </p>
              <FileArea
                link={{ type: 'supplier', id }}
                files={files}
                category="Nachweis"
                maxBytes={env.UPLOAD_MAX_BYTES}
              />
            </div>
            <div class="card" id="bestellungen">
              <div style="display:flex;align-items:center;gap:8px">
                <h3 style="margin:0">Bestellungen</h3>
                <a
                  class="btn sm"
                  style="margin-left:auto"
                  href={`/bestellungen/${randomUUID()}/bearbeiten?lieferant=${id}`}
                >
                  + Material bestellen
                </a>
              </div>
              {pos.length === 0 ? (
                <div class="empty" style="margin-top:8px">
                  Noch keine Bestellungen.
                </div>
              ) : (
                <div class="tbl">
                  <table>
                    <thead>
                      <tr>
                        <th>Nr.</th>
                        <th>Datum</th>
                        <th>Lieferung an</th>
                        <th class="r">Netto</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pos.map((o) => (
                        <tr>
                          <td>
                            <a href={`/bestellungen/${o.id}`}>{o.number}</a>
                          </td>
                          <td>{dateDe(o.order_date)}</td>
                          <td>{o.site_name ?? 'Lager / Büro'}</td>
                          <td class="r">{euro(o.net_cents)}</td>
                          <td>{PO_STATUS[o.status]}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            {articles.length > 0 && (
              <div class="card">
                <h3>Artikel von diesem Lieferanten</h3>
                {articles.map((a) => (
                  <div class="small">
                    <a href={`/artikel/${a.id}`}>{a.name}</a> – Bestand {milliToInput(a.stock_milli)} {a.unit}
                  </div>
                ))}
              </div>
            )}
          </div>
          <div class="card">
            <dl class="kv">
              <dt>Art</dt>
              <dd>Lieferant</dd>
              <dt>Anschrift</dt>
              <dd>
                {s.street}
                <br />
                {s.postal_code} {s.city}
              </dd>
              <dt>Ansprechpartner</dt>
              <dd>{s.contact_name ?? '–'}</dd>
              <dt>E-Mail</dt>
              <dd>{s.email ? <a href={`mailto:${s.email}`}>{s.email}</a> : '–'}</dd>
              <dt>Telefon</dt>
              <dd>{s.phone ?? '–'}</dd>
              <dt>USt-ID</dt>
              <dd>{s.vat_id ?? '–'}</dd>
              <dt>Bank</dt>
              <dd>{s.iban ? `${s.iban.replace(/(.{4})/g, '$1 ').trim()} ${s.bic ?? ''}` : '–'}</dd>
              <dt>Zahlungsziel</dt>
              <dd>{s.payment_terms_days} Tage</dd>
              {s.notes && (
                <>
                  <dt>Notiz</dt>
                  <dd style="white-space:pre-line">{s.notes}</dd>
                </>
              )}
            </dl>
          </div>
        </div>
      </>,
    );
  });

  app.get(`/lieferanten/:id{${UUID}}/bearbeiten`, async (c) => {
    const id = c.req.param('id');
    const found = await getSupplier(sql, id);
    const s: Partial<Supplier> = found ?? {
      supplier_no: await suggestSupplierNo(sql),
      kind: c.req.query('art') === 'nachunternehmer' ? 'nachunternehmer' : 'lieferant',
      payment_terms_days: 30,
      active: true,
    };
    const isNew = !found;
    return page(
      c,
      isNew ? (s.kind === 'nachunternehmer' ? 'Neuer Nachunternehmer' : 'Neuer Lieferant') : (s.name ?? ''),
      'lieferanten',
      <>
        <PageHead
          title={
            isNew
              ? s.kind === 'nachunternehmer'
                ? 'Neuer Nachunternehmer'
                : 'Neuer Lieferant'
              : `${s.name} bearbeiten`
          }
          crumbs={[
            s.kind === 'nachunternehmer'
              ? ['Nachunternehmer', '/nachunternehmer']
              : ['Lieferanten', '/lieferanten'],
          ]}
        />
        <form
          method="post"
          action={`/lieferanten/${id}`}
          class="card"
          data-autosave={`/lieferanten/${id}`}
          data-version={String(s.version ?? '')}
        >
          <input type="hidden" name="version" value={String(s.version ?? '')} />
          <div class="grid">
            <Field name="supplier_no" label="Nummer" value={s.supplier_no} required />
            <Field name="name" label="Name" value={s.name} required />
            <div>
              <label for="kind">Art</label>
              <select
                id="kind"
                name="kind"
                onchange="var w=document.querySelector('.insp-wrap');if(w)w.hidden=this.value==='reinigungswagen'"
              >
                <option value="lieferant" selected={s.kind === 'lieferant'}>
                  Lieferant (Material, Geräte)
                </option>
                <option value="nachunternehmer" selected={s.kind === 'nachunternehmer'}>
                  Nachunternehmer (Leistungen)
                </option>
              </select>
            </div>
            <div>
              <label for="legal_form">Rechtsform</label>
              <select id="legal_form" name="legal_form">
                <option value="">–</option>
                {Object.entries(LEGAL_FORMS).map(([k, v]) => (
                  <option value={k} selected={k === s.legal_form}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <Field name="street" label="Straße" value={s.street} />
            <Field name="postal_code" label="PLZ" value={s.postal_code} />
            <Field name="city" label="Ort" value={s.city} />
            {isNew && <Field name="contact_name" label="Ansprechpartner" value={s.contact_name} />}
            <Field name="email" label="E-Mail" value={s.email} type="email" />
            <Field name="phone" label="Telefon" value={s.phone} />
            <Field name="vat_id" label="USt-ID" value={s.vat_id} />
            <Field name="tax_no" label="Steuernummer" value={s.tax_no ?? null} />
            <Field name="iban" label="IBAN" value={s.iban} />
            <Field name="bic" label="BIC" value={s.bic} />
            <Field
              name="payment_terms_days"
              label="Zahlungsziel (Tage)"
              value={s.payment_terms_days}
              type="number"
            />
          </div>
          <div class="grid">
            <Check name="active" label="Aktiv" checked={s.active !== false} />
          </div>
          <div style="margin-top:12px">
            <label for="notes">Notiz</label>
            <textarea id="notes" name="notes">
              {s.notes ?? ''}
            </textarea>
          </div>
          <div class="formfoot">
            <a class="btn sec" href={isNew ? '/lieferanten' : `/lieferanten/${id}`}>
              Abbrechen
            </a>
            <button class="btn">Speichern</button>
          </div>
        </form>
      </>,
    );
  });

  app.post(`/lieferanten/:id{${UUID}}`, async (c) => {
    const id = c.req.param('id');
    const body = await c.req.parseBody();
    await saveSupplier(sql, id, body, versionOf(body.version), c.get('actor'));
    return back(c, body.kind === 'nachunternehmer' ? `/lieferanten/${id}/nachweise` : `/lieferanten/${id}`, {
      ok: 'Gespeichert.',
    });
  });

  // ================================================================== Artikel & Nachbestellung

  app.get('/artikel', async (c) => {
    const reorder = c.req.query('ansicht') === 'nachbestellen';
    const all = await listArticles(sql);
    const low = all.filter((a) => a.active && a.stock_milli <= a.min_stock_milli);
    const rows = reorder ? low : all;
    return page(
      c,
      'Artikel',
      'inventar',
      <>
        <PageHead title="Artikel & Nachbestellung">
          <a class="btn" href={`/artikel/${randomUUID()}/bearbeiten`} style="margin-left:auto">
            <Icon name="plus" /> Artikel anlegen
          </a>
        </PageHead>
        <Tabs
          tabs={[
            { key: 'alle', label: 'Alle Artikel', href: '/artikel', count: all.length },
            {
              key: 'nach',
              label: 'Nachbestellen',
              href: '/artikel?ansicht=nachbestellen',
              count: low.length,
            },
          ]}
          active={reorder ? 'nach' : 'alle'}
        />
        <div class="tbl">
          <table>
            <thead>
              <tr>
                <th>Nr.</th>
                <th>Bezeichnung</th>
                <th>Lieferant</th>
                <th class="r">Bestand</th>
                <th class="r">Mindestbestand</th>
                <th class="r">EK-Preis</th>
                <th class="r">VK-Preis</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colspan={6}>
                    <div class="empty">{reorder ? 'Nichts nachzubestellen.' : 'Noch keine Artikel.'}</div>
                  </td>
                </tr>
              )}
              {rows.map((a) => (
                <tr style={a.active ? '' : 'opacity:.55'}>
                  <td>{a.article_no}</td>
                  <td>
                    <a href={`/artikel/${a.id}`}>
                      <b>{a.name}</b>
                    </a>
                  </td>
                  <td>
                    {a.supplier_id ? <a href={`/lieferanten/${a.supplier_id}`}>{a.supplier_name}</a> : '–'}
                  </td>
                  <td class="r">
                    {a.stock_milli <= a.min_stock_milli && a.active ? (
                      <span class="badge err">
                        {milliToInput(a.stock_milli)} {a.unit}
                      </span>
                    ) : (
                      `${milliToInput(a.stock_milli)} ${a.unit}`
                    )}
                  </td>
                  <td class="r">
                    {milliToInput(a.min_stock_milli)} {a.unit}
                  </td>
                  <td class="r">{a.purchase_price_cents !== null ? euro(a.purchase_price_cents) : '–'}</td>
                  <td class="r">{a.sales_price_cents !== null ? euro(a.sales_price_cents) : '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </>,
    );
  });

  app.get(`/artikel/:id{${UUID}}`, async (c) => {
    const id = c.req.param('id');
    const a = await getArticle(sql, id);
    if (!a) return c.redirect(`/artikel/${id}/bearbeiten`);
    const [moves, sites] = await Promise.all([listMovements(sql, id), listSites(sql)]);
    return page(
      c,
      a.name,
      'inventar',
      <>
        <PageHead title={a.name} no={a.article_no} crumbs={[['Artikel', '/artikel']]}>
          <a class="btn sec" href={`/artikel/${id}/bearbeiten`} style="margin-left:auto">
            Bearbeiten
          </a>
          <a class="btn sec" href="/materialausgabe/neu">
            An Objekt ausgeben
          </a>
          <a class="btn" href={`/bestellungen/${randomUUID()}/bearbeiten?artikel=${id}`}>
            Nachbestellen
          </a>
        </PageHead>
        <div class="kpis">
          <div class="kpi">
            <div class="l">Bestand</div>
            <div class="v" style={a.stock_milli <= a.min_stock_milli ? 'color:var(--err)' : ''}>
              {milliToInput(a.stock_milli)} {a.unit}
            </div>
            <div class="s">
              Mindestbestand {milliToInput(a.min_stock_milli)} {a.unit}
            </div>
          </div>
          <div class="kpi">
            <div class="l">Lagerwert (EK)</div>
            <div class="v">
              {a.purchase_price_cents !== null ? euro((a.purchase_price_cents * a.stock_milli) / 1000n) : '–'}
            </div>
          </div>
        </div>
        <div class="cols">
          <div class="card flush">
            <div class="tbl">
              <table>
                <thead>
                  <tr>
                    <th>Zeitpunkt</th>
                    <th>Grund</th>
                    <th>Objekt</th>
                    <th class="r">Menge</th>
                    <th>von</th>
                  </tr>
                </thead>
                <tbody>
                  {moves.length === 0 && (
                    <tr>
                      <td colspan={5}>
                        <div class="empty">Noch keine Buchungen.</div>
                      </td>
                    </tr>
                  )}
                  {moves.map((m) => (
                    <tr>
                      <td class="small">
                        {m.created_at.toLocaleString('de-DE', {
                          timeZone: 'Europe/Berlin',
                          dateStyle: 'short',
                          timeStyle: 'short',
                        })}
                      </td>
                      <td>{m.reason}</td>
                      <td>{m.site_name ?? '–'}</td>
                      <td class="r" style={m.delta_milli < 0n ? 'color:var(--err)' : 'color:var(--ok)'}>
                        {m.delta_milli > 0n ? '+' : ''}
                        {milliToInput(m.delta_milli)}
                      </td>
                      <td class="small">{m.created_by}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <form method="post" action={`/artikel/${id}/buchen`} class="card">
            <h3>Bestand buchen</h3>
            <input type="hidden" name="move_id" value={randomUUID()} />
            <div class="grid">
              <div>
                <label for="dir">Art</label>
                <select id="dir" name="dir">
                  <option value="in">Zugang (Lieferung)</option>
                  <option value="out">Abgang (Ausgabe an Objekt)</option>
                  <option value="fix">Inventurkorrektur (±)</option>
                </select>
              </div>
              <div>
                <label for="qty">Menge ({a.unit})</label>
                <input id="qty" name="qty" required placeholder="z. B. 12" />
              </div>
              <div>
                <label for="site_id">Objekt (bei Ausgabe)</label>
                <select id="site_id" name="site_id">
                  <option value="">–</option>
                  <SiteOptions sites={sites} />
                </select>
              </div>
              <div>
                <label for="reason">Grund / Beleg</label>
                <input id="reason" name="reason" placeholder="z. B. Lieferschein 4711" />
              </div>
            </div>
            <div class="formfoot">
              <button class="btn">Buchen</button>
            </div>
          </form>
        </div>
      </>,
    );
  });

  app.post(`/artikel/:id{${UUID}}/buchen`, async (c) => {
    const id = c.req.param('id');
    const b = await c.req.parseBody();
    let qty: bigint;
    try {
      qty = parseQuantity(String(b.qty ?? ''));
    } catch {
      throw new BusinessError('Menge ungültig');
    }
    const dir = String(b.dir);
    if (dir !== 'fix' && qty < 0n) throw new BusinessError('Menge bitte ohne Vorzeichen angeben');
    const delta = dir === 'out' ? -qty : qty;
    const reason =
      String(b.reason ?? '').trim() ||
      (dir === 'in' ? 'Zugang' : dir === 'out' ? 'Ausgabe' : 'Inventurkorrektur');
    const moveId =
      typeof b.move_id === 'string' && /^[0-9a-f-]{36}$/.test(b.move_id) ? b.move_id : randomUUID();
    await bookStock(
      sql,
      moveId,
      id,
      delta,
      reason,
      typeof b.site_id === 'string' && b.site_id ? b.site_id : null,
      c.get('actor'),
    );
    return back(c, `/artikel/${id}`, { ok: 'Gebucht.' });
  });

  app.get(`/artikel/:id{${UUID}}/bearbeiten`, async (c) => {
    const id = c.req.param('id');
    const a = await getArticle(sql, id);
    const suppliers = (await listSuppliers(sql)).filter((s) => s.active && s.kind === 'lieferant');
    const no = a?.article_no ?? (await suggestArticleNo(sql));
    return page(
      c,
      a ? a.name : 'Neuer Artikel',
      'inventar',
      <>
        <PageHead title={a ? `${a.name} bearbeiten` : 'Neuer Artikel'} crumbs={[['Artikel', '/artikel']]} />
        <form
          method="post"
          action={`/artikel/${id}`}
          class="card"
          data-autosave={`/artikel/${id}`}
          data-version={String(a?.version ?? '')}
        >
          <input type="hidden" name="version" value={String(a?.version ?? '')} />
          <div class="grid">
            <Field name="article_no" label="Artikelnummer" value={no} required />
            <Field name="name" label="Bezeichnung" value={a?.name} required />
            <Field
              name="unit"
              label="Einheit"
              value={a?.unit ?? 'Stk.'}
              placeholder="Stk., Kanister, Karton"
            />
            <Field
              name="min_stock"
              label="Mindestbestand"
              value={a ? milliToInput(a.min_stock_milli) : '0'}
            />
            <div>
              <label for="supplier_id">Lieferant</label>
              <select id="supplier_id" name="supplier_id">
                <option value="">–</option>
                {suppliers.map((s) => (
                  <option value={s.id} selected={s.id === a?.supplier_id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <Field
              name="purchase_price"
              label="Einkaufspreis € (netto)"
              value={a?.purchase_price_cents != null ? centsToInput(a.purchase_price_cents) : ''}
            />
            <Field
              name="sales_price"
              label="Verkaufspreis € (netto, für Rechnungen)"
              value={a?.sales_price_cents != null ? centsToInput(a.sales_price_cents) : ''}
            />
            <div>
              <label for="description">Beschreibung</label>
              <textarea id="description" name="description" rows={2}>
                {a?.description ?? ''}
              </textarea>
            </div>
            <Check name="active" label="Aktiv" checked={a?.active !== false} />
          </div>
          {!a && <p class="small mut">Anfangsbestand nach dem Speichern über „Bestand buchen“ erfassen.</p>}
          <div class="formfoot">
            <a class="btn sec" href={a ? `/artikel/${id}` : '/artikel'}>
              Abbrechen
            </a>
            <button class="btn">Speichern</button>
          </div>
        </form>
      </>,
    );
  });

  app.post(`/artikel/:id{${UUID}}`, async (c) => {
    const id = c.req.param('id');
    const body = await c.req.parseBody();
    await saveArticle(sql, id, body, versionOf(body.version), c.get('actor'));
    return back(c, `/artikel/${id}`, { ok: 'Artikel gespeichert.' });
  });

  // ================================================================== Geräte & Prüftermine

  // Liste, Gerät im Detail, Etiketten, Scan: routes-devices.tsx

  app.get(`/geraete/:id{${UUID}}/bearbeiten`, async (c) => {
    const id = c.req.param('id');
    const d = await getDevice(sql, id);
    // Objektleitung: nur Geräte ihrer Objekte öffnen und nur dorthin stellen (kein Lager)
    if (d) assertSite(c, d.site_id);
    const scope = c.get('sites');
    const sites = (await listSites(sql)).filter((s) => !scope || scope.includes(s.id));
    const no = d?.inventory_no ?? (await suggestInventoryNo(sql));
    return page(
      c,
      d ? d.name : 'Neues Gerät',
      'inventar',
      <>
        <PageHead
          title={d ? d.name : 'Neues Gerät'}
          no={d?.inventory_no}
          crumbs={[
            ['Geräte', '/geraete'],
            ...(d ? ([[d.name, `/geraete/${id}`]] as [string, string][]) : []),
          ]}
        />
        <form
          method="post"
          action={`/geraete/${id}`}
          class="card"
          data-autosave={`/geraete/${id}`}
          data-version={String(d?.version ?? '')}
        >
          <input type="hidden" name="version" value={String(d?.version ?? '')} />
          <div class="grid">
            <Field name="inventory_no" label="Inventarnummer" value={no} required />
            <Field
              name="name"
              label="Bezeichnung"
              value={d?.name}
              required
              placeholder="z. B. Scheuersaugmaschine"
            />
            <div>
              <label for="kind">Art</label>
              <select id="kind" name="kind">
                {Object.entries(DEVICE_KINDS).map(([k, v]) => (
                  <option value={k} selected={k === (d?.kind ?? 'sonstiges')}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <Field name="manufacturer" label="Hersteller / Modell" value={d?.manufacturer} />
            <Field name="serial_no" label="Seriennummer" value={d?.serial_no} />
            <div>
              <label for="site_id">Standort</label>
              <select id="site_id" name="site_id" required={!!scope}>
                <option value="">{scope ? '– Objekt wählen –' : 'Lager / Büro'}</option>
                <SiteOptions
                  sites={sites}
                  selected={d ? d.site_id : sites.find((s) => s.id === c.req.query('objekt'))?.id}
                />
              </select>
            </div>
            <Field name="purchase_date" label="Anschaffung" value={d?.purchase_date} type="date" />
            <Field
              name="next_inspection"
              label="Nächste Prüfung (DGUV V3)"
              value={d?.next_inspection}
              type="date"
              wrapClass="insp-wrap"
              hidden={d?.kind === 'reinigungswagen'}
            />
            <div>
              <label for="status">Zustand</label>
              <select id="status" name="status">
                {Object.entries(DEVICE_STATUS).map(([k, v]) => (
                  <option value={k} selected={k === (d?.status ?? 'ok')}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <Check name="active" label="Aktiv" checked={d?.active !== false} />
          </div>
          <div style="margin-top:12px">
            <label for="notes">Notiz</label>
            <textarea id="notes" name="notes">
              {d?.notes ?? ''}
            </textarea>
          </div>
          <div class="formfoot">
            <a class="btn sec" href={d ? `/geraete/${id}` : '/geraete'}>
              Abbrechen
            </a>
            <button class="btn">Speichern</button>
          </div>
        </form>
      </>,
    );
  });

  app.post(`/geraete/:id{${UUID}}`, async (c) => {
    const id = c.req.param('id');
    const body = await c.req.parseBody();
    const cur = await getDevice(sql, id);
    if (cur) assertSite(c, cur.site_id);
    assertSite(c, String(body.site_id ?? ''));
    await saveDevice(sql, id, body, versionOf(body.version), c.get('actor'));
    return back(c, `/geraete/${id}`, { ok: 'Gerät gespeichert.' });
  });

  // ================================================================== Schlüsselbuch

  app.get('/schluessel', async (c) => {
    const all = inScope(c, await listKeys(sql));
    // Filter „Bei“: Person (e:<id>), Nachunternehmer (s:<id>), im Büro, verloren
    const bei = c.req.query('bei') ?? '';
    const holders = new Map<string, string>();
    for (const k of all) {
      if (k.holder_employee_id) holders.set(`e:${k.holder_employee_id}`, k.holder_name ?? '–');
      else if (k.holder_supplier_id) holders.set(`s:${k.holder_supplier_id}`, k.holder_name ?? '–');
    }
    const rows = all.filter((k) =>
      !bei
        ? true
        : bei === 'buero'
          ? !k.holder_employee_id && !k.holder_supplier_id && !k.lost_at
          : bei === 'verloren'
            ? !!k.lost_at
            : bei === `e:${k.holder_employee_id}` || bei === `s:${k.holder_supplier_id}`,
    );
    const nusAll = c.get('sites')
      ? []
      : (await listSuppliers(sql)).filter((x) => x.active && x.kind === 'nachunternehmer');
    const employees = await listEmployees(sql, {
      status: 'aktiv',
      ...(c.get('sites') ? { siteIds: c.get('sites')! } : {}),
    });
    const out = rows.filter((k) => k.holder_employee_id || k.holder_supplier_id).length;
    const lost = rows.filter((k) => k.lost_at).length;
    return page(
      c,
      'Schlüsselbuch',
      'inventar',
      <>
        <PageHead title="Schlüsselbuch">
          <a class="btn sec" href="/schluessel/bund" style="margin-left:auto">
            <Icon name="plus" /> Mehrere Schlüssel (Bund)
          </a>
          <a class="btn" href={`/schluessel/${randomUUID()}`}>
            <Icon name="plus" /> Schlüssel erfassen
          </a>
        </PageHead>
        <p class="mut" style="margin-top:-8px">
          {rows.length} Schlüssel, davon {out} ausgegeben
          {lost > 0 && (
            <>
              {' '}
              und <b style="color:var(--danger,#b42318)">{lost} verloren</b>
            </>
          )}
          . Jede Ausgabe, Rückgabe und jeder Verlust wird unveränderbar protokolliert.
        </p>
        <form method="get" action="/schluessel" class="ls-bar" style="margin-bottom:10px">
          <label for="bei" class="small mut">
            Bei
          </label>
          <select id="bei" name="bei" data-autosubmit data-nochips>
            <option value="">Alle ({all.length})</option>
            <option value="buero" selected={bei === 'buero'}>
              Im Büro
            </option>
            <option value="verloren" selected={bei === 'verloren'}>
              Verloren
            </option>
            {[...holders.entries()]
              .sort((a, b) => a[1].localeCompare(b[1], 'de'))
              .map(([v, n]) => (
                <option value={v} selected={bei === v}>
                  {n} (
                  {
                    all.filter((k) => `e:${k.holder_employee_id}` === v || `s:${k.holder_supplier_id}` === v)
                      .length
                  }
                  )
                </option>
              ))}
          </select>
          {bei && (
            <a class="small" href="/schluessel?bei=">
              Filter zurücksetzen
            </a>
          )}
        </form>
        <form
          method="post"
          action="/schluessel/sammel"
          id="keys-bulk"
          class="card bulk-keys"
          style="padding:10px 12px;margin-bottom:10px"
        >
          <input
            type="hidden"
            name="back"
            value={bei ? `/schluessel?bei=${encodeURIComponent(bei)}` : '/schluessel'}
          />
          <div class="row" style="gap:8px;align-items:center;flex-wrap:wrap">
            <b class="small" id="keys-n">
              0 markiert
            </b>
            <label for="kb-to" class="small mut">
              Markierte übergeben an
            </label>
            <select id="kb-to" name="employee_id" style="max-width:240px">
              <option value="">– bitte wählen –</option>
              <optgroup label="Mitarbeitende">
                {employees.map((e) => (
                  <option value={e.id}>
                    {e.last_name}, {e.first_name}
                    {e.personnel_no ? ` (${e.personnel_no})` : ''}
                  </option>
                ))}
              </optgroup>
              {nusAll.length > 0 && (
                <optgroup label="Nachunternehmer">
                  {nusAll.map((n) => (
                    <option value={`nu:${n.id}`}>{n.name}</option>
                  ))}
                </optgroup>
              )}
            </select>
            <input type="date" name="at" value={todayBerlin()} aria-label="Datum" style="max-width:150px" />
            <button
              class="btn sm"
              name="aktion"
              value="uebergeben"
              data-confirm="Markierte Schlüssel übergeben? Beim bisherigen Inhaber wird die Rückgabe gebucht, bei der neuen Person die Ausgabe – beides im Protokoll."
            >
              Übergeben
            </button>
            <button
              class="btn sm danger"
              name="aktion"
              value="loeschen"
              style="margin-left:auto"
              data-confirm="Markierte Schlüssel löschen? Ausgegebene werden vorher zurückgebucht. Schlüssel mit Protokoll werden ausgeblendet, das Protokoll bleibt als Nachweis."
            >
              Markierte löschen
            </button>
          </div>
        </form>
        <div class="tbl">
          <table>
            <thead>
              <tr>
                <th data-noxf>
                  <input type="checkbox" id="keys-all" aria-label="Alle markieren" title="Alle markieren" />
                </th>
                <th>Interne Nr.</th>
                <th>Objekt</th>
                <th>Beschreibung</th>
                <th class="r">Anzahl</th>
                <th>Bei</th>
                <th>Ausgabe / Rückgabe</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colspan={7}>
                    <div class="empty">
                      {all.length ? 'Keine Schlüssel für diesen Filter.' : 'Noch keine Schlüssel erfasst.'}
                    </div>
                  </td>
                </tr>
              )}
              {rows.map((k) => (
                <tr>
                  <td>
                    <input
                      type="checkbox"
                      name="key"
                      value={k.id}
                      form="keys-bulk"
                      class="key-pick"
                      aria-label={`Schlüssel ${k.key_no} markieren`}
                    />
                  </td>
                  <td>
                    <a href={`/schluessel/${k.id}`}>
                      <b>{k.key_no}</b>
                    </a>
                  </td>
                  <td>
                    <a href={`/objekte/${k.site_id}`}>{k.site_name}</a>
                    <div class="small mut">{k.site_no}</div>
                  </td>
                  <td>
                    {k.description}
                    {(k.key_mark || k.bundle) && (
                      <div class="small mut">
                        {[
                          k.key_mark ? `Nr. auf dem Schlüssel: ${k.key_mark}` : '',
                          k.bundle ? `Bund: ${k.bundle}` : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    )}
                  </td>
                  <td class="r">{k.quantity}</td>
                  <td>
                    {k.lost_at ? (
                      <>
                        <span class="badge err">verloren</span>
                        <div class="small mut">seit {dateDe(k.lost_at)}</div>
                      </>
                    ) : k.holder_name ? (
                      <>
                        <span class="badge warn">{k.holder_name}</span>
                        <div class="small mut">seit {dateDe(k.issued_at)}</div>
                      </>
                    ) : (
                      <>
                        <span class="badge ok">im Büro</span>
                        <div class="small mut">
                          {k.box_slot ? (
                            `Kasten Nr. ${k.box_slot}`
                          ) : (
                            <span style="color:var(--warn,#b54708)">Kasten-Nr. fehlt</span>
                          )}
                        </div>
                      </>
                    )}
                  </td>
                  <td>
                    <form
                      method="post"
                      action={`/schluessel/${k.id}/buchen`}
                      style="display:flex;gap:6px;align-items:center;margin:0;flex-wrap:wrap"
                    >
                      <input type="hidden" name="back" value="/schluessel" />
                      <input type="hidden" name="at" value={todayBerlin()} />
                      {k.lost_at ? (
                        <a class="btn sm sec" href={`/schluessel/${k.id}`}>
                          Wiedergefunden …
                        </a>
                      ) : k.holder_employee_id || k.holder_supplier_id ? (
                        <button class="btn sm sec" name="action" value="rueckgabe">
                          Rückgabe heute
                        </button>
                      ) : (
                        <>
                          <select
                            name="employee_id"
                            required
                            aria-label="Mitarbeiter"
                            style="max-width:200px"
                          >
                            <option value="">– an … –</option>
                            {employees.map((e) => (
                              <option value={e.id}>
                                {e.last_name}, {e.first_name}
                                {e.personnel_no ? ` (${e.personnel_no})` : ''}
                              </option>
                            ))}
                          </select>
                          <button class="btn sm" name="action" value="ausgabe">
                            Ausgeben
                          </button>
                        </>
                      )}
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <script dangerouslySetInnerHTML={{ __html: KEYS_BULK_JS }} />
      </>,
    );
  });

  // Mehrere Schlüssel auf einmal (Bund) – interne Nummern werden der Reihe nach vergeben
  app.get('/schluessel/bund', async (c) => {
    const [sites, employees, nextNos] = await Promise.all([
      listSites(sql).then((l) =>
        l.filter((s) => s.active && (!c.get('sites') || c.get('sites')!.includes(s.id))),
      ),
      listEmployees(sql, { status: 'aktiv', ...(c.get('sites') ? { siteIds: c.get('sites')! } : {}) }),
      nextKeyNos(sql),
    ]);
    const pre = c.req.query('objekt') ?? '';
    const backTo = siteBack(c.req.query('zurueck'));
    const rows = [0, 1, 2];
    return page(
      c,
      'Mehrere Schlüssel (Bund)',
      'inventar',
      <>
        <PageHead
          title="Mehrere Schlüssel anlegen (Bund)"
          crumbs={[['Schlüsselbuch', backTo ?? '/schluessel']]}
        />
        <form method="post" action="/schluessel/bund" class="card" data-wizard="off">
          <input type="hidden" name="form_id" value={randomUUID()} />
          {backTo && <input type="hidden" name="back" value={backTo} />}
          <div class="grid">
            <div>
              <label for="site_id">Objekt</label>
              <select id="site_id" name="site_id" required>
                <option value="">– bitte wählen –</option>
                <SiteOptions sites={sites} selected={pre || undefined} />
              </select>
            </div>
            <Field
              name="bundle"
              label="Name des Bundes (optional)"
              placeholder="z. B. Bund Hausmeister, Bund 1"
            />
          </div>
          <p class="small mut" id="bund-next" data-next={JSON.stringify(nextNos)}>
            Jeder Schlüssel bekommt eine eigene interne Nummer (S-Objektnr.-NN, der Reihe nach). Tragen Sie je
            Zeile die Nummer ein, die auf dem Schlüssel steht. Mit „+ weiterer Schlüssel“ wird die Nummer
            hochgezählt.
          </p>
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
                {rows.map(() => (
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
          <div class="grid" style="margin-top:14px">
            <div>
              <label for="issue_to">Gleich ausgeben an (optional)</label>
              <select id="issue_to" name="issue_to">
                <option value="">– im Büro lassen –</option>
                {employees.map((e) => (
                  <option value={e.id}>
                    {e.last_name}, {e.first_name}
                    {e.personnel_no ? ` (${e.personnel_no})` : ''}
                  </option>
                ))}
              </select>
            </div>
            <Field name="issue_at" label="Ausgabe am" value={todayBerlin()} type="date" />
          </div>
          <p class="small mut">Leere Zeilen werden nicht angelegt.</p>
          <div class="formfoot">
            <button class="btn">
              <span id="bund-n">3</span> Schlüssel anlegen
            </button>
            <a class="btn sec" href={backTo ?? '/schluessel'}>
              Abbrechen
            </a>
          </div>
          <script dangerouslySetInnerHTML={{ __html: BUND_JS }} />
        </form>
      </>,
    );
  });

  app.post('/schluessel/bund', async (c) => {
    const b = await c.req.parseBody({ all: true });
    const arr = (v: unknown) =>
      (Array.isArray(v) ? v : v === undefined ? [] : [v]).map((x) => String(x ?? ''));
    const siteId = String(b.site_id ?? '');
    if (!siteId) throw new BusinessError('Bitte ein Objekt wählen');
    assertSite(c, siteId);
    const marks = arr(b.key_mark);
    const descs = arr(b.description);
    const qtys = arr(b.quantity);
    const slots = arr(b.box_slot);
    const rows = marks.map((m, i) => ({
      key_mark: m,
      description: descs[i] ?? '',
      quantity: Math.trunc(Number(qtys[i] || 1)),
      box_slot: slots[i] ?? '',
    }));
    const issueTo = typeof b.issue_to === 'string' && b.issue_to ? b.issue_to : null;
    if (issueTo) {
      const scope = c.get('sites');
      if (
        scope &&
        !(await listEmployees(sql, { status: 'aktiv', siteIds: scope })).some((e) => e.id === issueTo)
      )
        throw new BusinessError('Schlüssel nur an Mitarbeitende Ihrer Objekte ausgeben');
    }
    const at =
      typeof b.issue_at === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.issue_at) ? b.issue_at : todayBerlin();
    const formId = typeof b.form_id === 'string' && b.form_id ? b.form_id : randomUUID();
    const r = await createKeyBundle(
      sql,
      formId,
      siteId,
      typeof b.bundle === 'string' ? b.bundle : null,
      rows,
      issueTo,
      at,
      c.get('actor'),
    );
    const nos = r.keyNos.length > 1 ? `${r.keyNos[0]} bis ${r.keyNos[r.keyNos.length - 1]}` : r.keyNos[0];
    return back(c, siteBack(b.back) ?? `/objekte/${siteId}/schluessel`, {
      ok: r.created
        ? `${r.created} Schlüssel angelegt (${nos})${issueTo ? ' und ausgegeben' : ''}.`
        : 'Schlüssel waren schon angelegt.',
    });
  });

  app.post('/schluessel/sammel', async (c) => {
    const b = await c.req.parseBody({ all: true });
    const raw = b.key;
    const ids = (Array.isArray(raw) ? raw : raw ? [raw] : []).map(String);
    const backTo = typeof b.back === 'string' && b.back.startsWith('/schluessel') ? b.back : '/schluessel';
    if (!ids.length) throw new BusinessError('Bitte mindestens einen Schlüssel markieren');
    const keys = await Promise.all(ids.map((id) => getKey(sql, id)));
    for (const k of keys) if (k) assertSite(c, k.site_id);
    if (b.aktion === 'loeschen') {
      let n = 0;
      for (const k of keys) {
        if (!k) continue;
        await deleteKey(sql, k.id, c.get('actor'));
        n++;
      }
      return back(c, backTo, { ok: `${n} Schlüssel gelöscht.` });
    }
    const to = typeof b.employee_id === 'string' ? b.employee_id : '';
    if (!to) throw new BusinessError('Bitte wählen, wer die Schlüssel bekommt');
    const supplierId = to.startsWith('nu:') ? to.slice(3) : null;
    const scope = c.get('sites');
    if (supplierId && scope) throw new BusinessError('Schlüssel an Nachunternehmer gibt das Büro aus');
    if (scope && !supplierId) {
      const mine = await listEmployees(sql, { status: 'aktiv', siteIds: scope });
      if (!mine.some((e) => e.id === to))
        throw new BusinessError('Schlüssel nur an Mitarbeitende Ihrer Objekte ausgeben');
    }
    const at = typeof b.at === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.at) ? b.at : todayBerlin();
    const r = await transferKeys(sql, ids, supplierId ? null : to, supplierId, at, c.get('actor'));
    return back(c, backTo, {
      ok:
        `${r.moved} Schlüssel übergeben.` +
        (r.skipped.length ? ` Übersprungen: ${r.skipped.join(', ')}.` : ''),
    });
  });

  app.get(`/schluessel/:id{${UUID}}`, async (c) => {
    const id = c.req.param('id');
    const [k, sites, employees, log, nextNos] = await Promise.all([
      getKey(sql, id),
      listSites(sql).then((l) => l.filter((s) => !c.get('sites') || c.get('sites')!.includes(s.id))),
      listEmployees(sql, { status: 'aktiv', ...(c.get('sites') ? { siteIds: c.get('sites')! } : {}) }),
      keyLog(sql, id),
      nextKeyNos(sql),
    ]);
    if (k && (k as { deleted_at?: Date | null }).deleted_at) return c.notFound();
    if (k) assertSite(c, k.site_id);
    const preSite = !k && typeof c.req.query('objekt') === 'string' ? c.req.query('objekt') : undefined;
    const holder = k?.holder_employee_id ? employees.find((e) => e.id === k.holder_employee_id) : undefined;
    // Nachunternehmer: Ausgabe nur durch das Büro (Objektleitung über Übergaben an NU ihrer Objekte)
    const allSup = c.get('sites') ? [] : await listSuppliers(sql);
    const nus = allSup.filter((x) => x.active && x.kind === 'nachunternehmer');
    const holderSupplier = k?.holder_supplier_id
      ? (await listSuppliers(sql)).find((x) => x.id === k.holder_supplier_id)
      : undefined;
    return page(
      c,
      k ? `Schlüssel ${k.key_no}` : 'Neuer Schlüssel',
      'inventar',
      <>
        <PageHead
          title={k ? k.description : 'Neuer Schlüssel'}
          no={k?.key_no}
          crumbs={[['Schlüsselbuch', '/schluessel']]}
        />
        <div class="cols">
          <form
            method="post"
            action={`/schluessel/${id}`}
            class="card"
            data-autosave={`/schluessel/${id}`}
            data-version={String(k?.version ?? '')}
          >
            <input type="hidden" name="version" value={String(k?.version ?? '')} />
            <div class="grid">
              <div>
                <label for="site_id">Objekt</label>
                <select id="site_id" name="site_id" required>
                  <option value="">– bitte wählen –</option>
                  <SiteOptions sites={sites} selected={k?.site_id ?? preSite} />
                </select>
              </div>
              <div>
                <label for="key_no">Interne Schlüsselnummer</label>
                <input
                  id="key_no"
                  name="key_no"
                  value={k?.key_no ?? ''}
                  placeholder="wird nach Wahl des Objekts vergeben"
                  data-next={JSON.stringify(nextNos)}
                />
              </div>
              <Field
                name="description"
                label="Beschreibung"
                value={k?.description}
                required
                placeholder="Haupteingang, Technikraum …"
              />
              <Field
                name="key_mark"
                label="Nummer auf dem Schlüssel"
                value={k?.key_mark ?? ''}
                placeholder="eingeprägte Nr., z. B. 1234-07"
              />
              <Field name="quantity" label="Anzahl" value={k?.quantity ?? 1} type="number" />
              <Field
                name="bundle"
                label="Bund (optional)"
                value={k?.bundle ?? ''}
                placeholder="z. B. Bund Hausmeister"
              />
              <Field
                name="box_slot"
                label="Schlüsselkasten-Nr. (im Büro)"
                value={k?.box_slot ?? ''}
                placeholder="z. B. 12 oder B-04"
              />
            </div>
            <div style="margin-top:12px">
              <label for="notes">Notiz</label>
              <textarea id="notes" name="notes">
                {k?.notes ?? ''}
              </textarea>
            </div>
            {!k && (
              <div class="grid" style="margin-top:12px">
                <div>
                  <label for="issue_to">Gleich ausgeben an (optional)</label>
                  <select id="issue_to" name="issue_to">
                    <option value="">– noch nicht ausgeben –</option>
                    {employees.map((e) => (
                      <option value={e.id} selected={c.req.query('mitarbeiter') === e.id}>
                        {e.last_name}, {e.first_name}
                        {e.personnel_no ? ` (${e.personnel_no})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <Field name="issue_at" label="Ausgabe am" value={todayBerlin()} type="date" />
              </div>
            )}
            {siteBack(c.req.query('zurueck')) && (
              <input type="hidden" name="back" value={siteBack(c.req.query('zurueck'))!} />
            )}
            <script dangerouslySetInnerHTML={{ __html: KEYNO_JS }} />
            <div class="formfoot">
              <a class="btn sec" href="/schluessel">
                Zurück
              </a>
              <button class="btn">Speichern</button>
            </div>
          </form>
          {k && (
            <div>
              <form method="post" action={`/schluessel/${id}/buchen`} class="card">
                <h3>
                  {k.lost_at ? (
                    <span style="color:var(--danger,#b42318)">Verloren seit {dateDe(k.lost_at)}</span>
                  ) : holder ? (
                    `Ausgegeben an ${holder.last_name}, ${holder.first_name ?? ''}`
                  ) : k.holder_supplier_id ? (
                    `Ausgegeben an ${holderSupplier?.name ?? 'Nachunternehmer'} (Nachunternehmer)`
                  ) : (
                    <>
                      Im Büro
                      {k.box_slot ? ` · Schlüsselkasten Nr. ${k.box_slot}` : ''}
                    </>
                  )}
                </h3>
                {!k.lost_at && !holder && !k.holder_supplier_id && !k.box_slot && (
                  <p class="small" style="margin-top:0;color:var(--warn,#b54708)">
                    Schlüsselkasten-Nr. fehlt – links eintragen, damit man ihn im Büro findet.
                  </p>
                )}
                {k.lost_at && (
                  <p class="small mut" style="margin-top:0">
                    {k.lost_note ? `${k.lost_note} · ` : ''}gemeldet von {k.lost_by ?? '–'}. Ein verlorener
                    Schlüssel kann nicht ausgegeben werden. Prüfen, ob das Schloss/die Schließanlage getauscht
                    werden muss und der Kunde informiert ist.
                  </p>
                )}
                <div class="grid">
                  {!k.lost_at && !holder && !k.holder_supplier_id && (
                    <div>
                      <label for="employee_id">Ausgeben an</label>
                      <select id="employee_id" name="employee_id" required>
                        <option value="">– bitte wählen –</option>
                        <optgroup label="Mitarbeitende">
                          {employees.map((e) => (
                            <option value={e.id}>
                              {e.last_name}, {e.first_name}
                            </option>
                          ))}
                        </optgroup>
                        {nus.length > 0 && (
                          <optgroup label="Nachunternehmer">
                            {nus.map((n) => (
                              <option value={`nu:${n.id}`}>{n.name}</option>
                            ))}
                          </optgroup>
                        )}
                      </select>
                    </div>
                  )}
                  <Field name="at" label="Datum" value={todayBerlin()} type="date" required />
                  <Field name="note" label={k.lost_at ? 'Notiz' : 'Notiz (bei Verlust: wo/wie)'} />
                  {(k.lost_at || holder || k.holder_supplier_id) && (
                    <Field
                      name="box_slot"
                      label="Zurück in Schlüsselkasten Nr."
                      value={k.box_slot ?? ''}
                      placeholder="z. B. 12"
                    />
                  )}
                </div>
                <div class="actions" style="margin-bottom:0">
                  {k.lost_at ? (
                    <button class="btn" name="action" value="gefunden">
                      Wiedergefunden buchen
                    </button>
                  ) : holder || k.holder_supplier_id ? (
                    <>
                      <button class="btn" name="action" value="rueckgabe">
                        Rückgabe buchen
                      </button>
                      <button
                        class="btn danger"
                        name="action"
                        value="verlust"
                        formnovalidate
                        data-confirm="Schlüssel als verloren melden? Er kann dann nicht mehr ausgegeben werden, bis er wiedergefunden ist."
                      >
                        Verlust melden
                      </button>
                    </>
                  ) : (
                    <>
                      <button class="btn" name="action" value="ausgabe">
                        Ausgabe buchen
                      </button>
                      <button
                        class="btn danger"
                        name="action"
                        value="verlust"
                        formnovalidate
                        data-confirm="Schlüssel als verloren melden (im Büro nicht auffindbar)?"
                      >
                        Verlust melden
                      </button>
                    </>
                  )}
                </div>
              </form>
              <div class="card">
                <h3>Protokoll</h3>
                {log.length === 0 && <div class="mut small">Noch keine Bewegungen.</div>}
                {log.map((l) => (
                  <div class="small" style="padding:4px 0;border-bottom:1px solid var(--line)">
                    <b>{dateDe(l.at)}</b> · {KEY_ACTION_LABEL[l.action] ?? l.action} {l.employee_name}
                    {l.note && ` – ${l.note}`} <span class="mut">({l.created_by})</span>
                  </div>
                ))}
              </div>
              <form method="post" action={`/schluessel/${id}/loeschen`} class="card">
                <h3>Schlüssel löschen</h3>
                <p class="small mut" style="margin-top:0">
                  {holder || k.holder_supplier_id
                    ? 'Der Schlüssel ist ausgegeben – beim Löschen wird die Rückgabe automatisch gebucht. '
                    : ''}
                  {log.length || holder || k.holder_supplier_id
                    ? 'Er wird ausgeblendet, das Protokoll bleibt als Nachweis (z. B. Test-Schlüssel).'
                    : 'Der Schlüssel wurde nie ausgegeben und wird ganz gelöscht.'}
                </p>
                <button class="btn danger sm" data-confirm={`Schlüssel ${k.key_no} löschen?`}>
                  Löschen
                </button>
              </form>
            </div>
          )}
        </div>
      </>,
    );
  });

  app.post(`/schluessel/:id{${UUID}}`, async (c) => {
    const id = c.req.param('id');
    const body = await c.req.parseBody();
    const cur = await getKey(sql, id);
    if (cur) assertSite(c, cur.site_id);
    assertSite(c, String(body.site_id ?? ''));
    await saveKey(sql, id, body, versionOf(body.version), c.get('actor'));
    const issueTo = typeof body.issue_to === 'string' && body.issue_to ? body.issue_to : null;
    if (!cur && issueTo) {
      const scope = c.get('sites');
      if (
        scope &&
        !(await listEmployees(sql, { status: 'aktiv', siteIds: scope })).some((e) => e.id === issueTo)
      )
        throw new BusinessError('Schlüssel nur an Mitarbeitende Ihrer Objekte ausgeben');
      const at =
        typeof body.issue_at === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.issue_at)
          ? body.issue_at
          : todayBerlin();
      await keyAction(sql, id, 'ausgabe', issueTo, at, null, c.get('actor'));
    }
    return back(c, siteBack(body.back) ?? `/schluessel/${id}`, {
      ok: issueTo && !cur ? 'Schlüssel gespeichert und ausgegeben.' : 'Schlüssel gespeichert.',
    });
  });

  app.post(`/schluessel/:id{${UUID}}/loeschen`, async (c) => {
    const id = c.req.param('id');
    const k = await getKey(sql, id);
    if (!k) return c.notFound();
    assertSite(c, k.site_id);
    await deleteKey(sql, id, c.get('actor'));
    return back(c, '/schluessel', { ok: `Schlüssel ${k.key_no} gelöscht.` });
  });

  app.post(`/schluessel/:id{${UUID}}/buchen`, async (c) => {
    const id = c.req.param('id');
    const b = await c.req.parseBody();
    const action = String(b.action) as KeyAction;
    if (!['ausgabe', 'rueckgabe', 'verlust', 'gefunden'].includes(action))
      throw new BusinessError('Ungültige Aktion');
    const to = typeof b.employee_id === 'string' ? b.employee_id : '';
    const supplierId = to.startsWith('nu:') ? to.slice(3) : null;
    if (supplierId && c.get('sites'))
      throw new BusinessError(
        'Schlüssel an Nachunternehmer gibt das Büro aus (oder Übergabe beim Nachunternehmer)',
      );
    const at = typeof b.at === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.at) ? b.at : todayBerlin();
    assertSite(c, (await getKey(sql, id))?.site_id);
    const scope = c.get('sites');
    if (scope && action === 'ausgabe' && to && !supplierId) {
      const mine = await listEmployees(sql, { status: 'aktiv', siteIds: scope });
      if (!mine.some((e) => e.id === b.employee_id))
        throw new BusinessError('Schlüssel nur an Mitarbeitende Ihrer Objekte ausgeben');
    }
    await keyAction(
      sql,
      id,
      action,
      !supplierId && to ? to : null,
      at,
      typeof b.note === 'string' && b.note.trim() ? b.note.trim() : null,
      c.get('actor'),
      supplierId,
    );
    if ((action === 'rueckgabe' || action === 'gefunden') && typeof b.box_slot === 'string')
      await setKeyBoxSlot(sql, id, b.box_slot, c.get('actor'));
    return back(c, siteBack(b.back) ?? `/schluessel/${id}`, { ok: 'Gebucht.' });
  });
}
