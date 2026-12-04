# Bidrix – Markenrichtlinien

**Wer bietet mehr?** Bidrix ist ein unabhängiges Open-Source-Projekt. Es verwendet keine Logos, Assets oder
Gestaltungselemente anderer Quizshows oder Marken. Die Marke ist bewusst eigenständig gegenüber Listrix (kein Blau,
andere Bildmarke, andere Schrift).

Alle Dateien liegen unter `assets/brand/` und werden mit `pnpm brand` (`scripts/brand/generate.ts`) deterministisch
erzeugt; die von der Web-App genutzten Dateien werden dabei nach `apps/web/public/brand/` kopiert. Für Änderungen
gilt: Geometrie in `scripts/brand/geometry.ts` bzw. Farben in `generate.ts` anpassen, neu erzeugen, nie die Dateien
von Hand bearbeiten. `scripts/brand/brand.test.ts` prüft Elemente, Raster, Größen, Kontraste und die Kleinvariante.

## Bildmarke „Gebotspaddel“

Eine hochgehaltene Bieterkarte. Ihre Oberkante steigt nach rechts an (10 Einheiten auf 48) – das Gebot steigt. Im
Kopf ist ein Winkel nach oben ausgespart, der genau über dem Griff sitzt: Griff und Winkel ergeben zusammen einen
Pfeil nach oben, das Paddel selbst wird zum Zeichen für „mehr“. Reine Flächen, keine Striche.

Raster 64 × 64 (Einheiten):

| Teil   | Maß                                                                                    |
| ------ | -------------------------------------------------------------------------------------- |
| Kopf   | x 8–56; Oberkante links y 16, rechts y 6; Unterkante y 42; Eckradius 8                 |
| Griff  | x 27–37 (10 breit, mittig), bis y 59; untere Ecken Radius 3, Übergang zum Kopf scharf  |
| Winkel | Spitze (32, 17), Schenkel 45°, halbe Breite 13, Schenkelstärke 7,5; Enden rechtwinklig |

**Kleinvariante** (Favicon ≤ 16 px, `favicon.svg` und die 16-px-Stufe in `favicon.ico`): Kopf x 4–60 (y 14/4–46),
Griff 14 breit, Winkel halbe Breite 15 und Stärke 9,5 – die Marke füllt die Kachel fast ganz aus, damit Paddel, Winkel
und Griff auf 16 Pixeln stehen bleiben. Ab 32 px wird die normale Marke benutzt.

| Datei                  | Einsatz                                                                     |
| ---------------------- | --------------------------------------------------------------------------- |
| `logo.svg`             | Standard-Logo (= `logo-light.svg`)                                          |
| `logo-light.svg`       | Helle Flächen: Marke Gebotsorange `#F04E12`, Wortmarke Tinte `#14110F`      |
| `logo-dark.svg`        | Dunkle Flächen: Marke `#FF6A33`, Wortmarke Papier `#FBF7F2`                 |
| `logo-mono.svg`        | Einfarbig schwarz für Druck, Gravur, Stempel; per Füllung umfärbbar         |
| `logo-on-brand.svg`    | Auf orangefarbener Fläche: Marke und Wortmarke in Tinte (Kopfleiste, Tafel) |
| `icon.svg`             | App-Icon: weiße Marke auf orangefarbener Kachel (Radius 14)                 |
| `favicon.svg`          | Browser-Tab: Kachel mit der **Kleinvariante**                               |
| `favicon.ico`          | 16/32/48 px; die 16-px-Stufe nutzt die **Kleinvariante**                    |
| `apple-touch-icon.png` | 180 px, ohne Eckenradius (iOS rundet selbst)                                |
| `icon-192/512.png`     | Web-App-Manifest                                                            |
| `og-image.png`         | 1200 × 630, Open-Graph-Vorschau (`og:image`)                                |
| `social-preview.png`   | 1280 × 640, Repository-Vorschau (GitHub-Format)                             |

Die SVGs enthalten ausschließlich `svg`, `title`, `g`, `path` und `rect` (erlaubt sind außerdem `circle`) – keine
eingebetteten Bilder, keine Textelemente, keine externen Verweise, keine Schrift nötig. `<title>` und
`aria-label` machen die Dateien für Screenreader benennbar.

## Wortmarke

