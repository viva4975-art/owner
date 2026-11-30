-- Ahmed 30.11.: Leistungen „je Woche“ (Einheit WEE, Menge = Kalenderwochen mit Leistungstag) und
-- Positionsnummer aus dem Leistungsverzeichnis des Kunden (z. B. „1.1.1“), steht auf der Rechnung vor dem Text.
alter table app.site_services add column if not exists lv_pos text;
