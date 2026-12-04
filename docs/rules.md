# Spielregeln

Bidrix ist ein Listen-Quiz: Zu jeder Frage gibt es eine geheime Liste gültiger Antworten („Nenne die Nachbarländer
Österreichs“). Die Spieler sammeln zuerst privat Antworten und nennen sie dann reihum. Wer eine Antwort trifft, die
auf der Liste steht und noch nicht aufgedeckt ist, bekommt Punkte.

Diese Seite beschreibt die Regeln aus Spielersicht. Die technische Zustandsmaschine mit allen Kommandos steht in
[game-state-machine.md](game-state-machine.md); die Einstellungen in `packages/shared/src/schemas/game-config.ts`.

## Rollen am Tisch

- **Regie** (Moderator oder Administrator) führt die Show: startet Runden, wählt den Startspieler, wertet jede
  Antwort und kann jederzeit pausieren, korrigieren oder rückgängig machen.
- **Spieler** treten per Raumcode bei, führen eine private Antwortliste und antworten, wenn sie am Zug sind.
- **Präsentation** und **Zuschauer** sehen nur, was bereits öffentlich ist.

## Ablauf einer Runde

1. **Vorbereitung** – Die Regie sieht die nächste Frage samt Lösungen; Spieler sehen sie noch nicht. Die Regie kann
   die Frage überspringen.
2. **Einführung** – Frage, Kategorie, Beschreibung und Hinweise werden für alle sichtbar. Private Listen sind ab jetzt
   bearbeitbar.
3. **Überlegungsphase** – Jeder schreibt privat mögliche Antworten auf. Der Timer läuft (Standard 60 s, 10–600 s oder
   unbegrenzt). Spieler können „fertig“ melden; mit `autoEndThinking` endet die Phase, sobald alle fertig sind.
4. **Ende der Überlegungsphase** – Durch Timer, Regie oder „alle fertig“. Standardmäßig werden die privaten Listen
   jetzt gesperrt (`lockNotesAfterThinking`); Einträge als verwendet abhaken bleibt möglich.
5. **Reihenfolge** – Die Reihenfolge wird festgelegt, die Regie bestätigt den Startspieler.
6. **Antwortphase** – Der Spieler am Zug reicht eine Antwort ein (aus der Liste oder frei), passt, oder die Regie
   erfasst eine mündlich genannte Antwort. Der Antwort-Timer läuft (Standard 30 s, 5–300 s oder unbegrenzt).
7. **Wertung** – Die Regie ordnet die Antwort einer Lösung zu und wertet sie als richtig, falsch oder Duplikat.
8. **Rundenauflösung** – Nicht gefundene Antworten werden aufgedeckt (ohne Punkte).
9. **Zwischenstand** – Danach folgt die nächste Runde oder das Spielende.

Fragen werden in der Reihenfolge des Fragensets gespielt; übersprungene Fragen gelten als verbraucht. Die Anzahl der
Runden (`rounds`, Standard 5) ist durch die Zahl der Fragen im Set begrenzt.

### Fragen auswählen und mischen

Beim Anlegen eines Raums (und in der Lobby über `PATCH /api/rooms/{id}`) lassen sich die Fragen des Sets auswählen
und ordnen:

- `questionIds` – geordnete Liste von Fragen-IDs aus der veröffentlichten Set-Version
  (`GET /api/question-sets/{id}/published-questions`). `null` (Standard) heißt: alle Fragen in Set-Reihenfolge.
  Die IDs müssen aus dem Set stammen, jede Frage darf nur einmal vorkommen, und es braucht **mindestens so viele
  Fragen wie Runden** – so wird die eingestellte Rundenzahl immer gespielt. Fragen darüber hinaus sind Ersatz für
  übersprungene Runden und für ein Stechen.
- `shuffleQuestions` – mischt die (gewählten) Fragen beim Spielstart. Der Zufall kommt aus dem Kontext der Engine;
  der verwendete Seed wird als `questionSeed` im Spielzustand gespeichert, sodass Wiederherstellung und Undo nie neu
  würfeln.

Bearbeiten eines Sets vergibt neue Fragen-IDs. Ein Raum mit Auswahl spielt deshalb die neueste veröffentlichte Version,
die noch alle gewählten Fragen enthält; ein Wechsel des Sets setzt die Auswahl auf „alle Fragen“ zurück.

## Antworterkennung

