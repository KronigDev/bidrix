# Bidrix – Designsystem

Quelle der Wahrheit für Tokens: `apps/web/src/styles/tokens.css` (Rollen je Theme, Typo, Radien, Bewegung) und
`apps/web/src/styles/app.css` (Tailwind-Anbindung, Basis, Komponentenklassen). Bewegung für JS:
`apps/web/src/ui/motion.ts`. Komponenten: `apps/web/src/ui/`. Marke: `BRAND.md`. Kontraste und Bewegungstokens
prüft `apps/web/test/tokens.test.ts`. Galerie (nur Entwicklung): `pnpm --filter @bidrix/web dev`, dann `/dev/ui.html`
(`?theme=light|dark`); sie wird nicht in den Produktions-Build gebündelt.

## Richtung

**Auktionssaal, Gebot hochhalten.** Warmes Papier bzw. warmes Schwarz als Raum, Gebotsorange als Tafel und Aktion,
Tinte für alles Gelesene. Die Bildmarke ist eine hochgehaltene Bieterkarte; die Oberfläche übernimmt davon zwei
Dinge: die **orange Tafel** (Kopfleiste, Bühne, Eingang, aufgedeckte Antworten, Spieler-Statusband) und die
**große steigende Zahl** (Gebot, Beweis-Fortschritt, Punkte). Alles andere bleibt ruhig und bedienbar – Regiepult und
Einstellungen sind Werkzeuge, kein Showbühnenbild.

Grundregeln:

- Orange ist Marke und Aktion – nie Fehler. **Rot (Karmin) ist ausschließlich „falsch/Kreuz/destruktiv“.**
- Text auf Orange ist immer Tinte (`#14110F`, 5,2:1), nie Weiß. Das Logo auf der Tafel ist `logo-on-brand.svg`.
- Zustände tragen Form, nicht nur Farbe: Kreuz-Symbol bei falsch, gestrichelter Rand bei ausstehend
  (`.lx-state-pending`), Schraffur bei Konflikt (`.lx-state-conflict`), Teamname immer neben der Teamfarbe.
- Zahlen sind tabellarisch (`.lx-num`), große Zahlen nutzen `.lx-figure`.

## Farbrollen

| Rolle          | Hell      | Dunkel    | Einsatz                                                 |
| -------------- | --------- | --------- | ------------------------------------------------------- |
| `bg`           | `#FBF7F2` | `#14110F` | Seitenhintergrund (Papier / warmes Schwarz)             |
| `surface`      | `#FFFDFA` | `#1E1A17` | Flächen, Dialoge, Eingaben                              |
| `surface-2`    | `#F3ECE3` | `#2A2420` | Hover, Spalten, Skeletons                               |
| `plate`        | `#FFFDFA` | `#221D1A` | Schilder/Karten (`.lx-plate`, gravierte Innenkante)     |
| `line`         | `#E6DCCF` | `#3A322C` | Haarlinien (dekorativ)                                  |
| `line-strong`  | `#CDBFAE` | `#554A41` | Hover-Rahmen (dekorativ)                                |
| `state`        | `#8F7E70` | `#857668` | Eingabefelder, gestrichelte Zustände (≥ 3:1)            |
| `ink`          | `#14110F` | `#FBF7F2` | Text                                                    |
| `muted`        | `#5E524A` | `#C4B8AC` | Sekundärtext (≥ 4,5:1 auf allen Flächen)                |
| `faint`        | `#6B5E55` | `#A89A8D` | Platzhalter, Metadaten (≥ 4,5:1)                        |
| `accent`       | `#F04E12` | `#FF6A33` | Primärknöpfe, Tab-Linie, Schalter, Fortschritt (Fläche) |
| `accent-hover` | `#FF6A33` | `#FF8752` | Hover wird heller – Tinte darauf gewinnt Kontrast       |
| `accent-fg`    | `#14110F` | `#14110F` | Text auf `accent`                                       |
| `accent-ink`   | `#B93A0A` | `#FF6A33` | Orange als Text/Link/Linie                              |
| `board`        | `#F04E12` | `#F04E12` | Tafel; `board-ink` `#14110F`, `board-muted` `#2E1004`   |
| `success`      | `#17703F` | `#4CC97A` | richtig, verbunden                                      |
| `danger`       | `#B0103F` | `#FF5C7A` | falsch, Kreuz, Fehler, destruktiv (Karmin, kein Orange) |
| `danger-fg`    | `#FFFFFF` | `#14110F` | Text auf `danger`                                       |
| `warning`      | `#845A00` | `#F2B33D` | Warnung, Verbindung instabil                            |
| `focus`        | `#B93A0A` | `#FF6A33` | Fokusring 2 px, Abstand 2 px; auf der Tafel Tinte       |

