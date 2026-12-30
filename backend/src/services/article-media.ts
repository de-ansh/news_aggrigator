/** Preserve public episode references, never download media or render third-party players. */
import { isIP } from 'node:net';
import { JSDOM } from 'jsdom';

export type MediaKind = 'audio' | 'episode' | 'video';
export type TranscriptReference = { url: string; type: 'text/vtt' | 'application/x-subrip' };
export type MediaLink = { url: string; kind: MediaKind; label: string; transcript?: TranscriptReference };
const MAX_LINKS = 12;
const MAX_HTML = 500_000;
const AUDIO = /\.(?:mp3|m4a|aac|ogg|oga|opus|wav|flac)(?:$)/i;
const VIDEO = /\.(?:mp4|m4v|webm)(?:$)/i;
const EPISODE_WORDS = /\b(?:podcasts?|episodes?|listen|audio|show notes)\b/i;
const EXPLICIT_EPISODE = /\b(?:listen (?:to|on)|play (?:the |this )?episode|full episode|podcast episode|audio version)\b/i;
const EPISODE_PATH = /\/(?:podcasts?|episodes?|listen)(?:\/|$)/i;
const SECRET = /^(?:token|(?:access|auth|session|refresh|id)[_-]?token|auth(?:orization)?|key|api[_-]?key|signature|sig|session(?:id)?|jwt|policy|credential|password|secret|x-amz-.*|x-goog-.*)$/i;

/** Navigation only. A syntactic check is not a DNS/redirect trust decision, and these URLs must never be server-fetched. */
export function mediaUrl(value: unknown, base?: string): URL | null {
  if (typeof value !== 'string' || !value.trim() || value.length > 4096 || /[\u0000-\u001f\u007f]/.test(value)) return null;
  try {
    const u = base ? new URL(value, base) : new URL(value);
    const h = u.hostname.toLowerCase();
    if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password || u.port || isIP(h.replace(/^\[|\]$/g, '')) ||
        !h.includes('.') || h.endsWith('.') || /\.(?:local|internal|localhost|test|home|lan|onion)$/.test(h) ||
        [...u.searchParams.keys()].some(k => SECRET.test(k))) return null;
    // Never persist fragments: they commonly carry client-side access tokens.
    u.hash = '';
    return u;
  } catch { return null; }
}

/** Timed transcript metadata is accepted only for a declared public HTTPS text resource.
 * It is never requested automatically; the owner route revalidates DNS and response bounds. */
export function transcriptReference(value: unknown, base?: string): TranscriptReference | null {
  if (!value || typeof value !== 'object') return null;
  const a=value as Record<string,unknown>;
  const u=mediaUrl(a.url,base);
  if(!u || u.protocol!=='https:' || fileKind(u) || /\.(?:m3u8|mov|m4b|ogv)$/i.test(u.pathname)) return null;
  const type=typeof a.type==='string'?a.type.toLowerCase().split(';')[0].trim():'';
  if(type!=='text/vtt' && type!=='application/x-subrip' && type!=='application/srt')return null;
  return {url:u.href,type:type==='text/vtt'?'text/vtt':'application/x-subrip'};
}

/** An RSS item with more than one distinct audio enclosure is ambiguous. Do not guess
 * which recording the transcript timestamps correspond to. Prefer explicit English or unspecified. */
export function attachTranscript(item:Record<string,unknown>, links:MediaLink[], base:string):MediaLink[]{
  const audio=links.filter(m=>m.kind==='audio');
  if(audio.length!==1 || !Array.isArray(item.rawTranscripts))return links;
  const refs=item.rawTranscripts.slice(0,8).flatMap(x=>{
    const a=x?.$;
    if(!a || typeof a!=='object')return [];
    const lang=typeof a.language==='string'?a.language.trim().toLowerCase():'';
    if(lang && !/^en(?:[-_][a-z0-9]+)*$/.test(lang))return [];
    const ref=transcriptReference(a,base);
    return ref?[{ref,rank:lang?0:1}]:[];
  }).sort((a,b)=>a.rank-b.rank);
  if(!refs.length)return links;
  return links.map(m=>m===audio[0]?{...m,transcript:refs[0].ref}:m);
}

