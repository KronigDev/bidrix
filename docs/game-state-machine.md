# Game State Machine

Die Spiellogik liegt vollständig in `@bidrix/game-engine` und ist eine reine Funktion:

```ts
apply(state, command, { now, actor, random, newId }) → { ok, state, events, scoreDeltas, timer } | { ok: false, error }
```

Der Server ist die einzige Instanz, die `apply` aufruft. Clients senden Kommandos und erhalten ausschließlich die
Projektion ihrer Rolle (`projectHost`, `projectPlayer`, `projectPublic`, siehe [roles.md](roles.md)). Die Regeln aus
Spielersicht stehen in [rules.md](rules.md).

Quelle der Wahrheit für die Tabelle unten ist `TRANSITIONS` in `packages/shared/src/transitions.ts` (reine Daten, damit
auch das Web erlaubte Regie-Aktionen ableiten kann); `node scripts/print-transitions.ts` gibt sie als Markdown aus. Der
Test `packages/game-engine/test/docs-sync.test.ts` prüft, dass diese Seite jedes Kommando und jede Phase nennt.

## Seiten

Die Engine kennt **Seiten** (`sides`). Im Teammodus (`teamMode: 'teams'`) ist eine Seite ein Team (bis zu 8 Teams mit
je bis zu 8 Mitgliedern; leere Teams sind erlaubt), im Einzelmodus (`'solo'`) ist jeder Spieler eine eigene Seite (die
Seiten-ID ist die Spieler-ID). Punkte gehören der Seite. Ein Spiel braucht mindestens zwei Seiten.

Mit `game.start` werden die Seiten **eingefroren** (`sidesFrozen`): Teams lassen sich danach nicht mehr anlegen oder
entfernen (`SIDES_FROZEN`), wohl aber umbenennen und umfärben. Spieler können weiterhin zwischen Teams verschoben werden
oder später beitreten (Teammodus, wenn `allowLateJoin`); im Einzelmodus ist ein Beitritt nach dem Start nicht möglich
(`LATE_JOIN_DISABLED`). Entfernte Spieler bleiben mit `removed: true` im Zustand, ihre Seite bleibt bestehen.

## Phasen

| Phase              | Bedeutung                                                                                       |
| ------------------ | ----------------------------------------------------------------------------------------------- |
| `lobby`            | Raum offen: Spieler treten bei, Teams werden angelegt und zugeordnet                            |
| `round_prep`       | Rundenvorbereitung: Regie sieht die nächste Frage samt Lösungen, Spieler noch nicht             |
| `round_intro`      | Frage, Kategorie, Hinweise und (mit `showAnswerCount`) die Länge der Lösungsliste sind sichtbar |
| `thinking`         | Überlegungszeit (Timer oder unbegrenzt); private Listen und Teamlisten bearbeitbar              |
| `bidding`          | Bietphase: die Seite am Zug erhöht oder passt                                                   |
| `proving`          | Beweisphase der höchstbietenden Seite: Begriffe werden eingereicht und von der Regie gewertet   |
| `round_resolution` | Ergebnis der Runde steht fest; die Regie deckt übrige Lösungen auf                              |
| `standings`        | Zwischenstand                                                                                   |
| `finished`         | Spielende mit Rangliste                                                                         |
| `paused`           | Pausiert; `paused.resumePhase` und die Timer-Restzeit bleiben erhalten                          |
| `aborted`          | Abgebrochen                                                                                     |

`finished` und `aborted` sind Endzustände: dort liefert jedes Kommando `INVALID_TRANSITION`.

Typischer Ablauf einer Runde:

```
lobby ─game.start─▶ round_prep ─round.intro─▶ round_intro ─thinking.start─▶ thinking
thinking ─thinking.end / Timer / alle fertig─▶ bidding ─(nur Höchstbietende übrig | Obergrenze | bidding.close | bid.award)─▶ proving
proving ─(Gebot erreicht | maxStrikes Kreuze | Timer | proof.end)─▶ round_resolution ─standings.show─▶ standings
standings ─round.next─▶ round_prep  (oder finished; bei Gleichstand und tieBreak 'tiebreak_round' eine Stechrunde)
```

## Kommandos

