# Game State Machine

Die Spiellogik liegt vollständig in `@bidrix/game-engine` und ist eine reine Funktion:

```ts
apply(state, command, { now, actor, random, newId }) → { ok, state, events, scoreDeltas, timer } | { ok: false, error }
```

Der Server ist die einzige Instanz, die `apply` aufruft. Clients senden Kommandos und erhalten ausschließlich die
Projektion ihrer Rolle (`projectHost`, `projectPlayer`, `projectPublic`).

## Phasen

| Phase              | Bedeutung                                                                         |
| ------------------ | --------------------------------------------------------------------------------- |
| `lobby`            | Raum offen, Spieler treten bei und melden Bereitschaft                            |
| `round_prep`       | Rundenvorbereitung: Moderator sieht die nächste Frage, Spieler noch nicht         |
| `round_intro`      | Rundeneinführung: Frage, Kategorie, Hinweise sichtbar; Listen bereits bearbeitbar |
| `thinking`         | Überlegungsphase mit (optional unbegrenztem) Timer, private Listen bearbeitbar    |
| `thinking_done`    | Überlegungsphase beendet, Listen standardmäßig gesperrt                           |
| `player_select`    | Spielerreihenfolge steht, Moderator bestätigt den Startspieler                    |
| `answering`        | Ein Spieler ist am Zug, Antwort-Timer läuft                                       |
| `answer_submitted` | Antwort eingereicht, wartet auf Bewertung                                         |
| `answer_review`    | Moderator hat eine Antwort erfasst oder einer Lösung zugeordnet und bewertet      |
| `round_resolution` | Rundenauflösung: Restantworten aufdecken (0 Punkte)                               |
| `standings`        | Zwischenstand                                                                     |
| `finished`         | Spielende mit Ergebnis                                                            |
| `paused`           | Pausiert; `resumePhase` und Timer-Restzeit bleiben erhalten                       |
| `aborted`          | Abgebrochen                                                                       |

```mermaid
stateDiagram-v2
  [*] --> lobby
  lobby --> round_prep: game.start
  round_prep --> round_intro: round.intro
  round_prep --> round_prep: round.skip
  round_intro --> thinking: thinking.start
  thinking --> thinking_done: thinking.end / Timer / alle fertig
  thinking_done --> player_select: turns.open
  player_select --> answering: turn.start
  answering --> answer_submitted: answer.submit (Spieler)
  answering --> answer_review: answer.record (Moderator)
  answer_submitted --> answer_review: answer.assign
  answer_submitted --> answering: answer.judge
  answer_review --> answering: answer.judge
  answering --> answering: answer.pass / Zeit / turn.switch / turn.skip
  answering --> round_resolution: Rundenende
  answer_submitted --> round_resolution: Rundenende
  answer_review --> round_resolution: Rundenende
  round_resolution --> standings: standings.show
  standings --> round_prep: round.next
  standings --> finished: round.next (letzte Runde)
  round_resolution --> round_prep: round.repeat
  standings --> round_prep: round.repeat
  round_prep --> finished: round.skip (keine Frage mehr)
  finished --> [*]
```

Von jeder laufenden Phase führt `game.pause` nach `paused` und `game.resume` zurück; `game.end` führt nach
`finished`, `game.abort` nach `aborted`. Ein per `standings.show` gewerteter, noch nicht per `round.next` gezählter Rundenstand wird bei `game.end` mitgezählt (`roundsPlayed`); eine offene Runde nicht.

## Kommandos

Jedes Kommando kann `expectedVersion` tragen. Die Prüfreihenfolge ist: Rolle → Version → Phase → fachliche Regeln.
Erfolgreiche Kommandos erhöhen `version` um genau 1. Fehlgeschlagene Kommandos verändern nichts.

