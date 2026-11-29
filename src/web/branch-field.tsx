import type { Branch } from '../services/branches.js';
import { MAIN_BRANCH_ID } from '../services/branches.js';

/**
 * Auswahl „Niederlassung“ in Formularen (Kunde, Objekt, Mitarbeiter, Akquise, Ausschreibung). Erscheint nur, wenn es
 * mehrere Niederlassungen gibt und der Benutzer wechseln darf. Objekte: leer = wie der Kunde.
 */
export function BranchField({
  branches,
  value,
  selected,
  isNew,
  site,
}: {
  branches: Branch[];
  value: string | null | undefined;
  selected: string | null | undefined;
  isNew: boolean;
  site?: boolean;
}) {
  if (branches.length < 2) return null;
  const cur = value ?? (isNew ? (selected ?? (site ? '' : 'auto')) : site ? '' : MAIN_BRANCH_ID);
  return (
    <>
      <label for="branch_id">Niederlassung</label>
      <select id="branch_id" name="branch_id">
        {!site && isNew && (
          <option value="auto" selected={cur === 'auto'}>
            automatisch nach PLZ / Ort
          </option>
        )}
        {site && (
          <option value="" selected={cur === ''}>
            wie Kunde
          </option>
        )}
        {branches.map((b) => (
          <option value={b.id} selected={cur === b.id}>
            {b.name}
          </option>
        ))}
      </select>
    </>
  );
}
