import { PDFDocument } from '@cantoo/pdf-lib';
import { strToU8, zipSync } from 'fflate';
import { extractText, getDocumentProxy } from 'unpdf';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Sql } from '../db/client.js';
import { DEMO } from './seed.js';
import { buildFolderPdf, saveFolderArt, saveFolderInfo, savePackage } from './site-folder.js';
import { dbAvailable, freshDatabase, testDeps } from './testing.js';
import type { Deps } from './workflow.js';

const ok = await dbAvailable();
const tc = (t: string) => `<w:tc><w:p><w:r><w:t>${t}</w:t></w:r></w:p></w:tc>`;
const docx = (body: string) =>
  zipSync({
    'word/document.xml': strToU8(
      `<?xml version="1.0"?><w:document xmlns:w="w"><w:body>${body}</w:body></w:document>`,
    ),
  });

describe.skipIf(!ok)('Objektordner als ein PDF', () => {
  let sql: Sql;
  let deps: Deps;
  beforeAll(async () => {
    sql = await freshDatabase();
    deps = await testDeps(sql);
  });
  afterAll(async () => {
    await sql?.end();
  });

  it(
    'Deckblatt, Inhaltsverzeichnis, Vorlagen ausgefüllt, ohne Lücken, Unterschriften und Leerformulare',
    { timeout: 30_000 },
    async () => {
      const notruf = docx(
        `<w:p><w:r><w:rPr><w:sz w:val="32"/></w:rPr><w:t>Objektinformation</w:t></w:r></w:p>` +
          `<w:tbl><w:tr>${tc('Ersthelfer im Objekt')}${tc('____________')}</w:tr>` +
          `<w:tr>${tc('Ansprechpartner Kunde')}${tc('____________')}</w:tr>` +
          `<w:tr>${tc('Nächstes Krankenhaus')}${tc('____________')}</w:tr>` +
          `<w:tr>${tc('Brandmelderzentrale')}${tc('____________')}</w:tr></w:tbl>` +
          `<w:tbl><w:tr>${tc('')}${tc('')}</w:tr><w:tr>${tc('Datum, Objektleitung')}${tc('Datum, Geschäftsführung')}</w:tr></w:tbl>` +
          `<w:p><w:r><w:t>6  Kenntnisnahme</w:t></w:r></w:p>` +
          `<w:p><w:r><w:t xml:space="preserve">München, den </w:t></w:r><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> DATE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>13.08.2026</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>`,
      );
      const quelle = docx(`<w:p><w:r><w:t>Aus der Word-Quelle</w:t></w:r></w:p>`);
      const pkg = zipSync({
        'Paket/01_Aushang-Putzraum/B_Objektbezogen-ausfuellen/VD-AH-03_Objektinfo.docx': notruf,
        // erzeugt die App selbst (mit Piktogrammen) → aus dem Paket nicht doppelt
        'Paket/01_Aushang-Putzraum/B_Objektbezogen-ausfuellen/VD-AH-05_Hautschutzplan.docx': docx(
          `<w:p><w:r><w:t>Alter Hautschutzplan aus dem Paket</w:t></w:r></w:p>`,
        ),
        'Paket/01_Aushang-Putzraum/C_Word-Quellen/VD-AH-04_Putzraum.docx': quelle,
        'Paket/03_Objektunterlagen/VD-FB-03_Reklamationsmeldung.docx': docx(
          `<w:p><w:r><w:t>Leeres Reklamationsformular</w:t></w:r></w:p>`,
        ),
      });
      await savePackage(deps, pkg, 'paket.zip', 'test');
      await saveFolderInfo(
        sql,
        DEMO.siteSchool,
        {
          ersthelfer: 'Erna Erst',
          ansprechpartner: 'Hausmeister Maier',
          ansprechpartner_tel: '089 111',
          krankenhaus: 'Klinikum Großhadern',
        },
        'test',
      );
      const r = await buildFolderPdf(deps, DEMO.siteSchool);
      expect(r.name).toMatch(/^Objektordner_.*\.pdf$/);
      const sizes = (await PDFDocument.load(r.pdf.slice()))
        .getPages()
        .map((p) => p.getWidth() > p.getHeight());
      const doc = await getDocumentProxy(r.pdf);
      const { text } = await extractText(doc, { mergePages: false });
      const all = text.join('\n');
      expect(text[0]).toContain('OBJEKTORDNER');
      expect(text[1]).toContain('Inhalt');
      expect(text[1]).toContain('Objektinformation');
      // Aushänge aus der App mit Piktogrammen, Paket-Fassung nicht doppelt
      expect(text[1]).toContain('Notfall & Kontakte');
      expect(text[1]).toContain('Reinigungswagen pflegen und bestücken');
      expect(text[1]).toContain('Waschmaschine bedienen und pflegen');
      expect(all).not.toContain('Alter Hautschutzplan aus dem Paket');
      expect(all).toContain('Erna Erst');
      expect(all).toContain('Hausmeister Maier, 089 111');
      expect(all).not.toContain('13.08.2026');
      expect(all).toContain('Aus der Word-Quelle');
      expect(all).toContain('Klinikum Großhadern');
      // ohne Angabe: Zeile fällt weg statt Linie zum Ausfüllen; Unterschriften, Kenntnisnahme, Leerformulare weg
      expect(all).not.toContain('Brandmelderzentrale');
      expect(all).not.toContain('___');
      expect(all).not.toContain('Datum, Objektleitung');
      expect(all).not.toContain('Kenntnisnahme');
      expect(all).not.toContain('Leeres Reklamationsformular');
      expect(all).not.toContain('Stundennachweis');
      expect(all).toContain('Anwesenheitsliste');
      // Gefährdungsbeurteilung als eigener Abschnitt, Bausteine aus Leistungen/Objekt
      expect(text[1]).toContain('Gefährdungsbeurteilung');
      expect(all).toContain('Allgemeine Reinigungstätigkeiten');
      expect(all.replace(/\s+/g, ' ')).toContain('Schulen und Kindertagesstätten');
      expect(all).toContain('Wirksamkeitskontrolle noch nicht eingetragen');
      expect(all).not.toContain('Begehung am:');
      // Gefährdungsbeurteilung im Querformat, mit Mutterschutz-Beurteilung (§ 10 MuSchG); Ordner danach wieder hoch
      const firstQ = sizes.indexOf(true);
      expect(firstQ).toBeGreaterThan(0);
      expect(sizes.slice(firstQ).includes(false)).toBe(true);
      expect(all).toContain('Mutterschutz');
      if (process.env.GBU_OUT) {
        const { buildRiskAssessmentPdf } = await import('./risk-assessment.js');
        const { writeFile } = await import('node:fs/promises');
        await writeFile(process.env.GBU_OUT, (await buildRiskAssessmentPdf(deps, DEMO.siteSchool)).pdf);
      }
    },
  );

  it(
    'Objektordner Spülküche: eigene Aushänge, Gefährdungsbeurteilung Spüldienst, kein Vorlagenpaket',
    { timeout: 30_000 },
    async () => {
      await saveFolderArt(sql, DEMO.siteSchool, 'spuelkueche', 'test');
      // Angaben bleiben beim Speichern erhalten, die Ordner-Art auch
      await saveFolderInfo(sql, DEMO.siteSchool, { ansprechpartner: 'Küchenleitung Huber' }, 'test');
      const r = await buildFolderPdf(deps, DEMO.siteSchool);
      expect(r.name).toMatch(/^Objektordner_Spuelkueche_.*\.pdf$/);
      const { text } = await extractText(await getDocumentProxy(r.pdf), { mergePages: false });
      const all = text.join('\n');
      expect(text[0]).toContain('SPÜLKÜCHE');
      expect(text[1]).toContain('Aushänge in der Spülküche');
      expect(all).toContain('Spülmaschine bedienen und pflegen');
      expect(all).toContain('Leistungsbeschreibung Spüldienst');
      expect(all).toContain('§ 43');
      expect(all).toContain('Spüldienst in der Spülküche');
      expect(all).not.toContain('Allgemeine Reinigungstätigkeiten');
      expect(all).not.toContain('Reinigungswagen pflegen');
      expect(all).not.toContain('Aus der Word-Quelle');
      expect(all).toContain('Küchenleitung Huber');
      // Reinigung bleibt auf Wunsch weiter wählbar
      const rr = await buildFolderPdf(deps, DEMO.siteSchool, 'reinigung');
      expect(rr.name).toMatch(/^Objektordner_[^S]/);
      await saveFolderArt(sql, DEMO.siteSchool, 'reinigung', 'test');
    },
  );
});
