<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/logo-dark.svg">
    <img src="assets/brand/logo-light.svg" alt="Bidrix" width="320">
  </picture>
</p>

<p align="center"><strong>Wer bietet mehr?</strong></p>

# Bidrix

Bidrix ist eine selbst gehostete Multiplayer-Quizshow im Bietformat „Wer bietet mehr?“ – für Spieleabende,
Discord-Runden und Streams. Zu jeder Frage gibt es eine geheime Lösungsliste. Die Teams sammeln zuerst Begriffe,
bieten dann gegeneinander, wie viele sie nennen können, und wer am höchsten bietet, muss liefern: Drei falsche
Begriffe, und die Gegner kassieren die Punkte. Eine Moderatorin oder ein Moderator führt die Show über ein Regiepult;
eine Präsentationsansicht für Beamer oder OBS zeigt nur, was bereits öffentlich ist.

Bidrix läuft vollständig im eigenen Netz: ein Docker-Compose-Stack aus App und PostgreSQL, ohne externe Dienste,
CDNs, Telemetrie oder Lizenzserver. Der Quellcode steht unter der [MIT-Lizenz](LICENSE). Das Format ist von der
PietSmiet-Spielidee inspiriert; Bidrix ist ein unabhängiges Projekt ohne Verbindung zu PietSmiet (siehe
[NOTICE.md](NOTICE.md)).

## Inhalt

