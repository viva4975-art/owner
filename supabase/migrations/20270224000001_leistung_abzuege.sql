-- Monatsabzüge an regelmäßigen Leistungen (Ahmed 09.12.2026: „im Dezember wurde einmal vergessen zu reinigen“).
-- Ein Abzug gehört zu einer Leistung und einem Monat; er kommt als Minus-Position auf die Rechnung der Leistung
-- (Monatslauf bzw. sofort in einen offenen Entwurf). Ist der Monat schon ausgestellt, kommt er auf die nächste
-- Rechnung oder wird als Rechnungskorrektur erstellt. Entwurf gelöscht → Abzug wieder offen (on delete set null).
create table app.service_deductions (
  id uuid primary key,
  service_id uuid not null references app.site_services (id) on delete cascade,
  site_id uuid not null references app.sites (id),
  month text not null check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  amount_cents bigint not null check (amount_cents > 0),
  reason text not null check (length(trim(reason)) > 0),
  invoice_id uuid references app.invoices (id) on delete set null,
  correction boolean not null default false,
  created_by text not null,
  created_at timestamptz not null default now()
);
create index on app.service_deductions (service_id, month);
create index on app.service_deductions (site_id);
create index on app.service_deductions (invoice_id);
alter table app.service_deductions enable row level security;
create policy service_deductions_read on app.service_deductions for select to authenticated
  using ((select app.is_office()));
