/**
 * Aushänge für den Putzraum (Ahmed 14.10.: „alle Aushänge in einen Button … wie reinigt man den Wagen, die
 * Waschmaschine, mit Piktogrammen, einfach schön“). Je Aushang eine A4-Seite ohne Briefpapier: Bordeaux-Kopfband mit
 * Piktogramm, nummerierte Schritt-Karten mit Symbol, Kästen „So ist es richtig“ / „Niemals“.
 *
 * Die Texte sind firmenweit änderbar (Einstellungen → Objektordner-Vorlagen → Aushänge): Schritte ändern, löschen,
 * hinzufügen, Aushänge ausschalten oder eigene anlegen. Platzhalter wie {objektleitung} werden je Objekt gefüllt;
 * leere Platzhalter verschwinden samt Zeile.
 * Bewusst keine festen Dosierungen/Temperaturen ohne Herstellerangabe – die stehen beim Produkt bzw. Pflegeetikett.
 */
import { readFile } from 'node:fs/promises';
import { type PDFDocument, type PDFImage, rgb, type RGB } from '@cantoo/pdf-lib';
import { formatDateDe } from '../domain/invoice/calc.js';
import { FORM_COLORS, FORM_X, type FormDoc } from './form-doc.js';
import { PICTOS, type PictoName, drawPicto, drawPictoBadge } from './pictos.js';

export const SKETCHES = {
  reinigungswagen: 'Reinigungswagen',
  waschmaschine: 'Waschmaschine',
  farbsystem: 'Farbsystem (4 Bereiche)',
  hautschutz: 'Hautschutz (4 Hände)',
  sanitaer: 'Sanitärraum',
  boden: 'Bodenreinigung (Raum von oben)',
  scheuersaug: 'Scheuersaugmaschine',
  waesche: 'Mopps & Tücher waschen',
  putzraum: 'Putzraum',
} as const;
export type SketchName = keyof typeof SKETCHES;

export type PosterColor = 'rot' | 'gelb' | 'blau' | 'gruen';
export interface PosterStep {
  icon: PictoName;
  title: string;
  text: string;
  color?: PosterColor;
}
/** notfall/farben/hautschutz haben feste Datenteile (Telefonnummern, Kontakte, Dosiertabelle), text nur Schritte */
export type PosterKind = 'notfall' | 'farben' | 'text';
export interface PosterDef {
  key: string;
  kind: PosterKind;
  title: string;
  icon: PictoName;
  /** Zeile unter den Schritten bzw. Einleitung */
  intro: string;
  /** Skizze mit nummerierten Stellen (Nummern = Schritte), assets/aushaenge/skizze-<name>.png */
  sketch?: SketchName;
  steps: PosterStep[];
  dos: string[];
  donts: string[];
  note: string;
  active: boolean;
  /** von uns vorgegeben (zurücksetzbar) – sonst eigener Aushang (löschbar) */
  builtin: boolean;
}

export const PICTO_NAMES = Object.keys(PICTOS) as PictoName[];
export const PICTO_LABELS: Partial<Record<PictoName, string>> = {
  phone: 'Telefon',
  alert: 'Achtung',
  cross: 'Erste Hilfe',
  pin: 'Ort',
  user: 'Person',
  house: 'Gebäude',
  exit: 'Ausgang',
  people: 'Personen',
  hand: 'Hand',
  tube: 'Creme',
  droplet: 'Tropfen',
  wash: 'Waschen',
  cart: 'Reinigungswagen',
  bucket: 'Eimer',
  trash: 'Abfall',
  wipe: 'Tuch',
  mop: 'Mopp',
  bag: 'Sack',
  bottle: 'Flasche',
  spray: 'Sprühflasche',
  lid: 'Behälter',
  washer: 'Waschmaschine',
  thermo: 'Temperatur',
  filter: 'Sieb / Filter',
  door: 'Tür / Raum',
  sun: 'Trocknen',
  air: 'Lüften',
  book: 'Unterlagen',
  cup: 'Getränk',
  ladder: 'Leiter',
  check: 'Haken',
  x: 'Verbot',
  mix: 'Nicht mischen',
  palette: 'Farben',
  clock: 'Uhrzeit',
  doc: 'Dokument',
  key: 'Schlüssel',
  calendar: 'Kalender',
  wheel: 'Rad',
  power: 'Ein/Aus',
  tap: 'Wasserhahn',
};

/** Platzhalter, die in allen Texten gehen (Hilfe in den Einstellungen) */
export const POSTER_PLACEHOLDERS: [string, string][] = [
  ['{objekt}', 'Objektname'],
  ['{adresse}', 'Adresse des Objekts'],
  ['{objektleitung}', 'Name der Objektleitung'],
  ['{objektleitung_tel}', 'Telefon der Objektleitung'],
  ['{putzraum}', 'Lage des Putzraums'],
  ['{abfall_platz}', 'Müll-Sammelplatz'],
  ['{hautschutz}', 'Hautschutz-Produkt'],
  ['{hautreinigung}', 'Hautreinigungs-Produkt'],
  ['{hautpflege}', 'Hautpflege-Produkt'],
  ['{betriebsarzt}', 'Betriebsarzt'],
];

const s = (icon: PictoName, title: string, text: string, color?: PosterColor): PosterStep =>
  color ? { icon, title, text, color } : { icon, title, text };

