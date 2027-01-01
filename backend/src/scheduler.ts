import cron from 'node-cron';
import { prisma } from './lib/prisma.js';
import { maintenance } from './lib/maintenance.js';
import { startArticleLanguageBackfill } from './articles/language.js';
import { fetchAllFeeds, extractPendingArticles } from './services/feed-service.js';
import { fillPageDetails } from './articles/page-details-backfill.js';

const FETCH_SCHEDULE = process.env.FETCH_CRON || '*/30 * * * *'; // Every 30 minutes
const EXTRACT_SCHEDULE = process.env.EXTRACT_CRON || '*/5 * * * *'; // Every 5 minutes

export function startScheduler({ explainAhead }: { explainAhead?: () => Promise<number | null> } = {}) {
  startArticleLanguageBackfill(prisma, maintenance);
  console.log('Starting scheduler...');
  console.log(`  Fetch schedule: ${FETCH_SCHEDULE}`);
  console.log(`  Extract schedule: ${EXTRACT_SCHEDULE}`);

  // Scheduled and startup fetches share the same coalescing lane as extraction
  // and language backfill. At coincident cron boundaries neither runs over the other.
  const fetch = (initial = false) => maintenance.schedule('feed', async () => {
    console.log(initial ? '[Scheduler] Running initial fetch...' : '[Scheduler] Fetching feeds...');
    try {
      const result = await fetchAllFeeds(!initial);
      console.log(`[Scheduler] Fetch complete: ${result.added} new articles, ${result.failed} failed sources`);
      if (result.errors.length > 0 && result.errors.length <= 5) {
        result.errors.forEach((e) => console.log(`  ✗ ${e.source}: ${e.error}`));
      }
    } catch (error) {
      console.error('[Scheduler] Fetch error:', error);
    }
  });
  cron.schedule(FETCH_SCHEDULE, () => fetch());

  cron.schedule(EXTRACT_SCHEDULE, () => maintenance.schedule('extract', async () => {
    try {
      // No five-query parallel aggregate: extraction needs only whether a row
      // is due. The extraction routine already bounds its own select and batch.
      const pending = await prisma.article.findFirst({where:{status:'pending',OR:[{nextTryAt:null},{nextTryAt:{lte:new Date()}}]},select:{id:true}});
      if (!pending) return;
      console.log('[Scheduler] Extracting...');
      const result = await extractPendingArticles(25);
      console.log(`[Scheduler] Extract complete: ${result.success} success, ${result.failed} failed, ${result.deferred} deferred`);
    } catch (error) {
      console.error('[Scheduler] Extract error:', error);
    }
  }));

  // Older articles missing a picture: 20 pages every 5 minutes (~240 an hour), newest first, until none is left.
  cron.schedule('2-59/5 * * * *', () => maintenance.schedule('details', async () => {
    try {
      const result = await fillPageDetails(prisma);
      if (result.checked) console.log(`[Scheduler] Page details: ${result.filled} of ${result.checked} articles got a picture`);
    } catch (error) {
      console.error('[Scheduler] Page details error:', error);
    }
  }));

  // One article at a time, sharing the maintenance lane so it never runs over extraction.
  if (explainAhead) cron.schedule('*/3 * * * *', () => maintenance.schedule('explain', async () => {
    try {
      const id = await explainAhead();
      if (id) console.log(`[Scheduler] Explanation prepared for article ${id}`);
    } catch (error) {
      console.error('[Scheduler] Explain-ahead error:', error);
    }
  }));

  setTimeout(() => void fetch(true), 5000);
}
