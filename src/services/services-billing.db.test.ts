import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Sql } from '../db/client.js';
import { todayBerlin } from '../domain/invoice/calc.js';
import { saveInvoiceGroup, groupBillingInput } from './invoice-groups.js';
import {
  createReductionCorrection,
  getInvoice,
  issue,
  markReviewed,
  rebillFromServices,
  releaseVoidedRuns,
  billingPreview,
  runMonthly,
} from './invoices.js';
import { saveService, serviceInput, syncEndedServices } from './masterdata.js';
import { DEMO } from './seed.js';
import { type FakeMailer, dbAvailable, freshDatabase, testDeps } from './testing.js';
import { type Deps, issueInvoice } from './workflow.js';

const available = await dbAvailable();

describe.skipIf(!available)('Leistungen wie Fortytools im Abrechnungslauf', () => {
  let sql: Sql;
  let deps: Deps & { mailer: FakeMailer };
  beforeAll(async () => {
    sql = await freshDatabase();
    deps = await testDeps(sql);
  });
  afterAll(async () => {
    await sql?.end();
  });

  const svc = async (siteId: string, over: Record<string, string> = {}) => {
    const id = randomUUID();
    await saveService(
      sql,
      id,
      siteId,
      serviceInput.parse({
        kind: 'monthly_flat',
        description: 'Glasreinigung',
        unit_code: 'LS',
        quantity: '1',
        unit_price: '600,00',
        vat_rate_bp: '1900',
        valid_from: '2026-01-01',
        valid_to: '',
        note: '',
        billing_cycle: 'monatlich',
        version: '',
        ...over,
      }),
      'test',
    );
    return id;
  };
  const linesOf = async (invoiceId: string) =>
    (await getInvoice(sql, invoiceId))!.lines.map((l) => l.description);

  it('quartalsweise (automatisch im Monatslauf): nur in fälligen Monaten, Zeitraum über drei Monate', async () => {
    await svc(DEMO.siteHq, {
      description: 'Glasreinigung quartalsweise',
      billing_cycle: 'quartalsweise',
      bill_mode: 'automatisch',
      valid_from: '2026-07-01',
    });
    const aug = await runMonthly(sql, '2026-08', 't', { siteIds: [DEMO.siteHq] });
    expect(await linesOf(aug.created[0]!.invoiceId)).toEqual(['Unterhaltsreinigung']);
    const oct = await runMonthly(sql, '2026-10', 't', { siteIds: [DEMO.siteHq] });
    const inv = (await getInvoice(sql, oct.created[0]!.invoiceId))!;
    expect(inv.lines.map((l) => l.description)).toEqual([
      'Unterhaltsreinigung',
      'Glasreinigung quartalsweise',
    ]);
    expect(inv.lines[1]!.detail).toContain('01.10.2026 bis 31.12.2026');
    expect(inv.invoice.period_end).toBe('2026-12-31');
  });

  it('Monatslauf erneut: neu angelegte Leistung kommt in den vorhandenen Entwurf, nichts doppelt', async () => {
    const first = await runMonthly(sql, '2026-04', 't', { siteIds: [DEMO.siteHq] });
    const inv = first.created[0]!.invoiceId;
    await svc(DEMO.siteHq, { description: 'Spüldienst nachträglich', valid_from: '2026-01-01' });
    const second = await runMonthly(sql, '2026-04', 't', { siteIds: [DEMO.siteHq] });
    expect(second.created).toHaveLength(0);
    expect(second.appended.map((a) => a.invoiceId)).toEqual([inv]);
    expect(await linesOf(inv)).toEqual(['Unterhaltsreinigung', 'Spüldienst nachträglich']);
    const third = await runMonthly(sql, '2026-04', 't', { siteIds: [DEMO.siteHq] });
    expect(third.created.length + third.appended.length).toBe(0);
    expect(await linesOf(inv)).toHaveLength(2);
  });

  it('eigene Rechnung je Leistung, Rechnungsgruppe je Leistung mit Kopftext, nur gewähltes Objekt', async () => {
    const group = randomUUID();
    await saveInvoiceGroup(
      sql,
      group,
      {
        customerId: DEMO.authority,
        name: 'Glas alle Schulen',
        combine: true,
        billing: groupBillingInput.parse({ bill_format: 'zugferd', bill_payment_terms_days: '30' }),
        orderReference: 'GL-1',
        note: null,
        introText: 'Hiermit berechnen wir die Glasreinigung:',
        closingText: null,
        active: true,
        siteIds: [],
        expectedVersion: null,
      },
      't',
    );
    await svc(DEMO.siteSchool, { description: 'Sonderreinigung Aula', invoice_target: 'separat' });
    await svc(DEMO.siteSchool, { description: 'Glas Schule', invoice_target: group });
    // fremde Gruppe am Objekt eines anderen Kunden → abgelehnt
    await expect(svc(DEMO.siteHq, { invoice_target: group })).rejects.toThrow(/anderen Kunden/);

    const r = await runMonthly(sql, '2026-09', 't', {
      siteIds: [DEMO.siteSchool],
      invoiceDate: '2026-09-30',
    });
    const names = r.created.map((c) => c.siteName).sort();
    expect(names).toEqual([
      'Glas alle Schulen (Sammelrechnung)',
      'Grundschule Musterweg',
      'Grundschule Musterweg – Sonderreinigung Aula',
    ]);
    const byName = Object.fromEntries(r.created.map((c) => [c.siteName, c.invoiceId]));
    expect(await linesOf(byName['Grundschule Musterweg']!)).toEqual([
      'Unterhaltsreinigung',
      'Sanitärreinigung täglich',
    ]);
    const g = (await getInvoice(sql, byName['Glas alle Schulen (Sammelrechnung)']!))!.invoice;
    expect(g.intro_text).toBe('Hiermit berechnen wir die Glasreinigung:');
    expect(g.order_reference).toBe('GL-1');
    expect(g.planned_issue_date).toBe('2026-09-30');
    // Verwaltungsgebäude (gleicher Kunde) war nicht ausgewählt
    const [other] =
      await sql`select 1 from app.monthly_run_services r join app.site_services s on s.id = r.service_id
                               where s.site_id = ${DEMO.siteOffice} and r.month = '2026-09'`;
    expect(other).toBeUndefined();
    // zweiter Lauf (alle Objekte): bereits abgerechnete Leistungen nicht noch einmal
    const all = await runMonthly(sql, '2026-09', 't');
    const again = await sql<{ n: number }[]>`
      select count(*)::int as n from app.monthly_run_services r join app.site_services s on s.id = r.service_id
       where s.site_id = ${DEMO.siteSchool} and r.month = '2026-09'`;
    expect(again[0]!.n).toBe(4);
    expect(all.created.map((c) => c.siteName)).not.toContain('Grundschule Musterweg');
  });

  it('andere Rechnungsanschrift je Leistung: eigene Rechnung an diese Anschrift, gleiche Anschrift zusammen', async () => {
    const addr = {
      name: 'Hausverwaltung Süd GmbH',
      name2: null,
      contactName: null,
      street: 'Lindwurmstr. 1',
      postalCode: '80337',
      city: 'München',
    };
    const mk = async (description: string) => {
      const id = randomUUID();
      await saveService(
        sql,
        id,
        DEMO.siteOffice,
        serviceInput.parse({
          description,
          unit_code: 'LS',
          quantity: '1',
          unit_price: '100,00',
          vat_rate_bp: '1900',
          valid_from: '2026-01-01',
          billing_cycle: 'monatlich',
          labor_share: '80',
          version: '',
        }),
        'test',
        addr,
      );
    };
    await mk('Treppenhaus A');
    await mk('Treppenhaus B');
    const r = await runMonthly(sql, '2026-11', 't', { siteIds: [DEMO.siteOffice] });
    const own = r.created.find((c) => c.siteName.includes('an Hausverwaltung Süd'));
    expect(own).toBeTruthy();
    const inv = (await getInvoice(sql, own!.invoiceId))!;
    expect(inv.lines.map((l) => l.description).sort()).toEqual(['Treppenhaus A', 'Treppenhaus B']);
    expect(inv.invoice.bill_address).toMatchObject({ name: 'Hausverwaltung Süd GmbH', postalCode: '80337' });
    // die übrigen Leistungen des Objekts gehen weiter auf die normale Rechnung ohne eigene Anschrift
    const rest = r.created.filter((c) => c !== own);
    for (const x of rest) expect((await getInvoice(sql, x.invoiceId))!.invoice.bill_address).toBeNull();
  });

  it('„immer unfertig“: Ausstellen erst nach Prüfung, mit Rechnungsdatum aus dem Lauf', async () => {
    const today = todayBerlin();
    await svc(DEMO.siteOffice, {
      description: 'Reinigung nach Aufmaß',
      always_unfinished: 'on',
      invoice_target: 'separat',
    });
    const r = await runMonthly(sql, '2026-11', 't', { siteIds: [DEMO.siteOffice], invoiceDate: today });
    const id = r.created.find((c) => c.siteName.includes('Aufmaß'))!.invoiceId;
    expect((await getInvoice(sql, id))!.invoice.review_required).toBe(true);
    await expect(issueInvoice(deps, id, 't')).rejects.toThrow(/unfertig/);
    await markReviewed(sql, id, 't');
    await issueInvoice(deps, id, 't');
    const inv = (await getInvoice(sql, id))!.invoice;
    expect(inv.status).toBe('issued');
    expect(inv.issue_date).toBe(today);
  });

  it('Rechnungsdatum in der Zukunft: Ausstellen gesperrt mit klarer Meldung', async () => {
    await svc(DEMO.siteOffice, {
      description: 'Zukunft',
      invoice_target: 'separat',
      valid_from: '2026-12-01',
    });
    const r = await runMonthly(sql, '2026-12', 't', {
      siteIds: [DEMO.siteOffice],
      invoiceDate: '2099-12-31',
    });
    const id = r.created.find((c) => c.siteName.includes('Zukunft'))!.invoiceId;
    await expect(issueInvoice(deps, id, 't')).rejects.toThrow(/in der Zukunft/);
  });
});

