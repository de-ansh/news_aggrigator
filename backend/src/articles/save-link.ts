import type { FastifyPluginAsync } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { createHash } from 'node:crypto';
import { publicDestination } from '../services/public-fetch.js';
import { importMediumArticle, pastedContent, PASTE_MIN_WORDS, readPage } from '../services/feed-service.js';
import { isMediumHost, MediumProblem } from '../services/medium.js';

class LinkProblem extends Error {}
const TRACKING = /^(utm_\w+|fbclid|gclid|mc_cid|mc_eid|ref_src|igshid)$/i;

/**
 * The page to fetch, refusing addresses that point inside this server's network.
 * The shared page transport additionally resolves, validates and pins every destination.
 */
export function linkToFetch(value: string): URL {
  try { return publicDestination(value.trim()); }
  catch { throw new LinkProblem('Enter the address of a public web page (https://…).'); }
}

/** The address it is filed under: no tracking parameters, so the same page shared twice is one article. */
export function linkKey(u: URL): string {
  const k = new URL(u.href);
  for (const name of [...k.searchParams.keys()]) if (TRACKING.test(name)) k.searchParams.delete(name);
  return k.href;
}

type Read = typeof readPage;

/** Save any web page to read here; when it can't be read, the owner can paste its text instead. Owner only. */
export const saveLinkRoutes: FastifyPluginAsync<{ db: PrismaClient; read?: Read }> = async (app, { db, read = readPage }) => {
  app.post<{ Body: { url: string; title?: string; text?: string } }>(
    '/api/articles/save',
    {
      bodyLimit: 550_000,
      schema: { body: { type: 'object', required: ['url'], additionalProperties: false, properties: { url: { type: 'string', maxLength: 4096 }, title: { type: 'string', maxLength: 500 }, text: { type: 'string', maxLength: 500_000 } } } },
    },
    async (request, reply) => {
      if (!request.isAdmin) return reply.code(403).send({ error: 'Owner only' });
      const { title, text } = request.body;
      try {
        const url = linkToFetch(request.body.url);
        if (isMediumHost(url.hostname)) return await importMediumArticle({ url: url.href, title, text }, db);
        const canonical = linkKey(url);
        const guid = 'link:' + createHash('sha256').update(canonical).digest('hex');
        if (!text?.trim()) {
          const existing = await db.article.findUnique({ where: { guid }, select: { id: true } });
          if (existing) return existing;
          // Curated lists can point to an already fetched publisher article. Open its
          // full reader copy without creating a duplicate or replacing private state.
          const published = await db.article.findFirst({ where: { canonicalUrl: canonical, status: 'extracted', content: { is: { fromFeed: false, wordCount: { gt: 0 } } } }, select: { id: true }, orderBy: { id: 'asc' } });
          if (published) return published;
        }
        let content, pageTitle: string | undefined;
        if (text?.trim()) {
          if (!title?.trim()) throw new LinkProblem('Enter a title for the pasted article.');
          content = { ...pastedContent(text, canonical), author: null };
          if (content.wordCount < PASTE_MIN_WORDS) throw new LinkProblem(`That's only ${content.wordCount} words: paste the whole article.`);
        } else {
          try {
            ({ title: pageTitle, ...content } = await read(url.href));
          } catch {
            return reply.code(422).send({ error: 'Clean Reader couldn’t read this page: the site may block readers or be busy. Open it, copy the article’s text and paste it here.', canPaste: true });
          }
        }
        const name = (title?.trim() || pageTitle?.trim() || url.hostname).slice(0, 500);
        const saved = await db.$transaction(async (tx) => {
          const source = await tx.source.upsert({ where: { feedUrl: 'manual:links' }, update: {}, create: { type: 'manual', feedUrl: 'manual:links', title: 'Saved links' } });
          const article = await tx.article.upsert({
            where: { guid },
            create: { guid, sourceId: source.id, title: name, canonicalUrl: canonical, publishedAt: new Date(), status: 'extracted' },
            update: { title: name, status: 'extracted' },
          });
          const data = { ...content, fromFeed: false };
          await tx.articleContent.upsert({ where: { articleId: article.id }, create: { articleId: article.id, ...data }, update: data });
          return article;
        });
        return { id: saved.id };
      } catch (err) {
        if (err instanceof LinkProblem || err instanceof MediumProblem) return reply.code(422).send({ error: err.message });
        throw err;
      }
    },
  );
};