Je Statusfarbe gibt es eine `-soft`-Fläche (Badges), auf der die Statusfarbe als Text ≥ 4,5:1 erreicht. Auswahl
(`::selection`), Caret, Scrollbalken und Overlay (`overlay`) kommen aus der Palette.

**Tafel.** (Die Präsentationsbühne nutzt die Tafel nur noch als Bieterkarte – siehe „Bühne“.) `.lx-on-board` färbt eine Fläche in Gebotsorange und definiert die Rollen lokal um: Text Tinte, Sekundärtext
`#2E1004`, Flächen als helle Überlagerung (heller als die Tafel, also mehr Kontrast), Primärknopf Tinte mit Papier,
Fokus Tinte. Komponenten brauchen keine eigene Tafel-Variante. Die Tafel ist in beiden Themes gleich orange.
Tafel-Paneele (`bg-board text-board-ink`: Eingang, Einladung, Statusband, Ergebnis, Bühne) tragen **`.lx-board`**,
das denselben Rollenblock nutzt. Regel: jede `bg-board`-Fläche mit Kindern trägt `.lx-board` oder `.lx-on-board` –
sonst läge der Fokusring (`#B93A0A`/`#FF6A33`) mit unter 3:1 auf Orange und dunkle Schilder mit Tinte darauf. Der
Test prüft alle umdefinierten Paare in beiden Themes.

**Teamfarben** (`TEAM_COLORS`: coral, azure, lime, violet, amber, teal, rose, slate). Je Farbe und Theme drei Werte:
`--lx-team-<c>` (Chip-Fläche), `--lx-team-<c>-on` (Text darauf, Tinte, ≥ 7:1) und `--lx-team-<c>-ink` (Farbe als
Text/Linie auf allen Flächen, ≥ 4,5:1). `data-team="<c>"` auf einem Element setzt `--lx-team`, `--lx-team-on`,
`--lx-team-ink`; darunter gelten `bg-team`, `text-team-on`, `text-team-ink`, `border-team-ink`. Coral ist bewusst
lachsfarben und hält Abstand (OKLab ΔE ≥ 0,07) zu Gebotsorange und zu Karmin; der Test prüft das, ebenso den Abstand
aller Teamflächen untereinander (ΔE ≥ 0,08).

Theme: `data-theme` auf `<html>`, gesetzt vor dem ersten Paint durch `apps/web/public/theme-init.js` (externe Datei
wegen CSP), danach durch `ThemeProvider` (`light` | `dark` | `system`, Speicher `bidrix.theme`). Das Präfix `--lx-`
stammt aus Listrix und bleibt, damit Feature-Code stabil bleibt.

## Typografie

- **Instrument Sans Variable** (`@fontsource-variable/instrument-sans`, Achsen wght 400–700 und wdth) – gesamte UI,
  16 px Grundgröße (auch: kein iOS-Zoom in Eingaben), Zeilenhöhe 1,5. Hat tabellarische Ziffern.