describe.skipIf(!(await dbAvailable()))('Preisänderung an Leistungen nur mit Grund (Ahmed 08.11.)', () => {
  let sql: Sql;
  beforeAll(async () => {
    sql = await freshDatabase();
  });
  afterAll(async () => {
    await sql?.end();
  });

  it('Preis geändert ohne Grund → Fehler; mit Grund → alt/neu und Grund im Protokoll', async () => {
    const id = randomUUID();
    const base = {
      kind: 'monthly_flat',
      description: 'Unterhaltsreinigung Test',
      unit_code: 'LS',
      quantity: '1',
      unit_price: '1.000,00',
      vat_rate_bp: '1900',
      valid_from: '2026-01-01',
      valid_to: '',
      note: '',
      billing_cycle: 'monatlich',
      labor_share: '80',
    };
    await saveService(sql, id, DEMO.siteHq, serviceInput.parse({ ...base, version: '' }), 't', null, {
      requireReason: true,
    });
    const v = async () =>
      String(
        (await sql<{ version: number }[]>`select version from app.site_services where id = ${id}`)[0]!
          .version,
      );
    await expect(
      saveService(
        sql,
        id,
        DEMO.siteHq,
        serviceInput.parse({ ...base, unit_price: '1.100,00', version: await v() }),
        't',
        null,
        {
          requireReason: true,
        },
      ),
    ).rejects.toThrow(/Grund/);
    // nur Text geändert → kein Grund nötig
    await saveService(
      sql,
      id,
      DEMO.siteHq,
      serviceInput.parse({ ...base, note: 'neu', version: await v() }),
      't',
      null,
      {
        requireReason: true,
      },
    );
    await saveService(
      sql,
      id,
      DEMO.siteHq,
      serviceInput.parse({ ...base, unit_price: '1.100,00', version: await v() }),
      't',
      null,
      {
        reason: 'Nachtrag Kunde',
        requireReason: true,
      },
    );
    const [log] = await sql<
      { details: { aenderungen: Record<string, { alt: string; neu: string }>; grund: string } }[]
    >`
      select details from app.audit_log where entity = 'site_service' and entity_id = ${id}
       and details ? 'aenderungen' order by id desc limit 1`;
    expect(log!.details.grund).toBe('Nachtrag Kunde');
    expect(log!.details.aenderungen.preis_cent).toEqual({ alt: '100000', neu: '110000' });
  });
});

