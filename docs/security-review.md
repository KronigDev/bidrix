# Sicherheitsreview und Lasttest (Task 24, Teil A)

Stand: 2026-12-05, Branch `dev` (Basis `525caa2`). Prüfer: Implementierungs-Agent (Claude), lokal, ohne externe
Dienste. Alle unten genannten Prüfungen wurden tatsächlich ausgeführt; was nur gelesen und nicht getestet wurde, steht
als „Code gelesen“ da.

## Umfang

- Server (`apps/server/src`): HTTP-Routen, Authentifizierung, Sitzungen, CSRF, API-Tokens, Socket.IO-Hub, Spiel- und
  Listen-Services, Import/Export, Logging, Konfiguration.
- Engine (`packages/game-engine`) und Protokoll (`packages/shared`): Kommandos, Rollenprüfung, Projektionen.
- Web (`apps/web/src/lib`): Kommandoversand, Sperren, `actionId`.
- Betrieb: `docker/Dockerfile`, `compose.yaml`, `compose.dev.yaml`, `.dockerignore`, Abhängigkeiten.
- Nicht im Umfang: Penetrationstest einer laufenden Docker-Installation hinter einem Reverse-Proxy, Browser-spezifisches
  Cookie-Verhalten (nur über die Server-Seite geprüft).

## Vorgehen

1. Der Skill `security-review` ließ sich nicht starten (er erwartet `origin/HEAD`; das Repository hat keinen Remote).
   Stattdessen manuell nach demselben Schema: Angriffsfläche je Eingang (REST, Socket, Import, Logs, Betrieb) lesen,
   Annahmen gegen den Code prüfen, Verdachtsfälle mit einem Test belegen.
2. Checkliste aus Spec §11 und `SECURITY.md`, je Punkt Beleg im Code und – wo günstig – ein Test.
3. Gefundene Lücken testgetrieben behoben (erst roter Test, dann Fix), danach `typecheck`, `lint`, `format:check`,
   `test` vollständig grün.
4. `pnpm audit --prod` und vollständig.
5. Lasttest auf den Bidrix-Ablauf umgestellt und gegen einen echten lokalen Stack gefahren.

## Befunde

