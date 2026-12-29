// Use the same extraction and retry pipeline as the scheduler, including episode references.
import { disconnectPrisma } from '../lib/prisma.js';
import { extractPendingArticles } from '../services/feed-service.js';

extractPendingArticles(20, 500, true)
  .then(({ success, failed }) => console.log(`Extracted ${success} articles; ${failed} failed.`))
  .catch(error => { console.error(error); process.exitCode = 1; })
  .finally(() => disconnectPrisma());
