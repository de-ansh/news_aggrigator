// Only used in a disposable image build, never against a live data directory.
import {readFileSync, writeFileSync} from 'node:fs';
const engine = process.argv[2];
if (!['sqlite', 'postgresql'].includes(engine)) throw new Error('Unknown database engine');
const path = 'prisma/schema.prisma';
const original = readFileSync(path, 'utf8');
const block = /datasource db \{\n\s*provider = "sqlite"[\s\S]*?\n\}/g;
if ([...original.matchAll(block)].length !== 1) throw new Error('Unexpected canonical schema');
if (engine === 'postgresql') {
  writeFileSync(path, original.replace(block, 'datasource db {\n  provider = "postgresql"\n  url = env("DATABASE_URL")\n}'));
}
writeFileSync('prisma/.reader-provider', engine + '\n');
