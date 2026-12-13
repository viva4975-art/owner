import { Icon } from './icons.js';
import type { Child, FC } from 'hono/jsx';
import type { Contact, Task } from '../services/crm.js';
import type { CustomerBalance } from '../services/payments.js';
import type { SearchResult } from '../services/search.js';
import { Field } from './pages-masterdata.js';
import { PageHead, anz, dateDe, euro, initials } from './layout.js';
import { InvoiceTable } from './pages-invoices.js';
import { ABSENCE_LABEL, type AbsenceRow, type AbsentNow } from '../services/absences.js';
import { hourBerlin } from '../domain/invoice/calc.js';

/** „Abwesend“: heute, nächste 7 Tage und 8–14 Tage (Urlaub zwei Wochen vorher sichtbar), mit Art inkl. „krank“. */
export const AbsentCard: FC<{ absent: AbsentNow[]; today: string; href?: string | undefined }> = ({
  absent,
  today,
  href,
}) => {
  const plus = (d: number) => {
    const x = new Date(`${today}T12:00:00Z`);
    x.setUTCDate(x.getUTCDate() + d);
    return x.toISOString().slice(0, 10);
  };
  const d7 = plus(7);
  const now = absent.filter((a) => a.start_date <= today);
  const week = absent.filter((a) => a.start_date > today && a.start_date <= d7);
  const later = absent.filter((a) => a.start_date > d7);
  const Row = ({ a }: { a: AbsentNow }) => (
    <li>
      <span class="avatar">{initials(a.name)}</span>
      <div class="dl-main">
        {href ? <a href={`/personal/${a.employee_id}/abwesenheiten`}>{a.name}</a> : a.name}
        <div class="dl-sub">
          {ABSENCE_LABEL[a.kind]}
          {a.half_day ? ' (halber Tag)' : ''} ·{' '}
          {a.start_date > today
            ? `${dateDe(a.start_date)} – ${dateDe(a.end_date)}`
            : `bis ${dateDe(a.end_date)}`}
          {a.sites.length ? ` · ${a.sites.slice(0, 2).join(', ')}${a.sites.length > 2 ? ' …' : ''}` : ''}
        </div>
      </div>
      {a.start_date > today && <span class="dl-r">ab {dateDe(a.start_date).slice(0, 6)}</span>}
    </li>
  );
  const Group = ({ title, list, empty }: { title: string; list: AbsentNow[]; empty?: string }) =>
    list.length === 0 && !empty ? null : (
      <>
        <div class="dl-sub" style="margin:10px 0 6px;font-weight:600">
          {title}
          {list.length ? ` (${list.length})` : ''}
        </div>
        {list.length === 0 ? (
          <div class="dash-empty">{empty}</div>
        ) : (
          <ul class="dash-list">
            {list.slice(0, 5).map((a) => (
              <Row a={a} />
            ))}
          </ul>
        )}
        {list.length > 5 && <div class="dash-more">+ {list.length - 5} weitere</div>}
      </>
    );
  return (
    <section class="card dash-card accent">
      {href ? (
        <DashHead title="Abwesend" count={absent.length} href={href} more="Urlaubskalender" />
      ) : (
        <DashHead title="Abwesend" count={absent.length} />
      )}
      <Group title="Heute" list={now} empty="Heute ist niemand abwesend." />
      <Group title="Nächste 7 Tage" list={week} />
      <Group title="In 8–14 Tagen" list={later} />
    </section>
  );
};

// ---------------------------------------------------------------------------
// Kontakte
// ---------------------------------------------------------------------------

