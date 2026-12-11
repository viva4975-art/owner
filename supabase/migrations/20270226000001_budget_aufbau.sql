-- Budget (Ahmed 11.12.): Lohn aufgeteilt (Lohnkosten, Nebenkosten, Feiertag), Material-% und NU-Abschlag je Budget
alter table app.budget_site_months
  add column if not exists labor_gross bigint not null default 0,
  add column if not exists labor_holiday bigint not null default 0;
alter table app.budgets
  add column if not exists material_bp integer not null default 300 check (material_bp between 0 and 5000),
  add column if not exists nu_estimate_bp integer not null default 8000 check (nu_estimate_bp between 0 and 10000);
