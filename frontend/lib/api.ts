import type { ArticleMedia } from './article-media';
import type { PickedBook } from './google';
import { ProgressBody, queueProgress, sendPending, acknowledgeProgress, clearBookPending } from './pending-progress';

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

export interface Article {
  id: number;
  source_id: number;
  guid: string;
  title: string;
  canonical_url: string;
  published_at: string;
  status: string;
  created_at: string;
  lead_image: string | null;
  excerpt?: string | null; // the article's first sentences, in lists
  author: string | null;
  word_count: number | null;
  is_read: number;
  is_starred: number;
  source_title: string;
  clean_html?: string;
  plain_text?: string;
  has_media?: boolean; // known public episode links
  media_links?: ArticleMedia[]; // detail only, inert outbound links
  from_feed?: boolean; // the site couldn't be read: this is the feed's copy, maybe shortened
  notes?: string;
}

export interface Source {
  id: number;
  type: string;
  feed_url: string;
  title: string;
  section: string;
  last_fetched_at: string | null;
  created_at: string;
  last_attempt_at?: string | null;
  last_fetch_outcome?: 'running' | 'success' | 'failure' | null;
  last_fetch_failure?: string | null;
  last_added_count?: number | null;
  refreshing?: boolean;
  refresh_busy?: boolean;
  retry_after_ms?: number;
}

export async function importNewsletter(input: { format: 'text' | 'html' | 'eml'; title?: string; publication?: string; url?: string; content: string; authorized: true }): Promise<{ id: number }> {
  const res = await fetch(`${API_BASE}/api/articles/newsletter/import`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(typeof body.error === 'string' ? body.error : 'Newsletter import failed');
  }
  return res.json();
}

/** Save any web page. A site that can't be read throws with `canPaste`: ask for the article's text and send it again. */
export async function saveLink(input: { url: string; title?: string; text?: string }): Promise<{ id: number }> {
  const res = await fetch(`${API_BASE}/api/articles/save`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw Object.assign(new Error(typeof body.error === 'string' ? body.error : 'Could not save the link.'), { canPaste: body.canPaste === true });
  }
  return res.json();
}

export async function importMedium(input: { url: string; title?: string; text?: string }): Promise<{ id: number }> {
  const res = await fetch(`${API_BASE}/api/articles/medium/import`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(typeof body.error === 'string' ? body.error : 'Medium import failed');
  }
  return res.json();
}

export type FreeVersion = { friendLink: string | null; searchUrl: string; status: string;
  searchStatus: 'not_needed' | 'completed' | 'rate_limited' | 'unavailable';
  candidates: {title: string; url: string; kind: 'indexed_friend' | 'title_match'; source: string}[] };
export async function findMediumFreeVersion(url: string): Promise<FreeVersion> {
  const res = await fetch(`${API_BASE}/api/articles/medium/free-version`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }),
  });
  if (!res.ok) { const body = await res.json().catch(() => ({})); throw new Error(body.error || 'Free-version lookup failed'); }
  return res.json();
}

export async function retryMedium(): Promise<{ queued: number }> {
  const res = await fetch(`${API_BASE}/api/articles/medium/retry`, { method: 'POST' });
  if (!res.ok) throw new Error('Medium retry failed');
  return res.json();
}

export async function neuralVoiceAvailable():Promise<boolean>{
  const res=await fetch(`${API_BASE}/api/reading/audio/voices`,{cache:'no-store'});
  if(!res.ok)return false;
  return (await res.json()).neural===true;
}

