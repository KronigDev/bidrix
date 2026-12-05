# Änderungsprotokoll

Alle nennenswerten Änderungen an Bidrix stehen in dieser Datei. Das Format folgt
[Keep a Changelog](https://keepachangelog.com/de/1.1.0/), die Versionsnummern folgen
[Semantic Versioning](https://semver.org/lang/de/).

## [Unreleased] – 0.1.0

### Hinzugefügt

Erste Version von Bidrix (geplant als 0.1.0, noch nicht veröffentlicht; Stand 2026-12-05). Bidrix ist aus Listrix
hervorgegangen (siehe [NOTICE.md](NOTICE.md)); diese Einträge beschreiben den Stand gegenüber einer Neuinstallation.

- Bietformat „Wer bietet mehr?“: Einführung mit Länge der Lösungsliste, Überlegungszeit (Standard 300 s), Bietphase
  reihum mit Erhöhen und Passen, Beweisphase der Höchstbietenden mit Kreuzen, Auflösung und Zwischenstand.
- Teammodus (2–8 Teams, je bis zu 8 Mitglieder, Teamwahl durch Spieler oder Zuordnung durch die Regie, leere Teams
  erlaubt) und Einzelmodus mit Gastspielern ohne Gerät.
- Wertung mit Varianten (`successPoints`, `failurePoints`), Eröffnungsregeln, Mindestgebot, Schrittweite,
  Obergrenze, optionale Biet- und Beweiszeit, Stechrunde bei Gleichstand.
- Regie-Werkzeuge: stellvertretende Gebote und Begriffe, Zuschlag, Kreuze setzen und entfernen, Beweis beenden,
  Runde beenden, überspringen oder wiederholen, Undo (bis zu 50 Schritte), Punktekorrektur mit Begründung.
- Private Liste je Spieler und live synchronisierte Teamliste je Team; Einträge lassen sich im Beweis direkt einreichen
  und werden bei einer Wertung abgehakt.
- Neue Oberfläche für Regiepult, Spieler, Präsentation (Gebotsleiter, Beweisstand, Kreuze) und Zuschauer; Marke und
  Designsystem für Bidrix.
- Spielhistorie mit Rundenverlauf (Gebote, Ergebnis, Punkte je Runde).
- Spielvorgaben der Instanz für neue Räume unter **Verwaltung → Instanz**.
- 15 mitgelieferte Fragensets mit 124 Fragen und 15–58 Lösungen je Frage, jeweils mit Quelle.
- Import älterer Fragenset-Dateien im Format `listrix.question-set` Version 1.
- Warnung `TOO_FEW_ANSWERS` beim Import und in der API für Fragen mit weniger als 10 Antworten.
- Datenbankschema `bidrix` mit Tabellen für Teams, Gebote und Teamlisten (eine Migration `0000_init.sql`).
- Dokumentation: Regeln, Zustandsmaschine, Rollen, HTTP-API, WebSocket-Protokoll, Datenbank, Betrieb, Veröffentlichung.

### Sicherheit

Ergebnisse des Sicherheitsreviews vor 0.1.0 ([docs/security-review.md](docs/security-review.md)):

- CSRF-Prüfung, Sitzungsauflösung und Neuprüfung der Regie-Sockets richten sich nach der gefundenen Route statt nach
  der rohen URL (kodierte Pfade wie `/%61pi/…` umgingen die Prüfung).
- Ein noch offener, gleicher Beweisbegriff derselben Seite wird mit `ALREADY_PENDING` abgewiesen (Doppeltipp erzeugte
  einen zweiten Versuch).
- Zuschauer- und Präsentations-Tokens werden im Request-Log maskiert.
- Ungültige Raum-IDs beim Verlassen und ungültige Query-Parameter antworten mit 204 bzw. 400 statt 500.
- `ws` in den Node-Werkzeugen (über `socket.io-client`) per Override auf 8.23.1 (GHSA-37g9-w4hg-h9qr);
  `pnpm audit --prod` ohne Befund.

### Design und Barrierefreiheit

Ergebnisse des Design- und Barrierefreiheitsreviews ([docs/design-review.md](docs/design-review.md)):

- Bühne: Die Bieterkarte passt auch bei zweizeiliger Frage.
- Kopfzeile: Menü erst ab 1024 px in einer Zeile, darunter in einer zweiten Zeile; das Logo wird nicht mehr gestaucht.
- Ein einheitlicher Fokusring überall (Tab-Panels, Raumcode, Aliasfeld); Dialoge ohne Auslöser geben den Fokus an das
  öffnende Element zurück.
- Ränder von Schalter und Listen-Haken erreichen 3:1 (WCAG 1.4.11).
- Editor-Textfelder wachsen mit dem Inhalt (nicht in Firefox); Statuszeile der Lösungen im Regiepult 12 px.
- Ein getippter Beweisbegriff, der schon offen ist, wird nicht erneut gesendet; das Feld leert sich.

### Geändert

- Beendet die Regie das Spiel in der Auflösung (nach dem Beweis), zählt die Runde auch in der Spielhistorie.
- Nach Spielende sind Punktekorrektur und Undo auch serverseitig gesperrt.
- CI und Deploy-Workflow prüfen die Bereitschaft auf Port 8090 (Bidrix-Standard) statt 8080.
- Öffentliches Repository https://github.com/KronigDev/bidrix; `REPOSITORY_URL` zeigt standardmäßig dorthin (leer setzen = kein Link).

### Bekannt

- Marken- und Namensprüfung für „Bidrix“ steht aus ([docs/publishing.md](docs/publishing.md)).
- Präsentation und Zuschauer-Ansicht kündigen in der Auflösung aufgedeckte Lösungen nicht für Screenreader an.
- `points` je Antwort wird gespeichert und exportiert, vom Spiel aber nicht verwendet.