| #   | Schwere     | Befund                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Status                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| --- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F1  | mittel      | **CSRF-Umgehung über kodierten Pfad.** `csrfGuard` prüfte `req.url.startsWith('/api/')`; `POST /%61pi/…` erreicht dieselbe Route ohne Origin- und Token-Prüfung (Test zeigte 200). Praktisch begrenzt: die Sitzung wurde ebenfalls nur bei rohem `/api/` aufgelöst (Regie-Routen antworteten dann 401), betroffen waren Routen ohne Sitzung (`/api/join/:code`, `/api/play/:roomId/leave`), und `SameSite=Lax` hält Cross-Site-POSTs ohnehin von Cookies fern.         | behoben in `603a71b`: Prüfung nach der gefundenen Route (`req.routeOptions.url`), `apps/server/src/http/security.ts:51`. Test `csrf path variants › encoded, doubled or dotted api paths …` (`app.test.ts`). Nachtrag: Sitzungsauflösung (`auth/routes.ts`) und die Neuprüfung der Regie-Sockets nach Auth-Änderungen (`app.ts`, `onResponse`) richten sich ebenfalls nach der Route; Test `an encoded api path resolves the session like the plain one (and still needs csrf)` (`auth.test.ts`). |
| F2  | mittel      | **Doppelter Beweisbegriff (Übertrag aus Task 22).** Spielerkommandos tragen keine `expectedVersion`; der Client gibt seine Sperre frei, sobald ein neuerer Zustand kommt (Zustand vor ACK), das Eingabefeld wird aber erst beim ACK geleert. Ein zweiter Tipp sendet denselben Text mit neuer `actionId` → zweiter offener Versuch, den die Regie erneut werten kann (z. B. ein zusätzliches Kreuz). Die `actionId`-Idempotenz greift hier nicht, weil die ID neu ist. | behoben in `f154bbf`: neuer Fehlercode `ALREADY_PENDING`, wenn derselbe (normalisierte) Begriff für die Beweisseite noch offen ist (`packages/game-engine/src/handlers/proving.ts:22-26`). Test `a resent submission (same text, still pending) never creates a second attempt` (`proving.test.ts`); im Lasttest 60 von 60 simulierten Doppeltipps abgewiesen.                                                                                                                                    |
| F3  | niedrig     | **Zuschauer- und Präsentations-Tokens im Request-Log.** `/api/spectate/<token>`, `/api/display/<token>`, `/watch/<token>`, `/display/<token>` wurden im Info-Log samt Token geschrieben; wer Logs liest, hätte gültige (nur lesende, öffentliche) Links.                                                                                                                                                                                                               | behoben in `d74d1ba`: Request-Serializer über `childLoggerFactory` ersetzt das Token durch `…` (`apps/server/src/app.ts:80`, `:107`). Test `spectator and display tokens never appear in the request log` (`rooms.test.ts`).                                                                                                                                                                                                                                                                      |
| F4  | niedrig     | **500 bei ungültiger Raum-ID beim Verlassen.** `POST /api/play/a%3Bb/leave` setzte die Raum-ID in einen Cookie-Namen; `clearCookie` warf, Antwort 500 mit Fehlerlog. Keine Header-Injektion (der Serializer lehnt ab), aber vermeidbares Rauschen.                                                                                                                                                                                                                     | behoben in `d74d1ba`: nur UUIDs (`apps/server/src/rooms/routes.ts:142`). Test `leaving with a malformed room id is a clean no-op, never a server error`.                                                                                                                                                                                                                                                                                                                                          |
| F5  | niedrig     | **500 bei ungültigen Query-Parametern.** `ListFilterSchema.parse`/`ExportQuery.parse` warfen `ZodError` → 500 statt 400 (`/api/question-sets?status=bogus`, `…/export?format=xml`, `/api/v1/question-sets?status=bogus`).                                                                                                                                                                                                                                              | behoben in `d6e6a79`: `parseBody` (400 `VALIDATION`). Tests `invalid list and export query parameters are a 400, not a server error` und `a read-only token cannot write` (erweitert).                                                                                                                                                                                                                                                                                                            |
| F6  | hoch (CVE)  | **`ws` 8.21.3** (GHSA-37g9-w4hg-h9qr, Speicher-DoS über Pong-Antworten) über `socket.io-client` → `engine.io-client`. In Produktion nicht erreichbar: der Server nutzt `ws` 8.23.1 (über `engine.io`), der Browser-Client bündelt `ws` nicht. Betroffen waren Lasttest, Tests und Werkzeuge.                                                                                                                                                                           | behoben in `98d2cb8`: `overrides: engine.io-client>ws: 8.23.1` in `pnpm-workspace.yaml`, `THIRD_PARTY_LICENSES.md` neu erzeugt. `pnpm audit --prod`: keine Befunde.                                                                                                                                                                                                                                                                                                                               |
| A1  | niedrig     | **Entwicklungsabhängigkeiten mit Hinweisen (5 × moderat):** `esbuild` 0.18.20 über `drizzle-kit` (Dev-Server-CORS, der Dev-Server wird nie gestartet), `glob` 10.5.0 und `minimatch` 9.0.9 über `testcontainers` → `archiver` (nur Tests, keine fremden Muster).                                                                                                                                                                                                       | akzeptiert: nur Werkzeuge/Tests, nicht im Image; kein Fix ohne Major-Update von `drizzle-kit`/`testcontainers`.                                                                                                                                                                                                                                                                                                                                                                                   |
| A2  | Information | **Setup-Token im Log.** Bis zum ersten Setup steht das Token im Klartext im Log (`apps/server/src/auth/bootstrap.ts:46`).                                                                                                                                                                                                                                                                                                                                              | akzeptiert, dokumentiert in `SECURITY.md` (Bekannte Grenzen): einmalig, 60 min gültig, nach dem Setup wertlos.                                                                                                                                                                                                                                                                                                                                                                                    |
| A3  | Information | **Feste Passwörter in Test-Helfern** (`apps/web/scripts/stack.ts`, `apps/server/test/setup/pg.ts`).                                                                                                                                                                                                                                                                                                                                                                    | akzeptiert: nur für Wegwerf-Container mit Port an `127.0.0.1` bzw. Testcontainers; keine Produktionswerte, Compose verlangt alle Geheimnisse per `${VAR:?}`.                                                                                                                                                                                                                                                                                                                                      |
| A4  | Information | **`frame-ancestors 'none'`** verbietet das Einbetten jeder Ansicht in fremde Seiten. OBS lädt die Präsentation als Browserquelle direkt (kein `<iframe>`), daher kein Bedarf für eine Ausnahme.                                                                                                                                                                                                                                                                        | so belassen.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