„Bidrix“ in **Bricolage Grotesque ExtraBold** (800), Laufweite −2 %, zur Erzeugungszeit mit opentype.js in Pfade
umgewandelt. Schrift: The Bricolage Grotesque Project Authors, SIL Open Font License 1.1, lokal aus dem npm-Paket
`@fontsource/bricolage-grotesque` (devDependency); Lizenztext in `THIRD_PARTY_LICENSES.md` (`pnpm licenses`),
Hinweis in `NOTICE.md`. Der Claim in den Vorschaubildern ist Bricolage Grotesque SemiBold (600).

Proportion: Versalhöhe = Höhe der hohen Kopfkante (36 Einheiten), Grundlinie = Unterkante des Kopfes (y 42); der
Griff hängt wie eine Unterlänge darunter. Abstand Kopf → Wortmarke: 12 Einheiten. Die Logo-Dateien sind 216 × 64.

## Farben

Warme Farbwelt „Auktionssaal“: Gebotsorange auf warmem Papier bzw. warmem Schwarz. Kein Blau, kein Violett.
Rot bleibt in der UI für „falsch“ reserviert (Task 14 legt die Statusfarben fest); Gebotsorange ist Marke und Aktion.

| Rolle             | Wert      | Einsatz                                      | Kontrast                                          |
| ----------------- | --------- | -------------------------------------------- | ------------------------------------------------- |
| Gebotsorange      | `#F04E12` | Bildmarke hell, Kachel/Fläche, große Flächen | 3,39:1 auf `#FBF7F2`, 3,62:1 Weiß darauf (Grafik) |
| Orange auf Dunkel | `#FF6A33` | Bildmarke und Akzentlinien auf dunklem Grund | 6,59:1 auf `#14110F`, 6,06:1 auf `#1E1A17`        |
| Orange als Text   | `#B93A0A` | Links/Text in Orange auf hellem Grund        | 5,36:1 auf `#FBF7F2`, 5,72:1 auf Weiß             |
| Tinte             | `#14110F` | Wortmarke hell, Text, dunkler Grund          | 17,63:1 mit `#FBF7F2`; 5,20:1 auf `#F04E12`       |
| Dunkle Fläche     | `#1E1A17` | Flächen im dunklen Theme                     |                                                   |
| Papier            | `#FBF7F2` | heller Grund, Wortmarke dunkel               |                                                   |
| Weiß              | `#FFFFFF` | Marke auf der orangefarbenen Kachel          |                                                   |

Regeln:

- `#F04E12` erreicht als Fläche/Grafik ≥ 3:1, für **Fließtext** auf hellem Grund reicht es nicht: dort `#B93A0A`.
- Text auf Gebotsorange immer in Tinte `#14110F` (5,20:1), nicht in Weiß (3,62:1 – nur für Grafik und sehr große
  Schrift).
- Auf dunklem Grund immer `#FF6A33` statt `#F04E12` für die Marke.

## Schutzraum und Größen

- Schutzraum rundum: 16 Einheiten im 64er-Raster (¼ der Logohöhe).
- Mindestgrößen: Logo mit Wortmarke 96 px Breite (digital) bzw. 20 mm (Druck); Bildmarke 16 px. Unter 24 px wird die
  Kleinvariante benutzt (in den Assets: 16 px klein, ab 32 px normal).
- Auf der Präsentationsbühne erscheint das Logo höchstens so hoch wie eine Zeile der Fragenschrift.

## Hell, dunkel, Markenfläche

- Helle Flächen: `logo-light.svg` (bzw. `logo.svg`).
- Dunkle Flächen: `logo-dark.svg`.
- Orangefarbene Fläche (`#F04E12`): `logo-on-brand.svg` (Tinte). Das App-Icon zeigt die Marke weiß auf Orange.
- Fotos/unruhige Hintergründe: nur auf einer ruhigen Fläche mit ausreichendem Kontrast.

## Gestaltungsrichtlinien

- Nicht verzerren, drehen, spiegeln (die Kante steigt immer nach rechts), umfärben (außer den Varianten oben), mit
  Effekten versehen oder Teile weglassen. Der Winkel bleibt immer über dem Griff.
- Keine Verläufe, Glühen oder Schatten auf dem Logo.
- Der Claim „Wer bietet mehr?“ steht unter oder neben dem Logo, nie darin.
- Die Marke „Bidrix“ vor einer öffentlichen Veröffentlichung auf Namens- und Markenkonflikte prüfen (offen).
