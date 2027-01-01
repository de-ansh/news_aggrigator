'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import styles from './page.module.css';

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';
type Match = { kind: 'article' | 'article-highlight' | 'book-highlight' | 'article-note'; itemId: number; title: string; text: string };
const LABEL = { article: 'Saved article', 'article-highlight': 'Article highlight', 'book-highlight': 'Book highlight', 'article-note': 'Article note' };

export default function SemanticPage() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [query, setQuery] = useState('');
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ matches: Match[]; passagesSearched: number; passagesPending?: number } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch(API_BASE + '/api/semantic/status', { cache: 'no-store', signal: controller.signal })
      .then(async r => { if (!r.ok) throw new Error(); return r.json(); })
      .then(r => setEnabled(r.enabled === true))
      .catch(() => { if (!controller.signal.aborted) setEnabled(false); });
    return () => controller.abort();
  }, []);
  async function search(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true); setError(''); setResult(null);
    try {
      const response = await fetch(API_BASE + '/api/semantic/search', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        cache: 'no-store', body: JSON.stringify({ query, consent }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Search unavailable');
      setResult(data);
    } catch (e) { setError(e instanceof Error ? e.message : 'Search unavailable'); }
    finally { setBusy(false); }
  }
  return <main className={styles.page}>
    <p className={styles.eyebrow}>PRIVATE SEARCH</p>
    <h1>Find by meaning.</h1>
    <p className={styles.lede}>Rediscover ideas in your saved articles, notes and highlights. Your local model searches for related passages, not exact words.</p>
    {enabled === null ? <p role="status">Checking local search…</p> : !enabled ? <p role="status" className={styles.notice}>Semantic search is off. Enable an approved local model on your own server. Ordinary article search is still available.</p> :
      <form onSubmit={search} className={styles.form}>
        <label htmlFor="semantic-query">What do you remember?</label>
        <textarea id="semantic-query" maxLength={400} value={query} onChange={e => setQuery(e.target.value)} placeholder="For example: why do teams use event queues?" required />
        <label className={styles.consent}><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} /> Process my saved texts and annotations on my local model.</label>
        <button type="submit" disabled={busy || !consent || !query.trim()}>{busy ? 'Searching locally…' : 'Find related passages'}</button>
      </form>}
    <p className={styles.detail}>No cloud fallback or Drive file downloads. Search data is kept only in the server's memory, never written to disk, and is prepared again after a restart. Searches up to 200 recent records in each category; saved articles use their first 5,400 characters. Results are suggestions, not verified answers.</p>
    {error && <p role="alert" className={styles.notice}>{error}</p>}
    {result && <section aria-live="polite">
      <h2>{result.matches.length ? 'Related passages' : 'No related passages'}</h2>
      <p className={styles.detail}>{result.passagesSearched} passages searched.{result.passagesPending ? ` Still preparing ${result.passagesPending} more on your local model; search again in a few minutes for fuller results.` : ''}</p>
      {result.matches.map(m => <article className={styles.row} key={m.kind + m.itemId}>
        <p className={styles.eyebrow}>{LABEL[m.kind]}</p>
        <Link href={`/${m.kind === 'book-highlight' ? 'book' : 'article'}/${m.itemId}`}>{m.title}</Link>
        <p>{m.text}</p>
      </article>)}
    </section>}
  </main>;
}
