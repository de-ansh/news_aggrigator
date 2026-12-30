import { publicDestination } from './services/public-fetch.js';
import { SCALE_ENGINEER_BLOG } from './services/scale-engineer.js';
import { articleMedia } from './services/article-media.js';
import { automaticFeedWhere, feedWhere } from './articles/feed-filter.js';
import { classifyUnclassifiedArticles } from './articles/language.js';
import Fastify, { FastifyReply, FastifyRequest } from 'fastify';
import cors from '@fastify/cors';
import { prisma, disconnectPrisma } from './lib/prisma.js';
import { startScheduler } from './scheduler.js';
import { bookRoutes } from './books/routes.js';
import { articleMarkRoutes } from './articles/marks.js';
import { listenQueueRoutes } from './articles/listen-queue.js';
import { articleProgressRoutes } from './articles/progress.js';
import { pastedTextRoutes } from './articles/pasted.js';
import { muteFilter, muteRoutes } from './articles/mutes.js';
import { sourceHealthRoutes } from './sources/health.js';
import { sourceToolRoutes } from './sources/routes.js';
import { sectionRoutes } from './sources/sections.js';
import { excerpts } from './articles/excerpt.js';
import { saveLinkRoutes } from './articles/save-link.js';
import { readingHistoryRoutes } from './articles/history.js';
import { statsRoutes } from './stats.js';
import { inboxRoutes } from './articles/inbox.js';
import { editionRoutes } from './articles/edition.js';
import { lookUpRoutes } from './lookup.js';
import { collectionRoutes } from './books/collections.js';
import { savedArticleRoutes } from './articles/saved-collections.js';
import { driveRoutes, googleOAuth } from './drive/routes.js';
import { parseKey } from './drive/crypto.js';
import { getStats, feedRefresh } from './services/feed-service.js';
import { installOwnerAuth } from './owner-auth.js';
import { mediumRoutes } from './services/medium-routes.js';
import { vaultRoutes } from './vault.js';
import { speechAudioRoutes } from './services/speech-audio.js';
import { newsletterRoutes } from './services/newsletter-routes.js';
import { semanticRoutes, localEmbedding } from './services/semantic-search.js';
import { explainRoutes, localWriter } from './explain.js';

const fastify = Fastify({ logger: true });

await fastify.register(cors, {
  origin: ['http://localhost:4001', 'http://localhost:4001', 'http://localhost:5000'],
  methods: ['GET', 'POST', 'DELETE', 'PUT', 'PATCH'],
  exposedHeaders: ['X-Reader-Speech-Offsets'],
});

// In production, oauth2-proxy signs users in with Google and passes their email in X-Forwarded-Email; Caddy strips any copy
// the browser sends, and only the proxy can reach this app. Without ADMIN_EMAIL (local dev) there is no login: everyone is admin.
installOwnerAuth(fastify, process.env.ADMIN_EMAIL);
fastify.get('/healthz', async () => ({ ok: true }));

async function requireAdmin(request: FastifyRequest, reply: FastifyReply) {
  if (!request.isAdmin) return reply.status(403).send({ error: 'Admins only' });
}

fastify.get('/api/me', async (request) => ({ email: request.userEmail, isAdmin: request.isAdmin }));

// Books (each user's own, from their Google Drive)
await fastify.register(bookRoutes, { db: prisma });
await fastify.register(articleMarkRoutes, { db: prisma });
await fastify.register(articleProgressRoutes, { db: prisma });
await fastify.register(listenQueueRoutes, { db: prisma });
await fastify.register(pastedTextRoutes, { db: prisma });
await fastify.register(muteRoutes, { db: prisma });
await fastify.register(sourceToolRoutes, { db: prisma });
await fastify.register(sourceHealthRoutes, { db: prisma, refresh: feedRefresh });
await fastify.register(saveLinkRoutes, { db: prisma });
await fastify.register(statsRoutes, { db: prisma });
await fastify.register(readingHistoryRoutes, { db: prisma });
await fastify.register(inboxRoutes, { db: prisma });
await fastify.register(editionRoutes, { db: prisma });
await fastify.register(lookUpRoutes, {});
await fastify.register(collectionRoutes, { db: prisma });
await fastify.register(savedArticleRoutes, { db: prisma });
await fastify.register(vaultRoutes, { db: prisma });

