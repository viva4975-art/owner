import { describe, expect, it } from 'vitest';
import {
  applyFormFields,
  defaultBlanks,
  defaultBoxes,
  defaultCells,
  formFieldsOf,
  isWorkDaysBlank,
} from './word-form.js';

const box = (checked: boolean, attr = 'w:val') =>
  `<w:sdt><w:sdtPr><w14:checkbox><w14:checked ${attr}="${checked ? 1 : 0}"/><w14:checkedState w:val="2612"/></w14:checkbox></w:sdtPr><w:sdtContent><w:r><w:t>${checked ? '☒' : '☐'}</w:t></w:r></w:sdtContent></w:sdt>`;
const XML =
  `<w:body><w:p>${box(false)}<w:r><w:t xml:space="preserve">  keine Schwerbehinderung</w:t></w:r></w:p>` +
  `<w:p>${box(false, 'w14:val')}<w:r><w:t xml:space="preserve"> Schwerbehinderung, Grad: ______ %</w:t></w:r></w:p>` +
  `<w:p><w:r><w:t>☐ Vollzeit ☐ Teilzeit ☐ geringfügige Beschäftigung (Minijob)</w:t></w:r></w:p>` +
  `<w:p><w:r><w:t>☐ unbefristet ☐ befristet bis ________</w:t></w:r></w:p></w:body>`;

describe('Kästchen und Lücken in Word-Vorlagen', () => {
  it('erkennt Kontrollkästchen, ☐-Zeichen und Lücken mit Text daneben', () => {
    const f = formFieldsOf(XML);
    expect(f.map((x) => `${x.kind}:${x.label}`)).toEqual([
      'box:keine Schwerbehinderung',
      'box:Schwerbehinderung, Grad:',
      'blank:Schwerbehinderung, Grad:',
      'box:Vollzeit',
      'box:Teilzeit',
      'box:geringfügige Beschäftigung (Minijob)',
      'box:unbefristet',
      'box:befristet bis',
      'blank:befristet bis',
    ]);
    expect(f[2]!.before).toBe('Schwerbehinderung, Grad:');
  });

  it('kreuzt an, schreibt in Lücken und belegt aus Stammdaten vor', () => {
    const f = formFieldsOf(XML);
    const v = {
      'Mitarbeiter.Vorname': 'A',
      'Mitarbeiter.Beschäftigungsart': 'Teilzeit',
      'Mitarbeiter.Austrittsdatum': '31.12.2026',
    };
    const boxes = { ...defaultBoxes(f, v), 1: true };
    expect(boxes).toMatchObject({ 2: false, 3: true, 4: false, 5: false, 6: true });
    const blanks: Record<number, string> = { ...defaultBlanks(f, v), 0: '50' };
    expect(blanks[1]).toBe('31.12.2026');
    const out = applyFormFields(XML, boxes, blanks);
    expect(out).toContain('<w14:checked w14:val="1"/>');
    expect(out).toContain('Grad: 50 %');
    expect(out).toContain('☐ Vollzeit ☒ Teilzeit ☐ geringfügige');
    expect(out).toContain('☐ unbefristet ☒ befristet bis 31.12.2026');
    // erneut lesen: Zustand stimmt
    expect(
      formFieldsOf(out)
        .filter((x) => x.kind === 'box')
        .map((x) => x.checked),
    ).toEqual([false, true, false, true, false, false, true]);
  });
});

