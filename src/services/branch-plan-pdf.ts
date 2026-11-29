/**
 * Aufbauplan einer Niederlassung als PDF (Ahmed 29.11.2026: „mach mir einen pdf Plan“, Reihenfolge wie ein Konzern).
 * Inhalt: Stand heute, Grundsätze der Reihenfolge, Phasen nach Vertragsumsatz, 100-Tage-Plan (angelegte Schritte
 * oder – solange keiner angelegt ist – die Standard-Liste ab heute), Wochen-Kennzahlen.
 */
import type { Sql } from '../db/client.js';
import { addDays, formatDateDe, todayBerlin } from '../domain/invoice/calc.js';
import { type Cents, formatEuro } from '../domain/money/money.js';
import { FormDoc } from '../pdf/form-doc.js';
import {
  BRANCH_PHASES,
  branchStats,
  DEFAULT_PLAN,
  listBranches,
  listPlan,
  phaseOf,
  PLAN_PRINCIPLES,
} from './branches.js';
import { getSeller } from './masterdata.js';

const eur = (c: number) => formatEuro(BigInt(Math.round(c)) as Cents);
const eurK = (c: number) => (c >= 100_000_000 ? '' : `${Math.round(c / 100_000)} T€`);

export async function branchPlanPdf(sql: Sql, branchId: string) {
  const b = (await listBranches(sql, { all: true })).find((x) => x.id === branchId);
  if (!b) return null;
  const [s, saved, seller] = await Promise.all([branchStats(sql, b.id), listPlan(sql, b.id), getSeller(sql)]);
  const today = todayBerlin();
  const ph = phaseOf(s.monthly_cents);
  const plan = saved.length
    ? saved.map((p) => ({
        phase: p.phase,
        title: p.title,
        due: p.due_on,
        owner: p.owner ?? '',
        done: p.done_at ? 'erledigt' : '',
      }))
    : DEFAULT_PLAN.map((p) => ({
        phase: p.phase,
        title: p.title,
        due: addDays(today, p.days),
        owner: '',
        done: '',
      }));

  const d = await FormDoc.create({
    title: `Aufbauplan Niederlassung ${b.name}`,
    sideRef: `Aufbauplan Niederlassung ${b.name} · Stand ${formatDateDe(today)}`,
    date: today,
    author: seller.legalName,
    plain: true,
    pageNumbers: true,
  });
  d.title(`Aufbauplan Niederlassung ${b.name}`, `Stand ${formatDateDe(today)}`);
  d.para(
    `${seller.legalName} · ${[b.street, [b.postal_code, b.city].filter(Boolean).join(' ')].filter(Boolean).join(', ')}`,
    { size: 9 },
  );
  d.tiles([
    {
      label: 'Vertragsumsatz / Monat',
      value: eur(s.monthly_cents),
      sub: 'laufende Leistungen',
      accent: true,
    },
    { label: 'Kunden · Objekte', value: `${s.customers} · ${s.sites}` },
    { label: 'Mitarbeitende', value: String(s.employees) },
    { label: 'Akquise offen', value: String(s.prospects_open), sub: `${s.offers_open} Angebote offen` },
  ]);
  d.para(`Aktuelle Phase: ${ph.no} – ${ph.name} (${ph.goal})`, { bold: true, size: 9.5 });

  d.section('Reihenfolge wie im Konzern');
  d.para(
    'Kurz: Erst die verantwortliche Person vor Ort, dann verkaufen, Personal erst mit Auftrag einstellen. ' +
      'So entstehen keine Lohnkosten ohne Umsatz, und die ersten Objekte laufen sauber – sie sind die Referenz für alles Weitere. ' +
      'Kaltakquise an Firmen nur im Rahmen von § 7 UWG (keine Werbe-Mails ohne Einwilligung).',
    { size: 9.3 },
  );
  for (const p of PLAN_PRINCIPLES) {
    d.para(p.title, { bold: true, size: 9.3 });
    d.para(p.text, { size: 8.8, indent: 10 });
  }

  d.section('Phasen nach Vertragsumsatz');
  d.table(
    [
      { label: 'Phase', width: 110 },
      { label: 'Vertragsumsatz / Monat', width: 120 },
      { label: 'Ziel / was dazukommt', width: 268 },
    ],
    BRANCH_PHASES.map((p) => [
      `${p.no} ${p.name}${p.no === ph.no ? ' (jetzt)' : ''}`,
      p.to === Infinity ? `ab ${eurK(p.from)}` : `${eurK(p.from) || '0 T€'} – ${eurK(p.to)}`,
      p.goal,
    ]),
    { size: 8.6 },
  );

  d.section('100-Tage-Plan');
  if (!saved.length)
    d.muted(
      'Vorschlag ab heute – in der App unter Verwaltung → Niederlassungen „100-Tage-Plan anlegen“ übernehmen.',
    );
  const groups = new Map<string, typeof plan>();
  for (const it of plan) groups.set(it.phase, [...(groups.get(it.phase) ?? []), it]);
  const rows: (string[] | { group: string })[] = [];
  let n = 0;
  for (const [g, items] of groups) {
    rows.push({ group: g });
    for (const it of items)
      rows.push([String(++n), it.title, it.due ? formatDateDe(it.due) : '', it.owner, it.done || '☐']);
  }
  d.table(
    [
      { label: 'Nr.', width: 24 },
      { label: 'Schritt', width: 300 },
      { label: 'Bis', width: 58 },
      { label: 'Zuständig', width: 66 },
      { label: 'Erledigt', width: 50 },
    ],
    rows,
    { size: 8.3 },
  );

  d.section('Jede Woche prüfen (Montag)');
  d.table(
    [
      { label: 'Kennzahl', width: 200 },
      { label: 'Ziel', width: 150 },
      { label: 'Wo in der App', width: 148 },
    ],
    [
      ['Neue Kontakte / Besichtigungen', '10 / 3 je Woche', 'Kunden → Akquise (Region Stuttgart)'],
      ['Abgegebene Angebote', '2 je Woche, binnen 48 Std.', 'Kunden → Angebote'],
      ['Zuschlagsquote', 'mind. 25 %', 'Angebote → Statistik'],
      ['Deckungsbeitrag je Objekt', 'wie München oder besser', 'Auswertungen → Nachkalkulation'],
      ['Bewerberpool', '10 geeignete vor dem ersten Auftrag', 'Personal → Bewerber & Stellen'],
      ['Qualität', 'erste Kontrolle nach 2 Wochen', 'Objekt → Qualität'],
    ],
    { size: 8.4 },
  );
  return {
    pdf: await d.save(),
    filename: `Aufbauplan_Niederlassung_${b.name.replace(/[^\p{L}\p{N}]+/gu, '_')}_${today}.pdf`,
  };
}
