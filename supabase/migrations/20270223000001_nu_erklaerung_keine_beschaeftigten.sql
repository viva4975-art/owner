-- Nachunternehmer ohne Minijobber / SV-pflichtige Beschäftigte / BG-Beitragspflicht (Ahmed 07.12.2026):
-- statt der Unbedenklichkeitsbescheinigung gilt eine unterschriebene Erklärung „keine solchen Beschäftigten“.
-- Gespeichert als Nachweis-Version mit Kennzeichen; Gültigkeit wie die Bescheinigung (danach neu bestätigen).
alter table app.supplier_documents add column if not exists waiver boolean not null default false;