describe('leere Felder neben Beschriftungen (Ahmed 12.10.)', () => {
  const cell = (t: string) =>
    `<w:tc><w:p><w:pPr><w:rPr><w:b/></w:rPr></w:pPr>${t ? `<w:r><w:t>${t}</w:t></w:r>` : '<w:r><w:t xml:space="preserve"> </w:t></w:r>'}</w:p></w:tc>`;
  const xml =
    `<w:body><w:tbl><w:tr>${cell('Name')}${cell('')}${cell('IBAN')}${cell('')}</w:tr>` +
    `<w:tr>${cell('1')}${cell('')}</w:tr>` +
    `<w:tr>${cell('Eingang beim Arbeitgeber')}${cell('')}${cell('Beginn der Befreiung')}${cell('')}</w:tr></w:tbl>` +
    `<w:p><w:r><w:t xml:space="preserve">Ort, Datum:      </w:t></w:r></w:p></w:body>`;
  it('erkennt Zellen und „Ort, Datum:“, belegt sie aus den Stammdaten vor und füllt sie', () => {
    const f = formFieldsOf(xml).filter((x) => x.kind === 'cell');
    // laufende Nummern („1“) zählen nicht als Beschriftung
    expect(f.map((x) => x.label)).toEqual([
      'Name',
      'IBAN',
      'Eingang beim Arbeitgeber',
      'Beginn der Befreiung',
      'Ort, Datum',
    ]);
    const v = {
      'Mitarbeiter.Vorname': 'Anna',
      'Mitarbeiter.Nachname': 'Muster',
      'Mitarbeiter.IBAN': 'DE02 1203',
      'Mitarbeiter.Eintrittsdatum': '15.10.2026',
      'Dokument.Datum': '12.10.2026',
      'Dokument.Unterschriftsdatum': '12.10.2026',
    };
    const cells = defaultCells(f, v);
    // RV-Befreiung: ab Monat des Eingangs, frühestens ab Beschäftigungsbeginn
    expect(Object.values(cells)).toEqual([
      'Muster',
      'DE02 1203',
      '12.10.2026',
      '15.10.2026',
      'Gilching, 12.10.2026',
    ]);
    const out = applyFormFields(xml, {}, {}, cells);
    expect(out).toContain('<w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">Muster</w:t></w:r>');
    expect(out).toContain('Ort, Datum:</w:t></w:r><w:r><w:t xml:space="preserve"> Gilching, 12.10.2026</w:t>');
    // Felder sind danach nicht mehr leer → werden nicht noch einmal erkannt
    expect(formFieldsOf(out).filter((x) => x.kind === 'cell')).toHaveLength(0);
  });

  it('Kästchen in Tabellen: Text der Zelle rechts, Überschrift als Gruppe', () => {
    const box = (on: boolean) =>
      `<w:sdt><w:sdtPr><w14:checkbox><w14:checked w:val="${on ? 1 : 0}"/></w14:checkbox></w:sdtPr>` +
      `<w:sdtContent><w:r><w:t>${on ? '☒' : '☐'}</w:t></w:r></w:sdtContent></w:sdt>`;
    const row = (t: string) =>
      `<w:tr><w:tc><w:p>${box(true)}</w:p></w:tc><w:tc><w:p><w:r><w:t>${t}</w:t></w:r></w:p></w:tc></w:tr>`;
    const xml =
      '<w:body><w:p><w:r><w:rPr><w:b/><w:sz w:val="32"/></w:rPr><w:t>EMPFANGSBESTÄTIGUNG</w:t></w:r></w:p>' +
      '<w:p><w:r><w:rPr><w:b/><w:sz w:val="24"/></w:rPr><w:t>1  Vertragsunterlagen</w:t></w:r></w:p>' +
      `<w:tbl>${row('Arbeitsvertrag')}${row('Anlage 1')}</w:tbl></w:body>`;
    const f = formFieldsOf(xml).filter((x) => x.kind === 'box');
    expect(f.map((x) => x.label)).toEqual(['Arbeitsvertrag', 'Anlage 1']);
    expect(f[0]!.group).toBe('EMPFANGSBESTÄTIGUNG · 1 Vertragsunterlagen');
  });

  it('Unterweisung: Teile „für alle“ vorab angekreuzt, Zusatzmodule nicht', () => {
    const p = (t: string) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`;
    const xml =
      `<w:body>${p('☐ Erstunterweisung')}${p('Teil A – Gilt für alle')}${p('A1 Brandschutz')}` +
      `${p('☐ Fluchtwege gezeigt')}${p('Teil B – Objektspezifisch')}${p('☐ Besonderheiten: ______')}` +
      `${p('☐ Zutritt erklärt')}${p('Teil C – Zusatzmodule, nur bei zutreffender Tätigkeit')}${p('☐ Leitern')}</w:body>`;
    const f = formFieldsOf(xml);
    const boxes = defaultBoxes(f, {});
    const on = f.filter((x) => x.kind === 'box' && boxes[x.index]).map((x) => x.label);
    expect(on).toEqual(['Fluchtwege gezeigt', 'Zutritt erklärt']);
  });
  it('Arbeitsvertrag: Einwilligungen (Teil B) vorab, Schulobjekt aus den Objekten', () => {
    const p = (t: string) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`;
    const xml =
      `<w:body>${p('☐ ja, Einsatz in Schulobjekten – es gilt § 14')}${p('☐ nein – kein Einsatz in Schulobjekten; diese Anlage entfällt')}` +
      `${p('Teil A – Information nach Art. 13 DSGVO')}${p('Teil B – Freiwillige Einwilligungen')}${p('☐ Meine Mobilnummer darf weitergegeben werden.')}</w:body>`;
    const f = formFieldsOf(xml);
    const on = (v: Record<string, string>) => {
      const b = defaultBoxes(f, { 'Mitarbeiter.Vorname': 'A', ...v });
      return f.filter((x) => x.kind === 'box' && b[x.index]).map((x) => x.label.slice(0, 4));
    };
    expect(on({ 'Mitarbeiter.Schulobjekt': 'ja' })).toEqual(['ja, ', 'Mein']);
    expect(on({ 'Mitarbeiter.Schulobjekt': 'nein' })).toEqual(['nein', 'Mein']);
    expect(on({ 'Mitarbeiter.Schulobjekt': '' })).toEqual(['Mein']);
  });

  it('Kontrollkästchen: sichtbares Zeichen wird mitgezogen (Text mit Leerzeichen und Word-Symbol)', () => {
    const sdt = (inner: string) =>
      `<w:sdt><w:sdtPr><w14:checkbox><w14:checked w14:val="0"/></w14:checkbox></w:sdtPr><w:sdtContent>${inner}</w:sdtContent></w:sdt>`;
    const xml =
      `<w:body><w:p>${sdt('<w:r><w:t xml:space="preserve">☐ </w:t></w:r>')}<w:r><w:t>eins</w:t></w:r></w:p>` +
      `<w:p>${sdt('<w:r><w:sym w:font="Wingdings" w:char="F0A8"/></w:r>')}<w:r><w:t>zwei</w:t></w:r></w:p>` +
      `<w:p>${sdt('<w:r><w:sym w:font="MS Gothic" w:char="2610"/></w:r>')}<w:r><w:t>drei</w:t></w:r></w:p></w:body>`;
    const out = applyFormFields(xml, { 0: true, 1: true, 2: true }, {});
    expect(out).toContain('☒ </w:t>');
    expect(out).toContain('w:char="F0FE"');
    expect(out).toContain('w:char="2612"');
    expect(out.match(/w14:val="1"/g)?.length).toBe(3);
  });
});

describe('Arbeitstage im Arbeitsvertrag (Ahmed 06.11.)', () => {
  const blank = (before: string, label: string) => ({ kind: 'blank' as const, index: 0, before, label });
  it('erkennt die Lücke für die Arbeitstage, nicht Urlaub oder Stunden', () => {
    expect(isWorkDaysBlank(blank('Die Arbeitszeit verteilt sich auf', 'Arbeitstage pro Woche.'))).toBe(true);
    expect(isWorkDaysBlank(blank('Gearbeitet wird an', 'Tagen pro Woche'))).toBe(true);
    expect(isWorkDaysBlank(blank('Urlaub:', 'Arbeitstage im Jahr'))).toBe(false);
    expect(isWorkDaysBlank(blank('Wochenarbeitszeit:', 'Stunden'))).toBe(false);
    expect(
      defaultBlanks([blank('verteilt auf', 'Arbeitstage pro Woche')], { 'Mitarbeiter.Arbeitstage': '3' }),
    ).toEqual({
      0: '3',
    });
  });
});