## Checkliste

Legende: ✅ geprüft und in Ordnung, 🔧 Befund behoben (siehe oben), ➖ akzeptiert mit Begründung.

### Anmeldung und Sitzungen

| Punkt                                                                           | Ergebnis | Beleg                                                                                                                                                               |
| ------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bx_sid`: 256 bit, HttpOnly, SameSite=Lax, Secure bei HTTPS, nur SHA-256 in DB  | ✅       | `auth/tokens.ts:4-10`, `auth/routes.ts:59-65`, `auth/sessions.ts:48-66`; Tests in `auth.test.ts`                                                                    |
| Leerlauf-/Absolutablauf, gesperrte Konten verlieren Sitzung                     | ✅       | `auth/sessions.ts:64-66`; Regie-Sockets je Kommando und alle 30 s neu geprüft (`realtime/hub.ts:211-260`, `:411`)                                                   |
| Argon2id, Dummy-Hash bei unbekanntem Benutzer                                   | ✅       | `auth/password.ts`; Test `argon2id with the configured cost and verification`                                                                                       |
| Einmalpasswort sperrt alles außer `/me`, Passwortwechsel, Abmelden; auch Tokens | ✅       | `auth/guards.ts:22-37`, `api-v1/tokens.ts:155`; Test `only me, password change and logout work until the password is changed; tokens are refused`                   |
| `bx_p_<roomId>`: raumgebunden, HttpOnly, nur Hash, gilt nur im eigenen Raum     | ✅       | `rooms/routes.ts:118-130`, `rooms/service.ts:611-630`; Tests `a participant cookie only works for its own room`, `a participant of room A cannot connect to room B` |
| `bx_csrf` + `X-Bidrix-CSRF` + exakte Origin für alle zustandsändernden `/api/`  | 🔧 F1    | `http/security.ts:47-61`; Tests `csrf: mutating requests need matching origin and token`, `csrf path variants …`                                                    |
| Bearer-Ausnahme nur ohne Cookies                                                | ✅       | `http/security.ts:52-54`; Tests `bearer requests › are exempt …`, `› still need csrf when cookies ride along`                                                       |

### API-Tokens `bxp_`

| Punkt                                                             | Ergebnis | Beleg                                                                                                                                                                  |
| ----------------------------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 256 bit, Präfix `bxp_`, nur SHA-256 gespeichert, einmal angezeigt | ✅       | `api-v1/tokens.ts:44-82`; Test `the plain token is only shown once and never listed`                                                                                   |
| Scopes je Route, Ablauf, Widerruf, gesperrter Benutzer            | ✅       | `api-v1/tokens.ts:115-161`; Tests `a read-only token cannot write`, `missing, malformed, revoked and expired tokens are 401`, `tokens of a disabled user stop working` |
| Gilt nur für `/api/v1`, Cookie-Sitzung nicht für `/api/v1`        | ✅       | `auth/routes.ts:48-53`; Test `a cookie session alone does not authenticate /api/v1`                                                                                    |
| Rate-Limit 60/min je Token                                        | ✅       | `api-v1/routes.ts:80-90`; Test `requests are rate limited per token`                                                                                                   |

### Autorisierung je Rolle, Raum und Teilnehmer

| Punkt                                                                             | Ergebnis | Beleg                                                                                                                                                                                                                                       |
| --------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fremde Räume: 404 auf jeder Regie-Route, kein Regie-Socket                        | ✅       | `rooms/service.ts:305-316`; Test `another moderator gets 404 on every host route and cannot open a host socket`                                                                                                                             |
| Spieler senden nur 6 Kommandos, nie `sideId`/`playerId`; Seite aus der Verbindung | ✅       | `realtime/hub.ts:418-423`, `game-engine/src/handlers/bidding.ts:17-36`; Tests `players cannot send privileged commands`, `players may not name a side or player; host commands stay FORBIDDEN`, `a player cannot act for someone else's id` |
| Gebot außer der Reihe, für fremde Seite, ≤ Höchstgebot, > Obergrenze              | ✅       | Engine-Tests `a player of another side → NOT_YOUR_TURN …`, `host must name the side …`, `amount > answers.length … → BID_TOO_HIGH`; Server `BID_TOO_HIGH never reveals the maximum to the client`                                           |
| Gleichzeitige Gebote: nur eines gewinnt                                           | ✅       | Test `two members bidding with the same expectedVersion at once: exactly one succeeds` (`realtime.test.ts`)                                                                                                                                 |
| Punkte-/Timermanipulation durch Spieler                                           | ✅       | `PLAYER_COMMANDS` + Übergangstabelle (`shared/src/transitions.ts`); Test `players cannot send host commands`                                                                                                                                |
| Zuschauer/Präsentation senden nichts                                              | ✅       | `realtime/hub.ts:424-426`; Test `spectators and displays can send nothing`                                                                                                                                                                  |
| Teamverwaltung und Gastspieler nur über HTTP                                      | ✅       | `realtime/hub.ts:109`, `:415`; Test `team and guest management is HTTP-only, also for the host`                                                                                                                                             |