// Google Drive logins kept on the server (optional): only when all four settings are present, otherwise the browser
// keeps asking Google for 1-hour tokens itself.
{
  const key = parseKey(process.env.DRIVE_TOKEN_KEY);
  const { GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: secret, DRIVE_REDIRECT_URI: redirectUri } = process.env;
  const ready = key && clientId && secret && redirectUri;
  await fastify.register(driveRoutes, {
    db: prisma,
    config: ready ? { key, clientId, redirectUri, authUrl: 'https://accounts.google.com/o/oauth2/v2/auth' } : null,
    google: googleOAuth(clientId ?? '', secret ?? '', redirectUri ?? ''),
  });
}

// Sources (admin only)
fastify.post<{
  Body: { type?: string; feed_url: string; title: string };
}>('/api/sources', { preHandler: requireAdmin }, async (request, reply) => {
  const { type = 'rss', feed_url, title } = request.body;

  if (typeof feed_url !== 'string' || typeof title !== 'string' || !title.trim() || title.length > 200 || !['rss','article-list','markdown-list','scale-engineer'].includes(type)) {
    return reply.status(400).send({ error: 'A public feed address, supported type and title are required' });
  }
  try { publicDestination(feed_url); } catch { return reply.code(400).send({error:'Enter a public HTTP(S) publisher address'}); }

  if (type === 'scale-engineer' && feed_url !== SCALE_ENGINEER_BLOG)
    return reply.code(400).send({ error: 'Unsupported Scale Engineer index URL' });

  await prisma.source.upsert({
    where: { feedUrl: feed_url },
    update: {},
    create: { type, feedUrl: feed_url, title },
  });

  return { success: true };
});

fastify.delete<{ Params: { id: string } }>('/api/sources/:id', { preHandler: requireAdmin }, async (request) => {
  await prisma.source.delete({
    where: { id: parseInt(request.params.id) },
  });
  return { success: true };
});

await fastify.register(sectionRoutes, { db: prisma });
await fastify.register(mediumRoutes, { db: prisma });
await fastify.register(newsletterRoutes, { db: prisma });
await fastify.register(speechAudioRoutes, {});
const embed = localEmbedding(process.env);
await fastify.register(semanticRoutes, { db: prisma, embed });
await fastify.register(explainRoutes, { db: prisma, embed, write: localWriter(process.env) });