| Kommando            | Erlaubte Phasen                                                                                                   | Rolle        | Undo |
| ------------------- | ----------------------------------------------------------------------------------------------------------------- | ------------ | ---- |
| `player.add`        | `lobby`, `round_prep`, `round_intro`, `thinking`, `bidding`, `proving`, `round_resolution`, `standings`, `paused` | system, host | nein |
| `player.remove`     | wie `player.add`                                                                                                  | host, system | nein |
| `player.rename`     | wie `player.add`                                                                                                  | host         | nein |
| `player.ready`      | `lobby`                                                                                                           | player       | nein |
| `player.chooseTeam` | wie `player.add`                                                                                                  | player       | nein |
| `team.create`       | `lobby`                                                                                                           | host         | nein |
| `team.update`       | wie `player.add`                                                                                                  | host         | nein |
| `team.remove`       | `lobby`                                                                                                           | host         | nein |
| `team.assign`       | wie `player.add`                                                                                                  | host         | nein |
| `game.start`        | `lobby`                                                                                                           | host         | nein |
| `round.intro`       | `round_prep`                                                                                                      | host         | nein |
| `round.skip`        | `round_prep`, `round_intro`                                                                                       | host         | nein |
| `thinking.start`    | `round_intro`                                                                                                     | host         | nein |
| `thinking.done`     | `thinking`                                                                                                        | player       | nein |
| `thinking.end`      | `thinking`                                                                                                        | host         | ja   |
| `timer.pause`       | `thinking`, `bidding`, `proving`                                                                                  | host         | nein |
| `timer.resume`      | `thinking`, `bidding`, `proving`                                                                                  | host         | nein |
| `timer.adjust`      | `thinking`, `bidding`, `proving`, `paused`                                                                        | host         | nein |
| `timer.reset`       | `thinking`, `bidding`, `proving`                                                                                  | host         | nein |
| `timer.expire`      | `thinking`, `bidding`, `proving`                                                                                  | system       | nein |
| `bidding.setOpener` | `bidding`                                                                                                         | host         | ja   |
| `bid.place`         | `bidding`                                                                                                         | player, host | ja   |
| `bid.pass`          | `bidding`                                                                                                         | player, host | ja   |
| `bid.award`         | `bidding`                                                                                                         | host         | ja   |
| `bidding.close`     | `bidding`                                                                                                         | host         | ja   |
| `proof.submit`      | `proving`                                                                                                         | player       | nein |
| `proof.record`      | `proving`                                                                                                         | host         | ja   |
| `proof.judge`       | `proving`                                                                                                         | host         | ja   |
| `proof.strike`      | `proving`                                                                                                         | host         | ja   |
| `proof.end`         | `proving`                                                                                                         | host         | ja   |
| `round.end`         | `round_intro`, `thinking`, `bidding`                                                                              | host         | ja   |
| `reveal.one`        | `round_resolution`                                                                                                | host         | ja   |
| `reveal.all`        | `round_resolution`                                                                                                | host         | ja   |
| `standings.show`    | `round_resolution`                                                                                                | host         | ja   |
| `round.next`        | `standings`                                                                                                       | host         | nein |
| `round.repeat`      | `round_resolution`, `standings`                                                                                   | host         | nein |
| `score.adjust`      | alle außer `lobby`, `finished` und `aborted`                                                                      | host         | ja   |
| `game.pause`        | `round_prep`, `round_intro`, `thinking`, `bidding`, `proving`, `round_resolution`, `standings`                    | host, system | nein |
| `game.resume`       | `paused`                                                                                                          | host         | nein |
| `game.end`          | `round_prep`, `round_intro`, `thinking`, `bidding`, `proving`, `round_resolution`, `standings`, `paused`          | host         | nein |
| `game.abort`        | alle außer `finished` und `aborted`                                                                               | host         | nein |
| `undo`              | `round_prep`, `round_intro`, `thinking`, `bidding`, `proving`, `round_resolution`, `standings`                    | host         | nein |

„Undo: ja“ heißt: Das Kommando legt einen Undo-Snapshot an. Jedes Kommando kann `expectedVersion` tragen; passt sie
nicht zur aktuellen Version, scheitert es mit `STALE_VERSION`. Der Server verlangt `expectedVersion` bei jedem
Regie-Kommando.

### Lobby, Spieler und Teams

