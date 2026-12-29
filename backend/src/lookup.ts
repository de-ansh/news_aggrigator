import { publicFetch } from './services/public-fetch.js';
import type { FastifyInstance } from 'fastify';

/**
 * Look up selected text: dictionary meanings (Free Dictionary API) for a single word, and a Wikipedia summary.
 * Asked from the server so the reader's own browser never contacts those sites.
 */
export interface LookUp {
  word: string;
  phonetic: string | null;
  meanings: { partOfSpeech: string; definitions: string[] }[];
  wiki: { title: string; extract: string; url: string } | null;
}

const MAX_WORDS = 4;
const PER_PART = 3;
const TIMEOUT_MS = 5000;
const UA = 'CleanReader/1.0 (self-hosted reader)'; // Wikipedia asks API clients to name themselves
// shortcut: in-memory, lost on restart, 500 entries; fine for one server.
const CACHE_SIZE = 500;

type Dict = { phonetic?: string; phonetics?: { text?: string }[]; meanings?: { partOfSpeech?: string; definitions?: { definition?: string }[] }[] }[];
type Wiki = { type?: string; title?: string; extract?: string; content_urls?: { desktop?: { page?: string } } };

export async function lookUpRoutes(fastify: FastifyInstance, opts: { fetch?: typeof fetch }) {
  const get = opts.fetch ?? ((input: string | URL | Request, init?: RequestInit) => publicFetch(input, init, 512 * 1024));
  const cache = new Map<string, LookUp>();

  // failed: offline, slow or down (not "not found"), so the answer is shown but not cached.
  const json = async <T>(url: string): Promise<{ data: T | null; failed: boolean }> => {
    try {
      const res = await get(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (res.ok) return { data: (await res.json()) as T, failed: false };
      return { data: null, failed: res.status !== 404 };
    } catch {
      return { data: null, failed: true };
    }
  };

  fastify.get<{ Querystring: { q?: string } }>('/api/look-up', async (request, reply) => {
    if (!request.userEmail) return reply.status(401).send({ error: 'Not signed in' });
    // Selections often carry punctuation: "Serendipity." or “word”.
    const text = String(request.query.q ?? '').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').replace(/\s+/g, ' ');
    const words = text ? text.split(' ').length : 0;
    if (!words || words > MAX_WORDS || text.length > 80) return reply.status(400).send({ error: `Select 1 to ${MAX_WORDS} words to look up` });

    const key = text.toLowerCase();
    const hit = cache.get(key);
    if (hit) return hit;

    const title = (text[0].toUpperCase() + text.slice(1)).replace(/ /g, '_');
    const [d, w] = await Promise.all([
      words === 1 ? json<Dict>(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(key)}`) : { data: null, failed: false },
      json<Wiki>(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`),
    ]);
    const dict = d.data;
    const wiki = w.data;

    const entries = Array.isArray(dict) ? dict : [];
    const meanings = new Map<string, string[]>();
    for (const m of entries.flatMap((e) => e.meanings ?? [])) {
      const part = m.partOfSpeech ?? '';
      const list = meanings.get(part) ?? [];
      for (const d of m.definitions ?? []) if (d.definition && list.length < PER_PART) list.push(d.definition);
      meanings.set(part, list);
    }
    const answer: LookUp = {
      word: key,
      phonetic: entries.flatMap((e) => [e.phonetic, ...(e.phonetics ?? []).map((p) => p.text)]).find((p) => p) ?? null,
      meanings: [...meanings].filter(([, d]) => d.length).map(([partOfSpeech, definitions]) => ({ partOfSpeech, definitions })),
      wiki:
        wiki && wiki.type !== 'disambiguation' && wiki.extract && wiki.title
          ? { title: wiki.title, extract: wiki.extract, url: wiki.content_urls?.desktop?.page ?? `https://en.wikipedia.org/wiki/${title}` }
          : null,
    };
    if (d.failed || w.failed) return answer;
    if (cache.size >= CACHE_SIZE) cache.delete(cache.keys().next().value!);
    cache.set(key, answer);
    return answer;
  });
}
