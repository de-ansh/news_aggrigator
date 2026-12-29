import type { FastifyInstance } from 'fastify';
import type { Prisma, PrismaClient } from '@prisma/client';
import { fullArticle } from './feed-filter.js';

export const WINDOW = 250;
export const DAY = 86_400_000;
export type InboxArticle = {
  id: number; title: string; url: string; sourceId: number; source: string; published: string;
  read: boolean; saved: boolean; full: boolean; words: number | null;
};
type Topic = 'AI & ML' | 'Engineering' | 'Design' | 'Business' | 'Science' | 'Other';
const topicPatterns: [Topic, RegExp][] = [
  ['AI & ML', /\b(?:ai|llm|machine learning|deep learning|agents?|artificial intelligence|neural|embeddings?|rag|transformers?)\b/i],
  ['Engineering', /\b(?:engineering|programming|developer|javascript|python|rust|database|software|architecture|system design|docker|kubernetes|security|open source|api|typescript)\b/i],
  ['Design', /\b(?:design|ux|ui|typography|product design|accessibility)\b/i],
  ['Business', /\b(?:business|finance|investing|markets?|startup|economy|funding|earnings|stocks?)\b/i],
  ['Science', /\b(?:science|research|physics|biology|climate|space|astronomy|medicine)\b/i],
];
export function topicOf(title: string): Topic {
  return topicPatterns.find(([, pattern]) => pattern.test(title))?.[0] ?? 'Other';
}

function normalizedUrl(value: string): string {
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol)) return '';
    // Strip known marketing parameters only; meaningful query parameters and fragments remain.
    for (const key of [...url.searchParams.keys()]) {
      if (/^utm_/i.test(key) || /^(?:fbclid|gclid)$/i.test(key)) url.searchParams.delete(key);
    }
    url.searchParams.sort();
    return url.toString();
  } catch { return ''; }
}
const tokens = (title: string) => title.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu)?.slice(0, 64) ?? [];
function similar(a: InboxArticle, b: InboxArticle): 'Same link' | 'Similar title' | null {
  const aUrl = normalizedUrl(a.url), bUrl = normalizedUrl(b.url);
  if (aUrl && aUrl === bUrl) return 'Same link';
  const x = tokens(a.title), y = tokens(b.title);
  // Only group substantial titles near one another in time. Preserve distinct numeric identifiers.
  if (x.length < 5 || y.length < 5 || Math.abs(Date.parse(a.published)-Date.parse(b.published)) > 7 * DAY) return null;
  const nums = (xs: string[]) => xs.filter(v => /\d/.test(v)).sort().join(',');
  if (nums(x) !== nums(y)) return null;
  if (x.join(' ') === y.join(' ')) return 'Similar title';
  const xs = new Set(x), ys = new Set(y);
  const common = [...xs].filter(w => ys.has(w)).length;
  return common >= 7 && common / new Set([...xs, ...ys]).size >= 0.88 ? 'Similar title' : null;
}
function rank(a: InboxArticle, now: number) {
  const age = now - Date.parse(a.published);
  const fresh = Number(age >= 0 && age <= DAY);
  return { score: Number(!a.read) * 12 + Number(a.saved) * 6 + fresh * 3 + Number(a.full) * 2,
    reasons: [!a.read && 'Unread', a.saved && 'Saved', fresh && 'Last 24 hours', a.full && 'Full text'].filter(Boolean) as string[] };
}
export function curate(articles: InboxArticle[], now: number) {
  const ordered = articles.map(a => ({ ...a, topic: topicOf(a.title), ...rank(a, now) }))
    .sort((a,b) => b.score-a.score || Date.parse(b.published)-Date.parse(a.published) || b.id-a.id);
  const groups: { article: typeof ordered[number]; alternatives: { article: typeof ordered[number]; reason: string }[] }[] = [];
  for (const article of ordered) {
    const match = groups.find(g => similar(g.article, article));
    if (match) match.alternatives.push({ article, reason: similar(match.article, article)! });
    else groups.push({article, alternatives: []});
  }
  return { groups, brief: groups.filter(g => !g.article.read && now-Date.parse(g.article.published) <= DAY && Date.parse(g.article.published) <= now).slice(0,5).map(g => g.article.id) };
}
export async function inboxRoutes(app: FastifyInstance, { db }: { db: PrismaClient }) {
  app.get<{ Querystring: { state?: 'unread' | 'saved' | 'all'; source?: number } }>('/api/reading-inbox', {
    schema: { querystring: { type: 'object', additionalProperties: false, properties: {
      state: { type: 'string', enum: ['unread','saved','all'] },
      source: { type: 'integer', minimum: 1, maximum: 2147483647 },
    } } }
  }, async (request, reply) => {
    if (!request.userEmail) return reply.code(401).send({ error: 'Not signed in' });
    reply.header('Cache-Control', 'no-store');
    const { state = 'unread', source } = request.query;
    const where: Prisma.ArticleWhereInput = { ...(state === 'saved' ? { status: 'extracted' } : fullArticle), ...(source ? { sourceId: source } : {}) };
    if (state === 'unread') where.states = { none: { userEmail: request.userEmail, isRead: true } };
    else if (state === 'saved') where.states = { some: { userEmail: request.userEmail, isStarred: true } };
    const [rows, sources] = await Promise.all([
      db.article.findMany({ where, take: WINDOW+1, orderBy: [{ publishedAt: 'desc' }, {createdAt:'desc'}, {id:'desc'}],
        select: { id:true,title:true,canonicalUrl:true,sourceId:true,publishedAt:true,createdAt:true,
          source:{select:{title:true}}, content:{select:{wordCount:true,fromFeed:true}},
          states:{where:{userEmail:request.userEmail},select:{isRead:true,isStarred:true}} } }),
      db.source.findMany({ take: 500, orderBy:[{title:'asc'},{id:'asc'}], select:{id:true,title:true}}),
    ]);
    const now = Date.now();
    const entries = rows.slice(0, WINDOW).map(r => ({
      id:r.id,title:r.title.slice(0,1000),url:r.canonicalUrl,sourceId:r.sourceId,source:r.source.title.slice(0,200),
      published:(r.publishedAt ?? r.createdAt).toISOString(),read:!!r.states[0]?.isRead,saved:!!r.states[0]?.isStarred,
      full:!!r.content&&!r.content.fromFeed,words:r.content?.wordCount??null,
    }));
    const {groups,brief} = curate(entries,now);
    // Never send original candidate URLs (they may contain private query data); use application IDs.
    const safe = ({url: _url,...a}: typeof groups[number]['article']) => a;
    return { groups: groups.map(g=>({article:safe(g.article),alternatives:g.alternatives.map(x=>({article:safe(x.article),reason:x.reason}))})),
      brief, sources, count:entries.length, limited:rows.length>WINDOW, window:WINDOW };
  });
}
