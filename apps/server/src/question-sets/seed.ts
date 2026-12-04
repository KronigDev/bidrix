import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { QuestionSetFileSchema, type QuestionSetFile } from '@bidrix/shared';
import { eq } from 'drizzle-orm';
import type { Db } from '../db/pool.ts';
import { questionSets, questionSetVersions, seedTombstones } from '../db/schema.ts';
import { contentKey, importFile, publishSet, replaceSetContent, workingCopy } from './service.ts';

export interface SeedResult {
  imported: number;
  updated: number;
  skipped: number;
}

const hashOf = (file: QuestionSetFile): string => createHash('sha256').update(contentKey(file)).digest('hex');

type SeededRow = { id: string; seedHash: string | null; updatedAt: Date };

/**
 * Ist das mitgelieferte Set seit dem letzten Seed-Import unverändert? Maßgeblich ist der Inhalt der Arbeitskopie
 * gegen den beim Import gespeicherten Hash. Sets aus der Zeit vor dem Hash gelten als unverändert, solange es nur
 * die Seed-Version gibt und seitdem nichts gespeichert wurde.
 */
async function untouched(db: Db, row: SeededRow): Promise<boolean> {
  if (row.seedHash !== null) {
    const current = await workingCopy(db, row.id);
    return current !== null && hashOf(current) === row.seedHash;
  }
  const versions = await db
    .select({ at: questionSetVersions.createdAt })
    .from(questionSetVersions)
    .where(eq(questionSetVersions.setId, row.id));
  const only = versions.length === 1 ? versions[0] : undefined;
  return only !== undefined && row.updatedAt.getTime() <= only.at.getTime();
}

/**
 * Importiert mitgelieferte Sets als veröffentlichte Instanz-Sets ohne Eigentümer.
 * Idempotent über `seed_key` (Dateiname). Gelöschte Sets bleiben gelöscht (`seed_tombstones`). Hat sich eine Datei
 * geändert und hat niemand das Set bearbeitet, wird es mit dem neuen Inhalt aktualisiert und als neue Version
 * veröffentlicht; bearbeitete Sets bleiben unangetastet.
 */
export async function seedContent(db: Db, dir: string): Promise<SeedResult> {
  let files: string[];
  try {
    files = (await readdir(dir)).filter((f) => f.endsWith('.json')).sort();
  } catch {
    return { imported: 0, updated: 0, skipped: 0 };
  }
  const result: SeedResult = { imported: 0, updated: 0, skipped: 0 };
  for (const f of files) {
    const key = basename(f, '.json').slice(0, 80);
    const [existing] = await db
      .select({ id: questionSets.id, seedHash: questionSets.seedHash, updatedAt: questionSets.updatedAt })
      .from(questionSets)
      .where(eq(questionSets.seedKey, key));
    if (!existing) {
      const [deleted] = await db
        .select({ key: seedTombstones.seedKey })
        .from(seedTombstones)
        .where(eq(seedTombstones.seedKey, key));
      if (deleted) {
        result.skipped++;
        continue;
      }
    }
    const file = QuestionSetFileSchema.parse(JSON.parse(await readFile(join(dir, f), 'utf8')));
    const hash = hashOf(file);
    if (!existing) {
      const id = await importFile(db, null, file, 'instance');
      await db.update(questionSets).set({ seedKey: key, seedHash: hash }).where(eq(questionSets.id, id));
      await publishSet(db, null, id);
      result.imported++;
      continue;
    }
    if (existing.seedHash === hash || !(await untouched(db, existing))) {
      result.skipped++;
      continue;
    }
    await replaceSetContent(db, null, existing.id, file);
    await db.update(questionSets).set({ seedHash: hash }).where(eq(questionSets.id, existing.id));
    await publishSet(db, null, existing.id);
    result.updated++;
  }
  return result;
}
