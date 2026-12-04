# Bidrix – Architektur- und Produktdesign

Stand: 2026-12-04 · Grundlage: `docs/auftrag.md` (Projektauftrag, verbindlich) · Ausgangsbasis: Listrix `dev` zum
Kopierzeitpunkt (aktuell `0c116a4`), als **harter Fork** – kein Rückabgleich mit späteren Listrix-Änderungen.

Dieses Dokument hält fest, **wie** der Auftrag umgesetzt wird. Bei Widerspruch gilt der Auftrag, außer eine Abweichung
ist hier ausdrücklich begründet.

## 1. Intent

Bidrix ist eine selbst gehostete, quelloffene (MIT) Umsetzung des Gameshow-Formats „Wer bietet mehr?“ für
Spieleabende vor Ort, Discord-Runden und Livestreams. Ein Moderator führt die Show über ein Regiepult; Spieler und
Teams sammeln auf ihren Geräten geschützt Antworten, überbieten sich und müssen ihr Gebot anschließend beweisen. Eine
Präsentationsansicht für Fernseher/OBS zeigt nur Öffentliches. Qualitätsmaßstab: fühlt sich an wie ein ausgereiftes
Produkt, nicht wie ein Prototyp – auf dem Niveau von Listrix.

**Ziele:** vollständig spielbares Bietformat für Teams und Einzelspieler, originalgetreues Standardregelwerk mit
konfigurierbaren Varianten, autoritativer Server, nichts Geheimes beim Client, PostgreSQL als einzige Persistenz,
`docker compose up -d --build` unter Linux, parallel zu Listrix auf demselben Host, echte Tests, mitgelieferte
spielbare Fragensets.

**Nicht-Ziele:** horizontale Skalierung, Konten für Spieler, Medien-Uploads, Mandantenfähigkeit, Listrix-Spielmodi.

**Anti-Ziele:** generische KI-Optik oder Listrix im neuen Anstrich; Lösungen, fremde Antwortlisten oder Teamlisten,
die per DevTools sichtbar sind; Gebote/Punkte, die ein manipulierter Client verändern kann; erfundene Fakten, Quellen
oder Testergebnisse; Bedienung, die das Bieten umständlicher macht als „Zahl antippen“.

## 2. Das Originalformat (Quelle: PietSmiet-Wiki, vom Auftraggeber bereitgestellt)

- Zwei Teams à zwei Personen; in manchen Folgen spielt jeder für sich.
- Thema ist meist ein **Top-30-Ranking** (geschlossene, endliche Lösungsliste).
- **Fünf Minuten** Zeit, möglichst viele Begriffe zu finden.
- Danach **bieten die Teams nacheinander**, wie viele Begriffe sie nennen können. Wer das Höchstgebot hält, das der
  Gegner nicht überbieten will, muss die Begriffe dem Moderator nennen.
- Jeder genannte Begriff, der nicht in der Liste steht, gibt **ein Kreuz**. **Drei Kreuze** → das Gegnerteam erhält die
  gebotene Punktzahl.
- Schafft das Team so viele richtige Begriffe wie geboten, erhält es **die gebotene Punktzahl**.
- Einzelspieler-Variante: Scheitert der Bieter, erhalten die Gegner **je die Hälfte** des Gebots, abgerundet.
- Pro Folge typischerweise **drei Themen**.

Themen aus dem Wiki dienen als Ideen; Lösungslisten erstellt Bidrix selbst (§10). Wiki-Text wird nicht kopiert
(CC-BY-SA).

## 3. Regelwerk (Standard = Original, Rest konfigurierbar)

**Parteien („Seiten“).** Die Engine kennt *Seiten*. Im Teammodus ist eine Seite ein Team (1–8 Teams, je 1–8
Mitglieder), im Einzelmodus ist jeder Spieler eine eigene Seite. Punkte gehören der Seite; im Teammodus teilen alle
Mitglieder den Teamstand.

**Spieler ohne Gerät (mündliches Spiel).** Teams sind eigenständige Objekte am Raum und dürfen **null verbundene
Mitglieder** haben – im Teammodus kann die Regie also zwei Teams anlegen („Team Rot“, „Team Blau“) und das ganze Spiel
stellvertretend führen. Im Einzelmodus legt die Regie dafür **Gastspieler** an: Teilnehmer ohne Token (`token_hash`
NULL, `kind = 'host_managed'`), die nie eine Verbindung haben und nur über die Regie handeln. Ein Spiel braucht
mindestens zwei Seiten; leere Teams zählen als Seite.

