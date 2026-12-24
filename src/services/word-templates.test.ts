import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { categoryFor, docxText, fillDocx, fillXml, nameFromFile, placeholdersOf } from './word-templates.js';

const para = (...runs: string[]) =>
  `<w:p><w:pPr/>${runs.map((r, i) => `<w:r><w:rPr>${i === 0 ? '<w:b/>' : ''}</w:rPr><w:t>${r}</w:t></w:r>`).join('')}</w:p>`;

describe('Word-Vorlagen: Platzhalter', () => {
  it('ersetzt auch über mehrere Läufe zerteilte Platzhalter und behält die Formatierung', () => {
    const missing = new Set<string>();
    const xml = para('Sehr geehrte/r ${Mitar', 'beiter.Vorname} ${Mitarbeiter.Nachname}, ', 'Nr. ${X.Y}');
    const out = fillXml(
      xml,
      (k) => ({ 'Mitarbeiter.Vorname': 'Ana', 'Mitarbeiter.Nachname': 'Ö & Co' })[k] ?? null,
      missing,
    );
    const text = out.replace(/<[^>]+>/g, '');
    expect(text).toBe('Sehr geehrte/r Ana Ö &amp; Co, Nr. __________');
    expect([...missing]).toEqual(['X.Y']);
    expect(out).toContain('<w:b/>'); // Formatierung bleibt
  });

  it('füllt eine .docx (Dokument + Kopfzeile) und listet Platzhalter', () => {
    const docx = zipSync({
      '[Content_Types].xml': strToU8('<Types/>'),
      'word/document.xml': strToU8(
        `<w:document><w:body>${para('${Mitarbeiter.Personalnummer}')}</w:body></w:document>`,
      ),
      'word/header1.xml': strToU8(`<w:hdr>${para('${Dokument.Datum}')}</w:hdr>`),
    });
    expect(placeholdersOf(docx)).toEqual(['Dokument.Datum', 'Mitarbeiter.Personalnummer']);
    const { data, missing } = fillDocx(docx, (k) =>
      k === 'Mitarbeiter.Personalnummer' ? '1004' : '07.10.2026',
    );
    const files = unzipSync(data);
    expect(strFromU8(files['word/document.xml']!)).toContain('>1004<');
    expect(strFromU8(files['word/header1.xml']!)).toContain('>07.10.2026<');
    expect(missing).toEqual([]);
  });

  it('Name und Kategorie aus dem Dateinamen', () => {
    expect(nameFromFile('01_Vorlagen_Mitarbeiter/VD-AV-2026-V2_Arbeitsvertrag-Reinigungskraft.docx')).toEqual(
      {
        code: 'VD-AV-2026-V2',
        name: 'Arbeitsvertrag Reinigungskraft',
      },
    );
    expect(nameFromFile('VD-KUE-FG-2026-V2_Kuendigung-fristgerecht.docx').name).toBe(
      'Kündigung fristgerecht',
    );
    expect(categoryFor('VD-KUE-FG-2026-V2', 'Kündigung fristgerecht', 'mitarbeiter')).toBe('Arbeitsvertrag');
    expect(categoryFor('VD-ZV-Vorarbeiter-2026-V1', 'Vorarbeiter', 'mitarbeiter')).toBe('Arbeitsvertrag');
    expect(categoryFor('VD-NU-TK-2026-V2', 'Tankkarte', 'mitarbeiter')).toBe('Arbeitsvertrag');
    expect(categoryFor('VD-AVMJ-2026-V2', 'Arbeitsvertrag Minijob', 'mitarbeiter')).toBe('Arbeitsvertrag');
  });
});

describe('docxText (Unterweisung aus Word-Vorlage als PDF)', () => {
  it('liest Absätze und Tabellenzellen, Sonderzeichen entschlüsselt', () => {
    const docx = zipSync({
      'word/document.xml': strToU8(
        '<w:document><w:body><w:p><w:r><w:t>Unterweisung &amp; Belehrung</w:t></w:r></w:p>' +
          '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Gefahr</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Maßnahme</w:t></w:r></w:p></w:tc></w:tr></w:tbl>' +
          '<w:p></w:p><w:p><w:r><w:t xml:space="preserve">Ende </w:t></w:r></w:p></w:body></w:document>',
      ),
    });
    const t = docxText(docx);
    expect(t[0]).toBe('Unterweisung & Belehrung');
    expect(t.join('|')).toContain('Gefahr');
    expect(t.at(-1)).toBe('Ende');
  });
});

describe('replaceOldAddress', () => {
  it('ersetzt alte Anschrift auch über mehrere Läufe, Fax entfällt', async () => {
    const { replaceOldAddress } = await import('./word-templates.js');
    const xml =
      '<w:p><w:r><w:t>Würmtal</w:t></w:r><w:r><w:t>str. 10 · 81375 München · Tel. 089 63855496 · Fax 089 99753096</w:t></w:r></w:p>';
    const out = replaceOldAddress(xml, {
      street: 'Landsberger Str. 18',
      postalCode: '82205',
      city: 'Gilching',
      phone: '+49 8105 774383-0',
    });
    const text = [...out.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('');
    expect(text).toBe('Landsberger Str. 18 · 82205 Gilching · Tel. 08105 774383-0');
  });
});

describe('replaceOldAddress – andere Schreibweisen', () => {
  const co = {
    street: 'Landsberger Str. 18',
    postalCode: '82205',
    city: 'Gilching',
    phone: '+49 8105 774383-0',
  };
  const text = (x: string) => [...x.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('');
  it('Telefon mit Schrägstrich/Leerzeichen, Straße ausgeschrieben, Wort über Läufe geteilt', async () => {
    const { replaceOldAddress } = await import('./word-templates.js');
    const xml =
      '<w:p><w:r><w:t>WÜRM</w:t></w:r><w:r><w:t>TALSTRASSE 10, 8137</w:t></w:r><w:r><w:t>5 München</w:t></w:r></w:p>' +
      '<w:p><w:r><w:t>Telefon: 089/638 554-96, Telefax: +49 (0)89 99 75 30 96</w:t></w:r></w:p>';
    expect(text(replaceOldAddress(xml, co))).toBe(
      'Landsberger Str. 18, 82205 GilchingTelefon: 08105 774383-0',
    );
  });
  it('„München, den …“ wird Ort der Firma, Amtsgericht München bleibt', async () => {
    const { replaceOldPlace } = await import('./word-templates.js');
    const xml =
      '<w:p><w:r><w:t>München, den 24.12.2026</w:t></w:r></w:p><w:p><w:r><w:t>Amtsgericht München, HRB 262567</w:t></w:r></w:p>';
    expect(text(replaceOldPlace(xml, 'Gilching'))).toBe(
      'Gilching, den 24.12.2026Amtsgericht München, HRB 262567',
    );
  });
});
