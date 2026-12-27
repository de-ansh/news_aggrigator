'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Book, addBooks, fetchBooks, removeBook } from '@/lib/api';
import { getDriveToken, googleConfigured, pickBooks, savedDriveToken } from '@/lib/google';
import { bookCover } from '@/lib/covers';
import { searchBooks, shelves } from '@/lib/shelves';
import { useMe } from '@/lib/useMe';
import styles from './page.module.css';

function BookCard({ book, email, connected, onRemove }: { book: Book; email?: string; connected: boolean; onRemove: (book: Book) => void }) {
  const percent = Math.round((book.progress?.percent ?? 0) * 100);
  const title = book.title.replace(/\.(pdf|epub)$/i, '');
  const [cover, setCover] = useState<string | null>(null);
  useEffect(() => {
    // Only with a Drive token this browser already has: opening the library must not pop up a Google sign-in.
    const token = email ? savedDriveToken(email) : null;
    if (!token) return;
    let cancelled = false;
    bookCover(book.driveFileId, book.mimeType, token).then((url) => !cancelled && setCover(url));
    return () => {
      cancelled = true;
    };
  }, [book.driveFileId, book.mimeType, email, connected]); // connected: retry once Add books has connected Drive
  return (
    <div className={styles.card}>
      <Link href={`/book/${book.id}`} className={styles.cover}>
        {cover ? (
          <img src={cover} alt={title} className={styles.coverImage} />
        ) : (
          <>
            <span className={styles.badge}>{book.mimeType === 'application/pdf' ? 'PDF' : 'EPUB'}</span>
            <span className={styles.title}>{title}</span>
          </>
        )}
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

type ShelfProps = { title: string; books: Book[]; email?: string; connected: boolean; onRemove: (book: Book) => void };

function Shelf({ title, books, email, connected, onRemove }: ShelfProps) {
  if (books.length === 0) return null;
  return (
    <section className={styles.shelf}>
      <h2>{title}</h2>
      <div className={styles.grid}>
        {books.map((b) => (
          <BookCard key={b.id} book={b} email={email} connected={connected} onRemove={onRemove} />
        ))}
      </div>
    </section>
  );
}

function SearchResults({ books, query, ...rest }: Omit<ShelfProps, 'title'> & { query: string }) {
  if (books.length === 0) return <p className={styles.empty} role="status">No books match “{query}”.</p>;
  return <Shelf title={`${books.length} ${books.length === 1 ? 'book' : 'books'} found`} books={books} {...rest} />;
}

export default function LibraryPage() {
  const me = useMe();
  const [books, setBooks] = useState<Book[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [connected, setConnected] = useState(false);
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);

  // "/" jumps to the search box from anywhere on the page, as on most sites with search.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || (e.target as HTMLElement).closest('input, textarea')) return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const load = useCallback(
    () =>
      fetchBooks()
        .then(setBooks)
        .catch(() => setError('Could not load your library.')),
    [],
  );

  useEffect(() => void load(), [load]);

  const handleAdd = async () => {
    if (!me) return;
    setAdding(true);
    setError(null);
    setNotice(null);
    // Google's picker (and the shelf reloading under it) can move the page; come back to where the reader was.
    const y = window.scrollY;
    const restore = () => requestAnimationFrame(() => window.scrollTo({ top: y }));
    const skippedAll: string[] = [];
    try {
      const token = await getDriveToken(me.email);
      setConnected(true);
      // On touchscreens (iPad) Google's picker selects only one file per tap, so reopen it until the user cancels.
      const oneAtATime = window.matchMedia('(pointer: coarse)').matches;
      for (;;) {
        const picked = await pickBooks(token);
        restore();
        if (picked.length === 0) break;
        const { skipped } = await addBooks(picked);
        skippedAll.push(...skipped);
        await load();
        restore();
        if (!oneAtATime) break;
      }
      if (skippedAll.length)
        setNotice(
          skippedAll.length === 1
            ? `“${skippedAll[0].replace(/\.(pdf|epub)$/i, '')}” is already on your shelf.`
            : `${skippedAll.length} books were already on your shelf and were skipped.`,
        );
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
        {notice && (
          <p className={styles.notice} role="status">
            {notice}
          </p>
        )}
        {books === null && !error && <p className={styles.empty}>Loading…</p>}
        {books?.length === 0 && googleConfigured() && (
          <p className={styles.empty}>No books yet. Use “Add books” to pick PDFs or EPUBs from your Google Drive.</p>
        )}
        {books && books.length > 0 && (
          <input
            ref={searchRef}
            type="search"
            className={styles.search}
            placeholder="Search your books"
            aria-label="Search your books by title"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setQuery('')}
          />
        )}
        {query.trim() && books ? (
          <SearchResults books={searchBooks(books, query)} query={query.trim()} email={me?.email} connected={connected} onRemove={handleRemove} />
        ) : (
          <>
            <Shelf title="Continue reading" books={s.continueReading} email={me?.email} connected={connected} onRemove={handleRemove} />
            <Shelf title="Reading" books={s.reading.slice(3)} email={me?.email} connected={connected} onRemove={handleRemove} />
            <Shelf title="Not started" books={s.notStarted} email={me?.email} connected={connected} onRemove={handleRemove} />
            <Shelf title="Finished" books={s.finished} email={me?.email} connected={connected} onRemove={handleRemove} />
          </>
        )}
      </main>
    </div>
  );
}
