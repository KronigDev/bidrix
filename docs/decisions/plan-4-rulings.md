# Plan 4 (Betrieb) – Entscheidungen

> **Herkunft:** Diese Datei stammt aus Listrix und wurde beim Fork übernommen; dabei wurden nur Namen ersetzt
> (Listrix → Bidrix, `@listrix/…` → `@bidrix/…`), der Inhalt ist der von Listrix. Die Rulings gelten für die
> gemeinsame Infrastruktur (Konten, Sitzungen, Fragensets, Datenbankrollen, Betrieb) weiter. Überholt sind Aussagen zu
> Spielmodi, Antwortzeiten, Antwortpunkten und der Antwortphase sowie zu Marke und Design (z. B. die Schrift
> Unbounded, Farben und Wortmarke von Listrix; Bidrix: [BRAND.md](../../BRAND.md), [DESIGN.md](../../DESIGN.md)) – maßgeblich sind
> [bidrix-rulings.md](bidrix-rulings.md) und die Spezifikation vom 2026-12-04.

Jede Zeile: Entscheidung — Grund — Kosten, falls falsch.

- Node `26.14.0-alpine3.24`, PostgreSQL `19.0-alpine3.24`, per Tag+Digest gepinnt — geprüft mit `docker pull`/`imagetools inspect` — je eine Zeile zu ändern (`docs/operations.md`).
- Dockerfile unter `docker/Dockerfile` — Repo-Layout laut Auftrag §3 — `docker build -f docker/Dockerfile` nötig (CI/Doku tun das).
- Server läuft TypeScript direkt; Image behält pnpm-Workspace-Layout (gefiltertes `--prod`), kein `pnpm deploy` — Node führt kein TS aus `node_modules` aus — etwas größeres Image (72,5 MB komprimiert).
- `pnpm install` in Image/CI mit `--config.strict-dep-builds=false` — pnpm 12 bricht sonst bei esbuild/protobufjs/ssh2/cpu-features ab — braucht eine Abhängigkeit doch ihr Install-Skript, bricht der Build leise; sauberer wäre eine Allow-List in `pnpm-workspace.yaml`.
- Migrationen als One-Shot-Dienst `bidrix-migrate` (Owner-Rechte), App wartet darauf — Rechtetrennung §5 — keine.
- Init-Skript (`10-roles.sh`) legt `bidrix_owner` (ohne Superuser) und `bidrix_app` an, entzieht PUBLIC CONNECT; läuft nur beim ersten Start des Volumes — Modell des offiziellen Images — Passwortwechsel später per `ALTER ROLE` (dokumentiert).
- DB-Passwörter hex (`openssl rand -hex 32`) — stehen in `DATABASE_URL` — Sonderzeichen führen zu Verbindungsfehlern.
- ~~`bidrix_owner` bleibt Superuser des Containers~~ — abgelöst in `37611b3`: eigener Bootstrap-Superuser `postgres`
  (`BIDRIX_DB_SUPERUSER_PASSWORD`) nur für Init und Betriebsskripte im Container; `bidrix_owner` ist Eigentümer der
  DB ohne `SUPERUSER/CREATEDB/CREATEROLE`; Restore legt Objekte per `pg_restore --role=bidrix_owner` an — verifiziert
  mit `docker compose up -d --build --wait` (migrate exit 0, App healthy, `/api/ready` 200, `rolsuper = f`) sowie
  Backup/Probe-Restore/Restore (sh und ps1) gegen diesen Stack — Kosten: eine Pflichtvariable mehr. Eine Umzugsanleitung
  für ältere Volumes entfällt, weil vor dieser Änderung keine Version veröffentlicht wurde.
- Härtung: App/Migrate read-only, `cap_drop: ALL`, `no-new-privileges`, tmpfs `/tmp` 64 MB, Speicherlimits; DB nur nötige Capabilities; Backend-Netz `internal`, kein DB-Port — keine beobachtet.
- App-Port bindet standardmäßig `0.0.0.0` (`BIDRIX_BIND`/`BIDRIX_PORT`) — LAN-Hauptfall — kein IPv6 per Default.
- Restore: DB drop/create, dann `pg_restore --single-transaction --exit-on-error --no-owner` — `--clean` hinterlässt neuere Objekte — schlägt `pg_restore` fehl, ist die DB leer (Sicherheits-Backup existiert immer).
- Restore-Schutz: Prüfsumme + `pg_restore --list`, DB-Name als Bestätigung, Sicherheits-Backup `backups/pre-restore/`, danach Migration — Auftrag §29.
- Rotation nach Anzahl (`BACKUP_KEEP`, Standard 14) — deterministisch/testbar — Altersgrenze müsste ergänzt werden.
- PowerShell-Skripte via `docker compose cp`, nur ASCII — PS 5.1 zerstört Binär-Pipes/UTF-8 ohne BOM — Umlaute als ae/ue; kein `verify-backup.ps1`.
- Test-Hooks `BIDRIX_DB_EXEC`/`BIDRIX_COMPOSE` — Ops-Tests gegen `docker run`-Postgres ohne neue Abhängigkeiten — zwei zusätzliche Umgebungsvariablen.
- CI `ubuntu-24.04`, Node 24 + 26, inkl. `format:check`, Docker-Smoke mit Backup/Verify — nur ein echter Lauf validiert — erster Lauf evtl. rot.
- Release nur bei `v*.*.*`-Tags, amd64+arm64, `ghcr.io/<owner>/bidrix`, SBOM/Provenance, Actions auf Commit-SHAs gepinnt — falscher Pin bricht ersten Lauf.
- Healthcheck per `node -e fetch('/api/ready')` — kein curl im Image — Compose startet bei DB-Ausfall nicht neu.

Nacharbeit: Health- und Ready-Anfragen loggen erst ab `warn` (vorher alle 15 s im Info-Log);
`compose.dev.yaml` startet die Entwicklungsdatenbank mit demselben Init-Skript; `bidrix_owner` ist kein Superuser
mehr (`37611b3`). Die Workflows laufen auf GitHub (Ergebnis siehe Abschlussbericht) – gilt nur für Listrix
(Listrix-Abschlussbericht, nicht übernommen); die Bidrix-Workflows liefen mangels Remote nie.

- Ruling: Healthchecks per Routen-`logLevel: warn` statt eigenem Filter — Fastify-Bordmittel; ein Ausfall zeigt sich am
  Container-Status (`unhealthy`) — Kosten, falls falsch: Health-/Ready-Antworten (auch 503) fehlen bei
  `LOG_LEVEL=info` im Log.
