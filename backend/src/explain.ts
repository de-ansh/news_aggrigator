import type { FastifyPluginAsync } from 'fastify';
import type { PrismaClient } from '@prisma/client';

/**
 * Explain: help to understand an article, using only the server's private models.
 * The embedding model (nomic, already used by Find by meaning) picks the sentences closest to the
 * article's overall meaning; the small writing model (Qwen2.5 1.5B) says them again in plain words.
 * Nothing leaves the server, and nothing is sent to the writer until its approved digest is confirmed.
 */
export type Embed = (inputs: string[], signal: AbortSignal) => Promise<number[][]>;
export type Write = (system: string, user: string, signal: AbortSignal) => Promise<string>;

export const WRITER_MODEL = 'qwen2.5:1.5b';
const WRITER_ORIGIN = 'http://reader-writer:11434';
const LOOPBACK_ORIGIN = 'http://127.0.0.1:11435'; // local development only (READER_WRITER_TRANSPORT=loopback)
// The embedding model gets ~0.85 s per sentence on its CPU share, so long articles are sampled evenly.
const MAX_SENTENCES = 24;
const BATCH = 8;
const MAIN_POINT = 3;
const MAX_TERMS = 8;
const PASSAGE = { min: 20, max: 1500 };
const DEADLINE_MS = 120_000;
// shortcut: in-memory, lost on restart, 200 entries; passages are cheap to explain again.
const PASSAGE_CACHE = 200;

const SYSTEM = 'You rewrite technical text so a curious non-specialist can follow it. Keep every cause and effect in the same order as the text. Keep the important numbers. Replace jargon with everyday words, or explain it in a few words. Never add or guess facts that are not in the text. Write for an adult reader: no analogies, no comparisons, no "it\'s like".';

const flat = (s: string) => s.replace(/\s+/g, ' ').trim();
// Letters only: a browser selection and the stored text differ in footnote numbers, bullets and spacing.
const letters = (s: string) => s.toLowerCase().replace(/[^\p{L}]+/gu, '');

/** The article's sentences worth ranking: not fragments, not runaway lines without full stops. */
export function sentences(text: string): string[] {
  const all = flat(text).split(/(?<=[.!?])\s+/).filter((s) => s.length >= 25 && s.length <= 400);
  if (all.length <= MAX_SENTENCES) return all;
  return Array.from({ length: MAX_SENTENCES }, (_, i) => all[Math.round((i * (all.length - 1)) / (MAX_SENTENCES - 1))]);
}

/** The small model likes "It's like…" comparisons and repeating itself: drop those sentences, never all of them. */
export function tidy(text: string): string {
  const kept: string[] = [];
  for (const s of flat(text).split(/(?<=[.!?])\s+/)) {
    if (/\b(?:(?:it'?s|it is|that'?s|this is) (?:just )?like|just like|like how|similar to how)\b/i.test(s) || kept.includes(s)) continue;
    kept.push(s);
  }
  return kept.length ? kept.join(' ') : flat(text);
}

const LEADING = /^(?:The|A|An|This|That|These|Those|Our|We|In|On|At|For|And|But|When|If|With)\s+/;

/** Terms a reader may want to look up: acronyms and multi-word names, most frequent first. */
export function keyTerms(text: string): string[] {
  const seen = new Map<string, { count: number; first: number }>();
  const add = (term: string, at: number) => {
    const hit = seen.get(term);
    if (hit) hit.count++;
    else seen.set(term, { count: 1, first: at });
  };
  for (const m of text.matchAll(/\b[A-Z][A-Z0-9]{1,5}s?\b/g)) add(m[0].replace(/s$/, ''), m.index);
  for (const m of text.matchAll(/\b[A-Z][a-z]+(?: [A-Z][a-z]+)+\b/g)) {
    const name = m[0].replace(LEADING, '');
    if (name.includes(' ')) add(name, m.index);
  }
  // A multi-word name seen once is usually a heading or a sentence start, not a term.
  for (const [term, { count }] of seen) if (term.includes(' ') && count < 2) seen.delete(term);
  return [...seen].sort(([, a], [, b]) => b.count - a.count || a.first - b.first).slice(0, MAX_TERMS).map(([t]) => t);
}

/** Indexes of the n vectors closest to their average, in their original order. */
function central(vectors: number[][], n: number): number[] {
  const mean = vectors[0].map((_, i) => vectors.reduce((sum, v) => sum + v[i], 0) / vectors.length);
  const score = vectors.map((v, i) => [v.reduce((sum, x, j) => sum + x * mean[j], 0), i]);
  return score.sort((a, b) => b[0] - a[0]).slice(0, n).map(([, i]) => i).sort((a, b) => a - b);
}

