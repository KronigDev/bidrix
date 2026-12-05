# Rollen und Berechtigungen

Bidrix unterscheidet Konten (mit Benutzername und Passwort) und Teilnehmer eines Raums (ohne Konto). Die Rolle
eines Kontos steht in `users.role` (`admin` oder `moderator`, per CHECK-Constraint); eine eigene Rollentabelle gibt es
bei zwei festen Rollen bewusst nicht. Teilnehmerrollen ergeben sich aus der Verbindung.

## Rollen

| Rolle             | Identität                                            | Zweck                                                                                                             |
| ----------------- | ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| **Administrator** | Konto, Sitzung im Cookie `bx_sid`                    | Alles, was Moderatoren dürfen, plus Benutzer, Instanzeinstellungen, alle Räume, Sets und Historien                |
| **Moderator**     | Konto, Sitzung im Cookie `bx_sid`                    | Eigene Räume leiten (Regie), eigene Fragensets pflegen, API-Tokens verwalten                                      |
| **Spieler**       | raumgebundenes Token im Cookie `bx_p_<roomId>`       | Einem Raum beitreten, Team wählen, Listen führen, bieten, im Beweis Begriffe einreichen                           |
| **Gastspieler**   | kein Token, keine Verbindung (`kind = host_managed`) | Teilnehmer ohne Gerät, in beiden Modi möglich (vor allem für den Einzelmodus gedacht); handelt nur über die Regie |
| **Zuschauer**     | Zuschauerlink (`/watch/<token>`)                     | Spiel verfolgen, nur lesend; pro Raum zuschaltbar                                                                 |
| **Präsentation**  | Präsentationslink (`/display/<token>`)               | Bühne für Fernseher/Beamer/OBS, nur lesend; zeigt zusätzlich Code und QR zum Beitritt                             |
| **API-Client**    | persönliches Token `bxp_…` (`Authorization: Bearer`) | Fragensets des Token-Inhabers lesen/schreiben, je nach Scope                                                      |
| **System**        | serverintern                                         | Beitritt nach geprüfter Einladung, Verlassen, Timer-Ablauf, Pause beim Neustart                                   |

In der Game Engine heißen die Akteure `host` (Regie: Moderator oder Administrator des Raums), `player` und `system`.
Zuschauer und Präsentation sind keine Akteure – sie können keine Kommandos senden.

## Berechtigungen

| Aktion                                                         |      Admin      |               Moderator               | Spieler | Zuschauer / Präsentation | API-Token                         |
| -------------------------------------------------------------- | :-------------: | :-----------------------------------: | :-----: | :----------------------: | --------------------------------- |
| Benutzer anlegen, sperren, Rolle ändern, Passwort zurücksetzen |        ✓        |                   –                   |    –    |            –             | –                                 |
| Instanzeinstellungen (inkl. Spielvorgaben), Systemübersicht    |        ✓        |                   –                   |    –    |            –             | –                                 |
| Raum anlegen                                                   |        ✓        |                   ✓                   |    –    |            –             | –                                 |
| Raum leiten (Regiepult, Kommandos, Teams, Gastspieler)         |      alle       |                eigene                 |    –    |            –             | –                                 |
| Räume schließen                                                |      alle       |                eigene                 |    –    |            –             | –                                 |
| Fragensets lesen                                               |      alle       | eigene + veröffentlichte Instanz-Sets |    –    |            –             | wie Inhaber (`read`)              |
| Fragensets anlegen, bearbeiten, löschen, veröffentlichen       |      alle       |                eigene                 |    –    |            –             | eigene bzw. wie Inhaber (`write`) |
| Lesbare Fragensets duplizieren                                 |        ✓        |                   ✓                   |    –    |            –             | –                                 |
| Spielhistorie                                                  |      alle       |                eigene                 |    –    |            –             | –                                 |
| Beitreten, bereit melden, Team wählen                          |        –        |                   –                   |    ✓    |            –             | –                                 |
| Bieten, passen (nur wenn die eigene Seite am Zug ist)          | stellvertretend |            stellvertretend            |    ✓    |            –             | –                                 |
| Begriffe im Beweis einreichen (nur Mitglieder der Bieterseite) |    erfassen     |               erfassen                |    ✓    |            –             | –                                 |
| Eigene private Liste lesen und schreiben                       |        –        |                   –                   |    ✓    |            –             | –                                 |
| Teamliste des eigenen Teams lesen und schreiben                |        –        |                   –                   |    ✓    |            –             | –                                 |
| Private Listen anderer, fremde Teamlisten                      |        –        |                   –                   |    –    |            –             | –                                 |

„Raum leiten“ setzt voraus, dass der Raum offen ist und das Konto ihn angelegt hat (Administratoren: jeden Raum).
Ein API-Token hat die Rechte seines Inhabers, eingeschränkt auf die Fragenset-API und seine Scopes. Gesperrte Konten
können sich nicht anmelden; ihre Tokens werden abgewiesen und ihre Regie-Verbindungen getrennt.

