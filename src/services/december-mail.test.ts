import { describe, expect, it } from 'vitest';
import { isDecemberAdvance } from './workflow.js';
import type { InvoiceDocument } from '../domain/invoice/types.js';

const d = (p: Partial<InvoiceDocument>) =>
  ({
    kind: 'invoice',
    issueDate: '2026-12-18',
    periodStart: '2026-12-01',
    periodEnd: '2026-12-31',
    ...p,
  }) as InvoiceDocument;

describe('Dezember-Hinweis in der Rechnungs-Mail', () => {
  it('nur Dezember-Rechnungen vor Monatsende', () => {
    expect(isDecemberAdvance(d({}))).toBe(true);
    expect(isDecemberAdvance(d({ issueDate: '2027-01-05' }))).toBe(false);
    expect(isDecemberAdvance(d({ periodStart: '2026-11-01', periodEnd: '2026-11-30' }))).toBe(false);
    expect(isDecemberAdvance(d({ kind: 'cancellation' }))).toBe(false);
  });
});
