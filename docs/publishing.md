# Veröffentlichung auf GitHub

Bidrix liegt bisher nur lokal (Branches `main` und `dev`, kein Remote). Diese Anleitung beschreibt, wie der
Rechteinhaber das Repository selbst auf GitHub anlegt und hochlädt. Die Schritte führt ausschließlich der Eigentümer
aus; in der Entwicklung wurde bewusst kein Remote angelegt und nichts gepusht. `<owner>` steht im Folgenden für das
GitHub-Konto oder die Organisation, `<repo>` für den Repository-Namen (z. B. `bidrix`).

## 1. Vor der Veröffentlichung klären

Diese Punkte sind offen und müssen vom Eigentümer erledigt bzw. bestätigt werden:

- [ ] **Name „Bidrix“ prüfen.** Eine Marken- und Namensrecherche wurde **nicht** durchgeführt. Vor einer öffentlichen
      Veröffentlichung mindestens die Registerdatenbanken (z. B. DPMA, EUIPO/TMview), GitHub, npm, Docker Hub und eine
      Websuche prüfen. Bei einem Konflikt den Namen ändern, bevor Images oder Links verbreitet werden.
- [ ] **Bezug zu „Wer bietet mehr?“ und PietSmiet.** Das Format ist nur Inspiration; Bidrix ist nicht mit PietSmiet
      verbunden und verwendet keine Assets von dort (siehe [NOTICE.md](../NOTICE.md)). Wer den Formatnamen in
      Beschreibung, Topics oder Werbung verwendet, sollte diesen Hinweis beibehalten.
- [ ] **Rechteinhaber bestätigen.** `LICENSE`, `NOTICE.md` und `AUTHORS.md` nennen „Niklas Kronig“ (aus der lokalen
      Git-Konfiguration übernommen). Stimmt das, die Platzhalter-Kommentare in `NOTICE.md` und `AUTHORS.md` entfernen.
- [ ] **Git-Identität der Commits prüfen.** `git log --format='%an <%ae>' | sort -u` zeigt Namen und E-Mail-Adressen,
      die mit veröffentlicht werden. Wer eine Adresse nicht öffentlich zeigen möchte, klärt das **vor** dem ersten
      Push (eine spätere Änderung der Historie ist aufwendig).
- [ ] **Keine Geheimnisse im Repository.** `git status` muss sauber sein; `.env`, `.env.dev`, `backups/` und
      `.superpowers/` sind über `.gitignore` ausgeschlossen. Stichprobe:
      `git log --all --name-only --format= | sort -u | grep -Ei '\.env$|secret|\.dump$'` sollte nichts liefern.
- [ ] **Stand prüfen:** `pnpm typecheck && pnpm lint && pnpm test` und `pnpm format:check` grün; offene Punkte in
      [STATUS.md](STATUS.md) und [FINAL_REPORT.md](FINAL_REPORT.md) bewusst entscheiden.

## 2. Repository auf GitHub anlegen

1. Auf GitHub **New repository** wählen, Eigentümer `<owner>` und Name `<repo>` eintragen.
2. Sichtbarkeit wählen (zuerst **Private** ist möglich; die Schritte unten gelten für beide).
3. **Keine** README, `.gitignore` oder Lizenz von GitHub erzeugen lassen – das Repository muss leer sein, sonst
   kollidiert der erste Push mit der lokalen Historie.

Alternativ mit der GitHub CLI (angemeldet über `gh auth login`):

```sh
gh repo create <owner>/<repo> --private --description "Selbst gehostete Biet-Quizshow – Wer bietet mehr?"
```

## 3. Hochladen

Im lokalen Repository:

```sh
git remote add origin https://github.com/<owner>/<repo>.git   # oder git@github.com:<owner>/<repo>.git
git push -u origin main
git push origin dev
```

Danach auf GitHub unter _Settings → General → Default branch_ festlegen, welcher Branch Standard ist (die Beitragsregeln
in [CONTRIBUTING.md](../CONTRIBUTING.md) sehen Pull Requests gegen `dev` vor, `main` enthält geprüfte Stände).

## 4. Repository einrichten

- **Branch-Schutz** (_Settings → Branches_): für `main` Pull Requests und grüne Checks der CI verlangen.
- **Actions** (_Settings → Actions → General_): „Require approval for all external contributors“ aktivieren.
- **Private Sicherheitsmeldungen** (_Settings → Code security_): „Private vulnerability reporting“ einschalten.
  [SECURITY.md](../SECURITY.md) verweist darauf.
- **Dependabot** ist über `.github/dependabot.yml` konfiguriert; Alerts unter _Code security_ aktivieren. Nach
  Aktualisierungen von Laufzeitabhängigkeiten `pnpm run licenses` ausführen.
- **CodeQL** läuft über `.github/workflows/codeql.yml`.

## 5. Adressen eintragen

Die endgültige Adresse steht erst jetzt fest. Folgende Stellen nennen sie bewusst noch nicht:

| Stelle                              | Änderung                                                                                                                                                           |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `.env` der eigenen Instanz          | `REPOSITORY_URL=https://github.com/<owner>/<repo>` – erst dann zeigt „Über Bidrix“ einen Link zum Quellcode (`compose.yaml` reicht den Wert durch, Standard leer). |
| `.github/ISSUE_TEMPLATE/config.yml` | Kontakt-Links ergänzen (siehe unten).                                                                                                                              |
| `README.md`                         | Optional `git clone <repository-url>` durch die echte Adresse ersetzen.                                                                                            |
| `docs/operations.md`, `README.md`   | Optional `ghcr.io/<owner>/bidrix` durch den echten Image-Namen ersetzen, sobald ein Release existiert.                                                             |

### Issue-Vorlagen und Sicherheitsmeldungen

`.github/ISSUE_TEMPLATE/config.yml` enthält absichtlich keine Kontakt-Links. Nach der Veröffentlichung ergänzen:

```yaml
blank_issues_enabled: false
contact_links:
  - name: Sicherheitslücke melden
    url: https://github.com/<owner>/<repo>/security/advisories/new
    about: Sicherheitslücken bitte vertraulich melden, nicht als öffentliches Issue.
  - name: Dokumentation
    url: https://github.com/<owner>/<repo>#readme
    about: Installation, Konfiguration, Backup, Fehlerbehebung und Spielregeln.
```

## 6. Optional: Release und Deployment

- **Release-Image:** Ein Tag `vX.Y.Z` auf `main` (`git tag v0.1.0 && git push origin v0.1.0`) startet
  `.github/workflows/release.yml` und veröffentlicht `ghcr.io/<owner>/bidrix:<version>` mit SBOM und Provenance.
  Vorher den Abschnitt in [CHANGELOG.md](../CHANGELOG.md) mit Datum versehen. Das Paket ist in der GitHub Container
  Registry zunächst privat; die Sichtbarkeit stellt der Eigentümer unter _Packages_ ein.
- **Automatisches Deployment:** `.github/workflows/deploy.yml` läuft nur, wenn die Repository-Variable
  `BIDRIX_DEPLOY` auf `true` steht und ein selbst gehosteter Runner mit dem Label `bidrix-prod` existiert. Einrichtung:
  [operations.md → Automatisches Deployment](operations.md#automatisches-deployment).

## 7. Nach der Veröffentlichung

- Beschreibung und Topics des Repositorys setzen (z. B. `quiz`, `self-hosted`, `multiplayer`, `socket-io`).
- Prüfen, dass die CI auf `main` und `dev` grün ist.
- [STATUS.md](STATUS.md) um den Zeitpunkt der Veröffentlichung ergänzen.
