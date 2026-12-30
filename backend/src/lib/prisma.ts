import { PrismaClient } from '@prisma/client';

// SQLite is a single-writer database. Prisma 6 otherwise sizes its connection
// pool from CPU count; concurrent reads and commits can contend in rollback
// journal mode. One application connection keeps queries/transactions ordered.
// Keep the existing SQLite journaling/durability settings and bounded pool wait.
export function readerDatabaseUrl(url: string): string {
  const [path, query = ''] = url.split('?', 2);
  const params = new URLSearchParams(query);
  params.set('connection_limit', '1');
  return path + '?' + params.toString();
}

// READER_TEST_DB only points tests at a throwaway database. Do not touch the real DB.
export const prisma = new PrismaClient(process.env.READER_TEST_DB ? {datasourceUrl: readerDatabaseUrl(process.env.READER_TEST_DB)} : undefined);

export async function disconnectPrisma() {
  await prisma.$disconnect();
}
