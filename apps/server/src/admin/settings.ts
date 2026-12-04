import { eq } from 'drizzle-orm';
import { DEFAULT_GAME_CONFIG, GameConfigSchema, type GameConfig } from '@bidrix/shared';
import { z } from 'zod';
import type { Config } from '../config.ts';
import type { Executor } from '../db/pool.ts';
import { instanceSettings } from '../db/schema.ts';

export const InstanceSettingsSchema = z.strictObject({
  notesRetentionHours: z
    .int()
    .min(0)
    .max(24 * 365),
  historyRetentionDays: z.int().min(1).max(3650),
  eventsRetentionDays: z.int().min(1).max(3650),
  maxRooms: z.int().min(1).max(10_000),
  maxPlayersPerRoom: z.int().min(2).max(64),
  defaultLanguage: z.enum(['de', 'en']),
  /**
   * Spielvorgaben für neue Räume (Moderation kann sie je Raum ändern). Fragenauswahl und Mischen gehören zum Raum,
   * nicht zur Instanz, und werden beim Speichern zurückgesetzt.
   */
  gameDefaults: GameConfigSchema.transform((c): GameConfig => ({
    ...c,
    questionIds: null,
    shuffleQuestions: false,
  })),
});
export type InstanceSettings = z.infer<typeof InstanceSettingsSchema>;
export const InstanceSettingsPatchSchema = InstanceSettingsSchema.partial();

export function defaultSettings(config: Config): InstanceSettings {
  return {
    notesRetentionHours: config.notesRetentionHours,
    historyRetentionDays: config.historyRetentionDays,
    eventsRetentionDays: config.eventsRetentionDays,
    maxRooms: config.maxRooms,
    maxPlayersPerRoom: config.maxPlayersPerRoom,
    defaultLanguage: 'de',
    gameDefaults: DEFAULT_GAME_CONFIG,
  };
}

/** Wirksame Einstellungen: Umgebungswerte als Standard, in der DB gespeicherte Werte überschreiben. */
export async function getSettings(db: Executor, config: Config): Promise<InstanceSettings> {
  const [row] = await db.select().from(instanceSettings).where(eq(instanceSettings.id, 1));
  const raw = (row?.settings ?? {}) as Record<string, unknown>;
  const { gameDefaults, ...rest } = raw;
  const stored = InstanceSettingsPatchSchema.omit({ gameDefaults: true }).safeParse(rest);
  // Spielvorgaben getrennt lesen: eine veraltete Regel verwirft nur die Vorgaben, nicht alle Einstellungen.
  const game = gameDefaults === undefined ? null : GameConfigSchema.safeParse(gameDefaults);
  return {
    ...defaultSettings(config),
    ...(stored.success ? stored.data : {}),
    ...(game?.success ? { gameDefaults: { ...game.data, questionIds: null, shuffleQuestions: false } } : {}),
  };
}

export async function updateSettings(
  db: Executor,
  config: Config,
  patch: Partial<InstanceSettings>,
): Promise<InstanceSettings> {
  const next = { ...(await getSettings(db, config)), ...patch };
  await db
    .insert(instanceSettings)
    .values({ id: 1, settings: next })
    .onConflictDoUpdate({ target: instanceSettings.id, set: { settings: next } });
  return next;
}
