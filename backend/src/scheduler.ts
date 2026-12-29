import cron from 'node-cron';
import { prisma } from './lib/prisma.js';
import { startArticleLanguageBackfill } from './articles/language.js';
import { fetchAllFeeds, extractPendingArticles, getStats } from './services/feed-service.js';

const FETCH_SCHEDULE = process.env.FETCH_CRON || '*/30 * * * *'; // Every 30 minutes
const EXTRACT_SCHEDULE = process.env.EXTRACT_CRON || '*/5 * * * *'; // Every 5 minutes

let isFetching = false;
let isExtracting = false;

export function startScheduler() {
  startArticleLanguageBackfill(prisma);
  console.log('Starting scheduler...');
  console.log(`  Fetch schedule: ${FETCH_SCHEDULE}`);
  console.log(`  Extract schedule: ${EXTRACT_SCHEDULE}`);

  // Fetch new articles from RSS feeds
  cron.schedule(FETCH_SCHEDULE, async () => {
    if (isFetching) {
      console.log('[Scheduler] Fetch already running, skipping...');
      return;
    }

    isFetching = true;
    console.log('[Scheduler] Fetching feeds...');

    try {
      const result = await fetchAllFeeds(true);
      console.log(`[Scheduler] Fetch complete: ${result.added} new articles, ${result.failed} failed sources`);
      if (result.errors.length > 0 && result.errors.length <= 5) {
        result.errors.forEach((e) => console.log(`  ✗ ${e.source}: ${e.error}`));
      }
    } catch (error) {
      console.error('[Scheduler] Fetch error:', error);
    } finally {
      isFetching = false;
    }
  });

  // Extract content from pending articles
  cron.schedule(EXTRACT_SCHEDULE, async () => {
    if (isExtracting) {
      console.log('[Scheduler] Extract already running, skipping...');
      return;
    }

    isExtracting = true;

    try {
      const stats = await getStats();
      if (stats.pending === 0) {
        isExtracting = false;
        return;
      }

      console.log(`[Scheduler] Extracting... (${stats.pending} pending)`);
      const result = await extractPendingArticles(25);
      console.log(`[Scheduler] Extract complete: ${result.success} success, ${result.failed} failed`);
    } catch (error) {
      console.error('[Scheduler] Extract error:', error);
    } finally {
      isExtracting = false;
    }
  });

  // Run initial fetch on startup
  setTimeout(async () => {
    console.log('[Scheduler] Running initial fetch...');
    try {
      const result = await fetchAllFeeds();
      console.log(`[Scheduler] Initial fetch: ${result.added} new articles`);
    } catch (error) {
      console.error('[Scheduler] Initial fetch error:', error);
    }
  }, 5000);
}
