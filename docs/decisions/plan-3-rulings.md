# Plan 3 – Entscheidungen (Rulings) und offene Kleinigkeiten

> **Herkunft:** Diese Datei stammt aus Listrix und wurde beim Fork übernommen; dabei wurden nur Namen ersetzt
> (Listrix → Bidrix, `@listrix/…` → `@bidrix/…`), der Inhalt ist der von Listrix. Die Rulings gelten für die
> gemeinsame Infrastruktur (Konten, Sitzungen, Fragensets, Datenbankrollen, Betrieb) weiter. Überholt sind Aussagen zu
> Spielmodi, Antwortzeiten, Antwortpunkten und der Antwortphase sowie zu Marke und Design (z. B. die Schrift
> Unbounded, Farben und Wortmarke von Listrix; Bidrix: [BRAND.md](../../BRAND.md), [DESIGN.md](../../DESIGN.md)) – maßgeblich sind
> [bidrix-rulings.md](bidrix-rulings.md) und die Spezifikation vom 2026-12-04.

Übernommen aus dem Ausführungs-Ledger von Plan 3 (Branding, Design-System, Web-Oberfläche). Format: Entscheidung — Begründung — Kosten, falls falsch. Die Richtung des Designs wurde ohne Rückfrage gewählt (Vorgabe „alles bis zum Ende durch“).

## Rulings

