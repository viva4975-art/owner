import { describe, expect, it } from 'vitest';
import { type SbEmployee, rateTier, requiredPlaces, sbQuota, smallEmployerRate } from './sb-quota.js';

const RATES = { year: 2026, r1: 14000, r2: 24500, r3: 36000, r4: 72000, zero40: 21000, zero60: 41000 };
const emp = (id: string, o: Partial<SbEmployee> & { h?: number | null } = {}): SbEmployee => ({
  id,
  name: id,
  personnel_no: id,
  periods: [{ from: '2020-01-01', to: null }],
  hours: [{ from: '1900-01-01', to: '2999-12-31', hours: o.h === undefined ? 39 : o.h }],
  employment_type: 'vollzeit',
  azubi: false,
  gf: false,
  disability: [],
  ...o,
});

describe('requiredPlaces', () => {
  it('5 % ab ,5 aufrunden, Kleinbetriebe fest', () => {
    expect(requiredPlaces(70, 70)).toBe(4); // 3,5 → 4
    expect(requiredPlaces(69, 69)).toBe(3); // 3,45 → 3
    expect(requiredPlaces(30, 30)).toBe(1);
    expect(requiredPlaces(50, 50)).toBe(2);
    expect(requiredPlaces(19, 19)).toBe(0);
  });
  it('Stufen der Ausgleichsabgabe', () => {
    expect(rateTier(0.04, true)).toBe(1);
    expect(rateTier(0.025, true)).toBe(2);
    expect(rateTier(0.01, true)).toBe(3);
    expect(rateTier(0, false)).toBe(4);
    expect(rateTier(0.05, true)).toBe(0);
  });
});

describe('Kleinbetrieb', () => {
  it('Satz nach besetzten Plätzen statt Quote', () => {
    expect(smallEmployerRate(48, 1, RATES)).toBe(14000);
    expect(smallEmployerRate(48, 0.5, RATES)).toBe(24500);
    expect(smallEmployerRate(48, 0, RATES)).toBe(41000);
    expect(smallEmployerRate(48, 2, RATES)).toBe(0);
    expect(smallEmployerRate(30, 0, RATES)).toBe(21000);
    expect(smallEmployerRate(30, 0.5, RATES)).toBe(14000);
  });
  it('48 Arbeitsplätze, 1 besetzt → 12 × Satz 1', () => {
    const list = Array.from({ length: 48 }, (_, i) =>
      emp(
        `k${i}`,
        i === 0
          ? {
              disability: [
                {
                  kind: 'schwer',
                  gdb: 50,
                  valid_from: '2020-01-01',
                  valid_to: null,
                  factor: 1,
                  under18_ok: false,
                },
              ],
            }
          : {},
      ),
    );
    expect(sbQuota(2026, list, RATES).levyCents).toBe(12 * 14000);
  });
});

describe('sbQuota', () => {
  const base = Array.from({ length: 70 }, (_, i) => emp(`v${i}`));
  const emps: SbEmployee[] = [
    ...base,
    emp('mini', { h: 10, employment_type: 'minijob' }),
    emp('aus', { h: 30, periods: [{ from: '2020-01-01', to: '2026-06-30' }] }),
    emp('kurz', { periods: [{ from: '2026-03-01', to: '2026-04-15' }] }),
    emp('azubi', { azubi: true }),
    emp('gf', { gf: true }),
    emp('sb', {
      h: 25,
      disability: [
        { kind: 'schwer', gdb: 50, valid_from: '2025-01-01', valid_to: null, factor: 1, under18_ok: false },
      ],
    }),
    emp('sb-u18', {
      h: 10,
      employment_type: 'minijob',
      disability: [
        { kind: 'schwer', gdb: 60, valid_from: '2025-01-01', valid_to: null, factor: 1, under18_ok: false },
      ],
    }),
  ];
  const r = sbQuota(2026, emps, RATES);
  it('zählt je Monat ohne unter 18 Std., Kurzbeschäftigte, Azubis, GF – mit Ausgeschiedenen bis zum Austritt', () => {
    const jan = r.months[0]!;
    expect(jan.employed).toBe(76);
    expect(jan.places).toBe(72); // 70 + aus + sb
    expect(jan.excluded).toMatchObject({ unter18: 2, azubi: 1, gf: 1, kurz: 0 });
    const mar = r.months[2]!;
    expect(mar.excluded.kurz).toBe(1);
    expect(mar.places).toBe(72);
    const jul = r.months[6]!;
    expect(jul.places).toBe(71); // aus ist weg
    expect(r.months[5]!.places).toBe(72); // Austritt 30.06. zählt im Juni noch
  });
  it('Pflichtplätze, besetzt, Abgabe', () => {
    expect(r.months.every((m) => m.required === 4)).toBe(true); // 3,6 bzw. 3,55 → 4
    expect(r.months.every((m) => m.filled === 1)).toBe(true); // unter 18 Std. ohne Zulassung zählt nicht
    expect(r.openMonths).toBe(36);
    expect(r.rateTier).toBe(3);
    expect(r.levyCents).toBe(36 * 36000);
  });
  it('Azubi mit Schwerbehinderung zählt doppelt, Zulassung unter 18 Std. zählt', () => {
    const x = sbQuota(
      2026,
      [
        ...base,
        emp('az', {
          azubi: true,
          disability: [
            {
              kind: 'schwer',
              gdb: 50,
              valid_from: '2025-01-01',
              valid_to: null,
              factor: 1,
              under18_ok: false,
            },
          ],
        }),
        emp('u', {
          h: 12,
          disability: [
            {
              kind: 'gleichgestellt',
              gdb: 30,
              valid_from: '2026-07-01',
              valid_to: null,
              factor: 1,
              under18_ok: true,
            },
          ],
        }),
      ],
      RATES,
    );
    expect(x.months[0]!.filled).toBe(2);
    expect(x.months[6]!.filled).toBe(3);
  });
  it('laufendes Jahr nur bis heute', () => {
    expect(sbQuota(2026, base, RATES, { until: '2026-05-10' }).months).toHaveLength(5);
  });
});
