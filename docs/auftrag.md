# Projektauftrag: Bidrix – Wer bietet mehr?

> Originaltext des Auftraggebers vom 2026-12-04. Verbindliche Grundlage für Design, Umsetzung und Abnahme.

## Auftrag

Entwickle eine vollständig funktionsfähige, professionelle, selbst gehostete Open-Source-Multiplayer-Quizplattform namens **Bidrix**.

Das Spiel basiert auf dem PietSmiet-Format „Wer bietet mehr?“.

Referenz für das Originalformat, die Spielregeln und die bisherigen Fragen:

https://pietsmiet.fandom.com/de/wiki/Wer_bietet_mehr

Recherchiere das Format selbstständig und orientiere dich möglichst genau an den tatsächlichen Originalregeln. Nutze bei Bedarf zusätzlich die entsprechenden PietSmiet-Videos als Referenz.

Das Ergebnis soll sich wie ein hochwertiges, modernes SaaS-Produkt anfühlen und vollständig produktiv nutzbar sein.

## Bestehendes Projekt als Grundlage

Ich habe bereits eine vollständig entwickelte Quizplattform namens Listrix.

Diese befindet sich unter:

`C:\Users\Niklas\Documents\Programmierzeugs\Listrix`

Analysiere das gesamte bestehende Projekt und verwende es als technische und gestalterische Grundlage für Bidrix.

Übernimm bereits funktionierende Komponenten, Strukturen und Konzepte, sofern diese sinnvoll wiederverwendbar sind. Entwickle nicht unnötig alles erneut.

Erstelle für Bidrix ein eigenständiges Projekt unter:

`C:\Users\Niklas\Documents\Programmierzeugs\Bidrix`

Listrix darf dabei nicht verändert, beschädigt oder überschrieben werden.

Bidrix muss unabhängig von Listrix funktionieren und ein eigenes Git-Repository besitzen. Beide Anwendungen müssen gleichzeitig auf demselben Server betrieben werden können, ohne Konflikte zu verursachen.

Entferne aus der übernommenen Codebasis alle für Bidrix nicht benötigten Funktionen, Spielmodi und Überreste des alten Brandings.

## Verpflichtende Skills

Verwende aktiv folgende Agent Skills:

- Superpowers – https://github.com/obra/superpowers
- Taste Skill – https://github.com/Leonxlnx/taste-skill
- Emil Kowalski Skills – https://github.com/emilkowalski/skills
- Impeccable – https://github.com/pbakaus/impeccable

Prüfe, welche Skills bereits installiert sind, und installiere fehlende Skills nach Prüfung der offiziellen Installationsanleitungen.

Nutze diese Skills für die eigenständige Planung, Entwicklung, Architektur, Gestaltung, Animationen, Fehlerbehebung, Tests und abschließende Qualitätskontrolle.

Nutze verfügbare Subagents und Browser-Tools, sofern sinnvoll.

## Spielprinzip

Bidrix bildet das Spiel „Wer bietet mehr?“ digital ab.

Grundsätzlich funktioniert das Spiel folgendermaßen:

- Der Moderator präsentiert eine Frage, zu der mehrere richtige Antworten existieren.
- Die Spieler oder Teams erhalten Überlegungszeit.
- Währenddessen können sie mögliche Antworten in geschützten digitalen Listen sammeln.
- Anschließend beginnt die Bietphase.
- Die Spieler beziehungsweise Teams bieten darauf, wie viele richtige Antworten sie nennen können.
- Gebote werden abwechselnd erhöht, bis die Gegenseite passt.
- Bluffen und taktisches Überbieten sollen ausdrücklich möglich sein.
- Der Höchstbietende muss anschließend beweisen, dass er die versprochene Anzahl richtiger Antworten nennen kann.
- Der Moderator bewertet die Antworten.
- Abhängig vom Erfolg oder Misserfolg werden entsprechend dem Regelwerk Punkte vergeben.
- Anschließend erfolgt die Auflösung und die nächste Runde.

Überprüfe diesen grundsätzlichen Ablauf anhand des tatsächlichen PietSmiet-Formats und korrigiere oder ergänze ihn entsprechend.

Unterstütze sowohl Einzelspieler als auch Teams.

Sinnvolle Abweichungen und zusätzliche Regelvarianten dürfen bei der Raumerstellung konfigurierbar sein. Das Standardregelwerk soll sich jedoch möglichst genau am Original orientieren.

## Gewünschte Funktionen

Die Anwendung soll mindestens folgende Funktionen besitzen:

