import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Sql } from '../db/client.js';
import { leaveBalance, listAbsences, requestVacationUpToLeave } from './absences.js';
import { dbAvailable, freshDatabase } from './testing.js';

const available = await dbAvailable();

// Ahmed 18.12.: Urlaub nur bis zum Anspruch, Rest automatisch „Unbezahlt frei“
describe.skipIf(!available)('Urlaub bis zum Anspruch, Rest unbezahlt (Datenbank)', () => {
  let sql: Sql;
  const emp = randomUUID();
  beforeAll(async () => {
    sql = await freshDatabase();
    // Eintritt 01.10.2030 → 2 volle Monate (Okt, Nov) bis Austritt 30.11. = 30 × 2/12 = 5 Tage
    await sql`insert into app.employees (id, personnel_no, first_name, last_name, entry_date, exit_date, hourly_wage_cents, weekly_hours, employment_type)
              values (${emp}, '3301', 'Test', 'Rest', '2030-10-01', '2030-11-30', 1500, 40, 'vollzeit')`;
  });
  afterAll(async () => {
    await sql?.end();
  });

  it('teilt in Urlaub (so weit Anspruch) und unbezahlt', async () => {
    const bal = await leaveBalance(sql, emp, 2030);
    expect(bal.rest).toBe(5);
    const id = randomUUID();
    const p = {
      id,
      employeeId: emp,
      kind: 'urlaub' as const,
      start: '2030-11-04', // Montag
      end: '2030-11-15', // Freitag, 10 Arbeitstage
      halfDay: false,
      note: null,
      actor: 'buero',
      approved: true,
    };
    const pieces = await requestVacationUpToLeave(sql, p);
    expect(pieces.map((x) => [x.kind, x.start, x.end, x.days])).toEqual([
      ['urlaub', '2030-11-04', '2030-11-10', 5],
      ['unbezahlt', '2030-11-11', '2030-11-15', 5],
    ]);
    // doppelt absenden legt nichts doppelt an
    await requestVacationUpToLeave(sql, p);
    const rows = await listAbsences(sql, { employeeId: emp });
    expect(rows).toHaveLength(2);
    expect((await leaveBalance(sql, emp, 2030)).rest).toBe(0);
  });
});
