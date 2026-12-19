-- Schlüssel: Nummer auf dem Schlüssel (Prägung/Schließanlage) und Bund (mehrere Schlüssel zusammen erfasst)
alter table app.keys add column if not exists key_mark text;
alter table app.keys add column if not exists bundle text;
