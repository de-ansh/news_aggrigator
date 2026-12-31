import {textMatch} from '../lib/text-match.js';
import type { FastifyInstance } from 'fastify';
import type { Prisma, PrismaClient } from '@prisma/client';
import { feedWhere } from './feed-filter.js';
import { muteFilter } from './mutes.js';

const views = ['quick-reads', 'unfinished-books', 'ai-deep-dives', 'highlighted-articles'] as const;
type View = typeof views[number];
const PAGE = 30;
const WORDS_PER_MINUTE = 230;
// Deterministic topic hints in titles: not a model or a claim that the article itself has been verified.
const aiSignals = [
  'machine learning', 'deep learning', 'artificial intelligence', 'generative AI',
  'language model', 'LLM', 'AI agent', 'agentic', 'computer vision', 'multimodal',
  'neural network', 'vector search', 'embedding', 'retrieval-augmented', 'model training',
  'model inference', 'fine-tuning', 'prompt engineering', 'AI evaluation', 'AI engineering',
];
const aiTitleHint: Prisma.ArticleWhereInput = { OR: [
  ...aiSignals.map(contains => ({ title: textMatch({contains}) })),
  { title: textMatch({startsWith:'AI '}) }, { title: textMatch({contains:' AI '}) },
  { title: textMatch({endsWith:' AI'}) },
] };

export async function smartShelfRoutes(app: FastifyInstance, { db }: { db: PrismaClient }) {
  app.get<{ Querystring: { view: View; before?: number } }>('/api/smart-shelves', {
    // Reject rather than silently strip unknown or repeated query fields. Account is never a query input.
    preValidation: async(req,reply)=>{
      if(Object.entries(req.query).some(([k,v])=>!['view','before'].includes(k)||Array.isArray(v)))
        return reply.code(400).send({error:'Invalid smart shelf query'});
    },
    schema: { querystring: { type: 'object', required: ['view'], additionalProperties: false,
      properties: { view: { type: 'string', enum: views }, before: { type:'integer', minimum: 1, maximum: 2147483647 } } } },
  }, async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (!req.userEmail) return reply.code(401).send({ error: 'Not signed in' });
    if (!req.isAdmin) return reply.code(403).send({ error: 'Owner only' });
    const { view, before } = req.query;
    const userEmail = req.userEmail;
    const cursor = before ? { id: { lt: before } } : {};
    // Stable, bounded keyset traversal; additions before the cursor do not shift subsequent pages.
    if (view === 'unfinished-books') {
      const rows = await db.book.findMany({
        where: { userEmail, progress: { is: { finished: false } }, ...cursor },
        orderBy: { id: 'desc' }, take: PAGE + 1,
        select: { id: true, title: true, author: true, progress: { select: { percent: true } } },
      });
      const items = rows.slice(0, PAGE).map(r => ({
        id: r.id, kind: 'book' as const, title: r.title.slice(0,500), source: r.author.slice(0,200),
        percent: Math.max(0, Math.min(100, Math.round((r.progress?.percent ?? 0) * 100))),
      }));
      return { items, next: rows.length > PAGE ? items.at(-1)!.id : null };
    }
    // Highlighted articles are the owner's explicitly marked items: keep accessible even if feed-muted or non-English.
    // Automatic discovery shelves follow current automatic-feed policy, including language, completeness and mutes.
    const where: Prisma.ArticleWhereInput = view === 'highlighted-articles'
      ? { marks: { some: { userEmail } }, ...cursor }
      : { AND: [
          feedWhere(userEmail, 'unread'), await muteFilter(db, userEmail), cursor,
          { content: { is: { wordCount: view === 'quick-reads' ? { gt: 0, lte: 5 * WORDS_PER_MINUTE } : { gte: 8 * WORDS_PER_MINUTE } } } },
          ...(view === 'ai-deep-dives' ? [aiTitleHint] : []),
        ] };
    const rows = await db.article.findMany({
      where, take: PAGE + 1, orderBy: { id: 'desc' },
      select: {
        id: true, title: true, source: { select: { title: true } }, content: { select: { wordCount: true } },
        ...(view === 'highlighted-articles' ? { _count: { select: { marks: { where: { userEmail } } } } } : {}),
      },
    });
    const items = rows.slice(0,PAGE).map(r => ({
      id: r.id, kind: 'article' as const, title: r.title.slice(0,500), source: r.source.title.slice(0,200),
      wordCount: r.content?.wordCount ?? null,
      ...(view === 'highlighted-articles' ? { highlightCount: r._count?.marks ?? 0 } : {}),
    }));
    return { items, next: rows.length > PAGE ? items.at(-1)!.id : null };
  });
}
