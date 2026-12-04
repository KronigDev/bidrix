# Architekturentscheidungen

Entscheidungen werden in Bidrix als **Rulings** festgehalten: eine Zeile je Entscheidung im Format
„Entscheidung — Begründung — Kosten, falls falsch“. Grundlegende Entscheidungen stehen in der Design-Spezifikation,
die während der Umsetzung getroffenen in je einer Datei pro Plan.

## Quellen

| Dokument                                                                                                                                     | Inhalt                                                                                                                                                 |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [Design-Spezifikation §2–§9](../superpowers/specs/2026-12-03-bidrix-design.md)                                                               | Versionen, Struktur, Engine, Persistenz, Sicherheit, Oberfläche, Tests                                                                                 |
| [Design-Spezifikation §10](../superpowers/specs/2026-12-03-bidrix-design.md#10-calls-die-ich-ohne-rückfrage-getroffen-habe)                  | Ohne Rückfrage getroffene Entscheidungen (Rechteinhaber-Vorschlag, Repository-Platzhalter, TypeScript 6, keine Rollentabelle, Medien nur als Referenz) |
| [Design-Spezifikation §11](../superpowers/specs/2026-12-03-bidrix-design.md#11-nachtrag-2026-12-03-eigene-listen-und-api-für-ki-assistenten) | Eigene Listen, persönliche API-Tokens und Fragenset-API für KI-Assistenten                                                                             |
| [Plan 2 – Server und PostgreSQL](plan-2-rulings.md)                                                                                          | Rulings zu Schema, Fragensets, Räumen, Echtzeit, Wiederherstellung; zurückgestellte Kleinigkeiten                                                      |
| [Plan 3 – Branding, Design, Web](plan-3-rulings.md)                                                                                          | Rulings zu Marke, Designwelt, Web-Oberfläche, Echtzeit-Client, Barrierefreiheit; Abschlussprüfung und zurückgestellte Kleinigkeiten                    |
| [Plan 4 – Betrieb](plan-4-rulings.md)                                                                                                        | Rulings zu Image, Compose, Datenbankrollen, Backup/Restore, CI und Release                                                                             |

Pläne 1 (Fundament und Engine) und 5 (QA, Dokumentation) haben keine eigene Ruling-Datei; ihre Entscheidungen stehen in den Plänen unter `docs/superpowers/plans/`, in
[STATUS.md](../STATUS.md), [DESIGN.md](../../DESIGN.md) und [BRAND.md](../../BRAND.md).

## Wichtige Entscheidungen im Überblick

| Thema            | Entscheidung                                                                                                         | Quelle           |
| ---------------- | -------------------------------------------------------------------------------------------------------------------- | ---------------- |
| Spiellogik       | Reine, deterministische Engine (`apply`) ohne IO; Modi als Strategien in einer Engine                                | Spec §4          |
| Autorität        | Server führt jede Aktion in Transaktion mit Zeilensperre, Versions- und Idempotenzprüfung aus; Broadcast nach COMMIT | Spec §5          |
| Geheimhaltung    | Rollenprojektionen, Lösungen nur in `projectHost`; Antwort-IDs serverseitig vergeben                                 | Spec §4, Plan 2  |
| Persistenz       | PostgreSQL als einzige Datenbank, auch in Tests; Drizzle-Migrationen; Punkte als Buchungen                           | Spec §5          |
| Rollenmodell     | `users.role` mit CHECK statt Rollentabelle (zwei feste Rollen)                                                       | Spec §5, §10     |
| Datenbankrechte  | Owner für Migrationen im eigenen Dienst `bidrix-migrate`, Runtime-Rolle nur DML                                      | Spec §5, Plan 4  |
| Passwort-Hashing | Argon2id über `node:crypto` statt nativem npm-Modul                                                                  | Plan 2           |
| Neustart         | Heartbeat und automatisches Pausieren laufender Spiele mit berechneter Restzeit                                      | Spec §5, Plan 2  |
| Paketstruktur    | Kein `packages/ui` und `packages/config` (je ein Verbraucher)                                                        | Spec §3          |
| KI-Unterstützung | Kein KI-Aufruf durch Bidrix; Prompt zum Kopieren und Bearer-API `/api/v1` mit Scopes                                 | Spec §11, Plan 2 |
| Medien           | Nur Text-Referenzen, kein Upload und kein serverseitiger Abruf (kein SSRF)                                           | Spec §1, §10     |
| Restore          | Datenbank wird ersetzt (DROP/CREATE + `pg_restore --single-transaction`), automatisches Sicherheitsbackup            | Plan 4           |
| Images           | Node und PostgreSQL per Tag und Digest gepinnt; Actions per Commit-SHA                                               | Plan 4           |

## Neue Entscheidungen festhalten

Neue Entscheidungen als Ruling in einer Datei dieses Verzeichnisses ergänzen (z. B. `plan-6-rulings.md` oder eine
thematische Datei) und hier verlinken. Weicht eine Entscheidung vom Auftrag (`docs/auftrag.md`) ab, muss die
Begründung ausdrücklich sein.