export async function prepareBackgroundAudio(parts: string[], signal: AbortSignal,voice:string): Promise<{blob:Blob;offsets:number[]}> {
  const res=await fetch(`${API_BASE}/api/reading/audio`, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({parts,authorized:true,voice}),signal});
  if(!res.ok) {
    const body=await res.json().catch(()=>({}));
    throw new Error(typeof body.error==='string'?body.error:'Could not prepare background audio.');
  }
  let offsets:unknown;
  try {offsets=JSON.parse(res.headers.get('X-Reader-Speech-Offsets')??'null');}catch{}
  if(!Array.isArray(offsets) || offsets.length!==parts.length || offsets[0]!==0 || offsets.some((x,i)=>typeof x!=='number'||!Number.isFinite(x)||x<0||(i>0&&x<offsets[i-1]))) throw new Error('Invalid audio timing.');
  const blob=await res.blob();
  if(blob.type!=='audio/wav'||blob.size<44||blob.size>36*1024*1024+44)throw new Error('Invalid audio response.');
  return {blob,offsets};
}

export async function fetchArticles(query?: string, limit = 50, offset = 0, options:{unread?:boolean;signal?:AbortSignal;section?:string;source?:number}={}): Promise<Article[]> {
  const params = new URLSearchParams();
  if (query) params.set('q', query);
  if (options.section) params.set('section', options.section);
  if (options.section && options.source) params.set('source', String(options.source));
  params.set('limit', String(limit));
  params.set('offset', String(offset));
  if(options.unread)params.set('unread','1');
  const res = await fetch(`${API_BASE}/api/articles?${params}`,{signal:options.signal});
  if (!res.ok) throw new Error('Failed to fetch articles');
  return res.json();
}

export async function fetchStarredPage(query?:string,limit=50,cursor?:string|null,signal?:AbortSignal):Promise<{items:Article[];next:string|null}>{
  const params=new URLSearchParams({limit:String(limit)});if(query)params.set('q',query);if(cursor)params.set('cursor',cursor);
  const res=await fetch(`${API_BASE}/api/articles/starred?${params}`,{signal});
  if(!res.ok||res.redirected)throw new Error('Failed to fetch saved articles');
  const next=res.headers.get('X-Reader-Saved-Cursor');
  if(next&&(!/^[a-zA-Z0-9_-]+$/.test(next)||next.length>120))throw new Error('Invalid saved article cursor');
  const items:Article[]=await res.json();
  if(!Array.isArray(items)||items.length>limit)throw new Error('Invalid saved article page');
  return {items,next};
}
export async function fetchStarredArticles(query?:string,signal?:AbortSignal,limit=50):Promise<Article[]>{
  return (await fetchStarredPage(query,limit,null,signal)).items;
}

export async function fetchArticle(id: number, signal?: AbortSignal): Promise<Article> {
  const res = await fetch(`${API_BASE}/api/articles/${id}`,{signal});
  if (res.redirected || !res.ok) throw Object.assign(new Error('Failed to fetch article'),{status:res.redirected?401:res.status});
  return res.json();
}

export type EpisodeCue={start:number;end:number;text:string};
export async function loadEpisodeTranscript(articleId:number,audioUrl:string,signal:AbortSignal,upload?:{text:string;type:'text/vtt'|'application/x-subrip'}):Promise<{source:'publisher'|'file';cues:EpisodeCue[]}>{
  const response=await fetch(`${API_BASE}/api/articles/${articleId}/transcript`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({audioUrl,...(upload?{upload}:{})}),cache:'no-store',signal});
  if(response.redirected||!response.ok){const body=await response.json().catch(()=>null);throw new Error(typeof body?.error==='string'?body.error:'Could not load timed transcript.');}
  const body=await response.json();
  if(!['publisher','file'].includes(body?.source)||!Array.isArray(body.cues)||body.cues.length<1||body.cues.length>2500||
    body.cues.some((c:EpisodeCue,i:number)=>!c||typeof c.text!=='string'||!c.text||c.text.length>1200||!Number.isFinite(c.start)||!Number.isFinite(c.end)||c.start<0||c.end<=c.start||c.end>43200||(i>0&&c.start<body.cues[i-1].start)))throw new Error('Invalid transcript response.');
  return body;
}

