-- Menü der neuen Oberfläche: „neu“ (nach Aufgaben, Standard) oder „bisher“ (Ahmed 02.12.)
alter table app.user_prefs add column if not exists menu_style text check (menu_style in ('neu', 'bisher'));
