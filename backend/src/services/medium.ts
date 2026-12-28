import { lookup } from 'node:dns/promises';
import { get } from 'node:https';
import { isIP } from 'node:net';
import { JSDOM } from 'jsdom';
import { Readability } from '@mozilla/readability';
import { searchPublicWeb, type PublicHit, type PublicSearch, type PublicSearchResult } from './public-search.js';

const MAX_BYTES = 2 * 1024 * 1024;
const TIMEOUT = 15_000;
export class MediumProblem extends Error {
  constructor(message: string, readonly retry = false) { super(message); }
}

// Medium permits publications on custom domains. Only explicitly verified
// publication hosts belong in this list; never learn hosts from user input.
export const MEDIUM_PUBLICATION_HOSTS = ['levelup.gitconnected.com'] as const;
export const isMediumHost = (host: string) => host === 'medium.com' || host.endsWith('.medium.com') || MEDIUM_PUBLICATION_HOSTS.some(allowed => host === allowed);

/** Never accept credentials, arbitrary origins, arbitrary ports or non-story paths. */
export function mediumUrl(value: string): { url: URL; canonical: string; id: string } {
  let u: URL;
  try { u = new URL(value); } catch { throw new MediumProblem('Enter a valid Medium article URL.'); }
  const id = u.pathname.match(/(?:-|\/)([a-f0-9]{12})\/?$/i)?.[1]?.toLowerCase();
  if (u.protocol !== 'https:' || u.username || u.password || u.port || !isMediumHost(u.hostname) || !id || value.length > 4096) {
    throw new MediumProblem('Use an HTTPS Medium story link (medium.com, a Medium subdomain, or a supported publication such as levelup.gitconnected.com), including its article ID.');
  }
  // An author-issued Friend Link can be used for the request only; never persist its access token.
  const friend = u.searchParams.get('sk');
  u.search = '';
  u.hash = '';
  const canonical = u.href;
  if (friend) u.searchParams.set('sk', friend);
  return { url: u, canonical, id };
}

/** IPv4 only, with all special-use/non-public destinations denied. */
export function isPublicIPv4(ip: string): boolean {
  if (isIP(ip) !== 4) return false;
  const [a,b,c] = ip.split('.').map(Number);
  return !(a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 168 || b === 0 || (b === 88 && c === 99))) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113));
}

type Page = { html?: string; redirect?: string };
async function requestPage(url: URL, signal: AbortSignal): Promise<Page> {
  // Resolve once, reject private addresses, and pin the actual TLS connection to the public address.
  // No cookies, proxy, redirects or additional resource loads leave this request.
  const addresses = await new Promise<Awaited<ReturnType<typeof lookup>> | { address: string; family: number }[]>((resolve, reject) => {
    const abort = () => reject(new MediumProblem('Medium request timed out.', true));
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) { abort(); return; }
    lookup(url.hostname, { all: true, family: 4 }).then(resolve, () => reject(new MediumProblem("Medium DNS lookup failed.", true))).finally(() => signal.removeEventListener('abort', abort));
  });
  if (!Array.isArray(addresses) || !addresses.length || addresses.some(a => !isPublicIPv4(a.address))) {
    throw new MediumProblem('Medium address could not be safely resolved.');
  }
  const address = addresses[0].address;
  return new Promise((resolve, reject) => {
    const req = get(url, {
      agent: false, family: 4, signal,
      lookup: (_host, _opts, cb) => cb(null, address, 4),
      headers: { 'User-Agent': 'CleanReader/1.0 (personal reader)', Accept: 'text/html,application/xhtml+xml', 'Accept-Encoding': 'identity' },
    }, res => {
      const status = res.statusCode ?? 0;
      if ([301,302,303,307,308].includes(status)) {
        const redirect = res.headers.location;
        res.destroy();
        return redirect ? resolve({ redirect }) : reject(new MediumProblem('Medium redirect was incomplete.'));
      }
      const contentType = res.headers['content-type'] ?? '';
      if (status !== 200 || !/^text\/html(?:;|$)|^application\/xhtml\+xml(?:;|$)/i.test(contentType) ||
          (res.headers['content-encoding'] && res.headers['content-encoding'] !== 'identity')) {
        res.destroy();
        return reject(new MediumProblem('Medium did not provide a readable public page. Open the original or paste text you can access.', status === 408 || status === 429 || status >= 500));
      }
      const chunks: Buffer[] = [];
      let total = 0;
      res.on('data', (chunk: Buffer) => {
        total += chunk.length;
        if (total > MAX_BYTES) { res.destroy(); reject(new MediumProblem('Medium response is too large.')); return; }
        chunks.push(chunk);
      });
      res.on('end', () => resolve({ html: Buffer.concat(chunks).toString('utf8') }));
      res.on('error', () => reject(new MediumProblem('Medium response could not be read.', true)));
      res.on('aborted', () => reject(new MediumProblem('Medium response was interrupted.', true)));
    });
    req.on('error', () => reject(new MediumProblem('Medium request failed or timed out.', true)));
  });
}