- **Bricolage Grotesque Variable** (`@fontsource-variable/bricolage-grotesque`, opsz + wght 200–800) –
  Überschriften (`font-display`, 700–800, Laufweite −1,5 %), Gebote, Punkte, Timer, Bühne. Dieselbe Familie wie die
  Wortmarke; optische Größe automatisch.
- **JetBrains Mono Variable** – Raumcodes, Tokens, Tastenkürzel.
- Skala (rem, `--lx-text-*`): 0,6875 · 0,75 · 0,875 · 1 · 1,125 · 1,375 · 1,75 · 2,25 · 3. Zahlen (`text-figure-*`):
  `figure-md` 3,5 · `figure-lg` 5 (Spieler-Gebot) · `figure-stage` `clamp(6rem, 16vw, 14rem)` (Bühne).
- `.lx-figure`: Bricolage 800, `tabular-nums lining-nums`, Laufweite −3 %, Zeilenhöhe 0,9.
- Überschriften `text-wrap: balance`. Alle Schriften lokal, keine externen Anfragen.

## Raster, Radien, Schatten

- Spacing im 4-px-Raster (Tailwind-Standard).
- Radien 8 / 12 / 18 px: `rounded-sm` Knöpfe, Eingaben, Schilder; `rounded-md` Toasts, große Spielerknöpfe;
  `rounded-lg` Dialoge, Tafeln, Karten. Chips und Badges sind Pillen (`rounded-full`).
- Schatten nur für schwebende Ebenen (`shadow-pop`: Dialog, Toast, Tooltip). Schilder liegen flach mit Innenkante.
- Breakpoints: 480 (`xs`), 768 (`md`), 1024 (`lg`), 1440 (`2xl`).

## Komponenten (`apps/web/src/ui`)

`Button` (primary/secondary/ghost/danger × sm 32 / md 40 / lg 48 / **xl 56 px** für die Spieleransicht; `busy` hält
die Breite, setzt `aria-busy` und bleibt voll deckend – nur gesperrte Knöpfe werden blass), `IconButton` (Pflicht-`label`), `Input`, `Textarea`, `Field` (Label, Hinweis,
Fehler mit `aria-describedby`), `Select` (nativ), `Switch`, `Dialog`, `ConfirmDialog` (Fokus startet auf
„Abbrechen“), `Toast`/`toast()`, `Tabs`, `Tooltip`, `Badge` (Pille), **`TeamChip`** (`solid` | `outline`, sm/md/lg,
optionaler Zähler), `Avatar` (deterministisch aus Seed, dunkle Teamtöne mit weißen Initialen ≥ 5,9:1, kein Orange),
`Kbd`, `Spinner`, `Skeleton`, `EmptyState`, `Logo`, `Timer` (`role="timer"`, Ansage bei 10 und 5 s; dringend in
`danger`).

Muster für die Spielansichten (Tasks 15–19; die Galerie zeigt sie): Gebots-Stepper (große `.lx-figure`, −/+ als
56-px-IconButtons, „Passen“ und „N bieten“ als `xl`), Beweis-Fortschritt „7/12“ als Ring in `accent` mit drei
Kreuz-Slots (gefüllt `danger` + X-Symbol, offen gestrichelt), Tafel mit `logo-on-brand.svg` und `figure-stage`.

Klassen werden mit `cx` (clsx-artig + `tailwind-merge` mit registrierten Theme-Rollen und `text-figure-*`)
zusammengeführt, damit Aufruferklassen Basisklassen zuverlässig überschreiben. Icons: lucide, Strichstärke 1,5
(2–2,5 für Kreuz/Plus in großen Spielerknöpfen), Größe folgt der Schrift. Keine Emoji als Icons.

## Bewegung

