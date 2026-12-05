# Design- und Barrierefreiheits-Review (Task 24, Teil B)

Stand 2026-12-05, Branch `dev`. Geprüft wurde die ausgelieferte Oberfläche (`apps/web`) gegen die freigegebene
Richtung in [DESIGN.md](../DESIGN.md) und [BRAND.md](../BRAND.md) – keine Neugestaltung, nur Befunde und deren
Behebung. Hier steht nur, was tatsächlich gelaufen ist.

## Vorgehen

1. **Screenshots** aller Ansichten mit `apps/web/scripts/screens.ts` gegen den echten Stack (PostgreSQL im
   Wegwerf-Container, Server mit gebautem Frontend). Das Skript spielte noch den Listrix-Ablauf und wurde für die
   Bidrix-Runde neu geschrieben (Commit `5fb77ad`). Zwei vollständige Läufe: vor und nach den Fixes. Die Bilder liegen
   außerhalb des Repos (Scratchpad), das Skript schreibt nach `SCREENS_OUT` bzw. `apps/web/screens/` (git-ignoriert).
   Gesichtet über Kontaktbögen je Ansicht (alle Viewports × beide Themes) und Einzelbilder in voller Auflösung.
2. **Design-Audit** mit den Skills `impeccable` (audit), `design-taste-frontend` (Checker) und `emil-design-eng`
   (Bewegung; `review-animations` ist in dieser Umgebung nicht installiert). Dazu ein Messskript gegen die
   Entwicklungsbühne (`/dev/stage.html`) für den Überlauf der Bieterkarte.
3. **Barrierefreiheit:** axe-Spec `e2e/a11y.spec.ts` (Chromium und WebKit), ein geskripteter Tastaturdurchlauf über
   Spieler, Regie, Dialog und Präsentation, Kontrastrechnung für Bedienelement-Ränder, dazu `tokens.test.ts`.

## Screenshot-Matrix

Viewports: `mobile` 375 × 812, `tablet` 768 × 1024, `laptop` 1280 × 800, `desktop` 1440 × 900, `wide` 1920 × 1080;
die Präsentation zusätzlich 1280 × 720 (`stage720`). Themes: hell und dunkel (per `prefers-color-scheme`, Theme
„System“), reduzierte Bewegung an. Je Lauf 55 Ansichten, 384 Aufnahmen.

| Bereich      | Ansichten                                                                                                                                                                                                        | Viewports                                 |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| Öffentlich   | Einrichtung, Start, Beitreten, Anmelden, 404, Beitreten mit Code                                                                                                                                                 | alle fünf                                 |
| Verwaltung   | Übersicht leer/mit Raum, Fragensets, Set-Details, Set-Editor, Einstellungen, Verwaltung, Verlauf (gefüllt)                                                                                                       | alle fünf                                 |
| Regiepult    | Lobby (zwei Teams, Gast-Formular, Links), Vorbereitung, Einführung, Überlegen, Bieten, Beweis mit offenem Begriff, Beweis nach Urteil und Kreuz, Pause, Auflösung, Auflösung aufgedeckt, Zwischenstand, Ergebnis | alle fünf (Pause/Aufgedeckt/Stand: 2)     |
| Spieler      | Lobby, Überlegen (private Liste), Teamliste, Bieten am Zug, Bieten wartend, Beweis mit offenem Begriff, Beweis nach Urteil, Beweis der Gegenseite, Auflösung, Zwischenstand, Spielende                           | 375 und 768 (einige nur 375)              |
| Präsentation | Lobby, Vorbereitung, Einführung, Überlegen, Bieten, Beweis, **OBS transparent**, Pause, Auflösung, Aufgedeckt, Zwischenstand, Sieger                                                                             | 1920 × 1080 und 1280 × 720 (beide Themes) |
| Zuschauer    | Lobby, Überlegen, Bieten, Beweis, Auflösung, Spielende                                                                                                                                                           | alle fünf                                 |

Nach Fix-Runde 1 ein dritter vollständiger Lauf (384 Aufnahmen): gesichtet wurden der Schalter „Raum sperren“ in der
Regie-Lobby, die Haken der privaten Liste (Spieler, 375 px), die Einstellungen (768 px) und die Regie-Lobby bei 768 px
(Menüzeile im Raum wieder da).

