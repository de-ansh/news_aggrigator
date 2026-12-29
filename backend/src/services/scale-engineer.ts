import { JSDOM } from 'jsdom';
import { publicFetch } from './public-fetch.js';

// The publisher exposes a bounded list of recent BlogPosting metadata rather than RSS.
// Never follow pagination, fetch the archive, or use arbitrary site URLs for this adapter.
export const SCALE_ENGINEER_BLOG = 'https://scaleengineer.com/blog';
const MAX_BYTES = 512 * 1024;
const MAX_ENTRIES = 6;
const REFRESH_MS = 6 * 60 * 60_000;
type Entry = { guid: string; title: string; url: string; publishedAt: string };
const record = (v: unknown): Record<string, unknown> | null => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null;

export function parseScaleEngineerIndex(html: string): Entry[] {
  if (html.length > MAX_BYTES) throw new Error('Scale Engineer index too large');
  const dom = new JSDOM(html);
  try {
    const found = new Map<string, Entry>();
    for (const script of Array.from(dom.window.document.querySelectorAll('script[type="application/ld+json"]')).slice(0, 12)) {
      let page: Record<string, unknown> | null;
      try { page = record(JSON.parse(script.textContent ?? '')); } catch { continue; }
      if (page?.['@type'] !== 'CollectionPage' || page.url !== SCALE_ENGINEER_BLOG) continue;
      const list = record(page.mainEntity);
      if (list?.['@type'] !== 'ItemList' || !Array.isArray(list.itemListElement)) continue;
      for (const entry of list.itemListElement.slice(0, 24)) {
        const wrapper = record(entry);
        const post = record(wrapper?.item);
        if (wrapper?.['@type'] !== 'ListItem' || post?.['@type'] !== 'BlogPosting') continue;
        if (typeof post.url !== 'string' || !/^https:\/\/scaleengineer\.com\/blog\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(post.url)) continue;
        if (post.url.length > 500 || typeof post.headline !== 'string' || typeof post.datePublished !== 'string') continue;
        const title = post.headline.trim();
        if (!title || title.length > 500 || !/^20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(post.datePublished)) continue;
        const date = Date.parse(post.datePublished);
        if (!Number.isFinite(date) || date > Date.now() + 24 * 60 * 60_000) continue;
        if (!found.has(post.url)) found.set(post.url, { guid: post.url, url: post.url, title, publishedAt: new Date(date).toISOString() });
      }
    }
    if (!found.size) throw new Error('No verified Scale Engineer blog entries');
    return [...found.values()].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)).slice(0, MAX_ENTRIES);
  } finally { dom.window.close(); }
}

async function boundedHtml(response: Response): Promise<string> {
  if (!response.ok || !response.body || !/^text\/html(?:;|$)/i.test(response.headers.get('content-type') ?? '') || Number(response.headers.get('content-length')) > MAX_BYTES) {
    await response.body?.cancel().catch(() => {});
    throw new Error('Invalid Scale Engineer index response');
  }
  const reader = response.body.getReader();
  let size = 0;
  const decoder = new TextDecoder();
  let html = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) throw new Error('Scale Engineer index too large');
      html += decoder.decode(value, { stream: true });
    }
    return html + decoder.decode();
  } finally { await reader.cancel().catch(() => {}); }
}

export function makeScaleEngineerReader(get: typeof fetch = (input,init) => publicFetch(input,init,MAX_BYTES), now = Date.now) {
  let cache: Entry[] | null = null;
  let until = 0;
  let pending: Promise<Entry[]> | null = null;
  return async (feedUrl: string): Promise<Entry[]> => {
    if (feedUrl !== SCALE_ENGINEER_BLOG) throw new Error('Unsupported Scale Engineer index URL');
    if (cache && now() < until) return cache;
    if (!pending) {
      pending = (async () => {
        const response = await get(SCALE_ENGINEER_BLOG, { redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(12_000), headers: { Accept: 'text/html', 'User-Agent': 'CleanReader/1.0 (personal feed reader)' } });
        cache = parseScaleEngineerIndex(await boundedHtml(response));
        until = now() + REFRESH_MS;
        return cache;
      })().finally(() => { pending = null; });
    }
    return pending;
  };
}
export const scaleEngineerEntries = makeScaleEngineerReader();
