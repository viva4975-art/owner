import { listOutages, OUTAGE_KIND } from '../services/subcontract-outages.js';
import { createHash } from 'node:crypto';
import type { Context } from 'hono';
import type { Child, FC } from 'hono/jsx';
import { MAIN_BRANCH_ID, rowInBranch, tasksInBranch } from '../services/branches.js';
import { billingGaps } from '../services/billing-gaps.js';
import { listArticles, listDevices } from '../services/inventory.js';
import { ackInbox, ackedKeys, listAcks, reopenInbox } from '../services/inbox-acks.js';
import { collectReminders, reminderKey } from '../services/reminders.js';
import { addDays } from '../domain/time/holidays.js';
import { todayBerlin } from '../domain/invoice/calc.js';
import { ABSENCE_LABEL, listAbsences, plannedAtSites } from '../services/absences.js';
import { listTasks, setTaskDone, type Task } from '../services/crm.js';
import { countWithoutShift, hrReminders, permitWarningsForSites } from '../services/employees.js';
import { missingDocs } from '../services/hr-required-docs.js';
import { listTickets } from '../services/qm.js';
import { expiringQualifications } from '../services/qualifications.js';
import { timeAnomalies } from '../services/time-anomalies.js';
import type { AppEnv, Ctx } from './app.js';
import { taskViewerOf } from './app.js';
import { Icon } from './icons.js';
import { PageHead, dateDe, euro } from './layout.js';
import { DashHead, taskHref } from './pages-crm.js';
import { canAccess } from './permissions.js';

/*
 * Eingang (Ahmed 13.11., Vorbild Blink „Tickets“): alles, was jemand erledigen muss, in einer Liste – Urlaubsanträge,
 * Nachträge zur Zeiterfassung, Tickets/Reklamationen, Aufgaben (inkl. Fotos prüfen, Gerät defekt, NU-Freigabe),
 * neue Personalbögen, ablaufende Aufenthaltstitel, auffällige Zeiten. Nur Lesen und Weiterleiten auf die
 * vorhandenen Seiten; gespeichert wird dort wie bisher. Objektleitung: nur ihre Objekte bzw. ihre Leute.
 */

export type InboxKind =
  'antrag' | 'rechnung' | 'nachtrag' | 'nu' | 'personal' | 'ticket' | 'aufgabe' | 'erinnerung';
/** Reihenfolge = Reihenfolge der Gruppen im Eingang (Ahmed 01.12.: zuerst, was entschieden werden muss) */
export const INBOX_KIND: Record<InboxKind, { label: string; icon: string; tone: string }> = {
  antrag: { label: 'Urlaub & Abwesenheit', icon: 'sun', tone: 'g' },
  rechnung: { label: 'Nicht abgerechnet', icon: 'euro', tone: 'r' },
  nachtrag: { label: 'Zeiterfassung', icon: 'clock', tone: 'y' },
  nu: { label: 'Nachunternehmer-Ausfall', icon: 'alert', tone: 'r' },
  personal: { label: 'Personal', icon: 'users', tone: 'r' },
  ticket: { label: 'Reklamation / Ticket', icon: 'msg', tone: 'b' },
  aufgabe: { label: 'Aufgabe', icon: 'check2', tone: 'n' },
  erinnerung: { label: 'Fristen & Hinweise', icon: 'bell', tone: 'n' },
};
/** Fristen & Hinweise und alles, was erst noch abläuft, stehen im Eingang, zählen aber nicht als offen */
export const countsInInbox = (i: InboxItem) => i.kind !== 'erinnerung' && !i.soon;

export interface InboxItem {
  key: string;
  kind: InboxKind;
  /** Datum der Meldung (für Sortierung/Anzeige) */
  date: string;
  title: string;
  sub?: string | undefined;
  tags: { t: string; tone?: 'err' | 'warn' | undefined }[];
  href: string;
  status: 'neu' | 'in Arbeit';
  due?: string | null | undefined;
  who?: string | null | undefined;
  /** Frist liegt noch in der Zukunft (läuft erst ab) – zählt nicht in den Summen (Ahmed 29.12.) */
  soon?: boolean | undefined;
  /** Schlüssel zum Abschließen von Hand (nur Fristen & Hinweise) */
  ack?: string | undefined;
  /** kleine Knöpfe direkt in der Zeile (z. B. Genehmigen) */
  actions?: Child;
}

const iso = (d: Date | string) => (typeof d === 'string' ? d.slice(0, 10) : d.toISOString().slice(0, 10));

