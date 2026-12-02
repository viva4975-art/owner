import { unifiedLoginHtml } from './routes-start-app.js';
import { randomUUID } from 'node:crypto';
import { deleteCookie, setCookie } from 'hono/cookie';
import { signSession } from '../services/employee-auth.js';
import { BusinessError } from '../services/errors.js';
import { listSites } from '../services/masterdata.js';
import type { Context } from 'hono';
import {
  type Role,
  ROLE_HINT,
  ROLE_LABEL,
  authenticate,
  changePassword,
  createUser,
  getUser,
  listUsers,
  oneTimePassword,
  resetPassword,
  updateUser,
  linkedEmployee,
  saveEmployeeLink,
} from '../services/users.js';
import { type AppEnv, type Ctx, OFFICE_COOKIE, UUID, inAppFrame, officeSecret } from './app.js';
import { arr } from './forms.js';
import { Icon } from './icons.js';
import { GLASS_APPLY_JS, GLASS_DEFAULT, GLASS_PRESETS } from './glass-css.js';
import { PageHead, initials } from './layout.js';
import { homeFor } from './permissions.js';

const SESSION_HOURS = 12;
/** „Angemeldet bleiben“ (Ahmed 11.10.: nach Pausen nicht ständig neu anmelden) */
const REMEMBER_DAYS = 30;
const safeNext = (n: unknown) =>
  typeof n === 'string' && n.startsWith('/') && !n.startsWith('//') && !n.startsWith('/m') ? n : null;

