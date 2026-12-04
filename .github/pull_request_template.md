## Was ändert sich und warum?

<!-- Kurz beschreiben. Zugehöriges Issue verlinken, z. B. „Closes #123“. -->

## Wie wurde es geprüft?

<!-- Nur tatsächlich ausgeführte Prüfungen angeben, mit Ergebnis. -->

- [ ] `pnpm typecheck`
- [ ] `pnpm lint`
- [ ] `pnpm format:check`
- [ ] `pnpm test`
- [ ] Manuell im Browser geprüft (Ansichten, Themes, Viewports):

## Checkliste

- [ ] Commits im Stil Conventional Commits
- [ ] Tests für neues Verhalten (Engine deterministisch, Server gegen echtes PostgreSQL)
- [ ] Keine Lösungen, Aliasse, fremden privaten Listen oder fremden Teamlisten in Spieler-, Zuschauer- oder
      Präsentations-Payloads
- [ ] Neue UI-Texte in Deutsch und Englisch, per Tastatur bedienbar, `prefers-reduced-motion` beachtet
- [ ] Schemaänderung mit neuer Migration (bestehende Migrationen unverändert)
- [ ] Neue oder aktualisierte Laufzeitabhängigkeit: `pnpm run licenses` ausgeführt
- [ ] Dokumentation und `CHANGELOG.md` (`[Unreleased]`) aktualisiert
- [ ] Keine Geheimnisse, Zugangsdaten oder persönlichen Daten im Diff
