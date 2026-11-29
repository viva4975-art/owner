import { randomUUID } from 'node:crypto';
import { todayBerlin } from '../domain/invoice/calc.js';
import {
  BRANCH_PHASES,
  type PlanItem,
  addPlanItem,
  branchStats,
  canSwitchBranch,
  deletePlanItem,
  listBranches,
  listPlan,
  phaseOf,
  saveBranch,
  seedPlan,
  setPlanDone,
  setUserBranch,
  updatePlanItem,
} from '../services/branches.js';
import { branchPlanPdf } from '../services/branch-plan-pdf.js';
import { BusinessError } from '../services/errors.js';
import { fullName } from '../services/users.js';
import type { Ctx } from './app.js';
import { type Body, str } from './forms.js';
import { dateDe, euro, PageHead } from './layout.js';

const UUID = '[0-9a-f-]{36}';
const eur = (c: number) => euro(BigInt(Math.round(c)));
const dateOrNull = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

/**
 * Niederlassungen (Ahmed 29.11.): Wechsel oben in der Kopfzeile (nur Büro-Rollen) und je Niederlassung eine
 * Aufbau-Seite mit Kennzahlen, Phase nach monatlichem Vertragsumsatz und Checkliste (100-Tage-Plan).
 */
export function registerBranchRoutes({ app, deps, page, back }: Ctx) {
  const { sql } = deps;

  app.post('/niederlassung/wechseln', async (c) => {
    const u = c.get('user');
    const b = (await c.req.parseBody()) as Body;
    const ret = typeof b.zurueck === 'string' ? b.zurueck : '/';
    const safe = ret.startsWith('/') && !ret.startsWith('//') ? ret : '/';
    if (!canSwitchBranch(u.role)) return c.redirect(safe, 303);
    const id = typeof b.branch === 'string' ? b.branch : '';
    await setUserBranch(sql, u.id, /^[0-9a-f-]{36}$/.test(id) ? id : null);
    return c.redirect(safe, 303);
  });

  app.get('/niederlassungen', async (c) => {
    const branches = await listBranches(sql, { all: true });
    const stats = await Promise.all(branches.map((b) => branchStats(sql, b.id)));
    const admin = c.get('user').role === 'admin';
    return page(
      c,
      'Niederlassungen',
      'verwaltung',
      <>
        <PageHead title="Niederlassungen" />
        <p class="mut" style="max-width:820px">
          Eine Firma, mehrere Standorte. Kunden, Objekte, Mitarbeitende, Akquise und Ausschreibungen gehören
          zu einer Niederlassung. Oben rechts wählen Büro-Rollen, welche Niederlassung sie sehen – neue
          Einträge landen in der gewählten. Rechnungen, Nummernkreise und Buchhaltung bleiben gemeinsam.
        </p>
        <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:16px">
          {branches.map((b, i) => {
            const s = stats[i]!;
            const ph = phaseOf(s.monthly_cents);
            return (
              <div class="card accent">
                <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px">
                  <h3 style="margin:0">
                    <a href={`/niederlassungen/${b.id}`}>{b.name}</a>
                  </h3>
                  <span class="badge">
                    {b.is_main ? 'Hauptsitz' : `Phase ${ph.no}: ${ph.name}`}
                    {!b.active && ' · inaktiv'}
                  </span>
                </div>
                <div class="small mut">
                  {[b.street, [b.postal_code, b.city].filter(Boolean).join(' ')].filter(Boolean).join(', ')} ·
                  Feiertage {b.region === 'BW' ? 'Baden-Württemberg' : 'Bayern'}
                </div>
                <table style="margin-top:8px">
                  <tbody>
                    <tr>
                      <td>Vertragsumsatz / Monat</td>
                      <td class="r">
                        <b>{eur(s.monthly_cents)}</b>
                      </td>
                    </tr>
                    <tr>
                      <td>Kunden · Objekte · Mitarbeitende</td>
                      <td class="r">
                        {s.customers} · {s.sites} · {s.employees}
                      </td>
                    </tr>
                    <tr>
                      <td>Akquise offen · Angebote offen</td>
                      <td class="r">
                        {s.prospects_open} · {s.offers_open}
                      </td>
                    </tr>
                  </tbody>
                </table>
                <div class="actions" style="margin-top:10px">
                  <a class="btn sm" href={`/niederlassungen/${b.id}`}>
                    {b.is_main ? 'Ansehen' : 'Aufbau & Plan'}
                  </a>
                  {admin && (
                    <a class="btn sm sec" href={`/niederlassungen/${b.id}/bearbeiten`}>
                      Bearbeiten
                    </a>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </>,
    );
  });

  app.get(`/niederlassungen/:id{${UUID}}/bearbeiten`, async (c) => {
    if (c.get('user').role !== 'admin') return back(c, '/niederlassungen', { fehler: 'Nur Admin' });
    const b = (await listBranches(sql, { all: true })).find((x) => x.id === c.req.param('id'));
    if (!b) return c.notFound();
    return page(
      c,
      `Niederlassung ${b.name}`,
      'verwaltung',
      <>
        <PageHead
          title={`Niederlassung ${b.name} bearbeiten`}
          crumbs={[['Niederlassungen', '/niederlassungen']]}
        />
        <form method="post" class="card" style="max-width:720px">
          <div class="grid">
            <label for="name">Name</label>
            <input id="name" name="name" value={b.name} required maxlength={80} />
            <label for="street">Straße</label>
            <input id="street" name="street" value={b.street ?? ''} />
            <label for="postal_code">PLZ</label>
            <input id="postal_code" name="postal_code" value={b.postal_code ?? ''} />
            <label for="city">Ort</label>
            <input id="city" name="city" value={b.city ?? ''} />
            <label for="phone">Telefon</label>
            <input id="phone" name="phone" value={b.phone ?? ''} />
            <label for="email">E-Mail</label>
            <input id="email" name="email" type="email" value={b.email ?? ''} />
            <label for="region">Feiertage</label>
            <select id="region" name="region">
              <option value="BY" selected={b.region === 'BY'}>
                Bayern
              </option>
              <option value="BW" selected={b.region === 'BW'}>
                Baden-Württemberg
              </option>
            </select>
            <label for="active">Aktiv</label>
            <input
              id="active"
              name="active"
              type="checkbox"
              value="1"
              checked={b.active}
              disabled={b.is_main}
            />
          </div>
          <div class="form-foot">
            <button class="btn">Speichern</button>
          </div>
        </form>
      </>,
    );
  });

  app.post(`/niederlassungen/:id{${UUID}}/bearbeiten`, async (c) => {
    const id = c.req.param('id');
    if (c.get('user').role !== 'admin') return back(c, '/niederlassungen', { fehler: 'Nur Admin' });
    const b = (await c.req.parseBody()) as Body;
    const main = (await listBranches(sql, { all: true })).find((x) => x.id === id)?.is_main;
    try {
      await saveBranch(
        sql,
        id,
        {
          name: str(b, 'name') ?? '',
          street: str(b, 'street') ?? null,
          postal_code: str(b, 'postal_code') ?? null,
          city: str(b, 'city') ?? null,
          phone: str(b, 'phone') ?? null,
          email: str(b, 'email') ?? null,
          region: str(b, 'region') === 'BW' ? 'BW' : 'BY',
          active: !!main || str(b, 'active') === '1',
        },
        c.get('actor'),
      );
      return back(c, '/niederlassungen', { ok: 'Niederlassung gespeichert.' });
    } catch (e) {
      if (e instanceof BusinessError)
        return back(c, `/niederlassungen/${id}/bearbeiten`, { fehler: e.message });
      throw e;
    }
  });

  app.get(`/niederlassungen/:id{${UUID}}`, async (c) => {
    const b = (await listBranches(sql, { all: true })).find((x) => x.id === c.req.param('id'));
    if (!b) return c.notFound();
    const [s, plan] = await Promise.all([branchStats(sql, b.id), listPlan(sql, b.id)]);
    const ph = phaseOf(s.monthly_cents);
    const next = BRANCH_PHASES.find((p) => p.no === ph.no + 1);
    const pct = next
      ? Math.min(100, Math.round(((s.monthly_cents - ph.from) / (next.from - ph.from)) * 100))
      : 100;
    const groups = new Map<string, PlanItem[]>();
    for (const it of plan) groups.set(it.phase, [...(groups.get(it.phase) ?? []), it]);
    const done = plan.filter((p) => p.done_at).length;
    const today = todayBerlin();
    const self = c.get('user').role === 'admin' || canSwitchBranch(c.get('user').role);
    return page(
      c,
      `Niederlassung ${b.name}`,
      'verwaltung',
      <>
        <PageHead title={`Niederlassung ${b.name}`} crumbs={[['Niederlassungen', '/niederlassungen']]}>
          <a class="btn sm" href={`/niederlassungen/${b.id}/plan.pdf`} target="_blank">
            Aufbauplan als PDF
          </a>
          {self && (
            <form method="post" action="/niederlassung/wechseln" style="display:inline">
              <input type="hidden" name="branch" value={b.id} />
              <input type="hidden" name="zurueck" value="/akquise" />
              <button class="btn sm sec">Zu {b.name} wechseln → Akquise</button>
            </form>
          )}
        </PageHead>

        <div class="kpis">
          <div class="kpi">
            <div class="l">Vertragsumsatz / Monat</div>
            <div class="v">{eur(s.monthly_cents)}</div>
            <div class="small mut">aus laufenden Leistungen</div>
          </div>
          <div class="kpi">
            <div class="l">Kunden · Objekte</div>
            <div class="v">
              {s.customers} · {s.sites}
            </div>
          </div>
          <div class="kpi">
            <div class="l">Mitarbeitende</div>
            <div class="v">{s.employees}</div>
          </div>
          <div class="kpi">
            <div class="l">Akquise offen / gewonnen</div>
            <div class="v">
              <a href="/akquise">{s.prospects_open}</a> / {s.prospects_won}
            </div>
          </div>
          <div class="kpi">
            <div class="l">Angebote offen</div>
            <div class="v">{s.offers_open}</div>
            <div class="small mut">
              versendet: {eur(s.offers_open_monthly_cents)} / Monat · {eur(s.offers_open_net_cents)} einmalig
            </div>
          </div>
          <div class="kpi">
            <div class="l">Ausschreibungen offen</div>
            <div class="v">{s.tenders_open}</div>
          </div>
        </div>

        <div class="card accent">
          <h3 style="margin-top:0">
            Phase {ph.no} von 5: {ph.name}
          </h3>
          <p style="margin:4px 0 10px">{ph.goal}</p>
          {next && (
            <>
              <div style="height:10px;background:var(--line,#e5e5ea);border-radius:6px;overflow:hidden">
                <div style={`height:100%;width:${pct}%;background:var(--acc,#811d40)`} />
              </div>
              <div class="small mut" style="margin-top:4px">
                Nächste Phase „{next.name}“ ab {eur(next.from)} / Monat – noch{' '}
                {eur(next.from - s.monthly_cents)}
              </div>
            </>
          )}
          <table style="margin-top:12px">
            <thead>
              <tr>
                <th>Phase</th>
                <th>Vertragsumsatz / Monat</th>
                <th>Ziel</th>
              </tr>
            </thead>
            <tbody>
              {BRANCH_PHASES.map((p) => (
                <tr style={p.no === ph.no ? 'font-weight:600' : undefined}>
                  <td class="nowrap">
                    {p.no}. {p.name}
                  </td>
                  <td class="nowrap">
                    {p.to === Infinity ? `ab ${eur(p.from)}` : `${eur(p.from)} – ${eur(p.to)}`}
                  </td>
                  <td>{p.goal}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap">
            <h3 style="margin:0">Aufbau-Plan {plan.length > 0 && `(${done} von ${plan.length} erledigt)`}</h3>
          </div>
          {plan.length === 0 ? (
            <form
              method="post"
              action={`/niederlassungen/${b.id}/plan/start`}
              class="actions"
              style="margin-top:10px"
            >
              <label for="start">Start am</label>
              <input id="start" name="start" type="date" value={today} required />
              <button class="btn">100-Tage-Plan anlegen</button>
              <span class="small mut">Legt {19} Schritte mit Fälligkeit an – danach frei änderbar.</span>
            </form>
          ) : (
            [...groups.entries()].map(([phase, items]) => (
              <>
                <h4 style="margin:16px 0 6px">{phase}</h4>
                <table>
                  <tbody>
                    {items.map((it) => {
                      const late = !it.done_at && it.due_on && it.due_on < today;
                      return (
                        <tr>
                          <td style="width:34px">
                            <form method="post" action={`/niederlassungen/plan/${it.id}/erledigt`}>
                              <input type="hidden" name="done" value={it.done_at ? '0' : '1'} />
                              <input type="hidden" name="zurueck" value={`/niederlassungen/${b.id}`} />
                              <button
                                class="btn ghost sm"
                                title={it.done_at ? 'wieder offen' : 'erledigt'}
                                aria-label={it.done_at ? 'wieder offen' : 'erledigt'}
                              >
                                {it.done_at ? '☑' : '☐'}
                              </button>
                            </form>
                          </td>
                          <td style={it.done_at ? 'text-decoration:line-through;color:#7d7d84' : undefined}>
                            {it.title}
                            {it.note && <div class="small mut">{it.note}</div>}
                            {it.done_at && (
                              <div class="small mut">
                                erledigt {dateDe(it.done_at.toISOString().slice(0, 10))} · {it.done_by}
                              </div>
                            )}
                          </td>
                          <td class="nowrap small" style={late ? 'color:#b42318;font-weight:600' : undefined}>
                            {it.due_on ? `bis ${dateDe(it.due_on)}` : ''}
                          </td>
                          <td class="small">{it.owner ?? ''}</td>
                          <td class="nowrap">
                            <details class="dd">
                              <summary class="btn ghost sm">ändern</summary>
                              <div class="menu" style="min-width:280px;padding:10px">
                                <form method="post" action={`/niederlassungen/plan/${it.id}`}>
                                  <input type="hidden" name="zurueck" value={`/niederlassungen/${b.id}`} />
                                  <label for={`o-${it.id}`}>Zuständig</label>
                                  <input
                                    id={`o-${it.id}`}
                                    name="owner"
                                    value={it.owner ?? ''}
                                    maxlength={80}
                                  />
                                  <label for={`d-${it.id}`}>Fällig bis</label>
                                  <input
                                    id={`d-${it.id}`}
                                    name="due_on"
                                    type="date"
                                    value={it.due_on ?? ''}
                                  />
                                  <label for={`n-${it.id}`}>Notiz</label>
                                  <input
                                    id={`n-${it.id}`}
                                    name="note"
                                    value={it.note ?? ''}
                                    maxlength={500}
                                  />
                                  <div class="actions" style="margin-top:8px">
                                    <button class="btn sm">Speichern</button>
                                    <button
                                      class="btn sm danger"
                                      formaction={`/niederlassungen/plan/${it.id}/loeschen`}
                                      data-confirm="Schritt löschen?"
                                    >
                                      Löschen
                                    </button>
                                  </div>
                                </form>
                              </div>
                            </details>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </>
            ))
          )}
          {plan.length > 0 && (
            <details style="margin-top:14px">
              <summary>+ Schritt hinzufügen</summary>
              <form
                method="post"
                action={`/niederlassungen/${b.id}/plan`}
                class="grid"
                style="margin-top:8px"
              >
                <input type="hidden" name="id" value={randomUUID()} />
                <label for="np-title">Schritt</label>
                <input id="np-title" name="title" required maxlength={200} />
                <label for="np-phase">Abschnitt</label>
                <select id="np-phase" name="phase">
                  {[...groups.keys(), 'Weitere Schritte']
                    .filter((v, i, a) => a.indexOf(v) === i)
                    .map((p) => (
                      <option>{p}</option>
                    ))}
                </select>
                <label for="np-due">Fällig bis</label>
                <input id="np-due" name="due_on" type="date" />
                <label for="np-owner">Zuständig</label>
                <input id="np-owner" name="owner" maxlength={80} />
                <div class="form-foot">
                  <button class="btn">Hinzufügen</button>
                </div>
              </form>
            </details>
          )}
        </div>
      </>,
    );
  });

  app.get(`/niederlassungen/:id{${UUID}}/plan.pdf`, async (c) => {
    const r = await branchPlanPdf(sql, c.req.param('id'));
    if (!r) return c.notFound();
    return c.body(r.pdf as Uint8Array<ArrayBuffer>, 200, {
      'content-type': 'application/pdf',
      'content-disposition': `inline; filename="${r.filename}"`,
    });
  });

  app.post(`/niederlassungen/:id{${UUID}}/plan/start`, async (c) => {
    const id = c.req.param('id');
    const b = (await c.req.parseBody()) as Body;
    const start = dateOrNull(str(b, 'start') ?? '') ?? todayBerlin();
    const n = await seedPlan(sql, id, start, fullName(c.get('user')));
    return back(c, `/niederlassungen/${id}`, {
      ok: n ? `${n} Schritte angelegt.` : 'Plan war schon angelegt.',
    });
  });

  app.post(`/niederlassungen/:id{${UUID}}/plan`, async (c) => {
    const id = c.req.param('id');
    const b = (await c.req.parseBody()) as Body;
    const itemId = str(b, 'id') ?? '';
    try {
      await addPlanItem(sql, id, {
        id: /^[0-9a-f-]{36}$/.test(itemId) ? itemId : randomUUID(),
        phase: str(b, 'phase') ?? '',
        title: str(b, 'title') ?? '',
        due_on: dateOrNull(str(b, 'due_on') ?? ''),
        owner: str(b, 'owner') ?? null,
      });
      return back(c, `/niederlassungen/${id}`, { ok: 'Schritt hinzugefügt.' });
    } catch (e) {
      if (e instanceof BusinessError) return back(c, `/niederlassungen/${id}`, { fehler: e.message });
      throw e;
    }
  });

  const ret = (v: string | null) =>
    v && /^\/niederlassungen\/[0-9a-f-]{36}$/.test(v) ? v : '/niederlassungen';

  app.post(`/niederlassungen/plan/:item{${UUID}}/erledigt`, async (c) => {
    const b = (await c.req.parseBody()) as Body;
    await setPlanDone(sql, c.req.param('item'), str(b, 'done') === '1', fullName(c.get('user')));
    return back(c, ret(str(b, 'zurueck')), {});
  });
  app.post(`/niederlassungen/plan/:item{${UUID}}`, async (c) => {
    const b = (await c.req.parseBody()) as Body;
    await updatePlanItem(sql, c.req.param('item'), {
      owner: str(b, 'owner') ?? null,
      due_on: dateOrNull(str(b, 'due_on') ?? ''),
      note: str(b, 'note') ?? null,
    });
    return back(c, ret(str(b, 'zurueck')), { ok: 'Gespeichert.' });
  });
  app.post(`/niederlassungen/plan/:item{${UUID}}/loeschen`, async (c) => {
    const b = (await c.req.parseBody()) as Body;
    await deletePlanItem(sql, c.req.param('item'), fullName(c.get('user')));
    return back(c, ret(str(b, 'zurueck')), { ok: 'Schritt gelöscht.' });
  });
}
