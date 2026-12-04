import { eq } from 'drizzle-orm';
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
  };
}

/** Wirksame Einstellungen: Umgebungswerte als Standard, in der DB gespeicherte Werte überschreiben. */
export async function getSettings(db: Executor, config: Config): Promise<InstanceSettings> {
  const [row] = await db.select().from(instanceSettings).where(eq(instanceSettings.id, 1));
  const stored = InstanceSettingsPatchSchema.safeParse(row?.settings ?? {});
  return { ...defaultSettings(config), ...(stored.success ? stored.data : {}) };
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
