import type { FastifyInstance } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { isFinished } from './books/progress.js';

const RECENT_DAYS = 120;

/**
 * A reader's own reading stats. Dates go out raw so the page can count weeks and streaks in the reader's time zone.
 * There is no reading-time tracking: "read" means an article was opened, and a book day is its last progress save.
 */
export async function statsRoutes(fastify: FastifyInstance, opts: { db: PrismaClient }) {
  const { db } = opts;

  fastify.get('/api/reading-stats', async (request, reply) => {
    const userEmail = request.userEmail;
    if (!userEmail) return reply.status(401).send({ error: 'Not signed in' });
    const since = new Date(Date.now() - RECENT_DAYS * 86_400_000);
    const read = { userEmail, isRead: true };

    const [articlesRead, words, recent, books, articleHighlights, bookHighlights] = await Promise.all([
      db.userArticleState.count({ where: read }),
      db.articleContent.aggregate({ _sum: { wordCount: true }, where: { article: { states: { some: read } } } }),
      db.userArticleState.findMany({ where: { ...read, readAt: { gte: since } }, select: { readAt: true } }),
      db.book.findMany({ where: { userEmail }, select: { title: true, progress: { select: { percent: true, finished: true, updatedAt: true } } } }),
      db.articleMark.count({ where: { userEmail } }),
      db.bookMark.count({ where: { kind: 'highlight', book: { userEmail } } }),
    ]);

    const started = books.flatMap((b) => (b.progress ? [{ title: b.title, ...b.progress }] : []));
    const done = started.filter((p) => isFinished(p.percent, p.finished));
    return {
      articlesRead,
      wordsRead: words._sum.wordCount ?? 0,
      recentReads: recent.flatMap((r) => (r.readAt ? [r.readAt.toISOString()] : [])),
      bookDays: started.filter((p) => p.updatedAt >= since).map((p) => p.updatedAt.toISOString()),
      books: {
        reading: started.length - done.length,
        // shortcut: the last save stands in for the finish date, as no finish date is stored.
        finished: done.map((p) => ({ title: p.title, at: p.updatedAt.toISOString() })),
      },
      highlights: articleHighlights + bookHighlights,
    };
  });
}