/** The owner's pasted copy of an article's full text, replacing the summary. Throws with the server's reason. */
export async function pasteArticleText(id: number, text: string, html?: string | null): Promise<void> {
  const res = await fetch(`${API_BASE}/api/articles/${id}/text`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(html ? { text, html } : { text }) });
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? 'Could not save the text.');
}

export async function markArticleRead(id: number): Promise<void> {
  await fetch(`${API_BASE}/api/articles/${id}/read`, { method: 'POST' });
}

export async function toggleArticleStar(id: number): Promise<void> {
  const res=await fetch(`${API_BASE}/api/articles/${id}/star`, { method: 'POST' });
  if(!res.ok)throw new Error('Could not update saved article.');
}

export interface Me {
  email: string;
  isAdmin: boolean;
}

export async function fetchMe(): Promise<Me> {
  const res = await fetch(`${API_BASE}/api/me`);
  if (!res.ok) throw new Error('Failed to fetch current user');
  return res.json();
}

export async function fetchSources(signal?:AbortSignal): Promise<Source[]> {
  const res = await fetch(`${API_BASE}/api/sources`,{cache:'no-store',signal});
  if (!res.ok) throw new Error('Failed to fetch sources');
  // The server sends its own (camelCase) field names; this page always read snake_case and showed blanks.
  const rows: { id: number; type: string; feedUrl: string; title: string; section: string; lastFetchedAt: string | null; createdAt: string; lastAttemptAt?:string|null; lastFetchOutcome?:Source['last_fetch_outcome']; lastFetchFailure?:string|null; lastAddedCount?:number|null; refreshing?:boolean; refreshBusy?:boolean; retryAfterMs?:number }[] = await res.json();
  return rows.map((r) => ({ id: r.id, type: r.type, feed_url: r.feedUrl, title: r.title, section: r.section, last_fetched_at: r.lastFetchedAt, created_at: r.createdAt,
    last_attempt_at:r.lastAttemptAt,last_fetch_outcome:r.lastFetchOutcome,last_fetch_failure:r.lastFetchFailure,last_added_count:r.lastAddedCount,
    refreshing:r.refreshing,refresh_busy:r.refreshBusy,retry_after_ms:r.retryAfterMs }));
}

export async function refreshSource(id:number):Promise<void>{
  const res=await fetch(`${API_BASE}/api/sources/${id}/refresh`,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}',cache:'no-store'});
  if(res.status!==202){const data=await res.json().catch(()=>null);throw new Error(typeof data?.error==='string'?data.error:'Could not start the feed check.');}
}

export async function addSource(title: string, feedUrl: string, type: 'rss' | 'scale-engineer' = 'rss'): Promise<void> {
  const res = await fetch(`${API_BASE}/api/sources`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title, feed_url: feedUrl, type }),
  });
  if (!res.ok) throw new Error('Failed to add source');
}

export type MuteDuration = 'day' | 'week' | 'forever';
export type Mute = { id: number; kind: 'word' | 'source' | 'section'; value: string; paused: boolean; expiresAt: string | null };
async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, { ...init, headers: init?.body ? { 'Content-Type': 'application/json' } : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof data.error === 'string' ? data.error : 'Something went wrong.');
  return data;
}
export const fetchMutes = () => call<Mute[]>('/api/mutes');
export const addMute = (kind: Mute['kind'], value: string, duration: MuteDuration = 'forever') => call<Mute>('/api/mutes', { method: 'POST', body: JSON.stringify({ kind, value, duration }) });
export const updateMute = (id: number, update: { paused?: boolean; duration?: MuteDuration }) => call<Mute>(`/api/mutes/${id}`, { method: 'PATCH', body: JSON.stringify(update) });
export const removeMute = (id: number) => call<{ removed: number }>(`/api/mutes/${id}`, { method: 'DELETE' });
/** Mark every article in the list as read, up to when it was loaded (`before`). */
export const markAllRead = (before: string, section?: string) => call<{ marked: number }>('/api/articles/read-all', { method: 'POST', body: JSON.stringify({ before, section }) });
export type Section = { name: string; sources: number };
export const fetchSections = () => call<Section[]>('/api/sections');
export const setSourceSection = (id: number, section: string) => call<{ section: string }>(`/api/sources/${id}/section`, { method: 'PATCH', body: JSON.stringify({ section }) });