export const DEFAULT_POSTERS: PosterDef[] = [
  {
    key: 'notfall',
    kind: 'notfall',
    title: 'Notfall & Kontakte',
    icon: 'alert',
    intro: 'Bei einem Unfall',
    steps: [
      s(
        'cross',
        'Erste Hilfe',
        'Ruhe bewahren, auf eigene Sicherheit achten, Verletzte betreuen, Ersthelfer holen.',
      ),
      s(
        'phone',
        'Notruf 112',
        'Wo ist es passiert? Was ist passiert? Wie viele Verletzte? Warten auf Rückfragen.',
      ),
      s('user', 'Objektleitung anrufen', 'Sofort Bescheid geben – auch bei kleinen Verletzungen.'),
      s('book', 'Eintragen', 'Jede Erste-Hilfe-Leistung ins Verbandbuch, jeden Arbeitsunfall melden.'),
    ],
    dos: [],
    donts: [],
    note: '',
    active: true,
    builtin: true,
  },
  {
    key: 'farben',
    kind: 'farben',
    title: 'Farbsystem & Dosierung',
    icon: 'palette',
    sketch: 'farbsystem',
    intro: 'Jede Farbe hat ihren Bereich – Tücher, Eimer und Handschuhe nie zwischen den Bereichen wechseln.',
    steps: [
      s(
        'wipe',
        'Rot – WC und Urinal',
        'Toilettenbecken, Urinale, WC-Sitze und der Bereich direkt darum.',
        'rot',
      ),
      s('wash', 'Gelb – Sanitär', 'Waschbecken, Armaturen, Spiegel, Fliesen, Duschen, Trennwände.', 'gelb'),
      s(
        'house',
        'Blau – Büro und Möbel',
        'Tische, Stühle, Schränke, Fensterbänke, Türen, Heizkörper.',
        'blau',
      ),
      s(
        'cup',
        'Grün – Küche',
        'Teeküchen, Küchen, Speiseräume – alles mit Kontakt zu Lebensmitteln.',
        'gruen',
      ),
    ],
    dos: ['Erst Wasser, dann Reiniger', 'Dosierhilfe benutzen', 'Für jeden Bereich frische Tücher'],
    donts: ['Reinigungsmittel mischen', 'Nach Gefühl dosieren', 'Rote Tücher außerhalb des WC benutzen'],
    note: 'Überdosierung schadet Oberflächen und Haut. Sicherheitsdatenblätter liegen im Objektordner.',
    active: true,
    builtin: true,
  },
  {
    key: 'hautschutz',
    kind: 'text',
    title: 'Hautschutzplan',
    icon: 'hand',
    sketch: 'hautschutz',
    intro: 'Feuchtarbeit und Reinigungsmittel belasten die Haut. So bleibt sie gesund:',
    steps: [
      s('tube', 'Vor der Arbeit', 'Hautschutz auftragen – auch nach jeder Pause.\n{hautschutz}'),
      s(
        'hand',
        'Bei Nassarbeit',
        'Schutzhandschuhe tragen. Bei längerem Tragen Baumwoll-Unterziehhandschuhe.',
      ),
      s(
        'wash',
        'Vor Pausen und nach der Arbeit',
        'Hände mild reinigen und gründlich abtrocknen.\n{hautreinigung}',
      ),
      s('droplet', 'Nach der Arbeit', 'Hände eincremen.\n{hautpflege}'),
    ],
    dos: ['Handschuhe nur auf saubere, trockene Hände', 'Hautveränderungen sofort melden'],
    donts: ['Ringe oder Uhr bei Nassarbeit', 'Hände mit Reinigungsmittel waschen'],
    note: 'Nasse Hände oder Handschuhe mehr als 2 Stunden am Tag gelten als Feuchtarbeit (TRGS 401) – Vorsorge beim Betriebsarzt: {betriebsarzt}',
    active: true,
    builtin: true,
  },
  {
    key: 'sanitaer',
    kind: 'text',
    title: 'Sanitärräume richtig reinigen',
    icon: 'wash',
    sketch: 'sanitaer',
    intro: 'Immer von sauber nach schmutzig, von oben nach unten.',
    steps: [
      s('trash', 'Abfall', 'Abfalleimer und Hygienebehälter leeren, neue Beutel einsetzen.'),
      s('bag', 'Auffüllen', 'Seife, Papierhandtücher und Toilettenpapier auffüllen.'),
      s('wash', 'Waschbecken & Spiegel', 'Gelbes Tuch: Spiegel, Armaturen, Waschbecken, Ablagen, Fliesen.'),
      s(
        'wipe',
        'WC und Urinal zuletzt',
        'Rotes Tuch: erst außen, dann Sitz, zuletzt Becken innen mit der Bürste.',
      ),
      s('mop', 'Boden', 'Von hinten zur Tür hin wischen – nicht durch nasse Flächen laufen.'),
      s('check', 'Kontrolle', 'Geruch, Spritzer, Papier – alles in Ordnung? Dann Licht aus.'),
    ],
    dos: ['Handschuhe tragen', 'Warnschild „Rutschgefahr“ aufstellen'],
    donts: [
      'Gelbes und rotes Tuch vertauschen',
      'Reiniger direkt in das WC kippen und stehen lassen ohne Bürste',
    ],
    note: '',
    active: true,
    builtin: true,
  },
  {
    key: 'wagen',
    kind: 'text',
    title: 'Reinigungswagen pflegen und bestücken',
    icon: 'cart',
    sketch: 'reinigungswagen',
    intro: 'Nach jeder Schicht diese 10 Punkte erledigen. Die Nummern in der Skizze zeigen, wo am Wagen.',
    steps: [
      s(
        'trash',
        'Müllsack leeren und neu einsetzen',
        'Vollen Sack zuknoten, entsorgen, neuen Sack einsetzen.',
      ),
      s(
        'droplet',
        'Schmutzwasser ausleeren',
        'Roten Eimer nur im Ausguss leeren – nicht ins Handwaschbecken.',
      ),
      s(
        'bucket',
        'Eimer und Presse ausspülen',
        'Beide Eimer und Presse klar ausspülen, umgedreht trocknen lassen.',
      ),
      s(
        'bag',
        'Mopps und Tücher in den Wäschesack',
        'Benutzte Mopps und Tücher nie wieder verwenden – ab in die Wäsche.',
      ),
      s('palette', 'Farbeimer reinigen', 'Auswaschen und trocknen. Farben nie vertauschen – Rot nur für WC.'),
      s(
        'spray',
        'Sprühflaschen kontrollieren',
        'Nur beschriftete Flaschen, Deckel zu, nichts ohne Etikett umfüllen.',
      ),
      s('wipe', 'Griff und Ablagen abwischen', 'Wagen außen feucht abwischen – Griff, Ablagen, Deckel.'),
      s('wheel', 'Räder kontrollieren', 'Haare und Fäden entfernen, damit der Wagen leicht rollt.'),
      s('cart', 'Wagen neu bestücken', 'Frische Mopps, Tücher, Handschuhe, Müllsäcke und Mittel auffüllen.'),
      s(
        'door',
        'Wagen ordentlich abstellen',
        'In der Reinigungskammer abstellen. Mittel nie offen stehen lassen.',
      ),
    ],
    dos: [],
    donts: [],
    note: '',
    active: true,
    builtin: true,
  },
  {
    key: 'waschmaschine',
    kind: 'text',
    title: 'Waschmaschine bedienen und pflegen',
    icon: 'washer',
    sketch: 'waschmaschine',
    intro:
      'Nach jedem Waschgang diese 10 Punkte erledigen. Die Nummern in der Skizze zeigen, wo an der Maschine.',
    steps: [
      s('washer', 'Wäsche sofort entnehmen', 'Gleich nach Programmende raus – nasse Wäsche riecht schnell.'),
      s('wipe', 'Türdichtung reinigen', 'Gummi abwischen, Haare, Klettreste und Wasser entfernen.'),
      s('spray', 'Türglas innen abwischen', 'Schmutz und Waschmittelreste mit feuchtem Tuch entfernen.'),
      s('droplet', 'Waschmittelschublade reinigen', 'Herausziehen, Reste ausspülen, trocknen lassen.'),
      s(
        'filter',
        'Flusensieb reinigen (1× pro Woche)',
        'Klappe öffnen, Wasser auffangen, Sieb säubern, fest zudrehen.',
      ),
      s('wipe', 'Gehäuse außen reinigen', 'Bedienfeld, Tür und Oberseite feucht abwischen.'),
      s('power', 'Programm auf AUS stellen', 'Wahlschalter auf AUS drehen, Gerät ausschalten.'),
      s('tap', 'Wasserhahn zudrehen', 'Nach Arbeitsende Zulauf schließen – schützt vor Wasserschäden.'),
      s(
        'door',
        'Tür und Schublade offen lassen',
        'Spaltbreit offen, damit alles trocknet – keine Gerüche, kein Schimmel.',
      ),
      s(
        'thermo',
        'Hygiene-Waschgang 1× pro Woche',
        'Leer bei 90 °C waschen. Defekte sofort dem Vorarbeiter melden.',
      ),
    ],
    dos: [],
    donts: [],
    note: '',
    active: true,
    builtin: true,
  },
  {
    key: 'waesche',
    kind: 'text',
    title: 'Mopps & Tücher waschen',
    icon: 'mop',
    sketch: 'waesche',
    intro: 'Saubere Mopps und Tücher sind die Grundlage für hygienisches Reinigen.',
    steps: [
      s('palette', 'Sortieren', 'Nach Farben trennen. Rote Tücher (WC) möglichst getrennt waschen.'),
      s('mop', 'Ausschütteln', 'Grobe Verschmutzungen entfernen. Nasse Mopps nicht lange liegen lassen.'),
      s(
        'washer',
        'Beladen',
        'Trommel höchstens zu drei Vierteln füllen. Keine Fremdkörper (Klammern, Papier).',
      ),
      s('thermo', 'Temperatur', 'Nach Pflegeetikett waschen – Mikrofaser meist 60 °C.'),
      s(
        'droplet',
        'Waschmittel',
        'Nach Herstellerangabe dosieren. Kein Weichspüler – Mikrofaser reinigt sonst nicht mehr.',
      ),
      s('sun', 'Trocknen', 'Sofort herausnehmen und trocknen (Trockner nach Pflegeetikett).'),
      s('bag', 'Lagern', 'Saubere Wäsche trocken und getrennt von benutzter aufbewahren.'),
    ],
    dos: [],
    donts: ['Weichspüler', 'Feuchte Wäsche in der Maschine liegen lassen'],
    note: '',
    active: true,
    builtin: true,
  },
  {
    key: 'boden',
    kind: 'text',
    title: 'Böden richtig wischen',
    icon: 'mop',
    sketch: 'boden',
    intro:
      'Von sauber nach schmutzig, von hinten zur Tür. Die Nummern in der Skizze gehören zu den Schritten.',
    steps: [
      s('alert', 'Warnschild aufstellen', 'Vor dem Wischen „Rutschgefahr“ am Eingang aufstellen.'),
      s(
        'trash',
        'Grobschmutz entfernen',
        'Erst kehren oder saugen – Sand und Krümel zerkratzen sonst den Boden.',
      ),
      s('mop', 'Mopp vorbereiten', 'Frischen Mopp nehmen, Reiniger nach Herstellerangabe dosieren.'),
      s(
        'mop',
        'In Schlangenlinien wischen',
        'Rückwärts von hinten zur Tür – nicht über nasse Flächen laufen.',
      ),
      s('check', 'Ecken und Kanten', 'Ränder, Ecken und unter Möbeln nicht vergessen.'),
      s(
        'bag',
        'Mopp wechseln',
        'Für jeden Raum einen frischen Mopp. Benutzten in den Wäschesack – nie im Wischwasser auswaschen.',
      ),
    ],
    dos: ['Holz und Linoleum nur nebelfeucht wischen'],
    donts: ['Zu nass wischen', 'Mit dem benutzten Mopp in den nächsten Raum'],
    note: '',
    active: true,
    builtin: true,
  },
  {
    key: 'scheuersaug',
    kind: 'text',
    title: 'Scheuersaugmaschine bedienen und pflegen',
    icon: 'cart',
    sketch: 'scheuersaug',
    intro:
      'Nur nach Einweisung benutzen. Betriebsanleitung des Herstellers beachten. Die Nummern in der Skizze gehören zu den Schritten.',
    steps: [
      s(
        'droplet',
        'Frischwassertank füllen',
        'Wasser einfüllen, Reiniger nach Herstellerangabe – schäumende Mittel nur, wenn freigegeben.',
      ),
      s('check', 'Bürste oder Pad prüfen', 'Richtiges Pad für den Boden einsetzen, abgenutzte tauschen.'),
      s(
        'check',
        'Saugfuß prüfen',
        'Gummilippen sauber und ohne Risse – sonst bleiben Streifen und Wasser liegen.',
      ),
      s(
        'power',
        'Langsam in Bahnen arbeiten',
        'Bahnen leicht überlappen, Warnschild „Rutschgefahr“ aufstellen.',
      ),
      s('droplet', 'Schmutzwasser ablassen', 'Nach der Arbeit über den Schlauch nur im Ausguss entleeren.'),
      s('sun', 'Tanks ausspülen', 'Beide Tanks klar ausspülen, Deckel offen lassen – keine Gerüche.'),
      s('wipe', 'Bürste und Saugfuß reinigen', 'Abnehmen, Haare und Fäden entfernen, abspülen.'),
      s(
        'power',
        'Akku laden',
        'Ladegerät anschließen, nur im gut belüfteten Raum laden. Defekte sofort melden.',
      ),
    ],
    dos: [],
    donts: ['Weiterarbeiten, wenn der Schmutzwassertank voll ist', 'Über Kabel oder Kanten fahren'],
    note: '',
    active: true,
    builtin: true,
  },
  {
    key: 'putzraum',
    kind: 'text',
    title: 'Ordnung im Putzraum',
    icon: 'door',
    sketch: 'putzraum',
    intro: 'Putzraum: {putzraum}',
    steps: [
      s(
        'bottle',
        'Reinigungsmittel',
        'Nur in Originalgebinden, verschlossen, im Regal – nicht auf dem Boden, nicht über Kopfhöhe.',
      ),
      s(
        'key',
        'Abschließen',
        'Putzraum immer abschließen – Reinigungsmittel unzugänglich für Unbefugte und Kinder.',
      ),
      s('mop', 'Mopps & Tücher', 'Saubere und benutzte getrennt, benutzte in den Wäschesack.'),
      s(
        'cart',
        'Wagen & Maschinen',
        'Sauber zurückstellen, Maschinen ausschalten, Kabel aufrollen, Akkus laden.',
      ),
      s('air', 'Lüften', 'Raum lüften, nasse Sachen zum Trocknen ausbreiten.'),
      s('book', 'Unterlagen', 'Objektordner, Betriebsanweisungen und Sicherheitsdatenblätter liegen hier.'),
    ],
    dos: ['Verschüttetes sofort aufwischen', 'Leere Gebinde entsorgen'],
    donts: ['Essen, Getränke, private Sachen', 'Fluchtwege und Türen zustellen'],
    note: '',
    active: true,
    builtin: true,
  },
];

