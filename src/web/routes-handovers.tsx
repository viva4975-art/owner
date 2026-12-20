import { randomUUID } from 'node:crypto';
import { SiteOptions } from './site-options.js';
import type { Context } from 'hono';
import type { FC } from 'hono/jsx';
import { todayBerlin } from '../domain/invoice/calc.js';
import { parseEuro } from '../domain/money/money.js';
import { BusinessError } from '../services/errors.js';
import {
  articleMoves,
  bookStock,
  closeHandoverWithoutSignature,
  declaration,
  deleteDraft,
  type Direction,
  getHandover,
  HANDOVER_KIND,
  HANDOVER_STATUS,
  handoverPdf,
  type HandoverItem,
  type HandoverKind,
  type HandoverRow,
  type HandoverStatus,
  holdings,
  listArticles,
  listHandovers,
  saveArticle,
  saveHandover,
  signHandover,
  stock,
  WAGE_DEDUCTION_TEXT,
} from '../services/handovers.js';
import { listHandoverObjects } from '../services/vehicles.js';
import { DEVICE_STATUS, kindLabel } from '../services/device-tracking.js';
import { importKeyProtocol, parseKeyProtocol, planKeyProtocol } from '../services/key-protocol.js';
import {
  createKeyProtocol,
  getKeyProtocol,
  heldKeys,
  listKeyProtocols,
} from '../services/key-protocol-pdf.js';
import { type FileRow, filePath, listFiles, storeFile } from '../services/uploads.js';
import { employeeDocCategory } from '../services/employees.js';
import { requestsForEmployee } from '../services/sign-documents.js';
import { type EquipmentPart, equipmentPdf } from '../services/equipment-pdf.js';
import { FileArea } from './files.js';
import { uuidFrom } from '../services/photo-stamp.js';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { type AppEnv, assertSite, type Ctx, UUID } from './app.js';
import { arr, centsToInput, str } from './forms.js';
import { PageHead, dateDe, euro } from './layout.js';
import { canAccess } from './permissions.js';
import { SIGN_JS } from './routes-orders.js';

