import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Sql } from '../db/client.js';
import { todayBerlin } from '../domain/invoice/calc.js';
import { addDays } from '../domain/time/holidays.js';
import { ackInbox, ackedKeys, reopenInbox } from './inbox-acks.js';
import { collectReminders, reminderKey, saveReminderSettings, sendDailyReminders } from './reminders.js';
import { type FakeMailer, dbAvailable, freshDatabase, testDeps } from './testing.js';
import type { Deps } from './workflow.js';

const available = await dbAvailable();

describe.skipIf(!available)('Erinnerungen (Datenbank)', () => {
  let sql: Sql;
  let deps: Deps & { mailer: FakeMailer };
  const today = todayBerlin();
  beforeAll(async () => {
    sql = await freshDatabase();
    deps = await testDeps(sql);
    await sql`insert into app.tasks (id, title, due_date, created_by) values (${randomUUID()}, 'Vertrag prüfen', ${addDays(today, -2)}, 't')`;
    await sql`insert into app.vehicles (id, plate, hu_due) values (${randomUUID()}, 'M-VD 123', ${addDays(today, 10)})`;
  });
  afterAll(async () => {
    await sql?.end();
  });

  it('sammelt Fristen: überfällige Aufgabe rot, HU in 10 Tagen gelb', async () => {
    const l = await collectReminders(sql, today);
    const task = l.find((r) => r.area === 'Aufgaben' && r.text.includes('Vertrag prüfen'))!;
    expect(task.level).toBe('rot');
    expect(task.text).toMatch(/seit 2 Tg/);
    const hu = l.find((r) => r.area === 'Fahrzeuge')!;
    expect(hu).toMatchObject({ level: 'gelb', days: 10 });
    expect(l[0]!.level).toBe('rot');
  });

  it('tägliche Mail höchstens einmal, nur wenn eingeschaltet', async () => {
    const noon = new Date(`${today}T10:00:00Z`);
    expect(await sendDailyReminders(deps, noon)).toBe('aus');
    await expect(
      saveReminderSettings(sql, { enabled: true, emails: ['kein-mail'], sendHour: 7 }, 't'),
    ).rejects.toThrow(/ungültig/);
    await saveReminderSettings(sql, { enabled: true, emails: ['buero@example.org'], sendHour: 7 }, 't');
    expect(await sendDailyReminders(deps, new Date(`${today}T03:00:00Z`))).toBe('aus'); // 05:00 Berlin, zu früh
    expect(await sendDailyReminders(deps, noon)).toBe('gesendet');
    expect(await sendDailyReminders(deps, noon)).toBe('aus');
    expect(deps.mailer.sent).toHaveLength(1);
    expect(deps.mailer.sent[0]!.to).toEqual(['test@viva-deluxe.local']);
    expect(deps.mailer.sent[0]!.text).toContain('Vertrag prüfen');
  });

  it('AÜ-Erlaubnis: Erinnerung 100 Tage vor Ablauf, nicht bei unbefristet', async () => {
    await sql`update app.company set aue_permit_valid_until = ${today}::date + 60, aue_permit_unlimited = false where id = 1`;
    expect((await collectReminders(sql, today)).find((r) => r.area === 'Firma')?.level).toBe('rot');
    await sql`update app.company set aue_permit_unlimited = true where id = 1`;
    expect((await collectReminders(sql, today)).some((r) => r.area === 'Firma')).toBe(false);
  });

  it('Abschließen: gilt an Folgetagen, neue Frist oder überfällig = wieder da', async () => {
    const hu = async (d: string) =>
      (await collectReminders(sql, d)).find((r) => r.text.includes('M-VD 123: HU'))!;
    const k1 = reminderKey(await hu(today), today)!;
    expect(await ackInbox(sql, [{ key: k1, title: 'HU', href: '/x' }], 't')).toBe(1);
    expect(await ackInbox(sql, [{ key: k1, title: 'HU', href: '/x' }], 't')).toBe(0);
    const morgen = addDays(today, 1);
    expect((await ackedKeys(sql)).has(reminderKey(await hu(morgen), morgen)!)).toBe(true);
    const spaeter = addDays(today, 11);
    expect(reminderKey(await hu(spaeter), spaeter)).not.toBe(k1);
    await sql`update app.vehicles set hu_due = ${addDays(today, 5)}`;
    expect(reminderKey(await hu(today), today)).not.toBe(k1);
    await reopenInbox(sql, k1, 't');
    expect((await ackedKeys(sql)).size).toBe(0);
  });
});
