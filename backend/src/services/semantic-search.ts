import type { FastifyPluginAsync } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { createHash } from 'node:crypto';

export const MODEL = 'nomic-embed-text:v1.5';
const LOOPBACK_ORIGIN = 'http://127.0.0.1:11434';
const PRIVATE_ORIGIN = 'http://reader-embedding:11434';
const DIMENSIONS = 768;
const MAX_TEXT = 1800;
const LIMIT = 200;
type Kind = 'article' | 'article-highlight' | 'book-highlight' | 'article-note';
type Passage = { kind: Kind; itemId: number; title: string; text: string };
type Embed = (inputs: string[], signal: AbortSignal) => Promise<number[][]>;

/** Configuration is server-side only: never accept an embedding origin or model from a browser. */
export function localEmbedding(env: NodeJS.ProcessEnv, transport: typeof fetch = fetch): Embed | null {
  if (env.SEMANTIC_SEARCH_ENABLED !== '1' || !/^[a-f0-9]{64}$/.test(env.SEMANTIC_MODEL_DIGEST ?? '')) return null;
  const mode = env.SEMANTIC_MODEL_TRANSPORT ?? 'loopback';
  if (mode !== 'loopback' && mode !== 'private-compose') return null;
  const origin = mode === 'private-compose' ? PRIVATE_ORIGIN : LOOPBACK_ORIGIN;
  const digest = env.SEMANTIC_MODEL_DIGEST;
  async function request(path: '/api/tags' | '/api/embed', signal: AbortSignal, body?: unknown) {
    const res = await transport(origin + path, { method: body ? 'POST' : 'GET',
      ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
      redirect: 'error', signal });
    if (!res.ok || !res.body) throw new Error('Local model unavailable');
    // Do not trust a malformed response or let an oversized response exhaust memory.
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = []; let length = 0;
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        length += value.byteLength;
        if (length > 400000) throw new Error('Invalid model response');
        chunks.push(value);
      }
      return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
    } finally { await reader.cancel().catch(() => {}); }
  }
  return async (inputs, signal) => {
    // Verify the operator's approved manifest before sending any private text, even on subsequent batches.
    const tags = await request('/api/tags', signal) as { models?: { name?: string; digest?: string }[] };
    if (!Array.isArray(tags.models) || !tags.models.some(model => model.name === MODEL && model.digest === digest)) {
      throw new Error('Approved model unavailable');
    }
    const result = await request('/api/embed', signal, { model: MODEL, input: inputs, truncate: false, keep_alive: '1m' }) as { embeddings?: unknown };
    if (!Array.isArray(result.embeddings) || result.embeddings.length !== inputs.length) throw new Error('Invalid embeddings');
    return result.embeddings.map(normalize);
  };
}

function normalize(value: unknown): number[] {
  if (!Array.isArray(value) || value.length !== DIMENSIONS || !value.every(x => typeof x === 'number' && Number.isFinite(x))) throw new Error('Invalid embedding');
  const norm = Math.hypot(...value);
  if (!Number.isFinite(norm) || norm === 0) throw new Error('Invalid embedding');
  return value.map(x => x / norm);
}

// Only saved material and explicitly created annotations, never the entire feed or Drive document bytes.
// SQL SUBSTR bounds selected text before copying it out of SQLite. Queries use Prisma's bound parameters.
export async function loadPassages(db: PrismaClient, owner: string): Promise<Passage[]> {
  const articles = await db.$queryRaw<{ itemId: number; title: string; text: string | null }[]>`
    SELECT a.id AS "itemId", substr(a.title,1,300) AS title, substr(c.plain_text,1,5400) AS text
    FROM user_article_state s JOIN articles a ON a.id=s.article_id LEFT JOIN article_content c ON c.article_id=a.id
    WHERE s.user_email=${owner} AND s.is_starred=TRUE ORDER BY s.starred_at DESC NULLS LAST,a.id DESC LIMIT ${LIMIT}
  `;
  const notes = await db.$queryRaw<Passage[]>`
    SELECT 'article-note' AS kind, a.id AS "itemId", substr(a.title,1,300) AS title, substr(s.notes,1,1800) AS text
    FROM user_article_state s JOIN articles a ON a.id=s.article_id
    WHERE s.user_email=${owner} AND s.notes IS NOT NULL AND trim(s.notes)<>'' ORDER BY s.id DESC LIMIT ${LIMIT}
  `;
  const highlights = await db.$queryRaw<Passage[]>`
    SELECT 'article-highlight' AS kind, a.id AS "itemId", substr(a.title,1,300) AS title,
      substr(m.note,1,900)||${'\n'}||substr(m.excerpt,1,900) AS text
    FROM article_marks m JOIN articles a ON a.id=m.article_id
    WHERE m.user_email=${owner} ORDER BY m.updated_at DESC,m.id DESC LIMIT ${LIMIT}
  `;
  const books = await db.$queryRaw<Passage[]>`
    SELECT 'book-highlight' AS kind, b.id AS "itemId", substr(b.title,1,300) AS title,
      substr(m.note,1,900)||${'\n'}||substr(m.excerpt,1,900) AS text
    FROM book_marks m JOIN books b ON b.id=m.book_id
    WHERE b.user_email=${owner} AND m.kind='highlight' ORDER BY m.updated_at DESC,m.id DESC LIMIT ${LIMIT}
  `;
  const docs: Passage[] = [];
  for (const article of articles) {
    const text = article.text?.trim() || '';
    for (let i = 0; i < text.length; i += MAX_TEXT) {
      docs.push({ kind: 'article', itemId: article.itemId, title: article.title, text: text.slice(i, i + MAX_TEXT).trim() });
    }
    if (!text) docs.push({ kind: 'article', itemId: article.itemId, title: article.title, text: article.title });
  }
  return [...docs, ...notes, ...highlights, ...books].filter(p => p.text.trim());
}