| Kommando            | Felder                                         | Wirkung                                                                                                                                                                                  |
| ------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `player.add`        | `player { id, name, avatarSeed, hostManaged }` | `system` fügt beigetretene Spieler mit Gerät hinzu, `host` nur Gastspieler (`hostManaged: true`). Nach dem Start nur im Teammodus mit `allowLateJoin`; `maxPlayers` begrenzt.            |
| `player.remove`     | `playerId`                                     | In der Lobby wird der Spieler gelöscht, danach als `removed` markiert (seine Seite bleibt).                                                                                              |
| `player.rename`     | `playerId`, `name`                             | Name 1–32 Zeichen (NFKC, Leerraum zusammengefasst). Im Einzelmodus trägt die Seite den Spielernamen.                                                                                     |
| `player.ready`      | `ready`                                        | Bereitschaft in der Lobby (nur Anzeige).                                                                                                                                                 |
| `player.chooseTeam` | `teamId`                                       | Teamwahl durch den Spieler; nur im Teammodus und mit `teamSelection: 'players'`. Nach Spielstart nur, solange der Spieler noch kein Team hat (Spätbeitritt); Wechsel macht die Regie.    |
| `team.create`       | `team { id, name, color }`                     | Höchstens 8 Teams, Namen eindeutig (ohne Groß-/Kleinschreibung), 1–40 Zeichen.                                                                                                           |
| `team.update`       | `teamId`, `name?`, `color?`                    | Umbenennen oder Farbe ändern, auch im laufenden Spiel.                                                                                                                                   |
| `team.remove`       | `teamId`                                       | Nur in der Lobby; Mitglieder verlieren ihre Zuordnung.                                                                                                                                   |
| `team.assign`       | `playerId`, `teamId` (oder `null`)             | Regie ordnet zu oder verschiebt; höchstens 8 Mitglieder je Team (`TEAM_LIMIT`). Punkte wandern nicht mit.                                                                                |
| `game.start`        | –                                              | Einzelmodus: legt je aktivem Spieler eine Seite an (Beitrittsreihenfolge, Farben reihum). Braucht ≥ 2 Seiten (`NOT_ENOUGH_SIDES`). Mischt bei `shuffleQuestions` mit gespeichertem Seed. |

`team.create`, `team.update`, `team.remove` und `player.add` (Gastspieler) sendet die Regie nicht über den Socket,
sondern über HTTP (`/api/rooms/{id}/teams`, `/api/rooms/{id}/participants`), weil dabei auch Datenbankzeilen entstehen;
der Server führt Engine-Kommando und Datenbankänderung in einer Transaktion aus.

### Rundenablauf und Timer

| Kommando         | Felder    | Wirkung                                                                                                                                                      |
| ---------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `round.intro`    | –         | Macht die vorbereitete Frage öffentlich.                                                                                                                     |
| `round.skip`     | –         | Frage gilt als verbraucht; nächste Frage wird vorbereitet, ohne Frage endet das Spiel.                                                                       |
| `thinking.start` | –         | Startet die Überlegungszeit (Fragenwert `thinkingSeconds` vor Spielkonfiguration; `null` = unbegrenzt, dann kein Timer).                                     |
| `thinking.done`  | `done`    | Spieler meldet für seine Seite „fertig“ (Seitenflag). Mit `autoEndThinking` endet die Phase, wenn alle Seiten fertig sind, die ein Mitglied mit Gerät haben. |
| `thinking.end`   | –         | Beendet die Überlegungszeit und eröffnet die Bietphase.                                                                                                      |
| `timer.pause`    | –         | Hält den Phasen-Timer an (Restzeit eingefroren), nicht das Spiel.                                                                                            |
| `timer.resume`   | –         | Setzt ihn fort.                                                                                                                                              |
| `timer.adjust`   | `deltaMs` | ± bis zu 1 h; erreicht die Restzeit 0, läuft der Timer sofort ab (in `paused` erst nach `game.resume`).                                                      |
| `timer.reset`    | –         | Startet den Timer mit voller Dauer neu.                                                                                                                      |
| `timer.expire`   | –         | Nur `system` (Timer-Callback des Servers), braucht `expectedVersion`; wirkt erst ab 50 ms vor der Deadline.                                                  |

