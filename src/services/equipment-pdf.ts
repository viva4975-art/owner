import type { Sql } from '../db/client.js';
import { formatDateDe, todayBerlin } from '../domain/invoice/calc.js';
import { type Cents, formatEuro } from '../domain/money/money.js';
import { FormDoc } from '../pdf/form-doc.js';
import { BusinessError } from './errors.js';
import { holdings } from './handovers.js';
import { PFLICHTEN, heldKeys } from './key-protocol-pdf.js';
import { companyCity } from './masterdata.js';

/*
 * Bestätigungen zum Unterschreiben aus dem aktuellen Stand (Ahmed 01.12.: „Arbeitskleidung, Schlüssel und so als PDF
 * druckbar – nicht Entwurf/Buchung, sondern das PDF, das unterschrieben werden kann“). Es wird nichts gebucht und
 * nichts gespeichert; die unterschriebene Fassung kommt als Scan in die Personalakte.
 */

export type EquipmentPart = 'kleidung' | 'schluessel' | 'alles';

const KLEIDUNG_PFLICHTEN = [
  'Die Arbeitskleidung ist bei der Arbeit zu tragen, pfleglich zu behandeln und sauber zu halten.',
  'Beschädigung oder Verlust unverzüglich der Objektleitung bzw. dem Büro melden.',
  'Bei Beendigung des Arbeitsverhältnisses ist die Arbeitskleidung vollständig und gereinigt zurückzugeben.',
  'Persönliche Schutzausrüstung (PSA) wird kostenlos gestellt (§ 3 Abs. 3 ArbSchG).',
];

export async function equipmentPdf(
  sql: Sql,
  employeeId: string,
  part: EquipmentPart,
  date?: string | null,
): Promise<{ pdf: Uint8Array; name: string }> {
  const [e] = await sql<{ name: string; personnel_no: string | null; last_name: string }[]>`
    select first_name || ' ' || last_name as name, personnel_no, last_name from app.employees where id = ${employeeId}`;
  if (!e) throw new BusinessError('Mitarbeiter nicht gefunden');
  const day = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : todayBerlin();
  const held = await holdings(sql, employeeId);
  const keys = part === 'kleidung' ? [] : await heldKeys(sql, employeeId);
  const clothing = part === 'schluessel' ? [] : held.clothing;
  const devices = part === 'alles' ? held.devices : [];
  if (!keys.length && !clothing.length && !devices.length)
    throw new BusinessError(
      part === 'kleidung'
        ? 'Laut App ist keine Arbeitskleidung ausgegeben.'
        : part === 'schluessel'
          ? 'Laut Schlüsselbuch hat die Person keine Schlüssel.'
          : 'Laut App ist nichts ausgegeben.',
    );

  const head =
    part === 'kleidung'
      ? 'Empfangsbestätigung Arbeitskleidung'
      : part === 'schluessel'
        ? 'Empfangsbestätigung Schlüssel'
        : 'Empfangsbestätigung Arbeitsmittel';
  const d = await FormDoc.create({
    title: `${head} ${e.name}`,
    sideRef: `${head} · ${e.name} · ${formatDateDe(day)}`,
    date: day,
    author: 'Viva-Deluxe Gebäudereinigung GmbH',
  });
  d.title(head);
  d.infoGrid([
    ['Mitarbeiter/in', e.name],
    ['Personal-Nr.', e.personnel_no ?? '–'],
    ['Stand', formatDateDe(day)],
  ]);

  if (clothing.length) {
    d.section('Arbeitskleidung');
    const total = clothing.reduce((a, k) => a + k.unit_price_cents * BigInt(k.qty), 0n);
    d.table(
      [
        { label: 'Nr.', width: 24 },
        { label: 'Artikel', width: 230 },
        { label: 'Größe', width: 70 },
        { label: 'Anzahl', width: 56, align: 'right' },
        { label: 'Wert', width: 118, align: 'right' },
      ],
      [
        ...clothing.map((k, n) => [
          String(n + 1),
          `${k.name}${k.is_ppe ? ' (PSA)' : ''}`,
          k.size || '–',
          String(k.qty),
          formatEuro((k.unit_price_cents * BigInt(k.qty)) as Cents),
        ]),
        {
          sum: ['', 'Summe', '', String(clothing.reduce((a, k) => a + k.qty, 0)), formatEuro(total as Cents)],
        },
      ],
    );
  }
  if (keys.length) {
    d.section('Schlüssel, Transponder und Codes');
    d.table(
      [
        { label: 'Nr.', width: 20 },
        { label: 'Objekt', width: 140 },
        { label: 'Art / Kennung', width: 150 },
        { label: 'Anzahl', width: 46, align: 'right' },
        { label: 'Schlüssel-Nr.', width: 80 },
        { label: 'seit', width: 62 },
      ],
      keys.map((k, n) => [
        String(n + 1),
        `${k.site_name} (${k.site_no})`,
        k.description,
        String(k.quantity),
        k.key_no,
        k.issued_at ? formatDateDe(k.issued_at) : '–',
      ]),
    );
  }
  if (devices.length) {
    d.section('Geräte');
    d.table(
      [
        { label: 'Nr.', width: 24 },
        { label: 'Gerät', width: 474 },
      ],
      devices.map((g, n) => [String(n + 1), g.label]),
    );
  }

  d.section('Pflichten');
  if (clothing.length) for (const t of KLEIDUNG_PFLICHTEN) d.para(`–  ${t}`, { size: 8.5 });
  if (keys.length) for (const t of PFLICHTEN) d.para(`–  ${t}`, { size: 8.5 });
  if (devices.length)
    d.para(
      '–  Geräte sind pfleglich zu behandeln, Schäden sofort zu melden und auf Aufforderung zurückzugeben.',
      {
        size: 8.5,
      },
    );
  d.para(
    'Mit der Unterschrift bestätigt der Mitarbeiter bzw. die Mitarbeiterin, die oben aufgeführten Gegenstände erhalten zu haben, und die Kenntnis der Pflichten.',
    { size: 8.5 },
  );
  d.signatures('Viva-Deluxe Gebäudereinigung GmbH', `Unterschrift ${e.name}`, {
    leftText: `${await companyCity(sql)}, den ${formatDateDe(day)}`,
    mark: 'right',
  });
  const file =
    part === 'kleidung' ? 'Arbeitskleidung' : part === 'schluessel' ? 'Schluessel' : 'Arbeitsmittel';
  return { pdf: await d.pdf.save(), name: `Empfangsbestaetigung_${file}_${e.last_name}_${day}.pdf` };
}
