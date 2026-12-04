# Listen mit KI erstellen

Bidrix ruft selbst **keine** KI auf und sendet nichts an externe Dienste. Stattdessen gibt es zwei Wege, einen
Assistenten deiner Wahl (Chat-KI, Coding-Agent, eigenes Skript) Fragensets entwerfen zu lassen:

1. **Prompt kopieren, Ergebnis einfügen** – ohne Token, für jeden Chat-Assistenten.
2. **Über die API anlegen lassen** – der Assistent legt das Set mit einem persönlichen API-Token direkt in Bidrix an.

In beiden Fällen gilt: Die KI kann Fakten erfinden. Prüfe jedes Set, bevor du es veröffentlichst und spielst.

## 1. Prompt kopieren („Mit KI erstellen“)

Unter **Fragensets → Mit KI erstellen**:

1. Thema, Anzahl der Fragen, Antworten je Frage und Sprache des Sets (Deutsch oder Englisch) wählen, als Ergebnis
   „JSON zum Einfügen“.
2. Den erzeugten Prompt kopieren und in den Assistenten einfügen. Er enthält das Format, Regeln gegen erfundene
   Fakten (Quellen in `source`, Datenstand in `asOf`, Aliasse, eindeutige IDs, Ränge nur bei Rangfolgen), das
   vollständige JSON Schema und ein gültiges Beispiel.
3. Die Antwort des Assistenten (ein JSON-Objekt) in das Feld darunter einfügen. Bidrix prüft sie sofort und zeigt
   Fehler mit Pfad an; ein gültiges Ergebnis wird als privater Entwurf importiert.

Der Prompt wird im Browser erzeugt (`apps/web/src/features/sets/aiPrompt.ts`); seine Sprache folgt der Sprache des
Sets, nicht der Sprache der Oberfläche.

## 2. Über die API anlegen lassen

### Token erzeugen

Unter **Einstellungen → API-Tokens** ein Token anlegen:

- **Name** – wofür das Token gedacht ist (1–80 Zeichen).
- **Berechtigungen (Scopes)** – „Fragensets lesen“ = `question-sets:read` (lesen, validieren) und/oder
  „Fragensets schreiben“ = `question-sets:write` (anlegen, ändern, löschen, veröffentlichen). Ein Assistent, der Sets anlegt, braucht `question-sets:write`; zum Validieren zusätzlich
  `question-sets:read`.
- **Gültig bis** – 30 Tage, 90 Tage, ein Jahr oder unbegrenzt; eine begrenzte Laufzeit ist empfehlenswert.

Das Token hat das Format `bxp_` + 43 Zeichen und wird **nur einmal** angezeigt. Bidrix speichert nur seinen
SHA-256-Hash. Es hat die Rechte seines Inhabers – beschränkt auf die Fragenset-API und die gewählten Scopes – und lässt
sich jederzeit widerrufen. Höchstens 20 aktive Tokens je Konto; Rate-Limit 60 Anfragen je Minute und Token.

Gib das Token dem Assistenten als **Umgebungsvariable**, nicht im Chat:

```sh
export BIDRIX_TOKEN='bxp_…'
export BIDRIX_URL='https://quiz.example.org'   # dein PUBLIC_ORIGIN
```

Im Dialog „Mit KI erstellen“ gibt es dafür das Ergebnis „Direkt über die API“: Der Prompt enthält dann zusätzlich die
`curl`-Aufrufe mit `$BIDRIX_TOKEN` und die Adresse deiner Instanz und weist den Assistenten an, erst auf
ausdrücklichen Wunsch zu veröffentlichen.

### Beschreibung für Maschinen

Ohne Anmeldung abrufbar – ideal, um sie einem Agenten als Kontext zu geben:

```sh
curl -sS "$BIDRIX_URL/api/v1/openapi.json"                 # OpenAPI 3.1
curl -sS "$BIDRIX_URL/api/v1/schema/question-set.json"     # JSON Schema des Formats
```

### Endpunkte