Spieler-Kommandos (`PLAYER_COMMANDS`): `player.ready`, `player.chooseTeam`, `thinking.done`, `bid.place`, `bid.pass`,
`proof.submit` – immer nur für sich selbst bzw. die eigene Seite. Die Seite leitet der Server aus der Verbindung und dem
Spielzustand ab; ein Spieler-Kommando mit `sideId` oder `playerId` wird abgewiesen. Alle anderen Kommandos sind Regie-
oder Systemkommandos; welche Rolle welches Kommando in welcher Phase senden darf, steht in
[game-state-machine.md](game-state-machine.md#kommandos).

## Projektionen: was jede Rolle sieht

Der Server sendet nie den vollständigen Spielzustand an Spieler, Zuschauer oder Präsentation. Jede Rolle erhält eine
eigene Projektion, die aus erlaubten Feldern neu aufgebaut wird (`packages/game-engine/src/projection.ts`).

| Inhalt                                                                 | Regie (`projectHost`) |                               Spieler (`projectPlayer`)                               | Zuschauer, Präsentation (`projectPublic`) |
| ---------------------------------------------------------------------- | :-------------------: | :-----------------------------------------------------------------------------------: | :---------------------------------------: |
| Frage vor der Einführung (`round_prep`)                                |           ✓           |                                           –                                           |                     –                     |
| Frage, Kategorie, Beschreibung, Hinweise, Quelle, Stand                |           ✓           |                                     ab Einführung                                     |               ab Einführung               |
| Alle Lösungen und Aliasse                                              |           ✓           |                                           –                                           |                     –                     |
| Aufgedeckte Lösungen (mit aufdeckender Seite)                          |           ✓           |                                           ✓                                           |                     ✓                     |
| Länge der Lösungsliste / Plätze                                        |           ✓           |                               nur mit `showAnswerCount`                               |         nur mit `showAnswerCount`         |
| Seiten mit Punkten, Mitgliedern, „fertig“, Zug, Pass                   |           ✓           |                                           ✓                                           |                     ✓                     |
| Gebotshistorie, Höchstgebot, nächstes Mindestgebot                     |           ✓           |                                           ✓                                           |                     ✓                     |
| Obergrenze des Gebots                                                  |           ✓           |                          ✓; nicht bei verdeckter Listenlänge                          |    ✓; nicht bei verdeckter Listenlänge    |
| Beweisstand (richtig / Gebot, Kreuze)                                  |           ✓           |                                           ✓                                           |                     ✓                     |
| Offene, ungewertete Begriffe der Beweisseite                           |   ✓ (mit Abgleich)    |                    nur Mitglieder der Beweisseite (ohne Abgleich)                     |                     –                     |
| Text des zuletzt gewerteten Begriffs                                   |           ✓           | falsch/doppelt nur mit `showWrongAnswersPublicly`; richtig nur als aufgedeckte Lösung |                wie Spieler                |
| Abgleichshinweise (`pendingMatch`), alle Versuche, Undo-Informationen  |           ✓           |                                           –                                           |                     –                     |
| Vollständige Konfiguration                                             |           ✓           |                                Auszug (`PublicConfig`)                                |                  Auszug                   |
| Timer (Deadline bzw. Restzeit)                                         |           ✓           |                                           ✓                                           |                     ✓                     |
| Zwischen- und Endstand                                                 |           ✓           |                            in Zwischenstand und Spielende                             |      in Zwischenstand und Spielende       |
| Begründung einer Punktekorrektur                                       |           ✓           |                                           –                                           |                     –                     |
| Eigene Rechte (`canBid`, `canPass`, `canSubmitProof`, `notesEditable`) |           –           |                                           ✓                                           |                     –                     |
| Eigene private Liste (`notes:state`)                                   |           –           |                                      nur eigene                                       |                     –                     |
| Teamliste (`team-notes:state`)                                         |           –           |                                   nur eigenes Team                                    |                     –                     |
| Raumcode und Beitrittsadresse                                          |       ✓ (HTTP)        |                                           –                                           |          nur Präsentation (HTTP)          |

Weitere Regeln:

- Antwort-IDs im Spiel sind opake UUIDs, die der Server beim Erzeugen des Spiel-Snapshots vergibt; IDs aus
  Importdateien erreichen keinen Client.
- Domänenereignisse mit `audience: "host"` (eingereichte Begriffe mit Abgleich, Urteile mit Wortlaut, Begründung einer
  Punktekorrektur, Seed beim Mischen) gehen nur an die Regie.
- Nach Spielende oder Abbruch enthält die öffentliche Projektion keine Frage mehr.
- Die Antworterkennung läuft ausschließlich auf dem Server.

Diese Eigenschaften sind durch Tests abgesichert: Engine-Leak-Tests über alle Phasen, Server-Tests zur Privatsphäre je
Seite und zur Teamlisten-Isolation sowie E2E-Tests, die den aufgezeichneten WebSocket- und HTTP-Verkehr des anderen
Teams und der Präsentation nach verdeckten Lösungen, Aliassen, fremden Listen und Regie-Markierungen durchsuchen.
