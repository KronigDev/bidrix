# Fragenset-Format

Fragensets lassen sich als **JSON** (vollständiges Austauschformat) oder als **CSV** (eine Zeile je Antwort)
importieren und exportieren. Maßgeblich ist das Zod-Schema `QuestionSetFileSchema` in
`packages/shared/src/schemas/question.ts`; jede Instanz liefert es als JSON Schema unter
`/api/v1/schema/question-set.json`.

Die Beispiele auf dieser Seite werden automatisch geprüft (`scripts/docs/examples.test.ts`).

## JSON: `bidrix.question-set`, Version 1

### Set

| Feld          | Typ                            | Regeln                                 |
| ------------- | ------------------------------ | -------------------------------------- |
| `format`      | `"bidrix.question-set"`        | Pflicht, genau dieser Wert             |
| `version`     | `1`                            | Pflicht, genau dieser Wert             |
| `title`       | Text                           | 1–120 Zeichen                          |
| `description` | Text                           | höchstens 2000 Zeichen, darf leer sein |
| `category`    | Text                           | 1–80 Zeichen                           |
| `difficulty`  | `"easy"`, `"medium"`, `"hard"` |                                        |
| `tags`        | Liste von Texten               | höchstens 20, je 1–40 Zeichen          |
| `language`    | `"de"`, `"en"`                 |                                        |
| `questions`   | Liste von Fragen               | 1–500                                  |

### Frage

| Feld              | Typ                            | Regeln                                                                    |
| ----------------- | ------------------------------ | ------------------------------------------------------------------------- |
| `id`              | Text                           | 1–64 Zeichen; dient nur zur Zuordnung in der Datei                        |
| `prompt`          | Text                           | 1–500 Zeichen, die Frage selbst                                           |
| `category`        | Text                           | 1–80 Zeichen                                                              |
| `description`     | Text oder `null`               | höchstens 1000 Zeichen                                                    |
| `hints`           | Liste von Texten               | höchstens 5, je höchstens 300 Zeichen                                     |
| `source`          | Text oder `null`               | höchstens 500 Zeichen; Quelle der Liste                                   |
| `asOf`            | Datum `JJJJ-MM-TT` oder `null` | Datenstand bei Listen, die sich ändern können                             |
| `thinkingSeconds` | Zahl, `null` oder weglassen    | optional: 30–1800, `null` = unbegrenzt, weglassen = Raumeinstellung       |
| `ordered`         | `true`/`false`                 | `true` = Rangfolge; dann braucht jede Antwort einen eindeutigen `rank`    |
| `mediaRef`        | Text oder `null`               | höchstens 500 Zeichen; nur eine Referenz, der Server lädt nichts herunter |
| `answers`         | Liste von Antworten            | 1–200                                                                     |

### Antwort

| Feld      | Typ              | Regeln                                                                                   |
| --------- | ---------------- | ---------------------------------------------------------------------------------------- |
| `id`      | Text             | 1–64 Zeichen, eindeutig innerhalb der Frage                                              |
| `text`    | Text             | 1–200 Zeichen, die angezeigte Lösung                                                     |
| `aliases` | Liste von Texten | höchstens 30, je 1–200 Zeichen: weitere akzeptierte Schreibweisen, Abkürzungen, Synonyme |
| `points`  | Zahl oder `null` | 1–100 oder `null`; wird gespeichert und exportiert, aber vom Spiel nicht verwendet       |
| `rank`    | Zahl oder `null` | 1–500; Platz in der Rangfolge, Pflicht bei `ordered: true`                               |

### Regeln über Felder hinweg

- Alle Objekte sind strikt: unbekannte Felder werden abgelehnt.
- Texte werden an den Rändern getrimmt; Pflichttexte dürfen danach nicht leer sein.
- Innerhalb einer Frage darf keine Schreibweise zu zwei Antworten gehören. Verglichen wird nach Normalisierung:
  Unicode-NFKC, Kleinschreibung, Satzzeichen und Symbole werden zu Leerzeichen, mehrfache Leerzeichen
  zusammengefasst. „St. Gallen“ und „st gallen“ gelten also als gleich.
- Bei `ordered: true` braucht jede Antwort einen `rank`, und alle Ränge müssen verschieden sein.
- Fragen mit weniger als 10 Antworten werden angenommen, Import und API melden aber eine Warnung
  `TOO_FEW_ANSWERS` („Zu wenige Antworten zum Bieten“): Ohne genug Lösungen gibt es kaum etwas zu bieten.
