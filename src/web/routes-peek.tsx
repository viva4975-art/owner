import type { Context } from 'hono';
import type { Child, FC } from 'hono/jsx';
import { randomUUID } from 'node:crypto';
import { getCustomer, getSite } from '../services/masterdata.js';
import { getEmployee, EMPLOYMENT_TYPES } from '../services/employees.js';
import { listContacts } from '../services/crm.js';
import { stageOf } from '../services/hr-stage.js';
import type { AppEnv, Ctx } from './app.js';
import { UUID, assertSite } from './app.js';
import { StagePill } from './hr-checklist.js';
import { Icon } from './icons.js';
import { dateDe, euro, initials } from './layout.js';

/**
 * Seitenfenster für Listen (Ahmed 10.12., Variante B): Klick auf eine Zeile in Mitarbeiter-, Kunden- oder
 * Objektliste lädt eine Kurzansicht (`…/kurz`) und zeigt sie rechts. Strg/Cmd-Klick öffnet die volle Seite.
 */

const F: FC<{ l: string; children?: Child; cls?: string }> = ({ l, children, cls }) =>
  children === null || children === undefined || children === '' || children === false ? null : (
    <div class={`pk-f ${cls ?? ''}`}>
      <small>{l}</small>
      <b>{children}</b>
    </div>
  );

const Head: FC<{ name: string; sub: string; badge?: Child; href: string }> = ({ name, sub, badge, href }) => (
  <div class="pk-h">
    <a class="pk-av" href={href}>
      {initials(name)}
    </a>
    <div class="pk-ht">
      <h2>{name}</h2>
      <div class="pk-sub">{sub}</div>
      {badge && <div style="margin-top:6px">{badge}</div>}
    </div>
    <button type="button" class="pk-x" data-peek-close aria-label="Schließen">
      ×
    </button>
  </div>
);

