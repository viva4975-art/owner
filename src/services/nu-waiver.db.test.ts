import { randomUUID } from 'node:crypto';
import { PDFDocument } from '@cantoo/pdf-lib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Sql } from '../db/client.js';
import { saveSupplier } from './inventory.js';
import { nuDocPdf } from './nu-docs.js';
import { getSubcontractor, uploadDocument } from './subcontractors.js';
import { dbAvailable, freshDatabase, testDeps } from './testing.js';
import type { Deps } from './workflow.js';

const available = await dbAvailable();

describe.skipIf(!available)('Nachunternehmer: Erklärung „keine Beschäftigten“', () => {
  let sql: Sql;
  let deps: Deps;
  let pdf: Uint8Array;
  const nu = randomUUID();
  beforeAll(async () => {
    sql = await freshDatabase();
    deps = await testDeps(sql);
    const d = await PDFDocument.create();
    d.addPage();
    pdf = await d.save();
    await saveSupplier(
      sql,
      nu,
      {
        supplier_no: '70200',
        name: 'Solo Reinigung',
        kind: 'nachunternehmer',
        legal_form: 'einzelunternehmen',
        payment_terms_days: '30',
        active: 'on',
      },
      null,
      't',
    );
  });
  afterAll(async () => {
    await sql?.end();
  });

  it('Erklärung erfüllt die Pflicht der Minijob-Zentrale, nicht bei anderen Nachweisen', async () => {
    const before = (await getSubcontractor(sql, nu))!.rows.find((r) => r.type.id === 'ub_kk_min')!;
    expect(before.required).toBe(true);
    expect(before.state).toBe('fehlt');
    await uploadDocument(deps, {
      id: randomUUID(),
      supplierId: nu,
      docType: 'ub_kk_min',
      fileName: 'Erklaerung.pdf',
      data: pdf,
      validUntil: null,
      source: 'buero',
      actor: 't',
      waiver: true,
    });
    const after = (await getSubcontractor(sql, nu))!.rows.find((r) => r.type.id === 'ub_kk_min')!;
    expect(after.state).toBe('gueltig');
    expect(after.current?.waiver).toBe(true);
    expect(after.current?.valid_until).toBeTruthy(); // gilt wie die Bescheinigung (6 Monate)
    await expect(
      uploadDocument(deps, {
        id: randomUUID(),
        supplierId: nu,
        docType: 'haftpflicht',
        fileName: 'x.pdf',
        data: pdf,
        validUntil: null,
        source: 'buero',
        actor: 't',
        waiver: true,
      }),
    ).rejects.toThrow(/nicht möglich/);
  });

  it('Erklärung als PDF mit vorab angekreuzter Art', async () => {
    const d = await nuDocPdf(sql, nu, 'keine_beschaeftigten', { art: ['ub_kk_min'] });
    expect(d.pdf.byteLength).toBeGreaterThan(1000);
    expect(d.name).toMatch(/^Erklaerung_keine_Beschaeftigten_70200/);
  });
});
