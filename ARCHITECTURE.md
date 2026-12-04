# Architektur

Dieses Dokument beschreibt, wie Bidrix aufgebaut ist und warum. Entscheidungen im Detail stehen in der
[Design-Spezifikation](docs/superpowers/specs/2026-12-04-bidrix-design.md) und in den
[Architekturentscheidungen](docs/decisions/README.md).

## Überblick

```
┌──────────────────────────── Browser ────────────────────────────┐
│  React-SPA (apps/web): Regiepult · Spieler · Präsentation ·     │
│  Zuschauer · Fragensets · Verwaltung                             │
└───────────────┬───────────────────────────────┬─────────────────┘
        HTTP /api, /api/v1               Socket.IO /socket.io
                │                               │
┌───────────────▼───────────────────────────────▼─────────────────┐
│  bidrix-app (apps/server, Node.js)                              │
│  Fastify: Auth, Räume, Fragensets, Verwaltung, API v1, Static    │
│  RealtimeHub: Verbindungen, Rollen-Räume, Projektionen           │
│  GameService: Warteschlange pro Raum → Transaktion → apply()     │
│  TimerScheduler · Recovery/Heartbeat · Retention                 │
│        └── @bidrix/game-engine (rein)  @bidrix/shared (Zod)    │
└───────────────┬─────────────────────────────────────────────────┘
                │ pg (Runtime-Rolle bidrix_app, nur DML)
┌───────────────▼──────────────┐   ┌───────────────────────────────┐
│  bidrix-db (PostgreSQL 19)  │◀──│ bidrix-migrate (Owner, DDL)  │
└──────────────────────────────┘   └───────────────────────────────┘
```

Ein einzelner Node-Prozess bedient HTTP, WebSockets und das gebaute Frontend. Horizontale Skalierung ist kein Ziel:
Die Reihenfolge der Spielaktionen wird pro Raum in einer In-Prozess-Warteschlange und zusätzlich durch Zeilensperren
in PostgreSQL garantiert.

## Pakete

| Pfad                      | Inhalt                                                                                                              |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `packages/shared`         | Zod-Schemas (Fragenset-Format, Spielkonfiguration), Socket-Protokoll, `TRANSITIONS`, Fehlercodes, Antwortabgleich   |
| `packages/game-engine`    | Reine Zustandsmaschine: `apply`, Seiten, Bieten, Beweisen, Wertung, Timer-Absichten, Undo, Projektionen, Ergebnisse |
| `apps/server`             | Fastify-API, Socket.IO-Hub, Drizzle-Schema und Migrationen, Dienste, CLI                                            |
| `apps/web`                | React 19, Vite, Tailwind CSS 4, Radix UI, TanStack Query, i18next (de/en)                                           |
| `content/`                | Mitgelieferte Fragensets im Importformat                                                                            |
| `docker/`, `compose.yaml` | Image, Datenbank-Init-Skript, Produktionsstack                                                                      |
| `scripts/`                | Markenassets, Backup/Restore, Lizenzliste, Hilfsskripte                                                             |

Abhängigkeiten zeigen nur nach innen: `web` und `server` → `game-engine` → `shared`. Das Frontend enthält keine
eigene Spiellogik; es stellt die Projektion dar, die der Server sendet, und schickt Kommandos.

## Game Engine

`@bidrix/game-engine` ist eine reine Funktion ohne IO, Systemzeit oder `Math.random`:

```ts
apply(state, command, { now, actor, random, newId })
  → { ok: true, state, events, scoreDeltas, timer } | { ok: false, error }
```

- Phasen, Kommandos, erlaubte Rollen und Undo-Grenzen: [docs/game-state-machine.md](docs/game-state-machine.md).
- **Seiten** (`sides`) abstrahieren Teams und Einzelspieler: Im Teammodus ist eine Seite ein Team, im Einzelmodus
  ein Spieler. Bieten (`bidding.ts`), Beweisen (`proving.ts`) und Wertung (`scoring.ts`) arbeiten nur mit Seiten;
  Handler je Kommandogruppe liegen in `handlers/`, die erlaubten Phasen und Rollen in `TRANSITIONS`
  (`packages/shared/src/transitions.ts`).
