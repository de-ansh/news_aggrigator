import Parser from 'rss-parser';
import { JSDOM } from 'jsdom';
import { Readability } from '@mozilla/readability';
import sanitizeHtml from 'sanitize-html';
import { prisma } from '../lib/prisma.js';

const parser = new Parser({
  timeout: 10000,
  headers: {
    'User-Agent': 'CleanReader/1.0 (RSS Feed Reader)',
    Accept: 'application/rss+xml, application/xml, text/xml',
  },
});

const FETCH_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.5',
};

const SANITIZE_OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'p', 'br', 'hr', 'ul', 'ol', 'li',
    'blockquote', 'pre', 'code',
    'a', 'strong', 'em', 'b', 'i', 'u', 's',
    'img', 'figure', 'figcaption',
    'table', 'thead', 'tbody', 'tr', 'th', 'td',
    'div', 'span',
  ],
  allowedAttributes: {
    a: ['href', 'title'],
    img: ['src', 'alt', 'title', 'width', 'height'],
    '*': ['class'],
  },
  allowedSchemes: ['http', 'https', 'data'],
  transformTags: {
    a: (tagName, attribs) => ({
      tagName,
      attribs: { ...attribs, target: '_blank', rel: 'noopener noreferrer' },
    }),
  },
};

function resolveUrl(base: string, relative: string): string {
  try {
    return new URL(relative, base).href;
  } catch {
    return relative;
  }
}

function fixRelativeUrls(html: string, baseUrl: string): string {
  const dom = new JSDOM(html);
  const doc = dom.window.document;

  doc.querySelectorAll('img[src]').forEach((img) => {
    const src = img.getAttribute('src');
    if (src && !src.startsWith('http') && !src.startsWith('data:')) {
      img.setAttribute('src', resolveUrl(baseUrl, src));
    }
    const lazySrc = img.getAttribute('data-src') || img.getAttribute('data-lazy-src');
    if (lazySrc) {
      img.setAttribute('src', resolveUrl(baseUrl, lazySrc));
    }
  });

  doc.querySelectorAll('a[href]').forEach((a) => {
    const href = a.getAttribute('href');
    if (href && !href.startsWith('http') && !href.startsWith('#') && !href.startsWith('mailto:')) {
      a.setAttribute('href', resolveUrl(baseUrl, href));
    }
  });

  return doc.body.innerHTML;
}

type FeedEntry = { guid: string; title: string; url: string; publishedAt: string };

// tdd.cat (The Daily Diff) feed items are whole daily editions; split each edition page into its stories.
// Not the page's JSON-LD: that lists only the first 10 stories.
// shortcut: depends on tdd.cat's <article data-title data-url> markup; if a fetch yields 0 stories, re-check the page.
export function parseTddEdition(html: string, publishedAt: string): FeedEntry[] {
  const doc = new JSDOM(html).window.document;
  const stories = [...doc.querySelectorAll('article[data-url][data-title]')].map((el) => {
    const url = el.getAttribute('data-url')!;
    return { guid: url, title: el.getAttribute('data-title')!, url, publishedAt };
  });
  if (stories.length === 0) throw new Error('No stories found in edition page');
  return stories;
}

async function feedEntries(source: { id: number; feedUrl: string }): Promise<FeedEntry[]> {
  const feed = await parser.parseURL(source.feedUrl);
  const entries: FeedEntry[] = [];
  for (const item of feed.items) {
    const guid = item.guid || item.link || item.id;
    const url = item.link || item.url;
    const publishedAt = item.pubDate || item.isoDate || new Date().toISOString();
    if (!url || !guid) continue;
    entries.push({ guid, title: item.title || 'Untitled', url, publishedAt });
  }

  if (new URL(source.feedUrl).hostname !== 'tdd.cat') return entries;

  // Re-read only editions from 3 days before the newest story already saved, not the whole ~180-edition feed.
  // The cutoff comes from saved rows rather than lastFetchedAt, so an edition whose stories were never saved is retried.
  const newest = await prisma.article.findFirst({
    where: { sourceId: source.id },
    orderBy: { publishedAt: 'desc' },
    select: { publishedAt: true },
  });
  const since = newest?.publishedAt ? newest.publishedAt.getTime() - 3 * 24 * 60 * 60 * 1000 : 0;
  const stories: FeedEntry[] = [];
  for (const edition of entries) {
    if (new Date(edition.publishedAt).getTime() < since) continue;
    if (new URL(edition.url).hostname !== 'tdd.cat') throw new Error(`Edition link outside tdd.cat: ${edition.url}`);
    // The signal also bounds reading the body, so one stalled page can't hold up the shared refresh.
    const res = await fetch(edition.url, { headers: FETCH_HEADERS, signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`Edition ${edition.url}: HTTP ${res.status}`);
    stories.push(...parseTddEdition(await res.text(), edition.publishedAt));
  }
  return stories;
}

export interface FetchResult {
  added: number;
  failed: number;
  errors: Array<{ source: string; error: string }>;
}

export async function fetchAllFeeds(logErrors = false): Promise<FetchResult> {
  const sources = await prisma.source.findMany();
  let added = 0;
  let failed = 0;
  const errors: Array<{ source: string; error: string }> = [];

  for (const source of sources) {
    try {
      for (const { guid, title, url, publishedAt } of await feedEntries(source)) {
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
          added++;
        } catch (err) {
          // Only a duplicate guid is expected; anything else fails this source so it is reported and retried next run.
          if ((err as { code?: string }).code !== 'P2002') throw err;
        }
      }

      await prisma.source.update({
        where: { id: source.id },
        data: { lastFetchedAt: new Date() },
      });
    } catch (err) {
      failed++;
      const errorMsg = err instanceof Error ? err.message : 'Unknown error';
      errors.push({ source: source.title, error: errorMsg });
      
      if (logErrors) {
        console.log(`  ✗ ${source.title}: ${errorMsg}`);
      }
    }
  }

  return { added, failed, errors };
}