Der Server vergleicht die Antwort mit Lösungen und Aliassen: Groß-/Kleinschreibung, Satzzeichen und mehrfache
Leerzeichen zählen nicht, Umlaute werden zusätzlich gefaltet (ä → ae, ß → ss). Fragensets dürfen deshalb keine zwei
Antworten enthalten, deren Text oder Aliasse nach dieser Faltung gleich sind. Ein exakter Treffer wird der Regie
vorausgewählt, ähnliche Schreibweisen (Ähnlichkeit ab `fuzzyThreshold`, Standard 0,8) erscheinen als Vorschläge.
**Es wird nie automatisch gewertet** – die Regie bestätigt jede Entscheidung.

## Wertung

| Urteil       | Wirkung                                                                                                                                                                                    |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Richtig**  | Die Lösung wird für alle aufgedeckt, der Spieler erhält Punkte (siehe Modi). Die Serie der Fehlversuche seit der letzten richtigen Antwort beginnt neu.                                    |
| **Falsch**   | Optional Strafpunkte (`wrongPenalty`, Standard 0). Nach `maxWrongPerTurn` Fehlern (Standard 1) ist der Zug vorbei und der Spieler zählt als erfolglos; vorher darf er es erneut versuchen. |
| **Duplikat** | Die Antwort ist bereits aufgedeckt: keine Punkte. `duplicateBehavior: next` (Standard) beendet den Zug wie ein Fehlversuch, `retry` erlaubt einen neuen Versuch.                           |

Mit `showWrongAnswersPublicly` (Standard an) sehen alle den Text falscher Antworten und Duplikate; sonst nur das
Urteil.

### Passen und Zeitablauf

- **Passen:** Der Spieler (oder die Regie für ihn) passt. Der Zug geht weiter, der Spieler zählt als erfolglos.
- **Zeitablauf** mit `timeoutBehavior: auto` (Standard): wie Passen.
- **Zeitablauf** mit `timeoutBehavior: manual`: Der Timer wird nur als abgelaufen markiert. Der Spieler kann noch
  antworten; die Regie entscheidet, ob sie wertet oder den Zug beendet.

## Spielmodi

| Modus                      | Nach einer richtigen Antwort                   | Punkte                                                                                                                                                                        |
| -------------------------- | ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Klassisch** (`classic`)  | Der Spieler bleibt am Zug, mit frischem Timer. | Punktwert der Antwort, sonst `pointsPerAnswer` (Standard 1).                                                                                                                  |
| **Reihum** (`round_robin`) | Der nächste Spieler ist dran.                  | wie Klassisch                                                                                                                                                                 |
| **Ranking** (`ranking`)    | Der nächste Spieler ist dran.                  | Bei geordneten Fragen nach `rankScoring`: `flat` = wie Klassisch, `ascending` = Platznummer, `descending` = höchster Rang − Platz + 1. Bei ungeordneten Fragen wie Klassisch. |

Bei geordneten Fragen (`ordered: true`) zeigen Präsentation und Spieler die Plätze der Rangfolge; bei ungeordneten
Listen nur die Anzahl offener Plätze – und das auch nur mit `showAnswerCount` (Standard an).

## Reihenfolge

`turnOrder` bestimmt die Reihenfolge der Antwortphase je Runde:

| Wert                | Reihenfolge                                             |
| ------------------- | ------------------------------------------------------- |
| `rotate` (Standard) | Spielerliste, je Runde um eine Position weitergedreht   |
| `join`              | Reihenfolge des Beitritts                               |
| `manual`            | Reihenfolge, die die Regie in der Spielerliste festlegt |
| `score`             | Niedrigster Punktestand zuerst                          |
| `random`            | Zufällig je Runde                                       |

Spieler, die aussetzen (von der Regie markiert), werden übersprungen. Die Regie kann den Zug jederzeit an einen
anderen Spieler geben oder den aktuellen Spieler überspringen.

## Rundenende

Eine Runde endet automatisch, sobald

- alle Lösungen gefunden sind,
- alle berechtigten Spieler seit der letzten richtigen Antwort erfolglos waren (falsch, Duplikat mit `next`,
  gepasst oder Zeit abgelaufen) oder niemand mehr antworten kann,
- oder `maxAttemptsPerRound` abgeschlossene Versuche erreicht sind – Passen und Zeitablauf zählen mit (Standard:
  kein Limit).

Die Regie kann eine Runde jederzeit beenden. Eine noch nicht gewertete Antwort hält die Runde offen. In der
Auflösung deckt die Regie die restlichen Antworten einzeln oder alle auf; sie bringen keine Punkte.

Die Regie kann eine Runde auch **wiederholen**: Alle in der Runde vergebenen Punkte werden durch Gegenbuchungen
zurückgenommen und dieselbe Frage beginnt neu.

## Punkte und Ergebnis