const audioType = (type: unknown) => typeof type === 'string' && /^audio\/[a-z0-9.+-]+(?:;|$)/i.test(type);
const videoType = (type: unknown) => typeof type === 'string' && /^video\/[a-z0-9.+-]+(?:;|$)/i.test(type);
export function fileKind(url: URL): MediaKind | null {
  return AUDIO.test(url.pathname) ? 'audio' : VIDEO.test(url.pathname) ? 'video' : null;
}

function label(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value.trim().replace(/\s+/g, ' ').slice(0, 140) : fallback;
}

function link(value: unknown, kind: MediaKind, base: string, name?: unknown): MediaLink | null {
  const u = mediaUrl(value, base);
  return u ? { url: u.href, kind, label: label(name, kind === 'audio' ? 'Episode audio' : kind === 'video' ? 'Video episode' : 'Podcast episode') } : null;
}

/** Recognised player URLs become ordinary outbound links, never iframe markup. */
function provider(value: unknown, base: string, name?: unknown, embedded = false): MediaLink | null {
  const u = mediaUrl(value, base);
  if (!u) return null;
  const h = u.hostname;
  if (['art19.com','www.art19.com'].includes(h) && /^\/shows\/[a-z0-9-]{1,100}\/episodes\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?:\/embed)?\/?$/i.test(u.pathname)) {
    // ART19 embeds are publisher pages, not media files. Never mount the iframe or guess an enclosure.
    u.hostname='art19.com';
    u.pathname=u.pathname.replace(/\/embed\/?$|\/$/,'');
    u.search='';
    return link(u.href,'episode',base,label(name,'ART19 episode'));
  }
  if (h === 'open.spotify.com' && /^\/(?:embed\/)?(?:episode|show)\/[a-zA-Z0-9]+\/?$/.test(u.pathname)) {
    u.pathname = u.pathname.replace(/^\/embed\//, '/');
    return link(u.href, 'episode', base, label(name, 'Spotify'));
  }
  if (['podcasts.apple.com','embed.podcasts.apple.com'].includes(h) && /\/podcast\//.test(u.pathname)) {
    u.hostname = 'podcasts.apple.com';
    return link(u.href, 'episode', base, label(name, 'Apple Podcasts'));
  }
  if (['www.youtube.com','youtube.com','www.youtube-nocookie.com','youtube-nocookie.com','youtu.be'].includes(h)) {
    const id = h === 'youtu.be' ? u.pathname.slice(1) : u.pathname.startsWith('/embed/') ? u.pathname.slice(7) : u.searchParams.get('v');
    if (id && /^[a-zA-Z0-9_-]{11}$/.test(id) && (embedded || EPISODE_WORDS.test(String(name ?? ''))))
      return link('https://www.youtube.com/watch?v=' + id, 'video', base, label(name, 'YouTube'));
  }
  if (h === 'w.soundcloud.com' && u.pathname.startsWith('/player')) {
    const target = mediaUrl(u.searchParams.get('url'));
    if (target && ['soundcloud.com','api.soundcloud.com'].includes(target.hostname)) {
      // Keep only the validated public track reference, not the player's other supplied parameters.
      const player = new URL('https://w.soundcloud.com/player/');
      player.searchParams.set('url', target.href);
      return link(player.href, 'episode', base, label(name, 'SoundCloud'));
    }
  }
  if (h === 'soundcloud.com' && u.pathname.split('/').filter(Boolean).length >= 2)
    return link(u.href, 'episode', base, label(name, 'SoundCloud'));
  if (['player.simplecast.com','embed.acast.com','player.fm','play.acast.com','www.podbean.com','podbean.com',
       'pca.st','overcast.fm','www.buzzsprout.com','buzzsprout.com','megaphone.link','player.captivate.fm',
       'share.transistor.fm','podcasts.google.com'].includes(h) && u.pathname !== '/')
    return link(u.href, 'episode', base, name);
  return null;
}