- Timer sind absolute Serverzeitpunkte (`deadlineAt`) bzw. eingefrorene Restzeiten. Die Engine erzeugt nur eine
  `TimerIntent`; der Server plant daraus genau einen Callback pro Raum, der `timer.expire` mit der erwarteten Version
  sendet.
- Projektionen `projectHost`, `projectPlayer(playerId)` und `projectPublic` bauen die Sicht jeder Rolle aus erlaubten
  Feldern neu auf (nie durch Weglassen). Nur `projectHost` enthält Lösungen und Aliasse. Siehe
  [docs/roles.md](docs/roles.md).

Die Engine ist deterministisch getestet (Fake-Zeit, Seeds, Fuzz-Test über zufällige Kommandofolgen).

## Ablauf einer Spielaktion

1. Der Client sendet `game:command` mit `actionId` (UUID) und Kommando über Socket.IO.
2. Der `RealtimeHub` prüft Rate-Limit, Prototype-Pollution-Schlüssel, das Payload-Schema (Zod) und die Rolle der
   Verbindung. Spieler dürfen nur `player.ready`, `player.chooseTeam`, `thinking.done`, `bid.place`, `bid.pass` und
   `proof.submit` senden und nie `sideId`/`playerId` mitschicken; den Akteur und seine Seite bestimmt immer die
   Verbindung, nie der Payload. Regie-Sitzungen werden vor jedem Kommando neu geprüft.
3. Der `GameService` reiht die Aktion in die Warteschlange des Raums ein und öffnet eine Transaktion:
   `SELECT … FOR UPDATE` auf `game_sessions`, Idempotenzprüfung über `(game_id, action_id)`, Versionsprüfung,
   `apply`, dann Zustand, Ereignis, Punktebuchungen, Gebote (`bids`), Beweisversuche und Teamzuordnungen schreiben.
   Regie-Kommandos müssen `expectedVersion` tragen; ein veralteter Stand scheitert mit `STALE_VERSION`. Kommandos,
   die gleichzeitig für denselben Raum eintreffen, werden in einer Transaktion gebündelt.
4. COMMIT. Erst danach werden die Projektionen an die Socket-Räume `host:<raum>`, `team:<team>` bzw.
   `participant:<spieler>` und `public:<raum>` gesendet (Spieler erhalten eine Ansicht je Seite) und der Client
   erhält seine Bestätigung. Eine wiederholte `actionId` liefert das
   gespeicherte Ergebnis, ohne erneut zu werten.

Punktestände sind die Summe der `score_transactions` (inklusive kompensierender Buchungen bei Undo und
Rundenwiederholung).

## Persistenz

PostgreSQL ist die einzige Persistenz – auch in Integrations- und E2E-Tests (Testcontainers). Alle Tabellen liegen im
Schema `bidrix`; das Migrationsjournal von Drizzle im Schema `drizzle`. Tabellen, Constraints und Migrationsablauf:
[docs/database.md](docs/database.md).

Zwei Datenbankrollen trennen Rechte: `bidrix_owner` (Eigentümer der Datenbank, kein Superuser) führt Migrationen aus
(Dienst `bidrix-migrate`), die App läuft als `bidrix_app` mit `SELECT/INSERT/UPDATE/DELETE` im Schema `bidrix` und
ohne DDL. Der Superuser `postgres` des DB-Containers dient nur Backup und Restore.

## Echtzeit

Socket.IO unter `/socket.io`. Der Handshake prüft die Origin gegen `PUBLIC_ORIGIN` und authentifiziert über Cookies
(Regie: Sitzung; Spieler: raumgebundenes Teilnehmer-Token) oder über ein Link-Token (Zuschauer, Präsentation). Jede
Verbindung gehört genau einem Raum und einer Rolle. Spieler im Teammodus sind zusätzlich im Socket-Raum ihres Teams;
der Hub gleicht diese Mitgliedschaft nach jedem Commit mit dem Spielzustand ab, bevor er sendet. Teamlisten
(`team_notes`) laufen über eigene Ereignisse mit Zeilensperre je Liste. Ereignisse und Payloads:
[docs/websocket-events.md](docs/websocket-events.md).

