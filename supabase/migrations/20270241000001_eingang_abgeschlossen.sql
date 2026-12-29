-- Eingang → Fristen & Hinweise: von Hand als abgeschlossen gemeldet (Ahmed 29.12.2026)
create table if not exists app.inbox_acks (
  key text primary key,
  title text not null,
  href text not null,
  done_by text not null,
  done_at timestamptz not null default now()
);
alter table app.inbox_acks enable row level security;
drop policy if exists inbox_acks_office on app.inbox_acks;
create policy inbox_acks_office on app.inbox_acks for select to authenticated using ((select app.is_office()));