### Geheimhaltung von Lösungen und Listen

| Punkt                                                                            | Ergebnis | Beleg                                                                                                                                                                                                     |
| -------------------------------------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lösungen/Aliasse nur in der Regie-Projektion                                     | ✅       | `game-engine/src/projection.ts`; Tests `leak.test.ts` (volles Spiel, Alias-Urteil, offener Beweis) und `a full game over sockets never sends hidden answers …`                                            |
| Private Listen nur für den Eigentümer                                            | ✅       | `realtime/hub.ts:448-466` (Teilnehmer aus der Verbindung); Tests `no other connection ever receives a note text`, `notes of one player never reach another`                                               |
| Teamlisten nur für Mitglieder, Prüfung je Operation, Teamwechsel entzieht sofort | ✅       | `realtime/hub.ts:469-496`, `game/team-notes.ts:151-167`; Tests `only members of the team …`, `a player of team 2 never receives team 1 notes …`, `moving a player A→B during thinking ends access to A …` |
| Offene Beweisbegriffe nur für Regie und Beweisseite                              | ✅       | Test `a pending proof reaches only the proving side …`                                                                                                                                                    |

### Idempotenz und Doppelsendungen

| Punkt                                                             | Ergebnis | Beleg                                                                                                                                                                                                                                                                                                                          |
| ----------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Gleiche `actionId` wird nur einmal ausgeführt (DB + Prozesscache) | ✅       | `game/service.ts:469-480`; Tests `a repeated action id returns the stored result and is recorded once`, `a repeated action id inside one batch runs once`                                                                                                                                                                      |
| Client wiederholt mit stabiler `actionId`                         | ✅       | `apps/web/src/lib/socket.ts:325` (Code gelesen)                                                                                                                                                                                                                                                                                |
| Zweiter Tipp mit neuer `actionId`                                 | 🔧 F2    | `bid.place`: scheitert an `NOT_YOUR_TURN`/`BID_TOO_LOW` (Höchstgebot steigt nur); `bid.pass`: Seite ist danach nicht mehr am Zug; `player.ready`, `thinking.done`, `player.chooseTeam` setzen nur Werte (Code gelesen, `handlers/bidding.ts`, `handlers/lobby.ts`, `handlers/round.ts`); `proof.submit`: neu `ALREADY_PENDING` |
| Gleichzeitige Wertung bucht einmal                                | ✅       | Test `concurrent judge books once`                                                                                                                                                                                                                                                                                             |

