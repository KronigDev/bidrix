# Datenbankmodell

Bidrix speichert alles in PostgreSQL (Version 19 im Compose-Stack). Das Schema ist in Drizzle definiert
(`apps/server/src/db/schema.ts`); die daraus erzeugten SQL-Migrationen liegen versioniert unter
`apps/server/drizzle/`. Alle Anwendungstabellen liegen im Schema `bidrix`, das Migrationsjournal von Drizzle im
Schema `drizzle`.

## Rollen und Rechte

| Rolle          | Verwendet von                                 | Rechte                                                                                                                                          |
| -------------- | --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `postgres`     | Backup, Restore, Probe-Restore (im Container) | Bootstrap-Superuser des Images; nie von App oder Migration verwendet                                                                            |
| `bidrix_owner` | `bidrix-migrate`                              | Eigentümer der Datenbank, **kein Superuser** (`NOSUPERUSER NOCREATEDB NOCREATEROLE`); Restore legt Objekte als `bidrix_owner` an                |
| `bidrix_app`   | `bidrix-app` zur Laufzeit                     | `USAGE` auf Schema `bidrix`, `SELECT/INSERT/UPDATE/DELETE` auf Tabellen, Sequenzen lesen; kein `CREATE`, `CONNECT` nur auf die eigene Datenbank |

`bidrix_owner` und `bidrix_app` legt `docker/postgres-init/10-roles.sh` beim ersten Start des Volumes an, macht
`bidrix_owner` zum Eigentümer der Datenbank und entzieht `PUBLIC` das Verbindungsrecht. Die Tabellenrechte vergibt
jeder Migrationslauf neu (`apps/server/src/db/migrate.ts`), auch für künftig angelegte Tabellen
(`ALTER DEFAULT PRIVILEGES`).

Das Schema entsteht aus einer einzigen Migration (`apps/server/drizzle/0000_init.sql`); Bidrix 0.1.0 hat keine
Vorgängerversionen, deren Datenbanken migriert werden müssten.

## Tabellen

Gemeinsame Konventionen: Primärschlüssel `id uuid` mit `gen_random_uuid()` (Ausnahmen genannt), Zeitstempel als
`timestamptz`, Tokens nur als SHA-256-Hash (`bytea`), Fremdschlüssel mit ausdrücklichem `ON DELETE`.

### Konten und Sitzungen

| Tabelle        | Inhalt                                                               | Wichtige Constraints und Indizes                                                                                                           |
| -------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `users`        | Konten mit Argon2id-Hash, Rolle, Sperre, Pflicht zum Passwortwechsel | eindeutig `username_lower`; CHECK `role in ('admin','moderator')`; CHECK `username_lower = lower(username)`                                |
| `sessions`     | Anmeldesitzungen; PK ist der Token-Hash                              | eindeutig `id`; FK `user_id` → `users` (CASCADE); Index auf `user_id`, `expires_at`                                                        |
| `setup_tokens` | Einmaliges Setup-Token (Hash, Ablauf, Verbrauch)                     | PK `token_hash`                                                                                                                            |
| `api_tokens`   | Persönliche API-Tokens (`bxp_…`)                                     | eindeutig `token_hash`; FK `user_id` → `users` (CASCADE); CHECK `scopes <@ {question-sets:read, question-sets:write}`; Index auf `user_id` |

### Fragensets

| Tabelle                 | Inhalt                                                                                              | Wichtige Constraints und Indizes                                                                                                                                                                                               |
| ----------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `question_sets`         | Metadaten, Eigentümer (bei mitgelieferten Sets leer), Sichtbarkeit, Status, `seed_key`, `seed_hash` | FK `owner_id` → `users` (SET NULL); eindeutig `seed_key`; CHECKs für `difficulty`, `language` (`de`, `en`), `visibility` (`private`, `instance`), `status` (`draft`, `published`, `archived`)                                  |
| `questions`             | Fragen des aktuellen Bearbeitungsstands mit Position, Überlegungszeit, `ordered`, Hinweisen, Quelle | FK `set_id` (CASCADE); eindeutig `(set_id, position)`; CHECK `thinking_seconds` leer oder 30–1800 s. `inherit_thinking = true` heißt: Frage übernimmt die Raumeinstellung; sonst gilt `thinking_seconds` (`null` = unbegrenzt) |
| `answers`               | Lösungen mit Position, optional Rang und `points` (nur gespeichert/exportiert, im Spiel ungenutzt)  | FK `question_id` (CASCADE); eindeutig `(question_id, position)`; CHECK Punkte 1–100, Rang 1–500                                                                                                                                |
| `answer_aliases`        | Alternative Schreibweisen                                                                           | FK `answer_id` (CASCADE); eindeutig `(answer_id, lower(alias))`                                                                                                                                                                |
| `question_set_versions` | Unveränderlicher JSONB-Snapshot je Veröffentlichung                                                 | FK `set_id` (CASCADE); eindeutig `(set_id, version_no)`                                                                                                                                                                        |
| `seed_tombstones`       | `seed_key` gelöschter mitgelieferter Sets mit Löschzeitpunkt                                        | PK `seed_key`                                                                                                                                                                                                                  |

