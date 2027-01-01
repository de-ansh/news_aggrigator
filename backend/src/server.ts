import { sqliteWrite } from './lib/sqlite-write.js';
import {learningRoutes} from './learning/routes.js';
import {stopPublisherWorker} from './services/publisher-worker-client.js';
import { publicDestination } from './services/public-fetch.js';
import { SCALE_ENGINEER_BLOG } from './services/scale-engineer.js';
import { articleMedia } from './services/article-media.js';
import { episodeTranscriptRoutes } from './services/episode-transcripts.js';
import { articleFeedRoutes } from './articles/feed-routes.js';
import { failedArticleRoutes } from './articles/failed.js';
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
import { muteRoutes } from './articles/mutes.js';
import { sourceHealthRoutes } from './sources/health.js';
import { sourceToolRoutes } from './sources/routes.js';
import { sectionRoutes } from './sources/sections.js';
import { saveLinkRoutes } from './articles/save-link.js';
import { readingHistoryRoutes } from './articles/history.js';
import { statsRoutes } from './stats.js';
import { inboxRoutes } from './articles/inbox.js';
import { editionRoutes } from './articles/edition.js';
import { lookUpRoutes } from './lookup.js';
import { collectionRoutes } from './books/collections.js';
import { savedArticleRoutes } from './articles/saved-collections.js';
import { savedFeedRoutes } from './articles/saved-feed.js';
import { driveRoutes, googleOAuth } from './drive/routes.js';
import { parseKey } from './drive/crypto.js';
import { getStats, feedRefresh } from './services/feed-service.js';
import { installOwnerAuth } from './owner-auth.js';
import { positiveId } from './lib/positive-id.js';
import { mediumRoutes } from './services/medium-routes.js';
import { vaultRoutes } from './vault.js';
import { smartShelfRoutes } from './articles/smart-shelves.js';
import { speechAudioRoutes } from './services/speech-audio.js';
import { newsletterRoutes } from './services/newsletter-routes.js';
import { semanticRoutes, localEmbedding } from './services/semantic-search.js';
import { explainRoutes, localWriter } from './explain.js';
import { explainAhead, activity } from './explain-ahead.js';

const fastify = Fastify({ logger: true });

await fastify.register(cors, {
  origin: ['http://localhost:4001', 'http://localhost:4001', 'http://localhost:5000'],
  methods: ['GET', 'POST', 'DELETE', 'PUT', 'PATCH'],
  exposedHeaders: ['X-Reader-Speech-Offsets','X-Reader-Saved-Cursor'],
});

// In production, oauth2-proxy signs users in with Google and passes their email in X-Forwarded-Email; Caddy strips any copy
// the browser sends, and only the proxy can reach this app. Without ADMIN_EMAIL (local dev) there is no login: everyone is admin.
installOwnerAuth(fastify, process.env.ADMIN_EMAIL);
// Background model work waits while the app is in use (health checks don't count).
fastify.addHook('onRequest', async (request) => { if (request.url.startsWith('/api/')) activity.note(); });
fastify.get('/healthz', async (_request, reply) => {
  if (process.env.READER_DATABASE_ENGINE === 'postgresql') {
    try { await prisma.$queryRaw`SELECT 1`; }
    catch { return reply.code(503).send({ ok: false }); }
  }
  return { ok: true };
});

async function requireAdmin(request: FastifyRequest, reply: FastifyReply) {
  if (!request.isAdmin) return reply.status(403).send({ error: 'Admins only' });
}

fastify.get('/api/me', async (request) => ({ email: request.userEmail, isAdmin: request.isAdmin }));