**Teams und Spieler während des Spiels.** Die Menge der Seiten wird bei `game.start` **eingefroren** (keine Teams
hinzufügen/entfernen im laufenden Spiel; Umbenennen und Farbe ändern bleibt erlaubt). Spieler dürfen von der Regie
zwischen Teams verschoben werden und später beitreten (Zuordnung durch Regie oder Teamwahl, falls erlaubt); Punkte
gehören dem Team, nicht dem Spieler, also wandern keine Punkte mit. Ein Wechsel entfernt den Socket sofort aus dem
Team-Raum des alten Teams; der Zugriff auf die alte Teamliste endet. Spielerzuordnungen sind nicht Teil von Undo
(wie Teilnehmerschaft in Listrix). Im Einzelmodus ist jeder spät beitretende Spieler eine neue Seite nur, solange
das Spiel in `lobby` ist; danach ist ein Spätbeitritt im Einzelmodus nicht möglich (verständliche Meldung).

**Ablauf einer Runde.**

1. `round_prep` – Regie sieht die nächste Frage samt Lösungen; Spieler nicht.
2. `round_intro` – Frage, Kategorie, Hinweise und die **Länge der Lösungsliste** („Top 30“) werden öffentlich.
3. `thinking` – Überlegungszeit (Standard **300 s**, 30–1800 s oder unbegrenzt). Private und Teamlisten editierbar.
   Seiten können „fertig“ melden; optional endet die Phase, wenn alle fertig sind.
4. `bidding` – Bietphase. Die eröffnende Seite (Standard: rotiert je Runde; Varianten: niedrigster Punktestand,
   zufällig, Regie wählt) muss ein Eröffnungsgebot ≥ `minBid` (Standard 1) abgeben. Danach ist reihum die nächste
   noch bietende Seite am Zug und **erhöht** (Gebot > aktuelles Gebot, optional Mindestschritt, Standard 1) oder
   **passt** (scheidet für diese Runde aus dem Bieten aus). Die Bietphase endet, sobald nur noch die Seite mit dem
   Höchstgebot übrig ist, oder sofort, wenn das Gebot die Obergrenze erreicht (Standard: Länge der Lösungsliste).
   Optionaler Bietzeit-Timer pro Zug (Standard aus); Ablauf = passen (bzw. für die Eröffnung: Regie entscheidet).
   Die Gebotshistorie ist öffentlich.
5. `proving` – Beweisphase der Höchstbietenden. Die Seite nennt Begriffe: Teammitglieder reichen sie digital ein
   (aus ihrer Liste oder frei), oder die Regie erfasst mündlich genannte Begriffe. Die Regie wertet jeden Begriff:
   **richtig** (Lösung wird aufgedeckt, Fortschritt +1), **falsch** (Kreuz), **doppelt** (keine Wirkung; Variante:
   zählt als Kreuz). Der Server schlägt Treffer vor (Normalisierung + Ähnlichkeit wie Listrix), wertet aber **nie
   automatisch**. Fortschritt „richtig / Gebot“ und Kreuze „x / 3“ sind für alle sichtbar. Optionaler Gesamttimer für
   die Beweisphase (Standard aus); Ablauf = gescheitert (Variante: Regie entscheidet).
6. `round_resolution` – Ergebnis wird gebucht und angezeigt; die Regie deckt die übrigen Lösungen einzeln oder alle
   auf.
7. `standings` → nächste Runde oder `finished`.

**Erfolg/Misserfolg.**

- Erfolg, sobald richtige Begriffe = Gebot (Standard: Runde endet sofort; Variante: weiter bis Regie beendet, Extra-
  Begriffe zählen nicht).
- Misserfolg bei `maxStrikes` Kreuzen (Standard 3, 1–10) oder Timerablauf.

**Wertung (`scoring`).**

| Einstellung       | Standard                                   | Varianten                                                                   |
| ----------------- | ------------------------------------------ | --------------------------------------------------------------------------- |
| `successPoints`   | `bid` (Gebot)                              | `bid_plus_extra` (Gebot + weitere richtige Begriffe)                        |
| `failurePoints`   | `auto`: Teams → Gegner je volles Gebot; Einzel → Gegner je ⌊Gebot/2⌋ | `opponents_full`, `opponents_half`, `none`, `bidder_minus` (Bieter −Gebot) |

