-- Bestehende Aufgaben „NU-Auftrag freigeben“ mit ihrer Bestellung verknüpfen (Aufgaben-ID = md5('nu-anfrage:' || Bestellung)).
update app.tasks t
   set entity_type = 'subcontract', entity_id = sc.id
  from app.subcontracts sc
 where t.id = md5('nu-anfrage:' || sc.id::text)::uuid
   and t.entity_id is null;
