'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { fetchBooks, fetchStarredArticles, type Article, type Book } from '@/lib/api';
import { withoutExtension } from '@/lib/book-formats';
import styles from './FeedAside.module.css';

/** A reading shelf, not a duplicate category navigator. Do not fetch its private lists on narrow screens. */
export default function FeedAside({ savedRevision = 0,editionMode=false }: { savedRevision?: number;editionMode?:boolean }) {
  const [wide, setWide] = useState(false);
  const [books, setBooks] = useState<Book[]>([]);
  const [saved, setSaved] = useState<Article[]>([]);
  useEffect(() => {
    const media = window.matchMedia('(min-width: 1440px)');
    const sync = () => setWide(media.matches);
    sync(); media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);
  useEffect(() => {
    if (!wide) return;
    let live = true;
    fetchBooks().then(all => {
      if (live) setBooks(all.filter(b => b.progress && !b.progress.finished && b.progress.percent > 0 && b.progress.percent < 1)
        .sort((a, b) => Date.parse(b.progress!.updatedAt) - Date.parse(a.progress!.updatedAt)).slice(0, 3));
    }).catch(() => {});
    return () => { live = false; };
  }, [wide]);
  useEffect(() => {
    if (!wide) return;
    const controller = new AbortController();
    fetchStarredArticles(undefined, controller.signal, 3).then(all => {
      if (!controller.signal.aborted) setSaved(all.slice(0,3));
    }).catch(() => {});
    return () => controller.abort();
  }, [wide, savedRevision]);

  if (!wide) return null;
  return (
    <aside className={styles.aside} aria-label="Reading shelf">
      <header className={styles.heading}><p>Reading shelf</p><Link href="/reading">My reading →</Link></header>
      {books.length > 0 && (
        <section className={styles.section}>
          <h2>Continue reading</h2>
          {books.map(b => {
            const percent = Math.round(Math.min(1, Math.max(0, b.progress!.percent)) * 100);
            return <Link key={b.id} href={`/book/${b.id}`} className={styles.row}>
              <span>{withoutExtension(b.title)}</span>
              <span className={styles.progressLine}><span className={styles.progress} aria-hidden="true"><span style={{width:`${percent}%`}}/></span><small>{percent}% read</small></span>
            </Link>;
          })}
        </section>
      )}
      {saved.length > 0 && (
        <section className={styles.section}>
          <h2>Saved for later</h2>
          {saved.map(a => <Link key={a.id} href={`/article/${a.id}`} className={styles.row}>
            <span>{a.title}</span><small>{a.source_title}</small>
          </Link>)}
          <Link href="/reading" className={styles.more}>View reading list →</Link>
        </section>
      )}
      {books.length===0&&saved.length===0&&<p className={styles.empty}>Your current books and recently saved articles appear here.</p>}
      <div className={styles.quickActions}>
        <Link href={editionMode?"/":"/edition"}>{editionMode?"All articles":"Daily edition"} <span aria-hidden="true">→</span></Link>
        <Link href="/listen">Listening queue <span aria-hidden="true">→</span></Link>
      </div>
    </aside>
  );
}