**Spielende.** Standard 3 Runden (1–30, begrenzt durch die Fragen im Set). Gleichstand: geteilter Sieg (Standard) oder
Stechrunde mit Reservefrage (wie Listrix).

**Regiehoheit.** Die Regie kann jederzeit: pausieren/fortsetzen, Timer anhalten/anpassen, Gebote und Pässe
stellvertretend erfassen, ein Gebot korrigieren oder zurücknehmen (Undo), den Bieter direkt festlegen
(„Zuschlag“ an Seite X zu Gebot N), Begriffe stellvertretend erfassen, Urteile rückgängig machen, Kreuze manuell
setzen/entfernen, die Beweisphase als Erfolg/Misserfolg beenden, Punkte mit Begründung korrigieren, Runden
überspringen/wiederholen, Spieler und Teams verwalten. So ist das Spiel auch rein mündlich (Discord/vor Ort)
spielbar: Spieler brauchen dann nur ihre Listen oder gar kein Gerät.

## 4. Approaches (entschieden)

- **A – Listrix kopieren und umbauen** ✅ gewählt. Bewährte Infrastruktur (Auth, Sitzungen, CSRF, DB-Rollen,
  Persistenz, Warteschlange pro Raum, Recovery, Realtime-Hub, Fragensets, Verwaltung, Docker, Backup) bleibt; die
  Spiel-Engine wird für das Bietformat neu geschrieben, Teams kommen hinzu, Branding und UI werden neu gestaltet.
- B – gemeinsame Pakete mit Listrix: verworfen, koppelt die Projekte (Auftrag verlangt Unabhängigkeit).
- C – Neuentwicklung mit Listrix als Referenz: verworfen, deutlich mehr Aufwand und Risiko bei bereits gelöster
  Sicherheit/Persistenz.

## 5. Struktur und Stack

Gleicher Stack und gleiche Versionen wie Listrix (Node 26 im Container / ≥ 24.11 lokal, pnpm 12.26, TypeScript 6.0.3,
React 19, Vite, Tailwind 4, Radix, motion, Fastify 5, Socket.IO 4.8, Zod 4, Drizzle 0.45, pg, Argon2id, Vitest,
Playwright, Testcontainers, PostgreSQL 19). Versionen werden beim Kopieren übernommen und nicht ohne Grund geändert.

```
apps/web               React-SPA – alle Ansichten
apps/server            Fastify + Socket.IO + Drizzle, CLI
packages/game-engine   reine Bietlogik (neu geschrieben)
packages/shared        Zod-Schemas, Protokoll, Fehlercodes, Antwortabgleich
assets/brand           Bidrix-Logo und Icons (generiert)
content/question-sets  mitgelieferte Fragensets
docker/, compose.yaml  Image, DB-Init, Produktionsstack
scripts/               Brand-Generator, Backup/Restore, Lizenzen, Lasttest
e2e/                   Playwright
docs/                  Dokumentation
```

Übernahme: Code ohne Git-Historie kopieren (ohne `node_modules`, `dist`, `.tsbuild`, `.superpowers`, `.impeccable`,
`.claude`, Screenshots, Listrix-Inhalte), neues `git init`. Alles `listrix`/`lx` → `bidrix`/`bx`. Entfernt:
Spielmodi `classic/round_robin/ranking`, Reihenfolge-/Zug-Logik, Listrix-Branding, Listrix-spezifische Dokumentation,
Auftrag und Pläne. Behalten (weil Teil der Fragenset-Verwaltung): Fragenset-Editor, Import/Export (JSON/CSV),
API-Tokens + `/api/v1` für Fragensets inkl. „Mit KI erstellen“-Prompt (Bidrix ruft selbst keine KI auf).

## 6. Game Engine (`@bidrix/game-engine`)

Gleiche Form wie Listrix: `apply(state, cmd, ctx) → { ok, state, events, scoreDeltas, timer } | { ok: false, error }`,
rein, deterministisch, Undo über Snapshots (max. 50), Timer als `TimerIntent` mit absoluter `deadlineAt`.

**Zustand (Auszug):** `config`, `questions` (Snapshot inkl. Lösungen, opake IDs), `players` (id, name, sideId,
connected, removed), `sides` (id, name, color, memberIds, order), `phase`, `resumePhase`, `roundIndex`,
`round` { questionId, openerSideId, bidding { turnSideId, highBid, highSideId, passedSideIds, history[] },
proving { sideId, target, correct, strikes, attempts[], pendingAttemptId }, outcome, revealed[] },
`scores` je Seite, `timer`, `undo`, `version`.