| Token              | Wert                              | Einsatz                                                 |
| ------------------ | --------------------------------- | ------------------------------------------------------- |
| `--lx-ease-out`    | `cubic-bezier(0.23, 1, 0.32, 1)`  | Betreten, Verlassen, Rückmeldung (Standard)             |
| `--lx-ease-in-out` | `cubic-bezier(0.77, 0, 0.175, 1)` | Bewegung auf dem Schirm (Leiter rückt, Zahl rollt)      |
| `--lx-ease-drawer` | `cubic-bezier(0.32, 0.72, 0, 1)`  | Schubladen, Blätter                                     |
| `--lx-dur-press`   | 120 ms                            | Druck (`.lx-press`, `scale(0.97)`)                      |
| `--lx-dur-fast`    | 160 ms                            | Hover, Farbe, Tooltip, Schalter, Tabs; Schließen        |
| `--lx-dur-base`    | 220 ms                            | Dialog, Popover öffnen                                  |
| `--lx-dur-slow`    | 320 ms                            | Toast                                                   |
| `--lx-dur-stage`   | 520 ms                            | seltene Bühnenmomente: Gebot steigt, Antwort aufgedeckt |

`motion.ts` exportiert dieselben Werte als `EASE`/`DURATION` (Sekunden) für `motion/react`; der Test hält beide
gleich. **JS-Bewegung nutzt `useMotionDuration(key)` (0 bei reduzierter Bewegung) oder liegt unter einem
`MotionConfig` mit `reducedMotion`** – nie feste Dauern ohne eines von beiden. Regeln: nie `ease-in`, nie aus `scale(0)` (Einblenden mit `@starting-style`, Opazität + `scale(0.97)`),
Schließen schneller als Öffnen, Übergänge statt Keyframes für alles, was schnell nacheinander ausgelöst wird.
Tastaturausgelöste Aktionen (Regiepult-Kürzel, Gebot per Enter) werden nicht animiert. Signatur-Moment ist **die
steigende Zahl** beim neuen Höchstgebot und das Aufdecken einer Antwort auf der Bühne – sonst bleibt alles ruhig.

`prefers-reduced-motion: reduce`: `--lx-dur-press` und `--lx-dur-stage` werden 0 ms, global laufen Übergänge nur
noch für Opazität und Farben, Animationen enden nach 1 ms (keine Endlosschleifen); die Bühne setzt `MotionConfig`
aus der Medienabfrage (`reducedMotion="always"`).

## Bühne (Präsentation und Zuschauer)

`features/stage/*`, Dev-Seite `/dev/stage.html?scene=…&variant=display|watch` (Zustände von der echten Engine,
`?transparent=1&bg=checker|video` zeigt den OBS-Modus vor einem Hintergrund).

- **Entscheidung (Task 18): dunkle Bühne mit oranger Bieterkarte.** Eine vollflächig orange Tafel blendet im
  abgedunkelten Raum über Stunden und deckt im Stream das Kamerabild zu. Die Bühne setzt deshalb immer
  `data-theme="dark"` (unabhängig vom Theme des Geräts): warmes Schwarz als Raum, Gebotsorange nur noch als
  **Bieterkarte** (`bg-board`, Oberkante steigt wie in der Bildmarke, `clip-path`) mit dem Höchstgebot, als
  Nummernreiter der aufgedeckten Antworten und als Akzent (am Zug, Fortschrittsring, Punkte). Aufgedeckte Antworten
  und Platz 1 liegen auf Papier (`#FBF7F2`, Tinte) – der hellste Punkt ist immer das, was gerade zählt.
- **Alles liegt auf Paneelen** (`.lx-stage-panel`: `surface`, Kante, weicher Schatten). Im transparenten Modus
  (`?transparent=1`) wird nur der Seitenhintergrund durchsichtig; es gibt keinen Text frei über dem Video.
- **Leinwand** 1920 × 1080 logische Pixel, per `scale()` eingepasst (1280 × 720 identisch); Titel-sichere Ränder
  96 / 60 px (≈ 5 %, Overscan). Mindestgröße für Lesetext 28 px (Metadaten ≥ 24 px), Zahlen 52–380 px.
