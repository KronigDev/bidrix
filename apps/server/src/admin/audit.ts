import type { Executor } from '../db/pool.ts';
import { auditLog } from '../db/schema.ts';

export async function audit(
  db: Executor,
  actorUserId: string | null,
  action: string,
  target?: string,
): Promise<void> {
  await db.insert(auditLog).values({ actorUserId, action, target: target?.slice(0, 200) ?? null });
}
