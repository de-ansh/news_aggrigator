import type { Prisma, PrismaClient } from '@prisma/client';

/** Prisma's SQLite engine can leave a rollback-journal transaction open if an
 * implicit/batch COMMIT times out behind an external reader. The interactive
 * transaction path rolls back on this exact failure. Use it for multi-row,
 * upsert or nested mutations that Prisma may otherwise transact internally.
 * The callback must contain only bounded DB work, not network or content IO.
 * No retry or global disconnect: a failed write stays failed.
 */
export function sqliteWrite<T>(db: PrismaClient, write: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return db.$transaction(write);
}
