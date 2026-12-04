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

### Bekannt

- Lasttest und Schlussprüfungen für 0.1.0 stehen noch aus ([docs/STATUS.md](docs/STATUS.md)).
- Präsentation und Zuschauer-Ansicht kündigen in der Auflösung aufgedeckte Lösungen nicht für Screenreader an.
- `points` je Antwort wird gespeichert und exportiert, vom Spiel aber nicht verwendet.
