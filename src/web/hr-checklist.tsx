import { randomUUID } from 'node:crypto';
import type { FC } from 'hono/jsx';
import { HR_STAGE, type CheckItem, type HrStage } from '../services/hr-stage.js';
import { Icon } from './icons.js';

/** Status-Schild wie Blink (Kopf und Liste) */
export const StagePill: FC<{ stage: HrStage }> = ({ stage }) => (
  <span class={`stage-pill st-${HR_STAGE[stage].tone}`}>{HR_STAGE[stage].label}</span>
);

/** Knöpfe im Kopf des Mitarbeiters (neue Oberfläche): Stammdaten, Ruhen, Austritt/Wiedereintritt */
export const EmployeeActions: FC<{
  id: string;
  canHr: boolean;
  exitDate: string | null;
  /** „Nicht angetreten“ anbieten (frisch eingestellt, noch kein Austritt) */
  notStarted?: string | undefined;
}> = ({ id, canHr, exitDate, notStarted }) => {
  const base = `/personal/${id}`;
  if (!canHr) return null;
  // Ahmed 13.12.: Kopf ruhiger – Ruhen, Austritt, Nicht angetreten unter „Weitere ▾“, sichtbar nur „Stammdaten bearbeiten“
  const past = exitDate != null && exitDate < new Date().toISOString().slice(0, 10);
  return (
    <>
      <div class="newmenu emp-actions">
        <details class="dd newmore">
          <summary class="btn sec" title="Weitere Aktionen">
            Weitere <Icon name="chevron" size={14} />
          </summary>
          <div class="drop right">
            {!exitDate && (
              <a href={`${base}/ruhend`}>
                <Icon name="pause" size={15} /> Ruhen eintragen
              </a>
            )}
            {exitDate ? (
              <a href={`${base}#wiedereintritt`}>
                {past ? 'Wiedereintritt' : 'Austritt ändern / zurücknehmen'}
              </a>
            ) : (
              <a class="danger" href={`${base}#austritt`}>
                Austritt erfassen
              </a>
            )}
            {notStarted && (
              <form method="post" action={`${base}/nicht-angetreten`} style="margin:0">
                <button
                  type="submit"
                  class="drop-btn"
                  data-confirm={`${notStarted} ist nicht zur Arbeit erschienen?\n\nAustritt wird zum Eintrittstag erfasst, die Einsätze werden wieder offen. Nur möglich, solange keine Arbeitszeit erfasst ist.`}
                >
                  Nicht angetreten
                </button>
              </form>
            )}
          </div>
        </details>
      </div>
      <a class="btn" href={`${base}/bearbeiten`}>
        <Icon name="pencil" size={15} /> Stammdaten bearbeiten
      </a>
    </>
  );
};

