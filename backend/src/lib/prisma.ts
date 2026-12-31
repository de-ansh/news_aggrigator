import { PrismaClient } from '@prisma/client';

// SQLite is a single-writer database. Prisma 6 otherwise sizes its connection
// pool from CPU count; concurrent reads and commits can contend in rollback
// journal mode. One application connection keeps queries/transactions ordered.
// Keep the existing SQLite journaling/durability settings and bounded pool wait.
export function readerDatabaseUrl(url: string): string {
  if (url.startsWith('postgresql://')) {
    const parsed = new URL(url);
    parsed.searchParams.set('connection_limit', '4');
    parsed.searchParams.set('pool_timeout', '5');
    parsed.searchParams.set('connect_timeout', '5');
    return parsed.href;
  }
  const [path, query = ''] = url.split('?', 2);
  const params = new URLSearchParams(query);
  params.set('connection_limit', '1');
  return path + '?' + params.toString();
}

// READER_TEST_DB only points tests at a throwaway database. Do not touch the real DB.
const configured = process.env.READER_DATABASE_ENGINE === 'postgresql' ? process.env.DATABASE_URL : process.env.READER_TEST_DB;
if (process.env.READER_DATABASE_ENGINE === 'postgresql' &&
    (!process.env.ADMIN_EMAIL?.trim() || !configured || !configured.startsWith('postgresql://') || process.env.READER_TEST_DB)) {
  throw new Error('Authenticated PostgreSQL configuration required');
}
export const prisma = new PrismaClient(configured ? {datasourceUrl: readerDatabaseUrl(configured)} : undefined);

export async function disconnectPrisma() {
  await prisma.$disconnect();
}
