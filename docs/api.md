# HTTP-API

Bidrix hat zwei HTTP-Schnittstellen:

| Schnittstelle | Zweck                                                                                      | Anmeldung                         | Stabilität                            |
| ------------- | ------------------------------------------------------------------------------------------ | --------------------------------- | ------------------------------------- |
| `/api/v1/…`   | Fragensets für Skripte und KI-Assistenten                                                  | persönliches API-Token (`Bearer`) | versioniert, OpenAPI-Beschreibung     |
| `/api/…`      | Alles, was die Web-Oberfläche braucht (Anmeldung, Räume, Fragensets, Verwaltung, Beitritt) | Cookie-Sitzung + CSRF             | intern, kann sich mit Releases ändern |

Der Spielablauf selbst läuft nicht über HTTP, sondern über Socket.IO: [websocket-events.md](websocket-events.md).

## Maschinenlesbare Beschreibung

Jede Instanz liefert ohne Anmeldung:

- `GET /api/v1/openapi.json` – OpenAPI 3.1 der Fragenset-API (`servers` zeigt auf `<PUBLIC_ORIGIN>/api/v1`).
- `GET /api/v1/schema/question-set.json` – JSON Schema (Draft 2020-12) des Fragenset-Formats, erzeugt aus dem
  Zod-Schema `QuestionSetFileSchema`.

Quelltext: `apps/server/src/api-v1/openapi.ts` und `routes.ts`. Anleitung mit Beispielen:
[ai-lists.md](ai-lists.md).

## Allgemeines

- Anfragen und Antworten sind JSON (`Content-Type: application/json`), höchstens 1 MiB je Anfrage.
- Jede Antwort trägt den Header `x-request-id`.
- Fehler haben immer diese Form; bei Serverfehlern (5xx) lautet `message` nur „Interner Fehler“:

  ```json
  { "error": { "code": "VALIDATION", "message": "…", "requestId": "…", "details": [] } }
  ```

  `details` ist optional (z. B. Validierungsfehler mit Pfaden oder CSV-Fehler mit Zeilennummern).

- Rate-Limits antworten mit `429` und Code `RATE_LIMITED`.

### Anmeldung und CSRF (`/api/…`)

1. `POST /api/auth/login` mit `{ "username", "password" }` setzt die Cookies `bx_sid` (HttpOnly) und `bx_csrf`.
2. Jede zustandsändernde Anfrage (`POST`, `PUT`, `PATCH`, `DELETE`) unter `/api/` braucht
   - einen `Origin`-Header (ersatzweise `Referer`), der exakt `PUBLIC_ORIGIN` entspricht, und
   - den Header `X-Bidrix-CSRF` mit dem Wert des Cookies `bx_csrf`.
3. Vor der Anmeldung (Setup, Beitritt) liefert `GET /api/session/csrf` ein CSRF-Token und setzt das Cookie.

Einmalpasswort (Konto angelegt oder Passwort zurückgesetzt, `mustChangePassword: true`): Bis zum Passwortwechsel
erlauben nur `GET /api/auth/me`, `POST /api/auth/password` und `POST /api/auth/logout`. Alle anderen geschützten
Routen, API-Tokens des Kontos (`/api/v1`) und Regie-Sockets antworten mit `403 PASSWORD_CHANGE_REQUIRED` bzw.
werden abgewiesen.

Ausnahme: Anfragen mit `Authorization: Bearer …` **ohne** Cookies sind vom CSRF-Schutz ausgenommen. Bearer-Tokens
gelten aber nur unter `/api/v1`; umgekehrt gelten Cookie-Sitzungen dort nicht.

## Fragenset-API `/api/v1`

Authentifizierung: `Authorization: Bearer bxp_…` (Token unter **Einstellungen → API-Tokens**). Rate-Limit 60
Anfragen je Minute und Token. Lesen braucht den Scope `question-sets:read`, Schreiben `question-sets:write`.

