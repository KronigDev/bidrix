# Bidrix – Designsystem

Quelle der Wahrheit für Tokens: `apps/web/src/styles/tokens.css` (Rollen je Theme) und `apps/web/src/styles/app.css`
(Tailwind-Anbindung, Basis, Komponentenklassen). Komponenten: `apps/web/src/ui/`. Marke: `BRAND.md`.

## Welt

**Anzeigetafel mit Namensschildern.** Die Oberfläche ist eine Tafel, die man bedient: Antworten, Spieler und Punkte
sind Schilder in Steckplätzen. Bidrix-Blau ist die Fläche der Tafel (Kopfleiste der App, Bühne, Präsentation, Eingang und aufgedeckte
Lösungen im Steuerpult), nicht Dekoration. Zustände tragen Form, nicht nur Farbe:

| Zustand              | Form                                      |
| -------------------- | ----------------------------------------- |
| bestätigt/aufgedeckt | volles Schild (im Steuerpult blau)        |
| ausstehend/verdeckt  | gestrichelter Rand (`.lx-state-pending`)  |
| Konflikt/Duplikat    | Schraffur (`.lx-state-conflict`)          |
| falsch/gesperrt      | Danger-Farbe **und** Symbol (X / Schloss) |

Signatur-Bewegung: **Schild klappt um** (Aufdecken einer Antwort) und rollende Ziffern beim Punktestand. Das ist der
einzige auffällige Bewegungsmoment; alles andere bleibt ruhig.

## Farbrollen

| Rolle         | Hell      | Dunkel    | Einsatz                                      |
| ------------- | --------- | --------- | -------------------------------------------- |
| `bg`          | `#F3F5F9` | `#0B0D10` | Seitenhintergrund                            |
| `surface`     | `#FFFFFF` | `#15181D` | Flächen, Dialoge, Eingaben                   |
| `surface-2`   | `#E9EDF4` | `#1C2027` | Hover, Spalten, Skeletons                    |
| `plate`       | `#FFFFFF` | `#1A1E25` | Schilder (`.lx-plate`, gravierte Innenkante) |
| `line`        | `#D6DCE6` | `#272C35` | Haarlinien, Rahmen                           |
| `line-strong` | `#AEB7C5` | `#3B4350` | Hover-Rahmen (dekorativ)                     |
| `state`       | `#767F8F` | `#6B7483` | Eingabefelder, gestrichelte Zustände (≥ 3:1) |
| `ink`         | `#111827` | `#F8FAFC` | Text                                         |
| `muted`       | `#4B5563` | `#A3ACBA` | Sekundärtext (≥ 4,5:1)                       |
| `faint`       | `#5F6673` | `#8A93A3` | Platzhalter, Metadaten (≥ 4,5:1 auf `bg`)    |
| `accent`      | `#0055FF` | `#0055FF` | Primärknöpfe (Weiß darauf 5,6:1)             |
| `accent-ink`  | `#0055FF` | `#6E9BFF` | Akzent als Text/Linie                        |
| `board`       | `#0055FF` | `#0A3FBF` | Tafelfläche (Kopfleiste, Bühne, Eingang)     |
| `success`     | `#0A7B4B` | `#3DD68C` | richtig, verbunden                           |
| `danger`      | `#C81E3A` | `#FF6B7D` | falsch, Fehler, destruktiv                   |
| `warning`     | `#9A5A00` | `#F5B544` | Warnung, Verbindung instabil                 |
| `focus`       | `#0055FF` | `#6E9BFF` | Fokusring 2 px, Abstand 2 px                 |

Flächen auf der Tafel nutzen `.lx-on-board`: die Rollen `ink`, `muted`, `surface`, `line`, `focus` werden dort
lokal auf Weiß/Blau umdefiniert, Komponenten brauchen keine eigene Variante. Die Bühne ist immer hell gesetzt
(Tafel in Markenblau), unabhängig vom Theme; die OBS-Präsentation ist randlos.