export function parseMediumPage(html: string, canonical: string) {
  const dom = new JSDOM(html, { url: canonical });
  try {
    const doc = dom.window.document;
    // Treat explicit restricted metadata as a locked article. Don't mine hidden hydration state.
    const restricted = (v: unknown): boolean => {
      if (!v || typeof v !== 'object') return false;
      if (Array.isArray(v)) return v.some(restricted);
      const obj = v as Record<string, unknown>;
      if (obj.isAccessibleForFree === false || obj.isAccessibleForFree === 'false') return true;
      return Object.values(obj).some(restricted);
    };
    for (const node of doc.querySelectorAll('script[type="application/ld+json"]')) {
      let metadata: unknown;
      try { metadata = JSON.parse(node.textContent ?? ''); } catch { continue; }
      if (restricted(metadata)) throw new MediumProblem('This Medium story requires access. Open it in your browser or paste the text you can already read.');
    }
    const article = doc.querySelector('article');
    if (!article) throw new MediumProblem('Medium returned a sign-in, blocked, or incomplete page.');
    // Remove hidden content before invoking the standard parser; never retrieve data from scripts.
    doc.querySelectorAll('script,style,template,noscript,[hidden],[aria-hidden="true"],[style*="display:none"],[style*="display: none"],[style*="visibility:hidden"],[style*="visibility: hidden"]').forEach(n => n.remove());
    const visible = doc.body.textContent ?? '';
    if (/member[s’']*[- ]only story|read (?:this|the full) story (?:with|as) (?:a |an )?member|unlock (?:the|this) (?:full )?story|become a member to (?:read|continue)|sign in to (?:read|continue reading)/i.test(visible)) {
      throw new MediumProblem('This Medium story requires access. Open it in your browser or paste the text you can already read.');
    }
    // Preserve lazy images without executing publisher scripts.
    article.querySelectorAll('img').forEach(img => {
      if (!img.getAttribute('src')) {
        const lazy = img.getAttribute('data-src') || img.getAttribute('data-lazy-src');
        if (lazy) img.setAttribute('src', lazy);
      }
    });
    const parsed = new Readability(doc, { charThreshold: 100 }).parse();
    if (!parsed?.content) throw new MediumProblem('No readable Medium article found.');
    return { title: parsed.title || 'Medium article', content: parsed.content, author: parsed.byline || null };
  } finally { dom.window.close(); }
}

export async function readMediumPage(input: string, request = requestPage) {
  let target = mediumUrl(input);
  const id = target.id;
  const signal = AbortSignal.timeout(TIMEOUT);
  for (let i = 0; i <= 3; i++) {
    const result = await request(target.url, signal);
    if (result.redirect) {
      target = mediumUrl(new URL(result.redirect, target.url).href);
      if (target.id !== id) throw new MediumProblem('Medium redirected to a different article.');
      continue;
    }
    if (!result.html || result.html.length > MAX_BYTES) throw new MediumProblem('Medium did not return a readable page.');
    return { ...parseMediumPage(result.html, target.canonical), canonical: target.canonical, id };
  }
  throw new MediumProblem('Medium redirected too many times.');
}


/** Finds an explicitly advertised author-provided Friend Link in the public article preview.
 * Does not fetch the link, guess keys, or open mirrors. */
export function findAdvertisedFriendLink(html: string, input: string): string | null {
  const initial = mediumUrl(input);
  const dom = new JSDOM(html, { url: initial.canonical });
  try {
    const doc = dom.window.document;
    doc.querySelectorAll('script,style,template,noscript,[hidden],[aria-hidden="true"],[style*="display:none"],[style*="display: none"]').forEach(n => n.remove());
    for (const a of doc.querySelectorAll('article a[href]')) {
      const context = a.parentElement?.textContent ?? '';
      if (!/friend link|read.{0,50}free|non.member.{0,60}read|free .{0,20}(?:version|article)/i.test(context)) continue;
      try {
        const candidate = mediumUrl(new URL(a.getAttribute('href')!, initial.canonical).href);
        if (candidate.id === initial.id && candidate.url.searchParams.get('sk')) return candidate.url.href;
      } catch { /* not a same-article publisher access link */ }
    }
    return null;
  } finally { dom.window.close(); }
}

function publicStoryTitle(input: string) {
  const {canonical, id} = mediumUrl(input);
  const path = new URL(canonical).pathname.replace(/\/$/, '').split('/').pop() ?? '';
  return path.replace(new RegExp('-?' + id + '$', 'i'), '').replace(/-/g, ' ').replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/ +/g,' ').trim().slice(0, 220);
}
export function freeVersionSearch(input: string, title?: string) {
  const { id } = mediumUrl(input);
  const q = title?.trim() || publicStoryTitle(input) || id;
  return 'https://www.google.com/search?q=' + encodeURIComponent('"' + q.slice(0, 300) + '" author blog free');
}

export type FreeCandidate = { title: string; url: string; kind: 'indexed_friend' | 'title_match'; source: string };
type FinderStatus = 'provided' | 'found' | 'indexed' | 'candidates' | 'not_found' | 'unavailable';
type SearchStatus = 'not_needed' | PublicSearchResult['status'];