export function registerAuthRoutes({ app, deps, page, back }: Ctx) {
  const { sql, env } = deps;
  const secret = officeSecret(env);
  const secure = env.APP_ENV !== 'dev';

  // ------------------------------------------------------------------ Anmeldung

  // Eine Anmeldemaske für alle (Personalnummer + PIN oder Benutzername + Passwort) – siehe routes-start-app.tsx
  app.get('/anmelden', (c) =>
    c.html(
      unifiedLoginHtml(env.APP_ENV, {
        from: 'pc',
        next: c.req.query('next') ?? '',
        err: c.req.query('fehler'),
        ok: c.req.query('ok'),
        k: c.req.query('k'),
      }),
    ),
  );

  app.post('/anmelden', async (c) => {
    const b = await c.req.parseBody();
    const next = safeNext(b.next);
    try {
      const u = await authenticate(sql, String(b.login ?? ''), String(b.password ?? ''));
      const days = b.bleiben === '1' ? REMEMBER_DAYS : SESSION_HOURS / 24;
      setCookie(c, OFFICE_COOKIE, signSession(secret, u.id, Date.now(), days), {
        httpOnly: true,
        secure,
        sameSite: 'Lax',
        path: '/',
        maxAge: Math.round(days * 86400),
      });
      await sql`insert into app.audit_log (actor, action, entity, entity_id) values (${u.login}, 'login', 'user', ${u.id})`;
      return c.redirect(u.must_change_password ? '/konto' : (next ?? homeFor(u.role)), 303);
    } catch (err) {
      if (err instanceof BusinessError) {
        return c.redirect(
          `/anmelden?fehler=${encodeURIComponent(err.message)}${next ? `&next=${encodeURIComponent(next)}` : ''}`,
          303,
        );
      }
      throw err;
    }
  });

  app.post('/abmelden', (c) => {
    deleteCookie(c, OFFICE_COOKIE, { path: '/' });
    // in der App zurück auf den App-Start (gleiche Anmeldemaske, App-Rahmen bleibt)
    const ok = encodeURIComponent('Abgemeldet.');
    return c.redirect(inAppFrame(c) ? `/app?wahl=1&ok=${ok}` : `/anmelden?ok=${ok}`, 303);
  });

  // ------------------------------------------------------------------ Mein Konto

  app.get('/konto', (c) => {
    const u = c.get('user');
    return page(
      c,
      'Mein Konto',
      '',
      <>
        <PageHead title="Mein Konto" />
        <div class="cols">
          <form method="post" action="/konto" class="card">
            <h3>Passwort ändern</h3>
            {u.must_change_password && (
              <div class="hint" style="margin-bottom:12px">
                Bitte ein eigenes Passwort festlegen, bevor es weitergeht.
              </div>
            )}
            <label for="current">Aktuelles Passwort</label>
            <input id="current" name="current" type="password" autocomplete="current-password" required />
            <label for="next" style="margin-top:12px">
              Neues Passwort (mind. 10 Zeichen, Buchstaben und Ziffern)
            </label>
            <input
              id="next"
              name="next"
              type="password"
              autocomplete="new-password"
              minlength={10}
              required
            />
            <label for="next2" style="margin-top:12px">
              Neues Passwort wiederholen
            </label>
            <input
              id="next2"
              name="next2"
              type="password"
              autocomplete="new-password"
              minlength={10}
              required
            />
            <div class="formfoot">
              <button class="btn">Passwort speichern</button>
            </div>
          </form>
          <div class="card">
            <h3>Oberfläche</h3>
            <p class="small mut" style="margin-top:0">
              Neue Oberfläche: Menü links mit Tagesarbeit oben, Startseite mit Kennzahlen, Eingang für alles
              Offene. Die bisherige Oberfläche bleibt wählbar – gilt für Ihr Benutzerkonto auf allen Geräten.
            </p>
            <form method="post" action="/konto/oberflaeche" class="actions" style="margin-top:0">
              <input type="hidden" name="zurueck" value="/konto" />
              <button class={`btn${c.get('uiNew') ? '' : ' sec'}`} name="ui" value="neu">
                Neue Oberfläche
              </button>
              <button class={`btn${c.get('uiNew') ? ' sec' : ''}`} name="ui" value="alt">
                Bisherige Oberfläche
              </button>
            </form>
          </div>
          <div class="card">
            <h3>Menü</h3>
            <p class="small mut" style="margin-top:0">
              Wo soll das Hauptmenü stehen? Gilt für Ihr Benutzerkonto auf allen Geräten (Handy: immer über
              ☰).
            </p>
            <form method="post" action="/konto/menue" class="actions" style="margin-top:0">
              <input type="hidden" name="zurueck" value="/konto" />
              <button class={`btn${c.get('menuTop') ? ' sec' : ''}`} name="pos" value="links">
                Links (Seitenleiste)
              </button>
              <button class={`btn${c.get('menuTop') ? '' : ' sec'}`} name="pos" value="oben">
                Oben (Menüleiste)
              </button>
            </form>
          </div>
          <div class="card">
            <h3>Darstellung</h3>
            <p class="small mut" style="margin-top:0">
              Gestaltung „Glas“ (wie iPhone) mit eigener Farbe und Durchsichtigkeit – zum Ausprobieren, gilt
              nur in diesem Browser.
            </p>
            <a class="btn sec" href="/konto/darstellung">
              Darstellung einstellen
            </a>
          </div>
          <div class="card">
            <div class="person">
              <span class="avatar">{initials(u.name)}</span>
              <div>
                <b>{u.name}</b>
                <div class="small mut">
                  {u.login} · {ROLE_LABEL[u.role]}
                </div>
              </div>
            </div>
            <p class="small mut">{ROLE_HINT[u.role]}</p>
          </div>
        </div>
      </>,
    );
  });

  // Gestaltung „Glas“: Farbe + Durchsichtigkeit je Browser (Cookie vd_design/vd_glas, Ahmed 07.11.)
  app.get('/konto/darstellung', (c) => {
    const ck = c.req.header('cookie') ?? '';
    const on = !/(?:^|; )vd_design=standard(?:;|$)/.test(ck);
    const q = decodeURIComponent(/(?:^|; )vd_glas=([^;]*)/.exec(ck)?.[1] ?? '');
    const color = (/c=([0-9a-fA-F]{6})/.exec(q)?.[1] ?? GLASS_DEFAULT.color).toLowerCase();
    const tint = Math.min(100, Math.max(0, Number(/t=(\d{1,3})/.exec(q)?.[1] ?? GLASS_DEFAULT.tint)));
    return page(
      c,
      'Darstellung',
      '',
      <>
        <PageHead title="Darstellung" crumbs={[['Mein Konto', '/konto']]} />
        <form method="get" action="/konto/darstellung/speichern" class="card" style="max-width:640px">
          <h3>Gestaltung</h3>
          <div class="actions" style="margin-top:0">
            <label class="chk">
              <input type="radio" name="art" value="glas" checked={on} /> Glas (wie iPhone)
            </label>
            <label class="chk">
              <input type="radio" name="art" value="standard" checked={!on} /> Standard
            </label>
          </div>
          <h3 style="margin-top:18px">Farbe</h3>
          <div class="actions" style="margin-top:0;flex-wrap:wrap" id="gl-presets">
            {GLASS_PRESETS.map((p) => (
              <button type="button" class="btn sec" data-c={p.c} title={p.label} style={`gap:8px`}>
                <span
                  style={`display:inline-block;width:16px;height:16px;border-radius:50%;background:#${p.c}`}
                />
                {p.label}
              </button>
            ))}
            <label class="chk" style="gap:8px">
              Eigene Farbe{' '}
              <input type="color" id="gl-c" value={`#${color}`} style="width:44px;height:32px;padding:0" />
            </label>
          </div>
          <input type="hidden" name="c" id="gl-cv" value={color} />
          <h3 style="margin-top:18px">Durchsichtigkeit</h3>
          <div style="display:flex;align-items:center;gap:12px">
            <span class="small">Klar</span>
            <input
              type="range"
              name="t"
              id="gl-t"
              min="0"
              max="100"
              step="5"
              value={String(tint)}
              style="flex:1"
            />
            <span class="small">Getönt</span>
          </div>
          <p class="small mut">
            Klar = mehr Hintergrund scheint durch (wie iOS „Klar“), Getönt = milchiger und besser lesbar. Die
            Seite zeigt die Wirkung sofort; gespeichert wird mit „Übernehmen“.
          </p>
          <div class="formfoot">
            <button class="btn">Übernehmen</button>
            <a class="btn ghost" href="/konto/darstellung/speichern?art=glas&c=811d40&t=0">
              Auf Bordeaux zurücksetzen
            </a>
          </div>
        </form>
        <script
          dangerouslySetInnerHTML={{
            __html: `${GLASS_APPLY_JS};(function(){var h=document.documentElement,c=document.getElementById('gl-c'),v=document.getElementById('gl-cv'),t=document.getElementById('gl-t');function art(){return (document.querySelector('input[name=art]:checked')||{}).value}function upd(){h.classList.toggle('glas',art()==='glas');vdGlasApply(v.value,t.value)}c.addEventListener('input',function(){v.value=c.value.slice(1);upd()});t.addEventListener('input',upd);document.querySelectorAll('input[name=art]').forEach(function(r){r.addEventListener('change',upd)});document.querySelectorAll('#gl-presets [data-c]').forEach(function(b){b.addEventListener('click',function(){v.value=b.dataset.c;c.value='#'+b.dataset.c;upd()})});})();`,
          }}
        />
      </>,
    );
  });
  app.get('/konto/darstellung/speichern', (c) => {
    const glas = c.req.query('art') !== 'standard';
    const col = /^[0-9a-fA-F]{6}$/.test(c.req.query('c') ?? '')
      ? c.req.query('c')!.toLowerCase()
      : GLASS_DEFAULT.color;
    const t = Math.min(100, Math.max(0, Math.round(Number(c.req.query('t') ?? GLASS_DEFAULT.tint)) || 0));
    const year = 31536000;
    c.header('Set-Cookie', `vd_design=${glas ? 'glas' : 'standard'}; Path=/; Max-Age=${year}; SameSite=Lax`, {
      append: true,
    });
    c.header(
      'Set-Cookie',
      `vd_glas=${encodeURIComponent(`c=${col}&t=${t}`)}; Path=/; Max-Age=${year}; SameSite=Lax`,
      {
        append: true,
      },
    );
    return c.redirect('/konto/darstellung', 303);
  });

  // Menü oben oder links – je Benutzerkonto gespeichert (gilt auf allen Geräten)
  app.post('/konto/menue', async (c) => {
    const b = await c.req.parseBody();
    const pos = b.pos === 'links' ? 'links' : 'oben';
    await sql`insert into app.user_prefs (user_id, menu_pos) values (${c.get('user').id}, ${pos})
              on conflict (user_id) do update set menu_pos = excluded.menu_pos, updated_at = now()`;
    const to = String(b.zurueck ?? '');
    return c.redirect(/^\/(?!\/)/.test(to) ? to : '/konto', 303);
  });

  // Menü nach Aufgaben oder bisheriges Menü – je Benutzerkonto (Ahmed 02.12.: „wieder zurück haben können“)
  app.post('/konto/menuestil', async (c) => {
    const b = await c.req.parseBody();
    const stil = b.stil === 'bisher' ? 'bisher' : 'neu';
    await sql`insert into app.user_prefs (user_id, menu_style) values (${c.get('user').id}, ${stil})
              on conflict (user_id) do update set menu_style = excluded.menu_style, updated_at = now()`;
    const to = String(b.zurueck ?? '');
    return c.redirect(/^\/(?!\/)/.test(to) ? to : '/konto', 303);
  });

  // Neue oder bisherige Oberfläche – je Benutzerkonto (Rücksprung ohne Code-Änderung, Ahmed 13.11.)
  app.post('/konto/oberflaeche', async (c) => {
    const b = await c.req.parseBody();
    const ui = b.ui === 'alt' ? 'alt' : 'neu';
    await sql`insert into app.user_prefs (user_id, ui) values (${c.get('user').id}, ${ui})
              on conflict (user_id) do update set ui = excluded.ui, updated_at = now()`;
    const to = String(b.zurueck ?? '');
    return c.redirect(/^\/(?!\/)/.test(to) ? to : '/konto/darstellung', 303);
  });

  app.post('/konto', async (c) => {
    const b = await c.req.parseBody();
    if (b.next !== b.next2) throw new BusinessError('Die neuen Passwörter stimmen nicht überein');
    const u = c.get('user');
    await changePassword(sql, u.id, String(b.current ?? ''), String(b.next ?? ''));
    // aus der App (Cookie vd_app) zurück in die App – nicht auf eine PC-Seite (Bedientest 10.10.)
    return back(c, inAppFrame(c) ? '/app' : homeFor(u.role), { ok: 'Passwort geändert.' });
  });

  // ------------------------------------------------------------------ Benutzerverwaltung (Admin)

  app.get('/benutzer', async (c) => {
    const users = await listUsers(sql);
    return page(
      c,
      'Benutzer',
      '',
      <>
        <PageHead title="Benutzer & Rechte">
          <a class="btn" href={`/benutzer/${randomUUID()}`} style="margin-left:auto">
            <Icon name="plus" /> Benutzer anlegen
          </a>
        </PageHead>
        <div class="tbl">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Benutzername</th>
                <th>Rolle</th>
                <th class="r">Objekte</th>
                <th>Letzte Anmeldung</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr style={u.active ? '' : 'opacity:.55'}>
                  <td>
                    <a href={`/benutzer/${u.id}`}>
                      <b>{u.name}</b>
                    </a>
                    {u.email && <div class="small mut">{u.email}</div>}
                  </td>
                  <td>{u.login}</td>
                  <td>{ROLE_LABEL[u.role]}</td>
                  <td class="r">{u.role === 'objektleitung' ? u.sites : '–'}</td>
                  <td class="small">
                    {u.last_login_at
                      ? u.last_login_at.toLocaleString('de-DE', {
                          timeZone: 'Europe/Berlin',
                          dateStyle: 'short',
                          timeStyle: 'short',
                        })
                      : 'noch nie'}
                  </td>
                  <td>
                    {!u.active ? (
                      <span class="badge">deaktiviert</span>
                    ) : u.locked_until && u.locked_until > new Date() ? (
                      <span class="badge err">gesperrt</span>
                    ) : u.must_change_password ? (
                      <span class="badge warn">Erstpasswort</span>
                    ) : (
                      <span class="badge ok">aktiv</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div class="card" style="margin-top:16px">
          <h3>Rollen</h3>
          <dl class="kv">
            {(Object.keys(ROLE_LABEL) as Role[]).map((r) => (
              <>
                <dt>{ROLE_LABEL[r]}</dt>
                <dd class="small">{ROLE_HINT[r]}</dd>
              </>
            ))}
          </dl>
        </div>
      </>,
    );
  });

  const userPage = async (c: Context<AppEnv>, id: string, pw: string | null, note: string | null = null) => {
    const [u, sites, emps, link] = await Promise.all([
      getUser(sql, id),
      listSites(sql),
      sql<{ id: string; personnel_no: string; name: string }[]>`
        select id, personnel_no, last_name || ', ' || first_name as name from app.employees
         where status = 'aktiv' order by last_name, first_name`,
      sql<{ employee_id: string | null }[]>`select employee_id from app.profiles where user_id = ${id}`,
    ]);
    const linked = link[0]?.employee_id ?? (u ? await linkedEmployee(sql, id) : null);
    const mine = u
      ? sites
          .filter((s) => (s as { manager_user_id?: string | null }).manager_user_id === id)
          .map((s) => s.id)
      : [];
    const managerName = new Map(
      (
        await sql<{ user_id: string; display_name: string }[]>`select user_id, display_name from app.profiles`
      ).map((p) => [p.user_id, p.display_name]),
    );
    const byCust = new Map<string, (typeof sites)[number][]>();
    // inaktive Objekte nicht anzeigen (Ahmed 09.10.) – bleiben sie zugeordnet, gehen sie unsichtbar mit
    const hiddenMine = sites.filter((x) => x.active === false && mine.includes(x.id)).map((x) => x.id);
    const others = sites.filter(
      (x) => x.active !== false && x.manager_user_id && x.manager_user_id !== id,
    ).length;
    for (const s of sites.filter((x) => x.active !== false)) {
      const k = s.customer_name;
      if (!byCust.has(k)) byCust.set(k, []);
      byCust.get(k)!.push(s);
    }
    const groups = [...byCust.entries()].sort((a, b) => a[0].localeCompare(b[0], 'de'));
    const res = await page(
      c,
      u ? u.name : 'Neuer Benutzer',
      '',
      <>
        <PageHead title={u ? u.name : 'Neuer Benutzer'} crumbs={[['Benutzer', '/benutzer']]} />
        {note && (
          <div class="flash ok">
            <span>{note}</span>
          </div>
        )}
        {pw && (
          <div class="flash ok">
            <span>
              Einmal-Passwort: <b style="font-family:monospace;font-size:16px">{pw}</b> – jetzt notieren und
              persönlich übergeben. Es wird nicht erneut angezeigt; bei der ersten Anmeldung muss ein eigenes
              Passwort gewählt werden.
            </span>
          </div>
        )}
        <div class="cols">
          <form method="post" action={`/benutzer/${id}`} class="card" data-version={String(u?.version ?? '')}>
            <input type="hidden" name="version" value={String(u?.version ?? '')} />
            <div class="grid">
              <div>
                <label for="name">Name</label>
                <input id="name" name="name" value={u?.name ?? ''} required />
              </div>
              <div>
                <label for="login">Benutzername</label>
                <input
                  id="login"
                  name="login"
                  value={u?.login ?? ''}
                  required
                  autocapitalize="none"
                  pattern="[a-z0-9._@\-]{3,64}"
                />
                {u && (
                  <p class="small mut" style="margin:4px 0 0">
                    Änderbar – die Person meldet sich danach mit dem neuen Benutzernamen an (Passwort bleibt).
                  </p>
                )}
              </div>
              <div>
                <label for="email">E-Mail</label>
                <input id="email" name="email" type="email" value={u?.email ?? ''} />
              </div>
              <div>
                <label for="phone">Telefon (wird bei Objekten angezeigt)</label>
                <input id="phone" name="phone" type="tel" value={u?.phone ?? ''} />
              </div>
              <div>
                <label for="role">Rolle</label>
                <select id="role" name="role">
                  {(Object.keys(ROLE_LABEL) as Role[]).map((r) => (
                    <option value={r} selected={(u?.role ?? 'buchhaltung') === r}>
                      {ROLE_LABEL[r]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label for="emp">Mitarbeiter (eigene Zeiterfassung)</label>
                <select id="emp" name="employee_id">
                  <option value="">– keine eigene Zeiterfassung –</option>
                  {emps.map((e) => (
                    <option value={e.id} selected={e.id === linked}>
                      {e.personnel_no} · {e.name}
                    </option>
                  ))}
                </select>
                <div class="small mut">
                  Mit der Büro-Anmeldung stempelt die Person selbst („Meine Zeiterfassung“) – ohne PIN.
                </div>
              </div>
              {u && (
                <div class="chk" style="align-self:end;height:38px">
                  <input type="checkbox" id="active" name="active" checked={u.active} />
                  <label for="active">aktiv</label>
                </div>
              )}
            </div>
            <h3 style="margin-top:16px">Objekte (nur für Objektleitung)</h3>
            <p class="small mut" style="margin-top:0">
              Häkchen setzen = diese Person ist Objektleitung des Objekts (sieht nur diese Objekte). Ein
              Objekt hat genau eine Objektleitung. Objekte, die schon jemand anderes leitet, und inaktive
              Objekte sind ausgeblendet.
            </p>
            <div class="site-pick" data-site-pick>
              <div class="actions" style="margin:0 0 8px;align-items:center">
                <input
                  type="search"
                  placeholder="Objekt, Nummer oder Kunde suchen …"
                  data-site-q
                  style="max-width:320px"
                  aria-label="Objekte filtern"
                />
                <button type="button" class="btn sm sec" data-site-all="1">
                  Alle angezeigten markieren
                </button>
                <button type="button" class="btn sm ghost" data-site-all="0">
                  Alle angezeigten entfernen
                </button>
                <span class="small mut">
                  <b data-site-n>{mine.length}</b> ausgewählt
                </span>
                {others > 0 && (
                  <label class="chk small" style="margin:0 0 0 auto">
                    <input type="checkbox" data-site-others /> auch Objekte anderer Objektleitungen ({others})
                  </label>
                )}
              </div>
              {hiddenMine.map((sid) => (
                <input type="hidden" name="site" value={sid} />
              ))}
              <div style="max-height:420px;overflow:auto;border:1px solid var(--line);border-radius:var(--r-sm);padding:6px 12px">
                {groups.map(([cust, list]) => (
                  <div class="site-grp" style="padding:6px 0;border-bottom:1px solid var(--line)">
                    <div class="chk" style="font-weight:600">
                      <input type="checkbox" data-grp aria-label={`Alle Objekte von ${cust}`} />
                      <span>{cust}</span>
                    </div>
                    {list.map((s) => (
                      <div
                        class="chk site-row"
                        style="padding:2px 0 2px 26px"
                        data-text={`${s.site_no} ${s.name} ${cust} ${s.city ?? ''}`.toLowerCase()}
                        data-other={s.manager_user_id && s.manager_user_id !== id ? '1' : undefined}
                        hidden={!!(s.manager_user_id && s.manager_user_id !== id)}
                      >
                        <input
                          type="checkbox"
                          id={`s-${s.id}`}
                          name="site"
                          value={s.id}
                          checked={mine.includes(s.id)}
                        />
                        <label for={`s-${s.id}`}>
                          {s.site_no} · {s.name}
                          {s.manager_user_id && s.manager_user_id !== id && (
                            <span class="small mut">
                              {' '}
                              (bisher: {managerName.get(s.manager_user_id) ?? '–'})
                            </span>
                          )}
                        </label>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
              <script
                dangerouslySetInnerHTML={{
                  __html: `(function(){var r=document.querySelector('[data-site-pick]');if(!r)return;
var q=r.querySelector('[data-site-q]'),n=r.querySelector('[data-site-n]');
function cnt(){n.textContent=r.querySelectorAll('input[name=site]:checked').length;
r.querySelectorAll('.site-grp').forEach(function(g){var b=g.querySelectorAll('input[name=site]'),c=g.querySelectorAll('input[name=site]:checked');var h=g.querySelector('[data-grp]');h.checked=b.length>0&&c.length===b.length;h.indeterminate=c.length>0&&c.length<b.length;});}
function norm(x){return x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');}
var oth=r.querySelector('[data-site-others]');
function filt(){var t=norm(q.value).split(/\\s+/).filter(Boolean),so=oth&&oth.checked;
r.querySelectorAll('.site-grp').forEach(function(g){var any=false;g.querySelectorAll('.site-row').forEach(function(row){var ok=(so||!row.dataset.other)&&t.every(function(w){return norm(row.dataset.text).indexOf(w)>=0});row.hidden=!ok;if(ok)any=true;});g.hidden=!any;});}
q.addEventListener('input',filt);if(oth)oth.addEventListener('change',filt);filt();
r.addEventListener('change',function(e){var t=e.target;if(t.hasAttribute('data-grp')){t.closest('.site-grp').querySelectorAll('.site-row:not([hidden]) input[name=site]').forEach(function(b){b.checked=t.checked});}cnt();});
r.querySelectorAll('[data-site-all]').forEach(function(btn){btn.addEventListener('click',function(){var v=btn.dataset.siteAll==='1';r.querySelectorAll('.site-grp:not([hidden]) .site-row:not([hidden]) input[name=site]').forEach(function(b){b.checked=v});cnt();});});
cnt();})();`,
                }}
              />
            </div>
            {!u && <p class="small mut">Nach dem Anlegen wird ein Einmal-Passwort angezeigt.</p>}
            <div class="formfoot">
              <a class="btn sec" href="/benutzer">
                Abbrechen
              </a>
              <button class="btn">{u ? 'Speichern' : 'Benutzer anlegen'}</button>
            </div>
          </form>
          {u && (
            <form
              method="post"
              action={`/benutzer/${id}/passwort`}
              class="card"
              onsubmit="return confirm('Neues Einmal-Passwort erzeugen? Das alte gilt dann nicht mehr.')"
            >
              <h3>Passwort vergessen / gesperrt?</h3>
              <p class="small mut" style="margin-top:0">
                Erzeugt ein Einmal-Passwort und hebt eine Sperre auf.
              </p>
              <button class="btn sec">Einmal-Passwort erzeugen</button>
            </form>
          )}
        </div>
      </>,
    );
    // Seite mit Einmal-Passwort nicht zwischenspeichern
    if (pw) res.headers.set('Cache-Control', 'no-store');
    return res;
  };

  app.get(`/benutzer/:id{${UUID}}`, (c) => userPage(c, c.req.param('id'), null));

  app.post(`/benutzer/:id{${UUID}}`, async (c) => {
    const id = c.req.param('id');
    const b = await c.req.parseBody({ all: true });
    const one = (k: string) => (typeof b[k] === 'string' ? (b[k] as string).trim() : '');
    const role = one('role') as Role;
    if (!(role in ROLE_LABEL)) throw new BusinessError('Rolle ungültig');
    const existing = await getUser(sql, id);
    if (!existing) {
      const tmp = oneTimePassword();
      const r = await createUser(
        sql,
        {
          id,
          login: one('login'),
          name: one('name'),
          email: one('email') || null,
          role,
          password: tmp,
          mustChange: true,
        },
        c.get('actor'),
      );
      if (!r.created)
        return back(c, `/benutzer/${id}`, {
          ok: 'Benutzer war schon angelegt. Bei Bedarf Einmal-Passwort neu erzeugen.',
        });
      await updateUser(
        sql,
        id,
        {
          name: one('name'),
          email: one('email') || null,
          phone: one('phone') || null,
          role,
          active: true,
          siteIds: arr(b, 'site'),
          expectedVersion: null,
        },
        c.get('actor'),
      );
      await saveEmployeeLink(sql, id, one('employee_id') || null, c.get('actor'));
      return userPage(c, id, tmp, 'Benutzer angelegt.');
    }
    await updateUser(
      sql,
      id,
      {
        name: one('name'),
        email: one('email') || null,
        phone: one('phone') || null,
        role,
        active: b.active === 'on',
        siteIds: arr(b, 'site'),
        expectedVersion: typeof b.version === 'string' && b.version ? Number(b.version) : null,
        ...(one('login') ? { login: one('login') } : {}),
      },
      c.get('actor'),
    );
    await saveEmployeeLink(sql, id, one('employee_id') || null, c.get('actor'));
    return back(c, `/benutzer/${id}`, { ok: 'Gespeichert.' });
  });

  app.post(`/benutzer/:id{${UUID}}/passwort`, async (c) => {
    const id = c.req.param('id');
    const pw = await resetPassword(sql, id, c.get('actor'));
    return userPage(c, id, pw, 'Einmal-Passwort erzeugt, Sperre aufgehoben.');
  });
}
