// Public Web search only: fixed official endpoints, bounded index metadata, no article fetch.
export type PublicHit = { title: string; url: string; snippet: string };
export type PublicSearchResult = { status: 'completed' | 'rate_limited' | 'unavailable'; hits: PublicHit[] };
export type PublicSearch = (query: string, sufficient?: (hits: PublicHit[]) => boolean) => Promise<PublicSearchResult>;

type Provider = { name: 'exa' | 'tavily'; key: string };
type Configuration = { exaKey?: string; tavilyKey?: string; mode?: string; transport?: typeof fetch; now?: () => number };
type ProviderResult = PublicSearchResult & { retryAfter?: number };
const unavailable = (): PublicSearchResult => ({ status: 'unavailable', hits: [] });
const limited = (): PublicSearchResult => ({ status: 'rate_limited', hits: [] });
const MAX_BYTES = 256_000;
const MAX_RESULTS = 8;
const MAX_CACHE = 128;
const MAX_REQUESTS_PER_MINUTE = 6;
const MAX_CONCURRENT = 2;
const POSITIVE_TTL = 15 * 60_000;
const EMPTY_TTL = 2 * 60_000;
const RATE_COOLDOWN = 5 * 60_000;
const FAILURE_COOLDOWN = 30_000;

function retryTime(value: string | null, now: number): number {
  if (value) {
    const delay = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - now;
    if (Number.isFinite(delay) && delay > 0) return Math.max(RATE_COOLDOWN, delay);
  }
  return RATE_COOLDOWN;
}

async function queryProvider(provider: Provider, query: string, transport: typeof fetch, now: () => number): Promise<ProviderResult> {
  try {
    const exa = provider.name === 'exa';
    const result = await transport(exa ? 'https://api.exa.ai/search' : 'https://api.tavily.com/search', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(7000),
      headers: { 'Content-Type': 'application/json',
        ...(provider.key ? { Authorization: 'Bearer ' + provider.key } : { 'X-Tavily-Access-Mode': 'keyless' }) },
      body: JSON.stringify(exa
        ? { query, type: 'lite', numResults: MAX_RESULTS, contents: { text: false, highlights: { maxCharacters: 500 } } }
        : { query, search_depth: 'basic', max_results: MAX_RESULTS, include_answer: false, include_raw_content: false,
            include_images: false, auto_parameters: false }),
    });
    if (!result.ok) {
      await result.body?.cancel();
      return [402, 429, 432, 433].includes(result.status)
        ? { ...limited(), retryAfter: retryTime(result.headers.get('Retry-After'), now()) }
        : { ...unavailable(), retryAfter: [401,403].includes(result.status) ? RATE_COOLDOWN : FAILURE_COOLDOWN };
    }
    if (!result.body) return unavailable();
    // Bound memory use even if Content-Length is missing or compressed.
    const reader = result.body.getReader();
    const decoder = new TextDecoder();
    let total = 0, body = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BYTES) { await reader.cancel(); return unavailable(); }
      body += decoder.decode(value, { stream: true });
    }
    const data = JSON.parse(body + decoder.decode()) as { results?: unknown[] };
    if (!Array.isArray(data.results)) return unavailable();
    const hits: PublicHit[] = [];
    for (const entry of data.results.slice(0, MAX_RESULTS)) {
      if (!entry || typeof entry !== 'object') continue;
      const hit = entry as Record<string, unknown>;
      if (typeof hit.title !== 'string' || typeof hit.url !== 'string' || hit.url.length > 4096) continue;
      // Search snippets are evidence for indexed links only. Ignore raw_content, text,
      // generated answers, images and all other provider fields.
      const snippet = exa && Array.isArray(hit.highlights)
        ? hit.highlights.filter((x): x is string => typeof x === 'string').slice(0, 5).map(x => x.slice(0, 500)).join(' ')
        : !exa && typeof hit.content === 'string' ? hit.content : '';
      hits.push({ title: hit.title.slice(0, 300), url: hit.url, snippet: snippet.slice(0, 2500) });
    }
    return { status: 'completed', hits };
  } catch { return unavailable(); }
}

