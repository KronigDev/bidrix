import { CommandSchema } from './command-schema.ts';
import { HANDLERS } from './handlers/index.ts';
import type { Handler } from './handlers/registry.ts';
import { TRANSITIONS } from './transitions.ts';
import {
  EngineError,
  type ApplyResult,
  type Command,
  type Ctx,
  type GameState,
  type TimerIntent,
} from './types.ts';
import { Out } from './util.ts';

export const UNDO_LIMIT = 50;

/** Kommandos, die eine Undo-Grenze bilden: Phasenfortschritt und Rundenwechsel werden nicht rückgängig gemacht. */
const UNDO_BARRIERS: ReadonlySet<string> = new Set([
  'game.start',
  'round.intro',
  'round.skip',
  'thinking.start',
  'round.next',
  'round.repeat',
  'game.end',
  'game.abort',
]);

/**
 * Kommandos, die die Menge der Seiten ändern. Die Übergangstabelle erlaubt sie nur in der Lobby (die Oberfläche
 * blendet sie danach aus); kommen sie trotzdem, erklärt `SIDES_FROZEN` den Grund genauer als `INVALID_TRANSITION`.
 */
const SIDE_SET_COMMANDS = new Set<string>(['team.create', 'team.remove']);

export function apply(state: GameState, input: Command, ctx: Ctx): ApplyResult {
  const parsed = CommandSchema.safeParse(input);
  if (!parsed.success)
    return { ok: false, error: 'INVALID_PAYLOAD', message: parsed.error.issues[0]?.message };
  const cmd = parsed.data;
  const rule = TRANSITIONS[cmd.type] as (typeof TRANSITIONS)[keyof typeof TRANSITIONS] | undefined;
  if (!rule) return { ok: false, error: 'INVALID_PAYLOAD' };
  if (!rule.roles.includes(ctx.actor.role)) return { ok: false, error: 'FORBIDDEN' };
  if (cmd.expectedVersion !== undefined && cmd.expectedVersion !== state.version) {
    return { ok: false, error: 'STALE_VERSION' };
  }
  if (!rule.phases.includes(state.phase)) {
    if (state.sidesFrozen && SIDE_SET_COMMANDS.has(cmd.type)) return { ok: false, error: 'SIDES_FROZEN' };
    return { ok: false, error: 'INVALID_TRANSITION' };
  }
  const handler = HANDLERS[cmd.type] as Handler<typeof cmd.type> | undefined;
  if (!handler) return { ok: false, error: 'INVALID_TRANSITION' };

  // `questions` und `config` sind unveränderlich (kein Handler schreibt sie) und werden geteilt statt kopiert;
  // bei großen Fragensets ist das Kopieren sonst der größte Anteil eines Kommandos. Dasselbe gilt für die
  // Einträge des Undo-Stapels (bis zu 50 Snapshots): Handler ersetzen den Stapel nur, `undo` kopiert den
  // Snapshot vor dem Wiederherstellen. Kopiert wird nur das Array.
  const { questions, config, undoStack, ...mutable } = state;
  const draft: GameState = { ...structuredClone(mutable), undoStack: [...undoStack], questions, config };
  const out = new Out(ctx.now);
  try {
    handler(draft, cmd, ctx, out);
  } catch (e) {
    if (e instanceof EngineError) return { ok: false, error: e.code, message: e.message };
    throw e;
  }

  draft.version = state.version + 1;
  if (UNDO_BARRIERS.has(cmd.type)) draft.undoStack = [];
  if (rule.reversible) {
    const { undoStack: _u, questions: _q, config: _c, ...snapshot } = state;
    draft.undoStack = [
      ...undoStack,
      { command: cmd.type, at: ctx.now, state: structuredClone(snapshot) },
    ].slice(-UNDO_LIMIT);
  }
  return {
    ok: true,
    state: draft,
    events: out.events,
    scoreDeltas: out.scoreDeltas,
    timer: timerIntent(state, draft),
  };
}

/** Läuft ein Timer, wird nach jeder Version neu geplant; endet er, wird er gelöscht. */
function timerIntent(before: GameState, after: GameState): TimerIntent {
  const t = after.timer;
  if (t?.running && t.deadlineAt !== null)
    return { kind: 'set', deadlineAt: t.deadlineAt, version: after.version };
  if (before.timer?.running) return { kind: 'clear' };
  return { kind: 'none' };
}
