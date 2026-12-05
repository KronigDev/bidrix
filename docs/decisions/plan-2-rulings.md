# Plan 2 – Entscheidungen (Rulings) und offene Kleinigkeiten

> **Herkunft:** Diese Datei stammt aus Listrix und wurde beim Fork übernommen; dabei wurden nur Namen ersetzt
> (Listrix → Bidrix, `@listrix/…` → `@bidrix/…`), der Inhalt ist der von Listrix. Die Rulings gelten für die
> gemeinsame Infrastruktur (Konten, Sitzungen, Fragensets, Datenbankrollen, Betrieb) weiter. Überholt sind Aussagen zu
> Spielmodi, Antwortzeiten, Antwortpunkten und der Antwortphase sowie zu Marke und Design (z. B. die Schrift
> Unbounded, Farben und Wortmarke von Listrix; Bidrix: [BRAND.md](../../BRAND.md), [DESIGN.md](../../DESIGN.md)) – maßgeblich sind
> [bidrix-rulings.md](bidrix-rulings.md) und die Spezifikation vom 2026-12-04.

Übernommen aus dem Ausführungs-Ledger von Plan 2 (Server + PostgreSQL + Echtzeit). Format: Entscheidung — Begründung — Kosten, falls falsch.

## Rulings

- Ruling: content/question-sets authored by a research subagent in parallel; T5 integrates and validates them — cost if wrong: T5 waits.
- Task 1: Ruling: user request mid-plan — personal API tokens + /api/v1 question-set API for AI assistants added as Task 5b and Spec §11; Task 1 CSRF guard exempts Bearer-only requests (no cookies sent) — cost if wrong: low.
- Task 2: Ruling: no deferrable unique on positions (drizzle can't express it) — replaceQuestions rewrites positions inside one transaction (delete+insert) — cost if wrong: low.
- Task 2: Ruling: questions.inherit_thinking/inherit_answer flags distinguish 'room default' (undefined) from 'unlimited' (null) — needed to round-trip the Question schema — cost if wrong: none.
- Task 2: Ruling: drizzle migration journal lives in schema 'drizzle' (owner only), app tables in 'bidrix'; migrate also seeds the instance_settings singleton and REVOKEs CREATE from the runtime role — cost if wrong: none.
- Task 2: Ruling: api_tokens table (Task 5b) created in the initial migration to avoid a second migration within this plan — cost if wrong: none.
- Task 3: Ruling: argon2id via node:crypto.argon2 (Node ≥24.7, present in 24.11 and 26.14) instead of a native npm module — no build toolchain in the alpine image; PHC string encoded ourselves — cost if wrong: low (swap module, same PHC format).
- Task 4: Ruling: rooms close via injectable onRoomClosed(roomId) hook (default: status update only); T7/T8 wire game abort + socket disconnect into it — rooms service does not exist yet — cost if wrong: none.
- Task 4: Ruling: POST /api/admin/users accepts an optional password; when omitted a 16-char one-time password is returned and must_change_password is set (same as reset) — cost if wrong: none.
- Task 5: Ruling: seed idempotency keyed on question_sets.seed_key (file stem) instead of title — titles are editable by admins, a renamed seed set must not be re-imported — cost if wrong: none.
- Task 5: Ruling: rooms/games always play the latest published version; editing a published set keeps status published and exposes hasUnpublishedChanges — cost if wrong: low.
- Task 5: Ruling: any readable set may be duplicated into a private draft (how moderators customise shipped sets) — cost if wrong: none.
- Task 5b: Ruling: GET /api/v1/question-sets/:id returns { id, status, visibility, latestVersion, set: QuestionSetFile }; publish accepts optional { visibility } so an assistant can share in one call — cost if wrong: none.
- Task 5b: Ruling: append rewrites all question rows (new UUIDs) — published versions keep their own snapshot ids, drafts have no external id references — cost if wrong: low.
- Task 6: Ruling: room_invitations table dropped (initial migration regenerated, nothing deployed yet) — rooms.code is the single invite code, rotate replaces it — cost if wrong: none.
- Task 6: Ruling: GameService core (RoomQueue + execute with FOR UPDATE, idempotency, persistence of state/events/score/attempts) lands in Task 6 because join needs player.add; Task 7 adds timers, notes, history, startGame and its failure tests — cost if wrong: none.
- Task 6: Ruling: lobby edits (config/question set) rebuild the lobby state server-side (createGame with new snapshot + existing players, version+1) — the engine has no config command — cost if wrong: low.
- Task 6: Ruling: wrong-PIN limit counts only failed PIN attempts (in-memory per IP+room, 10/15 min) rather than all join requests — cost if wrong: low (single instance).
- Task 6: Ruling: engine player.remove now also allows role system (participant leaves voluntarily via /api/play/:roomId/leave) — test 'the server (system) may remove a player who leaves on their own' RED→GREEN; docs transition table updated — cost if wrong: none.
- Task 7: Ruling: host commands without expectedVersion are rejected in GameService.execute (INVALID_PAYLOAD) — Plan-1 final review recommendation against double-booked score.adjust — cost if wrong: low.
- Task 7: Ruling: startGame refreshes the lobby snapshot if a newer published version exists, then runs game.start with expectedVersion — snapshot is otherwise taken at room creation — cost if wrong: none.
- Task 7: Ruling: NotesService API keyed by (roomId, participantId) — active game resolved server-side; a locked list accepts only changes to 'used' with identical ids/texts/order — cost if wrong: none.
- Task 7: Ruling: game_events.result stores domain events for audit; idempotent replays return only {ok,version}/{ok:false,error,message} — cost if wrong: none.
- Task 8: Ruling: protocol.ts keeps 'command' as a loose object (shared cannot import the engine); the hub validates it with the engine CommandSchema — cost if wrong: none.
- Task 8: Ruling: a foreign playerId in a player payload is rejected (strict schema → INVALID_PAYLOAD) instead of silently stripped — nothing is executed for another player either way — cost if wrong: none.
- Task 8: Ruling: host presence is part of room:presence (hostConnected) instead of a separate host:presence client event — cost if wrong: low.
- Task 8: Ruling: additional server event game:events (public-audience domain events to players/public, all to host) for UI animations — cost if wrong: none.
- Task 9: Ruling: recovery marks its pause with actor_id 'recovery' (game_events) instead of a separate game.recovered engine event — the engine has no such command — cost if wrong: low.
- Task 9: Ruling: recovery pause time = clamp(heartbeat, timer start, now) so remaining time never exceeds the duration — cost if wrong: none.
- Task 9: Ruling: SIGTERM path not covered by an automated test on Windows (signals kill child processes there); main.ts boot is covered by test/main.test.ts; shutdown is verified in the Docker smoke test of Plan 4 — cost if wrong: low.
- Task 9: Ruling: retention also removes revoked/expired API tokens after 30 days and idle sessions — cost if wrong: none.
- Task 10: Ruling: security test found that **proto**/constructor/prototype keys in socket payloads were silently stripped by zod instead of rejected — added hasPollutionKeys guard (INVALID_PAYLOAD) for game:command and notes:update; HTTP already rejects via Fastify protoAction — cost if wrong: none.
- Task 10: Ruling: leak scan uses Anna's own wrong answer (classic mode keeps the turn after a correct answer) — test fix, not product change — cost if wrong: none.
- Final: Ruling: reviewer minor 1 (action.undone leaks host-only command details) re-graded for effect and checked — false positive: the undo stack stores only the command type; pinned by engine test 'the public undo event names only the command type…' — cost if wrong: none.
- Final: Ruling: reviewer 'declined to judge' items (no inactivity auto-close, /api/v1 latest content, DB error params in admin logs, shutdown not awaiting in-flight socket commands, io.close vs Fastify close, Plan 1 engine, seed accuracy) — stand as is; none changes what a user gets beyond documented limits; seed accuracy is already on the human spot-check list — cost if wrong: low.

## Abschlussreview

- Final review: opus subagent, 0 critical, 6 important, 9 minor.
- Final: fixed I1 DB errors outside execute crash the process — 'a failing notes save is acknowledged as UNAVAILABLE…', 'a failing state lookup during connect or disconnect does not crash', 'a failing command lookup is acknowledged as UNAVAILABLE' RED→GREEN (plus unhandledRejection logger in main.ts), suite 313/313
- Final: fixed I2 host sockets survive session revocation — 'logging out disconnects the host socket', 'disabling a moderator disconnects their control sockets' RED→GREEN (per-command check, revalidation after auth/admin mutations and every 30 s), suite 313/313
- Final: fixed I3 kick not durable — 'a kicked player is disconnected, cannot reconnect and stays out after a restart' RED→GREEN (post-commit kicked_at + room:kicked event), suite 313/313
- Final: fixed I4 restart not broadcast — 'restarting the game broadcasts the new lobby to every client' RED→GREEN (GameService.publishCurrent, clears timers), suite 313/313
- Final: fixed I5 socket game.start skipped snapshot refresh — 'starting from the control socket plays the newest published version' RED→GREEN, suite 313/313
- Final: fixed I6 spectator/display links not revocable — 'rotating a link invalidates it and disconnects its sockets', 'disabling spectators disconnects spectators but keeps the display' RED→GREEN (POST /api/rooms/:id/links/rotate), suite 313/313

## Zurückgestellte Kleinigkeiten

- ~~closed rooms' game data is pruned after 7 days regardless of eventsRetentionDays.~~ Erledigt in `e7dc2f3`:
  geschlossene Räume samt Spieldaten werden nach `eventsRetentionDays` ab dem Schließen gelöscht (`docs/database.md`).
- ~~must_change_password is not enforced server-side (incl. API tokens).~~ Erledigt in `506a4fc`: bis zum Wechsel nur
  `/api/auth/me`, `/api/auth/password`, `/api/auth/logout`; sonst `403 PASSWORD_CHANGE_REQUIRED`, auch für API-Tokens
  und Regie-Sockets.
- ~~ambiguous COMMIT + idempotent retry does not re-broadcast or re-arm the timer.~~ Erledigt in `657fad1`.
- ~~leave() sets kicked_at even if player.remove failed.~~ Erledigt in `cf0229d`.
- ~~getSet shows another owner's unpublished working copy of an instance-published set.~~ Erledigt in `67b2360` (auch
  Export, Duplikat, `/api/v1`, Liste); dabei gefunden und behoben: `a866721` (PATCH setzte Metadaten zurück).