Nicht fotografiert: Verlaufsdetails (der Link wurde vom Skript nicht gefunden; die Ansicht prüft axe), Einzelmodus
(prüfen `e2e/solo.spec.ts` und der Galerie-Demo-Modus), Dialoge außer dem Bestätigungsdialog im Tastaturdurchlauf.

## Skills und was sie fanden

### impeccable – audit

`impeccable context` lief (kein PRODUCT.md, vorhandenes System gilt als Autorität). Der Detector lief auf dem
Quelltext (163 Dateien, 0 Funde – reine Regex-Regeln) und gerendert gegen die Entwicklungsseiten (Galerie hell/dunkel,
Bühne, Spieler 1280 und 390 px, Regiepult). Sub-Agenten des Skills wurden nicht genutzt (Vorgabe: keine Sub-Agenten);
die Bewertung lief im selben Kontext. `impeccable critique` (UX-Heuristiken mit Bewertung) lief **nicht**; nur `audit`.
Die Punktzahlen unten sind meine eigene Einschätzung nach dem Audit-Raster, kein Ausgabewert des Werkzeugs.

| #     | Dimension                   | vorher | nachher | wichtigster Befund                                                                   |
| ----- | --------------------------- | ------ | ------- | ------------------------------------------------------------------------------------ |
| 1     | Barrierefreiheit            | 2      | 4       | unterdrückte Fokusringe, Fokusverlust nach Dialogen, Ränder von Schalter/Haken < 3:1 |
| 2     | Performance                 | 3      | 3       | Breiten-Übergang am Beweisbalken der Regie (angenommen, s. u.)                       |
| 3     | Theming                     | 4      | 4       | durchgehend Tokens; Bühne immer dunkel wie festgelegt                                |
| 4     | Responsive                  | 2      | 4       | Logo bei 768 px auf null gequetscht; Bieterkarte schneidet bei zweizeiliger Frage ab |
| 5     | Implementierungs-Integrität | 3      | 4       | 11-px-Statuszeile im Regiepult; sonst Detector-Funde, die der Richtung entsprechen   |
| Summe |                             | 14/20  | 19/20   |                                                                                      |

Detector-Funde und Einordnung:

- `border-accent-on-rounded` an `Kbd` – bekannter Fehlalarm (Tastenkappe), in `.impeccable/` unterdrückt; die
  URL-Prüfung meldet ihn trotzdem. **Angenommen.**
- `cream-palette` (`#FBF7F2`) – das „warme Papier“ ist die freigegebene Markenfläche (BRAND.md). **Angenommen.**
- `repeating-stripes-gradient` (Hinweis) – die Schraffur `--lx-hatch` kodiert den Zustand „Konflikt“ (Form statt nur
  Farbe, DESIGN.md). **Angenommen.**
- `tiny-text` 11 px im Regiepult – die Statuszeile unter jeder Lösung („verdeckt“, „genannt von …“) trägt Zustand:
  **auf 12 px angehoben** (`40d415a`). Rangnummern, Zeitstempel im Verlauf, `Kbd` und Gast-Badge bleiben 11 px
  (Metadaten der Skala 0,6875 rem, Kontrast ≥ 4,5:1). **Angenommen.**

### design-taste-frontend – Checker

Der Skill ist für Marketing-Seiten gebaut (eine Sektion je Bildschirm, Hero, Fotos, „dealt moments“). Gelaufen ist
`scripts/consistency.mjs --quick` gegen `/dev/player.html` (1440 und 390 px, dazu Faltung 768–1280 und 320 px) und
`/dev/stage.html?scene=proving` (1920 und 1280 px). Das Gate (`gate.mjs`) lief nicht: es setzt eine statische Seite
aus dem Kit voraus.

- Nicht anwendbar (App-Oberfläche, kein Landing): `hero-screen`, `section-height`, `one-section`, `one-heading`,
  `container-edges` (`.wrap`-Raster), `copy-headline`, `copy-actions`, `no-visual`, `moment-none`, `page-meta`,
  `share-meta`.
- Bestanden, und für uns relevant: `contrast`, `text-contrast`, `button-contrast`, `tap-size`, `collide`,
  `overlap-text`, `off-viewport` bei 320 px, `body-size`, `a11y-name`, `img-alt`, `heading-order`, `tabindex`.
