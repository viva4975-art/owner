import fontkit from '@pdf-lib/fontkit';
import { Duplex, PDFDocument, type PDFFont, type PDFPage, type RGB, rgb } from '@cantoo/pdf-lib';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { isoWeekOf } from '../domain/invoice/calc.js';
import { addDays, holidaysBavaria, isoWeekday, mondayOf } from '../domain/time/holidays.js';
import { SCHOOL_HOLIDAYS_BY, bussUndBettag, schoolHoliday } from '../domain/time/school-holidays.js';
import { embedUiFonts } from './fonts.js';

/*
 * Urlaubsplanung zum Ankreuzen (Ahmed 29.12., nach seiner Vorlage „Urlaubsplanung 2027 – Bayern“): je Mitarbeiter/in
 * genau eine Seite A4 hoch mit Logo, zwölf Monate mit Kästchen je Arbeitstag, Feiertage und Schulferien Bayern.
 */

const LOGO = fileURLToPath(new URL('../../assets/web/logo-transparent.png', import.meta.url));
const W = 595.28;
const H = 841.89;
const M = 28;
const INK = rgb(0.1, 0.09, 0.1);
const GREY = rgb(0.42, 0.4, 0.42);
const HAIR = rgb(0.8, 0.79, 0.8);
const WEEKEND = rgb(0.925, 0.92, 0.925);
const BRD = rgb(0x5a / 255, 0x0e / 255, 0x27 / 255);
const SCHOOL = rgb(0.965, 0.85, 0.88);
const HEAD = rgb(0.965, 0.955, 0.96);
const WHITE = rgb(1, 1, 1);

const MONTHS = 'Januar Februar März April Mai Juni Juli August September Oktober November Dezember'.split(
  ' ',
);
const WD = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

export interface LeavePlanPerson {
  /** „Nachname, Vorname“; leer = Linie zum Eintragen (Blanko-Vorlage) */
  name: string;
  personnelNo: string;
  sites: string[];
  /** Objektleitung(en), bei der der Zettel abgegeben wird */
  manager: string;
  /** Urlaubsanspruch in Tagen; null = Linie */
  entitlement: number | null;
  /** Wochentage am Wochenende (6, 7) mit Einsatz – bekommen auch ein Kästchen */
  weekendDays?: number[];
}

export const BLANK_PERSON: LeavePlanPerson = {
  name: '',
  personnelNo: '',
  sites: [],
  manager: '',
  entitlement: null,
};

