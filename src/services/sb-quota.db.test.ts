import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Sql } from '../db/client.js';
import {
  deleteDisability,
  listDisability,
  loadSbEmployees,
  saveDisability,
  saveSbRates,
  sbRates,
} from './sb-quota.js';
import { dbAvailable, freshDatabase } from './testing.js';

const available = await dbAvailable();

describe.skipIf(!available)('Schwerbehinderten-Pflichtplätze', () => {
  let sql: Sql;
  const a = randomUUID();
  const b = randomUUID();
  const c = randomUUID();
  beforeAll(async () => {
    sql = await freshDatabase();
    await sql`insert into app.employees (id, personnel_no, first_name, last_name, entry_date, exit_date, status, employment_type, weekly_hours, tags)
              values (${a}, '9701', 'Anna', 'Aktiv', '2024-01-01', null, 'aktiv', 'teilzeit', 20, '{}'),
                     (${b}, '9702', 'Bert', 'Weg', '2023-01-01', '2025-03-31', 'ausgetreten', 'teilzeit', 30, '{}'),
                     (${c}, '9703', 'Clara', 'Azubi', '2025-08-01', null, 'aktiv', 'vollzeit', 39, '{Azubi}')`;
    // Anna: bis 30.06.2025 nur 10 Std., danach 20
    await sql`insert into app.employee_hours (id, employee_id, valid_from, weekly_hours, recorded_by)
              values (${randomUUID()}, ${a}, '2024-01-01', 10, 'test'), (${randomUUID()}, ${a}, '2025-07-01', 20, 'test')`;
    // Bert: frühere Beschäftigung, Wiedereintritt nicht nötig – aktuelle Zeit endet 31.03.2025
  }, 60_000);
  afterAll(async () => {
    await sql?.end();
  });

  it('lädt auch Ausgeschiedene mit Stunden-Verlauf und erkennt Azubis', async () => {
    const list = await loadSbEmployees(sql, 2025);
    const mine = list.filter((e) => [a, b, c].some((x) => x === e.id));
    expect(mine).toHaveLength(3);
    const anna = mine.find((e) => e.id === a)!;
    expect(anna.hours.find((h) => h.from <= '2025-03-31' && h.to >= '2025-03-31')?.hours).toBe(10);
    expect(anna.hours.find((h) => h.from <= '2025-09-30' && h.to >= '2025-09-30')?.hours).toBe(20);
    expect(mine.find((e) => e.id === c)!.azubi).toBe(true);
    expect((await loadSbEmployees(sql, 2026)).some((e) => e.id === b)).toBe(false);
  });

  it('Schwerbehinderung eintragen/löschen, Prüfungen', async () => {
    const id = randomUUID();
    await expect(
      saveDisability(sql, {
        id,
        employeeId: a,
        kind: 'schwer',
        gdb: 40,
        validFrom: '2025-01-01',
        validTo: null,
        factor: 1,
        under18Ok: false,
        note: null,
        actor: 't',
      }),
    ).rejects.toThrow(/GdB 50/);
    await saveDisability(sql, {
      id,
      employeeId: a,
      kind: 'gleichgestellt',
      gdb: 40,
      validFrom: '2025-01-01',
      validTo: null,
      factor: 1,
      under18Ok: false,
      note: null,
      actor: 't',
    });
    await saveDisability(sql, {
      id,
      employeeId: a,
      kind: 'gleichgestellt',
      gdb: 40,
      validFrom: '2025-01-01',
      validTo: null,
      factor: 1,
      under18Ok: false,
      note: null,
      actor: 't',
    });
    expect((await listDisability(sql)).filter((d) => d.employee_id === a)).toHaveLength(1);
    const emps = await loadSbEmployees(sql, 2025);
    expect(emps.find((e) => e.id === a)!.disability[0]).toMatchObject({ kind: 'gleichgestellt', gdb: 40 });
    await deleteDisability(sql, id, 't');
    expect(await listDisability(sql)).toHaveLength(0);
  });

  it('Beträge je Jahr, sonst letztes Jahr', async () => {
    const r = await sbRates(sql, 2026);
    expect(r).toMatchObject({ r1: 15500, r4: 81500, zero60: 46500, exact: false });
    await saveSbRates(
      sql,
      2026,
      { r1: 15600, r2: 27500, r3: 40500, r4: 81500, zero40: 23500, zero60: 46500, countGf: true },
      't',
    );
    expect(await sbRates(sql, 2026)).toMatchObject({ r1: 15600, exact: true, countGf: true });
    expect(await sbRates(sql, 2024)).toMatchObject({ r1: 14000, exact: true });
  });
});
