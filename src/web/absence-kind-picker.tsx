import { ABSENCE_COLORS } from '../domain/time/absence-colors.js';
import { ABSENCE_LABEL, type AbsenceKind } from '../services/absences.js';

/**
 * Art der Abwesenheit als Knöpfe mit Farbpunkt (Ahmed 10.12., Vorbild Blink) statt Auswahlliste.
 * Echte Radio-Felder `name="kind"` – Formulare und Prüfungen bleiben gleich; Tastatur: Pfeiltasten.
 */
export const AbsenceKindPicker = (p: { value?: string | undefined; disabled?: boolean; label?: string }) => {
  const kinds = Object.keys(ABSENCE_LABEL) as AbsenceKind[];
  const cur = p.value && kinds.includes(p.value as AbsenceKind) ? p.value : 'urlaub';
  return (
    <fieldset class="akp" disabled={p.disabled}>
      <legend>{p.label ?? 'Art'}</legend>
      <div class="akp-row">
        {kinds.map((k) => (
          <label class="akp-b">
            <input type="radio" name="kind" value={k} checked={k === cur} />
            <span class="akp-dot" style={`background:${ABSENCE_COLORS[k].solid}`} />
            {ABSENCE_LABEL[k]}
          </label>
        ))}
      </div>
    </fieldset>
  );
};

export const AKP_CSS = `
.akp{border:0;margin:0;padding:0;min-width:0;grid-column:1/-1}
.akp legend{padding:0;margin:0 0 6px;font-size:12.5px;font-weight:500;color:#3a3a3f}
.akp-row{display:flex;flex-wrap:wrap;gap:8px}
.akp-b{position:relative;display:inline-flex!important;align-items:center;gap:8px;padding:7px 14px;border:1px solid #dcdce1;border-radius:9px;background:#fff;font-size:13.5px!important;font-weight:500!important;color:#1d1d1f!important;cursor:pointer;user-select:none;margin:0!important;transition:border-color .15s,box-shadow .15s,background-color .15s}
.akp-b:hover{border-color:#b9b9c0}
.akp-b input{position:absolute;opacity:0;width:1px;height:1px;margin:0;pointer-events:none}
.akp-dot{width:8px;height:8px;border-radius:50%;flex:none}
.akp-b:has(input:checked){border-color:#7d1435;background:#fbf4f6;box-shadow:0 0 0 3px rgba(125,20,53,.12)}
.akp-b:has(input:focus-visible){outline:2px solid #7d1435;outline-offset:2px}
.akp[disabled] .akp-b{opacity:.55;cursor:default}
`;
