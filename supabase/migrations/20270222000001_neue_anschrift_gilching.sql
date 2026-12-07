-- Umzug Büro: Würmtalstr. 10, 81375 München → Landsberger Str. 18, 82205 Gilching (Ahmed 07.12.2026).
-- Nur Datensätze, die noch die alte Anschrift tragen (von Hand geänderte bleiben unberührt).
-- Sitz der Gesellschaft / Registergericht bleiben (register_court).

update app.company
   set street = 'Landsberger Str. 18', postal_code = '82205', city = 'Gilching'
 where street ilike 'Würmtalstr%10%';

update app.company
   set phone = '+49 8105 774383-0'
 where regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g') like '%8963855496';

-- alte Faxnummer gibt es am neuen Standort nicht
update app.company
   set fax = null
 where regexp_replace(coalesce(fax, ''), '[^0-9]', '', 'g') like '%8999753096';

-- Hauptsitz (Niederlassung München) und interner Kunde/Objekte (Büro, Sonderreinigung)
update app.branches
   set street = 'Landsberger Str. 18', postal_code = '82205', city = 'Gilching'
 where is_main and street ilike 'Würmtalstr%10%';

update app.customers
   set street = 'Landsberger Str. 18', postal_code = '82205', city = 'Gilching'
 where is_internal and street ilike 'Würmtalstr%10%';

update app.sites s
   set street = 'Landsberger Str. 18', postal_code = '82205', city = 'Gilching'
  from app.customers c
 where c.id = s.customer_id and c.is_internal and s.street ilike 'Würmtalstr%10%';
