# Hinweise (NOTICE)

Bidrix
Copyright (c) 2026 Niklas Kronig

Bidrix ist aus dem Projekt Listrix hervorgegangen (MIT, Copyright (c) 2026 Niklas Kronig): Der Code wurde als Fork
übernommen und für das Bietformat umgebaut. Infrastruktur, Konten, Fragenset-Verwaltung und große Teile der Oberfläche
stammen von dort; Bidrix liest Fragensets im Format `listrix.question-set` weiterhin ein.

<!-- Platzhalter: Rechteinhaber vor der Veröffentlichung bestätigen (siehe LICENSE, AUTHORS.md und
     docs/publishing.md). -->

Dieses Projekt steht unter der MIT-Lizenz (siehe [LICENSE](LICENSE)). Wer Bidrix oder wesentliche Teile davon
weitergibt – auch verändert, als Fork oder in einem anderen Produkt –, muss den Copyright-Hinweis und den
Lizenztext beifügen. Darüber hinaus verlangt die MIT-Lizenz keine sichtbare Namensnennung in der Oberfläche: Die
Autorangabe im Dialog „Über Bidrix“ (`AUTHOR_NAME`, `AUTHOR_URL`, `REPOSITORY_URL`) ist freiwillig und darf
geändert oder entfernt werden. Es gibt keine technischen Sperren gegen Änderungen am Branding.

## Komponenten Dritter

### npm-Pakete und Schriften

Alle ausgelieferten Bibliotheken und Schriften mit Version, Lizenz und vollständigem Lizenztext stehen in
[THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md). Die Datei wird mit `pnpm run licenses` aus dem installierten
Abhängigkeitsbaum erzeugt.

Schriften (alle SIL Open Font License 1.1, lokal ausgeliefert):

- **Instrument Sans** – The Instrument Sans Project Authors (Oberflächenschrift)
- **Bricolage Grotesque** – The Bricolage Grotesque Project Authors (https://github.com/ateliertriay/bricolage);
  als variable Schrift für Überschriften, Gebote und große Zahlen ausgeliefert; ExtraBold (Wortmarke) und SemiBold
  (Claim) sind zusätzlich als Pfade in die Markenassets unter `assets/brand/` eingebettet
- **JetBrains Mono** – The JetBrains Mono Project Authors

Die Urheberangaben der Schriften stehen im jeweiligen Lizenztext in `THIRD_PARTY_LICENSES.md`.

Icons der Oberfläche stammen aus **Lucide** (`lucide-react`, ISC-Lizenz).

### Docker-Basisimages

Die Container-Images enthalten Software, die nicht über npm bezogen wird und unter eigenen Lizenzen steht:

| Komponente   | Verwendet in                     | Lizenz                                                             |
| ------------ | -------------------------------- | ------------------------------------------------------------------ |
| Node.js      | `docker/Dockerfile` (App-Image)  | MIT und die in der Node.js-Distribution genannten Lizenzen         |
| Alpine Linux | App- und Datenbank-Image         | Pakete unter ihren jeweiligen Lizenzen (überwiegend GPL, MIT, BSD) |
| PostgreSQL   | `compose.yaml` (Datenbank-Image) | PostgreSQL License                                                 |

Die Release-Images enthalten eine Software-Stückliste (SBOM) als Attestierung, die alle enthaltenen Pakete aufführt.

## Marke und Inhalte

- Logo, Bildmarke und Icons wurden für Bidrix neu gestaltet und unterliegen der MIT-Lizenz des Projekts
  (Regeln für den Einsatz: [BRAND.md](BRAND.md)).
- **Spielprinzip:** Bidrix setzt das Bietformat „Wer bietet mehr?“ um, das als Spielidee von PietSmiet bekannt ist.
  Die Regeln wurden nach der öffentlichen Beschreibung des Formats nachgebaut. Bidrix ist ein unabhängiges
  Fanprojekt, steht mit PietSmiet in keiner Verbindung und wird von PietSmiet weder unterstützt noch geprüft. Es
  verwendet keine Logos, Assets, Grafiken, Sounds, Videos oder Fragen von PietSmiet oder anderen Quizshows.
- **Name:** „Bidrix“ ist eine Eigenschöpfung. Eine Marken- und Namensrecherche wurde **noch nicht** durchgeführt; sie
  steht vor einer öffentlichen Veröffentlichung aus (siehe [docs/publishing.md](docs/publishing.md)).
- Die mitgelieferten Fragensets (`content/question-sets/`) wurden für dieses Projekt zusammengestellt. Sie enthalten
  Faktenlisten mit Quellenangabe je Frage und stehen unter der MIT-Lizenz des Projekts.
