-- Internes Objekt „Objekt unbekannt“ (Ahmed 19.12.): z. B. für Schlüssel, deren Objekt (noch) nicht bekannt ist.
-- Beim internen Kunden „Viva-Deluxe intern“ – keine Rechnungen. Später dem richtigen Objekt zuordnen.
insert into app.sites (id, customer_id, site_no, name, street, postal_code, city)
select md5('intern:unbekannt')::uuid, c.id, 'INT-UNBEK', 'Objekt unbekannt', c.street, c.postal_code, c.city
  from app.customers c
 where c.id = md5('intern:kunde')::uuid
   and not exists (select 1 from app.sites s where s.customer_id = c.id and lower(s.name) = 'objekt unbekannt')
on conflict do nothing;