- Task 1: Ruling: SPA serving was already covered by Plan 2's app.test; added the CSP assertion there plus a test that WEB_DIST_DIR/CONTENT_DIR default to this checkout (module-relative instead of cwd-relative) — cost if wrong: none.
- Task 1: Ruling: pnpm added lucide-react@1.87.0 to minimumReleaseAgeExclude (published < release-age window); kept because the brief demands newest stable — cost if wrong: low.
- Task 2: Ruling: wordmark face is Unbounded Bold (OFL) instead of the plan's Space Grotesk — impeccable lists Space Grotesk as a stopped-looking default; Unbounded is extended-geometric, fits the brief ("kräftig, geometrisch") and the chosen scoreboard world — cost if wrong: low (regenerate).
- Task 2: Ruling: favicon.svg uses the blue tile (works on light and dark tabs) instead of an in-SVG prefers-color-scheme switch; the 16-px ICO frame uses a documented small variant without rays — cost if wrong: none.
- Task 2: Ruling: impeccable direction chosen unattended (user: "alles bis zum ende durch"): assigned candidate 6 "stadium scoreboard with name plates", seed:d846e20e7f602ef9; PRODUCT.md inferred from the brief with assumptions marked — cost if wrong: medium (visual world), revisitable via impeccable re-roll.
- Task 3: Ruling: display face Unbounded Variable (not Space Grotesk), consistent with Task 2 ruling — cost if wrong: low.
- Task 3: Ruling: theme test file is theme.test.tsx (needs JSX probe) not theme.test.ts; theme module is theme.tsx — cost: none.
- Task 3: Ruling: tokens adjusted for AA: faint light #5F6673 (4.9:1 on surface-2), board-muted light #E1EAFF (4.65:1 on #0055FF); DESIGN.md written now, refined by impeccable documenter in Task 13 — cost: none.
- Task 4: Ruling: added lib/queries.ts (useMe/useInstance), app/Preferences.tsx and features/system/Pending.tsx (placeholder routes replaced by Tasks 5–12); extra tests: csrf fetch when cookie missing, GET sends no csrf, network error → NETWORK, language switch persists, locale placeholder parity — cost: none.
- Task 4: Ruling: ApiError code NETWORK (status 0) for fetch failures; one transparent retry on CSRF error after a fetched token — cost: low.
- Task 5: Ruling: landing shows a static example board ("five largest cities in Germany", 3 of 5 revealed) to show the game instead of marketing claims; login guards open redirects via safeNext(); player name+seed remembered in localStorage 'bidrix.player'; Button gained iconEnd — cost: low.
- Task 5 (follow-up): Ruling: per user — landing example board shows no answer texts (neutral bars), 'selbst gehostet' removed from all views (landing footer, about, meta) — cost: none.
- Task 6: Ruling: server now clears a game's private notes when a new round enters round_intro (resetNotesOnNewRound, same tx) — new question = new list; test 'a new round starts with an empty list' — cost: low.
- Task 6: Ruling: locales split into locales/<lang>/<area>.json merged by lib/locales.ts (duplicate top-level keys throw) so parallel agents don't conflict — cost: none.
- Task 6: Ruling: GameClient class (testable, lazy start/restart for StrictMode) + useGameSocket hook; new gameId resets version ordering; status 'denied' on server-initiated disconnect without kick/replace and on middleware connect_error; useNotes takes { notesIn, saveNotes, editable, scope } with scope = gameId:round, server merges only 'used' flags into non-empty local lists; agent worktrees (.claude/) excluded from git/eslint/prettier — cost: low.
- Task 7: Ruling: GameClient accepts views keyed by `id` (HostView = engine state) as well as `gameId` — host view has no gameId field — cost if wrong: none, ordering logic unchanged.
- Task 7: Ruling: HostLive.tsx placeholder rendered for non-lobby phases until Task 8 — keeps RoomPage stable — cost if wrong: none.
- Task 7: Ruling: socket-context.tsx created here (also requested from Task 9/10 agents with same API) — test seam for injecting FakeSocket — cost if wrong: merge conflict resolved by keeping one copy.
- Task 7: Ruling: per-question selection/shuffle in room creation deferred (server CreateRoomSchema has no field for it) — engine picks questions — cost if wrong: brief item "Fragen auswählen/mischen" missing; noted for final report. **Später umgesetzt:** `GameConfig.questionIds`/`shuffleQuestions` und Fragenauswahl im Dialog (siehe `docs/rules.md`).
- Task 11: Ruling: library filters client-side (server max 500) — instant filtering — cost: sets beyond 500 invisible.
- Task 11: Ruling: default status filter hides archived sets — cost: user must choose "Alle Status".
- Task 11: Ruling: AI prompt templates live in aiPrompt.ts (de/en by set language), embed z.toJSONSchema of QuestionSetFileSchema — never drifts — cost: longer prompt.
- Task 11: Ruling: server CSV/validation detail messages shown verbatim (German only) — cost: English users see German there.
- Task 11: Ruling: editor warns on unsaved leave and Ctrl/Cmd+S saves (not in plan) — cost: small.
- Task 12: Ruling: /api/history returns only own games (admins too); admins see all via "Alle Spiele" → /api/admin/history — cost: one condition.
- Task 12: Ruling: admin history query validated (400 instead of 500), shared schema — bug fix.
- Task 12: Ruling: LAST_ADMIN/CONFLICT/TOKEN_LIMIT messages in admin._/settings.tokens._ not core errors — cost: small duplication.
- Task 12: Ruling: ending another own session needs no confirmation — cannot lock you out.
- Task 12: Ruling: phase/mode labels in admin.rooms.phase.* and history.mode.* — merge with control phases later.
- Task 9: Ruling: Board.tsx added (not in plan) — small page file.
- Task 9: Ruling: active player sees "Du bist dran – wird geprüft" during review, no answer bar (server-enforced canAnswer).
- Task 9: Ruling: note id stays attached when answer text is edited; dropped only when cleared — cost: note marked used for heavily edited answer.
- Task 9: Ruling: Pass sends without confirmation — speed — cost: accidental tap ends turn.
- Task 9: Ruling: 404 from /me redirects to /join — cost: less specific error.
- Task 9: Ruling: ConnectionEnd unchanged for kicked/closed (no direct rejoin link).
- Task 8: Ruling: accepting an alternative sends a single `answer.judge correct` with that answerId (engine accepts it directly) instead of assign+judge — atomic, no intermediate state — cost if wrong: none; answer.assign remains available server-side.
- Task 8: Ruling: shortcuts ignore buttons only for Enter/Space (native activation); letter keys work after a mouse click — otherwise F/D/N stop working once a button has focus — cost if wrong: brief literally lists `button`.
- Task 8: Ruling: answering phase primary (N) is "Passen für <aktiver Spieler>" — exactly one primary per phase required — cost if wrong: accidental N passes the turn (undo available).
- Task 8: Ruling: double-judge guard keyed on the pending attempt id (plus busy lock) — ACK-only lock let a second Enter through before the new state arrived.
- Task 8: Ruling: undo button shows plain "Rückgängig" (no command name) — raw command types aren't user-facing.
- Task 8: Ruling: tests written before the implementation but first executed once modules existed (imports would fail trivially) — cost: none to behaviour.
- Task 10: Ruling: GET /api/display/:token returns code+joinUrl and new GET /api/display/:token/qr.svg; spectator links don't — cost: streamed display reveals join code (mitigated by hide=join, lock, PIN).
- Task 10: Ruling: 'join' added to hideable stage elements.
- Task 10: Ruling: no CSP change — runtime style attributes set via CSSOM are allowed — cost: if blocked, stage won't scale/animate; fix style-src-attr.
- Task 10: Ruling: ?scale= is extra zoom 0.5–1.5 on top of fit.
- Task 10: Ruling: ?sound=1 shows a sound button; WebAudio cues (reveal, wrong, turn, winner) only after click.
- Task 10: Ruling: stage always renders light board on dark surround (ignores user dark mode) — contrast guaranteed.
- Task 10: Ruling: flip/reduced-motion tests assert data-reveal attribute (motion finishes instantly in jsdom).
- Task 13: Ruling: added tailwind-merge 3.7.3 in `cx` (theme colors registered) — screenshots showed caller classes losing to base classes (Input w-full beat w-20 in set editor rows, text-danger lost to text-ink) — cost if wrong: one small dependency (~7 kB gz).
- Task 13: Ruling: Landing-Demo behält Schwärzungsbalken statt Beispielantworten (Reviewer-Befund 10) — Vorgabe des Auftraggebers: Startseite verrät keine Listenantworten — Kosten: Signatur „Schild klappt um“ dort nur angedeutet.
- Task 13: Ruling: Kopfleiste auf Tafelblau via `.lx-on-board` (lokal umdefinierte Rollen) und neues Asset `logo-on-blue.svg` — Surface-Brief OWN-WORLD verlangt Blau als Shell-Fläche — Kosten: weitere Komponenten in der Leiste müssen die umdefinierten Rollen vertragen.
- Task 13: Ruling: Kein einheitlicher Seitencontainer (Reviewer-Befund 11b) — unterschiedliche Breiten für Lesen/Bearbeiten/Steuern gewollt — Kosten: leicht abweichende Kanten zwischen Bereichen.
- Task 13: Ruling: Screenshot-Harness `apps/web/scripts/{stack,screens}.ts` statt Impeccable-`shot` — braucht echten Spielverlauf mit DB — Kosten: keiner, wird in Plan 5 für E2E wiederverwendet.
- Final: Ruling: Verhalten nach round.repeat für Notizen (Reviewer nicht beurteilt) — Wiederholung behält roundNumber nicht bei? ungeprüft; Server leert Notizen in round_intro, Client folgt dem Scope — Kosten: alte Liste bleibt bei Wiederholung lokal sichtbar