- Vollständige Raum- und Lobbyverwaltung
- Räume erstellen und konfigurieren
- Beitritt über Raumcode, Einladungslink oder QR-Code
- Spielerbeitritt ohne Registrierung
- Einzelspieler- und Teammodus
- Teamverwaltung
- Private Antwortlisten
- Gemeinsame teaminterne Antwortlisten
- Konfigurierbare Überlegungszeit
- Vollständiges Bietsystem
- Gebotshistorie
- Konfigurierbare Biet- und Antwortzeiten
- Beweisphase mit Fortschrittsanzeige
- Vollständige Moderatorsteuerung
- Manuelle Antwortbewertung
- Punktevergabe und Punktekorrekturen
- Rückgängigmachen von Spielaktionen
- Pausieren und Fortsetzen
- Zwischenstände und Endergebnisse
- Echtzeit-Synchronisation
- Automatische Wiederverbindung
- Persistente Spielstände
- Fragenset-Verwaltung
- Fragenset-Editor
- Import und Export von Fragensets
- Spielhistorie
- Benutzer- und Instanzverwaltung
- Zuschaueransicht
- Präsentationsmodus für OBS, Fernseher und Livestreams

Übernimm geeignete bereits implementierte Funktionen aus Listrix und passe diese an das neue Spielformat an.

## Moderator

Der Moderator soll jederzeit die vollständige Kontrolle über das Spiel besitzen.

Er soll sämtliche Spielphasen, Gebote, Timer, Spieler, Teams, Antworten und Punkte komfortabel steuern können.

Die Moderatoransicht soll wie ein professionelles Live-Regiepult funktionieren.

Das Spiel muss sowohl vollständig digital als auch mündlich über Discord oder vor Ort moderiert werden können.

Der Moderator soll deshalb auch Gebote und Antworten stellvertretend für Spieler oder Teams erfassen können.

## Spieler und Teams

Die Spieler sollen über ihre eigenen Endgeräte teilnehmen können.

Während der Überlegungszeit sollen sie komfortabel Antworten sammeln, bearbeiten, sortieren und vorbereiten können.

Teammitglieder sollen bei Bedarf eine gemeinsame Antwortliste führen können.

Private und teaminterne Informationen dürfen niemals für gegnerische Teams oder Zuschauer sichtbar sein.

Die Benutzeroberfläche muss jederzeit eindeutig vermitteln:

- In welcher Spielphase man sich befindet
- Wer an der Reihe ist
- Wie hoch das aktuelle Gebot ist
- Welche Möglichkeiten zur Verfügung stehen
- Wie viel Zeit verbleibt
- Wie viele Antworten noch zum Erfüllen des Gebots benötigt werden
- Wie der aktuelle Punktestand lautet

Die eigentliche Spielmechanik soll nicht durch unnötig komplizierte Bedienung erschwert werden.

## Fragen und Fragensets

Recherchiere die auf folgender Wiki-Seite dokumentierten Originalfragen:

https://pietsmiet.fandom.com/de/wiki/Wer_bietet_mehr

Nutze die dort genannten Themen und Fragen als Grundlage für spielbereite Fragensets, soweit dies rechtlich zulässig ist.

Formuliere Fragen bei Bedarf eigenständig um und erstelle beziehungsweise überprüfe die zugehörigen Lösungslisten selbstständig.

Ergänze zahlreiche zusätzliche hochwertige Fragen aus unterschiedlichen Themenbereichen und Schwierigkeitsgraden.

Beispielsweise:

- Allgemeinwissen
- Geografie
- Deutschland
- Europa
- Gaming
- Film und Fernsehen
- Musik
- Sport
- Geschichte
- Wissenschaft
- Natur und Tiere
- Essen und Getränke
- Internetkultur
- Kuriose Fakten

Die Fragen müssen tatsächlich zum Bietformat passen und ausreichend viele mögliche richtige Antworten besitzen.

Überprüfe die Antworten sorgfältig. Hinterlege Quellen und Datenstände, sofern notwendig.

Erfinde keine Fakten oder Quellen.

Liefere eine umfangreiche Auswahl direkt spielbarer Fragensets mit.

Beachte Urheberrechte und Lizenzbedingungen. Kopiere keine geschützten Fragensammlungen oder Wiki-Inhalte ungeprüft.

## Design und Benutzeroberfläche

Bidrix soll eine eigenständige, hochwertige visuelle Identität erhalten.

Nutze Listrix als Qualitätsreferenz und technische Grundlage, entwickle aber ein eigenständiges Branding, das zum Bieten, Überbieten, Bluffen und taktischen Spielen passt.

