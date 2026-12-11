-- Budget: nur monatlich abgerechnete Pauschalen getrennt speichern (Schalter „nur monatliche Leistungen“, Ahmed 11.12.)
alter table app.budget_site_months
  add column if not exists revenue_monthly bigint,
  add column if not exists revenue_monthly_inc bigint;