- [Funktionen](#funktionen)
- [Branding](#branding)
- [Architektur](#architektur)
- [Voraussetzungen](#voraussetzungen)
- [Installation mit Docker](#installation-mit-docker)
- [Konfiguration](#konfiguration)
- [Erster Administrator](#erster-administrator)
- [Reverse Proxy und HTTPS](#reverse-proxy-und-https)
- [Fragensets importieren](#fragensets-importieren)
- [Backup und Restore](#backup-und-restore)
- [Updates](#updates)
- [Fehlerbehebung](#fehlerbehebung)
- [Sicherheitskonzept](#sicherheitskonzept)
- [Bekannte Einschränkungen](#bekannte-einschränkungen)
- [Entwicklung](#entwicklung)
- [Weitere Dokumentation](#weitere-dokumentation)
- [Lizenz](#lizenz)

Screenshots liegen noch nicht im Repository; `node apps/web/scripts/screens.ts` erzeugt sie aus einer laufenden
Instanz (nach `pnpm --filter @bidrix/web build`).

## Funktionen

**Spiel**

- **Teammodus** (Standard; 2–8 Teams mit je bis zu 8 Mitgliedern, Spieler wählen ihr Team oder die Regie ordnet zu)
  oder **jeder für sich**. Teams dürfen leer sein: Die Regie kann ein ganzes Spiel ohne Spielergeräte führen, etwa
  mündlich auf Discord. Zusätzlich kann die Regie Gastspieler ohne Gerät anlegen (in beiden Modi, vor allem für den
  Einzelmodus).
- Ablauf je Runde: Vorbereitung → Einführung (Frage und Länge der Lösungsliste) → Überlegungszeit (Standard 300 s)
  mit privater Liste und gemeinsamer Teamliste → **Bieten** reihum (erhöhen oder passen) → **Beweisen** durch die
  Höchstbietenden → Auflösung → Zwischenstand. Regeln: [docs/rules.md](docs/rules.md).
- Wertung: Erfolg bringt dem Bieter sein Gebot; bei Misserfolg (standardmäßig drei Kreuze) erhalten die Gegner das
  Gebot (Einzelmodus: die Hälfte). Varianten für Eröffnung, Mindestgebot, Schrittweite, Obergrenze, Bietzeit,
  Beweiszeit, Kreuze, Doppelnennungen und Punkteverteilung; Stechrunde bei Gleichstand.
- Die Regie kann Gebote und Begriffe stellvertretend erfassen, einen Zuschlag erteilen („Team A zu 12“), Kreuze
  setzen und den Beweis jederzeit entscheiden.
- Fragen auswählen, ordnen und mischen beim Anlegen des Raums (mindestens eine Frage je Runde; gemischt wird beim
  Spielstart mit gespeichertem Seed). Details: [docs/rules.md](docs/rules.md#fragen-auswählen-und-mischen).
- Antworterkennung auf dem Server: Normalisierung, Umlaut-Faltung, Aliasse und unscharfe Vorschläge. Es wird nie
  automatisch gewertet – das Regiepult bestätigt jeden Begriff.
- Rückgängig machen (bis zu 50 Schritte; Grenzen in der [Zustandsmaschine](docs/game-state-machine.md#undo)), Pause,
  manuelle Punktekorrektur mit Begründung, Runde beenden, überspringen oder wiederholen.
- Nach einem Neustart des Servers werden laufende Spiele pausiert wiederhergestellt – mit Punkten, Geboten,
  aufgedeckten Antworten, Listen und Restzeit.

**Ansichten**

- **Regiepult** mit Teams und Spielern, Frage und Lösungen, Bietpult, Beweispult mit Eingang und Lösungssuche, Timer,
  Protokoll und Tastenkürzeln (`?` zeigt alle).
- **Spieler** (mobil zuerst): Beitritt per Raumcode, QR-Code oder Link, optional mit PIN; Teamwahl; private Liste und
  live synchronisierte Teamliste; bieten, passen und im Beweis Begriffe aus den Listen einreichen.
- **Präsentation** für Beamer und OBS (16:9) mit Gebotsleiter, Beweisstand und Kreuzen, mit URL-Optionen wie
  `?transparent=1`, `hide=players,timer`, `sound=1` und `scale=0.9`.
- **Zuschauer** über einen eigenen, widerrufbaren Link (pro Raum zuschaltbar).
- Oberfläche auf Deutsch und Englisch, helles und dunkles Theme, vollständig per Tastatur bedienbar.

**Inhalte und Verwaltung**

- 15 mitgelieferte Fragensets mit 124 Fragen und 15–58 Lösungen je Frage (Quellen:
  [docs/question-sources.md](docs/question-sources.md)).
- Eigene Fragensets mit Editor, Entwurf/Veröffentlichung, Versionen, Duplizieren, Archivieren, Import und Export
  als JSON oder CSV ([Format](docs/question-set-format.md)).
- **Mit KI erstellen:** kopierfertiger Prompt für einen Assistenten deiner Wahl und eine versionierte API mit
  persönlichen Tokens. Bidrix selbst ruft keine KI auf. Siehe [docs/ai-lists.md](docs/ai-lists.md).
- Spielhistorie, Benutzerverwaltung (Administrator, Moderator), Instanzeinstellungen, Systemübersicht.
- Automatische Löschfristen für private Listen und Teamlisten, Ereignisprotokolle, Spielergebnisse und abgelaufene Sitzungen.

## Branding

Logo, Icons und Farben liegen unter [`assets/brand/`](assets/brand/) und werden mit `pnpm brand` deterministisch
erzeugt (Kopie für die Web-App unter `apps/web/public/brand/`). Regeln für Einsatz, Farben und Schutzzonen:
[BRAND.md](BRAND.md). Das Designsystem der Oberfläche: [DESIGN.md](DESIGN.md). Die Wortmarke verwendet Bricolage Grotesque
ExtraBold (SIL Open Font License 1.1).

Bidrix ist ein unabhängiges Projekt und verwendet keine Logos, Assets oder Inhalte von PietSmiet oder anderen
Quizshows; „Wer bietet mehr?“ bezeichnet nur das Spielprinzip.

## Architektur

```
Browser (React-SPA)  ──HTTP /api──▶  bidrix-app (Node.js, Fastify + Socket.IO)  ──▶  bidrix-db (PostgreSQL 19)
                     ◀─WebSocket──   └─ @bidrix/game-engine (reine Spiellogik)
```

- **`apps/web`** – React-Single-Page-App (Vite, Tailwind CSS, Radix UI). Erhält Spielzustände nur über den Socket.
- **`apps/server`** – Fastify-HTTP-API, Socket.IO, Drizzle ORM, CLI. Liefert auch das gebaute Frontend aus.
- **`packages/game-engine`** – reine, deterministische Zustandsmaschine (`apply(state, command, ctx)`), ohne IO.
- **`packages/shared`** – Zod-Schemas, Protokoll, `TRANSITIONS`, Fehlercodes, Antwortnormalisierung.

Der Server ist autoritativ: Jede Spielaktion wird validiert, in einer Transaktion mit Zeilensperre angewendet und erst
nach dem COMMIT verteilt. Jede Rolle erhält nur ihre eigene Projektion des Spielzustands; verdeckte Lösungen
verlassen den Server nur zum Regiepult, Teamlisten nur zu den Mitgliedern des Teams. Details: [ARCHITECTURE.md](ARCHITECTURE.md),
[docs/game-state-machine.md](docs/game-state-machine.md), [docs/roles.md](docs/roles.md).

## Voraussetzungen

**Betrieb:** Linux-Host (amd64 oder arm64) mit Docker Engine ≥ 24 und Docker Compose ≥ 2.24, `openssl`, `git`, etwa
1 GB freier Arbeitsspeicher. Die Speicherlimits in `compose.yaml` sind standardmäßig 512 MB für die App und 1 GB für
die Datenbank.

**Entwicklung:** Node.js ≥ 24.11 (Container und CI nutzen Node 26), pnpm 12.26.0 (über `packageManager` gepinnt),
Docker für PostgreSQL in Tests.

## Installation mit Docker

```sh
git clone <repository-url> bidrix && cd bidrix   # Adresse des Repositorys, aus dem du Bidrix beziehst
cp .env.example .env && chmod 600 .env
# Datenbankpasswörter erzeugen (nur Hex-Zeichen, sie stehen in Datenbank-URLs):
sed -i "s/^BIDRIX_DB_SUPERUSER_PASSWORD=$/BIDRIX_DB_SUPERUSER_PASSWORD=$(openssl rand -hex 32)/" .env
sed -i "s/^BIDRIX_DB_OWNER_PASSWORD=$/BIDRIX_DB_OWNER_PASSWORD=$(openssl rand -hex 32)/" .env
sed -i "s/^BIDRIX_DB_APP_PASSWORD=$/BIDRIX_DB_APP_PASSWORD=$(openssl rand -hex 32)/" .env
# Adresse eintragen, unter der Browser Bidrix aufrufen, z. B. http://192.168.1.20:8090
"${EDITOR:-nano}" .env
docker compose up -d --build
```

Kontrolle:

```sh
docker compose ps                            # bidrix-app und bidrix-db: healthy, bidrix-migrate: exited (0)
curl -fsS http://localhost:8090/api/ready    # {"status":"ready"}
```

Der Stack besteht aus drei Diensten: `bidrix-db` (PostgreSQL ohne Host-Port im internen Netz), `bidrix-migrate`
(läuft vor jedem App-Start einmal und migriert mit Owner-Rechten) und `bidrix-app` (Port 8080, nur DML-Rechte).
Ausführlich, inklusive Härtung und Datenbankrollen: [docs/operations.md](docs/operations.md).

Statt lokal zu bauen kann ein veröffentlichtes Image verwendet werden: in `.env`
`BIDRIX_IMAGE=ghcr.io/<owner>/bidrix:<version>` setzen, dann `docker compose pull bidrix-app` und
`docker compose up -d --no-build`. Der Release-Workflow (`.github/workflows/release.yml`) baut bei einem Tag
`v*.*.*` ein Multi-Arch-Image (amd64, arm64) mit SBOM und Provenance-Attestierung. Bisher wurde kein Release
veröffentlicht; `<owner>` ist das GitHub-Konto, unter dem das Repository liegt.

## Konfiguration

`compose.yaml` liest `.env` nur zur Variablenersetzung und reicht jedem Dienst ausschließlich die Werte weiter, die er
braucht. Die kommentierte Vorlage ist [`.env.example`](.env.example).

### Variablen für Docker Compose (`.env`)

| Variable                       | Standard       | Bedeutung                                                                                                   |
| ------------------------------ | -------------- | ----------------------------------------------------------------------------------------------------------- |
| `BIDRIX_DB_SUPERUSER_PASSWORD` | – (Pflicht)    | Passwort des Bootstrap-Superusers `postgres` im DB-Container (Backup/Restore). Hex, z. B. 64 Zeichen.       |
| `BIDRIX_DB_OWNER_PASSWORD`     | – (Pflicht)    | Passwort von `bidrix_owner` (Eigentümer der Datenbank, kein Superuser; Migrationen). Hex, z. B. 64 Zeichen. |
| `BIDRIX_DB_APP_PASSWORD`       | – (Pflicht)    | Passwort von `bidrix_app` (Laufzeit). Hex, z. B. 64 Zeichen.                                                |
| `BIDRIX_PUBLIC_ORIGIN`         | – (Pflicht)    | Wird zu `PUBLIC_ORIGIN` der App (siehe unten).                                                              |
| `BIDRIX_PORT`                  | `8090`         | Host-Port der App.                                                                                          |
| `BIDRIX_BIND`                  | `0.0.0.0`      | Bind-Adresse auf dem Host; hinter einem Proxy auf demselben Host `127.0.0.1`.                               |
| `BIDRIX_IMAGE`                 | `bidrix:local` | Image der App, z. B. ein Release aus der GitHub Container Registry.                                         |
| `BIDRIX_APP_MEMORY_LIMIT`      | `512m`         | Speicherlimit der App.                                                                                      |
| `BIDRIX_DB_MEMORY_LIMIT`       | `1g`           | Speicherlimit der Datenbank.                                                                                |

Die Datenbankpasswörter werden beim allerersten Start in das Datenbank-Volume übernommen; spätere Änderungen siehe
[docs/operations.md](docs/operations.md#datenbankpasswörter-ändern).

### Variablen der App (`apps/server/src/config.ts`)

Ungültige Werte verhindern den Start; die Fehlermeldung nennt nur den Variablennamen, nie den Wert. Die mit
„Compose“ oder „Image“ markierten Werte setzt `compose.yaml` bzw. das Image selbst – in `.env` bleiben sie wirkungslos; die
übrigen lassen sich in `.env` setzen. Beim Betrieb mit Compose heißen die Stellschrauben in `.env`
`BIDRIX_PUBLIC_ORIGIN` (wird zu `PUBLIC_ORIGIN`), `BIDRIX_PORT` (Host-Port) und `BIDRIX_BIND` (Host-Adresse).

| Variable                 | Standard                                         | Bedeutung                                                                                                                                              |
| ------------------------ | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `PUBLIC_ORIGIN`          | – (Pflicht; Compose: aus `BIDRIX_PUBLIC_ORIGIN`) | Origin ohne Pfad, unter der Browser Bidrix aufrufen. Grundlage der Origin-, CSRF- und WebSocket-Prüfung; `https://` aktiviert Secure-Cookies und HSTS. |
| `DATABASE_URL`           | – (Pflicht, Compose)                             | Verbindung der App mit dem Runtime-Benutzer `bidrix_app`.                                                                                              |
| `MIGRATION_DATABASE_URL` | – (nur Migration, Compose)                       | Owner-Verbindung für `node src/migrate-cli.ts`.                                                                                                        |
| `DB_RUNTIME_ROLE`        | `bidrix_app` (Compose)                           | Rolle, der die Migration DML-Rechte gibt.                                                                                                              |
| `DB_POOL_MAX`            | `20`                                             | Höchstzahl gleichzeitiger Datenbankverbindungen der App (2–500). Muss unter `max_connections` von PostgreSQL (Standard 100) bleiben.                   |
| `PORT`                   | `8080` (Image)                                   | Port des Servers (im Container). Den Host-Port ändert `BIDRIX_PORT`.                                                                                   |
| `HOST`                   | `0.0.0.0` (Image)                                | Bind-Adresse des Servers im Container. Auf dem Host bestimmt `BIDRIX_BIND` die Adresse.                                                                |
| `TRUST_PROXY`            | `false`                                          | `X-Forwarded-*` auswerten: `false`, Anzahl Hops (z. B. `1`) oder kommagetrennte IPs/CIDRs. Nur hinter einem Reverse Proxy setzen.                      |
| `LOG_LEVEL`              | `info`                                           | `fatal`, `error`, `warn`, `info`, `debug`, `trace`, `silent`. Cookies, Authorization-Header, Passwörter, Tokens und PINs werden geschwärzt.            |
| `DATA_DIR`               | `./data` (Image: `/data`)                        | Ablage der Setup-Token-Datei.                                                                                                                          |
| `WEB_DIST_DIR`           | `apps/web/dist` im Checkout (Image)              | Gebautes Frontend, das der Server ausliefert.                                                                                                          |
| `CONTENT_DIR`            | `content/question-sets` im Checkout (Image)      | Mitgelieferte Fragensets.                                                                                                                              |
| `SEED_CONTENT`           | `true`                                           | Mitgelieferte Fragensets beim Start importieren (vorhandene werden nicht dupliziert, gelöschte nicht erneut angelegt).                                 |
| `SESSION_IDLE_HOURS`     | `12`                                             | Sitzung endet nach so vielen Stunden Inaktivität (1–720).                                                                                              |
| `SESSION_ABSOLUTE_DAYS`  | `14`                                             | Maximale Sitzungsdauer in Tagen (1–365).                                                                                                               |
| `NOTES_RETENTION_HOURS`  | `1`                                              | Private Listen und Teamlisten werden so viele Stunden nach Spielende gelöscht (0–8760, 0 = beim nächsten Lauf).                                        |
| `HISTORY_RETENTION_DAYS` | `365`                                            | Spielergebnisse in der Historie werden danach gelöscht (1–3650).                                                                                       |
| `EVENTS_RETENTION_DAYS`  | `30`                                             | Spiel-Ereignisprotokolle und geschlossene Räume samt Spieldaten werden danach gelöscht (1–3650).                                                       |
| `MAX_ROOMS`              | `50`                                             | Höchstzahl gleichzeitig offener Räume (1–10000).                                                                                                       |
| `MAX_PLAYERS_PER_ROOM`   | `12`                                             | Höchstzahl Spieler je Raum (2–64); begrenzt `maxPlayers` der Räume (Spielvorgabe 16).                                                                  |
| `AUTHOR_NAME`            | leer                                             | Autorangabe im Dialog „Über Bidrix“.                                                                                                                   |
| `AUTHOR_URL`             | leer                                             | Link der Autorangabe.                                                                                                                                  |
| `REPOSITORY_URL`         | `https://github.com/KronigDev/bidrix`            | Link zum Quellcode im Dialog „Über Bidrix“; leer = kein Link.                                                                                          |

Fristen, Limits und Spielvorgaben lassen sich zur Laufzeit unter **Verwaltung → Instanz** überschreiben; die
Umgebungsvariablen sind die Standardwerte. Achtung: Das erste Speichern dort schreibt den vollständigen wirksamen Stand
in die Datenbank – spätere Änderungen dieser Umgebungsvariablen wirken danach nicht mehr (siehe
[docs/api.md](docs/api.md#verwaltung-admin)).

## Erster Administrator

Solange kein Administrator existiert, erzeugt die App bei jedem Start ein einmaliges **Setup-Token** (60 Minuten
gültig). Es steht im Log und in `/data/setup-token.txt` im Volume; in der Datenbank liegt nur sein Hash.

```sh
docker compose logs bidrix-app | grep Setup-Token
docker compose exec bidrix-app cat /data/setup-token.txt
```

Damit unter `<PUBLIC_ORIGIN>/setup` den ersten Administrator anlegen. Danach ist `/setup` gesperrt und die
Token-Datei wird gelöscht. Weil das Token im Log steht, Logs vor dem Setup nicht weitergeben; jeder Neustart ohne
Administrator ersetzt das Token ([Details](docs/operations.md#erster-administrator)). Alternativ per CLI (das Passwort wird ohne Echo abgefragt, 10–200 Zeichen):

```sh
docker compose exec bidrix-app node src/cli.ts create-admin --username admin
docker compose exec bidrix-app node src/cli.ts reset-password --username admin   # beendet alle Sitzungen
docker compose exec bidrix-app node src/cli.ts setup-token                       # neues Setup-Token
```

Weitere Moderatoren und Administratoren legt ein Administrator unter **Verwaltung → Benutzer** an. Es gibt keine
Standardpasswörter.

## Reverse Proxy und HTTPS

Im Heimnetz genügt `BIDRIX_PUBLIC_ORIGIN=http://<lan-ip>:8090`. **Jede aus dem Internet erreichbare Installation muss
über HTTPS laufen.** Dafür einen Reverse Proxy vorschalten und in `.env` setzen:

```dotenv
BIDRIX_PUBLIC_ORIGIN=https://quiz.example.org   # aktiviert Secure-Cookies und HSTS
BIDRIX_BIND=127.0.0.1                           # App nur für den Proxy auf demselben Host erreichbar
TRUST_PROXY=1                                    # genau ein Proxy davor (oder dessen IP/CIDR)
```

Die Origin muss exakt der Adresse im Browser entsprechen, sonst weist die Origin-Prüfung Anfragen und WebSockets ab.
Der Proxy muss WebSockets unter `/socket.io/` durchreichen und `X-Forwarded-*` setzen statt anhängen.

**Caddy** (holt Zertifikate automatisch):

```caddyfile
quiz.example.org {
    encode zstd gzip
    reverse_proxy 127.0.0.1:8090
}
```

**nginx:**

```nginx
map $http_upgrade $connection_upgrade { default upgrade; '' close; }

server {
    listen 443 ssl;
    http2 on;
    server_name quiz.example.org;
    ssl_certificate     /etc/letsencrypt/live/quiz.example.org/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/quiz.example.org/privkey.pem;
    client_max_body_size 2m;   # die App akzeptiert höchstens 1 MiB je Anfrage

    location / {
        proxy_pass http://127.0.0.1:8090;
        proxy_http_version 1.1;
        proxy_set_header Host              $host;
        proxy_set_header X-Forwarded-For   $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Upgrade           $http_upgrade;
        proxy_set_header Connection        $connection_upgrade;
        proxy_read_timeout 1h;     # lange WebSocket-Verbindungen
    }
}
server { listen 80; server_name quiz.example.org; return 301 https://$host$request_uri; }
```

**Traefik** (Labels in einer `compose.override.yaml`, Traefik im Docker-Netz `frontend`):

```yaml
services:
  bidrix-app:
    ports: !reset []
    labels:
      - traefik.enable=true
      - traefik.http.routers.bidrix.rule=Host(`quiz.example.org`)
      - traefik.http.routers.bidrix.entrypoints=websecure
      - traefik.http.routers.bidrix.tls.certresolver=letsencrypt
      - traefik.http.services.bidrix.loadbalancer.server.port=8080
```

Bei Traefik `TRUST_PROXY` auf den Adressbereich des `frontend`-Netzes setzen (`docker network inspect
bidrix_frontend`). Hinweise zu Nginx Proxy Manager und zur Host-Firewall: [docs/operations.md](docs/operations.md#netzwerk-und-reverse-proxy).

## Fragensets importieren

In der Oberfläche unter **Fragensets → Importieren** eine JSON-Datei (`bidrix.question-set`, Version 1) oder eine
CSV-Datei hochladen. Die CSV-Vorschau zeigt Fehler mit Zeilennummer, bevor etwas gespeichert wird. Importierte Sets
sind private Entwürfe; nach dem Veröffentlichen sind sie spielbar und optional für alle Moderatoren der Instanz
sichtbar. Export als JSON oder CSV ist in der Detailansicht jedes Sets möglich.

Format, Feldregeln und gültige Beispiele: [docs/question-set-format.md](docs/question-set-format.md). Das JSON Schema
liefert jede Instanz unter `/api/v1/schema/question-set.json`. Fragensets per KI oder Skript anlegen:
[docs/ai-lists.md](docs/ai-lists.md).

Mitgelieferte Sets liegen in `content/question-sets/` und werden bei `SEED_CONTENT=true` beim Start als
veröffentlichte Instanz-Sets importiert. Ändert sich eine Datei in einer neuen Version, wird das Set beim Start
aktualisiert, solange es niemand bearbeitet hat; bearbeitete Sets bleiben unangetastet. Ein gelöschtes
mitgeliefertes Set bleibt gelöscht: Bidrix merkt sich seinen Schlüssel (`seed_tombstones`) und importiert es nicht
erneut. Zurückholen: Eintrag löschen und neu starten (siehe [docs/database.md](docs/database.md#fragensets)).

## Backup und Restore

Die Skripte unter `scripts/ops/` sprechen die Datenbank über `docker compose exec` an – es wird kein Datenbank-Port
geöffnet. Im Verzeichnis mit `compose.yaml` ausführen:

```sh
scripts/ops/backup.sh                                   # pg_dump → backups/bidrix-<UTC>.dump + .sha256, Rotation
scripts/ops/verify-backup.sh backups/bidrix-<UTC>.dump # Probe-Restore in eine Wegwerf-Datenbank
scripts/ops/restore.sh backups/bidrix-<UTC>.dump       # ersetzt die Datenbank (fragt nach Bestätigung)
```

`restore.sh` prüft Prüfsumme und Archiv, bevor es etwas verändert, verlangt den Datenbanknamen als Bestätigung
(`--confirm bidrix` für Skripte), legt automatisch ein Sicherheitsbackup unter `backups/pre-restore/` an, spielt das
Backup in einer Transaktion ein und migriert danach. Für Windows gibt es `backup.ps1` und `restore.ps1`.
`BACKUP_DIR` (Standard `./backups`) und `BACKUP_KEEP` (Standard 14) steuern Ablage und Rotation.

Backups enthalten Passwort- und Sitzungs-Hashes: geschützt und zusätzlich auf einem anderen Gerät aufbewahren.
Cron-Beispiel, Wiederherstellung nach Datenverlust und Umzug: [docs/operations.md](docs/operations.md#backup-und-wiederherstellung).

## Updates

```sh
scripts/ops/backup.sh            # immer zuerst sichern
git pull                         # bzw. den neuen Release-Tag auschecken
docker compose up -d --build     # baut neu, migriert (bidrix-migrate), startet die App neu
curl -fsS http://localhost:8090/api/ready
```

Migrationen laufen automatisch vor jedem App-Start, jede in einer Transaktion. Schlägt eine fehl, startet die App
nicht (`docker compose logs bidrix-migrate`) und die Datenbank bleibt unverändert. Zurück zur alten Version: alten
Stand auschecken und das vorher erstellte Backup einspielen. PostgreSQL-Major-Upgrades brauchen Dump und Restore:
[docs/operations.md](docs/operations.md#postgresql-major-upgrade-z-b-19--20). Änderungen je Version: [CHANGELOG.md](CHANGELOG.md).

## Fehlerbehebung

| Symptom                                                                      | Ursache und Lösung                                                                                                                                                                                      |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docker compose` meldet `required variable … is missing a value`             | Pflichtvariable in `.env` fehlt. `BIDRIX_DB_SUPERUSER_PASSWORD`, `BIDRIX_DB_OWNER_PASSWORD`, `BIDRIX_DB_APP_PASSWORD` und `BIDRIX_PUBLIC_ORIGIN` setzen – Standardpasswörter gibt es absichtlich nicht. |
| App startet nicht, Log: `Ungültige Konfiguration – <VARIABLE>: …`            | Wert der genannten Variable prüfen (z. B. `PUBLIC_ORIGIN` mit Pfad oder ohne `http(s)://`).                                                                                                             |
| `bidrix-migrate` endet mit Fehler, App startet nicht                         | `docker compose logs bidrix-migrate`. Häufig: falsches Owner-Passwort, weil `.env` nach dem ersten Start geändert wurde.                                                                                |
| Anmelden oder Speichern scheitert mit `CSRF`, Live-Ansichten verbinden nicht | `BIDRIX_PUBLIC_ORIGIN` stimmt nicht mit der Adresse im Browser überein (Schema, Host, Port). Hinter einem Proxy zusätzlich WebSocket-Weiterleitung prüfen.                                              |
| Nach dem Anmelden sofort wieder abgemeldet                                   | `https://`-Origin, aber Aufruf über `http://`: Secure-Cookies werden dann nicht gesendet. Immer über die konfigurierte Origin aufrufen.                                                                 |
| Setup-Token abgelaufen                                                       | App neu starten (`docker compose restart bidrix-app`) oder `node src/cli.ts setup-token` im Container ausführen.                                                                                        |
| `Zu viele Anfragen`                                                          | Rate-Limit (z. B. Anmeldung, Beitritt, PIN). Kurz warten. Hinter einem Proxy `TRUST_PROXY` setzen, sonst teilen sich alle Clients die IP des Proxys.                                                    |
| Spiel steht nach Neustart auf „Pausiert“                                     | Beabsichtigt: laufende Spiele werden nach einem Neustart pausiert wiederhergestellt. Im Regiepult fortsetzen.                                                                                           |
| Keine mitgelieferten Fragensets                                              | `SEED_CONTENT` ist `false` – oder das Set wurde gelöscht; gelöschte mitgelieferte Sets werden bewusst nicht erneut importiert (siehe „Fragensets“).                                                     |

Zustand prüfen: `docker compose ps`, `docker compose logs --tail=200 bidrix-app`, `GET /api/ready` (Datenbank
erreichbar) und `GET /api/health` (Prozess läuft). Administratoren sehen unter **Verwaltung → System** Version,
Datenbankgröße, Zeilenzahlen und Heartbeat.

## Sicherheitskonzept

Kurzfassung; vollständig in [SECURITY.md](SECURITY.md) und [docs/roles.md](docs/roles.md).

- **Autoritativer Server:** Clients senden nur Kommandos. Jede Aktion durchläuft Zod-Validierung, Rollen-, Raum- und
  Teilnehmerprüfung, eine Transaktion mit `SELECT … FOR UPDATE`, Versions- und Idempotenzprüfung (`actionId`) und
  wird erst nach dem COMMIT verteilt.
- **Rollenprojektionen:** Lösungen und Aliasse sind nur im Regiepult sichtbar. Spieler, Zuschauer und Präsentation
  erhalten ausschließlich aufgedeckte Antworten. Private Listen liest nur ihr Eigentümer, Teamlisten nur das Team;
  ungewertete Begriffe im Beweis sehen nur Regie und Beweisteam.
- **Anmeldung:** Argon2id (m = 19 MiB, t = 2, p = 1), opake 256-bit-Sitzungstokens im HttpOnly-Cookie, in der
  Datenbank nur als SHA-256-Hash, mit Leerlauf- und absoluter Ablaufzeit. Spieler erhalten ein raumgebundenes Token.
- **CSRF und Origin:** zustandsändernde Anfragen brauchen die exakte Origin und ein Double-Submit-Token; der
  WebSocket-Handshake prüft die Origin.
- **Härtung:** strikte Content-Security-Policy ohne Inline-Skripte, Rate-Limits, Größenlimits, Schutz gegen Prototype
  Pollution, geschwärzte Logs.
- **Betrieb:** Container ohne Root und ohne Capabilities mit schreibgeschütztem Dateisystem, Datenbank ohne Host-Port
  im internen Netz, getrennte Datenbankrollen für Migration und Laufzeit, keine Standardpasswörter.

Sicherheitslücken bitte vertraulich melden, wie in [SECURITY.md](SECURITY.md) beschrieben.

## Bekannte Einschränkungen

- Version 0.1.0 ist unveröffentlicht: Es gibt noch kein Release-Image. Lasttest, Sicherheits-, Design- und
  Barrierefreiheitsprüfung sind gelaufen ([docs/FINAL_REPORT.md](docs/FINAL_REPORT.md),
  [docs/security-review.md](docs/security-review.md), [docs/design-review.md](docs/design-review.md)); offen ist unter
  anderem die Marken- und Namensprüfung ([docs/publishing.md](docs/publishing.md)).
- In Firefox wachsen die Textfelder im Fragenset-Editor nicht mit dem Inhalt (`field-sizing: content` fehlt dort); sie
  behalten ihre feste Höhe.
- Eine Instanz ist ein Node-Prozess; horizontale Skalierung ist nicht vorgesehen.
- Präsentation und Zuschauer-Ansicht kündigen in der Auflösung aufgedeckte Lösungen nicht für Screenreader an.
- `points` je Antwort im Fragenset-Format wird gespeichert und exportiert, vom Spiel aber nicht verwendet.
- Weitere technische Grenzen: [ARCHITECTURE.md](ARCHITECTURE.md#bekannte-grenzen).

## Entwicklung

```sh
npx -y pnpm@12.26.0 install   # oder pnpm install mit pnpm 12.26.0
```

Für einen lokalen Server wird ein PostgreSQL mit den Rollen `bidrix_owner` und `bidrix_app` benötigt.
`compose.dev.yaml` startet es mit demselben Image und Init-Skript wie der Produktionsstack (nur auf
`127.0.0.1:55433`, anderer Port über `BIDRIX_DEV_DB_PORT`). Feste Passwörter gibt es auch hier nicht. Die Passwörter
werden beim ersten Start ins Volume geschrieben und müssen danach gleich bleiben – deshalb einmalig in einer
`.env.dev` ablegen (von `.gitignore` erfasst, wird nicht committet):

```sh
# einmalig
cat > .env.dev <<EOF
BIDRIX_DEV_DB_SUPERUSER_PASSWORD=$(openssl rand -hex 16)
BIDRIX_DEV_DB_OWNER_PASSWORD=$(openssl rand -hex 16)
BIDRIX_DEV_DB_APP_PASSWORD=$(openssl rand -hex 16)
EOF
chmod 600 .env.dev

# jedes Mal
docker compose --env-file .env.dev -f compose.dev.yaml up -d --wait
set -a && . ./.env.dev && set +a   # Passwörter für die folgenden Befehle in die Shell laden

MIGRATION_DATABASE_URL=postgres://bidrix_owner:$BIDRIX_DEV_DB_OWNER_PASSWORD@127.0.0.1:55433/bidrix \
  node apps/server/src/migrate-cli.ts

PUBLIC_ORIGIN=http://localhost:5173 DATABASE_URL=postgres://bidrix_app:$BIDRIX_DEV_DB_APP_PASSWORD@127.0.0.1:55433/bidrix \
  node apps/server/src/main.ts      # Server auf :8080, Setup-Token im Log
pnpm dev                            # Vite auf http://localhost:5173, leitet /api und /socket.io an :8080 weiter
```

Der Server führt TypeScript direkt mit Node aus; es gibt keinen Compile-Schritt für das Backend. Ziel des
Vite-Proxys ist `BIDRIX_DEV_SERVER` (Standard `http://127.0.0.1:8080`). `PUBLIC_ORIGIN` muss die Adresse des
Vite-Servers sein, weil der Browser diese Origin sendet.

Schema-Änderungen: `apps/server/src/db/schema.ts` anpassen, Migration erzeugen und mitcommitten – siehe
[docs/database.md](docs/database.md#migrationen).

### Tests und Prüfungen

| Befehl                             | Wirkung                                                                                                                                                                                                                                                                                                                 |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm test`                        | Alle Vitest-Projekte: Engine, Shared, Server (gegen echtes PostgreSQL über Testcontainers), Web, Skripte. Braucht Docker.                                                                                                                                                                                               |
| `pnpm typecheck`                   | TypeScript-Projektreferenzen (`tsc -b`).                                                                                                                                                                                                                                                                                |
| `pnpm lint`                        | ESLint (typgeprüft, strikt).                                                                                                                                                                                                                                                                                            |
| `pnpm format:check`                | Prettier-Prüfung (`pnpm format` formatiert).                                                                                                                                                                                                                                                                            |
| `pnpm e2e`                         | Baut das Frontend und startet Playwright gegen einen echten Stack (PostgreSQL-Container, Migrationen, Server): komplettes Spiel, Sicherheit, Neustart, Barrierefreiheit (axe); Spiel und Barrierefreiheit zusätzlich in Firefox und WebKit (einmalig `npx playwright install chromium firefox webkit`). Braucht Docker. |
| `pnpm load`                        | Lasttest gegen einen echten Stack (`scripts/load/`). Braucht Docker. Messwerte für 0.1.0: [docs/security-review.md](docs/security-review.md#lasttest).                                                                                                                                                                  |
| `pnpm build`                       | Typprüfung und Produktions-Build des Frontends.                                                                                                                                                                                                                                                                         |
| `pnpm run licenses`                | Erzeugt `THIRD_PARTY_LICENSES.md` aus dem installierten Abhängigkeitsbaum neu.                                                                                                                                                                                                                                          |
| `pnpm brand`                       | Erzeugt alle Markenassets neu.                                                                                                                                                                                                                                                                                          |
| `node apps/web/scripts/screens.ts` | Screenshots aller Ansichten gegen einen echten lokalen Stack (vorher `pnpm --filter @bidrix/web build`).                                                                                                                                                                                                                |

Vor jedem Commit müssen `pnpm typecheck`, `pnpm lint` und `pnpm test` grün sein. Die CI
(`.github/workflows/ci.yml`) prüft zusätzlich `format:check`, baut das Docker-Image und startet den Compose-Stack.
Beitragsregeln: [CONTRIBUTING.md](CONTRIBUTING.md), verbindliche Projektstandards: [AGENTS.md](AGENTS.md).

## Weitere Dokumentation

| Thema                                | Dokument                                                   |
| ------------------------------------ | ---------------------------------------------------------- |
| Architektur                          | [ARCHITECTURE.md](ARCHITECTURE.md)                         |
| Spielregeln und Einstellungen        | [docs/rules.md](docs/rules.md)                             |
| Zustandsmaschine des Spiels          | [docs/game-state-machine.md](docs/game-state-machine.md)   |
| Rollen und Berechtigungen            | [docs/roles.md](docs/roles.md)                             |
| HTTP-API                             | [docs/api.md](docs/api.md)                                 |
| WebSocket-Ereignisse                 | [docs/websocket-events.md](docs/websocket-events.md)       |
| Datenbankmodell und Migrationen      | [docs/database.md](docs/database.md)                       |
| Fragenset-Format (JSON, CSV)         | [docs/question-set-format.md](docs/question-set-format.md) |
| Listen mit KI erstellen              | [docs/ai-lists.md](docs/ai-lists.md)                       |
| Betrieb, Backup, Restore, Deployment | [docs/operations.md](docs/operations.md)                   |
| Architekturentscheidungen            | [docs/decisions/README.md](docs/decisions/README.md)       |
| Herkunft der Fragensets              | [docs/question-sources.md](docs/question-sources.md)       |
| Projektstand und Testläufe           | [docs/STATUS.md](docs/STATUS.md)                           |
| Abschlussbericht                     | [docs/FINAL_REPORT.md](docs/FINAL_REPORT.md)               |
| Sicherheitsreview und Lasttest       | [docs/security-review.md](docs/security-review.md)         |
| Design- und Barrierefreiheitsreview  | [docs/design-review.md](docs/design-review.md)             |
| Veröffentlichung auf GitHub          | [docs/publishing.md](docs/publishing.md)                   |
| Änderungen                           | [CHANGELOG.md](CHANGELOG.md)                               |
| Sicherheit                           | [SECURITY.md](SECURITY.md)                                 |
| Marke und Design                     | [BRAND.md](BRAND.md), [DESIGN.md](DESIGN.md)               |

## Lizenz

Bidrix steht unter der [MIT-Lizenz](LICENSE). Du darfst Bidrix kostenlos nutzen, selbst hosten, verändern, forken,
kommerziell verwenden und weitergeben – auch in geschlossenen Weiterentwicklungen –, solange der Copyright-Hinweis und
der Lizenztext erhalten bleiben. Eine sichtbare Namensnennung in der Oberfläche verlangt die Lizenz nicht; die
Autorangabe im Dialog „Über Bidrix“ ist freiwillig und lässt sich über `AUTHOR_NAME` setzen oder leer lassen.

Komponenten Dritter und ihre Lizenzen: [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md) und [NOTICE.md](NOTICE.md).
