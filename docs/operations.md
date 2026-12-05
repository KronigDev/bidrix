# Betrieb von Bidrix

Bidrix läuft als Docker-Compose-Stack unter Linux (amd64 und arm64). Diese Anleitung beschreibt Installation,
Konfiguration, Updates, Backup und Wiederherstellung, den Betrieb hinter einem Reverse Proxy und die
Sicherheitsannahmen.

## Überblick

| Dienst           | Image                                       | Aufgabe                                                                                    |
| ---------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `bidrix-app`     | `bidrix:local` (aus `docker/Dockerfile`)    | Web-Oberfläche, API und WebSockets auf Port 8080; läuft nur mit dem Runtime-DB-Benutzer    |
| `bidrix-db`      | offizielles `postgres:19.0-alpine` (Digest) | Datenbank; **kein Host-Port**, nur im internen Netz `backend` erreichbar                   |
| `bidrix-migrate` | wie `bidrix-app`                            | läuft vor jedem App-Start einmal: Migrationen mit Owner-Rechten, danach Rechte für die App |

Compose-Projekt `bidrix`, Container `bidrix-db`, `bidrix-migrate` und `bidrix-app`. Volumes (feste Namen):
`bidrix-db-data` (Datenbank) und `bidrix-data` (Setup-Token-Datei). Netze: `bidrix_backend` (`internal: true`, kein
Weg nach außen) und `bidrix_frontend` (nur die App, für den veröffentlichten Port).

Datenbank-Benutzer:

- `postgres` – Bootstrap-Superuser des offiziellen Images (Passwort `BIDRIX_DB_SUPERUSER_PASSWORD`). Nur für die
  Initialisierung des Volumes und die Betriebsskripte im Container (Backup, Restore, Probe-Restore); weder App noch
  Migration verwenden ihn.
- `bidrix_owner` – Eigentümer der Datenbank `bidrix`, **kein Superuser** (`NOSUPERUSER NOCREATEDB NOCREATEROLE`).
  Nur `bidrix-migrate` verwendet ihn; Restore legt alle Objekte wieder als `bidrix_owner` an.
- `bidrix_app` – Runtime-Benutzer der App: nur `SELECT/INSERT/UPDATE/DELETE` im Schema `bidrix`, kein DDL, keine
  Verbindung zu anderen Datenbanken.

`bidrix_owner` und `bidrix_app` legt `docker/postgres-init/10-roles.sh` beim ersten Start des Volumes an.

## Installation

Voraussetzungen: Linux-Host mit Docker Engine ≥ 24 und Docker Compose ≥ 2.24, `openssl`, `git`. Etwa 1 GB RAM frei.

```sh
git clone <repository-url> bidrix && cd bidrix
cp .env.example .env && chmod 600 .env
# Geheimnisse erzeugen (nur Hex-Zeichen – sie stehen später in Datenbank-URLs):
sed -i "s/^BIDRIX_DB_SUPERUSER_PASSWORD=$/BIDRIX_DB_SUPERUSER_PASSWORD=$(openssl rand -hex 32)/" .env
sed -i "s/^BIDRIX_DB_OWNER_PASSWORD=$/BIDRIX_DB_OWNER_PASSWORD=$(openssl rand -hex 32)/" .env
sed -i "s/^BIDRIX_DB_APP_PASSWORD=$/BIDRIX_DB_APP_PASSWORD=$(openssl rand -hex 32)/" .env
# Adresse eintragen, unter der Browser Bidrix aufrufen, z. B. http://192.168.1.20:8090
"${EDITOR:-nano}" .env
docker compose up -d --build
```

Ohne gesetzte Geheimnisse bricht `docker compose` mit einer Meldung wie
`required variable BIDRIX_DB_OWNER_PASSWORD is missing a value` ab – es gibt absichtlich keine Standardpasswörter.

Kontrolle:

```sh
docker compose ps                       # bidrix-app und bidrix-db: healthy, bidrix-migrate: exited (0)
curl -fsS http://localhost:8090/api/ready   # {"status":"ready"}
```

### Erster Administrator

Solange kein Administrator existiert, erzeugt die App bei jedem Start ein Setup-Token (60 Minuten gültig):

```sh
docker compose logs bidrix-app | grep Setup-Token
docker compose exec bidrix-app cat /data/setup-token.txt
```

Das Token steht im Klartext im Log (`Setup-Token: <token> (60 Minuten gültig, auch in /data/setup-token.txt)`) und
in der Datei (Rechte `0600`); die Datenbank speichert nur den Hash. Wer die Container-Logs lesen kann, kann also bis
zum Setup den ersten Administrator anlegen – Logs vor dem Setup nicht weitergeben und das Setup direkt nach dem ersten
Start erledigen.

- **Rotation:** Jeder Neustart ohne Administrator verwirft alle alten Tokens und erzeugt ein neues;
  `node src/cli.ts setup-token` tut dasselbe ohne Neustart. Ein abgelaufenes Token (60 min) ist so jederzeit ersetzbar.
