/* global window, getComputedStyle, CSS */
// Seiten-Prüfung: öffnet alle erreichbaren Seiten (je Seitentyp einige Beispiele) am PC und am Handy und sammelt
// Auffälligkeiten: Fehlerseiten, JavaScript-Fehler, „undefined/NaN/null“ im Text, Querscrollen am Handy,
// abgeschnittene Knöpfe/Schilder, kaputte Bilder, Felder ohne Beschriftung, tote Links.
// Start (gegen lokale Instanz): CHROMIUM_PATH=/opt/pw-browsers/chromium node e2e/seiten-check.mjs
// Ergebnis: var/seiten-check/bericht.json (+ Bildschirmfotos mit SHOTS=1)
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const B = process.env.E2E_BASE_URL ?? 'http://localhost:3000';
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(B)) throw new Error('Nur gegen lokale Instanz');
const [USER, PASS] = (process.env.E2E_AUTH ?? 'ahmed:prototyp2026').split(':');
const OUT = process.env.OUT ?? 'var/seiten-check';
const PER_PATTERN = Number(process.env.PER_PATTERN ?? 2);
const MAX = Number(process.env.MAX_PAGES ?? 700);
const SHOTS = process.env.SHOTS === '1';
mkdirSync(`${OUT}/pc`, { recursive: true });
mkdirSync(`${OUT}/handy`, { recursive: true });

const browser = await chromium.launch({
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
});
const auth = { Authorization: `Basic ${Buffer.from(`${USER}:${PASS}`).toString('base64')}` };
const pc = await (
  await browser.newContext({
    extraHTTPHeaders: auth,
    locale: 'de-DE',
    viewport: { width: 1366, height: 860 },
  })
).newPage();
const handy = await (
  await browser.newContext({
    extraHTTPHeaders: auth,
    locale: 'de-DE',
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  })
).newPage();

const keyOf = (u) => {
  const url = new URL(u, B);
  const q = [...url.searchParams]
    .filter(([k]) => k !== 'ok' && k !== 'fehler')
    .sort(([a], [b]) => a.localeCompare(b));
  const qs = new URLSearchParams(q).toString();
  return url.pathname + (qs ? `?${qs}` : '');
};
const skip = (k) =>
  /^\/(api|static|dateien|abmelden|anmelden|health)(\/|$)/.test(k) ||
  /\.(csv|zip|ics|xml|docx|xlsx|webmanifest|js)(\?|$)/.test(k) ||
  /\/zip(\/|$)/.test(k.split('?')[0]) ||
  /download=1|format=(csv|xlsx|zip)|pruefen=1|\/m\/sprache|\/kalender\/abo\//.test(k);
const patternOf = (k) =>
  k
    .replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id')
    .replace(/\d{4}-\d{2}(-\d{2})?/g, ':datum')
    .replace(/\/\d+(\/|$|\?)/g, '/:n$1')
    .replace(/\?.*/, (q) => {
      const p = new URLSearchParams(q);
      return '?' + [...p.keys()].sort().join('&');
    });

const issues = [];
const add = (page, kind, detail) => issues.push({ page, kind, detail });
const seen = new Set();
const perPattern = {};
const queue = ['/', '/m', '/qm', '/app?wahl=1'];
const pdfs = new Map();
let n = 0;

