import { describe, expect, it } from 'vitest';
import { bundleParts, keyTableRows } from './key-protocol-pdf.js';

describe('Schlüsselbund im Protokoll', () => {
  it('liest die einzelnen Schlüssel aus der Notiz', () => {
    const parts = bundleParts({
      bundle: 'Haupthaus',
      notes: 'A-07 – Haupteingang\nA-08 – Keller (2×)\nPutzraum',
      quantity: 4,
    });
    expect(parts).toEqual([
      { mark: 'A-07', desc: 'Haupteingang', qty: 1 },
      { mark: 'A-08', desc: 'Keller', qty: 2 },
      { mark: null, desc: 'Putzraum', qty: 1 },
    ]);
    const rows = keyTableRows(
      [
        {
          key_id: 'x',
          key_no: 'S-2001-01',
          site_no: '2001',
          site_name: 'Schule',
          description: 'Haupthaus',
          quantity: 4,
          issued_at: null,
          ...(parts ? { parts } : {}),
        },
      ],
      () => '–',
    );
    expect(rows).toHaveLength(4);
    expect(rows[0]![2]).toBe('Schlüsselbund: Haupthaus');
    expect(rows[2]![2]).toContain('Nr. A-08: Keller');
    expect(rows[2]![3]).toBe('2');
  });
  it('freie Notiz oder Einzelschlüssel bleiben eine Zeile', () => {
    expect(bundleParts({ bundle: null, notes: 'A – B', quantity: 1 })).toBeUndefined();
    expect(bundleParts({ bundle: 'X', notes: 'irgendwas\nnoch was', quantity: 5 })).toBeUndefined();
  });
});
