# WebSocket-Ereignisse

Der Spielablauf läuft über Socket.IO 4 unter dem Pfad `/socket.io`. Quelle der Wahrheit sind
`packages/shared/src/protocol.ts` (Namen, Schemas, Limits) und `apps/server/src/realtime/hub.ts` (Verhalten).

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

Prüfungen beim Handshake – schlägt eine fehl, wird die Verbindung mit `UNAUTHORIZED` abgelehnt:

1. Der `Origin`-Header muss exakt `PUBLIC_ORIGIN` sein (Schutz vor Cross-Site-WebSocket-Hijacking).
2. `host`: gültige Sitzung im Cookie `bx_sid`; das Konto muss den Raum angelegt haben oder Administrator sein; der Raum
   darf nicht geschlossen sein.
3. `player`: gültiges Teilnehmer-Token im Cookie `bx_p_<roomId>`.
4. `spectator`: gültiger Zuschauerlink eines offenen Raums mit zugelassenen Zuschauern. `display`: gültiger
   Präsentationslink eines offenen Raums.

Jede Verbindung gehört danach genau einem Raum und einer Rolle. Der Server ordnet sie internen Socket.IO-Räumen zu:
`host:<roomId>` (Regie), `participant:<participantId>` und `players:<roomId>` (Spieler), `public:<roomId>`
(Zuschauer und Präsentation). Den Akteur einer Aktion bestimmt immer die Verbindung, nie der Payload.

Öffnet ein Spieler eine zweite Verbindung (z. B. einen zweiten Tab), erhält die ältere `session:replaced` und wird
getrennt.

## Server → Client

| Ereignis           | Payload                                  | Empfänger                            | Bedeutung                                                                                                                               |
| ------------------ | ---------------------------------------- | ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| `game:state`       | `{ view, serverNow, events, playerId? }` | alle, je Rolle eigene `view`         | Aktueller Spielzustand als Projektion der Rolle plus die Domänenereignisse dieses Commits; nach dem Verbinden und nach jedem Commit     |
| `game:catalog`     | `{ gameId, key, questions }`             | nur Regie                            | Fragenkatalog des Spiels mit Lösungen und Aliassen; vor dem ersten Zustand und danach nur, wenn er sich ändert                          |
| `notes:state`      | `{ items: [{ id, text, used }] }`        | nur der Spieler selbst               | Eigene private Antwortliste: nach dem Verbinden, nach Änderungen aus einem anderen Tab und nach der Wertung einer Antwort aus der Liste |
| `room:presence`    | `{ connected: string[], hostConnected }` | Regie, Spieler, Öffentlich           | IDs der verbundenen Spieler und ob die Regie verbunden ist                                                                              |
| `room:closed`      | –                                        | alle Verbindungen des Raums          | Raum wurde geschlossen; Verbindungen werden getrennt                                                                                    |
| `room:kicked`      | –                                        | der entfernte Spieler                | Spieler wurde aus dem Raum entfernt; Verbindung wird getrennt                                                                           |
| `session:replaced` | –                                        | ältere Verbindung desselben Spielers | Eine neuere Verbindung hat übernommen                                                                                                   |

Je Commit und Empfänger gibt es **eine** `game:state`-Nachricht. `events` enthält die Domänenereignisse dieses Commits
(für Animationen und Protokoll): für die Regie alle, für Spieler, Zuschauer und Präsentation nur die mit
`audience: "public"`; im ersten Zustand nach dem Verbinden ist die Liste leer. (Bis 2026-12-04 kamen die Ereignisse
getrennt als `game:events`; dieses Ereignis gibt es nicht mehr.)

`view` ist je nach Rolle:

- **Regie:** `projectHostState(state, catalogKey)` – der Spielzustand **ohne** den Fragenkatalog und ohne den
  Undo-Stapel, dazu `catalogKey`, `undoAvailable`, `lastUndoable`, `pendingMatch` (Erkennungsvorschläge zur offenen
  Antwort) und `results`. Die Fragen mit Lösungen und Aliassen kommen getrennt als `game:catalog`: einmal vor dem
  ersten Zustand nach dem Verbinden und danach nur, wenn sich der Katalog ändert (neues Spiel, gemischter Start,
  ausgetauschtes Fragenset). Der Server sendet einen neuen Katalog immer **vor** dem ersten Zustand, der ihn nutzt.
  `key` ist `<gameId>:<Inhalts-Hash>`; der Client ergänzt `questions` aus dem Katalog mit `key === view.catalogKey`
  (der Web-Client hält die letzten vier Kataloge und hält einen Zustand mit unbekanntem Schlüssel zurück, bis sein
  Katalog da ist). Ergebnis ist dieselbe Ansicht wie `projectHost(state)`, die auch `GET /api/rooms/:id` liefert.
- **Spieler:** eine für **alle** Spieler des Raums gleiche Ansicht `projectPlayersFrom(projectPublic(state), state)`:
  die öffentliche Sicht plus `answeringPlayerId` (wer gerade antworten darf, sonst `null`) und `notesEditable`. Der
  erste Zustand nach dem Verbinden trägt zusätzlich `playerId` (die eigene Teilnehmer-ID). Daraus bildet der Client
  `me: { playerId, canAnswer, notesEditable }` mit `playerViewOf(view, playerId)` – das Ergebnis ist gleich
  `projectPlayer(state, playerId)`.