- **Nach dem Setup:** Das Token ist verbraucht, die Datei wird gelöscht (auch bei jedem späteren Start), und es wird
  kein neues Token mehr erzeugt; `setup-token` verweigert dann den Dienst. `/api/setup` ist auf 5 Versuche je 15
  Minuten begrenzt. Ältere Log-Zeilen mit dem verbrauchten Token sind danach wertlos.

Damit unter `<PUBLIC_ORIGIN>/setup` den ersten Administrator anlegen. Alternativ direkt per CLI (Passwort wird ohne
Echo abgefragt):

```sh
docker compose exec bidrix-app node src/cli.ts create-admin --username admin
docker compose exec bidrix-app node src/cli.ts reset-password --username admin   # beendet alle Sitzungen
docker compose exec bidrix-app node src/cli.ts setup-token                       # neues Setup-Token (nur ohne Admin)
```

## Konfiguration

Compose liest `.env` nur zur Variablenersetzung; jeder Dienst bekommt ausschließlich die Werte, die er braucht
(die App sieht z. B. nie das Owner-Passwort).

### Variablen in `.env`

| Variable                       | Pflicht | Standard       | Bedeutung                                                                                                                                       |
| ------------------------------ | ------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `BIDRIX_DB_SUPERUSER_PASSWORD` | ja      | –              | Passwort des Bootstrap-Superusers `postgres` (nur im DB-Container verwendet). Hex, ≥ 32 Zeichen. Wird beim ersten Start ins Volume geschrieben. |
| `BIDRIX_DB_OWNER_PASSWORD`     | ja      | –              | Passwort von `bidrix_owner` (Eigentümer, kein Superuser; Migrationen). Hex, ≥ 32 Zeichen. Wird beim ersten Start ins Volume geschrieben.        |
| `BIDRIX_DB_APP_PASSWORD`       | ja      | –              | Passwort von `bidrix_app`. Hex, ≥ 32 Zeichen. Wird beim ersten Start ins Volume geschrieben.                                                    |
| `BIDRIX_PUBLIC_ORIGIN`         | ja      | –              | Wird zu `PUBLIC_ORIGIN` (siehe unten).                                                                                                          |
| `BIDRIX_PORT`                  | nein    | `8090`         | Host-Port der App.                                                                                                                              |
| `BIDRIX_BIND`                  | nein    | `0.0.0.0`      | Bind-Adresse auf dem Host. Hinter einem Reverse Proxy auf demselben Host: `127.0.0.1`.                                                          |
| `BIDRIX_IMAGE`                 | nein    | `bidrix:local` | Image-Name, z. B. `ghcr.io/<owner>/bidrix:0.1.0` statt lokalem Build.                                                                           |
| `BIDRIX_APP_MEMORY_LIMIT`      | nein    | `512m`         | Speicherlimit der App.                                                                                                                          |
| `BIDRIX_DB_MEMORY_LIMIT`       | nein    | `1g`           | Speicherlimit der Datenbank.                                                                                                                    |

### Variablen der App (`apps/server/src/config.ts`)

Alle außer den mit „Image“ markierten lassen sich in `.env` setzen und werden durch `compose.yaml` durchgereicht.
Ungültige Werte verhindern den Start; die Fehlermeldung nennt nur den Variablennamen, nie den Wert.

