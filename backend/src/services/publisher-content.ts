import Parser from 'rss-parser';
import { pageDetails, type PageDetails } from './page-details.js';
import { JSDOM } from 'jsdom';
import { Readability } from '@mozilla/readability';
import sanitizeHtml from 'sanitize-html';
import { isMediumHost, MediumProblem, readMediumPage } from './medium.js';
import { attachTranscript, decodeMedia, encodeMedia, enclosureLinks, fileKind, mediaFromDocument, mediaFromHtml, mediaUrl, mergeMedia, type MediaLink } from './article-media.js';
import { publicFetch, PublicFetchProblem } from './public-fetch.js';
import {boundedEngineeringFeed} from '../sources/engineering-2026.js';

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

export const FETCH_HEADERS = {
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
    'details', 'summary', 'dl', 'dt', 'dd', 'mark', 'small', 'abbr', 'cite', 'q', 'time',
  ],
  allowedAttributes: {
    a: ['href', 'title', 'target', 'rel'],
    img: ['src', 'alt', 'title', 'width', 'height'],
    th: ['colspan', 'rowspan'], td: ['colspan', 'rowspan'], ol: ['start'], abbr: ['title'], time: ['datetime'],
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
  try {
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
  } finally { dom.window.close(); }
}

export type FeedEntry = { guid: string; title: string; url: string; publishedAt: string | null; feedHtml?: string | null; ready?: boolean; mediaLinks?: MediaLink[] };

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

export const MIN_WORDS = 50; // less than this from a page is a teaser, cookie notice or error page, not the article


/** A page fetch failure; `retry` when it may work later (network error, timeout, 408, 429, 5xx). */
export class PageProblem extends Error {
  constructor(message: string, readonly retry: boolean) {
    super(message);
  }
}

export type Extracted = { cleanHtml: string; plainText: string; leadImage: string | null; author: string | null; wordCount: number; mediaLinks?: string | null };

/** Clean, safe HTML with absolute links, and its text. */
export function clean(html: string, url: string): Omit<Extracted, 'author'> {
  const mediaLinks = encodeMedia(mediaFromHtml(html, url));
  const cleanHtml = sanitizeHtml(fixRelativeUrls(html, url), SANITIZE_OPTIONS);
  const dom = new JSDOM(cleanHtml);
  try {
  const doc = dom.window.document;
  const plainText = doc.body.textContent || '';
  const wordCount = plainText.trim().split(/\s+/).filter((w) => w.length > 0).length;
  return { cleanHtml, plainText, leadImage: doc.querySelector('img[src]')?.getAttribute('src') ?? null, wordCount, ...(mediaLinks ? { mediaLinks } : {}) };
  } finally { dom.window.close(); }
}

/**
 * React streaming SSR sends finished content as `<div hidden id="S:n">` and a script swaps it into
 * `<template id="B:n">`. We run no scripts, so do the same swap; otherwise Readability skips it as hidden.
 */
export function revealStreamedContent(doc: Document): void {
  for (const segment of Array.from(doc.querySelectorAll('div[hidden][id^="S:"]')).slice(0, 200)) {
    const n = /^S:(\d+)$/.exec(segment.id)?.[1];
    if (!n) continue;
    const slot = doc.getElementById('B:' + n);
    if (slot?.tagName === 'TEMPLATE' && slot.parentNode) {
      // The placeholder shown until the swap ("Loading…") sits between the template and React's <!--/$--> marker.
      const placeholder: ChildNode[] = [];
      let end: ChildNode | null = slot.nextSibling;
      for (; end && !(end.nodeType === 8 && end.nodeValue === '/$'); end = end.nextSibling) placeholder.push(end);
      if (end) placeholder.forEach(node => node.remove()); // no marker: not React's shape, remove nothing
      slot.replaceWith(...Array.from(segment.childNodes));
      segment.remove();
    } else segment.removeAttribute('hidden');
  }
}

const REGION_FURNITURE = /related|recommend|you-may|more-(?:posts|stories|articles)|read-next|newsletter|subscribe|share|social|comment|promo|banner|breadcrumb|sidebar|popup|cookie/i;
const REGION_NOISE = 'nav,header,footer,aside,form,button,script,style,noscript,template,svg,[role="navigation"],[role="banner"],[hidden],[aria-hidden="true"]';