async function sourceTool<T>(path: string, body: object): Promise<T> {
  const res = await fetch(`${API_BASE}/api/sources/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof data.error === 'string' ? data.error : 'Something went wrong.');
  return data;
}
/** The feed for a website's address (or the address itself when it already is a feed). */
export const findFeed = (address: string) => sourceTool<{ feed_url: string; title: string; type?: 'scale-engineer' }>('find', { address });
/** Add the feeds in an OPML file from another reader. */
export const importOpml = (opml: string) => sourceTool<{ added: number; skipped: number }>('opml', { opml });
export const OPML_EXPORT_URL = `${API_BASE}/api/sources/opml`;

export async function deleteSource(id: number): Promise<void> {
  const res = await fetch(`${API_BASE}/api/sources/${id}`, { method: 'DELETE' });
  if (!res.ok) throw new Error('Failed to delete source');
}

export interface Book {
  id: number;
  driveFileId: string;
  title: string;
  /** Set by the reader in Edit details; '' when not set. */
  author: string;
  mimeType: string;
  addedAt: string;
  progress: { position: string; percent: number; finished: boolean; updatedAt: string } | null;
}

export async function fetchBooks(): Promise<Book[]> {
  const res = await fetch(`${API_BASE}/api/books`);
  if (!res.ok) throw new Error('Failed to fetch books');
  return res.json();
}

/** skipped: titles already on the shelf (the same Drive file, or another copy of the same book). */
export async function addBooks(books: PickedBook[]): Promise<{ added: number; skipped: string[] }> {
  const res = await fetch(`${API_BASE}/api/books`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ books }),
  });
  if (!res.ok) throw new Error('Failed to add books');
  return res.json();
}

export async function removeBook(id: number): Promise<void> {
  const res = await fetch(`${API_BASE}/api/books/${id}`, { method: 'DELETE' });
  if (!res.ok) throw new Error('Failed to remove book');
  clearBookPending(localStorage,id);
}

/** keepalive lets the save finish while the page is closing. */
export async function saveProgress(
  id: number,
  p: { position: string; percent: number; finished?: boolean },
  keepalive = false,
  clientUpdatedAt = new Date().toISOString(),
): Promise<boolean> {
  /** Whether the server has it. A save that can't get through (offline) is kept and sent when the app is back online. */
  const body = { ...p, percent: Math.min(1, Math.max(0, p.percent)), clientUpdatedAt };
  queueProgress(localStorage,id,body);
  const result = await putProgress(id, body, keepalive);
  if (result !== 'retry') acknowledgeProgress(localStorage,id,body);
  return result === 'ok';
}

/** Mark as unread: the book's progress is cleared everywhere, so it opens at the start. */
export async function updateBook(id: number, details: { title?: string; author?: string }): Promise<{ id: number; title: string; author: string }> {
  const res = await fetch(`${API_BASE}/api/books/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(details) });
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? 'Could not save the details.');
  return res.json();
}

export async function clearProgress(id: number): Promise<void> {
  const res = await fetch(`${API_BASE}/api/books/${id}/progress`, { method: 'DELETE' });
  if (!res.ok) throw new Error('Failed to mark the book as unread');
  clearBookPending(localStorage,id);
}

async function putProgress(id: number, body: ProgressBody, keepalive = false): Promise<'ok' | 'rejected' | 'retry'> {
  const res = await fetch(`${API_BASE}/api/books/${id}/progress`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    keepalive,
  }).catch(() => null);
  if (!res || res.status >= 500 || res.status===401 || res.status===429) return 'retry';
  return res.ok ? 'ok' : 'rejected'; // a 4xx (book removed, bad input) will never succeed: drop it
}

