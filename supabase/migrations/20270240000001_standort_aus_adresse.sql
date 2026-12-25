-- Standort je Objekt automatisch aus der Adresse (Audit 25.12.2026); von Hand gesetzte Standorte bleiben unberührt
alter table app.sites
  add column if not exists geo_source text check (geo_source in ('hand', 'adresse', 'aus')),
  add column if not exists geo_address text,
  add column if not exists geo_tried_at timestamptz;
update app.sites set geo_source = 'hand' where geo_lat is not null and geo_source is null;
