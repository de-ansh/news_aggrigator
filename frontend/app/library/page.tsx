'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Book, addBooks, fetchBooks, removeBook } from '@/lib/api';
import { getDriveToken, googleConfigured, pickBooks } from '@/lib/google';
import { shelves } from '@/lib/shelves';
import { useMe } from '@/lib/useMe';
import styles from './page.module.css';

function BookCard({ book, onRemove }: { book: Book; onRemove: (book: Book) => void }) {
  const percent = Math.round((book.progress?.percent ?? 0) * 100);
  return (
    <div className={styles.card}>
      <Link href={`/book/${book.id}`} className={styles.cover}>
        <span className={styles.badge}>{book.mimeType === 'application/pdf' ? 'PDF' : 'EPUB'}</span>
        <span className={styles.title}>{book.title.replace(/\.(pdf|epub)$/i, '')}</span>
      </Link>
      <div className={styles.meta}>
        <div className={styles.bar} aria-label={`${percent}% read`}>
          <div style={{ width: `${percent}%` }} />
        </div>
        <span>{book.progress?.finished ? 'Finished' : book.progress ? `${percent}%` : 'New'}</span>
        <button className={styles.remove} onClick={() => onRemove(book)} aria-label={`Remove ${book.title} from shelf`}>
          ✕
        </button>
      </div>
    </div>
  );
}

function Shelf({ title, books, onRemove }: { title: string; books: Book[]; onRemove: (book: Book) => void }) {
  if (books.length === 0) return null;
  return (
    <section className={styles.shelf}>
      <h2>{title}</h2>
      <div className={styles.grid}>
        {books.map((b) => (
          <BookCard key={b.id} book={b} onRemove={onRemove} />
        ))}
      </div>
    </section>
  );
}

export default function LibraryPage() {
  const me = useMe();
  const [books, setBooks] = useState<Book[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const load = useCallback(() => {
    fetchBooks()
      .then(setBooks)
      .catch(() => setError('Could not load your library.'));
  }, []);

  useEffect(load, [load]);

  const handleAdd = async () => {
    if (!me) return;
    setAdding(true);
    setError(null);
    try {
      const token = await getDriveToken(me.email, true);
      // On touchscreens (iPad) Google's picker selects only one file per tap, so reopen it until the user cancels.
      const oneAtATime = window.matchMedia('(pointer: coarse)').matches;
      for (;;) {
        const picked = await pickBooks(token);
        if (picked.length === 0) break;
        await addBooks(picked);
        load();
        if (!oneAtATime) break;
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add books.');
    } finally {
      setAdding(false);
    }
  };

  const handleRemove = async (book: Book) => {
    if (!confirm(`Remove "${book.title}" from your shelf? The file stays in your Google Drive.`)) return;
    await removeBook(book.id).catch(() => setError('Could not remove the book.'));
    load();
  };

  const s = shelves(books ?? []);

  return (
    <div className={styles.container}>
      <header className={styles.header}>
        <div className={styles.headerContent}>
          <Link href="/" className={styles.back}>
            ← Articles
          </Link>
          <h1>Library</h1>
          {googleConfigured() ? (
            <button className={styles.add} onClick={handleAdd} disabled={adding || !me}>
              {adding ? 'Adding…' : 'Add books'}
            </button>
          ) : null}
        </div>
      </header>

      <main className={styles.main}>
        {!googleConfigured() && <p className={styles.empty}>Book library isn&apos;t set up yet.</p>}
        {error && <p className={styles.error}>{error}</p>}
        {books === null && !error && <p className={styles.empty}>Loading…</p>}
        {books?.length === 0 && googleConfigured() && (
          <p className={styles.empty}>No books yet. Use “Add books” to pick PDFs or EPUBs from your Google Drive.</p>
        )}
        <Shelf title="Continue reading" books={s.continueReading} onRemove={handleRemove} />
        <Shelf title="Reading" books={s.reading.slice(3)} onRemove={handleRemove} />
        <Shelf title="Not started" books={s.notStarted} onRemove={handleRemove} />
        <Shelf title="Finished" books={s.finished} onRemove={handleRemove} />
      </main>
    </div>
  );
}