- `focus-visible` FAIL am „verwendet“-Haken der Liste: Fehlalarm – das Feld ist `sr-only`, der sichtbare Kasten trägt
  den Ring per `peer-focus-visible`. Beim Nachsehen fiel aber der **Rand des leeren Kastens** auf (`line-strong`,
  1,77:1) – **behoben** (s. u.).
- `focus-ring` FAIL: Regeln `focus-visible:outline-none` im Bundle – die Ursachen (Tab-Panel, Code- und Aliasfeld)
  sind **behoben**; übrig sind zwei Felder, deren umgebender Kasten den Ring trägt (Test `focus-ring.test.ts`).
- `cut-text` auf der Bühne: die rollenden Ziffernbänder (`aria-hidden`) sind absichtlich beschnitten. Fehlalarm.
- `skip-link` WARN auf der Spielerseite: vor dem Inhalt liegt genau ein Bedienelement („Raum verlassen“); `main` und
  Überschriften sind vorhanden. **Angenommen.**
- `heading-scale` WARN: `h2` „Gebote“ (14 px) neben `h2` „Bieten“ (18 px) – die Gebotsliste ist ein eigener,
  ruhigerer Abschnitt. **Angenommen.**

### emil-design-eng – Bewegung

Durchgesehen: `tokens.css`/`app.css` (Tokens, `.lx-press`, `.lx-rung-in`, `.lx-strike-stamp`, `.lx-strike-x`,
`.lx-ring-progress`, `.lx-swap-in`, Reduced-Motion-Block), `motion.ts`, `RollingNumber`, Szenenwechsel der Bühne,
Aufdecken (`StageSlots`), Zwischenstand, Sieger, Dialog, Menü, Tooltip, Toast, Schalter, Tabs.

| Vorher                                                          | Nachher                                                            | Warum                                                                                                                      |
| --------------------------------------------------------------- | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| Schalter-Daumen `bg-white` auf `surface-2` (aus: kaum sichtbar) | `bg-state`, an: `bg-white`; Übergang `translate, background-color` | Zustand liegt sonst nur in der Position eines fast unsichtbaren Daumens; Farbe blendet mit (auch bei reduzierter Bewegung) |
| `transition-[width]` am Beweisbalken der Regie                  | unverändert                                                        | Layout-Eigenschaft, aber ein 6-px-Balken bei seltenen Änderungen; `scaleX` verzerrte die runden Enden. Angenommen.         |
| Toast ohne Ausblenden                                           | unverändert                                                        | Schließen ist sofort; schneller als Öffnen ist die Regel, nicht die Verletzung. Angenommen.                                |

Ohne Befund: keine `ease-in`, kein `transition: all`, kein Einblenden aus `scale(0)` (Dialoge/Menüs/Tooltips aus
`scale(0.97)` mit `@starting-style`, Menü/Tooltip vom Auslöser aus), Schließen schneller als Öffnen (Dialog 220 →
160 ms, Menü 160 → 120 ms), Druckrückmeldung `scale(0.97)` in 120 ms, Hover-Varianten von Tailwind 4 nur bei
`(hover: hover)`. Rollende Ziffern 520 ms `ease-in-out`, setzen bei neuem Wert am aktuellen Stand an (unterbrechbar).
Reduzierte Bewegung: Dauer-Tokens für Druck und Bühne werden 0, global gehen nur noch Opazität und Farben über,
Animationen enden nach 1 ms; die Bühne setzt `MotionConfig reducedMotion="always"`, Aufdecken und Zwischenstand
blenden dann nur. Die Screenshots liefen mit reduzierter Bewegung; Endzustände waren vollständig sichtbar (nichts
bleibt versteckt).

## Befunde und Status

