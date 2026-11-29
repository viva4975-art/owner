-- 100-Tage-Plan neu (Ahmed 29.11.: Reihenfolge wie ein Konzern, ohne Gewerbe/Betriebsnummer/Finanzamt).
-- Bereits angelegte Standard-Pläne werden nur entfernt, wenn daran noch nichts bearbeitet wurde
-- (kein Schritt erledigt, kein Zuständiger, keine Notiz). Danach „100-Tage-Plan anlegen“ legt den neuen an.
delete from app.branch_plan_items i
 where not exists (
   select 1 from app.branch_plan_items x
    where x.branch_id = i.branch_id
      and (x.done_at is not null or x.owner is not null or x.note is not null))
   and exists (
   select 1 from app.branch_plan_items y
    where y.branch_id = i.branch_id and y.title like 'Gewerbe für die Betriebsstätte%');
