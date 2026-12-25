import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Sql } from '../db/client.js';
import {
  applyGlassMatch,
  glassCustomerForSite,
  glassMatch,
  splitAddress,
  suggestCustomer,
} from './glass-match.js';
import { addConfirmation, listAppointments, saveAppointment, saveCustomer, saveObject } from './glass.js';
import { DEMO } from './seed.js';
import { dbAvailable, freshDatabase } from './testing.js';

describe('Vorschläge', () => {
  it('Kunde nach Namen ohne Rechtsform, Adresse zerlegen', () => {
    const list = [
      { id: 'a', customer_no: '1', name: 'Stadt Garching' },
      { id: 'b', customer_no: '2', name: 'Muster Verwaltung GmbH & Co. KG' },
    ];
    expect(suggestCustomer('Muster Verwaltung', list)?.id).toBe('b');
    expect(suggestCustomer('Irgendwer', list)).toBeNull();
    expect(splitAddress('Musterstr. 1a, 81375 München')).toEqual({
      street: 'Musterstr. 1a',
      postal_code: '81375',
      city: 'München',
    });
    expect(splitAddress('München')).toBeNull();
  });
});

describe.skipIf(!(await dbAvailable()))('Glasreinigung mit Stammdaten verbinden', () => {
  let sql: Sql;
  beforeAll(async () => {
    sql = await freshDatabase();
  });
  afterAll(async () => {
    await sql?.end();
  });
  const obj = (customer_id: string, name: string, address: string) => ({
    customer_id,
    name,
    address,
    district: null,
    postal_code: null,
    caretaker_name: 'Herr Haus',
    caretaker_phone: null,
    caretaker_email: null,
    contact_name: null,
    contact_phone: null,
    contact_email: null,
    per_year: 2,
    parts: [{ name: 'Oberlichter', per_year: 1, hours: 3 }],
    wish_months: [[4], [10]],
    plan_year: 2027,
    holiday_pref: 'egal',
    needs_police_cert: false,
    needs_lift: true,
    needs_other: null,
    team: 'team_a' as const,
    hours: '4',
    default_staff: null,
    wishes: 'nur vormittags',
    note: null,
    expectedVersion: null,
  });

  it('legt Kunde/Objekt an bzw. verbindet, Termine und Bestätigungen bleiben unverändert', async () => {
    const [known, fresh] = [randomUUID(), randomUUID()];
    const [app] = await sql<{ name: string }[]>`
      select c.name from app.customers c join app.sites s on s.customer_id = c.id where s.id = ${DEMO.siteHq}`;
    await sql`update app.sites set street = 'Glasweg 5', postal_code = '80331', city = 'München' where id = ${DEMO.siteHq}`;
    await saveCustomer(sql, known, { name: app!.name, address: null, note: null, contacts: [] });
    await saveCustomer(sql, fresh, {
      name: 'Neue Hausverwaltung',
      address: 'Allee 2, 80333 München',
      note: null,
      contacts: [{ name: 'Frau A', telefon: '089 1' }],
    });
    const [o1, o2, t1] = [randomUUID(), randomUUID(), randomUUID()];
    await saveObject(sql, o1, obj(known, 'Zentrale Glas', 'Glasweg 5, 80331 München'));
    await saveObject(sql, o2, obj(fresh, 'Haus 2', 'Allee 2, 80333 München'));
    await saveAppointment(
      sql,
      t1,
      {
        objectId: o2,
        part: null,
        days: [{ date: '2027-04-12', from: '08:00', to: '12:00' }],
        hours: 4,
        interval: '2x',
        team: 'team_a',
        staff: null,
        note: 'x',
        expectedVersion: null,
      },
      't',
    );
    await addConfirmation(sql, t1, { id: randomUUID(), at: '2026-12-01', text: 'Tel. bestätigt' }, 't');
    const before = await listAppointments(sql);
    const objBefore =
      await sql`select id, name, parts, wish_months, per_year, wishes from app.glass_objects order by id`;

    const m = await glassMatch(sql);
    expect(m.customers.find((x) => x.k.id === known)?.suggestion?.name).toBe(app!.name);
    expect(m.objects.find((x) => x.o.id === o1)?.suggestion?.id).toBe(DEMO.siteHq);
    const choice = {
      customers: { [known]: m.customers.find((x) => x.k.id === known)!.suggestion!.id, [fresh]: 'neu' },
      objects: { [o1]: DEMO.siteHq, [o2]: 'neu' },
    };
    const r = await applyGlassMatch(sql, choice, 't');
    expect(r).toMatchObject({ linkedCustomers: 1, newCustomers: 1, linkedSites: 1, newSites: 1, errors: [] });
    const [site] = await sql<{ name: string; street: string; cust: string }[]>`
      select s.name, s.street, c.name as cust from app.glass_objects o join app.sites s on s.id = o.site_id
        join app.customers c on c.id = s.customer_id where o.id = ${o2}`;
    expect(site).toEqual({ name: 'Haus 2', street: 'Allee 2', cust: 'Neue Hausverwaltung' });
    // erneut absenden legt nichts doppelt an
    const n = await sql`select count(*)::int as n from app.sites`;
    await applyGlassMatch(sql, choice, 't');
    expect(await sql`select count(*)::int as n from app.sites`).toEqual(n);
    // nichts verloren
    const after = await listAppointments(sql);
    expect(after.map((a) => [a.id, a.days, a.confirmations, a.note])).toEqual(
      before.map((a) => [a.id, a.days, a.confirmations, a.note]),
    );
    expect(
      await sql`select id, name, parts, wish_months, per_year, wishes from app.glass_objects order by id`,
    ).toEqual(objBefore);
    // neues Glas-Objekt aus den Stammdaten nimmt den vorhandenen Glas-Kunden
    expect(await glassCustomerForSite(sql, DEMO.siteHq)).toBe(known);
  });
});