/** Create a bounded, process-local search client. No queries/results or credentials go to disk.
 * Only call this with the public title + story ID, never an article body or access URL.
 * Provider options are server-side only; neither is an article extractor. */
export function createPublicSearch(config: Configuration = {}): PublicSearch {
  const mode = config.mode?.trim().toLowerCase() || 'auto';
  const exa = { name: 'exa' as const, key: config.exaKey?.trim() || '' };
  const tavily = { name: 'tavily' as const, key: config.tavilyKey?.trim() || '' };
  const providers: Provider[] = mode === 'auto' ? [...(exa.key ? [exa] : []), tavily]
    : mode === 'exa' && exa.key ? [exa] : mode === 'tavily' ? [tavily] : [];
  const transport = config.transport ?? fetch;
  const now = config.now ?? Date.now;
  const cache = new Map<string, { expires: number; result: PublicSearchResult }>();
  const inflight = new Map<string, Promise<PublicSearchResult>>();
  const cooldown = new Map<Provider['name'], { until: number; status: 'rate_limited' | 'unavailable' }>();
  const starts = new Map<Provider['name'], number[]>();

  async function cachedSearch(provider: Provider, query: string): Promise<PublicSearchResult> {
    const k = provider.name + '\0' + query;
    const timestamp = now();
    const cached = cache.get(k);
    if (cached) {
      cache.delete(k);
      if (cached.expires > timestamp) {
        cache.set(k, cached); // recently used
        return cached.result;
      }
    }
    const pending = inflight.get(k);
    if (pending) return pending;
    const pause = cooldown.get(provider.name);
    if (pause && timestamp < pause.until) return pause.status === 'rate_limited' ? limited() : unavailable();
    const recent = (starts.get(provider.name) ?? []).filter(t => timestamp - t < 60_000);
    if (recent.length >= MAX_REQUESTS_PER_MINUTE || inflight.size >= MAX_CONCURRENT) return limited();
    starts.set(provider.name, [...recent, timestamp]);

    const work = queryProvider(provider, query, transport, now).then(result => {
      const answer = { status: result.status, hits: result.hits };
      if (result.status === 'completed') {
        // Cache ordinary discovery metadata only; do not retain access-bearing links.
        if (!result.hits.some(h => h.url.includes('?') || /https?:\/\//i.test(h.snippet))) {
          cache.set(k, { expires: now() + (result.hits.length ? POSITIVE_TTL : EMPTY_TTL), result: answer });
          if (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value!);
        }
      } else {
        const until = now() + (result.retryAfter ??
          (result.status === 'rate_limited' ? RATE_COOLDOWN : FAILURE_COOLDOWN));
        if (until >= (cooldown.get(provider.name)?.until ?? 0)) {
          cooldown.set(provider.name, { until, status: result.status });
        }
      }
      return answer;
    }).finally(() => inflight.delete(k));
    inflight.set(k, work);
    return work;
  }

  return async (query, sufficient = hits => hits.length > 0) => {
    const bounded = query.slice(0, 300).trim();
    if (!bounded || !providers.length) return unavailable();
    const hits: PublicHit[] = [];
    const seen = new Set<string>();
    let completed = false, rateLimited = false, failed = false;
    for (const provider of providers) {
      const result = await cachedSearch(provider, bounded);
      completed ||= result.status === 'completed';
      rateLimited ||= result.status === 'rate_limited';
      failed ||= result.status === 'unavailable';
      for (const hit of result.hits) {
        // Preserve distinct snippets for the same URL across indexes; one may have an explicit link.
        const id = hit.url + '\0' + hit.snippet;
        if (!seen.has(id)) { seen.add(id); hits.push(hit); }
      }
      if (sufficient(hits)) return { status: 'completed', hits };
    }
    return { status: rateLimited ? 'rate_limited' : failed || !completed ? 'unavailable' : 'completed', hits };
  };
}

export const searchPublicWeb = createPublicSearch({
  exaKey: process.env.EXA_API_KEY,
  tavilyKey: process.env.TAVILY_API_KEY,
  mode: process.env.PUBLIC_SEARCH_PROVIDER,
});
