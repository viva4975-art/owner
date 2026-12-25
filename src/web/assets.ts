import { createHash } from 'node:crypto';
import type { Hono } from 'hono';
/*
 * Gestaltung und Skripte als eigene Dateien statt in jeder Seite (Audit 25.12.2026): Die Adresse enthält die Prüfsumme
 * des Inhalts, darum darf der Browser sie ein Jahr behalten; nach einem Update ändert sich die Adresse von selbst.
 */
type Asset = { name: string; type: string; body: string };
const byFile = new Map<string, Asset>();
const latest = new Map<string, Asset>();

export function asset(name: string, body: string): string {
  const [stem, ext] = name.split('.') as [string, 'css' | 'js'];
  const hash = createHash('sha256').update(body).digest('hex').slice(0, 12);
  const a = {
    name,
    type: ext === 'css' ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8',
    body,
  };
  const file = `${stem}.${hash}.${ext}`;
  byFile.set(file, a);
  latest.set(name, a);
  return `/static/a/${file}`;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function registerAssets(app: Hono<any>) {
  app.get('/static/a/:file', (c) => {
    const file = c.req.param('file');
    const hit = byFile.get(file);
    // Seite von vor einem Update noch offen: aktuelle Fassung ausliefern, aber nicht merken
    const a = hit ?? latest.get(file.replace(/\.[0-9a-f]{12}\./, '.'));
    if (!a) return c.notFound();
    c.header('Content-Type', a.type);
    c.header('Cache-Control', hit ? 'public, max-age=31536000, immutable' : 'no-store');
    c.header('X-Content-Type-Options', 'nosniff');
    return c.body(a.body);
  });
}
