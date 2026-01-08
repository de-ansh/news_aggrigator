import { prisma, disconnectPrisma } from '../lib/prisma.js';

async function checkDb() {
  const sources = await prisma.source.count();
  const articles = await prisma.article.count();
  const pending = await prisma.article.count({ where: { status: 'pending' } });
  const extracted = await prisma.article.count({ where: { status: 'extracted' } });
  const failed = await prisma.article.count({ where: { status: { in: ['fetch_failed', 'extract_failed'] } } });

  console.log('Database Status:');
  console.log('─────────────────');
  console.log(`Sources:   ${sources}`);
  console.log(`Articles:  ${articles}`);
  console.log(`  Pending:   ${pending}`);
  console.log(`  Extracted: ${extracted}`);
  console.log(`  Failed:    ${failed}`);
}

checkDb()
  .catch(console.error)
  .finally(() => disconnectPrisma());
