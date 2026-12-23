/**
 * Aufforderung zur Beantragung eines erweiterten Führungszeugnisses (§ 30a Abs. 2 BZRG; Ahmed 23.12.2026): schriftliche
 * Bestätigung des Arbeitgebers, die die Person bei der Meldebehörde bzw. im Online-Portal des Bundesamts für Justiz
 * vorlegt. Name, Geburtsdatum, Anschrift, Tätigkeit und Einsatzort aus den Stammdaten; Ausgabe PDF oder Word.
 */
import type { Sql } from '../db/client.js';
import { formatDateDe, todayBerlin } from '../domain/invoice/calc.js';
import { FormDoc } from '../pdf/form-doc.js';
import { BusinessError } from './errors.js';
import { getSeller } from './masterdata.js';
import { simpleCertDocx } from './simple-docx.js';

export const FZ_ACTIVITIES = [
  'Reinigungskraft',
  'Vorarbeiter',
  'Objektleiter',
  'Hausmeister',
  'Glasreiniger',
] as const;

/** Rechtsgrundlage nach § 30a Abs. 1 BZRG */
export const FZ_BASIS = [
  [
    'c',
    'Reinigung in Schule, Kita, Hort o. ä. – Kontakt zu Minderjährigen möglich (§ 30a Abs. 1 Nr. 2 Buchst. c BZRG)',
  ],
  [
    'a',
    'Einrichtung der Kinder- und Jugendhilfe – Prüfung nach § 72a SGB VIII (§ 30a Abs. 1 Nr. 2 Buchst. a BZRG)',
  ],
] as const;

export const FZ_COST = [
  ['erstattet', 'Gebühr erstatten wir gegen Vorlage des Belegs'],
  ['', 'keine Angabe zur Gebühr'],
] as const;

export interface PoliceCertInput {
  activity: string;
  /** Einsatzort / Objekt (frei, vorbelegt mit den Objekten der Person) */
  place: string;
  /** Kunde/Auftraggeber, der das Führungszeugnis verlangt (optional) */
  client: string;
  basis: string;
  cost: string;
  /** Vorlage beim Arbeitgeber bis (optional) */
  dueBy: string;
  city: string;
  date: string;
}

const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

/** Objekte der Person (laufende/künftige Einsätze, sonst Zuordnung), Schulen zuerst */
export async function policeCertSites(sql: Sql, employeeId: string, today = todayBerlin()) {
  return sql<{ id: string; label: string; school: boolean }[]>`
    select s.id, s.name || coalesce(' – ' || nullif(concat_ws(', ', s.street, nullif(concat_ws(' ', s.postal_code, s.city), '')), ''), '') as label,
           coalesce(s.school_closure, false) as school
      from app.sites s
     where s.active and (
           exists (select 1 from app.shift_plans p where p.site_id = s.id and p.employee_id = ${employeeId}
                     and (p.valid_until is null or p.valid_until >= ${today}::date))
        or exists (select 1 from app.employee_sites x where x.site_id = s.id and x.employee_id = ${employeeId}))
     order by coalesce(s.school_closure, false) desc, s.name`;
}

