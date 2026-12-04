# WebSocket-Ereignisse

Der Spielablauf läuft über Socket.IO 4 unter dem Pfad `/socket.io`. Quelle der Wahrheit sind
`packages/shared/src/protocol.ts` (Namen, Schemas, Limits) und `apps/server/src/realtime/hub.ts` (Verhalten). Die
Ansichten (`view`) beschreibt `packages/game-engine/src/projection.ts`.

## Verbindung aufbauen

```ts
import { io } from 'socket.io-client';

const socket = io(PUBLIC_ORIGIN, {
  path: '/socket.io',
  withCredentials: true,
  auth: { kind: 'player', roomId: '<uuid>' }, // HandshakeAuthSchema
});
```

`auth` ist ein striktes Objekt:

| Feld     | Typ                                              | Pflicht für            |
| -------- | ------------------------------------------------ | ---------------------- |
| `kind`   | `"host"`, `"player"`, `"spectator"`, `"display"` | immer                  |
| `roomId` | UUID                                             | `host`, `player`       |
| `token`  | Link-Token (höchstens 100 Zeichen)               | `spectator`, `display` |

Prüfungen beim Handshake – schlägt eine fehl, wird die Verbindung abgelehnt (`UNAUTHORIZED`):

1. Der `Origin`-Header muss exakt `PUBLIC_ORIGIN` sein (Schutz vor Cross-Site-WebSocket-Hijacking).
2. `host`: gültige Sitzung im Cookie `bx_sid` ohne ausstehenden Passwortwechsel; das Konto hat den Raum angelegt oder
   ist Administrator; der Raum ist nicht geschlossen.
3. `player`: gültiges Teilnehmer-Token im Cookie `bx_p_<roomId>`.
4. `spectator`: gültiger Zuschauerlink eines offenen Raums mit zugelassenen Zuschauern. `display`: gültiger
   Präsentationslink eines offenen Raums.

Jede Verbindung gehört danach genau einem Raum und einer Rolle. Interne Socket.IO-Räume:

| Socket-Raum              | Mitglieder                                                                    |
| ------------------------ | ----------------------------------------------------------------------------- |
| `host:<roomId>`          | Regie-Verbindungen                                                            |
| `players:<roomId>`       | alle Spieler-Verbindungen des Raums                                           |
| `participant:<playerId>` | die Verbindung eines Spielers                                                 |
| `team:<teamId>`          | Spieler-Verbindungen eines Teams (nur Teammodus), laut aktuellem Spielzustand |
| `public:<roomId>`        | Zuschauer und Präsentation                                                    |

Den Akteur einer Aktion bestimmt immer die Verbindung, nie der Payload. Nach jedem Commit gleicht der Server die
Team-Räume mit dem Spielzustand ab: Wer das Team wechselt (Teamwahl, Zuordnung durch die Regie, Entfernen), verlässt den
alten Team-Raum, **bevor** der neue Zustand versendet wird, und erhält danach weder Zustände noch Liste des alten Teams.

Öffnet ein Spieler eine zweite Verbindung (z. B. einen zweiten Tab), erhält die ältere `session:replaced` und wird
getrennt.

## Server → Client

| Ereignis           | Payload                                                        | Empfänger                            | Bedeutung                                                                                                                                                                             |
| ------------------ | -------------------------------------------------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `game:state`       | `{ view, serverNow, events, playerId? }`                       | alle, je Rolle eigene `view`         | Projektion der Rolle plus die Domänenereignisse des Commits; nach dem Verbinden und nach jedem Commit                                                                                 |
| `game:catalog`     | `{ gameId, key, questions }`                                   | nur Regie                            | Fragenkatalog mit Lösungen und Aliassen; vor dem ersten Zustand und danach nur bei Änderung                                                                                           |
| `notes:state`      | `{ items: [{ id, text, used }] }`                              | nur der Spieler selbst               | Eigene private Liste: nach dem Verbinden, nach Änderungen aus einem anderen Tab und nach einer Wertung, die einen Eintrag abhakt                                                      |
| `team-notes:state` | `{ teamId, version, items: [{ id, text, used, byPlayerId }] }` | Mitglieder des Teams                 | Gesamtzustand der Teamliste: nach dem Verbinden, nach jeder Operation (auch an den Absender), nach dem Beitritt zu einem Team, nach Wertungen aus der Liste und zu Beginn einer Runde |
| `room:presence`    | `{ connected: string[], hostConnected }`                       | Regie, Spieler, Öffentlich           | IDs der verbundenen Spieler und ob die Regie verbunden ist                                                                                                                            |
| `room:closed`      | –                                                              | alle Verbindungen des Raums          | Raum wurde geschlossen; Verbindungen werden getrennt                                                                                                                                  |
| `room:kicked`      | –                                                              | der entfernte Spieler                | Spieler wurde in der Lobby aus dem Raum entfernt; Verbindung wird getrennt                                                                                                            |
| `session:replaced` | –                                                              | ältere Verbindung desselben Spielers | Eine neuere Verbindung hat übernommen                                                                                                                                                 |

