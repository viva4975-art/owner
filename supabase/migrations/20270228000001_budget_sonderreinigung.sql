-- Budget: Sonderreiniger (Objekt Sonderreinigung, ohne eigenen Umsatz) als eigene Gemeinkosten-Zeile (Ahmed 11.12.)
alter table app.budget_cost_persons drop constraint if exists budget_cost_persons_category_check;
alter table app.budget_cost_persons add constraint budget_cost_persons_category_check
  check (category in ('lead', 'office', 'gf', 'special', 'none'));
alter table app.budget_cost_persons drop constraint if exists budget_cost_persons_auto_category_check;
alter table app.budget_cost_persons add constraint budget_cost_persons_auto_category_check
  check (auto_category in ('lead', 'office', 'gf', 'special'));
alter table app.budget_person_overrides drop constraint if exists budget_person_overrides_category_check;
alter table app.budget_person_overrides add constraint budget_person_overrides_category_check
  check (category in ('lead', 'office', 'gf', 'special', 'none'));

insert into app.budget_costs (id, budget_id, category, label, amounts, invest, sort)
select gen_random_uuid(), b.id, 'sonderreinigung', 'Sonderreinigung (Lohn + AG-Kosten)',
       array_fill(0::bigint, array[12]), false, 2
  from app.budgets b
 where not exists (select 1 from app.budget_costs c where c.budget_id = b.id and c.category = 'sonderreinigung');
