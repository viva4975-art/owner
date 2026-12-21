-- Ahmed 21.12.: Objektleitung meldet an der NU-Bestellung, dass der Nachunternehmer an einem Tag nicht (vollständig)
-- gearbeitet hat. Solange eine Meldung offen ist, ist die Abrechnung der Bestellung gesperrt (NU-Abrechnung,
-- Freigabe/Zahlung der Eingangsrechnung). Das Büro bearbeitet die Meldung (Abzug netto oder kein Abzug) und gibt die
-- Abrechnung damit wieder frei.
create table app.subcontract_outages (
  id uuid primary key,
  subcontract_id uuid not null references app.subcontracts (id),
  site_id uuid not null references app.sites (id),
  date_from date not null,
  date_to date not null,
  kind text not null check (kind in ('nicht_erschienen', 'teilweise', 'zu_spaet', 'sonstiges')),
  note text,
  covered_by_own boolean not null default false,
  photo_ids uuid[] not null default '{}',
  reported_by text not null,
  reported_at timestamptz not null default now(),
  status text not null default 'offen' check (status in ('offen', 'bearbeitet', 'verworfen')),
  deduction_cents bigint check (deduction_cents is null or deduction_cents >= 0),
  resolution text,
  resolved_by text,
  resolved_at timestamptz,
  -- Abzug schon an einer Eingangsrechnung eingetragen (dann nicht noch einmal in der NU-Abrechnung)
  applied_incoming_id uuid references app.incoming_invoices (id) on delete set null,
  check (date_to >= date_from)
);
create index on app.subcontract_outages (subcontract_id, status);
create index on app.subcontract_outages (status) where status = 'offen';
alter table app.subcontract_outages enable row level security;
create policy subcontract_outages_office on app.subcontract_outages for select to authenticated
  using ((select app.is_office()));
