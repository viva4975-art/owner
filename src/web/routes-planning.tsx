import { EmployeePlanList, type PlanRowLite, type SiteLite } from './pages-employee-calendar.js';
import { EMPLOYMENT_TYPES } from '../services/employees.js';
import { isoWeekOf } from '../domain/invoice/calc.js';
import { AbsenceKindPicker, DateRangePicker } from './absence-kind-picker.js';
import { safeReturn } from './routes-planning-board.js';
import { canAccess } from './permissions.js';
import { registerLeavePlanRoutes } from './routes-leave-plan.js';
import { randomUUID } from 'node:crypto';
import type { Context } from 'hono';
import type { Child, FC } from 'hono/jsx';
import { todayBerlin } from '../domain/invoice/calc.js';
import { addDays, holidayName, isoWeekday, mondayOf } from '../domain/time/holidays.js';
import {
  type AbsenceKind,
  type AbsenceRow,
  ABSENCE_LABEL,
  ABSENCE_STATUS_LABEL,
  decideAbsence,
  deleteAbsence,
  getAbsence,
  updateAbsence,
  leaveBalance,
  leaveExitPreview,
  leaveBreakdown,
  listAbsences,
  addLeaveExtra,
  addLeavePayout,
  deleteLeaveExtra,
  deleteLeavePayout,
  listLeaveExtra,
  listLeavePayouts,
  requestAbsence,
  requestVacationUpToLeave,
  plannedAtSites,
  applicationDate,
} from '../services/absences.js';
import { maxAbsentPerSite, siteAbsenceDays, siteOverlaps } from '../services/leave-overlap.js';
import { SiteOptions } from './site-options.js';
import { isOpen, leaveWarnings, warningText } from '../services/leave-warnings.js';
import { listEmployees } from '../services/employees.js';
import { BusinessError } from '../services/errors.js';
import {
  type ShiftPlanRow,
  WEEKDAYS,
  WEEKDAYS_SHORT,
  deleteShiftPlans,
  endShiftPlan,
  hm,
  listShiftPlans,
  plannedShifts,
} from '../services/time.js';
import { type AppEnv, type Ctx, UUID, assertSite } from './app.js';
import {
  CAL_VIEWS,
  type CalView,
  CalSummary,
  NextShifts,
  SiteCalendar,
  calRange,
} from './pages-site-calendar.js';
import { PageHead, type Tab, Tabs, dateDe, anz, initials } from './layout.js';
import { renderTablePdf } from '../pdf/table.js';
import { ABSENCE_COLORS, ABSENCE_KINDS, absenceCss, rgb01 } from '../domain/time/absence-colors.js';

const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isMonth = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}$/.test(v);
const UK_CSS = `
.uk tr.uk-site td{font-size:11px;font-weight:600;text-align:center;color:#5b5b63;background:#fafafa}
.uk tr.uk-site td.uk-name{text-align:left}
.uk tr.uk-site td.uk-full{background:#fdf3d6;color:#7a5a00}
.uk tr.uk-site td.uk-over{background:#fbe0e0;color:#a4161a}
.uk-bar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px}
.uk-nav{display:flex;align-items:center;gap:8px}.uk-nav b{min-width:130px;text-align:center;font-size:17px}
.uk-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin-bottom:12px}
.uk-kpis>div{background:#fff;border:1px solid var(--line);border-radius:8px;padding:10px 14px}
.uk-kpis span{display:block;font-size:12px;color:var(--mut)}.uk-kpis b{font-size:22px}
.uk-filter{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:12px}
.uk-filter input[name=q]{max-width:220px}.uk-filter select{max-width:170px}
.uk-legend{display:flex;gap:10px;flex-wrap:wrap;margin-left:auto;font-size:12px;color:var(--mut)}
.uk-legend i{display:inline-block;width:14px;height:10px;border-radius:3px;margin-right:4px;vertical-align:-1px}
.uk-wrap{overflow:auto;max-height:75vh}
table.uk{border-collapse:separate;border-spacing:0;font-size:12px;width:100%}
table.uk th,table.uk td{padding:0;height:30px;vertical-align:middle;border-bottom:1px solid var(--line);text-align:center;min-width:34px}
table.uk thead th{position:sticky;top:0;background:#f7f7f9;z-index:2;font-weight:600;line-height:1.1;padding:4px 0}
table.uk thead th span{display:block;font-size:10px;font-weight:400;color:var(--mut)}
table.uk .uk-name{position:sticky;left:0;background:#fff;z-index:1;text-align:left;padding:0 10px;white-space:nowrap;min-width:190px}
table.uk thead .uk-name{z-index:3;background:#f7f7f9!important;left:0!important;position:sticky!important}table.uk tbody .uk-name{background:#fff!important}
table.uk td.off,table.uk th.off{background:#f1f2f5}
table.uk thead th.today{background:#5a0e27!important;color:#fff!important}table.uk thead th.today span{color:#f3d6e0!important}table.uk td.today{background:#F3E1E8!important;box-shadow:inset 2px 0 #5a0e27,inset -2px 0 #5a0e27}
table.uk td.r,table.uk th.r{padding:0 8px;text-align:right;min-width:34px}
.uk-b{display:block;height:20px;margin:0 -1px;line-height:20px;font-weight:700;font-size:11px;color:#fff;text-decoration:none}
.uk-b.s{margin-left:3px;border-top-left-radius:6px;border-bottom-left-radius:6px}
.uk-b.e{margin-right:3px;border-top-right-radius:6px;border-bottom-right-radius:6px}
.uk-b.o{opacity:.45}.uk-b.req{opacity:.5;background-image:repeating-linear-gradient(45deg,transparent 0 4px,rgba(255,255,255,.35) 4px 8px)}
${absenceCss(
  (k) => `.uk-${k}`,
  (c) => `background:${c.solid}`,
)}
/* Darstellung wie Blink (Ahmed 10.12.): Wochen-Kopfzeile, Namenskreise, Balken mit Art und Zeitraum. */
table.uk{width:auto;font-size:12.5px}
table.uk th,table.uk td{height:46px;min-width:40px;width:40px;max-width:40px;border-bottom:1px solid #ececf0}
table.uk td+td,table.uk th+th{border-left:1px solid #f1f1f4}
table.uk thead tr.uk-kw th{height:26px;font-size:12.5px;font-weight:600;color:#5A0E27;background:#fff!important;border-bottom:0;border-left:1px solid #e4e4e8}
table.uk thead tr.uk-days th{top:26px;height:36px;background:#fff;font-size:13px;color:#1d1d1f}
table.uk thead tr.uk-days th span{font-size:10.5px;color:#8a8a90}
table.uk thead tr.uk-days th.off{background:#f4f4f6}
table.uk thead .uk-name{vertical-align:middle;font-size:12.5px;color:#55555a;font-weight:600;width:auto;max-width:none}
table.uk .uk-name{min-width:220px;width:220px;max-width:220px;padding:0 12px!important}
.uk-nc{display:flex;align-items:center;gap:10px;min-width:0}
table.uk td.off{background:#f6f6f8}
table.uk td.r,table.uk th.r{width:auto;max-width:none}
.uk-av{width:30px;height:30px;border-radius:50%;flex:none;display:flex;align-items:center;justify-content:center;background:#f3e6eb;color:#5A0E27;font-size:11.5px;font-weight:700;text-transform:uppercase}
.uk-nm{display:flex;flex-direction:column;min-width:0;line-height:1.25}
.uk-nm a{font-weight:600;color:#1d1d1f;overflow:hidden;text-overflow:ellipsis}
.uk-sub{font-size:11.5px;color:#8a8a90;overflow:hidden;text-overflow:ellipsis}
table.uk td:not(.uk-name){position:relative;overflow:visible}
.uk-b{height:36px;margin:0 0 0 -1px;border-radius:0}
.uk-b.s{margin-left:4px;border-top-left-radius:7px;border-bottom-left-radius:7px}
.uk-b.e{margin-right:4px;border-top-right-radius:7px;border-bottom-right-radius:7px}
.uk-b.o{opacity:1;background-image:linear-gradient(rgba(255,255,255,.42),rgba(255,255,255,.42))}
.uk-b.req{opacity:1;background-image:none;border-top:1.5px dashed currentColor;border-bottom:1.5px dashed currentColor;box-sizing:border-box}
.uk-b.req.s{border-left:1.5px dashed currentColor}.uk-b.req.e{border-right:1.5px dashed currentColor}
.uk-lbl{position:absolute;z-index:1;left:7px;text-overflow:ellipsis;top:50%;transform:translateY(-50%);display:flex;flex-direction:column;align-items:flex-start;line-height:1.2;text-align:left;white-space:nowrap;overflow:hidden;pointer-events:none;color:#fff;font-weight:400}
.uk-lbl b,.uk-lbl span{max-width:100%;overflow:hidden;text-overflow:ellipsis}.uk-lbl b{font-size:11.5px;font-weight:600}.uk-lbl span{font-size:10.5px;opacity:.95}
${absenceCss(
  (k) => `.uk-b.req.uk-${k}`,
  (c) => `color:${c.ink};background:${c.tint}!important`,
)}
.uk-b.req .uk-lbl{color:inherit}
html body main .uk-wrap table.uk tbody tr td.uk-name{z-index:6!important;background:#fff!important;background-color:#fff!important}table.uk thead th{z-index:4}table.uk thead .uk-name{z-index:5}
@media (max-width:760px){.uk-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.uk-legend{margin-left:0}
table.uk .uk-name{min-width:130px;max-width:130px;overflow:hidden;text-overflow:ellipsis}}
`;

/** Beschriftung im Balken: ab 3 Tagen Art + Zeitraum, sonst nur die Art (gekürzt). */
const BarLabel = (p: { n: number; kind: string; req: boolean; from: string; to: string }) => {
  const short = (d: string) => `${d.slice(8)}.${d.slice(5, 7)}.`;
  return (
    <span class="uk-lbl" style={`width:${p.n * 40 - 12}px`}>
      <b>
        {p.kind}
        {p.req && p.n >= 4 ? ' · beantragt' : ''}
      </b>
      {p.n >= 3 && <span>{p.from === p.to ? short(p.from) : `${short(p.from)} → ${short(p.to)}`}</span>}
    </span>
  );
};

/** Kalenderwochen über den Tagen (Kopfzeile des Urlaubskalenders). */
function kwGroups(days: string[]): { week: number; n: number }[] {
  const out: { week: number; n: number }[] = [];
  for (const d of days) {
    const w = isoWeekOf(d).week;
    const last = out[out.length - 1];
    if (last && last.week === w) last.n++;
    else out.push({ week: w, n: 1 });
  }
  return out;
}

const ABS_CODE: Record<AbsenceKind, string> = {
  urlaub: 'U',
  krank: 'K',
  kind_krank: 'KK',
  unbezahlt: 'UB',
  sonstiges: 'S',
};