const de = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.`;

/** Fußtexte: Feiertage und Ferien des Jahres (Ferien über den Jahreswechsel mit Hinweis). */
export function leavePlanNotes(year: number): { holidays: string; school: string } {
  const a = `${year}-01-01`;
  const z = `${year}-12-31`;
  const school = SCHOOL_HOLIDAYS_BY.filter((f) => f.from <= z && f.to >= a).map((f) => {
    const name = f.name.replace(/ \d{4}$/, '');
    if (f.from < a) return `bis ${de(f.to)} ${name}`;
    if (f.to > z) return `ab ${de(f.from)} ${name} (bis ${de(f.to)}${f.to.slice(0, 4)})`;
    return `${de(f.from)}–${de(f.to)} ${name}`;
  });
  return {
    holidays: [...holidaysBavaria(year)].map(([d, n]) => `${de(d)} ${n}`).join(' · '),
    school: school.length
      ? `${school.join(' · ')} · ${de(bussUndBettag(year))} Buß- und Bettag (schulfrei)`
      : 'Termine liegen noch nicht vor',
  };
}

export async function renderLeavePlanPdf(p: {
  year: number;
  people: LeavePlanPerson[];
  /** Abgabe bis (JJJJ-MM-TT), leer = Linie */
  due?: string | null;
  company: string;
}): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const { regular, bold } = await embedUiFonts(pdf);
  const logo = await pdf.embedPng(await readFile(LOGO));
  pdf.setTitle(`Urlaubsplanung ${p.year}`);
  pdf.setAuthor(p.company);
  pdf.setLanguage('de-DE');
  pdf.setCreator('Viva-Deluxe Betriebs-App');
  // je Person ein eigenes Blatt – Druckdialog auf einseitig vorbelegen
  pdf.catalog.getOrCreateViewerPreferences().setDuplex(Duplex.Simplex);

  const hol = holidaysBavaria(p.year);
  const notes = leavePlanNotes(p.year);
  const busstag = bussUndBettag(p.year);

  for (const person of p.people) {
    const pg: PDFPage = pdf.addPage([W, H]);
    const text = (t: string, x: number, y: number, size: number, f: PDFFont = regular, color: RGB = INK) =>
      pg.drawText(t, { x, y: H - y, size, font: f, color });
    const center = (t: string, x: number, w: number, y: number, size: number, f: PDFFont, color: RGB) =>
      text(t, x + (w - f.widthOfTextAtSize(t, size)) / 2, y, size, f, color);
    const line = (x1: number, y1: number, x2: number, y2: number, t = 0.5, color: RGB = INK) =>
      pg.drawLine({ start: { x: x1, y: H - y1 }, end: { x: x2, y: H - y2 }, thickness: t, color });
    const rect = (x: number, y: number, w: number, h: number, color?: RGB, border?: RGB, bw = 0.5) =>
      pg.drawRectangle({
        x,
        y: H - y - h,
        width: w,
        height: h,
        ...(color ? { color } : {}),
        ...(border ? { borderColor: border, borderWidth: bw } : {}),
      });
    const fit = (t: string, f: PDFFont, size: number, max: number) => {
      if (f.widthOfTextAtSize(t, size) <= max) return t;
      let s = t;
      while (s.length > 1 && f.widthOfTextAtSize(`${s}…`, size) > max) s = s.slice(0, -1);
      return `${s.trimEnd()}…`;
    };
    const wrap = (t: string, size: number, max: number) => {
      const out: string[] = [];
      let cur = '';
      for (const w of t.split(' ')) {
        const n = cur ? `${cur} ${w}` : w;
        if (cur && regular.widthOfTextAtSize(n, size) > max) {
          out.push(cur);
          cur = w;
        } else cur = n;
      }
      return [...out, cur];
    };

    // Kopf
    const lh = 40;
    const lw = (logo.width / logo.height) * lh;
    pg.drawImage(logo, { x: W - M - lw, y: H - 22 - lh, width: lw, height: lh });
    text(`Urlaubsplanung ${p.year}`, M, 42, 20, bold);
    text(
      'Bitte die gewünschten Urlaubstage ankreuzen und bei der Objektleitung abgeben.',
      M,
      57,
      8.6,
      regular,
      GREY,
    );
    line(M, 68, W - M, 68, 1.4, BRD);

    // Angaben: zwei Zeilen
    const boxY = 76;
    const rowH = 27;
    rect(M, boxY, W - 2 * M, rowH * 2, HEAD, HAIR);
    line(M, boxY + rowH, W - M, boxY + rowH, 0.5, HAIR);
    const field = (label: string, value: string, x: number, w: number, row: number) => {
      const y = boxY + row * rowH;
      text(label.toUpperCase(), x + 7, y + 9.5, 5.8, bold, GREY);
      if (value) text(fit(value, bold, 9.6, w - 12), x + 7, y + 21.5, 9.6, bold);
      else line(x + 7, y + 22, x + w - 8, y + 22, 0.5, GREY);
      if (x > M) line(x, y, x, y + rowH, 0.5, HAIR);
    };
    const IW = W - 2 * M;
    const col = (a: number) => M + IW * a;
    field('Mitarbeiter/in', person.name, M, IW * 0.44, 0);
    field('Personal-Nr.', person.personnelNo, col(0.44), IW * 0.16, 0);
    field(
      'Urlaubsanspruch',
      person.entitlement == null ? '' : `${String(person.entitlement).replace('.', ',')} Tage`,
      col(0.6),
      IW * 0.2,
      0,
    );
    field('Angekreuzt (Tage)', '', col(0.8), IW * 0.2, 0);
    field('Objekt', person.sites.join(', '), M, IW * 0.44, 1);
    field('Objektleitung', person.manager, col(0.44), IW * 0.36, 1);
    field('Abgabe bis', p.due ? `${de(p.due)}${p.due.slice(0, 4)}` : '', col(0.8), IW * 0.2, 1);

    // Zwölf Monate 3 × 4
    const top = boxY + rowH * 2 + 10;
    const bottom = 712;
    const gx = 9;
    const gy = 8;
    const mw = (IW - 2 * gx) / 3;
    const mh = (bottom - top - 3 * gy) / 4;
    const kw = 17;
    const cw = (mw - kw) / 7;
    const ch = (mh - 26) / 6;
    for (let m = 0; m < 12; m++) {
      const x0 = M + (m % 3) * (mw + gx);
      const y0 = top + Math.floor(m / 3) * (mh + gy);
      const mm = `${p.year}-${String(m + 1).padStart(2, '0')}`;
      rect(x0, y0, mw, 15, HEAD);
      center(MONTHS[m]!, x0, mw, y0 + 11, 9.2, bold, BRD);
      center('KW', x0, kw, y0 + 23, 5.6, regular, GREY);
      WD.forEach((d, i) => center(d, x0 + kw + i * cw, cw, y0 + 23, 6.2, bold, i > 4 ? GREY : INK));
      const grid = y0 + 26;
      let mon = mondayOf(`${mm}-01`);
      for (let r = 0; r < 6; r++, mon = addDays(mon, 7)) {
        const y = grid + r * ch;
        const week = Array.from({ length: 7 }, (_, i) => addDays(mon, i));
        // leere sechste Woche: ohne KW-Nummer (in der Vorlage standen dort Wochen des Folgemonats)
        if (week.some((d) => d.startsWith(mm)))
          center(String(isoWeekOf(mon).week), x0, kw, y + ch / 2 + 2, 5.8, regular, GREY);
        week.forEach((date, i) => {
          if (!date.startsWith(mm)) return;
          const x = x0 + kw + i * cw;
          const h = hol.has(date);
          const school = !!schoolHoliday(date) || date === busstag;
          const we = isoWeekday(date) >= 6;
          const fill = h ? BRD : school ? SCHOOL : we ? WEEKEND : undefined;
          if (fill) rect(x, y, cw, ch, fill);
          const mark = !h && (!we || (person.weekendDays ?? []).includes(isoWeekday(date)));
          const dayNo = String(Number(date.slice(8)));
          center(dayNo, x, cw, y + 8.2, 7.4, h ? bold : regular, h ? WHITE : we && !mark ? GREY : INK);
          if (mark) {
            const b = Math.min(ch - 12.2, 8);
            rect(x + (cw - b) / 2, y + 10.2, b, b, WHITE, INK, 0.6);
          }
        });
      }
      for (let r = 0; r <= 6; r++) line(x0, grid + r * ch, x0 + mw, grid + r * ch, 0.35, HAIR);
      for (let i = 0; i <= 6; i++) line(x0 + kw + i * cw, grid, x0 + kw + i * cw, grid + 6 * ch, 0.35, HAIR);
      rect(x0, y0, mw, mh, undefined, rgb(0.6, 0.58, 0.6), 0.6);
    }

    // Legende
    let lx = M;
    const ly = 725;
    const legend: [string, RGB, RGB][] = [
      ['Gesetzlicher Feiertag', BRD, BRD],
      ['Schulferien / schulfrei (Bayern)', SCHOOL, HAIR],
      ['Wochenende', WEEKEND, HAIR],
      ['Urlaubswunsch ankreuzen (X)', WHITE, INK],
    ];
    for (const [t, c, b] of legend) {
      rect(lx, ly - 7, 8, 8, c, b, 0.6);
      text(t, lx + 12, ly, 7.4);
      lx += 12 + regular.widthOfTextAtSize(t, 7.4) + 18;
    }
    let ny = ly + 12;
    for (const [label, t] of [
      ['Feiertage', notes.holidays],
      ['Schulferien', notes.school],
    ] as const)
      for (const [i, l] of wrap(`${label}: ${t}`, 6, IW - 6).entries()) {
        const head = `${label}:`;
        if (i === 0) {
          text(head, M, ny, 6, bold, INK);
          text(l.slice(head.length + 1), M + bold.widthOfTextAtSize(head, 6) + 3, ny, 6, regular, GREY);
        } else text(l, M, ny, 6, regular, GREY);
        ny += 7.8;
      }
    text(
      'Die Planung ist ein Wunsch. Der Urlaub gilt erst, wenn er genehmigt ist.',
      M,
      ny + 1,
      6.4,
      bold,
      INK,
    );

    // Unterschriften
    const sw = (IW - 2 * 16) / 3;
    [
      'Datum, Unterschrift Mitarbeiter/in',
      'Datum, genehmigt (Objektleitung)',
      'Bemerkungen / Vertretung',
    ].forEach((t, i) => {
      const x = M + i * (sw + 16);
      line(x, 810, x + sw, 810, 0.6);
      text(t, x, 819, 6.8, regular, GREY);
    });
  }
  return pdf.save();
}
