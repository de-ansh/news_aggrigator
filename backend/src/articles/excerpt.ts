import { Prisma, type PrismaClient } from '@prisma/client';

const MAX = 240;

/** What a list card says about an article: its first two sentences, at most about 240 characters. */
export function excerpt(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  const two = flat.match(/^(?:.*?[.!?](?=\s|$)){1,2}/)?.[0] ?? flat;
  if (two.length <= MAX) return two;
  const cut = two.slice(0, MAX);
  return `${cut.slice(0, cut.lastIndexOf(' ') > 0 ? cut.lastIndexOf(' ') : MAX)}…`;
}

/** Excerpts for many articles, reading only the start of each text rather than whole articles. */
export async function excerpts(db: PrismaClient, ids: number[]): Promise<Map<number, string>> {
  if (!ids.length) return new Map();
  const rows = await db.$queryRaw<{ id: number; head: string | null }[]>`
    SELECT article_id AS id, substr(plain_text, 1, 600) AS head FROM article_content WHERE article_id IN (${Prisma.join(ids)})`;
  return new Map(rows.flatMap((r) => (r.head ? [[Number(r.id), excerpt(r.head)] as [number, string]] : [])));
}