function anchor(value: unknown, base: string, name?: unknown): MediaLink | null {
  const u = mediaUrl(value, base);
  if (!u) return null;
  const type = fileKind(u);
  if (type) return link(u.href, type, base, name);
  return provider(u.href, base, name) ??
    ((EPISODE_WORDS.test(String(name ?? '')) && EPISODE_PATH.test(u.pathname) || EXPLICIT_EPISODE.test(String(name ?? ''))) ? link(u.href, 'episode', base, name) : null);
}

export function mergeMedia(...lists: (readonly (MediaLink | null)[])[]): MediaLink[] {
  const out = new Map<string, MediaLink>();
  for (const list of lists) for (const item of list) {
    if (!item) continue;
    const previous=out.get(item.url);
    if(previous){
      if(previous.kind==='audio' && item.kind==='audio' && !previous.transcript && item.transcript)out.set(item.url,{...previous,transcript:item.transcript});
      continue;
    }
    if(out.size<MAX_LINKS)out.set(item.url,item);
  }
  return [...out.values()];
}

export function encodeMedia(items: MediaLink[]): string | null {
  const safe = mergeMedia(items);
  return safe.length ? JSON.stringify(safe) : null;
}

export function decodeMedia(value: string | null | undefined): MediaLink[] {
  if (!value || value.length > 60_000) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return mergeMedia(parsed.slice(0, MAX_LINKS).map(item =>
      {
      if(!item || !['audio','video','episode'].includes(item.kind))return null;
      const m=link(item.url,item.kind,'',item.label);
      const transcript=m?.kind==='audio'?transcriptReference(item.transcript):null;
      return m&&transcript?{...m,transcript}:m;
    }));
  } catch { return []; }
}

/** RSS enclosure and Atom rel=enclosure, including multiple enclosure/media:content elements. */
export function enclosureLinks(item: Record<string, unknown>, base: string): MediaLink[] {
  const children = (v: unknown): Record<string, unknown>[] =>
    Array.isArray(v) ? v.slice(0, 24).flatMap(x => x && typeof x === 'object' && x.$ && typeof x.$ === 'object' ? [x.$] : []) : [];
  const attributes = [ ...(item.enclosure && typeof item.enclosure === 'object' ? [item.enclosure as Record<string, unknown>] : []),
    ...children(item.rawEnclosures), ...children(item.rawLinks).filter(x=>x.rel==='enclosure'), ...children(item.rawMediaContent) ];
  return mergeMedia(attributes.map(a => {
    const u = mediaUrl(a.url ?? a.href, base);
    if (!u) return null;
    const kind = audioType(a.type) || a.medium === 'audio' ? 'audio' : videoType(a.type) || a.medium === 'video' ? 'video' : fileKind(u);
    return kind ? link(u.href, kind, base) : null;
  }));
}

