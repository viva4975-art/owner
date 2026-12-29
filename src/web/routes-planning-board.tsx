import { Icon } from './icons.js';
import { inBranch } from '../services/branches.js';
import { randomUUID } from 'node:crypto';
import type { FC } from 'hono/jsx';
import { todayBerlin } from '../domain/invoice/calc.js';
import { addDays, holidayName, isoWeekday, mondayOf } from '../domain/time/holidays.js';
import { ABSENCE_LABEL, type AbsenceKind } from '../services/absences.js';
import { countWithoutShift, isObjectLead, listEmployees } from '../services/employees.js';
import { BusinessError } from '../services/errors.js';
import {
  getShiftSeries,
  hm,
  MONTHS_SHORT,
  type PlannedShift,
  plannedShifts,
  RECURRENCE,
  type Recurrence,
  changeShiftSeriesFrom,
  saveShiftSeries,
  WEEKDAYS_SHORT,
} from '../services/time.js';
import { type Ctx, UUID, assertSite } from './app.js';
import { canAccess } from './permissions.js';
import { arr } from './forms.js';
import { calRange, type CalView } from './pages-site-calendar.js';
import { dateDe, anz } from './layout.js';
import { SiteOptions } from './site-options.js';
import { freeMovement } from '../services/hr-required-docs.js';

/*
 * Planung wie Fortytools (Ahmed 06.10., Screenshots „Planung (KW 41)“ und „Termin oder Terminserie planen“):
 * Tafel mit „Zu planende Einsätze“ (ohne Mitarbeiter) und „Geplante Einsätze“ je Mitarbeiter, gruppiert nach
 * Einsatzgruppe; Ansichten Tag / 5 Tage / Woche / Monat; Mitarbeiterfilter; Hinweis auf Einsätze abwesender
 * Mitarbeiter. Ein Klick auf einen Termin öffnet die Serie (offen) bzw. den Tag (umplanen, Vertretung, Ausfall).
 */

const VIEWS: [Exclude<CalView, 'liste'>, string][] = [
  ['tag', 'Tag'],
  ['5tage', '5 Tage'],
  ['woche', 'Woche'],
  ['monat', 'Monat'],
];

const kwOf = (d: string) => {
  const thu = new Date(`${addDays(mondayOf(d), 3)}T00:00:00Z`);
  const start = Date.UTC(thu.getUTCFullYear(), 0, 1);
  return Math.ceil(((thu.getTime() - start) / 86400000 + 1) / 7);
};

interface SiteInfo {
  id: string;
  street: string | null;
  postal_code: string | null;
  city: string | null;
  customer_name: string;
  manager: string | null;
  manager_phone: string | null;
}

