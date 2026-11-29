-- Niederlassungen (Ahmed 29.11.: Stuttgart aufbauen, „in der App alles gleich, mit Wechsel zur Niederlassung“).
-- Eine Firma (gleiche Rechnungsnummern, gleiche Buchhaltung) – Niederlassung ist nur Zuordnung + Filter.
create table if not exists app.branches (
  id uuid primary key,
  code text not null unique check (code ~ '^[A-Z]{2,5}$'),
  name text not null check (length(trim(name)) between 1 and 80),
  street text,
  postal_code text,
  city text,
  -- Bundesland für Feiertage: BY = Bayern (mit Mariä Himmelfahrt), BW = Baden-Württemberg
  region text not null default 'BY' check (region in ('BY', 'BW')),
  is_main boolean not null default false,
  phone text,
  email text,
  active boolean not null default true,
  sort smallint not null default 0,
  created_at timestamptz not null default now()
);
alter table app.branches enable row level security;
create policy branches_read on app.branches for select to authenticated using (true);
grant select on app.branches to authenticated;
grant all on app.branches to service_role;

insert into app.branches (id, code, name, street, postal_code, city, region, is_main, sort)
select '0b7a6c1e-0000-4000-8000-00000000a001', 'MUC', 'München', c.street, c.postal_code, c.city, 'BY', true, 1
  from (select street, postal_code, city from app.company where id = 1
        union all select null, null, 'München' where not exists (select 1 from app.company)) c
on conflict (id) do nothing;
insert into app.branches (id, code, name, street, postal_code, city, region, is_main, sort, email)
values ('0b7a6c1e-0000-4000-8000-00000000a002', 'STG', 'Stuttgart', 'Königstr. 5', '70173', 'Stuttgart', 'BW', false, 2,
        'stuttgart@viva-deluxe-reinigung.de')
on conflict (id) do nothing;

-- Zuordnung: leer = Hauptsitz (München). Bestand bleibt leer → zählt als München.
alter table app.customers add column if not exists branch_id uuid references app.branches (id);
alter table app.sites add column if not exists branch_id uuid references app.branches (id);
alter table app.employees add column if not exists branch_id uuid references app.branches (id);
alter table app.prospects add column if not exists branch_id uuid references app.branches (id);
alter table app.tenders add column if not exists branch_id uuid references app.branches (id);
create index if not exists customers_branch on app.customers (branch_id) where branch_id is not null;
create index if not exists sites_branch on app.sites (branch_id) where branch_id is not null;
create index if not exists employees_branch on app.employees (branch_id) where branch_id is not null;
create index if not exists prospects_branch on app.prospects (branch_id) where branch_id is not null;

-- Gewählte Niederlassung je Benutzer (leer = alle)
alter table app.user_prefs add column if not exists branch_id uuid;

-- Aufbauplan je Niederlassung (Schritte zum Abhaken, nur anhängen/ändern mit Protokoll)
create table if not exists app.branch_plan_items (
  id uuid primary key,
  branch_id uuid not null references app.branches (id) on delete cascade,
  phase text not null check (length(phase) between 1 and 60),
  title text not null check (length(trim(title)) between 1 and 200),
  sort smallint not null default 0,
  owner text check (owner is null or length(owner) <= 80),
  due_on date,
  done_at timestamptz,
  done_by text,
  note text check (note is null or length(note) <= 500),
  created_at timestamptz not null default now()
);
create index if not exists branch_plan_items_branch on app.branch_plan_items (branch_id, sort);
alter table app.branch_plan_items enable row level security;
create policy branch_plan_items_office on app.branch_plan_items for select to authenticated using ((select app.is_office()));
grant select on app.branch_plan_items to authenticated;
grant all on app.branch_plan_items to service_role;
