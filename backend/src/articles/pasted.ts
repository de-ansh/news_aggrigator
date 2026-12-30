import { sqliteWrite } from '../lib/sqlite-write.js';
import type { FastifyPluginAsync } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { articleLanguage } from './language.js';
import { decodeMedia, encodeMedia, mergeMedia } from '../services/article-media.js';
import { PASTE_MIN_WORDS, pastedContent, pastedHtmlContent } from '../services/feed-service.js';

/**
 * The owner pastes an article's full text (copied where they can read it, e.g. logged in on X), replacing the short
 * summary Clean Reader could get. The workspace is the owner's alone (owner-auth), so pasted text is never shown to others.
 */
export const pastedTextRoutes: FastifyPluginAsync<{ db: PrismaClient }> = async (app, { db }) => {
  app.put<{ Params: { id: number }; Body: { text: string; html?: string } }>(
    '/api/articles/:id/text',
    {
      bodyLimit: 550_000,
      schema: {
        params: { type: 'object', required: ['id'], properties: { id: { type: 'integer', minimum: 1 } } },
        body: { type: 'object', required: ['text'], additionalProperties: false, properties: { text: { type: 'string', maxLength: 500_000 }, html: { type: 'string', maxLength: 400_000 } } },
      },
    },
    async (request, reply) => {
      if (!request.isAdmin) return reply.code(403).send({ error: 'Owner only' });
      const article = await db.article.findUnique({ where: { id: request.params.id }, select: { id: true, title:true, canonicalUrl: true, content: { select: { mediaLinks: true } } } });
      if (!article) return reply.code(404).send({ error: 'Article not found' });
      // The clipboard's formatted copy when there is one; plain text otherwise, or when the HTML holds no article.
      const html = request.body.html?.trim() ? pastedHtmlContent(request.body.html, article.canonicalUrl) : null;
      const content = html && html.wordCount >= PASTE_MIN_WORDS ? html : pastedContent(request.body.text, article.canonicalUrl);
      if (content.wordCount < PASTE_MIN_WORDS) return reply.code(422).send({ error: `That's only ${content.wordCount} words: paste the whole article.` });
      const mediaLinks = encodeMedia(mergeMedia(decodeMedia(article.content?.mediaLinks),decodeMedia(content.mediaLinks)));
      const data = { ...content, mediaLinks, fromFeed: false };
      const language=articleLanguage(article.title,content.plainText);
      await sqliteWrite(db, async tx => {
        await tx.articleContent.upsert({ where: { articleId: article.id }, create: { articleId: article.id, ...data }, update: data });
        await tx.article.update({ where: { id: article.id }, data: { status: 'extracted', nextTryAt: null, language } });
      });
      return { wordCount: content.wordCount };
    },
  );
};
