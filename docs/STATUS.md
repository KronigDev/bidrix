# Bidrix – Stand

Fortlaufender Stand, Entscheidungen und Testresultate (siehe `AGENTS.md`). Es steht hier nur, was tatsächlich
ausgeführt wurde.

## Aktueller Stand (2026-12-05)

Version 0.1.0 (noch kein Release). Öffentliches Repository: https://github.com/KronigDev/bidrix (seit 2026-12-05), kein Release-Image. Umgesetzt sind Bietformat, Team- und
Einzelmodus, Teamlisten, neue Oberfläche, 15 Fragensets und die Dokumentation (Tasks 1–23 des Plans
`docs/superpowers/plans/2026-12-04-bidrix.md`). Task 24 (Abschluss): Sicherheitsreview und Lasttest
([security-review.md](security-review.md)), Design- und Barrierefreiheitsreview ([design-review.md](design-review.md))
und der Gesamtlauf ([FINAL_REPORT.md](FINAL_REPORT.md)) sind erledigt. Der abschließende Gesamt-Review mit frischem
Reviewer ergab „Ready with fixes“; die Befunde sind behoben
([FINAL_REPORT.md](FINAL_REPORT.md#abschluss-review), Code-Fix `f240c07`). Der Re-Review der Fixes war ohne Befund; danach wurde `dev` lokal nach `main` gemergt und beide Branches wurden gepusht.

### Zuletzt ausgeführte Prüfungen

Gesamtlauf am 2026-12-05 (Details und Befehle in [FINAL_REPORT.md](FINAL_REPORT.md#verifikation)):

| Prüfung                                         | Ergebnis                                                                                                                           |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm typecheck`                                | grün                                                                                                                               |
| `pnpm lint`                                     | grün                                                                                                                               |
| `pnpm format:check`                             | grün                                                                                                                               |
| `pnpm test` (alle Vitest-Projekte, Docker)      | 73 Testdateien, 977 Tests grün (91 s)                                                                                              |
| `pnpm e2e` (Chromium, Firefox, WebKit)          | 17 von 17 grün (Chromium 11, Firefox 1, WebKit 5), 11,2 min, ohne Wiederholungen, kein Flake                                       |
| Produktionsstack (`docker compose -p bidrix …`) | Image gebaut, `up --wait` healthy, Smoke-Test (Health, Ready, Startseite, Setup, Login, Raum, Regie- und Spieler-Socket) bestanden |
| `scripts/ops/backup.sh` + `verify-backup.sh`    | Backup 507 873 Bytes, Probe-Restore OK; danach `down -v`, `docker ps -a` unverändert                                               |

Nach den Fixes aus dem Abschluss-Review (2026-12-05): `pnpm typecheck`, `pnpm lint`, `pnpm format:check` grün;
`pnpm test` 73 Testdateien, 983 Tests grün; E2E Chromium `game.spec.ts` + `solo.spec.ts` 2 von 2 grün (Firefox und
WebKit nicht erneut).

Weitere Läufe: Sicherheitsreview und Lasttest (10 × 8 und 30 × 8, 0 Fehler) in
[security-review.md](security-review.md); Screenshots, axe, Tastatur und Kontraste in
[design-review.md](design-review.md); Ops-Drill mit Parallelbetrieb und Restore unten. Frühere E2E-Läufe aus Task 22:
Lauf C 16 grün und 1 WebKit-Flake (danach behoben), Läufe D und E je 17 von 17.

### Offen

- Marken- und Namensprüfung für „Bidrix“, Bestätigung von Rechteinhaber und Git-Identität (Eigentümer, siehe
  [publishing.md](publishing.md)). Veröffentlichen nur mit ausdrücklicher Zustimmung des Eigentümers.
- Nicht geprüft: Betrieb auf einem Linux-Host (nur Docker Desktop unter Windows), Betrieb hinter einem echten Reverse
  Proxy mit HTTPS, Offline-Transport des Images; GitHub-Workflows liefen mangels Remote nie (Deploy zusätzlich nur mit
  `BIDRIX_DEPLOY=true`).
- Bekannte Einschränkungen: In Firefox wachsen die Textfelder im Fragenset-Editor nicht mit (`field-sizing`);
  Präsentation und Zuschauer-Ansicht kündigen in der Auflösung aufgedeckte Lösungen nicht für Screenreader an;
  `points` je Antwort ist ohne Wirkung; die Grenzen von `eventsFor`
  ([ARCHITECTURE.md](../ARCHITECTURE.md#bekannte-grenzen)). Vollständige Liste:
  [FINAL_REPORT.md](FINAL_REPORT.md#bekannte-einschränkungen-und-offene-punkte).
- Erledigt in Task 24: die Reihenfolge im Raster der Zuschauer-Ansicht wurde geprüft und bleibt
  ([design-review.md](design-review.md)).
- Die Beobachtung aus dem Ops-Drill (`game_history.rounds` = 0 beim Ende aus dem Zwischenstand der ersten Runde) ist
  behoben (`ae575cc`); `rounds` ist nur noch 0, wenn das Spiel vor der ersten gewerteten Runde endet
  ([api.md](api.md#spielhistorie)).

## Ops-Drill 2026-12-04

Host: Windows 11 mit Docker Desktop, Skripte in Git Bash. Geheimnisse: Wegwerfwerte aus `openssl rand -hex 32`, nur als
Umgebungsvariablen der Shell gesetzt (keine `.env` im Repository angelegt). Admin-Passwort: Wegwerfwert.

Auf dem Host lief bereits ein fremder Container `destiny-postgres` (Host-Port 5432); er wurde weder angesprochen noch
verändert und lief vorher wie nachher (`Up 21 hours`).

### 1. Parallelbetrieb mit Listrix

Listrix wurde aus seinem Verzeichnis nur lesend gestartet – mit dem vorhandenen Image `listrix:local`, seinen
committeten Standardwerten und Geheimnissen ausschließlich per Umgebungsvariablen. `git status` im Listrix-Verzeichnis
war vorher und nachher leer.

```sh
# im Listrix-Verzeichnis, LISTRIX_DB_*_PASSWORD und LISTRIX_PUBLIC_ORIGIN als Umgebungsvariablen
docker compose -p listrix up -d --no-build --wait
# im Bidrix-Verzeichnis, BIDRIX_DB_*_PASSWORD und BIDRIX_PUBLIC_ORIGIN=http://localhost:8090 als Umgebungsvariablen
docker compose -p bidrix up -d --build --wait            # Exit 0
```

`docker ps` nur mit Listrix:

```text
listrix-listrix-app-1   Up 6 seconds (healthy)      0.0.0.0:8080->8080/tcp
listrix-listrix-db-1    Up 13 seconds (healthy)     5432/tcp
destiny-postgres        Up 21 hours                 0.0.0.0:5432->5432/tcp
```

`docker ps` mit beiden Stacks:

```text
bidrix-app              Up 10 seconds (healthy)     0.0.0.0:8090->8080/tcp
bidrix-db               Up 16 seconds (healthy)     5432/tcp
listrix-listrix-app-1   Up About a minute (healthy) 0.0.0.0:8080->8080/tcp
listrix-listrix-db-1    Up About a minute (healthy) 5432/tcp
destiny-postgres        Up 21 hours                 0.0.0.0:5432->5432/tcp
```

Volumes `bidrix-db-data`, `bidrix-data` neben `listrix_listrix-db-data`, `listrix_listrix-data`; Netze
`bidrix_backend`, `bidrix_frontend` neben `listrix_backend`, `listrix_frontend`. Keine Datenbank mit Host-Port.
`curl http://localhost:8090/api/ready` → `{"status":"ready"}`, `curl http://localhost:8080/api/ready` →
`{"status":"ready"}`. Die Listrix-Container liefen während des gesamten Drills ununterbrochen weiter (keine Neustarts).

Image-Prüfung `bidrix-app`: `uid=1000(node)`, Root-Dateisystem schreibgeschützt, `CapDrop=[ALL]`, kein `npm`/`npx`,
keine Dev-Pakete (vitest, vite, eslint, typescript, playwright) in `node_modules`, 10 lokale `woff2`-Dateien, keine
Verweise auf Google Fonts/jsDelivr/unpkg/cdnjs im gebauten Frontend.

### 2. Daten anlegen

App-Log beim ersten Start: `Setup-Token: … (60 Minuten gültig, auch in /data/setup-token.txt)` und
`shipped question sets imported or updated` mit `imported: 15`.

Skript (Node + `scripts/load/client.ts`, HTTP und Socket.IO wie der Browser): `POST /api/setup` mit dem Token aus
`/data/setup-token.txt` → Admin `drilladmin`; Login; Raum „Ops-Drill“ mit dem Set „Große Listen: Wissenschaft“;
zwei Spieler über `POST /api/join/{code}` und Socket; Regie-Socket: `game.start` → `{"ok":true,"version":3}`,
Phase `round_prep`; `game.end` (mit `expectedVersion`) → `{"ok":true,"version":4}`, Phase `finished`.
Es wurde also ein minimales Spiel ohne gespielte Runde beendet (Ergebnis 0:0), keine vollständige Partie.
`GET /api/history` → 1 Eintrag „Ops-Drill / Große Listen: Wissenschaft / 2026-12-04T20:54:18.106Z“.

Zeilen in der Datenbank:

```text
users | 1   question_sets | 15   rooms | 1   game_sessions | 1   game_history | 1   game_events | 4
```

### 3. Backup

```sh
BACKUP_DIR=<scratch>/backups bash scripts/ops/backup.sh
# Sichere Datenbank nach …/bidrix-20261204T205426Z.dump …
# Backup fertig (508709 Bytes).
bash scripts/ops/verify-backup.sh <scratch>/backups/bidrix-20261204T205426Z.dump
# bidrix.game_history | 1, bidrix.game_sessions | 1, bidrix.question_sets | 15, bidrix.rooms | 1, bidrix.users | 1
# Backup OK: …/bidrix-20261204T205426Z.dump
```

### 4. Datenverlust simulieren

```sh
docker compose -p bidrix down
docker volume rm bidrix-db-data          # Label com.docker.compose.project=bidrix geprüft
docker compose -p bidrix up -d --wait    # bidrix-db und bidrix-app healthy
```

Danach: `users | 0`, `question_sets | 15` (neu geseedet), `rooms | 0`, `game_sessions | 0`, `game_history | 0`,
`game_events | 0`.

### 5. Restore

```sh
bash scripts/ops/restore.sh <dump> </dev/null
# Fehler: Keine Bestätigung: ohne Terminal ist --confirm bidrix erforderlich.   (Exit 1, nichts verändert)
BACKUP_DIR=<scratch>/backups bash scripts/ops/restore.sh <dump> --confirm bidrix
# Sicherheitsbackup des aktuellen Zustands … → pre-restore/bidrix-20261204T205522Z.dump
# Stoppe bidrix-app … / Lege Datenbank "bidrix" neu an … / Spiele Backup ein … / Migrationen auf aktuellen Stand …
# Starte bidrix-app … / Wiederherstellung abgeschlossen.   (Exit 0)
```

Zeilen danach: `users | 1`, `question_sets | 15`, `rooms | 1`, `game_sessions | 1`, `game_history | 1`,
`game_events | 4` – identisch mit dem Stand vor dem Backup.

Prüfung über die API nach dem Restore: `/api/ready` → ready; Login `drilladmin` →
`{"user":{…,"username":"drilladmin","role":"admin",…}}`; 15 veröffentlichte Sets; Raum „Ops-Drill“ mit Status
`finished`; Historie: 1 Eintrag „Ops-Drill / Große Listen: Wissenschaft / 2026-12-04T20:54:18.106Z“.

### 6. Aufräumen

```sh
docker compose -p listrix down -v   # Listrix-Volumes und -Netze entfernt (existierten vor dem Drill nicht)
docker compose -p bidrix down -v    # Bidrix-Stack gestoppt, Volumes bidrix-db-data und bidrix-data entfernt
```

Liste aller Container (`docker ps -a`) vorher und nachher identisch; danach läuft nur `destiny-postgres`. Kein
Bidrix- oder Listrix-Volume bzw. -Netz bleibt zurück. Das Image `bidrix:local` bleibt lokal erhalten.

### 7. Tests

`npx -y pnpm@12.26.0 exec vitest run scripts/ops` → 20 Tests grün (Backup/Restore gegen echtes PostgreSQL plus
statische Prüfungen von Compose, Dockerfile, `.env.example` und Skripten).

### Nachtrag: Restore nach `docker compose down` (dokumentierter Pfad bei Datenbankverlust)

Befund aus dem Review: `restore.sh`/`restore.ps1` endeten mit `docker compose start bidrix-app`, was nach
`docker compose down` scheitert (kein Container). Beide Skripte verwenden jetzt `docker compose up -d --wait bidrix-app`
(startet `bidrix-migrate` als Abhängigkeit, idempotent). Außerdem liest `10-roles.sh` die Passwörter jetzt per
`\getenv`; der Drill lief mit diesem Init-Skript auf einem frischen Volume (App meldet sich per SCRAM als `bidrix_app` an
→ healthy).

Diesmal ohne Listrix (der Parallelbetrieb ist oben nachgewiesen); `destiny-postgres` unberührt.

1. Frischer Stack: `docker compose -p bidrix up -d --build --wait` → `bidrix-app`, `bidrix-db` healthy; DB-Log:
   `Rollen bidrix_owner (Owner, kein Superuser) und bidrix_app (Runtime) angelegt.`
2. Spiel mit einer **echten Runde** über Socket.IO (Regie, zwei Spieler, Seiten „Team 1“, „Team 2“):
   `game.start` → `round.intro` → `thinking.start` → `thinking.end` (Phase `bidding`) → `bid.place` 2 für Team 1 →
   `bidding.close` (Phase `proving`) → 2× `proof.record` mit richtigen Antworten (Beweis erfüllt, Phase
   `round_resolution`) → `standings.show` → `game.end` (Phase `finished`). Historie: Team 1 Platz 1 mit 2 Punkten,
   Team 2 mit 0; `payload.rounds` enthält 1 Runde (`bid: 2`, `result: success`, `correct: 2`).
   Zeilen: `users 1, question_sets 15, rooms 1, game_sessions 1, game_history 1, game_events 12`.
3. `BACKUP_DIR=<scratch>/backups2 bash scripts/ops/backup.sh` → `bidrix-20261204T211110Z.dump` (510463 Bytes), Exit 0.
4. Wie in „Nach Datenbankverlust“ beschrieben:

   ```sh
   docker compose -p bidrix down
   docker volume rm bidrix-db-data
   docker compose -p bidrix up -d --wait bidrix-db        # nur bidrix-db läuft, kein bidrix-app-Container
   bash scripts/ops/restore.sh <dump> --confirm bidrix --no-safety-backup
   # Stoppe bidrix-app … / Lege Datenbank "bidrix" neu an … / Spiele Backup ein …
   # Migrationen und Start von bidrix-app … (bidrix-migrate Exited, bidrix-app Healthy)
   # Wiederherstellung abgeschlossen.   (Exit 0)
   ```

5. Danach `bidrix-app` healthy auf 8090; Zeilen identisch mit Schritt 2 (inklusive 1 Runde im Historien-Payload);
   API: Login `drilladmin` (admin), 15 Sets, Raum „Ops-Drill“ `finished`, Historie 1 Eintrag.
6. `docker compose -p bidrix down -v`; Containerliste vorher/nachher identisch, keine Bidrix-Volumes/-Netze übrig.

Beobachtung (nicht Teil dieses Tasks): Die Spalte `game_history.rounds` (in `/api/history` als `rounds`) zeigte `0`,
obwohl der Payload die gespielte Runde enthielt – `roundsPlayed` zählte erst mit `round.next`. **Behoben** in
`ae575cc` (Ende aus dem Zwischenstand zählt die Runde; Test „ending from standings after one played round counts it
in the history“ in `apps/server/test/game-service.test.ts`).

Tests nach den Änderungen: `vitest run scripts/ops` → 22 Tests grün; `pnpm lint` grün.
