// Documented Tavily search endpoint; results are metadata/snippets, never an article import.
export type PublicHit = { title: string; url: string; snippet: string };
export type PublicSearchResult = { status: 'completed' | 'rate_limited' | 'unavailable'; hits: PublicHit[] };
export type PublicSearch = (query: string) => Promise<PublicSearchResult>;

export async function searchPublicWeb(query: string, transport: typeof fetch = fetch, key = process.env.TAVILY_API_KEY): Promise<PublicSearchResult> {
  try {
    const result = await transport('https://api.tavily.com/search', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(9000),
      headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : { 'X-Tavily-Access-Mode': 'keyless' }) },
      body: JSON.stringify({ query: query.slice(0, 300), search_depth: 'basic', max_results: 8,
        include_answer: false, include_raw_content: false, include_images: false, auto_parameters: false }),
    });
    if (!result.ok) {
      await result.body?.cancel();
      return { status: [429, 432, 433].includes(result.status) ? 'rate_limited' : 'unavailable', hits: [] };
    }
    // Bound the response, including when Content-Length is absent.
    if (!result.body) return { status: 'unavailable', hits: [] };
    const reader = result.body.getReader();
    const decoder = new TextDecoder();
    let total = 0, body = '';
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > 256_000) { await reader.cancel(); return { status: 'unavailable', hits: [] }; }
      body += decoder.decode(value, {stream:true});
    }
    const data = JSON.parse(body + decoder.decode()) as {results?: unknown[]};
    if (!Array.isArray(data.results)) return { status: 'unavailable', hits: [] };
    const hits: PublicHit[] = [];
    for (const entry of data.results.slice(0, 8)) {
      if (!entry || typeof entry !== 'object') continue;
      const hit = entry as Record<string, unknown>;
      if (typeof hit.title !== 'string' || typeof hit.url !== 'string' || hit.url.length > 4096) continue;
      hits.push({title: hit.title.slice(0, 300), url: hit.url, snippet: typeof hit.content === 'string' ? hit.content.slice(0, 2500) : ''});
    }
    return { status: 'completed', hits };
  } catch { return { status: 'unavailable', hits: [] }; }
}