/**
 * Aushänge für die Spülküche (Objektordner „Spülküche“, Ahmed 23.12.2026). Feste Texte; Temperaturen und Dosierung
 * bewusst ohne Zahlen – sie stehen an der Maschine bzw. in der Betriebsanleitung des Herstellers.
 */
const sp = (p: Omit<PosterDef, 'active' | 'builtin' | 'kind'>): PosterDef => ({
  ...p,
  kind: 'text',
  active: true,
  builtin: true,
});
export const SPUEL_POSTERS: PosterDef[] = [
  sp({
    key: 'spuel-ablauf',
    title: 'Ablauf in der Spülküche',
    icon: 'cup',
    intro: 'Immer der Reihe nach – unrein und rein bleiben getrennt.',
    steps: [
      s(
        'cart',
        'Annehmen',
        'Tabletts und Wagen an der Rückgabe annehmen, Wagen nicht in Laufwegen abstellen.',
      ),
      s(
        'trash',
        'Abräumen',
        'Speisereste in die Speiserestetonne, Servietten und Verpackungen in den Restmüll.',
      ),
      s(
        'mix',
        'Sortieren',
        'Teller, Schüsseln, Tassen, Gläser, Besteck und Tabletts getrennt in passende Körbe.',
      ),
      s(
        'droplet',
        'Vorspülen',
        'Grobe Reste abbrausen, Besteck einweichen – eingetrocknete Reste nicht abkratzen.',
      ),
      s('washer', 'Spülen', 'Körbe in die Maschine bzw. aufs Band, nicht überladen, Gläser nach oben offen.'),
      s('check', 'Kontrollieren', 'Sauber, trocken, ohne Flecken? Sonst noch einmal durchlaufen lassen.'),
      s('hand', 'Einräumen', 'Erst Hände waschen, dann sauberes Geschirr trocken und geschützt einräumen.'),
    ],
    dos: ['Unrein- und Reinseite trennen', 'Bruch sofort in den Bruchbehälter'],
    donts: ['Sauberes Geschirr mit schmutzigen Händen anfassen', 'Messer ins Spülbecken legen'],
    note: 'Fragen zum Ablauf: Objektleitung {objektleitung} {objektleitung_tel}',
  }),
  sp({
    key: 'spuel-maschine',
    title: 'Spülmaschine bedienen und pflegen',
    icon: 'washer',
    intro: 'Werte für Temperatur und Dosierung stehen an der Maschine bzw. in der Betriebsanleitung.',
    steps: [
      s('filter', 'Vor dem Start', 'Siebe, Filter und Vorhänge einsetzen, Ablaufstopfen schließen.'),
      s('power', 'Einschalten', 'Maschine einschalten, Tanks füllen und aufheizen lassen.'),
      s(
        'bottle',
        'Reiniger prüfen',
        'Füllstand Reiniger und Klarspüler prüfen – Wechsel nur mit Schutzbrille und Handschuhen.',
      ),
      s('thermo', 'Temperatur', 'Erst spülen, wenn die Temperaturanzeige die Sollwerte erreicht hat.'),
      s(
        'alert',
        'Bei Störung',
        'Not-Aus bzw. ausschalten, Objektleitung anrufen – nie in die laufende Maschine greifen.',
      ),
      s('power', 'Schichtende', 'Ausschalten, Tanks entleeren, Siebe, Filter und Vorhänge reinigen.'),
      s('air', 'Trocknen', 'Innenraum auswischen, Türen bzw. Hauben offen lassen zum Trocknen.'),
    ],
    dos: ['Haube erst nach Programmende öffnen', 'Dampf kurz abziehen lassen'],
    donts: ['Schutzeinrichtungen überbrücken', 'Reiniger von Hand in den Tank kippen'],
    note: 'Reparaturen nur durch den Kundendienst des Kunden. Störungen der Objektleitung melden.',
  }),
  sp({
    key: 'spuel-schwarz',
    title: 'Schwarzgeschirr (Töpfe, Bleche, GN-Behälter)',
    icon: 'bucket',
    intro: 'Grobes zuerst entfernen, dann einweichen – spart Kraft und Reiniger.',
    steps: [
      s('trash', 'Entleeren', 'Reste vollständig ausleeren, Fett nicht in den Ablauf.'),
      s('droplet', 'Einweichen', 'Angebranntes mit warmem Wasser einweichen lassen.'),
      s('wipe', 'Vorreinigen', 'Mit Schaber oder Bürste lösen – keine Stahlwolle auf beschichteten Teilen.'),
      s('washer', 'Spülen', 'In der Topfspülmaschine oder im Spülbecken mit Bürste spülen.'),
      s('check', 'Trocknen', 'Kopfüber trocknen lassen, nur trocken stapeln und einräumen.'),
    ],
    dos: ['Schwere Töpfe zu zweit heben', 'Wasserdichte Schürze und lange Handschuhe tragen'],
    donts: ['Heiße Töpfe ohne Handschuhe anfassen', 'Messer im Spülbecken liegen lassen'],
    note: '',
  }),
  sp({
    key: 'spuel-hygiene',
    title: 'Hygiene in der Spülküche',
    icon: 'wash',
    intro: 'Wir arbeiten im Lebensmittelbereich – Sauberkeit schützt die Gäste.',
    steps: [
      s(
        'wash',
        'Hände waschen',
        'Vor Arbeitsbeginn, nach Pausen, nach WC, vor dem Umgang mit sauberem Geschirr.',
      ),
      s('user', 'Saubere Kleidung', 'Saubere Arbeitskleidung, Haare zusammengebunden, Schmuck und Uhr ab.'),
      s('mix', 'Trennen', 'Unrein (Annahme) und rein (Ausgabe) strikt trennen – keine Wege über Kreuz.'),
      s(
        'alert',
        'Krank? Melden!',
        'Bei Durchfall, Erbrechen, Fieber, eitrigen Wunden: nicht arbeiten, sofort der Objektleitung melden.',
      ),
      s('cross', 'Wunden', 'Kleine Wunden mit wasserdichtem Pflaster abdecken und Handschuhe tragen.'),
      s('cup', 'Kein Essen', 'Essen, Trinken und Rauchen nur im Pausenbereich.'),
    ],
    dos: ['Belehrung nach § 43 IfSG mitbringen', 'Einmal im Jahr Hygieneschulung'],
    donts: ['Krank zur Arbeit kommen', 'Handy auf der Reinseite benutzen'],
    note: 'Tätigkeitsverbot nach § 42 Infektionsschutzgesetz bei ansteckenden Magen-Darm-Erkrankungen – im Zweifel Objektleitung fragen.',
  }),
  sp({
    key: 'spuel-sicher',
    title: 'Sicher arbeiten in der Spülküche',
    icon: 'alert',
    intro: 'Die häufigsten Unfälle: Ausrutschen, Verbrühen, Schneiden.',
    steps: [
      s('mop', 'Rutschgefahr', 'Nasses und Verschüttetes sofort aufnehmen, rutschhemmende Schuhe tragen.'),
      s('thermo', 'Verbrühung', 'Heißes Wasser und Dampf: Haube langsam öffnen, Körbe abkühlen lassen.'),
      s(
        'x',
        'Bruch',
        'Bruch nie mit der Hand aus dem Wasser holen – Wasser ablassen, Schnittschutzhandschuhe.',
      ),
      s(
        'bottle',
        'Chemie',
        'Nur über die Dosieranlage, nie mischen. Spritzer ins Auge: sofort lange mit Wasser spülen.',
      ),
      s('bag', 'Heben', 'Körbe nicht überladen, aus den Knien heben, Rollwagen benutzen.'),
      s('power', 'Strom', 'Defekte Kabel und Stecker nicht benutzen, sofort melden.'),
    ],
    dos: ['Unfälle immer melden (Verbandbuch)', 'Not-Aus kennen'],
    donts: ['Laufen auf nassem Boden', 'Mit nassen Händen an Stecker fassen'],
    note: 'Notruf 112 · Giftnotruf München 089 19240',
  }),
  sp({
    key: 'spuel-ende',
    title: 'Spülküche am Schichtende',
    icon: 'check',
    intro: 'So übergeben wir die Spülküche sauber an den nächsten Tag.',
    steps: [
      s(
        'washer',
        'Maschine',
        'Ausschalten, entleeren, Siebe/Filter/Vorhänge reinigen, offen trocknen lassen.',
      ),
      s('wipe', 'Flächen', 'Spültische, Abräumband, Regale und Wagen abwischen.'),
      s('filter', 'Abläufe', 'Bodenabläufe und Rinnen von Resten befreien.'),
      s('mop', 'Boden', 'Boden reinigen, von hinten zur Tür hin.'),
      s('trash', 'Abfall', 'Speisereste und Müll zum Sammelplatz, Behälter reinigen. {abfall_platz}'),
      s('check', 'Kontrolle', 'Alles aus, Wasser zu, Licht aus – Auffälligkeiten der Objektleitung melden.'),
    ],
    dos: ['Reiniger-Füllstand für morgen prüfen'],
    donts: ['Nasse Tücher im Becken liegen lassen'],
    note: '',
  }),
];

