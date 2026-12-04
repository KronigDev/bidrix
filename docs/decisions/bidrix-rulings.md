# Bidrix – Entscheidungen (Rulings)

Entscheidungen, die bei der Umsetzung des Plans `docs/superpowers/plans/2026-12-04-bidrix.md` (Umbau von Listrix zu
Bidrix) getroffen wurden. Übernommen aus dem Ausführungs-Ledger, zusammengefasst und auf Deutsch gebracht. Format:
Entscheidung — Begründung — Kosten, falls falsch. Grundsatzentscheidungen stehen in der
[Design-Spezifikation](../superpowers/specs/2026-12-04-bidrix-design.md) (§4 Ansatz, §16 Calls ohne Rückfrage).

## Spiellogik

- Antwortzeit je Frage (`answerSeconds`) entfällt; die Überlegungszeit je Frage gilt mit 30–1800 s — es gibt keine
  Antwortphase mehr — gering.
- Einzelmodus: Seiten entstehen erst bei `game.start` aus den aktiven Spielern, Farben reihum — Spieler können bis zum
  Start beitreten und gehen — gering.
- Die Regie darf per `player.add` nur Gastspieler (`hostManaged`) anlegen, das System nur Spieler mit Gerät — klare
  Herkunft je Teilnehmer — gering.
- `player.chooseTeam` ist auch nach dem Start erlaubt, aber nur, solange der Spieler noch keiner Seite angehört
  (Spätbeitritt); Wechsel macht die Regie — sonst könnten Spieler mitten in der Runde Team-Wissen mitnehmen — gering.
- Regie-Gebote müssen die Seite am Zug nennen; Spieler senden nie `sideId` (`INVALID_PAYLOAD`) — Akteur kommt aus der
  Verbindung — keine.
- `bid.award` der Regie akzeptiert jedes Gebot von 1 bis zur Obergrenze (ohne `minBid`/`bidIncrement`) — die Regie
  kann jede festgefahrene Konfiguration auflösen — gering.
- Undo bucht Punktedifferenzen je Seite und behält die aktuelle Teilnehmerschaft — Undo soll Spielschritte, nicht
  Beitritte oder Teamwechsel zurücknehmen — gering.
- `proof.record` trägt optional gleich das Urteil (ein Kommando, ein Undo-Schritt); Pässe nach Ablauf der Bietzeit
  tragen `timeout: true`, Zuschläge `award: true` — eindeutige Anzeige und atomares Undo — keine.
- Bei verdeckter Listenlänge (`showAnswerCount` aus) und `maxBid: 'answer_count'` wird `bidding.maxBid` als `null`
  projiziert und die Meldung zu `BID_TOO_HIGH` ohne Zahl ausgeliefert — die Länge bleibt geheim — die Oberfläche
  zeigt dann keine Obergrenze.
- `MAX_BID = 1000` bleibt in der Projektion; Oberflächen blenden eine Obergrenze ≥ 1000 aus — gering.
- Eine wiederholte Runde ersetzt ihre Zusammenfassung in der Historie (Schlüssel: Rundenindex) — die Wiederholung
  bucht die Punkte des ersten Durchgangs zurück — der erste Versuch ist in der Historie nicht sichtbar.
- `game.end` zählt eine Runde mit, deren Stand per `standings.show` festgehalten, aber noch nicht per `round.next`
  weitergeschaltet ist — sonst fehlte die letzte gespielte Runde — keine.
- `eventsFor` gibt der Regie bei Ereignispaaren nur die Regie-Variante — dazu
  [ARCHITECTURE.md → Bekannte Grenzen](../../ARCHITECTURE.md#bekannte-grenzen).

## Server und Echtzeit

- Eine einzige, frisch erzeugte Migration `0000_init.sql` statt Migrationen über das Listrix-Schema — Bidrix hat keine
  bestehenden Installationen — keine.
- Einzelmodus ohne Team-Räume: Spieler erhalten ihre Ansicht über `participant:<pid>`; eine `teamId` in
  `team-notes:op`, die nicht zur aktuellen Seite passt, ergibt `FORBIDDEN`; Team-Räume werden nach jedem Commit
  (auch über HTTP) abgeglichen — Teamlisten dürfen nie an Ehemalige gehen — keine.
- Kommando-Budget je Socket: Regie 100 je 5 s, Spieler 20 je 5 s — eine Regie, die 30 Lösungen aufdeckt, hätte das
  alte Budget von 20 gesprengt — Flutrisiko nur durch vertrauenswürdige Konten.
- Import von `listrix.question-set` bleibt erlaubt, aber nur nachsichtig für weggefallene Felder — vorhandene Sets
  bleiben nutzbar — gering.

## Oberfläche

- Start-Regel: Teammodus braucht ≥ 2 Teams (leere erlaubt, mit Hinweis), Einzelmodus ≥ 2 Spieler — gering.
- Regiepult: Enter übernimmt nur einen sicheren Treffer, Shift+Enter wertet einen erfassten Begriff als falsch; Kürzel
  sind in Textfeldern aus; Layout passt auf 1366×768 — Geschwindigkeit ohne Fehlgriffe — gering.
- Der Befehls-Lock im Client löst sich, sobald ein Zustand mit höherer Version eintrifft — zusätzlich 300 ms Sperre und
  Versionsprüfung am Server — möglicher Doppelbefehl wird vom Server abgefangen.
- Präsentation: eine Szene je Phase, lesbar in 1080p, transparent für OBS, Kreuze über Form und Farbe — gering.
- Autorangabe: © immer der Rechteinhaber aus `LICENSE` („Niklas Kronig“), `AUTHOR_NAME` nur als Autorenzeile; ein
  Link zum Repository erscheint nur, wenn `REPOSITORY_URL` gesetzt ist — keine erfundene Adresse — der Betreiber
  setzt die Variable.

## Inhalte und Betrieb

- Mitgelieferte Fragensets: Doppelungen zwischen Sets bereinigt, Fakten nur mit Quelle; Recherche parallel, danach
  zweite Prüfung — siehe [question-sources.md](../question-sources.md).
- Der fremde Container `destiny-postgres` (Port 5432) wird nie angefasst; Listrix wird für den Parallelbetrieb nur
  gestartet, ohne eine Datei in seinem Verzeichnis zu schreiben — fremde Daten bleiben unberührt — keine.
- Für Drills wird nur das Bidrix-Datenbank-Volume gelöscht, eine Wegwerf-`.env` wird nie committet — keine.
- Deployment-Workflow nur mit Repository-Variable `BIDRIX_DEPLOY=true` (statt fest eingetragenem Repository-Namen) —
  Forks und Repositorys ohne Server deployen nie — gering.