- ~~two tabs connecting at the same instant can both survive.~~ Erledigt in `a340a43`.
- ~~initial game:state may arrive after a newer broadcast — clients must order by version (Plan 3).~~ Erledigt in
  `5f40cdb` (serverseitig geordnet; Clients ordnen weiterhin nach Version).
- ~~failed commands are stored as game_events rows (load-test note).~~ Erledigt in der Performance-Arbeit:
  abgelehnte Kommandos werden nicht mehr gespeichert, ihre Antwort hält ein begrenzter Speicher für Wiederholungen
  (`docs/performance.md`, „Abgelehnte Kommandos“).

### Rulings zur Nacharbeit (Dezember 2026)

- Ruling: geschlossene Räume folgen `eventsRetentionDays` (nicht `historyRetentionDays`, keine eigene Frist) — der
  Raum trägt genau die Ereignisprotokolle, die diese Frist schützen soll; `game_history` hat keinen FK auf den Raum —
  Kosten, falls falsch: Teilnehmernamen geschlossener Räume bleiben bis zu 30 Tage statt 7 (Datensparsamkeit).
- Ruling: `must_change_password` sperrt alles außer `me`/`password`/`logout` (auch Sitzungsliste und Token-Verwaltung);
  bestehende API-Tokens werden mit 403 (nicht 401) abgewiesen, damit Skripte den Grund erkennen — Kosten, falls falsch:
  keine.