/** Checkliste Ein- bzw. Austritt */
export const ChecklistCard: FC<{
  id: string;
  phase: 'ein' | 'aus';
  items: CheckItem[];
  canEdit: boolean;
}> = ({ id, phase, items, canEdit }) => {
  const done = items.filter((i) => i.done).length;
  const pct = items.length ? Math.round((done / items.length) * 100) : 0;
  return (
    <div class="card cl-card accent" id={phase === 'ein' ? 'checkliste' : 'austritt-checkliste'}>
      <div class="cl-head">
        <h2 style="margin:0">
          <Icon name="check2" size={18} />{' '}
          {phase === 'ein' ? 'Einstellung – Checkliste' : 'Austritt – Checkliste'}
        </h2>
        <span class="mut">
          {done} von {items.length}
        </span>
      </div>
      <div class="cl-bar">
        <i style={`width:${pct}%`} />
      </div>
      <ul class="cl-list">
        {items.map((i) => (
          <li class={i.done ? 'ok' : ''}>
            {i.auto || !canEdit ? (
              <span class="cl-box" aria-hidden="true">
                {i.done ? <Icon name="check" size={14} /> : null}
              </span>
            ) : (
              <form method="post" action={`/personal/${id}/checkliste`} class="cl-f">
                <input type="hidden" name="phase" value={phase} />
                <input type="hidden" name="key" value={i.key} />
                <input type="hidden" name="done" value={i.done ? '0' : '1'} />
                <button class="cl-box" title={i.done ? 'wieder offen' : 'als erledigt abhaken'}>
                  {i.done ? <Icon name="check" size={14} /> : null}
                </button>
              </form>
            )}
            <span class="cl-l">{i.label}</span>
            <span class="cl-i">{i.done ? (i.info ?? (i.auto ? 'automatisch' : '')) : ''}</span>
            {!i.done && i.href && (
              <a class="btn sm sec" href={i.href}>
                {i.hrefLabel ?? 'Öffnen'}
              </a>
            )}
            {i.own && canEdit && (
              <form method="post" action={`/personal/${id}/checkliste/loeschen`} class="cl-f">
                <input type="hidden" name="key" value={i.key} />
                <button class="btn sm ghost" title="Punkt löschen" data-confirm="Eigenen Punkt löschen?">
                  ×
                </button>
              </form>
            )}
          </li>
        ))}
      </ul>
      {canEdit && (
        <form method="post" action={`/personal/${id}/checkliste/neu`} class="cl-new">
          <input type="hidden" name="phase" value={phase} />
          <input type="hidden" name="new_id" value={randomUUID()} />
          <input name="label" placeholder="Neuen Punkt erfassen …" aria-label="Neuer Punkt" maxlength={200} />
          <button class="btn sm sec">Hinzufügen</button>
        </form>
      )}
      {phase === 'ein' && (
        <p class="small mut" style="margin:8px 0 0">
          Ist alles erledigt, wird der Status automatisch „Aktiv“. Grüne Punkte erkennt die App selbst (Akte,
          Übergaben, Planung).
        </p>
      )}
    </div>
  );
};

/** Qualifikationen je Mitarbeiter mit Ablaufdatum (neue Oberfläche) */
export const QualificationCard: FC<{
  id: string;
  rows: { id: string; name: string; valid_until: string | null; note: string | null }[];
  today: string;
  suggestions: string[];
}> = ({ id, rows, today, suggestions }) => {
  const de = (d: string) => d.split('-').reverse().join('.');
  return (
    <div class="card ql-card" id="qualifikationen">
      <h2 style="margin:0 0 8px;font-size:17px">Qualifikationen</h2>
      {rows.length === 0 ? (
        <div class="small mut">Noch keine Qualifikationen eingetragen.</div>
      ) : (
        <div class="ql-chips">
          {rows.map((q) => {
            const tone = !q.valid_until
              ? ''
              : q.valid_until < today
                ? 'err'
                : q.valid_until <= addDaysIso(today, 30)
                  ? 'warn'
                  : '';
            return (
              <span class={`ql-chip ${tone}`} title={q.note ?? ''}>
                {q.name}
                {q.valid_until && <small> · bis {de(q.valid_until)}</small>}
                <form method="post" action={`/personal/${id}/qualifikation/${q.id}/loeschen`} class="cl-f">
                  <button class="ql-x" title="entfernen" data-confirm={`„${q.name}“ entfernen?`}>
                    ×
                  </button>
                </form>
              </span>
            );
          })}
        </div>
      )}
      <form method="post" action={`/personal/${id}/qualifikation`} class="ql-new">
        <input type="hidden" name="new_id" value={randomUUID()} />
        <input
          name="name"
          list="ql-list"
          placeholder="Qualifikation, z. B. Hebebühne"
          aria-label="Qualifikation"
          required
        />
        <datalist id="ql-list">
          {suggestions.map((s) => (
            <option value={s} />
          ))}
        </datalist>
        <input
          type="date"
          name="valid_until"
          aria-label="gültig bis (optional)"
          title="gültig bis (optional)"
        />
        <button class="btn sm sec">Hinzufügen</button>
      </form>
    </div>
  );
};

function addDaysIso(d: string, n: number) {
  const x = new Date(`${d}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
}