/** Gespeicherte Änderungen über die Vorgaben legen (neue Standard-Aushänge erscheinen automatisch). */
export function mergePosters(saved: Partial<PosterDef>[] | undefined): PosterDef[] {
  const byKey = new Map((saved ?? []).filter((p) => p.key).map((p) => [p.key!, p]));
  const out: PosterDef[] = DEFAULT_POSTERS.map((d) => {
    const o = byKey.get(d.key);
    return o ? { ...d, ...clean(o), key: d.key, kind: d.kind, builtin: true } : { ...d };
  });
  for (const o of saved ?? [])
    if (o.key && !DEFAULT_POSTERS.some((d) => d.key === o.key))
      out.push({ ...clean(o), key: o.key, kind: 'text', builtin: false } as PosterDef);
  return out;
}

function clean(o: Partial<PosterDef>): Partial<PosterDef> {
  const r: Partial<PosterDef> = {};
  if (typeof o.title === 'string') r.title = o.title;
  if (o.icon && o.icon in PICTOS) r.icon = o.icon;
  if (typeof o.intro === 'string') r.intro = o.intro;
  if (typeof o.note === 'string') r.note = o.note;
  if (typeof o.active === 'boolean') r.active = o.active;
  if (Array.isArray(o.dos)) r.dos = o.dos.filter((x) => typeof x === 'string');
  if (Array.isArray(o.donts)) r.donts = o.donts.filter((x) => typeof x === 'string');
  if (o.sketch === null || (typeof o.sketch === 'string' && o.sketch in SKETCHES))
    r.sketch = o.sketch ?? undefined;
  if (Array.isArray(o.steps))
    r.steps = o.steps
      .filter((x) => x && typeof x.title === 'string')
      .map((x) => ({
        icon: x.icon in PICTOS ? x.icon : 'check',
        title: x.title,
        text: x.text ?? '',
        ...(x.color ? { color: x.color } : {}),
      }));
  return r;
}