| Methode  | Pfad                                   | Scope   | Wirkung                                                                                                    |
| -------- | -------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------- |
| `GET`    | `/api/v1/openapi.json`                 | –       | OpenAPI-Beschreibung                                                                                       |
| `GET`    | `/api/v1/schema/question-set.json`     | –       | JSON Schema des Formats                                                                                    |
| `GET`    | `/api/v1/question-sets`                | `read`  | Sichtbare Sets; Filter `q`, `category`, `status` (`draft`, `published`, `archived`), `tag` → `{ sets }`    |
| `POST`   | `/api/v1/question-sets/validate`       | `read`  | Trockenlauf → `{ valid, errors: [{ path, message }], warnings: [{ path, code, message }], questionCount }` |
| `POST`   | `/api/v1/question-sets`                | `write` | Neues Set als privater Entwurf → `201 { id, status: "draft", warnings }`                                   |
| `GET`    | `/api/v1/question-sets/{id}`           | `read`  | → `{ id, status, visibility, latestVersion, set }` (`set` im Austauschformat)                              |
| `PUT`    | `/api/v1/question-sets/{id}`           | `write` | Inhalt vollständig ersetzen → `{ ok, questionCount }`                                                      |
| `DELETE` | `/api/v1/question-sets/{id}`           | `write` | Löschen → `204` (`409 SET_IN_USE`, solange ein offener Raum das Set nutzt)                                 |
| `POST`   | `/api/v1/question-sets/{id}/questions` | `write` | Fragen anhängen, Body `{ "questions": [...] }` → `{ questionCount }`                                       |
| `POST`   | `/api/v1/question-sets/{id}/publish`   | `write` | Veröffentlichen, optional `{ "visibility": "private" \| "instance" }` → `{ version, created }`             |

Fehlercodes dieser API: `UNAUTHORIZED` (401, kein oder ungültiges Token), `INSUFFICIENT_SCOPE` (403), `FORBIDDEN`
(403, Set gehört jemand anderem), `NOT_FOUND` (404), `VALIDATION` (400), `RATE_LIMITED` (429).

`warnings` blockieren nichts; derzeit gibt es nur `TOO_FEW_ANSWERS` (Frage mit weniger als 10 Antworten, siehe
[question-set-format.md](question-set-format.md)). Dateien im älteren Format `listrix.question-set` werden ebenfalls
angenommen und in das Bidrix-Format umgewandelt.

## Interne API `/api`

Die folgenden Endpunkte nutzt die Web-Oberfläche. Sie sind dokumentiert, damit Betreiber und Beitragende wissen, was
existiert; eine stabile Schnittstelle für Dritte ist nur `/api/v1`.

Legende: **öffentlich** = ohne Anmeldung, **Konto** = angemeldet (Moderator oder Administrator), **Admin** = nur
Administrator, **Spieler** = Teilnehmer-Cookie des Raums.

### System und Instanz

| Methode | Pfad                | Zugriff    | Wirkung                                                                                                            |
| ------- | ------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------ |
| `GET`   | `/api/health`       | öffentlich | `{ status: "ok" }`, solange der Prozess läuft                                                                      |
| `GET`   | `/api/ready`        | öffentlich | `{ status: "ready" }` oder `503`, wenn die Datenbank nicht erreichbar ist                                          |
| `GET`   | `/api/session/csrf` | öffentlich | CSRF-Token holen bzw. Cookie `bx_csrf` setzen                                                                      |
| `GET`   | `/api/instance`     | öffentlich | `{ setupRequired, version, authorName, authorUrl, repositoryUrl }`                                                 |
| `POST`  | `/api/setup`        | öffentlich | Ersten Administrator anlegen: `{ token, username, password }` (nur mit gültigem Setup-Token, 5 Versuche je 15 min) |

### Konto

| Methode  | Pfad                        | Zugriff    | Wirkung                                                                   |
| -------- | --------------------------- | ---------- | ------------------------------------------------------------------------- |
| `POST`   | `/api/auth/login`           | öffentlich | Anmelden (10 Versuche je 15 min pro IP und Benutzername)                  |
| `POST`   | `/api/auth/logout`          | –          | Sitzung beenden                                                           |
| `GET`    | `/api/auth/me`              | Konto      | Eigenes Konto                                                             |
| `POST`   | `/api/auth/password`        | Konto      | `{ current, next }`; beendet alle Sitzungen und startet eine neue         |
| `GET`    | `/api/auth/sessions`        | Konto      | Eigene Sitzungen                                                          |
| `DELETE` | `/api/auth/sessions/{id}`   | Konto      | Eine eigene Sitzung beenden                                               |
| `GET`    | `/api/auth/api-tokens`      | Konto      | Eigene API-Tokens (ohne Klartext)                                         |
| `POST`   | `/api/auth/api-tokens`      | Konto      | `{ name, scopes, expiresAt? }` → `201 { id, token }`; Klartext nur hier   |
| `DELETE` | `/api/auth/api-tokens/{id}` | Konto      | Token widerrufen                                                          |
| `GET`    | `/api/history`              | Konto      | Eigene Spielhistorie (`limit` 1–200, Standard 50; `offset`) → `{ items }` |

