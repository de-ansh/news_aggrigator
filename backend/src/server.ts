import Fastify from 'fastify';
import cors from '@fastify/cors';
import { Prisma } from '@prisma/client';
import { prisma, disconnectPrisma } from './lib/prisma.js';
import { startScheduler } from './scheduler.js';
import { getStats, fetchAllFeeds } from './services/feed-service.js';

const fastify = Fastify({ logger: true });

await fastify.register(cors, {
  origin: ['http://localhost:4001', 'http://localhost:4001', 'http://localhost:5000'],
  methods: ['GET', 'POST', 'DELETE', 'PUT', 'PATCH'],
});

// Sources
fastify.get('/api/sources', async () => {
  return prisma.source.findMany({
    orderBy: { createdAt: 'desc' },
  });
});

fastify.post<{
  Body: { type?: string; feed_url: string; title: string };
}>('/api/sources', async (request, reply) => {
  const { type = 'rss', feed_url, title } = request.body;

  if (!feed_url || !title) {
    return reply.status(400).send({ error: 'feed_url and title are required' });
  }

  await prisma.source.upsert({
    where: { feedUrl: feed_url },
    update: {},
    create: { type, feedUrl: feed_url, title },
  });

  return { success: true };
});

fastify.delete<{ Params: { id: string } }>('/api/sources/:id', async (request) => {
  await prisma.source.delete({
    where: { id: parseInt(request.params.id) },
  });
  return { success: true };
});

// Articles
fastify.get<{
  Querystring: { since?: string; limit?: string; offset?: string; q?: string };
}>('/api/articles', async (request) => {
  const { since, limit = '50', offset = '0', q } = request.query;

  const where: Prisma.ArticleWhereInput = {
    status: 'extracted',
  };

  if (since) {
    where.publishedAt = { gt: new Date(since) };
  }

  if (q) {
    where.OR = [
      { title: { contains: q } },
      { content: { plainText: { contains: q } } },
    ];
  }

  const articles = await prisma.article.findMany({
    where,
    include: {
      source: { select: { title: true } },
      content: { select: { leadImage: true, author: true, wordCount: true } },
      state: { select: { isRead: true, isStarred: true } },
    },
    orderBy: { publishedAt: 'desc' },
    take: parseInt(limit),
    skip: parseInt(offset),
  });

  return articles.map((a) => ({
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
    is_read: a.state?.isRead ? 1 : 0,
    is_starred: a.state?.isStarred ? 1 : 0,
  }));
});

fastify.get('/api/articles/starred', async () => {
  const articles = await prisma.article.findMany({
    where: {
      state: { isStarred: true },
    },
    include: {
      source: { select: { title: true } },
      content: { select: { leadImage: true, author: true, wordCount: true } },
      state: { select: { isRead: true, isStarred: true } },
    },
    orderBy: { state: { starredAt: 'desc' } },
  });

  return articles.map((a) => ({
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
    is_read: a.state?.isRead ? 1 : 0,
    is_starred: a.state?.isStarred ? 1 : 0,
  }));
});

fastify.get<{ Params: { id: string } }>('/api/articles/:id', async (request, reply) => {
  const article = await prisma.article.findUnique({
    where: { id: parseInt(request.params.id) },
    include: {
      source: { select: { title: true } },
      content: true,
      state: true,
    },
  });

  if (!article) {
    return reply.status(404).send({ error: 'Article not found' });
  }

  return {
    id: article.id,
    source_id: article.sourceId,
    guid: article.guid,
    title: article.title,
    canonical_url: article.canonicalUrl,
    published_at: article.publishedAt?.toISOString() ?? null,
    status: article.status,
    created_at: article.createdAt.toISOString(),
    source_title: article.source.title,
    clean_html: article.content?.cleanHtml ?? null,
    plain_text: article.content?.plainText ?? null,
    lead_image: article.content?.leadImage ?? null,
    author: article.content?.author ?? null,
    word_count: article.content?.wordCount ?? null,
    is_read: article.state?.isRead ? 1 : 0,
    is_starred: article.state?.isStarred ? 1 : 0,
    notes: article.state?.notes ?? null,
  };
});

fastify.post<{ Params: { id: string } }>('/api/articles/:id/read', async (request) => {
  const articleId = parseInt(request.params.id);

  await prisma.userArticleState.upsert({
    where: { articleId },
    update: { isRead: true, readAt: new Date() },
    create: { articleId, isRead: true, readAt: new Date() },
  });

  return { success: true };
});

fastify.post<{ Params: { id: string } }>('/api/articles/:id/star', async (request) => {
  const articleId = parseInt(request.params.id);

  const current = await prisma.userArticleState.findUnique({
    where: { articleId },
  });

  const newStarred = !current?.isStarred;

  await prisma.userArticleState.upsert({
    where: { articleId },
    update: { isStarred: newStarred, starredAt: newStarred ? new Date() : null },
    create: { articleId, isStarred: newStarred, starredAt: newStarred ? new Date() : null },
  });

  return { success: true };
});

// Stats endpoint
fastify.get('/api/stats', async () => {
  return getStats();
});

// Check which sources are failing
fastify.get('/api/sources/check', async () => {
  const result = await fetchAllFeeds(false);
  return {
    added: result.added,
    failed: result.failed,
    errors: result.errors,
  };
});

// Articles grouped by source
fastify.get('/api/articles/grouped', async () => {
  const sources = await prisma.source.findMany({
    include: {
      articles: {
        where: { status: 'extracted' },
        include: {
          content: { select: { leadImage: true, author: true, wordCount: true } },
          state: { select: { isRead: true, isStarred: true } },
        },
        orderBy: { publishedAt: 'desc' },
        take: 10,
      },
      _count: {
        select: { articles: { where: { status: 'extracted' } } },
      },
    },
    orderBy: { title: 'asc' },
  });

  return sources
    .filter((s) => s.articles.length > 0)
    .map((s) => ({
      id: s.id,
      title: s.title,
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
        is_read: a.state?.isRead ? 1 : 0,
        is_starred: a.state?.isStarred ? 1 : 0,
      })),
    }));
});

// Articles by source with pagination
fastify.get<{
  Params: { id: string };
  Querystring: { limit?: string; offset?: string };
}>('/api/sources/:id/articles', async (request, reply) => {
  const sourceId = parseInt(request.params.id);
  const { limit = '20', offset = '0' } = request.query;

  const source = await prisma.source.findUnique({
    where: { id: sourceId },
  });

  if (!source) {
    return reply.status(404).send({ error: 'Source not found' });
  }

  const [articles, total] = await Promise.all([
    prisma.article.findMany({
      where: { sourceId, status: 'extracted' },
      include: {
        content: { select: { leadImage: true, author: true, wordCount: true } },
        state: { select: { isRead: true, isStarred: true } },
      },
      orderBy: { publishedAt: 'desc' },
      take: parseInt(limit),
      skip: parseInt(offset),
    }),
    prisma.article.count({ where: { sourceId, status: 'extracted' } }),
  ]);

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
      is_read: a.state?.isRead ? 1 : 0,
      is_starred: a.state?.isStarred ? 1 : 0,
    })),
  };
});

const PORT = parseInt(process.env.PORT || '4000');

const shutdown = async () => {
  await disconnectPrisma();
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

try {
  await fastify.listen({ port: PORT, host: '0.0.0.0' });
  console.log(`Backend running at http://localhost:${PORT}`);
  
  // Start the scheduler for auto-fetching
  startScheduler();
} catch (err) {
  fastify.log.error(err);
  await disconnectPrisma();
  process.exit(1);
}