const documentText = (p: Passage) => 'search_document: ' + p.title + '\n' + p.text;
const keyOf = (p: Passage) => createHash('sha256').update(documentText(p)).digest('hex');

export const semanticRoutes: FastifyPluginAsync<{ db: PrismaClient; embed: Embed | null; waitMs?: number }> = async (app, { db, embed, waitMs = 20000 }) => {
  let active = false;
  // Process memory only: vectors are never written to disk and are rebuilt after a restart.
  // The model is too slow here (0.65 CPU, ~12 s per long passage) to embed every passage on each search.
  const prepared = new Map<string, Map<string, Float32Array>>();
  const building = new Map<string, Promise<void>>();
  function prepare(owner: string, missing: Passage[], vectors: Map<string, Float32Array>) {
    const running = building.get(owner);
    if (running || !missing.length || !embed) return running;
    const run = (async () => {
      // One passage at a time, so a search's query never queues behind a long batch.
      for (const p of missing) {
        const [v] = await embed([documentText(p)], AbortSignal.timeout(120000));
        vectors.set(keyOf(p), Float32Array.from(v));
      }
    })().catch(() => {}).finally(() => building.delete(owner));
    building.set(owner, run);
    return run;
  }
  app.get('/api/semantic/status', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
    return { enabled: Boolean(embed) };
  });
  app.post<{ Body: { query?: unknown; consent?: unknown } }>('/api/semantic/search', { bodyLimit: 4096 }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (!embed) return reply.code(503).send({ error: 'Private semantic search is not configured.' });
    if (!request.userEmail || !request.isAdmin) return reply.code(403).send({ error: 'Owner access required.' });
    const query = typeof request.body?.query === 'string' ? request.body.query.trim() : '';
    if (!query || query.length > 400 || request.body?.consent !== true) return reply.code(400).send({ error: 'Enter a query up to 400 characters and confirm local processing.' });
    if (active) return reply.code(429).send({ error: 'A search is already running. Try again shortly.' });
    active = true;
    try {
      const owner = request.userEmail;
      // Fresh list every time, so unsaved or deleted items drop out (and out of memory) at once.
      const passages = await loadPassages(db, owner);
      const vectors = prepared.get(owner) ?? new Map<string, Float32Array>();
      prepared.set(owner, vectors);
      const keys = new Set(passages.map(keyOf));
      for (const key of vectors.keys()) if (!keys.has(key)) vectors.delete(key);
      if (!passages.length) return { matches: [], passagesSearched: 0, passagesPending: 0 };
      const run = prepare(owner, passages.filter(p => !vectors.has(keyOf(p))), vectors);
      const [q] = await embed(['search_query: ' + query], AbortSignal.timeout(45000));
      if (run) {
        let timer: NodeJS.Timeout | undefined;
        await Promise.race([run, new Promise(r => { timer = setTimeout(r, waitMs); })]);
        clearTimeout(timer);
      }
      const matches: (Passage & { score: number })[] = [];
      for (const p of passages) {
        const v = vectors.get(keyOf(p));
        if (v) matches.push({ ...p, score: q.reduce((sum, x, k) => sum + x * v[k], 0) });
      }
      // One winning passage per source+type. Scores are ranking signals, not probabilities or factual answers.
      const unique = new Map<string, Passage & { score: number }>();
      for (const p of matches.sort((a, b) => b.score - a.score)) {
        const key = p.kind + ':' + p.itemId;
        if (p.score > 0 && !unique.has(key)) unique.set(key, p);
      }
      return { matches: [...unique.values()].slice(0, 10).map(p => ({ ...p, text: p.text.slice(0, 560) })),
        passagesSearched: matches.length, passagesPending: passages.length - matches.length };
    } catch { return reply.code(503).send({ error: 'Local semantic search is unavailable. No cloud fallback was used.' }); }
    finally { active = false; }
  });
};
