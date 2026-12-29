'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { fetchBooks, fetchStarredArticles, type Article, type Book, type Section } from '@/lib/api';
import { withoutExtension } from '@/lib/book-formats';
import styles from './FeedAside.module.css';

/** The home page's side panel on wide screens: books under way, sections, and what's saved for later. */
export default function FeedAside({ sections, active, onSection }: { sections: Section[]; active: string; onSection: (name: string) => void }) {
  const [books, setBooks] = useState<Book[]>([]);
  const [saved, setSaved] = useState<Article[]>([]);
  useEffect(() => {
    fetchBooks().then((all) => setBooks(all.filter((b) => b.progress && !b.progress.finished && b.progress.percent > 0).sort((a, b) => Date.parse(b.progress!.updatedAt) - Date.parse(a.progress!.updatedAt)).slice(0, 3))).catch(() => {});
    fetchStarredArticles().then((all) => setSaved(all.slice(0, 3))).catch(() => {});
  }, []);

  return (
    <aside className={styles.aside} aria-label="More to read">
      {books.length > 0 && (
        <section className={styles.box}>
          <h2>Continue reading</h2>
          {books.map((b) => (
            <Link key={b.id} href={`/book/${b.id}`} className={styles.row}>
              <span>{withoutExtension(b.title)}</span>
              <small>{Math.round(b.progress!.percent * 100)}%</small>
            </Link>
          ))}
        </section>
      )}
      {sections.length > 0 && (
        <section className={styles.box}>
          <h2>Sections</h2>
          {sections.map((s) => (
            <button key={s.name} className={styles.row} aria-pressed={active === s.name} onClick={() => onSection(active === s.name ? '' : s.name)}>
              <span>{s.name}</span>
              <small>{s.sources} {s.sources === 1 ? 'source' : 'sources'}</small>
            </button>
          ))}
        </section>
      )}
      {saved.length > 0 && (
        <section className={styles.box}>
          <h2>Saved for later</h2>
          {saved.map((a) => (
            <Link key={a.id} href={`/article/${a.id}`} className={styles.row}>
              <span>{a.title}</span>
              <small>{a.source_title}</small>
            </Link>
          ))}
          <Link href="/reading" className={styles.more}>See all →</Link>
        </section>
      )}
    </aside>
  );
}
