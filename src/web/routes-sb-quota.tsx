import type { Context } from 'hono';
import { randomUUID } from 'node:crypto';
import type { SbReason, SbResult } from '../domain/hr/sb-quota.js';
import { todayBerlin } from '../domain/invoice/calc.js';
import { parseEuro } from '../domain/money/money.js';
import { type XlsxCell, writeXlsx } from '../domain/sheet/xlsx-write.js';
import { type PdfRow, renderTablePdf } from '../pdf/table.js';
import { BusinessError } from '../services/errors.js';
import {
  deleteDisability,
  listDisability,
  saveDisability,
  saveSbRates,
  sbYear,
} from '../services/sb-quota.js';
import { type AppEnv, type Ctx, UUID } from './app.js';
import { str } from './forms.js';
import { PageHead, dateDe, euro } from './layout.js';

/*
 * Schwerbehinderten-Pflichtplätze (Ahmed 24.12.: „alle auch ausgeschiedene, pro Monat, abzüglich unter 18 Std.“):
 * Rechner wie die jährliche Anzeige an die Agentur für Arbeit (§ 163 Abs. 2 SGB IX) inkl. Ausgleichsabgabe.
 * Gesundheitsdaten (Art. 9 DSGVO) → nur Admin/Personal.
 */

const MON = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const n1 = (n: number) => n.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const n2 = (n: number) => n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (n: number) => `${(n * 100).toLocaleString('de-DE', { maximumFractionDigits: 2 })} %`;
const BASE = '/auswertungen/schwerbehinderung';
const REASON: Record<SbReason, string> = {
  unter18: 'unter 18 Std.',
  kurz: 'bis 8 Wochen',
  azubi: 'Auszubildende/r',
  gf: 'Geschäftsführer',
  stunden_fehlen: 'Stunden fehlen (gezählt)',
};
const SHORT: Record<SbReason, string> = {
  unter18: '<18',
  kurz: '≤8W',
  azubi: 'Az',
  gf: 'GF',
  stunden_fehlen: '?',
};
const TIER = [
  'Quote erfüllt (mind. 5 %)',
  '3 % bis unter 5 %',
  '2 % bis unter 3 %',
  'unter 2 %',
  '0 % (keine besetzt)',
];

const yearOf = (q: string | undefined) => {
  const y = Number(q);
  const now = Number(todayBerlin().slice(0, 4));
  return Number.isInteger(y) && y >= 2020 && y <= now ? y : now;
};

const monthRows = (r: SbResult) =>
  r.months.map((m) => [
    MON[Number(m.month.slice(5)) - 1]!,
    m.employed,
    m.excluded.unter18,
    m.excluded.kurz,
    m.excluded.azubi,
    m.excluded.gf,
    m.places,
    m.required,
    m.filled,
    m.open,
  ]);
const COLS = [
  'Monat',
  'Beschäftigte',
  '− unter 18 Std.',
  '− bis 8 Wo.',
  '− Azubis',
  '− GF',
  '= Arbeitsplätze',
  'Pflichtplätze',
  'besetzt',
  'unbesetzt',
];