Wer ein Set nicht bearbeiten darf (fremdes, instanzweit veröffentlichtes Set), sieht ausschließlich dessen neueste
veröffentlichte Version, nie die Arbeitskopie. Wird ein mitgeliefertes Set gelöscht, landet sein `seed_key` in
`seed_tombstones`; der Seed-Import beim Start überspringt diese Schlüssel. Zurückholen:
`DELETE FROM bidrix.seed_tombstones WHERE seed_key = '<dateiname ohne .json>';` und Bidrix neu starten.

`seed_hash` ist der SHA-256 des Inhalts (ohne IDs), den der Seed-Import zuletzt geschrieben hat. Ändert sich eine
mitgelieferte Datei, aktualisiert der Import beim Start das Set und veröffentlicht eine neue Version – aber nur,
solange die Arbeitskopie noch genau diesem Inhalt entspricht. Wer ein mitgeliefertes Set bearbeitet, koppelt es damit
vom Seed-Import ab. Sets aus der Zeit vor `seed_hash` gelten als unbearbeitet, solange sie nur die Seed-Version
haben und seitdem nicht gespeichert wurden.

Gespielt wird immer die neueste veröffentlichte Version eines Sets. Ein Spiel speichert seinen eigenen
Fragen-Snapshot im Spielzustand; spätere Änderungen am Set wirken sich auf laufende Spiele nicht aus.

### Räume und Spiele