- Ruling: idempotente Wiederholung einer erfolgreichen Aktion veröffentlicht den aktuellen Stand an den ganzen Raum
  (nicht nur an den Absender) ohne `game:events` und plant den Timer aus `state.timer` neu — beim mehrdeutigen COMMIT
  fehlte der Broadcast allen Clients; doppelte Animationen sind ausgeschlossen — Kosten, falls falsch: ein
  zusätzlicher `game:state` pro Wiederholung (pro Socket rate-limitiert).
- Ruling: `leave()` schreibt `kicked_at` bei Erfolg oder `NOT_FOUND` (kein aktives Spiel/Spieler); sonst `503` und
  der Teilnehmer bleibt unverändert — Kosten, falls falsch: keine.
- Ruling: Leser ohne Bearbeitungsrecht sehen Metadaten und Fragen der neuesten veröffentlichten Version; Listenfilter
  (`q`, `category`, `tag`) wirken weiterhin auf die Arbeitskopie — Kosten, falls falsch: ein Suchtreffer kann auf einen
  unveröffentlichten Titel ansprechen (angezeigt wird der veröffentlichte).
- Ruling: Tab-Übernahme gilt weiter nur für Spieler (Spec §6); mehrere Regie-Tabs bleiben erlaubt, `expectedVersion`
  schützt gleichzeitige Regie-Aktionen — Kosten, falls falsch: keine.
- Ruling: Erstzustand, Kommando-Broadcasts sowie `replaceLobby`/`publishCurrent` benachrichtigen innerhalb der
  Raum-Warteschlange — eine Reihenfolge-Garantie ohne Versionsvergleich pro Socket — Kosten, falls falsch: ein
  Verbindungsaufbau wartet hinter laufenden Kommandos desselben Raums.
- Ruling: `#hostStillValid` wertet nur belastbare Antworten (Sitzung weg/fremd, Passwortwechsel offen, Raum `404`) als
  ungültig; DB-Fehler: Kommando `UNAVAILABLE`, periodische Prüfung protokolliert und prüft die übrigen Sockets weiter
  (`c81a9f1`) — Kosten, falls falsch: eine widerrufene Sitzung bleibt während eines DB-Ausfalls verbunden, kann aber
  ohne DB auch nichts ausführen.
- Ruling: gelöschte mitgelieferte Sets über eigene Tabelle `seed_tombstones` (Migration `0001_seed_tombstones`,
  `b372d0e`) statt Soft-Delete — keine Sonderfälle in allen Set-Abfragen — Kosten, falls falsch: eine Tabelle mehr;
  Zurückholen per `DELETE` und Neustart (dokumentiert).
- Ruling: Testflakes unter Last durch weitere Fristen statt weniger Parallelität behoben (`19cd0ee`) — Ursache
  reproduziert (8 parallele Suites: 5/8 rot, danach 8/8 grün); Produktionswert `connectionTimeoutMillis` bleibt 5 s —
  Kosten, falls falsch: ein echter Hänger fällt erst nach 15–60 s statt 3–30 s auf.
