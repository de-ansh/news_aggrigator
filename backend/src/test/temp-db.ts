import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';

const backendDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const prismaBin = join(backendDir, 'node_modules', '.bin', 'prisma');

/** A throwaway SQLite database built from the current schema, so tests never touch data/reader.db. */
export function createTempDb(): { db: PrismaClient; url: string; cleanup: () => Promise<void> } {
  const file = join(tmpdir(), `reader-test-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
  const url = `file:${file}`;
  const sql = execFileSync(
    prismaBin,
    ['migrate', 'diff', '--from-empty', '--to-schema-datamodel', 'prisma/schema.prisma', '--script'],
    { cwd: backendDir, encoding: 'utf8' },
  );
  execFileSync(prismaBin, ['db', 'execute', '--url', url, '--stdin'], { cwd: backendDir, input: sql, stdio: ['pipe', 'ignore', 'inherit'] });

  const db = new PrismaClient({ datasourceUrl: url + "?connection_limit=1" });
  return {
    db,
    url,
    cleanup: async () => {
      await db.$disconnect();
      rmSync(file, { force: true });
      rmSync(`${file}-journal`, { force: true });
    },
  };
}
