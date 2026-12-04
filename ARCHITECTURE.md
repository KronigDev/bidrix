# Architektur

Dieses Dokument beschreibt, wie Bidrix aufgebaut ist und warum. Entscheidungen im Detail stehen in der
[Design-Spezifikation](docs/superpowers/specs/2026-12-03-bidrix-design.md) und in den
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

| Pfad                      | Inhalt                                                                                                             |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `packages/shared`         | Zod-Schemas (Fragenset-Format, Spielkonfiguration), Socket-Protokoll, Fehlercodes, Antwortnormalisierung/-abgleich |
| `packages/game-engine`    | Reine Zustandsmaschine des Spiels: `apply`, Kommandos, Modi, Timer-Absichten, Undo, Projektionen, Ergebnisse       |
| `apps/server`             | Fastify-API, Socket.IO-Hub, Drizzle-Schema und Migrationen, Dienste, CLI                                           |
| `apps/web`                | React 19, Vite, Tailwind CSS 4, Radix UI, TanStack Query, i18next (de/en)                                          |
| `content/`                | Mitgelieferte Fragensets im Importformat                                                                           |
| `docker/`, `compose.yaml` | Image, Datenbank-Init-Skript, Produktionsstack                                                                     |
| `scripts/`                | Markenassets, Backup/Restore, Lizenzliste, Hilfsskripte                                                            |

Abhängigkeiten zeigen nur nach innen: `web` und `server` → `game-engine` → `shared`. Das Frontend enthält keine
eigene Spiellogik; es stellt die Projektion dar, die der Server sendet, und schickt Kommandos.

## Game Engine

`@bidrix/game-engine` ist eine reine Funktion ohne IO, Systemzeit oder `Math.random`:

```ts
apply(state, command, { now, actor, random, newId })
  → { ok: true, state, events, scoreDeltas, timer } | { ok: false, error }
```

- Phasen, Kommandos, erlaubte Rollen und Undo-Grenzen: [docs/game-state-machine.md](docs/game-state-machine.md).
- Modi (`classic`, `round_robin`, `ranking`) sind Strategien mit `pointsFor` und `staysActiveAfterCorrect` – eine
  Engine, keine Kopien.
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
   Verbindung. Spieler dürfen nur `player.ready`, `thinking.done`, `answer.submit` und `answer.pass` senden; den
   Akteur bestimmt immer die Verbindung, nie der Payload. Regie-Sitzungen werden vor jedem Kommando neu geprüft.
3. Der `GameService` reiht die Aktion in die Warteschlange des Raums ein und öffnet eine Transaktion:
   `SELECT … FOR UPDATE` auf `game_sessions`, Idempotenzprüfung über `(game_id, action_id)`, Versionsprüfung,
   `apply`, dann Zustand, Ereignis, Punktebuchungen und Antwortversuche schreiben. Regie-Kommandos müssen
   `expectedVersion` tragen; ein veralteter Stand scheitert mit `STALE_VERSION`.
4. COMMIT. Erst danach werden die Projektionen an die Socket-Räume `host:<raum>`, `participant:<spieler>` und
   `public:<raum>` gesendet und der Client erhält seine Bestätigung. Eine wiederholte `actionId` liefert das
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
Verbindung gehört genau einem Raum und einer Rolle. Ereignisse und Payloads: [docs/websocket-events.md](docs/websocket-events.md).

Clients berechnen Countdowns aus `deadlineAt` und einem per `time:sync` gemessenen Versatz zur Serverzeit; es gibt
keine Nachricht pro Sekunde.

## Wiederherstellung nach Neustart

Ein Heartbeat schreibt alle 10 s `instance_settings.last_heartbeat_at`. Beim Start werden Spiele in der
Überlegungs- oder Antwortphase sowie alle Spiele mit laufendem Timer pausiert; die Restzeit wird aus dem letzten
Heartbeat berechnet. Punkte, Aufdeckungen und private Listen bleiben
erhalten; die Regie setzt das Spiel fort. Bei `SIGTERM`/`SIGINT` fährt der Server geordnet herunter.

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
schreibgeschütztem Dateisystem; Compose-Stack mit internem Datenbanknetz. Details: [docs/operations.md](docs/operations.md).
