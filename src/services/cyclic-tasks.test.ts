import { describe, expect, it } from 'vitest';
import { cyclicDates } from './cyclic-tasks.js';

const rule = { weekday: 5, nth: 1, skipSchool: false, skipMonths: [] as number[] };

describe('Zyklische Arbeiten – Termine', () => {
  it('erster Freitag im Monat', () => {
    const d = cyclicDates(rule, '2026-07', 3);
    expect(d.map((x) => x.date)).toEqual(['2026-07-03', '2026-08-07', '2026-09-04']);
  });
  it('Feiertag → eine Woche später (Karfreitag 03.04.2026)', () => {
    const [a] = cyclicDates(rule, '2026-04', 1);
    expect(a!.date).toBe('2026-04-10');
    expect(a!.note).toMatch(/verschoben/);
  });
  it('Schulferien: August entfällt, September nach den Ferien (wie Gräfelfing 18.09.2026)', () => {
    const d = cyclicDates({ ...rule, skipSchool: true }, '2026-06', 4);
    expect(d.map((x) => x.date)).toEqual(['2026-06-12', '2026-07-03', null, '2026-09-18']);
  });
  it('Monate ohne Termin, letzter Freitag (Karfreitag 26.03.2027 → eine Woche früher)', () => {
    const d = cyclicDates({ ...rule, nth: 5, skipMonths: [2] }, '2027-01', 3);
    expect(d.map((x) => x.date)).toEqual(['2027-01-29', '2027-03-19']);
  });
  it('Schließzeit am Objekt', () => {
    const [a] = cyclicDates(rule, '2026-07', 1, { closures: [{ f: '2026-07-01', t: '2026-07-05' }] });
    expect(a!.date).toBe('2026-07-10');
  });
});
