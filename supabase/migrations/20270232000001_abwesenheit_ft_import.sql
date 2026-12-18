-- Abwesenheiten aus dem Fortytools-Zeitbericht kennzeichnen (Ahmed 18.12.: in der App nachgetragener Urlaub vor dem
-- Fortytools-Stichtag soll als genommen zählen – importierte stecken schon im übernommenen Stand)
alter table app.absences add column if not exists ft_import boolean not null default false;

update app.absences a set ft_import = true
 where not a.ft_import
   and replace(a.id::text, '-', '') = (
     select substr(h, 1, 12) || '4' || substr(h, 14, 3)
            || substr('89ab', ((('x' || substr(h, 17, 1))::bit(4)::int) & 3) + 1, 1) || substr(h, 18)
       from (select md5('ft-abs:' || a.employee_id::text || '|' || a.kind || '|' || a.start_date::text) as h) x);
