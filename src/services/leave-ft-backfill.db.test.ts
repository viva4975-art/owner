import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { Sql } from '../db/client.js';
import { leaveBalance } from './absences.js';
import { dbAvailable, freshDatabase } from './testing.js';

const available = await dbAvailable();
let sql: Sql;
const emp = randomUUID();

beforeAll(async () => {
  if (!available) return;
  sql = await freshDatabase();
  await sql`insert into app.employees (id, personnel_no, first_name, last_name, entry_date, weekly_hours)
            values (${emp}, '99301', 'Fe', 'Bruar', '2020-01-01', 40)`;
  await sql`insert into app.leave_openings (employee_id, year, as_of, taken_days, source, updated_by)
            values (${emp}, 2026, '2026-10-09', 10, 'test', 'test')`;
  // aus dem Fortytools-Zeitbericht übernommen (steckt in den 10 Tagen)
  await sql`insert into app.absences (id, employee_id, kind, start_date, end_date, half_day, status, requested_by, ft_import)
            values (${randomUUID()}, ${emp}, 'urlaub', '2026-03-02', '2026-03-06', false, 'genehmigt', 'x', true)`;
  // in der App nachgetragen (vor dem Stichtag)
  await sql`insert into app.absences (id, employee_id, kind, start_date, end_date, half_day, status, requested_by, decided_at)
            values (${randomUUID()}, ${emp}, 'urlaub', '2026-02-16', '2026-02-20', false, 'genehmigt', 'x', '2026-12-18')`;
  // im Parallelbetrieb vor dem Stichtag in der App erfasst → steht auch in Fortytools, zählt nicht doppelt
  await sql`insert into app.absences (id, employee_id, kind, start_date, end_date, half_day, status, requested_by, decided_at)
            values (${randomUUID()}, ${emp}, 'urlaub', '2026-09-07', '2026-09-08', false, 'genehmigt', 'x', '2026-09-01')`;
});
afterAll(async () => {
  await sql?.end();
});

describe.skipIf(!available)('Urlaub vor dem Fortytools-Stichtag', () => {
  it('zählt in der App nachgetragenen, nicht den importierten', async () => {
    const b = await leaveBalance(sql, emp, 2026);
    expect(b.taken).toBe(15);
  });
});