| Tabelle              | Inhalt                                                                                                              | Wichtige Constraints und Indizes                                                                                                                                                                                                                                                                  |
| -------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rooms`              | Raum mit Code, Regie, Fragenset, Konfiguration (JSONB), PIN-Hash, Sperre, Status, Zuschauer- und Präsentationstoken | FK `host_user_id` (CASCADE), `question_set_id` (SET NULL); eindeutig `code` **nur für nicht geschlossene Räume** (partieller Index); eindeutig `spectator_token`, `display_token`; CHECK `status in ('open','playing','finished','closed')`                                                       |
| `room_teams`         | Teams eines Raums: Name, Farbe, Position                                                                            | FK `room_id` (CASCADE); eindeutig `(room_id, lower(name))` und `(room_id, position)`; `name` höchstens 40 Zeichen; CHECK Farbe aus `coral`, `azure`, `lime`, `violet`, `amber`, `teal`, `rose`, `slate`                                                                                           |
| `room_participants`  | Teilnehmer eines Raums mit Anzeigename, Avatar-Seed, Team, Art und Token-Hash                                       | FK `room_id` (CASCADE), `team_id` → `room_teams` (SET NULL); eindeutig `token_hash`; eindeutig `(room_id, lower(display_name))` für nicht entfernte Teilnehmer (partiell); CHECK `kind in ('device','host_managed')` und `token_hash` genau dann leer, wenn `kind = 'host_managed'` (Gastspieler) |
| `game_sessions`      | Spiel eines Raums: Spielzustand (JSONB), `version`, Status, verwendete Set-Version                                  | FK `room_id` (CASCADE), `question_set_version_id` (SET NULL); **höchstens ein aktives Spiel je Raum** (partieller eindeutiger Index); CHECK `version >= 0`, `status in ('active','finished','aborted')`                                                                                           |
| `game_events`        | Protokoll jeder ausgeführten Aktion: Version, `action_id`, Akteur, Kommando, Payload, Ergebnis                      | PK `bigserial`; FK `game_id` (CASCADE); **eindeutig `(game_id, action_id)`** (Idempotenz); CHECK `actor_type in ('host','player','system')`                                                                                                                                                       |
| `score_transactions` | Punktebuchungen je Seite (`side_id`: Team- bzw. Spieler-ID); der Punktestand ist ihre Summe                         | PK `bigserial`; FK `game_id` (CASCADE), `event_id` (SET NULL); CHECK `delta <> 0`, `reason in ('bid_success','bid_failure','adjust','undo','round_repeat')`; Index `(game_id, side_id)`                                                                                                           |
| `bids`               | Gebote und Pässe: Runde, Seite, Betrag (`null` = Pass), Quelle, Spieler                                             | PK `bigserial`; FK `game_id` (CASCADE); `side_id` ohne FK; CHECK `amount` leer oder 1–1000, `source in ('player','host')`; Index `(game_id, round_index)`                                                                                                                                         |
| `answer_attempts`    | Jeder Begriff im Beweis mit Seite, Text, Quelle und Urteil                                                          | FK `game_id` (CASCADE); CHECK `source in ('player','host')`, `verdict in ('pending','correct','wrong','duplicate')`; Index `(game_id, round_index)`                                                                                                                                               |
| `private_notes`      | Private Antwortliste je Spieler und Spiel (JSONB-Array)                                                             | PK `(participant_id, game_id)`; beide FK CASCADE; CHECK JSON-Array mit höchstens 200 Einträgen                                                                                                                                                                                                    |
| `team_notes`         | Teamliste je Team und Spiel (JSONB-Array mit `byPlayerId`) und `version`                                            | PK `(team_id, game_id)`; FK `team_id` → `room_teams` (CASCADE), `game_id` (CASCADE); CHECK JSON-Array mit höchstens 300 Einträgen, `version >= 0`                                                                                                                                                 |
| `game_history`       | Ergebnis abgeschlossener Spiele (Raumname, Set-Titel, Modus, Runden, Rangliste, Rundenverlauf)                      | FK `host_user_id` (SET NULL); Indizes auf `host_user_id`, `played_at`                                                                                                                                                                                                                             |

### Instanz

| Tabelle             | Inhalt                                                                                  | Constraints                                           |
| ------------------- | --------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `instance_settings` | Genau eine Zeile: überschriebene Instanzeinstellungen (JSONB), `last_heartbeat_at`      | CHECK `id = 1`                                        |
| `audit_log`         | Verwaltungsaktionen (z. B. Benutzer angelegt, Passwort zurückgesetzt, Raum geschlossen) | FK `actor_user_id` (SET NULL); Index auf `created_at` |

**`bids` ist ein Prüfprotokoll.** Für jedes Ereignis `bid.placed`, `bid.passed` und `bid.awarded` entsteht eine
Zeile. Ein `undo` löscht diese Zeilen nicht: Zurückgenommene Gebote bleiben in `bids` stehen, maßgeblich für den
Spielverlauf ist allein der Spielzustand (`game_sessions.state`) und die Gebotshistorie darin. Wer `bids` auswertet,
muss das berücksichtigen (z. B. über `game_events` mit `command = 'undo'`).

**`game_history`.** `mode` ist ein Textfeld ohne CHECK; geschrieben wird `config.teamMode` des Spiels, also `teams`
oder `solo`. `rounds` ist die Zahl der gezählten Runden (`roundsPlayed`; 0, wenn das Spiel vor dem ersten
`round.next` beendet wurde). `results` enthält die Rangliste der Seiten, `payload` den Rundenverlauf (Gebote,
Ergebnis, Punkte je Runde; Form siehe [api.md](api.md#spielhistorie)). `game_id` ist ein loser Verweis ohne FK.

## Konsistenz einer Spielaktion

Jede Aktion läuft in einer Transaktion: `SELECT … FOR UPDATE` auf die aktive Zeile in `game_sessions`, Prüfung auf
eine bereits gespeicherte `action_id`, Versionsprüfung, dann Schreiben von `game_sessions.state`/`version`,
`game_events`, `score_transactions`, `bids` und `answer_attempts`. Erst nach dem COMMIT werden Clients benachrichtigt. Ein
Integrationstest prüft, dass die Punktestände im Spielzustand der Summe der Buchungen entsprechen.

## Aufbewahrung

Der Server löscht stündlich (und beim Start) nach den Fristen der Instanzeinstellungen
(`apps/server/src/game/retention.ts`):

| Daten                                          | Frist                                                     |
| ---------------------------------------------- | --------------------------------------------------------- |
| `private_notes`, `team_notes` beendeter Spiele | `NOTES_RETENTION_HOURS` nach Spielende (Standard 1 h)     |
| `game_events` nicht mehr aktiver Spiele        | älter als `EVENTS_RETENTION_DAYS` (Standard 30 Tage)      |
| `game_history`                                 | `HISTORY_RETENTION_DAYS` (Standard 365 Tage)              |
| `sessions`                                     | nach Ablauf oder nach `SESSION_IDLE_HOURS` ohne Aktivität |
| `setup_tokens`                                 | nach Ablauf oder Verwendung                               |
| widerrufene oder abgelaufene `api_tokens`      | 30 Tage nach Widerruf bzw. Ablauf                         |
| geschlossene `rooms` (ohne aktives Spiel)      | `EVENTS_RETENTION_DAYS` nach dem Schließen (s. u.)        |

Ein geschlossener Raum wird mitsamt seinen Spieldaten gelöscht (Kaskade: `game_sessions`, `game_events`,
`score_transactions`, `bids`, `answer_attempts`, `private_notes`, `team_notes`, `room_participants`, `room_teams`). Dafür gilt dieselbe Frist wie für
Ereignisprotokolle, `EVENTS_RETENTION_DAYS` (bzw. der in der Verwaltung gesetzte Wert), gerechnet ab dem Schließen –
so bleiben Protokolle nie kürzer erhalten als eingestellt. `game_history` hat keinen Fremdschlüssel auf den Raum und
folgt allein `HISTORY_RETENTION_DAYS`.

## Migrationen

Migrationen erzeugt [drizzle-kit](https://orm.drizzle.team/docs/kit-overview) aus dem Schema; ausgeführt werden sie
vom Server-Code mit dem Drizzle-Migrator.

### Neue Migration erstellen

```sh
# 1. Schema ändern: apps/server/src/db/schema.ts
# 2. SQL-Migration erzeugen (keine Datenbank nötig):
pnpm --filter @bidrix/server exec drizzle-kit generate --name <kurzer_name>
# 3. Ergebnis prüfen und committen: apps/server/drizzle/<nnnn>_<name>.sql und apps/server/drizzle/meta/*
```

Regeln:

- Bereits veröffentlichte Migrationen nie ändern; Korrekturen sind eine neue Migration.
- Jede Migration läuft in einer Transaktion. Daten so migrieren, dass ältere Backups nach dem Einspielen
  hochmigriert werden können (`restore.sh` startet danach `bidrix-migrate`).
- Die Runtime-Rolle braucht keine Anpassung: Rechte auf neue Tabellen vergibt der Migrationslauf.
- Integrationstests (`pnpm test`) laufen gegen ein frisch migriertes PostgreSQL in Testcontainers.

### Migrationen ausführen

- **Docker Compose:** automatisch vor jedem Start der App durch den Dienst `bidrix-migrate`
  (`node src/migrate-cli.ts` mit `MIGRATION_DATABASE_URL` und `DB_RUNTIME_ROLE`). Die App startet erst, wenn er mit
  Exit 0 endet.
- **Manuell / Entwicklung:**

  ```sh
  MIGRATION_DATABASE_URL=postgres://bidrix_owner:<passwort>@127.0.0.1:55433/bidrix \
  DB_RUNTIME_ROLE=bidrix_app node apps/server/src/migrate-cli.ts
  ```

Ein Lauf ist idempotent: bereits angewendete Migrationen werden übersprungen, Rechte erneut gesetzt und die Zeile in
`instance_settings` angelegt, falls sie fehlt.

## Backup und Wiederherstellung

`scripts/ops/backup.sh` erstellt Dumps im Custom-Format (`pg_dump --format=custom`) mit Prüfsumme;
`scripts/ops/restore.sh` ersetzt die Datenbank in einer Transaktion und migriert danach. Verfahren, Aufbewahrung und
Wiederherstellungs-Drill: [operations.md](operations.md#backup-und-wiederherstellung).