### Drosselung

| Punkt                                                                   | Ergebnis | Beleg                                                                                                                                                                        |
| ----------------------------------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Socket: Spieler 20/5 s, Regie 100/5 s, Listen 10/s, 64 KiB je Nachricht | ✅       | `shared/src/protocol.ts:142-146`, `realtime/hub.ts:171`, `:318-325`; Tests `commands are rate limited per socket`, `the host socket has its own larger command budget`       |
| REST: Setup 5/15 min, Login 10/15 min, Beitritt 30/min, PIN 10/15 min   | ✅       | `auth/routes.ts:83`, `:115-123`, `rooms/routes.ts:116`, `rooms/limiter.ts`; Tests `login attempts are rate limited per ip and username`, `room pin brute force is throttled` |

### Eingaben, SQL, Header, Socket-Handshake

| Punkt                                                                                            | Ergebnis   | Beleg                                                                                                                                                                                               |
| ------------------------------------------------------------------------------------------------ | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Zod (strict) für Bodies, Queries, Socket-Payloads                                                | 🔧 F5      | `http/validate.ts`; 31 Schemas im Server; Socket `realtime/hub.ts:403-430`; Prototyp-Schlüssel abgewiesen (`realtime/guard.ts`)                                                                     |
| Body-Limit 1 MiB                                                                                 | ✅         | `app.ts:103`; Test `rejects bodies over 1 MiB`                                                                                                                                                      |
| Import: JSON ≤ 1 MiB/500 Fragen/200 Antworten/30 Aliasse, CSV ≤ 900 000 Zeichen                  | ✅         | `shared/src/schemas/question.ts:11`, `:72`, `:91`, `question-sets/routes.ts:28-31` (Code gelesen); Import-Tests in `question-sets.test.ts`                                                          |
| SQL nur über Drizzle-Parameter; Roh-SQL nur mit Konstanten/`sql.identifier`                      | ✅         | Suche nach `sql\``/`query(`: `admin/routes.ts:225-230`(Tabellen aus fester Liste),`db/migrate.ts:19-30`(Rollenname per Regex geprüft),`ilike`mit maskierten`%`/`_` (`question-sets/service.ts:199`) |
| CSP `default-src 'self'`, keine fremden Ursprünge, `frame-ancestors 'none'`, `object-src 'none'` | ✅ / ➖ A4 | `http/security.ts:9-21`; Test `sets security headers`                                                                                                                                               |
| CORS: keine CORS-Freigabe                                                                        | ✅         | kein CORS-Plugin registriert (Code gelesen)                                                                                                                                                         |
| Socket-Handshake: exakte Origin, Cookie bzw. Link-Token                                          | ✅         | `realtime/hub.ts:172-174`, `:289-326`; Tests `a wrong origin is refused`, `cross-site websocket hijacking with a valid cookie is refused`                                                           |
| CSV-Export gegen Formel-Injektion                                                                | ✅         | Test `csv import with quotes and commas creates a set; csv export guards formulas`                                                                                                                  |

### Geheimnisse und Logging