async function inspect(p, k, view) {
  const errs = [];
  const onErr = (e) => errs.push(String(e.message ?? e));
  const onConsole = (m) =>
    m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text()) && errs.push(m.text());
  p.on('pageerror', onErr);
  p.on('console', onConsole);
  let res;
  // App-Rahmen (Cookie vd_app) nur für die App-Seiten – sonst würde jede Büro-Seite im schmalen App-Rahmen geprüft
  if (!/^\/(qm|m|app)(\/|$|\?)/.test(k)) await p.context().clearCookies({ name: 'vd_app' });
  try {
    res = await p.goto(B + k, { waitUntil: 'load', timeout: 30000 });
  } catch (e) {
    add(k, `${view}: lädt nicht`, String(e.message).slice(0, 200));
    p.off('pageerror', onErr);
    p.off('console', onConsole);
    return [];
  }
  await p.waitForTimeout(150);
  p.off('pageerror', onErr);
  p.off('console', onConsole);
  const status = res?.status() ?? 0;
  const ct = res?.headers()['content-type'] ?? '';
  if (status >= 400) add(k, `${view}: HTTP ${status}`, '');
  if (!ct.includes('html')) return [];
  for (const e of errs) add(k, `${view}: JS-Fehler`, e.slice(0, 300));
  const r = await p.evaluate(() => {
    const out = { words: [], overflow: 0, clipped: [], brokenImg: [], unlabeled: [], links: [], h1: '' };
    const text = document.body.innerText;
    for (const w of [
      'undefined',
      'NaN',
      '[object Object]',
      'Invalid Date',
      'Infinity',
      'null €',
      ' null',
      'null ',
    ]) {
      const i = text.indexOf(w);
      if (i >= 0)
        out.words.push(`${w.trim()}: …${text.slice(Math.max(0, i - 40), i + 40).replace(/\s+/g, ' ')}…`);
    }
    out.overflow = document.documentElement.scrollWidth - window.innerWidth;
    out.vw = window.innerWidth;
    out.printPage = !document.querySelector('meta[name=viewport]');
    for (const el of document.querySelectorAll('button, .btn, .badge, .pill, .tabs a, th, .kpi, label')) {
      const s = getComputedStyle(el);
      // Auswahlfelder kürzen lange Einträge bewusst mit „…“ (voller Text im title)
      if (el.offsetParent === null || s.overflow === 'visible' || el.classList.contains('cbx-btn')) continue;
      if (el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0)
        out.clipped.push(
          `${el.tagName.toLowerCase()}.${[...el.classList].join('.')}: ${el.innerText.slice(0, 50)}`,
        );
    }
    // Elemente, die rechts aus der Seite ragen (Ursache fürs Querscrollen)
    if (out.overflow > 2) {
      const w = window.innerWidth;
      const cand = [];
      for (const el of document.querySelectorAll('body *')) {
        const b = el.getBoundingClientRect();
        if (b.right > w + 2 && b.width > 0 && b.width < 3000) {
          let scroller = false;
          for (let q = el.parentElement; q; q = q.parentElement) {
            const ox = getComputedStyle(q).overflowX;
            if (ox === 'auto' || ox === 'scroll' || ox === 'hidden') {
              scroller = true;
              break;
            }
          }
          if (!scroller)
            cand.push(
              `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}.${[...el.classList].join('.')} (${Math.round(b.right)}px)`,
            );
        }
      }
      out.wide = cand.slice(0, 5);
    }
    for (const img of document.images)
      if (img.complete && img.naturalWidth === 0 && img.offsetParent) out.brokenImg.push(img.src);
    for (const el of document.querySelectorAll(
      'input:not([type=hidden]):not([type=submit]):not([type=button]), select, textarea',
    )) {
      if (el.offsetParent === null) continue;
      const id = el.id;
      const lab = (id && document.querySelector(`label[for="${CSS.escape(id)}"]`)) || el.closest('label');
      if (
        !lab &&
        !el.getAttribute('aria-label') &&
        !el.getAttribute('placeholder') &&
        !el.getAttribute('title')
      )
        out.unlabeled.push(`${el.tagName.toLowerCase()}[name=${el.getAttribute('name')}]`);
    }
    for (const a of document.querySelectorAll('a[href]')) {
      const h = a.getAttribute('href');
      if (h && h.startsWith('/') && !h.startsWith('//')) out.links.push(h.split('#')[0]);
    }
    out.h1 = document.querySelector('h1')?.innerText ?? '';
    // Gestaltung: zu hohe „Pillen“ (z. B. umbrechende Reiter, Menü als Kapsel) und schlechter Kontrast
    out.blobs = [];
    out.contrast = [];
    const rgba = (c) => {
      const k = /color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)(?: \/ ([\d.]+))?\)/.exec(c || '');
      if (k) return [k[1] * 255, k[2] * 255, k[3] * 255, k[4] === undefined ? 1 : Number(k[4])];
      const m = /rgba?\(([^)]+)\)/.exec(c || '');
      if (!m) return null;
      const v = m[1]
        .split(/[ ,/]+/)
        .filter(Boolean)
        .map(Number);
      return [v[0], v[1], v[2], v.length > 3 ? v[3] : 1];
    };
    const lum = ([r, g, b]) => {
      const f = (x) => ((x /= 255) <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const bgOf = (el) => {
      // Hintergrund von innen nach außen mischen (Verlauf: erste Farbe), Seite = hell
      const layers = [];
      for (let q = el; q && q.nodeType === 1; q = q.parentElement) {
        const cs = getComputedStyle(q);
        let c = rgba(cs.backgroundColor);
        if ((!c || c[3] === 0) && cs.backgroundImage.includes('gradient')) c = rgba(cs.backgroundImage);
        if (c && c[3] > 0) {
          layers.push(c);
          if (c[3] >= 0.98) break;
        }
      }
      let acc = [240, 240, 244];
      for (const c of layers.reverse()) acc = acc.map((v, i) => v * (1 - c[3]) + c[i] * c[3]);
      return acc;
    };
    for (const el of document.querySelectorAll(
      'nav, .tabs, .ls-tabs, .seg, .actstack, .appside, .card, .btn, details, form',
    )) {
      if (el.offsetParent === null && getComputedStyle(el).position !== 'fixed') continue;
      const b = el.getBoundingClientRect();
      const r = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
      if (b.height > 90 && b.width > 120 && r >= Math.min(b.height, b.width) / 2 - 2)
        out.blobs.push(
          `${el.tagName.toLowerCase()}.${[...el.classList].join('.')} ${Math.round(b.width)}×${Math.round(b.height)}`,
        );
    }
    out.dark = [];
    for (const el of document.querySelectorAll('main *')) {
      if (el.offsetParent === null) continue;
      const c = rgba(getComputedStyle(el).backgroundColor);
      if (!c || c[3] < 0.9) continue;
      const b = el.getBoundingClientRect();
      if (b.width * b.height > 30000 && lum(c) < 0.06 && !el.closest('.dark-ok'))
        out.dark.push(
          `${el.tagName.toLowerCase()}.${[...el.classList].join('.')}: „${el.innerText.trim().slice(0, 30)}“ ${Math.round(b.width)}×${Math.round(b.height)}`,
        );
    }
    for (const el of document.querySelectorAll(
      '.btn, button, .tabs a, .seg a, a.item, summary, h1, h2, h3, td, th, label, .small',
    )) {
      if (el.offsetParent === null || !el.innerText.trim()) continue;
      const cs = getComputedStyle(el);
      const fg = rgba(cs.color);
      if (!fg) continue;
      const bg = bgOf(el);
      const f = fg.slice(0, 3).map((v, i) => v * fg[3] + bg[i] * (1 - fg[3]));
      const L1 = lum(f),
        L2 = lum(bg);
      const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
      if (ratio < 2.5)
        out.contrast.push(
          `${el.tagName.toLowerCase()}.${[...el.classList].join('.')}: „${el.innerText.trim().slice(0, 30)}“ ${ratio.toFixed(1)}`,
        );
    }
    return out;
  });
  for (const w of r.words) add(k, `${view}: Text`, w);
  if (view === 'handy' && r.overflow > 2)
    add(k, 'handy: Querscrollen', `${r.overflow}px ${(r.wide ?? []).join(' | ')}`);
  if (view === 'handy' && r.vw > 400 && !r.printPage)
    add(k, 'handy: Seite breiter als Handy', `${r.vw}px (Handy zoomt heraus)`);
  if (view === 'pc' && r.overflow > 2)
    add(k, 'pc: Querscrollen', `${r.overflow}px ${(r.wide ?? []).join(' | ')}`);
  // .vh = absichtlich nur für Vorleseprogramme sichtbar
  for (const c of r.clipped.filter((x) => !/\.vh\b/.test(x)).slice(0, 5)) add(k, `${view}: abgeschnitten`, c);
  for (const i of r.brokenImg) add(k, `${view}: Bild fehlt`, i);
  for (const x of r.blobs.slice(0, 3)) add(k, `${view}: Pille zu hoch`, x);
  for (const x of r.contrast.slice(0, 3)) add(k, `${view}: Kontrast`, x);
  for (const x of r.dark.slice(0, 3)) add(k, `${view}: dunkle Fläche`, x);
  if (view === 'pc') for (const u of r.unlabeled.slice(0, 5)) add(k, 'pc: Feld ohne Beschriftung', u);
  if (SHOTS) {
    const f = `${OUT}/${view}/${String(n).padStart(3, '0')}_${k.replace(/[^a-z0-9]+/gi, '_').slice(0, 80)}.png`;
    await p.screenshot({ path: f, fullPage: true, timeout: 20000 }).catch(() => {});
  }
  return r.links;
}