const normalizedTitle = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export function matchPublicResults(input: string, hits: PublicHit[]): FreeCandidate[] {
  const initial = mediumUrl(input);
  const title = normalizedTitle(publicStoryTitle(input));
  const output: FreeCandidate[] = [];
  const seen = new Set<string>();
  const add = (url: string, hit: PublicHit, kind: FreeCandidate['kind'], source: string) => {
    if (!seen.has(url)) { seen.add(url); output.push({url, title: hit.title, kind, source}); }
  };
  for (const hit of hits.slice(0, 16)) {
    let u: URL;
    try { u = new URL(hit.url); } catch { continue; }
    if (u.protocol !== 'https:' || u.username || u.password || u.port || isIP(u.hostname) || !u.hostname.includes('.') || u.hostname.endsWith('.') || /\.(?:local|internal|localhost|test|home|lan)$/.test(u.hostname)) continue;
    let official: ReturnType<typeof mediumUrl> | undefined;
    try { official = mediumUrl(u.href); } catch { /* independent search result */ }
    if (official) {
      if (official.id !== initial.id) continue;
      if (official.url.searchParams.get('sk')) add(official.url.href, hit, 'indexed_friend', u.hostname);
      // Only a same-story publisher's indexed excerpt can provide an explicit advertised link.
      if (/friend link|read.{0,50}free|non.member.{0,60}read|free .{0,20}(?:version|article)/i.test(hit.snippet)) {
        for (const match of hit.snippet.matchAll(/https:\/\/[^\s<>"'\])]+/g)) {
          try {
            const candidate = mediumUrl(match[0].replace(/&amp;/g,'&').replace(/[.,;!?]+$/, ''));
            if (candidate.id === initial.id && candidate.url.searchParams.get('sk')) add(candidate.url.href, hit, 'indexed_friend', u.hostname);
          } catch { /* never return unrelated, guessed, or non-publisher access links */ }
        }
      }
      continue;
    }
    // A search title is not proof of authorship or availability. Suggest a closely matching
    // public result only; never make a server request to it or import its content.
    if (isMediumHost(u.hostname) || /medium\.com\.|levelup\.gitconnected\.com\./i.test(u.hostname) || /freedium|paywall|unpaywall|bypass|mirror|archive\.(?:is|ph|today)/i.test(u.hostname + ' ' + hit.title)) continue;
    const candidateTitle = normalizedTitle(hit.title);
    if (title.split(' ').length < 5 || !(candidateTitle === title || candidateTitle.startsWith(title + ' '))) continue;
    u.search = ''; u.hash = '';
    add(u.href, hit, 'title_match', u.hostname);
  }
  return output.sort((a,b) => Number(b.kind === 'indexed_friend') - Number(a.kind === 'indexed_friend')).slice(0, 5);
}

export async function findMediumFreeVersion(
  input: string, request = requestPage, search: PublicSearch = searchPublicWeb,
): Promise<{friendLink: string | null; searchUrl: string; status: FinderStatus; searchStatus: SearchStatus; candidates: FreeCandidate[]}> {
  const initial = mediumUrl(input);
  const searchUrl = freeVersionSearch(input);
  const direct = (friendLink: string | null, status: FinderStatus) => ({friendLink, searchUrl, status, searchStatus: 'not_needed' as const, candidates: []});
  if (initial.url.searchParams.get('sk')) return direct(initial.url.href, 'provided');
  let previewAvailable = false;
  try {
    let target = initial;
    const signal = AbortSignal.timeout(TIMEOUT);
    for (let i = 0; i <= 3; i++) {
      const result = await request(target.url, signal);
      if (result.redirect) {
        target = mediumUrl(new URL(result.redirect, target.url).href);
        if (target.id !== initial.id) break;
        continue;
      }
      if (!result.html || result.html.length > MAX_BYTES) break;
      const friendLink = findAdvertisedFriendLink(result.html, target.canonical);
      if (friendLink) return direct(friendLink, 'found');
      previewAvailable = /<article(?:\s|>)/i.test(result.html);
      break;
    }
  } catch { /* use only public search metadata, not another article retrieval route */ }
  const publicTitle = publicStoryTitle(input);
  // One explicit lookup, using public slug/title and story ID only. No cookies, access
  // token, user identity, article text, account data or arbitrary URL is sent.
  let result: PublicSearchResult;
  try { result = await search((publicTitle ? '"' + publicTitle + '" ' : '') + initial.id + ' author friend link free version',
    hits => matchPublicResults(input, hits).some(c => c.kind === 'indexed_friend')); }
  catch { result = {status:'unavailable',hits:[]}; }
  const candidates = matchPublicResults(input, result.hits);
  const indexed = candidates.find(c => c.kind === 'indexed_friend');
  return {friendLink: indexed?.url ?? null, searchUrl,
    status: indexed ? 'indexed' : candidates.length ? 'candidates' : previewAvailable ? 'not_found' : 'unavailable',
    searchStatus:result.status, candidates};
}
