import { z } from 'zod';

/**
 * Laufzeitschema aller Kommandos. `apply` validiert jedes Kommando hiermit, bevor ein Handler läuft;
 * damit sind Typfehler in Payloads von Clients ein `INVALID_PAYLOAD` und kein Absturz.
 */
const id = z.string().min(1).max(64);
const base = { expectedVersion: z.int().min(0).optional() };
const cmd = <T extends string, S extends z.ZodRawShape>(type: T, shape: S) =>
  z.strictObject({ type: z.literal(type), ...base, ...shape });

export const CommandSchema = z.discriminatedUnion('type', [
  cmd('player.add', { playerId: id, name: z.string().max(200), avatarSeed: z.string().max(200) }),
  cmd('player.remove', { playerId: id }),
  cmd('player.rename', { playerId: id, name: z.string().max(200) }),
  cmd('player.reorder', { order: z.array(id).max(64) }),
  cmd('player.sitOut', { playerId: id, sittingOut: z.boolean() }),
  cmd('player.ready', { ready: z.boolean() }),
  cmd('game.start', {}),
  cmd('round.intro', {}),
  cmd('round.skip', {}),
  cmd('thinking.start', {}),
  cmd('thinking.done', { done: z.boolean() }),
  cmd('thinking.end', {}),
  cmd('timer.pause', {}),
  cmd('timer.resume', {}),
  cmd('timer.adjust', { deltaMs: z.int() }),
  cmd('timer.reset', {}),
  cmd('timer.expire', {}),
  cmd('turns.open', {}),
  cmd('turn.start', { playerId: id }),
  cmd('turn.switch', { playerId: id }),
  cmd('turn.skip', {}),
  cmd('answer.submit', { text: z.string().max(2000), noteItemId: id.nullable() }),
  cmd('answer.record', { text: z.string().max(2000) }),
  cmd('answer.assign', { answerId: id.nullable() }),
  cmd('answer.judge', { verdict: z.enum(['correct', 'wrong', 'duplicate']), answerId: id.nullable() }),
  cmd('answer.pass', {}),
  cmd('round.end', {}),
  cmd('reveal.one', { answerId: id }),
  cmd('reveal.all', {}),
  cmd('standings.show', {}),
  cmd('round.next', {}),
  cmd('round.repeat', {}),
  cmd('score.adjust', { playerId: id, delta: z.int(), reason: z.string().max(500) }),
  cmd('game.pause', {}),
  cmd('game.resume', {}),
  cmd('game.end', {}),
  cmd('game.abort', {}),
  cmd('undo', {}),
]);
