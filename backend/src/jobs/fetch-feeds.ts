import Parser from 'rss-parser';
import { prisma, disconnectPrisma } from '../lib/prisma.js';

const parser = new Parser({
  timeout: 10000,
  headers: {
    'User-Agent': 'CleanReader/1.0 (RSS Feed Reader)',
    Accept: 'application/rss+xml, application/xml, text/xml',
  },
});

async function fetchFeed(source: { id: number; title: string; feedUrl: string }) {
  console.log(`Fetching: ${source.title} (${source.feedUrl})`);

  try {
    const feed = await parser.parseURL(source.feedUrl);
    let newCount = 0;

    for (const item of feed.items) {
      const guid = item.guid || item.link || item.id;
      const title = item.title || 'Untitled';
      const url = item.link || item.url;
      const publishedAt = item.pubDate || item.isoDate || new Date().toISOString();

      if (!url || !guid) continue;

      try {
        await prisma.article.create({
          data: {
            sourceId: source.id,
            guid,
            title,
            canonicalUrl: url,
            publishedAt: new Date(publishedAt),
            status: 'pending',
          },
        });
        newCount++;
      } catch {
        // Duplicate guid, skip
      }
    }

    await prisma.source.update({
      where: { id: source.id },
      data: { lastFetchedAt: new Date() },
    });

    console.log(`  → ${newCount} new articles from ${source.title}`);
    return newCount;
  } catch (error) {
    console.error(`  ✗ Failed to fetch ${source.title}: ${(error as Error).message}`);
    return 0;
  }
}

async function fetchAllFeeds() {
  const sources = await prisma.source.findMany();

  if (sources.length === 0) {
    console.log('No sources configured. Add sources first.');
    return;
  }

  console.log(`Fetching ${sources.length} feeds...\n`);

  let totalNew = 0;
  for (const source of sources) {
    totalNew += await fetchFeed(source);
  }

  console.log(`\nDone. ${totalNew} new articles added.`);
}

fetchAllFeeds()
  .catch(console.error)
  .finally(() => disconnectPrisma());
