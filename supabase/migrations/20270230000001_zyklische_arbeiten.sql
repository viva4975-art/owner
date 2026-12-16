-- Zyklische Arbeiten (Ahmed 16.12.): Liste zum Abzeichnen je Kunde oder Objekt (z. B. Gemeinde Gräfelfing),
-- Termine immer am n-ten Wochentag des Monats (Standard erster Freitag), Feiertage/Schulferien werden übersprungen.
create table app.cyclic_sheets (
  id uuid primary key,
  customer_id uuid not null references app.customers (id) on delete cascade,
  site_id uuid references app.sites (id) on delete cascade,
  tasks text not null default '',
  weekday smallint not null default 5 check (weekday between 1 and 5),
  nth smallint not null default 1 check (nth between 1 and 5),
  skip_school boolean not null default false,
  skip_months smallint[] not null default '{}',
  updated_by text not null,
  updated_at timestamptz not null default now()
);
create unique index cyclic_sheets_owner on app.cyclic_sheets
  (customer_id, coalesce(site_id, '00000000-0000-0000-0000-000000000000'::uuid));

alter table app.cyclic_sheets enable row level security;
create policy cyclic_sheets_office on app.cyclic_sheets for select to authenticated
  using ((select app.is_office()));
