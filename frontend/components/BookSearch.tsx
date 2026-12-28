'use client';

import { useEffect, useRef, useState } from 'react';
import styles from './Reader.module.css';

export type SearchHit<T> = { label: string; excerpt: string; target: T };
export type SearchRun<T> = (query: string, found: (hits: SearchHit<T>[]) => void, progress: (text: string) => void, signal: AbortSignal) => Promise<void>;

const MAX_HITS = 300;

/** Search inside a book: results arrive as the book is read through; picking one jumps there. */
export function BookSearch<T>({ run, onPick, onClose }: { run: SearchRun<T>; onPick: (hit: SearchHit<T>, query: string) => void; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit<T>[]>([]);
  const [status, setStatus] = useState('');
  const running = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      running.current?.abort();
    };
  }, [onClose]);

  const start = (q: string) => {
    running.current?.abort();
    const ctl = new AbortController();
    running.current = ctl;
    setHits([]);
    if (q.trim().length < 2) return setStatus('');
    let count = 0;
    setStatus('Searching…');
    run(
      q,
      (found) => {
        if (ctl.signal.aborted || count >= MAX_HITS) return;
        const take = found.slice(0, MAX_HITS - count);
        count += take.length;
        setHits((h) => [...h, ...take]);
        if (count >= MAX_HITS) ctl.abort();
      },
      (text) => !ctl.signal.aborted && setStatus(text),
      ctl.signal,
    )
      .then(() => setStatus(count === 0 ? `No matches for “${q.trim()}”` : count >= MAX_HITS ? `First ${MAX_HITS} matches` : `${count} ${count === 1 ? 'match' : 'matches'}`))
      .catch(() => {
        if (count >= MAX_HITS) setStatus(`First ${MAX_HITS} matches`);
        else if (!ctl.signal.aborted) setStatus('Search stopped: part of the book could not be read.');
      });
  };

  return (
    <div className={styles.contentsBackdrop} onClick={onClose}>
      <nav className={styles.contents} aria-label="Search in book" onClick={(e) => e.stopPropagation()}>
        <div className={styles.contentsHeader}>
          <h2>Search</h2>
          <button onClick={onClose} aria-label="Close search">
            ✕
          </button>
        </div>
        <form
          className={styles.searchForm}
          onSubmit={(e) => {
            e.preventDefault();
            start(query);
          }}
        >
          <input ref={inputRef} type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Words in this book" aria-label="Search in this book" />
          <button type="submit">Search</button>
        </form>
        {status && (
          <p className={styles.searchStatus} role="status">
            {status}
          </p>
        )}
        <ol>
          {hits.map((h, i) => (
            <li key={i}>
              <button className={styles.searchHit} onClick={() => onPick(h, query)}>
                <span>{h.label}</span>
                {h.excerpt}
              </button>
            </li>
          ))}
        </ol>
      </nav>
    </div>
  );
}