| Kommando         | Erlaubte Phasen                                                                                                                                                                    | Rolle        | Undo |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ | ---- |
| `player.add`     | `lobby`, `round_prep`, `round_intro`, `thinking`, `thinking_done`, `player_select`, `answering`, `answer_submitted`, `answer_review`, `round_resolution`, `standings`, `paused`    | system       | nein |
| `player.remove`  | `lobby`, `round_prep`, `round_intro`, `thinking`, `thinking_done`, `player_select`, `answering`, `answer_submitted`, `answer_review`, `round_resolution`, `standings`, `paused`    | host, system | nein |
| `player.rename`  | `lobby`, `round_prep`, `round_intro`, `thinking`, `thinking_done`, `player_select`, `answering`, `answer_submitted`, `answer_review`, `round_resolution`, `standings`, `paused`    | host         | nein |
| `player.reorder` | `lobby`, `round_prep`, `round_intro`, `thinking`, `thinking_done`, `player_select`, `answering`, `answer_submitted`, `answer_review`, `round_resolution`, `standings`, `paused`    | host         | nein |
| `player.sitOut`  | `lobby`, `round_prep`, `round_intro`, `thinking`, `thinking_done`, `player_select`, `answering`, `answer_submitted`, `answer_review`, `round_resolution`, `standings`, `paused`    | host         | ja   |
| `player.ready`   | `lobby`                                                                                                                                                                            | player       | nein |
| `game.start`     | `lobby`                                                                                                                                                                            | host         | nein |
| `round.intro`    | `round_prep`                                                                                                                                                                       | host         | nein |
| `round.skip`     | `round_prep`, `round_intro`                                                                                                                                                        | host         | nein |
| `thinking.start` | `round_intro`                                                                                                                                                                      | host         | nein |
| `thinking.done`  | `thinking`                                                                                                                                                                         | player       | nein |
| `thinking.end`   | `thinking`                                                                                                                                                                         | host         | ja   |
| `timer.pause`    | `thinking`, `answering`                                                                                                                                                            | host         | nein |
| `timer.resume`   | `thinking`, `answering`                                                                                                                                                            | host         | nein |
| `timer.adjust`   | `thinking`, `answering`, `paused`                                                                                                                                                  | host         | nein |
| `timer.reset`    | `thinking`, `answering`                                                                                                                                                            | host         | nein |
| `timer.expire`   | `thinking`, `answering`                                                                                                                                                            | system       | nein |
| `turns.open`     | `thinking_done`                                                                                                                                                                    | host         | ja   |
| `turn.start`     | `player_select`                                                                                                                                                                    | host         | ja   |
| `turn.switch`    | `answering`, `answer_submitted`, `answer_review`                                                                                                                                   | host         | ja   |
| `turn.skip`      | `answering`, `answer_submitted`, `answer_review`                                                                                                                                   | host, system | ja   |
| `answer.submit`  | `answering`                                                                                                                                                                        | player       | nein |
| `answer.record`  | `answering`                                                                                                                                                                        | host         | ja   |
| `answer.assign`  | `answer_submitted`, `answer_review`                                                                                                                                                | host         | ja   |
| `answer.judge`   | `answer_submitted`, `answer_review`                                                                                                                                                | host         | ja   |
| `answer.pass`    | `answering`                                                                                                                                                                        | player, host | ja   |
| `round.end`      | `round_intro`, `thinking`, `thinking_done`, `player_select`, `answering`, `answer_submitted`, `answer_review`                                                                      | host         | ja   |
| `reveal.one`     | `round_resolution`                                                                                                                                                                 | host         | ja   |
| `reveal.all`     | `round_resolution`                                                                                                                                                                 | host         | ja   |
| `standings.show` | `round_resolution`                                                                                                                                                                 | host         | ja   |
| `round.next`     | `standings`                                                                                                                                                                        | host         | nein |
| `round.repeat`   | `round_resolution`, `standings`                                                                                                                                                    | host         | nein |
| `score.adjust`   | `round_prep`, `round_intro`, `thinking`, `thinking_done`, `player_select`, `answering`, `answer_submitted`, `answer_review`, `round_resolution`, `standings`, `paused`, `finished` | host         | ja   |
| `game.pause`     | `round_prep`, `round_intro`, `thinking`, `thinking_done`, `player_select`, `answering`, `answer_submitted`, `answer_review`, `round_resolution`, `standings`                       | host, system | nein |
| `game.resume`    | `paused`                                                                                                                                                                           | host         | nein |
| `game.end`       | `round_prep`, `round_intro`, `thinking`, `thinking_done`, `player_select`, `answering`, `answer_submitted`, `answer_review`, `round_resolution`, `standings`, `paused`             | host         | nein |
| `game.abort`     | `lobby`, `round_prep`, `round_intro`, `thinking`, `thinking_done`, `player_select`, `answering`, `answer_submitted`, `answer_review`, `round_resolution`, `standings`, `paused`    | host         | nein |
| `undo`           | `round_prep`, `round_intro`, `thinking`, `thinking_done`, `player_select`, `answering`, `answer_submitted`, `answer_review`, `round_resolution`, `standings`, `finished`           | host         | nein |

