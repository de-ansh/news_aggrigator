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

type FeedEntry = { guid: string; title: string; url: string; publishedAt: string; feedHtml?: string | null };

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
    entries.push({ guid, title: item.title || 'Untitled', url, publishedAt, feedHtml: feedItemHtml(item) });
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
      for (const { guid, title, url, publishedAt, feedHtml = null } of await feedEntries(source)) {
        try {
          await prisma.article.create({
            data: {
              sourceId: source.id,
              guid,
              title,
              canonicalUrl: url,
              publishedAt: new Date(publishedAt),
              status: 'pending',
              feedHtml,
            },
          });
          added++;
        } catch (err) {
          // Only a duplicate guid is expected; anything else fails this source so it is reported and retried next run.
          if ((err as { code?: string }).code !== 'P2002') throw err;
          // Articles saved before feed copies were kept get one, while the feed still lists them.
          if (feedHtml) await prisma.article.updateMany({ where: { guid, feedHtml: null }, data: { feedHtml } });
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

// Page fetches that may work later are retried this many times in all, waiting 30 min, 2 h, then 8 h.
const MAX_TRIES = 4;
const retryDelayMs = (attempts: number) => 30 * 60_000 * 4 ** (attempts - 1);
const MIN_WORDS = 50; // less than this from a page is a teaser, cookie notice or error page, not the article
const MIN_FEED_WORDS = 20;

/** A page fetch failure; `retry` when it may work later (network error, timeout, 408, 429, 5xx). */
class PageProblem extends Error {
  constructor(message: string, readonly retry: boolean) {
    super(message);
  }
}

type Extracted = { cleanHtml: string; plainText: string; leadImage: string | null; author: string | null; wordCount: number };

/** Clean, safe HTML with absolute links, and its text. */
function clean(html: string, url: string): Omit<Extracted, 'author'> {
  const cleanHtml = sanitizeHtml(fixRelativeUrls(html, url), SANITIZE_OPTIONS);
  const doc = new JSDOM(cleanHtml).window.document;
  const plainText = doc.body.textContent || '';
  const wordCount = plainText.trim().split(/\s+/).filter((w) => w.length > 0).length;
  return { cleanHtml, plainText, leadImage: doc.querySelector('img[src]')?.getAttribute('src') ?? null, wordCount };
}

async function readPage(url: string): Promise<Extracted> {
  let response: Response;
  try {
    response = await fetch(url, { headers: FETCH_HEADERS, redirect: 'follow', signal: AbortSignal.timeout(15000) });
  } catch (err) {
    throw new PageProblem(`Fetch failed: ${err instanceof Error ? err.message : 'unknown'}`, true);
  }
  if (!response.ok) throw new PageProblem(`HTTP ${response.status}`, response.status === 408 || response.status === 429 || response.status >= 500);
  const html = await response.text().catch(() => {
    throw new PageProblem('Failed to read response body', true);
  });
  if (!html || html.length < 100) throw new PageProblem('Response too short or empty', false);
  let parsed: { content?: string | null; byline?: string | null } | null;
  try {
    parsed = new Readability(new JSDOM(html, { url }).window.document, { charThreshold: 100 }).parse();
  } catch {
    throw new PageProblem('Failed to parse HTML', false);
  }
  if (!parsed?.content) throw new PageProblem('No content extracted by Readability', false);
  const content = clean(parsed.content, url);
  if (content.wordCount < MIN_WORDS) throw new PageProblem(`Content too short (${content.wordCount} words)`, false);
  return { ...content, author: parsed.byline ?? null };
}

/** The fullest text a feed item carries (rss-parser item), kept as the article's fallback. */
export function feedItemHtml(item: Record<string, unknown>): string | null {
  for (const key of ['content:encoded', 'content', 'summary', 'contentSnippet']) {
    const v = item[key];
    if (typeof v === 'string' && v.trim()) return v;
  }
  return null;
}

export async function extractPendingArticles(limit = 20, delayMs = 300, logErrors = false): Promise<{ success: number; failed: number; errors: Array<{ title: string; error: string }> }> {
  const articles = await prisma.article.findMany({
    where: { status: 'pending', OR: [{ nextTryAt: null }, { nextTryAt: { lte: new Date() } }] },
    // Newest first: a large backlog (e.g. an archive import) must not hold today's articles back for days.
    orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
    take: limit,
  });

  let success = 0;
  let failed = 0;
  const errors: Array<{ title: string; error: string }> = [];

  const save = async (id: number, c: Extracted, fromFeed: boolean) => {
    const data = { cleanHtml: c.cleanHtml, plainText: c.plainText, leadImage: c.leadImage, author: c.author, wordCount: c.wordCount, fromFeed };
    await prisma.articleContent.upsert({ where: { articleId: id }, update: data, create: { articleId: id, ...data } });
    await prisma.article.update({ where: { id }, data: { status: 'extracted', nextTryAt: null } });
  };

  for (const article of articles) {
    try {
      await save(article.id, await readPage(article.canonicalUrl), false);
      success++;
    } catch (err) {
      const problem = err instanceof PageProblem ? err : new PageProblem(err instanceof Error ? err.message : 'Unknown error', false);
      const attempts = article.attempts + 1;
      if (problem.retry && attempts < MAX_TRIES) {
        await prisma.article.update({ where: { id: article.id }, data: { attempts, nextTryAt: new Date(Date.now() + retryDelayMs(attempts)) } });
      } else {
        // The page can't be read: the feed's own copy, when it is more than a teaser, beats leaving the article out.
        const feed = article.feedHtml ? clean(article.feedHtml, article.canonicalUrl) : null;
        if (feed && feed.wordCount >= MIN_FEED_WORDS) {
          await save(article.id, { ...feed, author: null }, true);
          success++;
        } else {
          await prisma.article.update({ where: { id: article.id }, data: { status: 'fetch_failed', attempts } });
          failed++;
        }
      }
      errors.push({ title: article.title, error: problem.message });
      if (logErrors) console.log(`  ✗ ${article.title}: ${problem.message}`);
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
