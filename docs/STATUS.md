# Bidrix – Stand

Fortlaufender Stand, Entscheidungen und Testresultate (siehe `AGENTS.md`). Es steht hier nur, was tatsächlich
ausgeführt wurde.

## Aktueller Stand (2026-12-05)

Version 0.1.0, unveröffentlicht. Kein Remote, nichts gepusht, kein Release-Image. Umgesetzt sind Bietformat, Team- und
Einzelmodus, Teamlisten, neue Oberfläche, 15 Fragensets und die Dokumentation (Tasks 1–23 des Plans
`docs/superpowers/plans/2026-12-04-bidrix.md`).

### Zuletzt ausgeführte Prüfungen

| Prüfung                                      | Datum         | Ergebnis                                                          |
| -------------------------------------------- | ------------- | ----------------------------------------------------------------- |
| `pnpm typecheck`                             | 2026-12-05    | grün                                                              |
| `pnpm lint`                                  | 2026-12-05    | grün                                                              |
| `pnpm test` (alle Vitest-Projekte, Docker)   | 2026-12-05    | 72 Testdateien, 963 Tests grün (zuletzt 82 s)                     |
| `pnpm format:check` (ganzes Repository)      | 2026-12-05    | grün („All matched files use Prettier code style!“)               |
| `pnpm e2e` Lauf D                            | 2026-12-04/05 | 17 von 17 grün (Chromium 11, Firefox 1, WebKit 5), 10,8 min       |
| `pnpm e2e` Lauf E                            | 2026-12-04/05 | 17 von 17 grün, 10,7 min, direkt nach Lauf D, ohne Wiederholungen |
| Ops-Drill (Parallelbetrieb, Backup, Restore) | 2026-12-04    | bestanden, siehe unten                                            |

Die E2E-Läufe D und E stammen aus Task 22 (Lauf C davor: 16 grün, 1 WebKit-Flake, danach behoben). Für diese
Dokumentation wurde E2E nicht erneut ausgeführt.

### Offen

- **Task 24:** Lasttest (`pnpm load`) und Schlussprüfungen (Sicherheit, Barrierefreiheit, Gesamt-Review) stehen aus.
  Es gibt deshalb noch keine Leistungszahlen für Bidrix.
- Marken- und Namensprüfung für „Bidrix“ (Eigentümer, siehe [publishing.md](publishing.md)).
- Bekannte Einschränkungen: Präsentation und Zuschauer-Ansicht kündigen in der Auflösung aufgedeckte Lösungen nicht
  für Screenreader an; `points` je Antwort ist ohne Wirkung; die Grenzen von `eventsFor`
  ([ARCHITECTURE.md](../ARCHITECTURE.md#bekannte-grenzen)). Laut Review von Task 18 zurückgestellt und seither nicht
  erneut geprüft: die Reihenfolge im Raster der Zuschauer-Ansicht.
- Behoben in Task 23: Die Zeitansage der Bühne („Noch 1 Sekunde/n“) ist jetzt pluralisiert (Test in
  `apps/web/test/i18n.test.ts`).
- Die Beobachtung aus dem Ops-Drill (`game_history.rounds` = 0, wenn das Spiel aus dem Zwischenstand der ersten Runde
  beendet wird) ist dokumentiert ([api.md](api.md#spielhistorie)); `rounds` zählt `roundsPlayed`.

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

Beobachtung (nicht Teil dieses Tasks): Die Spalte `game_history.rounds` (in `/api/history` als `rounds`) zeigt `0`,
obwohl der Payload die gespielte Runde enthält – `roundsPlayed` zählt offenbar erst mit `round.next`. Wird das Spiel
aus der Rangliste der ersten Runde beendet, steht dort 0.

Tests nach den Änderungen: `vitest run scripts/ops` → 22 Tests grün; `pnpm lint` grün.