async function content(sql: Sql, employeeId: string, i: PoliceCertInput) {
  const [e] = await sql<
    {
      first_name: string;
      last_name: string;
      salutation: string | null;
      personnel_no: string;
      entry_date: string;
      birth_date: string | null;
      birth_place: string | null;
      street: string | null;
      postal_code: string | null;
      city: string | null;
    }[]
  >`select e.first_name, e.last_name, e.salutation, e.personnel_no, to_char(e.entry_date, 'YYYY-MM-DD') as entry_date,
           to_char(p.birth_date, 'YYYY-MM-DD') as birth_date, p.birth_place, p.street, p.postal_code, p.city
      from app.employees e left join app.employee_private p on p.employee_id = e.id where e.id = ${employeeId}`;
  if (!e) throw new BusinessError('Mitarbeiter nicht gefunden');
  if (!e.birth_date)
    throw new BusinessError(
      'Geburtsdatum fehlt in den Stammdaten – die Meldebehörde braucht es zur Zuordnung',
    );
  const activity = i.activity.trim();
  if (!activity) throw new BusinessError('Bitte die Tätigkeit angeben');
  const basis = FZ_BASIS.find(([k]) => k === i.basis) ?? FZ_BASIS[0];
  const seller = await getSeller(sql);
  const d = formatDateDe;
  const date = isDate(i.date) ? i.date : todayBerlin();
  const female = e.salutation === 'Frau';
  const male = e.salutation === 'Herr';
  const name = `${e.first_name} ${e.last_name}`;
  const fullName = `${female ? 'Frau ' : male ? 'Herr ' : ''}${name}`;
  const role = female && !/in$/.test(activity) && /er$/.test(activity) ? `${activity}in` : activity;
  const addr = [e.street, [e.postal_code, e.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  const future = e.entry_date > date;
  const place = i.place.trim();
  const client = i.client.trim();
  const law =
    basis[0] === 'a' ? '§ 30a Abs. 1 Nr. 2 Buchstabe a BZRG' : '§ 30a Abs. 1 Nr. 2 Buchstabe c BZRG';
  const paras = [
    `hiermit fordern wir ${fullName}, geboren am ${d(e.birth_date)}${e.birth_place ? ` in ${e.birth_place}` : ''}` +
      `${addr ? `, wohnhaft ${addr}` : ''}, auf, ein erweitertes Führungszeugnis nach § 30a des ` +
      'Bundeszentralregistergesetzes (BZRG) zu beantragen.',
    `${female ? 'Sie' : male ? 'Er' : 'Die Person'} ${future ? `wird ab dem ${d(e.entry_date)}` : `ist seit dem ${d(e.entry_date)}`} ` +
      `bei der ${seller.legalName} als ${role} beschäftigt` +
      (place ? ` und wird eingesetzt in: ${place}` : '') +
      '.' +
      (basis[0] === 'a'
        ? ' Die Tätigkeit erfolgt in einer Einrichtung der Kinder- und Jugendhilfe; das erweiterte Führungszeugnis wird ' +
          'für die Prüfung der persönlichen Eignung nach § 72a SGB VIII benötigt.'
        : ' Bei dieser Tätigkeit besteht die Möglichkeit, in vergleichbarer Weise wie bei Beaufsichtigung, Betreuung oder ' +
          'Erziehung Kontakt zu Minderjährigen aufzunehmen.') +
      (client
        ? ` Unser Auftraggeber (${client}) verlangt die Vorlage des erweiterten Führungszeugnisses.`
        : ''),
    `Wir bestätigen, dass die Voraussetzungen des ${law} vorliegen.`,
    'Das Führungszeugnis wird der antragstellenden Person zugesandt (Führungszeugnis zur Vorlage bei einer privaten ' +
      `Stelle). ${female ? 'Sie' : male ? 'Er' : 'Die Person'} legt es uns ` +
      (isDate(i.dueBy) ? `bis zum ${d(i.dueBy)} ` : '') +
      'im Original vor; wir nehmen Einsicht und vermerken nur Datum und Ergebnis.' +
      (i.cost === 'erstattet' ? ' Die Gebühr erstatten wir gegen Vorlage des Belegs.' : ''),
  ];
  const facts: [string, string][] = [
    ['Antragsteller/in', fullName],
    ['Geburtsdatum', `${d(e.birth_date)}${e.birth_place ? ` in ${e.birth_place}` : ''}`],
    ...(addr ? ([['Anschrift', addr]] as [string, string][]) : []),
    ['Personal-Nr.', e.personnel_no],
    ['Tätigkeit', role],
    ...(place ? ([['Einsatzort', place]] as [string, string][]) : []),
    ['Art', 'erweitert (§ 30a BZRG), zur Vorlage beim Arbeitgeber'],
    ['Rechtsgrundlage', law],
  ];
  return {
    seller,
    title: 'Erweitertes Führungszeugnis',
    subtitle: 'Aufforderung zur Beantragung (§ 30a Abs. 2 BZRG)',
    recipient: 'Meldebehörde / Bundesamt für Justiz',
    facts,
    paras,
    place: `${i.city.trim() || seller.city}, den ${d(date)}`,
    date,
    personnelNo: e.personnel_no,
    file: `Aufforderung_erweitertes_Fuehrungszeugnis_${e.personnel_no}_${name.replace(/[^\p{L}\p{N}]+/gu, '_')}`,
  };
}

export async function policeCertPdf(sql: Sql, employeeId: string, i: PoliceCertInput) {
  const k = await content(sql, employeeId, i);
  const doc = await FormDoc.create({
    title: `${k.title} – ${k.subtitle}`,
    sideRef: `VD-FZ Aufforderung erweitertes Führungszeugnis · ${k.personnelNo} · ${formatDateDe(k.date)}`,
    date: k.date,
    author: k.seller.legalName,
  });
  doc.title(k.title.toUpperCase(), '§ 30a BZRG');
  doc.placeDate(k.place);
  doc.para('Aufforderung zur Beantragung durch den Arbeitgeber (§ 30a Abs. 2 BZRG)', { size: 11, bold: true });
  doc.para(`Zur Vorlage bei: ${k.recipient}`, { size: 10, bold: true });
  doc.kvBox(k.facts.map(([key, v], n) => ({ k: key, v, strong: n === 0 })));
  doc.y += 4;
  doc.para('Sehr geehrte Damen und Herren,', { size: 10.5 });
  for (const p of k.paras) {
    doc.para(p, { size: 10.5 });
    doc.y += 4;
  }
  doc.y += 4;
  doc.para('Mit freundlichen Grüßen', { size: 10.5 });
  doc.signatures('Stempel und Unterschrift Arbeitgeber', '');
  return { pdf: await doc.save(), name: `${k.file}.pdf` };
}

export async function policeCertDocx(sql: Sql, employeeId: string, i: PoliceCertInput) {
  const k = await content(sql, employeeId, i);
  return { data: await simpleCertDocx(k), name: `${k.file}.docx` };
}
