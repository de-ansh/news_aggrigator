import type { Prisma, PrismaClient } from '@prisma/client';

/** When someone last used the app; background model work waits for a pause. */
export const activity = {
  last: 0,
  note(now = Date.now()) { this.last = now; },
  quietFor(ms: number, now = Date.now()) { return now - this.last >= ms; },
};

const MIN_WORDS = 300;
const LONG_WORDS = 1200;
// Most likely to be explained first: what you saved, then postmortems, then long articles you opened.
const PRIORITIES: Prisma.ArticleWhereInput[] = [
  { states: { some: { isStarred: true } } },
  { source: { section: 'Postmortems' } },
  { progress: { some: {} }, content: { is: { wordCount: { gte: LONG_WORDS } } } },
];

/** One article per call, so Explain opens at once later. Returns the article prepared, or null. */
export function explainAhead({ db, prepare, isQuiet }: { db: PrismaClient; prepare: (id: number) => Promise<boolean>; isQuiet: () => boolean }) {
  // shortcut: in memory, so a failed article is tried again after a restart; store failures if that wastes time.
  const tried = new Set<number>();
  return async (): Promise<number | null> => {
    if (!isQuiet()) return null;
    for (const priority of PRIORITIES) {
      const next = await db.article.findFirst({
        where: { AND: [{ status: 'extracted', explanation: { is: null }, content: { is: { wordCount: { gte: MIN_WORDS } } }, id: { notIn: [...tried] } }, priority] },
        orderBy: [{ publishedAt: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }],
        select: { id: true },
      });
      if (!next) continue;
      tried.add(next.id);
      await prepare(next.id);
      return next.id;
    }
    return null;
  };
}