Je Statusfarbe gibt es eine `-soft`-Fläche für Badges. Auswahl (`::selection`), Caret und Scrollbalken kommen aus der
Palette. Theme: `data-theme` auf `<html>`, gesetzt vor dem ersten Paint durch `public/theme-init.js` (externe Datei
wegen CSP), danach durch `ThemeProvider` (`light` | `dark` | `system`, Speicher `bidrix.theme`).

## Typografie

- **Inter Variable** – gesamte UI, 15 px Grundgröße, Zeilenhöhe 1,5, `cv11`/`ss01`.
- **Unbounded Variable** – Wortmarke, Bühnenüberschriften, große Zahlen (Timer, Punkte, Platzierung).
- **JetBrains Mono Variable** – Raumcodes, Tokens, Tastenkürzel.
- Zahlen immer tabellarisch (`.lx-num`). Überschriften `text-wrap: balance`.
- Skala (rem): 0,6875 · 0,75 · 0,8125 · 0,875 · 0,9375 · 1 · 1,125 · 1,5 · 2 · 3 · Bühne `clamp(2.5rem, 6vw, 6rem)`.

## Raster, Radien, Schatten

- Spacing im 4-px-Raster (Tailwind-Standard).
- Radien 6 / 10 / 14 px (`rounded-sm` Schilder und Knöpfe, `rounded-md` Toasts, `rounded-lg` Dialoge).
- Schatten nur für schwebende Ebenen (`shadow-pop`: Dialog, Toast, Tooltip). Schilder liegen flach mit Innenkante.
- Breakpoints: 480 (`xs`), 768 (`md`), 1024 (`lg`), 1440 (`2xl` ≈ Bühne/Steuerpult breit).

## Komponenten (`apps/web/src/ui`)

`Button` (primary/secondary/ghost/danger × sm 32/md 40/lg 48 px; `busy` hält die Breite, setzt `aria-busy`),
`IconButton` (Pflicht-`label`), `Input`, `Textarea`, `Field` (Label, Hinweis, Fehler mit `aria-describedby`),
`Select` (nativ), `Switch`, `Dialog`, `ConfirmDialog` (Fokus startet auf „Abbrechen“), `Toast`/`toast()`, `Tabs`,
`Tooltip`, `Badge`, `Avatar` (deterministisch aus Seed, Muster + Initialen, keine Bilder), `Kbd`, `Spinner`,
`Skeleton`, `EmptyState`, `Logo`, `Timer` (`role="timer"`, Ansage bei 10 und 5 s).

Klassen werden mit `cx` (clsx-artig + `tailwind-merge` mit registrierten Theme-Rollen) zusammengeführt, damit
Aufruferklassen Basisklassen zuverlässig überschreiben.

Icons: lucide, Strichstärke 1,5, Größe folgt der Schrift (`1.1em` in Knöpfen). Keine Emoji als Icons.

## Bewegung

- Kurven: `--lx-ease-out: cubic-bezier(.23,1,.32,1)`, `--lx-ease-in-out: cubic-bezier(.77,0,.175,1)`.
- Dauern: Druck 120 ms (`scale(.97)`), Hover/Farbe 150–180 ms, Popover/Dialog 200 ms, Toast 300 ms.
- Einblenden mit `@starting-style` (Opazität + `scale(.97)`), nie aus `scale(0)`.
- Tastaturausgelöste Aktionen (Steuerpult-Kürzel) werden nicht animiert.
- `prefers-reduced-motion`: Bewegung entfällt, Farb- und Opazitätswechsel bleiben.

## Barrierefreiheit

WCAG 2.2 AA: Kontrast Text ≥ 4,5:1, große Schrift/UI ≥ 3:1; sichtbarer Fokus überall; Trefferflächen ≥ 32 px
(Steuerpult) bzw. ≥ 44 px (Spieleransicht mobil); Zustände nie nur über Farbe; Live-Regionen für Spielereignisse;
alle Texte über i18n (Deutsch Standard, Englisch vollständig).