/**
 * For a page where Readability keeps only a header or footer: read the page's own largest
 * article/main element, with its menus and controls removed. Runs only for pages that came back too short.
 */
function regionContent(html: string, base: string): Omit<Extracted, 'author'> | null {
  let regionHtml = '';
  const dom = new JSDOM(html, { url: base });
  try {
    const doc = dom.window.document;
    revealStreamedContent(doc);
    let best = 0;
    for (const el of Array.from(doc.querySelectorAll('article,main,[role="main"]')).slice(0, 30)) {
      const copy = el.cloneNode(true) as Element;
      copy.querySelectorAll(REGION_NOISE).forEach(e => e.remove());
      // "You may also like", newsletter boxes, share bars, comments: around the article, not part of it.
      copy.querySelectorAll('[class],[id]').forEach(e => { if (REGION_FURNITURE.test(`${e.getAttribute('class') ?? ''} ${e.id}`)) e.remove(); });
      const words = (copy.textContent ?? '').split(/\s+/).filter(Boolean).length;
      if (words > best) { best = words; regionHtml = copy.outerHTML; }
    }
  } finally { dom.window.close(); }
  if (!regionHtml) return null;
  const solo = new JSDOM(`<!doctype html><html><head><title></title></head><body>${regionHtml}</body></html>`, { url: base });
  let again = '';
  try { again = new Readability(solo.window.document, { charThreshold: 100 }).parse()?.content ?? ''; } finally { solo.window.close(); }
  const viaReadability = clean(again, base);
  return viaReadability.wordCount >= MIN_WORDS ? viaReadability : clean(regionHtml, base);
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
  let details: PageDetails = { image: null, author: null };
  const base = response.url || url;
  try {
    const dom = new JSDOM(html, { url: base });
    try {
      pageTitle = dom.window.document.title;
      revealStreamedContent(dom.window.document);
      details = pageDetails(dom.window.document, base); // before Readability, which rewrites the document
      media = mediaFromDocument(dom.window.document, base);
      parsed = new Readability(dom.window.document, { charThreshold: 100 }).parse();
    } finally { dom.window.close(); }
  } catch {
    throw new PageProblem('Failed to parse HTML', false);
  }
  let content = clean(parsed?.content || '', base);
  if (content.wordCount < MIN_WORDS) {
    const region = regionContent(html, base);
    if (region && region.wordCount > content.wordCount) content = region;
  }
  if (!content.wordCount && !media.length) throw new PageProblem('No content extracted by Readability', false);
  content.mediaLinks = encodeMedia(mergeMedia(media, decodeMedia(content.mediaLinks)));
  if (content.wordCount < MIN_WORDS && !content.mediaLinks) throw new PageProblem(`Content too short (${content.wordCount} words)`, false);
  // The share image is made for cards; the first picture in the text is the fallback.
  return { ...content, leadImage: details.image ?? content.leadImage, author: parsed?.byline?.trim() || details.author, title: parsed?.title || pageTitle || undefined };
}

/** The fullest text a feed item carries (rss-parser item), kept as the article's fallback. */
export function feedItemHtml(item: Record<string, unknown>): string | null {
  for (const key of ['content:encoded', 'content', 'summary', 'contentSnippet']) {
    const v = item[key];
    if (typeof v === 'string' && v.trim()) return v;
  }
  return null;
}

/** Bound the expensive per-entry DOM/media parsing before processing an archived RSS feed. */
export async function parseRss(xml:string,feedUrl:string,section=''):Promise<FeedEntry[]>{
  const feed=await feedParser.parseString(xml).catch(()=>{throw new Error('Invalid RSS/Atom feed');});
  const candidates=boundedEngineeringFeed(section,feed.items.map(item=>({item,publishedAt:typeof item.pubDate==='string'?item.pubDate:typeof item.isoDate==='string'?item.isoDate:new Date().toISOString()})));
  return candidates.flatMap(({item})=>{const entry=rssEntry({...item},feedUrl);return entry?[entry]:[];});
}
