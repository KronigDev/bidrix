# Rollen und Berechtigungen

Bidrix unterscheidet Konten (mit Benutzername und Passwort) und Teilnehmer eines Raums (ohne Konto). Die Rolle
eines Kontos steht in `users.role` (`admin` oder `moderator`, per CHECK-Constraint); eine eigene Rollentabelle gibt es
bei zwei festen Rollen bewusst nicht. Teilnehmerrollen ergeben sich aus der Verbindung.

## Rollen

| Rolle             | Identität                                            | Zweck                                                                                                      |
| ----------------- | ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| **Administrator** | Konto, Sitzung im Cookie `bx_sid`                    | Alles, was Moderatoren dürfen, plus Benutzer, Instanzeinstellungen, alle Räume, Sets und Historien         |
| **Moderator**     | Konto, Sitzung im Cookie `bx_sid`                    | Eigene Räume leiten, eigene Fragensets pflegen, API-Tokens verwalten                                       |
| **Spieler**       | raumgebundenes Token im Cookie `bx_p_<roomId>`       | Einem Raum beitreten, private Liste führen, antworten                                                      |
| **Zuschauer**     | Zuschauerlink (`/watch/<token>`)                     | Spiel verfolgen, nur lesend; pro Raum zuschaltbar                                                          |
| **Präsentation**  | Präsentationslink (`/display/<token>`)               | Bühne für Beamer/OBS, nur lesend; zeigt zusätzlich Code und QR zum Beitritt                                |
| **API-Client**    | persönliches Token `bxp_…` (`Authorization: Bearer`) | Fragensets des Token-Inhabers lesen/schreiben, je nach Scope                                               |
| **System**        | serverintern                                         | Beitritt nach geprüfter Einladung, Timer-Ablauf, Überspringen nach Verbindungsabbruch, Pause beim Neustart |

In der Game Engine heißen die Akteure `host` (Regie: Moderator oder Administrator des Raums), `player` und `system`.
Zuschauer und Präsentation sind keine Akteure – sie können keine Kommandos senden.

## Berechtigungen

| Aktion                                                         | Admin |               Moderator               | Spieler | Zuschauer / Präsentation | API-Token                         |
| -------------------------------------------------------------- | :---: | :-----------------------------------: | :-----: | :----------------------: | --------------------------------- |
| Benutzer anlegen, sperren, Rolle ändern, Passwort zurücksetzen |   ✓   |                   –                   |    –    |            –             | –                                 |
| Instanzeinstellungen, Systemübersicht                          |   ✓   |                   –                   |    –    |            –             | –                                 |
| Raum anlegen                                                   |   ✓   |                   ✓                   |    –    |            –             | –                                 |
| Raum leiten (Regiepult, Kommandos)                             | alle  |                eigene                 |    –    |            –             | –                                 |
| Räume schließen                                                | alle  |                eigene                 |    –    |            –             | –                                 |
| Fragensets lesen                                               | alle  | eigene + veröffentlichte Instanz-Sets |    –    |            –             | wie Inhaber (`read`)              |
| Fragensets anlegen, bearbeiten, löschen, veröffentlichen       | alle  |                eigene                 |    –    |            –             | eigene bzw. wie Inhaber (`write`) |
| Veröffentlichte Instanz-Sets duplizieren                       |   ✓   |                   ✓                   |    –    |            –             | –                                 |
| Spielhistorie                                                  | alle  |                eigene                 |    –    |            –             | –                                 |
| Beitreten, bereit melden, antworten, passen                    |   –   |                   –                   |    ✓    |            –             | –                                 |
| Eigene private Liste lesen und schreiben                       |   –   |                   –                   |    ✓    |            –             | –                                 |
| Private Listen anderer lesen                                   |   –   |                   –                   |    –    |            –             | –                                 |

„Raum leiten“ setzt voraus, dass der Raum offen ist und das Konto ihn angelegt hat (Administratoren: jeden Raum).
Ein API-Token hat die Rechte seines Inhabers, eingeschränkt auf die Fragenset-API und seine Scopes. Gesperrte Konten
können sich nicht anmelden; ihre Tokens werden abgewiesen und ihre Regie-Verbindungen getrennt.