/** Platzhalter füllen; Zeilen, die danach nur noch aus leeren Platzhaltern bestanden, entfallen. */
export function fillPlaceholders(t: string, vals: Record<string, string | undefined>): string {
  return t
    .split('\n')
    .map((line) => {
      const keys = [...line.matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]!);
      const had = keys.length > 0;
      const out = line.replace(/\{([a-z_]+)\}/g, (_m, k: string) => vals[k]?.trim() ?? '');
      // nur Platzhalter (oder „Putzraum: {putzraum}“) und alle leer → Zeile weg
      const rest = line.replace(/\{[a-z_]+\}/g, '').replace(/[\s:·,–-]/g, '');
      if (had && keys.every((k) => !vals[k]?.trim()) && rest.length < 25) return null;
      // „…: “ ohne Wert am Ende entfernen
      return out.replace(/[\s:·,–-]+$/u, (m) => (had ? '' : m));
    })
    .filter((l): l is string => l !== null)
    .join('\n')
    .trim();
}

export interface PosterContext {
  siteName: string;
  siteNo: string;
  address: string;
  date: string;
  vals: Record<string, string | undefined>;
  /** Notfall: Kontakte (Beschriftung, Wert, Symbol) */
  contacts: { label: string; value: string; icon: PictoName }[];
  /** Farbsystem: Dosiertabelle */
  dosage: { produkt: string; dosierung: string; wasser: string; hinweis: string }[];
  /** eingebettete Skizzen (embedSketches) */
  sketches?: Partial<Record<SketchName, PDFImage>>;
}