### Fragensets

Sichtbar sind eigene Sets, veröffentlichte Instanz-Sets und für Administratoren alle Sets. Ändern dürfen nur
Eigentümer und Administratoren.

| Methode  | Pfad                                          | Zugriff | Wirkung                                                          |
| -------- | --------------------------------------------- | ------- | ---------------------------------------------------------------- |
| `GET`    | `/api/question-sets`                          | Konto   | Liste (Filter `q`, `category`, `status`, `tag`)                  |
| `POST`   | `/api/question-sets`                          | Konto   | Leeres Set aus Metadaten anlegen → `201 { id }`                  |
| `GET`    | `/api/question-sets/{id}`                     | Konto   | Set mit Fragen                                                   |
| `GET`    | `/api/question-sets/{id}/published-questions` | Konto   | Fragen der neuesten Version für die Auswahl (ohne Lösungen)      |
| `PATCH`  | `/api/question-sets/{id}`                     | Konto   | Metadaten ändern (Titel, Sichtbarkeit, …)                        |
| `PUT`    | `/api/question-sets/{id}/questions`           | Konto   | Alle Fragen ersetzen                                             |
| `DELETE` | `/api/question-sets/{id}`                     | Konto   | Löschen                                                          |
| `POST`   | `/api/question-sets/{id}/duplicate`           | Konto   | Als privaten Entwurf kopieren → `201 { id }`                     |
| `POST`   | `/api/question-sets/{id}/publish`             | Konto   | Neue Version veröffentlichen → `{ version, created }`            |
| `POST`   | `/api/question-sets/{id}/archive`             | Konto   | Archivieren                                                      |
| `GET`    | `/api/question-sets/{id}/export?format=json`  | Konto   | Download als `.bidrix.json` (`format=csv` für CSV)               |
| `POST`   | `/api/question-sets/import/json`              | Konto   | Datei im Austauschformat importieren → `201 { id, warnings }`    |
| `POST`   | `/api/question-sets/import/csv/preview`       | Konto   | `{ text }` → `{ questions, errors: [{ line, message }] }`        |
| `POST`   | `/api/question-sets/import/csv`               | Konto   | `{ meta, text }` → `201 { id }`; bei Fehlern `400` mit `details` |

Veröffentlichen legt nur bei inhaltlicher Änderung eine neue Version an. Ist der Inhalt (Metadaten, Fragen, Antworten,
ohne IDs) gleich der letzten Version, antwortet der Server mit deren Nummer und `created: false`.

### Räume (Regie)

Räume sieht und steuert nur, wer sie angelegt hat, sowie Administratoren.

| Methode  | Pfad                                 | Zugriff | Wirkung                                                                                               |
| -------- | ------------------------------------ | ------- | ----------------------------------------------------------------------------------------------------- |
| `GET`    | `/api/game-defaults`                 | Konto   | Spielvorgaben der Instanz für neue Räume → `{ config }`                                               |
| `GET`    | `/api/rooms`                         | Konto   | Eigene Räume → `{ rooms }`                                                                            |
| `POST`   | `/api/rooms`                         | Konto   | `{ name, questionSetId, config?, pin?, spectatorsEnabled?, teamNames? }` → `201 { room }`             |
| `GET`    | `/api/rooms/{id}`                    | Konto   | Raumdetails inklusive Code, Links und Regie-Ansicht des Spiels                                        |
| `PATCH`  | `/api/rooms/{id}`                    | Konto   | Name, Fragenset, Konfiguration, PIN (`null` entfernt sie), Zuschauer                                  |
| `POST`   | `/api/rooms/{id}/invitation/rotate`  | Konto   | Neuen Raumcode erzeugen → `{ code }`                                                                  |
| `POST`   | `/api/rooms/{id}/links/rotate`       | Konto   | `{ kind: "spectate" \| "display" }`: neuen Link erzeugen, alter wird ungültig → `{ token }`           |
| `POST`   | `/api/rooms/{id}/lock`               | Konto   | `{ locked }`: Beitritte sperren oder freigeben                                                        |
| `POST`   | `/api/rooms/{id}/restart`            | Konto   | Neues Spiel im selben Raum, optional mit `{ questionSetId }`                                          |
| `POST`   | `/api/rooms/{id}/close`              | Konto   | Raum schließen (trennt alle Verbindungen) → `204`                                                     |
| `GET`    | `/api/rooms/{id}/qr.svg`             | Konto   | QR-Code des Beitrittslinks                                                                            |
| `POST`   | `/api/rooms/{id}/teams`              | Konto   | `{ name, color, expectedVersion? }` → `201 { version, team: { id } }` (nur in der Lobby)              |
| `PATCH`  | `/api/rooms/{id}/teams/{teamId}`     | Konto   | `{ name?, color?, expectedVersion? }` → `{ version }`                                                 |
| `DELETE` | `/api/rooms/{id}/teams/{teamId}`     | Konto   | `{ expectedVersion? }` → `{ version }` (nur in der Lobby)                                             |
| `POST`   | `/api/rooms/{id}/participants`       | Konto   | Gastspieler: `{ name, avatarSeed?, expectedVersion? }` → `201 { version, participant: { id, name } }` |
| `PATCH`  | `/api/rooms/{id}/participants/{pid}` | Konto   | Team zuordnen: `{ teamId \| null, expectedVersion? }` → `{ version }`                                 |