| Variable                 | Standard                              | Bedeutung                                                                                                                                                                  |
| ------------------------ | ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PUBLIC_ORIGIN`          | – (Pflicht)                           | Origin ohne Pfad, unter der Browser Bidrix erreichen (`https://quiz.example.org`). Grundlage der Origin-/CSRF- und WebSocket-Prüfung. `https://` aktiviert Secure-Cookies. |
| `DATABASE_URL`           | – (Pflicht, von Compose)              | Runtime-Verbindung (`bidrix_app`). In Compose aus `BIDRIX_DB_APP_PASSWORD` gebildet.                                                                                       |
| `MIGRATION_DATABASE_URL` | – (nur `bidrix-migrate`)              | Owner-Verbindung für Migrationen.                                                                                                                                          |
| `DB_RUNTIME_ROLE`        | `bidrix_app`                          | Rolle, der die Migration DML-Rechte gibt. In Compose fest.                                                                                                                 |
| `PORT`                   | `8080` (Image)                        | Port im Container. Den Host-Port über `BIDRIX_PORT` ändern.                                                                                                                |
| `HOST`                   | `0.0.0.0` (Image)                     | Bind-Adresse im Container.                                                                                                                                                 |
| `TRUST_PROXY`            | `false`                               | Proxy-Header (`X-Forwarded-*`) auswerten: `false`, Anzahl Hops (`1`) oder kommagetrennte IPs/CIDRs. Nur setzen, wenn wirklich ein Proxy davor steht.                       |
| `LOG_LEVEL`              | `info`                                | `fatal`, `error`, `warn`, `info`, `debug`, `trace`, `silent`. Cookies, Tokens, Passwörter und PINs werden geschwärzt.                                                      |
| `DATA_DIR`               | `/data` (Image)                       | Ablage der Setup-Token-Datei (Volume `bidrix-data`).                                                                                                                       |
| `WEB_DIST_DIR`           | `/app/apps/web/dist` (Image)          | Gebautes Frontend.                                                                                                                                                         |
| `CONTENT_DIR`            | `/app/content/question-sets` (Image)  | Mitgelieferte Fragensets.                                                                                                                                                  |
| `SEED_CONTENT`           | `true`                                | Mitgelieferte Fragensets beim Start importieren (vorhandene werden nicht dupliziert, gelöschte nicht erneut angelegt).                                                     |
| `SESSION_IDLE_HOURS`     | `12`                                  | Moderator-/Admin-Sitzung endet nach so vielen Stunden Inaktivität (1–720).                                                                                                 |
| `SESSION_ABSOLUTE_DAYS`  | `14`                                  | Maximale Sitzungsdauer in Tagen (1–365).                                                                                                                                   |
| `NOTES_RETENTION_HOURS`  | `1`                                   | Private Listen und Teamlisten werden so viele Stunden nach Spielende gelöscht (0–8760, 0 = beim nächsten Lauf).                                                            |
| `HISTORY_RETENTION_DAYS` | `365`                                 | Abgeschlossene Spielergebnisse werden danach gelöscht (1–3650).                                                                                                            |
| `EVENTS_RETENTION_DAYS`  | `30`                                  | Spiel-Ereignisprotokolle und geschlossene Räume samt Spieldaten werden danach gelöscht (1–3650).                                                                           |
| `MAX_ROOMS`              | `50`                                  | Höchstzahl gleichzeitig offener Räume.                                                                                                                                     |
| `MAX_PLAYERS_PER_ROOM`   | `12`                                  | Höchstzahl Spieler je Raum (2–64).                                                                                                                                         |
| `AUTHOR_NAME`            | leer                                  | Betreiberangabe, wird über `/api/instance` an die Oberfläche geliefert.                                                                                                    |
| `AUTHOR_URL`             | leer                                  | Link zur Betreiberangabe.                                                                                                                                                  |
| `REPOSITORY_URL`         | `https://github.com/KronigDev/bidrix` | Link zum Quellcode; leer = kein Link in der Oberfläche (siehe [publishing.md](publishing.md)).                                                                             |

Die Aufbewahrung (`*_RETENTION_*`) erledigt die App selbst in regelmäßigen Abständen; ein externer Cronjob ist nicht
nötig.

### Datenbankpasswörter ändern

Die Passwörter werden nur beim allerersten Start in das Volume übernommen. Später:

```sh
docker compose exec bidrix-db psql -U postgres -d bidrix \
  -c "ALTER ROLE bidrix_app PASSWORD '<neues-hex-passwort>'"   # bzw. bidrix_owner oder postgres
# danach denselben Wert in .env eintragen und neu starten:
docker compose up -d
```

## Update

```sh
scripts/ops/backup.sh                  # immer zuerst sichern
git pull                               # bzw. neuen Release-Tag auschecken
docker compose up -d --build           # baut neu, migriert (bidrix-migrate), startet die App neu
docker compose ps && curl -fsS http://localhost:8090/api/ready
```

Migrationen laufen automatisch und idempotent vor jedem App-Start. Schlägt eine Migration fehl, startet die App nicht
(`docker compose logs bidrix-migrate`); die alte Datenbank bleibt unverändert, weil jede Migration in einer
Transaktion läuft. Zurück zur alten Version: alten Stand auschecken und das Backup von vorher einspielen.

Mitgelieferte Fragensets nach einem Update: Der Seed beim Start legt neue Sets an und aktualisiert unveränderte
(`SEED_CONTENT=true`), er **löscht aber nie**. Ein Set, das eine spätere Bidrix-Version nicht mehr mitliefert, bleibt in
bestehenden Datenbanken erhalten (samt Historie, die darauf verweist); bei Bedarf in der Verwaltung archivieren oder
löschen. Ein von Administratoren gelöschtes mitgeliefertes Set wird nicht erneut angelegt, ein von Hand bearbeitetes
nicht überschrieben.