Timer sind absolute Serverzeitpunkte (`deadlineAt`) bzw. eingefrorene Restzeiten (`remainingMs`); es gibt höchstens
einen Timer (`kind`: `thinking`, `bid` oder `proof`). Die Engine liefert je Kommando eine `TimerIntent`; der Server plant
daraus genau einen Callback pro Raum, der `timer.expire` mit der erwarteten Version sendet. Ablauf je Phase:

- `thinking` → Bietphase beginnt.
- `bidding` → bei `bidTimeoutBehavior: 'pass'` passt die Seite am Zug (Eintrag mit `timeout: true`); beim
  Eröffnungsgebot und bei `'manual'` entscheidet die Regie.
- `proving` → bei `proofTimeoutBehavior: 'fail'` ist der Beweis gescheitert (`reason: 'timeout'`); bei `'manual'`
  entscheidet die Regie.

### Bieten

| Kommando            | Felder              | Wirkung                                                                                                                                     |
| ------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `bidding.setOpener` | `sideId`            | Nur solange noch kein Gebot vorliegt; nötig bei `openerRule: 'host'`. Startet die Bietzeit der Eröffnung.                                   |
| `bid.place`         | `amount`, `sideId?` | Gebot der Seite am Zug. Spieler senden nie `sideId` (sonst `INVALID_PAYLOAD`), die Regie muss sie angeben.                                  |
| `bid.pass`          | `sideId?`           | Pass der Seite am Zug; die Eröffnung kann nicht gepasst werden (`MUST_OPEN`).                                                               |
| `bid.award`         | `sideId`, `amount`  | Zuschlag durch die Regie: jede Seite der Runde, jedes Gebot von 1 bis zur Obergrenze (ohne `minBid`/`bidIncrement`), beendet die Bietphase. |
| `bidding.close`     | –                   | Beendet die Bietphase mit dem aktuellen Höchstgebot.                                                                                        |

Prüfungen bei `bid.place`: Phase, Seite am Zug (`NOT_YOUR_TURN`), Mitgliedschaft (`NOT_ON_SIDE`), Gebot ≥ `minBid` und
\> Höchstgebot (`BID_TOO_LOW`), Mindestschritt `bidIncrement` (`BID_STEP`), Obergrenze (`BID_TOO_HIGH`). Die
Obergrenze ist bei `maxBid: 'answer_count'` die Länge der Lösungsliste; bei `'unlimited'` gilt nur die harte Grenze
`MAX_BID = 1000` des Schemas.

Die eröffnende Seite bestimmt `openerRule`: `rotate` (Rundenindex modulo Anzahl Seiten), `lowest_score` (niedrigster
Stand, bei Gleichstand die vordere Position), `random` (über `ctx.random`) oder `host` (die Regie wählt per
`bidding.setOpener`; bis dahin läuft keine Bietzeit). Nach jedem Gebot oder Pass ist die nächste Seite in
Positionsreihenfolge am Zug, die nicht gepasst hat und nicht das Höchstgebot hält. Die Bietphase endet, wenn keine
solche Seite mehr übrig ist, wenn ein Gebot die Obergrenze erreicht, mit `bidding.close` oder `bid.award`.

### Beweisen

| Kommando       | Felder                              | Wirkung                                                                                                                                                                                                                           |
| -------------- | ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `proof.submit` | `text`, `noteItemId?`               | Mitglied der Beweisseite reicht einen Begriff ein (1–200 Zeichen, höchstens 20 offene je Beweis; ein noch offener gleicher Begriff → `ALREADY_PENDING`). Wartet auf Wertung; der Server legt einen Abgleichshinweis (`match`) an. |
| `proof.record` | `text`, `answerId?`, `verdict?`     | Regie erfasst einen mündlich genannten Begriff, optional gleich gewertet – ein Kommando, ein Undo-Schritt. Ohne `verdict` mit `answerId` gilt „richtig“, ohne beides „offen“.                                                     |
| `proof.judge`  | `attemptId`, `verdict`, `answerId?` | Wertet einen offenen Versuch: `correct` und `duplicate` brauchen `answerId`, `wrong` darf keine tragen.                                                                                                                           |
| `proof.strike` | `delta` (`1` oder `-1`)             | Kreuz manuell setzen oder entfernen (nie unter 0).                                                                                                                                                                                |
| `proof.end`    | `result` (`success` / `failure`)    | Beendet den Beweis durch die Regie (`reason: 'host'`); ein Erfolg bucht das Gebot auch, wenn noch Begriffe fehlen.                                                                                                                |