export async function inboxItems(
  deps: Ctx['deps'],
  c: Context<AppEnv>,
  /** false = nur, was gezählt wird (Zahl am Menüpunkt – schneller) */
  withReminders = true,
): Promise<InboxItem[]> {
  const { sql } = deps;
  const role = c.get('user').role;
  const sites = c.get('sites');
  const ol = role === 'objektleitung';
  const today = todayBerlin();
  const may = (p: string) => canAccess(role, p);
  const quals0 = may('/personal') ? await expiringQualifications(sql) : [];
  // nicht unterschriebene Stundenlisten = Erinnerung (zählt nicht als offen)
  const sheets0 =
    withReminders && may('/personal/unterlagen') && (!sites || sites.length)
      ? await missingDocs(sql, { siteIds: sites, limited: ol })
      : [];
  const [leave0, requests0, tickets0, tasks0, forms0, permits0, odd0] = await Promise.all([
    may('/urlaub') ? listAbsences(sql, { status: ['beantragt'] }) : Promise.resolve([]),
    may('/zeiterfassung') && (!sites || sites.length)
      ? sql<
          {
            id: string;
            employee_id: string;
            site_id: string | null;
            employee_name: string;
            site_name: string | null;
            start_at: Date;
            end_at: Date | null;
            recorded_at: Date;
          }[]
        >`
          select t.id, t.employee_id, t.site_id, e.first_name || ' ' || e.last_name as employee_name, s.name as site_name,
                 t.start_at, t.end_at, coalesce(t.recorded_at, t.start_at) as recorded_at
            from app.time_entries t join app.employees e on e.id = t.employee_id
            left join app.sites s on s.id = t.site_id
           where t.status = 'beantragt' and ${sites ? sql`t.site_id = any(${sites}::uuid[])` : sql`true`}
           order by t.start_at`
      : Promise.resolve([]),
    may('/qm/tickets') ? listTickets(sql, { siteIds: sites, status: 'offen' }) : Promise.resolve([]),
    may('/aufgaben')
      ? listTasks(sql, { status: 'open', onlyFor: ol ? taskViewerOf(c) : undefined })
      : Promise.resolve([] as Task[]),
    may('/personal/personalboegen')
      ? sql<
          { id: string; site_id: string | null; name: string; created_at: Date; site_name: string | null }[]
        >`
          select f.id, f.site_id, trim(coalesce(f.data->>'first_name', '') || ' ' || coalesce(f.data->>'last_name', '')) as name,
                 f.created_at, s.name as site_name
            from app.personnel_forms f left join app.sites s on s.id = f.site_id
           where f.status = 'neu' order by f.created_at`
      : Promise.resolve([]),
    ol
      ? permitWarningsForSites(sql, sites ?? [], 42)
      : may('/personal')
        ? hrReminders(sql).then((h) =>
            h.permits.map((p) => ({
              id: p.id,
              name: p.name,
              kind: (p as { kind?: string }).kind ?? 'Aufenthaltstitel',
              until: p.residence_permit_until as string | null,
              sites: [] as string[],
            })),
          )
        : Promise.resolve([]),
    may('/zeiterfassung/auffaellig')
      ? timeAnomalies(sql, ol ? { managerUserId: c.get('user').id } : {})
      : Promise.resolve([]),
  ]);

  // Niederlassung oben gewählt: nur Einträge dieser Niederlassung (über Objekt bzw. Mitarbeiter)
  const sc = c.get('scope') ?? null;
  const leave = leave0.filter((r) => rowInBranch(sc, { employee_id: r.employee_id }));
  const requests = requests0.filter((r) =>
    rowInBranch(sc, { site_id: r.site_id, employee_id: r.employee_id }),
  );
  const tickets = tickets0.filter((r) => rowInBranch(sc, { site_id: r.site_id }));
  const tasks = await tasksInBranch(sql, sc, tasks0);
  const forms = forms0.filter((r) => rowInBranch(sc, { site_id: r.site_id }));
  const permits = permits0.filter((r) => rowInBranch(sc, { employee_id: r.id }));
  const odd = odd0.filter((r) => rowInBranch(sc, { site_id: r.siteId, employee_id: r.employeeId }));
  const quals = quals0.filter((r) => rowInBranch(sc, { employee_id: r.employee_id }));
  // Objektleitung: Anträge nur von Leuten, die im Zeitraum an ihren Objekten eingeplant sind
  let leaveRows = leave;
  if (sites && leave.length) {
    if (!sites.length) leaveRows = [];
    else {
      const ok = await sql<{ id: string }[]>`
        select a.id from app.absences a where a.id = any(${leave.map((r) => r.id)}::uuid[])
           and ${plannedAtSites(sql, sql`a.employee_id`, sites, sql`a.start_date`, sql`a.end_date`)}`;
      const set = new Set(ok.map((r) => r.id));
      leaveRows = leave.filter((r) => set.has(r.id));
    }
  }

  // Ausfall beim Nachunternehmer gemeldet (Ahmed 21.12.): Abrechnung gesperrt, bis das Büro bearbeitet
  const outages =
    !ol && may('/nachunternehmer')
      ? (await listOutages(sql, { status: ['offen'] })).filter((r) => rowInBranch(sc, { site_id: r.site_id }))
      : [];
  const items: InboxItem[] = [];
  for (const o of outages) {
    items.push({
      key: `u:${o.id}`,
      kind: 'nu',
      date: o.reported_at.slice(0, 10),
      title: `Ausfall ${o.supplier_name}: ${o.site_name}`,
      sub: `${dateDe(o.date_from)}${o.date_to !== o.date_from ? ` – ${dateDe(o.date_to)}` : ''} · ${OUTAGE_KIND[o.kind]} · Bestellung ${o.number}${o.note ? ` · ${o.note}` : ''}`,
      tags: [{ t: 'Abrechnung gesperrt', tone: 'err' }],
      href: `/nachunternehmer/auftraege/${o.subcontract_id}#ausfall`,
      status: 'neu',
      who: o.reported_by,
    });
  }
  for (const a of leaveRows) {
    items.push({
      key: `a:${a.id}`,
      kind: 'antrag',
      date: a.applied_on ?? a.start_date,
      title: `${ABSENCE_LABEL[a.kind] ?? a.kind}: ${a.employee_name}`,
      sub: `${dateDe(a.start_date)}${a.end_date !== a.start_date ? ` – ${dateDe(a.end_date)}` : ''} · ${String(a.days).replace('.', ',')} ${a.days === 1 ? 'Arbeitstag' : 'Arbeitstage'}${a.note ? ` · ${a.note}` : ''}`,
      tags: [],
      href: `/urlaub/person/${a.employee_id}`,
      status: 'neu',
      actions: (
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
      ),
    });
  }
  const hm = (d: Date) =>
    d.toLocaleTimeString('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' });
  for (const r of requests) {
    items.push({
      key: `n:${r.id}`,
      kind: 'nachtrag',
      date: iso(r.recorded_at),
      title: `Nachtrag: ${r.employee_name}`,
      sub: `${dateDe(iso(r.start_at))} · ${hm(r.start_at)}–${r.end_at ? hm(r.end_at) : '…'}${r.site_name ? ` · ${r.site_name}` : ''}`,
      tags: [],
      href: `/zeiterfassung/${r.id}`,
      status: 'neu',
    });
  }
  for (const t of tickets) {
    items.push({
      key: `t:${t.id}`,
      kind: 'ticket',
      date: iso(t.created_at),
      title: t.title,
      sub: [t.number, `${t.site_name} (${t.site_no})`, t.room_label].filter(Boolean).join(' · '),
      tags: t.priority === 'hoch' ? [{ t: 'hohe Priorität', tone: 'err' }] : [],
      href: `/qm/tickets?objekt=${t.site_id}`,
      status: t.status === 'in_arbeit' ? 'in Arbeit' : 'neu',
    });
  }
  for (const t of tasks) {
    const over = !!t.due_date && t.due_date < today;
    items.push({
      key: `k:${t.id}`,
      // Fristen aus Ausschreibungen (Abgabe, Ortsbesichtigung) = Erinnerung, nicht mitgezählt
      kind: t.entity_type === 'tender' ? 'erinnerung' : 'aufgabe',
      date: iso(t.created_at),
      title: t.title,
      sub: t.entity_label ?? undefined,
      tags: over
        ? [{ t: 'überfällig', tone: 'err' }]
        : t.due_date === today
          ? [{ t: 'heute', tone: 'warn' }]
          : [],
      href: taskHref(t),
      status: 'neu',
      due: t.due_date,
      who: t.assignee,
      soon: t.entity_type === 'tender' && !!t.due_date && t.due_date > today,
      ack: t.entity_type === 'tender' ? `k:${t.id}` : undefined,
      actions: (
        <form method="post" action={`/aufgaben/${t.id}/erledigt`}>
          <input type="hidden" name="done" value="1" />
          <input type="hidden" name="back" value="/eingang" />
          <button class="btn sm sec" title="Als erledigt markieren">
            <Icon name="check" size={14} /> erledigt
          </button>
        </form>
      ),
    });
  }
  for (const f of forms) {
    items.push({
      key: `f:${f.id}`,
      kind: 'personal',
      date: iso(f.created_at),
      title: `Neuer Personalbogen: ${f.name || 'ohne Namen'}`,
      sub: f.site_name ? `aus der App · ${f.site_name}` : 'aus der App',
      tags: [],
      href: '/personal/personalboegen',
      status: 'neu',
    });
  }
  // Aufenthaltstitel und Arbeitserlaubnis derselben Person = eine Meldung (Ahmed 01.12.)
  const permitBy = new Map<
    string,
    { id: string; name: string; parts: { kind: string; until: string | null }[] }
  >();
  for (const p of permits) {
    const e = permitBy.get(p.id) ?? { id: p.id, name: p.name, parts: [] };
    if (!e.parts.some((x) => x.kind === p.kind)) e.parts.push({ kind: p.kind, until: p.until });
    permitBy.set(p.id, e);
  }
  for (const p of permitBy.values()) {
    const left0 = (u: string | null) =>
      u ? Math.round((Date.parse(u) - Date.parse(today)) / 86_400_000) : null;
    // dringlichster Teil zählt: fehlt > abgelaufen > läuft zuerst ab
    const worst = [...p.parts].sort((a, b) => {
      const la = left0(a.until);
      const lb = left0(b.until);
      return (la === null ? -1e9 : la) - (lb === null ? -1e9 : lb);
    })[0]!;
    const left = left0(worst.until);
    const what = p.parts.map((x) => x.kind).join(' und ');
    const state = (u: string | null) => {
      const l = left0(u);
      return l === null ? 'fehlt' : l < 0 ? `abgelaufen seit ${dateDe(u!)}` : `gültig bis ${dateDe(u!)}`;
    };
    items.push({
      key: `p:${p.id}`,
      kind: 'personal',
      date: today,
      title: `${what} ${left === null ? 'fehlt' : left < 0 ? 'abgelaufen' : 'läuft ab'}: ${p.name}`,
      sub:
        p.parts.length > 1
          ? p.parts.map((x) => `${x.kind} ${state(x.until)}`).join(' · ')
          : worst.until
            ? `gültig bis ${dateDe(worst.until)}`
            : 'Datum in den Stammdaten fehlt',
      tags: [
        {
          t: left === null || left < 0 ? 'dringend' : `in ${left} Tagen`,
          tone: left === null || left <= 14 ? 'err' : 'warn',
        },
      ],
      href: ol ? `/team/${p.id}` : `/personal/${p.id}`,
      status: 'neu',
      due: worst.until,
      soon: left !== null && left >= 0,
    });
  }
  for (const q of quals) {
    const over = q.valid_until < today;
    items.push({
      key: `q:${q.id}`,
      kind: 'personal',
      date: today,
      title: `Qualifikation ${over ? 'abgelaufen' : 'läuft ab'}: ${q.name} – ${q.employee_name}`,
      sub: `gültig bis ${dateDe(q.valid_until)}`,
      tags: [{ t: over ? 'abgelaufen' : 'bald', tone: over ? 'err' : 'warn' }],
      href: `/personal/${q.employee_id}#qualifikationen`,
      status: 'neu',
      due: q.valid_until,
      soon: !over,
    });
  }
  const docs = sheets0.filter((r) => rowInBranch(sc, { employee_id: r.employee_id }));
  const docRows = docs.filter((r) => r.missing.length);
  if (docRows.length)
    items.push({
      key: 'docs',
      ack: `docs|${idKey(docRows.map((r) => r.employee_id))}`,
      kind: 'erinnerung',
      date: today,
      title: `Pflichtunterlagen fehlen bei ${docRows.length} Mitarbeitenden`,
      sub: docRows
        .slice(0, 6)
        .map((r) => r.name)
        .join(', ')
        .concat(docRows.length > 6 ? ` … und ${docRows.length - 6} weitere` : ''),
      tags: [],
      href: '/personal/unterlagen',
      status: 'neu',
    });
  const sheetRows = docs.filter((r) => r.sheets.length);
  if (sheetRows.length) {
    const n = sheetRows.length;
    items.push({
      key: 'sheets',
      ack: `sheets|${idKey(sheetRows.map((r) => r.employee_id + r.sheets.join()))}`,
      kind: 'erinnerung',
      date: today,
      title: `${n} ${n === 1 ? 'Stundenliste' : 'Stundenlisten'} noch nicht unterschrieben`,
      sub: sheetRows
        .slice(0, 6)
        .map((r) => r.name)
        .join(', ')
        .concat(n > 6 ? ` … und ${n - 6} weitere` : ''),
      tags: [],
      href: '/personal/unterlagen#stundenlisten',
      status: 'neu',
    });
  }
  if (odd.length) {
    items.push({
      key: 'odd',
      kind: 'nachtrag',
      date: today,
      title: `${odd.length} ${odd.length === 1 ? 'auffällige Zeit' : 'auffällige Zeiten'} prüfen`,
      sub: 'Ist weicht stark vom Plan ab oder nicht am Objekt gestempelt (letzte 14 Tage)',
      tags: [],
      href: '/zeiterfassung/auffaellig',
      status: 'neu',
    });
  }
  // Vergessene Abrechnungsmonate (Audit 25.12.)
  if (!ol && may('/rechnungen/entwuerfe'))
    for (const g of await billingGaps(sql, { today, scope: sc }))
      items.push({
        key: `r:${g.month}`,
        kind: 'rechnung',
        date: today,
        title: `${g.label}: ${g.sites} ${g.sites === 1 ? 'Objekt' : 'Objekte'} nicht abgerechnet`,
        sub: `${euro(g.net)} netto · ${[...new Set(g.rows.map((r) => r.site_name))].slice(0, 4).join(', ')}${g.sites > 4 ? ' …' : ''}`,
        tags: [{ t: 'dringend', tone: 'err' }],
        href: '/rechnungen/entwuerfe#vergessen',
        status: 'neu',
      });
  // alle übrigen Fristen und Hinweise (früher eigene Seite „Erinnerungen“ und Karte „Hinweise“)
  if (withReminders && !ol) items.push(...(await reminderItems(deps, c, today, tasks)));
  // von Hand abgeschlossene Fristen & Hinweise ausblenden
  const done = items.some((i) => i.ack) ? await ackedKeys(sql) : new Set<string>();
  const open = items.filter((i) => !i.ack || !done.has(i.ack));
  // dringend zuerst (überfällig/heute), dann nach Art (Entscheidungen vor Aufgaben), dann neueste Meldung
  const rank = (i: InboxItem) =>
    i.tags.some((t) => t.tone === 'err') ? 0 : i.tags.some((t) => t.tone === 'warn') ? 1 : 2;
  const kinds = Object.keys(INBOX_KIND);
  return open.sort(
    (a, b) =>
      rank(a) - rank(b) || kinds.indexOf(a.kind) - kinds.indexOf(b.kind) || b.date.localeCompare(a.date),
  );
}

