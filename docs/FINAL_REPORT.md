# Bidrix – Abschlussbericht 0.1.0

Stand: 2026-12-05, Branch `dev`. Dieser Bericht fasst zusammen, was gebaut wurde, welche Prüfungen tatsächlich
gelaufen sind (mit Zahlen, Datum und Befehl) und was offen ist. Er ersetzt nicht die Detailberichte:
[security-review.md](security-review.md) (Sicherheit und Lasttest), [design-review.md](design-review.md) (Design und
Barrierefreiheit), [STATUS.md](STATUS.md) (laufender Stand und Ops-Drill). Hier steht nur, was ausgeführt wurde.
Version 0.1.0 ist noch nicht als Release erschienen; der Quellcode ist seit 2026-12-05 öffentlich unter https://github.com/KronigDev/bidrix (kein Release-Image).

## Was Bidrix ist

Bidrix ist eine selbst gehostete, quelloffene (MIT) Multiplayer-Quizshow im Bietformat „Wer bietet mehr?“ für
Spieleabende, Discord-Runden und Streams. Zu jeder Frage gibt es eine geheime, geschlossene Lösungsliste. Die Seiten
(Teams oder Einzelspieler) sammeln während der Überlegungszeit Begriffe in geschützten Listen, bieten danach reihum,
wie viele sie nennen können, und wer das Höchstgebot hält, muss es beweisen; drei falsche Begriffe, und die Gegner
erhalten die Punkte. Eine Regie führt die Show über ein Regiepult, eine Präsentationsansicht für Fernseher und OBS
zeigt nur Öffentliches.

Technisch: ein autoritativer Node-Server (Fastify, Socket.IO) mit einer reinen Spiel-Engine (`packages/game-engine`),
React-Frontend (`apps/web`), PostgreSQL 19 als einzige Persistenz, ausgeliefert als Docker-Compose-Stack. Bidrix ist
aus Listrix hervorgegangen (Fork in Commit `9c2770d`, Herkunft in [NOTICE.md](../NOTICE.md)); Listrix wurde dabei nur
gelesen.

## Was gebaut wurde

Umgesetzt nach dem Plan [`docs/superpowers/plans/2026-12-04-bidrix.md`](superpowers/plans/2026-12-04-bidrix.md)
(24 Tasks, Spezifikation [`docs/superpowers/specs/2026-12-04-bidrix-design.md`](superpowers/specs/2026-12-04-bidrix-design.md)),
69 Commits auf `dev` über `main` hinaus (Stand vor diesem Bericht).

- **Spiel:** Einführung mit Länge der Lösungsliste, Überlegungszeit (Standard 300 s), Bieten reihum mit Erhöhen und
  Passen, Beweis mit Kreuzen, Auflösung, Zwischenstand, Stechrunde. Wertung nach Original (Erfolg: Gebot für den
  Bieter; drei Kreuze: Gebot für die Gegner, im Einzelmodus je die Hälfte, abgerundet), dazu konfigurierbare
  Varianten. Regeln: [rules.md](rules.md), Zustandsmaschine: [game-state-machine.md](game-state-machine.md).
- **Teams und Einzelspieler:** 2–8 Teams mit je bis zu 8 Mitgliedern, Teamwahl durch Spieler oder Regie, leere Teams
  und Gastspieler ohne Gerät (Spiel rein mündlich führbar).
- **Listen:** private Liste je Spieler, live synchronisierte Teamliste je Team; Einträge lassen sich im Beweis
  einreichen.
- **Regie:** stellvertretende Gebote und Begriffe, Zuschlag, Kreuze, Beweis beenden, Runde beenden/überspringen/
  wiederholen, Undo (bis 50 Schritte), Pause, Punktekorrektur mit Begründung, Tastenkürzel.
- **Ansichten:** Regiepult, Spieler (mobil zuerst), Präsentation 16:9 mit OBS-Transparenz, Zuschauer per Link;
  Deutsch und Englisch, hell und dunkel.
- **Verwaltung:** Fragensets mit Editor, Import/Export (JSON, CSV), Spielhistorie, Benutzer und Instanzeinstellungen,
  API-Tokens.
- **Inhalte:** 15 mitgelieferte Fragensets mit 124 Fragen und 3255 Antworten, je Frage Quelle und Stand
  ([question-sources.md](question-sources.md)).
- **Marke:** eigenes Logo „Gebotspaddel“ als reine Vektorpfade, Assets für hell/dunkel/monochrom, App-Icons, Favicons,
  Social-Preview (`pnpm brand`, [BRAND.md](../BRAND.md), [DESIGN.md](../DESIGN.md)).
