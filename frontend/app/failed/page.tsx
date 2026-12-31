'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { type FailedArticle, fetchFailedArticles, retryArticle, formatDate } from '@/lib/api';
import styles from './page.module.css';

/** Articles whose page couldn't be read: open them at the source, or put them back in the queue. */
export default function FailedPage() {
  const [section, setSection] = useState<string | null>(null);
  const [items, setItems] = useState<FailedArticle[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [problem, setProblem] = useState('');
  const [queued, setQueued] = useState<Record<number, 'busy' | 'done' | string>>({});

  useEffect(() => { setSection((new URLSearchParams(location.search).get('section') ?? '').slice(0, 40)); }, []);
  useEffect(() => {
    if (section === null) return;
    fetchFailedArticles(section).then((r) => { setItems(r.items); setTotal(r.total); }).catch((e: Error) => setProblem(e.message));
  }, [section]);

  const more = () => fetchFailedArticles(section ?? '', items.length).then((r) => setItems((x) => [...x, ...r.items])).catch((e: Error) => setProblem(e.message));
  const retry = (id: number) => {
    setQueued((x) => ({ ...x, [id]: 'busy' }));
    retryArticle(id).then(() => setQueued((x) => ({ ...x, [id]: 'done' }))).catch((e: Error) => setQueued((x) => ({ ...x, [id]: e.message })));
  };

  return (
    <div className={styles.page}>
      <Link href={section ? `/?section=${encodeURIComponent(section)}` : '/'} className={styles.back}>← Articles</Link>
      <h1>Couldn&rsquo;t load{section ? ` · ${section}` : ''}</h1>
      <p className={styles.note}>
        {total === null ? (problem || 'Loading…') : total === 0 ? 'Every article loaded.' : `${total} article${total === 1 ? '' : 's'} whose page couldn’t be read. Some sites block readers or were down; trying again puts one back in the queue, which runs every 5 minutes.`}
      </p>
      <ul className={styles.list}>
        {items.map((a) => (
          <li key={a.id}>
            <h2>{a.title}</h2>
            <div className={styles.meta}>{a.source_title}{a.published_at ? ` · ${formatDate(a.published_at)}` : ''}</div>
            <div className={styles.actions}>
              <a href={a.canonical_url} target="_blank" rel="noopener noreferrer">Open original ↗</a>
              {queued[a.id] === 'done' ? <span role="status">Queued. It will appear in your feed if it loads.</span>
                : <button type="button" disabled={queued[a.id] === 'busy'} onClick={() => retry(a.id)}>Try again</button>}
              {queued[a.id] && queued[a.id] !== 'busy' && queued[a.id] !== 'done' && <span role="alert">{queued[a.id]}</span>}
            </div>
          </li>
        ))}
      </ul>
      {total !== null && items.length < total && <button type="button" className={styles.more} onClick={more}>Show more</button>}
    </div>
  );
}
