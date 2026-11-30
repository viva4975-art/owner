import { describe, expect, it } from 'vitest';
import { autoQuantity, countServiceWeeks, serviceLineText } from './calc.js';

describe('Abrechnung je Woche', () => {
  it('November 2026 = KW 45–48 (Donnerstag-Regel), auch bei Mo–Fr', () => {
    expect(countServiceWeeks('2026-11-01', '2026-11-30', [1, 2, 3, 4, 5])).toBe(4);
    expect(countServiceWeeks('2026-11-01', '2026-11-30', [2, 4])).toBe(4);
    // KW 49 (30.11.–06.12.) zählt im Dezember
    expect(countServiceWeeks('2026-12-01', '2026-12-31', [1, 2, 3, 4, 5])).toBe(5);
  });
  it('Woche ohne Leistungstag (Feiertag/Schließzeit/Gültigkeit) zählt nicht', () => {
    const closures = [{ from: '2026-11-09', to: '2026-11-15' }];
    expect(countServiceWeeks('2026-11-01', '2026-11-30', [2, 4], closures)).toBe(3);
    expect(countServiceWeeks('2026-11-01', '2026-11-30', [2, 4], null, '2026-11-17', null)).toBe(2);
  });
  it('Menge in Tausendsteln, frei gewählter Zeitraum zählt jede berührte Woche', () => {
    expect(
      autoQuantity(
        { unitCode: 'WEE', workDays: [1, 2, 3, 4, 5] },
        '2026-11-01',
        '2026-11-30',
        '2026-01-01',
        null,
      ),
    ).toBe(4000n);
    expect(
      autoQuantity(
        { unitCode: 'WEE', workDays: [5] },
        '2026-11-06',
        '2026-11-08',
        '2026-11-06',
        '2026-11-08',
        'touch',
      ),
    ).toBe(1000n);
    expect(autoQuantity({ unitCode: 'LS', workDays: [1] }, '2026-11-01', '2026-11-30')).toBeNull();
  });
  it('LV-Position vor dem Text', () => {
    expect(serviceLineText('Reinigung Büro', '1.1.1')).toBe('1.1.1 Reinigung Büro');
    expect(serviceLineText('Reinigung Büro', null)).toBe('Reinigung Büro');
  });
});