| #   | Befund                                                                                                                                            | Schwere | Status                                                                                                                       |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------- |
| 1   | Bühne 1080p: Bei zweizeiliger Frage ragt die Zeile „Nächstes Gebot …“ aus der Bieterkarte und wird vom `clip-path` abgeschnitten (gemessen −9 px) | P1      | behoben `056811d` – Mittelteil als Größencontainer, Zahl ≤ 380/260/196 px nach `cqh`; e2e prüft die Lage                     |
| 2   | Kopfzeile bei 768 px: fünf Menüpunkte plus Einstellungen passen nicht, das Logo schrumpft auf 0                                                   | P1      | behoben `784888d` – Menü inline erst ab 1024 px, darunter die zweite Zeile (im Raum ab 768 px, Fix-Runde 1); Logo `shrink-0` |
| 3   | Tab-Panels (Listen, Verwaltung, …) sind Tab-Stopps, unterdrückten aber den Fokusring                                                              | P1      | behoben `beb032f`                                                                                                            |
| 4   | Raumcode-Feld und Aliasfeld: `outline-none` plus 25-%-Schatten statt des 2-px-Rings; Rand des Codefelds 1,7:1                                     | P1      | behoben `beb032f` – globaler Ring, Rand `state`                                                                              |
| 5   | Gesteuerte Dialoge ohne Auslöser (z. B. „Abbrechen“ im Regiepult) ließen den Fokus beim Schließen auf `body` fallen                               | P1      | behoben `beb032f` – Fokus zurück auf das öffnende Element; Komponententest                                                   |
| 6   | Leerer „verwendet“-Haken (1,77:1) und Schalter im Aus-Zustand (Rand 1,54:1, Daumen weiß auf Hell) unter 3:1 (WCAG 1.4.11)                         | P1      | behoben `e01beb2` – Rand und Daumen in `state` (≥ 3,3:1); im dritten Screenshot-Lauf gesichtet                               |
| 7   | Set-Editor am Telefon: Fragestellung/Beschreibung als zweizeilige Felder, Text mitten in der Zeile abgeschnitten                                  | P2      | behoben `40d415a` – `field-sizing: content`, max. `max-h-64` (Firefox: feste Höhe wie bisher)                                |
| 8   | Regiepult: Statuszeile der Lösungen 11 px                                                                                                         | P3      | behoben `40d415a` – 12 px                                                                                                    |
| 9   | Doppelter Begriff (Server: `ALREADY_PENDING`): Toast, aber der Text blieb im Feld                                                                 | P2      | behoben `1db0997` – s. Entscheidung unten                                                                                    |
| 10  | e2e-Fokusprüfung akzeptierte jeden `box-shadow` als Ring                                                                                          | P2      | behoben `beb032f` – verlangt deckende Kontur ≥ 2 px; Quelltext-Wächter `focus-ring.test.ts`                                  |
| 11  | `screens.ts` spielte noch den Listrix-Ablauf, Ausgabeordner nicht ignoriert                                                                       | P2      | behoben `5fb77ad`                                                                                                            |
| 12  | Logo-Schild der Bühne: Wortmarke sitzt optisch etwas höher als der Text der Nachbarschilder                                                       | P3      | angenommen – SVG-Box der Wortmarke, nur bei genauem Hinsehen                                                                 |
| 13  | Spielerseite ohne Sprunglink                                                                                                                      | P3      | angenommen – ein einziges Bedienelement vor `main`                                                                           |
| 14  | Datumsfeld im Editor zeigt `mm/dd/yyyy`                                                                                                           | –       | kein Befund der App: Headless-Chromium formatiert native Datumsfelder nach eigener Sprache                                   |

**Entscheidung `ALREADY_PENDING`:** Feld leeren. Der Begriff steht bereits sichtbar unter „Wartet auf die Regie“ –
das Ziel des Spielers ist erreicht. Getippt und schon offen: nichts senden, ruhiger Hinweis (Info-Toast statt Fehler),
Feld leer. Verglichen wird wie auf dem Server mit `normalize` (Groß/Klein, Satzzeichen, Leerraum), nicht mit der
lockereren Faltung `fold`: neben einem offenen „Müller“ wird „Mueller“ gesendet (Fix-Runde 1). Lehnt der Server trotzdem mit `ALREADY_PENDING` ab (Teammitglied war schneller), ebenfalls leeren. Jede
andere Ablehnung lässt den Text stehen, damit nichts Getipptes verloren geht. Vier Komponententests.

**Zuschauer-Kacheln (offen aus Task 18):** Reihenfolge am Telefon geprüft – Kopfschilder, Frage, Phasenzustand
(Bieterkarte bzw. Beweisstand), Gebotsleiter bzw. Antworttafel, Seitenschiene, „Ton aktivieren“; ab `md` Szene links,
Schiene rechts. Das folgt dem Lesefluss der Bühne (wichtigstes zuerst, Stand zuletzt). **Keine Änderung.**

## Barrierefreiheit – Ergebnisse