/** kurzer Schlüssel für eine Menge von Personen/Dingen: kommt jemand dazu, ist es ein neuer Hinweis */
const idKey = (ids: string[]) =>
  createHash('sha256')
    .update([...ids].sort().join())
    .digest('hex')
    .slice(0, 24);

/** Fristen (tägliche Mail) und Hinweise als Eingang-Zeilen, ohne das, was dort schon als Eintrag steht. */
async function reminderItems(deps: Ctx['deps'], c: Context<AppEnv>, today: string, tasks: Task[]) {
  const { sql } = deps;
  const role = c.get('user').role;
  const may = (p: string) => canAccess(role, p.split(/[?#]/)[0]!);
  const sc = c.get('scope') ?? null;
  const company = !sc || sc.branch === MAIN_BRANCH_ID;
  const out: InboxItem[] = [];
  const add = (key: string, title: string, href: string, x: Partial<InboxItem> = {}) =>
    out.push({ key, kind: 'erinnerung', date: today, title, tags: [], href, status: 'neu', ...x });
  if (may('/erinnerungen')) {
    const tenderDue = new Set(
      tasks.filter((t) => t.entity_type === 'tender').map((t) => `${t.entity_id}|${t.due_date}`),
    );
    for (const [i, r] of (await collectReminders(sql, today, sc)).entries()) {
      // eigene Einträge im Eingang: Aufgaben, Aufenthaltstitel, vergessene Abrechnung
      if (r.area === 'Aufgaben' || r.area === 'Rechnungen') continue;
      if (r.area === 'Personal' && /^\/personal\/[0-9a-f-]{36}$/.test(r.href)) continue;
      const due = r.days === null || r.days < -900 ? null : addDays(today, r.days);
      const tender = /^\/ausschreibungen\/([0-9a-f-]{36})/.exec(r.href)?.[1];
      if (tender && tenderDue.has(`${tender}|${due}`)) continue;
      if (!may(r.href)) continue;
      add(`e:${i}:${r.href}`, r.text, r.href, {
        sub: r.area,
        due,
        soon: !!due && due > today,
        ack: reminderKey(r, today) ?? undefined,
        tags: r.level === 'rot' ? [{ t: 'dringend', tone: 'err' }] : [],
      });
    }
  }
  if (may('/personal') && may('/einsatzplanung')) {
    const n = await countWithoutShift(sql, c.get('sites'), sc ? [...sc.emp] : null);
    if (n)
      add(
        'noshift',
        `${n} aktive Mitarbeitende ohne laufenden Einsatz`,
        '/personal?status=aktiv&einsatz=ohne',
        {
          sub: 'Planung',
          ack: `noshift|${n}`,
        },
      );
  }
  if (may('/personal/dokumente')) {
    const over = await sql<{ id: string; title: string; open: number }[]>`
      select d.id, d.title, count(*)::int as open from app.sign_documents d
        join app.sign_requests r on r.document_id = d.id and r.status = 'offen'
       where d.due_date is not null and d.due_date < ${today} and d.archived_at is null
         and ${sc ? sql`r.employee_id = any(${[...sc.emp]}::uuid[])` : sql`true`}
       group by d.id, d.title order by d.title`;
    for (const d of over)
      add(`s:${d.id}`, `Unterschrift überfällig: ${d.title}`, `/personal/dokumente/${d.id}`, {
        sub: `${d.open} offen`,
        ack: `sign|${d.id}`,
        tags: [{ t: 'überfällig', tone: 'err' }],
      });
  }
  if (may('/geraete'))
    for (const d of (await listDevices(sql)).filter(
      (x) =>
        x.active &&
        x.days !== null &&
        x.days <= 30 &&
        (!sc || (x.site_id ? sc.sites.has(x.site_id) : company)),
    ))
      add(`g:${d.id}`, `Geräteprüfung ${d.name} am ${dateDe(d.next_inspection)}`, `/geraete/${d.id}`, {
        sub: 'Geräte',
        due: d.next_inspection,
        soon: d.days! > 0,
        ack: `geraet|${d.id}|${d.next_inspection}|${d.days! < 0}`,
        tags: d.days! < 0 ? [{ t: 'überfällig', tone: 'err' }] : [],
      });
  if (company && may('/artikel')) {
    const re = await listArticles(sql, { reorder: true });
    if (re.length)
      add('reorder', `${re.length} Artikel nachbestellen`, '/artikel', {
        ack: `reorder|${idKey(re.map((a) => a.id))}`,
        sub: re
          .slice(0, 6)
          .map((a) => a.name)
          .join(', '),
      });
  }
  return out;
}

/** Eine Zeile im Eingang (auch auf der Startseite). */
export const InboxRow: FC<{ i: InboxItem; pick?: boolean }> = ({ i, pick }) => {
  const k = INBOX_KIND[i.kind];
  return (
    <div class="ib-row">
      {pick && (
        <span class="ib-pick">
          {i.ack && (
            <input
              type="checkbox"
              name="ids"
              value={i.ack}
              form="ib-done"
              aria-label={`markieren: ${i.title}`}
            />
          )}
        </span>
      )}
      <span class="ib-dot" style={DOT[k.tone]}>
        <Icon name={k.icon} size={17} />
      </span>
      <div class="ib-main">
        <a class="ib-title" href={i.href}>
          {i.title}
        </a>
        <div class="ib-sub">
          <span>
            {[
              i.sub ?? k.label,
              i.due && (i.kind === 'aufgabe' || i.kind === 'erinnerung') ? `fällig ${dateDe(i.due)}` : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
          {i.tags.map((t) => (
            <span class={`ib-tag ${t.tone ?? ''}`}>{t.t}</span>
          ))}
          {i.status === 'in Arbeit' && <span class="ib-tag warn">in Arbeit</span>}
        </div>
      </div>
      {i.who && (
        <span class="ib-who" title={`zuständig: ${i.who}`}>
          {i.who}
        </span>
      )}
      <div class="ib-act">
        {i.actions ?? (
          <a class="btn sm sec" href={i.href}>
            Öffnen
          </a>
        )}
      </div>
    </div>
  );
};

/** Startseite: die wichtigsten fünf Einträge aus dem Eingang (Audit 25.12. – eine Stelle für alles Offene). */
export const InboxTop: FC<{ items: InboxItem[] }> = ({ items }) => {
  const open = items.filter(countsInInbox);
  const more = items.filter((i) => i.kind === 'erinnerung').length;
  const top = [
    ...open,
    ...items.filter((i) => !countsInInbox(i) && i.tags.some((t) => t.tone === 'err')),
    ...items.filter((i) => !countsInInbox(i) && !i.tags.some((t) => t.tone === 'err')),
  ].slice(0, 5);
  return (
    <section class="card dash-card accent ib-top">
      <DashHead title="Eingang" count={open.length} href="/eingang" more="Alles ansehen" />
      {top.length === 0 ? (
        <div class="dash-empty">Nichts offen – alles erledigt.</div>
      ) : (
        <div class="ib-list">
          {top.map((i) => (
            <InboxRow i={i} />
          ))}
        </div>
      )}
      {(open.length > 5 || more > 0) && (
        <div class="dash-more">
          {[
            open.length > 5 ? `${open.length - 5} weitere offen` : null,
            more ? `${more} ${more === 1 ? 'Frist/Hinweis' : 'Fristen & Hinweise'}` : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </div>
      )}
    </section>
  );
};

/** Anzahl für die Zahl am Menüpunkt (60 s zwischengespeichert je Benutzer) */
const countCache = new Map<string, { at: number; n: number }>();
export async function inboxCount(deps: Ctx['deps'], c: Context<AppEnv>): Promise<number> {
  const id = `${c.get('user').id}:${c.get('branch') ?? ''}`;
  const hit = countCache.get(id);
  if (hit && Date.now() - hit.at < 60_000) return hit.n;
  const n = (await inboxItems(deps, c, false)).filter(countsInInbox).length;
  countCache.set(id, { at: Date.now(), n });
  return n;
}
export const forgetInboxCount = () => countCache.clear();

const DOT: Record<string, string> = {
  g: 'background:#E3F4EA;color:#1F9D55',
  y: 'background:#FDF2DC;color:#9A6400',
  b: 'background:#E6EEFB;color:#2F6FDB',
  n: 'background:#F7EDF1;color:#5a0e27',
  r: 'background:#FBE5E5;color:#D23B3B',
};

export function registerInboxRoutes(ctx: Ctx) {
  const { app, deps, page, back } = ctx;
  const { sql } = deps;
  /** Abgeschlossenes sehen/wieder öffnen: nur, wer die Seite dahinter öffnen darf; Objektleitung nur Eigenes */
  const mayAck = (c: Context<AppEnv>, a: { href: string; done_by: string }) =>
    canAccess(c.get('user').role, a.href.split(/[?#]/)[0]!) &&
    (c.get('user').role !== 'objektleitung' || a.done_by === c.get('actor'));

  app.post('/eingang/abschliessen', async (c) => {
    const b = await c.req.parseBody({ all: true });
    const ids = new Set([b.ids ?? []].flat().map(String));
    // nur, was die Person gerade selbst im Eingang sieht
    const items = (await inboxItems(deps, c)).filter((i) => i.ack && ids.has(i.ack));
    // Ausschreibungs-Fristen sind Aufgaben → dort erledigen
    const tasks = items.filter((i) => i.ack!.startsWith('k:'));
    for (const t of tasks) await setTaskDone(sql, t.ack!.slice(2), true, c.get('actor'));
    const n = await ackInbox(
      sql,
      items.filter((i) => !tasks.includes(i)).map((i) => ({ key: i.ack!, title: i.title, href: i.href })),
      c.get('actor'),
    );
    forgetInboxCount();
    const to = typeof b.zurueck === 'string' && /^\/eingang(\?|$)/.test(b.zurueck) ? b.zurueck : '/eingang';
    const all = n + tasks.length;
    return back(
      c,
      `${to}#g-erinnerung`,
      all
        ? { ok: `${all} ${all === 1 ? 'Eintrag' : 'Einträge'} abgeschlossen.` }
        : { fehler: 'Bitte zuerst Einträge ankreuzen.' },
    );
  });

  app.post('/eingang/wieder-oeffnen', async (c) => {
    const key = String((await c.req.parseBody()).key ?? '');
    const a = (await listAcks(sql)).find((x) => x.key === key);
    if (a && mayAck(c, a)) await reopenInbox(sql, key, c.get('actor'));
    forgetInboxCount();
    return back(c, '/eingang', { ok: 'Eintrag wieder geöffnet.' });
  });

  app.get('/eingang', async (c) => {
    const all = await inboxItems(deps, c);
    const open = all.filter(countsInInbox).length;
    countCache.set(`${c.get('user').id}:${c.get('branch') ?? ''}`, { at: Date.now(), n: open });
    const art = c.req.query('art') as InboxKind | undefined;
    const mine = c.req.query('zustaendig') === 'ich';
    const names = [c.get('user').name, c.get('user').login].filter(Boolean).map((s) => s.toLowerCase());
    const rows = all.filter(
      (i) =>
        (!art || i.kind === art) &&
        (!mine || (i.who ? names.includes(i.who.toLowerCase()) : i.kind !== 'aufgabe')),
    );
    const has = (k: InboxKind) => all.some((i) => i.kind === k);
    // Zahl je Art ohne das, was erst noch abläuft
    const count = (k: InboxKind) => all.filter((i) => i.kind === k && !i.soon).length;
    const acks = (await listAcks(sql)).filter((a) => mayAck(c, a));
    const chip = (label: string, href: string, on: boolean, n?: number) => (
      <a class={`chip${on ? ' on' : ''}`} href={href}>
        {label}
        {n !== undefined && <span class="n">{n}</span>}
      </a>
    );
    const q = (o: Record<string, string | undefined>) => {
      const p = new URLSearchParams();
      for (const [k, v] of Object.entries({ art, zustaendig: mine ? 'ich' : undefined, ...o }))
        if (v) p.set(k, v);
      return `/eingang${p.size ? `?${p}` : ''}`;
    };
    return page(
      c,
      'Eingang',
      'eingang',
      <>
        <PageHead title="Eingang">
          <a class="btn" href="/neu?typ=aufgabe" style="margin-left:auto">
            + Aufgabe anlegen
          </a>
        </PageHead>
        <div class="ib-bar">
          {chip('Alle offen', q({ art: undefined }), !art, open)}
          {(Object.keys(INBOX_KIND) as InboxKind[])
            .filter(has)
            .map((k) => chip(INBOX_KIND[k].label, q({ art: k }), art === k, count(k)))}
          <span style="flex:1" />
          {chip('Mir zugewiesen', q({ zustaendig: mine ? undefined : 'ich' }), mine)}
        </div>
        {rows.length === 0 ? (
          <div class="empty">Nichts offen – alles erledigt.</div>
        ) : (
          <div class="ib-groups">
            {(Object.keys(INBOX_KIND) as InboxKind[])
              .filter((g) => rows.some((i) => i.kind === g))
              .map((g) => {
                const grp = rows.filter((i) => i.kind === g);
                const kg = INBOX_KIND[g];
                const now = grp.filter((i) => !i.soon).length;
                const pick = g === 'erinnerung' && grp.some((i) => i.ack);
                return (
                  <details class="card ib-grp" id={`g-${g}`} open={!!art || grp.length <= 8}>
                    <summary>
                      <span class="ib-dot" style={DOT[kg.tone]}>
                        <Icon name={kg.icon} size={15} />
                      </span>
                      <b>{kg.label}</b>
                      {now > 0 && <span class="ib-n">{now}</span>}
                      {grp.length > now && (
                        <span class="small mut">
                          {now > 0 ? '+ ' : ''}
                          {grp.length - now} demnächst
                        </span>
                      )}
                    </summary>
                    {pick && (
                      <form id="ib-done" method="post" action="/eingang/abschliessen" class="bulkbar ib-bulk">
                        <input type="hidden" name="zurueck" value={q({})} />
                        <label class="chk">
                          <input
                            type="checkbox"
                            onclick="document.querySelectorAll('input[name=ids][form=ib-done]').forEach(function(x){x.checked=this.checked}.bind(this))"
                          />{' '}
                          alle markieren
                        </label>
                        <span class="small mut">Ankreuzen, dann als abgeschlossen melden</span>
                        <button class="btn sm">
                          <Icon name="check" size={14} /> Markierte als abgeschlossen melden
                        </button>
                      </form>
                    )}
                    <div class="ib-list">
                      {grp.map((i) => (
                        <InboxRow i={i} pick={pick} />
                      ))}
                    </div>
                  </details>
                );
              })}
          </div>
        )}
        {acks.length > 0 && (!art || art === 'erinnerung') && (
          <details class="card ib-grp" style="margin-top:10px">
            <summary>
              <b>Abgeschlossene Fristen & Hinweise</b>
              <span class="small mut">{acks.length}</span>
            </summary>
            <div class="ib-list">
              {acks.map((a) => (
                <div class="ib-row">
                  <div class="ib-main">
                    <a class="ib-title" href={a.href}>
                      {a.title}
                    </a>
                    <div class="ib-sub">
                      abgeschlossen am {dateDe(todayBerlin(a.done_at))} von {a.done_by}
                    </div>
                  </div>
                  <form method="post" action="/eingang/wieder-oeffnen" class="ib-act">
                    <input type="hidden" name="key" value={a.key} />
                    <button class="btn sm sec">wieder öffnen</button>
                  </form>
                </div>
              ))}
            </div>
          </details>
        )}
        <p class="small mut" style="margin-top:10px">
          Erledigte Einträge verschwinden von selbst.{' '}
          {canAccess(c.get('user').role, '/aufgaben') && (
            <a href="/aufgaben">Alle Aufgaben (auch erledigte)</a>
          )}
          {canAccess(c.get('user').role, '/einstellungen/erinnerungen') && (
            <>
              {' · '}
              <a href="/einstellungen/erinnerungen">Fristen täglich per E-Mail</a>
            </>
          )}
        </p>
      </>,
    );
  });
}