- **Zuschauer und Präsentation:** `projectPublic(state)` – Phase, Frage (ab der Einführung), aufgedeckte Antworten,
  Plätze, Spieler mit Punkten, Timer, letzter Versuch, Ergebnisse. Unaufgedeckte Lösungen, Aliasse und private Listen
  sind nie enthalten.

Unaufgedeckte Lösungen und Aliasse verlassen den Server nur in `game:catalog` und in Regie-Zuständen; `game:catalog`
geht ausschließlich an den Socket.IO-Raum `host:<roomId>`. Welche Felder genau enthalten sind: [roles.md](roles.md)
und `packages/game-engine/src/projection.ts`.

Reihenfolge: Erstzustand nach dem Verbinden, Broadcasts nach Kommandos und serverseitige Lobby-Änderungen laufen in
derselben Warteschlange pro Raum. Ein Client erhält `game:state` daher nie mit kleinerer `view.version` nach einer
größeren desselben Spiels (nach einem Neustart beginnt ein neues Spiel mit eigener `view.gameId`). Clients ordnen trotzdem
nach Version.

`serverNow` ist die Serverzeit in Millisekunden beim Senden. Clients zeigen Countdowns aus `view.timer.deadlineAt`
und ihrem Versatz zur Serverzeit; es gibt keine Nachricht pro Sekunde.

## Client → Server

Alle Client-Ereignisse nutzen eine Bestätigung (Acknowledgement-Callback) als Antwort.

### `game:command`

```ts
socket.emit(
  'game:command',
  { actionId: crypto.randomUUID(), command: { type: 'answer.submit', text: 'Ungarn', noteItemId: null } },
  (ack) => {
    // { ok: true, version } | { ok: false, error, message? }
  },
);
```

- `actionId`: UUID, die der Client für jede beabsichtigte Aktion einmal erzeugt. Wird dieselbe `actionId` erneut
  gesendet (Doppelklick, Wiederholung nach Verbindungsabbruch), liefert der Server das gespeicherte Ergebnis und führt
  die Aktion nicht noch einmal aus. War das gespeicherte Ergebnis ein Erfolg, sendet der Server zusätzlich den
  aktuellen Stand (`game:state`, ohne `game:events`) erneut an den Raum und plant einen laufenden Timer neu – falls
  der erste Versuch zwar committet wurde, Bestätigung und Broadcast aber verloren gingen (mehrdeutiges COMMIT).
- `command`: ein Kommando der Engine (`type` plus Felder, siehe
  [game-state-machine.md](game-state-machine.md#kommandos) und `packages/game-engine/src/command-schema.ts`).
  `expectedVersion` ist für Regie-Kommandos Pflicht; passt sie nicht, scheitert das Kommando mit `STALE_VERSION`.
- Spieler-Verbindungen dürfen nur `player.ready`, `thinking.done`, `answer.submit` und `answer.pass` senden.
  Zuschauer und Präsentation dürfen keine Kommandos senden.

Mögliche `error`-Werte: die Engine-Fehlercodes (`FORBIDDEN`, `STALE_VERSION`, `INVALID_TRANSITION`, `NOT_YOUR_TURN`,
`INVALID_PAYLOAD`, `NOT_FOUND`, `ALREADY_REVEALED`, `NOT_REVEALED`, `NOTHING_TO_UNDO`, `NOT_ENOUGH_PLAYERS`, `ROOM_FULL`,
`LATE_JOIN_DISABLED`) sowie `RATE_LIMITED` und `UNAVAILABLE` (z. B. Datenbank nicht erreichbar).

### `notes:update`

```ts
socket.emit('notes:update', { items: [{ id: '<uuid>', text: 'Ungarn', used: false }] }, (ack) => {
  // { ok: true } | { ok: false, error }
});
```

Nur für Spieler. Ersetzt die eigene private Liste (höchstens 200 Einträge, Text 1–200 Zeichen). Ist die Liste
gesperrt (nach der Überlegungsphase mit `lockNotesAfterThinking`), wird nur das Ändern von `used` bei gleichen IDs,
Texten und gleicher Reihenfolge angenommen; sonst `NOTES_LOCKED`. In Lobby, nach Spielende und nach Abbruch ist
die Liste ganz gesperrt.

Speichervorgänge eines Spielers werden in Eingangsreihenfolge geschrieben. Der Normalfall braucht eine einzige
Datenbankanweisung: Sie schreibt nur, wenn das Spiel noch genau die Version hat, auf der die Prüfung beruht, und wartet
dafür eine laufende Spielaktion ab (`FOR SHARE` auf der Spielzeile). Andernfalls entscheidet der Server in der
Warteschlange des Raums neu.

### `time:sync`

```ts
socket.emit('time:sync', (ack) => {
  // { serverNow }
});
```

Liefert die Serverzeit zur Berechnung des Uhrenversatzes.

## Limits

| Limit                                      | Wert          |
| ------------------------------------------ | ------------- |
| Größe einer Nachricht                      | 64 KiB        |
| `game:command` je Verbindung               | 20 je 5 s     |
| `notes:update` je Verbindung               | 10 je Sekunde |
| Gnadenfrist bei `disconnectBehavior: skip` | 15 s          |

Payloads mit den Schlüsseln `__proto__`, `constructor` oder `prototype` werden mit `INVALID_PAYLOAD` abgewiesen.
Regie-Verbindungen werden vor jedem Kommando und zusätzlich alle 30 s gegen die Sitzung geprüft; nach Abmeldung,
Passwortwechsel, Sperre oder Widerruf wird die Verbindung getrennt.
