import { sqliteWrite } from '../lib/sqlite-write.js';
import { boundedEngineeringFeed } from '../sources/engineering-2026.js';
import { maintenance, type MaintenanceQueue } from '../lib/maintenance.js';
import { createHash } from 'node:crypto';
import { articleLanguage } from '../articles/language.js';
import Parser from 'rss-parser';
import { JSDOM } from 'jsdom';
import { Readability } from '@mozilla/readability';
import sanitizeHtml from 'sanitize-html';
import { prisma } from '../lib/prisma.js';
import { isMediumHost, MEDIUM_PUBLICATION_HOSTS, mediumUrl, MediumProblem, readMediumPage } from './medium.js';
import type { PrismaClient, Source } from '@prisma/client';
import { canonicalCapturedUrl, renderCapturedArticle } from './captured-article.js';
import { articleMedia, attachTranscript, decodeMedia, encodeMedia, enclosureLinks, fileKind, mediaFromDocument, mediaFromHtml, mediaUrl, mergeMedia, type MediaLink } from './article-media.js';
import { backfillStackPodcastEpisodes, isStackOverflowBlog, mergeStackPodcastMedia, stackPodcastCatalog, withStackPodcast } from './stackoverflow-podcasts.js';
import { linksInMarkdown } from './markdown-list.js';
import { scaleEngineerEntries } from './scale-engineer.js';
import { publicFetch, PublicFetchProblem, PUBLIC_FEED_BYTES } from './public-fetch.js';