Gestalte die Anwendung auf dem Niveau professioneller moderner SaaS-Produkte.

Besonders wichtig sind:

- Hochwertige Typografie
- Konsistentes Design
- Professionelle Benutzerführung
- Elegante Mikrointeraktionen
- Sinnvolle Animationen
- Responsives Design
- Hervorragende Smartphone-Bedienbarkeit
- Dark Mode
- Light Mode
- Barrierefreiheit
- Verständliche Fehlermeldungen
- Hochwertige Ladezustände
- Professioneller Präsentationsmodus

Vermeide generische KI-generierte Oberflächen, unnötige Dekoration, übermäßige Kartenlayouts und nicht funktionierende Bedienelemente.

Verwende Taste, Emil Kowalski und Impeccable aktiv für die Gestaltung und abschließende Designoptimierung.

Überlasse keine Ansicht einem unfertigen Standarddesign.

Die Standardsprache ist Deutsch. Eine zusätzliche englische Sprachversion ist erwünscht.

## Logo und Branding

Entwickle ein eigenständiges, professionelles Logo für **Bidrix**.

Entscheide selbstständig über das konkrete visuelle Konzept, die Farben und die Typografie.

Das Logo soll die Themen Bieten, Wissen, Wettbewerb und taktisches Spielen auf eine moderne, reduzierte Weise miteinander verbinden.

Erstelle das Logo als echtes skalierbares SVG aus Vektorpfaden und geometrischen Elementen.

Keine eingebetteten Rastergrafiken.

Erstelle alle notwendigen Branding-Assets für helle und dunkle Hintergründe, App-Icons, Favicons und Social-Media-Vorschauen.

Das Branding muss in der gesamten Anwendung konsistent verwendet werden.

Verwende keine PietSmiet-Logos oder kopierten Markenassets.

## Datenbank

**PostgreSQL ist verpflichtend und nicht verhandelbar.**

Bidrix muss eine eigene, vollständig selbst gehostete PostgreSQL-Datenbank besitzen.

Die Datenbank muss als eigener Container innerhalb des Docker-Compose-Stacks laufen und sämtliche persistenten Anwendungsdaten zuverlässig speichern.

Nicht erlaubt sind:

- SQLite, auch nicht als Ersatz bei Integrationstests
- Externe Datenbanken
- Supabase
- Firebase
- Neon
- Turso
- Managed Database Services
- Cloudbasierte Datenbanken
- JSON-Dateien als Ersatz für eine produktive Datenbank
- In-Memory-Speicher als Ersatz für persistente Speicherung

Bidrix darf nicht die laufende Listrix-Datenbank verwenden oder verändern.

Entwirf das Datenmodell und die konkrete technische Umsetzung eigenständig.

Datenbankmigrationen, persistente Volumes, Datensicherheit, Backup und Wiederherstellung müssen vollständig berücksichtigt werden.

## Selbsthosting und Docker

Die gesamte Anwendung muss vollständig selbst gehostet werden können.

Zielplattform ist Linux mit Docker Compose.

Der Betreiber muss die vollständige Kontrolle über die Anwendung und sämtliche Daten besitzen.

Keine verpflichtenden externen Dienste, kostenpflichtigen APIs, Cloud-Abhängigkeiten, externen Authentifizierungsanbieter oder Tracking-Dienste.

Nach erfolgreicher Installation muss der normale Spielbetrieb auch ohne Internetverbindung innerhalb eines lokalen Netzwerks möglich sein.

Liefere eine vollständige, produktionsfähige Docker-Konfiguration mit Webserver, PostgreSQL, persistenten Daten und sicherer Standardkonfiguration.

Unterstütze den Betrieb hinter einem Reverse Proxy und HTTPS.

Die Installation, Konfiguration, Aktualisierung, Datensicherung und Wiederherstellung müssen verständlich dokumentiert sein.

## Sicherheit und Datenschutz

Die Anwendung muss nach aktuellen, etablierten Sicherheitsstandards entwickelt werden.

Überprüfe insbesondere:

- Authentifizierung
- Autorisierung
- Rollen und Berechtigungen
- Raumisolation
- Schutz privater Antwortlisten
- Schutz teaminterner Informationen
- Schutz geheimer Lösungen
- Manipulation von Geboten
- Manipulation von Punkten
- Manipulation von Timern
- Echtzeitkommunikation
- Eingabevalidierung
- Datenbankzugriffe
- Gleichzeitige Spielaktionen
- Sitzungsverwaltung
- Abhängigkeiten
- Container-Sicherheit

