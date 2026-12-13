/**
 * Stand der App (Ahmed 14.10.: Änderung „immer noch gleich“ – war das Update schon da?). deploy/update.sh schreibt vor
 * dem Bauen `version.txt` (Commit, Datum, Betreff); lokal ohne Datei: „Entwicklung“.
 */
import { readFileSync } from 'node:fs';

let cached: string | null = null;
export function appVersion(): string {
  if (cached !== null) return cached;
  try {
    cached = readFileSync(new URL('../../version.txt', import.meta.url), 'utf8').trim() || 'unbekannt';
  } catch {
    cached = 'Entwicklung (ohne version.txt)';
  }
  return cached;
}

/** Kurzfassung für Mitarbeitende (Rundgang 13.12.): „Stand 13.12.2026 (e4841fb)“ ohne Technik-Text. */
export function appVersionShort(): string {
  const v = appVersion();
  const m = /^(\w+) vom (\d{2}\.\d{2}\.\d{4})/.exec(v);
  if (m) return `Stand ${m[2]} (${m[1]})`;
  return v.startsWith('Entwicklung') ? 'Testversion' : v;
}