// Books (each user's own, from their Google Drive)
await fastify.register(bookRoutes, { db: prisma });
await fastify.register(articleMarkRoutes, { db: prisma });
await fastify.register(articleProgressRoutes, { db: prisma });
await fastify.register(learningRoutes, { db: prisma });
await fastify.register(episodeTranscriptRoutes, { db: prisma });
await fastify.register(listenQueueRoutes, { db: prisma });
await fastify.register(pastedTextRoutes, { db: prisma });
await fastify.register(muteRoutes, { db: prisma });
await fastify.register(articleFeedRoutes, { db: prisma });
await fastify.register(failedArticleRoutes, { db: prisma });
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
await fastify.register(savedFeedRoutes, { db: prisma });
await fastify.register(vaultRoutes, { db: prisma });
await fastify.register(smartShelfRoutes, { db: prisma });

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

  await sqliteWrite(prisma, tx => tx.source.upsert({
    where: { feedUrl: feed_url },
    update: {},
    create: { type, feedUrl: feed_url, title },
  }));

  return { success: true };
});

fastify.delete<{ Params: { id: string } }>('/api/sources/:id', { preHandler: requireAdmin }, async (request, reply) => {
  if (positiveId(request.params.id) === null) return reply.status(404).send({ error: 'Source not found' });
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
let prepareAhead: ((id: number) => Promise<boolean>) | undefined;
await fastify.register(explainRoutes, { db: prisma, embed, write: localWriter(process.env), ahead: (p) => { prepareAhead = p; } });

fastify.get<{ Params: { id: string } }>('/api/articles/:id', async (request, reply) => {
  const id = positiveId(request.params.id);
  if (id === null) return reply.status(404).send({ error: 'Article not found' });
  const article = await prisma.article.findUnique({
    where: { id },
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

fastify.post<{ Params: { id: string } }>('/api/articles/:id/read', async (request, reply) => {
  const articleId = positiveId(request.params.id);
  if (articleId === null || !(await prisma.article.findUnique({ where: { id: articleId }, select: { id: true } }))) return reply.status(404).send({ error: 'Article not found' });

  const userEmail = request.userEmail;

  await sqliteWrite(prisma, tx => tx.userArticleState.upsert({
    where: { articleId_userEmail: { articleId, userEmail } },
    update: { isRead: true, readAt: new Date() },
    create: { articleId, userEmail, isRead: true, readAt: new Date() },
  }));

  return { success: true };
});

fastify.post<{ Params: { id: string } }>('/api/articles/:id/star', async (request, reply) => {
  const articleId = positiveId(request.params.id);
  if (articleId === null || !(await prisma.article.findUnique({ where: { id: articleId }, select: { id: true } }))) return reply.status(404).send({ error: 'Article not found' });

  const userEmail = request.userEmail;

  const current = await prisma.userArticleState.findUnique({
    where: { articleId_userEmail: { articleId, userEmail } },
  });

  const newStarred = !current?.isStarred;

  await sqliteWrite(prisma, tx => tx.userArticleState.upsert({
    where: { articleId_userEmail: { articleId, userEmail } },
    update: { isStarred: newStarred, starredAt: newStarred ? new Date() : null },
    create: { articleId, userEmail, isStarred: newStarred, starredAt: newStarred ? new Date() : null },
  }));

  return { success: true };
});

// Stats endpoint
fastify.get('/api/stats', async () => {
  return getStats();
});

const PORT = parseInt(process.env.PORT || '4000');

const shutdown = async () => {
  stopPublisherWorker();
  await disconnectPrisma();
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

try {
  // Fill the first pages before accepting requests; continue older rows in
  // small scheduled batches, and keep the app available if classification fails.
  try { await classifyUnclassifiedArticles(prisma, 100); } catch { console.warn('[Language] Initial classification deferred.'); }
  if (process.env.READER_DATABASE_ENGINE === 'postgresql') {
    await prisma.source.findFirst({ select: { id: true } });
  }
  await fastify.listen({ port: PORT, host: '0.0.0.0' });
  console.log(`Backend running at http://localhost:${PORT}`);
  
  // Start the scheduler for auto-fetching
  startScheduler({ explainAhead: process.env.READER_EXPLAIN_AHEAD === '1' && prepareAhead ? explainAhead({ db: prisma, prepare: prepareAhead, isQuiet: () => activity.quietFor(120_000) }) : undefined });
} catch (err) {
  fastify.log.error(err);
  await disconnectPrisma();
  process.exit(1);
}