const Block: FC<{
  s: PlannedShift;
  site: SiteInfo | undefined;
  compact: boolean;
  back: string;
  phone?: string | null | undefined;
}> = ({ s, site, compact, back, phone }) => {
  const open = !s.plan.employee_id;
  const free = !!s.holiday && !s.entry;
  const cls = free
    ? 'free'
    : open
      ? 'open'
      : s.absence
        ? 'absent'
        : s.entry
          ? 'done'
          : s.exception
            ? 'changed'
            : 'planned';
  const dayHref = `/einsatzplanung/${s.plan.id}/tag/${s.date}?zurueck=${encodeURIComponent(back)}`;
  const href = open ? `/einsatzplanung/${s.plan.id}` : dayHref;
  const status = free
    ? `Feiertag (${s.holiday}) – frei, bezahlt`
    : open
      ? 'offen – noch niemand eingeplant'
      : s.absence
        ? `${ABSENCE_LABEL[s.absence as AbsenceKind]} – Vertretung nötig`
        : s.exception
          ? s.exception.kind === 'vertretung'
            ? `Vertretung für ${s.exception.original}`
            : s.exception.kind === 'ausfall'
              ? 'Ausfall'
              : 'umgeplant'
          : s.entry
            ? 'erledigt (Zeit erfasst)'
            : 'geplant';
  const addr = site
    ? [site.street, [site.postal_code, site.city].filter(Boolean).join(' ')].filter(Boolean).join(', ')
    : '';
  const data = {
    site: `${s.plan.site_name} (${s.plan.site_no})`,
    siteHref: `/objekte/${s.plan.site_id}`,
    customer: site?.customer_name ?? '',
    addr,
    maps: addr ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(addr)}` : '',
    emp: open ? '' : `${s.plan.employee_name} (${s.plan.personnel_no})`,
    empHref: open ? '' : `/personal/${s.plan.employee_id}`,
    phone: phone ?? '',
    date: `${WEEKDAYS_SHORT[isoWeekday(s.date)]} ${dateDe(s.date)}`,
    time: `${s.plan.start_time}–${s.plan.end_time}`,
    dur: `${hm(s.minutes)} Std.${s.plan.break_minutes ? ` (Pause ${s.plan.break_minutes} Min.)` : ''}`,
    series:
      s.plan.recurrence === 'einmalig'
        ? 'einmaliger Termin'
        : `${s.plan.recurrence === 'monatlich' ? 'monatlich' : `jede${(s.plan.every ?? 1) > 1 ? `n ${s.plan.every}.` : ''} ${WEEKDAYS_SHORT[s.plan.weekday]}`} seit ${dateDe(s.plan.valid_from)}${s.plan.valid_until ? ` bis ${dateDe(s.plan.valid_until)}` : ''}`,
    note: s.plan.note ?? '',
    manager: site?.manager ? `${site.manager}${site.manager_phone ? ` · ${site.manager_phone}` : ''}` : '',
    status,
    cls,
    day: dayHref,
    serie: `/einsatzplanung/${s.plan.id}?zurueck=${encodeURIComponent(back)}`,
    open,
  };
  return (
    <a
      class={`pb-ev ${cls}`}
      href={href}
      data-ev={JSON.stringify(data)}
      {...(s.entry || s.exception?.kind === 'ausfall'
        ? {}
        : { draggable: 'true', 'data-dnd': `${s.plan.id}|${s.date}|${s.plan.employee_id ?? ''}` })}
      title={`${data.site} · ${data.time} · ${status}${s.plan.note ? ` · ${s.plan.note}` : ''}`}
    >
      <span class="pb-tp">
        <span>
          {s.plan.start_time}
          {compact ? '' : ` → ${s.plan.end_time}`}
        </span>
        {!compact && <span class="h">{free ? 'frei' : `${hm(s.minutes)}h`}</span>}
      </span>
      <span class="t">{s.plan.site_name}</span>
      {!compact && (site?.city || site?.street) && <span class="m a">{site.street ?? site.city}</span>}
      {!compact && open && s.plan.note && <span class="m a">{s.plan.note}</span>}
    </a>
  );
};

/**
 * Ziehen & Ablegen (Ahmed 15.11.): Einsatz auf einen anderen Mitarbeiter am selben Tag ziehen → Vertretung für diesen
 * Tag (wie „Vertretung einplanen“, mit allen Prüfungen auf dem Server). Offene Termine auf einen Mitarbeiter ziehen →
 * an diesem Tag besetzt. Andere Tage nehmen den Einsatz nicht an (Serie über „Serie bearbeiten“ ändern).
 */
const DND_JS = (back: string) => `(function(){
var cur=null;
document.addEventListener('dragstart',function(e){var a=e.target.closest&&e.target.closest('a.pb-ev[data-dnd]');if(!a)return;var p=a.getAttribute('data-dnd').split('|');cur={plan:p[0],date:p[1],emp:p[2],el:a};e.dataTransfer.effectAllowed='move';try{e.dataTransfer.setData('text/plain',a.getAttribute('data-dnd'))}catch(_){}a.classList.add('dragging');document.body.classList.add('pb-dnd')});
document.addEventListener('dragend',function(){if(cur)cur.el.classList.remove('dragging');cur=null;document.body.classList.remove('pb-dnd');document.querySelectorAll('.pb-c.drop-ok').forEach(function(c){c.classList.remove('drop-ok')})});
function target(e){var c=e.target.closest&&e.target.closest('[data-drop]');if(!c||!cur)return null;var p=c.getAttribute('data-drop').split('|');if(p[1]!==cur.date||p[0]===cur.emp)return null;return {cell:c,emp:p[0],name:c.getAttribute('data-drop-name')}}
document.addEventListener('dragover',function(e){var t=target(e);if(!t)return;e.preventDefault();e.dataTransfer.dropEffect='move';document.querySelectorAll('.pb-c.drop-ok').forEach(function(c){if(c!==t.cell)c.classList.remove('drop-ok')});t.cell.classList.add('drop-ok')});
document.addEventListener('drop',function(e){var t=target(e);if(!t)return;e.preventDefault();var f=document.createElement('form');f.method='post';f.action='/einsatzplanung/'+cur.plan+'/tag/'+cur.date;
function h(n,v){var i=document.createElement('input');i.type='hidden';i.name=n;i.value=v;f.appendChild(i)}
h('sub',t.emp);h('back',${JSON.stringify(back)});document.body.appendChild(f);f.submit()});
})();`;

/** Gruppen der Tafel: beim Aufklappen nachladen, offene je Gerät merken */
const GROUP_LOAD_JS = `(function(){
var K='vd_pb_open',open;try{open=JSON.parse(localStorage.getItem(K)||'null')}catch(e){}
var all=[].slice.call(document.querySelectorAll('details.pb-g'));
function load(d){var b=d.querySelector('.pb-load');if(!b||b.dataset.busy)return;b.dataset.busy='1';b.textContent='lädt …';
fetch(b.dataset.src,{headers:{'X-Teil':'1'}}).then(function(r){if(!r.ok)throw 0;return r.text()}).then(function(h){b.outerHTML=h}).catch(function(){delete b.dataset.busy;b.textContent='Nicht geladen – bitte erneut aufklappen.'})}
all.forEach(function(d){d.addEventListener('toggle',function(){if(d.open)load(d);
try{localStorage.setItem(K,JSON.stringify(all.filter(function(x){return x.open}).map(function(x){return x.dataset.g})))}catch(e){}})});
if(all.length&&!all.some(function(d){return d.open})){var w=open&&all.filter(function(d){return open.indexOf(d.dataset.g)>=0});(w&&w.length?w:open?[]:[all[0]]).forEach(function(d){d.open=true})}
})();`;

const EV_DIALOG_JS = `(function(){
var d=document.getElementById('ev-dlg');if(!d)return;
function esc(t){return String(t||'').replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
function row(l,v,h){if(!v)return '';return '<div class="r"><span>'+l+'</span><b>'+(h?'<a href="'+esc(h)+'">'+esc(v)+'</a>':esc(v))+'</b></div>'}
document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('a.pb-ev[data-ev]');if(!a||e.ctrlKey||e.metaKey||e.shiftKey)return;e.preventDefault();
var x=JSON.parse(a.getAttribute('data-ev'));
var h='<div class="hd '+esc(x.cls)+'"><div><div class="small">'+esc(x.date)+' · '+esc(x.time)+'</div><h3>'+esc(x.site)+'</h3><div class="small">'+esc(x.status)+'</div></div><button type="button" class="x" aria-label="schließen">×</button></div><div class="bd">'
+row('Kunde',x.customer)+row('Adresse',x.addr,x.maps)+row('Mitarbeiter',x.emp,x.empHref)+row('Telefon',x.phone,x.phone?'tel:'+x.phone:'')+row('Dauer',x.dur)+row('Termin',x.series)+row('Objektleitung',x.manager)+row('Beschreibung',x.note)
+'</div><div class="ft">'+(x.open?'<a class="btn" href="'+esc(x.serie)+'">Mitarbeiter einplanen</a>':'<a class="btn" href="'+esc(x.day)+'&art=vertretung">Vertretung einplanen</a><a class="btn sec" href="'+esc(x.day)+'">Umplanen / Ausfall</a><a class="btn sec" href="'+esc(x.serie)+'">Serie bearbeiten</a>')+'<a class="btn ghost" href="'+esc(x.siteHref)+'">Objekt</a></div>';
d.innerHTML=h;d.showModal();});
d.addEventListener('click',function(e){if(e.target===d||e.target.classList.contains('x'))d.close()});
// Monat: mit gedrückter Maustaste nach links/rechts ziehen
document.querySelectorAll('.pb-sec').forEach(function(el){var down=false,sx=0,sl=0,moved=false;
el.addEventListener('mousedown',function(e){if(e.button!==0||e.target.closest('a,button,input,select'))return;down=true;moved=false;sx=e.pageX;sl=el.scrollLeft;el.classList.add('drag')});
window.addEventListener('mouseup',function(){down=false;el.classList.remove('drag')});
el.addEventListener('mousemove',function(e){if(!down)return;var dx=e.pageX-sx;if(Math.abs(dx)>3)moved=true;el.scrollLeft=sl-dx});});
})();`;

export function registerPlanningBoardRoutes({ app, deps, page, back }: Ctx) {
  const { sql } = deps;

  app.get('/einsatzplanung/monat', (c) => {
    const m = c.req.query('monat');
    return c.redirect(`/einsatzplanung?ansicht=monat${m ? `&datum=${m}-01` : ''}`);
  });

  // ------------------------------------------------------------------ Tafel
  app.get('/einsatzplanung', async (c) => {
    const q = c.req.query();
    const view = (VIEWS.find(([k]) => k === q.ansicht)?.[0] ?? 'woche') as Exclude<CalView, 'liste'>;
    const date = /^\d{4}-\d{2}-\d{2}$/.test(q.datum ?? '') ? q.datum! : todayBerlin();
    const r = calRange(view, date);
    const today = todayBerlin();
    const group = q.gruppe ?? '';
    const selected = new Set(arr(c.req.queries() as Record<string, string[]>, 'ma'));
    const scope = c.get('sites');
    const br = c.get('branch') ?? null;
    const [allShiftsRaw, empsRaw, sites, absences] = await Promise.all([
      plannedShifts(sql, { from: r.from, to: r.to, includeOpen: true }),
      listEmployees(sql, { plannable: true }),
      sql<(SiteInfo & { branch_id: string | null; internal: boolean })[]>`
        select s.id, s.street, s.postal_code, s.city, c.name as customer_name, m.name as manager,
               m.phone as manager_phone, coalesce(s.branch_id, c.branch_id) as branch_id,
               coalesce(c.is_internal, false) as internal
          from app.sites s join app.customers c on c.id = s.customer_id
          left join app.manager_contacts m on m.user_id = s.manager_user_id`,
      sql<{ employee_id: string; kind: AbsenceKind; start_date: string; end_date: string }[]>`
        select employee_id, kind, start_date, end_date from app.absences
         where status = 'genehmigt' and start_date <= ${r.to} and end_date >= ${r.from}`,
    ]);
    // Niederlassung oben gewählt (Ahmed 29.11.): nur deren Mitarbeitende und Einsätze an deren Objekten
    const brSites = new Set(sites.filter((x) => inBranch(x.branch_id, br)).map((x) => x.id));
    const emps = br ? empsRaw.filter((e) => inBranch(e.branch_id, br)) : empsRaw;
    const allShifts = br ? allShiftsRaw.filter((x) => brSites.has(x.plan.site_id)) : allShiftsRaw;
    // Filter Kunde/Objekt (Ahmed 24.11.)
    const siteOpts = (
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
      >`select s.id, s.site_no, s.name, s.customer_id, c.name as customer_name, s.street, s.city
          from app.sites s join app.customers c on c.id = s.customer_id
         where s.active order by c.name, s.site_no`
    ).filter((s) => !scope || scope.includes(s.id));
    const kunde = /^[0-9a-f-]{36}$/.test(q.kunde ?? '') ? q.kunde! : '';
    const objekt = /^[0-9a-f-]{36}$/.test(q.objekt ?? '') ? q.objekt! : '';
    const siteSel = objekt
      ? new Set([objekt])
      : kunde
        ? new Set(siteOpts.filter((s) => s.customer_id === kunde).map((s) => s.id))
        : null;
    const shifts = allShifts.filter(
      (s) => (!scope || scope.includes(s.plan.site_id)) && (!siteSel || siteSel.has(s.plan.site_id)),
    );
    // bei Filter: Abwesende nur, wenn sie an diesen Objekten eingeplant sind
    const atSel = siteSel
      ? new Set(
          (
            await sql<{ id: string }[]>`
            select distinct employee_id as id from app.shift_plans
             where site_id = any(${[...siteSel]}::uuid[]) and employee_id is not null
               and valid_from <= ${r.to} and (valid_until is null or valid_until >= ${r.from})`
          ).map((x) => x.id),
        )
      : null;
    const siteOf = new Map(sites.map((s) => [s.id, s]));
    const phoneOf = new Map(
      emps.map((e) => [
        e.id,
        (e as { mobile?: string | null; phone?: string | null }).mobile ??
          (e as { phone?: string | null }).phone ??
          null,
      ]),
    );
    const days: string[] = [];
    for (let d = r.from; d <= r.to; d = addDays(d, 1)) days.push(d);
    const open = shifts.filter((s) => !s.plan.employee_id);
    const noShift = await countWithoutShift(sql, scope);
    const absentShifts = shifts.filter(
      (s) => s.plan.employee_id && s.absence && !s.holiday && s.date >= today,
    );
    const groups = [...new Set(emps.map((e) => e.planning_group ?? ''))].sort((a, b) =>
      !a ? 1 : !b ? -1 : a.localeCompare(b, 'de'),
    );
    // Zeilen: Mitarbeitende mit Einsätzen/Abwesenheit im Zeitraum (oder ausdrücklich gewählt)
    const busy = new Set([
      ...shifts.map((s) => s.plan.employee_id).filter(Boolean),
      ...absences.map((a) => a.employee_id).filter((id) => !atSel || atSel.has(id)),
    ]);
    // Objektleitungen nur, wenn sie im Zeitraum intern (Büro) eingeplant sind (Ahmed 29.12.)
    const internalBusy = new Set(
      shifts.filter((s) => siteOf.get(s.plan.site_id)?.internal).map((s) => s.plan.employee_id),
    );
    const visible = emps.filter(
      (e) =>
        (!e.object_lead || internalBusy.has(e.id)) &&
        (e.status === 'aktiv' || (!!e.exit_date && e.exit_date >= r.from)) &&
        (!group || (e.planning_group ?? '') === (group === '-' ? '' : group)) &&
        (selected.size ? selected.has(e.id) : busy.has(e.id) || q.alle === '1'),
    );
    const compact = view === 'monat';
    // Soll/Ist je Person und Warnungen im Plan (Ahmed 13.11., Vorbild Blink)
    const permitWarn = new Map<string, string>();
    if (visible.length) {
      const rows = await sql<{ id: string; nationality: string | null; until: string | null }[]>`
        select e.id, p.nationality, least(p.residence_permit_until, p.work_permit_until)::text as until
          from app.employees e left join app.employee_private p on p.employee_id = e.id
         where e.id = any(${visible.map((e) => e.id)}::uuid[])`;
      const soon = addDays(today, 60);
      for (const x of rows) {
        if (!x.nationality?.trim() || freeMovement(x.nationality)) continue;
        if (!x.until) permitWarn.set(x.id, 'Aufenthaltstitel: Datum fehlt');
        else if (x.until < today) permitWarn.set(x.id, `Aufenthaltstitel abgelaufen ${dateDe(x.until)}`);
        else if (x.until <= soon) permitWarn.set(x.id, `Aufenthaltstitel bis ${dateDe(x.until)}`);
      }
    }
    const sollMin = (e: (typeof visible)[number]) => {
      const w = Number((e as { weekly_hours?: string | number | null }).weekly_hours ?? 0);
      return w > 0 ? Math.round((w * 60 * days.length) / 7) : 0;
    };
    const self = (over: Record<string, string | null>) => {
      const p = new URLSearchParams();
      const cur: Record<string, string | null> = {
        ansicht: view === 'woche' ? null : view,
        datum: date === today ? null : date,
        gruppe: group || null,
        kunde: kunde || null,
        objekt: objekt || null,
        alle: q.alle === '1' ? '1' : null,
        ...over,
      };
      for (const [k, v] of Object.entries(cur)) if (v) p.set(k, v);
      for (const m of selected) p.append('ma', m);
      const s = p.toString();
      return `/einsatzplanung${s ? `?${s}` : ''}`;
    };
    const backUrl = self({});
    const title =
      view === 'monat'
        ? `Planung (${MONTHS_SHORT[Number(date.slice(5, 7))]} ${date.slice(0, 4)})`
        : view === 'tag'
          ? `Planung (${WEEKDAYS_SHORT[isoWeekday(date)]} ${dateDe(date)})`
          : `Planung (KW ${kwOf(date)})`;
    const DayHead: FC<{ d: string }> = ({ d }) => (
      <div
        class={`pb-dh${d === today ? ' today' : ''}${holidayName(d) ? ' hol' : ''}${isoWeekday(d) >= 6 ? ' we' : ''}`}
      >
        <b>{WEEKDAYS_SHORT[isoWeekday(d)]}</b> {compact ? dateDe(d).slice(0, 5) : dateDe(d)}
        {holidayName(d) && <span class="hn">{holidayName(d)}</span>}
      </div>
    );
    // Woche/5 Tage passen ohne Scrollen auf den Bildschirm, Monat ist breiter (mit der Maus ziehen)
    // Tagesspalten nie schmaler als 110 px – am Handy wird seitlich gescrollt statt unlesbar gequetscht (Seitenprüfung 10.10.)
    const cols = `grid-template-columns:clamp(110px,24vw,170px) repeat(${days.length},minmax(${compact ? 92 : view === 'tag' ? 260 : 110}px,1fr))`;
    // Gruppen auf-/zuklappbar (Audit 25.12.): eigene Einsatzgruppe, sonst Objektleitung der Objekte im Zeitraum
    const lead = new Map<string, string>();
    {
      const cnt = new Map<string, Map<string, number>>();
      for (const x of shifts) {
        const id = x.plan.employee_id;
        const m = siteOf.get(x.plan.site_id)?.manager;
        if (!id || !m) continue;
        const k = cnt.get(id) ?? new Map<string, number>();
        k.set(m, (k.get(m) ?? 0) + 1);
        cnt.set(id, k);
      }
      for (const [id, k] of cnt) lead.set(id, [...k].sort((a, b) => b[1] - a[1])[0]![0]);
    }
    const boardOf = (e: (typeof visible)[number]) =>
      e.planning_group ? `g:${e.planning_group}` : lead.has(e.id) ? `o:${lead.get(e.id)}` : '';
    const boardName = (g: string) =>
      g.startsWith('g:')
        ? g.slice(2)
        : g.startsWith('o:')
          ? `Objektleitung ${g.slice(2)}`
          : 'Ohne Objektleitung';
    const boards = [...new Set(visible.map(boardOf))].sort((a, b) =>
      !a ? 1 : !b ? -1 : boardName(a).localeCompare(boardName(b), 'de'),
    );
    // Wenige Personen oder gefiltert → alles offen; sonst je Gruppe erst beim Aufklappen laden
    const allOpen = visible.length <= 25 || selected.size > 0 || !!siteSel;
    const GroupGrid: FC<{ g: string }> = ({ g }) => {
      const people = visible.filter((e) => boardOf(e) === g);
      return (
        <div class="pb-grid" style={cols}>
          <div class="pb-rh">Mitarbeiter</div>
          {days.map((d) => (
            <DayHead d={d} />
          ))}
          {people.map((e) => {
            const mine = shifts.filter((s) => s.plan.employee_id === e.id);
            const total = mine.filter((s) => !s.absence && !s.holiday).reduce((a, s) => a + s.minutes, 0);
            return (
              <>
                <div class="pb-rn">
                  <a href={`/personal/${e.id}/kalender`}>
                    {e.last_name}, {e.first_name}
                  </a>
                  {(() => {
                    const soll = sollMin(e);
                    const tone = !soll ? '' : total < soll * 0.9 ? 'lo' : total > soll * 1.1 ? 'hi' : 'ok';
                    return (
                      <>
                        <span class={`pb-soll ${tone}`}>
                          <b>{hm(total)}</b>
                          {soll ? ` / ${hm(soll)} Std.` : ' Std.'}
                        </span>
                        {soll > 0 && (
                          <span class={`pb-sbar ${tone}`}>
                            <i style={`width:${Math.min(100, Math.round((total / soll) * 100))}%`} />
                          </span>
                        )}
                        {permitWarn.get(e.id) && <span class="pb-warn">⚠ {permitWarn.get(e.id)}</span>}
                      </>
                    );
                  })()}
                </div>
                {days.map((d) => {
                  const abs = absences.find(
                    (a) => a.employee_id === e.id && a.start_date <= d && a.end_date >= d,
                  );
                  return (
                    <div
                      class={`pb-c${holidayName(d) ? ' hol' : ''}${d === today ? ' today' : ''}${abs ? ' abs' : ''}`}
                      data-drop={e.object_lead ? undefined : `${e.id}|${d}`}
                      data-drop-name={`${e.last_name}, ${e.first_name}`}
                    >
                      {abs && !compact && <span class="pb-abs">{ABSENCE_LABEL[abs.kind]}</span>}
                      {mine
                        .filter((s) => s.date === d)
                        .map((s) => (
                          <Block
                            s={s}
                            site={siteOf.get(s.plan.site_id)}
                            compact={compact}
                            back={backUrl}
                            phone={phoneOf.get(e.id)}
                          />
                        ))}
                    </div>
                  );
                })}
              </>
            );
          })}
        </div>
      );
    };
    if (q.teil !== undefined) return c.html(<GroupGrid g={q.teil === '-' ? '' : q.teil} />);
    return page(
      c,
      'Planung',
      'disposition',
      <div class="portal pb">
        <div class="page-head">
          <div>
            <h1>{title}</h1>
          </div>
          <div class="acts">
            <a class="btn sec" href={`/einsatzplanung/vertretungen?von=${r.from}&bis=${r.to}`}>
              Vertretungen
            </a>
            <a class="btn" href={`/einsatzplanung/${randomUUID()}?datum=${date >= today ? date : today}`}>
              Einsatz planen
            </a>
          </div>
        </div>
        <form class="toolbar" method="get" action="/einsatzplanung">
          <a class="btn sec sm" href={self({ datum: null })}>
            {view === 'monat' ? 'Dieser Monat' : view === 'tag' ? 'Heute' : 'Diese Woche'}
          </a>
          <span class="seg">
            <a href={self({ datum: r.prev })} aria-label="zurück">
              ←
            </a>
            <a href={self({ datum: r.next })} aria-label="vor">
              →
            </a>
          </span>
          <input type="hidden" name="ansicht" value={view} />
          {q.alle === '1' && <input type="hidden" name="alle" value="1" />}
          <input
            type="date"
            name="datum"
            value={date}
            onchange="this.form.submit()"
            style="width:auto"
            aria-label="Datum"
          />
          <span class="seg">
            {VIEWS.map(([k, l]) => (
              <a class={view === k ? 'on' : ''} href={self({ ansicht: k === 'woche' ? null : k })}>
                {l}
              </a>
            ))}
          </span>
          <select
            name="kunde"
            onchange="this.form.objekt.value='';this.form.submit()"
            aria-label="Kunde"
            style="width:auto;max-width:220px"
          >
            <option value="">Alle Kunden</option>
            {[...new Map(siteOpts.map((x) => [x.customer_id, x.customer_name])).entries()].map(([id, n]) => (
              <option value={id} selected={id === kunde}>
                {n}
              </option>
            ))}
          </select>
          <select
            name="objekt"
            onchange="this.form.submit()"
            aria-label="Objekt"
            style="width:auto;max-width:260px"
          >
            <option value="">Alle Objekte</option>
            <SiteOptions
              sites={siteOpts.filter((x) => !kunde || x.customer_id === kunde)}
              selected={objekt}
            />
          </select>
          <a class="toggle" href={self({ alle: q.alle === '1' ? null : '1' })}>
            <span class={`sw${q.alle === '1' ? ' on' : ''}`} /> auch ohne Einsatz
          </a>
          {/* seltene Filter eingeklappt, bleiben offen solange einer aktiv ist (Ahmed 08.11.) */}
          <details class="more-filters" open={!!group || selected.size > 0}>
            <summary class="btn sec sm">
              Weitere Filter{group || selected.size ? ` (${(group ? 1 : 0) + (selected.size ? 1 : 0)})` : ''}{' '}
              ▾
            </summary>
            <div class="mf-body">
              <select
                name="gruppe"
                onchange="this.form.submit()"
                style="width:auto"
                data-nosearch
                aria-label="Einsatzgruppe"
              >
                <option value="">Alle Einsatzgruppen</option>
                {groups.map((g) => (
                  <option value={g || '-'} selected={(g || '-') === group}>
                    {g || 'Keine Einsatzgruppe'}
                  </option>
                ))}
              </select>
              <details class="ma-filter">
                <summary>
                  {selected.size ? `${selected.size} Mitarbeiter gewählt` : 'Mitarbeiterfilter'}
                </summary>
                <div class="pop">
                  <input type="search" placeholder="Mitarbeiterfilter" data-filter-list=".ma-filter label" />
                  <div class="list">
                    {emps.map((e) => (
                      <label>
                        <input type="checkbox" name="ma" value={e.id} checked={selected.has(e.id)} />{' '}
                        {e.last_name}, {e.first_name} ({e.personnel_no})
                      </label>
                    ))}
                  </div>
                  <div class="foot">
                    <a href={self({}).replace(/([?&])ma=[^&]*/g, '$1')}>Alle Mitarbeiter</a>
                    <button class="btn sm">Anwenden</button>
                  </div>
                </div>
              </details>
            </div>
          </details>
        </form>
        {noShift > 0 && (
          <a
            class="due-banner warn"
            href={
              canAccess(c.get('user').role, '/personal')
                ? '/personal?status=aktiv&einsatz=ohne'
                : self({ alle: '1' })
            }
          >
            <span class="ico">!</span>
            <span>
              <b>{noShift} aktive Mitarbeitende ohne laufenden Einsatz</b>{' '}
              <span class="small">Anzeigen und Einsatz planen →</span>
            </span>
          </a>
        )}
        {absentShifts.length > 0 && (
          <a class="due-banner warn" href={`/einsatzplanung/vertretungen?von=${r.from}&bis=${r.to}`}>
            <span class="ico">!</span>
            <span>
              <b>{absentShifts.length} Einsätze für abwesende Mitarbeiter</b>{' '}
              <span class="small">Anzeigen und Vertretung planen →</span>
            </span>
          </a>
        )}
        <section class="pb-sec">
          <div class="pb-bar">
            <b>Zu planende Einsätze</b>
            <span>{open.length ? `${open.length} offen` : 'alle Termine sind besetzt'}</span>
          </div>
          {/* Ahmed 13.12.: ohne offene Termine keine leere Tabelle */}
          {open.length > 0 && (
            <div class="pb-grid" style={cols}>
              <div class="pb-rh">Nicht zugeordnet</div>
              {days.map((d) => (
                <DayHead d={d} />
              ))}
              <div class="pb-rn" />
              {days.map((d) => (
                <div class={`pb-c${holidayName(d) ? ' hol' : ''}${d === today ? ' today' : ''}`}>
                  {open
                    .filter((s) => s.date === d)
                    .map((s) => (
                      <Block s={s} site={siteOf.get(s.plan.site_id)} compact={compact} back={backUrl} />
                    ))}
                </div>
              ))}
            </div>
          )}
        </section>
        <section class="pb-sec">
          <div class="pb-bar light">
            <b>Geplante Einsätze</b>
            <span>
              {hm(
                shifts
                  .filter((s) => s.plan.employee_id && !s.absence && !s.holiday)
                  .reduce((a, s) => a + s.minutes, 0),
              )}{' '}
              Std. geplant
            </span>
          </div>
          {boards.map((g) => {
            const people = visible.filter((e) => boardOf(e) === g);
            const ids = new Set(people.map((e) => e.id));
            const mine = shifts.filter((x) => x.plan.employee_id && ids.has(x.plan.employee_id));
            const need = mine.filter((x) => x.absence && !x.holiday && x.date >= today).length;
            const opened = allOpen || boards.length === 1;
            return (
              <details class="pb-g" data-g={g} open={opened}>
                <summary>
                  <b>{boardName(g)}</b>
                  <span>
                    {anz(people.length, 'Person', 'Personen')} ·{' '}
                    {hm(mine.filter((x) => !x.absence && !x.holiday).reduce((n, x) => n + x.minutes, 0))} Std.
                  </span>
                  {need > 0 && <span class="pb-need">{need} ohne Vertretung</span>}
                </summary>
                {opened ? <GroupGrid g={g} /> : <div class="pb-load" data-src={self({ teil: g || '-' })} />}
              </details>
            );
          })}
          {!visible.length && (
            <div class="lc empty">
              Keine Einsätze in diesem Zeitraum. <a href={self({ alle: '1' })}>Alle Mitarbeiter anzeigen</a>
            </div>
          )}
        </section>
        <div class="pb-legend">
          <span class="pb-ev open">noch niemand eingeplant</span>
          <span class="pb-ev">geplant</span>
          <span class="pb-ev done">Zeit erfasst</span>
          <span class="pb-ev changed">Vertretung / umgeplant</span>
          <span class="pb-ev absent">Mitarbeiter abwesend</span>
          <span class="pb-ev free">Feiertag – frei</span>
          {/* Ahmed 13.12.: Bedienhinweise hinter „?“ statt zwei Textzeilen */}
          <details class="pb-help">
            <summary title="So wird die Planung bedient">? So geht’s</summary>
            <div class="small">
              <p>
                <b>Klick auf einen Termin:</b> alle Angaben mit „Vertretung einplanen“, „Umplanen / Ausfall“
                und „Serie bearbeiten“.
              </p>
              <p>
                <b>Ziehen &amp; Ablegen:</b> Einsatz auf einen anderen Mitarbeiter am selben Tag ziehen =
                Vertretung für diesen Tag (die Serie bleibt unverändert).
              </p>
              <p style="margin-bottom:0">
                <b>Monatsansicht:</b> mit gedrückter Maustaste nach links/rechts ziehen.
              </p>
            </div>
          </details>
        </div>
        <dialog id="ev-dlg" class="ev-dlg" />
        <script dangerouslySetInnerHTML={{ __html: FILTER_JS }} />
        <script dangerouslySetInnerHTML={{ __html: GROUP_LOAD_JS }} />
        <script dangerouslySetInnerHTML={{ __html: EV_DIALOG_JS }} />
        <script dangerouslySetInnerHTML={{ __html: DND_JS(backUrl) }} />
      </div>,
    );
  });

  // ------------------------------------------------------------------ Termin oder Terminserie planen
  app.get(`/einsatzplanung/:id{${UUID}}`, async (c) => {
    const id = c.req.param('id');
    // Rücksprung (z. B. vom Mitarbeiter oder Objekt aus geplant → dorthin zurück)
    const ret = safeReturn(c.req.query('zurueck'));
    const series = await getShiftSeries(sql, id);
    if (series) assertSite(c, series.siteId);
    const scope = c.get('sites');
    const [sites, emps, groupRows] = await Promise.all([
      sql<
        {
          id: string;
          site_no: string;
          name: string;
          street: string | null;
          city: string | null;
          customer_id: string;
          customer_no: string;
          customer_name: string;
        }[]
      >`
        select s.id, s.site_no, s.name, s.street, s.city, c.id as customer_id, c.customer_no, c.name as customer_name
          from app.sites s join app.customers c on c.id = s.customer_id
         where s.active or s.id = ${series?.siteId ?? null}
         order by c.name, s.site_no`,
      listEmployees(sql, { plannable: true }),
      sql<{ g: string }[]>`
        select distinct g from (select planning_group as g from app.employees union select planning_group from app.shift_plans) x
         where g is not null order by 1`,
    ]);
    const mySites = scope ? sites.filter((s) => scope.includes(s.id)) : sites;
    const q = c.req.query();
    const v = series ?? {
      seriesId: id,
      // Objektleitung gewählt → „Büro“ vorbelegt (Ahmed 29.12.)
      siteId:
        q.objekt ??
        (emps.some((e) => e.id === q.mitarbeiter && e.object_lead)
          ? (mySites.find((s) => s.site_no === 'INT-BUERO')?.id ?? '')
          : ''),
      employeeIds: q.mitarbeiter ? [q.mitarbeiter] : [null],
      recurrence: 'woechentlich' as Recurrence,
      every: 1,
      weekdays: [isoWeekday(/^\d{4}-\d{2}-\d{2}$/.test(q.datum ?? '') ? q.datum! : todayBerlin())],
      months: null,
      startTime: '08:00',
      endTime: '10:00',
      breakMinutes: 0,
      validFrom: /^\d{4}-\d{2}-\d{2}$/.test(q.datum ?? '') ? q.datum! : todayBerlin(),
      validUntil: null,
      note: null,
      planningGroup: null,
      holidayWork: false,
      dayTimes: {} as Record<number, { start: string; end: string; breakMinutes: number }>,
    };
    const customers = [...new Map(mySites.map((s) => [s.customer_id, s])).values()];
    const empSelect = (sel: string | null) => (
      <select name="employee_id">
        <option value="">offen</option>
        {emps.map((e) => (
          <option
            value={e.id}
            selected={e.id === sel}
            data-entry={e.entry_date}
            data-lead={e.object_lead ? '1' : undefined}
          >
            {e.last_name}, {e.first_name} ({e.personnel_no})
            {e.object_lead ? ' – Objektleitung, nur Büro/intern' : ''}
            {e.entry_date > todayBerlin() ? ` – Beginn ${dateDe(e.entry_date)}` : ''}
            {e.exit_date ? ` – Austritt ${dateDe(e.exit_date)}, planbar bis dahin` : ''}
          </option>
        ))}
      </select>
    );
    const hours = (Number(v.breakMinutes) / 60).toLocaleString('de-DE', { maximumFractionDigits: 2 });
    return page(
      c,
      series ? 'Terminserie ändern' : 'Einsatz erstellen',
      'disposition',
      <div class="portal">
        <div class="page-head">
          <div>
            <div class="eyebrow">
              <a href={ret}>{ret === '/einsatzplanung' ? 'Planung' : 'zurück'}</a>
            </div>
            <h1>
              <a href={ret} class="x" aria-label="schließen">
                ✕
              </a>{' '}
              {series ? 'Terminserie ändern' : 'Einsatz erstellen'}
            </h1>
          </div>
        </div>
        <form method="post" action={`/einsatzplanung/${id}`} class="tp" data-autosave>
          <input type="hidden" name="zurueck" value={ret} />
          <div class="tp-row">
            <span class="tp-ic" title="Einsatzort">
              <Icon name="pin" size={16} />
            </span>
            <div class="tp-main">
              <label class="tp-lbl">Einsatzort *</label>
              <select name="site_id" required aria-label="Einsatzort">
                <option value="">– Einsatzort wählen –</option>
                {customers.map((cu) => (
                  <optgroup label={`${cu.customer_name} (${cu.customer_no})`}>
                    {mySites
                      .filter((s) => s.customer_id === cu.customer_id)
                      .map((s) => (
                        <option
                          value={s.id}
                          selected={s.id === v.siteId}
                          data-office={s.site_no === 'INT-BUERO' ? '1' : undefined}
                        >
                          ↳ {s.name} ({s.site_no})
                          {s.street ? ` – ${s.street}${s.city ? `, ${s.city}` : ''}` : ''}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </select>
            </div>
          </div>
          <div class="tp-row">
            <span class="tp-ic" title="Termin">
              <Icon name="calendar" size={16} />
            </span>
            <div class="tp-main">
              <div class="tp-line">
                <span class="seg big">
                  {(Object.keys(RECURRENCE) as Recurrence[]).map((k) => (
                    <label>
                      <input type="radio" name="recurrence" value={k} checked={v.recurrence === k} />
                      <span>{RECURRENCE[k]}</span>
                    </label>
                  ))}
                </span>
              </div>
              <div class="tp-grid">
                <label class="tp-f">
                  <span id="from-lbl">{v.recurrence === 'einmalig' ? 'Datum' : 'ab'}</span>
                  <input type="date" name="valid_from" value={v.validFrom} required />
                </label>
                <label class="tp-f">
                  <span>Beginn</span>
                  <input type="time" name="start" value={v.startTime} required />
                </label>
                <label class="tp-f">
                  <span>Ende</span>
                  <input type="time" name="end" value={v.endTime} required />
                </label>
                <label class="tp-f">
                  <span>Pause (Std.)</span>
                  <input name="break_h" value={hours} inputmode="decimal" />
                </label>
                <div class="tp-f">
                  <span>Dauer</span>
                  <span class="tp-dur" id="tp-dur">
                    –
                  </span>
                </div>
                <div class="tp-f" data-only="woechentlich monatlich">
                  <span class="chk">
                    <input
                      type="checkbox"
                      id="has-end"
                      data-reveal="#end-box"
                      checked={!!v.validUntil && v.recurrence !== 'einmalig'}
                    />
                    <label for="has-end">Enddatum</label>
                  </span>
                  <span id="end-box" hidden={!v.validUntil || v.recurrence === 'einmalig'}>
                    <input
                      type="date"
                      name="valid_until"
                      value={v.recurrence === 'einmalig' ? '' : (v.validUntil ?? '')}
                      aria-label="Enddatum"
                    />
                  </span>
                </div>
              </div>
              <div class="tp-warn" id="entry-warn" hidden></div>
              <div class="tp-line" data-only="woechentlich monatlich">
                <select name="every" style="width:auto" data-nosearch>
                  {[1, 2, 3, 4, 6].map((n) => (
                    <option value={String(n)} selected={v.every === n}>
                      {n === 1 ? 'jede(n)' : `alle ${n}`}
                    </option>
                  ))}
                </select>
                <span class="mut" id="every-unit">
                  {v.recurrence === 'monatlich' ? 'Monat(e) am selben Tag' : 'Woche(n)'}
                </span>
                <span class="seg" data-only="woechentlich">
                  {[1, 2, 3, 4, 5, 6, 7].map((d) => (
                    <label>
                      <input
                        type="checkbox"
                        name="weekday"
                        value={String(d)}
                        checked={v.weekdays.includes(d)}
                      />
                      <span>{WEEKDAYS_SHORT[d]}</span>
                    </label>
                  ))}
                </span>
                <button
                  type="button"
                  class="btn sm sec"
                  data-only="woechentlich"
                  onclick="this.form.querySelectorAll('input[name=weekday]').forEach(function(x){x.checked=Number(x.value)<=5});this.form.dispatchEvent(new Event('change'))"
                >
                  Mo–Fr
                </button>
                <span class="mut small" data-only="woechentlich">
                  Mehrere Tage auswählbar
                </span>
              </div>
              <details
                class="tp-line tp-days"
                data-only="woechentlich"
                open={!!Object.keys(v.dayTimes ?? {}).length}
              >
                <summary>Einzelne Tage mit anderer Zeit</summary>
                <div class="mut small">Leer = Zeit wie oben. Nur für ausgewählte Wochentage.</div>
                <table class="tp-daytab">
                  {[1, 2, 3, 4, 5, 6, 7].map((d) => {
                    const t = v.dayTimes?.[d];
                    return (
                      <tr data-day={String(d)} hidden={!v.weekdays.includes(d)}>
                        <th>{WEEKDAYS_SHORT[d]}</th>
                        <td>
                          <input
                            type="time"
                            name={`day_start_${d}`}
                            value={t?.start ?? ''}
                            aria-label={`${WEEKDAYS_SHORT[d]} Beginn`}
                          />
                          <span> – </span>
                          <input
                            type="time"
                            name={`day_end_${d}`}
                            value={t?.end ?? ''}
                            aria-label={`${WEEKDAYS_SHORT[d]} Ende`}
                          />
                        </td>
                        <td>
                          <span class="mut">Pause</span>{' '}
                          <input
                            name={`day_break_${d}`}
                            value={
                              t
                                ? (t.breakMinutes / 60).toLocaleString('de-DE', { maximumFractionDigits: 2 })
                                : ''
                            }
                            style="width:96px"
                            inputmode="decimal"
                            placeholder="wie oben"
                            title="leer = Pause wie oben"
                            aria-label={`${WEEKDAYS_SHORT[d]} Pause in Stunden`}
                          />{' '}
                          <span>h</span>
                        </td>
                      </tr>
                    );
                  })}
                </table>
              </details>
              <div class="tp-line" data-only="woechentlich monatlich">
                <span class="seg">
                  <label>
                    <input type="radio" name="months_mode" value="alle" checked={!v.months?.length} />
                    <span>In allen Monaten</span>
                  </label>
                  <label>
                    <input type="radio" name="months_mode" value="auswahl" checked={!!v.months?.length} />
                    <span>In ausgewählten Monaten</span>
                  </label>
                </span>
                <span class="seg" id="months-box" hidden={!v.months?.length}>
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => (
                    <label>
                      <input
                        type="checkbox"
                        name="month"
                        value={String(m)}
                        checked={!!v.months?.includes(m)}
                      />
                      <span>{MONTHS_SHORT[m]}</span>
                    </label>
                  ))}
                </span>
              </div>
            </div>
          </div>
          <div class="tp-row">
            <span class="tp-ic" title="Mitarbeiter">
              <Icon name="user" size={16} />
            </span>
            <div class="tp-main tp-cols">
              <div>
                <label>Mitarbeiter</label>
                <div id="emp-list">
                  {(v.employeeIds.length ? v.employeeIds : [null]).map((e) => (
                    <div class="emp-row">
                      {empSelect(e)}
                      <button type="button" class="btn sec sm emp-del" title="entfernen">
                        ✕
                      </button>
                      <div class="emp-hint small mut"></div>
                    </div>
                  ))}
                </div>
                <template id="emp-tpl">
                  <div class="emp-row">
                    {empSelect(null)}
                    <button type="button" class="btn sec sm emp-del" title="entfernen">
                      ✕
                    </button>
                    <div class="emp-hint small mut"></div>
                  </div>
                </template>
                <button type="button" class="btn sec sm" id="emp-add" style="width:100%;margin-top:6px">
                  Weiteren Mitarbeiter hinzufügen
                </button>
                <p class="small mut" style="margin:6px 0 0">
                  „offen“ = erscheint unter „Zu planende Einsätze“.
                </p>
              </div>
              <div>
                <label for="planning_group">Einsatzgruppe</label>
                <input
                  id="planning_group"
                  name="planning_group"
                  list="groups"
                  value={v.planningGroup ?? ''}
                  placeholder="Einsatzgruppe hinzufügen"
                />
                <datalist id="groups">
                  {groupRows.map((g) => (
                    <option value={g.g} />
                  ))}
                </datalist>
              </div>
              <div class="chk" style="margin-top:10px">
                <input
                  type="checkbox"
                  id="holiday_work"
                  name="holiday_work"
                  value="1"
                  checked={!!v.holidayWork}
                />
                <label for="holiday_work">
                  Auch an Sonn- und Feiertagen arbeiten
                  <span class="small mut" style="display:block">
                    Ohne Haken ist der Feiertag frei (bezahlter Feiertag) und es gibt keine
                    Sonn-/Feiertagszuschläge. Einsätze am Sonntag zählen immer als Sonntagsarbeit.
                  </span>
                </label>
              </div>
            </div>
          </div>
          <div class="tp-row">
            <span class="tp-ic" title="Hinweise">
              <Icon name="pencil" size={16} />
            </span>
            <div class="tp-main">
              <textarea name="note" rows={3} placeholder="Einsatzbeschreibung und Hinweise">
                {v.note ?? ''}
              </textarea>
            </div>
          </div>
          <div class="tp-foot">
            {series && (
              <span class="small" style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
                <label for="gilt_ab" style="margin:0">
                  Änderung gilt ab
                </label>
                <input
                  id="gilt_ab"
                  type="date"
                  name="gilt_ab"
                  value={series.validFrom > todayBerlin() ? series.validFrom : todayBerlin()}
                  style="max-width:170px"
                />
                <span class="mut">
                  (bis zum Vortag bleibt die Serie wie bisher; Datum = Beginn → ganze Serie ändern. Einzelne
                  Tage: in der Planung auf den Termin klicken.)
                </span>
              </span>
            )}
            <button class="btn">{series ? 'Speichern' : 'Erstellen'}</button>
            {!series && (
              <button class="btn sec" name="weiter" value="1" data-noback>
                Weiteren Einsatz erstellen
              </button>
            )}
            <a class="btn sec" href={ret} style="margin-left:auto">
              Abbrechen
            </a>
          </div>
        </form>
        {series && (
          <form
            method="post"
            action={`/einsatzplanung/${series.plans[0]!.id}/beenden`}
            class="card"
            style="margin-top:16px"
          >
            <h3 style="margin-top:0">Serie beenden</h3>
            <p class="small mut" style="margin-top:0">
              Vergangene Termine bleiben erhalten (Plan/Ist, Nachkalkulation). Gilt für alle Mitarbeiter der
              Serie.
            </p>
            <input type="hidden" name="serie" value="1" />
            <input type="hidden" name="zurueck" value={ret} />
            <label for="last_day">letzter Einsatztag</label>
            <input
              id="last_day"
              type="date"
              name="last_day"
              value={todayBerlin()}
              required
              style="max-width:200px"
            />
            <div class="actions" style="margin-bottom:0">
              <button class="btn danger">Beenden</button>
            </div>
          </form>
        )}
        {series && (
          <form
            method="post"
            action={`/einsatzplanung/${series.plans[0]!.id}/loeschen`}
            class="card"
            style="margin-top:16px"
            onsubmit="return confirm('Ganze Serie löschen? Alle Termine dieser Serie verschwinden aus der Planung.')"
          >
            <h3 style="margin-top:0">Serie löschen</h3>
            <p class="small mut" style="margin-top:0">
              Für falsch angelegte Einsätze: entfernt die Serie ganz (alle Mitarbeiter, alle Tage). Schon
              erfasste Zeiten bleiben erhalten (sie stehen dann „ohne Einsatz“). Einen einzelnen Tag
              streichen: in der Planung auf den Termin klicken → Ausfall.
            </p>
            <input type="hidden" name="serie" value="1" />
            <input type="hidden" name="zurueck" value={ret} />
            <div class="actions" style="margin-bottom:0">
              <button class="btn danger">Serie löschen</button>
            </div>
          </form>
        )}
        <script dangerouslySetInnerHTML={{ __html: FORM_JS }} />
      </div>,
    );
  });

  app.post(`/einsatzplanung/:id{${UUID}}`, async (c) => {
    const id = c.req.param('id');
    const b = await c.req.parseBody({ all: true });
    const one = (k: string) => (typeof b[k] === 'string' ? (b[k] as string).trim() : '');
    const siteId = one('site_id');
    if (!/^[0-9a-f-]{36}$/.test(siteId)) throw new BusinessError('Bitte einen Einsatzort wählen');
    assertSite(c, siteId);
    const old = await getShiftSeries(sql, id);
    if (old) assertSite(c, old.siteId);
    const recurrence = (one('recurrence') || 'woechentlich') as Recurrence;
    const pause = Number(one('break_h').replace(',', '.') || '0');
    if (!Number.isFinite(pause) || pause < 0 || pause > 3)
      throw new BusinessError('Pause bitte in Stunden (z. B. 0,5)');
    const employees = arr(b, 'employee_id').map((e) => (e && /^[0-9a-f-]{36}$/.test(e) ? e : null));
    // einzelne Wochentage mit anderer Zeit (beide Uhrzeiten nötig, Pause leer = wie oben)
    const dayTimes: Record<number, { start: string; end: string; breakMinutes: number }> = {};
    const chosen = arr(b, 'weekday').map(Number);
    for (const d of [1, 2, 3, 4, 5, 6, 7]) {
      const ds = one(`day_start_${d}`);
      const de = one(`day_end_${d}`);
      if (!chosen.includes(d) || (!ds && !de)) continue;
      if (!ds || !de)
        throw new BusinessError(
          `${WEEKDAYS_SHORT[d]}: bitte Beginn und Ende angeben (oder beide leer lassen)`,
        );
      const bh = one(`day_break_${d}`);
      const bp = bh ? Number(bh.replace(',', '.')) : pause;
      if (!Number.isFinite(bp) || bp < 0 || bp > 3)
        throw new BusinessError(`${WEEKDAYS_SHORT[d]}: Pause bitte in Stunden (z. B. 0,5)`);
      if (ds === one('start') && de === one('end') && Math.round(bp * 60) === Math.round(pause * 60))
        continue;
      dayTimes[d] = { start: ds, end: de, breakMinutes: Math.round(bp * 60) };
    }
    // Objektleitungen: nur interne Objekte (Büro von–bis), nicht je Kunden-Objekt (Ahmed 29.12.).
    // Schon bestehende Serien an Kunden-Objekten bleiben änderbar.
    const fresh = employees.filter(
      (x): x is string => !!x && !(old?.siteId === siteId && old.employeeIds.includes(x)),
    );
    if (fresh.length) {
      const leads = await sql<{ name: string }[]>`
        select e.first_name || ' ' || e.last_name as name from app.employees e
         where e.id = any(${fresh}::uuid[]) and ${isObjectLead(sql)}
           and not exists (select 1 from app.sites s join app.customers c on c.id = s.customer_id
                            where s.id = ${siteId} and c.is_internal)`;
      if (leads.length)
        throw new BusinessError(
          `${leads.map((l) => l.name).join(', ')}: Objektleitungen werden nur intern eingeplant – bitte als Einsatzort „Büro“ (Viva-Deluxe intern) wählen.`,
        );
    }
    const giltAb = one('gilt_ab');
    const save = (seriesId: string, input: Parameters<typeof saveShiftSeries>[2], actor: string) =>
      old && giltAb
        ? changeShiftSeriesFrom(sql, seriesId, giltAb, input, actor)
        : saveShiftSeries(sql, seriesId, input, actor);
    await save(
      old?.seriesId ?? id,
      {
        siteId,
        // jede Zeile zählt: „offen“ neben Mitarbeitern = zusätzlich ein zu besetzender Termin
        employeeIds: employees.length ? employees : [null],
        recurrence,
        every: Number(one('every')) || 1,
        weekdays: arr(b, 'weekday').map(Number),
        months: one('months_mode') === 'auswahl' ? arr(b, 'month').map(Number) : null,
        startTime: one('start'),
        endTime: one('end'),
        breakMinutes: Math.round(pause * 60),
        validFrom: one('valid_from'),
        validUntil: one('valid_until') || null,
        note: one('note') || null,
        planningGroup: one('planning_group') || null,
        holidayWork: one('holiday_work') === '1',
        dayTimes,
      },
      c.get('actor'),
    );
    const ret = safeReturn(one('zurueck'));
    const notes: string[] = [];
    if (!old && one('valid_from') < todayBerlin())
      notes.push(
        'Hinweis: Rückwirkend angelegte Tage erscheinen als „keine Zeit erfasst“ – Zeiten nachtragen oder „Plan als Ist“ übernehmen.',
      );
    const ids = employees.filter((e): e is string => !!e);
    if (ids.length) {
      const early = await sql<{ name: string; entry_date: string }[]>`
        select first_name || ' ' || last_name as name, entry_date::text
          from app.employees where id = any(${ids}::uuid[]) and entry_date > ${one('valid_from')}::date`;
      for (const e of early)
        notes.push(`Achtung: ${e.name} tritt erst am ${dateDe(e.entry_date)} ein – vorher keine Einsätze.`);
    }
    const msg = [old ? 'Terminserie gespeichert.' : 'Einsatz erstellt.', ...notes].join(' ');
    // „Weiteren Einsatz erstellen“: gleich ein neues, leeres Formular mit demselben Objekt und Datum
    if (!old && one('weiter') === '1') {
      const qs = new URLSearchParams({ objekt: one('site_id'), datum: one('valid_from'), zurueck: ret });
      return back(c, `/einsatzplanung/${randomUUID()}?${qs}`, { ok: msg });
    }
    return back(c, ret !== '/einsatzplanung' ? ret : `/einsatzplanung?datum=${one('valid_from')}`, {
      ok: msg,
    });
  });
}

/** nur eigene, relative Adressen als Rücksprung (kein offener Redirect) */
export function safeReturn(v: unknown): string {
  return typeof v === 'string' && /^\/[a-z0-9]/i.test(v) && !v.startsWith('//') && v.length < 300
    ? v
    : '/einsatzplanung';
}

const FILTER_JS = `
document.querySelectorAll('[data-filter-list]').forEach(function(inp){
  var sel=inp.getAttribute('data-filter-list');
  inp.addEventListener('input',function(){var t=inp.value.toLowerCase();
    document.querySelectorAll(sel).forEach(function(l){l.hidden=t&&l.textContent.toLowerCase().indexOf(t)<0;});});
});`;

const FORM_JS = `
(function(){
  var f=document.querySelector('form.tp'); if(!f) return;
  function rec(){var r=f.querySelector('[name=recurrence]:checked'); return r?r.value:'woechentlich';}
  function sync(){
    var r=rec();
    f.querySelectorAll('[data-only]').forEach(function(el){el.hidden=el.getAttribute('data-only').split(' ').indexOf(r)<0;});
    var u=document.getElementById('every-unit'); if(u) u.textContent=r==='monatlich'?'Monat(e) am selben Tag':'Woche(n)';
    var mb=document.getElementById('months-box'); var auswahl=f.querySelector('[name=months_mode][value=auswahl]');
    if(mb&&auswahl) mb.hidden=!auswahl.checked||r==='einmalig';
    var s=f.querySelector('[name=start]').value, e=f.querySelector('[name=end]').value, p=parseFloat((f.querySelector('[name=break_h]').value||'0').replace(',','.'))||0;
    var d=document.getElementById('tp-dur');
    if(s&&e){var m=(+e.slice(0,2)*60+ +e.slice(3))-(+s.slice(0,2)*60+ +s.slice(3))-p*60; d.textContent=m>0?(m/60).toFixed(2).replace('.',',')+' h':'Ende vor Beginn';}
    f.querySelectorAll('tr[data-day]').forEach(function(tr){var c=f.querySelector('input[name=weekday][value="'+tr.getAttribute('data-day')+'"]'); tr.hidden=!(c&&c.checked);});
    var fl=document.getElementById('from-lbl'); if(fl) fl.textContent=r==='einmalig'?'Datum':'ab';
    entry();
  }
  function de(x){return x.slice(8,10)+'.'+x.slice(5,7)+'.'+x.slice(0,4);}
  // Beginn (Eintritt) je Mitarbeiter anzeigen, Warnung, wenn das Datum davor liegt
  function entry(){
    var from=(f.querySelector('[name=valid_from]')||{}).value||'', bad=[];
    f.querySelectorAll('#emp-list .emp-row').forEach(function(row){
      var sel=row.querySelector('select'), h=row.querySelector('.emp-hint'); if(!sel||!h) return;
      var o=sel.options[sel.selectedIndex], en=o&&o.getAttribute('data-entry');
      if(!en){h.textContent='';h.className='emp-hint small mut';return;}
      var early=from&&from<en;
      h.textContent=(early?'⚠ ':'')+'Beginn (Eintritt): '+de(en)+(early?' – liegt nach dem gewählten Datum':'');
      h.className='emp-hint small '+(early?'bad':'mut');
      if(early) bad.push(o.textContent.split('(')[0].trim()+' ab '+de(en));
    });
    var w=document.getElementById('entry-warn'); if(!w) return;
    w.hidden=!bad.length;
    w.textContent=bad.length?'Achtung: Das Datum liegt vor dem Beginn von '+bad.join(', ')+'. Vor dem Eintritt werden keine Einsätze geplant.':'';
  }
  f.addEventListener('change',sync); f.addEventListener('input',sync); sync();
  // Objektleitung gewählt und noch kein Einsatzort → „Büro“
  f.addEventListener('change',function(ev){var t=ev.target; if(!t||t.name!=='employee_id') return;
    var o=t.options[t.selectedIndex], s=f.querySelector('[name=site_id]'), of=s&&s.querySelector('option[data-office]');
    if(o&&o.getAttribute('data-lead')&&of&&!s.value){s.value=of.value;s.dispatchEvent(new Event('change',{bubbles:true}));}});
  var list=document.getElementById('emp-list'), tpl=document.getElementById('emp-tpl');
  document.getElementById('emp-add').addEventListener('click',function(){list.appendChild(tpl.content.firstElementChild.cloneNode(true));entry();});
  list.addEventListener('click',function(ev){var b=ev.target.closest('.emp-del'); if(!b) return;
    if(list.querySelectorAll('.emp-row').length>1) b.parentNode.remove(); else b.parentNode.querySelector('select').value='';});
})();`;