- Beim Spielen erkennt der Server zusätzlich Schreibweisen mit gefalteten Umlauten (ä → ae, ß → ss), ohne Akzente
  und ohne Leerzeichen als exakten Treffer; dafür sind keine Aliasse nötig. Gewertet wird trotzdem nur durch die Regie.

### Beispiel

<!-- example:question-set -->

```json
{
  "format": "bidrix.question-set",
  "version": 1,
  "title": "Beispiel: Alpen und Planeten",
  "description": "Zwei kurze Beispielfragen – eine ungeordnete Liste und eine Rangfolge.",
  "category": "Geografie",
  "difficulty": "easy",
  "tags": ["Beispiel"],
  "language": "de",
  "questions": [
    {
      "id": "q1",
      "prompt": "Nenne die Nachbarstaaten der Schweiz.",
      "category": "Geografie",
      "description": null,
      "hints": ["Es sind fünf Staaten."],
      "source": "Wikipedia: Schweiz",
      "asOf": null,
      "thinkingSeconds": 120,
      "ordered": false,
      "mediaRef": null,
      "answers": [
        { "id": "a1", "text": "Deutschland", "aliases": ["BRD"], "points": null, "rank": null },
        { "id": "a2", "text": "Frankreich", "aliases": [], "points": null, "rank": null },
        { "id": "a3", "text": "Italien", "aliases": [], "points": null, "rank": null },
        { "id": "a4", "text": "Österreich", "aliases": [], "points": null, "rank": null },
        { "id": "a5", "text": "Liechtenstein", "aliases": [], "points": 2, "rank": null }
      ]
    },
    {
      "id": "q2",
      "prompt": "Die vier Planeten, die der Sonne am nächsten sind – von innen nach außen.",
      "category": "Weltraum",
      "description": null,
      "hints": [],
      "source": "NASA Planetary Fact Sheet",
      "asOf": null,
      "ordered": true,
      "mediaRef": null,
      "answers": [
        { "id": "a1", "text": "Merkur", "aliases": [], "points": null, "rank": 1 },
        { "id": "a2", "text": "Venus", "aliases": [], "points": null, "rank": 2 },
        { "id": "a3", "text": "Erde", "aliases": [], "points": null, "rank": 3 },
        { "id": "a4", "text": "Mars", "aliases": [], "points": null, "rank": 4 }
      ]
    }
  ]
}
```

Weitere vollständige Beispiele sind die mitgelieferten Sets in `content/question-sets/`.

### Import und Export

- **Oberfläche:** Fragensets → Importieren → JSON-Datei wählen. Fehler werden mit Pfad angezeigt (z. B.
  `questions.0.answers`).
- **HTTP (Oberfläche):** `POST /api/question-sets/import/json`; Export mit
  `GET /api/question-sets/{id}/export?format=json` (Datei `<titel>.bidrix.json`).
- **API für Skripte und KI:** `POST /api/v1/question-sets/validate` (Trockenlauf) und `POST /api/v1/question-sets`,
  siehe [ai-lists.md](ai-lists.md).