Doppelt gesendete Begriffe: `proof.submit` vergleicht mit `normalize` (NFKC, Kleinschreibung, Satz- und Sonderzeichen
als Leerraum, Leerraum zusammengefasst) gegen die noch offenen Versuche der Beweisseite. Das ist strenger als der
Abgleich mit der Lösungsliste (`fold`): Texte, die sich nur in Umlautschreibweise („Württemberg“/„Wuerttemberg“) oder
Leerraum innerhalb eines Worts unterscheiden, gelten als verschieden und ergeben einen zweiten offenen Versuch. Texte
nur aus Satz- oder Sonderzeichen normalisieren zu „“ und gelten untereinander als gleich (der zweite →
`ALREADY_PENDING`). Gezielt abgefangen wird der unveränderte zweite Tipp.

Urteile:

- **richtig** (`correct`): Die Lösung wird aufgedeckt (`bySideId` = Beweisseite), Fortschritt +1. Ist die Lösung
  bereits aufgedeckt → `ALREADY_REVEALED`. Mit `endProofAtTarget` (Standard) endet der Beweis beim Erreichen des
  Gebots als Erfolg (`reason: 'target'`); ohne geht es weiter, bis die Regie beendet.
- **falsch** (`wrong`): ein Kreuz.
- **doppelt** (`duplicate`): Die Lösung muss bereits aufgedeckt sein (sonst `NOT_REVEALED`); ohne Wirkung, mit
  `duplicateIsStrike` ein Kreuz.

Bei `maxStrikes` Kreuzen ist der Beweis gescheitert (`reason: 'strikes'`). Der Server schlägt Treffer vor, wertet aber
nie automatisch. Offene Versuche bleiben nach Ende des Beweises mit `verdict: 'pending'` im Protokoll.

### Ergebnis, Auflösung und Stand

`endProof` hält `round.outcome = { result, sideId, bid, correct, strikes, reason, awards }` fest und bucht die Punkte
(`computeAwards`):

| Ergebnis   | Einstellung                       | Punkte                                                           |
| ---------- | --------------------------------- | ---------------------------------------------------------------- |
| Erfolg     | `successPoints: 'bid'`            | Bieterseite + Gebot                                              |
| Erfolg     | `successPoints: 'bid_plus_extra'` | Bieterseite + Gebot + richtige Begriffe über dem Gebot           |
| Misserfolg | `failurePoints: 'auto'`           | Teammodus wie `opponents_full`, Einzelmodus wie `opponents_half` |
| Misserfolg | `opponents_full`                  | jede andere Seite der Runde + Gebot                              |
| Misserfolg | `opponents_half`                  | jede andere Seite der Runde + ⌊Gebot / 2⌋                        |
| Misserfolg | `bidder_minus`                    | Bieterseite − Gebot                                              |
| Misserfolg | `none`                            | keine Punkte                                                     |

| Kommando         | Wirkung                                                                                                                                                                                                        |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `round.end`      | Regie beendet die Runde vor dem Beweis (aus `round_intro`, `thinking` oder `bidding`): keine Wertung, `outcome` bleibt `null`.                                                                                 |
| `reveal.one`     | `answerId`: eine Lösung aufdecken (`bySideId: null`).                                                                                                                                                          |
| `reveal.all`     | alle übrigen Lösungen aufdecken.                                                                                                                                                                               |
| `standings.show` | hält den Punktestand nach der Runde in `roundScores` fest und zeigt den Zwischenstand.                                                                                                                         |
| `round.next`     | Frage gilt als verbraucht, `roundsPlayed` +1. Sind die regulären Runden gespielt (`min(rounds, Fragen)`) oder keine Frage übrig: Stechrunde (siehe unten) oder Spielende; sonst nächste Runde in `round_prep`. |
| `round.repeat`   | Dieselbe Frage noch einmal: die Punkte der Runde werden als `round_repeat` zurückgebucht, `repeats` +1, zurück in `round_prep`.                                                                                |
| `score.adjust`   | `sideId`, `delta` (ganzzahlig, ≠ 0, höchstens ±1000), `reason` (1–200 Zeichen). Die Begründung erhält nur die Regie.                                                                                           |