/** Benötigte Skizzen einmal je Dokument einbetten (JPEG – PNG-Dekodierung in pdf-lib ist zu langsam). */
export async function embedSketches(
  pdf: PDFDocument,
  names: Iterable<SketchName> = Object.keys(SKETCHES) as SketchName[],
): Promise<Partial<Record<SketchName, PDFImage>>> {
  const out: Partial<Record<SketchName, PDFImage>> = {};
  for (const k of new Set(names))
    out[k] = await pdf.embedJpg(
      await readFile(new URL(`../../assets/aushaenge/skizze-${k}.jpg`, import.meta.url)),
    );
  return out;
}

/** Logo auf Aushängen: groß (Ahmed 15.10.: „Logo viel größer“) – 230 pt ≈ 8 cm breit */
export const POSTER_LOGO_W = 230;
/** Inhaltsbereich schlanker Seiten (FormDoc.newPage({ plain: true, logoWidth: POSTER_LOGO_W })) */
const PLAIN_TOP = Math.round(22 + (291 / 1082) * POSTER_LOGO_W + 18);
const PLAIN_BOTTOM = 806;
const BORDEAUX = FORM_COLORS.BORDEAUX;
const WHITE = rgb(1, 1, 1);
const INK = rgb(0.1, 0.09, 0.1);
const LINE = rgb(0.89, 0.88, 0.89);
const GREEN = rgb(0.13, 0.48, 0.26);
const RED = rgb(0.74, 0.12, 0.12);
const COLORS: Record<PosterColor, { bg: RGB; fg: RGB; tint: RGB }> = {
  rot: { bg: rgb(0.8, 0.13, 0.16), fg: WHITE, tint: rgb(0.99, 0.93, 0.93) },
  gelb: { bg: rgb(0.96, 0.76, 0.1), fg: INK, tint: rgb(1, 0.97, 0.87) },
  blau: { bg: rgb(0.13, 0.4, 0.75), fg: WHITE, tint: rgb(0.92, 0.95, 1) },
  gruen: { bg: rgb(0.15, 0.55, 0.3), fg: WHITE, tint: rgb(0.92, 0.97, 0.93) },
};

/** Einen Aushang auf eine neue (schlanke) Seite zeichnen. */
export function drawPoster(d: FormDoc, def: PosterDef, ctx: PosterContext) {
  const { L, R } = FORM_X;
  const fill = (t: string) => fillPlaceholders(t, ctx.vals);
  // Schriftgrößen-Faktor: so lange verkleinern, bis alles auf eine Seite passt
  // Textbreiten zwischenspeichern (das Einpassen misst dieselben Wörter viele Male)
  const width = d.width.bind(d);
  const cache = new Map<string, number>();
  const one = (t: string, size: number, bold: boolean) => {
    const key = `${size}|${bold ? 1 : 0}|${t}`;
    let w = cache.get(key);
    if (w === undefined) cache.set(key, (w = width(t, size, bold)));
    return w;
  };
  // Zeilenbreite = Summe der Wörter + Leerzeichen (Unterschied durch Unterschneidung am Leerzeichen vernachlässigbar)
  d.width = (t: string, size = 9, bold = false) =>
    t
      .split(' ')
      .reduce((sum, w, i) => sum + (i ? one(' ', size, bold) : 0) + (w ? one(w, size, bold) : 0), 0);
  // größten Faktor suchen, bei dem alles auf eine Seite passt (Halbierung, 0,7 … 1,4)
  const fits = (k: number) => layout(d, def, ctx, k, fill, false) <= PLAIN_BOTTOM - 30;
  let k: number;
  if (fits(1.4)) k = 1.4;
  else {
    let lo = 0.7;
    let hi = 1.4;
    for (let i = 0; i < 6; i++) {
      const mid = (lo + hi) / 2;
      if (fits(mid)) lo = mid;
      else hi = mid;
    }
    k = lo;
  }
  d.newPage({ plain: true, logoWidth: POSTER_LOGO_W });
  layout(d, def, ctx, k, fill, true);
  d.width = width;
  // Fußzeile
  const foot = `${ctx.siteName} (${ctx.siteNo}) · Stand ${formatDateDe(ctx.date)} · Viva-Deluxe Gebäudereinigung GmbH`;
  d.line(L, R, d.bottom - 14, LINE, 0.5);
  d.text(d.fit(foot, R - L, 7.5), L, d.bottom - 3, { size: 7.5, color: FORM_COLORS.MUT });
}