while (queue.length && n < MAX) {
  const k = keyOf(queue.shift());
  if (seen.has(k) || skip(k)) continue;
  seen.add(k);
  const pat = patternOf(k);
  if (/\.pdf$/.test(k.split('?')[0])) {
    if ((pdfs.get(pat) ?? 0) >= 1) continue;
    pdfs.set(pat, 1);
    try {
      // Umleitung mit Hinweis (z. B. „Keine kommenden Termine für einen Aushang“) ist gewollt, kein Fehler
      const r = await pc.request.get(B + k, { timeout: 60000, maxRedirects: 0 });
      const ok =
        (r.headers()['content-type'] ?? '').includes('pdf') ||
        (r.status() === 303 && /[?&](fehler|ok)=/.test(r.headers().location ?? ''));
      if (r.status() >= 400 || !ok) add(k, `PDF: HTTP ${r.status()}`, '');
    } catch (e) {
      add(k, 'PDF: Fehler', String(e.message ?? e).slice(0, 200));
    }
    continue;
  }
  perPattern[pat] = (perPattern[pat] ?? 0) + 1;
  if (perPattern[pat] > PER_PATTERN) continue;
  n++;
  let links = [];
  try {
    if (process.env.VIEWS === 'handy') links = await inspect(handy, k, 'handy');
    else {
      links = await inspect(pc, k, 'pc');
      if (process.env.VIEWS !== 'pc') await inspect(handy, k, 'handy');
    }
  } catch (e) {
    add(k, 'Prüfung abgebrochen', String(e.message ?? e).slice(0, 200));
  }
  if (n % 10 === 0) writeFileSync(`${OUT}/bericht.json`, JSON.stringify({ pages: n, issues }, null, 1));
  for (const l of links) if (!seen.has(keyOf(l))) queue.push(l);
  if (n % 25 === 0) console.log(n, 'Seiten,', issues.length, 'Auffälligkeiten');
}
await browser.close();
writeFileSync(`${OUT}/bericht.json`, JSON.stringify({ pages: n, issues }, null, 1));
const byKind = {};
for (const i of issues)
  byKind[i.kind.replace(/^(pc|handy): /, '')] = (byKind[i.kind.replace(/^(pc|handy): /, '')] ?? 0) + 1;
console.log(`${n} Seiten geprüft, ${issues.length} Auffälligkeiten`, byKind);
// Schwere Funde (Serverfehler, JS-Fehler, „undefined/NaN“ im Text) → Exit-Code 1, damit `npm run check:alles` rot wird.
// Hinweise wie „abgeschnitten“ oder „Feld ohne Beschriftung“ stehen nur im Bericht.
const severe = issues.filter((i) => /HTTP 5\d\d|JS-Fehler|: Text$|PDF: Fehler/.test(i.kind));
if (severe.length) {
  console.log('Schwere Funde:');
  for (const i of severe.slice(0, 30)) console.log(' ', i.kind, i.page, i.detail);
  process.exit(1);
}
