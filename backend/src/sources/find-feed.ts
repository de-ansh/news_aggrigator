import Parser from 'rss-parser';
import { JSDOM } from 'jsdom';
import { SCALE_ENGINEER_BLOG } from '../services/scale-engineer.js';
import { publicFetch, publicDestination } from '../services/public-fetch.js';

export class FeedProblem extends Error {}
type Get = (url: string) => Promise<Response>;

const HEADERS = { 'User-Agent': 'CleanReader/1.0 (RSS Feed Reader)', Accept: 'application/rss+xml, application/atom+xml, application/xml;q=0.9, text/html;q=0.8' };
const MAX_BYTES = 5_000_000;
// Where blogs usually keep their feed, tried under the address's own path and the site's root when the page names none.
const USUAL_NAMES = ['/feed', '/rss', '/feed.xml', '/rss.xml', '/atom.xml', '/index.xml', '/feed.rss'];
const parser = new Parser();

/** The page's text, or null when it can't be had (404, network error, too big). */
async function page(get: Get, url: string): Promise<string | null> {
  try {
    const res = await get(url);
    if (!res.ok) return null;
    const body = await res.text();
    return body.length > MAX_BYTES ? null : body;
  } catch {
    return null;
  }
}

/** The feed's title when the text is an RSS or Atom feed, else null. */
async function feedTitle(body: string): Promise<string | null> {
  if (!/<(rss|feed|rdf:RDF)[\s>]/.test(body.slice(0, 2000))) return null;
  try {
    const feed = await parser.parseString(body);
    return feed.title?.trim() || '';
  } catch {
    return null;
  }
}

/**
 * The feed for a site: the address itself if it is one, else the feed the page links to, else the usual paths.
 * The default transport validates and pins every DNS result and redirect.
 */
export async function findFeed(address: string, get?: Get): Promise<{ feed_url: string; title: string; type?: 'scale-engineer' }> {
  const deadline=AbortSignal.timeout(20_000);
  const read: Get=get??(url=>publicFetch(url,{headers:HEADERS,redirect:'follow',signal:deadline},MAX_BYTES));
  let start: URL;
  try {
    start = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(address.trim()) ? address.trim() : 'https://' + address.trim());
  } catch {
    throw new FeedProblem('That isn’t a web address.');
  }
  try{publicDestination(start);}catch{throw new FeedProblem('Enter a public website or feed address.');}
  start.hash = '';
  // Recognise the one supported non-RSS publisher index without probing guessed URLs.
  if (start.origin === 'https://scaleengineer.com' && ['', '/blog'].includes(start.pathname.replace(/\/$/, '')) && !start.search)
    return { feed_url: SCALE_ENGINEER_BLOG, title: 'Scale Engineer', type: 'scale-engineer' };
  const body = await page(read, start.href);
  const candidates: string[] = [];
  if (body !== null) {
    const title = await feedTitle(body);
    if (title !== null) return { feed_url: start.href, title: title || start.hostname };
    const dom = new JSDOM(body);
    try { for (const link of Array.from(dom.window.document.querySelectorAll('link[rel~="alternate"][href]')).slice(0,16)) {
      if (!/(rss|atom)\+xml|application\/xml|text\/xml/i.test(link.getAttribute('type') ?? '')) continue;
      try {
        candidates.push(new URL(link.getAttribute('href')!, start).href);
      } catch {}
    } } finally {dom.window.close();}
  }
  const under = start.pathname.replace(/\/+$/, '');
  for (const base of under ? [under, ''] : ['']) for (const name of USUAL_NAMES) candidates.push(new URL(base + name, start.origin).href);
  for (const url of [...new Set(candidates)].slice(0,16)) {
    if(deadline.aborted)break;
    try{publicDestination(url);}catch{continue;}
    const text = await page(read, url);
    const title = text === null ? null : await feedTitle(text);
    if (title !== null) return { feed_url: url, title: title || start.hostname };
  }
  throw new FeedProblem(`Couldn’t find a feed on ${start.hostname}. If the site has one, paste the feed’s own address.`);
}

const xmlEscape = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Your subscriptions as OPML, the file other feed readers import; each section is a folder. */
export function opmlFor(sources: { title: string; feedUrl: string; section: string }[]): string {
  const feed = (s: { title: string; feedUrl: string }, indent: string) => `${indent}<outline type="rss" text="${xmlEscape(s.title)}" title="${xmlEscape(s.title)}" xmlUrl="${xmlEscape(s.feedUrl)}"/>`;
  const lines: string[] = [];
  for (const name of [...new Set(sources.map((s) => s.section))]) {
    const inSection = sources.filter((s) => s.section === name);
    if (!name) lines.push(...inSection.map((s) => feed(s, '    ')));
    else lines.push(`    <outline text="${xmlEscape(name)}" title="${xmlEscape(name)}">`, ...inSection.map((s) => feed(s, '      ')), '    </outline>');
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<opml version="2.0">\n  <head><title>Clean Reader subscriptions</title></head>\n  <body>\n${lines.join('\n')}\n  </body>\n</opml>\n`;
}

/** The web feeds in an OPML file (any folder depth), once each; a feed's section is the folder it sits in. */
export function sourcesInOpml(xml: string): { title: string; feed_url: string; section: string }[] {
  let doc: Document;
  try {
    doc = new JSDOM(xml, { contentType: 'text/xml' }).window.document;
  } catch {
    throw new FeedProblem('That isn’t an OPML file.');
  }
  if (doc.documentElement?.nodeName !== 'opml') throw new FeedProblem('That isn’t an OPML file.');
  const seen = new Set<string>();
  const found: { title: string; feed_url: string; section: string }[] = [];
  for (const o of doc.querySelectorAll('outline[xmlUrl]')) {
    let url: URL;
    try {
      url = new URL(o.getAttribute('xmlUrl')!.trim());
    } catch {
      continue;
    }
    try{publicDestination(url);}catch{continue;}
    if(seen.has(url.href))continue;
    seen.add(url.href);
    const folder = o.parentElement?.nodeName === 'outline' ? o.parentElement : null;
    const section = (folder?.getAttribute('text') || folder?.getAttribute('title') || '').trim().slice(0, 40);
    found.push({ title: (o.getAttribute('text') || o.getAttribute('title') || url.hostname).trim().slice(0, 200), feed_url: url.href, section });
  }
  return found;
}