## Abschlussprüfung

- Final review: opus code-reviewer, range 7f48b81..010590b — With fixes (3 Critical, 2 Important).
- Final: fixed C1 crypto.randomUUID fehlt bei http-LAN — uuid.test "works without crypto.randomUUID" RED→GREEN, suite 130/130
- Final: fixed C2 Notizen der Vorrunde kehren zurück — notes.test "a new round does not adopt..." RED→GREEN, suite 130/130
- Final: fixed C3 nach Undo kein erneutes Werten — control.test "after undo the same attempt can be judged again" RED→GREEN, suite 130/130
- Final: fixed I1 kein Resync nach Reconnect / Offline-Puffer ins Ratenlimit — notes.test "after reconnect local notes ... saved again" RED→GREEN, suite 130/130
- Final: fixed I2 geleerte Liste wird vom Server wieder befüllt — notes.test "a list emptied by the player..." RED→GREEN, suite 130/130
- Final: fixed (E2E) Notizen gehen verloren, wenn Überlegen direkt nach Fertig endet — notes.test "flush saves pending edits immediately" RED→GREEN, suite 131/131

## Zurückgestellte Kleinigkeiten

Alle erledigt, siehe „Nacharbeit“ unten.

- Engine-Code (TRANSITIONS) im Browser-Bundle, kein Route-Splitting (1,2 MB), 5,4 MB Sourcemaps ausgeliefert
- errors.TIMEOUT fehlt in de/en (zeigt generischen Fehlertext)
- Reconnect-Text weicht vom Plan-Wortlaut ab
- Leertaste scrollt das Steuerpult nie (preventDefault immer)
- Ereignislog eines vorherigen Spiels bleibt nach gameId-Wechsel stehen
- sessionStorage-Notizen bleiben nach „Verlassen“ liegen

