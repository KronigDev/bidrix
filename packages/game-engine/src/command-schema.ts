import { TEAM_COLORS } from '@bidrix/shared';
import { z } from 'zod';

/**
 * Laufzeitschema aller Kommandos. `apply` validiert jedes Kommando hiermit, bevor ein Handler läuft;
 * damit sind Typfehler in Payloads von Clients ein `INVALID_PAYLOAD` und kein Absturz.
 *
 * Task 3 umfasst Lobby, Spieler und Teams; Runden-, Biet-, Beweis- und Steuerkommandos folgen in Task 4–7.
 */
const id = z.string().min(1).max(64);
const base = { expectedVersion: z.int().min(0).optional() };
const cmd = <T extends string, S extends z.ZodRawShape>(type: T, shape: S) =>
  z.strictObject({ type: z.literal(type), ...base, ...shape });

const color = z.enum(TEAM_COLORS);
/** Namen werden im Handler normalisiert und auf ihre Länge geprüft. */
const name = z.string().max(200);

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
]);
