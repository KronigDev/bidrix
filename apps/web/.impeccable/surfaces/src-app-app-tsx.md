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

THESIS: Bidrix ist ein Auktionssaal, in dem man ein Gebot hochhält: eine orange Tafel und eine steigende Zahl,
drumherum ruhige Werkzeuge. Verweigert das Kategorie-Default „Karten-Dashboard mit Akzentfarbe“ ebenso wie die
Neon-auf-Schwarz-Spielshow.

OWN-WORLD: Gebotsorange #F04E12 als Tafelfläche (Shell-Leiste, Bühne, Eingang, Statusband) mit Tinte #14110F darauf,
warmes Papier #FBF7F2 bzw. warmes Schwarz #14110F als Raum, Karmin nur für falsch/Kreuz. Schilder mit gravierter
Innenkante, Haarlinien statt Schatten-Karten, Radien 8/12/18 px. Ziffern immer tabellarisch und groß; Bricolage
Grotesque (Wortmarke, Überschriften, Gebote, große Ziffern), Instrument Sans für UI, JetBrains Mono für Raumcodes.
Raise (exposure record): Zustände tragen Form – schraffiert = Duplikat/Konflikt, gestrichelte Kontur =
offen/ausstehend, durchgezogen = bestätigt, Kreuz-Symbol = falsch. Raise (japanese density): Regie zeigt alles auf
einer Tafel in gerahmten Modulen. Details: DESIGN.md.

STORY: Der Moderator sieht die ganze Show auf einer Tafel und wertet mit einer Taste; Spieler sehen ihr eigenes
Schild aufleuchten, wenn sie dran sind; das Publikum sieht Schilder umklappen, wenn Lösungen fallen.

FIRST VIEWPORT: Regie ≥1024 px: oben Leiste mit Wortmarke, Raumcode-Schild, Phasen-Schiene, Verbindung; links
Spieler-Schilder in Zugreihenfolge mit Punktziffern; Mitte Frage über einem Raster nummerierter Lösungs-Steckplätze
(verdeckt/aufgedeckt/zugeordnet) und dem Eingangs-Schild mit Vorschlag; rechts Timer als große Ziffern, die eine
Primäraktion der Phase, Nebenaktionen, Log. Primäraktion unten rechts, Taste Enter/N.

FORM: Kandidat 6 von 7 (Stadion-Anzeigetafel), seed:d846e20e7f602ef9. Signature move: „Schild klappt um“ – ein
Steckplatz dreht sich und zeigt die Lösung (Bühne, Regie, Spieler); Punktziffern rollen bei Änderungen.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
