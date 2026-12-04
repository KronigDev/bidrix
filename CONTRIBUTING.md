# Mitwirken an Bidrix

Danke für dein Interesse! Beiträge sind willkommen – Fehlerberichte, Vorschläge, Fragensets, Übersetzungen,
Dokumentation und Code. Mit deiner Teilnahme akzeptierst du den [Verhaltenskodex](CODE_OF_CONDUCT.md).

## Bevor du anfängst

- **Fehler** und **Vorschläge** bitte als Issue mit der passenden Vorlage melden. Für größere Änderungen zuerst ein
  Issue eröffnen, damit wir den Ansatz abstimmen können, bevor viel Arbeit hineinfließt.
- **Sicherheitslücken** nie öffentlich melden, sondern wie in [SECURITY.md](SECURITY.md) beschrieben.
- Die verbindlichen Projektstandards stehen in [AGENTS.md](AGENTS.md); sie gelten für Menschen und KI-Agenten
  gleichermaßen. Architektur: [ARCHITECTURE.md](ARCHITECTURE.md).

## Entwicklungsumgebung

Voraussetzungen: Node.js ≥ 24.11, pnpm 12.26.0 und Docker (für PostgreSQL in den Tests).

```sh
pnpm install          # alternativ: npx -y pnpm@12.26.0 install
pnpm typecheck
pnpm lint
pnpm test             # startet PostgreSQL-Container über Testcontainers
```

Einen lokalen Server mit Datenbank und Vite-Dev-Server startest du wie in
[README.md → Entwicklung](README.md#entwicklung) beschrieben.

## Regeln für Änderungen

- **TypeScript strict, ESM.** Kleine, fokussierte Dateien; Geschäftslogik gehört nicht in den Transport-Layer.
- **Spiellogik nur in `@bidrix/game-engine`.** Die Engine bleibt rein: kein IO, keine Systemzeit, kein
  `Math.random` – Zeit und Zufall kommen über `ctx`. Das Frontend dupliziert keine Spielregeln.
- **Server ist autoritativ.** Neue Spielaktionen folgen dem Muster: Zod-Validierung → Rollen-/Raum-/Teilnehmerprüfung
  → Transaktion mit Zeilensperre → Versions- und Idempotenzprüfung → COMMIT → Broadcast.
- **Nichts Geheimes beim Client.** Lösungen und Aliasse nur in `projectHost`; private Antwortlisten nur für ihre
  Eigentümer, Teamlisten nur für das eigene Team. Neue Felder in öffentlichen Projektionen brauchen einen Test, der das Leck ausschließt.
- **PostgreSQL ist die einzige Datenbank**, auch in Tests. Kein SQLite, keine Mocks der Datenbank in
  Integrationstests.
- **Keine Pflicht-Abhängigkeiten von externen Diensten**, CDNs oder Telemetrie. Schriften und Assets bleiben lokal.
- **Oberfläche:** Texte über i18n (Deutsch und Englisch vollständig), sichtbare Fokuszustände, vollständige
  Tastaturbedienung, `prefers-reduced-motion`, WCAG 2.2 AA. Gestaltung nach [DESIGN.md](DESIGN.md) und
  [BRAND.md](BRAND.md).
- **Keine Geheimnisse** im Repository, im Frontend-Bundle oder in Logs.
- **Tests zuerst:** erst ein fehlschlagender Test, dann die Implementierung. Engine-Tests deterministisch (Fake-Zeit,
  Seeds). Nichts deaktivieren, um grün zu werden.

### Neue oder geänderte Kommandos

Erlaubte Phasen, Rollen und Undo-Verhalten stehen in `TRANSITIONS` (`packages/shared/src/transitions.ts`). Wer dort
etwas ändert, aktualisiert [docs/game-state-machine.md](docs/game-state-machine.md) (Tabelle:
`node scripts/print-transitions.ts`); `packages/game-engine/test/docs-sync.test.ts` schlägt fehl, wenn ein Kommando
oder eine Phase dort fehlt. Neue Ereignisse mit Regie- und öffentlicher Variante: Grenzen von `eventsFor` beachten
([ARCHITECTURE.md](ARCHITECTURE.md#bekannte-grenzen)).

### Datenbankänderungen

Schema in `apps/server/src/db/schema.ts` ändern, Migration mit drizzle-kit erzeugen und die SQL-Datei samt
`meta/`-Dateien committen. Bestehende Migrationen nie nachträglich ändern. Ablauf: [docs/database.md](docs/database.md#migrationen).

### Abhängigkeiten

Versionen werden exakt gepinnt. Nach dem Hinzufügen oder Aktualisieren einer Laufzeitabhängigkeit
`pnpm run licenses` ausführen und die aktualisierte `THIRD_PARTY_LICENSES.md` mitcommitten. Nur Lizenzen
verwenden, die mit der MIT-Lizenz des Projekts vereinbar sind.

### Fragensets

Mitgelieferte Fragensets (`content/question-sets/`) enthalten nur belegbare Fakten mit Quelle (`source`) und – wo
sich Daten ändern können – Datenstand (`asOf`). Format: [docs/question-set-format.md](docs/question-set-format.md).
Keine Inhalte, Assets oder Marken anderer Quizshows.

## Commits und Pull Requests

- Commit-Nachrichten im Stil [Conventional Commits](https://www.conventionalcommits.org/), z. B.
  `feat(engine): stechrunde bei gleichstand`, `fix(server): …`, `docs: …`.
- Vor jedem Commit müssen `pnpm typecheck`, `pnpm lint` und `pnpm test` grün sein; `pnpm format` formatiert mit
  Prettier (die CI prüft `pnpm format:check`).
- **Branches:** Pull Requests gehen gegen `dev`. `main` enthält nur geprüfte Stände und wird per Merge aus `dev`
  aktualisiert.
- Ein Pull Request behandelt ein Thema. Beschreibe, was sich ändert und warum, und wie du es geprüft hast – nur
  tatsächlich ausgeführte Prüfungen angeben. Die Vorlage hilft dabei.
- Nutzerrelevante Änderungen im Abschnitt `[Unreleased]` von [CHANGELOG.md](CHANGELOG.md) eintragen.
- Versionen folgen [Semantic Versioning](https://semver.org/lang/de/). Ein Release entsteht durch einen Tag
  `vX.Y.Z`; der Release-Workflow baut daraus das Container-Image.

## Lizenz

Mit deinem Beitrag stimmst du zu, dass er unter der [MIT-Lizenz](LICENSE) des Projekts veröffentlicht wird.
