import type { PrismaClient } from '@prisma/client';
import { JSDOM } from 'jsdom';
import { FETCH_HEADERS } from '../services/publisher-content.js';
import { publicFetch } from '../services/public-fetch.js';
import { pageDetails } from '../services/page-details.js';

const MAX_PAGE_BYTES = 2 * 1024 * 1024;
const MAX_HEAD_CHARS = 300_000;

/**
 * Articles read before the share image was kept: ask each page once for its share image
 * (and its author when the article has none). '' marks "checked, none", so no page is asked twice.
 * Newest first, one page at a time, with a pause between publishers.
 */
export async function fillPageDetails(db: PrismaClient, { limit = 20, delayMs = 1000, get = publicFetch }: { limit?: number; delayMs?: number; get?: typeof publicFetch } = {}) {
  const rows = await db.articleContent.findMany({
    where: { leadImage: null, article: { status: 'extracted' } },
    select: { articleId: true, author: true, article: { select: { canonicalUrl: true } } },
    orderBy: [{ article: { publishedAt: { sort: 'desc', nulls: 'last' } } }, { articleId: 'desc' }],
    take: limit,
  });
  let filled = 0;
  for (const [i, row] of rows.entries()) {
    if (i && delayMs) await new Promise(r => setTimeout(r, delayMs));
    let image: string | null = null, author: string | null = null;
    try {
      const url = row.article.canonicalUrl;
      const res = await get(url, { headers: FETCH_HEADERS, redirect: 'follow', signal: AbortSignal.timeout(10000) }, MAX_PAGE_BYTES);
      if (res.ok) { // a non-HTML reply has no meta tags, so nothing is found
        const html = (await res.text()).slice(0, MAX_HEAD_CHARS);
        const end = html.search(/<\/head>/i);
        const dom = new JSDOM(end > 0 ? html.slice(0, end) : html, { url: res.url || url });
        try { ({ image, author } = pageDetails(dom.window.document, res.url || url)); } finally { dom.window.close(); }
      }
    } catch { /* unreachable or unreadable page: recorded as checked below */ }
    if (image) filled++;
    await db.articleContent.updateMany({
      where: { articleId: row.articleId, leadImage: null }, // an article re-read meanwhile keeps its own
      data: { leadImage: image ?? '', ...(!row.author?.trim() && author ? { author } : {}) },
    });
  }
  return { checked: rows.length, filled };
}