const tel = (p: string) => <a href={`tel:${p.replace(/[^\d+]/g, '')}`}>{p}</a>;
const addr = (x: { street?: string | null; postal_code?: string | null; city?: string | null }) =>
  [x.street, [x.postal_code, x.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');

export function registerPeekRoutes(ctx: Ctx) {
  const { app, deps } = ctx;
  const sql = deps.sql;
  const frag = (c: Context<AppEnv>, body: Child) =>
    c.html(String(<div class="pk-in">{body}</div>), 200, { 'Cache-Control': 'private, no-store' });

  app.get(`/personal/:id{${UUID}}/kurz`, async (c) => {
    const data = await getEmployee(sql, c.req.param('id'));
    if (!data) return c.notFound();
    const e = data.employee;
    const priv = data.priv;
    const name = `${e.first_name} ${e.last_name}`;
    const base = `/personal/${e.id}`;
    const phone = e.mobile || e.phone;
    const [cur] = await sql<{ sites: string[]; next: string | null }[]>`
      select coalesce(array_agg(distinct s.name) filter (where s.id is not null), '{}') as sites,
             null::text as next
        from app.shift_plans p join app.sites s on s.id = p.site_id and s.active
       where p.employee_id = ${e.id} and (p.valid_until is null or p.valid_until >= current_date)`;
    const hints: string[] = [];
    if (e.status === 'aktiv' && !e.pay_model) hints.push('Vergütung fehlt');
    if (e.status === 'aktiv' && !cur?.sites.length) hints.push('kein laufender Einsatz');
    if (e.warning_note) hints.push(e.warning_note);
    const canHr = ['admin', 'personal'].includes(c.get('user').role);
    return frag(
      c,
      <>
        <Head
          name={name}
          sub={`${e.personnel_no} · ${EMPLOYMENT_TYPES[e.employment_type] ?? ''}`}
          badge={<StagePill stage={stageOf(e)} />}
          href={base}
        />
        {hints.length > 0 && <div class="pk-warn">{hints.join(' · ')}</div>}
        <div class="pk-grid">
          <F l="Telefon">{phone ? tel(phone) : null}</F>
          <F l="E-Mail">{e.email ? <a href={`mailto:${e.email}`}>{e.email}</a> : null}</F>
          <F l="Eintritt">{dateDe(e.entry_date)}</F>
          <F l={e.exit_date ? 'Austritt' : 'Wochenstunden'}>
            {e.exit_date
              ? dateDe(e.exit_date)
              : e.weekly_hours
                ? `${String(e.weekly_hours).replace('.', ',')} Std.`
                : null}
          </F>
          <F l="Geburtsdatum">{canHr && priv?.birth_date ? dateDe(priv.birth_date) : null}</F>
          <F l="Anschrift" cls="w">
            {(canHr && priv && addr(priv)) || null}
          </F>
          <F l="Objekte (laufende Einsätze)" cls="w">
            {cur?.sites.length
              ? cur.sites.slice(0, 6).join(', ') + (cur.sites.length > 6 ? ` +${cur.sites.length - 6}` : '')
              : null}
          </F>
          <F l="Tags" cls="w">
            {e.tags.length ? e.tags.join(', ') : null}
          </F>
        </div>
        <div class="pk-acts">
          <a class="btn" href={base}>
            Profil öffnen
          </a>
          {phone && (
            <a class="btn sec" href={`tel:${phone.replace(/[^\d+]/g, '')}`}>
              <Icon name="phone" size={14} /> Anrufen
            </a>
          )}
          <a
            class="btn sec"
            href={`/einsatzplanung/${randomUUID()}?mitarbeiter=${e.id}&zurueck=${encodeURIComponent(base)}`}
          >
            Einsatz planen
          </a>
          <a class="btn sec" href={`/urlaub/neu?mitarbeiter=${e.id}&zurueck=${encodeURIComponent(base)}`}>
            Abwesenheit
          </a>
          {canHr && (
            <a class="btn sec" href={`${base}/bearbeiten`}>
              Stammdaten bearbeiten
            </a>
          )}
        </div>
      </>,
    );
  });

  app.get(`/kunden/:id{${UUID}}/kurz`, async (c) => {
    const k = await getCustomer(sql, c.req.param('id'));
    if (!k) return c.notFound();
    const base = `/kunden/${k.id}`;
    const [sites, contacts, [open]] = await Promise.all([
      sql<{ id: string; name: string; site_no: string }[]>`
        select id, name, site_no from app.sites where customer_id = ${k.id} and active order by site_no`,
      listContacts(sql, k.id),
      sql<{ open: string | null; overdue: string | null }[]>`
        select sum(open_cents)::text as open,
               sum(open_cents) filter (where due_date < current_date)::text as overdue
          from (select open_cents, due_date from app.open_items where customer_id = ${k.id} and open_cents <> 0
                union all
                select open_cents, due_date from app.legacy_open_items where customer_id = ${k.id} and open_cents <> 0) x`,
    ]);
    const openC = BigInt(open?.open ?? '0');
    const overC = BigInt(open?.overdue ?? '0');
    return frag(
      c,
      <>
        <Head name={k.name} sub={`Kd.-Nr. ${k.customer_no}`} href={base} />
        <div class="pk-grid">
          <F l="Anschrift" cls="w">
            {addr(k) || null}
          </F>
          <F l="Offen">{openC ? euro(openC) : '0,00 €'}</F>
          <F l="Davon überfällig" cls={overC ? 'err' : ''}>
            {overC ? euro(overC) : null}
          </F>
        </div>
        {contacts.length > 0 && (
          <div class="pk-sec">
            <h3>Ansprechpartner</h3>
            {contacts.slice(0, 4).map((x) => {
              const p = x.mobile || x.phone;
              return (
                <div class="pk-li">
                  <b>{[x.first_name, x.last_name].filter(Boolean).join(' ')}</b>
                  {x.position && <span class="mut"> · {x.position}</span>}
                  <div class="small">
                    {p && tel(p)}
                    {p && x.email && ' · '}
                    {x.email && <a href={`mailto:${x.email}`}>{x.email}</a>}
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <div class="pk-sec">
          <h3>Objekte ({sites.length})</h3>
          {sites.slice(0, 8).map((s) => (
            <a class="pk-li pk-link" href={`/objekte/${s.id}`}>
              {s.name} <span class="mut small">{s.site_no}</span>
            </a>
          ))}
          {sites.length > 8 && (
            <a class="small" href={`${base}/objekte`}>
              alle {sites.length} anzeigen
            </a>
          )}
          {!sites.length && <div class="mut small">noch keine Objekte</div>}
        </div>
        <div class="pk-acts">
          <a class="btn" href={base}>
            Kunde öffnen
          </a>
          <a class="btn sec" href={`/objekte/neu?kunde=${k.id}`}>
            + Objekt
          </a>
          <a class="btn sec" href={`${base}/rechnungen`}>
            Rechnungen
          </a>
          <a class="btn sec" href={`${base}/offene-posten`}>
            Offene Posten
          </a>
        </div>
      </>,
    );
  });

  app.get(`/objekte/:id{${UUID}}/kurz`, async (c) => {
    const id = c.req.param('id');
    assertSite(c, id);
    const s = await getSite(sql, id);
    if (!s) return c.notFound();
    const base = `/objekte/${s.id}`;
    const office = c.get('user').role !== 'objektleitung';
    const [[mgr], [cnt]] = await Promise.all([
      s.manager_user_id
        ? sql<{ name: string; phone: string | null; email: string | null }[]>`
            select name, phone, email from app.manager_contacts where user_id = ${s.manager_user_id}`
        : Promise.resolve([]),
      sql<{ emps: number; monthly: string | null }[]>`
        select (select count(distinct p.employee_id)::int from app.shift_plans p
                 where p.site_id = ${s.id} and p.employee_id is not null
                   and (p.valid_until is null or p.valid_until >= current_date)) as emps,
               (select sum(round(quantity_milli::numeric * unit_price_cents / 1000))::bigint::text from app.site_services
                 where site_id = ${s.id} and active and kind = 'monthly_flat' and billing_cycle = 'monatlich'
                   and (valid_to is null or valid_to >= current_date) and valid_from <= current_date) as monthly`,
    ]);
    const info = ((s as unknown as { folder_info?: Record<string, string> }).folder_info ?? {}) as Record<
      string,
      string | undefined
    >;
    return frag(
      c,
      <>
        <Head
          name={s.name}
          sub={`Objekt ${s.site_no}`}
          badge={!s.active ? <span class="badge">inaktiv</span> : undefined}
          href={base}
        />
        <div class="pk-grid">
          <F l="Adresse" cls="w">
            {addr(s) || null}
          </F>
          <F l="Kunde" cls="w">
            {office ? <a href={`/kunden/${s.customer_id}`}>{s.customer_name}</a> : s.customer_name}
          </F>
          <F l="Objektleitung">{mgr?.name ?? 'keine'}</F>
          <F l="Telefon Objektleitung">{mgr?.phone ? tel(mgr.phone) : null}</F>
          <F l="Eingeplante Kräfte">{String(cnt?.emps ?? 0)}</F>
          {office && <F l="Pauschalen / Monat">{cnt?.monthly ? euro(BigInt(cnt.monthly)) : null}</F>}
          <F l="Besonderheiten" cls="w">
            {info.besonderheiten || null}
          </F>
        </div>
        <div class="pk-acts">
          <a class="btn" href={base}>
            Objekt öffnen
          </a>
          <a class="btn sec" href={`${base}/einsaetze`}>
            Einsätze
          </a>
          {office && (
            <a class="btn sec" href={`${base}/leistungen`}>
              Leistungen
            </a>
          )}
          <a
            class="btn sec"
            href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(addr(s))}`}
            target="_blank"
            rel="noopener"
          >
            Karte
          </a>
        </div>
      </>,
    );
  });
}