`system` sind serverinterne Auslöser (Beitritt nach geprüfter Einladung, Timer-Ablauf). Spieler können keine
Moderator- oder Systemkommandos auslösen.

## Fehlercodes

| Code                 | Bedeutung                                                                            |
| -------------------- | ------------------------------------------------------------------------------------ |
| `FORBIDDEN`          | Rolle darf das Kommando nicht auslösen                                               |
| `STALE_VERSION`      | `expectedVersion` passt nicht zur aktuellen Version (veralteter Client, Doppelklick) |
| `INVALID_TRANSITION` | Kommando in dieser Phase nicht erlaubt oder fachlich nicht möglich                   |
| `NOT_YOUR_TURN`      | Spieler ist nicht am Zug                                                             |
| `INVALID_PAYLOAD`    | Ungültige Daten (Längen, Zahlenbereiche, Reihenfolgen)                               |
| `NOT_FOUND`          | Spieler oder Lösung existiert nicht                                                  |
| `ALREADY_REVEALED`   | Lösung ist bereits aufgedeckt                                                        |
| `NOT_REVEALED`       | Urteil „Duplikat“ auf eine noch nicht aufgedeckte Lösung                             |
| `NOTHING_TO_UNDO`    | Kein rückgängig machbarer Schritt                                                    |
| `NOT_ENOUGH_PLAYERS` | Weniger als `minPlayers`                                                             |
| `ROOM_FULL`          | `maxPlayers` erreicht                                                                |
| `LATE_JOIN_DISABLED` | Beitritt nach Spielstart nicht erlaubt                                               |

## Regeln der Antwortphase

- **Richtig:** Lösung wird aufgedeckt, Punkte laut Modus, Fehlversuchsserie wird zurückgesetzt. Klassisch bleibt der
  Spieler mit frischem Timer am Zug; Reihum und Ranking wechseln.
- **Falsch:** optionale Strafpunkte; nach `maxWrongPerTurn` Fehlern wechselt der Zug, der Spieler zählt als erfolglos.
- **Spielstart:** mit `shuffleQuestions` mischt `game.start` die Fragen mit einem Seed aus `ctx.random` und speichert
  ihn als `questionSeed` (Ereignis `questions.shuffled`, nur Regie).
- **Duplikat:** keine Punkte; `duplicateBehavior` `next` (Wechsel) oder `retry` (erneuter Versuch). Verlangt eine
  Lösung (`answerId` oder zugeordnet), die bereits aufgedeckt ist – sonst `INVALID_PAYLOAD` bzw. `NOT_REVEALED`.
- **Passen / Zeitablauf:** Wechsel, Spieler zählt als erfolglos. Bei `timeoutBehavior: manual` wird der Timer nur als
  abgelaufen markiert und der Moderator entscheidet.
- **Rundenende** automatisch, wenn alle Lösungen gefunden sind (`all_found`), alle berechtigten Spieler seit der
  letzten richtigen Antwort erfolglos waren oder niemand mehr antworten kann (`all_failed`) oder
  `maxAttemptsPerRound` erreicht ist (`attempt_limit`); manuell über `round.end` (`host`).
- **Punkte im Ranking-Modus:** bei geordneten Fragen und `rankScoring` `ascending` = Rang, `descending` =
  Anzahl − Rang + 1; sonst individueller Punktwert oder `pointsPerAnswer`.
- **Stechen:** bei `tieBreak: tiebreak_round`, Gleichstand auf Platz 1 und einer unbenutzten Reservefrage folgt eine
  Stechrunde nur für die Führenden; ohne Reservefrage wird der Sieg geteilt.

## Timer