/** DOM parsing is inert (no scripts/resources). Only article/main content and page's explicit podcast metadata. */
export function mediaFromDocument(doc: Document, base: string): MediaLink[] {
  const found: (MediaLink | null)[] = [];
  const root = doc.querySelector('article') ?? doc.querySelector('main,[role="main"]') ?? doc.body;
  if (root) {
    const visible = (el: Element) => !el.closest('[hidden],[aria-hidden="true"],template,noscript,nav,footer,aside');
    for (const el of Array.from(root.querySelectorAll('audio[src],audio source[src],audio[data-src],audio source[data-src],video[src],video source[src],video[data-src],video source[data-src]')).slice(0, 40)) {
      if (!visible(el)) continue;
      const kind = el.closest('audio') ? 'audio' : 'video';
      found.push(link(el.getAttribute('src'), kind, base, el.getAttribute('title')) ?? link(el.getAttribute('data-src'), kind, base, el.getAttribute('title')));
    }
    for (const el of Array.from(root.querySelectorAll('iframe[src],iframe[data-src]')).slice(0, 40)) {
      if (visible(el)) found.push(provider(el.getAttribute('src'), base, el.getAttribute('title'), true) ?? provider(el.getAttribute('data-src'), base, el.getAttribute('title'), true));
    }
    for (const el of Array.from(root.querySelectorAll('a[href]')).slice(0, 350)) {
      if (visible(el)) found.push(anchor(el.getAttribute('href'), base, el.textContent || el.getAttribute('title')));
    }
  }
  for (const el of Array.from(doc.querySelectorAll('meta[property="og:audio"],meta[property="og:audio:url"],meta[property="og:audio:secure_url"],link[rel="enclosure"]')).slice(0, 24)) {
    const value = el.getAttribute('content') || el.getAttribute('href');
    const u = mediaUrl(value, base);
    if (!u) continue;
    const kind = el.tagName === 'META' || audioType(el.getAttribute('type')) ? 'audio' : videoType(el.getAttribute('type')) ? 'video' : fileKind(u);
    if (kind) found.push(link(u.href, kind, base));
  }
  // Explicit PodcastEpisode JSON-LD is metadata, not executable JavaScript.
  const visit = (v: unknown, depth = 0) => {
    if (!v || typeof v !== 'object' || depth > 3 || found.length > 450) return;
    if (Array.isArray(v)) { for (const x of v.slice(0, 20)) visit(x, depth + 1); return; }
    const o = v as Record<string, unknown>;
    const types = Array.isArray(o['@type']) ? o['@type'] : [o['@type']];
    if (types.some(t => t === 'PodcastEpisode' || t === 'https://schema.org/PodcastEpisode')) {
      const media = [o.associatedMedia, o.audio, o.encoding].flatMap(x => Array.isArray(x) ? x.slice(0, 8) : [x]);
      for (const m of media) {
        if (!m || typeof m !== 'object') continue;
        const record = m as Record<string, unknown>;
        const u = mediaUrl(record.contentUrl, base);
        const type = u && (audioType(record.encodingFormat) || record['@type']==='AudioObject' ? 'audio' : videoType(record.encodingFormat) || record['@type']==='VideoObject' ? 'video' : fileKind(u));
        if (u && type) found.push(link(u.href, type, base, o.name));
        found.push(provider(record.embedUrl, base, o.name, true));
      }
      found.push(provider(o.embedUrl, base, o.name, true));
    }
    if (o['@graph']) visit(o['@graph'], depth + 1);
  };
  for (const el of Array.from(doc.querySelectorAll('script[type="application/ld+json"]')).slice(0, 12)) {
    const raw = el.textContent ?? '';
    if (raw.length > 80_000 || !raw.includes('PodcastEpisode')) continue;
    try { visit(JSON.parse(raw)); } catch { /* malformed publisher markup */ }
  }
  return mergeMedia(found);
}

export function mediaFromHtml(html: string | null | undefined, base: string): MediaLink[] {
  if (!html || html.length > MAX_HTML || !/<(?:a|audio|video|iframe|source|meta|link|script)\b/i.test(html) || !/(audio|video|podcast|episode|iframe|\.mp3|\.m4a|\.ogg|\.oga|\.aac|\.wav|\.flac|\.opus|\.webm|\.m4v|spotify|soundcloud|youtube|acast|buzzsprout|simplecast|art19|\.mp4)/i.test(html)) return [];
  try {
    const dom = new JSDOM(html, { url: base });
    try { return mediaFromDocument(dom.window.document, base); } finally { dom.window.close(); }
  } catch { return []; }
}

/** Older rows can recover links from their existing copies without requesting the publisher again. */
export function articleMedia(article: { canonicalUrl: string; feedHtml?: string | null; feedMediaLinks?: string | null; content?: { cleanHtml?: string | null; mediaLinks?: string | null } | null }): MediaLink[] {
  return mergeMedia(decodeMedia(article.feedMediaLinks), decodeMedia(article.content?.mediaLinks),
    article.feedMediaLinks ? [] : mediaFromHtml(article.feedHtml, article.canonicalUrl), article.content?.mediaLinks ? [] : mediaFromHtml(article.content?.cleanHtml, article.canonicalUrl));
}