**Punkte je Antwort.** `points` stammt aus dem Austauschformat und bleibt aus Kompatibilitätsgründen erhalten: Der
Wert wird gespeichert, im Editor nicht angezeigt und beim Export wieder ausgegeben. Die Wertung in Bidrix richtet sich
ausschließlich nach Geboten (siehe [rules.md](rules.md#wertung)); `points` hat keinen Einfluss auf das Spiel.

### Import älterer Listrix-Dateien

Bidrix ist aus dem Projekt Listrix hervorgegangen (siehe [NOTICE.md](../NOTICE.md)). Dateien im Format
`listrix.question-set`, Version 1, werden beim Import (Oberfläche und `/api/v1`) weiterhin angenommen und in das
Bidrix-Format umgewandelt:

- unbekannte Felder (z. B. `answerSeconds` oder alte Modusfelder) werden verworfen statt abgelehnt,
- `points` wird auf `null` gesetzt,
- `thinkingSeconds` wird auf 30–1800 begrenzt (`null` bleibt „Raumeinstellung“).

Kollisions- und Rangprüfung sind dieselben wie beim Bidrix-Format. Export und JSON Schema kennen nur
`bidrix.question-set`.

Importierte Sets sind private Entwürfe. Die `id`-Werte der Datei werden beim Import durch Datenbank-IDs ersetzt; der
Export enthält die aktuellen IDs.

## CSV

Eine Zeile je Antwort. Aufeinanderfolgende Zeilen mit demselben `prompt` bilden eine Frage. Die erste Zeile ist die
Kopfzeile; Spalten werden über ihren Namen gefunden, die Reihenfolge ist egal.

| Spalte     | Pflicht | Inhalt                                                                                                              |
| ---------- | ------- | ------------------------------------------------------------------------------------------------------------------- |
| `prompt`   | ja      | Frage                                                                                                               |
| `answer`   | ja      | Lösung                                                                                                              |
| `category` | nein    | Kategorie der Frage (aus der ersten Zeile der Frage); leer = „Allgemein“                                            |
| `aliases`  | nein    | Weitere Schreibweisen, getrennt durch `\|`                                                                          |
| `points`   | nein    | Ganze Zahl 1–100; wird gespeichert und exportiert, vom Spiel aber nicht verwendet                                   |
| `rank`     | nein    | Ganze Zahl; hat irgendeine Zeile einer Frage einen Rang, ist die Frage geordnet und alle ihre Zeilen brauchen einen |
| `hint`     | nein    | Hinweis; die verschiedenen Hinweise aller Zeilen einer Frage werden gesammelt (höchstens 5)                         |
| `source`   | nein    | Quelle (aus der ersten Zeile der Frage)                                                                             |
| `as_of`    | nein    | Datenstand `JJJJ-MM-TT` (aus der ersten Zeile der Frage)                                                            |

Format-Details:

- Trennzeichen `;` oder `,` – erkannt an der Kopfzeile (bei Gleichstand `;`).
- Felder mit Trennzeichen, Anführungszeichen oder Zeilenumbrüchen in doppelte Anführungszeichen setzen; `"` im Feld
  verdoppeln (RFC 4180). Eine UTF-8-BOM am Anfang wird ignoriert, leere Zeilen werden übersprungen.
- CSV kennt keine Set-Metadaten: Titel, Beschreibung, Kategorie, Schwierigkeit, Schlagwörter, Sprache und
  Sichtbarkeit werden beim Import in der Oberfläche eingegeben.
- Nicht in CSV abbildbar: `description`, `mediaRef` und eine eigene Überlegungszeit je Frage. Für alles davon JSON verwenden.
- Die Vorschau (`POST /api/question-sets/import/csv/preview`) meldet Fehler mit Zeilennummer; importiert wird nur
  eine fehlerfreie Datei.
- Beim Export (`?format=csv`) schreibt Bidrix `;` als Trennzeichen, CRLF-Zeilenenden und eine BOM (damit
  Tabellenprogramme Umlaute richtig lesen). Zellen, die mit `=`, `+`, `-`, `@`, Tab oder Wagenrücklauf beginnen,
  bekommen ein vorangestelltes `'`, damit Tabellenprogramme sie nicht als Formel ausführen.

### Beispiel

<!-- example:csv -->

```csv
prompt;category;answer;aliases;points;rank;hint;source;as_of
Nenne die Nachbarstaaten der Schweiz.;Geografie;Deutschland;BRD;;;Es sind fünf Staaten.;Wikipedia: Schweiz;
Nenne die Nachbarstaaten der Schweiz.;Geografie;Frankreich;;;;;;
Nenne die Nachbarstaaten der Schweiz.;Geografie;Italien;;;;;;
Nenne die Nachbarstaaten der Schweiz.;Geografie;Österreich;;;;;;
Nenne die Nachbarstaaten der Schweiz.;Geografie;Liechtenstein;;2;;;;
Die vier Planeten, die der Sonne am nächsten sind – von innen nach außen.;Weltraum;Merkur;;;1;;NASA Planetary Fact Sheet;
Die vier Planeten, die der Sonne am nächsten sind – von innen nach außen.;Weltraum;Venus;;;2;;;
Die vier Planeten, die der Sonne am nächsten sind – von innen nach außen.;Weltraum;Erde;;;3;;;
Die vier Planeten, die der Sonne am nächsten sind – von innen nach außen.;Weltraum;Mars;;;4;;;
```
