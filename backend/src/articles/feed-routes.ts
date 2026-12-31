import type { FastifyInstance } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { feedWhere } from './feed-filter.js';
import { muteFilter, automaticMuteWhere } from './mutes.js';
import { excerpts } from './excerpt.js';

/** Automatic lists share one owner-scoped visibility policy before pagination and counts. */
export async function articleFeedRoutes(app: FastifyInstance, { db, now = () => new Date() }: { db: PrismaClient; now?: () => Date }) {
  // Articles
  app.get<{
    Querystring: { since?: string; limit?: string; offset?: string; q?: string; unread?: string; section?: string; source?: string };
  }>('/api/articles', async (request) => {
    const { since, limit = '50', offset = '0', unread, section } = request.query;
    const q = typeof request.query.q === 'string' ? request.query.q.trim() : undefined;

    const where=feedWhere(request.userEmail,unread==='1'?'unread':'all',q);

    if (since) {
      where.publishedAt = { gt: new Date(since) };
    }
    if (section) where.source = { section };
    // one source inside the section (a postmortem cause, say); never on its own
    const sourceId = Number(request.query.source);
    if (section && Number.isSafeInteger(sourceId) && sourceId > 0) where.sourceId = sourceId;

    const articles = await db.article.findMany({
      // Mutes tidy the list; a search still finds everything.
      where: q ? where : { AND: [where, await muteFilter(db, request.userEmail, now())] },
      include: {
        source: { select: { title: true } },
        content: { select: { leadImage: true, author: true, wordCount: true, mediaLinks: true } },
        states: { where: { userEmail: request.userEmail }, select: { isRead: true, isStarred: true } },
      },
      orderBy: [{ publishedAt: {sort:'desc',nulls:'last'} },{id:'desc'}],
      take: parseInt(limit),
      skip: parseInt(offset),
    });
    const said = await excerpts(db, articles.map((a) => a.id));

    return articles.map((a) => ({
      excerpt: said.get(a.id) ?? null,
      id: a.id,
      source_id: a.sourceId,
      guid: a.guid,
      title: a.title,
      canonical_url: a.canonicalUrl,
      published_at: a.publishedAt?.toISOString() ?? null,
      status: a.status,
      created_at: a.createdAt.toISOString(),
      source_title: a.source.title,
      lead_image: a.content?.leadImage ?? null,
      author: a.content?.author ?? null,
      word_count: a.content?.wordCount ?? null,
      has_media: Boolean(a.feedMediaLinks || a.content?.mediaLinks),
      is_read: a.states[0]?.isRead ? 1 : 0,
      is_starred: a.states[0]?.isStarred ? 1 : 0,
    }));
  });

  // Articles grouped by source
  app.get('/api/articles/grouped', async (request) => {
    const visible = await automaticMuteWhere(db, request.userEmail, now());
    const sources = await db.source.findMany({
      include: {
        articles: {
          where: visible,
          include: {
            content: { select: { leadImage: true, author: true, wordCount: true, mediaLinks: true } },
            states: { where: { userEmail: request.userEmail }, select: { isRead: true, isStarred: true } },
          },
          orderBy: [{ publishedAt: {sort:'desc',nulls:'last'} }, { id: 'desc' }],
          take: 10,
        },
        _count: {
          select: { articles: { where: visible } },
        },
      },
      // Sections first, alphabetically; sources with none ('') come first and the page shows them last.
      orderBy: [{ section: 'asc' }, { title: 'asc' }],
    });

    return sources
      .filter((s) => s.articles.length > 0)
      .map((s) => ({
        id: s.id,
        title: s.title,
        section: s.section,
        feedUrl: s.feedUrl,
        articleCount: s._count.articles,
        articles: s.articles.map((a) => ({
          id: a.id,
          title: a.title,
          canonical_url: a.canonicalUrl,
          published_at: a.publishedAt?.toISOString() ?? null,
          lead_image: a.content?.leadImage ?? null,
          author: a.content?.author ?? null,
          word_count: a.content?.wordCount ?? null,
          has_media: Boolean(a.feedMediaLinks || a.content?.mediaLinks),
          is_read: a.states[0]?.isRead ? 1 : 0,
          is_starred: a.states[0]?.isStarred ? 1 : 0,
        })),
      }));
  });

  // Articles by source with pagination
  app.get<{
    Params: { id: string };
    Querystring: { limit?: string; offset?: string };
  }>('/api/sources/:id/articles', async (request, reply) => {
    const sourceId = parseInt(request.params.id);
    const { limit = '20', offset = '0' } = request.query;

    const source = await db.source.findUnique({
      where: { id: sourceId },
    });

    if (!source) {
      return reply.status(404).send({ error: 'Source not found' });
    }

    const visible = { AND: [await automaticMuteWhere(db, request.userEmail, now()), { sourceId }] };
    const articles = await db.article.findMany({
      where: visible,
      include: {
        content: { select: { leadImage: true, author: true, wordCount: true, mediaLinks: true } },
        states: { where: { userEmail: request.userEmail }, select: { isRead: true, isStarred: true } },
      },
      orderBy: [{ publishedAt: {sort:'desc',nulls:'last'} }, { id: 'desc' }],
      take: parseInt(limit),
      skip: parseInt(offset),
    });
    const total = await db.article.count({ where: visible });

    return {
      source: { id: source.id, title: source.title },
      total,
      articles: articles.map((a) => ({
        id: a.id,
        title: a.title,
        canonical_url: a.canonicalUrl,
        published_at: a.publishedAt?.toISOString() ?? null,
        lead_image: a.content?.leadImage ?? null,
        author: a.content?.author ?? null,
        word_count: a.content?.wordCount ?? null,
        has_media: Boolean(a.feedMediaLinks || a.content?.mediaLinks),
        is_read: a.states[0]?.isRead ? 1 : 0,
        is_starred: a.states[0]?.isStarred ? 1 : 0,
      })),
    };
  });
}
