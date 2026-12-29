import type { Context } from 'hono';
import type { Child } from 'hono/jsx';
import { todayBerlin } from '../domain/invoice/calc.js';
import { BLANK_PERSON, renderLeavePlanPdf } from '../pdf/leave-plan.js';
import { leavePlanEmployees, leavePlanPeople } from '../services/leave-plan.js';
import type { AppEnv, Ctx } from './app.js';
import { anz } from './layout.js';

/* Urlaubsplanung zum Ankreuzen drucken (Ahmed 29.12.): je Mitarbeiter/in eine Seite, Objektleitung nur ihre Leute. */

/** „Abgabe bis“ gilt sofort für alle Druck-Knöpfe, auch ohne „Anzeigen“ */
const DUE_JS = `var v=this.value;document.querySelectorAll('a[data-plan]').forEach(function(a){var u=new window.URL(a.href);u.searchParams.set('abgabe',v);a.href=u.pathname+u.search});document.querySelectorAll('[data-plan-due]').forEach(function(i){i.value=v})`;

export function registerLeavePlanRoutes(
  ctx: Ctx,
  shell: (c: Context<AppEnv>, active: string, body: Child) => Response | Promise<Response>,
) {
  const { app, deps } = ctx;
  const { sql } = deps;

  const params = (c: Context<AppEnv>) => {
    const t = todayBerlin();
    const now = Number(t.slice(0, 4));
    // ab Oktober wird das nächste Jahr geplant
    const std = Number(t.slice(5, 7)) >= 10 ? now + 1 : now;
    const j = Number(c.req.query('jahr'));
    const due = c.req.query('abgabe') ?? '';
    const ol = c.req.query('ol') ?? '';
    return {
      now,
      year: Number.isInteger(j) && j >= now && j <= now + 2 ? j : std,
      due: /^\d{4}-\d{2}-\d{2}$/.test(due) ? due : '',
      ol: !c.get('sites') && /^[0-9a-f-]{36}$/.test(ol) ? ol : '',
    };
  };
  const employees = (c: Context<AppEnv>, year: number, ol: string) =>
    leavePlanEmployees(sql, {
      year,
      siteIds: c.get('sites') ?? null,
      employeeIds: c.get('sites') ? null : (c.get('scope')?.emp ?? null),
      managerId: ol || null,
    });

  app.get('/urlaub/planung', async (c) => {
    const { now, year, due, ol } = params(c);
    const list = await employees(c, year, ol);
    const all = ol ? await employees(c, year, '') : list;
    const managers = new Map<string, string>();
    for (const e of all)
      for (const s of e.sites) if (s.manager_id) managers.set(s.manager_id, s.manager ?? '–');
    const qs = new URLSearchParams({
      jahr: String(year),
      ...(ol ? { ol } : {}),
      ...(due ? { abgabe: due } : {}),
    });
    return shell(
      c,
      'planung',
      <>
        <p class="mut">
          Jahreskalender zum Ankreuzen mit Feiertagen und Schulferien – je Mitarbeiter/in eine Seite.
        </p>
        <form method="get" class="ls-bar">
          <select name="jahr" aria-label="Jahr" style="width:110px">
            {[now, now + 1, now + 2].map((y) => (
              <option value={String(y)} selected={y === year}>
                {y}
              </option>
            ))}
          </select>
          {!c.get('sites') && (
            <select name="ol" aria-label="Objektleitung" style="width:240px">
              <option value="">Alle Objektleitungen</option>
              {[...managers]
                .sort((a, b) => a[1].localeCompare(b[1], 'de'))
                .map(([id, n]) => (
                  <option value={id} selected={id === ol}>
                    {n}
                  </option>
                ))}
            </select>
          )}
          <label class="small">
            Abgabe bis <input type="date" name="abgabe" value={due} onchange={DUE_JS} />
          </label>
          <button class="btn sec">Anzeigen</button>
        </form>
        <div class="row" style="gap:8px;margin:12px 0">
          {list.length > 0 && (
            <a class="btn" data-plan href={`/urlaub/planung.pdf?${qs}`} target="_blank">
              Alle drucken ({anz(list.length, 'Seite', 'Seiten')})
            </a>
          )}
          <a class="btn sec" data-plan href={`/urlaub/planung.pdf?${qs}&leer=1`} target="_blank">
            Leere Vorlage
          </a>
        </div>
        {list.length === 0 ? (
          <p class="empty">Keine Mitarbeitenden gefunden.</p>
        ) : (
          <form method="get" action="/urlaub/planung.pdf" target="_blank">
            <input type="hidden" name="jahr" value={String(year)} />
            {ol && <input type="hidden" name="ol" value={ol} />}
            <input type="hidden" name="abgabe" value={due} data-plan-due />
            <input type="hidden" name="auswahl" value="1" />
            <div class="tbl">
              <table class="list">
                <thead>
                  <tr>
                    <th style="padding-left:42px!important">Mitarbeiter/in</th>
                    <th>Objekte</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((e) => (
                    <tr>
                      <td>
                        <label style="display:flex;gap:10px;align-items:center;padding-left:12px;cursor:pointer">
                          <input type="checkbox" name="p" value={e.personnel_no} aria-label={e.name} />
                          <span>
                            <b>{e.name}</b> <span class="mut small">Nr. {e.personnel_no}</span>
                          </span>
                        </label>
                      </td>
                      <td class="small">{e.sites.map((s) => s.name).join(', ') || '–'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p>
              <button class="btn sec">Nur Markierte drucken</button>
            </p>
          </form>
        )}
      </>,
    );
  });

  app.get('/urlaub/planung.pdf', async (c) => {
    const { year, due, ol } = params(c);
    let people = [BLANK_PERSON];
    if (c.req.query('leer') !== '1') {
      const list = await employees(c, year, ol);
      const want = new Set(c.req.queries('p') ?? []);
      const pick = c.req.query('auswahl') === '1' ? list.filter((e) => want.has(e.personnel_no)) : list;
      if (!pick.length)
        return c.redirect(`/urlaub/planung?jahr=${year}&fehler=Bitte+Mitarbeitende+markieren`);
      people = await leavePlanPeople(sql, pick, year, true);
    }
    const [co] = await sql<{ name: string }[]>`select legal_name as name from app.company where id = 1`;
    const pdf = await renderLeavePlanPdf({ year, people, due, company: co?.name ?? 'Viva-Deluxe' });
    return new Response(pdf, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="Urlaubsplanung-${year}.pdf"`,
        'Cache-Control': 'private, no-store',
      },
    });
  });
}