- **Betrieb:** `compose.yaml` mit App, einmaliger Migration und PostgreSQL ohne Host-Port; Backup-, Restore- und
  Probe-Restore-Skripte; Anleitung für Reverse Proxy und HTTPS ([operations.md](operations.md)).

## Verifikation

Alle Läufe am 2026-12-05 auf Windows 11 Home (AMD Ryzen AI 7 350, 16 logische Kerne), Node 24.11.1, Docker 29.7.2,
pnpm 12.26.0 über `npx -y pnpm@12.26.0 …`, Branch `dev` auf Stand `fc7e717` plus die Doku-Änderungen dieses Berichts.

### Gesamtlauf 2026-12-05 (Task 24, Teil C)

| Prüfung                        | Befehl                                                              | Ergebnis                                                                                                     |
| ------------------------------ | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Typprüfung                     | `pnpm typecheck` (`tsc -b`)                                         | grün, Exit 0                                                                                                 |
| Lint                           | `pnpm lint` (ESLint, typgeprüft)                                    | grün, Exit 0 (46 s)                                                                                          |
| Formatierung                   | `pnpm format:check`                                                 | grün („All matched files use Prettier code style!“)                                                          |
| Unit- und Integrationstests    | `pnpm test` (Vitest, Server gegen PostgreSQL 19 per Testcontainers) | 73 Testdateien, 977 Tests grün, 0 übersprungen, 91 s                                                         |
| E2E, alle Browser              | `pnpm e2e` (Build + Playwright, 1 Worker, keine Wiederholungen)     | 17 von 17 grün in 11,2 min: Chromium 11, Firefox 1, WebKit 5; kein Flake in diesem Lauf                      |
| Docker-Image                   | `docker build -t bidrix:local -f docker/Dockerfile .`               | Exit 0, 330 MB                                                                                               |
| Produktionsstack               | `docker compose -p bidrix --env-file <wegwerf>/.env up -d --wait`   | Exit 0 in 15 s; `bidrix-db` und `bidrix-app` healthy, `bidrix-migrate` beendet; App nur auf `127.0.0.1:8090` |
| Härtung im laufenden Container | `docker inspect bidrix-app`, `docker exec bidrix-app id`            | `uid=1000(node)`, Root-FS schreibgeschützt, `CapDrop=[ALL]`, `no-new-privileges:true`                        |
| Smoke-Test gegen den Stack     | Skript mit `scripts/load/client.ts` (HTTP und Socket.IO)            | siehe unten, alles bestanden                                                                                 |
| Backup                         | `scripts/ops/backup.sh`                                             | Exit 0, `bidrix-20261205T013912Z.dump` (507 873 Bytes) plus `.sha256`                                        |
| Probe-Restore                  | `scripts/ops/verify-backup.sh <dump>`                               | Exit 0, „Backup OK“; Zeilen u. a. `question_sets 15`, `questions 124`, `answers 3255`, `users 1`, `rooms 1`  |
| Aufräumen                      | `docker compose -p bidrix … down -v`                                | Container, Volumes `bidrix-db-data`/`bidrix-data` und Netze entfernt; `docker ps -a` vorher = nachher        |

Smoke-Test im Einzelnen: `GET /api/health` → `{"status":"ok"}`, `GET /api/ready` → `{"status":"ready"}`, `GET /`
→ 200 `text/html`, Titel „Bidrix“, mit Content-Security-Policy; App-Log beim ersten Start: 15 mitgelieferte Sets
importiert; `POST /api/setup` mit dem Token aus `/data/setup-token.txt`, danach Login als Admin; 15 Fragensets
sichtbar; Raum angelegt (6-stelliger Code); Regie-Socket verbunden (Zustand v0, Phase `lobby`); Spieler über
`POST /api/join/{code}` beigetreten und Spieler-Socket verbunden (Zustand v1).

Die Geheimnisse des Laufs stammten aus `openssl rand -hex 32` in einer Wegwerf-`.env` außerhalb des Repositorys; sie
wurde danach gelöscht. Die fremden Container auf dem Rechner (`destiny-postgres`, `kalti-*`) wurden nicht angefasst.

### Frühere Läufe, auf die sich dieser Bericht stützt