Clients berechnen Countdowns aus `deadlineAt` und einem per `time:sync` gemessenen Versatz zur Serverzeit; es gibt
keine Nachricht pro Sekunde.

## Wiederherstellung nach Neustart

Ein Heartbeat schreibt alle 10 s `instance_settings.last_heartbeat_at`. Beim Start werden Spiele in der
Überlegungszeit sowie alle Spiele mit laufendem Timer (Überlegen, Bieten, Beweisen) pausiert; die Restzeit wird aus
dem letzten Heartbeat berechnet. Bieten oder Beweisen ohne laufenden Timer bleibt unpausiert, weil dort nichts
abläuft. Punkte, Gebote, Aufdeckungen und Listen bleiben erhalten; die Regie setzt das Spiel fort. Bei `SIGTERM`/`SIGINT` fährt der Server geordnet herunter.

## HTTP-Schicht

Fastify mit `@fastify/helmet` (strikte CSP, HSTS bei HTTPS), `@fastify/rate-limit`, `@fastify/cookie` und
`@fastify/static`. Ein globaler `preHandler` prüft bei zustandsändernden `/api/`-Anfragen Origin und CSRF-Token.
Fehler haben immer die Form `{ "error": { "code", "message", "requestId", "details?" } }`; Interna erscheinen nie in
Antworten. Endpunkte: [docs/api.md](docs/api.md).

## Frontend

Eine React-SPA mit Routen für Startseite, Beitritt, Spieler (`/play/:roomId`), Zuschauer (`/watch/:token`),
Präsentation (`/display/:token`) und den angemeldeten Bereich (`/app/…`). HTTP-Daten (Bibliothek, Verwaltung) laufen
über TanStack Query, der Spielzustand ausschließlich über den Socket. Schriften und Assets werden lokal ausgeliefert.
Designsystem: [DESIGN.md](DESIGN.md).

## Betrieb

Docker-Image auf Basis von `node:26.14.0-alpine3.24` (Tag und Digest fixiert), Ausführung als UID 1000 mit
schreibgeschütztem Dateisystem; Compose-Stack mit internem Datenbanknetz. Details:
[docs/operations.md](docs/operations.md).

## Bekannte Grenzen

- **Ereignis-Deduplizierung für die Regie (`eventsFor`).** Für einige Ereignistypen erzeugt die Engine eine
  Regie-Variante (mit Details) und eine öffentliche Variante (ohne): `score.adjusted` und `proof.judged`.
  `eventsFor` in `packages/game-engine/src/projection.ts` gibt der Regie dann nur die Regie-Variante, indem es **alle**
  öffentlichen Ereignisse eines Typs verwirft, sobald es ein Regie-Ereignis desselben Typs gibt. Das ist nur korrekt,
  weil (a) jedes Kommando höchstens ein solches Paar je Typ erzeugt und (b) der Aufrufer genau die Ereignisse **eines**
  Kommandos übergibt – der Hub tut das über `eventGroups`, auch wenn mehrere Kommandos in einer Transaktion gebündelt
  werden. Ein künftiges Kommando, das zwei Paare desselben Typs erzeugt, oder ein Aufruf mit den Ereignissen mehrerer
  Kommandos würde der Regie Ereignisse verschweigen. Wer Ereignisse ändert, muss das berücksichtigen (oder die
  Zuordnung auf eine explizite Paar-ID umstellen).
- **Ein Prozess je Instanz.** Warteschlangen, Timer und Socket-Räume leben im Speicher eines Node-Prozesses; mehrere
  Repliken hinter einem Load Balancer werden nicht unterstützt.
- **`bids` enthält zurückgenommene Gebote.** Undo ändert den Spielzustand, löscht aber keine Zeilen in `bids` (siehe
  [docs/database.md](docs/database.md)).
- **Barrierefreiheit der Bühne.** Präsentation und Zuschauer-Ansicht kündigen die Seite am Zug und Urteile im Beweis über
  Live-Regionen an, aber nicht die Lösungen, die die Regie in der Auflösung aufdeckt (`reveal.one`/`reveal.all`).
  Timer-Ansagen gibt es nur bei 10 und 5 Sekunden Restzeit.