Je Commit und Empfänger gibt es **eine** `game:state`-Nachricht. `events` enthält die Domänenereignisse dieses Commits
(für Animationen, Ansagen und das Protokoll): für die Regie alle (zu Ereignissen mit Regie- und öffentlicher Variante nur
die Regie-Variante), für Spieler, Zuschauer und Präsentation nur die mit `audience: "public"`; im ersten Zustand nach
dem Verbinden ist die Liste leer. Ereignistypen: [game-state-machine.md](game-state-machine.md#ereignisse).

`view` ist je nach Rolle:

- **Regie:** `projectHostState(state, catalogKey)` – der Spielzustand **ohne** Fragenkatalog und Undo-Stapel, dazu
  `catalogKey`, `undoAvailable`, `lastUndoable`, `pendingMatch` (Abgleichshinweise je offenem Beweisversuch) und
  `results`. Die Fragen mit Lösungen und Aliassen kommen getrennt als `game:catalog`, einmal vor dem ersten Zustand nach
  dem Verbinden und danach nur, wenn sich der Katalog ändert (neues Spiel, gemischter Start, neue Set-Version). `key`
  ist `<gameId>:<Inhalts-Hash>`; der Client ergänzt `questions` aus dem Katalog mit `key === view.catalogKey`. Ergebnis
  ist dieselbe Ansicht wie `projectHost(state)`, die auch `GET /api/rooms/:id` liefert.
- **Spieler:** eine Ansicht **je Seite** (`projectPlayersFor(projectPublic(state), state, sideId)`): die öffentliche
  Sicht plus `pendingProofsBySide` (nur die offenen, noch ungewerteten Begriffe der eigenen Seite, ohne
  Abgleichshinweis, nur während der Beweisphase) und `notesEditable { private, team }`. Im Teammodus geht sie an
  `team:<teamId>`, an Spieler ohne Team und im Einzelmodus an `participant:<playerId>`. Der erste Zustand nach dem
  Verbinden trägt zusätzlich `playerId`. Daraus bildet der Client mit `playerViewOf(view, playerId)` das Feld
  `me { playerId, sideId, canBid, canPass, canSubmitProof, minBid, maxBid, notesEditable }` – das Ergebnis ist gleich
  `projectPlayer(state, playerId)`.
- **Zuschauer und Präsentation:** `projectPublic(state)` – Phase, Konfigurationsauszug, Frage (ab der Einführung),
  Plätze und aufgedeckte Lösungen, Seiten mit Punkten und Mitgliedern, Spieler, Bietstand mit Historie, Beweisstand,
  Ergebnis der Runde, Timer und (in Zwischenstand und Spielende) die Rangliste.

Felder der öffentlichen Sicht, die sich beim Bieten und Beweisen ändern:

- `config` (`PublicConfig`): `teamMode`, `rounds`, `thinkingSeconds`, `bidSeconds`, `proofSeconds`, `maxStrikes`,
  `minBid`, `bidIncrement`, `showAnswerCount`, `listMode`, `teamSelection`.
- `bidding`: `turnSideId`, `highBid`, `highSideId`, `minNextBid`, `maxBid` und `history`. `maxBid` ist die Länge der
  Lösungsliste bzw. bei `maxBid: 'unlimited'` die harte Grenze `MAX_BID = 1000` (Oberflächen zeigen sie dann nicht als
  Obergrenze an); `null`, wenn die Obergrenze die Listenlänge ist und diese verdeckt bleibt (`showAnswerCount: false`).
  Ein Eintrag in `history` ist `{ sideId, amount, source, playerId, at }` mit `amount: null` für einen Pass; ein Pass
  durch Ablauf der Bietzeit trägt zusätzlich `timeout: true` (mit `source: "host"`, `playerId: null`), ein Zuschlag der
  Regie `award: true`.
- `proving`: `sideId`, `target` (Gebot), `correct`, `strikes`, `maxStrikes`, `remaining` und `lastVerdict`
  (`{ verdict, text, answerText }`; `text` nur bei falsch/doppelt mit `showWrongAnswersPublicly`).
- `sides[]`: `id`, `name`, `color`, `score`, `memberIds`, `thinkingDone`, `passed`, `isTurn`, `isBidder`.
- `outcome`: `{ result, sideId, bid, correct, strikes, reason, awards }` nach dem Beweis.

Unaufgedeckte Lösungen und Aliasse verlassen den Server nur in `game:catalog` und in Regie-Zuständen; beide gehen
ausschließlich an `host:<roomId>`. Welche Felder welche Rolle sieht: [roles.md](roles.md).

**Reihenfolge.** Erstzustand nach dem Verbinden, Broadcasts nach Kommandos, serverseitige Lobby-Änderungen und der
Versand von Teamlisten laufen in derselben Warteschlange pro Raum. Ein Client erhält `game:state` daher nie mit kleinerer
`view.version` nach einer größeren desselben Spiels (ein Neustart des Spiels hat eine neue `view.gameId`). Clients ordnen
trotzdem nach Version; Teamlisten nach `version` je `teamId`.

`serverNow` ist die Serverzeit in Millisekunden beim Senden. Clients zeigen Countdowns aus `view.timer.deadlineAt` und
ihrem Versatz zur Serverzeit; es gibt keine Nachricht pro Sekunde.

## Client → Server

Alle Client-Ereignisse antworten über einen Bestätigungs-Callback (Acknowledgement).

### `game:command`

```ts
socket.emit(
  'game:command',
  { actionId: crypto.randomUUID(), command: { type: 'bid.place', amount: 12 } },
  (ack) => {
    // { ok: true, version } | { ok: false, error, message? }
  },
);
```

- `actionId`: UUID, die der Client je beabsichtigter Aktion einmal erzeugt. Wird dieselbe `actionId` erneut gesendet
  (Doppelklick, Wiederholung nach Verbindungsabbruch), liefert der Server das gespeicherte Ergebnis und führt die Aktion
  nicht noch einmal aus. War das gespeicherte Ergebnis ein Erfolg, sendet der Server zusätzlich den aktuellen Stand
  erneut (ohne Ereignisse) und plant einen laufenden Timer neu – für den Fall, dass der erste Versuch committet wurde,
  Bestätigung und Broadcast aber verloren gingen.
- `command`: ein Kommando der Engine (`type` plus Felder, siehe
  [game-state-machine.md](game-state-machine.md#kommandos) und `packages/game-engine/src/command-schema.ts`).
  `expectedVersion` ist für Regie-Kommandos Pflicht; passt sie nicht, scheitert das Kommando mit `STALE_VERSION`.
- **Spieler** dürfen nur `player.ready`, `player.chooseTeam`, `thinking.done`, `bid.place`, `bid.pass` und
  `proof.submit` senden (`PLAYER_COMMANDS`) – und nie die Felder `sideId` oder `playerId` (sonst `INVALID_PAYLOAD`); die
  Seite leitet der Server aus der Verbindung ab. Beispiele: `{ type: 'bid.place', amount: 12 }`,
  `{ type: 'bid.pass' }`, `{ type: 'proof.submit', text: 'Bremen', noteItemId: '<uuid>' }`.
- **Regie** sendet alle übrigen Kommandos mit `expectedVersion`, z. B.
  `{ type: 'bid.place', sideId, amount, expectedVersion }` (stellvertretend) oder
  `{ type: 'proof.record', text: 'Bremen', answerId, verdict: 'correct', expectedVersion }`
  (`proof.record { text, answerId?, verdict? }`: ohne `verdict` und mit `answerId` gilt „richtig“, ohne beides bleibt
  der Begriff offen). `team.create`, `team.update`, `team.remove` und `player.add` gehen nur über HTTP
  (`FORBIDDEN` über den Socket). `game.start` startet immer mit der neuesten veröffentlichten Version des Sets.
- Zuschauer und Präsentation dürfen keine Kommandos senden.

Mögliche `error`-Werte: die Engine-Fehlercodes (siehe [game-state-machine.md](game-state-machine.md#fehlercodes)),
`NAME_TAKEN` (Umbenennen auf einen vergebenen Namen), `RATE_LIMITED`, `UNAVAILABLE` (z. B. Datenbank nicht
erreichbar). Die Meldung zu `BID_TOO_HIGH` nennt die Obergrenze nicht, weil sie die verdeckte Listenlänge verraten
könnte.

### `notes:update`

```ts
socket.emit('notes:update', { items: [{ id: '<uuid>', text: 'Bremen', used: false }] }, (ack) => {
  // { ok: true } | { ok: false, error }
});
```

Nur für Spieler. Ersetzt die eigene private Liste (höchstens 200 Einträge, Text 1–200 Zeichen). Ist die Liste gesperrt
(nach der Überlegungszeit mit `lockNotesAfterThinking`), wird nur das Ändern von `used` bei gleichen IDs, Texten und
gleicher Reihenfolge angenommen; sonst `NOTES_LOCKED`. In Lobby, nach Spielende und mit `listMode: 'team_only'` ist die
private Liste ganz gesperrt.

### `team-notes:op`

```ts
socket.emit(
  'team-notes:op',
  { teamId: '<uuid>', op: { kind: 'add', id: '<uuid>', text: 'Bremen', afterId: '<uuid>' } },
  (ack) => {
    // { ok: true, state: { teamId, version, items } } | { ok: false, error }
  },
);
```

Nur für Spieler im Teammodus (nicht mit `listMode: 'private_only'`). Eine Operation auf der Liste des **eigenen**
Teams; das Team bestimmt der Server aus dem aktuellen Spielzustand. Eine mitgesendete `teamId` dient nur der Absicherung:
passt sie nicht, antwortet der Server mit `FORBIDDEN`. Operationen (`op.kind`):

| `kind`       | Felder                           | Wirkung                                                            |
| ------------ | -------------------------------- | ------------------------------------------------------------------ |
| `add`        | `id`, `text` (1–120), `afterId?` | Eintrag anlegen, optional hinter `afterId` (sonst am Ende)         |
| `edit`       | `id`, `text`                     | Text ändern                                                        |
| `remove`     | `id`                             | Eintrag löschen                                                    |
| `move`       | `id`, `toIndex` (0–300)          | Eintrag verschieben                                                |
| `toggleUsed` | `id`                             | „verwendet“ umschalten (auch bei gesperrter Liste nach dem Bieten) |

Operationen einer Liste werden serialisiert (`SELECT … FOR UPDATE`); die Server-Reihenfolge entscheidet. Fehler:
`FORBIDDEN`, `NOTES_LOCKED`, `NOTES_FULL` (300 Einträge), `NOT_FOUND`, `INVALID_PAYLOAD`, `RATE_LIMITED`,
`UNAVAILABLE`. Der neue Gesamtzustand geht an den ganzen Team-Raum (auch an den Absender) und als Antwort zurück.

### `time:sync`

```ts
socket.emit('time:sync', (ack) => {
  // { serverNow }
});
```

Liefert die Serverzeit zur Berechnung des Uhrenversatzes.

## Limits

| Limit                                 | Wert                                   |
| ------------------------------------- | -------------------------------------- |
| Größe einer Nachricht                 | 64 KiB                                 |
| `game:command` je Spieler-Verbindung  | 20 je 5 s (`commandsPer5s`)            |
| `game:command` je Regie-Verbindung    | 100 je 5 s (`hostCommandsPer5s`)       |
| `notes:update` je Verbindung          | 10 je Sekunde                          |
| `team-notes:op` je Verbindung         | 10 je Sekunde (eigenes Fenster)        |
| Gebot                                 | 1 bis `MAX_BID` = 1000 (Schema-Grenze) |
| offene Beweis-Einreichungen je Beweis | 20                                     |

`SOCKET_LIMITS.disconnectGraceMs` (15 s) ist in `protocol.ts` noch definiert, wird aber vom Server derzeit nicht
verwendet; das Spiel wartet nicht auf getrennte Spieler.

Payloads mit den Schlüsseln `__proto__`, `constructor` oder `prototype` werden mit `INVALID_PAYLOAD` abgewiesen.
Regie-Verbindungen werden vor jedem Kommando und zusätzlich alle 30 s gegen die Sitzung geprüft; nach Abmeldung,
Passwortwechsel, Sperre oder Widerruf wird die Verbindung getrennt.