`teamNames` ist ein Paar `[Name 1, Name 2]` für die beiden Standardteams eines neuen Raums im Teammodus (die
Oberfläche schickt lokalisierte Namen; ohne Angabe „Team 1“/„Team 2“). Farben: `coral`, `azure`, `lime`, `violet`,
`amber`, `teal`, `rose`, `slate`. Teamnamen haben 1–40, Spielernamen 1–32 Zeichen (nach Normalisierung).

Team- und Gastspieler-Routen führen ein Engine-Kommando (`team.create`, `team.update`, `team.remove`, `player.add`,
`team.assign`) zusammen mit der Datenbankänderung in einer Transaktion aus und senden danach den neuen Zustand über den
Socket. Fehler: `STALE_VERSION` (409, `expectedVersion` veraltet), `SIDES_FROZEN` (409, Team anlegen/entfernen nach
Spielstart), `TEAM_LIMIT` (409, mehr als 8 Teams oder Mitglieder), `NAME_TAKEN` (409), `ROOM_FULL` (409),
`LATE_JOIN_DISABLED` (409), `INVALID_TRANSITION` (409, z. B. Teams im Einzelmodus), `VALIDATION` (400),
`NOT_FOUND` (404), `FORBIDDEN` (403); sonst `UNAVAILABLE` (503).

Fragenauswahl: `config.questionIds` (geordnete Fragen-IDs aus `published-questions`, `null` = alle in Set-Reihenfolge,
eindeutig, mindestens `config.rounds` Einträge) und `config.shuffleQuestions` (mischt beim Spielstart mit
gespeichertem Seed). Unbekannte IDs → `400 VALIDATION` mit `details[].path = "config.questionIds"`. Ein Set-Wechsel
ohne neue Auswahl setzt `questionIds` auf `null`; Start-Aktualisierung und Neustart verwenden die neueste Version, die
alle gewählten Fragen enthält. Antwort von `published-questions`:
`{ versionNo, questions: [{ id, prompt, category, answerCount }] }` (`409 SET_NOT_PUBLISHED` ohne Version).
`config.maxPlayers` wird auf `MAX_PLAYERS_PER_ROOM` der Instanz begrenzt.

### Beitritt, Spieler, Zuschauer, Präsentation

| Methode | Pfad                          | Zugriff    | Wirkung                                                                                      |
| ------- | ----------------------------- | ---------- | -------------------------------------------------------------------------------------------- |
| `GET`   | `/api/join/{code}`            | öffentlich | Raum zu einem Code (30 Anfragen je Minute)                                                   |
| `POST`  | `/api/join/{code}`            | öffentlich | `{ name, avatarSeed, pin? }` → `201 { roomId, participantId }`, setzt Cookie `bx_p_<roomId>` |
| `GET`   | `/api/play/{roomId}/me`       | Spieler    | Eigene Teilnahme                                                                             |
| `POST`  | `/api/play/{roomId}/leave`    | Spieler    | Raum verlassen                                                                               |
| `GET`   | `/api/spectate/{token}`       | Link-Token | Raum zum Zuschauerlink (nur wenn Zuschauer zugelassen sind)                                  |
| `GET`   | `/api/display/{token}`        | Link-Token | Raum zum Präsentationslink, mit Code und Beitrittsadresse                                    |
| `GET`   | `/api/display/{token}/qr.svg` | Link-Token | QR-Code für die Präsentation                                                                 |

Mögliche Fehler beim Beitritt: `WRONG_PIN` (403), `RATE_LIMITED` (429, nach 10 falschen PINs in 15 min),
`ROOM_LOCKED` (423), `ROOM_FULL` (409), `LATE_JOIN_DISABLED` (409), `NAME_TAKEN` (409).

