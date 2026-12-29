import { createHash } from 'node:crypto';
import Parser from 'rss-parser';
import { JSDOM } from 'jsdom';
import { Readability } from '@mozilla/readability';
import sanitizeHtml from 'sanitize-html';
import { prisma } from '../lib/prisma.js';
import { isMediumHost, MEDIUM_PUBLICATION_HOSTS, mediumUrl, MediumProblem, readMediumPage } from './medium.js';
import type { PrismaClient } from '@prisma/client';
import { canonicalCapturedUrl, renderCapturedArticle } from './captured-article.js';
import { linksInMarkdown } from './markdown-list.js';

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
    'img', 'figure', 'figcaption', 'sup', 'sub', 'del', 'kbd', 'samp',
    'table', 'caption', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
    'div', 'span',
  ],
  allowedAttributes: {
    a: ['href', 'title', 'target', 'rel'],
    img: ['src', 'alt', 'title', 'width', 'height'],
    th: ['colspan', 'rowspan'], td: ['colspan', 'rowspan'], ol: ['start'],
    '*': ['class'],
  },
  allowedSchemes: ['http', 'https', 'data'],
  allowedSchemesByTag: { a: ['http', 'https', 'mailto'] },
  allowProtocolRelative: false,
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

// ready: the entry's own text is the article (an article list); it is saved as read, not queued to fetch its page.
type FeedEntry = { guid: string; title: string; url: string; publishedAt: string | null; feedHtml?: string | null; ready?: boolean };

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