export const ContactsPanel: FC<{
  customerId: string;
  contacts: Contact[];
  edit: Contact | null;
  newId: string;
}> = ({ customerId, contacts, edit, newId }) => {
  const id = edit?.id ?? newId;
  const c: Partial<Contact> = edit ?? {};
  return (
    <>
      <div class="tbl">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Funktion</th>
              <th>E-Mail</th>
              <th>Telefon</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {contacts.length === 0 && (
              <tr>
                <td colspan={5} class="mut">
                  Noch keine Kontakte.
                </td>
              </tr>
            )}
            {contacts.map((k) => (
              <tr>
                <td>
                  <b>{[k.salutation, k.first_name, k.last_name].filter(Boolean).join(' ')}</b>
                  {k.invoice_recipient && <div class="small mut">erhält Rechnungen</div>}
                </td>
                <td>{k.position ?? ''}</td>
                <td>{k.email ? <a href={`mailto:${k.email}`}>{k.email}</a> : ''}</td>
                <td>
                  {k.phone && <div>{k.phone}</div>}
                  {k.mobile && <div class="small">mobil {k.mobile}</div>}
                </td>
                <td class="r">
                  <a class="btn sm sec" href={`/kunden/${customerId}/kontakte?bearbeiten=${k.id}`}>
                    Bearbeiten
                  </a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <form
        method="post"
        action={`/kunden/${customerId}/kontakte/${id}`}
        class="card"
        id="kontakt-neu"
        style="margin-top:14px"
        data-autosave={`/kunden/${customerId}/kontakte/${edit ? id : 'neu'}`}
        data-version={String(c.version ?? '')}
      >
        <h3>{edit ? 'Kontakt bearbeiten' : 'Kontakt hinzufügen'}</h3>
        <input type="hidden" name="version" value={String(c.version ?? '')} />
        <div class="grid">
          <div>
            <label for="salutation">Anrede</label>
            <select id="salutation" name="salutation">
              {['', 'Frau', 'Herr', 'Divers'].map((a) => (
                <option value={a} selected={(c.salutation ?? '') === a}>
                  {a || '–'}
                </option>
              ))}
            </select>
          </div>
          <Field name="first_name" label="Vorname" value={c.first_name} />
          <Field name="last_name" label="Nachname *" value={c.last_name} required />
          <Field name="position" label="Funktion / Abteilung" value={c.position} />
          <Field name="email" label="E-Mail" type="email" value={c.email} />
          <Field name="phone" label="Telefon" value={c.phone} />
          <Field name="mobile" label="Mobil" value={c.mobile} />
          <div class="chk" style="align-self:end">
            <input
              type="checkbox"
              id="invoice_recipient"
              name="invoice_recipient"
              checked={!!c.invoice_recipient}
            />
            <label for="invoice_recipient" style="margin:0">
              Rechnungsempfänger
            </label>
          </div>
        </div>
        <div style="margin-top:10px">
          <label for="cnotes">Notiz</label>
          <textarea id="cnotes" name="notes">
            {c.notes ?? ''}
          </textarea>
        </div>
        <div class="actions">
          <button class="btn">{edit ? 'Speichern' : 'Kontakt anlegen'}</button>
          {edit && (
            <a class="btn sec" href={`/kunden/${customerId}/kontakte`}>
              Abbrechen
            </a>
          )}
        </div>
      </form>
      {edit && (
        <form
          method="post"
          action={`/kunden/${customerId}/kontakte/${edit.id}/loeschen`}
          onsubmit="return confirm('Kontakt löschen?')"
        >
          <button class="btn danger sm">Kontakt löschen</button>
        </form>
      )}
    </>
  );
};

// ---------------------------------------------------------------------------
// Notizen
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Aufgaben
// ---------------------------------------------------------------------------

export const TaskBox: FC<{ tasks: Task[]; title?: string; doneLink?: string }> = ({
  tasks,
  title,
  doneLink,
}) => (
  <div>
    <h2 style="margin-top:0">
      {title ?? 'Aufgaben'} <span class="cnt">({tasks.length})</span>
    </h2>
    {tasks.length === 0 ? (
      <div class="empty">
        Derzeit keine Aufgaben. {doneLink && <a href={doneLink}>Liste der erledigten Aufgaben →</a>}
      </div>
    ) : (
      <div class="tbl">
        <table class="task-tbl">
          <thead>
            <tr>
              <th style="width:40px" aria-label="Erledigt" />
              <th>Aufgabe</th>
              <th class="r">Fällig · zuständig</th>
              <th style="width:40px" aria-label="Bearbeiten" />
            </tr>
          </thead>
          <tbody>
            {tasks.map((t) => (
              <tr>
                <td style="width:40px">
                  <form method="post" action={`/aufgaben/${t.id}/erledigt`}>
                    <input type="hidden" name="done" value={t.status === 'open' ? '1' : '0'} />
                    <button class="btn sm sec" title={t.status === 'open' ? 'Erledigt' : 'Wieder öffnen'}>
                      {t.status === 'open' ? '✓' : '↺'}
                    </button>
                  </form>
                </td>
                <td style={t.status === 'done' ? 'text-decoration:line-through;color:var(--mut)' : ''}>
                  <b>{t.title}</b>
                  {t.description && <div class="small">{t.description}</div>}
                  {t.entity_label && (
                    <div class="small mut">
                      {t.entity_type === 'tender' ? (
                        <a href={`/ausschreibungen/${t.entity_id}`}>{t.entity_label}</a>
                      ) : t.entity_type === 'device' ? (
                        <a href={`/geraete/${t.entity_id}`}>{t.entity_label}</a>
                      ) : t.entity_type === 'subcontract' ? (
                        <a href={`/nachunternehmer/auftraege/${t.entity_id}`}>{t.entity_label}</a>
                      ) : t.entity_type === 'photo_group' ? (
                        <>
                          <a href={`/fotos/${t.entity_id}`}>Fotos ansehen</a> ·{' '}
                          <a href={`/fotos/${t.entity_id}/pdf`} target="_blank">
                            {t.entity_label}
                          </a>
                        </>
                      ) : (
                        t.entity_label
                      )}
                    </div>
                  )}
                  {t.entity_type === 'photo_group' && t.status === 'done' && (
                    <form method="post" action={`/fotos/${t.entity_id}/loeschen`} style="margin-top:4px">
                      <button
                        class="btn sm sec"
                        data-confirm="Fotos und Aufgabe löschen? Die Fotos bleiben nur im Archiv (Nachweis)."
                      >
                        Fotos löschen
                      </button>
                    </form>
                  )}
                </td>
                <td class="r small">
                  {t.due_date ? (
                    <span
                      style={
                        t.status === 'open' && t.due_date < new Date().toISOString().slice(0, 10)
                          ? 'color:var(--err);font-weight:700'
                          : ''
                      }
                    >
                      {dateDe(t.due_date)}
                    </span>
                  ) : (
                    ''
                  )}
                  {t.assignee && <div class="mut">{t.assignee}</div>}
                </td>
                <td style="width:40px" class="r">
                  <a class="btn sm ghost" href={`/aufgaben/${t.id}/bearbeiten`} title="Aufgabe bearbeiten">
                    ✎
                  </a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
  </div>
);

export const TaskForm: FC<{
  newId: string;
  entity?: { type: string; id: string; label: string } | null;
  back: string;
  users?: { name: string; group: 'Büro' | 'Objektleitung' }[];
  /** Vorbelegung, z. B. aus einer Notiz („+ Aufgabe hinzufügen“) */
  title?: string | undefined;
}> = ({ newId, entity, back, users, title }) => (
  <form method="post" action="/aufgaben" class="card" data-autosave={`/aufgaben#${entity?.id ?? 'neu'}`}>
    <h3>Neue Aufgabe{entity ? ` für ${entity.label}` : ''}</h3>
    <input type="hidden" name="id" value={newId} />
    <input type="hidden" name="back" value={back} />
    {entity && (
      <>
        <input type="hidden" name="entity_type" value={entity.type} />
        <input type="hidden" name="entity_id" value={entity.id} />
      </>
    )}
    <div class="grid">
      <Field name="title" label="Was ist zu tun? *" required value={title} />
      <Field name="due_date" label="Fällig am" type="date" />
      {users ? (
        <div>
          <label for="assignee">Zuständig</label>
          <select id="assignee" name="assignee">
            <option value="">– niemand Bestimmtes –</option>
            {(['Büro', 'Objektleitung'] as const).map((g) => (
              <optgroup label={g}>
                {users
                  .filter((u) => u.group === g)
                  .map((u) => (
                    <option value={u.name}>{u.name}</option>
                  ))}
              </optgroup>
            ))}
          </select>
        </div>
      ) : (
        <Field name="assignee" label="Zuständig" />
      )}
      <div>
        <label for="description">Beschreibung</label>
        <textarea id="description" name="description" />
      </div>
    </div>
    <div class="actions">
      <button class="btn">Aufgabe anlegen</button>
    </div>
  </form>
);

/** Aufgabe bearbeiten: Titel, Beschreibung, Fälligkeit, Zuständig. */
export const TaskEditForm: FC<{
  task: Task;
  back: string;
  users: { name: string; group: 'Büro' | 'Objektleitung' }[];
}> = ({ task: t, back, users }) => {
  const known = !t.assignee || users.some((u) => u.name.toLowerCase() === t.assignee!.toLowerCase());
  return (
    <form
      method="post"
      action={`/aufgaben/${t.id}/bearbeiten`}
      class="card"
      data-autosave={`/aufgaben/${t.id}`}
    >
      <h3>Aufgabe bearbeiten</h3>
      {t.entity_label && <p class="small mut">Zu: {t.entity_label}</p>}
      <input type="hidden" name="version" value={String(t.version)} />
      <input type="hidden" name="back" value={back} />
      <div class="grid">
        <Field name="title" label="Was ist zu tun? *" required value={t.title} />
        <Field name="due_date" label="Fällig am" type="date" value={t.due_date ?? ''} />
        <div>
          <label for="assignee">Zuständig</label>
          <select id="assignee" name="assignee">
            <option value="">– niemand Bestimmtes –</option>
            {!known && (
              <option value={t.assignee!} selected>
                {t.assignee}
              </option>
            )}
            {(['Büro', 'Objektleitung'] as const).map((g) => (
              <optgroup label={g}>
                {users
                  .filter((u) => u.group === g)
                  .map((u) => (
                    <option
                      value={u.name}
                      selected={u.name.toLowerCase() === (t.assignee ?? '').toLowerCase()}
                    >
                      {u.name}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        </div>
        <div>
          <label for="description">Beschreibung</label>
          <textarea id="description" name="description">
            {t.description ?? ''}
          </textarea>
        </div>
      </div>
      <div class="actions">
        <button class="btn">Speichern</button>
        <a class="btn sec" href={back}>
          Abbrechen
        </a>
      </div>
    </form>
  );
};

// ---------------------------------------------------------------------------
// Startseite (Aufbau wie Fortytools-Übersicht)
// ---------------------------------------------------------------------------

export interface DashboardTodo {
  deadlines: {
    id: string;
    title: string;
    kind: string;
    authority: string;
    at: Date;
    days_left: number;
    required: boolean;
  }[];
  reorder: { id: string; name: string }[];
  followups: {
    due: { id: string; company: string; followup_on: string }[];
    week: { id: string; company: string; followup_on: string }[];
  };
  suppliers: { id: string; name: string }[];
  devices: { id: string; name: string; next_inspection: string | null }[];
  proposals: number;
  unsentDunnings: number;
}

/** Karten der Startseite (Reihenfolge/Spalte/Ausblenden je Benutzer, „Übersicht anpassen“). */
export type DashCardKey =
  | 'aufgaben'
  | 'offeneposten'
  | 'unversendet'
  | 'abwesend'
  | 'hinweise'
  | 'aufenthalt'
  | 'bank'
  | 'geburtstage';
export const DASH_CARDS: Record<DashCardKey, string> = {
  aufgaben: 'Aufgaben (inkl. Ausschreibungs-Termine)',
  offeneposten: 'Offene Posten',
  unversendet: 'Noch nicht versendet',
  abwesend: 'Abwesend (heute, 7 und 14 Tage)',
  hinweise: 'Hinweise (Fristen, Unterschriften, Prüfungen)',
  aufenthalt: 'Ablaufende Aufenthaltstitel & Arbeitserlaubnisse',
  bank: 'Bankkonten (Kontostand, neue Umsätze)',
  geburtstage: 'Geburtstage & Jubiläen',
};
export interface DashItem {
  key: DashCardKey;
  col: 1 | 2;
  hidden: boolean;
}
export const DEFAULT_DASH: DashItem[] = [
  // Offene Posten breit links wie Fortytools (Spalten Tage/Offen/Überfällig/Summe brauchen Platz)
  { key: 'offeneposten', col: 1, hidden: false },
  { key: 'aufgaben', col: 1, hidden: false },
  // Hinweise (Fristen, Aufenthaltstitel …) oben rechts – vorher weit unten übersehen (Bedientest 10.10.)
  { key: 'hinweise', col: 2, hidden: false },
  { key: 'aufenthalt', col: 2, hidden: false },
  { key: 'unversendet', col: 2, hidden: false },
  { key: 'abwesend', col: 2, hidden: false },
  { key: 'bank', col: 2, hidden: false },
  { key: 'geburtstage', col: 2, hidden: false },
];
/** Gespeichertes Layout prüfen und um neue Karten ergänzen. */
export function normalizeDash(raw: unknown): DashItem[] {
  const list = Array.isArray(raw) ? raw : [];
  const out: DashItem[] = [];
  for (const x of list as Partial<DashItem>[])
    if (x && x.key && x.key in DASH_CARDS && !out.some((o) => o.key === x.key))
      out.push({ key: x.key, col: x.col === 2 ? 2 : 1, hidden: !!x.hidden });
  for (const d of DEFAULT_DASH) if (!out.some((o) => o.key === d.key)) out.push(d);
  return out;
}

export interface DashboardKpi {
  monthNet: bigint;
  prevNet: bigint;
  monthLabel: string;
  today: string;
}

const WEEKDAY_DE = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const MONTH_DE = [
  'Januar',
  'Februar',
  'März',
  'April',
  'Mai',
  'Juni',
  'Juli',
  'August',
  'September',
  'Oktober',
  'November',
  'Dezember',
];
const longDate = (iso: string) => {
  const d = new Date(`${iso}T12:00:00Z`);
  return `${WEEKDAY_DE[d.getUTCDay()]}, ${d.getUTCDate()}. ${MONTH_DE[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};
const greeting = () => {
  const h = hourBerlin();
  return h < 11 ? 'Guten Morgen' : h < 18 ? 'Guten Tag' : 'Guten Abend';
};

const TASK_HREF: Record<string, string> = {
  customer: '/kunden/',
  site: '/objekte/',
  employee: '/personal/',
  tender: '/ausschreibungen/',
  supplier: '/lieferanten/',
  photo_group: '/fotos/',
  device: '/geraete/',
  subcontract: '/nachunternehmer/auftraege/',
};
export const taskHref = (t: Task) =>
  t.entity_type && t.entity_id && TASK_HREF[t.entity_type]
    ? `${TASK_HREF[t.entity_type]}${t.entity_id}`
    : `/aufgaben/${t.id}/bearbeiten`;

/** Kennzahl im Bordeaux-Kopf der Übersicht */
export interface HeroTile {
  label: string;
  value: string;
  sub?: Child;
  /** Farbe der Unterzeile: gut (grün), schlecht (rot), Hinweis (gelb) */
  tone?: 'ok' | 'bad' | 'warn' | undefined;
  /** Fortschrittsbalken 0…1 */
  bar?: number | undefined;
  /** kleine Verlaufslinie (z. B. Umsatz der letzten Monate) */
  spark?: number[] | undefined;
  href?: string | undefined;
}

const Spark: FC<{ v: number[] }> = ({ v }) => {
  if (v.length < 2) return null;
  const w = 96;
  const h = 30;
  const mn = Math.min(...v);
  const mx = Math.max(...v);
  const pts = v
    .map(
      (x, i) =>
        `${((i / (v.length - 1)) * w).toFixed(1)},${(h - 2 - ((x - mn) / (mx - mn || 1)) * (h - 4)).toFixed(1)}`,
    )
    .join(' ');
  return (
    <svg class="hx-spark" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      <polygon points={`0,${h} ${pts} ${w},${h}`} fill="rgba(255,255,255,.12)" />
      <polyline
        points={pts}
        fill="none"
        stroke="rgba(255,255,255,.85)"
        stroke-width="1.8"
        stroke-linejoin="round"
      />
    </svg>
  );
};

/** Bordeaux-Kopf der Übersicht: Datum, Begrüßung, Schnellknöpfe, bis zu 4 Kennzahlen (Ahmed 12.11.: Vorschlag C). */
export const DashHero: FC<{
  name: string;
  today: string;
  quick: [string, string][];
  tiles: HeroTile[];
  customize?: boolean;
}> = ({ name, today, quick, tiles, customize }) => (
  <div class="dhero">
    <div class="hx-top">
      <div>
        <div class="hx-date">{longDate(today)}</div>
        <h1>
          {greeting()}, {name}
        </h1>
      </div>
      <div class="hx-quick">
        {quick.map(([href, label], i) => (
          <a class={`hx-btn${i === 0 ? ' p' : ''}`} href={href}>
            {label}
          </a>
        ))}
        {customize && (
          <a
            class="hx-btn ic"
            href="/startseite/anpassen"
            title="Übersicht anpassen: Karten ein-/ausblenden und anordnen"
          >
            <Icon name="settings" size={15} />
          </a>
        )}
      </div>
    </div>
    {tiles.length > 0 && (
      <div class="hx-tiles">
        {tiles.map((t) => {
          const inner = (
            <>
              <div class="hx-l">{t.label}</div>
              <div class="hx-row">
                <div class="hx-v num">{t.value}</div>
                {t.spark && <Spark v={t.spark} />}
              </div>
              {t.bar !== undefined && (
                <div class="hx-bar">
                  <i style={`width:${Math.round(Math.max(0, Math.min(1, t.bar)) * 100)}%`} />
                </div>
              )}
              {t.sub && <div class={`hx-s ${t.tone ?? ''}`}>{t.sub}</div>}
            </>
          );
          return t.href ? (
            <a class="hx-k" href={t.href}>
              {inner}
            </a>
          ) : (
            <div class="hx-k">{inner}</div>
          );
        })}
      </div>
    )}
  </div>
);

/** Ablaufende Aufenthaltstitel/Arbeitserlaubnisse (Büro: alle, Objektleitung: ihre Leute) */
export const PermitCard: FC<{
  rows: { id: string; name: string; kind: string; until: string | null; sites?: string[] }[];
  today: string;
  link?: boolean;
  days?: number;
}> = ({ rows, today, link = true, days = 60 }) => {
  const left = (d: string) => Math.round((Date.parse(d) - Date.parse(today)) / 86_400_000);
  return (
    <section class="card dash-card">
      <DashHead title="Ablaufende Aufenthaltstitel" count={rows.length || undefined} />
      {rows.length === 0 ? (
        <div class="dash-empty">In den nächsten {days} Tagen läuft nichts ab.</div>
      ) : (
        <ul class="dash-list">
          {rows.slice(0, 6).map((p) => {
            const n = p.until ? left(p.until) : null;
            return (
              <li>
                <span class={`dot ${n === null || n < 0 || n <= 14 ? 'err' : 'warn'}`} />
                <div class="dl-main">
                  {link ? <a href={`/personal/${p.id}`}>{p.name}</a> : p.name}
                  <div class="dl-sub">
                    {p.kind}
                    {p.sites && p.sites.length ? ` · ${p.sites.slice(0, 2).join(', ')}` : ''}
                  </div>
                </div>
                <span class="dl-r">
                  {n === null
                    ? 'Angabe fehlt'
                    : n < 0
                      ? `abgelaufen ${dateDe(p.until!)}`
                      : n === 0
                        ? 'heute'
                        : `in ${n} ${n === 1 ? 'Tag' : 'Tagen'}`}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {rows.length > 6 && <div class="dash-more">+ {rows.length - 6} weitere</div>}
    </section>
  );
};

/** Kopf einer Startseiten-Karte: Titel, Anzahl, Link „alle“ */
export const DashHead: FC<{ title: string; count?: number | undefined; href?: string; more?: string }> = ({
  title,
  count,
  href,
  more,
}) => (
  <div class="dh">
    <h2>
      {title}
      {count !== undefined && <span class="dh-n">{count}</span>}
    </h2>
    {href && <a href={href}>{more ?? 'Alle anzeigen'} →</a>}
  </div>
);

export const Dashboard: FC<{
  user: string;
  tasks: Task[];
  drafts: Parameters<typeof InvoiceTable>[0]['rows'];
  balances: CustomerBalance[];
  unsent: { invoices: number; corrections: number };
  hr: {
    birthdays: { id: string; name: string; birth_date: string; age: number }[];
    jubilees: { id: string; name: string; entry_date: string; years: number }[];
    permits: { id: string; name: string; residence_permit_until: string; kind?: string }[];
  };
  month: string;
  todo: DashboardTodo;
  kpi: DashboardKpi;
  absent?: AbsentNow[];
  signOverdue?: { id: string; title: string; open: number }[];
  /** Anzahl Mitarbeitende mit fehlenden Pflichtunterlagen (null = Rolle sieht es nicht) */
  missingDocs?: number;
  /** aktive Mitarbeitende ohne laufenden Einsatz (+ Ziel des Hinweises) */
  noShift?: { n: number; href: string };
  reminders?: { n: number; red: number };
  /** Bankkonten mit Kontostand (Bankabruf) und Anzahl neuer Umsätze */
  bank?: { iban: string; name: string; balance_cents: bigint | null; open: number }[] | null;
  /** Anfragen aus der App der Objektleitung: NU-Aufträge zur Freigabe, neue Personalbögen */
  appRequests?: { nu: number; bogen: number; zeit?: number; auffaellig?: number; fahrzeugschein?: number };
  absentHref?: string | undefined;
  /** offene Urlaubs-/Abwesenheitsanträge (oben auf der Übersicht) */
  leaveRequests?: AbsenceRow[];
  layout?: DashItem[] | undefined;
  /** Kennzahlen im Bordeaux-Kopf (je Rolle) */
  hero?: HeroTile[];
  /** Schnellknöpfe [Ziel, Beschriftung]; erster = Hauptknopf */
  quick?: [string, string][] | undefined;
  /** Karten, die diese Rolle sieht (sonst alle) */
  allowed?: DashCardKey[] | undefined;
  /** neue Oberfläche: Cockpit-Zeile unter dem Kopf */
  cockpit?: Child;
}> = ({
  cockpit,
  layout,
  hero = [],
  quick = [
    ['/neu?typ=rechnung', '+ Rechnung'],
    ['/neu?typ=angebot', '+ Angebot'],
    ['/neu?typ=kunde', '+ Kunde'],
    ['/neu?typ=aufgabe', '+ Aufgabe'],
  ],
  allowed,
  user,
  tasks,
  balances,
  unsent,
  hr,
  todo,
  kpi,
  absent = [],
  signOverdue = [],
  missingDocs = 0,
  noShift = { n: 0, href: '' },
  reminders = { n: 0, red: 0 },
  bank = null,
  appRequests = { nu: 0, bogen: 0 },
  absentHref,
  leaveRequests = [],
}) => {
  const total = balances.reduce((s, b) => s + b.open_cents, 0n);
  const overdue = balances.filter((b) => b.max_overdue_days > 0);
  const overdueTasks = tasks.filter((t) => t.due_date && t.due_date < kpi.today).length;
  const hints: { tone: string; text: Child; href: string }[] = [
    ...(reminders.n
      ? [
          {
            tone: reminders.red ? 'err' : 'warn',
            text: (
              <>
                <b>{reminders.n}</b> Erinnerungen{reminders.red ? `, davon ${reminders.red} dringend` : ''} –
                alle Fristen ansehen
              </>
            ),
            href: '/erinnerungen',
          },
        ]
      : []),
    ...(appRequests.auffaellig
      ? [
          {
            tone: 'warn',
            text: (
              <>
                <b>{appRequests.auffaellig}</b>{' '}
                {appRequests.auffaellig === 1 ? 'auffällige Zeit' : 'auffällige Zeiten'} (Plan/Ist stark
                abweichend oder nicht am Objekt gestempelt)
              </>
            ),
            href: '/zeiterfassung/auffaellig',
          },
        ]
      : []),
    ...(appRequests.zeit
      ? [
          {
            tone: 'warn',
            text: (
              <>
                <b>{appRequests.zeit}</b> {appRequests.zeit === 1 ? 'Nachtrag' : 'Nachträge'} zur Freigabe
                (Zeiterfassung)
              </>
            ),
            href: `/zeiterfassung?datum=${kpi.today}#nachtraege`,
          },
        ]
      : []),
    ...(appRequests.nu
      ? [
          {
            tone: 'warn',
            text: (
              <>
                <b>{appRequests.nu}</b>{' '}
                {appRequests.nu === 1 ? 'Nachunternehmer-Auftrag' : 'Nachunternehmer-Aufträge'} der
                Objektleitung zur Freigabe
              </>
            ),
            href: '/eingang',
          },
        ]
      : []),
    ...(appRequests.bogen
      ? [
          {
            tone: 'warn',
            text: (
              <>
                <b>{appRequests.bogen}</b>{' '}
                {appRequests.bogen === 1 ? 'neuer Personalbogen' : 'neue Personalbögen'} aus der App
              </>
            ),
            href: '/personal/personalboegen',
          },
        ]
      : []),
    ...(appRequests.fahrzeugschein
      ? [
          {
            tone: 'warn',
            text: (
              <>
                Fahrzeugschein fehlt bei <b>{appRequests.fahrzeugschein}</b>{' '}
                {appRequests.fahrzeugschein === 1 ? 'Fahrzeug' : 'Fahrzeugen'}
              </>
            ),
            href: '/fahrzeuge',
          },
        ]
      : []),
    ...(missingDocs
      ? [
          {
            tone: 'err',
            text: (
              <>
                Fehlende Pflichtunterlagen bei <b>{missingDocs}</b> Mitarbeitenden
              </>
            ),
            href: '/personal/unterlagen',
          },
        ]
      : []),
    ...(noShift.n
      ? [
          {
            tone: 'warn',
            text: (
              <>
                <b>{noShift.n}</b> aktive Mitarbeitende ohne laufenden Einsatz
              </>
            ),
            href: noShift.href,
          },
        ]
      : []),
    ...signOverdue.map((d) => ({
      tone: 'err',
      text: (
        <>
          Unterschrift überfällig: <b>{d.title}</b> – {d.open} offen
        </>
      ),
      href: `/personal/dokumente/${d.id}`,
    })),
    ...todo.suppliers.map((x) => ({
      tone: 'warn',
      text: (
        <>
          Nachweise fehlen / laufen ab: <b>{x.name}</b>
        </>
      ),
      href: `/lieferanten/${x.id}`,
    })),
    ...todo.devices.map((d) => ({
      tone: 'info',
      text: (
        <>
          Geräteprüfung <b>{d.name}</b> am {dateDe(d.next_inspection)}
        </>
      ),
      href: `/geraete/${d.id}/bearbeiten`,
    })),
    ...todo.reorder.map((a) => ({
      tone: 'info',
      text: (
        <>
          Nachbestellen: <b>{a.name}</b>
        </>
      ),
      href: `/artikel/${a.id}`,
    })),
  ];
  const people = [
    ...hr.birthdays.map((b) => ({
      id: b.id,
      name: b.name,
      sub: `Geburtstag am ${dateDe(b.birth_date).slice(0, 6)} · ${b.age} Jahre`,
    })),
    ...hr.jubilees.map((j) => ({ id: j.id, name: j.name, sub: `${j.years} Jahre im Unternehmen` })),
  ];
  return (
    <div class="dash">
      <DashHero name={user} today={kpi.today} quick={quick} tiles={hero} customize />
      {cockpit}

      <LeaveRequestsBox rows={leaveRequests} />

      {(() => {
        const cards: Record<DashCardKey, Child> = {
          aufgaben: (
            <section class="card dash-card">
              <DashHead
                title="Aufgaben – nächste 7 Tage"
                count={tasks.length}
                href="/aufgaben"
                more="Alle Aufgaben"
              />
              {overdueTasks > 0 && (
                <div class="dash-alert">
                  {overdueTasks} Aufgabe{overdueTasks === 1 ? '' : 'n'} überfällig
                </div>
              )}
              {tasks.length === 0 ? (
                <div class="dash-empty">Keine offenen Aufgaben – alles erledigt.</div>
              ) : (
                <ul class="dash-list">
                  {tasks.slice(0, 5).map((t) => (
                    <li>
                      <form method="post" action={`/aufgaben/${t.id}/erledigt`} class="dl-check">
                        <input type="hidden" name="done" value="1" />
                        <input type="hidden" name="back" value="/" />
                        <button
                          class={`chk-btn ${t.due_date && t.due_date < kpi.today ? 'err' : t.due_date === kpi.today ? 'warn' : ''}`}
                          title="Als erledigt markieren"
                        >
                          ✓
                        </button>
                      </form>
                      <div class="dl-main">
                        <a href={taskHref(t)}>{t.title}</a>
                        <div class="dl-sub">
                          {[t.entity_label, t.assignee].filter(Boolean).join(' · ') || 'ohne Zuordnung'}
                        </div>
                      </div>
                      <span class="dl-r">
                        {t.due_date ? (t.due_date === kpi.today ? 'heute' : dateDe(t.due_date)) : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {todo.deadlines.length > 0 && (
                <>
                  <div class="dl-sub" style="margin:10px 0 4px">
                    Ausschreibungen – Termine (14 Tage)
                  </div>
                  <ul class="dash-list">
                    {todo.deadlines.slice(0, 5).map((o) => (
                      <li>
                        <span class={`dot ${o.days_left <= 2 ? 'err' : o.days_left <= 7 ? 'warn' : ''}`} />
                        <div class="dl-main">
                          <a href={`/ausschreibungen/${o.id}`}>
                            {o.kind}
                            {o.kind === 'Ortsbesichtigung' && o.required ? ' (Pflicht)' : ''}: {o.title}
                          </a>
                          <div class="dl-sub">
                            {o.authority} ·{' '}
                            {o.at.toLocaleString('de-DE', {
                              timeZone: 'Europe/Berlin',
                              weekday: 'short',
                              day: '2-digit',
                              month: '2-digit',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}{' '}
                            Uhr
                          </div>
                        </div>
                        <span class="dl-r">
                          {o.days_left === 0
                            ? 'heute'
                            : o.days_left === 1
                              ? 'morgen'
                              : `in ${o.days_left} T.`}
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {tasks.length > 5 && (
                <a class="dash-more" href="/aufgaben">
                  + {tasks.length - 5} weitere
                </a>
              )}
            </section>
          ),
          offeneposten: (
            <section class="card dash-card">
              <DashHead title="Offene Posten" href="/offene-posten" more="Details" />
              {balances.length === 0 ? (
                <div class="dash-empty">Keine offenen Posten.</div>
              ) : (
                <table class="op-table">
                  <thead>
                    <tr>
                      <th>Kunde</th>
                      <th class="r">Fällig</th>
                      <th class="r">Offen</th>
                      <th class="r">Überfällig</th>
                      <th class="r">Summe</th>
                    </tr>
                    <tr class="op-tot">
                      <th>Gesamt</th>
                      <th></th>
                      <th class="r">
                        <span class="pill-ok">{euro(balances.reduce((s, b) => s + b.due_cents, 0n))}</span>
                      </th>
                      <th class="r">
                        <span class="pill-bad">
                          {euro(balances.reduce((s, b) => s + b.overdue_cents, 0n))}
                        </span>
                      </th>
                      <th class="r">
                        <span class="pill-sum">{euro(total)}</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...balances]
                      .sort((a, b) => a.customer_name.localeCompare(b.customer_name, 'de'))
                      .map((b) => (
                        <tr>
                          <td title={b.customer_name}>
                            <span class="mut">{b.customer_no}</span>{' '}
                            <a href={`/kunden/${b.customer_id}/offene-posten`}>
                              {b.customer_name.split('\n')[0]}
                            </a>
                          </td>
                          <td
                            class={`r ${b.days < 0 ? 'bad' : 'ok'}`}
                            data-l="Fällig"
                            style="white-space:nowrap"
                          >
                            {b.days < 0
                              ? `${-b.days} T. überfällig`
                              : b.days === 0
                                ? 'heute'
                                : `in ${b.days} T.`}
                          </td>
                          <td class="r num" data-l="Offen">
                            {b.due_cents ? euro(b.due_cents) : '–'}
                          </td>
                          <td class="r num" data-l="Überfällig">
                            {b.overdue_cents ? euro(b.overdue_cents) : '–'}
                          </td>
                          <td class="r num" data-l="Summe">
                            <b>{euro(b.open_cents)}</b>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              )}
              {overdue.length > 0 && (
                <div class="dash-more">
                  {overdue.length} Kunde{overdue.length === 1 ? '' : 'n'} im Verzug
                </div>
              )}
              {todo.proposals > 0 && (
                <a class="dash-more" href="/mahnungen">
                  {anz(todo.proposals, 'Mahnvorschlag', 'Mahnvorschläge')} ansehen →
                </a>
              )}
            </section>
          ),
          unversendet: (
            <section class="card dash-card">
              <DashHead title="Noch nicht versendet" />
              <ul class="dash-list">
                <li>
                  <span class={`dot ${unsent.invoices ? 'warn' : 'ok'}`} />
                  <div class="dl-main">
                    <a href="/rechnungen/versand">Rechnungen</a>
                  </div>
                  <span class="dl-r num">{unsent.invoices}</span>
                </li>
                <li>
                  <span class={`dot ${unsent.corrections ? 'warn' : 'ok'}`} />
                  <div class="dl-main">
                    <a href="/rechnungen/versand?reiter=korrekturen">Stornos &amp; Rechnungskorrekturen</a>
                  </div>
                  <span class="dl-r num">{unsent.corrections}</span>
                </li>
                <li>
                  <span class={`dot ${todo.unsentDunnings ? 'warn' : 'ok'}`} />
                  <div class="dl-main">
                    <a href="/rechnungen/versand?reiter=mahnungen">Mahnungen</a>
                  </div>
                  <span class="dl-r num">{todo.unsentDunnings}</span>
                </li>
              </ul>
            </section>
          ),
          abwesend: <AbsentCard absent={absent} today={kpi.today} href={absentHref} />,
          hinweise: (
            <>
              {hints.length > 0 && (
                <section class="card dash-card">
                  <DashHead title="Hinweise" count={hints.length} />
                  <ul class="dash-list">
                    {hints.slice(0, 5).map((h) => (
                      <li>
                        <span class={`dot ${h.tone}`} />
                        <div class="dl-main">
                          <a href={h.href}>{h.text}</a>
                        </div>
                      </li>
                    ))}
                  </ul>
                  {hints.length > 5 && <div class="dash-more">+ {hints.length - 5} weitere Hinweise</div>}
                </section>
              )}
            </>
          ),
          aufenthalt: (
            <PermitCard
              rows={hr.permits.map((p) => ({
                id: p.id,
                name: p.name,
                kind: p.kind ?? 'Aufenthaltstitel',
                until: p.residence_permit_until,
              }))}
              today={kpi.today}
            />
          ),
          bank:
            bank && bank.length ? (
              <section class="card dash-card">
                <DashHead title="Bankkonten" href="/transfer/kontoumsaetze" more="Umsätze zuordnen" />
                <ul class="dash-list">
                  {bank.map((b) => (
                    <li>
                      <div class="dl-main">
                        <a href={`/transfer/kontoauszug?konto=${b.iban}`}>
                          {b.name} ··{b.iban.slice(-6)}
                        </a>
                        {b.open > 0 && (
                          <a
                            class="badge warn"
                            href={`/transfer/kontoumsaetze?konto=${b.iban}`}
                            style="margin-left:6px"
                          >
                            {b.open} neu
                          </a>
                        )}
                      </div>
                      <b style={`color:${(b.balance_cents ?? 0n) < 0n ? '#c0392b' : '#2e7d32'}`}>
                        {b.balance_cents != null ? euro(b.balance_cents) : '–'}
                      </b>
                    </li>
                  ))}
                  {bank.some((b) => b.balance_cents != null) && (
                    <li>
                      <div class="dl-main">
                        <b>Summe</b>
                      </div>
                      <b>{euro(bank.reduce((a, b) => a + (b.balance_cents ?? 0n), 0n))}</b>
                    </li>
                  )}
                </ul>
              </section>
            ) : null,
          geburtstage: (
            <section class="card dash-card">
              <DashHead title="Geburtstage & Jubiläen" count={people.length || undefined} />
              {people.length === 0 ? (
                <div class="dash-empty">In den nächsten 14 Tagen keine.</div>
              ) : (
                <ul class="dash-list">
                  {people.slice(0, 5).map((p) => (
                    <li>
                      <span class="avatar">{initials(p.name)}</span>
                      <div class="dl-main">
                        <a href={`/personal/${p.id}`}>{p.name}</a>
                        <div class="dl-sub">{p.sub}</div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {people.length > 5 && <div class="dash-more">+ {people.length - 5} weitere</div>}
            </section>
          ),
        };
        const lay = layout ?? DEFAULT_DASH;
        const col = (n: 1 | 2) =>
          lay
            .filter((x) => x.col === n && !x.hidden && (!allowed || allowed.includes(x.key)))
            .map((x) => cards[x.key]);
        return (
          <div class="dash-grid">
            <div class="dash-col">{col(1)}</div>
            <div class="dash-col">{col(2)}</div>
          </div>
        );
      })()}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Suche
// ---------------------------------------------------------------------------

/** Fundstellen im Text fett (alle Suchwörter, ohne Groß-/Kleinschreibung). */
export const Mark: FC<{ text: string; q: string }> = ({ text, q }) => {
  const words = q
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!words.length) return <>{text}</>;
  const parts = text.split(new RegExp(`(${words.join('|')})`, 'gi'));
  return <>{parts.map((p, i) => (i % 2 === 1 ? <mark>{p}</mark> : p))}</>;
};

/**
 * Offene Anträge auf Urlaub/Abwesenheit (Ahmed 27.10.: „Urlaubsanträge muss ich in der Übersicht sehen“): oben auf der
 * Startseite (Büro und Objektleitung), mit Genehmigen/Ablehnen direkt hier.
 */
export const LeaveRequestsBox: FC<{ rows: AbsenceRow[]; href?: string }> = ({ rows, href = '/urlaub' }) =>
  rows.length === 0 ? null : (
    <section class="card dash-card accent">
      <DashHead title="Anträge zum Genehmigen" count={rows.length} href={href} more="Alle offenen Anträge" />
      <ul class="dash-list">
        {rows.slice(0, 8).map((a) => (
          <li>
            <span class="badge warn">{ABSENCE_LABEL[a.kind]}</span>
            <div class="dl-main">
              <a href={`/urlaub/person/${a.employee_id}`}>{a.employee_name}</a>
              <div class="dl-sub">
                {dateDe(a.start_date)}
                {a.end_date !== a.start_date && ` – ${dateDe(a.end_date)}`}
                {a.half_day && ' (halb)'} · {String(a.days).replace('.', ',')}{' '}
                {a.days === 1 ? 'Arbeitstag' : 'Arbeitstage'}
                {a.note ? ` · ${a.note}` : ''}
              </div>
            </div>
            <div class="actions" style="margin:0;flex-wrap:nowrap;gap:6px">
              <form method="post" action={`/urlaub/${a.id}/status`}>
                <input type="hidden" name="status" value="genehmigt" />
                <button class="btn sm">Genehmigen</button>
              </form>
              <form method="post" action={`/urlaub/${a.id}/status`}>
                <input type="hidden" name="status" value="abgelehnt" />
                <button class="btn sm danger" data-confirm={`Antrag von ${a.employee_name} ablehnen?`}>
                  Ablehnen
                </button>
              </form>
            </div>
          </li>
        ))}
      </ul>
      {rows.length > 8 && <div class="dash-more">+ {rows.length - 8} weitere</div>}
    </section>
  );

export const SearchResults: FC<{ result: SearchResult; type: string | null }> = ({ result, type }) => {
  const total = result.groups.reduce((n, g) => n + g.hits.length, 0);
  const q = result.q;
  return (
    <>
      <PageHead
        title={`Suche: „${q}“`}
        crumbs={type ? [['alle Bereiche', `/suche?q=${encodeURIComponent(q)}`]] : []}
      />
      <form class="actions" action="/suche" method="get" style="margin-top:0">
        <input name="q" value={q} style="max-width:420px" aria-label="Suchbegriff" autofocus />
        {type && <input type="hidden" name="typ" value={type} />}
        <button class="btn">Suchen</button>
        <span class="small mut">
          Mehrere Wörter = alle müssen vorkommen. Durchsucht auch Rechnungs- und Angebotstexte, Leistungen,
          Notizen und Dateinamen.
        </span>
      </form>
      {q.length < 2 && <div class="empty">Bitte mindestens 2 Zeichen eingeben.</div>}
      {q.length >= 2 && total === 0 && <div class="empty">Nichts gefunden.</div>}
      {result.groups.length > 1 && (
        <div class="pills" style="margin:4px 0 14px">
          {result.groups.map((g) => (
            <a class="pill" href={`#g-${g.type}`}>
              {g.type}{' '}
              <span>
                {g.hits.length}
                {g.more ? '+' : ''}
              </span>
            </a>
          ))}
        </div>
      )}
      {result.groups.map((g) => (
        <div class="card search-grp" id={`g-${g.type}`}>
          <h3 style="margin-top:0">
            {g.type}{' '}
            <span class="mut small" style="font-weight:400">
              ({g.hits.length}
              {g.more ? '+' : ''})
            </span>
          </h3>
          <div class="search-hits">
            {g.hits.map((h) => (
              <div class="search-hit">
                <a href={h.href}>
                  <b>
                    <Mark text={h.label} q={q} />
                  </b>
                </a>
                {h.sub && <span class="small"> {h.sub}</span>}
                <div class="small mut">
                  <Mark text={h.snippet} q={q} />
                </div>
              </div>
            ))}
          </div>
          {g.more && !type && (
            <a class="small" href={`/suche?q=${encodeURIComponent(q)}&typ=${encodeURIComponent(g.type)}`}>
              … alle Treffer bei „{g.type}“ anzeigen
            </a>
          )}
          {g.more && type && <div class="small mut">Es gibt noch mehr Treffer – bitte genauer suchen.</div>}
        </div>
      ))}
    </>
  );
};

// ---------------------------------------------------------------------------
// Geplante Bereiche
// ---------------------------------------------------------------------------

export const PLANNED: Record<string, { title: string; phase: string; text: string }> = {
  angebote: {
    title: 'Angebote',
    phase: 'Phase 3',
    text: 'Angebote mit Positionen aus dem Leistungskatalog, Umwandlung in Auftrag und Rechnung, Nachverfolgung offener Angebote.',
  },
  auftraege: {
    title: 'Aufträge',
    phase: 'Phase 3',
    text: 'Aufträge je Objekt mit Abrechnungstag und Leistungsart; Rechnungsentwürfe „aus Aufträgen erstellen“ wie in Fortytools.',
  },
  mahnungen: {
    title: 'Mahnwesen',
    phase: 'Phase 2 (nächster Schritt)',
    text: 'Zahlungserinnerung und Mahnstufen aus den offenen Posten, Mahngebühren/Verzugszinsen (§ 288 BGB), Versand per E-Mail, Mahnsperre je Kunde.',
  },
  lieferscheine: {
    title: 'Lieferscheine & Arbeitsscheine',
    phase: 'Phase 3',
    text: 'Erfassen, unterschreiben lassen und als Anlage an die Rechnung hängen; Rechnungsentwürfe aus Lieferscheinen.',
  },
  lieferanten: {
    title: 'Lieferanten & Nachunternehmer',
    phase: 'Phase 3',
    text: 'Übernahme aus der alten App: Nachunternehmer, Verträge, Freistellungsbescheinigungen (§ 48b EStG) mit Fristüberwachung.',
  },
  bestellungen: {
    title: 'Bestellungen',
    phase: 'Phase 3',
    text: 'Bestellungen im Format BE-JJJJ-NNNN wie in der alten App, Freigabe, Abgleich mit Rechnungseingang.',
  },
  rechnungseingang: {
    title: 'Rechnungseingang',
    phase: 'Phase 3',
    text: 'Eingangsrechnungen (auch XRechnung/ZUGFeRD lesen), Prüfung gegen Bestellung, Freigabe, Übergabe an Zahlungslauf und DATEV.',
  },
  zahlungslauf: {
    title: 'Zahlungslauf SEPA',
    phase: 'Phase 3',
    text: 'SEPA-Überweisungsdatei (pain.001) für freigegebene Eingangsrechnungen, Skonto-Fristen beachten.',
  },
  zeiterfassung: {
    title: 'Zeiterfassung',
    phase: 'Phase 2',
    text: 'Stempeln per Handy (QR am Objekt), „Soll als Ist“ nur mit Bestätigung, Nachträge mit Freigabe durch Objektleitung, Änderungsprotokoll, Prüfbericht für den Zoll (§ 17 MiLoG). Mitarbeiter-Ansicht mehrsprachig, Login per PIN.',
  },
  urlaub: {
    title: 'Urlaubsanträge',
    phase: 'Phase 2',
    text: 'Mitarbeitende stellen Anträge in der App, Genehmigung/Ablehnung durch Büro oder Objektleitung, Resturlaub.',
  },
  unterschrift: {
    title: 'Digital unterschreiben',
    phase: 'Phase 3',
    text: 'Dokumente digital unterschreiben – ausdrücklich NICHT für Kündigungen (§ 623 BGB) und Befristungen (§ 14 Abs. 4 TzBfG), dort ist Schriftform Pflicht.',
  },
  artikel: {
    title: 'Artikel & Nachbestellung',
    phase: 'Phase 3',
    text: 'Reinigungsmittel und Verbrauchsmaterial mit Mindestbestand und Liste „nachzubestellende Artikel“.',
  },
  geraete: {
    title: 'Geräte',
    phase: 'Phase 3',
    text: 'Maschinen je Objekt, Prüftermine (DGUV V3), Wartung.',
  },
  schluessel: {
    title: 'Schlüssel',
    phase: 'Phase 3',
    text: 'Schlüsselbuch je Objekt: Ausgabe/Rückgabe mit Unterschrift.',
  },
  einsatzplanung: {
    title: 'Einsatzplanung',
    phase: 'Phase 2',
    text: 'Stundenvorgaben je Objekt, Einsätze und Einsatzkalender, Abwesenheiten/Ausnahmen.',
  },
  'soll-ist': {
    title: 'Soll-/Ist-Vergleich',
    phase: 'Phase 2',
    text: 'Geplante gegen erfasste Stunden je Objekt und Monat.',
  },

  datev: {
    title: 'DATEV-Export',
    phase: 'Phase 3',
    text: 'Buchungsstapel (Ausgangsrechnungen, Zahlungen) im DATEV-Format für den Steuerberater, Belegbilder-Link.',
  },
  import: {
    title: 'Import aus Fortytools',
    phase: 'Prototyp Schritt 7',
    text: 'Wartet auf die Exporte (Kunden, Objekte, Rechnungsgruppen/Preise, Beispielrechnungen).',
  },
  nachkalkulation: {
    title: 'Nachkalkulation',
    phase: 'Phase 2',
    text: 'Je Objekt und Monat: Erlös gegen eigene Stunden × Stundensatz, Nachunternehmer und Material.',
  },
  dokumente: {
    title: 'Dokumente / Objektordner',
    phase: 'Phase 3',
    text: 'Dateiablage je Kunde/Objekt (Verträge, Leistungsverzeichnisse, Fotos), Übernahme der Objektordner aus der alten App.',
  },
  raumbuch: {
    title: 'Raumbuch',
    phase: 'Phase 3',
    text: 'Räume, Flächen, Reinigungsintervalle je Objekt – Grundlage für Kalkulation und Leistungsverzeichnis.',
  },
  audit: {
    title: 'Auditanalyse',
    phase: 'Phase 3',
    text: 'Qualitätskontrollen je Objekt (ISO 9001), Mängel und Nachbesserung.',
  },
  firmendaten: {
    title: 'Firmendaten & Einstellungen',
    phase: 'Phase 2',
    text: 'Firmenstamm, Bankverbindungen, Briefpapier, Nummernkreise und Benutzer/Rechte pflegen.',
  },
};

export const PlannedPage: FC<{ key2: string }> = ({ key2 }) => {
  const p = PLANNED[key2] ?? { title: 'Bereich', phase: 'später', text: 'Dieser Bereich ist geplant.' };
  return (
    <>
      <PageHead title={p.title} />
      <div class="card planned">
        <span class="badge tag">geplant · {p.phase}</span>
        <p>{p.text}</p>
        <p class="mut small">
          Der Menüpunkt ist schon da, damit der Aufbau wie in Fortytools vollständig ist.
        </p>
        <a href="/">← Zur Übersicht</a>
      </div>
    </>
  );
};