Spieler dürfen niemals durch manipulierte Client-Anfragen unberechtigte Aktionen durchführen oder geheime Informationen abrufen können.

Verwende keine fest hinterlegten Zugangsdaten oder unsicheren Standardpasswörter.

Keine externe Telemetrie und kein Tracking.

Führe vor Abschluss einen gründlichen Security-Review durch und behebe festgestellte Probleme.

## Open Source und Lizenz

Bidrix soll vollständig quelloffen unter der **MIT-Lizenz** veröffentlicht werden.

Andere Personen dürfen das Projekt kostenlos verwenden, verändern, selbst hosten, weiterentwickeln, kommerziell nutzen und weiterverbreiten.

Die vorgeschriebenen ursprünglichen Copyright- und Lizenzhinweise müssen erhalten bleiben.

Übernimm die korrekte Autorenidentität und relevante Lizenzinformationen aus dem bestehenden Listrix-Projekt, sofern diese eindeutig sind.

Erhalte sämtliche erforderlichen ursprünglichen Copyright-Hinweise und Drittanbieter-Lizenzen aus der wiederverwendeten Codebasis.

Erfinde keine Autorenidentität.

Integriere eine dezente Projektzuordnung mit Autorenhinweis, Open-Source-Lizenz und Repository-Link in die Anwendung.

Keine Paywalls, künstlichen Funktionsbeschränkungen, Lizenzserver oder Premium-Funktionen.

Bereite das Projekt professionell auf eine spätere GitHub-Veröffentlichung vor.

Veröffentliche oder pushe das Repository jedoch nicht ohne meine ausdrückliche Zustimmung.

## Eigenständige Planung und Umsetzung

Ich gebe bewusst keine konkrete technische Architektur, kein Datenbankschema, keine Ordnerstruktur und keine detaillierte Implementierungsstrategie vor.

Analysiere zunächst Listrix und entscheide anschließend selbstständig, welche Bestandteile übernommen, angepasst, verbessert oder neu entwickelt werden müssen.

Nutze Superpowers für die Planung und Durchführung des Projekts.

Treffe eigenständig sinnvolle Entscheidungen über:

- Architektur
- Technologie-Stack
- Datenmodell
- Spielmechanik
- Echtzeitkommunikation
- Benutzeroberfläche
- Sicherheitskonzept
- Teststrategie
- Projektstruktur
- Deployment
- Wartbarkeit

Berücksichtige die bereits vorhandenen Erkenntnisse und funktionierenden Lösungen aus Listrix.

Wenn du im bestehenden Projekt Fehler, Schwachstellen oder unnötige Komplexität findest, übernimm diese nicht blind.

Frage mich nur bei tatsächlich wichtigen, nicht sinnvoll selbstständig lösbaren Produktentscheidungen.

Beende deine Arbeit nicht nach der Planung. Setze das Projekt vollständig um.

## Qualitätssicherung und Abschluss

Die Anwendung muss vollständig funktionstüchtig, zuverlässig, sicher, wartbar und professionell gestaltet sein.

Führe umfassende automatisierte Tests und tatsächliche Browser-Tests durch.

Teste vollständige Multiplayer-Spielabläufe mit mehreren Spielern und Teams.

Überprüfe insbesondere das Bietsystem, die Spielphasen, die Punktevergabe, die privaten Listen, die Wiederverbindung, die Datenpersistenz und die Moderatorsteuerung.

Teste den tatsächlichen Docker-Betrieb sowie PostgreSQL, Backup und Wiederherstellung.

Führe abschließend einen Security-Review, Design-Audit und Accessibility-Audit durch.

Behebe gefundene Fehler und prüfe die Änderungen erneut.

Keine unfertigen Funktionen, Platzhalterseiten, Mock-APIs im Produktivbetrieb oder nicht funktionierenden Schaltflächen.

Erstelle eine vollständige Dokumentation für Installation, Betrieb, Entwicklung und Veröffentlichung.

Dokumentiere tatsächliche Testergebnisse und verbleibende Einschränkungen transparent. Erfinde keine erfolgreichen Prüfungen.

Das Ziel ist ein eigenständiges, vollständig nutzbares und hochwertiges Open-Source-Produkt namens Bidrix.

Beginne mit der Untersuchung des bestehenden Listrix-Projekts und der Recherche des Originalformats „Wer bietet mehr?“. Plane anschließend die Umsetzung eigenständig und entwickle das vollständige Produkt.