const PlanTable: FC<{ plans: ShiftPlanRow[]; show: 'employee' | 'site' | 'both'; ret?: string }> = ({
  plans,
  show,
  ret,
}) => (
  <div class="tbl">
    <table>
      <thead>
        <tr>
          <th>Tag</th>
          <th>Zeit</th>
          <th class="r">Std.</th>
          {show !== 'site' && <th>Mitarbeiter</th>}
          {show !== 'employee' && <th>Objekt</th>}
          <th>gültig</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        {plans.length === 0 && (
          <tr>
            <td colspan={7}>
              <div class="empty">Noch keine Einsätze geplant.</div>
            </td>
          </tr>
        )}
        {plans.map((p) => {
          const [sh, sm] = p.start_time.split(':').map(Number) as [number, number];
          const [eh, em] = p.end_time.split(':').map(Number) as [number, number];
          const ended = p.valid_until && p.valid_until < todayBerlin();
          return (
            <tr style={ended ? 'opacity:.5' : ''}>
              <td>{WEEKDAYS[p.weekday]}</td>
              <td>
                {p.start_time}–{p.end_time}
                {p.break_minutes > 0 && <span class="mut small"> ({p.break_minutes} Min. Pause)</span>}
              </td>
              <td class="r">{hm(eh * 60 + em - sh * 60 - sm - p.break_minutes)}</td>
              {show !== 'site' && (
                <td>
                  <a href={`/personal/${p.employee_id}/einsaetze`}>{p.employee_name}</a>
                </td>
              )}
              {show !== 'employee' && (
                <td>
                  <a href={`/objekte/${p.site_id}/einsaetze`}>{p.site_name}</a>
                </td>
              )}
              <td class="small">
                ab {dateDe(p.valid_from)}
                {p.valid_until && ` bis ${dateDe(p.valid_until)}`}
              </td>
              <td>
                <a
                  class="btn sm sec"
                  href={`/einsatzplanung/${p.id}${ret ? `?zurueck=${encodeURIComponent(ret)}` : ''}`}
                >
                  Ändern
                </a>{' '}
                <form
                  method="post"
                  action={`/einsatzplanung/${p.id}/loeschen`}
                  style="display:inline"
                  onsubmit="return confirm('Einsatz löschen? Schon erfasste Zeiten bleiben erhalten.')"
                >
                  {ret && <input type="hidden" name="zurueck" value={ret} />}
                  <button class="btn sm danger">Löschen</button>
                </form>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  </div>
);

export function registerPlanningRoutes(ctx: Ctx) {
  const { app, deps, page, back, shells } = ctx;
  const { sql } = deps;

  // Tafel und „Termin oder Terminserie planen“: routes-planning-board.tsx

  app.post(`/einsatzplanung/:id{${UUID}}/beenden`, async (c) => {
    const b = await c.req.parseBody();
    if (!isDate(b.last_day)) throw new BusinessError('Datum ungültig');
    const [old] = await sql<
      { site_id: string }[]
    >`select site_id from app.shift_plans where id = ${c.req.param('id')}`;
    assertSite(c, old?.site_id);
    if (b.serie === '1') {
      // ganze Terminserie beenden
      const plans = await sql<{ id: string }[]>`
        select id from app.shift_plans
         where series_id = (select coalesce(series_id, id) from app.shift_plans where id = ${c.req.param('id')})
           and (valid_until is null or valid_until > ${b.last_day})`;
      for (const p of plans) await endShiftPlan(sql, p.id, b.last_day, c.get('actor'));
      return back(c, safeReturn(b.zurueck), { ok: 'Terminserie beendet.' });
    }
    await endShiftPlan(sql, c.req.param('id'), b.last_day, c.get('actor'));
    return back(c, safeReturn(b.zurueck), { ok: 'Einsatz beendet.' });
  });

  // Einsatz bzw. ganze Terminserie löschen (erfasste Zeiten bleiben, nur die Verknüpfung entfällt)
  // mehrere Einsätze auf einmal löschen (Einsatzliste beim Mitarbeiter: alle Wochentage einer Zeile)
  app.post('/einsatzplanung/loeschen', async (c) => {
    const b = await c.req.parseBody({ all: true });
    const ids = ([] as unknown[])
      .concat(b.ids ?? [])
      .map(String)
      .filter((x) => /^[0-9a-f-]{36}$/.test(x));
    if (!ids.length) return back(c, safeReturn(b.zurueck), { ok: 'Nichts ausgewählt.' });
    const rows = await sql<{ id: string; site_id: string }[]>`
      select id, site_id from app.shift_plans where id in ${sql(ids)}`;
    for (const r of rows) assertSite(c, r.site_id);
    const n = await deleteShiftPlans(
      sql,
      rows.map((r) => r.id),
      c.get('actor'),
    );
    return back(c, safeReturn(b.zurueck), {
      ok: `${anz(n, 'Einsatz', 'Einsätze')} gelöscht – erfasste Zeiten bleiben.`,
    });
  });

  app.post(`/einsatzplanung/:id{${UUID}}/loeschen`, async (c) => {
    const b = await c.req.parseBody();
    const id = c.req.param('id');
    const [old] = await sql<
      { site_id: string; series_id: string | null }[]
    >`select site_id, series_id from app.shift_plans where id = ${id}`;
    if (!old) return back(c, safeReturn(b.zurueck), { ok: 'Einsatz war schon gelöscht.' });
    assertSite(c, old.site_id);
    const ids =
      b.serie === '1'
        ? (
            await sql<{ id: string; site_id: string }[]>`
              select id, site_id from app.shift_plans where coalesce(series_id, id) = ${old.series_id ?? id}`
          ).map((p) => {
            assertSite(c, p.site_id);
            return p.id;
          })
        : [id];
    const n = await deleteShiftPlans(sql, ids, c.get('actor'));
    return back(c, safeReturn(b.zurueck), { ok: n > 1 ? `${n} Einsätze gelöscht.` : 'Einsatz gelöscht.' });
  });

  app.get(`/personal/:id{${UUID}}/einsaetze`, (c) =>
    shells.employee!(c, 'einsaetze', async (e) => {
      const today = todayBerlin();
      const ret = `/personal/${e.id}/einsaetze`;
      const [plans, last7] = await Promise.all([
        listShiftPlans(sql, { employeeId: e.id }),
        plannedShifts(sql, { from: addDays(today, -7), to: addDays(today, -1), employeeId: e.id }),
      ]);
      const siteIds = [...new Set(plans.map((p) => p.site_id))];
      const sites = siteIds.length
        ? await sql<SiteLite[]>`
            select s.id, c.name as customer_name, s.street, s.postal_code, s.city
              from app.sites s join app.customers c on c.id = s.customer_id where s.id in ${sql(siteIds)}`
        : [];
      const recent = new Map<string, { total: number; done: number }>();
      for (const s of last7) {
        if (s.absence || s.holiday || s.exception?.kind === 'ausfall') continue;
        const r = recent.get(s.plan.site_id) ?? { total: 0, done: 0 };
        r.total++;
        if (s.entry && s.entry.status !== 'abgelehnt') r.done++;
        recent.set(s.plan.site_id, r);
      }
      const role = c.get('user').role;
      return (
        <>
          <EmployeePlanList
            employeeId={e.id}
            plans={plans as unknown as PlanRowLite[]}
            sites={sites}
            recent={recent}
            today={today}
            ret={ret}
            canEdit={['admin', 'personal', 'objektleitung'].includes(c.get('user').role)}
          />
          <details style="margin-top:10px">
            <summary class="small mut">Einzelne Einträge (Ändern, Beenden, Löschen)</summary>
            <PlanTable plans={plans} show="site" ret={ret} />
          </details>
          {plans.length > 0 && ['admin', 'personal'].includes(role) && (
            <form
              method="post"
              action="/einsatzplanung/loeschen"
              class="actions"
              style="margin-top:14px;justify-content:flex-end"
              onsubmit={`return confirm(${JSON.stringify(
                `Alle ${plans.length} Einsätze dieser Person löschen (auch beendete)? Erfasste Zeiten bleiben erhalten, nur die Verknüpfung zum Einsatz entfällt.`,
              )})`}
            >
              <input type="hidden" name="zurueck" value={ret} />
              {plans.map((p) => (
                <input type="hidden" name="ids" value={p.id} />
              ))}
              <button class="btn sm danger">Alle Einsätze dieser Person löschen</button>
            </form>
          )}
        </>
      );
    }),
  );

  app.get(`/objekte/:id{${UUID}}/einsaetze`, (c) =>
    shells.site!(c, 'einsaetze', async (s) => {
      const today = todayBerlin();
      const q = c.req.query('ansicht');
      const view: CalView = CAL_VIEWS.some(([k]) => k === q) ? (q as CalView) : 'woche';
      const datum = c.req.query('datum');
      const date = datum && /^\d{4}-\d{2}-\d{2}$/.test(datum) ? datum : today;
      const base = `/objekte/${s.id}/einsaetze`;
      const year = date.slice(0, 4);
      const [shifts, yearShifts, upcoming] = await Promise.all([
        view === 'liste'
          ? Promise.resolve([])
          : plannedShifts(sql, { siteId: s.id, ...calRange(view, date), includeCancelled: true }),
        plannedShifts(sql, { siteId: s.id, from: `${year}-01-01`, to: `${year}-12-31` }),
        plannedShifts(sql, { siteId: s.id, from: today, to: addDays(today, 60) }),
      ]);
      const now = new Date().toLocaleTimeString('de-DE', {
        timeZone: 'Europe/Berlin',
        hour: '2-digit',
        minute: '2-digit',
      });
      const next = upcoming
        .filter((x) => !x.holiday && (x.date > today || x.plan.end_time > now))
        .slice(0, 15);
      return (
        <>
          <div class="actions" style="margin-top:0">
            <a
              class="btn sm"
              href={`/einsatzplanung/${randomUUID()}?objekt=${s.id}&zurueck=${encodeURIComponent(`/objekte/${s.id}/einsaetze`)}`}
            >
              + Einsatz planen
            </a>
            <a class="btn sm sec" href={`/einsatzplanung/vertretungen`}>
              Einsätze für abwesende Mitarbeiter
            </a>
          </div>
          {view === 'liste' ? (
            <>
              <SiteCalendar base={base} view={view} date={date} today={today} shifts={[]} />
              <PlanTable
                plans={await listShiftPlans(sql, { siteId: s.id })}
                show="employee"
                ret={`/objekte/${s.id}/einsaetze`}
              />
            </>
          ) : (
            <SiteCalendar
              base={base}
              view={view}
              date={date}
              today={today}
              shifts={shifts}
              canDeleteTime={['admin', 'personal'].includes(c.get('user').role)}
            />
          )}
          <div class="cal-side">
            <CalSummary year={year} month={date.slice(0, 7)} yearShifts={yearShifts} />
            <NextShifts shifts={next} />
          </div>
        </>
      );
    }),
  );

  // ------------------------------------------------------------------ Urlaub & Abwesenheiten

  /** Objekte für „Stunden ohne Einsatz“ (auch interne wie Büro); Objektleitung nur ihre */
  const absenceSites = async (c: Context<AppEnv>) => {
    const ol = c.get('sites');
    return (
      await sql<
        {
          id: string;
          site_no: string;
          name: string;
          customer_name: string;
          street: string | null;
          city: string | null;
        }[]
      >`select s.id, s.site_no, s.name, c.name as customer_name, s.street, s.city
          from app.sites s join app.customers c on c.id = s.customer_id
         where s.active order by c.name, s.site_no`
    ).filter((s) => !ol || ol.includes(s.id));
  };
  const hoursText = (min: number) => String(Math.round((min / 60) * 100) / 100).replace('.', ',');

  /** „Stunden ohne Einsatz“ (Ahmed 25.11.): Wochenstunden ÷ Tage/Woche, Objekt/Kostenstelle; Vorschlag aus Stammdaten */
  const HoursFields: FC<{
    sites: Awaited<ReturnType<typeof absenceSites>>;
    on?: boolean;
    weekly?: string | null;
    days?: string | null;
    siteId?: string | null;
    disabled?: boolean;
    holidayLfz?: boolean;
  }> = ({ sites, on, weekly, days, siteId, disabled, holidayLfz }) => (
    <div style="margin-top:10px">
      <input type="hidden" name="holiday_lfz_f" value="1" />
      <div class="chk" style="margin-bottom:6px">
        <input
          type="checkbox"
          id="holiday_lfz"
          name="holiday_lfz"
          value="1"
          checked={holidayLfz !== false}
          disabled={disabled}
        />
        <label for="holiday_lfz">
          Feiertage im Zeitraum als Feiertag bezahlen (Lohnfortzahlung) – abwählen, wenn der Feiertag nicht
          bezahlt wird. Einsätze „auch an Sonn- und Feiertagen“ zählen ohnehin als Abwesenheitstag.
        </label>
      </div>
      <div class="chk">
        <input
          type="checkbox"
          id="hours_mode"
          name="hours_mode"
          value="wochen"
          data-reveal="#abs-wk"
          checked={!!on}
          disabled={disabled}
        />
        <label for="hours_mode">
          Stunden ohne Einsatz – nach Wochenstunden und Tagen je Woche statt nach Einsatzplan
        </label>
      </div>
      <div id="abs-wk" class="grid" hidden={!on} style="margin-top:6px">
        <div>
          <label for="hours_weekly">Wochenstunden</label>
          <input id="hours_weekly" name="hours_weekly" inputmode="decimal" value={weekly ?? ''} required />
          <div class="small mut">Vorschlag aus den Stammdaten (Vertrag), änderbar</div>
        </div>
        <div>
          <label for="hours_days">Tage je Woche</label>
          <select id="hours_days" name="hours_days" required>
            {['0.5', '1', '1.5', '2', '2.5', '3', '3.5', '4', '4.5', '5', '5.5', '6'].map((v) => (
              <option value={v} selected={Number(v) === Number(days ?? 5)}>
                {v.replace('.', ',')}
              </option>
            ))}
          </select>
          <div class="small mut">zählt Mo, Di, … der Reihe nach (3 Tage = Mo–Mi), ohne Feiertage</div>
        </div>
        <div>
          <label for="abs_site_id">Objekt / Kostenstelle</label>
          <select id="abs_site_id" name="site_id">
            <option value="">– ohne Objekt –</option>
            <SiteOptions sites={sites} selected={siteId} />
          </select>
          <div class="small mut">Kosten der Stunden in der Nachkalkulation</div>
        </div>
      </div>
    </div>
  );

  const HOURS_PREFILL_JS = `(function(){var sel=document.getElementById('employee_id');var w=document.getElementById('hours_weekly'),d=document.getElementById('hours_days');if(!sel||!w||!d)return;sel.addEventListener('change',function(){var o=sel.options[sel.selectedIndex];if(!o)return;var wh=o.getAttribute('data-wh'),dp=o.getAttribute('data-dpw');if(wh)w.value=wh;if(dp){var best=null;for(var i=0;i<d.options.length;i++){if(Number(d.options[i].value)===Number(dp))best=d.options[i].value;}if(best)d.value=best;}});})();`;

  // Abwesenheit erstellen wie Blink (Ahmed 10.12.): Abschnitte mit Erklärung links, Eingabe rechts; öffnet im Fenster
  const AbsenceForm: FC<{
    employees?: { id: string; name: string; weekly?: string | null; days?: string | null }[];
    employeeId?: string;
    employeeName?: string;
    action: string;
    sites: Awaited<ReturnType<typeof absenceSites>>;
    weekly?: string | null;
    days?: string | null;
    cancel?: string;
  }> = ({ employees, employeeId, employeeName, action, sites, weekly, days, cancel }) => (
    <form method="post" action={action} class="bkf">
      <input type="hidden" name="id" value={randomUUID()} />
      {employeeId && <input type="hidden" name="employee_id" value={employeeId} />}
      <section>
        <div class="bkf-l">
          <h4>Wer ist abwesend?</h4>
          <p>Mitarbeiter auswählen.</p>
        </div>
        <div class="bkf-r">
          {employees ? (
            <select id="employee_id" name="employee_id" required aria-label="Mitarbeiter">
              <option value="">– bitte wählen –</option>
              {employees.map((e) => (
                <option
                  value={e.id}
                  data-wh={e.weekly ?? ''}
                  data-dpw={e.days ?? ''}
                  selected={e.id === employeeId}
                >
                  {e.name}
                </option>
              ))}
            </select>
          ) : (
            <div class="bkf-who">
              <span class="bkf-av">{initials(employeeName ?? '')}</span>
              {employeeName}
            </div>
          )}
        </div>
      </section>
      <section>
        <div class="bkf-l">
          <h4>Was für eine Abwesenheit?</h4>
          <p>Bestimmt, ob vom Urlaub abgezogen wird und wie bezahlt wird.</p>
        </div>
        <div class="bkf-r">
          <AbsenceKindPicker label=" " />
          <label class="chk" style="margin-top:10px">
            <input type="checkbox" id="replace_vacation" name="replace_vacation" value="1" /> Bei Krankheit:
            eingetragenen Urlaub an diesen Tagen durch Krank ersetzen (§ 9 BUrlG)
          </label>
        </div>
      </section>
      <section>
        <div class="bkf-l">
          <h4>Zeitraum</h4>
          <p>Nur Arbeitstage laut Einsatzplanung werden gezählt.</p>
        </div>
        <div class="bkf-r">
          <DateRangePicker />
          <label class="chk" style="margin-top:10px">
            <input type="checkbox" id="half_day" name="half_day" value="1" /> halber Tag
          </label>
          <label class="chk" id="rest-unbezahlt" style="margin-top:6px">
            <input type="checkbox" name="rest_unbezahlt" value="1" /> Urlaub nur so weit, wie Anspruch besteht
            – den Rest automatisch als „Unbezahlt frei“ eintragen
          </label>
          <script
            dangerouslySetInnerHTML={{
              __html: `(function(){var f=document.currentScript.closest('form'),l=f.querySelector('#rest-unbezahlt');function u(){var k=f.querySelector('[name=kind]:checked');var on=!!k&&k.value==='urlaub';l.style.display=on?'':'none';if(!on)l.querySelector('input').checked=false}f.addEventListener('change',function(e){if(e.target.name==='kind')u()});u()})();`,
            }}
          />
        </div>
      </section>
      <section>
        <div class="bkf-l">
          <h4>Stunden</h4>
          <p>Standard: geplante Stunden der Einsätze. Ohne Einsatz hier Wochenstunden angeben.</p>
        </div>
        <div class="bkf-r">
          <HoursFields sites={sites} weekly={weekly ?? null} days={days ?? null} />
        </div>
      </section>
      <section>
        <div class="bkf-l">
          <h4>Kommentar</h4>
          <p>Freiwillig, z. B. „AU liegt vor“.</p>
        </div>
        <div class="bkf-r">
          <textarea id="note" name="note" rows={2} aria-label="Kommentar" placeholder="Kommentar" />
          <label for="applied_on" style="margin-top:10px">
            Antragsdatum (steht auf dem gedruckten Antrag)
          </label>
          <input
            id="applied_on"
            type="date"
            name="applied_on"
            value={todayBerlin()}
            max={todayBerlin()}
            style="max-width:200px"
          />
        </div>
      </section>
      {employees && <script dangerouslySetInnerHTML={{ __html: HOURS_PREFILL_JS }} />}
      <div class="formfoot bkf-foot" data-noback>
        <span class="small mut">Vom Büro erfasst = sofort genehmigt.</span>
        <span style="flex:1" />
        {cancel && (
          <a class="btn sec" href={cancel}>
            Abbrechen
          </a>
        )}
        <button class="btn">Abwesenheit erstellen</button>
      </div>
    </form>
  );

  /** Knopf, der „Abwesenheit erstellen“ im Fenster öffnet */
  const NewAbsenceBtn: FC<{ employeeId?: string; back: string }> = ({ employeeId, back }) => (
    <a
      class="btn"
      href={`/urlaub/neu?${new URLSearchParams({ ...(employeeId ? { mitarbeiter: employeeId } : {}), zurueck: back })}`}
    >
      + Abwesenheit erstellen
    </a>
  );

  const AbsenceTable: FC<{ rows: AbsenceRow[]; showEmployee?: boolean; decide?: boolean }> = ({
    rows,
    showEmployee = true,
    decide = true,
  }) => (
    <div class="tbl stack-m">
      <table>
        <thead>
          <tr>
            {showEmployee && <th>Mitarbeiter</th>}
            <th>Art</th>
            <th>Zeitraum</th>
            <th class="r">Arbeitstage</th>
            <th>Status</th>
            <th>Notiz</th>
            {decide && <th></th>}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td colspan={7}>
                <div class="empty">Keine Einträge.</div>
              </td>
            </tr>
          )}
          {rows.map((a) => (
            <tr style={['abgelehnt', 'storniert'].includes(a.status) ? 'opacity:.55' : ''}>
              {showEmployee && (
                <td>
                  <span class="mut small">{a.personnel_no}</span>{' '}
                  <a href={`/urlaub/person/${a.employee_id}`}>{a.employee_name}</a>
                </td>
              )}
              <td data-l="Art">
                <span class={`badge kind ab-${a.kind}`}>{ABSENCE_LABEL[a.kind]}</span>
              </td>
              <td data-l="Zeitraum" style="white-space:nowrap">
                {dateDe(a.start_date)}
                {a.end_date !== a.start_date && ` – ${dateDe(a.end_date)}`}
                {a.half_day && ' (halb)'}
                {a.hours_days != null && a.hours_weekly_minutes ? (
                  <div class="small mut">
                    ohne Einsatz: {hoursText(a.hours_weekly_minutes)} Std./Woche auf{' '}
                    {String(Number(a.hours_days)).replace('.', ',')} Tage
                  </div>
                ) : null}
              </td>
              <td class="r" data-l="Arbeitstage">
                {String(a.days).replace('.', ',')}
              </td>
              <td data-l="Status">
                <span
                  class={`badge ${a.status === 'genehmigt' ? 'ok' : a.status === 'beantragt' ? 'warn' : ''}`}
                >
                  {ABSENCE_STATUS_LABEL[a.status]}
                </span>
                {a.status === 'genehmigt' && (
                  <div>
                    <a class="small" href={`/urlaub/${a.id}/stunden`}>
                      Stunden je Einsatz
                    </a>
                  </div>
                )}
              </td>
              <td class="small">{a.note ?? ''}</td>
              {decide && (
                <td data-nokb={a.status === 'beantragt' ? '' : undefined}>
                  <div class="actions" style="margin:0;flex-wrap:nowrap;justify-content:flex-end">
                    {a.status === 'beantragt' && (
                      <>
                        <form method="post" action={`/urlaub/${a.id}/status`}>
                          <input type="hidden" name="status" value="genehmigt" />
                          <button class="btn sm">Genehmigen</button>
                        </form>
                        <form method="post" action={`/urlaub/${a.id}/status`}>
                          <input type="hidden" name="status" value="abgelehnt" />
                          <button class="btn sm sec" data-confirm={`Antrag von ${a.employee_name} ablehnen?`}>
                            Ablehnen
                          </button>
                        </form>
                      </>
                    )}
                    {['beantragt', 'genehmigt'].includes(a.status) && (
                      <a class="btn sm sec" href={`/urlaub/${a.id}/bearbeiten`}>
                        Ändern
                      </a>
                    )}
                    {['abgelehnt', 'storniert'].includes(a.status) && (
                      <a class="btn sm ghost" href={`/urlaub/${a.id}/bearbeiten`}>
                        Löschen …
                      </a>
                    )}
                    {a.status === 'genehmigt' && a.end_date >= todayBerlin() && (
                      <form
                        method="post"
                        action={`/urlaub/${a.id}/status`}
                        onsubmit="return confirm('Abwesenheit stornieren?')"
                      >
                        <input type="hidden" name="status" value="storniert" />
                        <button class="btn sm danger">Stornieren</button>
                      </form>
                    )}
                  </div>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  /**
   * Objektleitung: nur Mitarbeitende, die im Zeitraum an ihren Objekten eingeplant sind (Ahmed 14.10.: „Urlaub und
   * Abwesenheiten für eigene Mitarbeiter sehen“). Büro: null = alle.
   */
  const olScope = async (c: Context<AppEnv>, from: string, to: string): Promise<Set<string> | null> => {
    const sites = c.get('sites');
    // Büro mit gewählter Niederlassung: nur deren Mitarbeitende anzeigen
    if (!sites) return c.get('scope')?.emp ?? null;
    const rows = await sql<{ id: string }[]>`
      select e.id from app.employees e where ${plannedAtSites(sql, sql`e.id`, sites, from, to)}`;
    return new Set(rows.map((r) => r.id));
  };
  const inOl = (scope: Set<string> | null, empId: string) => !scope || scope.has(empId);
  /** Objektleitung darf nur Abwesenheiten ihrer Leute anlegen/entscheiden/ändern. */
  const assertOlEmployee = async (c: Context<AppEnv>, empId: string) => {
    if (!c.get('sites')) return;
    const today = todayBerlin();
    const scope = await olScope(c, addDays(today, -400), addDays(today, 400));
    if (!inOl(scope, empId)) throw new BusinessError('Diese Person ist an Ihren Objekten nicht eingeplant');
  };
  const urlaubShell = async (c: Context<AppEnv>, active: string, body: Child) => {
    const today0 = todayBerlin();
    const sc0 = await olScope(c, addDays(today0, -30), addDays(today0, 365));
    const open = (await listAbsences(sql, { status: ['beantragt'] })).filter((a) => inOl(sc0, a.employee_id));
    const ov = await siteOverlaps(sql, {
      from: today0,
      to: addDays(today0, 90),
      siteIds: c.get('sites') ?? null,
    });
    const tabs: Tab[] = [
      { key: 'offen', label: 'Anträge', href: '/urlaub', count: open.length },
      { key: 'kalender', label: 'Kalender', href: '/urlaub/kalender' },
      {
        key: 'ueberschneidungen',
        label: 'Überschneidungen',
        href: '/urlaub/ueberschneidungen',
        count: ov.length,
      },
      { key: 'alle', label: 'Alle', href: '/urlaub/alle' },
      { key: 'planung', label: 'Planung drucken', href: '/urlaub/planung' },
      // Konten und Auswertungen an derselben Stelle (Audit 25.12.)
      ...(
        [
          ['Urlaubskonten', '/auswertungen/urlaub'],
          ['Krankheitstage', '/auswertungen/krankheit'],
          ['Ausfallzeiten', '/auswertungen/ausfallzeiten'],
          ['Schwerbehinderung', '/auswertungen/schwerbehinderung'],
        ] as const
      )
        .filter(([, h]) => canAccess(c.get('user').role, h))
        .map(([label, href]) => ({ key: href, label, href })),
    ];
    return page(
      c,
      'Urlaub & Abwesenheiten',
      'disposition',
      <>
        <PageHead title="Urlaub & Abwesenheiten">
          <NewAbsenceBtn back={c.req.path + (new URL(c.req.url).search || '')} />
        </PageHead>
        <Tabs tabs={tabs} active={active} />
        {body}
      </>,
    );
  };

  registerLeavePlanRoutes(ctx, urlaubShell);

  app.get('/urlaub', async (c) => {
    const t0 = todayBerlin();
    const sc = await olScope(c, addDays(t0, -30), addDays(t0, 365));
    const open0 = await listAbsences(sql, { status: ['beantragt'] });
    const open = open0.filter((a) => inOl(sc, a.employee_id));
    return urlaubShell(
      c,
      'offen',
      <>
        <AbsenceTable rows={open} />
      </>,
    );
  });

  // Überschneidungen (Ahmed 24.11.): Objekte, an denen mehrere Eingeplante gleichzeitig fehlen
  app.get('/urlaub/ueberschneidungen', async (c) => {
    const today = todayBerlin();
    const tage = [30, 60, 90, 180].includes(Number(c.req.query('tage'))) ? Number(c.req.query('tage')) : 90;
    const ab = /^\d{4}-\d{2}-\d{2}$/.test(c.req.query('ab') ?? '') ? c.req.query('ab')! : today;
    const bis = addDays(ab, tage);
    const max = await maxAbsentPerSite(sql);
    const list = await siteOverlaps(sql, { from: ab, to: bis, siteIds: c.get('sites') ?? null });
    const kindTxt = (a: { kind: AbsenceKind; status: string }) =>
      `${ABSENCE_LABEL[a.kind]}${a.status === 'beantragt' ? ', beantragt' : ''}`;
    return urlaubShell(
      c,
      'ueberschneidungen',
      <>
        <form
          method="get"
          class="ls-bar"
          style="display:flex;gap:8px;flex-wrap:wrap;align-items:end;margin-bottom:12px"
        >
          <label>
            ab
            <input type="date" name="ab" value={ab} />
          </label>
          <label>
            Zeitraum
            <select name="tage">
              {[30, 60, 90, 180].map((t) => (
                <option value={String(t)} selected={t === tage}>
                  {t} Tage
                </option>
              ))}
            </select>
          </label>
          <button class="btn sec sm">Anzeigen</button>
        </form>
        <p class="muted" style="margin:0 0 12px">
          Objekte, an denen im Zeitraum {dateDe(ab)}–{dateDe(bis)} mindestens 2 dort eingeplante Personen
          gleichzeitig abwesend sind (beantragt oder genehmigt, auch krank). Schließzeiten des Objekts (z. B.
          Schulferien) und Feiertage zählen nicht – da ist niemand eingeplant.
          {max !== null &&
            ` Rot = mehr als ${max} gleichzeitig (Grenze unter Zeiterfassung → Einstellungen).`}
        </p>
        {list.length === 0 ? (
          <div class="empty">Keine Überschneidungen im Zeitraum.</div>
        ) : (
          <div class="card" style="padding:0">
            <table class="tbl">
              <thead>
                <tr>
                  <th>Objekt</th>
                  <th>Zeitraum</th>
                  <th class="r">gleichzeitig</th>
                  <th>Abwesend</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {list.flatMap((o) =>
                  o.ranges.map((r, i) => {
                    const over = max !== null && r.absent.length > max;
                    return (
                      <tr style={over ? 'background:#fbe0e0' : 'background:#fdf6e0'}>
                        <td>
                          {i === 0 && (
                            <>
                              <a href={`/objekte/${o.siteId}`}>
                                <b>{o.siteName}</b>
                              </a>
                              <div class="muted" style="font-size:12px">
                                {o.siteNo} · {o.customerName}
                              </div>
                            </>
                          )}
                        </td>
                        <td style="white-space:nowrap">
                          {r.from === r.to ? dateDe(r.from) : `${dateDe(r.from)} – ${dateDe(r.to)}`}
                          <div class="muted" style="font-size:12px">
                            {anz(r.days, 'Einsatztag', 'Einsatztage')}
                          </div>
                        </td>
                        <td class="r" style={over ? 'color:#a4161a;font-weight:700' : 'font-weight:600'}>
                          {r.absent.length} von {r.planned}
                        </td>
                        <td>{r.absent.map((a) => `${a.name} (${kindTxt(a)})`).join(', ')}</td>
                        <td>
                          <a
                            class="btn sec sm"
                            href={`/urlaub/kalender?monat=${r.from.slice(0, 7)}&objekt=${o.siteId}`}
                          >
                            Kalender
                          </a>
                        </td>
                      </tr>
                    );
                  }),
                )}
              </tbody>
            </table>
          </div>
        )}
      </>,
    );
  });

  app.get('/urlaub/alle', async (c) => {
    const year = todayBerlin().slice(0, 4);
    return urlaubShell(
      c,
      'alle',
      <AbsenceTable
        rows={await (async () => {
          const sc = await olScope(c, `${Number(year) - 1}-01-01`, `${year}-12-31`);
          return (await listAbsences(sql, { from: `${Number(year) - 1}-01-01` })).filter((a) =>
            inOl(sc, a.employee_id),
          );
        })()}
      />,
    );
  });

  /** Urlaubskalender-Daten (Monat, Filter Art/Suche/nur mit Abwesenheit) – auch für PDF/CSV. */
  const calendarData = async (c: Context<AppEnv>) => {
    // Wochenansicht (Ahmed 18.12.): ?woche=JJJJ-MM-TT → Mo–So dieser Woche
    const wq = c.req.query('woche') ?? '';
    const week = /^\d{4}-\d{2}-\d{2}$/.test(wq) ? mondayOf(wq) : '';
    const month = week
      ? week.slice(0, 7)
      : isMonth(c.req.query('monat'))
        ? c.req.query('monat')!
        : todayBerlin().slice(0, 7);
    const kind = (c.req.query('art') ?? '') as AbsenceKind | '';
    const q = (c.req.query('q') ?? '').trim().toLowerCase();
    // Standard: nur Personen mit Abwesenheit im Monat (bei 200+ Mitarbeitenden sonst eine leere Liste)
    const onlyAbsent = c.req.query('alle') !== '1' || c.req.query('nur') === '1';
    const withRequested = c.req.query('beantragt') !== '0';
    const from = week || `${month}-01`;
    const to = week ? addDays(week, 6) : addDays(`${addDays(from, 32).slice(0, 7)}-01`, -1);
    // Aktueller Monat: Anzeige bis Ende des Folgemonats, Start beim heutigen Tag (frühere Tage nach links scrollen)
    const viewTo =
      !week && month === todayBerlin().slice(0, 7) ? addDays(`${addDays(to, 32).slice(0, 7)}-01`, -1) : to;
    // Filter Kunde/Objekt (Ahmed 24.11.): nur Leute, die im Zeitraum dort eingeplant sind, + Engpass-Zeile je Objekt
    const olSites = c.get('sites');
    const siteList = (
      await sql<
        {
          id: string;
          site_no: string;
          name: string;
          customer_id: string;
          customer_name: string;
          street: string | null;
          city: string | null;
        }[]
      >`
        select s.id, s.site_no, s.name, s.customer_id, c.name as customer_name, s.street, s.city
          from app.sites s join app.customers c on c.id = s.customer_id
         where s.active and not coalesce(c.is_internal, false)
         order by c.name, s.site_no`
    ).filter(
      (s) => (!olSites || olSites.includes(s.id)) && (!c.get('scope') || c.get('scope')!.sites.has(s.id)),
    );
    const kunde = /^[0-9a-f-]{36}$/.test(c.req.query('kunde') ?? '') ? c.req.query('kunde')! : '';
    const objekt = /^[0-9a-f-]{36}$/.test(c.req.query('objekt') ?? '') ? c.req.query('objekt')! : '';
    const selSites = objekt
      ? siteList.filter((s) => s.id === objekt)
      : kunde
        ? siteList.filter((s) => s.customer_id === kunde)
        : [];
    const maxAbsent = await maxAbsentPerSite(sql);
    const siteDays = await Promise.all(
      selSites
        .slice(0, 40)
        .map(async (s) => ({ site: s, days: await siteAbsenceDays(sql, s.id, from, viewTo) })),
    );
    const plannedAt = new Set(siteDays.flatMap((x) => x.days.flatMap((d) => d.plannedIds)));
    const [allEmps0, allAbs0, sc] = await Promise.all([
      listEmployees(sql, { status: 'aktiv' }),
      listAbsences(sql, {
        from,
        to: viewTo,
        status: withRequested ? ['beantragt', 'genehmigt'] : ['genehmigt'],
      }),
      olScope(c, from, to),
    ]);
    const allEmps = allEmps0.filter((e) => inOl(sc, e.id));
    const allAbs = allAbs0.filter((a) => inOl(sc, a.employee_id));
    const abs = allAbs.filter((a) => !kind || a.kind === kind);
    const emps = allEmps.filter(
      (e) =>
        (!q || `${e.last_name} ${e.first_name} ${e.personnel_no}`.toLowerCase().includes(q)) &&
        (!selSites.length || plannedAt.has(e.id)) &&
        (!onlyAbsent || abs.some((a) => a.employee_id === e.id)),
    );
    const days: string[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
    const viewDays: string[] = [];
    for (let d = from; d <= viewTo; d = addDays(d, 1)) viewDays.push(d);
    const cell = (empId: string, d: string) =>
      abs.find((x) => x.employee_id === empId && x.start_date <= d && x.end_date >= d);
    const off = (d: string) => isoWeekday(d) >= 6 || !!holidayName(d);
    // Tage je Mitarbeiter (nur Arbeitstage)
    const totals = (empId: string) => {
      const t: Partial<Record<AbsenceKind, number>> = {};
      for (const d of days) {
        const a = cell(empId, d);
        if (a && !off(d)) t[a.kind] = (t[a.kind] ?? 0) + (a.half_day ? 0.5 : 1);
      }
      return t;
    };
    const label = week
      ? `KW ${isoWeekOf(week).week} · ${dateDe(week).slice(0, 6)}–${dateDe(to)}`
      : new Date(`${from}T12:00:00Z`).toLocaleDateString('de-DE', {
          month: 'long',
          year: 'numeric',
          timeZone: 'UTC',
        });
    return {
      week,
      month,
      kind,
      q,
      onlyAbsent,
      withRequested,
      from,
      to,
      viewTo,
      viewDays,
      emps,
      abs,
      days,
      cell,
      off,
      totals,
      label,
      kunde,
      objekt,
      siteList,
      siteDays,
      maxAbsent,
    };
  };
  const qsOf = (
    d: Awaited<ReturnType<typeof calendarData>>,
    monat: string | null = d.week ? null : d.month,
    woche: string | null = monat ? null : d.week,
  ) => {
    const p = new URLSearchParams();
    if (woche) p.set('woche', woche);
    else p.set('monat', monat ?? d.month);
    if (d.kind) p.set('art', d.kind);
    if (d.q) p.set('q', d.q);
    if (!d.onlyAbsent) p.set('alle', '1');
    if (!d.withRequested) p.set('beantragt', '0');
    if (d.kunde) p.set('kunde', d.kunde);
    if (d.objekt) p.set('objekt', d.objekt);
    return p.toString();
  };
  const fmtDays = (n: number | undefined) => (n ? String(n).replace('.', ',') : '');

  app.get('/urlaub/kalender', async (c) => {
    const d = await calendarData(c);
    const { from, viewTo, viewDays, emps, cell, off, totals } = d;
    const today = todayBerlin();
    const thisWeek = mondayOf(today);
    const nextWeek = addDays(thisWeek, 7);
    const prevQs = d.week ? qsOf(d, null, addDays(d.week, -7)) : qsOf(d, addDays(from, -1).slice(0, 7));
    const nextQs = d.week ? qsOf(d, null, addDays(d.week, 7)) : qsOf(d, addDays(d.to, 1).slice(0, 7));
    const per = d.week ? 'in der Woche' : 'im Monat';
    const open = d.abs.filter((a) => a.status === 'beantragt').length;
    const sum = (k: AbsenceKind[]) =>
      emps.reduce((s, e) => s + k.reduce((x, kk) => x + (totals(e.id)[kk] ?? 0), 0), 0);
    const absentToday = new Set(
      d.abs
        .filter((a) => a.status === 'genehmigt' && a.start_date <= today && a.end_date >= today)
        .map((a) => a.employee_id),
    ).size;
    return urlaubShell(
      c,
      'kalender',
      <>
        <div class="uk-bar">
          <div class="uk-nav">
            <a
              class="btn sec sm"
              href={`/urlaub/kalender?${prevQs}`}
              aria-label={d.week ? 'Vorwoche' : 'Vormonat'}
            >
              ←
            </a>
            <b>{d.label}</b>
            <a
              class="btn sec sm"
              href={`/urlaub/kalender?${nextQs}`}
              aria-label={d.week ? 'Folgewoche' : 'Folgemonat'}
            >
              →
            </a>
            <span class="seg uk-range">
              <a class={d.week === thisWeek ? 'on' : ''} href={`/urlaub/kalender?${qsOf(d, null, thisWeek)}`}>
                Diese Woche
              </a>
              <a class={d.week === nextWeek ? 'on' : ''} href={`/urlaub/kalender?${qsOf(d, null, nextWeek)}`}>
                Nächste Woche
              </a>
              <a
                class={!d.week && d.month === today.slice(0, 7) ? 'on' : ''}
                href={`/urlaub/kalender?${qsOf(d, today.slice(0, 7))}`}
              >
                Monat
              </a>
            </span>
          </div>
          <span style="margin-left:auto;display:flex;gap:6px;flex-wrap:wrap">
            <a class="btn sec sm" href={`/urlaub/kalender.pdf?${qsOf(d)}`} target="_blank">
              PDF
            </a>
            <a class="btn sec sm" href={`/urlaub/kalender.csv?${qsOf(d)}`}>
              Excel (CSV)
            </a>
          </span>
        </div>
        <div class="uk-kpis">
          <div>
            <span>heute abwesend</span>
            <b>{absentToday}</b>
          </div>
          <div>
            <span>Urlaubstage {per}</span>
            <b>{fmtDays(sum(['urlaub'])) || '0'}</b>
          </div>
          <div>
            <span>Krankheitstage {per}</span>
            <b>{fmtDays(sum(['krank', 'kind_krank'])) || '0'}</b>
          </div>
          <div>
            <span>offene Anträge</span>
            <b>{open ? <a href="/urlaub">{open}</a> : '0'}</b>
          </div>
        </div>
        <form method="get" class="uk-filter">
          {d.week ? (
            <input type="hidden" name="woche" value={d.week} />
          ) : (
            <input type="hidden" name="monat" value={d.month} />
          )}
          <input name="q" value={d.q} placeholder="Name oder Pers.-Nr." aria-label="Suche" />
          <select name="kunde" onchange="this.form.objekt.value='';this.form.submit()" aria-label="Kunde">
            <option value="">Alle Kunden</option>
            {[...new Map(d.siteList.map((x) => [x.customer_id, x.customer_name])).entries()].map(
              ([id, n]) => (
                <option value={id} selected={id === d.kunde}>
                  {n}
                </option>
              ),
            )}
          </select>
          <select name="objekt" onchange="this.form.submit()" aria-label="Objekt">
            <option value="">Alle Objekte</option>
            <SiteOptions
              sites={d.siteList.filter((x) => !d.kunde || x.customer_id === d.kunde)}
              selected={d.objekt}
            />
          </select>
          <select name="art" onchange="this.form.submit()" aria-label="Art" data-nosearch>
            <option value="">Alle Arten</option>
            {(Object.keys(ABSENCE_LABEL) as AbsenceKind[]).map((k) => (
              <option value={k} selected={k === d.kind}>
                {ABSENCE_LABEL[k]}
              </option>
            ))}
          </select>
          <label class="chk" style="margin:0">
            <input
              type="checkbox"
              name="alle"
              value="1"
              checked={!d.onlyAbsent}
              onchange="this.form.submit()"
            />
            alle Mitarbeitenden
          </label>
          <label class="chk" style="margin:0">
            <input
              type="checkbox"
              name="beantragt"
              value="0"
              checked={!d.withRequested}
              onchange="this.form.submit()"
            />
            nur genehmigte
          </label>
          <button class="btn sec sm">Suchen</button>
          <span class="uk-legend">
            {(Object.keys(ABSENCE_LABEL) as AbsenceKind[]).map((k) => (
              <span>
                <i class={`uk-${k}`} />
                {ABSENCE_LABEL[k]}
              </span>
            ))}
            <span>
              <i class="uk-urlaub" style="opacity:.45" />
              beantragt
            </span>
          </span>
        </form>
        {emps.length === 0 ? (
          <div class="card">
            <div class="empty">
              {d.abs.length === 0 ? (
                <>
                  {d.week ? `In ${d.label}` : `Im ${d.label}`} sind keine Abwesenheiten erfasst.
                  <div class="small mut" style="margin-top:6px">
                    Aus Fortytools kommen nur die Summen (Urlaubskonten, Krankheitstage) – einzelne Tage erst,
                    wenn sie hier oder in der Handy-App eingetragen werden.{' '}
                    <a href="/auswertungen/urlaub">Urlaubskonten ansehen</a>
                  </div>
                </>
              ) : (
                'Keine Mitarbeitenden für diesen Filter.'
              )}
            </div>
          </div>
        ) : (
          <div class="card" style="padding:0">
            <div class="uk-wrap">
              <table class="uk" data-nostick>
                <thead>
                  <tr class="uk-kw">
                    <th class="uk-name" rowspan={2}>
                      Mitarbeiter
                    </th>
                    {kwGroups(viewDays).map((g) => (
                      <th colspan={g.n}>KW {g.week}</th>
                    ))}
                    <th class="r" colspan={2} />
                  </tr>
                  <tr class="uk-days">
                    {viewDays.map((x) => (
                      <th
                        class={`${off(x) ? 'off' : ''}${x === today ? ' today' : ''}`}
                        title={holidayName(x) ?? ''}
                      >
                        <span>{WEEKDAYS_SHORT[isoWeekday(x)]?.slice(0, 2)}</span>
                        {Number(x.slice(8))}
                        {x.slice(8) === '01' && x !== from ? `.${Number(x.slice(5, 7))}.` : ''}
                      </th>
                    ))}
                    <th class="r" title={`Urlaubstage ${per}`}>
                      U
                    </th>
                    <th class="r" title={`Krankheitstage ${per}`}>
                      K
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {d.siteDays.map(({ site, days: sd }) => {
                    const byDate = new Map(sd.map((x) => [x.date, x]));
                    return (
                      <tr class="uk-site">
                        <td class="uk-name">
                          <a href={`/objekte/${site.id}`}>{site.name}</a>
                          <span class="mut small"> abwesend / eingeplant</span>
                        </td>
                        {viewDays.map((x) => {
                          const v = byDate.get(x);
                          const n = v?.absent.length ?? 0;
                          const over = d.maxAbsent !== null && n > d.maxAbsent;
                          const full = d.maxAbsent !== null && n === d.maxAbsent;
                          return (
                            <td
                              class={`${off(x) ? 'off' : ''}${x === today ? ' today' : ''}${over ? ' uk-over' : full ? ' uk-full' : ''}`}
                              title={
                                v
                                  ? `${n} von ${v.planned} abwesend${n ? `: ${v.absent.map((a) => a.name).join(', ')}` : ''}`
                                  : 'niemand eingeplant'
                              }
                            >
                              {v && n ? `${n}/${v.planned}` : ''}
                            </td>
                          );
                        })}
                        <td />
                        <td />
                      </tr>
                    );
                  })}
                  {emps.map((e) => {
                    const t = totals(e.id);
                    return (
                      <tr>
                        <td class="uk-name">
                          <div class="uk-nc">
                            <span class="uk-av" aria-hidden="true">
                              {(e.first_name[0] ?? '') + (e.last_name[0] ?? '')}
                            </span>
                            <span class="uk-nm">
                              <a href={`/urlaub/person/${e.id}`}>
                                {e.first_name} {e.last_name}
                              </a>
                              <span class="uk-sub">
                                {EMPLOYMENT_TYPES[e.employment_type] ?? ''} · {e.personnel_no}
                              </span>
                            </span>
                          </div>
                        </td>
                        {viewDays.map((x) => {
                          const a = cell(e.id, x);
                          const o = off(x);
                          const startBar = a && (x === a.start_date || x === from);
                          const endBar = a && (x === a.end_date || x === viewTo);
                          return (
                            <td
                              class={`${o ? 'off' : ''}${x === today ? ' today' : ''}`}
                              title={
                                a
                                  ? `${ABSENCE_LABEL[a.kind]} ${dateDe(a.start_date)}–${dateDe(a.end_date)} (${ABSENCE_STATUS_LABEL[a.status]})`
                                  : (holidayName(x) ?? '')
                              }
                            >
                              {a && (
                                <a
                                  href={`/urlaub/${a.id}/bearbeiten?zurueck=${encodeURIComponent(`/urlaub/kalender?${qsOf(d)}`)}`}
                                  class={`uk-b uk-${a.kind}${a.status === 'beantragt' ? ' req' : ''}${startBar ? ' s' : ''}${endBar ? ' e' : ''}${o ? ' o' : ''}`}
                                >
                                  {startBar && (
                                    <BarLabel
                                      n={viewDays.filter((v) => v >= x && v <= a.end_date).length}
                                      kind={ABSENCE_LABEL[a.kind]}
                                      req={a.status === 'beantragt'}
                                      from={a.start_date}
                                      to={a.end_date}
                                    />
                                  )}
                                </a>
                              )}
                            </td>
                          );
                        })}
                        <td class="r">{fmtDays(t.urlaub)}</td>
                        <td class="r">{fmtDays((t.krank ?? 0) + (t.kind_krank ?? 0) || undefined)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <script
              dangerouslySetInnerHTML={{
                __html:
                  "(function(){function go(){var w=document.querySelector('.uk-wrap'),t=w&&w.querySelector('thead th.today'),n=w&&w.querySelector('thead .uk-name');if(t){w.scrollLeft=0;w.scrollLeft=Math.max(0,t.getBoundingClientRect().left-w.getBoundingClientRect().left-(n?n.offsetWidth:0))}}go();addEventListener('load',function(){go();setTimeout(go,60)});addEventListener('pageshow',function(e){if(e.persisted)go()})})()",
              }}
            />
          </div>
        )}
        <p class="small mut">
          Der Kalender beginnt beim heutigen Tag (dunkel markiert) – frühere Tage nach links scrollen. Tage =
          Arbeitstage ohne Wochenende/Feiertag. Balken anklicken = Abwesenheit ändern.
          {d.siteDays.length > 0 &&
            ` Oberste Zeile(n) je Objekt: abwesend / eingeplant an dem Tag – gelb = Grenze erreicht, rot = mehr als ${d.maxAbsent ?? '–'} gleichzeitig (Einstellung unter Zeiterfassung → Einstellungen).`}
        </p>
        <style dangerouslySetInnerHTML={{ __html: UK_CSS }} />
      </>,
    );
  });

  app.get('/urlaub/kalender.csv', async (c) => {
    const d = await calendarData(c);
    const safe = (v: string) => (/^[=+\-@]/.test(v) ? `'${v}` : v).replace(/;/g, ',');
    const head = ['Personalnummer', 'Name', ...d.days.map((x) => `${x.slice(8)}.${x.slice(5, 7)}.`)];
    head.push(...(Object.keys(ABSENCE_LABEL) as AbsenceKind[]).map((k) => `${ABSENCE_LABEL[k]} (Tage)`));
    const lines = [head.join(';')];
    for (const e of d.emps) {
      const t = d.totals(e.id);
      lines.push(
        [
          safe(e.personnel_no),
          safe(`${e.last_name}, ${e.first_name}`),
          ...d.days.map((x) => {
            const a = d.cell(e.id, x);
            return a && !d.off(x) ? `${ABS_CODE[a.kind]}${a.status === 'beantragt' ? '?' : ''}` : '';
          }),
          ...(Object.keys(ABSENCE_LABEL) as AbsenceKind[]).map((k) => fmtDays(t[k])),
        ].join(';'),
      );
    }
    return new Response(`\uFEFF${lines.join('\r\n')}\r\n`, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="urlaubskalender-${d.week ? `KW${isoWeekOf(d.week).week}-${d.week.slice(0, 4)}` : d.month}.csv"`,
      },
    });
  });

  app.get('/urlaub/kalender.pdf', async (c) => {
    const d = await calendarData(c);
    const COLOR = Object.fromEntries(ABSENCE_KINDS.map((k) => [k, rgb01(ABSENCE_COLORS[k].tint)])) as Record<
      string,
      [number, number, number]
    >;
    const pdf = await renderTablePdf({
      title: `Urlaubskalender ${d.label}`,
      subtitle: [
        d.kind ? ABSENCE_LABEL[d.kind] : 'alle Arten',
        d.withRequested ? 'genehmigt und beantragt (?)' : 'nur genehmigt',
        d.q ? `Suche „${d.q}“` : '',
      ]
        .filter(Boolean)
        .join(' · '),
      columns: [
        { label: 'Mitarbeiter', width: 120 },
        ...d.days.map((x) => ({
          label: x.slice(8),
          width: 19,
          align: 'center' as const,
        })),
        { label: 'U', width: 22, align: 'right' as const },
        { label: 'K', width: 22, align: 'right' as const },
      ],
      rows: d.emps.map((e) => {
        const t = d.totals(e.id);
        return [
          `${e.last_name}, ${e.first_name}`,
          ...d.days.map((x) => {
            const a = d.cell(e.id, x);
            if (d.off(x)) return { text: '', fill: [0.94, 0.94, 0.95] as [number, number, number] };
            return a
              ? { text: `${ABS_CODE[a.kind]}${a.status === 'beantragt' ? '?' : ''}`, fill: COLOR[a.kind]! }
              : '';
          }),
          fmtDays(t.urlaub),
          fmtDays((t.krank ?? 0) + (t.kind_krank ?? 0) || undefined),
        ];
      }),
      fontSize: 6.5,
      footnote:
        'U Urlaub · K krank · KK Kind krank · UB unbezahlt · S sonstiges · ? = beantragt · grau = Wochenende/Feiertag (Bayern). Vertraulich – Personaldaten.',
    });
    return new Response(pdf, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="urlaubskalender-${d.month}.pdf"`,
        'Cache-Control': 'private, no-store',
      },
    });
  });

  /** Formular → Stunden ohne Einsatz (null = nach Einsatzplan) */
  const hoursOf = (b: Record<string, unknown>) => {
    if (b.hours_mode !== 'wochen') return { hours: null, siteId: null };
    const wh = Number(String(b.hours_weekly ?? '').replace(',', '.'));
    if (!(wh > 0)) throw new BusinessError('Bitte Wochenstunden angeben');
    const site = String(b.site_id ?? '');
    return {
      hours: { weeklyMinutes: Math.round(wh * 60), days: Number(b.hours_days) },
      siteId: /^[0-9a-f-]{36}$/.test(site) ? site : null,
    };
  };
  const assertAbsSite = async (c: Context<AppEnv>, siteId: string | null) => {
    if (siteId && !(await absenceSites(c)).some((s) => s.id === siteId))
      throw new BusinessError('Objekt nicht gefunden');
  };

  const createAbsence = async (c: Context<AppEnv>, redirect: (employeeId: string) => string) => {
    const b = await c.req.parseBody();
    const hrs = hoursOf(b);
    await assertAbsSite(c, hrs.siteId);
    const employeeId = String(b.employee_id ?? '');
    if (!/^[0-9a-f-]{36}$/.test(employeeId)) throw new BusinessError('Bitte Mitarbeiter wählen');
    await assertOlEmployee(c, employeeId);
    const kind = String(b.kind) as AbsenceKind;
    if (!(kind in ABSENCE_LABEL)) throw new BusinessError('Art ungültig');
    const upToLeave = b.rest_unbezahlt === '1' && kind === 'urlaub' && b.half_day !== '1';
    const pieces = await (upToLeave ? requestVacationUpToLeave : requestAbsence)(sql, {
      id: typeof b.id === 'string' && /^[0-9a-f-]{36}$/.test(b.id) ? b.id : randomUUID(),
      employeeId,
      kind,
      start: String(b.start ?? ''),
      end: String(b.end ?? ''),
      halfDay: b.half_day === '1',
      note: typeof b.note === 'string' && b.note.trim() ? b.note.trim() : null,
      actor: c.get('actor'),
      approved: true,
      replaceVacation: b.replace_vacation === '1',
      allowNoLeave: b.urlaub_ohne_anspruch === '1',
      allowOverlap: b.urlaub_ueberschneidung === '1',
      appliedOn: typeof b.applied_on === 'string' ? b.applied_on : null,
      hours: hrs.hours,
      siteId: hrs.siteId,
      holidayLfz: b.holiday_lfz_f === '1' ? b.holiday_lfz === '1' : true,
    });
    const de = (d: string) => d.slice(8, 10) + '.' + d.slice(5, 7) + '.' + d.slice(0, 4);
    const split =
      upToLeave && Array.isArray(pieces) && pieces.length
        ? 'Eingetragen: ' +
          pieces
            .map(
              (x) =>
                `${x.kind === 'urlaub' ? 'Urlaub' : 'Unbezahlt frei'} ${de(x.start)}–${de(x.end)} (${String(x.days).replace('.', ',')} ${x.days === 1 ? 'Tag' : 'Tage'})`,
            )
            .join(', ') +
          (pieces.every((x) => x.kind === 'urlaub') ? ' – Resturlaub reicht für den ganzen Zeitraum.' : '.')
        : '';
    return back(c, redirect(employeeId), {
      ok: split
        ? split
        : b.replace_vacation === '1' && kind === 'krank'
          ? 'Krankheit erfasst – Urlaub an diesen Tagen gekürzt (Urlaubstage wieder gutgeschrieben).'
          : 'Abwesenheit erfasst.',
    });
  };

  app.get('/urlaub/neu', async (c) => {
    const t0 = todayBerlin();
    const sc = await olScope(c, addDays(t0, -30), addDays(t0, 365));
    const emps = (await listEmployees(sql, { status: 'aktiv' })).filter((e) => inOl(sc, e.id));
    const want = c.req.query('mitarbeiter');
    const fixed = want ? emps.find((e) => e.id === want) : undefined;
    const raw = c.req.query('zurueck') ?? '';
    const back =
      raw.startsWith('/') && !raw.startsWith('//')
        ? raw
        : fixed
          ? `/personal/${fixed.id}/abwesenheiten`
          : '/urlaub/kalender';
    const num = (v: unknown) => (v ? String(Number(v)).replace('.', ',') : null);
    return page(
      c,
      'Abwesenheit erstellen',
      'urlaub',
      <>
        <PageHead title="Abwesenheit erstellen" />
        <AbsenceForm
          {...(fixed
            ? { employeeId: fixed.id, employeeName: `${fixed.first_name} ${fixed.last_name}` }
            : {
                employees: emps.map((e) => ({
                  id: e.id,
                  name: `${e.last_name}, ${e.first_name}`,
                  weekly: num(e.weekly_hours),
                  days: e.days_per_week ?? null,
                })),
              })}
          weekly={fixed ? num(fixed.weekly_hours) : null}
          days={fixed?.days_per_week ?? null}
          action={`/urlaub?${new URLSearchParams({ _zurueck: back })}`}
          sites={await absenceSites(c)}
          cancel={back}
        />
      </>,
    );
  });

  app.post('/urlaub', (c) => createAbsence(c, () => '/urlaub/kalender'));
  // Name anklicken: Büro → Personalakte (Urlaub & Krank), Objektleitung → Kalender (keine Personalakte)
  app.get(`/urlaub/person/:id{${UUID}}`, (c) =>
    c.redirect(
      canAccess(c.get('user').role, '/personal/x')
        ? `/personal/${c.req.param('id')}/abwesenheiten`
        : '/urlaub/kalender',
    ),
  );

  app.get(`/urlaub/:id{${UUID}}/bearbeiten`, async (c) => {
    const a = await getAbsence(sql, c.req.param('id'));
    if (!a) return c.notFound();
    await assertOlEmployee(c, a.employee_id);
    const editable = ['beantragt', 'genehmigt'].includes(a.status);
    const editSites = await absenceSites(c);
    const [editEmp] = await sql<{ weekly: string | null; days: string | null }[]>`
      select replace(trim(trailing '.' from trim(trailing '0' from weekly_hours::text)), '.', ',') as weekly,
             days_per_week::text as days from app.employees where id = ${a.employee_id}`;
    const ret = c.req.query('zurueck')
      ? safeReturn(c.req.query('zurueck'))
      : `/urlaub/person/${a.employee_id}`;
    return page(
      c,
      'Abwesenheit ändern',
      'urlaub',
      <div class="cols">
        <form method="post" action={`/urlaub/${a.id}/bearbeiten`} class="card">
          <h3 style="margin-top:0">
            Abwesenheit ändern · <a href={`/urlaub/person/${a.employee_id}`}>{a.employee_name}</a>
          </h3>
          <p class="small mut" style="margin-top:-6px">
            Status: {ABSENCE_STATUS_LABEL[a.status]}
            {a.status === 'genehmigt' &&
              ' – Stunden je Einsatz werden nach dem Speichern neu berechnet (von Hand geänderte Stunden gehen verloren).'}
          </p>
          <input type="hidden" name="version" value={String(a.version)} />
          <input type="hidden" name="zurueck" value={ret} />
          <div class="grid">
            <AbsenceKindPicker value={a.kind} disabled={!editable} />
            <div>
              <label for="start">von</label>
              <input id="start" type="date" name="start" value={a.start_date} required disabled={!editable} />
            </div>
            <div>
              <label for="end">bis</label>
              <input id="end" type="date" name="end" value={a.end_date} required disabled={!editable} />
            </div>
            <div class="chk">
              <input
                type="checkbox"
                id="half_day"
                name="half_day"
                value="1"
                checked={a.half_day}
                disabled={!editable}
              />
              <label for="half_day">halber Tag</label>
            </div>
            <div>
              <label for="applied_on">Antragsdatum</label>
              <input
                id="applied_on"
                type="date"
                name="applied_on"
                value={a.applied_on ?? ''}
                max={todayBerlin()}
                disabled={!editable}
              />
              {!a.applied_on && (
                <div class="small mut">
                  nicht erfasst – auf dem gedruckten Antrag steht dann {dateDe(applicationDate(a))} (5 Tage
                  vor Beginn)
                </div>
              )}
              {['urlaub', 'unbezahlt', 'sonstiges'].includes(a.kind) &&
                canAccess(c.get('user').role, '/zeiterfassung/stundenzettel/urlaubsantraege') && (
                  <a
                    class="small"
                    href={`/zeiterfassung/stundenzettel/urlaubsantraege?id=${a.id}`}
                    target="_blank"
                    rel="noopener"
                  >
                    Antrag drucken
                  </a>
                )}
            </div>
            <div>
              <label for="note">Notiz</label>
              <input id="note" name="note" value={a.note ?? ''} disabled={!editable} />
            </div>
          </div>
          <HoursFields
            sites={editSites}
            on={a.hours_days != null}
            weekly={a.hours_weekly_minutes ? hoursText(a.hours_weekly_minutes) : (editEmp?.weekly ?? null)}
            days={a.hours_days != null ? String(a.hours_days) : (editEmp?.days ?? null)}
            siteId={a.site_id ?? null}
            disabled={!editable}
            holidayLfz={a.holiday_lfz !== false}
          />
          <div class="formfoot">
            <a class="btn sec" href={ret}>
              Abbrechen
            </a>
            {editable && <button class="btn">Speichern</button>}
          </div>
        </form>
        {editable && (
          <div class="card">
            <h3 style="margin-top:0">Beenden oder stornieren</h3>
            {a.end_date > a.start_date && (
              <form method="post" action={`/urlaub/${a.id}/beenden`} style="margin-bottom:14px">
                <input type="hidden" name="version" value={String(a.version)} />
                <input type="hidden" name="zurueck" value={ret} />
                <p class="small mut" style="margin-top:0">
                  Kommt die Person früher zurück (z. B. wieder gesund): letzten Tag der Abwesenheit wählen.
                </p>
                <div class="row" style="gap:8px;align-items:end;flex-wrap:wrap">
                  <label style="display:flex;flex-direction:column;gap:4px">
                    letzter Tag der Abwesenheit
                    <input
                      type="date"
                      name="end"
                      required
                      min={a.start_date}
                      max={a.end_date}
                      value={
                        todayBerlin() < a.start_date
                          ? a.start_date
                          : todayBerlin() > a.end_date
                            ? a.end_date
                            : todayBerlin()
                      }
                      style="max-width:200px"
                    />
                  </label>
                  <button class="btn sec">Abwesenheit beenden</button>
                </div>
              </form>
            )}
            <form
              method="post"
              action={`/urlaub/${a.id}/status`}
              onsubmit="return confirm('Abwesenheit stornieren? Sie bleibt durchgestrichen sichtbar und zählt nicht mehr.')"
            >
              <input type="hidden" name="status" value="storniert" />
              <input type="hidden" name="zurueck" value={ret} />
              <p class="small mut" style="margin-top:0">
                {a.status === 'beantragt'
                  ? 'Antrag zurückziehen – zählt nicht mehr, bleibt sichtbar.'
                  : 'Abgesagt oder fällt ganz weg – zählt nicht mehr, bleibt durchgestrichen sichtbar.'}
              </p>
              <button class="btn sec danger-t">Abwesenheit stornieren</button>
            </form>
          </div>
        )}
        <form
          method="post"
          action={`/urlaub/${a.id}/loeschen`}
          class="card"
          onsubmit="return confirm('Abwesenheit endgültig löschen? Sie verschwindet aus Kalender, Urlaubskonto und Stundenlisten (bleibt nur im Protokoll).')"
        >
          <input type="hidden" name="zurueck" value={ret} />
          <h3 style="margin-top:0">Löschen</h3>
          <p class="small mut" style="margin-top:0">
            Für falsch erfasste Einträge. Genommener Urlaub, der nur verschoben wird: lieber oben ändern. Ist
            der Urlaub abgesagt, reicht „Stornieren“ (bleibt sichtbar).
          </p>
          <button class="btn danger">Abwesenheit löschen</button>
        </form>
      </div>,
    );
  });

  app.post(`/urlaub/:id{${UUID}}/bearbeiten`, async (c) => {
    const id = c.req.param('id');
    const cur = await getAbsence(sql, id);
    if (!cur) return c.notFound();
    await assertOlEmployee(c, cur.employee_id);
    const b = await c.req.parseBody();
    const hrs = hoursOf(b);
    await assertAbsSite(c, hrs.siteId);
    await updateAbsence(
      sql,
      id,
      {
        hours: hrs.hours,
        siteId: hrs.siteId,
        ...(b.holiday_lfz_f === '1' ? { holidayLfz: b.holiday_lfz === '1' } : {}),
        kind: String(b.kind) as AbsenceKind,
        start: String(b.start ?? ''),
        end: String(b.end ?? ''),
        halfDay: b.half_day === '1',
        note: typeof b.note === 'string' && b.note.trim() ? b.note.trim() : null,
        expectedVersion: typeof b.version === 'string' && b.version ? Number(b.version) : null,
        allowNoLeave: b.urlaub_ohne_anspruch === '1',
        allowOverlap: b.urlaub_ueberschneidung === '1',
        ...(typeof b.applied_on === 'string' ? { appliedOn: b.applied_on } : {}),
      },
      c.get('actor'),
    );
    return back(c, b.zurueck ? safeReturn(b.zurueck) : '/urlaub/alle', { ok: 'Abwesenheit geändert.' });
  });

  app.post(`/urlaub/:id{${UUID}}/loeschen`, async (c) => {
    const b = await c.req.parseBody();
    await deleteAbsence(sql, c.req.param('id'), c.get('actor'));
    return back(c, b.zurueck ? safeReturn(b.zurueck) : '/urlaub/alle', { ok: 'Abwesenheit gelöscht.' });
  });

  app.post(`/urlaub/:id{${UUID}}/status`, async (c) => {
    const b = await c.req.parseBody();
    const status = String(b.status);
    if (!['genehmigt', 'abgelehnt', 'storniert'].includes(status)) throw new BusinessError('Status ungültig');
    const cur = await getAbsence(sql, c.req.param('id'));
    if (!cur) return c.notFound();
    await assertOlEmployee(c, cur.employee_id);
    await decideAbsence(
      sql,
      c.req.param('id'),
      status as 'genehmigt',
      c.get('actor'),
      b.urlaub_ohne_anspruch === '1',
      b.urlaub_ueberschneidung === '1',
    );
    const ref = c.req.header('referer');
    const to = b.zurueck ? safeReturn(b.zurueck) : ref ? new URL(ref).pathname : '/urlaub';
    return back(c, to, { ok: `Abwesenheit ${status}.` });
  });

  // Abwesenheit vorzeitig beenden (z. B. wieder gesund): nur „bis“ vorverlegen, alles andere bleibt
  app.post(`/urlaub/:id{${UUID}}/beenden`, async (c) => {
    const id = c.req.param('id');
    const cur = await getAbsence(sql, id);
    if (!cur) return c.notFound();
    await assertOlEmployee(c, cur.employee_id);
    const b = await c.req.parseBody();
    const end = String(b.end ?? '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(end) || end < cur.start_date || end > cur.end_date)
      throw new BusinessError(
        `Letzter Tag muss zwischen ${dateDe(cur.start_date)} und ${dateDe(cur.end_date)} liegen`,
      );
    await updateAbsence(
      sql,
      id,
      {
        kind: cur.kind,
        start: cur.start_date,
        end,
        halfDay: cur.half_day && cur.start_date === end,
        note: cur.note,
        expectedVersion: typeof b.version === 'string' && b.version ? Number(b.version) : null,
      },
      c.get('actor'),
    );
    return back(c, b.zurueck ? safeReturn(b.zurueck) : '/urlaub/alle', {
      ok: `Abwesenheit endet am ${dateDe(end)}.`,
    });
  });

  app.get(`/personal/:id{${UUID}}/abwesenheiten`, (c) =>
    shells.employee!(c, 'abwesenheiten', async (e) => {
      const year = Number(todayBerlin().slice(0, 4));
      const absSites = await absenceSites(c);
      const [stamm] = await sql<{ weekly: string | null; days: string | null }[]>`
        select weekly_hours::text as weekly, days_per_week::text as days from app.employees where id = ${e.id}`;
      const exitQ = /^\d{4}-\d{2}-\d{2}$/.test(c.req.query('austritt') ?? '')
        ? c.req.query('austritt')
        : undefined;
      const [bal, list, warns, extras, pv] = await Promise.all([
        leaveBalance(sql, e.id, year),
        listAbsences(sql, { employeeId: e.id }),
        leaveWarnings(sql),
        listLeaveExtra(sql, e.id),
        leaveExitPreview(sql, e.id, exitQ),
      ]);
      const bd = pv ? await leaveBreakdown(sql, e.id, Number(pv.at.slice(0, 4)), pv.at) : null;
      const payouts = await listLeavePayouts(sql, e.id);
      // Vorschlag Abgeltung: Objekt des letzten Einsatzes, Stunden je Tag = Wochenstunden ÷ Arbeitstage
      const [lastSite] = await sql<{ site_id: string }[]>`
        select site_id from app.shift_plans where employee_id = ${e.id}
         order by coalesce(valid_until, '9999-12-31') desc, valid_from desc limit 1`;
      const perDay =
        stamm?.weekly && Number(stamm.weekly) > 0
          ? Math.round((Number(stamm.weekly) / (Number(stamm.days) > 0 ? Number(stamm.days) : 5)) * 100) / 100
          : null;
      const canExtra = ['admin', 'personal'].includes(c.get('user').role);
      const num = (n: number) => String(n).replace('.', ',');
      const myWarns = warns.filter((w) => w.employee_id === e.id && isOpen(w));
      const sick = list.filter(
        (a) =>
          a.status === 'genehmigt' &&
          ['krank', 'kind_krank'].includes(a.kind) &&
          a.start_date.startsWith(String(year)),
      );
      return (
        <>
          {myWarns.map((w) => (
            <div class="flash warn" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
              <span>{warningText(w)} – weiterer Urlaub wird nur nach Rückfrage eingetragen.</span>
              <form method="post" action="/auswertungen/urlaub/warnung" style="margin-left:auto">
                <input type="hidden" name="employee_id" value={w.employee_id} />
                <input type="hidden" name="year" value={String(w.year)} />
                <button class="btn sm sec">als erledigt markieren</button>
              </form>
            </div>
          ))}
          <div class="kpis">
            <div class="kpi">
              <div class="l">Urlaubsanspruch {year}</div>
              <div class="v">{String(bal.entitlement).replace('.', ',')}</div>
              <div class="s">
                {bal.openingAsOf
                  ? `nach Einsätzen gerechnet · genommener Urlaub bis ${dateDe(bal.openingAsOf)} aus Fortytools, danach und in der App nachgetragener aus der App`
                  : 'Tage (anteilig bei Ein-/Austritt)'}
                {bal.extra !== 0 && ` · darin ${bal.extra > 0 ? '+' : ''}${num(bal.extra)} zusätzlich`}
              </div>
            </div>
            {bal.carried > 0 && (
              <div class="kpi">
                <div class="l">Übertrag aus {year - 1}</div>
                <div class="v">{String(bal.carried).replace('.', ',')}</div>
                <div class="s">
                  {bal.carriedExpired > 0
                    ? `${String(bal.carriedExpired).replace('.', ',')} Tage zum 31.03. verfallen – nur wirksam, wenn rechtzeitig auf den Verfall hingewiesen wurde (BAG 9 AZR 541/15)`
                    : 'bis 31.03. nehmen, sonst Verfall (nur nach Hinweis an den Mitarbeiter)'}
                </div>
              </div>
            )}
            <div class="kpi">
              <div class="l">genommen / beantragt</div>
              <div class="v">
                {String(bal.taken).replace('.', ',')} / {String(bal.requested).replace('.', ',')}
              </div>
            </div>
            <div class="kpi">
              <div class="l">Resturlaub</div>
              <div class="v" style={bal.rest < 0 ? 'color:var(--err)' : ''}>
                {String(bal.rest).replace('.', ',')}
              </div>
            </div>
            <div class="kpi">
              <div class="l">Krankheitstage {year}</div>
              <div class="v">{sick.reduce((s, a) => s + a.days, 0)}</div>
              <div class="s">ab 6 Wochen: BEM anbieten (§ 167 SGB IX)</div>
            </div>
          </div>
          {pv && (
            <details
              class={`card leave-exit${pv.rest < 0 && pv.fixed ? ' neg' : ''}`}
              open={pv.fixed || !!c.req.query('austritt')}
            >
              <summary>
                <b>{pv.fixed ? 'Urlaub bis zum Austritt' : 'Was wäre bei einem Austritt? (Vorschau)'}</b>
              </summary>
              <div
                class="row"
                style="justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"
              >
                <h3 style="margin:0">
                  {pv.fixed ? 'Urlaub bis zum Austritt am' : 'Vorschau: Austritt zum'} {dateDe(pv.at)}
                </h3>
                <form method="get" class="row" style="gap:6px;align-items:center">
                  <label class="small mut" for="austritt" style="margin:0;white-space:nowrap">
                    anderer Tag
                  </label>
                  <input
                    id="austritt"
                    type="date"
                    name="austritt"
                    value={pv.at}
                    onchange="this.form.submit()"
                    style="width:auto;max-width:170px"
                  />
                </form>
              </div>
              <div class="leave-exit-row">
                <span>
                  Anspruch bis dahin <b>{num(pv.entitlement)}</b>
                </span>
                {pv.carried - pv.carriedExpired > 0 && (
                  <span>
                    + Übertrag <b>{num(pv.carried - pv.carriedExpired)}</b>
                  </span>
                )}
                <span>
                  − genommen/beantragt <b>{num(pv.taken + pv.requested)}</b>
                </span>
                {pv.paidOut > 0 && (
                  <span>
                    − abgegolten <b>{num(pv.paidOut)}</b>
                  </span>
                )}
                <span>
                  = Rest{' '}
                  <b style={pv.rest < 0 ? 'color:var(--err)' : 'color:var(--ok,#1a7f37)'}>
                    {num(pv.rest)} Tage
                  </b>
                </span>
              </div>
              <p class="small mut" style="margin:6px 0 0">
                {pv.rest < 0
                  ? `Zu viel Urlaub für diesen Austritt – ${num(-pv.rest)} Tage. Zurückfordern geht in der Regel nicht (§ 5 Abs. 3 BUrlG); bitte nicht mehr Urlaub genehmigen, als bis zum Austritt zusteht.`
                  : pv.rest > 0
                    ? 'Resturlaub bis zum Austritt nehmen lassen – sonst muss er ausbezahlt werden (§ 7 Abs. 4 BUrlG).'
                    : 'Passt genau.'}{' '}
                Rein anteilig nach Beschäftigungsmonaten und Arbeitstagen.
              </p>
              {pv.laterDays > 0 && (
                <p class="notice warn" style="margin-top:8px">
                  {num(pv.laterDays)} Urlaubstag(e) liegen nach dem Austrittstag ({dateDe(addDays(pv.at, 1))}
                  {pv.laterUntil && pv.laterUntil > addDays(pv.at, 1) ? `–${dateDe(pv.laterUntil)}` : ''}) und
                  zählen nicht – dort besteht kein Arbeitsverhältnis mehr. Entweder den Urlaub so legen, dass
                  er vor dem Austritt liegt, das Austrittsdatum korrigieren oder den Rest auszahlen
                  (Urlaubsabgeltung § 7 Abs. 4 BUrlG).
                </p>
              )}
              {bd && bd.months.length > 0 && (
                <details style="margin-top:8px">
                  <summary class="small">So wird der Anspruch gerechnet (je Monat)</summary>
                  <p class="small mut" style="margin:6px 0">
                    Arbeitstage/Woche{' '}
                    {bd.auto
                      ? 'automatisch aus der Einsatzplanung (Wochentage mit Einsatz in diesem Monat)'
                      : 'fest aus den Stammdaten (mit „gültig ab“)'}
                    . Je Monat 30 × Tage ÷ 5 ÷ 12, Summe auf halbe Tage gerundet.
                  </p>
                  <table class="keep">
                    <thead>
                      <tr>
                        <th>Monat</th>
                        <th class="r">Arbeitstage/Woche</th>
                        {bd.auto && <th>Wochentage mit Einsatz</th>}
                        <th class="r">Urlaubstage</th>
                      </tr>
                    </thead>
                    <tbody>
                      {bd.months.map((m) => (
                        <tr>
                          <td>
                            {m.month.slice(5)}/{m.month.slice(0, 4)}
                          </td>
                          <td class="r">{num(m.days)}</td>
                          {bd.auto && <td>{m.weekdays || '– (wie nächster Monat mit Einsatz)'}</td>}
                          <td class="r">{num(m.leave)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </details>
              )}
            </details>
          )}
          <div class="actions" id="erfassen" style="margin:0 0 10px">
            <NewAbsenceBtn employeeId={e.id} back={`/personal/${e.id}/abwesenheiten`} />
          </div>
          <AbsenceTable rows={list} showEmployee={false} />
          {(canExtra || payouts.length > 0) && (
            <details class="card" id="abgeltung" open={payouts.length > 0 || !!pv?.fixed}>
              <summary>
                <h3 style="display:inline">Urlaubsabgeltung</h3>
              </summary>
              <p class="muted">
                Nicht genommener Urlaub wird bei Austritt ausgezahlt (§ 7 Abs. 4 BUrlG): Tage × Stunden je Tag
                als Lohnart „Urlaubsabgeltung“ im Abrechnungsmonat (Stundenliste &amp; Lohnarten, Lohnexport),
                Kosten auf das gewählte Objekt. Die Tage mindern den Resturlaub.
              </p>
              {payouts.length > 0 && (
                <table>
                  <thead>
                    <tr>
                      <th>Abrechnung</th>
                      <th>Urlaubsjahr</th>
                      <th class="num">Tage</th>
                      <th class="num">Std./Tag</th>
                      <th class="num">Stunden</th>
                      <th>Objekt</th>
                      <th>eingetragen</th>
                      {canExtra && <th></th>}
                    </tr>
                  </thead>
                  <tbody>
                    {payouts.map((x) => (
                      <tr>
                        <td>{`${x.payout_month.slice(5, 7)}/${x.payout_month.slice(0, 4)}`}</td>
                        <td>{x.leave_year}</td>
                        <td class="num">{num(x.days)}</td>
                        <td class="num">{hoursText(x.minutes_per_day)}</td>
                        <td class="num">{hoursText(Math.round(x.days * x.minutes_per_day))}</td>
                        <td>{x.site_name ?? '–'}</td>
                        <td class="muted">
                          {dateDe(x.created_at.slice(0, 10))} · {x.created_by}
                          {x.note && ` · ${x.note}`}
                        </td>
                        {canExtra && (
                          <td>
                            <form
                              method="post"
                              action={`/personal/${e.id}/abgeltung/${x.id}/loeschen`}
                              data-confirm="Urlaubsabgeltung wirklich löschen? Ist der Monat schon an das Lohnprogramm exportiert, kommt die Differenz als Korrektur im Folgemonat."
                            >
                              <button class="btn sm danger">Löschen</button>
                            </form>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {canExtra && (
                <form method="post" action={`/personal/${e.id}/abgeltung`} class="grid">
                  <input type="hidden" name="id" value={randomUUID()} />
                  <label>
                    Tage
                    <input
                      name="days"
                      required
                      inputmode="decimal"
                      value={pv && pv.rest > 0 ? num(pv.rest) : ''}
                      placeholder="z. B. 9 oder 2,5"
                    />
                  </label>
                  <label>
                    Stunden je Tag
                    <input
                      name="hours"
                      required
                      inputmode="decimal"
                      value={perDay ? num(perDay) : ''}
                      placeholder="z. B. 8"
                    />
                  </label>
                  <label>
                    Abrechnungsmonat
                    <input type="month" name="month" required value={(pv?.at ?? todayBerlin()).slice(0, 7)} />
                  </label>
                  <label>
                    Urlaubsjahr
                    <select name="year">
                      {[year - 1, year, year + 1].map((y) => (
                        <option
                          value={String(y)}
                          selected={y === Number((pv?.at ?? todayBerlin()).slice(0, 4))}
                        >
                          {y}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div>
                    <label for="ab_site_id">Objekt / Kostenstelle</label>
                    <select id="ab_site_id" name="site_id">
                      <option value="">– ohne Objekt –</option>
                      <SiteOptions sites={absSites} selected={lastSite?.site_id ?? ''} />
                    </select>
                  </div>
                  <label>
                    Notiz
                    <input name="note" placeholder="optional, z. B. Austritt 07.12." />
                  </label>
                  <div class="formfoot">
                    <button class="btn">Urlaubsabgeltung eintragen</button>
                  </div>
                </form>
              )}
            </details>
          )}
          {canExtra && (
            <p class="small">
              <a href={`/personal/${e.id}/ruhend`}>Arbeitsverhältnis ruht (von–bis) eintragen …</a>
            </p>
          )}
          {(canExtra || extras.length > 0) && (
            <details class="card" id="zusatzurlaub" open={extras.length > 0}>
              <summary>
                <h3 style="display:inline">Zusätzlicher Urlaub</h3>
              </summary>
              <p class="muted">
                Kommt zum automatisch gerechneten Anspruch dazu (30 Tage bei 5-Tage-Woche), z. B.
                Schwerbehinderung (5 Tage bei 5-Tage-Woche, § 208 SGB IX) oder eine Vereinbarung. Minus zieht
                ab.
              </p>
              {extras.length > 0 && (
                <table>
                  <thead>
                    <tr>
                      <th>Jahr</th>
                      <th class="num">Tage</th>
                      <th>Grund</th>
                      <th>eingetragen</th>
                      {canExtra && <th></th>}
                    </tr>
                  </thead>
                  <tbody>
                    {extras.map((x) => (
                      <tr>
                        <td>{x.year}</td>
                        <td class="num">
                          {x.days > 0 ? '+' : ''}
                          {num(x.days)}
                        </td>
                        <td>{x.reason}</td>
                        <td class="muted">
                          {dateDe(x.created_at.slice(0, 10))} · {x.created_by}
                        </td>
                        {canExtra && (
                          <td>
                            <form
                              method="post"
                              action={`/personal/${e.id}/zusatzurlaub/${x.id}/loeschen`}
                              data-confirm="Zusätzlichen Urlaub wirklich löschen?"
                            >
                              <button class="btn sm danger">Löschen</button>
                            </form>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {canExtra && (
                <form method="post" action={`/personal/${e.id}/zusatzurlaub`} class="grid">
                  <input type="hidden" name="id" value={randomUUID()} />
                  <label>
                    Jahr
                    <select name="year">
                      {[year - 1, year, year + 1].map((y) => (
                        <option value={String(y)} selected={y === year}>
                          {y}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Tage
                    <input name="days" required inputmode="decimal" placeholder="z. B. 5 oder 2,5" />
                  </label>
                  <label>
                    Grund
                    <input name="reason" required placeholder="z. B. Schwerbehinderung" />
                  </label>
                  <div class="formfoot">
                    <button class="btn">Zusätzlichen Urlaub eintragen</button>
                  </div>
                </form>
              )}
            </details>
          )}
        </>
      );
    }),
  );

  const assertExtra = (c: Context<AppEnv>) => {
    if (!['admin', 'personal'].includes(c.get('user').role))
      throw new BusinessError('Zusätzlichen Urlaub tragen nur Admin oder Personal ein');
  };
  app.post(`/personal/:id{${UUID}}/zusatzurlaub`, async (c) => {
    assertExtra(c);
    const b = await c.req.parseBody();
    const id = String(b.id ?? '');
    if (!new RegExp(`^${UUID}$`).test(id)) throw new BusinessError('Formular ungültig – Seite neu laden');
    const days = Number(
      String(b.days ?? '')
        .trim()
        .replace(',', '.'),
    );
    await addLeaveExtra(sql, {
      id,
      employeeId: c.req.param('id'),
      year: Number(b.year),
      days,
      reason: String(b.reason ?? ''),
      actor: c.get('actor'),
    });
    return back(c, `/personal/${c.req.param('id')}/abwesenheiten#zusatzurlaub`, {
      ok: 'Zusätzlicher Urlaub eingetragen.',
    });
  });
  app.post(`/personal/:id{${UUID}}/zusatzurlaub/:xid{${UUID}}/loeschen`, async (c) => {
    assertExtra(c);
    await deleteLeaveExtra(sql, c.req.param('xid'), c.req.param('id'), c.get('actor'));
    return back(c, `/personal/${c.req.param('id')}/abwesenheiten#zusatzurlaub`, {
      ok: 'Zusätzlicher Urlaub gelöscht.',
    });
  });

  app.post(`/personal/:id{${UUID}}/abgeltung`, async (c) => {
    assertExtra(c);
    const b = await c.req.parseBody();
    const id = String(b.id ?? '');
    if (!new RegExp(`^${UUID}$`).test(id)) throw new BusinessError('Formular ungültig – Seite neu laden');
    const dec = (v: unknown) =>
      Number(
        String(v ?? '')
          .trim()
          .replace(',', '.'),
      );
    const siteId = String(b.site_id ?? '');
    await addLeavePayout(sql, {
      id,
      employeeId: c.req.param('id'),
      leaveYear: Number(b.year),
      month: String(b.month ?? ''),
      days: dec(b.days),
      minutesPerDay: Math.round(dec(b.hours) * 60),
      siteId: new RegExp(`^${UUID}$`).test(siteId) ? siteId : null,
      note: String(b.note ?? ''),
      actor: c.get('actor'),
    });
    return back(c, `/personal/${c.req.param('id')}/abwesenheiten#abgeltung`, {
      ok: 'Urlaubsabgeltung eingetragen – steht in Stundenliste & Lohnarten im Abrechnungsmonat.',
    });
  });
  app.post(`/personal/:id{${UUID}}/abgeltung/:xid{${UUID}}/loeschen`, async (c) => {
    assertExtra(c);
    await deleteLeavePayout(sql, c.req.param('xid'), c.req.param('id'), c.get('actor'));
    return back(c, `/personal/${c.req.param('id')}/abwesenheiten#abgeltung`, {
      ok: 'Urlaubsabgeltung gelöscht.',
    });
  });

  app.post(`/personal/:id{${UUID}}/abwesenheiten`, (c) =>
    createAbsence(c, (id) => `/personal/${id}/abwesenheiten`),
  );
}
