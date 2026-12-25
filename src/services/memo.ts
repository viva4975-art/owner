/*
 * Kurzzeit-Zwischenspeicher für teure Berechnungen (Lohn je Monat, Kalkulation; Audit 25.12.2026). Alle Änderungen laufen
 * durch diesen einen Server-Prozess: Jede schreibende Anfrage (alles außer GET) macht den Speicher ungültig, während sie
 * läuft wird er umgangen; Änderungen der Zeitgeber (Hintergrund) erscheinen spätestens nach 60 Sekunden. In Tests und
 * Skripten ist er aus (nur `enableMemo()` im Server schaltet ihn ein).
 */
let enabled = false;
let version = 0;
let writing = 0;
const TTL = 60_000;
const store = new Map<string, { at: number; version: number; value: Promise<unknown> }>();

export const enableMemo = () => {
  enabled = true;
};

/** Schreibende Anfrage: vor und nach dem Lauf ungültig machen, dazwischen nichts zwischenspeichern. */
export async function duringWrite<T>(fn: () => Promise<T>): Promise<T> {
  writing++;
  version++;
  try {
    return await fn();
  } finally {
    writing--;
    version++;
  }
}

export async function memo<T>(name: string, args: unknown, fn: () => Promise<T>): Promise<T> {
  if (!enabled || writing > 0) return fn();
  const key = `${name}:${JSON.stringify(args)}`;
  const hit = store.get(key);
  // Kopie zurückgeben, damit niemand den gespeicherten Stand verändert
  if (hit && hit.version === version && Date.now() - hit.at < TTL)
    return structuredClone(await hit.value) as T;
  for (const [k, v] of store) if (v.version !== version || Date.now() - v.at >= TTL) store.delete(k);
  const value = fn();
  store.set(key, { at: Date.now(), version, value });
  value.catch(() => store.delete(key));
  return structuredClone(await value);
}