**Phasen:** `lobby, round_prep, round_intro, thinking, bidding, proving, round_resolution, standings, finished,
paused, aborted`.

**Kommandos (Auszug):**

| Kommando                                | Rolle                         | Wirkung                                                         |
| --------------------------------------- | ----------------------------- | --------------------------------------------------------------- |
| `bid.place {amount}`                    | player (Mitglied der Seite am Zug), host (`sideId`) | Gebot erhöhen                                   |
| `bid.pass`                              | player (Seite am Zug), host                         | passen                                          |
| `bid.award {sideId, amount}`            | host                          | Zuschlag direkt setzen, Bietphase beenden                       |
| `bidding.close`                         | host                          | Bietphase mit aktuellem Höchstgebot beenden                     |
| `proof.submit {text}`                   | player (Mitglied der Bieterseite) | Begriff einreichen (wartet auf Wertung)                     |
| `proof.record {text, answerId?, verdict?}` | host                       | mündlichen Begriff erfassen, optional gleich gewertet (ein Undo) |
| `proof.judge {attemptId, verdict, answerId?}` | host                    | richtig / falsch / doppelt                                      |
| `proof.strike {delta}`                  | host                          | Kreuz manuell setzen/entfernen                                  |
| `proof.end {result}`                    | host                          | Beweis als Erfolg/Misserfolg beenden                            |
| `team.*`, `player.*`                    | host / system / player        | Teams anlegen, umbenennen, Farbe, Mitglieder zuordnen, Teamwahl |
| `thinking.*`, `timer.*`, `round.*`, `reveal.*`, `standings.show`, `score.adjust`, `game.*`, `undo` | wie Listrix | |

Alle Gebote werden serverseitig gegen Phase, Seite am Zug, Mitgliedschaft, Mindestgebot, Schrittweite und
Obergrenze geprüft. Spieler senden nie einen `sideId`; der Server leitet ihn aus der Verbindung ab.

**Projektionen:** `projectHost` (alles), `projectPlayer(playerId)` (öffentliche Sicht + eigene Rechte:
`canBid`, `canPass`, `canSubmitProof`, `notesEditable`, eigene Seite), `projectPublic`. Lösungen und Aliasse nur in
`projectHost`. Eingereichte, noch ungewertete Begriffe sieht nur die Regie und die eigene Seite.

## 7. Antwortlisten

- **Private Liste** je Spieler und Spiel (wie Listrix: nur Eigentümer, Autosave, Sortieren per Drag-and-drop,
  Mehrfach-Einfügen, „verwendet“ abhaken).
- **Teamliste** je Team und Spiel (neu): lesbar/schreibbar nur für Mitglieder dieses Teams. Operationen
  (hinzufügen/bearbeiten/löschen/verschieben/abhaken) gehen als kleine Kommandos an den Server, werden serialisiert
  und als Gesamtzustand an den Socket-Raum `team:<teamId>` gesendet; Konflikte löst die Server-Reihenfolge
  (Last-Write-Wins je Eintrag). Nicht für Regie, Zuschauer, Präsentation oder andere Teams.
- Einstellung `listMode`: `private_and_team` (Standard im Teammodus), `team_only`, `private_only`.
- Sperre nach Ende der Überlegungszeit konfigurierbar (Standard: gesperrt für neue Einträge; Abhaken bleibt möglich).

## 8. Persistenz (PostgreSQL, Schema `bidrix`)

Übernommen aus Listrix (umbenannt): `users, sessions, setup_tokens, api_tokens, question_sets, questions, answers,
answer_aliases, question_set_versions, seed_tombstones, rooms, room_participants, game_sessions, game_events,
score_transactions, answer_attempts, private_notes, game_history, instance_settings, audit_log`.

Neu/angepasst:

- `room_teams` (id, room_id, name, color, position) – Teams leben am Raum, damit die Lobby sie vor Spielstart
  verwaltet; `room_participants.team_id` (FK SET NULL).
- `team_notes` (team_id, game_id, items JSONB ≤ 300, version) – PK `(team_id, game_id)`.
- `bids` (game_id, round_index, side_id, amount NULL bei Pass, source `player|host`, actor, created_at) –
  Gebotshistorie für Spielhistorie und Auswertung.
- `score_transactions.side_id` statt `player_id`; `reason in ('bid_success','bid_failure','adjust','undo','round_repeat')`.
- `answer_attempts` bekommt `side_id` und `verdict in ('pending','correct','wrong','duplicate')`.
- `game_history` speichert Modus (Team/Einzel), Seiten mit Mitgliedern, Runden mit Frage, Gebot, Bieter, Ergebnis.

