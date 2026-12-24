// Menü: nur noch eine Oberfläche (Menü links, Glas-Gestaltung) – keine Umschalter mehr (Ahmed 24.12.) (lokal)
import { chromium } from 'playwright-core';
const B = process.env.E2E_BASE_URL ?? 'http://localhost:3000';
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
const ctx = await browser.newContext({
  extraHTTPHeaders: { Authorization: `Basic ${Buffer.from('ahmed:prototyp2026').toString('base64')}` },
  viewport: { width: 1366, height: 860 },
});
const p = await ctx.newPage();
let fails = 0;
const check = (n, c) => {
  console.log(`${c ? '✓' : '✗'} ${n}`);
  if (!c) fails++;
};
await p.goto(B + '/kunden');
check('Oberfläche mit Menü links', await p.evaluate(() => document.body.classList.contains('nui')));
check('Gestaltung Glas aktiv', await p.evaluate(() => document.documentElement.classList.contains('glas')));
check('kein altes Menü oben', !(await p.evaluate(() => document.body.classList.contains('menu-top'))));
check('Menü links sichtbar', await p.locator('aside.nside').isVisible());
await p.click('.dd summary.usr');
const drop = await p.locator('.dd .drop.right').last().innerText();
check('Benutzermenü ohne Umschalter', !/Bisherige Oberfläche|Neue Oberfläche|Menü (oben|links)/.test(drop));
await p.goto(B + '/konto');
const konto = await p.locator('main').innerText();
check('Mein Konto ohne Oberfläche/Menü-Wahl', !/Bisherige Oberfläche|Oben \(Menüleiste\)/.test(konto));
await p.goto(B + '/konto/darstellung');
check('Darstellung ohne „Standard“', (await p.locator('input[name=art]').count()) === 0);
// alter Cookie „Standard“ wirkt nicht mehr
await ctx.addCookies([{ name: 'vd_design', value: 'standard', url: B }]);
await p.goto(B + '/kunden');
check(
  'Cookie Standard ignoriert',
  await p.evaluate(() => document.documentElement.classList.contains('glas')),
);
await p.goto(B + '/design/standard?zurueck=/kunden');
check('alter Link /design/standard führt zurück', p.url().endsWith('/kunden'));
const r = await p.request.post(B + '/konto/oberflaeche', { form: { ui: 'alt' } });
check('Umschalten per Formular nicht mehr möglich', r.status() >= 400);
// Navigation über das Menü links
await p.click('aside.nside a[href="/offene-posten"]').catch(async () => {
  await p.click('aside.nside summary:has-text("Rechnungen")');
  await p.click('aside.nside a[href="/offene-posten"]');
});
await p.waitForLoadState();
check('Navigation über das Menü links', p.url().includes('/offene-posten'));
await p.setViewportSize({ width: 390, height: 844 });
await p.reload();
check('Handy: Schublade (☰)', await p.locator('.burgerbtn').isVisible());
await browser.close();
console.log(`${fails ? 'FEHLER' : 'ok'}: ${fails} fehlgeschlagen`);
process.exit(fails ? 1 : 0);