| Methode  | Pfad                                   | Scope   | Wirkung                                                                         |
| -------- | -------------------------------------- | ------- | ------------------------------------------------------------------------------- |
| `GET`    | `/api/v1/question-sets`                | `read`  | Sichtbare Sets (Filter `q`, `category`, `status`, `tag`)                        |
| `POST`   | `/api/v1/question-sets/validate`       | `read`  | Prüfen ohne Speichern → `{ valid, errors: [{ path, message }], questionCount }` |
| `POST`   | `/api/v1/question-sets`                | `write` | Als privaten Entwurf anlegen → `201 { id, status: "draft" }`                    |
| `GET`    | `/api/v1/question-sets/{id}`           | `read`  | → `{ id, status, visibility, latestVersion, set }`                              |
| `PUT`    | `/api/v1/question-sets/{id}`           | `write` | Inhalt vollständig ersetzen                                                     |
| `POST`   | `/api/v1/question-sets/{id}/questions` | `write` | Fragen anhängen: `{ "questions": [...] }`                                       |
| `POST`   | `/api/v1/question-sets/{id}/publish`   | `write` | Veröffentlichen, optional `{ "visibility": "instance" }`                        |
| `DELETE` | `/api/v1/question-sets/{id}`           | `write` | Löschen                                                                         |

Das Format der Sets steht in [question-set-format.md](question-set-format.md). Alle Endpunkte der Instanz:
[api.md](api.md).

### Beispiele mit curl

Set prüfen (speichert nichts):

```sh
curl -sS -X POST "$BIDRIX_URL/api/v1/question-sets/validate" \
  -H "Authorization: Bearer $BIDRIX_TOKEN" \
  -H "Content-Type: application/json" \
  --data @set.json
# {"valid":false,"errors":[{"path":"questions.0.answers","message":"…"}],"questionCount":null}
```

Als Entwurf anlegen:

```sh
curl -sS -X POST "$BIDRIX_URL/api/v1/question-sets" \
  -H "Authorization: Bearer $BIDRIX_TOKEN" \
  -H "Content-Type: application/json" \
  --data @set.json
# {"id":"<uuid>","status":"draft"}
```

Weitere Fragen anhängen (`more.json` enthält `{"questions": [...]}`):

```sh
curl -sS -X POST "$BIDRIX_URL/api/v1/question-sets/<id>/questions" \
  -H "Authorization: Bearer $BIDRIX_TOKEN" \
  -H "Content-Type: application/json" \
  --data @more.json
# {"questionCount":12}
```

Lesen, ändern, veröffentlichen:

```sh
curl -sS "$BIDRIX_URL/api/v1/question-sets/<id>" -H "Authorization: Bearer $BIDRIX_TOKEN"

curl -sS -X PUT "$BIDRIX_URL/api/v1/question-sets/<id>" \
  -H "Authorization: Bearer $BIDRIX_TOKEN" -H "Content-Type: application/json" --data @set.json

curl -sS -X POST "$BIDRIX_URL/api/v1/question-sets/<id>/publish" \
  -H "Authorization: Bearer $BIDRIX_TOKEN" -H "Content-Type: application/json" \
  --data '{"visibility":"instance"}'
# {"version":1}
```

Ohne `visibility` bleibt die bisherige Sichtbarkeit (neue Sets: `private`, also nur für dich spielbar). `instance`
macht das Set für alle Moderatoren der Instanz sichtbar.

### Fehler

| Status | Code                 | Bedeutung                                                      |
| ------ | -------------------- | -------------------------------------------------------------- |
| 400    | `VALIDATION`         | Body entspricht nicht dem Format; `details` enthält die Fehler |
| 401    | `UNAUTHORIZED`       | Kein, ungültiges, abgelaufenes oder widerrufenes Token         |
| 403    | `INSUFFICIENT_SCOPE` | Dem Token fehlt der nötige Scope                               |
| 403    | `FORBIDDEN`          | Das Set gehört jemand anderem                                  |
| 404    | `NOT_FOUND`          | Set existiert nicht oder ist nicht sichtbar                    |
| 409    | `SET_IN_USE`         | Löschen nicht möglich, solange ein offener Raum das Set nutzt  |
| 429    | `RATE_LIMITED`       | Mehr als 60 Anfragen je Minute                                 |

### Sicherheit

- Tokens nie in Chats, Prompts, Issues oder Repositories einfügen – nur als Umgebungsvariable bereitstellen.
- Für Assistenten ein eigenes Token mit Ablaufdatum anlegen und es nach getaner Arbeit widerrufen.
- API-Anfragen mit Bearer-Token senden keine Cookies; sie sind deshalb vom CSRF-Schutz ausgenommen. Cookie-Sitzungen
  gelten umgekehrt nicht für `/api/v1`.