const escapeHtml = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * An article list: JSON like { "articles": [{ "title", "url", "date", "category", "description" }] }, such as a
 * curated GitHub repo. The links stay on their own sites (often ones that don't serve readers, like X); each article
 * shows what the list says about it, with a button to read it there, and its full text can be pasted in.
 */
async function articleListEntries(source: { feedUrl: string }): Promise<FeedEntry[]> {
  const res = await fetch(source.feedUrl, { headers: { 'User-Agent': 'CleanReader/1.0 (RSS Feed Reader)', Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`Article list: HTTP ${res.status}`);
  const data = (await res.json().catch(() => null)) as { articles?: unknown } | null;
  if (!data || !Array.isArray(data.articles)) throw new Error('Not an article list: expected { "articles": [...] }');
  const entries: FeedEntry[] = [];
  for (const item of data.articles as Record<string, unknown>[]) {
    const text = (k: string) => (typeof item?.[k] === 'string' ? (item[k] as string).trim() : '');
    let url: URL;
    try {
      url = new URL(text('url'));
    } catch {
      continue;
    }
    if (!text('title') || (url.protocol !== 'https:' && url.protocol !== 'http:')) continue;
    const date = Date.parse(text('date'));
    const html = [text('category') && `<p><strong>${escapeHtml(text('category'))}</strong></p>`, text('description') && `<p>${escapeHtml(text('description'))}</p>`].filter(Boolean).join('');
    entries.push({ guid: url.href, title: text('title').slice(0, 500), url: url.href, publishedAt: new Date(Number.isNaN(date) ? Date.now() : date).toISOString(), feedHtml: html || null, ready: true });
  }
  return entries;
}

/** A markdown list of links (github.com/danluu/post-mortems); the feed address's #anchor picks one heading. */
async function markdownListEntries(source: { feedUrl: string }): Promise<FeedEntry[]> {
  const url = new URL(source.feedUrl);
  const heading = decodeURIComponent(url.hash.slice(1));
  url.hash = '';
  const res = await fetch(url.href, { headers: { 'User-Agent': 'CleanReader/1.0 (RSS Feed Reader)' }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`Markdown list: HTTP ${res.status}`);
  const links = linksInMarkdown(await res.text(), heading);
  if (!links.length) throw new Error(`Markdown list: no links${heading ? ` under #${heading}` : ''}`);
  return links.map((l) => ({ guid: l.url, title: l.title, url: l.url, publishedAt: l.publishedAt, feedHtml: `<p>${escapeHtml(l.description)}</p>` }));
}

async function feedEntries(source: { id: number; feedUrl: string; type: string }): Promise<FeedEntry[]> {
  if (source.type === 'article-list') return articleListEntries(source);
  if (source.type === 'markdown-list') return markdownListEntries(source);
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
    if (new Date(edition.publishedAt!).getTime() < since) continue;
    if (new URL(edition.url).hostname !== 'tdd.cat') throw new Error(`Edition link outside tdd.cat: ${edition.url}`);
    // The signal also bounds reading the body, so one stalled page can't hold up the shared refresh.
    const res = await fetch(edition.url, { headers: FETCH_HEADERS, signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`Edition ${edition.url}: HTTP ${res.status}`);
    stories.push(...parseTddEdition(await res.text(), edition.publishedAt!));
  }
  return stories;
}

export interface FetchResult {
  added: number;
  failed: number;
  errors: Array<{ source: string; error: string }>;
}

export async function fetchAllFeeds(logErrors = false): Promise<FetchResult> {
  const sources = await prisma.source.findMany({ where: { type: { not: 'manual' } } });
  let added = 0;
  let failed = 0;
  const errors: Array<{ source: string; error: string }> = [];

  for (const source of sources) {
    try {
      for (const { guid, title, url, publishedAt, feedHtml = null, ready = false } of await feedEntries(source)) {
        try {
          const own = ready ? clean(feedHtml ?? '', url) : null;
          await prisma.article.create({
            data: {
              sourceId: source.id,
              guid,
              title,
              canonicalUrl: url,
              publishedAt: publishedAt ? new Date(publishedAt) : null,
              status: own ? 'extracted' : 'pending',
              feedHtml,
              ...(own && { content: { create: { ...own, author: null, fromFeed: true } } }),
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

function isMediumArticle(url: string): boolean {
  try { return isMediumHost(new URL(url).hostname); } catch { return false; }
}

/** A page's readable article, and its title when the page has one. */
export async function readPage(url: string): Promise<Extracted & { title?: string }> {
  if (isMediumArticle(url)) {
    try {
      const parsed = await readMediumPage(url);
      const content = clean(parsed.content, parsed.canonical);
      if (content.wordCount < MIN_WORDS) throw new MediumProblem('Medium article is incomplete.');
      return { ...content, author: parsed.author, title: parsed.title };
    } catch (err) {
      throw new PageProblem(err instanceof MediumProblem ? err.message : 'Medium request failed', err instanceof MediumProblem && err.retry);
    }
  }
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
  let parsed: { content?: string | null; byline?: string | null; title?: string | null } | null;
  try {
    parsed = new Readability(new JSDOM(html, { url }).window.document, { charThreshold: 100 }).parse();
  } catch {
    throw new PageProblem('Failed to parse HTML', false);
  }
  if (!parsed?.content) throw new PageProblem('No content extracted by Readability', false);
  const content = clean(parsed.content, url);
  if (content.wordCount < MIN_WORDS) throw new PageProblem(`Content too short (${content.wordCount} words)`, false);
  return { ...content, author: parsed.byline ?? null, title: parsed.title || undefined };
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

/** Text the owner pasted (copied from a page they can read), as an article: blank lines make paragraphs; never HTML. */
export function pastedContent(text: string, url: string): Omit<Extracted, 'author'> {
  const paragraphs = text.trim().split(/\n\s*\n/).map((t) => '<p>' + escapeHtml(t.trim()).replace(/\n/g, '<br>') + '</p>').join('');
  return clean(paragraphs, url);
}

/** A formatted paste (the clipboard's HTML): headings, lists, code and links kept; scripts, styles and unsafe links removed. */
export function pastedHtmlContent(html: string, url: string): Omit<Extracted, 'author'> {
  return clean(renderCapturedArticle(html, url), url);
}

export const PASTE_MIN_WORDS = MIN_WORDS;

/** Manual saves are private to the single configured owner; no publisher tokens are stored. */
export async function importMediumArticle(input: { url?: string; title?: string; text?: string; html?: string; author?: string }, db: PrismaClient = prisma, read = readMediumPage) {
  const initial = mediumUrl(input.url ?? '');
  const guid = 'medium-manual:' + initial.id;
  if (input.text?.trim() && input.html?.trim()) throw new MediumProblem('Choose text or formatted capture, not both.');
  if (!input.text?.trim() && !input.html?.trim()) {
    const existing = await db.article.findUnique({ where: { guid }, select: { id: true } });
    if (existing) return existing;
  }
  let title: string, canonical: string, author: string | null, content: Omit<Extracted, 'author'>;
  if (input.html?.trim()) {
    if (!input.title?.trim()) throw new MediumProblem('Captured article needs a title.');
    title = input.title.trim(); canonical = initial.canonical; author = input.author?.trim().slice(0, 200) || null;
    content = clean(renderCapturedArticle(input.html, canonical), canonical);
  } else if (input.text?.trim()) {
    if (!input.title?.trim()) throw new MediumProblem('Enter a title for your pasted article.');
    if (input.text.length > 500_000) throw new MediumProblem('Pasted text is too long.');
    title = input.title.trim(); canonical = initial.canonical; author = null;
    content = pastedContent(input.text, canonical);
  } else {
    const parsed = await read(initial.url.href);
    title = parsed.title; canonical = parsed.canonical; author = parsed.author;
    content = clean(parsed.content, canonical);
    if (parsed.id !== initial.id) throw new MediumProblem('Medium returned a different story.');
  }
  if (content.wordCount < MIN_WORDS) throw new MediumProblem('Not enough article text to save.');
  const saved = await db.$transaction(async tx => {
    const source = await tx.source.upsert({ where: { feedUrl: 'manual:medium' }, update: {}, create: { type: 'manual', feedUrl: 'manual:medium', title: 'Medium · Saved articles' } });
    if (source.type !== 'manual') throw new MediumProblem('Saved article source is not configured correctly.');
    const article = await tx.article.upsert({ where: { guid },
      create: { guid, sourceId: source.id, title, canonicalUrl: canonical, publishedAt: new Date(), status: 'extracted' },
      update: { title, canonicalUrl: canonical, status: 'extracted' } });
    const data = { ...content, author, fromFeed: false };
    await tx.articleContent.upsert({ where: { articleId: article.id }, create: { articleId: article.id, ...data }, update: data });
    return article;
  });
  return { id: saved.id };
}

// User-initiated visible browser capture from an independently opened author copy.
 // Never fetch the supplied URL; never convert a search snippet into an article.
export async function importCapturedPublicArticle(input: {url: string; title: string; html: string; author?: string}, db: PrismaClient = prisma) {
  const canonical = canonicalCapturedUrl(input.url);
  if (isMediumHost(new URL(canonical).hostname)) return importMediumArticle(input, db);
  const title = input.title.trim();
  if (!title) throw new MediumProblem('Captured article needs a title.');
  const content = clean(renderCapturedArticle(input.html, canonical), canonical);
  if (content.wordCount < MIN_WORDS) throw new MediumProblem('Not enough article text to save.');
  const guid = 'public-capture:' + createHash('sha256').update(canonical).digest('hex');
  const author = input.author?.trim().slice(0,200) || null;
  const saved = await db.$transaction(async tx => {
    const source = await tx.source.upsert({where:{feedUrl:'manual:public-capture'},update:{},create:{type:'manual',feedUrl:'manual:public-capture',title:'Saved public articles'}});
    if (source.type !== 'manual') throw new MediumProblem('Saved article source is not configured correctly.');
    const article = await tx.article.upsert({where:{guid},create:{guid,sourceId:source.id,title,canonicalUrl:canonical,publishedAt:new Date(),status:'extracted'},update:{title,canonicalUrl:canonical,status:'extracted'}});
    const data = {...content,author,fromFeed:false};
    await tx.articleContent.upsert({where:{articleId:article.id},create:{articleId:article.id,...data},update:data});
    return article;
  });
  return {id:saved.id};
}

export async function retryMediumArticles(db: PrismaClient = prisma) {
  const candidates = await db.article.findMany({ where: { status: { in: ['fetch_failed', 'extract_failed'] }, OR: ['medium.com', ...MEDIUM_PUBLICATION_HOSTS].map(host => ({ canonicalUrl: { contains: host } })) }, select: { id: true, canonicalUrl: true }, orderBy: { publishedAt: 'desc' } });
  const ids: number[] = [];
  for (const r of candidates) {
    try { mediumUrl(r.canonicalUrl); ids.push(r.id); } catch { /* not a supported Medium story */ }
    if (ids.length >= 100) break;
  }
  const result = await db.article.updateMany({ where: { id: { in: ids }, status: { in: ['fetch_failed', 'extract_failed'] } }, data: { status: 'pending', attempts: 0, nextTryAt: null } });
  return { queued: result.count };
}
