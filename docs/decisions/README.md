# Architekturentscheidungen

Entscheidungen werden in Bidrix als **Rulings** festgehalten: eine Zeile je Entscheidung im Format
„Entscheidung — Begründung — Kosten, falls falsch“. Grundlegende Entscheidungen stehen in der Design-Spezifikation,
die während der Umsetzung getroffenen in je einer Datei pro Plan.

## Quellen

| Dokument                                                                     | Inhalt                                                                                   |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| [Auftrag](../auftrag.md)                                                     | Verbindlicher Auftrag für Bidrix                                                         |
| [Design-Spezifikation](../superpowers/specs/2026-12-04-bidrix-design.md)     | Format, Regelwerk, Ansatz (Fork von Listrix), Engine, Listen, Persistenz, Sicherheit, UI |
| [Bidrix-Rulings](bidrix-rulings.md)                                          | Entscheidungen bei der Umsetzung des Plans `2026-12-04-bidrix.md`                        |
| [Plan 2 – Server und PostgreSQL](plan-2-rulings.md) (aus Listrix übernommen) | Schema, Fragensets, Räume, Echtzeit, Wiederherstellung                                   |
| [Plan 3 – Branding, Design, Web](plan-3-rulings.md) (aus Listrix übernommen) | Marke, Designwelt, Web-Oberfläche, Barrierefreiheit                                      |
| [Plan 4 – Betrieb](plan-4-rulings.md) (aus Listrix übernommen)               | Image, Compose, Datenbankrollen, Backup/Restore, CI und Release                          |

Die Plan-2- bis Plan-4-Dateien stammen aus Listrix, von dem Bidrix abgeleitet ist. Sie gelten für die gemeinsame
Infrastruktur weiter; spielbezogene Aussagen darin sind überholt. Weitere Festlegungen stehen in
[STATUS.md](../STATUS.md), [DESIGN.md](../../DESIGN.md) und [BRAND.md](../../BRAND.md).

## Wichtige Entscheidungen im Überblick

| Thema            | Entscheidung                                                                                                         | Quelle           |
| ---------------- | -------------------------------------------------------------------------------------------------------------------- | ---------------- |
| Ansatz           | Listrix kopieren und für das Bietformat umbauen (bewährte Infrastruktur, neue Engine und Oberfläche)                 | Spec §4          |
| Spiellogik       | Reine, deterministische Engine (`apply`) ohne IO; Seiten abstrahieren Teams und Einzelspieler                        | Spec §6          |
| Autorität        | Server führt jede Aktion in Transaktion mit Zeilensperre, Versions- und Idempotenzprüfung aus; Broadcast nach COMMIT | Spec §6, §8      |
| Geheimhaltung    | Rollenprojektionen, Lösungen nur in `projectHost`; Ansicht je Seite; Teamlisten nur im Team-Raum                     | Spec §6, §7, §11 |
| Persistenz       | PostgreSQL als einzige Datenbank, auch in Tests; eine Drizzle-Migration; Punkte als Buchungen je Seite               | Spec §8, Rulings |
| Rollenmodell     | `users.role` mit CHECK statt Rollentabelle (zwei feste Rollen)                                                       | Listrix Plan 2   |
| Datenbankrechte  | Owner für Migrationen im eigenen Dienst `bidrix-migrate`, Runtime-Rolle nur DML                                      | Listrix Plan 4   |
| Passwort-Hashing | Argon2id über `node:crypto` statt nativem npm-Modul                                                                  | Listrix Plan 2   |
| Neustart         | Heartbeat und automatisches Pausieren laufender Spiele mit berechneter Restzeit                                      | Spec §8          |
| KI-Unterstützung | Kein KI-Aufruf durch Bidrix; Prompt zum Kopieren und Bearer-API `/api/v1` mit Scopes                                 | Spec §10         |
| Medien           | Nur Text-Referenzen, kein Upload und kein serverseitiger Abruf (kein SSRF)                                           | Spec §10         |
| Repository-Link  | Kein erfundener Repository-Link; Anzeige nur mit `REPOSITORY_URL`                                                    | Rulings          |
| Restore          | Datenbank wird ersetzt (DROP/CREATE + `pg_restore --single-transaction`), automatisches Sicherheitsbackup            | Listrix Plan 4   |
| Images           | Node und PostgreSQL per Tag und Digest gepinnt; Actions per Commit-SHA                                               | Listrix Plan 4   |

## Neue Entscheidungen festhalten

Neue Entscheidungen als Ruling in [bidrix-rulings.md](bidrix-rulings.md) oder einer thematischen Datei dieses
Verzeichnisses ergänzen und hier verlinken. Weicht eine Entscheidung vom Auftrag (`docs/auftrag.md`) ab, muss die
Begründung ausdrücklich sein.