**axe** (`e2e/a11y.spec.ts`, Regeln WCAG 2.0/2.1/2.2 A + AA, keine abgeschaltet; ernst/kritisch schlägt fehl, leichtere
würden als Hinweis angehängt): Start, Beitreten, Anmelden, Übersicht, Fragensets, Set-Details, Set-Editor,
Einstellungen, Verwaltung, Regie-Lobby, Spieler-Lobby, Präsentation, Zuschauer; laufendes Spiel mit Regiepult,
Spieler (30 Einträge, Teamliste, am Zug, wartend), Präsentation in Überlegen, Bieten, Beweisen, Auflösung,
Zwischenstand, Ende; Verlauf – jeweils hell und dunkel, 12 Spieler mit langen Namen und lange Frage.

| Lauf                                                        | Ergebnis                                      |
| ----------------------------------------------------------- | --------------------------------------------- |
| Chromium, nach Fix 1, 2, 4, 7, 9 (verschärfte Fokusprüfung) | 4/4 bestanden, 0 axe-Hinweise (JSON-Reporter) |
| WebKit, nach Fix 1–5                                        | 4/4 bestanden                                 |
| Chromium, gesamte E2E-Suite nach Fix 1–5                    | 11/11 bestanden                               |
| Chromium, `a11y` + `game` nach Fix 6                        | 5/5 bestanden                                 |

**Tastatur** (geskripteter Durchlauf gegen den echten Stack; Prüfung je Tab-Stopp: Kontur ≥ 2 px, deckend, nicht
unter der klebenden Kopfleiste):

| Ansicht                        | Tab-Stopps (verschieden) | ohne Ring vorher → nachher | Aktion nur per Tastatur                                                         |
| ------------------------------ | ------------------------ | -------------------------- | ------------------------------------------------------------------------------- |
| Spieler Lobby (390 px)         | 4                        | 0 → 0                      | „Ich bin bereit“ per Enter ✓                                                    |
| Regie-Lobby (1440 px)          | 39                       | 0 → 0                      | –                                                                               |
| Spieler Überlegen (390 px)     | 7                        | 1 (Tab-Panel) → 0          | Notiz tippen + Enter ✓                                                          |
| Regiepult Überlegen (1440 px)  | 28                       | 0 → 0                      | –                                                                               |
| Spieler Bieten am Zug (390 px) | 8                        | 1 (Tab-Panel) → 0          | „+“ per Enter, Tab, „N bieten“ per Enter ✓; Gegner „Passen“ per Enter ✓         |
| Spieler Beweisen (390 px)      | 7                        | 1 (Tab-Panel) → 0          | Begriff tippen + Enter ✓                                                        |
| Regiepult Beweisen (1440 px)   | 50                       | 0 → 0                      | –                                                                               |
| Bestätigungsdialog             | 3 (Falle gewollt)        | 0 → 0                      | Fokus startet auf „Abbrechen“, Escape schließt; Fokus zurück: `body` → Auslöser |
| Präsentation (1920 px)         | keine Bedienelemente     | –                          | –                                                                               |

Der Sprunglink der Verwaltung liegt fest über der Kopfleiste; er wurde vom Skript zunächst als „verdeckt“ gezählt
(Fehlalarm der Messung). Der Weg Start → Raumcode → Beitreten → Lobby ist zusätzlich als E2E-Test abgesichert.

**Kontraste:** `tokens.test.ts` prüft jedes definierte Text-/Flächenpaar beider Themes (Text ≥ 4,5:1, Feldränder,
Fokus und Orange-Flächen ≥ 3:1) und lief grün; axe `color-contrast` meldete auf keiner Ansicht etwas. Eigene Rechnung für
Bedienelement-Ränder (WCAG 1.4.11), die kein Token-Paar sind:

| Paar                                   | hell   | dunkel |
| -------------------------------------- | ------ | ------ |
| `line-strong` auf `surface` (vorher)   | 1,77:1 | 2,01:1 |
| `line-strong` auf `surface-2` (vorher) | 1,54:1 | 1,78:1 |
| `state` auf `surface` (nachher)        | 3,84:1 | 3,94:1 |
| `state` auf `surface-2` (nachher)      | 3,33:1 | 3,49:1 |

## Commits

`056811d` Bieterkarte · `784888d` Kopfzeile · `1db0997` doppelter Begriff · `beb032f` Fokusring und Dialoge ·
`40d415a` Editor-Felder und 12-px-Status · `5fb77ad` Screenshot-Skript · `e01beb2` Ränder von Schalter und Haken; dieses
Dokument im folgenden Commit.
