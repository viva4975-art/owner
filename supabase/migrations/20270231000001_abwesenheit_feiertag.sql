-- Ahmed 18.12.: Feiertag innerhalb einer Abwesenheit (Urlaub, unbezahlt …) = Feiertagslohn (Entgeltfortzahlung);
-- je Abwesenheit abwählbar (dann wird der Feiertag nicht bezahlt).
alter table app.absences add column if not exists holiday_lfz boolean not null default true;