### Verwaltung (Admin)

| Methode  | Pfad                                   | Wirkung                                                                                          |
| -------- | -------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `GET`    | `/api/admin/users`                     | Alle Benutzer                                                                                    |
| `POST`   | `/api/admin/users`                     | `{ username, role, password? }`; ohne Passwort wird ein Einmalpasswort erzeugt und zurückgegeben |
| `PATCH`  | `/api/admin/users/{id}`                | Benutzername, Rolle, Sperre                                                                      |
| `POST`   | `/api/admin/users/{id}/reset-password` | Einmalpasswort erzeugen; Wechsel bei der nächsten Anmeldung erzwungen                            |
| `DELETE` | `/api/admin/users/{id}/sessions`       | Alle Sitzungen des Benutzers beenden                                                             |
| `GET`    | `/api/admin/rooms`                     | Alle Räume                                                                                       |
| `POST`   | `/api/admin/rooms/{id}/close`          | Raum schließen                                                                                   |
| `GET`    | `/api/admin/settings`                  | Wirksame Instanzeinstellungen                                                                    |
| `PUT`    | `/api/admin/settings`                  | Fristen, Limits, Standardsprache und Spielvorgaben (`gameDefaults`) überschreiben                |
| `GET`    | `/api/admin/system`                    | Version, Laufzeit, Datenbankgröße, Zeilenzahlen, offene Räume, Verbindungen, Heartbeat           |
| `GET`    | `/api/admin/history`                   | Historie aller Spiele                                                                            |
| `DELETE` | `/api/admin/history/{id}`              | Historieneintrag löschen                                                                         |

Hinweis zu `PUT /api/admin/settings`: Der Server speichert nicht nur die geänderten Felder, sondern den vollständigen
wirksamen Stand (Umgebungsvariablen + bisher gespeicherte Werte + Änderung), einschließlich aller `gameDefaults`.
Nach dem ersten Speichern wirken spätere Änderungen an `NOTES_RETENTION_HOURS`, `HISTORY_RETENTION_DAYS`,
`EVENTS_RETENTION_DAYS`, `MAX_ROOMS` oder `MAX_PLAYERS_PER_ROOM` in der Umgebung daher nicht mehr; ebenso übernehmen
gespeicherte Spielvorgaben keine neuen Standardwerte späterer Versionen. Ändern lässt sich das in der Verwaltung oder
durch Löschen der Zeile (`UPDATE bidrix.instance_settings SET settings = '{}' WHERE id = 1;`).

## Spielhistorie

`GET /api/history` (eigene Spiele) und `GET /api/admin/history` (alle) liefern `{ items }`. Ein Eintrag entsteht nur
für Spiele, die regulär enden (`finished`), nicht für abgebrochene:

```ts
{
  id: string;
  roomName: string;
  questionSetTitle: string;
  playedAt: string;           // ISO-Zeitpunkt
  mode: 'teams' | 'solo';     // config.teamMode
  rounds: number;             // gezählte Runden (roundsPlayed), kann 0 sein
  results: { rows: [{ sideId, name, color, score, rank, memberNames }], winners: string[], tie: boolean };
  payload: {
    teamMode: 'teams' | 'solo';
    maxStrikes: number;
    sides: [{ name, color, score, members: string[] }];
    rounds: [{
      prompt: string;
      bid: number | null;
      bidderName: string | null;
      result: 'success' | 'failure' | null;  // null: Runde ohne Beweis beendet
      tiebreak: boolean;
      correct: number | null;
      strikes: number | null;
      reason: 'target' | 'strikes' | 'timeout' | 'host' | null;
      bids: [{ name: string; amount: number | null; timeout?: true; award?: true }]; // amount null = Pass
      awards: [{ name: string; points: number }];                                    // nur Buchungen ≠ 0
    }];
  };
  host: string | null;        // Benutzername der Regie (null, wenn das Konto gelöscht ist)
}
```

`payload.rounds` enthält nur Runden, deren Stand gezählt wurde (`roundScores`), je Rundenindex mit der letzten
Zusammenfassung aus `standings.show` (oder aus `game.end`, wenn das Spiel in der Auflösung nach dem Beweis endet) –
eine wiederholte Runde erscheint also einmal, mit dem Ergebnis des letzten Durchgangs. Die Historie enthält keine privaten Listen und keine eingereichten Begriffe.

Die Schemas der Anfragen stehen jeweils neben den Routen (`apps/server/src/**/routes.ts`, `…/service.ts`,
`…/schemas.ts`).
