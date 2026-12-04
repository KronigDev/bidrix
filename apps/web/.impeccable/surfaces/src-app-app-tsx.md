---
version: 1
slug: 'src-app-app-tsx'
primary_target: 'src/app/App.tsx'
related_targets: []
---

## Scope

Gesamte Web-App (Shell, Regie, Spieler, Bühne, Bibliothek, Admin) und die Marke. Modus: **Operate** für alle
Arbeitsansichten; die Startseite ist Persuade, erbt aber Welt und Marke. Build-Pfad: code-led (Operate; keine
Bildgenerierung in dieser Sitzung).

## Grounded list (Resonanz-Reihenfolge)

1. TV-Antworttafel einer Spielshow (wörtliche Lesart – Trott)
2. Wahlabend-Grafiken (Hochrechnung vs. Endergebnis, Balken, Live-Zähler)
3. Fallblattanzeige (Solari) am Bahnhof
4. Pubquiz-Antwortbogen mit Edding-Wertung
5. Sender-Erscheinungsbild (On-Air-Designsystem im strengen Raster)
6. **Anzeigetafel im Stadion/Sporthalle mit Namensschildern und Spielstand** ← zugeloste Richtung
7. Bibliotheks-Zettelkatalog

## Challenger-Urteile

- japanese-high-density-web: declined – kept: Mut zur Dichte, haarlinien-gerahmte Module statt Karten (Regie).
- brand-identity-canon-saville-catalog-sleeve: declined – kept: ein Element besitzt das Feld (Bühne: die Frage).
- vernacular-ephemera-cassette-j-card: declined – kept: Zeiten/Zahlen rechtsbündig, tabellarisch, knapp am Rand.
- pop-culture-shelf-character-goods-catalog: declined – kept: jeder Spieler hat ein festes, persönliches Schild.
- notation-diagram-systems-star-atlas: declined – kept: Rangfolge über feste Größenstufen (Ranking-Modus).
- operate-b-exposure-record-zone-sheets: declined – kept: Zustände tragen Form/Muster, nie nur Farbe.

Unbeaufsichtigt entschieden (Auftraggeber: „alles bis zum Ende durch“); keine Entscheidungsseite serviert.

## Direction contract

THESIS: Bidrix ist eine Anzeigetafel, die man bedient: Spieler, Lösungen und Punkte sind Schilder in Steckplätzen
einer gerasterten Tafel. Verweigert das Kategorie-Default „Karten-Dashboard mit Akzentfarbe“ ebenso wie die
Neon-auf-Schwarz-Spielshow.

OWN-WORLD: Elektrisches Blau #0055FF als tragende Tafelfläche (Shell-Leiste, Bühnenhintergrund), Tinte #0B0D10,
weiße/helle Schilder mit gravierter Innenkante, Haarlinien-Raster statt Schatten-Karten, Radius 6 px. Ziffern immer
tabellarisch und groß; Unbounded (breit, geometrisch) nur für Wortmarke, Bühnentitel und große Ziffern, Inter für UI,
JetBrains Mono für Raumcodes. Raise (exposure record): Zustände tragen Form – schraffiert = Duplikat/Konflikt,
gepunktete Kontur = offen/ausstehend, durchgezogen = bestätigt. Raise (japanese density): Regie zeigt alles auf einer
Tafel in gerahmten Modulen.

STORY: Der Moderator sieht die ganze Show auf einer Tafel und wertet mit einer Taste; Spieler sehen ihr eigenes
Schild aufleuchten, wenn sie dran sind; das Publikum sieht Schilder umklappen, wenn Lösungen fallen.

FIRST VIEWPORT: Regie ≥1024 px: oben Leiste mit Wortmarke, Raumcode-Schild, Phasen-Schiene, Verbindung; links
Spieler-Schilder in Zugreihenfolge mit Punktziffern; Mitte Frage über einem Raster nummerierter Lösungs-Steckplätze
(verdeckt/aufgedeckt/zugeordnet) und dem Eingangs-Schild mit Vorschlag; rechts Timer als große Ziffern, die eine
Primäraktion der Phase, Nebenaktionen, Log. Primäraktion unten rechts, Taste Enter/N.

FORM: Kandidat 6 von 7 (Stadion-Anzeigetafel), seed:d846e20e7f602ef9. Signature move: „Schild klappt um“ – ein
Steckplatz dreht sich und zeigt die Lösung (Bühne, Regie, Spieler); Punktziffern rollen bei Änderungen.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