## Nacharbeit (zurückgestellte Punkte aus Plan 3 und Plan 5)

Alle oben und im Abschlussbericht („Abschlussprüfung Plan 5“; Listrix-Abschlussbericht, nicht übernommen)
zurückgestellten Punkte sind erledigt, jeweils mit
Test, der vorher fehlschlug (Ausnahme: Grids in Flex-Zeilen – Layout, in jsdom nicht messbar).

- Ruling: Übergangstabelle und Phasen liegen in `@bidrix/shared` (reine Daten), die Engine re-exportiert sie mit
  typseitiger Schlüsselprüfung; das Web importiert aus der Engine nur Typen (ESLint-Regel) — kein Engine-Laufzeitcode im
  Bundle, keine doppelte Spiellogik — Kosten, falls falsch: eine Datei zurückverschieben.
- Ruling: Routen je Bereich per `React.lazy` (öffentlich, Moderation, Spieler, Bühne, Admin) plus stabile Vendor-Chunks;
  `apps/web/test/bundle.test.ts` baut und prüft Engine-Freiheit, Chunk-Budgets (≤ 500 kB, Einstieg ≤ 450 kB) und
  fehlende Maps — Kosten: ein Ladezustand beim ersten Aufruf eines Bereichs.
- Ruling: Produktions-Build ohne Sourcemaps (`sourcemap: false`) statt `hidden` — der Server liefert `dist/` vollständig
  aus, versteckte Maps wären trotzdem abrufbar; Debuggen über `pnpm dev` oder `vite build --sourcemap` — Kosten:
  Stacktraces aus Produktion sind minifiziert.
- Ruling: Leertaste wird nur abgefangen, wenn sie den Timer schaltet; Kürzel melden, ob sie etwas ausgelöst haben —
  Kosten: keine.
- Ruling: doppeltes Werten — Sperre je Versuch, solange das Urteil unterwegs ist und bis zur bestätigten Version; erst
  ein neuerer Stand (Rückgängig) gibt den Versuch frei — Kosten: keine.
- Ruling: Notizen nach `round.repeat` — Ansichten tragen `roundRepeat`, der Notiz-Scope enthält es; eine wiederholte
  Runde beginnt mit leerer Liste wie auf dem Server — Kosten: ein Feld mehr in der Projektion.
- Ruling: Verlassen, Entfernen und geschlossener Raum löschen die lokal gespeicherte Liste — Kosten: keine.
- Ruling: Auswahlrahmen auf aufgedeckten (blauen) Zeilen in Textfarbe (hell 3,16:1 gegen Tafelblau, 16:1 gegen die
  Seite), Fokusring darin in `board-ink` (5,6:1); `outline-focus` erzeugte vorher gar keine Regel (`--color-focus`
  fehlte) — Kosten: keine.
- Ruling: globale Grid-Regel nimmt nur unpräfixierte `grid-cols-*` aus — Kosten: braucht ein Grid unterhalb seines
  Breakpoints bewusst eine auto-Spalte, bekommt es dort `minmax(0, 1fr)`.