// Articles
fastify.get<{
  Querystring: { since?: string; limit?: string; offset?: string; q?: string; unread?: string; section?: string };
}>('/api/articles', async (request) => {
  const { since, limit = '50', offset = '0', q, unread, section } = request.query;

  const where=feedWhere(request.userEmail,unread==='1'?'unread':'all',q);

  if (since) {
    where.publishedAt = { gt: new Date(since) };
  }
  if (section) where.source = { section };

  const articles = await prisma.article.findMany({
    // Mutes tidy the list; a search still finds everything.
    where: q ? where : { AND: [where, await muteFilter(prisma, request.userEmail)] },
    include: {
      source: { select: { title: true } },
      content: { select: { leadImage: true, author: true, wordCount: true, mediaLinks: true } },
      states: { where: { userEmail: request.userEmail }, select: { isRead: true, isStarred: true } },
    },
    orderBy: [{ publishedAt: 'desc' },{id:'desc'}],
    take: parseInt(limit),
    skip: parseInt(offset),
  });
  const said = await excerpts(prisma, articles.map((a) => a.id));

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

fastify.get<{Querystring:{q?:string}}>('/api/articles/starred', async (request) => {
  const articles = await prisma.article.findMany({
    where:feedWhere(request.userEmail,'saved',request.query.q),
    include: {
      source: { select: { title: true } },
      content: { select: { leadImage: true, author: true, wordCount: true, mediaLinks: true } },
      states: { where: { userEmail: request.userEmail }, select: { isRead: true, isStarred: true, starredAt: true } },
    },
  });
  // Prisma can't order by a field of a to-many relation, so sort newest-starred first here.
  const starredAt = (a: (typeof articles)[number]) => a.states[0]?.starredAt?.getTime() ?? 0;
  articles.sort((x, y) => starredAt(y) - starredAt(x));
  const said = await excerpts(prisma, articles.map((a) => a.id));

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

fastify.get<{ Params: { id: string } }>('/api/articles/:id', async (request, reply) => {
  const article = await prisma.article.findUnique({
    where: { id: parseInt(request.params.id) },
    include: {
      source: { select: { title: true } },
      content: true,
      states: { where: { userEmail: request.userEmail } },
    },
  });

  if (!article) {
    return reply.status(404).send({ error: 'Article not found' });
  }

  const mediaLinks = articleMedia(article);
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
    from_feed: article.content?.fromFeed ?? false,
    media_links: mediaLinks,
    has_media: mediaLinks.length > 0,
    is_read: article.states[0]?.isRead ? 1 : 0,
    is_starred: article.states[0]?.isStarred ? 1 : 0,
    notes: article.states[0]?.notes ?? null,
  };
});

fastify.post<{ Params: { id: string } }>('/api/articles/:id/read', async (request) => {
  const articleId = parseInt(request.params.id);

  const userEmail = request.userEmail;

  await prisma.userArticleState.upsert({
    where: { articleId_userEmail: { articleId, userEmail } },
    update: { isRead: true, readAt: new Date() },
    create: { articleId, userEmail, isRead: true, readAt: new Date() },
  });

  return { success: true };
});

fastify.post<{ Params: { id: string } }>('/api/articles/:id/star', async (request) => {
  const articleId = parseInt(request.params.id);

  const userEmail = request.userEmail;

  const current = await prisma.userArticleState.findUnique({
    where: { articleId_userEmail: { articleId, userEmail } },
  });

  const newStarred = !current?.isStarred;

  await prisma.userArticleState.upsert({
    where: { articleId_userEmail: { articleId, userEmail } },
    update: { isStarred: newStarred, starredAt: newStarred ? new Date() : null },
    create: { articleId, userEmail, isStarred: newStarred, starredAt: newStarred ? new Date() : null },
  });

  return { success: true };
});

// Stats endpoint
fastify.get('/api/stats', async () => {
  return getStats();
});

// Articles grouped by source
fastify.get('/api/articles/grouped', async (request) => {
  const sources = await prisma.source.findMany({
    include: {
      articles: {
        where: automaticFeedWhere(),
        include: {
          content: { select: { leadImage: true, author: true, wordCount: true, mediaLinks: true } },
          states: { where: { userEmail: request.userEmail }, select: { isRead: true, isStarred: true } },
        },
        orderBy: { publishedAt: 'desc' },
        take: 10,
      },
      _count: {
        select: { articles: { where: automaticFeedWhere() } },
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
      where: { ...automaticFeedWhere(), sourceId },
      include: {
        content: { select: { leadImage: true, author: true, wordCount: true, mediaLinks: true } },
        states: { where: { userEmail: request.userEmail }, select: { isRead: true, isStarred: true } },
      },
      orderBy: { publishedAt: 'desc' },
      take: parseInt(limit),
      skip: parseInt(offset),
    }),
    prisma.article.count({ where: { ...automaticFeedWhere(), sourceId } }),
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
      has_media: Boolean(a.feedMediaLinks || a.content?.mediaLinks),
      is_read: a.states[0]?.isRead ? 1 : 0,
      is_starred: a.states[0]?.isStarred ? 1 : 0,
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
  // Fill the first pages before accepting requests; continue older rows in
  // small scheduled batches, and keep the app available if classification fails.
  try { await classifyUnclassifiedArticles(prisma, 100); } catch { console.warn('[Language] Initial classification deferred.'); }
  await fastify.listen({ port: PORT, host: '0.0.0.0' });
  console.log(`Backend running at http://localhost:${PORT}`);
  
  // Start the scheduler for auto-fetching
  startScheduler();
} catch (err) {
  fastify.log.error(err);
  await disconnectPrisma();
  process.exit(1);
}