Spieler-Kommandos: `player.ready`, `thinking.done`, `answer.submit`, `answer.pass` – und nur für sich selbst.
`answer.submit` und `answer.pass` nur, wenn der Spieler am Zug ist. Alle anderen Kommandos sind Regie- oder
Systemkommandos; welche Rolle welches Kommando in welcher Phase senden darf, steht in
[game-state-machine.md](game-state-machine.md#kommandos).

## Projektionen: was jede Rolle sieht

Der Server sendet nie den vollständigen Spielzustand an Spieler, Zuschauer oder Präsentation. Jede Rolle erhält eine
eigene Projektion, die aus erlaubten Feldern neu aufgebaut wird (`packages/game-engine/src/projection.ts`).

| Inhalt                                             | Regie (`projectHost`) |                     Spieler (`projectPlayer`)                     | Zuschauer, Präsentation (`projectPublic`) |
| -------------------------------------------------- | :-------------------: | :---------------------------------------------------------------: | :---------------------------------------: |
| Frage vor der Einführung (`round_prep`)            |           ✓           |                                 –                                 |                     –                     |
| Frage, Kategorie, Beschreibung, Hinweise, Quelle   |           ✓           |                           ab Einführung                           |               ab Einführung               |
| Alle Lösungen und Aliasse                          |           ✓           |                                 –                                 |                     –                     |
| Aufgedeckte Antworten mit Finder und Punkten       |           ✓           |                                 ✓                                 |                     ✓                     |
| Anzahl der Lösungen / leere Plätze                 |           ✓           |                     nur mit `showAnswerCount`                     |         nur mit `showAnswerCount`         |
| Ränge der Plätze bei geordneten Fragen             |           ✓           |                                 ✓                                 |                     ✓                     |
| Spieler, Punkte, bereit, fertig, setzt aus, am Zug |           ✓           |                                 ✓                                 |                     ✓                     |
| Text der letzten Antwort                           |           ✓           | richtig immer; falsch/Duplikat nur mit `showWrongAnswersPublicly` |                wie Spieler                |
| Erkennungsvorschläge zur offenen Antwort           |           ✓           |                                 –                                 |                     –                     |
| Alle Antwortversuche der Runde, Undo-Informationen |           ✓           |                                 –                                 |                     –                     |
| Vollständige Konfiguration                         |           ✓           |         Auszug (Modus, Runden, Zeiten, `showAnswerCount`)         |                  Auszug                   |
| Timer (Deadline bzw. Restzeit)                     |           ✓           |                                 ✓                                 |                     ✓                     |
| Zwischen- und Endstand                             |           ✓           |                  in Zwischenstand und Spielende                   |      in Zwischenstand und Spielende       |
| Eigene Rechte (`canAnswer`, `notesEditable`)       |           –           |                                 ✓                                 |                     –                     |
| Eigene private Liste (`notes:state`)               |           –           |                            nur eigene                             |                     –                     |
| Private Listen anderer Spieler                     |           –           |                                 –                                 |                     –                     |
| Raumcode und Beitrittsadresse                      |       ✓ (HTTP)        |                                 –                                 |          nur Präsentation (HTTP)          |

Weitere Regeln:

- Antwort-IDs im Spiel sind opake UUIDs, die der Server beim Erzeugen des Spiel-Snapshots vergibt; IDs aus
  Importdateien erreichen keinen Client.
- Domänenereignisse mit `audience: "host"` (z. B. Zuordnung einer Antwort zu einer noch verdeckten Lösung, Duplikat,
  Begründung einer Punktekorrektur) gehen nur an die Regie.
- Nach Spielende oder Abbruch enthält die öffentliche Projektion keine Frage mehr.
- Die Antworterkennung läuft ausschließlich auf dem Server.

Diese Eigenschaften sind durch Tests abgesichert, u. a. einen Payload-Scan, der in Spieler- und öffentlichen
Nachrichten nach Lösungstexten sucht.
