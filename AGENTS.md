# AGENTS.md – verbindliche Projektstandards für Bidrix

Gilt für alle Menschen und Agenten, die an diesem Repository arbeiten.

## Quellen der Wahrheit

- Auftrag: `docs/auftrag.md` (verbindlich). Architektur und Spezifikation:
  `docs/superpowers/specs/2026-12-04-bidrix-design.md` (Stand 2026-12-04).
- Pläne: `docs/superpowers/plans/` (aktuell `2026-12-04-bidrix.md`). Entscheidungen: `docs/decisions/`. Fortlaufender Stand, Entscheidungen und Testresultate: `docs/STATUS.md`.

## Nicht verhandelbar

- PostgreSQL ist die einzige Datenbank – auch in Integrations- und E2E-Tests. Kein SQLite, keine Cloud-DB.
- Keine verpflichtenden externen Dienste, CDNs, Telemetrie oder Lizenzserver. Alles läuft offline im LAN.
- Der Server ist autoritativ. Clients erhalten nur die Projektion ihrer Rolle (`projectHost`, `projectPlayer`,
  `projectPublic`). Unaufgedeckte Lösungen und Aliasse verlassen den Server nur in Host-Payloads.
- Private Antwortlisten sind nur für ihre Eigentümer lesbar – auch nicht für Moderator, Zuschauer oder Präsentation.
  Teamlisten sind nur für die aktuellen Mitglieder des Teams lesbar.
- Jede Spielaktion: Zod-Validierung → Rollen-/Raum-/Teilnehmerprüfung → Transaktion mit Zeilensperre →
  Versions- und Idempotenzprüfung (`actionId`) → COMMIT → erst dann Broadcast/Bestätigung.
- Keine Geheimnisse im Repo, im Frontend-Bundle oder in Logs. Keine Standardpasswörter.
- MIT-Lizenz; Copyright- und Lizenzhinweise bleiben erhalten. Keine PietSmiet-Assets oder -Inhalte.
- Listrix (Ursprungsprojekt) wird nur gelesen, nie verändert; seine Container und Volumes bleiben unberührt.

## Dokumentation

- `TRANSITIONS` und `docs/game-state-machine.md` synchron halten (Test `docs-sync`); Beispiele in
  `docs/question-set-format.md` werden von `scripts/docs/examples.test.ts` geprüft.
- Nutzerrelevante Änderungen in `CHANGELOG.md` unter `[Unreleased]` eintragen; Testläufe in `docs/STATUS.md`.

## Code

- TypeScript strict, ESM, pnpm-Workspaces (`npx -y pnpm@12.26.0`, solange lokal pnpm 11 installiert ist).
- `@bidrix/game-engine` ist rein: kein IO, keine Systemzeit, kein `Math.random` – Zeit und Zufall über `ctx`.
- Kleine, fokussierte Dateien; Geschäftslogik nicht im Transport-Layer; keine doppelte Spiellogik im Frontend.
- UI-Texte über i18n (Deutsch Standard, Englisch vollständig). Fokuszustände sichtbar, Tastatur vollständig bedienbar,
  `prefers-reduced-motion` respektieren, WCAG 2.2 AA.
- Schriften und Assets lokal; SVG-Logos ohne eingebettete Bitmaps.

## Arbeitsweise

- Test-Driven: erst fehlschlagender Test, dann Implementierung. Engine-Tests deterministisch (Fake-Zeit, Seeds).
- Vor jedem Commit: `pnpm typecheck && pnpm lint && pnpm test` grün. Integrationstests gegen echtes PostgreSQL
  (Testcontainers), E2E mit Playwright.
- Nur tatsächlich ausgeführte Prüfungen dokumentieren. Nichts deaktivieren, um grün zu werden.
- Keine Pushes, Veröffentlichungen oder externen Konten ohne ausdrückliche Zustimmung.
- Commits im Conventional-Commits-Stil.