| Prüfung                                  | Datum      | Ergebnis                                                                                                                                        | Beleg                                             |
| ---------------------------------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| Ops-Drill: Parallelbetrieb mit Listrix   | 2026-12-04 | beide Stacks gleichzeitig healthy, getrennte Namen, Volumes, Netze, Ports                                                                       | [STATUS.md](STATUS.md#ops-drill-2026-12-04)       |
| Ops-Drill: Datenverlust und Restore      | 2026-12-04 | Volume gelöscht, `restore.sh` → Zeilen identisch mit dem Stand vor dem Backup; zweiter Drill mit echter Runde nach `docker compose down`        | [STATUS.md](STATUS.md#ops-drill-2026-12-04)       |
| Sicherheitsreview                        | 2026-12-05 | 6 Befunde (2 mittel, 3 niedrig, 1 hoch laut Audit, nur Werkzeuge), alle behoben; F1–F5 mit vorher rotem Test, F6 per Override                   | [security-review.md](security-review.md)          |
| `pnpm audit --prod` / vollständig        | 2026-12-05 | „No known vulnerabilities found“ / 5 moderat in Dev-Werkzeugen, 0 hoch                                                                          | [security-review.md](security-review.md)          |
| Lasttest 10 Räume × 8 Spieler × 2 Runden | 2026-12-05 | 90 Sockets, 690 Kommandos, ACK p50/p95/p99 21,2/119,0/127,3 ms, 0 Fehler, 20/20 Doppeltipps abgewiesen                                          | [security-review.md](security-review.md#lasttest) |
| Lasttest 30 Räume × 8 Spieler × 2 Runden | 2026-12-05 | 270 Sockets, 2 070 Kommandos, ACK p50/p95/p99 30,2/469,4/523,9 ms, 0 Fehler, 60/60 Doppeltipps abgewiesen; Server-CPU max 131 %, RSS max 328 MB | [security-review.md](security-review.md#lasttest) |
| Design- und Barrierefreiheitsreview      | 2026-12-05 | 3 Screenshot-Läufe à 384 Aufnahmen (55 Ansichten, 5 Viewports × 2 Themes); 11 Befunde behoben, 2 angenommen; axe ohne Befund                    | [design-review.md](design-review.md)              |
| Tastaturdurchlauf                        | 2026-12-05 | 9 Ansichten, nach den Fixes jeder Tab-Stopp mit sichtbarem Ring; Aktionen per Tastatur ausführbar                                               | [design-review.md](design-review.md)              |

Die Lasttests liefen gegen einen eigenen Stack (PostgreSQL 19 im Container, echter Server) auf demselben Rechner wie
der Lastgenerator; Rohdaten unter `scripts/load/results/` (nicht im Git).

**E2E-Stabilität:** In Task 22 gab es in Lauf C einen WebKit-Flake, der danach behoben wurde; die Läufe D und E
(je 17/17) und dieser Lauf (17/17) waren ohne Flake. Die Suite läuft ohne automatische Wiederholungen
(`retries` nicht gesetzt).

## Anforderungen aus dem Auftrag

Abgleich mit [auftrag.md](auftrag.md). „Erfüllt“ heißt: umgesetzt und durch die genannten Tests oder Prüfungen
belegt. Wo etwas nur teilweise oder gar nicht erfüllt ist, steht das ausdrücklich da.

### Grundlage, Projekt und Spielprinzip

| Anforderung                                                      | Stand                     | Wo                                                                                                                                                                                                                                                                                                                                    |
| ---------------------------------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Listrix analysieren und als Grundlage nutzen                     | erfüllt                   | Fork `9c2770d`, Übernahmen und Entfernungen in Spezifikation §4–5 und [NOTICE.md](../NOTICE.md)                                                                                                                                                                                                                                       |
| Listrix nicht verändern                                          | erfüllt                   | Listrix nur gelesen; im Ops-Drill `git status` dort vorher/nachher leer ([STATUS.md](STATUS.md#ops-drill-2026-12-04))                                                                                                                                                                                                                 |
| Eigenes Projekt, eigenes Git-Repository, unabhängig von Listrix  | erfüllt                   | `C:\Users\Niklas\Documents\Programmierzeugs\Bidrix`, eigenes Repository (`main`, `dev`)                                                                                                                                                                                                                                               |
| Parallelbetrieb mit Listrix ohne Konflikte                       | erfüllt                   | eigene Namen, Volumes, Netze, Port 8090; beide Stacks gleichzeitig gelaufen (Ops-Drill 2026-12-04)                                                                                                                                                                                                                                    |
| Nicht benötigte Funktionen und altes Branding entfernen          | erfüllt                   | Listrix-Spielmodi entfernt; Erwähnungen nur noch in Herkunftshinweisen und Importkompatibilität (`listrix.question-set` v1); Prüfung in Task 23                                                                                                                                                                                       |
| Format am Original orientieren, recherchieren                    | erfüllt mit Einschränkung | Recherchegrundlage war der Text der PietSmiet-Wiki-Seite „Wer bietet mehr?“, den der Auftraggeber im Gespräch bereitgestellt hat; das Standardregelwerk folgt ihm (Spezifikation §2–3, [rules.md](rules.md)). Einschränkung: PietSmiet-Videos wurden nicht ausgewertet, ein eigener automatisierter Abruf von fandom.com war gesperrt |
| Ablauf Frage → Überlegen → Bieten → Beweis → Wertung → Auflösung | erfüllt                   | Engine `packages/game-engine` (Tests `bidding`, `proving`, `scoring`, `resolution`, `fuzz`); E2E `game.spec.ts`                                                                                                                                                                                                                       |
| Bluffen und Überbieten möglich                                   | erfüllt                   | freies Bieten bis zur Obergrenze, Gebote verraten keine Listen; Lösungsliste nur in der Regie                                                                                                                                                                                                                                         |
| Einzelspieler und Teams                                          | erfüllt                   | E2E `game.spec.ts` (2 Teams × 2) und `solo.spec.ts` (3 Spieler, Halbierung abgerundet)                                                                                                                                                                                                                                                |
| Regelvarianten bei der Raumerstellung, Standard = Original       | erfüllt                   | `packages/shared/src/schemas/game-config.ts`, [rules.md](rules.md)                                                                                                                                                                                                                                                                    |

### Funktionen

| Anforderung                                                       | Stand   | Wo                                                                                                       |
| ----------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------- |
| Raum- und Lobbyverwaltung, Räume konfigurieren                    | erfüllt | Regie-Lobby; Tests `rooms.test.ts`, `lobby.test.ts`                                                      |
| Beitritt über Code, Link, QR-Code, ohne Registrierung             | erfüllt | Spieler-Token je Raum ([roles.md](roles.md)); QR auf der Präsentation; E2E-Beitritt                      |
| Teamverwaltung                                                    | erfüllt | Teamwahl durch Spieler oder Regie, Gastspieler; `teams.test.ts`                                          |
| Private und gemeinsame Teamlisten                                 | erfüllt | `team-notes.test.ts`, Leak-Prüfung in `game.spec.ts` (Teamliste nur im eigenen Team, auch im WS-Verkehr) |
| Konfigurierbare Überlegungs-, Biet- und Antwortzeit               | erfüllt | Spielvorgaben je Raum und Instanz; `timer.test.ts`                                                       |
| Bietsystem mit Gebotshistorie                                     | erfüllt | `bidding.test.ts`; Gebotsleiter auf Präsentation und Liste „Gebote“ beim Spieler                         |
| Beweisphase mit Fortschrittsanzeige                               | erfüllt | Fortschritt und Kreuze in allen Ansichten; `proving.test.ts`                                             |
| Moderatorsteuerung, manuelle Bewertung                            | erfüllt | Regiepult; nie automatische Wertung; E2E Runde 3 (Regie erfasst für beide Seiten)                        |
| Punktevergabe, Korrekturen, Undo, Pause                           | erfüllt | `scoring.test.ts`, `undo.test.ts`, `pause.test.ts`                                                       |
| Zwischenstände, Endergebnisse                                     | erfüllt | Auflösung, Zwischenstand, Endstand; E2E prüft Endstand bei Regie, Spielern und Bühne                     |
| Echtzeit, automatische Wiederverbindung                           | erfüllt | Socket.IO; E2E `reconnect.spec.ts`                                                                       |
| Persistente Spielstände                                           | erfüllt | PostgreSQL; Neustart pausiert und stellt wieder her (`recovery.test.ts`, E2E `restart.spec.ts`)          |
| Fragenset-Verwaltung, Editor, Import/Export                       | erfüllt | `question-sets.test.ts`, [question-set-format.md](question-set-format.md)                                |
| Spielhistorie                                                     | erfüllt | `history.test.ts`; im Ops-Drill nach Restore geprüft                                                     |
| Benutzer- und Instanzverwaltung                                   | erfüllt | `admin.test.ts`, Verwaltung im Frontend                                                                  |
| Zuschaueransicht, Präsentationsmodus (OBS, TV)                    | erfüllt | `/watch/…`, `/display/…` mit `?transparent=1`; axe-geprüft; Screenshots 1920 × 1080 und 1280 × 720       |
| Regie erfasst Gebote und Antworten stellvertretend                | erfüllt | E2E `game.spec.ts` Runde 3, `solo.spec.ts`                                                               |
| Eindeutige Anzeige von Phase, Zug, Gebot, Zeit, Restbedarf, Stand | erfüllt | Statusband des Spielers; geprüft im Design-Review (Screenshots aller Phasen)                             |

### Fragen und Fragensets

| Anforderung                                           | Stand     | Wo                                                                                                                                                                                                                              |
| ----------------------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Spielbereite Sets aus vielen Themenbereichen          | erfüllt   | 15 Sets, 124 Fragen, 3255 Antworten (alle 14 genannten Bereiche plus „Klassiker“)                                                                                                                                               |
| Antworten geprüft, Quellen und Stand, nichts erfunden | erfüllt   | Autor- und getrennter Prüfdurchgang, Websuche für veränderliche Fakten; Quelle und `asOf` je Frage ([question-sources.md](question-sources.md))                                                                                 |
| Originalfragen aus dem Wiki als Grundlage             | teilweise | Themen aus der vom Auftraggeber bereitgestellten Wiki-Seite dienten als Ideen; Listen und Formulierungen sind eigene Arbeit, kein Wiki-Text (CC BY-SA). Ein eigener automatisierter Abruf der Wiki-Seite war gesperrt (Task 20) |
| Urheberrechte beachten                                | erfüllt   | keine kopierten Fragensammlungen, keine PietSmiet-Assets ([NOTICE.md](../NOTICE.md))                                                                                                                                            |

### Design, Marke, Barrierefreiheit

| Anforderung                                                      | Stand                     | Wo                                                                                                                                                                                    |
| ---------------------------------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Eigenständige Identität, SaaS-Niveau, keine KI-Standardoptik     | erfüllt (Einschätzung)    | [DESIGN.md](../DESIGN.md), [BRAND.md](../BRAND.md); Design-Review mit Screenshots aller Ansichten in 5 Viewports × 2 Themes. Das Qualitätsurteil ist eine Einschätzung, keine Messung |
| Responsiv, Smartphone, Dark und Light Mode                       | erfüllt                   | Screenshot-Matrix 375–1920 px, beide Themes; Befunde bei 768 px behoben                                                                                                               |
| Mikrointeraktionen, sinnvolle Animationen, reduzierte Bewegung   | erfüllt                   | Emil-Review in [design-review.md](design-review.md#emil-design-eng--bewegung)                                                                                                         |
| Barrierefreiheit                                                 | erfüllt mit Einschränkung | axe WCAG 2.2 A/AA ohne Befund in Chromium und WebKit, Tastaturdurchlauf, Kontrastrechnung; Lösungen in der Auflösung werden auf der Bühne nicht angesagt                              |
| Deutsch Standard, Englisch                                       | erfüllt                   | `apps/web/src/lib/i18n.ts` (de, en), `i18n.test.ts`                                                                                                                                   |
| Logo als echtes SVG, Assets hell/dunkel, Icons, Favicons, Social | erfüllt                   | `assets/brand/`, `apps/web/public/brand/`, erzeugt mit `pnpm brand`; Markentest                                                                                                       |
| Keine PietSmiet-Logos                                            | erfüllt                   | eigene Bildmarke (Task 13)                                                                                                                                                            |

### Datenbank, Betrieb, Sicherheit, Lizenz

| Anforderung                                                                                                                                              | Stand                 | Wo                                                                                                                                                                       |
| -------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| PostgreSQL als eigener Container, keine Ersatzspeicher, auch nicht in Tests                                                                              | erfüllt               | `compose.yaml` (`bidrix-db`); Servertests über Testcontainers gegen PostgreSQL 19                                                                                        |
| Migrationen, Volumes, Backup, Restore                                                                                                                    | erfüllt               | `bidrix-migrate`, `bidrix-db-data`; Ops-Drill mit Datenverlust und Restore (2026-12-04), Backup und Probe-Restore in diesem Lauf                                         |
| Docker Compose für Linux, sichere Standardkonfiguration                                                                                                  | erfüllt               | keine Standardpasswörter, Root-FS schreibgeschützt, `cap_drop: ALL`, DB ohne Host-Port. Getestet unter Docker Desktop (Windows), **nicht** auf einem Linux-Host          |
| Reverse Proxy und HTTPS                                                                                                                                  | teilweise             | dokumentiert (Caddy, nginx, Traefik, `TRUST_PROXY`, Secure-Cookies bei `https://`), aber nicht hinter einem echten Proxy getestet                                        |
| Offline im LAN                                                                                                                                           | teilweise             | keine externen Abhängigkeiten zur Laufzeit (lokale Schriften, keine CDNs, im Drill geprüft); der Offline-Transport des Images ist dokumentiert, aber nicht durchgespielt |
| Doku für Installation, Konfiguration, Update, Backup, Restore                                                                                            | erfüllt               | [README.md](../README.md), [operations.md](operations.md)                                                                                                                |
| Sicherheitsthemen der Liste (Auth, Rollen, Raumisolation, Geheimnisse, Manipulation, Validierung, Nebenläufigkeit, Sitzungen, Abhängigkeiten, Container) | erfüllt               | Checkliste mit Belegen in [security-review.md](security-review.md); 6 Befunde behoben                                                                                    |
| Keine fest hinterlegten Zugangsdaten, keine Telemetrie                                                                                                   | erfüllt               | statische Prüfungen in `scripts/ops/ops.test.ts`; keine Tracking- oder Telemetrie-Aufrufe                                                                                |
| MIT-Lizenz, Copyright und Drittlizenzen erhalten                                                                                                         | erfüllt               | [LICENSE](../LICENSE), [NOTICE.md](../NOTICE.md), [THIRD_PARTY_LICENSES.md](../THIRD_PARTY_LICENSES.md)                                                                  |
| Autorenidentität nicht erfinden                                                                                                                          | erfüllt mit Vorbehalt | aus Listrix übernommen („Niklas Kronig“), als vom Rechteinhaber zu bestätigen markiert ([publishing.md](publishing.md))                                                  |
| Dezente Zuordnung in der App (Autor, Lizenz, Repository-Link)                                                                                            | erfüllt               | Fußzeile und Dialog „Über Bidrix“ (`AUTHOR_NAME`, `AUTHOR_URL`, `REPOSITORY_URL`)                                                                                        |
| Keine Paywalls, Lizenzserver, Premium-Funktionen                                                                                                         | erfüllt               | nicht vorhanden                                                                                                                                                          |
| GitHub-Veröffentlichung vorbereiten, aber nicht pushen                                                                                                   | erfüllt               | CI-, CodeQL-, Release- und Deploy-Workflows, [publishing.md](publishing.md); nach Zustimmung des Eigentümers am 2026-12-05 veröffentlicht                                |

### Qualitätssicherung

| Anforderung                                                                 | Stand   | Wo                                                                                                         |
| --------------------------------------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------- |
| Automatisierte Tests und echte Browsertests                                 | erfüllt | Vitest und Playwright (Chromium, Firefox, WebKit), siehe Verifikation                                      |
| Multiplayer mit mehreren Spielern und Teams                                 | erfüllt | E2E 2 Teams × 2 Spieler + Regie + Bühne; Einzelmodus mit 3; Lasttest bis 30 Räume × 8 Spieler              |
| Bieten, Phasen, Punkte, private Listen, Wiederverbindung, Persistenz, Regie | erfüllt | Engine-, Server- und E2E-Tests wie oben                                                                    |
| Docker-Betrieb, PostgreSQL, Backup, Wiederherstellung                       | erfüllt | Ops-Drill 2026-12-04 (inkl. Restore nach Datenverlust) und Stack-Lauf in diesem Bericht                    |
| Security-Review, Design-Audit, Accessibility-Audit, Fixes, erneute Prüfung  | erfüllt | [security-review.md](security-review.md), [design-review.md](design-review.md), Gesamtlauf hier            |
| Keine Platzhalterseiten oder Mock-APIs im Produktivbetrieb                  | erfüllt | Entwicklungsseiten (`/dev/…`) nur im Vite-Dev-Server; im Design-Review keine toten Bedienelemente gefunden |
| Ergebnisse und Einschränkungen ehrlich dokumentieren                        | erfüllt | dieser Bericht, [STATUS.md](STATUS.md)                                                                     |

## Verpflichtende Skills

Der Auftrag verlangt Superpowers, Taste, Emil Kowalski und Impeccable. Alle vier waren installiert und wurden genutzt,
aber nicht jedes Werkzeug jedes Skills lief. Belege: Task-Berichte unter `.superpowers/sdd/2026-12-04-bidrix/`
(nicht im Git) und [design-review.md](design-review.md).

- **Superpowers:** `brainstorming` zu Beginn: Der Auftraggeber wählte Ansatz „A“ (Listrix kopieren und anpassen),
  gab das Design mit „ja passt“ frei und wählte die Umsetzung mit Sub-Agenten („mit subagenten“); Ergebnis ist die
  Spezifikation [`docs/superpowers/specs/2026-12-04-bidrix-design.md`](superpowers/specs/2026-12-04-bidrix-design.md).
  Danach Plan im Format von `writing-plans`
  (`docs/superpowers/plans/`, verweist selbst auf `subagent-driven-development`), Umsetzung mit `subagent-driven-development` (je Task ein Implementierer, danach Review mit
  Fix-Runden), `test-driven-development` für Fixes (roter Test vor dem Fix, belegt in den Reviews),
  `verification-before-completion` für die Läufe in diesem Bericht. Der abschließende Gesamt-Review mit frischem
  Reviewer ist gelaufen (Ergebnis „Ready with fixes“, siehe [Abschluss-Review](#abschluss-review)). Der Re-Review der Fixes war ohne Befund; danach wurde `dev` lokal nach `main` gemergt und beide Branches wurden gepusht.
- **Impeccable:** Markenentwicklung (`shape`, Task 13), Designsystem (`context`, Task 14), im Schlussaudit `audit` mit
  dem Detector auf Quelltext (163 Dateien, 0 Funde) und auf gerenderten Entwicklungsseiten. `impeccable critique` lief
  **nicht**; die Punktzahlen 14/20 → 19/20 im Design-Review sind eine eigene Einschätzung nach dem Audit-Raster, kein
  Ausgabewert des Werkzeugs. Die Sub-Agenten des Skills wurden nicht eingesetzt.
- **Taste (`design-taste-frontend`):** in Marke und Designsystem als Geschmacksprüfung (ein System, eine
  Radius-Skala, Kontrast, kein Violett im eigenen Design). Im Schlussaudit lief der Checker `consistency.mjs --quick`
  gegen Spieler- und Bühnenseite. Das Gate (`gate.mjs`) ist **nicht anwendbar** – es setzt eine statische
  Marketingseite aus dem Kit voraus – und lief nicht; die Landing-Page-Regeln des Skills wurden als nicht anwendbar
  eingeordnet.
- **Emil Kowalski (`emil-design-eng`, `animate`):** Bewegungstokens und Regeln im Designsystem (Task 14), im
  Schlussaudit Review aller Animationen (Druckrückmeldung, Dialoge, Menüs, rollende Ziffern, Bühnenszenen,
  reduzierte Bewegung) mit einem behobenen Befund (Schalter-Daumen). `review-animations` war in dieser Umgebung nicht
  installiert.

Browser-Werkzeuge: Playwright für E2E, Screenshots (`apps/web/scripts/screens.ts`, drei Läufe zu je 384 Aufnahmen)
und den Tastaturdurchlauf.

## Abschluss-Review

Der abschließende Gesamt-Review des Branches `dev` (frischer Reviewer) lautete „Ready with fixes“. Alle Befunde wurden
in einer Runde bearbeitet:

- **Doku:** Recherche wahrheitsgemäß beschrieben (Wiki-Text vom Auftraggeber bereitgestellt, Videos nicht ausgewertet,
  eigener Abruf von fandom.com gesperrt), `brainstorming` im Superpowers-Abschnitt ergänzt, die veraltete
  Einschränkung „Ende aus dem ersten Zwischenstand speichert `rounds` = 0“ als behoben (`ae575cc`) markiert, aus
  Listrix übernommene Verweise auf deren Abschlussbericht und GitHub-Läufe in `docs/decisions/plan-3-rulings.md` und
  `plan-4-rulings.md` als Listrix-only gekennzeichnet.
- **Spielende in der Auflösung (`f240c07`):** Endete das Spiel in `round_resolution` nach dem Beweis per
  „Spiel beenden“, waren die Punkte der Runde gebucht, die Runde fehlte aber in `roundScores`, in
  `game_history.payload.rounds` und in `rounds`. Jetzt hält `game.end` den Rundenstand fest (auch pausiert), zählt die
  Runde, und der Server speichert die Rundenzusammenfassung am `game.end`-Ereignis. Rote Tests vorher: Engine
  (`resolution.test.ts`) und Server (`game-service.test.ts`, „ending from round_resolution after the proof counts the
  scored round in the history“). `game.end` bleibt Undo-Grenze.
- **Übergangstabelle (`f240c07`):** `score.adjust` und `undo` sind in `finished` nicht mehr erlaubt – der Server führte
  sie für beendete Spiele nie aus, und die Regie bietet sie dort nicht an. Tests entsprechend angepasst.

Prüfungen nach den Fixes (2026-12-05, Stand `f240c07` plus Doku): `pnpm typecheck` grün, `pnpm lint` grün,
`pnpm format:check` grün, `pnpm test` 73 Testdateien und 983 Tests grün, `pnpm e2e --project=chromium e2e/game.spec.ts
e2e/solo.spec.ts` 2 von 2 grün (49,5 s). Firefox und WebKit liefen in dieser Runde nicht erneut. Der Re-Review der Fixes war ohne Befund; danach wurde `dev` lokal nach `main` gemergt und beide Branches wurden gepusht.

## Bekannte Einschränkungen und offene Punkte

**Vor einer Veröffentlichung (Eigentümer):**

- **Veröffentlicht am 2026-12-05** mit ausdrücklicher Zustimmung des Eigentümers als öffentliches Repository
  [https://github.com/KronigDev/bidrix](https://github.com/KronigDev/bidrix); `dev` und `main` sind gepusht. Ein Release-Image gibt es nicht.
- **Marken- und Namensprüfung „Bidrix“ nicht durchgeführt** (DPMA, EUIPO/TMview, GitHub, npm, Docker Hub, Websuche).
- Rechteinhaber („Niklas Kronig“, aus Listrix übernommen) und die Git-Identität der Commits sind vom Eigentümer zu
  bestätigen; `REPOSITORY_URL` zeigt standardmäßig auf https://github.com/KronigDev/bidrix.
- Der Deploy-Workflow (`.github/workflows/deploy.yml`) läuft nur, wenn die Repository-Variable `BIDRIX_DEPLOY` auf
  `true` steht und ein selbst gehosteter Runner `bidrix-prod` existiert. Er wurde nie ausgeführt; CI, CodeQL
  und Release-Workflow liefen bis zur Veröffentlichung nie auf GitHub.

**Nicht oder nur teilweise geprüft:**

- Docker-Betrieb nur unter Docker Desktop auf Windows, nicht auf einem Linux-Host; kein Test hinter einem echten
  Reverse Proxy mit HTTPS; Offline-Transport des Images nicht durchgespielt.
- PietSmiet-Videos wurden nicht ausgewertet; fandom.com war für eigene automatisierte Abrufe gesperrt. Das
  Standardregelwerk folgt dem vom Auftraggeber bereitgestellten Text der Wiki-Seite (Spezifikation §2).
- Lasttest nur auf einem Rechner (Lastgenerator, Server und Datenbank teilten sich die CPU); bei 30 Räumen × 8
  Spielern stieg die Teamlisten-Latenz unter gleichzeitigem Ansturm auf p95 506 ms ([security-review.md](security-review.md#lasttest)).
- Kein Penetrationstest einer laufenden Installation; das Sicherheitsreview ist Code-Review plus Tests. Der Skill
  `security-review` ließ sich ohne Remote (`origin/HEAD`) nicht starten und wurde manuell nach demselben Schema
  nachvollzogen.
- `impeccable critique` lief nicht; das Gate von `design-taste-frontend` ist nicht anwendbar (siehe oben).
- Nicht fotografiert: Verlaufsdetails, Einzelmodus, Dialoge außer dem Bestätigungsdialog (axe und E2E decken sie ab).
- axe läuft nicht in Firefox: der Inhaltsprozess von Firefox stürzte unter Windows sporadisch in axe-core ab
  (Werkzeugproblem, in `e2e/playwright.config.ts` dokumentiert). Firefox prüft nur den Spielablauf.

**Bekannte Einschränkungen im Produkt:**

- In Firefox wachsen die Textfelder im Fragenset-Editor nicht mit (`field-sizing: content` fehlt dort).
- Präsentation und Zuschauer-Ansicht kündigen in der Auflösung aufgedeckte Lösungen nicht für Screenreader an.
- `points` je Antwort wird gespeichert und exportiert, vom Spiel aber nicht verwendet.
- Ein Node-Prozess je Instanz, keine horizontale Skalierung; weitere Grenzen in
  [ARCHITECTURE.md](../ARCHITECTURE.md#bekannte-grenzen) (u. a. `eventsFor`, `bids` behält zurückgenommene Gebote).
- `game_history.rounds` zählt `roundsPlayed` und ist 0, wenn das Spiel vor der ersten gewerteten Runde endet
  ([api.md](api.md#spielhistorie)). Behoben sind dagegen: Ende aus dem Zwischenstand der ersten Runde (`ae575cc`) und
  Ende in der Auflösung nach dem Beweis (`f240c07`, siehe [Abschluss-Review](#abschluss-review)).
- Angenommene Design-Befunde mit Begründung (11-px-Metadaten, Spielerseite ohne Sprunglink, Breiten-Übergang am
  Beweisbalken der Regie, Grundlinie des Logo-Schilds): [design-review.md](design-review.md#befunde-und-status).
- `pnpm audit` (vollständig): 5 moderate Hinweise in Entwicklungswerkzeugen (drizzle-kit, testcontainers), akzeptiert;
  `pnpm audit --prod` ohne Befund.

- E2E-Stabilität: In Task 22 trat in WebKit einmal ein Flake auf (behoben); seither drei Läufe ohne Flake (siehe
  Verifikation). WebKit ist mit rund 5,8 von 11,2 min der langsamste Teil der Suite.