/** The private writing model. Configuration is server-side only; off unless enabled with a full digest. */
export function localWriter(env: NodeJS.ProcessEnv, transport: typeof fetch = fetch): Write | null {
  const digest = env.READER_WRITER_DIGEST ?? '';
  if (env.READER_WRITER_ENABLED !== '1' || !/^[a-f0-9]{64}$/.test(digest)) return null;
  const origin = env.READER_WRITER_TRANSPORT === 'loopback' ? LOOPBACK_ORIGIN : WRITER_ORIGIN;
  async function request(path: '/api/tags' | '/api/chat', signal: AbortSignal, body?: unknown): Promise<unknown> {
    const res = await transport(origin + path, { method: body ? 'POST' : 'GET',
      ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}), redirect: 'error', signal });
    if (!res.ok) throw new Error('Local model unavailable');
    const text = await res.text();
    if (text.length > 200_000) throw new Error('Invalid model response');
    return JSON.parse(text);
  }
  return async (system, user, signal) => {
    const tags = (await request('/api/tags', signal)) as { models?: { name?: string; digest?: string }[] };
    if (!Array.isArray(tags.models) || !tags.models.some((m) => m.name === WRITER_MODEL && m.digest === digest)) throw new Error('Approved model unavailable');
    const reply = (await request('/api/chat', signal, { model: WRITER_MODEL, stream: false, keep_alive: '5m',
      options: { temperature: 0.2, repeat_penalty: 1.15, num_predict: 260 }, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] })) as { message?: { content?: unknown } };
    const out = typeof reply.message?.content === 'string' ? reply.message.content.trim() : '';
    if (!out) throw new Error('Invalid model response');
    return tidy(out);
  };
}

type Saved = { mainPoint: string[]; keyTerms: string[]; plain: string | null };
type Refusal = { code: 404 | 503; error: string };

/**
 * Model work can outlast the 30 s the sign-in proxy and Next's /api forwarding allow, so a request waits at
 * most `within` ms and otherwise answers "pending"; the page asks again, joining the same job or collecting
 * its result. One job per key; a result nobody was waiting for is handed to the next ask, once.
 */
function jobs<K, T>(within: number) {
  const running = new Map<K, { done: Promise<T>; collected: boolean }>();
  const uncollected = new Map<K, T>();
  return async (key: K, start: () => Promise<T>): Promise<T | 'pending'> => {
    if (uncollected.has(key)) {
      const result = uncollected.get(key)!;
      uncollected.delete(key);
      return result;
    }
    let job = running.get(key);
    if (!job) {
      const created = { done: start(), collected: false };
      created.done.then((result) => {
        running.delete(key);
        if (created.collected) return;
        if (uncollected.size >= 200) uncollected.delete(uncollected.keys().next().value!);
        uncollected.set(key, result);
      });
      running.set(key, created);
      job = created;
    }
    let timer: NodeJS.Timeout | undefined;
    const result = await Promise.race([job.done, new Promise<'pending'>((r) => (timer = setTimeout(() => r('pending'), within)))]);
    clearTimeout(timer);
    if (result !== 'pending') {
      job.collected = true;
      uncollected.delete(key);
    }
    return result;
  };
}