export async function extractPendingArticles(limit = 20, delayMs = 300, logErrors = false): Promise<{ success: number; failed: number; errors: Array<{ title: string; error: string }> }> {
  const articles = await prisma.article.findMany({
    where: { status: 'pending' },
    // Newest first: a large backlog (e.g. an archive import) must not hold today's articles back for days.
    orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
    take: limit,
    include: { source: true },
  });

  let success = 0;
  let failed = 0;
  const errors: Array<{ title: string; error: string }> = [];

  for (const article of articles) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);

      let response: Response;
      try {
        response = await fetch(article.canonicalUrl, {
          headers: FETCH_HEADERS,
          redirect: 'follow',
          signal: controller.signal,
        });
      } catch (err) {
        clearTimeout(timeout);
        const errorMsg = err instanceof Error ? err.message : 'Unknown fetch error';
        throw new Error(`Fetch failed: ${errorMsg}`);
      }
      clearTimeout(timeout);

      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      let html: string;
      try {
        html = await response.text();
      } catch (err) {
        throw new Error('Failed to read response body');
      }

      if (!html || html.length < 100) {
        throw new Error('Response too short or empty');
      }

      let dom: JSDOM;
      let reader: Readability;
      let parsed: any;

      try {
        dom = new JSDOM(html, { url: article.canonicalUrl });
        reader = new Readability(dom.window.document, { charThreshold: 100 });
        parsed = reader.parse();
      } catch (err) {
        throw new Error('Failed to parse HTML');
      }

      if (!parsed?.content) {
        throw new Error('No content extracted by Readability');
      }

      let cleanHtml = fixRelativeUrls(parsed.content, article.canonicalUrl);
      cleanHtml = sanitizeHtml(cleanHtml, SANITIZE_OPTIONS);

      const textDom = new JSDOM(cleanHtml);
      const plainText = textDom.window.document.body.textContent || '';
      const wordCount = plainText.trim().split(/\s+/).filter((w) => w.length > 0).length;

      if (wordCount < 50) {
        throw new Error(`Content too short (${wordCount} words)`);
      }

      const firstImg = textDom.window.document.querySelector('img[src]');
      const leadImage = firstImg?.getAttribute('src') ?? null;

      await prisma.articleContent.upsert({
        where: { articleId: article.id },
        update: { cleanHtml, plainText, leadImage, author: parsed.byline, wordCount },
        create: { articleId: article.id, cleanHtml, plainText, leadImage, author: parsed.byline, wordCount },
      });

      await prisma.article.update({
        where: { id: article.id },
        data: { status: 'extracted' },
      });

      success++;
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'Unknown error';
      errors.push({ title: article.title, error: errorMsg });

      if (logErrors) {
        console.log(`  ✗ ${article.title}: ${errorMsg}`);
      }

      await prisma.article.update({
        where: { id: article.id },
        data: { status: 'fetch_failed' },
      });
      failed++;
    }

    await new Promise((r) => setTimeout(r, delayMs));
  }

  return { success, failed, errors };
}

export async function getStats() {
  const [sources, total, pending, extracted, failed] = await Promise.all([
    prisma.source.count(),
    prisma.article.count(),
    prisma.article.count({ where: { status: 'pending' } }),
    prisma.article.count({ where: { status: 'extracted' } }),
    prisma.article.count({ where: { status: { in: ['fetch_failed', 'extract_failed'] } } }),
  ]);

  return { sources, total, pending, extracted, failed };
}