export const feedParser = new Parser({
  customFields: { item: [
    ['enclosure', 'rawEnclosures', { keepArray: true }],
    ['link', 'rawLinks', { keepArray: true }],
    ['media:content', 'rawMediaContent', { keepArray: true }],
    ['podcast:transcript', 'rawTranscripts', { keepArray: true }],
  ] },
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
type FeedEntry = { guid: string; title: string; url: string; publishedAt: string | null; feedHtml?: string | null; ready?: boolean; mediaLinks?: MediaLink[] };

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
async function articleListEntries(source: { feedUrl: string }, get: typeof publicFetch): Promise<FeedEntry[]> {
  const res = await get(source.feedUrl, { headers: { 'User-Agent': 'CleanReader/1.0 (RSS Feed Reader)', Accept: 'application/json' }, signal: AbortSignal.timeout(15000) }, PUBLIC_FEED_BYTES);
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
async function markdownListEntries(source: { feedUrl: string }, get: typeof publicFetch): Promise<FeedEntry[]> {
  const url = new URL(source.feedUrl);
  const heading = decodeURIComponent(url.hash.slice(1));
  url.hash = '';
  const res = await get(url.href, { headers: { 'User-Agent': 'CleanReader/1.0 (RSS Feed Reader)' }, signal: AbortSignal.timeout(15000) }, PUBLIC_FEED_BYTES);
  if (!res.ok) throw new Error(`Markdown list: HTTP ${res.status}`);
  const links = linksInMarkdown(await res.text(), heading);
  if (!links.length) throw new Error(`Markdown list: no links${heading ? ` under #${heading}` : ''}`);
  return links.map((l) => ({ guid: l.url, title: l.title, url: l.url, publishedAt: l.publishedAt, feedHtml: `<p>${escapeHtml(l.description)}</p>` }));
}

/** Parse a single RSS/Atom item. Never queue an enclosure itself for article extraction. */
export function rssEntry(item: Record<string, unknown>, feedUrl: string): FeedEntry | null {
  const enclosure = attachTranscript(item,enclosureLinks(item,feedUrl),feedUrl);
  const web = typeof item.link === 'string' ? item.link : typeof item.url === 'string' ? item.url : '';
  const url = web || enclosure[0]?.url;
  if (!url) return null;
  const guid = item.guid || web || item.id || url; // preserve the existing Atom/RSS deduplication key
  if (typeof guid !== 'string' || !guid) return null;
  const feedHtml = feedItemHtml(item);
  const parsed = mediaUrl(url, feedUrl);
  const directKind = parsed && fileKind(parsed);
  const mediaLinks = mergeMedia(enclosure, mediaFromHtml(feedHtml, web || feedUrl), directKind && parsed ? [{url:parsed.href,kind:directKind,label:directKind==='audio'?'Episode audio':'Video episode'}] : []);
  // Also recognise forbidden/signed enclosure destinations before the public-link filter:
  // a media URL rejected for display must not get queued as an article fetch instead.
  let pathMedia = false;
  try { pathMedia = Boolean(fileKind(new URL(url, feedUrl))); } catch { /* original feed rules */ }
  const enclosureFields = [item.enclosure, ...[item.rawEnclosures, item.rawLinks, item.rawMediaContent].flatMap(v=>Array.isArray(v)?v.slice(0,24).map(x=>x?.$):[])];
  const declared = enclosureFields.some(a=>a && typeof a==='object' && (a.url===web || (a.rel==='enclosure' && a.href===web)));
  const direct = !web || pathMedia || declared || Boolean(parsed && enclosure.some(m => m.url === parsed.href));
  if (direct && (!parsed || !mediaLinks.length)) return null;
  return { guid, title: typeof item.title === 'string' && item.title ? item.title : 'Untitled',
    url: direct ? parsed!.href : url, publishedAt: typeof item.pubDate === 'string' ? item.pubDate : typeof item.isoDate === 'string' ? item.isoDate : new Date().toISOString(),
    feedHtml, mediaLinks, ...(direct && { ready: true }) };
}

export async function feedEntries(source: { id: number; feedUrl: string; type: string }, get: typeof publicFetch = publicFetch): Promise<FeedEntry[]> {
  if (source.type === 'scale-engineer') return scaleEngineerEntries(source.feedUrl);
  if (source.type === 'article-list') return articleListEntries(source,get);
  if (source.type === 'markdown-list') return markdownListEntries(source,get);
  const response=await get(source.feedUrl,{headers:{'User-Agent':'CleanReader/1.0 (RSS Feed Reader)',Accept:'application/rss+xml, application/atom+xml, application/xml, text/xml'},signal:AbortSignal.timeout(15000)},PUBLIC_FEED_BYTES);
  if(!response.ok)throw new Error(`Feed: HTTP ${response.status}`);
  const feed = await feedParser.parseString(await response.text()).catch(()=>{throw new Error('Invalid RSS/Atom feed');});
  const entries = feed.items.flatMap(item => {
    const entry = rssEntry({ ...item }, source.feedUrl);
    return entry ? [entry] : [];
  });

  if (isStackOverflowBlog(source.feedUrl)) {
    // Supplement the blog's article feed from its official podcast feed. This
    // refreshes existing article metadata and adds matching enclosure links to
    // new feed entries without creating a second article or reading any audio.
    try {
      const episodes=await stackPodcastCatalog.get();
      if(episodes.length){
        await backfillStackPodcastEpisodes(prisma,source.id,episodes);
        for(const edition of entries)edition.mediaLinks=withStackPodcast(edition,episodes);
      }
    }catch{ /* keep ordinary blog ingestion working if optional metadata is unavailable */ }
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
    if (new URL(edition.url).hostname !== 'tdd.cat') throw new Error('Edition link outside tdd.cat');
    // The signal also bounds reading the body, so one stalled page can't hold up the shared refresh.
    const res = await get(edition.url, { headers: FETCH_HEADERS, signal: AbortSignal.timeout(15000), redirect:'error' });
    if (!res.ok) throw new Error(`Edition: HTTP ${res.status}`);
    stories.push(...parseTddEdition(await res.text(), edition.publishedAt!));
  }
  return stories;
}

export interface FetchResult {
  added: number;
  failed: number;
  errors: Array<{ source: string; error: string }>;
}

/** Fixed diagnostics only: never persist a publisher URL, authorization value, parser body or Prisma error. */
export function feedFailure(error: unknown): string {
  const msg=error instanceof Error?error.message:'';
  const http=/^(?:Feed|Article list|Markdown list|Edition): HTTP ([1-5][0-9]{2})$/.exec(msg);
  if(http){
    const code=Number(http[1]);
    if(code===429)return 'Publisher rate limited the request (HTTP 429).';
    if(code===401||code===403)return 'Publisher refused access (HTTP '+code+').';
    if(code===404||code===410)return 'Feed address no longer available (HTTP '+code+').';
    return 'Publisher returned HTTP '+code+'.';
  }
  if(error instanceof PublicFetchProblem){
    if(/timed out|timeout/i.test(msg))return 'Publisher request timed out.';
    if(/unsafe|downgrade|unsupported publisher request|direct media/i.test(msg))return 'Publisher address or redirect blocked by safety checks.';
    if(/too large/i.test(msg))return 'Publisher response exceeded the size limit.';
    if(/DNS/i.test(msg))return 'Publisher DNS lookup failed.';
    if(/redirect/i.test(msg))return 'Publisher redirect could not be followed safely.';
    return 'Publisher connection or response failed.';
  }
  if(error instanceof Error && ['TimeoutError','AbortError'].includes(error.name))return 'Publisher request timed out.';
  if(msg.startsWith('Not an article list:'))return 'Publisher response is not a valid article list.';
  if(/^(?:Invalid RSS\/Atom feed|Markdown list: no links|No stories found in edition page|No verified Scale Engineer blog entries|Invalid Scale Engineer index response)/.test(msg))return 'Publisher response is no longer in the expected feed format.';
  if (/^P[0-9]{4}$/.test(String((error as {code?:unknown}|null)?.code??'')))return 'Could not save feed entries.';
  return 'Could not read or save this feed.';
}

/** One existing source only. Retain the last good timestamp on errors and count even partial inserts honestly. */
async function ingestSource(db: PrismaClient, source:Source, readEntries:typeof feedEntries, now:()=>Date):Promise<{added:number;error?:string}> {
  let added=0;
  const attempt=new Date(Math.max(now().getTime(),(source.lastAttemptAt?.getTime()??0)+1));
  const claimed=await sqliteWrite(db, tx => tx.source.updateMany({where:{id:source.id,type:{not:'manual'},lastAttemptAt:source.lastAttemptAt},data:{lastAttemptAt:attempt,lastFetchOutcome:'running',lastFetchFailure:null,lastAddedCount:null}}));
  if(!claimed.count)return {added};
  try {
      for (const { guid, title, url, publishedAt, feedHtml = null, ready = false, mediaLinks = [] } of boundedEngineeringFeed(source.section,await readEntries(source))) {
        try {
          const own = ready ? clean(feedHtml ?? '', url) : null;
          const feedMediaLinks = encodeMedia(mediaLinks);
          const language=own ? articleLanguage(title, own.plainText) : null;
          await sqliteWrite(db, tx => tx.article.create({
            data: {
              sourceId: source.id,
              guid,
              title,
              canonicalUrl: url,
              publishedAt: publishedAt ? new Date(publishedAt) : null,
              status: own ? 'extracted' : 'pending',
              language,
              feedHtml,
              feedMediaLinks,
              ...(own && { content: { create: { ...own, author: null, fromFeed: true } } }),
            },
          }));
          added++;
        } catch (err) {
          // Only a duplicate guid is expected; anything else fails this source so it is reported and retried next run.
          if ((err as { code?: string }).code !== 'P2002') throw err;
          // Articles saved before feed copies were kept get one, while the feed still lists them.
          if (feedHtml) await sqliteWrite(db, tx => tx.article.updateMany({ where: { guid, sourceId: source.id, canonicalUrl: url, feedHtml: null }, data: { feedHtml } }));
          const feedMediaLinks = encodeMedia(mediaLinks);
          if (feedMediaLinks) {
            if(isStackOverflowBlog(source.feedUrl)){
              const existing=await db.article.findFirst({where:{guid,sourceId:source.id,canonicalUrl:url},select:{id:true,feedMediaLinks:true}});
              if(existing){
                const merged=encodeMedia(mergeStackPodcastMedia(decodeMedia(existing.feedMediaLinks),mediaLinks));
                if(merged!==existing.feedMediaLinks)await sqliteWrite(db, tx => tx.article.updateMany({where:{id:existing.id,feedMediaLinks:existing.feedMediaLinks},data:{feedMediaLinks:merged}}));
              }
            }else await sqliteWrite(db, tx => tx.article.updateMany({ where: { guid, sourceId: source.id, canonicalUrl: url }, data: { feedMediaLinks } }));
            // Revive previously failed podcast-only items using only their stored feed metadata.
            const old = await db.article.findFirst({ where: { guid, sourceId: source.id, canonicalUrl: url, status: { in: ready ? ['pending','fetch_failed','extract_failed'] : ['fetch_failed','extract_failed'] } }, include: { content: true } });
            if (old && !old.content) {
              const fromFeed = clean(old.feedHtml ?? feedHtml ?? '', url);
              const language=articleLanguage(old.title, fromFeed.plainText);
              await db.$transaction(async tx => {
                // Recheck state: do not race with a user's text import or overwrite existing content.
                const revived = await tx.article.updateMany({ where: { id: old.id, status: { in: ready ? ['pending','fetch_failed','extract_failed'] : ['fetch_failed','extract_failed'] }, content: { is: null } }, data: { status: 'extracted', nextTryAt: null, language } });
                if (revived.count) await tx.articleContent.create({ data: { articleId: old.id, ...fromFeed, author: null, fromFeed: true } });
              });
            }
          }
        }
      }

    await sqliteWrite(db, tx => tx.source.updateMany({where:{id:source.id,lastAttemptAt:attempt},data:{lastFetchedAt:now(),lastFetchOutcome:'success',lastFetchFailure:null,lastAddedCount:added}}));
    return {added};
  }catch(error){
    const failure=feedFailure(error);
    await sqliteWrite(db, tx => tx.source.updateMany({where:{id:source.id,lastAttemptAt:attempt},data:{lastFetchOutcome:'failure',lastFetchFailure:failure,lastAddedCount:added}}));
    return {added,error:failure};
  }
}

export const SOURCE_RETRY_MS=60_000;
export type RefreshAdmission={kind:'accepted'}|{kind:'busy'}|{kind:'missing'}|{kind:'manual'}|{kind:'cooldown';retryAfterMs:number};

/** The production scheduler, startup refresh and owner-initiated retry share one bounded job slot.
 * A request carries only the persisted source ID; the existing SSRF-safe ingestion path is unchanged. */
export class FeedRefreshCoordinator {
  private busy=false;
  private activeId:number|null=null;
  constructor(private readonly db:PrismaClient,private readonly readEntries=feedEntries,private readonly now=()=>new Date(),private readonly queue?:MaintenanceQueue){}
  status(){return {busy:this.busy,activeId:this.activeId};}
  private release(){this.activeId=null;this.busy=false;}
  async all(logErrors=false,readEntries=this.readEntries):Promise<FetchResult>{
    if(this.busy){if(logErrors)console.log('[Feeds] Refresh already running; skipped.');return {added:0,failed:0,errors:[]};}
    this.busy=true;
    const result:FetchResult={added:0,failed:0,errors:[]};
    try{
      const sources=await this.db.source.findMany({where:{type:{not:'manual'}}});
      for(const source of sources){
        this.activeId=source.id;
        try {
          const one=await ingestSource(this.db,source,readEntries,this.now);
          result.added+=one.added;
          if(one.error){result.failed++;result.errors.push({source:source.title,error:one.error});if(logErrors)console.log('[Feeds] Source check failed: '+one.error);}
        }catch{result.failed++;result.errors.push({source:source.title,error:'Could not record feed check.'});}
      }
      return result;
    }finally{this.release();}
  }
  async enqueue(id:number):Promise<RefreshAdmission>{
    if(this.busy)return {kind:'busy'};
    const unlock=this.queue?.tryAcquire();
    if(this.queue && !unlock)return {kind:'busy'};
    this.busy=true;
    let launched=false;
    try{
      const source=await this.db.source.findUnique({where:{id}});
      if(!source)return {kind:'missing'};
      if(source.type==='manual')return {kind:'manual'};
      const elapsed=source.lastAttemptAt?this.now().getTime()-source.lastAttemptAt.getTime():Infinity;
      if(elapsed<SOURCE_RETRY_MS)return {kind:'cooldown',retryAfterMs:SOURCE_RETRY_MS-Math.max(0,elapsed)};
      this.activeId=id;launched=true;
      void ingestSource(this.db,source,this.readEntries,this.now)
        .catch(()=>{console.warn('[Feeds] Could not record manual feed check.');}).finally(()=>{this.release();unlock?.();});
      return {kind:'accepted'};
    }finally{if(!launched){this.release();unlock?.();}}
  }
}
export const feedRefresh=new FeedRefreshCoordinator(prisma,feedEntries,()=>new Date(),maintenance);
export const fetchAllFeeds=(logErrors=false,readEntries=feedEntries)=>feedRefresh.all(logErrors,readEntries);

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

type Extracted = { cleanHtml: string; plainText: string; leadImage: string | null; author: string | null; wordCount: number; mediaLinks?: string | null };

/** Clean, safe HTML with absolute links, and its text. */
function clean(html: string, url: string): Omit<Extracted, 'author'> {
  const mediaLinks = encodeMedia(mediaFromHtml(html, url));
  const cleanHtml = sanitizeHtml(fixRelativeUrls(html, url), SANITIZE_OPTIONS);
  const doc = new JSDOM(cleanHtml).window.document;
  const plainText = doc.body.textContent || '';
  const wordCount = plainText.trim().split(/\s+/).filter((w) => w.length > 0).length;
  return { cleanHtml, plainText, leadImage: doc.querySelector('img[src]')?.getAttribute('src') ?? null, wordCount, ...(mediaLinks ? { mediaLinks } : {}) };
}

function isMediumArticle(url: string): boolean {
  try { return isMediumHost(new URL(url).hostname); } catch { return false; }
}

/** A page's readable article, and its title when the page has one. */
export async function readPage(url: string, get: typeof publicFetch = publicFetch): Promise<Extracted & { title?: string }> {
  const direct = mediaUrl(url);
  const kind = direct && fileKind(direct);
  let rawMedia = false;
  try { rawMedia = Boolean(fileKind(new URL(url))); } catch { /* normal page validation */ }
  if (rawMedia && !direct) throw new PageProblem('Media URL is not a public link', false);
  if (direct && kind) {
    return { ...clean('', url), author: null, mediaLinks: encodeMedia([{url:direct.href,kind,label:kind==='audio'?'Episode audio':'Video episode'}]) };
  }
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
    response = await get(url, { headers: FETCH_HEADERS, redirect: 'follow', signal: AbortSignal.timeout(15000) });
  } catch (err) {
    throw new PageProblem(err instanceof PublicFetchProblem ? err.message : 'Publisher fetch failed', err instanceof PublicFetchProblem ? err.retry : true);
  }
  if (!response.ok) throw new PageProblem(`HTTP ${response.status}`, response.status === 408 || response.status === 429 || response.status >= 500);
  // An extensionless media URL may advertise its type only in the response. Cancel the body, never stream it through Reader.
  if (/^(?:audio|video)\//i.test(response.headers.get('content-type') || '')) {
    await response.body?.cancel().catch(() => {});
    const media = mediaUrl(response.url || url);
    if (!media) throw new PageProblem('Media URL is not a public link', false);
    const kind = /^audio\//i.test(response.headers.get('content-type') || '') ? 'audio' : 'video';
    return { ...clean('', url), author: null, mediaLinks:encodeMedia([{url:media.href,kind,label:kind==='audio'?'Episode audio':'Video episode'}]) };
  }
  const html = await response.text().catch(() => {
    throw new PageProblem('Failed to read response body', true);
  });
  if (!html) throw new PageProblem('Response too short or empty', false);
  let parsed: { content?: string | null; byline?: string | null; title?: string | null } | null;
  let media: MediaLink[] = [];
  let pageTitle = '';
  const base = response.url || url;
  try {
    const dom = new JSDOM(html, { url: base });
    try {
      pageTitle = dom.window.document.title;
      media = mediaFromDocument(dom.window.document, base);
      parsed = new Readability(dom.window.document, { charThreshold: 100 }).parse();
    } finally { dom.window.close(); }
  } catch {
    throw new PageProblem('Failed to parse HTML', false);
  }
  if (!parsed?.content && !media.length) throw new PageProblem('No content extracted by Readability', false);
  const content = clean(parsed?.content || '', base);
  content.mediaLinks = encodeMedia(mergeMedia(media, decodeMedia(content.mediaLinks)));
  if (content.wordCount < MIN_WORDS && !content.mediaLinks) throw new PageProblem(`Content too short (${content.wordCount} words)`, false);
  return { ...content, author: parsed?.byline ?? null, title: parsed?.title || pageTitle || undefined };
}

/** The fullest text a feed item carries (rss-parser item), kept as the article's fallback. */
export function feedItemHtml(item: Record<string, unknown>): string | null {
  for (const key of ['content:encoded', 'content', 'summary', 'contentSnippet']) {
    const v = item[key];
    if (typeof v === 'string' && v.trim()) return v;
  }
  return null;
}

export async function extractPendingArticles(limit = 20, delayMs = 300, logErrors = false, read: typeof readPage = readPage): Promise<{ success: number; failed: number; errors: Array<{ title: string; error: string }> }> {
  const articles = await prisma.article.findMany({
    where: { status: 'pending', OR: [{ nextTryAt: null }, { nextTryAt: { lte: new Date() } }] },
    // Newest first: a large backlog (e.g. an archive import) must not hold today's articles back for days.
    // Undated ones (e.g. postmortem lists) go first, or they would wait behind every dated article forever.
    orderBy: [{ publishedAt: { sort: 'desc', nulls: 'first' } }, { createdAt: 'desc' }],
    take: limit,
  });

  let success = 0;
  let failed = 0;
  const errors: Array<{ title: string; error: string }> = [];

  const save = async (id: number, title: string, c: Extracted, fromFeed: boolean) => {
    const data = { cleanHtml: c.cleanHtml, plainText: c.plainText, leadImage: c.leadImage, author: c.author, wordCount: c.wordCount, mediaLinks: c.mediaLinks ?? null, fromFeed };
    const language=articleLanguage(title,c.plainText);
    await sqliteWrite(prisma, async tx => {
      await tx.articleContent.upsert({ where: { articleId: id }, update: data, create: { articleId: id, ...data } });
      await tx.article.update({ where: { id }, data: { status: 'extracted', nextTryAt: null, language } });
    });
  };

  for (const article of articles) {
    try {
      const target = mediaUrl(article.canonicalUrl);
      const known = decodeMedia(article.feedMediaLinks);
      if (target && known.some(m => m.url === target.href)) {
        await save(article.id, article.title, { ...clean(article.feedHtml ?? '', article.canonicalUrl), author: null }, true);
      } else await save(article.id, article.title, await read(article.canonicalUrl), false);
      success++;
    } catch (err) {
      // A database write failure is not a failed publisher fetch. Leave the
      // pending article eligible for the next extraction instead of mutating
      // status/attempts to a permanent page failure after a busy COMMIT.
      if (/^P[0-9]{4}$/.test(String((err as {code?:unknown}|null)?.code??''))) throw err;
      const problem = err instanceof PageProblem ? err : new PageProblem(err instanceof Error ? err.message : 'Unknown error', false);
      const attempts = article.attempts + 1;
      if (problem.retry && attempts < MAX_TRIES) {
        await prisma.article.update({ where: { id: article.id }, data: { attempts, nextTryAt: new Date(Date.now() + retryDelayMs(attempts)) } });
      } else {
        // The page can't be read: the feed's own copy, when it is more than a teaser, beats leaving the article out.
        const feed = article.feedHtml ? clean(article.feedHtml, article.canonicalUrl) : null;
        const media = articleMedia(article);
        if ((feed && feed.wordCount >= MIN_FEED_WORDS) || media.length) {
          await save(article.id, article.title, { ...(feed ?? clean('', article.canonicalUrl)), author: null }, true);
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
  const result = await sqliteWrite(db, tx => tx.article.updateMany({ where: { id: { in: ids }, status: { in: ['fetch_failed', 'extract_failed'] } }, data: { status: 'pending', attempts: 0, nextTryAt: null } }));
  return { queued: result.count };
}
