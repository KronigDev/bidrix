# Sicherheit

## Sicherheitslücken melden

Bitte melde Sicherheitslücken **vertraulich** und nicht als öffentliches Issue, Pull Request oder in einer
Diskussion. Nutze dafür die private Meldefunktion von GitHub des Repositorys, aus dem du Bidrix beziehst:
Reiter **Security** → **Report a vulnerability** (Adresse `<repository-url>/security/advisories/new`). Die
Maintainer schalten diese Funktion bei der Veröffentlichung ein ([docs/publishing.md](docs/publishing.md)).

Hilfreich sind:

- betroffene Version (`/api/instance` liefert sie) und Installationsart (Docker Compose, eigenes Setup),
- eine Beschreibung der Lücke und ihrer Auswirkung,
- Schritte zum Nachvollziehen, idealerweise mit minimalem Beispiel,
- ob und wo die Lücke bereits bekannt ist.

Teste bitte nur gegen eigene Installationen, greife nicht auf fremde Daten zu und beeinträchtige keine fremden
Instanzen. Nach einer Meldung bestätigen die Maintainer den Eingang, bewerten die Lücke, stimmen den Zeitpunkt der
Veröffentlichung mit dir ab und nennen dich auf Wunsch im Advisory.

## Unterstützte Versionen

