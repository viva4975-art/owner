-- Budget: Nachunternehmer nur aus regelmäßigen Bestellungen getrennt speichern (Schalter „nur monatliche“, Ahmed 11.12.)
alter table app.budget_site_months add column if not exists sub_monthly bigint;