export function registerSbQuotaRoutes({ app, deps, page, back }: Ctx) {
  const { sql } = deps;

  app.get(BASE, async (c) => {
    const year = yearOf(c.req.query('jahr'));
    const { emps, rates, result: r, partial } = await sbYear(sql, year);
    const dis = await listDisability(sql);
    const allEmps = await sql<{ id: string; name: string; personnel_no: string; exit_date: string | null }[]>`
      select id, last_name || ', ' || first_name as name, personnel_no, exit_date::text
        from app.employees order by last_name, first_name`;
    const missing = emps.filter((e) =>
      r.months.some((m) => m.persons.some((p) => p.id === e.id && p.reason === 'stunden_fehlen')),
    );
    const isAdmin = c.get('user').role === 'admin';
    const sumReq = r.months.reduce((s, m) => s + m.required, 0);
    const sumFill = r.months.reduce((s, m) => s + m.filled, 0);
    const title = 'Schwerbehinderten-Pflichtplätze';
    return page(
      c,
      title,
      'auswertungen',
      <>
        <PageHead title={title} crumbs={[['Auswertungen', '/auswertungen']]}>
          <form method="get" action={`${BASE}.pdf`} class="actions" style="margin:0;gap:8px">
            <input type="hidden" name="jahr" value={String(year)} />
            <button class="btn sm sec" formtarget="_blank">
              PDF
            </button>
            <button class="btn sm sec" formaction={`${BASE}.xlsx`}>
              Excel
            </button>
          </form>
        </PageHead>
        <div class="actions" style="margin-top:0">
          <a class="btn sm sec" href={`${BASE}?jahr=${year - 1}`}>
            ← {year - 1}
          </a>
          <b>{year}</b>
          {year < Number(todayBerlin().slice(0, 4)) && (
            <a class="btn sm sec" href={`${BASE}?jahr=${year + 1}`}>
              {year + 1} →
            </a>
          )}
        </div>
        {partial && (
          <p class="small mut">
            Laufendes Jahr: Monate bis heute, Durchschnitt über die bisherigen {r.months.length} Monate
            (Hochrechnung).
          </p>
        )}
        <div
          class="kpis"
          style="display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:10px"
        >
          {[
            ['Arbeitsplätze', n2(r.avgPlaces), 'Jahresdurchschnitt je Monat'],
            [
              'Pflichtplätze',
              n2(r.avgRequired),
              r.noDuty
                ? 'keine Pflicht (< 20 Arbeitsplätze)'
                : r.smallEmployer
                  ? 'fest, weil unter 60 Arbeitsplätze'
                  : '5 % je Monat',
            ],
            ['besetzt', n2(r.avgFilled), 'Schwerbehinderte, Gleichgestellte'],
            [
              'Beschäftigungsquote',
              pct(r.quota),
              r.openMonths === 0 ? 'Pflicht erfüllt' : r.smallEmployer ? 'nur zur Info' : 'Pflicht: 5 %',
            ],
            ['Unbesetzt im Jahr', String(r.openMonths), 'Pflichtplatz-Monate'],
            [
              'Ausgleichsabgabe',
              euro(BigInt(r.levyCents)),
              r.smallEmployer
                ? `Kleinbetrieb (unter 60) · ${euro(BigInt(r.rate))} je Platz und Monat`
                : r.rateTier
                  ? `${TIER[r.rateTier]} · ${euro(BigInt(r.rate))} je Monat`
                  : TIER[0]!,
            ],
          ].map(([l, v, s]) => (
            <div class="card" style="margin:0;padding:12px 14px">
              <div class="small mut">{l}</div>
              <div style="font-size:22px;font-weight:600">{v}</div>
              <div class="small mut">{s}</div>
            </div>
          ))}
        </div>
        {!rates.exact && (
          <div class="small mut" style="margin:8px 0">
            Gerechnet mit den Beträgen ab {rates.fromYear ?? 2024}. Neue Beträge für {year} bitte bei der
            Anzeige mit IW-Elan abgleichen und unten eintragen.
          </div>
        )}
        {missing.length > 0 && (
          <div class="flash err">
            Bei {missing.length} Person(en) fehlen die Wochenstunden – sie zählen als Arbeitsplatz (Annahme
            mind. 18 Std.):{' '}
            {missing.slice(0, 8).map((e, i) => (
              <>
                {i > 0 && ', '}
                <a href={`/personal/${e.id}/bearbeiten`}>{e.name}</a>
              </>
            ))}
            {missing.length > 8 && ' …'}
          </div>
        )}
        <div class="card">
          <h3 style="margin-top:0">Je Monat</h3>
          <div class="tbl">
            <table class="small">
              <thead>
                <tr>
                  {COLS.map((h, i) => (
                    <th class={i ? 'r' : ''}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {monthRows(r).map((row) => (
                  <tr>
                    {row.map((v, i) => (
                      <td class={i ? 'r' : ''} style={i === 6 || i === 9 ? 'font-weight:600' : ''}>
                        {String(v)}
                      </td>
                    ))}
                  </tr>
                ))}
                <tr style="font-weight:600;border-top:2px solid var(--line)">
                  <td>Ø je Monat</td>
                  <td class="r">
                    {n1(r.months.reduce((s, m) => s + m.employed, 0) / (r.months.length || 1))}
                  </td>
                  <td colspan={4} />
                  <td class="r">{n2(r.avgPlaces)}</td>
                  <td class="r">{n2(r.avgRequired)}</td>
                  <td class="r">{n2(r.avgFilled)}</td>
                  <td class="r">
                    Jahr: {sumReq} − {sumFill} = {r.openMonths}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p class="small mut" style="margin-bottom:0">
            Gezählt wird jede Person (auch Ausgeschiedene und frühere Beschäftigungszeiten), die im Monat
            mindestens einen Tag beschäftigt war; Stunden = Stand am letzten Beschäftigungstag im Monat. Keine
            Arbeitsplätze (§ 156 Abs. 3, § 157 SGB IX): unter 18 Std./Woche, Beschäftigung von höchstens 8
            Wochen, Ausbildungsplätze (Tag „Azubi“), Geschäftsführer
            {rates.countGf ? ' (hier mitgezählt)' : ''}. Pflichtplätze = 5 % je Monat, ab ,5 aufgerundet.
            Besetzt: schwerbehindert/gleichgestellt mit mind. 18 Std. (darunter nur mit Zulassung der BA),
            Auszubildende doppelt, Mehrfachanrechnung laut Bescheid. Ausgleichsabgabe = (Summe Pflichtplätze −
            Summe besetzt) × Betrag nach Jahresquote (§ 160).
          </p>
        </div>

        <div class="card">
          <h3 style="margin-top:0">Schwerbehinderte & Gleichgestellte ({dis.length})</h3>
          {dis.length ? (
            <div class="tbl">
              <table class="small">
                <thead>
                  <tr>
                    <th>Mitarbeiter/in</th>
                    <th>Art</th>
                    <th class="r">GdB</th>
                    <th>gilt</th>
                    <th class="r">Anrechnung</th>
                    <th>Notiz</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {dis.map((d) => (
                    <tr>
                      <td>
                        <a href={`/personal/${d.employee_id}`}>{d.name}</a>{' '}
                        <span class="mut">{d.personnel_no}</span>
                      </td>
                      <td>{d.kind === 'schwer' ? 'schwerbehindert' : 'gleichgestellt'}</td>
                      <td class="r">{d.gdb}</td>
                      <td>
                        {dateDe(d.valid_from)} – {d.valid_to ? dateDe(d.valid_to) : 'unbefristet'}
                      </td>
                      <td class="r">
                        {d.factor}-fach{d.under18_ok ? ' · unter 18 Std. zugelassen' : ''}
                      </td>
                      <td>{d.note ?? ''}</td>
                      <td>
                        <form method="post" action={`${BASE}/${d.id}/loeschen`} style="margin:0">
                          <input type="hidden" name="jahr" value={String(year)} />
                          <button class="btn sm ghost danger" data-confirm="Eintrag löschen?">
                            Löschen
                          </button>
                        </form>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p class="mut">Noch niemand eingetragen.</p>
          )}
          <details style="margin-top:10px" open={!dis.length}>
            <summary class="btn sm sec">+ Schwerbehinderung / Gleichstellung eintragen</summary>
            <form method="post" action={BASE} class="grid" style="margin-top:10px">
              <input type="hidden" name="id" value={randomUUID()} />
              <input type="hidden" name="jahr" value={String(year)} />
              <label>
                Mitarbeiter/in *
                <select name="employee_id" required>
                  <option value="">– wählen –</option>
                  {allEmps.map((e) => (
                    <option value={e.id}>
                      {e.name} ({e.personnel_no}){e.exit_date ? ` – ausgetreten ${dateDe(e.exit_date)}` : ''}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Art *
                <select name="kind" required>
                  <option value="schwer">schwerbehindert (GdB ab 50)</option>
                  <option value="gleichgestellt">gleichgestellt (GdB 30/40, Bescheid der BA)</option>
                </select>
              </label>
              <label>
                GdB *
                <input name="gdb" type="number" min="30" max="100" step="10" required />
              </label>
              <label>
                Gilt ab * (Feststellung/Antrag)
                <input name="valid_from" type="date" required />
              </label>
              <label>
                Gilt bis (Ausweis, leer = unbefristet)
                <input name="valid_to" type="date" />
              </label>
              <label>
                Anrechnung (Bescheid der BA)
                <select name="factor">
                  <option value="1">einfach</option>
                  <option value="2">2-fach</option>
                  <option value="3">3-fach</option>
                </select>
              </label>
              <div class="full">
                <label class="chk">
                  <input type="checkbox" name="under18_ok" value="1" /> Anrechnung trotz weniger als 18
                  Std./Woche von der BA zugelassen (§ 158 Abs. 2 SGB IX)
                </label>
              </div>
              <label class="full">
                Notiz (keine Diagnose)
                <input name="note" maxlength={300} />
              </label>
              <div class="formfoot">
                <button class="btn">Eintragen</button>
              </div>
            </form>
          </details>
        </div>

        <details class="card">
          <summary>
            <b>Je Mitarbeiter/in ({emps.length})</b>{' '}
            <span class="small mut">
              ✓ = zählt als Arbeitsplatz, &lt;18 = unter 18 Std., ≤8W = bis 8 Wochen, Az = Azubi, GF =
              Geschäftsführer, ? = Stunden fehlen, ★ = schwerbehindert angerechnet
            </span>
          </summary>
          <div class="tbl" style="margin-top:10px">
            <table class="small" data-xfilter id="sb-emps">
              <thead>
                <tr>
                  <th>Mitarbeiter/in</th>
                  <th>Pers.-Nr.</th>
                  {r.months.map((m) => (
                    <th class="r">{MON[Number(m.month.slice(5)) - 1]}</th>
                  ))}
                  <th class="r">Monate gezählt</th>
                </tr>
              </thead>
              <tbody>
                {emps.map((e) => {
                  const cells = r.months.map((m) => m.persons.find((p) => p.id === e.id));
                  return (
                    <tr>
                      <td>
                        <a href={`/personal/${e.id}`}>{e.name}</a>
                      </td>
                      <td>{e.personnel_no}</td>
                      {cells.map((p) => (
                        <td
                          class="r"
                          title={p ? `${p.hours ?? '?'} Std.${p.reason ? ` · ${REASON[p.reason]}` : ''}` : ''}
                        >
                          {!p ? '' : p.counts && p.reason === null ? '✓' : SHORT[p.reason!]}
                          {p && p.credit > 0 ? ` ★${p.credit > 1 ? p.credit : ''}` : ''}
                        </td>
                      ))}
                      <td class="r">{cells.filter((p) => p?.counts).length}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </details>

        <div class="card">
          <h3 style="margin-top:0">Ausgleichsabgabe – Beträge {year}</h3>
          <form method="post" action={`${BASE}/saetze`} data-noback>
            <input type="hidden" name="jahr" value={String(year)} />
            <table class="small keep" style="max-width:560px">
              <tbody>
                {(
                  [
                    ['r1', 'Quote 3 % bis unter 5 %', rates.r1],
                    ['r2', 'Quote 2 % bis unter 3 %', rates.r2],
                    ['r3', 'Quote über 0 bis unter 2 %', rates.r3],
                    ['r4', 'Quote 0 % (niemand besetzt)', rates.r4],
                    ['zero40', 'unter 40 Arbeitsplätze, niemand besetzt', rates.zero40],
                    ['zero60', '40 bis 59 Arbeitsplätze, niemand besetzt', rates.zero60],
                  ] as const
                ).map(([k, l, v]) => (
                  <tr>
                    <td>{l}</td>
                    <td class="r" style="width:150px">
                      <input
                        name={k}
                        aria-label={l}
                        style="width:110px;text-align:right"
                        value={(v / 100).toLocaleString('de-DE', { minimumFractionDigits: 2 })}
                        disabled={!isAdmin}
                      />{' '}
                      €
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p class="small" style="display:flex;gap:8px;align-items:flex-start;margin:10px 0">
              <input
                type="checkbox"
                name="count_gf"
                value="1"
                id="sb-gf"
                checked={rates.countGf}
                disabled={!isAdmin}
                style="width:auto;margin-top:2px"
              />
              <label for="sb-gf" style="margin:0">
                Geschäftsführer als Arbeitsplatz mitzählen (Fremd-Geschäftsführer;
                Gesellschafter-Geschäftsführer mit beherrschendem Einfluss zählen in der Regel nicht)
              </label>
            </p>
            {isAdmin && <button class="btn sm sec">Beträge für {year} speichern</button>}
          </form>
          <p class="small mut" style="margin-bottom:0">
            Hinterlegt: 2024 140 / 245 / 360 / 720 €, ab 2025 155 / 275 / 405 / 815 € (§ 160 Abs. 2 SGB IX).
            Unter 60 Arbeitsplätzen zählt nicht die Quote, sondern wie viele Plätze besetzt sind: 40–59 Plätze
            mit mindestens einer Person der erste Satz, darunter der zweite; unter 40 Plätzen der erste. Die
            Beträge werden regelmäßig angepasst – für jedes Jahr mit der Bekanntmachung bzw. IW-Elan
            abgleichen. Anzeige an die Agentur für Arbeit und Zahlung der Abgabe bis 31.03. des Folgejahres.
          </p>
        </div>
      </>,
    );
  });

  const yearBack = (b: Record<string, string | File>) =>
    `${BASE}?jahr=${yearOf(str(b, 'jahr') ?? undefined)}`;

  app.post(BASE, async (c) => {
    const b = (await c.req.parseBody()) as Record<string, string | File>;
    await saveDisability(sql, {
      id: str(b, 'id') ?? randomUUID(),
      employeeId: str(b, 'employee_id') ?? '',
      kind: str(b, 'kind') ?? '',
      gdb: Number(str(b, 'gdb')),
      validFrom: str(b, 'valid_from') ?? '',
      validTo: str(b, 'valid_to') || null,
      factor: Number(str(b, 'factor') ?? 1),
      under18Ok: str(b, 'under18_ok') === '1',
      note: str(b, 'note') || null,
      actor: c.get('actor'),
    });
    return back(c, yearBack(b), { ok: 'Eingetragen.' });
  });

  app.post(`${BASE}/:id{${UUID}}/loeschen`, async (c) => {
    const b = (await c.req.parseBody()) as Record<string, string | File>;
    await deleteDisability(sql, c.req.param('id'), c.get('actor'));
    return back(c, yearBack(b), { ok: 'Gelöscht.' });
  });

  app.post(`${BASE}/saetze`, async (c) => {
    if (c.get('user').role !== 'admin') throw new BusinessError('Nur Admin');
    const b = (await c.req.parseBody()) as Record<string, string | File>;
    const cents = (k: string) => {
      try {
        return Number(parseEuro(str(b, k) ?? ''));
      } catch {
        throw new BusinessError(`Betrag „${str(b, k) ?? ''}“ ist keine gültige Zahl`);
      }
    };
    await saveSbRates(
      sql,
      yearOf(str(b, 'jahr') ?? undefined),
      {
        r1: cents('r1'),
        r2: cents('r2'),
        r3: cents('r3'),
        r4: cents('r4'),
        zero40: cents('zero40'),
        zero60: cents('zero60'),
        countGf: str(b, 'count_gf') === '1',
      },
      c.get('actor'),
    );
    return back(c, yearBack(b), { ok: 'Beträge gespeichert.' });
  });

  const exportData = async (c: Context<AppEnv>) => {
    const year = yearOf(c.req.query('jahr'));
    return { year, ...(await sbYear(sql, year)) };
  };

  app.get(`${BASE}.pdf`, async (c) => {
    const { year, emps, result: r } = await exportData(c);
    const rows: PdfRow[] = monthRows(r).map((x) => x.map(String));
    rows.push({ section: 'Personen mit Schwerbehinderung/Gleichstellung (angerechnete Monate)' });
    for (const e of emps) {
      const cr = r.months.map((m) => m.persons.find((p) => p.id === e.id)?.credit ?? 0);
      const tot = cr.reduce((s, v) => s + v, 0);
      if (tot) rows.push([`${e.name} (${e.personnel_no})`, '', '', '', '', '', '', '', String(tot), '']);
    }
    const pdf = await renderTablePdf({
      title: `Schwerbehinderten-Pflichtplätze ${year}`,
      subtitle: `Ø Arbeitsplätze ${n2(r.avgPlaces)} · Ø Pflichtplätze ${n2(r.avgRequired)} · Ø besetzt ${n2(r.avgFilled)} · Quote ${pct(r.quota)} · unbesetzt im Jahr ${r.openMonths} · Ausgleichsabgabe ${euro(BigInt(r.levyCents))}${r.smallEmployer ? ' (Kleinbetrieb)' : ''} · Stand ${dateDe(todayBerlin())}`,
      columns: COLS.map((label, i) => ({
        label,
        width: i ? 70 : 170,
        align: i ? 'right' : 'left',
        wrap: true,
      })),
      rows,
      totals: [
        'Ø je Monat',
        '',
        '',
        '',
        '',
        '',
        n2(r.avgPlaces),
        n2(r.avgRequired),
        n2(r.avgFilled),
        String(r.openMonths),
      ],
      landscape: true,
      fontSize: 8,
      headerWrap: true,
      footnote:
        'Keine Arbeitsplätze: unter 18 Std./Woche, bis 8 Wochen, Ausbildung, Geschäftsführer (§ 156 Abs. 3, § 157 SGB IX). ' +
        'Pflichtplätze 5 % je Monat. Vertraulich – enthält Gesundheitsdaten (Art. 9 DSGVO).',
    });
    return c.body(pdf as unknown as ArrayBuffer, 200, {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="schwerbehinderung-${year}.pdf"`,
      'Cache-Control': 'private, no-store',
    });
  });

  app.get(`${BASE}.xlsx`, async (c) => {
    const { year, emps, result: r } = await exportData(c);
    const months = r.months.map((m) => MON[Number(m.month.slice(5)) - 1]!);
    const xlsx = writeXlsx([
      {
        name: 'Je Monat',
        title: [`Schwerbehinderten-Pflichtplätze ${year}`, `Stand ${dateDe(todayBerlin())}`],
        header: COLS,
        rows: monthRows(r).map((x) => x.map((v, i) => (i ? { n: Number(v), fmt: 'int' } : v)) as XlsxCell[]),
        footer: [
          [
            'Ø je Monat',
            null,
            null,
            null,
            null,
            null,
            { n: r.avgPlaces, fmt: 'd1' },
            { n: r.avgRequired, fmt: 'd1' },
            { n: r.avgFilled, fmt: 'd1' },
            { n: r.openMonths, fmt: 'int' },
          ],
          ['Beschäftigungsquote', { n: r.quota, fmt: 'pct' }],
          ['Ausgleichsabgabe', { n: r.levyCents / 100, fmt: 'eur' }],
        ],
      },
      {
        name: 'Je Mitarbeiter',
        header: ['Mitarbeiter/in', 'Pers.-Nr.', ...months, 'Monate gezählt', 'angerechnet (Pflichtplätze)'],
        rows: emps.map((e) => {
          const cells = r.months.map((m) => m.persons.find((p) => p.id === e.id));
          return [
            e.name,
            e.personnel_no,
            ...cells.map((p) =>
              !p
                ? ''
                : `${p.counts && p.reason === null ? '✓' : SHORT[p.reason!]}${p.credit ? ` ★${p.credit}` : ''}`,
            ),
            { n: cells.filter((p) => p?.counts).length, fmt: 'int' },
            { n: cells.reduce((s, p) => s + (p?.credit ?? 0), 0), fmt: 'int' },
          ] as XlsxCell[];
        }),
      },
    ]);
    return c.body(xlsx as unknown as ArrayBuffer, 200, {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="schwerbehinderung-${year}.xlsx"`,
      'Cache-Control': 'private, no-store',
    });
  });
}