| Punkt                                                              | Ergebnis   | Beleg                                                                                                                                             |
| ------------------------------------------------------------------ | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Keine fest eingebauten Zugangsdaten im Produktionscode             | ✅ / ➖ A3 | Suche nach Passwort-Literalen in `apps/server/src`, `packages`, `scripts`: keine Treffer außerhalb von Tests/Test-Helfern                         |
| Compose verlangt Geheimnisse mit `${VAR:?}`                        | ✅         | `compose.yaml:31-36`, `:64`, `:79-80`; `compose.dev.yaml:16-20`                                                                                   |
| `.env*` nicht im Build-Kontext und nicht im Git                    | ✅         | `.dockerignore`, `.gitignore` (`git check-ignore`)                                                                                                |
| Logs ohne Cookies, `Authorization`, CSRF, Passwörter, Tokens, PINs | 🔧 F3      | `app.ts:66-74` (`LOG_REDACT`), `app.ts:80-109`; Tests `redacts cookies from logs`, `spectator and display tokens never appear in the request log` |
| Einzige dokumentierte Ausnahme: Setup-Token                        | ➖ A2      | `auth/bootstrap.ts:46`                                                                                                                            |
| Konfigurationsfehler nennen keine Werte                            | ✅         | Test `never prints secret values in errors`                                                                                                       |

### Betrieb

| Punkt                                                                        | Ergebnis | Beleg                                                                                 |
| ---------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------- |
| App als UID 1000 (`USER node`), Root-FS schreibgeschützt, keine Capabilities | ✅       | `docker/Dockerfile:81`, `compose.yaml:70-71`, `:106-109`, `no-new-privileges` (`:12`) |
| PostgreSQL ohne Host-Port, App-Rolle ohne DDL                                | ✅       | `compose.yaml` (kein `ports` am DB-Dienst), `db/migrate.ts:19-29`                     |
| Images per Digest fixiert                                                    | ✅       | `compose.yaml:25`                                                                     |

## Abhängigkeiten (`pnpm audit`, 2026-12-05, pnpm 12.26.0)

- Vor dem Fix, `pnpm audit --prod`: 1 Befund (hoch) – `ws` 8.21.3 über `apps/web > socket.io-client > engine.io-client`
  (GHSA-37g9-w4hg-h9qr). Vollständig: 6 Befunde (1 hoch, 5 moderat).
- Nach `98d2cb8`, `pnpm audit --prod`: **No known vulnerabilities found**.
- Nach `98d2cb8`, `pnpm audit` (vollständig): 5 moderat, 0 hoch, 0 kritisch – alle in Entwicklungswerkzeugen:
  - `esbuild` 0.18.20 (GHSA-67mh-4wv8-2f99) über `drizzle-kit > @esbuild-kit/…`
  - `minimatch` 9.0.9 (GHSA-g3hv-75wg-m249, GHSA-c859-jr93-m5j4) und `glob` 10.5.0 (GHSA-3g3m-2fjr-6pw4,
    GHSA-c6wh-w8c3-cv3g) über `@testcontainers/postgresql > testcontainers > archiver`
  - Bewertung: A1 (akzeptiert).

## Lasttest

`scripts/load/load-test.ts` (`pnpm load`) spielt jetzt den Bidrix-Ablauf mit den echten Protokollkommandos: Teamwahl
(`player.chooseTeam`) und `player.ready` in der Lobby, `game.start`, `round.intro`, `thinking.start`, je Spieler drei
Änderungen der privaten Liste (`notes:update`) und ein Teamlisten-Eintrag (`team-notes:op`), `thinking.done`,
`thinking.end`, Gebote abwechselnd bis zum Zielgebot 3 und ein Pass, Beweis mit Begriffen der Beweisseite und Wertung
durch die Regie (zwei richtig, einer falsch, einer richtig), dazu je Runde ein simulierter Doppeltipp auf
`proof.submit`, danach `reveal.all`, `standings.show`, `round.next`. Das Skript startet einen eigenen Stack
(PostgreSQL 19 in Docker mit Port an `127.0.0.1`, Migration, echter Server) und räumt ihn danach wieder ab.