**Gleichstand.** Mit `tieBreak: 'shared'` (Standard) teilen sich alle Seiten auf Platz 1 den Sieg. Mit
`'tiebreak_round'` und mehreren Seiten auf Platz 1 folgt – solange eine Frage übrig ist – eine Stechrunde nur für diese
Seiten (`tiebreakSideIds`). Besteht der Gleichstand danach weiter, folgt die nächste Stechrunde, solange Fragen übrig
sind; gehen sie aus, endet das Spiel mit geteiltem Sieg. Die Führenden werden nach jeder Runde neu aus
**allen** Seiten nach Punkten bestimmt, auch aus Seiten ohne (verbundene oder nicht entfernte) Mitglieder, denn Punkte
gehören der Seite: Ein leeres Team oder die Seite eines entfernten Einzelspielers kann also in die Stechrunde kommen;
die Regie bietet und beweist dann stellvertretend für sie oder legt den Ausgang per `bid.award`/`proof.end` fest.

### Steuerung

| Kommando      | Wirkung                                                                                                                                                                                                                                                                                                                |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `game.pause`  | Friert einen laufenden Timer ein, merkt `resumePhase`. `system` pausiert nach einem Serverneustart.                                                                                                                                                                                                                    |
| `game.resume` | Zurück in `resumePhase`; ein vorher laufender Timer läuft mit der Restzeit weiter.                                                                                                                                                                                                                                     |
| `game.end`    | Spielende. Eine Runde, deren Stand per `standings.show` festgehalten, aber noch nicht per `round.next` gezählt ist, zählt mit; ebenso eine Runde, die in `round_resolution` (auch pausiert) nach dem Beweis endet – ihr Stand wird dabei wie bei `standings.show` festgehalten. Eine offene Runde wird nicht gewertet. |
| `game.abort`  | Abbruch ohne Ergebnis.                                                                                                                                                                                                                                                                                                 |
| `undo`        | Stellt den letzten Snapshot wieder her (siehe unten).                                                                                                                                                                                                                                                                  |

## Undo

Reversible Kommandos (Spalte „Undo“) legen vor ihrer Wirkung einen Snapshot ab; höchstens **50** Snapshots
(`UNDO_LIMIT`). `undo` stellt den letzten wieder her und bucht die Punktedifferenz je Seite als `undo`-Buchung.

- **Undo-Grenzen:** `game.start`, `round.intro`, `round.skip`, `thinking.start`, `round.next`, `round.repeat`,
  `game.end` und `game.abort` leeren den Stapel. Phasenfortschritt über diese Grenzen und Rundenwechsel werden also
  nicht rückgängig gemacht; nach Spielende gibt es kein Undo mehr.
- **Nicht Teil von Undo:** Teilnehmerschaft (Seitenzuordnung, Entfernen, Namen, später Beigetretene), Teamnamen und
  -farben. Sie bleiben beim Undo so, wie sie aktuell sind.
- **Spielereinreichungen** (`proof.submit`) sind nicht reversibel und bleiben erhalten, wenn ein späteres Urteil
  zurückgenommen wird; von der Regie erfasste Begriffe (`proof.record`) entfallen mit ihrem Kommando.
- **Timer:** Ein laufender Timer behält die Restzeit vom Zeitpunkt des Snapshots. `timer.*`, `game.pause` und
  `game.resume` sind nicht reversibel; ein Snapshot aus einer inzwischen beendeten Pause wird ohne Pause
  wiederhergestellt.
- **Nach einem Timerablauf:** `timer.expire` legt keinen Snapshot an. Ein `undo` danach stellt den Stand vor dem
  letzten reversiblen Kommando wieder her – macht also den Ablauf **und** dieses Kommando (z. B. das letzte Urteil)
  rückgängig.

## Fehlercodes

