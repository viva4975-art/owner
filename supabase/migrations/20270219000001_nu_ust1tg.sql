-- Nachweis: Bescheinigung des Finanzamts nach § 13b Abs. 2 Nr. 4/8 UStG (Vordruck USt 1 TG),
-- höchstens 3 Jahre gültig. Optional: nur wenn der Nachunternehmer selbst nachhaltig
-- Gebäudereinigungs-/Bauleistungen erbringt (dann schuldet er als Leistungsempfänger die USt).
insert into app.supplier_doc_types (id, label, category, required, valid_months, hint, sort) values
  ('ust1tg', 'Bescheinigung § 13b UStG (USt 1 TG)', 'Stammdokumente', 'nein', 36,
   'Finanzamt: Steuerschuldnerschaft bei Gebäudereinigungs-/Bauleistungen, max. 3 Jahre gültig', 65)
on conflict (id) do nothing;