Beispiel: Frühe Entwicklungsstände enthielten ein Platzhalter-Set `deutschland-bundeslaender`. Datenbanken, die mit
einem solchen Stand angelegt wurden, behalten es nach dem Update; es lässt sich in der Oberfläche archivieren oder
löschen (ein gelöschtes Seed-Set kommt nicht zurück, siehe [database.md](database.md#fragensets)).

Statt lokal zu bauen kann ein Release-Image verwendet werden: `BIDRIX_IMAGE=ghcr.io/<owner>/bidrix:<version>` in
`.env`, dann `docker compose pull bidrix-app && docker compose up -d --no-build`.

### Image-Versionen

Node (`docker/Dockerfile`, `ARG NODE_IMAGE`) und PostgreSQL (`compose.yaml`) sind mit Version **und** Digest
fixiert. Aktualisieren: neuen Tag wählen, Digest ermitteln (`docker buildx imagetools inspect node:26.x.y-alpine3.24`)
und beide Stellen anpassen. Patch-Versionen (z. B. 19.0 → 19.1) sind ohne Weiteres möglich; Major-Versionen von
PostgreSQL brauchen das folgende Verfahren.

### PostgreSQL-Major-Upgrade (z. B. 19 → 20)

Das Datenverzeichnis ist nicht zwischen Major-Versionen kompatibel. Verfahren per Dump und Restore:

```sh
scripts/ops/backup.sh                          # 1. Backup mit der alten Version
scripts/ops/verify-backup.sh backups/<datei>    # 2. Backup prüfen
docker compose down                            # 3. Stack stoppen (Volumes bleiben)
docker volume rm bidrix-db-data              # 4. altes Datenverzeichnis entfernen (Backup liegt vor!)
#                                                5. Image in compose.yaml auf die neue Version + Digest setzen
docker compose up -d bidrix-db                # 6. leere DB mit neuer Version, Init legt bidrix_app an
scripts/ops/restore.sh backups/<datei>         # 7. Backup einspielen (migriert und startet die App)
```

## Backup und Wiederherstellung

Alle Skripte im Verzeichnis mit `compose.yaml` ausführen. Sie sprechen die Datenbank über
`docker compose exec -T bidrix-db` an – es wird kein DB-Port geöffnet.

| Skript                         | Wirkung                                                                                                  |
| ------------------------------ | -------------------------------------------------------------------------------------------------------- |
| `scripts/ops/backup.sh`        | `pg_dump --format=custom` → `backups/bidrix-<UTC>.dump` + `.sha256`, Archivprüfung, Rotation             |
| `scripts/ops/verify-backup.sh` | Probe-Restore in eine Wegwerf-Datenbank, Zeilenzahlen je Tabelle, Wegwerf-DB wird gelöscht               |
| `scripts/ops/restore.sh`       | ersetzt die Datenbank durch ein Backup (destruktiv, mit Bestätigung und automatischem Sicherheitsbackup) |
| `scripts/ops/backup.ps1`       | wie `backup.sh` für Windows/PowerShell (binärsicher per `docker compose cp`)                             |
| `scripts/ops/restore.ps1`      | wie `restore.sh` für Windows/PowerShell (`-ConfirmDatabase bidrix`)                                      |

Umgebungsvariablen: `BACKUP_DIR` (Standard `./backups`), `BACKUP_KEEP` (Anzahl behaltener Backups, Standard 14).

### Backup erstellen und aufbewahren

```sh
scripts/ops/backup.sh
BACKUP_DIR=/srv/backups/bidrix BACKUP_KEEP=30 scripts/ops/backup.sh
```

Automatisch, z. B. täglich um 03:15 per Cron des Hosts. Die Skripte rufen `docker compose` im aktuellen Verzeichnis
auf; Compose braucht dort `compose.yaml` **und** die Variablen aus `.env` (sonst bricht es wegen der Pflichtvariablen
ab). Liegt `.env` neben `compose.yaml` (Installation oben, z. B. `/opt/bidrix`), genügt `cd`:

```cron
15 3 * * * cd /opt/bidrix && BACKUP_DIR=/srv/backups/bidrix scripts/ops/backup.sh >>/var/log/bidrix-backup.log 2>&1
```

Liegt `.env` woanders (z. B. beim automatischen Deployment unten: Checkout `/opt/bidrix/app`, `.env` in
`/opt/bidrix/.env`), den Compose-Aufruf über `BIDRIX_COMPOSE` mitgeben:

```cron
15 3 * * * cd /opt/bidrix/app && BIDRIX_COMPOSE="docker compose --env-file /opt/bidrix/.env" BACKUP_DIR=/srv/backups/bidrix scripts/ops/backup.sh >>/var/log/bidrix-backup.log 2>&1
```

Oder als systemd-Timer (`/etc/systemd/system/bidrix-backup.service` und `.timer`, dann
`systemctl enable --now bidrix-backup.timer`):

```ini
# bidrix-backup.service
[Service]
Type=oneshot
WorkingDirectory=/opt/bidrix
Environment=BACKUP_DIR=/srv/backups/bidrix BACKUP_KEEP=30
# nur wenn .env nicht neben compose.yaml liegt:
# Environment="BIDRIX_COMPOSE=docker compose --env-file /opt/bidrix/.env"
ExecStart=/opt/bidrix/scripts/ops/backup.sh

# bidrix-backup.timer
[Timer]
OnCalendar=*-*-* 03:15:00
Persistent=true
[Install]
WantedBy=timers.target
```

Für Restore und Probe-Restore gilt dasselbe: `backup.sh`, `restore.sh` und `verify-backup.sh` werten
`BIDRIX_COMPOSE` aus (über `scripts/ops/lib.sh`). **Nicht** ausgewertet wird es von `backup.ps1` und `restore.ps1`; sie
rufen immer `docker compose` im aktuellen Verzeichnis auf – dort also im Verzeichnis mit `compose.yaml` und `.env`
starten. Unter Windows (Docker Desktop) laufen die `.sh`-Skripte in Git Bash; alternativ `backup.ps1`/`restore.ps1`.

Sichere Aufbewahrung:

- Backups enthalten alle Daten inklusive Passwort-Hashes und Sitzungs-Hashes. Die Skripte legen sie mit Rechten
  `0600` an (`umask 077`); das Verzeichnis nur für root bzw. den Betreiber lesbar halten.
- Mindestens eine Kopie auf einem anderen Gerät bzw. außer Haus aufbewahren (z. B. `rsync`/`restic` auf ein NAS) –
  ein Backup auf demselben Datenträger schützt nicht vor dessen Ausfall.
- Die `.sha256`-Datei mitkopieren; `restore.sh` und `verify-backup.sh` prüfen sie.
- `.env` (Passwörter) gehört **nicht** ins selbe Backup-Ziel wie die Dumps, aber in eine sichere Ablage (Passwort-Manager).

### Wiederherstellungs-Drill (regelmäßig, z. B. monatlich)

Ein Backup gilt erst als zuverlässig, wenn es sich einspielen lässt:

```sh
scripts/ops/verify-backup.sh backups/bidrix-<UTC>.dump
```

Das Skript prüft Prüfsumme und Archiv, spielt das Backup in eine Wegwerf-Datenbank im DB-Container ein, gibt die
Zeilenzahl jeder Tabelle aus (Plausibilität: `bidrix.users` ≥ 1, `bidrix.question_sets` ≥ 5) und löscht die
Wegwerf-Datenbank. Die produktive Datenbank bleibt unberührt. Ausgabe endet mit `Backup OK: <datei>`.

### Instanz wiederherstellen

```sh
scripts/ops/restore.sh backups/bidrix-<UTC>.dump
# fragt nach dem Datenbanknamen (bidrix); nicht interaktiv: --confirm bidrix
```

Ablauf und Schutzmechanismen:

1. Prüfsumme (`.sha256`) und Archivstruktur werden geprüft, **bevor** etwas verändert wird.
2. Ohne korrekt eingetippten Datenbanknamen (bzw. `--confirm <name>`) bricht das Skript ab; in Skripten ohne Terminal
   ist `--confirm` Pflicht.
3. Der aktuelle Zustand wird automatisch nach `backups/pre-restore/` gesichert (abschaltbar mit `--no-safety-backup`).
4. `bidrix-app` wird gestoppt, die Datenbank gelöscht und neu angelegt, das Backup in **einer** Transaktion
   eingespielt (`--exit-on-error --single-transaction`).
5. `docker compose up -d --wait bidrix-app`: `bidrix-migrate` hebt ein älteres Backup auf den aktuellen Schemastand
   und setzt die Rechte, dann startet die App. Weil `up` statt `start` verwendet wird, funktioniert das auch, wenn der
   App-Container nicht existiert (nach `docker compose down`, auf einem neuen Server).

Schlägt Schritt 4 fehl, ist die Datenbank leer; das Sicherheitsbackup aus Schritt 3 lässt sich mit demselben Skript
einspielen.

### Nach Datenbankverlust (Volume defekt oder gelöscht)

```sh
docker compose down
docker volume rm bidrix-db-data             # falls noch ein defektes Volume existiert
docker compose up -d --wait bidrix-db        # neue, leere DB mit denselben Passwörtern aus .env
scripts/ops/restore.sh /pfad/zum/letzten/backup.dump --confirm bidrix --no-safety-backup
# → migriert und startet bidrix-app (healthy); Ablauf im Ops-Drill getestet, siehe docs/STATUS.md
```

**Achtung:** `docker compose down -v` löscht zusätzlich die Volumes `bidrix-db-data` und `bidrix-data` – also die
gesamte Datenbank. Für normales Stoppen und Updates immer `docker compose down` **ohne** `-v` verwenden.

### Umzug auf einen anderen Server

1. Alter Server: `scripts/ops/backup.sh`, dann Dump, `.sha256` und `.env` sicher übertragen (z. B. `scp`).
2. Neuer Server: Repository auschecken, `.env` übernehmen (bei geänderter Adresse `BIDRIX_PUBLIC_ORIGIN` anpassen),
   `docker compose up -d --wait bidrix-db` (neue, leere Datenbank), dann
   `scripts/ops/restore.sh <dump> --confirm bidrix --no-safety-backup` (migriert und startet die App).
3. `curl -fsS http://localhost:8090/api/ready`, anmelden, Fragensets prüfen; alten Server erst danach abschalten.

## Netzwerk und Reverse Proxy

### Nur im LAN

Standard: Port 8090 auf allen Interfaces, `BIDRIX_PUBLIC_ORIGIN=http://<lan-ip>:8090`. Die Adresse muss genau der im
Browser verwendeten entsprechen (sonst lehnt die Origin-Prüfung Anfragen und WebSockets ab). Ohne HTTPS sind Cookies
nicht `Secure` – vertretbar nur in einem vertrauenswürdigen Heimnetz.

### HTTPS im LAN (ohne Internet)

Let's Encrypt braucht einen öffentlich erreichbaren Namen; im reinen LAN stattdessen eine **lokale CA**. Wie bei
öffentlichen Installationen steht der Proxy vor der App, daher in `.env`:

```dotenv
BIDRIX_PUBLIC_ORIGIN=https://quiz.lan
BIDRIX_BIND=127.0.0.1   # App nur noch über den Proxy erreichbar (Proxy läuft direkt auf dem Host)
TRUST_PROXY=1           # genau ein Proxy-Hop
```

- **Caddy mit interner CA:** `tls internal` im Caddyfile (Beispiel unten). Caddy erzeugt eine eigene Root-CA, deren
  Zertifikat einmal auf den Geräten als vertrauenswürdig importiert wird: bei Caddy als Paket/systemd-Dienst unter
  `/var/lib/caddy/.local/share/caddy/pki/authorities/local/root.crt`, im offiziellen Caddy-Container unter
  `/data/caddy/pki/authorities/local/root.crt`.
- **mkcert:** `mkcert -install` auf dem Admin-Rechner, dann `mkcert quiz.lan 192.168.1.20` erzeugt Zertifikat und
  Schlüssel für nginx/Traefik. Die Root-CA (`mkcert -CAROOT`) auf allen Geräten importieren, die Bidrix aufrufen
  (Handys: als Profil bzw. unter „Sicherheit → Zertifikate“). Den CA-Schlüssel nie weitergeben.
- Der Name muss im LAN auflösbar sein (Router-DNS, Pi-hole oder `hosts`), und `BIDRIX_PUBLIC_ORIGIN` muss genau
  `https://quiz.lan` lauten.

```caddyfile
quiz.lan {
    tls internal
    reverse_proxy 127.0.0.1:8090   # Caddy direkt auf dem Host
}
```

`127.0.0.1:8090` gilt nur, wenn der Proxy **auf dem Host** läuft. Läuft Caddy/nginx selbst als Container, zeigt
`127.0.0.1` auf diesen Container: dann den Proxy-Container mit `bidrix_frontend` verbinden
(`docker network connect bidrix_frontend caddy`) und `reverse_proxy bidrix-app:8080` verwenden; `TRUST_PROXY` auf den
IP-Bereich des Netzes setzen (`docker network inspect bidrix_frontend`, z. B. `172.18.0.0/16`). `BIDRIX_BIND` ist dann
egal bzw. der Port kann ganz entfallen (`ports: !reset []` in einer `compose.override.yaml`).

### Öffentlich erreichbar: HTTPS ist Pflicht

Für jede aus dem Internet erreichbare Installation ist HTTPS über einen Reverse Proxy zwingend, mit Zertifikaten von
Let's Encrypt (Caddy und Traefik holen und erneuern sie selbst; für nginx z. B. `certbot --nginx -d quiz.example.org`).
Ports 80 und 443 müssen dafür von außen erreichbar sein. Einstellungen:

```dotenv
BIDRIX_PUBLIC_ORIGIN=https://quiz.example.org   # aktiviert Secure-Cookies
BIDRIX_BIND=127.0.0.1                           # App nur für den Proxy auf demselben Host erreichbar
TRUST_PROXY=1                                    # genau ein Proxy-Hop davor; oder dessen IP, z. B. 172.18.0.1
```

`TRUST_PROXY` nie pauschal setzen, wenn kein Proxy davor steht: Sonst kann jeder Client per `X-Forwarded-For` eine
beliebige IP vortäuschen und Rate-Limits umgehen. Der Proxy muss eingehende `X-Forwarded-*`-Header überschreiben,
nicht anhängen (die Beispiele unten tun das). WebSockets (`/socket.io/`) müssen durchgereicht werden.

**Caddy** (holt Zertifikate automatisch):

```caddyfile
quiz.example.org {
    encode zstd gzip
    reverse_proxy 127.0.0.1:8090
}
```

Caddy setzt `X-Forwarded-For/Proto/Host` selbst und reicht WebSockets automatisch durch.

**Nginx:**

```nginx
map $http_upgrade $connection_upgrade { default upgrade; '' close; }

server {
    listen 443 ssl;
    http2 on;
    server_name quiz.example.org;
    ssl_certificate     /etc/letsencrypt/live/quiz.example.org/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/quiz.example.org/privkey.pem;
    client_max_body_size 2m;   # App-Limit: 1 MiB je Anfrage

    # Socket.IO: WebSocket-Upgrade durchreichen (gilt für / und damit auch /socket.io/).
    location / {
        proxy_pass http://127.0.0.1:8090;
        proxy_http_version 1.1;
        proxy_set_header Host              $host;
        proxy_set_header X-Forwarded-For   $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Upgrade           $http_upgrade;
        proxy_set_header Connection        $connection_upgrade;
        proxy_read_timeout 1h;   # lange WebSocket-Verbindungen
    }
}
server { listen 80; server_name quiz.example.org; return 301 https://$host$request_uri; }
```

**Traefik** (Labels in einer `compose.override.yaml` neben `compose.yaml`; Traefik läuft als eigener Container und
ist zusätzlich mit dem Netz `bidrix_frontend` verbunden, z. B. `docker network connect bidrix_frontend traefik`):

```yaml
services:
  bidrix-app:
    ports: !reset []
    labels:
      - traefik.enable=true
      - traefik.docker.network=bidrix_frontend
      - traefik.http.routers.bidrix.rule=Host(`quiz.example.org`)
      - traefik.http.routers.bidrix.entrypoints=websecure
      - traefik.http.routers.bidrix.tls.certresolver=letsencrypt
      - traefik.http.services.bidrix.loadbalancer.server.port=8080
```

Dazu `TRUST_PROXY=<IP-Bereich des frontend-Netzes>`, z. B. `172.18.0.0/16` (`docker network inspect bidrix_frontend`).
Traefik leitet WebSockets ohne Zusatzkonfiguration weiter. Router- und Service-Namen (`bidrix`) dürfen nicht mit
anderen Stacks kollidieren – Listrix verwendet `listrix`.

**Nginx Proxy Manager:** Proxy-Host anlegen mit Forward-Hostname/IP des Docker-Hosts und Port 8090, „Websockets
Support“ einschalten, SSL-Zertifikat anfordern und „Force SSL“ aktivieren. `TRUST_PROXY` auf die IP des NPM-Containers
bzw. `1` setzen.

## Betrieb neben Listrix

Bidrix und Listrix laufen auf demselben Host ohne gemeinsame Ressourcen:

| Ressource         | Bidrix                                      | Listrix                                           |
| ----------------- | ------------------------------------------- | ------------------------------------------------- |
| Compose-Projekt   | `bidrix`                                    | `listrix`                                         |
| Container         | `bidrix-db`, `bidrix-migrate`, `bidrix-app` | `listrix-listrix-db-1`, `listrix-listrix-app-1` … |
| Volumes           | `bidrix-db-data`, `bidrix-data`             | `listrix_listrix-db-data`, `listrix_listrix-data` |
| Netze             | `bidrix_backend`, `bidrix_frontend`         | `listrix_backend`, `listrix_frontend`             |
| Host-Port der App | `8090` (`BIDRIX_PORT`)                      | `8080` (`LISTRIX_PORT`)                           |
| Datenbank         | eigener Container, kein Host-Port           | eigener Container, kein Host-Port                 |
| Variablen         | `BIDRIX_*`                                  | `LISTRIX_*`                                       |
| Cookies           | `bx_*`                                      | `lx_*`                                            |

Beide Stacks in eigenen Verzeichnissen mit eigener `.env` betreiben; `docker compose` immer im jeweiligen Verzeichnis
aufrufen (die Betriebsskripte tun das über das aktuelle Verzeichnis). Hinter einem gemeinsamen Reverse Proxy je eine
eigene Subdomain verwenden (z. B. `bieten.example.org` → `127.0.0.1:8090`, `listen.example.org` → `127.0.0.1:8080`).
Ist 8090 belegt, `BIDRIX_PORT` ändern und `BIDRIX_PUBLIC_ORIGIN` anpassen.

Je Host läuft **eine** Bidrix-Instanz: Projektname, Containernamen und Volumes (`bidrix-db-data`, `bidrix-data`) sind
fest vergeben. Eine zweite Instanz mit anderem `-p` würde dieselben Volumes verwenden und ist nicht vorgesehen. Der
Parallelbetrieb ist im Ops-Drill vom 2026-12-04 nachgewiesen (`docs/STATUS.md`).

## Offline-Betrieb

Zur Laufzeit braucht Bidrix kein Internet: Schriften, Icons und Fragensets liegen im Image, es gibt keine CDNs,
keine Telemetrie, keine Update-Prüfung und keine externen Dienste. Das interne Netz `bidrix_backend` hat keinen Weg
nach außen. Internet wird nur zum **Bauen** gebraucht (Basis-Images und npm-Pakete). Für einen Host ohne Internet:

```sh
# auf einem Rechner mit Internet
docker compose pull bidrix-db              # Postgres-Image (per Digest fixiert) lokal vorhanden machen
docker compose build
docker save bidrix:local postgres:19.0-alpine3.24 | gzip > bidrix-images.tar.gz
# auf dem Offline-Host (Repository-Checkout + .env vorhanden)
gunzip -c bidrix-images.tar.gz | docker load
docker compose up -d --no-build
```

Dieser Transportweg ist nicht Teil des Ops-Drills. Der Postgres-Tag in `compose.yaml` ist per Digest fixiert; mit dem
containerd-Image-Store bleibt der Digest bei `docker save`/`docker load` erhalten. Versucht `docker compose up` auf dem
Offline-Host trotzdem zu pullen, kennt der lokale Store den Digest nicht – dann eine lokale Registry als Zwischenablage
verwenden.

## Sicherheit

Umgesetzt:

- Keine Standardpasswörter; Compose startet ohne gesetzte Geheimnisse nicht. Im Image, im Repository und im
  Frontend-Bundle liegen keine Zugangsdaten. Fehlermeldungen der Konfiguration nennen keine Werte.
- Rechtetrennung in der Datenbank: Die App kann kein DDL ausführen und sich nur mit der eigenen Datenbank verbinden;
  Migrationen laufen in einem eigenen, kurzlebigen Container.
- PostgreSQL ohne Host-Port im internen Netz; `pg_hba` verlangt SCRAM-SHA-256 für Netzwerkverbindungen.
- App und Migration laufen als Benutzer `node` (UID 1000), mit schreibgeschütztem Root-Dateisystem, ohne Linux-
  Capabilities und mit `no-new-privileges`; beschreibbar sind nur `/data` (Volume) und `/tmp` (tmpfs, 64 MB).
  Die Datenbank behält nur die Capabilities, die der offizielle Entrypoint zum Rechtewechsel braucht.
- Kein Docker-Socket-Mount, keine privilegierten Container, Speicherlimits, `init` für sauberes Signal-Handling.
  Die App fährt bei `SIGTERM` geordnet herunter (laufende Spiele werden beim nächsten Start pausiert fortgesetzt).
- Images per Digest fixiert; npm/npx sind aus dem Runtime-Image entfernt. Release-Images werden mit SBOM und
  Provenance-Attestierung veröffentlicht.

Verantwortung des Betreibers:

- `.env` mit `chmod 600` schützen und nicht versionieren (`.gitignore` schließt sie aus).
- Öffentliche Installationen nur über HTTPS betreiben; Host-Firewall so einstellen, dass Port 8090 nur aus dem LAN
  bzw. nur vom Proxy erreichbar ist.
- Images regelmäßig aktualisieren (`git pull && docker compose up -d --build`) und Backups prüfen.
- Docker veröffentlicht Ports an der Host-Firewall (`ufw`) vorbei; `BIDRIX_BIND=127.0.0.1` verwenden, wenn die App
  nur über den Proxy erreichbar sein soll.

Bekannte Grenzen:

- Der Bootstrap-Superuser `postgres` existiert im Datenbank-Container (Modell des offiziellen Images). Er wird nur von
  den Betriebsskripten im Container verwendet und ist von außen nicht erreichbar; `bidrix_owner` ist kein Superuser.
- Die Passwörter stehen als Umgebungsvariablen in den Containern (`docker inspect` zeigt sie Nutzern mit Zugriff auf
  den Docker-Daemon). Wer Docker steuern darf, hat ohnehin vollen Zugriff auf den Host.
- Der Healthcheck fragt `/api/ready` alle 15 s ab; diese Anfragen erscheinen bei `LOG_LEVEL=info` im Log.

## Automatisches Deployment

`.github/workflows/deploy.yml` aktualisiert eine Instanz bei jedem Push auf `main`, sobald die CI dafür grün ist. Er
läuft auf einem selbst gehosteten GitHub-Runner auf dem Zielserver, nie für Pull Requests oder Forks.

Einrichtung auf dem Server (Debian, Docker installiert):

1. Dienstbenutzer ohne Root-Rechte, nur mit Docker-Zugriff:
   `useradd --system --create-home --shell /bin/bash --groups docker bidrix` und
   `install -d -o bidrix -g bidrix -m 0750 /opt/bidrix`.
2. `/opt/bidrix/.env` aus `.env.example` anlegen (Rechte `0600`, Eigentümer `bidrix`). Sie liegt außerhalb des
   Checkouts `/opt/bidrix/app`, den der Workflow bei jedem Lauf neu setzt.
3. Runner als `bidrix` unter `/home/bidrix/actions-runner` installieren und am Repository mit den Labels
   `self-hosted,linux,bidrix-prod` registrieren; als systemd-Dienst starten (`sudo ./svc.sh install bidrix`,
   `sudo ./svc.sh start`).
4. Im Repository unter _Settings → Actions → General_ „Require approval for all external contributors“ wählen,
   damit Workflows aus Forks nie ohne Freigabe laufen.
5. Unter _Settings → Secrets and variables → Actions → Variables_ die Repository-Variable `BIDRIX_DEPLOY` mit dem
   Wert `true` anlegen. Ohne diese Variable läuft der Workflow nie (so deployen Forks und Repositorys ohne eigenen
   Server nicht versehentlich).

Ein Lauf holt den aktuellen Stand von `main` und deployt nur, wenn das genau der Commit ist, für den die CI grün
war (sonst wird er übersprungen; der neuere Commit hat einen eigenen Lauf). Dann baut er das Image, startet den Stack
(`bidrix-migrate` läuft vor der App), wartet auf `healthy` und prüft `/api/ready`. Schlägt etwas fehl, bleibt der Lauf rot und die Logs
der App stehen im Lauf. Manuell lässt er sich über _Actions → Deploy → Run workflow_ auf `main` starten.