Der Punktestand ist die Summe aller Buchungen: richtige Antworten, Strafpunkte, manuelle Korrekturen der Regie (mit
Begründung), Gegenbuchungen bei Undo und Rundenwiederholung. Spieler mit gleicher Punktzahl teilen sich den Platz.

## Gleichstand und Stechrunde

- `tieBreak: shared` (Standard): Bei Gleichstand auf Platz 1 gibt es mehrere Sieger.
- `tieBreak: tiebreak_round`: Liegen nach der letzten regulären Runde mehrere Spieler gleichauf vorn und gibt es im
  Set noch eine ungespielte Frage, folgt eine **Stechrunde** nur für diese Spieler. Besteht der Gleichstand danach
  weiter, folgt die nächste Stechrunde, solange Fragen übrig sind. Gehen die Fragen aus, teilen sich die Führenden
  den Sieg.

Reservefragen sind einfach die Fragen des Sets, die über die eingestellte Rundenzahl hinausgehen.

## Mitspielen, Verbindung und Pausen

- **Beitritt:** per Raumcode (6 Zeichen), QR-Code oder Link; optional mit PIN. Ein gesperrter oder voller Raum nimmt
  niemanden auf. Mit `allowLateJoin` (Standard an) ist der Beitritt auch nach Spielstart möglich. Spielerzahl:
  `minPlayers` (Standard 2) bis `maxPlayers` (Standard 12; höchstens `MAX_PLAYERS_PER_ROOM` der Instanz).
- **Verbindungsabbruch:** Neuladen oder erneutes Öffnen im selben Browser stellt die Identität wieder her (Cookie);
  die private Liste bleibt erhalten. Ein zweiter Tab übernimmt die Verbindung, der ältere wird getrennt. Ist der Spieler am Zug offline, wartet das Spiel (`disconnectBehavior: wait`,
  Standard) oder überspringt ihn nach 15 Sekunden (`skip`).
- **Pause:** Die Regie kann jederzeit pausieren; Timer frieren mit ihrer Restzeit ein. Startet der Server neu, werden
  laufende Spiele automatisch pausiert und können fortgesetzt werden.
- **Rückgängig:** Die Regie kann Wertungen und andere Schritte rückgängig machen (bis zu 50). Rundenwechsel,
  Spielstart, Spielende und Abbruch lassen sich nicht zurücknehmen. Details: [game-state-machine.md](game-state-machine.md#undo).

## Alle Spieleinstellungen

| Einstellung                | Standard   | Bereich / Werte                               |
| -------------------------- | ---------- | --------------------------------------------- |
| `mode`                     | `classic`  | `classic`, `round_robin`, `ranking`           |
| `rounds`                   | 5          | 1–50                                          |
| `thinkingSeconds`          | 60         | 10–600 oder unbegrenzt (`null`)               |
| `answerSeconds`            | 30         | 5–300 oder unbegrenzt (`null`)                |
| `pointsPerAnswer`          | 1          | 1–100                                         |
| `wrongPenalty`             | 0          | 0–100                                         |
| `maxWrongPerTurn`          | 1          | 1–5                                           |
| `duplicateBehavior`        | `next`     | `next`, `retry`                               |
| `timeoutBehavior`          | `auto`     | `auto`, `manual`                              |
| `turnOrder`                | `rotate`   | `manual`, `random`, `join`, `rotate`, `score` |
| `autoEndThinking`          | aus        | an/aus                                        |
| `lockNotesAfterThinking`   | an         | an/aus                                        |
| `showAnswerCount`          | an         | an/aus                                        |
| `maxAttemptsPerRound`      | kein Limit | 1–500 oder kein Limit                         |
| `rankScoring`              | `flat`     | `flat`, `ascending`, `descending`             |
| `tieBreak`                 | `shared`   | `shared`, `tiebreak_round`                    |
| `minPlayers`               | 2          | 1–64                                          |
| `maxPlayers`               | 12         | 1–64                                          |
| `allowLateJoin`            | an         | an/aus                                        |
| `disconnectBehavior`       | `wait`     | `wait`, `skip`                                |
| `showWrongAnswersPublicly` | an         | an/aus                                        |
| `fuzzyThreshold`           | 0,8        | 0,5–1                                         |
| `questionIds`              | alle       | 1–500 Fragen-IDs des Sets, ≥ `rounds`         |
| `shuffleQuestions`         | aus        | an/aus                                        |

Fragen können eigene Überlegungs- und Antwortzeiten mitbringen (`thinkingSeconds`, `answerSeconds` im
[Fragenset-Format](question-set-format.md)); sie haben Vorrang vor den Raumeinstellungen.
