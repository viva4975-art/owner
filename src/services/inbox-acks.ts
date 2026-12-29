import type { Sql } from '../db/client.js';

/*
 * Fristen & Hinweise im Eingang als abgeschlossen melden (Ahmed 29.12.). Gemerkt wird der Schlüssel des Hinweises
 * (Sache + Frist + Stand). Ändert sich die Frist oder kommt etwas Neues dazu, ist es ein neuer Hinweis und erscheint
 * wieder. An der Sache selbst (Rechnung, Fahrzeug, Nachweis …) ändert das Abschließen nichts.
 */
export interface InboxAck {
  key: string;
  title: string;
  href: string;
  done_by: string;
  done_at: Date;
}

export async function ackedKeys(sql: Sql): Promise<Set<string>> {
  return new Set((await sql<{ key: string }[]>`select key from app.inbox_acks`).map((r) => r.key));
}

export const listAcks = (sql: Sql) =>
  sql<
    InboxAck[]
  >`select key, title, href, done_by, done_at from app.inbox_acks order by done_at desc limit 200`;

export async function ackInbox(
  sql: Sql,
  items: { key: string; title: string; href: string }[],
  actor: string,
): Promise<number> {
  if (!items.length) return 0;
  return sql.begin(async (tx) => {
    let n = 0;
    for (const i of items) {
      const r = await tx`insert into app.inbox_acks (key, title, href, done_by)
                         values (${i.key}, ${i.title}, ${i.href}, ${actor}) on conflict (key) do nothing returning key`;
      if (!r.length) continue;
      n++;
      await tx`insert into app.audit_log (actor, action, entity, details)
               values (${actor}, 'inbox_done', 'inbox', ${tx.json({ key: i.key, title: i.title })})`;
    }
    return n;
  });
}

export async function reopenInbox(sql: Sql, key: string, actor: string) {
  const [r] = await sql<{ title: string }[]>`delete from app.inbox_acks where key = ${key} returning title`;
  if (r)
    await sql`insert into app.audit_log (actor, action, entity, details)
              values (${actor}, 'inbox_reopen', 'inbox', ${sql.json({ key, title: r.title })})`;
}
