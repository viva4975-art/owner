-- Schlüsselbuch: Platz im Schlüsselkasten (Haken-/Fach-Nr.), an dem ein nicht ausgegebener Schlüssel im Büro hängt
alter table app.keys add column if not exists box_slot text;