Konsistenz wie Listrix: Warteschlange pro Raum → Transaktion → `SELECT … FOR UPDATE` → Idempotenz (`action_id`) →
Versionsprüfung → `apply` → schreiben → COMMIT → Broadcast. Punktestand = Summe der Buchungen (Integritätstest).
Rollen `bidrix_owner` (Migration) und `bidrix_app` (nur DML). Die Migrationshistorie beginnt neu mit einer
Initialmigration (keine Listrix-Migrationen).

## 9. Betrieb neben Listrix

Eigener Compose-Projektname `bidrix`, Dienste `bidrix-db`, `bidrix-migrate`, `bidrix-app`, Volumes `bidrix-*`,
Netze `bidrix_*`, Host-Port Standard **8090** (`BIDRIX_PORT`), Umgebungsvariablen mit Präfix `BIDRIX_`, Cookies
`bx_*`, CSRF-Header `X-Bidrix-CSRF`, Image `bidrix:local`, eigene Datenbank ohne Host-Port. Kein gemeinsamer
Zustand mit Listrix. Reverse-Proxy-Beispiele (Caddy, nginx, Traefik) für den Betrieb unter eigener Subdomain.
Backup/Restore-Skripte und Wiederherstellungsdrill wie Listrix, umbenannt und erneut getestet.

## 10. Fragensets

- Format `bidrix.question-set` v1 (Listrix-Format; `ordered`/`rank` bleiben für Rankings; Feld `asOf` + `source`).
  Import akzeptiert zusätzlich `listrix.question-set`-Dateien.
- Mitgeliefert: mindestens **15 Sets / ≥ 120 Fragen** aus den Bereichen des Auftrags (Allgemeinwissen, Geografie,
  Deutschland, Europa, Gaming, Film & TV, Musik, Sport, Geschichte, Wissenschaft, Natur & Tiere, Essen & Getränke,
  Internetkultur, Kurioses) plus ein Set „Klassiker im Stil der Show“ mit Themen, die sich an den Wiki-Themen
  orientieren.
- Jede Frage hat **mindestens 15, idealerweise 25–40** gültige Antworten, damit Bieten spannend ist.
- Bevorzugt zeitstabile, überprüfbare Listen. Veränderliche Rankings nur mit Quelle und `asOf`. Kurzlebige
  Plattform-Charts (Twitch, Steam, Social Media) nur, wenn eine stabile, nachprüfbare Quelle existiert – sonst
  weggelassen. Keine erfundenen Fakten oder Quellen; was nicht sicher ist, kommt nicht hinein.
- Die „Große Listen“-Sets aus Listrix (gleicher Autor, MIT) dienen als Ausgangsmaterial.
- Erstellung: gesichertes Wissen plus Websuche zur Gegenprüfung bei veränderlichen Fakten; jede Liste wird von einem
  zweiten, unabhängigen Prüfdurchlauf (Subagent) gegengelesen, Zweifelsfälle werden gestrichen statt geraten.
  Die Inhalte blockieren die Abnahme der Software nicht, werden aber im Abschlussbericht mit Prüfstand dokumentiert;
  der Auftraggeber kann Stichproben nehmen.

## 11. Sicherheit

Alles aus Listrix bleibt (Argon2id, opake Sitzungstokens nur als Hash, CSRF Origin + Double Submit, Helmet/CSP,
Rate-Limits, Origin-Prüfung beim Socket-Handshake, Zod-strict, Projektionen pro Rolle, Payload-Scan-Tests,
Setup-Token statt Standardpasswort, DB-Rollentrennung, Container als UID 1000 read-only). Zusätzlich:

- Teamlisten nur an `team:<teamId>`; Team-Zugehörigkeit wird bei jedem Notiz-Kommando aus der DB/State geprüft,
  Teamwechsel entfernt den Socket aus dem alten Team-Raum sofort.
- Gebote/Begriffe nur von Mitgliedern der berechtigten Seite; `sideId` wird nie vom Spieler-Client übernommen.
- Tests: fremde Teamliste lesen/schreiben, Gebot außer der Reihe, Gebot für fremde Seite, Gebot ≤ aktuellem Gebot,
  Gebot > Obergrenze, gleichzeitige Gebote zweier Teams (nur eines gewinnt), Punkte-/Timermanipulation.