Bidrix ist in Version 0.x; 0.1.0 ist noch nicht veröffentlicht. Sicherheitskorrekturen erscheinen für die jeweils
neueste veröffentlichte Version; ältere Versionen erhalten keine Backports. Updates: [README.md](README.md#updates).

| Version | Unterstützt |
| ------- | ----------- |
| 0.1.x   | ja          |

## Sicherheitsmodell

Bidrix ist für den Betrieb im eigenen Netz oder hinter einem HTTPS-Reverse-Proxy gedacht. Angemeldete Konten
(Administrator, Moderator) gelten als vertrauenswürdig für ihre eigenen Räume und Fragensets; Spieler, Zuschauer und
Präsentationsansichten gelten als nicht vertrauenswürdig. Rollen und Sichtbarkeiten: [docs/roles.md](docs/roles.md).

### Schutzziele

- Unaufgedeckte Lösungen und Aliasse verlassen den Server nur zum Regiepult des Raums.
- Private Antwortlisten sind nur für ihre Eigentümer lesbar – auch nicht für Regie, Zuschauer oder Präsentation.
- Teamlisten sind nur für die aktuellen Mitglieder des Teams lesbar; wer das Team wechselt, verliert den Zugriff sofort.
- Ungewertete Begriffe im Beweis sehen nur die Regie und die Mitglieder der Beweisseite.
- Eine verdeckte Länge der Lösungsliste (`showAnswerCount` aus) erscheint weder in Ansichten noch in Fehlermeldungen
  (`bidding.maxBid` ist dann `null`, die Meldung zu `BID_TOO_HIGH` nennt keine Zahl). Eine Obergrenze lässt sich aber
  ableiten: Wird ein Gebot als zu hoch abgelehnt oder endet die Bietphase automatisch, weil ein Gebot die Obergrenze
  erreicht, wissen die Spieler, dass die Liste höchstens bzw. genau so lang ist. Das ist eine Eigenschaft der Regel
  `maxBid: 'answer_count'`; wer das vermeiden will, wählt `maxBid: 'unlimited'`.
- Kein Client kann Aktionen einer anderen Rolle, eines anderen Spielers oder eines anderen Raums auslösen.
- Doppelt gesendete Aktionen werten nie doppelt; Spielzustände bleiben nach Fehlern und Neustarts konsistent.

### Umgesetzte Maßnahmen

**Spielaktionen**

- Der Server ist autoritativ. Jede Aktion: Zod-Validierung → Rollen-, Raum- und Teilnehmerprüfung → Transaktion mit
  `SELECT … FOR UPDATE` → Versions- und Idempotenzprüfung (`actionId`, eindeutig je Spiel) → COMMIT → erst dann
  Broadcast und Bestätigung.
- Den Akteur bestimmt die Verbindung, nie der Payload. Spieler-Verbindungen dürfen nur `player.ready`,
  `player.chooseTeam`, `thinking.done`, `bid.place`, `bid.pass` und `proof.submit` senden; Payloads mit `sideId` oder
  `playerId` werden abgewiesen, die Seite leitet der Server aus Verbindung und Spielzustand ab.
- Spielerkommandos tragen keine `expectedVersion`. Ein zweiter Tipp (neue `actionId`) wertet trotzdem nie doppelt:
  Gebot und Pass scheitern am Zugrecht bzw. am Höchstgebot, `player.ready`/`thinking.done`/`player.chooseTeam` setzen
  nur einen Wert, und ein Begriff, der für dieselbe Seite noch auf eine Wertung wartet, wird mit `ALREADY_PENDING`
  abgewiesen.
- Rollenprojektionen werden aus erlaubten Feldern neu aufgebaut (`projectPublic`, `projectPlayer`), nicht durch
  Weglassen; Spieler erhalten eine Ansicht je Seite, Teamlisten gehen nur an den Socket-Raum des Teams, der vor jedem
  Versand mit dem Spielzustand abgeglichen wird. Antwort-IDs im Spiel sind serverseitig vergebene UUIDs.
  Antworterkennung läuft nur auf dem Server.
- Socket.IO: Origin-Prüfung beim Handshake (Schutz vor Cross-Site-WebSocket-Hijacking), höchstens 64 KiB je
  Nachricht, höchstens 20 Kommandos je 5 s (Regie: 100), 10 Änderungen der privaten Liste und 10 Teamlisten-Operationen
  je Sekunde pro Verbindung, Abweisung von
  `__proto__`/`constructor`/`prototype`-Schlüsseln. Regie-Sitzungen werden vor jedem Kommando und alle 30 s neu
  geprüft; widerrufene Sitzungen verlieren die Verbindung.

**Anmeldung und Sitzungen**

- Passwörter mit Argon2id (m = 19 MiB, t = 2, p = 1; OWASP-Mindestwerte), 10–200 Zeichen, keine Standardpasswörter.
  Bei unbekanntem Benutzernamen wird trotzdem ein Hash berechnet (kein Timing-Hinweis auf existierende Konten).
- Sitzungen: opake 256-bit-Tokens im Cookie `bx_sid` (HttpOnly, SameSite=Lax, Secure bei HTTPS), in der Datenbank
  nur als SHA-256. Neue Sitzung bei Anmeldung und Passwortwechsel; Leerlauf- und absolute Ablaufzeit
  (`SESSION_IDLE_HOURS`, `SESSION_ABSOLUTE_DAYS`); Widerruf einzelner oder aller Sitzungen.
- CSRF: zustandsändernde `/api/`-Anfragen brauchen die exakte `Origin` (bzw. `Referer`) und den Header
  `X-Bidrix-CSRF`, der dem Cookie `bx_csrf` entsprechen muss. Ausgenommen sind nur Anfragen mit
  `Authorization: Bearer` **ohne** Cookies (API-Tokens), weil Browser diese nicht automatisch senden. Maßgeblich ist
  die gefundene Route, nicht die rohe URL (`/%61pi/…` wird genauso geprüft).
- Spieler: raumgebundenes 256-bit-Token im HttpOnly-Cookie `bx_p_<roomId>`, in der Datenbank nur als Hash. Raum-PINs
  werden mit Argon2id gespeichert.
- Zuschauer- und Präsentationslinks: 192-bit-Tokens, jederzeit neu erzeugbar (der alte Link wird sofort ungültig).
- Setup: Solange kein Administrator existiert, erzeugt der Server bei jedem Start ein neues Setup-Token (60 Minuten
  gültig, ältere Tokens werden verworfen). Der Klartext steht **im Log** (`Setup-Token: …`) und in
  `DATA_DIR/setup-token.txt` (Rechte 0600), in der Datenbank nur der Hash. Wer bis zum Setup Container-Logs lesen
  kann, kann den ersten Administrator anlegen. Nach dem Setup ist das Token verbraucht, die Datei wird gelöscht und
  es entstehen keine neuen Tokens mehr; alte Log-Zeilen sind dann wertlos. Rotation ohne Neustart:
  `node src/cli.ts setup-token` (nur solange kein Administrator existiert).
- Persönliche API-Tokens (`bxp_…`): Scopes `question-sets:read`/`question-sets:write`, optionales Ablaufdatum,
  höchstens 20 aktive je Benutzer, nur SHA-256 gespeichert, widerrufbar. Sie gelten ausschließlich für `/api/v1`.

**HTTP**

- `@fastify/helmet` mit strikter Content-Security-Policy (`default-src 'self'`, keine Inline-Skripte,
  `frame-ancestors 'none'`, `object-src 'none'`), HSTS bei HTTPS-Origin.
- Body-Limit 1 MiB, Längenlimits in allen Schemas, strikte Objekte gegen unerwartete Felder.
- Rate-Limits: Setup 5 je 15 min, Anmeldung 10 je 15 min (pro IP und Benutzername), Beitritt 30 je Minute,
  falsche PIN 10 je 15 min (pro IP und Raum), API v1 60 je Minute (pro Token).
- Proxy-Header (`X-Forwarded-*`) werden nur mit ausdrücklichem `TRUST_PROXY` ausgewertet.
- Logs schwärzen Cookies, `Authorization`, CSRF-Header, `Set-Cookie`, Passwörter, Tokens und PINs; Zuschauer- und
  Präsentations-Tokens im Pfad (`/watch/…`, `/display/…`, `/api/spectate/…`, `/api/display/…`) erscheinen im
  Request-Log als `…`. Fehlerantworten enthalten bei Serverfehlern nur „Interner Fehler“ und eine Request-ID.
- CSV-Export entschärft Zellen, die mit `=`, `+`, `-`, `@`, Tab oder Wagenrücklauf beginnen (Formel-Injektion).
- Medien sind nur Text-Referenzen; der Server ruft keine fremden URLs ab.

**Betrieb**

- Container als UID 1000, schreibgeschütztes Root-Dateisystem, keine Linux-Capabilities, `no-new-privileges`,
  Speicherlimits, kein Docker-Socket.
- PostgreSQL ohne Host-Port im internen Netz, SCRAM-SHA-256; die App läuft mit einer Rolle ohne DDL-Rechte,
  Migrationen mit einer getrennten Owner-Rolle in einem eigenen kurzlebigen Container.
- Images per Tag und Digest fixiert; Release-Images mit SBOM und Provenance-Attestierung.
- Datensparsamkeit: private Listen, Teamlisten, Ereignisprotokolle, Spielergebnisse, abgelaufene Sitzungen und Tokens werden
  nach festen bzw. konfigurierbaren Fristen gelöscht.

Details zum Betrieb und zur Verantwortung der Betreiber: [docs/operations.md](docs/operations.md#sicherheit).

### Bekannte Grenzen

- Rate-Limits und die PIN-Sperre liegen im Speicher des einen App-Prozesses; nach einem Neustart beginnen sie neu.
- Ohne HTTPS (reiner LAN-Betrieb mit `http://`) sind Cookies nicht `Secure` und der Verkehr ist unverschlüsselt.
  Das ist nur in einem vertrauenswürdigen Netz vertretbar.
- Im Datenbank-Container existiert der Bootstrap-Superuser `postgres` (Modell des offiziellen Images); ihn verwenden
  nur die Betriebsskripte im Container, er ist von außen nicht erreichbar. `bidrix_owner` (Migrationen) und
  `bidrix_app` (Laufzeit) sind keine Superuser.
- Datenbankpasswörter stehen als Umgebungsvariablen in den Containern und sind für jeden sichtbar, der den
  Docker-Daemon steuern darf.
- Administratoren können alle Räume und Fragensets einsehen und steuern, auch die Lösungen. Private Spielerlisten und
  Teamlisten sehen auch sie nicht über die Anwendung; wer direkten Datenbankzugriff hat, kann sie lesen
  (`private_notes`, `team_notes`), bis die Löschfrist greift.
- Das Setup-Token steht bis zum ersten Setup im Klartext im Container-Log (siehe oben).
- Backups enthalten Passwort-, Sitzungs- und Token-Hashes und müssen entsprechend geschützt werden.