Umgebung: Windows 11 Home, AMD Ryzen AI 7 350 (16 logische Kerne), 31 GB RAM, Node 24.11.1, Docker 29.7.2,
PostgreSQL 19.0. Lastgenerator, Server und Datenbank liefen auf demselben Rechner (die Zahlen enthalten also auch die
Konkurrenz um CPU). `thinkMs` 300 (Bedenkzeit der Regie zwischen Kommandos).

| Lauf                                | Räume × Spieler × Runden | Sockets | Kommandos (je s) | ACK p50 / p95 / p99 / max (ms) | Listen p50 / p95 (ms) | Teamliste p50 / p95 (ms) | Server-CPU p50 / max (% eines Kerns) | RSS max (MB) | Fehler |
| ----------------------------------- | ------------------------ | ------- | ---------------- | ------------------------------ | --------------------- | ------------------------ | ------------------------------------ | ------------ | ------ |
| `--rooms 10 --players 8 --rounds 2` | 10 × 8 × 2               | 90      | 690 (56,1)       | 21,2 / 119,0 / 127,3 / 127,5   | 6,0 / 51,4            | 70,8 / 126,4             | 20,4 / 81,2                          | 232,7        | 0      |
| `--rooms 30 --players 8 --rounds 2` | 30 × 8 × 2               | 270     | 2 070 (149,2)    | 30,2 / 469,4 / 523,9 / 537,8   | 9,7 / 214,0           | 230,1 / 506,0            | 51,8 / 131,0                         | 327,8        | 0      |

- Alle Räume beendeten ihr Spiel (`finished`), 20 bzw. 60 Runden komplett, keine Fehler, keine Zeitüberschreitungen.
- Doppeltipps: 20 von 20 bzw. 60 von 60 mit `ALREADY_PENDING` abgewiesen.
- Fan-out (Senden bis alle Spieler des Raums den neuen Stand haben) ist praktisch gleich der ACK-Latenz, weil der
  Server den Zustand vor der Bestätigung sendet.
- Die p95-Werte stammen aus den Spitzen, in denen alle Spieler gleichzeitig handeln (Teamwahl und Bereit in der Lobby,
  `thinking.done` und Teamlisten in der Überlegungszeit). Spielzüge selbst blieben niedrig: bei 10 × 8 `bid.place`
  p95 19,7 ms, `proof.submit` p95 25,8 ms, `proof.judge` p95 34,8 ms; bei 30 × 8 `bid.place` p95 33,3 ms / p99
  135,0 ms, `proof.submit` p95 29,9 ms, `proof.judge` p95 40,2 ms. Langsamstes Kommando war jeweils
  `player.chooseTeam` (p95 127,4 ms bzw. 525,4 ms).
- 10 × 8 lief mit weniger als einem CPU-Kern für den Server und 20 DB-Verbindungen (Pool-Maximum) ohne Engpass. Bei
  30 × 8 stieg die Teamlisten-Latenz unter dem gleichzeitigen Ansturm auf p95 0,5 s; das bleibt für eine Party-Runde
  unkritisch, ist aber der erste Punkt, an dem Last sichtbar wird.
- Rohdaten: `scripts/load/results/2026-12-05T00-11-05-838Z-10x8.json` und `…-00-11-48-120Z-30x8.json` (nicht im Git).

## Verifikation

Nach allen Fixes (Stand `d6e6a79` plus diese Dokumentation): `pnpm typecheck`, `pnpm lint` und `pnpm format:check`
grün, `pnpm test` 72 Testdateien / 968 Tests grün. Die neuen Tests waren vor ihrem Fix jeweils rot (F1: 200 statt
403/404, F2: zweiter Versuch angenommen, F3: Token im Log, F4 und F5: 500 statt 204 bzw. 400). E2E (`pnpm e2e`) lief
in Teil A nicht; das ist Teil des Gesamtlaufs in Teil C.