const STATUS_CLASS: Record<HandoverStatus, string> = {
  entwurf: 'warn',
  unterschrieben: 'ok',
  ohne_unterschrift: 'info',
  storniert: 'err',
};
const KINDS = Object.keys(HANDOVER_KIND) as HandoverKind[];
/** Neu anlegbar: Schlüssel laufen über das Schlüsselbuch (Objekt → Schlüssel), nicht über Übergaben. */
const NEW_KINDS = KINDS.filter((k) => k !== 'schluessel');
const berlin = (d: Date) =>
  d.toLocaleString('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'medium', timeStyle: 'short' });

// Größen-Auswahl folgt dem gewählten Artikel (Datalist je Artikel)
const SIZE_JS = `
document.querySelectorAll('select[name=item_article]').forEach(function(s){
  s.addEventListener('change',function(){
    var z=s.closest('tr').querySelector('select[name=item_size]'); if(!z) return;
    var o=s.options[s.selectedIndex], sizes=(o&&o.getAttribute('data-sizes')||'').split('|').filter(Boolean), cur=z.value;
    z.innerHTML='<option value="">–</option>';
    sizes.forEach(function(v){var x=document.createElement('option');x.value=v;x.textContent=v;if(v===cur)x.selected=true;z.appendChild(x)});
  });
});`;
// „anderer Gegenstand …“ / „andere Person …“ blendet das Eingabefeld ein
const OTHER_JS = `
document.querySelectorAll('select[data-other-row]').forEach(function(s){
  var i=s.closest('td').querySelector('input[name=item_label]');
  function upd(){ if(!i) return; var o=s.value==='__andere'; i.hidden=!o; if(!o) i.value=''; else i.focus(); }
  s.addEventListener('change',upd);
});
document.querySelectorAll('select[data-other]').forEach(function(s){
  var box=document.getElementById(s.getAttribute('data-other'));
  s.addEventListener('change',function(){ if(box){ box.hidden = s.value!=='__andere'; } });
});`;

export const HandoverTable: FC<{ rows: HandoverRow[]; showSite?: boolean }> = ({ rows, showSite = true }) => (
  <div class="tbl">
    <table>
      <thead>
        <tr>
          <th>Nr.</th>
          <th>Datum</th>
          <th>Art</th>
          <th>Empfänger</th>
          {showSite && <th>Objekt</th>}
          <th>Inhalt</th>
          <th>Status</th>
          <th class="acts"></th>
        </tr>
      </thead>
      <tbody>
        {rows.map((h) => (
          <tr>
            <td>
              <a href={`/uebergaben/${h.id}`} style="white-space:nowrap">
                {h.number}
              </a>
            </td>
            <td>{dateDe(h.handover_date)}</td>
            <td>
              <span class="badge kind">
                {h.direction === 'rueckgabe' ? 'Rückgabe' : 'Ausgabe'} · {HANDOVER_KIND[h.kind]}
              </span>
            </td>
            <td>{h.recipient_name}</td>
            {showSite && <td class="small">{h.site_name ?? '–'}</td>}
            <td class="small">
              {h.kind === 'dokument'
                ? h.title
                : h.items
                    .map((i) => `${i.qty}× ${i.label}${i.size ? ` (${i.size})` : ''}`)
                    .join(', ')
                    .slice(0, 90)}
            </td>
            <td>
              <span class={`badge ${STATUS_CLASS[h.status]}`}>{HANDOVER_STATUS[h.status]}</span>
            </td>
            <td class="acts">
              {h.status === 'entwurf' ? (
                <>
                  <a class="btn sm" href={`/uebergaben/${h.id}/unterschrift`}>
                    Unterschreiben lassen
                  </a>{' '}
                  <a class="btn sm sec" href={`/uebergaben/${h.id}/protokoll.pdf`} target="_blank">
                    PDF drucken
                  </a>
                </>
              ) : (
                <a class="btn sm sec" href={`/uebergaben/${h.id}/protokoll.pdf`} target="_blank">
                  {h.status === 'ohne_unterschrift' ? 'Zum Unterschreiben (PDF)' : 'Protokoll'}
                </a>
              )}
            </td>
          </tr>
        ))}
        {!rows.length && (
          <tr>
            <td colspan={8}>
              <div class="empty">Keine Übergaben.</div>
            </td>
          </tr>
        )}
      </tbody>
    </table>
  </div>
);

/** Ablage des unterschriebenen Scans in der Personalakte je Art der Übergabe. */
const scanCategory = (kind: HandoverKind) =>
  kind === 'kleidung'
    ? 'Arbeitskleidung'
    : kind === 'schluessel'
      ? 'Schlüssel'
      : kind === 'dokument'
        ? 'Unterweisung'
        : 'Personalunterlagen';

export function registerHandoverRoutes({ app, deps, page, back, shells }: Ctx) {
  const { sql } = deps;

  /** Mitarbeitende zur Auswahl: Objektleitung nur die ihrer Objekte. */
  async function employeesFor(c: Context<AppEnv>) {
    const scope = c.get('sites');
    return sql<{ id: string; personnel_no: string; first_name: string; last_name: string }[]>`
      select e.id, e.personnel_no, e.first_name, e.last_name from app.employees e
       where e.status = 'aktiv'
         and (${scope === null} or exists (select 1 from app.employee_sites es
                                            where es.employee_id = e.id and es.site_id = any(${scope ?? []}::uuid[])))
       order by e.last_name, e.first_name`;
  }
  async function sitesFor(c: Context<AppEnv>) {
    const scope = c.get('sites');
    return (
      await sql<{ id: string; site_no: string; name: string; customer_name: string }[]>`
        select s.id, s.site_no, s.name, s.street, s.city, c.name as customer_name from app.sites s join app.customers c on c.id = s.customer_id where s.active order by s.name`
    ).filter((s) => !scope || scope.includes(s.id));
  }
  async function load(c: Context<AppEnv>, id: string) {
    const h = await getHandover(sql, id);
    if (h && c.get('sites')) assertSite(c, h.site_id);
    return h;
  }

  /** Wohin „zurück“? Übergaben haben keine eigene Seite mehr: Mitarbeiter, Nachunternehmer oder Objekt. */
  function homeOf(
    c: Context<AppEnv>,
    h: {
      employee_id?: string | null;
      supplier_id?: string | null;
      site_id?: string | null;
      kind?: string | null;
    },
  ): [string, string] {
    const role = c.get('user').role;
    const sub = h.kind === 'kleidung' ? '/kleidung' : h.kind === 'dokument' ? '/unterweisung' : '';
    if (h.employee_id && canAccess(role, `/personal/${h.employee_id}/uebergaben`))
      return ['Mitarbeiter', `/personal/${h.employee_id}/uebergaben${sub}`];
    if (h.supplier_id && canAccess(role, `/lieferanten/${h.supplier_id}`))
      return ['Nachunternehmer', `/lieferanten/${h.supplier_id}`];
    if (h.site_id) return ['Objekt', `/objekte/${h.site_id}/uebergaben`];
    return role === 'objektleitung' ? ['Objekte', '/objekte'] : ['Personal', '/personal'];
  }

  // ------------------------------------------------------------------ Liste
  // Keine eigene Übergaben-Seite mehr: Übergaben stehen beim Mitarbeiter, Nachunternehmer und Objekt.
  app.get('/uebergaben', (c) =>
    c.redirect(c.get('user').role === 'objektleitung' ? '/objekte' : '/personal'),
  );

  // ------------------------------------------------------------------ Anlegen / Bearbeiten / Ansicht
  app.get(`/uebergaben/:id{${UUID}}`, async (c) => {
    // Objektleitung sieht keine Preise/Werte
    const showPrice = c.get('user').role !== 'objektleitung';
    const id = c.req.param('id');
    const h = await load(c, id);
    if (h && h.status !== 'entwurf') return detail(c, h);

    // Vorbelegung: neu, Rückgabe zu einer Ausgabe, oder Wechsel von Art/Objekt (GET-Auswahl oben)
    const rel = c.req.query('zu') ? await load(c, c.req.query('zu')!) : undefined;
    const kq = c.req.query('art');
    const kind: HandoverKind =
      kq && kq in HANDOVER_KIND ? (kq as HandoverKind) : (h?.kind ?? rel?.kind ?? 'kleidung');
    const direction: Direction =
      (c.req.query('richtung') as Direction | undefined) === 'rueckgabe' || rel
        ? 'rueckgabe'
        : c.req.query('richtung') === 'ausgabe'
          ? 'ausgabe'
          : (h?.direction ?? 'ausgabe');
    const siteId = c.req.query('objekt') ?? h?.site_id ?? rel?.site_id ?? '';
    if (siteId && c.get('sites')) assertSite(c, siteId);
    const employeeId = c.req.query('mitarbeiter') ?? h?.employee_id ?? rel?.employee_id ?? '';
    const supplierId = c.req.query('nachunternehmer') ?? h?.supplier_id ?? rel?.supplier_id ?? '';
    const items: HandoverItem[] = h?.kind === kind ? h.items : rel?.kind === kind ? rel.items : [];
    // Empfänger: eigener Mitarbeiter oder Nachunternehmer (dann Person aus dessen Ansprechpartnern)
    const to: 'ma' | 'nu' =
      c.req.query('an') === 'nu' || (c.req.query('an') !== 'ma' && supplierId) ? 'nu' : 'ma';

    const [emps, sites, suppliers, articles, objects, vehicles, contacts] = await Promise.all([
      employeesFor(c),
      sitesFor(c),
      sql<{ id: string; supplier_no: string; name: string }[]>`
        select id, supplier_no, name from app.suppliers where kind = 'nachunternehmer' and active order by name`,
      listArticles(sql),
      listHandoverObjects(sql),
      sql<{ plate: string; label: string }[]>`
        select plate, trim(plate || ' ' || coalesce(make, '') || ' ' || coalesce(model, '')) as label
          from app.vehicles where active order by plate`,
      to === 'nu' && supplierId
        ? sql<{ name: string; role: string | null }[]>`
            select name, role from app.supplier_contacts where supplier_id = ${supplierId}
             order by is_primary desc, name`
        : Promise.resolve([] as { name: string; role: string | null }[]),
    ]);
    const objectNames = [...objects.map((o) => o.name), ...vehicles.map((v) => `Fahrzeug ${v.label}`)];
    const recipientPerson = h && !h.employee_id ? h.recipient_name.replace(/ \([^)]*\)$/, '') : '';
    // Vorlage aus „Unterweisungen (Textvorlagen)“, z. B. Objekteinweisung für Nachunternehmer
    const vorlage = c.req.query('vorlage');
    const [preset] =
      !h && kind === 'dokument' && vorlage && /^[a-z0-9-]{2,40}$/.test(vorlage)
        ? await sql<{ title: string; body: string }[]>`
            select title, body from app.instruction_templates where id = md5(${'unterweisung:' + vorlage})::uuid`
        : [];
    const keys =
      kind === 'schluessel' && siteId
        ? await sql<{ id: string; key_no: string; description: string; holder: string | null }[]>`
            select k.id, k.key_no, k.description,
                   case when e.id is not null then e.last_name || ', ' || e.first_name
                        when sp.id is not null then sp.name end as holder
              from app.keys k left join app.employees e on e.id = k.holder_employee_id
              left join app.suppliers sp on sp.id = k.holder_supplier_id
             where k.site_id = ${siteId} and k.deleted_at is null order by k.key_no`
        : [];
    const devices =
      kind === 'geraet'
        ? await sql<{ id: string; inventory_no: string; name: string }[]>`
            select id, inventory_no, name from app.devices
             where active and (${siteId || null}::uuid is null or site_id = ${siteId || null} or site_id is null)
             order by inventory_no`
        : [];
    const chosen = new Set(items.map((i) => i.key_id ?? i.device_id).filter(Boolean));
    const user = c.get('user');
    const title = h ? `${h.number} (Entwurf)` : `Neue ${direction === 'rueckgabe' ? 'Rückgabe' : 'Übergabe'}`;
    const freeRows =
      kind === 'kleidung' || kind === 'sonstiges'
        ? [...items, ...Array(Math.max(3, 6 - items.length)).fill(null)]
        : [];

    return page(
      c,
      title,
      'inventar',
      <>
        <PageHead
          title={title}
          crumbs={[
            homeOf(c, {
              employee_id: to === 'ma' ? employeeId : null,
              supplier_id: to === 'nu' ? supplierId : null,
              site_id: siteId,
              kind,
            }),
          ]}
        />
        <form method="get" class="actions card" style="margin-top:0">
          {rel && <input type="hidden" name="zu" value={rel.id} />}
          <label class="small" for="sel-art" style="margin:0">
            Art
          </label>
          <select id="sel-art" name="art" onchange="this.form.submit()" style="max-width:220px">
            {(kind === 'schluessel' || to === 'nu' ? KINDS : NEW_KINDS).map((k) => (
              <option value={k} selected={k === kind}>
                {HANDOVER_KIND[k]}
              </option>
            ))}
          </select>
          <select name="richtung" onchange="this.form.submit()" aria-label="Richtung" style="max-width:160px">
            <option value="ausgabe" selected={direction === 'ausgabe'}>
              Ausgabe
            </option>
            <option value="rueckgabe" selected={direction === 'rueckgabe'}>
              Rückgabe
            </option>
          </select>
          <label class="small" for="sel-site" style="margin:0">
            Objekt
          </label>
          <select id="sel-site" name="objekt" onchange="this.form.submit()" style="max-width:300px">
            <option value="">{c.get('sites') ? '– bitte wählen –' : '– ohne Objekt –'}</option>
            <SiteOptions sites={sites} selected={siteId} />
          </select>
          <label class="small" for="sel-an" style="margin:0">
            an
          </label>
          <select id="sel-an" name="an" onchange="this.form.submit()" style="max-width:200px" data-nosearch>
            <option value="ma" selected={to === 'ma'}>
              eigenen Mitarbeiter
            </option>
            <option value="nu" selected={to === 'nu'}>
              Nachunternehmer
            </option>
          </select>
          {to === 'nu' && (
            <select
              name="nachunternehmer"
              onchange="this.form.submit()"
              aria-label="Nachunternehmer"
              style="max-width:300px"
            >
              <option value="">– Nachunternehmer wählen –</option>
              {suppliers.map((x) => (
                <option value={x.id} selected={x.id === supplierId}>
                  {x.name} ({x.supplier_no})
                </option>
              ))}
            </select>
          )}
          {employeeId && to === 'ma' && <input type="hidden" name="mitarbeiter" value={employeeId} />}
          <noscript>
            <button class="btn sec sm">Übernehmen</button>
          </noscript>
        </form>

        <form
          method="post"
          action={`/uebergaben/${id}`}
          enctype="multipart/form-data"
          class="card"
          data-autosave
          data-version={String(h?.version ?? '')}
        >
          <input type="hidden" name="version" value={String(h?.version ?? '')} />
          <input type="hidden" name="kind" value={kind} />
          <input type="hidden" name="direction" value={direction} />
          <input type="hidden" name="site_id" value={siteId} />
          {rel && <input type="hidden" name="related_id" value={rel.id} />}
          {rel && (
            <p class="small mut" style="margin-top:0">
              Rückgabe zu {rel.number} vom {dateDe(rel.handover_date)} – Positionen übernommen, nicht
              Zurückgegebenes bitte entfernen.
            </p>
          )}
          <div class="grid">
            {to === 'ma' ? (
              <div>
                <label for="employee">Mitarbeiter/in *</label>
                <select id="employee" name="employee_id" required>
                  <option value="">– bitte wählen –</option>
                  {emps.map((e) => (
                    <option value={e.id} selected={e.id === employeeId}>
                      {e.last_name}, {e.first_name} ({e.personnel_no})
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <>
                <input type="hidden" name="supplier_id" value={supplierId} />
                <div>
                  <label for="recipient">Person beim Nachunternehmer *</label>
                  {!supplierId ? (
                    <p class="mut" style="margin:0">
                      Bitte oben zuerst den Nachunternehmer wählen.
                    </p>
                  ) : (
                    <select id="recipient" name="recipient_name" data-other="recipient-other">
                      <option value="">– bitte wählen –</option>
                      {contacts.map((p) => (
                        <option value={p.name} selected={p.name === recipientPerson}>
                          {p.name}
                          {p.role ? ` (${p.role})` : ''}
                        </option>
                      ))}
                      <option
                        value="__andere"
                        selected={!!recipientPerson && !contacts.some((p) => p.name === recipientPerson)}
                      >
                        andere Person …
                      </option>
                    </select>
                  )}
                </div>
                {supplierId && (
                  <div
                    id="recipient-other"
                    hidden={!recipientPerson || contacts.some((p) => p.name === recipientPerson)}
                  >
                    <label for="recipient-o">Name der Person</label>
                    <input
                      id="recipient-o"
                      name="recipient_other"
                      value={contacts.some((p) => p.name === recipientPerson) ? '' : recipientPerson}
                      placeholder="z. B. Vorarbeiter des Nachunternehmers"
                    />
                  </div>
                )}
              </>
            )}
            <div>
              <label for="date">Datum</label>
              <input
                id="date"
                type="date"
                name="handover_date"
                value={h?.handover_date ?? todayBerlin()}
                max={todayBerlin()}
                required
              />
            </div>
            <div>
              <label for="title">Titel</label>
              <input
                id="title"
                name="title"
                value={h?.title ?? preset?.title ?? ''}
                placeholder="wird sonst automatisch gesetzt"
              />
            </div>
          </div>
          <input type="hidden" name="issuer_name" value={h?.issuer_name ?? user.name} />

          {kind === 'kleidung' && (
            <>
              <h3>Arbeitskleidung</h3>
              <div class="tbl">
                <table>
                  <thead>
                    <tr>
                      <th>Artikel</th>
                      <th>Größe</th>
                      <th>Menge</th>
                    </tr>
                  </thead>
                  <tbody>
                    {freeRows.map((it: HandoverItem | null) => (
                      <tr>
                        <td>
                          <select name="item_article" aria-label="Artikel">
                            <option value="">–</option>
                            {articles.map((a) => (
                              <option
                                value={a.id}
                                selected={a.id === it?.article_id}
                                data-sizes={a.sizes.join('|')}
                              >
                                {a.name}
                                {a.is_ppe ? ' (PSA)' : ''}
                                {showPrice && ` · ${euro(a.unit_price_cents)}`}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <select name="item_size" aria-label="Größe" style="max-width:140px" data-nosearch>
                            <option value="">–</option>
                            {[
                              ...new Set([
                                ...(articles.find((a) => a.id === it?.article_id)?.sizes ?? []),
                                ...(it?.size ? [it.size] : []),
                              ]),
                            ].map((z) => (
                              <option value={z} selected={z === it?.size}>
                                {z}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <input
                            name="item_qty"
                            type="number"
                            min={1}
                            max={99}
                            value={String(it?.qty ?? 1)}
                            aria-label="Menge"
                            style="max-width:90px"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {direction === 'ausgabe' && (
                <label class="chk" style="margin-top:12px">
                  <input
                    type="checkbox"
                    name="wage_deduction"
                    value="1"
                    checked={h?.wage_deduction ?? false}
                  />
                  Lohnabzug bei Nichtrückgabe vereinbaren (nicht bei PSA)
                </label>
              )}
              <p class="small mut">
                PSA (Sicherheitsschuhe, Warnweste …) zahlt immer der Arbeitgeber (§ 3 Abs. 3 ArbSchG). Eine
                Verrechnung mit dem Lohn nur mit ausdrücklicher Vereinbarung und nur oberhalb der
                Pfändungsfreigrenze/des Mindestlohns.
              </p>
              <script dangerouslySetInnerHTML={{ __html: SIZE_JS }} />
            </>
          )}

          {kind === 'schluessel' && (
            <>
              <h3>Schlüssel {direction === 'rueckgabe' ? '(Rückgabe)' : ''}</h3>
              {!siteId && <p class="mut">Bitte oben zuerst das Objekt wählen.</p>}
              {siteId && !keys.length && (
                <p class="mut">
                  Für dieses Objekt sind keine Schlüssel erfasst – <a href="/schluessel">Schlüsselbuch</a>.
                </p>
              )}
              {keys.map((k) => {
                const blocked = direction === 'ausgabe' ? !!k.holder : !k.holder;
                return (
                  <label class="chk" style={blocked ? 'opacity:.55' : ''}>
                    <input
                      type="checkbox"
                      name="item_key"
                      value={k.id}
                      checked={chosen.has(k.id)}
                      disabled={blocked && !chosen.has(k.id)}
                    />
                    {k.key_no} – {k.description}{' '}
                    <span class="small mut">{k.holder ? `bei ${k.holder}` : 'im Büro/Tresor'}</span>
                  </label>
                );
              })}
            </>
          )}

          {kind === 'geraet' && (
            <>
              <h3>Geräte</h3>
              {!devices.length && (
                <p class="mut">
                  Keine Geräte erfasst – <a href="/geraete">Geräte &amp; Prüftermine</a>.
                </p>
              )}
              {devices.map((d) => (
                <label class="chk">
                  <input type="checkbox" name="item_device" value={d.id} checked={chosen.has(d.id)} />
                  {d.inventory_no} – {d.name}
                </label>
              ))}
            </>
          )}

          {kind === 'sonstiges' && (
            <>
              <h3>Gegenstände</h3>
              <div class="tbl">
                <table>
                  <thead>
                    <tr>
                      <th>Gegenstand</th>
                      <th>Größe/Nr.</th>
                      <th>Menge</th>
                    </tr>
                  </thead>
                  <tbody>
                    {freeRows.map((it: HandoverItem | null) => (
                      <tr>
                        <td>
                          <select name="item_pick" aria-label="Gegenstand" data-other-row>
                            <option value="">–</option>
                            <optgroup label="Gegenstände">
                              {objects.map((o) => (
                                <option value={o.name} selected={it?.label === o.name}>
                                  {o.name}
                                </option>
                              ))}
                            </optgroup>
                            {vehicles.length > 0 && (
                              <optgroup label="Fahrzeuge">
                                {vehicles.map((v) => (
                                  <option
                                    value={`Fahrzeug ${v.label}`}
                                    selected={it?.label === `Fahrzeug ${v.label}`}
                                  >
                                    {v.label}
                                  </option>
                                ))}
                              </optgroup>
                            )}
                            <option
                              value="__andere"
                              selected={!!it?.label && !objectNames.includes(it.label)}
                            >
                              anderer Gegenstand …
                            </option>
                          </select>
                          <input
                            name="item_label"
                            value={it?.label && !objectNames.includes(it.label) ? it.label : ''}
                            aria-label="anderer Gegenstand"
                            placeholder="Bezeichnung"
                            hidden={!(it?.label && !objectNames.includes(it.label))}
                            style="margin-top:6px"
                          />
                        </td>
                        <td>
                          <input
                            name="item_size"
                            value={it?.size ?? ''}
                            aria-label="Größe oder Nummer"
                            style="max-width:140px"
                          />
                        </td>
                        <td>
                          <input
                            name="item_qty"
                            type="number"
                            min={1}
                            value={String(it?.qty ?? 1)}
                            aria-label="Menge"
                            style="max-width:90px"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {kind === 'dokument' && (
            <>
              <h3>Dokument / Unterweisung</h3>
              <div class="grid">
                <div>
                  <label for="doc">
                    PDF (max. 20 MB){h?.document_name ? ` – vorhanden: ${h.document_name}` : ''}
                  </label>
                  <input id="doc" name="document" type="file" accept="application/pdf,.pdf" />
                </div>
              </div>
            </>
          )}
          <label for="body">
            {kind === 'dokument'
              ? 'Text (z. B. Inhalt der Unterweisung)'
              : 'Zusätzliche Erklärung (optional)'}
          </label>
          <textarea id="body" name="body_text" rows={kind === 'dokument' ? (preset ? 16 : 6) : 2}>
            {h?.body_text ?? preset?.body ?? ''}
          </textarea>
          <label for="note">Bemerkung (z. B. Zustand)</label>
          <input id="note" name="note" value={h?.note ?? ''} />
          <p class="small mut">Erklärung über der Unterschrift: „{declaration(kind, direction)}“</p>
          <script dangerouslySetInnerHTML={{ __html: OTHER_JS }} />
          <h3>Unterschrift</h3>
          <div class="chk">
            <input type="checkbox" id="papier" name="papier" value="1" data-reveal="#papier-felder" />
            <label for="papier">
              Unterschrift liegt schon vor (auf Papier unterschrieben) – nur hinterlegen
            </label>
          </div>
          <div id="papier-felder" hidden>
            <p class="small mut" style="margin:6px 0">
              Die Übergabe wird sofort abgeschlossen und gebucht (Bestand bzw. „hat erhalten“ beim
              Mitarbeiter), ohne Unterschrift am Handy. Den unterschriebenen Zettel hier als Scan/Foto
              anhängen – er landet in der Personalakte.
            </p>
            <label for="signed_scan">
              Scan / Foto des unterschriebenen Protokolls (optional, PDF oder Bild)
            </label>
            <input id="signed_scan" name="signed_scan" type="file" accept="application/pdf,.pdf,image/*" />
          </div>
          <div class="formfoot">
            <a
              class="btn sec"
              href={
                homeOf(c, {
                  employee_id: to === 'ma' ? employeeId : null,
                  supplier_id: to === 'nu' ? supplierId : null,
                  site_id: siteId,
                  kind,
                })[1]
              }
            >
              Zurück
            </a>
            <button class="btn">Speichern und zur Unterschrift</button>
          </div>
        </form>
        {h && (
          <div class="card actions">
            <a class="btn" href={`/uebergaben/${id}/unterschrift`}>
              Jetzt unterschreiben lassen
            </a>
            <a class="btn sec" href={`/uebergaben/${id}/protokoll.pdf`} target="_blank">
              PDF drucken
            </a>
            <form method="post" action={`/uebergaben/${id}/ohne-unterschrift`} style="margin:0">
              <input
                type="hidden"
                name="reason"
                value="Ausdruck auf Papier unterschrieben (Original in der Personalakte)"
              />
              <button
                class="btn sec sm"
                onclick="return confirm('Ausdruck wurde auf Papier unterschrieben? Dann wird jetzt gebucht und abgeschlossen.')"
              >
                Auf Papier unterschrieben
              </button>
            </form>
            <form
              method="post"
              action={`/uebergaben/${id}/ohne-unterschrift`}
              class="actions"
              style="margin:0"
            >
              <input
                name="reason"
                placeholder="Grund, falls ohne Unterschrift"
                required
                style="max-width:280px"
              />
              <button
                class="btn sec sm"
                onclick="return confirm('Ohne Unterschrift abschließen? Bestand/Schlüsselbuch werden gebucht.')"
              >
                Ohne Unterschrift abschließen
              </button>
            </form>
            <form method="post" action={`/uebergaben/${id}/loeschen`} style="margin:0 0 0 auto">
              <button class="btn sec sm" onclick="return confirm('Entwurf löschen?')">
                Entwurf löschen
              </button>
            </form>
          </div>
        )}
      </>,
    );
  });

  function detail(c: Context<AppEnv>, h: HandoverRow) {
    // Objektleitung sieht keine Preise/Werte
    const showPrice = c.get('user').role !== 'objektleitung';
    const total = showPrice
      ? h.items.reduce((s, i) => s + BigInt(i.unit_price_cents ?? 0) * BigInt(i.qty), 0n)
      : 0n;
    const canReturn =
      h.direction === 'ausgabe' && ['kleidung', 'schluessel', 'geraet', 'sonstiges'].includes(h.kind);
    return page(
      c,
      h.number,
      'inventar',
      <>
        <PageHead title={`${h.title}`} no={h.number} crumbs={[homeOf(c, h)]} />
        <div class="card">
          <p style="margin-top:0">
            <span class={`badge ${STATUS_CLASS[h.status]}`}>{HANDOVER_STATUS[h.status]}</span>{' '}
            <span class="badge kind">
              {h.direction === 'rueckgabe' ? 'Rückgabe' : 'Ausgabe'} · {HANDOVER_KIND[h.kind]}
            </span>
          </p>
          <dl class="kv">
            <dt>Empfänger</dt>
            <dd>
              {h.employee_id ? (
                <a href={`/personal/${h.employee_id}/uebergaben`}>{h.recipient_name}</a>
              ) : (
                h.recipient_name
              )}
            </dd>
            <dt>Datum</dt>
            <dd>{dateDe(h.handover_date)}</dd>
            {h.site_name && (
              <>
                <dt>Objekt</dt>
                <dd>
                  {h.site_name} ({h.site_no})
                </dd>
              </>
            )}
            {h.related_number && (
              <>
                <dt>zu Ausgabe</dt>
                <dd>
                  <a href={`/uebergaben/${h.related_id}`}>{h.related_number}</a>
                </dd>
              </>
            )}
            <dt>{h.status === 'unterschrieben' ? 'Unterschrieben' : 'Abgeschlossen'}</dt>
            <dd>
              {h.status === 'unterschrieben'
                ? `${h.signed_name}, ${berlin(h.signed_at!)} Uhr`
                : `ohne Unterschrift: ${h.no_signature_reason}`}
            </dd>
            {h.issuer_name && (
              <>
                <dt>Übergeben durch</dt>
                <dd>{h.issuer_name}</dd>
              </>
            )}
          </dl>
          {h.items.length > 0 && (
            <div class="tbl">
              <table>
                <thead>
                  <tr>
                    <th>Gegenstand</th>
                    <th>Größe</th>
                    <th class="r">Menge</th>
                    {total > 0n && <th class="r">Wert</th>}
                  </tr>
                </thead>
                <tbody>
                  {h.items.map((i) => (
                    <tr>
                      <td>
                        {i.label}
                        {i.ppe ? ' (PSA)' : ''}
                      </td>
                      <td>{i.size ?? ''}</td>
                      <td class="r">{i.qty}</td>
                      {total > 0n && (
                        <td class="r">
                          {showPrice ? euro(BigInt(i.unit_price_cents ?? 0) * BigInt(i.qty)) : ''}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {h.wage_deduction && <p class="small">{WAGE_DEDUCTION_TEXT}</p>}
          {h.body_text && <p style="white-space:pre-line">{h.body_text}</p>}
          {h.note && <p class="small mut">Bemerkung: {h.note}</p>}
          <div class="actions">
            <a class="btn" href={`/uebergaben/${h.id}/protokoll.pdf`} target="_blank">
              {h.status === 'ohne_unterschrift' ? 'Zum Unterschreiben drucken (PDF)' : 'Protokoll (PDF)'}
            </a>
            {h.status === 'ohne_unterschrift' && h.pdf_path && (
              <a class="btn sec" href={`/uebergaben/${h.id}/protokoll.pdf?archiv=1`} target="_blank">
                Archiviertes Protokoll
              </a>
            )}
            {canReturn && (
              <a class="btn sec" href={`/uebergaben/${randomUUID()}?zu=${h.id}`}>
                Rückgabe erfassen
              </a>
            )}
          </div>
          <p class="small mut">
            Abgeschlossen und unveränderbar. PDF write-once archiviert
            {h.pdf_sha256 ? ` (SHA-256 ${h.pdf_sha256.slice(0, 16)}…)` : ''}.
          </p>
        </div>
      </>,
    );
  }

  app.post(`/uebergaben/:id{${UUID}}`, async (c) => {
    const id = c.req.param('id');
    const cur = await load(c, id);
    const b = await c.req.parseBody({ all: true });
    const kind = (str(b, 'kind') ?? 'kleidung') as HandoverKind;
    const siteId = str(b, 'site_id');
    if (c.get('sites')) assertSite(c, siteId); // Objektleitung: nur eigene Objekte, Objekt Pflicht
    const employeeId = str(b, 'employee_id');
    if (employeeId && c.get('sites')) {
      const ok = (await employeesFor(c)).some((e) => e.id === employeeId);
      if (!ok) throw new BusinessError('Mitarbeiter/in ist keinem Ihrer Objekte zugeordnet');
    }
    const items: HandoverItem[] = [];
    if (kind === 'kleidung') {
      const a = arr(b, 'item_article');
      const s = arr(b, 'item_size');
      const q = arr(b, 'item_qty');
      a.forEach(
        (art, i) =>
          art && items.push({ label: '', article_id: art, size: s[i] ?? '', qty: Number(q[i] ?? 1) }),
      );
    } else if (kind === 'sonstiges') {
      const pick = arr(b, 'item_pick');
      const l = arr(b, 'item_label');
      const s = arr(b, 'item_size');
      const q = arr(b, 'item_qty');
      pick.forEach((p, i) => {
        const label = (p === '__andere' ? (l[i] ?? '') : p).trim();
        if (label) items.push({ label, size: s[i] ?? '', qty: Number(q[i] ?? 1) });
      });
    } else if (kind === 'schluessel') {
      for (const k of arr(b, 'item_key')) items.push({ label: '', key_id: k, qty: 1 });
    } else if (kind === 'geraet') {
      for (const d of arr(b, 'item_device')) items.push({ label: '', device_id: d, qty: 1 });
    }
    const file = b.document;
    const doc =
      file instanceof File && file.size > 0
        ? { name: file.name, data: new Uint8Array(await file.arrayBuffer()) }
        : null;
    const v = str(b, 'version');
    try {
      await saveHandover(
        deps,
        id,
        {
          kind,
          direction: str(b, 'direction') === 'rueckgabe' ? 'rueckgabe' : 'ausgabe',
          employeeId,
          supplierId: str(b, 'supplier_id'),
          recipientName:
            str(b, 'recipient_name') === '__andere' ? str(b, 'recipient_other') : str(b, 'recipient_name'),
          siteId,
          date: str(b, 'handover_date') ?? '',
          title: str(b, 'title'),
          items,
          bodyText: str(b, 'body_text'),
          wageDeduction: str(b, 'wage_deduction') === '1',
          relatedId: str(b, 'related_id') ?? cur?.related_id ?? null,
          note: str(b, 'note'),
          issuerName: str(b, 'issuer_name'),
          document: doc,
          version: v ? Number(v) : null,
        },
        c.get('actor'),
      );
    } catch (e) {
      if (e instanceof BusinessError) {
        const q = new URLSearchParams({ art: kind });
        if (str(b, 'supplier_id')) q.set('nachunternehmer', str(b, 'supplier_id')!);
        else if (employeeId) q.set('mitarbeiter', employeeId);
        if (siteId) q.set('objekt', siteId);
        if (str(b, 'related_id')) q.set('zu', str(b, 'related_id')!);
        return back(c, `/uebergaben/${id}?${q}`, { fehler: e.message });
      }
      throw e;
    }
    if (str(b, 'papier') === '1') {
      // Ahmed 27.10.: Unterschrift liegt schon auf Papier vor → nur hinterlegen (abschließen + buchen, Scan in die Akte)
      const scan = b.signed_scan;
      const hasScan = scan instanceof File && scan.size > 0;
      try {
        await closeHandoverWithoutSignature(
          deps,
          id,
          hasScan
            ? 'Auf Papier unterschrieben (Scan in der Personalakte)'
            : 'Auf Papier unterschrieben (Original in der Personalakte)',
          c.get('actor'),
        );
      } catch (e) {
        if (e instanceof BusinessError) return back(c, `/uebergaben/${id}`, { fehler: e.message });
        throw e;
      }
      if (hasScan) {
        const data = new Uint8Array(await scan.arrayBuffer());
        const h = await getHandover(sql, id);
        const target = h?.employee_id
          ? ({ type: 'employee', id: h.employee_id } as const)
          : h?.supplier_id
            ? ({ type: 'supplier', id: h.supplier_id } as const)
            : null;
        await storeFile(
          sql,
          filesCfg(),
          {
            id: uuidFrom(`uebergabe-scan:${id}`),
            name: `${h?.number ?? 'Uebergabe'}_unterschrieben${scan.name.match(/\.[a-z0-9]+$/i)?.[0] ?? ''}`,
            type: scan.type || 'application/octet-stream',
            data,
            link: target,
            category: target?.type === 'employee' ? scanCategory(kind) : 'Verträge',
          },
          c.get('actor'),
        );
      }
      return back(c, `/uebergaben/${id}`, {
        ok: hasScan
          ? 'Hinterlegt und gebucht – Scan liegt in der Akte.'
          : 'Hinterlegt und gebucht (auf Papier unterschrieben).',
      });
    }
    return back(c, `/uebergaben/${id}/unterschrift`, {
      ok: 'Gespeichert – bitte jetzt unterschreiben lassen.',
    });
  });

  app.post(`/uebergaben/:id{${UUID}}/loeschen`, async (c) => {
    const id = c.req.param('id');
    const h = await load(c, id);
    if (!h) return c.notFound();
    await deleteDraft(sql, id, c.get('actor'));
    return back(c, homeOf(c, h)[1], { ok: 'Entwurf gelöscht.' });
  });

  // ------------------------------------------------------------------ Unterschrift vor Ort
  app.get(`/uebergaben/:id{${UUID}}/unterschrift`, async (c) => {
    const id = c.req.param('id');
    const h = await load(c, id);
    if (!h) return c.notFound();
    if (h.status !== 'entwurf') return c.redirect(`/uebergaben/${id}`);
    const isReturn = h.direction === 'rueckgabe';
    return page(
      c,
      'Unterschrift',
      'inventar',
      <div style="max-width:720px;margin:0 auto">
        <h1 style="margin-bottom:6px">
          {isReturn ? 'Rückgabe' : 'Übergabe'} {HANDOVER_KIND[h.kind]} · {h.number}
        </h1>
        <p class="mut" style="margin-top:0">
          {h.recipient_name} · {dateDe(h.handover_date)} {h.site_name && `· ${h.site_name}`}
        </p>
        <div class="card" style="font-size:16px">
          {h.document_name && (
            <p style="margin-top:0">
              Dokument:{' '}
              <a href={`/uebergaben/${id}/protokoll.pdf`} target="_blank">
                {h.document_name} (öffnen)
              </a>
            </p>
          )}
          {h.items.map((i) => (
            <div>
              <b>{i.qty}×</b> {i.label}
              {i.size ? ` (${i.size})` : ''}
              {i.ppe ? ' – PSA' : ''}
            </div>
          ))}
          {h.body_text && <p style="white-space:pre-line">{h.body_text}</p>}
          <p>
            <b>{declaration(h.kind, h.direction)}</b>
          </p>
          {h.wage_deduction && <p class="small">{WAGE_DEDUCTION_TEXT}</p>}
        </div>
        <form method="post" action={`/uebergaben/${id}/unterschrift`} class="card">
          <label for="name">Name des Unterzeichners</label>
          <input
            id="name"
            name="name"
            required
            value={h.employee_id ? h.recipient_name : ''}
            style="font-size:18px;height:46px"
          />
          <label style="margin-top:14px">Unterschrift</label>
          <canvas
            id="sig"
            style="width:100%;height:200px;border:1.5px dashed var(--line-2);border-radius:var(--r);background:#fff;touch-action:none;display:block"
          ></canvas>
          <input type="hidden" id="sig-png" name="png" />
          <div class="actions">
            <button type="button" class="btn sec sm" id="sig-clear">
              Löschen
            </button>
            <span class="small" id="sig-hint" style="color:var(--err)" hidden>
              Bitte im Feld unterschreiben.
            </span>
          </div>
          <p class="small mut">
            Das Protokoll wird danach als PDF unveränderbar gespeichert
            {h.kind === 'kleidung' ? ', der Bestand wird gebucht' : ''}
            {h.kind === 'schluessel' ? ', das Schlüsselbuch wird gebucht' : ''}.
          </p>
          <div class="formfoot">
            <a class="btn sec" href={`/uebergaben/${id}`}>
              Zurück
            </a>
            <button class="btn">Unterschreiben</button>
          </div>
        </form>
        <script dangerouslySetInnerHTML={{ __html: SIGN_JS }} />
      </div>,
    );
  });

  app.post(`/uebergaben/:id{${UUID}}/unterschrift`, async (c) => {
    const id = c.req.param('id');
    if (!(await load(c, id))) return c.notFound();
    const b = await c.req.parseBody();
    const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(b.png ?? ''));
    if (!m) throw new BusinessError('Unterschrift fehlt – bitte im Feld unterschreiben');
    try {
      await signHandover(
        deps,
        id,
        { name: String(b.name ?? ''), png: new Uint8Array(Buffer.from(m[1]!, 'base64')) },
        c.get('actor'),
      );
    } catch (e) {
      if (e instanceof BusinessError) return back(c, `/uebergaben/${id}`, { fehler: e.message });
      throw e;
    }
    return back(c, `/uebergaben/${id}`, { ok: 'Unterschrieben. Das Protokoll ist gespeichert.' });
  });

  app.post(`/uebergaben/:id{${UUID}}/ohne-unterschrift`, async (c) => {
    const id = c.req.param('id');
    if (!(await load(c, id))) return c.notFound();
    const b = await c.req.parseBody();
    try {
      await closeHandoverWithoutSignature(deps, id, String(b.reason ?? ''), c.get('actor'));
    } catch (e) {
      if (e instanceof BusinessError) return back(c, `/uebergaben/${id}`, { fehler: e.message });
      throw e;
    }
    return back(c, `/uebergaben/${id}`, { ok: 'Ohne Unterschrift abgeschlossen.' });
  });

  app.get(`/uebergaben/:id{${UUID}}/protokoll.pdf`, async (c) => {
    const id = c.req.param('id');
    const h = await load(c, id);
    if (!h) return c.notFound();
    const pdf =
      c.req.query('archiv') === '1' && h.pdf_path
        ? await deps.archive.get(h.pdf_path)
        : await handoverPdf(deps, id);
    return new Response(pdf, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="Protokoll_${h.number}.pdf"`,
        'Cache-Control': 'private, no-cache',
      },
    });
  });

  // Empfangsbestätigung aus dem aktuellen Stand – nur Druck, keine Buchung (Ahmed 01.12.)
  app.get(`/personal/:id{${UUID}}/uebergaben/bestaetigung/:part{kleidung|schluessel|alles}`, async (c) => {
    const id = c.req.param('id');
    const part = c.req.param('part') as EquipmentPart;
    const ret = `/personal/${id}/uebergaben${part === 'alles' ? '' : `/${part}`}`;
    if (c.get('sites') !== null) {
      const [ok] = await sql`
        select 1 from app.employee_sites where employee_id = ${id} and site_id = any(${c.get('sites') ?? []}::uuid[])
        union select 1 from app.shift_plans where employee_id = ${id} and site_id = any(${c.get('sites') ?? []}::uuid[])
        limit 1`;
      if (!ok) return c.notFound();
    }
    try {
      const { pdf, name } = await equipmentPdf(sql, id, part, c.req.query('datum'));
      return new Response(pdf, {
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `inline; filename="${name}"`,
          'Cache-Control': 'private, no-cache',
        },
      });
    } catch (e) {
      if (e instanceof BusinessError) return back(c, ret, { fehler: e.message });
      throw e;
    }
  });

  // ------------------------------------------------------------------ Mitarbeiter: Reiter „Übergaben“
  type Emp = { id: string; first_name: string; last_name: string; personnel_no: string };
  /** Unterseiten unter Mitarbeiter → Übergaben (Ahmed 27.10.): Übersicht · Schlüssel · Arbeitskleidung · Unterweisung. */
  const EQ_TABS = [
    ['', 'Übersicht'],
    ['schluessel', 'Schlüssel'],
    ['kleidung', 'Arbeitskleidung'],
    ['unterweisung', 'Unterweisung'],
  ] as const;
  type EqTab = (typeof EQ_TABS)[number][0];
  async function eqShell(c: Context<AppEnv>, active: EqTab, body: (e: Emp) => Promise<unknown>) {
    return shells.employee!(c, 'uebergaben', async (e) => {
      const [held, nn, signs] = await Promise.all([
        holdings(sql, e.id),
        sql<{ d: string[] }[]>`select docs_not_needed as d from app.employees where id = ${e.id}`,
        sql<{ open: number; done: number }[]>`
          select count(*) filter (where r.status = 'offen')::int as open,
                 count(*) filter (where r.status = 'unterschrieben')::int as done
            from app.sign_requests r join app.sign_documents d on d.id = r.document_id
           where r.employee_id = ${e.id} and d.category = 'unterweisung'`,
      ]);
      const notNeeded = nn[0]?.d ?? [];
      const counts: Record<EqTab, string> = {
        '': '',
        schluessel: held.keys.length ? String(held.keys.length) : notNeeded.includes('Schlüssel') ? '–' : '0',
        kleidung: held.clothing.length
          ? String(held.clothing.reduce((a, x) => a + x.qty, 0))
          : notNeeded.includes('Arbeitskleidung')
            ? '–'
            : '0',
        unterweisung: signs[0]?.open ? `${signs[0].open} offen` : String(signs[0]?.done ?? 0),
      };
      const exit = (e as { exit_date?: string | null }).exit_date;
      const hasAny = held.keys.length > 0 || held.clothing.length > 0 || held.devices.length > 0;
      return (
        <>
          <div class="chips" style="margin:0 0 12px">
            {EQ_TABS.map(([k, l]) => (
              <a class={k === active ? 'on' : ''} href={`/personal/${e.id}/uebergaben${k ? '/' + k : ''}`}>
                {l}
                {counts[k] && <span class="n">{counts[k]}</span>}
              </a>
            ))}
          </div>
          {exit && hasAny && (
            <p class={`flash ${exit <= todayBerlin() ? 'err' : 'warn'}`}>
              <b>
                {exit <= todayBerlin() ? 'Ausgetreten am' : 'Austritt am'} {dateDe(exit)}
              </b>{' '}
              – noch nicht zurückgegeben:{' '}
              {[
                held.keys.length ? `${held.keys.length} Schlüssel` : '',
                held.clothing.length
                  ? `${held.clothing.reduce((a, x) => a + x.qty, 0)} Teile Arbeitskleidung`
                  : '',
                held.devices.length ? `${held.devices.length} Gerät(e)` : '',
              ]
                .filter(Boolean)
                .join(', ')}
              . Büro und Objektleitung bekommen dazu eine Aufgabe.
            </p>
          )}
          {(await body(e)) as never}
        </>
      );
    });
  }
  /** „Nicht nötig“ / „wieder Pflicht“ für Schlüssel, Arbeitskleidung, Unterweisung (Pflichtunterlagen). */
  const NeedToggle: FC<{ e: Emp; doc: string; off: boolean; back: string }> = ({ e, doc, off, back: to }) => (
    <form method="post" action={`/personal/${e.id}/unterlage-noetig`} style="display:inline">
      <input type="hidden" name="unterlage" value={doc} />
      <input type="hidden" name="noetig" value={off ? '1' : '0'} />
      <input type="hidden" name="zurueck" value={to} />
      <button class="btn sm ghost">
        {off ? `${doc}: wieder als Pflicht führen` : `${doc} für diese Person nicht nötig`}
      </button>
    </form>
  );
  const notNeededOf = async (id: string) =>
    (await sql<{ d: string[] }[]>`select docs_not_needed as d from app.employees where id = ${id}`)[0]?.d ??
    [];
  /** Dateien der Personalakte einer Kategorie (aktuelle) + Hochladen. */
  async function DocsOf(e: Emp, category: string, title: string) {
    const files = (await listFiles(sql, { type: 'employee', id: e.id })).filter(
      (f) => !f.archived_at && employeeDocCategory(f.category) === category,
    );
    return (
      <div class="card">
        <h3 style="margin-top:0">
          {title} <span class="mut small">({files.length})</span>
        </h3>
        <FileArea
          link={{ type: 'employee', id: e.id }}
          files={files}
          category={category}
          title="Unterschriebenes Protokoll / Scan hierher ziehen"
          hint={`Wird in der Personalakte unter „${category}“ abgelegt (unveränderbar).`}
          maxBytes={deps.env.UPLOAD_MAX_BYTES}
        />
      </div>
    );
  }

  app.get(`/personal/:id{${UUID}}/uebergaben`, (c) =>
    eqShell(c, '', async (e) => {
      const [held, rows] = await Promise.all([
        holdings(sql, e.id),
        listHandovers(sql, { scope: null, employeeId: e.id }),
      ]);
      const other = rows.filter(
        (r) => r.kind !== 'kleidung' && r.kind !== 'dokument' && r.kind !== 'schluessel',
      );
      return (
        <>
          <div class="card">
            <h3 style="margin-top:0">
              Derzeit bei {e.first_name} {e.last_name}
            </h3>
            {!held.keys.length && !held.clothing.length && !held.devices.length && (
              <p class="mut">Nichts ausgegeben.</p>
            )}
            {held.keys.length > 0 && (
              <p style="margin:4px 0">
                <a href={`/personal/${e.id}/uebergaben/schluessel`}>
                  <b>{held.keys.length} Schlüssel</b>
                </a>
                : {held.keys.map((k) => `${k.key_no} (${k.site_name})`).join(', ')}
              </p>
            )}
            {held.clothing.length > 0 && (
              <p style="margin:4px 0">
                <a href={`/personal/${e.id}/uebergaben/kleidung`}>
                  <b>Arbeitskleidung</b>
                </a>
                : {held.clothing.map((k) => `${k.qty}× ${k.name}${k.size ? ` (${k.size})` : ''}`).join(', ')}
              </p>
            )}
            {held.devices.map((d) => (
              <p style="margin:4px 0">Gerät {d.label}</p>
            ))}
            {(held.keys.length > 0 || held.clothing.length > 0 || held.devices.length > 0) && (
              <div class="actions">
                <a class="btn sec" href={`/personal/${e.id}/uebergaben/bestaetigung/alles`} target="_blank">
                  Alles als Empfangsbestätigung drucken (PDF)
                </a>
              </div>
            )}
          </div>
          <div class="card">
            <h3 style="margin-top:0">Geräte & Sonstiges</h3>
            <div class="actions" style="margin-top:0">
              {NEW_KINDS.filter((k) => k !== 'kleidung' && k !== 'dokument').map((k) => (
                <a class="btn sm" href={`/uebergaben/${randomUUID()}?art=${k}&an=ma&mitarbeiter=${e.id}`}>
                  + {HANDOVER_KIND[k]}
                </a>
              ))}
            </div>
            {other.length ? <HandoverTable rows={other} /> : <p class="mut">Keine.</p>}
          </div>
          {rows.length > other.length && (
            <details class="card">
              <summary>Alle Übergaben ({rows.length})</summary>
              <HandoverTable rows={rows} />
            </details>
          )}
        </>
      );
    }),
  );

  app.get(`/personal/:id{${UUID}}/uebergaben/schluessel`, (c) =>
    eqShell(c, 'schluessel', async (e) => {
      const here = `/personal/${e.id}/uebergaben/schluessel`;
      const scope = c.get('sites');
      const [keysNow, protocols, notNeeded, free, log] = await Promise.all([
        heldKeys(sql, e.id),
        listKeyProtocols(sql, e.id),
        notNeededOf(e.id),
        sql<
          {
            id: string;
            key_no: string;
            description: string;
            site_name: string;
            site_no: string;
            mine: boolean;
            box_slot: string | null;
            key_mark: string | null;
          }[]
        >`
          select k.id, k.key_no, k.description, s.name as site_name, s.site_no, k.box_slot, k.key_mark,
                 (exists (select 1 from app.employee_sites es where es.employee_id = ${e.id} and es.site_id = s.id)
                  or exists (select 1 from app.shift_plans p where p.employee_id = ${e.id} and p.site_id = s.id
                               and (p.valid_until is null or p.valid_until >= current_date))) as mine
            from app.keys k join app.sites s on s.id = k.site_id
           where k.deleted_at is null and k.holder_employee_id is null and k.holder_supplier_id is null
             and k.lost_at is null
             and (${scope === null} or s.id = any(${scope ?? []}::uuid[]))
           order by mine desc, s.name, k.key_no`,
        sql<
          {
            at: string;
            action: string;
            key_no: string;
            site_name: string;
            created_by: string;
            note: string | null;
          }[]
        >`
          select l.at::text, l.action::text, k.key_no, s.name as site_name, l.created_by, l.note
            from app.key_log l join app.keys k on k.id = l.key_id join app.sites s on s.id = k.site_id
           where l.employee_id = ${e.id} order by l.at desc, l.created_at desc limit 50`,
      ]);
      const off = notNeeded.includes('Schlüssel');
      return (
        <>
          <div class="card">
            <h3 style="margin-top:0">
              Schlüssel bei {e.first_name} {e.last_name} ({keysNow.length})
            </h3>
            {keysNow.length ? (
              <div class="tbl">
                <table class="keep">
                  <thead>
                    <tr>
                      <th>Schlüssel-Nr.</th>
                      <th>Objekt</th>
                      <th>Art / Kennung</th>
                      <th class="r">Anzahl</th>
                      <th>seit</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {keysNow.map((k) => (
                      <tr>
                        <td>
                          <a href={`/schluessel/${k.key_id}`}>{k.key_no}</a>
                        </td>
                        <td>
                          {k.site_name} <span class="small mut">{k.site_no}</span>
                        </td>
                        <td>
                          {k.parts ? `Schlüsselbund: ${k.description}` : k.description}
                          {k.parts && (
                            <div class="small mut">
                              {k.parts.map((x) => (
                                <div>
                                  – {x.mark ? `Nr. ${x.mark}: ` : ''}
                                  {x.desc}
                                  {x.qty > 1 ? ` (${x.qty}×)` : ''}
                                </div>
                              ))}
                            </div>
                          )}
                        </td>
                        <td class="r">{k.quantity}</td>
                        <td>{k.issued_at ? dateDe(k.issued_at) : '–'}</td>
                        <td style="white-space:nowrap">
                          <form
                            method="post"
                            action={`/schluessel/${k.key_id}/buchen`}
                            style="display:inline"
                          >
                            <input type="hidden" name="action" value="rueckgabe" />
                            <input type="hidden" name="back" value={here} />
                            <button
                              class="btn sm sec"
                              data-confirm={`Rückgabe von ${k.key_no} heute buchen?`}
                            >
                              Rückgabe
                            </button>
                          </form>{' '}
                          <form
                            method="post"
                            action={`/schluessel/${k.key_id}/buchen`}
                            style="display:inline"
                          >
                            <input type="hidden" name="action" value="verlust" />
                            <input type="hidden" name="back" value={here} />
                            <button class="btn sm ghost" data-confirm={`${k.key_no} als verloren melden?`}>
                              verloren
                            </button>
                          </form>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p class="mut">Laut Schlüsselbuch keine Schlüssel.</p>
            )}
            <div class="actions">
              {keysNow.length > 0 && (
                <a
                  class="btn sec"
                  href={`/personal/${e.id}/uebergaben/bestaetigung/schluessel`}
                  target="_blank"
                >
                  Empfangsbestätigung drucken (PDF)
                </a>
              )}
              {keysNow.length > 1 && (
                <a class="btn sec" href={`/schluessel?bei=e:${e.id}`} data-nodlg>
                  Alle an andere Person übergeben
                </a>
              )}
              {!keysNow.length && <NeedToggle e={e} doc="Schlüssel" off={off} back={here} />}
            </div>
          </div>
          <form
            method="post"
            class="card"
            id="ausgeben"
            onsubmit="this.action='/schluessel/'+this.key.value+'/buchen'"
          >
            <h3 style="margin-top:0">Schlüssel ausgeben</h3>
            <input type="hidden" name="action" value="ausgabe" />
            <input type="hidden" name="employee_id" value={e.id} />
            <input type="hidden" name="back" value={here} />
            {free.length ? (
              <div class="grid">
                <div>
                  <label for="key">Schlüssel (im Büro)</label>
                  <select id="key" name="key" required>
                    <option value="">– bitte wählen –</option>
                    {free.some((k) => k.mine) && (
                      <optgroup label="Objekte der Person">
                        {free
                          .filter((k) => k.mine)
                          .map((k) => (
                            <option value={k.id}>
                              {k.key_no} · {k.site_name} · {k.description}
                              {k.key_mark ? ` · Nr. ${k.key_mark}` : ''}
                              {k.box_slot ? ` · Kasten ${k.box_slot}` : ''}
                            </option>
                          ))}
                      </optgroup>
                    )}
                    <optgroup label="Weitere Objekte">
                      {free
                        .filter((k) => !k.mine)
                        .map((k) => (
                          <option value={k.id}>
                            {k.key_no} · {k.site_name} · {k.description}
                            {k.key_mark ? ` · Nr. ${k.key_mark}` : ''}
                            {k.box_slot ? ` · Kasten ${k.box_slot}` : ''}
                          </option>
                        ))}
                    </optgroup>
                  </select>
                </div>
                <div>
                  <label for="k-at">Ausgabe am</label>
                  <input id="k-at" type="date" name="at" value={todayBerlin()} />
                </div>
              </div>
            ) : (
              <p class="mut">Kein freier Schlüssel im Schlüsselbuch.</p>
            )}
            <div class="formfoot">
              <a
                class="btn sec"
                href={`/schluessel/neu?mitarbeiter=${e.id}&zurueck=${encodeURIComponent(here)}`}
              >
                + Neuen Schlüssel anlegen und ausgeben
              </a>
              {free.length > 0 && (
                <button class="btn" data-noback>
                  Ausgeben
                </button>
              )}
            </div>
          </form>
          <div class="card" id="schluesselprotokoll">
            <h3 style="margin-top:0">Schlüsselprotokoll erstellen (Ausgabe oder Rückgabe)</h3>
            {keysNow.length ? (
              <form method="post" action={`/personal/${e.id}/schluesselprotokolle`}>
                <input type="hidden" name="form_id" value={randomUUID()} />
                <p class="small mut" style="margin-top:0">
                  Aktuelle Liste laut Schlüsselbuch – Schlüssel abwählen, die nicht auf das Protokoll sollen.
                  Ausgabe und Rückgabe sind getrennte Protokolle mit eigener Unterschrift. Jeder Stand wird
                  unten gespeichert und ist dort einsehbar.
                </p>
                <div class="tbl">
                  <table class="keep">
                    <thead>
                      <tr>
                        <th style="width:28px" aria-label="Auswahl"></th>
                        <th>Objekt</th>
                        <th>Art / Kennung</th>
                        <th class="r">Anzahl</th>
                        <th>Schlüssel-Nr.</th>
                        <th>seit</th>
                      </tr>
                    </thead>
                    <tbody>
                      {keysNow.map((k) => (
                        <tr>
                          <td>
                            <input
                              type="checkbox"
                              name="key"
                              value={k.key_id}
                              checked
                              aria-label={k.key_no}
                            />
                          </td>
                          <td>
                            {k.site_name} <span class="small mut">{k.site_no}</span>
                          </td>
                          <td>{k.description}</td>
                          <td class="r">{k.quantity}</td>
                          <td>{k.key_no}</td>
                          <td>{k.issued_at ? dateDe(k.issued_at) : '–'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:10px">
                  <label for="sp-datum">Datum</label>
                  <input id="sp-datum" type="date" name="datum" value={todayBerlin()} />
                  <button class="btn" name="art" value="ausgabe">
                    Übergabeprotokoll (PDF)
                  </button>
                  <button
                    class="btn sec"
                    name="art"
                    value="rueckgabe"
                    data-confirm="Rückgabeprotokoll für die angehakten Schlüssel erstellen?"
                  >
                    Rückgabeprotokoll (PDF)
                  </button>
                  <span class="chk">
                    <input type="checkbox" id="sp-buchen" name="buchen" value="1" checked />
                    <label for="sp-buchen">bei Rückgabe gleich im Schlüsselbuch zurückbuchen</label>
                  </span>
                </div>
              </form>
            ) : (
              <p class="mut">
                Laut Schlüsselbuch hat {e.first_name} {e.last_name} keine Schlüssel. Erst Schlüssel ausgeben
                (oben) oder ein vorhandenes Protokoll einlesen.
              </p>
            )}
            {protocols.length > 0 && (
              <details open={protocols.length <= 5} style="margin-top:12px">
                <summary>Erstellte Protokolle ({protocols.length}) – gespeicherte Stände</summary>
                <div class="tbl">
                  <table class="keep">
                    <thead>
                      <tr>
                        <th>Nr.</th>
                        <th>Art</th>
                        <th>Datum</th>
                        <th class="r">Schlüssel</th>
                        <th>erstellt</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {protocols.map((p, i) => (
                        <tr>
                          <td>
                            <b>{p.protocol_no}</b>
                          </td>
                          <td>
                            {p.kind === 'rueckgabe' ? 'Rückgabe' : 'Übergabe'}
                            {i === 0 && (
                              <span class="tag ok" style="margin-left:6px">
                                aktuell
                              </span>
                            )}
                          </td>
                          <td>{dateDe(p.protocol_date)}</td>
                          <td class="r">{p.items.length}</td>
                          <td class="small mut">
                            {berlin(p.created_at)} · {p.created_by}
                          </td>
                          <td>
                            <a
                              class="btn sm sec"
                              href={`/personal/${e.id}/schluesselprotokolle/${p.id}/pdf`}
                              target="_blank"
                            >
                              PDF
                            </a>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            )}
          </div>
          <form
            method="post"
            action={protoBase(e.id)}
            enctype="multipart/form-data"
            class="card"
            style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"
          >
            <b>Schlüsselprotokoll (Word) einlesen</b>
            <input type="file" name="datei" accept=".docx" required aria-label="Schlüsselprotokoll" />
            <button class="btn sm">Prüfen</button>
            <span class="small mut">
              Schlüssel kommen ins Schlüsselbuch beim Objekt, das Protokoll zum Mitarbeiter und zu den
              Objekten.
            </span>
          </form>
          {await DocsOf(e, 'Schlüssel', 'Unterschriebene Schlüsselprotokolle')}
          {log.length > 0 && (
            <details class="card">
              <summary>Verlauf im Schlüsselbuch ({log.length})</summary>
              <ul class="small">
                {log.map((l) => (
                  <li>
                    {dateDe(l.at)} ·{' '}
                    {{
                      ausgabe: 'Ausgabe',
                      rueckgabe: 'Rückgabe',
                      verlust: 'Verlust',
                      gefunden: 'Wiedergefunden',
                    }[l.action] ?? l.action}{' '}
                    {l.key_no} ({l.site_name}) · {l.created_by}
                    {l.note ? ` · ${l.note}` : ''}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      );
    }),
  );

  app.get(`/personal/:id{${UUID}}/uebergaben/kleidung`, (c) =>
    eqShell(c, 'kleidung', async (e) => {
      const here = `/personal/${e.id}/uebergaben/kleidung`;
      const [held, rows, notNeeded] = await Promise.all([
        holdings(sql, e.id),
        listHandovers(sql, { scope: null, employeeId: e.id }),
        notNeededOf(e.id),
      ]);
      const mine = rows.filter((r) => r.kind === 'kleidung');
      const total = held.clothing.reduce((a, k) => a + k.unit_price_cents * BigInt(k.qty), 0n);
      const off = notNeeded.includes('Arbeitskleidung');
      return (
        <>
          <div class="card">
            <h3 style="margin-top:0">
              Arbeitskleidung bei {e.first_name} {e.last_name}
            </h3>
            {held.clothing.length ? (
              <div class="tbl">
                <table class="keep">
                  <thead>
                    <tr>
                      <th>Artikel</th>
                      <th>Größe</th>
                      <th class="r">Anzahl</th>
                      <th class="r">Wert</th>
                    </tr>
                  </thead>
                  <tbody>
                    {held.clothing.map((k) => (
                      <tr>
                        <td>{k.name}</td>
                        <td>{k.size || '–'}</td>
                        <td class="r">{k.qty}</td>
                        <td class="r">{euro(k.unit_price_cents * BigInt(k.qty))}</td>
                      </tr>
                    ))}
                    <tr>
                      <td colSpan={3}>
                        <b>Summe</b>
                      </td>
                      <td class="r">
                        <b>{euro(total)}</b>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            ) : (
              <p class="mut">Keine Arbeitskleidung ausgegeben.</p>
            )}
            <div class="actions">
              <a class="btn" href={`/uebergaben/${randomUUID()}?art=kleidung&an=ma&mitarbeiter=${e.id}`}>
                + Arbeitskleidung ausgeben
              </a>
              {held.clothing.length > 0 && (
                <a
                  class="btn sec"
                  href={`/personal/${e.id}/uebergaben/bestaetigung/kleidung`}
                  target="_blank"
                >
                  Empfangsbestätigung drucken (PDF)
                </a>
              )}
              {held.clothing.length > 0 && (
                <a
                  class="btn sec"
                  href={`/uebergaben/${randomUUID()}?art=kleidung&an=ma&richtung=rueckgabe&mitarbeiter=${e.id}`}
                >
                  Rückgabe erfassen
                </a>
              )}
              {!held.clothing.length && <NeedToggle e={e} doc="Arbeitskleidung" off={off} back={here} />}
            </div>
            <p class="small mut">
              Ausgabe und Rückgabe am Handy/Tablet unterschreiben lassen – oder „Unterschrift liegt schon vor“
              ankreuzen und den Zettel als Scan anhängen. Schutzkleidung (PSA) zahlt der Arbeitgeber, kein
              Lohnabzug.
            </p>
          </div>
          <div class="card">
            <h3 style="margin-top:0">Übergaben Arbeitskleidung ({mine.length})</h3>
            {mine.length ? <HandoverTable rows={mine} /> : <p class="mut">Noch keine.</p>}
          </div>
          {await DocsOf(e, 'Arbeitskleidung', 'Unterschriebene Protokolle (Papier/Scan)')}
        </>
      );
    }),
  );

  app.get(`/personal/:id{${UUID}}/uebergaben/unterweisung`, (c) =>
    eqShell(c, 'unterweisung', async (e) => {
      const here = `/personal/${e.id}/uebergaben/unterweisung`;
      const [reqs, rows, notNeeded] = await Promise.all([
        requestsForEmployee(sql, e.id),
        listHandovers(sql, { scope: null, employeeId: e.id }),
        notNeededOf(e.id),
      ]);
      const docs = rows.filter((r) => r.kind === 'dokument');
      const off = notNeeded.includes('Unterweisung');
      const office = canAccess(c.get('user').role, '/personal/dokumente');
      return (
        <>
          <div class="card">
            <h3 style="margin-top:0">Unterweisungen in der App ({reqs.length})</h3>
            {reqs.length ? (
              <div class="tbl">
                <table class="keep">
                  <thead>
                    <tr>
                      <th>Dokument</th>
                      <th>freigegeben</th>
                      <th>Frist</th>
                      <th>Status</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {reqs.map((r) => (
                      <tr>
                        <td>
                          {office ? <a href={`/personal/dokumente/${r.document_id}`}>{r.title}</a> : r.title}
                        </td>
                        <td>{berlin(r.created_at)}</td>
                        <td>{r.due_date ? dateDe(r.due_date) : '–'}</td>
                        <td>
                          {r.status === 'unterschrieben' ? (
                            <span class="badge ok">
                              unterschrieben {r.signed_at ? berlin(r.signed_at) : ''}
                            </span>
                          ) : (
                            <span
                              class={`badge ${r.due_date && r.due_date < todayBerlin() ? 'err' : 'warn'}`}
                            >
                              offen
                            </span>
                          )}
                        </td>
                        <td>
                          {r.status === 'unterschrieben' && office && (
                            <a
                              class="btn sm sec"
                              href={`/personal/dokumente/nachweis/${r.id}/nachweis.pdf`}
                              target="_blank"
                            >
                              Nachweis
                            </a>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p class="mut">Noch keine Unterweisung zugewiesen.</p>
            )}
            <div class="actions">
              {office && (
                <a class="btn" href={`/personal/dokumente?mitarbeiter=${e.id}#neu`}>
                  + Unterweisung zum Unterschreiben zuweisen
                </a>
              )}
              <a class="btn sec" href={`/uebergaben/${randomUUID()}?art=dokument&an=ma&mitarbeiter=${e.id}`}>
                + Unterweisung vor Ort unterschreiben lassen
              </a>
              {!reqs.some((r) => r.status === 'unterschrieben') && (
                <NeedToggle e={e} doc="Unterweisung" off={off} back={here} />
              )}
            </div>
            <p class="small mut">
              Unterweisung jährlich und bei neuen Tätigkeiten (§ 12 ArbSchG). In der App erscheint sie beim
              Öffnen zum Lesen und Unterschreiben; vor Ort über „Unterschreiben lassen“ am Handy/Tablet oder
              auf Papier (Scan unten).
            </p>
          </div>
          {docs.length > 0 && (
            <div class="card">
              <h3 style="margin-top:0">Unterweisungen vor Ort ({docs.length})</h3>
              <HandoverTable rows={docs} />
            </div>
          )}
          {await DocsOf(e, 'Unterweisung', 'Unterschriebene Unterweisungen (Papier/Scan)')}
        </>
      );
    }),
  );

  // ------------------------------------------------------------------ Schlüsselprotokoll (Word) einlesen
  const filesCfg = () => ({ dir: deps.env.FILES_DIR, maxBytes: deps.env.UPLOAD_MAX_BYTES });
  const protoBase = (id: string) => `/personal/${id}/schluesselprotokoll`;
  const assertProtoAccess = (c: Context<AppEnv>, employeeId: string) => {
    if (!canAccess(c.get('user').role, `/personal/${employeeId}/uebergaben`))
      throw new BusinessError('Keine Berechtigung');
  };
  const loadProto = async (fileId: string) => {
    const [f] = await sql<FileRow[]>`select * from app.files where id = ${fileId} and status = 'complete'`;
    if (!f) throw new BusinessError('Datei nicht gefunden – bitte erneut hochladen');
    return { f, data: new Uint8Array(await readFile(filePath(filesCfg(), f))) };
  };

  app.post(`/personal/:id{${UUID}}/schluesselprotokoll`, async (c) => {
    const id = c.req.param('id');
    assertProtoAccess(c, id);
    const b = await c.req.parseBody();
    const f = b.datei;
    if (!(f instanceof File) || !f.size)
      return back(c, `/personal/${id}/uebergaben`, { fehler: 'Bitte die Word-Datei wählen' });
    const data = new Uint8Array(await f.arrayBuffer());
    try {
      parseKeyProtocol(data);
    } catch (e) {
      if (e instanceof BusinessError) return back(c, `/personal/${id}/uebergaben`, { fehler: e.message });
      throw e;
    }
    // Feste ID aus Mitarbeiter + Inhalt → dieselbe Datei zweimal hochladen = eine Datei
    const fileId = uuidFrom(`schluesselprotokoll:${id}:${createHash('sha256').update(data).digest('hex')}`);
    await storeFile(
      sql,
      filesCfg(),
      {
        id: fileId,
        name: f.name || 'Schluesseluebergabeprotokoll.docx',
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        data,
        link: null,
        category: null,
      },
      c.get('actor'),
    );
    return c.redirect(`${protoBase(id)}/${fileId}`, 303);
  });

  app.get(`/personal/:id{${UUID}}/schluesselprotokoll/:file{${UUID}}`, async (c) => {
    const id = c.req.param('id');
    assertProtoAccess(c, id);
    const { f, data } = await loadProto(c.req.param('file'));
    const plan = await planKeyProtocol(sql, parseKeyProtocol(data), id, c.get('sites'));
    const e = plan.employee;
    if (!e) return c.notFound();
    const pnrWrong = plan.proto.personnelNo && e.personnel_no && plan.proto.personnelNo !== e.personnel_no;
    const takeable = plan.rows.filter((r) => r.status === 'neu' || r.status === 'vorhanden').length;
    const [linked] =
      await sql`select 1 from app.file_links where file_id = ${f.id} and entity_type = 'employee'
                                 and entity_id = ${id}`;
    const STATUS: Record<string, [string, string]> = {
      neu: ['ok', 'neu anlegen + ausgeben'],
      vorhanden: ['info', 'vorhanden – ausgeben'],
      schon_bei_ihm: ['mut', 'schon ausgegeben'],
      bei_anderem: ['err', 'bei jemand anderem'],
      verloren: ['err', 'als verloren gemeldet'],
      kein_objekt: ['err', 'Objekt fehlt'],
    };
    return page(
      c,
      'Schlüsselprotokoll einlesen',
      'personal',
      <>
        <PageHead
          title="Schlüsselprotokoll einlesen"
          crumbs={[
            ['Mitarbeiter', '/personal'],
            [e.name, `/personal/${id}/uebergaben`],
          ]}
        />
        <div class="card">
          <div>
            <b>{plan.proto.employeeName ?? '–'}</b>
            {plan.proto.personnelNo && <> · Personal-Nr. {plan.proto.personnelNo}</>} · Übergabe am{' '}
            {plan.proto.date ? dateDe(plan.proto.date) : 'heute (kein Datum im Protokoll)'}
          </div>
          <div class="small mut">Datei: {f.original_name}</div>
          {pnrWrong && (
            <p class="err">
              Das Protokoll gehört zu Personal-Nr. {plan.proto.personnelNo}, dieser Mitarbeiter hat{' '}
              {e.personnel_no} – bitte beim richtigen Mitarbeiter hochladen.
            </p>
          )}
        </div>
        <div class="tbl">
          <table>
            <thead>
              <tr>
                <th>Nr.</th>
                <th>Ort (Protokoll)</th>
                <th>Objekt</th>
                <th>Art</th>
                <th class="r">Anzahl</th>
                <th>Kennung</th>
                <th>Übernahme</th>
              </tr>
            </thead>
            <tbody>
              {plan.rows.map((r) => (
                <tr>
                  <td>{r.nr}</td>
                  <td>{r.ort}</td>
                  <td>
                    {r.site ? (
                      <>
                        {r.site.name}
                        <div class="small mut">{r.site.site_no}</div>
                      </>
                    ) : (
                      '–'
                    )}
                  </td>
                  <td>{r.art}</td>
                  <td class="r">{r.qty}</td>
                  <td>{r.kennung}</td>
                  <td>
                    <span class={`tag ${STATUS[r.status]![0]}`}>{STATUS[r.status]![1]}</span>
                    {r.note && <div class="small mut">{r.note}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!pnrWrong && (
          <form method="post" action={`${protoBase(id)}/${f.id}`} class="card">
            <p style="margin-top:0">
              {takeable} Schlüssel werden im Schlüsselbuch beim jeweiligen Objekt angelegt bzw. an {e.name}{' '}
              ausgegeben. Das Protokoll wird beim Mitarbeiter (Dokumente → Schlüssel) und bei jedem Objekt
              (Dokumente → Schlüssel) abgelegt.
              {linked && ' Bereits übernommen – erneutes Übernehmen legt nichts doppelt an.'}
            </p>
            <button class="btn">Übernehmen</button>{' '}
            <a class="btn sec" href={`/personal/${id}/uebergaben`}>
              Abbrechen
            </a>
          </form>
        )}
      </>,
    );
  });

  app.post(`/personal/:id{${UUID}}/schluesselprotokoll/:file{${UUID}}`, async (c) => {
    const id = c.req.param('id');
    assertProtoAccess(c, id);
    const fileId = c.req.param('file');
    const { data } = await loadProto(fileId);
    const r = await importKeyProtocol(
      sql,
      { employeeId: id, fileId, data, sites: c.get('sites') },
      c.get('actor'),
    );
    return back(c, `/personal/${id}/uebergaben`, {
      ok:
        `Schlüsselprotokoll übernommen: ${r.created} Schlüssel neu, ${r.issued} ausgegeben, ` +
        `abgelegt beim Mitarbeiter und ${r.sites} Objekt(en).` +
        (r.skipped ? ` ${r.skipped} Zeile(n) nicht übernommen.` : ''),
    });
  });

  // ------------------------------------------------------------------ Schlüsselprotokoll selbst erstellen
  app.post(`/personal/:id{${UUID}}/schluesselprotokolle`, async (c) => {
    const id = c.req.param('id');
    assertProtoAccess(c, id);
    const b = await c.req.parseBody({ all: true });
    const formId = str(b, 'form_id');
    if (!formId || !/^[0-9a-f-]{36}$/.test(formId))
      throw new BusinessError('Formular ungültig – bitte neu laden');
    const keyIds = arr(b, 'key');
    // Objektleitung: nur Schlüssel ihrer Objekte
    const scope = c.get('sites');
    let allowed = keyIds;
    if (scope) {
      const own = await sql<
        { id: string }[]
      >`select id from app.keys where id = any(${keyIds}) and site_id = any(${scope})`;
      allowed = own.map((r) => r.id);
    }
    const p = await createKeyProtocol(
      sql,
      filesCfg(),
      {
        id: formId,
        employeeId: id,
        date: str(b, 'datum'),
        keyIds: allowed,
        kind: str(b, 'art') === 'rueckgabe' ? 'rueckgabe' : 'ausgabe',
        bookReturn: str(b, 'buchen') === '1',
      },
      c.get('actor'),
    );
    return back(c, `/personal/${id}/uebergaben#schluesselprotokoll`, {
      ok:
        p.kind === 'rueckgabe'
          ? `Rückgabeprotokoll ${p.protocol_no} erstellt (${p.items.length} Schlüssel)${str(b, 'buchen') === '1' ? ', im Schlüsselbuch zurückgebucht' : ' – Schlüssel stehen weiter bei der Person, nach der Rückgabe hier „Rückgabe“ buchen'} – PDF unten in der Liste.`
          : `Schlüsselübergabeprotokoll ${p.protocol_no} erstellt (${p.items.length} Schlüssel) – PDF unten in der Liste.`,
    });
  });

  app.get(`/personal/:id{${UUID}}/schluesselprotokolle/:pid{${UUID}}/pdf`, async (c) => {
    const id = c.req.param('id');
    assertProtoAccess(c, id);
    const p = await getKeyProtocol(sql, c.req.param('pid'));
    if (!p || p.employee_id !== id) return c.notFound();
    const { data } = await loadProto(p.file_id);
    return new Response(data, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="Schluesselprotokoll_${p.protocol_no}.pdf"`,
        'Cache-Control': 'private, no-cache',
      },
    });
  });

  // Objekt → Übergaben (Objektleitung: Kleidung, Geräte, Dokumente an Mitarbeitende des Objekts)
  app.get(`/objekte/:id{${UUID}}/uebergaben`, (c) =>
    shells.site!(c, 'uebergaben', async (st) => {
      const rows = await listHandovers(sql, { scope: [st.id], kind: null, status: null, q: '' });
      const devices = await sql<
        {
          id: string;
          name: string;
          inventory_no: string;
          kind: string;
          status: string;
          next_inspection: string | null;
          seen_at: string | null;
        }[]
      >`
        select d.id, d.name, d.inventory_no, d.kind, d.status,
               case when d.kind = 'reinigungswagen' then null else d.next_inspection::text end as next_inspection,
               (select max(e.created_at at time zone 'Europe/Berlin')::date::text from app.device_events e where e.device_id = d.id) as seen_at
          from app.devices d where d.site_id = ${st.id} and d.active order by d.name`;
      return (
        <>
          <div class="card">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <h3 style="margin:0">Geräte an diesem Objekt ({devices.length})</h3>
              {canAccess(c.get('user').role, '/geraete') && (
                <a
                  class="btn sm sec"
                  style="margin-left:auto"
                  href={`/geraete/${randomUUID()}/bearbeiten?objekt=${st.id}`}
                >
                  + Gerät für dieses Objekt anlegen
                </a>
              )}
              {devices.length > 0 && (
                <a class="btn sm sec" target="_blank" href={`/geraete/etiketten?objekt=${st.id}`}>
                  Etiketten drucken ({devices.length})
                </a>
              )}
            </div>
            {devices.length === 0 ? (
              <p class="small mut">
                Noch kein Gerät mit Standort hier. Beim Anlegen „Standort“ = dieses Objekt wählen oder den
                QR-Code am Gerät hier scannen („Gerät ist hier“).
              </p>
            ) : (
              <div class="tbl">
                <table>
                  <thead>
                    <tr>
                      <th>Gerät</th>
                      <th>Art</th>
                      <th>Zustand</th>
                      <th>Nächste Prüfung</th>
                      <th>Zuletzt gescannt</th>
                    </tr>
                  </thead>
                  <tbody>
                    {devices.map((d) => (
                      <tr>
                        <td>
                          <a href={`/geraete/${d.id}`}>{d.name}</a>{' '}
                          <span class="small mut">Nr. {d.inventory_no}</span>
                        </td>
                        <td>{kindLabel(d.kind)}</td>
                        <td>
                          <span class={`badge ${d.status === 'ok' ? 'ok' : 'err'}`}>
                            {DEVICE_STATUS[d.status as keyof typeof DEVICE_STATUS] ?? d.status}
                          </span>
                        </td>
                        <td>{d.next_inspection ? dateDe(d.next_inspection) : '–'}</td>
                        <td>{d.seen_at ? dateDe(d.seen_at) : 'nie'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          <h3>Übergaben an Mitarbeitende</h3>
          <div class="actions" style="margin-top:0">
            {NEW_KINDS.map((k) => (
              <a class="btn sm" href={`/uebergaben/${randomUUID()}?art=${k}&an=ma&objekt=${st.id}`}>
                + {HANDOVER_KIND[k]}
              </a>
            ))}
          </div>
          <p class="small mut" style="max-width:860px">
            Übergabe anlegen, dann direkt am Handy/Tablet unterschreiben lassen – oder als PDF drucken und auf
            Papier unterschreiben lassen.
          </p>
          <div class="card">
            <HandoverTable rows={rows} showSite={false} />
          </div>
        </>
      );
    }),
  );

  // ------------------------------------------------------------------ Arbeitskleidung: Bestand und Artikel
  app.get('/arbeitskleidung', async (c) => {
    const [rows, articles] = await Promise.all([stock(sql), listArticles(sql, false)]);
    return page(
      c,
      'Arbeitskleidung',
      'einstellungen',
      <>
        <PageHead title="Arbeitskleidung: Bestand" crumbs={[['Einstellungen', '/einstellungen']]}>
          <a class="btn sec" href={`/arbeitskleidung/artikel/${randomUUID()}`} style="margin-left:auto">
            Artikel anlegen
          </a>
        </PageHead>
        <div class="cols">
          <div class="card">
            <div class="tbl">
              <table>
                <thead>
                  <tr>
                    <th>Artikel</th>
                    <th>Größe</th>
                    <th class="r">Bestand</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr>
                      <td>
                        <a href={`/arbeitskleidung/artikel/${r.article_id}`}>{r.name}</a>
                        {r.is_ppe && (
                          <span class="badge info" style="margin-left:6px">
                            PSA
                          </span>
                        )}
                      </td>
                      <td>{r.size || '–'}</td>
                      <td
                        class="r"
                        style={
                          r.qty < 0
                            ? 'color:var(--err);font-weight:600'
                            : r.qty < r.min_stock
                              ? 'color:var(--warn);font-weight:600'
                              : ''
                        }
                      >
                        {r.qty}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p class="small mut">
              Ausgaben/Rückgaben bucht die Übergabe beim Unterschreiben. Orange = unter Mindestbestand, rot =
              ohne Bestand ausgegeben (Zugang nachbuchen).
            </p>
          </div>
          <form method="post" action="/arbeitskleidung/buchung" class="card" style="align-self:start">
            <h3 style="margin-top:0">Zugang / Korrektur buchen</h3>
            <input type="hidden" name="id" value={randomUUID()} />
            <label for="article">Artikel</label>
            <select id="article" name="article_id" required>
              {articles
                .filter((a) => a.active)
                .map((a) => (
                  <option value={a.id}>{a.name}</option>
                ))}
            </select>
            <label for="size">Größe</label>
            <input id="size" name="size" placeholder="z. B. M oder 42" />
            <label for="delta">Menge (Korrektur auch negativ)</label>
            <input id="delta" name="delta" type="number" required />
            <label for="reason">Art</label>
            <select id="reason" name="reason">
              <option value="zugang">Zugang (Lieferung)</option>
              <option value="korrektur">Korrektur</option>
              <option value="inventur">Inventur</option>
            </select>
            <label for="note">Notiz / Grund</label>
            <input id="note" name="note" />
            <div class="formfoot">
              <button class="btn">Buchen</button>
            </div>
          </form>
        </div>
      </>,
    );
  });

  app.post('/arbeitskleidung/buchung', async (c) => {
    const b = await c.req.parseBody({ all: true });
    const reason = str(b, 'reason');
    try {
      await bookStock(
        sql,
        {
          id: str(b, 'id') ?? randomUUID(),
          articleId: str(b, 'article_id') ?? '',
          size: str(b, 'size') ?? '',
          delta: Number(str(b, 'delta') ?? '0'),
          reason: reason === 'korrektur' || reason === 'inventur' ? reason : 'zugang',
          note: str(b, 'note'),
        },
        c.get('actor'),
      );
    } catch (e) {
      if (e instanceof BusinessError) return back(c, '/arbeitskleidung', { fehler: e.message });
      throw e;
    }
    return back(c, '/arbeitskleidung', { ok: 'Gebucht.' });
  });

  app.get(`/arbeitskleidung/artikel/:id{${UUID}}`, async (c) => {
    const id = c.req.param('id');
    const [a] = (await listArticles(sql, false)).filter((x) => x.id === id);
    const moves = a ? await articleMoves(sql, id) : [];
    return page(
      c,
      a?.name ?? 'Neuer Artikel',
      'einstellungen',
      <>
        <PageHead title={a?.name ?? 'Neuer Artikel'} crumbs={[['Arbeitskleidung', '/arbeitskleidung']]} />
        <form
          method="post"
          action={`/arbeitskleidung/artikel/${id}`}
          class="card"
          data-autosave
          data-version={String(a?.version ?? '')}
          style="max-width:760px"
        >
          <input type="hidden" name="version" value={String(a?.version ?? '')} />
          <div class="grid">
            <div>
              <label for="name">Bezeichnung</label>
              <input id="name" name="name" value={a?.name ?? ''} required />
            </div>
            <div>
              <label for="price">Wert je Stück (€)</label>
              <input
                id="price"
                name="price"
                inputmode="decimal"
                value={a ? centsToInput(a.unit_price_cents) : '0,00'}
              />
            </div>
            <div>
              <label for="sizes">Größen (mit Komma)</label>
              <input id="sizes" name="sizes" value={a?.sizes.join(', ') ?? 'S, M, L, XL, XXL'} />
            </div>
            <div>
              <label for="min">Mindestbestand je Größe</label>
              <input id="min" name="min_stock" type="number" min={0} value={String(a?.min_stock ?? 2)} />
            </div>
          </div>
          <label class="chk">
            <input type="checkbox" name="is_ppe" value="1" checked={a?.is_ppe ?? false} /> Persönliche
            Schutzausrüstung (nie Lohnabzug)
          </label>
          <label class="chk">
            <input type="checkbox" name="active" value="1" checked={a?.active ?? true} /> aktiv
          </label>
          <div class="formfoot">
            <a class="btn sec" href="/arbeitskleidung">
              Zurück
            </a>
            <button class="btn">Speichern</button>
          </div>
        </form>
        {moves.length > 0 && (
          <div class="card">
            <h3 style="margin-top:0">Bewegungen</h3>
            <div class="tbl">
              <table>
                <thead>
                  <tr>
                    <th>Zeit</th>
                    <th>Größe</th>
                    <th class="r">Menge</th>
                    <th>Art</th>
                    <th>Notiz</th>
                    <th>von</th>
                  </tr>
                </thead>
                <tbody>
                  {moves.map((m) => (
                    <tr>
                      <td class="small">{berlin(m.created_at)}</td>
                      <td>{m.size || '–'}</td>
                      <td class="r">{m.delta > 0 ? `+${m.delta}` : m.delta}</td>
                      <td>{m.reason}</td>
                      <td class="small">
                        {m.handover_id ? <a href={`/uebergaben/${m.handover_id}`}>{m.note}</a> : m.note}
                      </td>
                      <td class="small mut">{m.created_by}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </>,
    );
  });

  app.post(`/arbeitskleidung/artikel/:id{${UUID}}`, async (c) => {
    const id = c.req.param('id');
    const b = await c.req.parseBody({ all: true });
    const v = str(b, 'version');
    try {
      await saveArticle(
        sql,
        id,
        {
          name: str(b, 'name') ?? '',
          priceCents: parseEuro(str(b, 'price') ?? '0'),
          isPpe: str(b, 'is_ppe') === '1',
          sizes: (str(b, 'sizes') ?? '').split(','),
          minStock: Number(str(b, 'min_stock') ?? '0'),
          active: str(b, 'active') === '1',
          version: v ? Number(v) : null,
        },
        c.get('actor'),
      );
    } catch (e) {
      if (e instanceof BusinessError) return back(c, `/arbeitskleidung/artikel/${id}`, { fehler: e.message });
      throw e;
    }
    return back(c, '/arbeitskleidung', { ok: 'Artikel gespeichert.' });
  });
}