export const explainRoutes: FastifyPluginAsync<{ db: PrismaClient; embed: Embed | null; write: Write | null; savedWriteMs?: number; answerWithinMs?: number }> = async (fastify, { db, embed, write, savedWriteMs = 20_000, answerWithinMs = 20_000 }) => {
  const passages = new Map<string, string>();
  const plainWords = (title: string, points: string[], ms: number) =>
    write!(SYSTEM, `This is the main point of an article titled "${title}". Say it again in simpler words, in 3 to 4 short sentences. Text:\n\n${points.join(' ')}`, AbortSignal.timeout(ms));

  fastify.get('/api/explain/status', async (request, reply) => {
    if (!request.userEmail) return reply.code(401).send({ error: 'Not signed in' });
    return { enabled: Boolean(embed), simpler: Boolean(write) };
  });

  // One job per article (or passage) at a time: a double tap, a second tab or the page asking again joins it.
  const articleJobs = jobs<number, Saved | Refusal>(answerWithinMs);
  const passageJobs = jobs<string, { simpler: string } | Refusal>(answerWithinMs);
  async function explainOne(id: number): Promise<Saved | Refusal> {
    const article = await db.article.findUnique({ where: { id }, select: { title: true, content: { select: { plainText: true } }, explanation: true } });
    const text = article?.content?.plainText?.trim();
    if (!article || !text) return { code: 404, error: 'Nothing to explain' };

    let saved: Saved;
    if (article.explanation) {
      saved = { mainPoint: JSON.parse(article.explanation.mainPoint), keyTerms: JSON.parse(article.explanation.keyTerms), plain: article.explanation.plain };
    } else {
      const list = sentences(text);
      if (!list.length) return { code: 404, error: 'Nothing to explain' };
      const signal = AbortSignal.timeout(DEADLINE_MS);
      const vectors: number[][] = [];
      try {
        for (let i = 0; i < list.length; i += BATCH) vectors.push(...(await embed!(list.slice(i, i + BATCH).map((s) => 'search_document: ' + s), signal)));
      } catch {
        return { code: 503, error: 'The private model is unavailable. Try again later.' };
      }
      saved = { mainPoint: central(vectors, MAIN_POINT).map((i) => list[i]), keyTerms: keyTerms(text), plain: null };
    }
    if (saved.plain === null && write) {
      // A writer failure still leaves the main point; plain words are tried again next time.
      // A saved main point is already there to show: don't hold it back long for a slow writer.
      saved.plain = await plainWords(article.title, saved.mainPoint, article.explanation ? savedWriteMs : DEADLINE_MS).catch(() => null);
    }
    if (!article.explanation || article.explanation.plain !== saved.plain) {
      const data = { mainPoint: JSON.stringify(saved.mainPoint), keyTerms: JSON.stringify(saved.keyTerms), plain: saved.plain };
      await db.articleExplanation.upsert({ where: { articleId: id }, create: { articleId: id, ...data }, update: data });
    }
    return saved;
  }

  fastify.post<{ Params: { id: string } }>('/api/articles/:id/explain', async (request, reply) => {
    if (!request.userEmail) return reply.code(401).send({ error: 'Not signed in' });
    if (!embed) return reply.code(503).send({ error: 'Explain is off on this server' });
    const id = Number(request.params.id);
    if (!Number.isSafeInteger(id)) return reply.code(404).send({ error: 'Nothing to explain' });
    const result = await articleJobs(id, () => explainOne(id));
    if (result === 'pending') return reply.code(202).send({ pending: true });
    return 'code' in result ? reply.code(result.code).send({ error: result.error }) : result;
  });

  fastify.post<{ Params: { id: string }; Body: { text: string } }>('/api/articles/:id/explain-passage', {
    schema: { body: { type: 'object', required: ['text'], additionalProperties: false, properties: { text: { type: 'string', maxLength: 4000 } } } },
  }, async (request, reply) => {
    if (!request.userEmail) return reply.code(401).send({ error: 'Not signed in' });
    if (!write) return reply.code(503).send({ error: 'Simpler words are off on this server' });
    const passage = flat(request.body.text);
    if (passage.length < PASSAGE.min || passage.length > PASSAGE.max) return reply.code(400).send({ error: `Select ${PASSAGE.min} to ${PASSAGE.max} characters` });
    const id = Number(request.params.id);
    const content = Number.isSafeInteger(id) ? await db.articleContent.findUnique({ where: { articleId: id }, select: { plainText: true } }) : null;
    // Only text from this article: the endpoint is not a general chatbot.
    const wanted = letters(passage);
    if (!content?.plainText || wanted.length < 10 || !letters(content.plainText).includes(wanted)) return reply.code(400).send({ error: 'Select text from this article' });
    const hit = passages.get(passage);
    if (hit) return { simpler: hit };
    const result = await passageJobs(passage, async () => {
      try {
        const simpler = await write(SYSTEM, `Rewrite this in simpler words, in 3 to 5 short sentences. Text:\n\n${passage}`, AbortSignal.timeout(DEADLINE_MS));
        if (passages.size >= PASSAGE_CACHE) passages.delete(passages.keys().next().value!);
        passages.set(passage, simpler);
        return { simpler };
      } catch {
        return { code: 503 as const, error: 'The private model is unavailable. Try again later.' };
      }
    });
    if (result === 'pending') return reply.code(202).send({ pending: true });
    return 'code' in result ? reply.code(result.code).send({ error: result.error }) : result;
  });
};