| Code                 | Bedeutung                                                                        |
| -------------------- | -------------------------------------------------------------------------------- |
| `INVALID_TRANSITION` | Kommando in dieser Phase oder diesem Zustand nicht möglich                       |
| `FORBIDDEN`          | Rolle darf das Kommando nicht senden                                             |
| `STALE_VERSION`      | `expectedVersion` passt nicht zur aktuellen Version                              |
| `NOT_YOUR_TURN`      | Gebot oder Pass einer Seite, die nicht am Zug ist                                |
| `INVALID_PAYLOAD`    | Schema- oder Wertfehler (z. B. Name zu lang, Spieler sendet `sideId`)            |
| `NOT_FOUND`          | Spieler, Seite, Lösung oder Versuch unbekannt                                    |
| `ALREADY_REVEALED`   | Lösung ist schon aufgedeckt                                                      |
| `NOT_REVEALED`       | „doppelt“ für eine noch verdeckte Lösung                                         |
| `NOTHING_TO_UNDO`    | Undo-Stapel leer                                                                 |
| `NOT_ENOUGH_SIDES`   | Spielstart mit weniger als zwei Seiten                                           |
| `BID_TOO_LOW`        | Gebot unter `minBid` oder nicht über dem Höchstgebot                             |
| `BID_TOO_HIGH`       | Gebot über der Obergrenze (die Meldung des Servers nennt die Zahl nicht)         |
| `BID_STEP`           | Erhöhung kleiner als `bidIncrement`                                              |
| `MUST_OPEN`          | Die eröffnende Seite will passen                                                 |
| `NOT_ON_SIDE`        | Spieler gehört zu keiner (bzw. nicht zur berechtigten) Seite der Runde           |
| `TEAM_LIMIT`         | Mehr als 8 Teams oder mehr als 8 Mitglieder                                      |
| `SIDES_FROZEN`       | Team anlegen/entfernen nach Spielstart                                           |
| `LATE_JOIN_DISABLED` | Beitritt nach Spielstart nicht möglich (Einzelmodus oder `allowLateJoin: false`) |
| `ROOM_FULL`          | `maxPlayers` erreicht                                                            |
| `ALREADY_PENDING`    | Derselbe Begriff der Beweisseite wartet noch auf eine Wertung                    |

## Ereignisse

Jedes erfolgreiche Kommando liefert Domänenereignisse (`{ type, audience, at, data }`) für Animationen, Ansagen und das
Protokoll der Regie. `audience: 'host'` geht nur an die Regie; gibt es zu einem Typ eine Regie- und eine öffentliche
Variante, erhält die Regie nur ihre (`eventsFor`, siehe [ARCHITECTURE.md](../ARCHITECTURE.md#bekannte-grenzen)).

| Ereignis                                                                                                                | Zielgruppe                                                                                                |
| ----------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `player.added`, `player.removed`, `player.renamed`, `player.ready`, `player.teamChanged`                                | öffentlich                                                                                                |
| `team.created`, `team.updated`, `team.removed`                                                                          | öffentlich                                                                                                |
| `game.started`, `questions.shuffled`                                                                                    | öffentlich bzw. nur Regie (Seed)                                                                          |
| `round.intro`, `round.skipped`, `round.prepared`, `round.repeated`, `round.ended`, `tiebreak.started`                   | öffentlich                                                                                                |
| `thinking.started`, `thinking.done`, `thinking.ended`                                                                   | öffentlich                                                                                                |
| `timer.paused`, `timer.resumed`, `timer.adjusted`, `timer.reset`, `timer.expired`                                       | öffentlich                                                                                                |
| `bidding.started`, `bidding.opener`, `bid.placed`, `bid.passed` (ggf. `timeout: true`), `bid.awarded`, `bidding.closed` | öffentlich                                                                                                |
| `proving.started`, `proof.strike`, `round.outcome`                                                                      | öffentlich                                                                                                |
| `proof.submitted`                                                                                                       | nur Regie (enthält Abgleichshinweis)                                                                      |
| `proof.judged`                                                                                                          | Regie mit Text; öffentlich ohne Text bei „richtig“, bei falsch/doppelt nur mit `showWrongAnswersPublicly` |
| `answer.revealed`, `answers.revealedAll`, `standings.shown`                                                             | öffentlich                                                                                                |
| `score.adjusted`                                                                                                        | Regie mit Begründung, öffentlich ohne                                                                     |
| `game.paused`, `game.resumed`, `game.finished`, `game.aborted`, `action.undone`                                         | öffentlich                                                                                                |
