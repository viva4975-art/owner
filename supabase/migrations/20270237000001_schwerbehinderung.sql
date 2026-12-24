-- Ahmed 24.12.: Schwerbehinderten-Pflichtplätze je Monat (§§ 154–160 SGB IX). Schwerbehinderung/Gleichstellung je
-- Mitarbeiter (Gesundheitsdaten, Art. 9 DSGVO: nur Admin/Personal) und Sätze der Ausgleichsabgabe je Jahr.
create table app.employee_disability (
  id uuid primary key,
  employee_id uuid not null references app.employees (id) on delete cascade,
  kind text not null check (kind in ('schwer', 'gleichgestellt')),
  gdb integer not null check (gdb between 30 and 100),
  valid_from date not null,
  valid_to date check (valid_to is null or valid_to >= valid_from),
  factor integer not null default 1 check (factor between 1 and 3),
  under18_ok boolean not null default false,
  note text check (note is null or length(note) <= 300),
  created_by text not null,
  created_at timestamptz not null default now()
);
create index employee_disability_emp on app.employee_disability (employee_id, valid_from);
alter table app.employee_disability enable row level security;
create policy employee_disability_hr on app.employee_disability for select to authenticated
  using ((select app.is_hr()));
grant select on app.employee_disability to authenticated;
grant all on app.employee_disability to service_role;

create table app.sb_levy_rates (
  year integer primary key check (year between 2000 and 2100),
  r1_cents bigint not null check (r1_cents >= 0),
  r2_cents bigint not null check (r2_cents >= 0),
  r3_cents bigint not null check (r3_cents >= 0),
  r4_cents bigint not null check (r4_cents >= 0),
  count_gf boolean not null default false,
  updated_by text,
  updated_at timestamptz not null default now()
);
alter table app.sb_levy_rates enable row level security;
create policy sb_levy_rates_hr on app.sb_levy_rates for select to authenticated using ((select app.is_hr()));
grant select on app.sb_levy_rates to authenticated;
grant all on app.sb_levy_rates to service_role;
-- Sätze ab 01.01.2024 (§ 160 Abs. 2 SGB IX): 140 / 245 / 360 / 720 € je Monat und unbesetztem Pflichtplatz
insert into app.sb_levy_rates (year, r1_cents, r2_cents, r3_cents, r4_cents) values (2024, 14000, 24500, 36000, 72000);