Timer speichern absolute Serverzeit (`deadlineAt`) oder bei Pause die Restzeit (`remainingMs`). Nach jedem
erfolgreichen Kommando liefert die Engine einen `TimerIntent`: `set` mit Deadline und neuer Version, solange ein
Timer läuft, sonst `clear` oder `none`. Der Server plant genau einen Callback pro Raum und sendet bei Ablauf
`timer.expire` mit der Version, für die er geplant wurde. Veraltete Abläufe scheitern mit `STALE_VERSION` und werden
verworfen; verfrühte (mehr als 50 ms vor der Deadline) mit `INVALID_TRANSITION`. Clients zeigen den Countdown aus
`deadlineAt` und ihrem gemessenen Offset zur Serverzeit – es gibt keine Nachricht pro Sekunde.

## Pause und Serverneustart

`game.pause` speichert `resumePhase` und ob der Timer lief; die Restzeit wird eingefroren. Während der Pause sind nur
`game.resume`, `game.end`, `game.abort`, `score.adjust`, `timer.adjust` und Teilnehmerverwaltung erlaubt.

Beim Serverstart werden Spiele in laufenden Phasen mit Timer automatisch pausiert; die Restzeit wird aus der letzten
Heartbeat-Zeit berechnet (siehe Server-Dokumentation). Punkte, Aufdeckungen und private Listen bleiben erhalten.

## Undo

Reversible Kommandos (Spalte „Undo“) legen vor ihrer Ausführung einen Snapshot des Spielzustands an (höchstens 50;
ohne die unveränderlichen Felder `questions` und `config`). `undo` stellt den letzten Snapshot wieder her, bucht
die Punktedifferenz je Spieler als kompensierende `undo`-Buchungen und plant laufende Timer mit der Restzeit vom
Zeitpunkt des Snapshots neu.

Was ein Undo zurücknimmt: alles, was seit dem Snapshot im Spielzustand passiert ist – also die reversible Aktion
selbst und alle späteren nicht reversiblen Aktionen derselben Phase (z. B. eine danach eingereichte Antwort).

Undo-Grenzen – sie leeren den Stapel, davor liegende Aktionen sind nicht mehr rückgängig zu machen:
`game.start`, `round.intro`, `round.skip`, `thinking.start`, `round.next`, `round.repeat`, `game.end`,
`game.abort`. Phasenfortschritt bis zur Überlegungsphase und Rundenwechsel sind damit nie Gegenstand eines Undo.

Was ein Undo immer beibehält:

- die Teilnehmerschaft: später beigetretene Spieler bleiben, entfernte Spieler bleiben entfernt, Umbenennungen
  bleiben. War ein inzwischen entfernter Spieler im Snapshot am Zug, geht der Zug wie beim Entfernen weiter;
- eine inzwischen beendete Pause: ein während der Pause angelegter Snapshot wird ohne Pause wiederhergestellt.

Weitere Regeln: Während einer Pause ist kein Undo möglich. Nach dem Rückgängigmachen einer Bewertung ist die Antwort
wieder offen und kann neu bewertet werden. Es gibt kein Redo.

## Ereignisse

Jedes Kommando liefert Domänenereignisse mit `audience`: `public` darf an alle Rollen gehen, `host` nur an die
Regie (z. B. `answer.assigned` und `answer.duplicate`, die auf noch verdeckte Lösungen verweisen können, sowie
`score.adjusted` mit dem Freitext-Grund). Antwort-IDs in Spiel-Snapshots sind opake UUIDs, die der Server beim
Erzeugen des Snapshots vergibt; IDs aus Importdateien erreichen nie einen Client.

## Eingaben

`apply` validiert jedes Kommando zuerst gegen `CommandSchema` (strikte Zod-Objekte, Längenlimits). Unbekannte
Kommandos, fehlende oder zusätzliche Felder und falsche Typen ergeben `INVALID_PAYLOAD`.

## Hinweise zu Zeitüberschreitungen

Mit `timeoutBehavior: manual` wird bei Ablauf nur `timer.expired` gesetzt. Der Spieler kann weiterhin eine Antwort
einreichen; der Moderator entscheidet, ob er sie wertet, oder beendet den Zug mit `answer.pass`/`turn.skip`.