## 12. Oberfläche und Marke

- Eigenständige Marke „Bidrix“: Designrichtung wird im Designschritt mit Impeccable/Taste/Emil-Skills entwickelt und
  in `DESIGN.md`/`BRAND.md` festgehalten. Leitidee: das Hochhalten eines Gebots – Bieterkarte/Paddel und eine
  steigende Zahl –, reduziert, geometrisch, als reine Vektorpfade. Eigene Farbwelt, deutlich anders als Listrix-Blau.
- Logo-Assets wie Listrix generiert (`pnpm brand`): Logo hell/dunkel/monochrom, App-Icon, Favicons, PWA-Icons,
  Social-Preview.
- **Spieler (mobil zuerst):** großes Statusband (Phase, wer ist dran, aktuelles Gebot, Zeit, Punktestand); Bieten
  als großer Zahlen-Stepper mit „+1“-Schnelltaste und „Passen“; Beweisphase mit Fortschrittsring „7 / 12“ und drei
  Kreuz-Slots; Listen in Tabs „Meine Liste“ / „Teamliste“.
- **Regiepult:** dreispaltig wie Listrix (Seiten/Teams · Frage, Lösungen, Eingang · Timer, Aktionen, Protokoll),
  Tastenkürzel (Ziffern + Enter zum Bieten erfassen, R/F/D für Urteile, Z für Undo).
- **Präsentation 16:9:** große Gebotszahl, Gebotshistorie als Leiter, Beweis-Fortschritt, Kreuze, aufgedeckte
  Antworten, Punktestand; transparenter Modus für OBS.
- Deutsch Standard, Englisch vollständig. Hell/Dunkel/System. WCAG 2.2 AA, `prefers-reduced-motion`.

## 13. Lizenz und Zuordnung

MIT, `Copyright (c) 2026 Niklas Kronig` (identisch zu Listrix; dort als vom Rechteinhaber zu bestätigen markiert –
dieselbe Markierung in Bidrix). Drittanbieterlizenzen werden mit `pnpm licenses` neu erzeugt. Repository-URL
konfigurierbar (`REPOSITORY_URL`), Standard-Platzhalter `https://github.com/niklask52t/bidrix` (abgeleitet aus der
GitHub-Noreply-Adresse der Listrix-Commits; vor Veröffentlichung zu bestätigen). Dezente Zuordnung im Footer und
in „Über Bidrix“. Kein Push ohne ausdrückliche Zustimmung.

## 14. Tests und Abnahme

- Engine: deterministische Vitest-Tests für alle Bietpfade, Wertungsvarianten, Undo, Fuzz-Test.
- Server: Testcontainers mit PostgreSQL 19 – Bieten über Sockets, Teamlisten-Isolation, Idempotenz, Nebenläufigkeit,
  Recovery, Payload-Scan.
- E2E (Playwright): komplettes Spiel mit 2 Teams × 2 Spielern + Regie + Präsentation; Einzelmodus mit 3 Spielern;
  Reconnect; Neustart-Recovery; a11y (axe).
- Docker: echter Stackstart, Backup, Restore, parallel zu laufendem Listrix.
- Abschluss: Security-Review, Design-Audit, Accessibility-Audit, Fixes, erneute Prüfung. Ergebnisse ehrlich in
  `docs/STATUS.md`/`docs/FINAL_REPORT.md`.

## 15. Dem Umsetzer überlassen

Konkrete Komponentenaufteilung, Farben/Typo im Rahmen des Designschritts, Formulierung der UI-Texte, Inhalte der
Fragensets innerhalb von §10, genaue Tastenkürzel.

## 16. Calls ohne Rückfrage

- Teammodus Standard 2 Teams; Einzelmodus mit „Gegner je halbes Gebot“ (Original).
- Bietphase: Eröffner rotiert, Mindestgebot 1, Schritt 1, Obergrenze = Listenlänge; kein Bieter-Timer per Standard.
- Beweisphase ohne Zeitlimit per Standard; Duplikat ohne Kreuz; Runde endet sofort bei Erreichen des Gebots.
- 3 Runden pro Spiel per Standard; Überlegungszeit 300 s.
- Jedes Teammitglied darf bieten und Begriffe einreichen (kein Kapitänsrecht; Regie kann stellvertretend handeln).
- API-Tokens/`/api/v1` und KI-Prompt bleiben als Teil der Fragenset-Verwaltung.
- Port 8090, Präfixe `bidrix`/`bx`.
