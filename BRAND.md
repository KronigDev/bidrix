# Bidrix – Markenrichtlinien

**Wer bietet mehr?** Bidrix ist ein unabhängiges Open-Source-Projekt. Es verwendet keine Logos, Assets oder
Gestaltungselemente anderer Quizshows oder Marken.

Alle Dateien liegen unter `assets/brand/` und werden mit `pnpm brand` (`scripts/brand/generate.ts`) deterministisch
erzeugt. Für Änderungen gilt: Geometrie in `scripts/brand/geometry.ts` anpassen, neu erzeugen, nie die Dateien von Hand
bearbeiten.

## Bildmarke

Drei Strahlen über drei Listenbalken. Der lange Arm des Häkchens läuft als unterer Balken weiter: eine abgehakte
Antwortliste im Moment des Aufdeckens. Gezeichnet im 64er-Raster, Balken 8 Einheiten stark, Strahlen 4,5, alle Enden
rund.

| Datei                          | Einsatz                                                                |
| ------------------------------ | ---------------------------------------------------------------------- |
| `logo.svg`                     | Standard-Logo (Marke blau, Wortmarke Tinte `#0B0D10`) auf hellem Grund |
| `logo-light.svg`               | Für helle Oberflächen (Wortmarke `#111827`) – App im hellen Theme      |
| `logo-dark.svg`                | Für dunkle Oberflächen (Marke `#3D7BFF`, Wortmarke `#F8FAFC`)          |
| `logo-on-blue.svg`             | Weiß auf Bidrix-Blau (Kopfleiste der App, Tafel)                       |
| `logo-monochrome.svg`          | Einfarbig schwarz für Druck, Gravur, Stempel; per Füllung umfärbbar    |
| `icon.svg`                     | App-Icon: weiße Marke auf blauer Kachel                                |
| `favicon.svg`                  | Browser-Tab (Kachel mit etwas größerer Marke)                          |
| `favicon.ico`                  | 16/32/48 px; die 16-px-Stufe nutzt die **Kleinvariante** ohne Strahlen |
| `apple-touch-icon.png`         | 180 px, ohne Eckenradius (iOS rundet selbst)                           |
| `icon-192.png`, `icon-512.png` | Web-App-Manifest                                                       |
| `social-preview.png`           | 1200 × 630, Vorschau für Links und Repository                          |

Die SVGs bestehen ausschließlich aus Pfaden – keine eingebetteten Bilder, keine Textelemente, keine Schrift nötig.

## Wortmarke

„Bidrix“ in **Unbounded Bold** (SIL Open Font License 1.1, The Unbounded Project Authors), Laufweite −2 %,
in Pfade umgewandelt. Versalhöhe = Höhe des Balkenblocks der Bildmarke; Grundlinie = Unterkante des unteren Balkens.
Abstand Marke → Wortmarke: 12 Einheiten (im 64er-Raster).

## Farben

| Rolle             | Wert      | Kontrast                                   |
| ----------------- | --------- | ------------------------------------------ |
| Bidrix Blau       | `#0055FF` | 5,36:1 auf `#F8FAFC`, 5,61:1 Weiß auf Blau |
| Blau auf Dunkel   | `#3D7BFF` | 5,07:1 auf `#0B0D10`, 4,64:1 auf `#15181D` |
| Tinte (Dark BG)   | `#0B0D10` | 18,6:1 mit `#F8FAFC`                       |
| Dark Surface      | `#15181D` |                                            |
| Papier (Light BG) | `#F8FAFC` |                                            |
| Text hell         | `#111827` | 16,96:1 auf `#F8FAFC`                      |

`#0055FF` auf `#0B0D10` erreicht nur 3,47:1 – auf dunklem Grund für Text und feine Linien immer `#3D7BFF`
verwenden. Die vollständigen UI-Farbrollen stehen in `DESIGN.md`.

## Schutzraum und Größen

- Schutzraum rundum: die Höhe des oberen Balkens samt Strahlen (16 Einheiten im 64er-Raster, ¼ der Logohöhe).
- Mindestgrößen: Logo mit Wortmarke 96 px Breite (digital) bzw. 20 mm (Druck); Bildmarke 16 px – darunter keine
  Verwendung. Unter 20 px wird die Kleinvariante ohne Strahlen benutzt.
- Auf der Präsentationsbühne erscheint das Logo höchstens so hoch wie eine Zeile der Fragenschrift.

## Hell und dunkel

- Helle Flächen: `logo.svg` oder `logo-light.svg`.
- Dunkle Flächen: `logo-dark.svg`.
- Blaue Fläche (`#0055FF`): Marke und Wortmarke in Weiß (siehe `social-preview.png`, `icon.svg`).
- Fotos/unruhige Hintergründe: nur auf einer ruhigen Fläche mit ausreichendem Kontrast.

## Gestaltungsrichtlinien

- Nicht verzerren, drehen, umfärben (außer den Varianten oben), mit Effekten versehen oder Teile weglassen
  (Ausnahme: die definierte Kleinvariante).
- Strahlen nie ohne Liste verwenden; die Liste darf ohne Strahlen nur in der Kleinvariante stehen.
- Keine Verläufe, Glühen oder Schatten auf dem Logo.
- Der Claim „Wer bietet mehr?“ wird in Unbounded gesetzt und steht unter oder neben dem Logo, nie darin.
- Die Marke „Bidrix“ vor einer öffentlichen Veröffentlichung auf Namens- und Markenkonflikte prüfen (offen).
