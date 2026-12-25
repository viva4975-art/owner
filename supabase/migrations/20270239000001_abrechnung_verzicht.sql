-- Vergessene Abrechnungsmonate (Audit 25.12.2026): Leistung + Monat bewusst nicht abrechnen (mit Grund)
create table if not exists app.billing_waivers (
  service_id uuid not null references app.site_services(id) on delete cascade,
  month text not null check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  note text not null default '',
  created_by text not null,
  created_at timestamptz not null default now(),
  primary key (service_id, month)
);
alter table app.billing_waivers enable row level security;
drop policy if exists billing_waivers_office on app.billing_waivers;
create policy billing_waivers_office on app.billing_waivers for select to authenticated using ((select app.is_office()));