- **Eine Szene je Phase:** Lobby (Code, Adresse, QR, Teams mit Mitgliedern), Vorbereitung, Auftakt (Frage,
  „N Antworten gesucht“ nur mit sichtbarer Anzahl), Bedenkzeit (große Uhr, „x von y fertig“, Haken je Seite),
  Bieten (Bieterkarte + Gebotsleiter, neueste oben; Pass gestrichelt, Zeitablauf mit Uhr-Symbol), Beweis (Ring
  „richtig / Gebot“, Kreuz-Slots, letztes Urteil, Antworttafel), Auflösung (Geschafft/Gescheitert, Punkte je
  Seite), Zwischenstand, Ende (Sieger bzw. „Geteilter Sieg“ mit allen Siegern), Pause als Schild. Rechts steht in
  den Rundenszenen die Seitenschiene (Stand; am Zug = oranger Rahmen + Hammer, gepasst = gestrichelt).
- **Kreuze** sind Karmin-Stempel mit dickem X auf gefüllter Fläche, offene Slots gestrichelt – im Dunkeln liegen
  Karmin und Orange nah beieinander, die Form trägt die Unterscheidung (Ring = Strich, Kreuz = gefülltes Quadrat).
- **Ohne Antwortanzahl** (`showAnswerCount: false`): keine leeren Plätze, kein „x von N“, keine Obergrenze, keine Nummernreiter.
- **Obergrenze:** `maxBid: 'unlimited'` meldet die Schema-Grenze `MAX_BID` (1000); Bühne und Telefon zeigen sie nicht
  als „höchstens …“. Die Bieterkarte verkleinert die Zahl ab drei Stellen (380 → 260 → 196 px).
- **Dichte (Präsentation, Text ≥ 24 px bei 1080p):** bis 12 Plätze neben der Seitenleiste. Ab 13 Plätzen entfällt
  im Beweis die Leiste: Frage und Beweis-Streifen oben, letztes Urteil in der Kopfzeile, Tafel über die volle Breite
  (13–24: 3 Spalten, 28 px; 25–40: 4 Spalten, 26 px; darüber 5 Spalten, 24 px), Schilder einzeilig gekürzt, über 24
  ohne Farbpunkt. Über 60 Plätzen nur die aufgedeckten (+ „N weitere“). Lange Seitennamen (> 18 Zeichen) machen die
  Leiste breiter (540 px); Bezeichnungen stehen vorn und werden nie gekürzt („Am Zug: …“, „Sieg: …“), nur der Name.
- **Zuschauer** (`/watch/…`): dieselben Szenen responsiv (eine Spalte am Telefon, Schiene unter der Szene).
- **Bewegung:** Höchstgebot und Punkte rollen (`RollingNumber`, 520 ms `ease-in-out`, setzt bei neuem Wert am
  aktuellen Stand an); neue Sprosse gleitet von oben (`.lx-rung-in`, 220 ms); Ring wächst (`.lx-ring-progress`);
  Kreuz setzt wie ein Stempel auf (`.lx-strike-stamp`, aus `scale(1.3)`); Antwort klappt um (340 ms); Szenen
  blenden über (180 ms). Bei reduzierter Bewegung: keine rollenden Ziffern (`data-roll="off"`), nur Opazität.

## Barrierefreiheit

WCAG 2.2 AA, geprüft in `tokens.test.ts` für jedes definierte Paar: Text ≥ 4,5:1 auf `bg`, `surface`, `surface-2`,
`plate` (beide Themes), Beschriftungen auf gefüllten Knöpfen und Tafel ≥ 4,5:1, Feldränder, Fokusring und
Orange-Flächen ≥ 3:1. Sichtbarer Fokus überall (2 px, Abstand 2 px, nie `outline-none`); Trefferflächen ≥ 32 px
(Regiepult) bzw. ≥ 44 px (Spieler, `xl` = 56 px); Zustände nie nur über Farbe; Live-Regionen für Spielereignisse;
alle Texte über i18n (Deutsch Standard, Englisch vollständig) – ausgenommen die Entwicklungsgalerie.