describe.skipIf(!available)('Leistung mit Ende wird automatisch inaktiv', () => {
  let sql: Sql;
  beforeAll(async () => {
    sql = await freshDatabase();
  });
  afterAll(async () => {
    await sql?.end();
  });

  it('nach dem Ende inaktiv, letzter Monat wird trotzdem abgerechnet, Verlängerung macht wieder aktiv', async () => {
    const id = randomUUID();
    await saveService(
      sql,
      id,
      DEMO.siteHq,
      serviceInput.parse({
        kind: 'monthly_flat',
        description: 'Glasreinigung beendet',
        unit_code: 'LS',
        quantity: '1',
        unit_price: '100,00',
        vat_rate_bp: '1900',
        valid_from: '2026-01-01',
        valid_to: '2026-08-31',
        note: '',
        billing_cycle: 'monatlich',
        version: '',
      }),
      'test',
    );
    const r = await syncEndedServices(sql);
    expect(r.deactivated).toBeGreaterThanOrEqual(1);
    const [s] = await sql<{ active: boolean; ended_auto: boolean }[]>`
      select active, ended_auto from app.site_services where id = ${id}`;
    expect([s?.active, s?.ended_auto]).toEqual([false, true]);
    const aug = await runMonthly(sql, '2026-08', 't', { siteIds: [DEMO.siteHq] });
    const lines = (await getInvoice(sql, aug.created[0]!.invoiceId))!.lines.map((l) => l.description);
    expect(lines).toContain('Glasreinigung beendet');
    await sql`update app.site_services set valid_to = null where id = ${id}`;
    expect((await syncEndedServices(sql)).reactivated).toBeGreaterThanOrEqual(1);
    const [s2] = await sql<{ active: boolean }[]>`select active from app.site_services where id = ${id}`;
    expect(s2?.active).toBe(true);
  });

  it('nach Rechnungskorrektur über die volle Summe: neu abrechnen nach Leistungszeitraum', async () => {
    const run = await runMonthly(sql, '2026-05', 't', { siteIds: [DEMO.siteHq] });
    const id = run.created[0]!.invoiceId;
    await issue(sql, id, 't', '2026-06-02');
    await expect(rebillFromServices(sql, id, 't')).rejects.toThrow(/volle Summe/);
    const inv = (await getInvoice(sql, id))!.invoice;
    const corr = await createReductionCorrection(
      sql,
      id,
      { grossCents: BigInt(inv.gross_cents), reason: 'falsch' },
      't',
    );
    await issue(sql, corr, 't', '2026-06-03');
    const again = await runMonthly(sql, '2026-05', 't', { siteIds: [DEMO.siteHq] });
    expect(again.created.length + again.appended.length).toBe(0);
    const r = await rebillFromServices(sql, id, 't');
    expect(r.created).toHaveLength(1);
    const neu = (await getInvoice(sql, r.created[0]!))!;
    expect(neu.invoice.status).toBe('draft');
    expect(neu.invoice.period_start).toBe('2026-05-01');
    expect(neu.lines.map((l) => l.description)).toEqual(
      (await getInvoice(sql, id))!.lines.map((l) => l.description),
    );
  });

  it('Objekt → regelmäßige Leistungen abrechnen: voll korrigierte Rechnung wird wieder angeboten', async () => {
    const run = await runMonthly(sql, '2026-03', 't', { siteIds: [DEMO.siteHq] });
    const id = run.created[0]!.invoiceId;
    await issue(sql, id, 't', '2026-04-02');
    let pv = await billingPreview(sql, DEMO.siteHq, '2026-03');
    expect(pv.every((p) => p.billedInvoice === id && !p.billedVoid)).toBe(true);
    const inv = (await getInvoice(sql, id))!.invoice;
    const corr = await createReductionCorrection(
      sql,
      id,
      { grossCents: BigInt(inv.gross_cents), reason: 'x' },
      't',
    );
    await issue(sql, corr, 't', '2026-04-03');
    pv = await billingPreview(sql, DEMO.siteHq, '2026-03');
    expect(pv.every((p) => p.billedVoid)).toBe(true);
    expect(await releaseVoidedRuns(sql, DEMO.siteHq, '2026-03', 't')).toBe(pv.length);
    const again = await runMonthly(sql, '2026-03', 't', { siteIds: [DEMO.siteHq] });
    expect(again.created).toHaveLength(1);
    pv = await billingPreview(sql, DEMO.siteHq, '2026-03');
    expect(pv.every((p) => p.billedInvoice === again.created[0]!.invoiceId)).toBe(true);
  });
});
