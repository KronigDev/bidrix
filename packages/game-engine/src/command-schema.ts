import { TEAM_COLORS } from '@bidrix/shared';
import { z } from 'zod';

/**
 * Laufzeitschema aller Kommandos. `apply` validiert jedes Kommando hiermit, bevor ein Handler läuft;
 * damit sind Typfehler in Payloads von Clients ein `INVALID_PAYLOAD` und kein Absturz.
 *
 * Task 3: Lobby, Spieler, Teams; Task 4: Rundenablauf, Timer, Pause/Ende; Task 5: Bieten; Task 6: Beweis, Undo;
 * Task 7: Auflösung, Stand, Korrekturen.
 */
const id = z.string().min(1).max(64);
const base = { expectedVersion: z.int().min(0).optional() };
const cmd = <T extends string, S extends z.ZodRawShape>(type: T, shape: S) =>
  z.strictObject({ type: z.literal(type), ...base, ...shape });

const color = z.enum(TEAM_COLORS);
/** Namen werden im Handler normalisiert und auf ihre Länge geprüft. */
const name = z.string().max(200);
/** Harte Obergrenze eines Gebots, auch bei `maxBid: 'unlimited'`; die Obergrenze je Frage prüft der Handler. */
export const MAX_BID = 1000;
const amount = z.int().min(1).max(MAX_BID);
const proofText = z.string().max(1000);
/** Betrag einer Punktekorrektur: ganzzahlig, ≠ 0, höchstens ±1000. */
export const MAX_ADJUST = 1000;
const adjustDelta = z
  .int()
  .min(-MAX_ADJUST)
  .max(MAX_ADJUST)
  .refine((d) => d !== 0, { error: 'Korrektur darf nicht 0 sein' });

export const CommandSchema = z.discriminatedUnion('type', [
  cmd('player.add', {
    player: z.strictObject({ id, name, avatarSeed: z.string().max(200), hostManaged: z.boolean() }),
  }),
  cmd('player.remove', { playerId: id }),
  cmd('player.rename', { playerId: id, name }),
  cmd('player.ready', { ready: z.boolean() }),
  cmd('player.chooseTeam', { teamId: id }),
  cmd('team.create', { team: z.strictObject({ id, name, color }) }),
  cmd('team.update', { teamId: id, name: name.optional(), color: color.optional() }),
  cmd('team.remove', { teamId: id }),
  cmd('team.assign', { playerId: id, teamId: id.nullable() }),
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
  cmd('bidding.setOpener', { sideId: id }),
  // `sideId` nur für die Regie (stellvertretend); Spieler bieten für ihre Seite, der Handler weist `sideId` ab.
  cmd('bid.place', { amount, sideId: id.optional() }),
  cmd('bid.pass', { sideId: id.optional() }),
  cmd('bid.award', { sideId: id, amount }),
  cmd('bidding.close', {}),
  // Antworttext: der Handler trimmt und prüft 1–200 Zeichen. Spieler senden nie Seite oder Spieler-ID.
  cmd('proof.submit', { text: proofText, noteItemId: id.optional() }),
  // Regie erfasst einen Begriff, optional gleich mit Urteil (ein Kommando, ein Undo-Schritt): `verdict` fehlt →
  // richtig mit `answerId`, sonst offen. Richtig/doppelt brauchen `answerId`; der Handler prüft das.
  cmd('proof.record', {
    text: proofText,
    answerId: id.optional(),
    verdict: z.enum(['correct', 'wrong', 'duplicate']).optional(),
  }),
  cmd('proof.judge', {
    attemptId: id,
    verdict: z.enum(['correct', 'wrong', 'duplicate']),
    answerId: id.optional(),
  }),
  cmd('proof.strike', { delta: z.union([z.literal(-1), z.literal(1)]) }),
  cmd('proof.end', { result: z.enum(['success', 'failure']) }),
  cmd('round.end', {}),
  cmd('reveal.one', { answerId: id }),
  cmd('reveal.all', {}),
  cmd('standings.show', {}),
  cmd('round.next', {}),
  cmd('round.repeat', {}),
  // Begründung: der Handler trimmt und prüft 1–200 Zeichen.
  cmd('score.adjust', { sideId: id, delta: adjustDelta, reason: z.string().max(1000) }),
  cmd('undo', {}),
  cmd('game.pause', {}),
  cmd('game.resume', {}),
  cmd('game.end', {}),
  cmd('game.abort', {}),
]);
