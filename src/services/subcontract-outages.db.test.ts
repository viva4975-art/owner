import { randomUUID } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Sql } from '../db/client.js';
import { todayBerlin } from '../domain/invoice/calc.js';
import { addDays, holidayName, isoWeekday } from '../domain/time/holidays.js';
import { saveSupplier } from './inventory.js';
import { invoiceFromStatement, nuStatement } from './nu-statement.js';
import { decideIncoming, markPaid } from './purchasing.js';
import { DEMO } from './seed.js';
import {
  blockedIncoming,
  listOutages,
  openOutageOrders,
  reportOutage,
  resolveOutage,
  suggestDeduction,
} from './subcontract-outages.js';
import { saveSubcontract, setSubcontractStatus } from './subcontractors.js';
import { dbAvailable, freshDatabase } from './testing.js';

const available = await dbAvailable();

/** letzter Werktag (Mo–Fr, kein Feiertag) im laufenden Monat bis heute; sonst null */
function workdayThisMonth() {
  const today = todayBerlin();
  for (let d = today; d.slice(0, 7) === today.slice(0, 7); d = addDays(d, -1))
    if (isoWeekday(d) <= 5 && !holidayName(d)) return d;
  return null;
}

describe.skipIf(!available)('Ausfall beim Nachunternehmer', () => {
  let sql: Sql;
  let files: { sql: Sql; filesDir: string; maxBytes: number };
  const nu = randomUUID();
  const day = randomUUID();
  const flat = randomUUID();
  const month = todayBerlin().slice(0, 7);
  const date = workdayThisMonth();
  beforeAll(async () => {
    sql = await freshDatabase();
    files = { sql, filesDir: await mkdtemp(join(tmpdir(), 'viva-files-')), maxBytes: 50_000_000 };
    await saveSupplier(
      sql,
      nu,
      {
        supplier_no: '70600',
        name: 'Sub Ausfall GmbH',
        kind: 'nachunternehmer',
        payment_terms_days: '14',
        active: 'on',
      },
      null,
      't',
    );
    const base = {
      supplierId: nu,
      serviceKind: 'Unterhaltsreinigung',
      frequency: 'monatlich',
      maxHours: null,
      validFrom: '2026-01-01',
      validTo: null,
      description: null,
      note: null,
    };
    await saveSubcontract(
      sql,
      day,
      { ...base, siteId: DEMO.siteOffice, billing: 'tag', priceCents: 5000n },
      't',
    );
    await saveSubcontract(
      sql,
      flat,
      { ...base, siteId: DEMO.siteSchool, billing: 'pauschale_monat', priceCents: 100000n },
      't',
    );
    for (const id of [day, flat])
      await setSubcontractStatus(sql, id, 'erteilt', 't', { acceptMissing: true });
  });
  afterAll(async () => {
    await sql?.end();
  });

  it.skipIf(!date)('Meldung sperrt Abrechnung und Freigabe, Bearbeitung mit Abzug gibt frei', async () => {
    // Rechnung des NU schon erfasst (noch nicht freigegeben)
    const st0 = await nuStatement(sql, nu, month);
    const line = st0.lines.find((l) => l.subcontractId === day)!;
    const inv = randomUUID();
    await invoiceFromStatement(
      files,
      {
        id: inv,
        supplierId: nu,
        month,
        picked: [{ key: line.key, amount: line.amount! }],
        invoiceNo: 'A-1',
        invoiceDate: todayBerlin(),
        dueDate: null,
        net: line.amount!,
        vat: 0n,
        reverseCharge: true,
        note: null,
        file: null,
      },
      't',
    );
    // Objektleitung meldet: falsches Objekt abgelehnt, doppelt = einmal
    await expect(
      reportOutage(
        sql,
        randomUUID(),
        {
          subcontractId: day,
          siteId: DEMO.siteSchool,
          from: date!,
          to: null,
          kind: 'nicht_erschienen',
          note: null,
          coveredByOwn: false,
          photoIds: [],
        },
        'ol',
        null,
      ),
    ).rejects.toThrow(/Objekt/);
    const oid = randomUUID();
    const input = {
      subcontractId: day,
      siteId: DEMO.siteOffice,
      from: date!,
      to: null,
      kind: 'nicht_erschienen',
      note: 'niemand gekommen',
      coveredByOwn: false,
      photoIds: [],
    };
    expect(await reportOutage(sql, oid, input, 'ol', [DEMO.siteOffice])).toBe(true);
    expect(await reportOutage(sql, oid, input, 'ol', [DEMO.siteOffice])).toBe(false);
    expect((await openOutageOrders(sql, [day])).get(day)).toBe(1);
    // gesperrt: NU-Abrechnung, Freigabe, Zahlung
    const st = await nuStatement(sql, nu, month);
    expect(st.lines.find((l) => l.subcontractId === day)!.blocked).toBe(1);
    expect((await blockedIncoming(sql, [inv])).size).toBe(1);
    await expect(decideIncoming(sql, inv, 'freigegeben', 't')).rejects.toThrow(/gesperrt/);
    await expect(
      markPaid(
        sql,
        { ids: [inv], date: todayBerlin(), method: 'ueberweisung', note: null, skonto: false },
        't',
      ),
    ).rejects.toThrow(/gesperrt/);
    // Vorschlag: 1 Tag × 50 €
    const [o] = await listOutages(sql, { ids: [oid] });
    expect((await suggestDeduction(sql, o!))?.amount).toBe(5000n);
    // Bearbeiten: Abzug an der erfassten Rechnung, Abrechnung frei
    const r = await resolveOutage(
      sql,
      oid,
      { decision: 'bearbeitet', deduction: 5000n, resolution: 'ok' },
      'buero',
    );
    expect(r.invoiceNo).toBe('A-1');
    const [d] = await sql<{ net_cents: bigint }[]>`
      select net_cents from app.incoming_deductions where incoming_invoice_id = ${inv}`;
    expect(d!.net_cents).toBe(5000n);
    expect((await blockedIncoming(sql, [inv])).size).toBe(0);
    await decideIncoming(sql, inv, 'freigegeben', 't');
  });

  it.skipIf(!date)(
    'ohne erfasste Rechnung mindert der Abzug die NU-Abrechnung; Verwerfen braucht Grund',
    async () => {
      const before = (await nuStatement(sql, nu, month)).lines.find((l) => l.subcontractId === flat)!;
      const oid = randomUUID();
      await reportOutage(
        sql,
        oid,
        {
          subcontractId: flat,
          siteId: DEMO.siteSchool,
          from: date!,
          to: null,
          kind: 'teilweise',
          note: null,
          coveredByOwn: true,
          photoIds: [],
        },
        'ol',
        null,
      );
      const [o] = await listOutages(sql, { ids: [oid] });
      const sug = await suggestDeduction(sql, o!);
      expect(sug!.amount > 0n).toBe(true);
      await resolveOutage(sql, oid, { decision: 'bearbeitet', deduction: 12345n, resolution: null }, 'buero');
      const after = (await nuStatement(sql, nu, month)).lines.find((l) => l.subcontractId === flat)!;
      expect(after.blocked).toBe(0);
      expect(after.amount).toBe(before.amount! - 12345n);
      expect(after.calc).toMatch(/Ausfall/);
      // zweite Meldung verwerfen nur mit Grund
      const o2 = randomUUID();
      await reportOutage(
        sql,
        o2,
        {
          subcontractId: flat,
          siteId: DEMO.siteSchool,
          from: date!,
          to: null,
          kind: 'zu_spaet',
          note: null,
          coveredByOwn: false,
          photoIds: [],
        },
        'ol',
        null,
      );
      await expect(
        resolveOutage(sql, o2, { decision: 'verworfen', deduction: null, resolution: '' }, 'buero'),
      ).rejects.toThrow(/begründen/);
      await resolveOutage(
        sql,
        o2,
        { decision: 'verworfen', deduction: null, resolution: 'war doch da' },
        'buero',
      );
      expect((await openOutageOrders(sql, [flat])).size).toBe(0);
    },
  );
});
