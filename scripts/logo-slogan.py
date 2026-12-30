"""Logo mit Slogan („Qualität, die Vertrauen schafft.“) in Druckauflösung aus dem Briefpapier ausschneiden.

Aufruf: python3 -I scripts/logo-slogan.py
→ assets/web/logo-slogan.png (Originalfarben, durchsichtig) und assets/web/logo-slogan-hell.png (weiß für Bordeaux)
→ assets/web/logo-druck.png: dasselbe ohne Slogan, für Geräte-Etiketten (Slogan dort zu klein zum Lesen)
Für alles Gedruckte/Große; nur die kleinen Kopfzeilen (≈ 30 px) nutzen weiter logo-transparent/-hell.png.
"""
from pathlib import Path
from PIL import Image, ImageChops

ROOT = Path(__file__).resolve().parent.parent
BOX = (150, 40, 1300, 370)  # Bereich des Logos auf dem Briefpapier (2382 × 3369 px)
src = Image.open(ROOT / 'assets/briefpapier/viva-deluxe-a4.jpg').convert('RGB').crop(BOX)
# JPEG-Rauschen im Weiß entfernen, dann auf den Inhalt zuschneiden
r, g, b = src.split()
alpha = ImageChops.invert(ImageChops.darker(ImageChops.darker(r, g), b)).point(lambda a: 0 if a < 14 else a)
box = alpha.getbbox()
src, alpha = src.crop(box), alpha.crop(box)
lum = src.convert('L')
color = Image.new('RGBA', src.size)
light = Image.new('RGBA', src.size)
cp, lp, sp, ap, gp = color.load(), light.load(), src.load(), alpha.load(), lum.load()
for y in range(src.height):
    for x in range(src.width):
        a = ap[x, y]
        if not a:
            lp[x, y] = (255, 255, 255, 0)
            continue
        cp[x, y] = tuple(max(0, min(255, round((c - (255 - a)) * 255 / a))) for c in sp[x, y]) + (a,)
        lp[x, y] = (255, 255, 255, min(255, round((255 - gp[x, y]) * 1.35)))
color.save(ROOT / 'assets/web/logo-slogan.png', optimize=True)
light.save(ROOT / 'assets/web/logo-slogan-hell.png', optimize=True)
# Ohne Slogan: alles bis zur Linie unter „Gebäudedienstleister · Meisterbetrieb“
druck = color.crop((0, 0, color.width, 248))
druck = druck.crop(druck.getchannel('A').getbbox())
druck.save(ROOT / 'assets/web/logo-druck.png', optimize=True)
print(color.size, druck.size)