/** Send saves made while offline. Called on load and whenever the browser comes back online. */
export function sendPendingProgress(): Promise<void> {
  return sendPending(localStorage, async (id, body) => (await putProgress(id, body)) !== 'retry');
}

export interface GroupedSource {
  id: number;
  title: string;
  section: string;
  feedUrl: string;
  articleCount: number;
  articles: Article[];
}

export async function fetchGroupedArticles(): Promise<GroupedSource[]> {
  const res = await fetch(`${API_BASE}/api/articles/grouped`);
  if (!res.ok) throw new Error('Failed to fetch grouped articles');
  return res.json();
}

export interface SourceArticlesResponse {
  source: { id: number; title: string };
  total: number;
  articles: Article[];
}

export async function fetchSourceArticles(
  sourceId: number,
  limit = 20,
  offset = 0
): Promise<SourceArticlesResponse> {
  const params = new URLSearchParams();
  params.set('limit', String(limit));
  params.set('offset', String(offset));
  
  const res = await fetch(`${API_BASE}/api/sources/${sourceId}/articles?${params}`);
  if (!res.ok) throw new Error('Failed to fetch source articles');
  return res.json();
}

export function formatDate(dateStr: string | null): string {
  if (!dateStr) return '';
  const date = new Date(dateStr);
  const now = new Date();
  const diff = now.getTime() - date.getTime();
  
  if (diff < 86400000) {
    const hours = Math.floor(diff / 3600000);
    return hours < 1 ? 'Just now' : `${hours}h ago`;
  } else if (diff < 604800000) {
    const days = Math.floor(diff / 86400000);
    return `${days}d ago`;
  }
  
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function getReadingTime(wordCount: number | null): string {
  if (!wordCount) return '';
  return `${Math.ceil(wordCount / 200)} min read`;
}

export interface Mark {
  id: number;
  kind: 'bookmark' | 'highlight';
  /** An EPUB CFI (a CFI range for a highlight), a PDF page ("12" or "12:40-95"), or an article's "start-end". */
  position: string;
  /** The highlighted text, or the chapter or page a bookmark is in. */
  excerpt: string;
  note: string;
  /** yellow, green, blue or pink (lib/highlights.ts). */
  color: string;
  createdAt: string;
}

export type NewMark = Pick<Mark, 'kind' | 'position' | 'excerpt'> & { note?: string; color?: string };

// owner: "books/<id>" or "articles/<id>"; both have the same marks routes.
async function marksCall<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}/api/${path}`, {
    ...init,
    cache: 'no-store',
    headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
  });
  if (!res.ok) throw new Error(`Marks request failed: ${res.status}`);
  return res.json();
}

// A unique live URL cannot accidentally replay an older service-worker response after a mutation.
export const fetchMarks = (owner: string, live = false) => marksCall<Mark[]>(`${owner}/marks${live ? `?reader-live=${crypto.randomUUID()}` : ''}`);
export const addMark = (owner: string, mark: NewMark) => marksCall<Mark>(`${owner}/marks`, { method: 'POST', body: JSON.stringify(mark) });
export const updateMark = (owner: string, markId: number, change: { note?: string; color?: string }) =>
  marksCall<Mark>(`${owner}/marks/${markId}`, { method: 'PATCH', body: JSON.stringify(change) });
export const deleteMark = (owner: string, markId: number) => marksCall<{ success: boolean }>(`${owner}/marks/${markId}`, { method: 'DELETE' });

export interface Stats {
  articlesRead: number;
  wordsRead: number;
  /** When articles were read, over the last 120 days. */
  recentReads: string[];
  /** Last progress save of each book, over the last 120 days. */
  bookDays: string[];
  books: { reading: number; finished: { title: string; at: string }[] };
  highlights: number;
}

export async function fetchStats(): Promise<Stats> {
  const res = await fetch(`${API_BASE}/api/reading-stats`);
  if (!res.ok) throw new Error('Failed to fetch stats');
  return res.json();
}

export interface LookUpResult {
  word: string;
  phonetic: string | null;
  meanings: { partOfSpeech: string; definitions: string[] }[];
  wiki: { title: string; extract: string; url: string } | null;
}

export async function lookUp(text: string): Promise<LookUpResult> {
  const res = await fetch(`${API_BASE}/api/look-up?q=${encodeURIComponent(text)}`);
  if (!res.ok) throw new Error(`Look-up failed: ${res.status}`);
  return res.json();
}

export type ExplainStatus = { enabled: boolean; simpler: boolean };
export type Explanation = { mainPoint: string[]; keyTerms: string[]; plain: string | null; evidence?: string[]; sourceStructured?: boolean };

async function explainCall<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, { ...init, cache: 'no-store', headers: init?.body ? { 'Content-Type': 'application/json' } : undefined });
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? 'Couldn\u2019t explain this. Try again.');
  return res.json();
}
export const explainStatus = () => explainCall<ExplainStatus>('/api/explain/status');
export type Pending = { pending: true };
export const explainArticle = (id: number, signal?: AbortSignal) => explainCall<Explanation | Pending>(`/api/articles/${id}/explain`, { method: 'POST', signal });
export type ReadingQuestionResult = { evidence: string[]; scope: 'article' | 'passage'; refined: boolean };
export const askArticle = (id: number, question: string, passage?: string, refine = false, signal?: AbortSignal) =>
  explainCall<ReadingQuestionResult>(`/api/articles/${id}/ask`, { method: 'POST', signal, body: JSON.stringify({ question, ...(passage ? { passage } : {}), ...(refine ? { refine } : {}) }) });
export type ExplainPassageMode = 'simpler' | 'detail';
export const explainPassage = (id: number, text: string, mode: ExplainPassageMode = 'simpler', signal?: AbortSignal) =>
  explainCall<{ simpler: string } | Pending>(`/api/articles/${id}/explain-passage`, { method: 'POST', signal, body: JSON.stringify(mode === 'simpler' ? { text } : { text, mode }) });
export const explainBookPassage = (id: number, text: string, mode: ExplainPassageMode = 'simpler', signal?: AbortSignal) =>
  explainCall<{ simpler: string } | Pending>(`/api/books/${id}/explain-passage`, { method: 'POST', signal, body: JSON.stringify(mode === 'simpler' ? { text } : { text, mode }) });

export interface Collection {
  id: number;
  name: string;
  bookIds: number[];
}

async function collectionsCall<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}/api/collections${path}`, { ...init, headers: init?.body ? { 'Content-Type': 'application/json' } : undefined });
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? 'Could not save the collection.');
  return res.json();
}
export const fetchCollections = () => collectionsCall<Collection[]>('');
export const createCollection = (name: string) => collectionsCall<Collection>('', { method: 'POST', body: JSON.stringify({ name }) });
export const renameCollection = (id: number, name: string) => collectionsCall<{ id: number; name: string }>(`/${id}`, { method: 'PATCH', body: JSON.stringify({ name }) });
export const deleteCollection = (id: number) => collectionsCall<{ success: boolean }>(`/${id}`, { method: 'DELETE' });
export const setInCollection = (id: number, bookId: number, inIt: boolean) =>
  collectionsCall<{ success: boolean }>(`/${id}/books/${bookId}`, { method: inIt ? 'PUT' : 'DELETE' });

export type FailedArticle = { id: number; title: string; canonical_url: string; published_at: string | null; source_title: string };
export const fetchFailedArticles = (section = '', offset = 0) =>
  call<{ total: number; items: FailedArticle[] }>(`/api/articles/failed?${new URLSearchParams({ ...(section ? { section } : {}), offset: String(offset) })}`);
export const retryArticle = (id: number) => call<{ queued: true }>(`/api/articles/${id}/retry`, { method: 'POST' });