/** Zeichnet (draw=true) bzw. misst den Aushang; gibt das Ende (y) zurück. */
function layout(
  d: FormDoc,
  def: PosterDef,
  ctx: PosterContext,
  k: number,
  fill: (t: string) => string,
  draw: boolean,
): number {
  const { L, R } = FORM_X;
  const W = R - L;
  const page = d.page;
  let y = PLAIN_TOP + 6;

  // Kopfband
  const bandH = 84;
  const title = fill(def.title);
  let tSize = 26;
  while (tSize > 15 && d.width(title, tSize, true) > W - 104) tSize -= 1;
  if (draw) {
    page.drawRectangle({ x: L, y: page.getHeight() - y - bandH, width: W, height: bandH, color: BORDEAUX });
    drawPictoBadge(page, def.icon, L + 44, y + bandH / 2, 27, WHITE, BORDEAUX);
    d.text(title, L + 86, y + 40, { size: tSize, bold: true, color: WHITE });
    const sub = [ctx.siteName, ctx.address].filter(Boolean).join(' · ');
    d.text(d.fit(sub, W - 100, 10), L + 86, y + 62, { size: 10, color: rgb(0.96, 0.88, 0.91) });
  }
  y += bandH + 16;

  const para = (t: string, size: number, bold = false, color = INK) => {
    if (!t) return;
    for (const l of d.wrap(t, W, size, bold)) {
      if (draw) d.text(l, L, y + size, { size, bold, color });
      y += size + 5;
    }
    y += 6;
  };

  if (def.kind === 'notfall') {
    // drei große Nummern
    const tw = (W - 2 * 10) / 3;
    const tiles: [string, string, boolean][] = [
      ['Notruf · Feuerwehr · Rettung', '112', true],
      ['Polizei', '110', false],
      ['Giftnotruf München', '089 19240', false],
    ];
    tiles.forEach(([label, num, acc], i) => {
      const x = L + i * (tw + 10);
      if (draw) {
        page.drawRectangle({
          x,
          y: page.getHeight() - y - 70,
          width: tw,
          height: 70,
          color: acc ? rgb(0.8, 0.1, 0.12) : FORM_COLORS.BOX,
          borderColor: acc ? rgb(0.8, 0.1, 0.12) : LINE,
          borderWidth: acc ? 0 : 0.6,
        });
        drawPicto(page, 'phone', x + 10, y + 10, 16, acc ? WHITE : BORDEAUX, 2);
        d.cap(label, x + 32, y + 22, { size: 6.4, color: acc ? WHITE : FORM_COLORS.MUT });
        d.text(num, x + 12, y + 56, { size: num.length > 4 ? 22 : 30, bold: true, color: acc ? WHITE : INK });
      }
    });
    y += 82;
    // Adresse für den Notruf
    const adr = ctx.address || ctx.siteName;
    const al = d.wrap(adr, W - 70, 15 * k, true);
    const ah = 28 + al.length * (15 * k + 4);
    if (draw) {
      page.drawRectangle({
        x: L,
        y: page.getHeight() - y - ah,
        width: W,
        height: ah,
        color: FORM_COLORS.ACCENT,
      });
      page.drawRectangle({ x: L, y: page.getHeight() - y - ah, width: 3, height: ah, color: BORDEAUX });
      drawPicto(page, 'pin', L + 14, y + ah / 2 - 13, 26, BORDEAUX, 2);
      d.cap('Unsere Adresse – das sagen Sie beim Notruf', L + 52, y + 15, { size: 6.6 });
      al.forEach((l, i) =>
        d.text(l, L + 52, y + 22 + (i + 1) * (15 * k + 4) - 3, { size: 15 * k, bold: true }),
      );
    }
    y += ah + 10;
    // Kontakte zweispaltig
    const cw = (W - 10) / 2;
    const contacts = ctx.contacts.filter((c) => c.value.trim());
    for (let i = 0; i < contacts.length; i += 2) {
      const pair = contacts.slice(i, i + 2);
      const lines = pair.map((c) => d.wrap(c.value, cw - 52, 11.5 * k, true));
      const h = 24 + Math.max(...lines.map((l) => l.length)) * (11.5 * k + 3) + 6;
      pair.forEach((c, j) => {
        const x = L + j * (cw + 10);
        if (!draw) return;
        page.drawRectangle({
          x,
          y: page.getHeight() - y - h,
          width: cw,
          height: h,
          color: WHITE,
          borderColor: LINE,
          borderWidth: 0.6,
        });
        drawPictoBadge(page, c.icon, x + 22, y + 22, 12, FORM_COLORS.ACCENT, BORDEAUX);
        d.cap(c.label, x + 42, y + 15, { size: 6.2 });
        lines[j]!.forEach((l, n) =>
          d.text(l, x + 42, y + 20 + (n + 1) * (11.5 * k + 3) - 2, { size: 11.5 * k, bold: true }),
        );
      });
      y += h + 8;
    }
    y += 4;
    if (def.intro) {
      if (draw) d.text(fill(def.intro), L, y + 12, { size: 12, bold: true, color: BORDEAUX });
      y += 20;
    }
  } else if (def.intro) {
    para(fill(def.intro), 11.5 * k);
  }
  // Skizze mit Nummern (Wagen, Waschmaschine)
  const sk = def.sketch ? ctx.sketches?.[def.sketch] : undefined;
  if (sk) {
    const sw = W * Math.min(0.86, 0.86 * k);
    const sh = (sk.height / sk.width) * sw;
    if (draw) {
      page.drawRectangle({
        x: L,
        y: page.getHeight() - y - sh - 12,
        width: W,
        height: sh + 12,
        color: WHITE,
        borderColor: LINE,
        borderWidth: 0.6,
      });
      page.drawImage(sk, { x: L + (W - sw) / 2, y: page.getHeight() - y - sh - 6, width: sw, height: sh });
    }
    y += sh + 12 + 10;
  }

  // Schritt-Karten (zwei Spalten; Farbsystem mit Farbkennung)
  const steps = def.steps
    .map((st) => ({ ...st, title: fill(st.title), text: fill(st.text) }))
    .filter((st) => st.title);
  const cols = steps.length <= 1 ? 1 : 2;
  const gap = 10;
  const cw = (W - (cols - 1) * gap) / cols;
  const ts = 12.5 * k;
  const bs = 10.5 * k;
  // mit Skizze: kompakte Karten ohne Symbol (die Skizze zeigt die Stelle)
  // Ahmed 14.10.: Skizzen statt Piktogramme – Schritte immer als kompakte Karten ohne Symbol
  const compact = true;
  const ics = compact ? 0 : 34 * Math.min(k, 1.15);
  const tx = 38 * Math.min(k, 1.15);
  /** Text um das Symbol rechts oben herum umbrechen */
  const card = (st: (typeof steps)[number]) => {
    const narrow = compact ? cw - tx - 10 : cw - tx - ics - 18;
    const full = cw - tx - 10;
    const lines: { t: string; bold: boolean; size: number; y: number }[] = [];
    let yy = compact ? 7 : 14;
    const add = (text: string, size: number, bold: boolean, lh: number) => {
      for (const para of text.split('\n')) {
        let line = '';
        // überlange Wörter an Bindestrichen trennen („Baumwoll-Unterziehhandschuhe“)
        const words = para
          .split(/\s+/)
          .filter(Boolean)
          .flatMap((w) =>
            d.width(w, size, bold) > narrow ? w.replace(/-/g, '-\u0000').split('\u0000') : [w],
          );
        const width = () => (yy < 12 + ics ? narrow : full);
        for (const w of words) {
          const next = line ? (line.endsWith('-') ? `${line}${w}` : `${line} ${w}`) : w;
          if (d.width(next, size, bold) <= width() || !line) line = next;
          else {
            yy += lh;
            lines.push({ t: line, bold, size, y: yy });
            line = w;
          }
        }
        if (line) {
          yy += lh;
          lines.push({ t: line, bold, size, y: yy });
        }
      }
    };
    add(st.title, ts, true, ts + 3);
    yy += compact ? 3 : 5;
    add(st.text, bs, false, bs + 3.5);
    return { lines, h: compact ? yy + 9 : Math.max(yy + 12, ics + 24) };
  };
  for (let i = 0; i < steps.length; i += cols) {
    const row = steps.slice(i, i + cols);
    const cards = row.map(card);
    const hh = Math.max(...cards.map((c) => c.h));
    row.forEach((st, j) => {
      if (!draw) return;
      const x = L + j * (cw + gap);
      const col = st.color ? COLORS[st.color] : null;
      page.drawRectangle({
        x,
        y: page.getHeight() - y - hh,
        width: cw,
        height: hh,
        color: col ? col.tint : FORM_COLORS.BOX,
        borderColor: LINE,
        borderWidth: 0.6,
      });
      if (col) page.drawRectangle({ x, y: page.getHeight() - y - hh, width: 5, height: hh, color: col.bg });
      // Nummer
      const n = String(i + j + 1);
      const r = 10.5 * Math.min(k, 1.15);
      const top = compact ? 6 : 10;
      page.drawCircle({
        x: x + 8 + r,
        y: page.getHeight() - y - top - r,
        size: r,
        color: col ? col.bg : BORDEAUX,
      });
      d.text(n, x + 8 + r - d.width(n, r, true) / 2, y + top + r * 1.36, {
        size: r,
        bold: true,
        color: col ? col.fg : WHITE,
      });
      // Symbol rechts oben
      if (!compact) drawPicto(page, st.icon, x + cw - ics - 10, y + 10, ics, col ? col.bg : BORDEAUX, 1.9);
      for (const l of cards[j]!.lines)
        d.text(l.t, x + tx, y + l.y - 3, {
          size: l.size,
          bold: l.bold,
          ...(l.bold ? {} : { color: rgb(0.25, 0.23, 0.25) }),
        });
    });
    y += hh + (compact ? 6 : gap);
  }

  // Dosiertabelle (Farbsystem)
  if (def.kind === 'farben') {
    y += 6;
    if (draw) d.text('Dosierung', L, y + 12, { size: 12, bold: true, color: BORDEAUX });
    y += 20;
    const rows = ctx.dosage;
    if (!rows.length) {
      para('Dosierung laut Etikett bzw. Dosiersystem des Herstellers.', 10.5 * k);
    } else {
      const widths = [W * 0.3, W * 0.17, W * 0.17, W * 0.36];
      const head = ['Produkt', 'Dosierung', 'Wasser', 'Einsatz / Hinweis'];
      const sz = 10.5 * k;
      const rowH = (r: string[]) =>
        Math.max(...r.map((c, i) => d.wrap(c, widths[i]! - 10, sz, i === 0).length)) * (sz + 3) + 9;
      if (draw) {
        page.drawRectangle({
          x: L,
          y: page.getHeight() - y - 18,
          width: W,
          height: 18,
          color: FORM_COLORS.ACCENT,
        });
        let x = L;
        head.forEach((t, i) => {
          d.cap(t, x + 6, y + 12, { size: 6.4 });
          x += widths[i]!;
        });
      }
      y += 18;
      for (const r of rows) {
        const cells = [r.produkt, r.dosierung, r.wasser, r.hinweis];
        const h = rowH(cells);
        if (draw) {
          let x = L;
          cells.forEach((c, i) => {
            d.wrap(c, widths[i]! - 10, sz, i === 0).forEach((l, n) =>
              d.text(l, x + 6, y + 6 + (n + 1) * (sz + 3) - 2, { size: sz, bold: i === 0 }),
            );
            x += widths[i]!;
          });
          d.line(L, R, y + h, LINE, 0.5);
        }
        y += h;
      }
      y += 8;
    }
  }

  // Richtig / Niemals
  const dos = def.dos.map(fill).filter(Boolean);
  const donts = def.donts.map(fill).filter(Boolean);
  if (dos.length || donts.length) {
    y += 4;
    const boxes: [string, string[], RGB, PictoName][] = [];
    if (dos.length) boxes.push(['So ist es richtig', dos, GREEN, 'check']);
    if (donts.length) boxes.push(['Niemals', donts, RED, 'x']);
    const bw = (W - (boxes.length - 1) * gap) / boxes.length;
    const sz = 10.5 * k;
    const wrapped = boxes.map(([, items]) => items.map((t) => d.wrap(t, bw - 40, sz)));
    const h = 32 + Math.max(...wrapped.map((w) => w.reduce((a, l) => a + l.length * (sz + 3) + 4, 0)));
    boxes.forEach(([label, , color, icon], i) => {
      if (!draw) return;
      const x = L + i * (bw + gap);
      page.drawRectangle({
        x,
        y: page.getHeight() - y - h,
        width: bw,
        height: h,
        color: WHITE,
        borderColor: color,
        borderWidth: 1.2,
      });
      drawPictoBadge(page, icon, x + 18, y + 16, 9, color);
      d.text(label, x + 33, y + 20, { size: 11, bold: true, color });
      let yy = y + 30;
      wrapped[i]!.forEach((ls) => {
        drawPicto(page, icon, x + 11, yy + 2.5, sz * 0.95, color, 2.6);
        ls.forEach((l) => {
          yy += sz + 3;
          d.text(l, x + 28, yy - 1, { size: sz });
        });
        yy += 4;
      });
    });
    y += h + 10;
  }

  const note = fill(def.note);
  if (note) {
    const ls = d.wrap(note, W - 34, 9.5 * k);
    const h = 14 + ls.length * (9.5 * k + 3);
    if (draw) {
      drawPicto(page, 'alert', L + 2, y + 2, 16, BORDEAUX, 2);
      ls.forEach((l, i) =>
        d.text(l, L + 26, y + 12 + i * (9.5 * k + 3), { size: 9.5 * k, color: rgb(0.3, 0.28, 0.3) }),
      );
    }
    y += h;
  }
  return y;
}
