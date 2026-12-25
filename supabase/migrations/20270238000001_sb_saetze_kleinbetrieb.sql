-- Ausgleichsabgabe: Sätze ab Erhebungsjahr 2025 und Kleinbetriebsregel (§ 160 Abs. 2 S. 2 SGB IX), Audit 25.12.2026.
-- < 40 Arbeitsplätze: weniger als 1 besetzt = Satz 1, niemand = zero40; < 60: weniger als 2 = Satz 1, weniger als 1 =
-- Satz 2, niemand = zero60.
alter table app.sb_levy_rates
  add column if not exists zero40_cents bigint not null default 21000,
  add column if not exists zero60_cents bigint not null default 41000;
insert into app.sb_levy_rates (year, r1_cents, r2_cents, r3_cents, r4_cents, zero40_cents, zero60_cents, updated_by)
values (2025, 15500, 27500, 40500, 81500, 23500, 46500, 'system')
on conflict (year) do nothing;
