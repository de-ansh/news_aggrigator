'use client';

import { type MouseEvent, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Book, Collection, addBooks, fetchBooks, removeBook, saveProgress, clearProgress, fetchCollections, createCollection, renameCollection, deleteCollection, setInCollection } from '@/lib/api';
import { BookCollections, NameForm } from './Collections';
import { connectDrive, disconnectDrive, driveLoginState, getDriveToken, googleConfigured, pickBooks, quietDriveToken, savedDriveToken } from '@/lib/google';
import { bookCover } from '@/lib/covers';
import { Kind, SortBy, arrange, progressLabel, searchBooks, shelves } from '@/lib/shelves';
import { offlineBookIds, removeOfflineBook } from '@/lib/offline-books';
import { useMe } from '@/lib/useMe';
import { type Format, LABEL, formatOf, withoutExtension } from '@/lib/book-formats';
import { EditDetails } from './EditDetails';
import styles from './page.module.css';

function useCover(book: Book, email: string | undefined, connected: boolean) {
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
  return cover;
}

const offlineLink = (event: MouseEvent<HTMLAnchorElement>) => {
  if (!navigator.onLine) { event.preventDefault(); window.location.assign(event.currentTarget.href); }
};
const plainTitle = (b: Book) => withoutExtension(b.title);
// A steady colour per title, so books without a cover image are told apart at a glance.
const hue = (title: string) => [...title].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);

type CardProps = {
  book: Book;
  email?: string;
  connected: boolean;
  offline: boolean;
  onRemove: (book: Book) => void;
  onRemoveDownload: (book: Book) => void;
  onFinish: (book: Book) => void;
  onCollections: (book: Book) => void;
  onEdit: (book: Book) => void;
};

function Cover({ book, cover, offline }: { book: Book; cover: string | null; offline: boolean }) {
  return (
    <Link
      href={`/book/${book.id}`}
      onClick={offlineLink}
      className={styles.cover}
      aria-label={`Open ${plainTitle(book)}`}
      style={cover ? undefined : { background: `linear-gradient(160deg, hsl(${hue(book.title)} 35% 32%), hsl(${hue(book.title)} 30% 20%))`, color: '#f4f1ea' }}
    >
      {cover ? (
        <img src={cover} alt="" className={styles.coverImage} />
      ) : (
        <>
          <span className={styles.badge}>{LABEL[formatOf(book.mimeType)]}</span>
          <span className={styles.coverTitle}>{plainTitle(book)}</span>
        </>
      )}
      {offline && <span className={styles.offline}>Offline</span>}
    </Link>
  );
}

/** The ⋯ menu: the rarely used actions, kept away from the cover so they aren't hit by mistake. */
function BookMenu({ book, offline, onRemove, onRemoveDownload, onFinish, onCollections, onEdit }: Pick<CardProps, 'book' | 'offline' | 'onRemove' | 'onRemoveDownload' | 'onFinish' | 'onCollections' | 'onEdit'>) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);
  return (
    <div className={styles.menuWrap} ref={ref}>
      <button className={styles.more} onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={`More for ${plainTitle(book)}`}>
        ⋯
      </button>
      {open && (
        <div className={styles.menu} role="menu">
          <button role="menuitem" onClick={() => (setOpen(false), onCollections(book))}>
            Collections…
          </button>
          <button role="menuitem" onClick={() => (setOpen(false), onFinish(book))}>
            {book.progress?.finished ? 'Mark as unread' : 'Mark as finished'}
          </button>
          <button role="menuitem" onClick={() => (setOpen(false), onEdit(book))}>
            Edit details…
          </button>
          {offline ? (
            <button role="menuitem" onClick={() => (setOpen(false), onRemoveDownload(book))}>Remove offline copy</button>
          ) : (
            <button role="menuitem" onClick={() => window.location.assign(`/book/${book.id}`)}>Open to download…</button>
          )}
          <button role="menuitem" className={styles.danger} onClick={() => (setOpen(false), onRemove(book))}>
            Remove from shelf
          </button>
        </div>
      )}
    </div>
  );
}

function BookCard({ book, email, connected, offline, onRemove, onRemoveDownload, onFinish, onCollections, onEdit }: CardProps) {
  const cover = useCover(book, email, connected);
  const percent = Math.round((book.progress?.percent ?? 0) * 100);
  return (
    <div className={styles.card}>
      <Cover book={book} cover={cover} offline={offline} />
      <Link href={`/book/${book.id}`} onClick={offlineLink} className={styles.cardTitle}>
        {plainTitle(book)}
      </Link>
      {book.author && <span className={styles.cardAuthor}>{book.author}</span>}
      <div className={styles.meta}>
        <div className={styles.bar} aria-hidden>
          <div style={{ width: `${percent}%` }} />
        </div>
        <span>{progressLabel(book)}</span>
        <BookMenu book={book} offline={offline} onRemoveDownload={onRemoveDownload} onRemove={onRemove} onFinish={onFinish} onCollections={onCollections} onEdit={onEdit} />
      </div>
    </div>
  );
}

/** A book being read: bigger, with where the reader is and a Resume button. */
function ContinueCard({ book, email, connected, offline, onRemove, onRemoveDownload, onFinish, onCollections, onEdit }: CardProps) {
  const cover = useCover(book, email, connected);
  const percent = Math.round((book.progress?.percent ?? 0) * 100);
  return (
    <div className={styles.continueCard}>
      <Cover book={book} cover={cover} offline={offline} />
      <div className={styles.continueText}>
        <Link href={`/book/${book.id}`} onClick={offlineLink} className={styles.continueTitle}>
          {plainTitle(book)}
        </Link>
        {book.author && <span className={styles.cardAuthor}>{book.author}</span>}
        <span className={styles.continueWhere}>{progressLabel(book)}</span>
        <div className={styles.bar} aria-label={`${percent}% read`}>
          <div style={{ width: `${percent}%` }} />
        </div>
        <div className={styles.continueActions}>
          <Link href={`/book/${book.id}`} onClick={offlineLink} className={styles.resume}>
            Resume
          </Link>
          <BookMenu book={book} offline={offline} onRemoveDownload={onRemoveDownload} onRemove={onRemove} onFinish={onFinish} onCollections={onCollections} onEdit={onEdit} />
        </div>
      </div>
    </div>
  );
}

type ShelfProps = Omit<CardProps, 'book' | 'offline'> & { title: string; books: Book[]; offlineIds: Set<string>; large?: boolean };

function Shelf({ title, books, offlineIds, large, ...rest }: ShelfProps) {
  if (books.length === 0) return null;
  const Card = large ? ContinueCard : BookCard;
  return (
    <section className={styles.shelf}>
      <h2>
        {title} <span className={styles.count}>{books.length}</span>
      </h2>
      <div className={large ? styles.continueGrid : styles.grid}>
        {books.map((b) => (
          <Card key={b.id} book={b} offline={offlineIds.has(b.driveFileId)} {...rest} />
        ))}
      </div>
    </section>
  );
}

const VIEW_KEY = 'reader.library.view';

function SearchResults({ books, query, ...rest }: Omit<ShelfProps, 'title'> & { query: string }) {
  if (books.length === 0) return <p className={styles.empty} role="status">No books match “{query}”.</p>;
  return <Shelf title={`${books.length === 1 ? 'Book' : 'Books'} found`} books={books} {...rest} />;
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
  const [sort, setSort] = useState<SortBy>('read');
  const [kind, setKind] = useState<Kind>('all');
  const [collections, setCollections] = useState<Collection[]>([]);
  const [collectionId, setCollectionId] = useState<number | null>(null); // null: all books
  const [naming, setNaming] = useState<'new' | 'rename' | null>(null);
  const [collectionsFor, setCollectionsFor] = useState<Book | null>(null);
  const [offlineIds, setOfflineIds] = useState<Set<string>>(new Set());
  const [driveLogin, setDriveLogin] = useState<'connected' | 'not-connected' | 'not-available' | null>(null);
  // A token without any popup, when the server keeps this user's Drive login: covers fill in on open.
  useEffect(() => {
    if (!me || !googleConfigured()) return;
    quietDriveToken(me.email).then((t) => t && setConnected(true)).catch(() => {}).finally(() => driveLoginState().then(setDriveLogin).catch(() => {}));
  }, [me]);
  useEffect(() => {
    try {
      const v = JSON.parse(localStorage.getItem(VIEW_KEY) ?? '{}');
      if (['read', 'added', 'title'].includes(v.sort)) setSort(v.sort);
      if (['all', 'pdf', 'epub', 'mobi', 'cbz'].includes(v.kind)) setKind(v.kind);
      if (typeof v.collection === 'number') setCollectionId(v.collection);
    } catch {}
    offlineBookIds().then(setOfflineIds).catch(() => {});
  }, []);
  const changeView = (next: { sort?: SortBy; kind?: Kind; collection?: number | null }) => {
    const v = { sort, kind, collection: collectionId, ...next };
    setSort(v.sort);
    setKind(v.kind);
    setCollectionId(v.collection);
    localStorage.setItem(VIEW_KEY, JSON.stringify(v));
  };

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
      Promise.all([
        fetchBooks()
          .then(setBooks)
          .catch(() => setError('Could not load your library.')),
        fetchCollections()
          .then(setCollections)
          .catch(() => {}), // without them the library still works
      ]),
    [],
  );

  // Collections: the chosen one filters the shelves; a deleted or unknown one falls back to all books.
  const chosen = collections.find((c) => c.id === collectionId) ?? null;
  const saveName = async (name: string): Promise<string | null> => {
    try {
      if (naming === 'rename' && chosen) {
        await renameCollection(chosen.id, name);
        setCollections((cs) => cs.map((c) => (c.id === chosen.id ? { ...c, name } : c)).sort((a, b) => a.name.localeCompare(b.name)));
      } else {
        const made = await createCollection(name);
        setCollections((cs) => [...cs, made].sort((a, b) => a.name.localeCompare(b.name)));
        changeView({ collection: made.id });
      }
      setNaming(null);
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : 'Could not save the collection.';
    }
  };
  const removeCollection = async () => {
    if (!chosen || !confirm(`Delete the collection "${chosen.name}"? Its books stay in your library.`)) return;
    await deleteCollection(chosen.id).catch(() => setError('Could not delete the collection.'));
    setCollections((cs) => cs.filter((c) => c.id !== chosen.id));
    changeView({ collection: null });
  };
  const toggleIn = async (c: Collection, book: Book, inIt: boolean) => {
    const before = collections;
    setCollections((cs) => cs.map((x) => (x.id === c.id ? { ...x, bookIds: inIt ? [...x.bookIds, book.id] : x.bookIds.filter((id) => id !== book.id) } : x)));
    await setInCollection(c.id, book.id, inIt).catch(() => {
      setCollections(before);
      setError('Could not change the collection.');
    });
  };
  const createWith = async (book: Book, name: string): Promise<string | null> => {
    try {
      const made = await createCollection(name);
      await setInCollection(made.id, book.id, true);
      setCollections((cs) => [...cs, { ...made, bookIds: [book.id] }].sort((a, b) => a.name.localeCompare(b.name)));
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : 'Could not save the collection.';
    }
  };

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
    const refusedAll: string[] = [];
    try {
      const token = await getDriveToken(me.email);
      setConnected(true);
      driveLoginState().then(setDriveLogin).catch(() => {});
      // On touchscreens (iPad) Google's picker selects only one file per tap, so reopen it until the user cancels.
      const oneAtATime = window.matchMedia('(pointer: coarse)').matches;
      for (;;) {
        const { books: picked, refused } = await pickBooks(token);
        restore();
        refusedAll.push(...refused);
        if (picked.length === 0) {
          if (refused.length && oneAtATime) continue; // on a touchscreen, let them pick another
          break;
        }
        const { skipped } = await addBooks(picked);
        skippedAll.push(...skipped);
        await load();
        restore();
        if (!oneAtATime) break;
      }
      if (refusedAll.length)
        setNotice(
          refusedAll.length === 1
            ? `“${refusedAll[0]}” isn’t a book Clean Reader can open (PDF, EPUB, MOBI or CBZ).`
            : `${refusedAll.length} files weren’t books Clean Reader can open (PDF, EPUB, MOBI or CBZ), so they were left out.`,
        );
      else if (skippedAll.length)
        setNotice(
          skippedAll.length === 1
            ? `“${withoutExtension(skippedAll[0])}” is already on your shelf.`
            : `${skippedAll.length} books were already on your shelf and were skipped.`,
        );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add books.');
    } finally {
      setAdding(false);
    }
  };

  const [editing, setEditing] = useState<Book | null>(null);

  const handleRemove = async (book: Book) => {
    if (!confirm(`Remove "${book.title}" from your shelf? The file stays in your Google Drive.`)) return;
    try {
      await removeBook(book.id);
      await removeOfflineBook(book.driveFileId);
      setOfflineIds(await offlineBookIds());
    } catch { setError('Could not remove the book or its offline copy.'); }
    load();
  };

  const handleRemoveDownload = async (book: Book) => {
    try {
      await removeOfflineBook(book.driveFileId);
      setOfflineIds(await offlineBookIds());
      setNotice('Offline copy removed from this device. The book stays in your library.');
    } catch { setError('Could not remove the offline copy.'); }
  };

  // Mark as finished, or, for a finished book, as unread.
  const handleFinish = async (book: Book) => {
    const p = book.progress;
    if (p?.finished) {
      await clearProgress(book.id).catch(() => setError('Could not mark the book as unread.'));
      return load();
    }
    const saved = await saveProgress(book.id, { position: p?.position ?? '1', percent: p?.percent ?? 0, finished: true });
    if (!saved) setError('Could not mark the book as finished.');
    load();
  };

  // PDF and EPUB always; MOBI and CBZ once there are some (or one is the filter now).
  const kinds: ('all' | Format)[] = ['all', 'pdf', 'epub', ...(['mobi', 'cbz'] as const).filter((f) => kind === f || books?.some((b) => formatOf(b.mimeType) === f))];
  const shown = arrange(chosen ? (books ?? []).filter((b) => chosen.bookIds.includes(b.id)) : (books ?? []), sort, kind);
  const s = shelves(shown);
  const continuing = new Set(s.continueReading.map((b) => b.id));
  const card = { email: me?.email, connected, offlineIds, onRemove: handleRemove, onRemoveDownload: handleRemoveDownload, onFinish: handleFinish, onCollections: setCollectionsFor, onEdit: setEditing };

  return (
    <div className={styles.container}>
      {editing && <EditDetails book={editing} onSaved={load} onClose={() => setEditing(null)} />}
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
        {driveLogin === 'not-connected' && me && googleConfigured() && (
          <p className={styles.driveLine}>
            Connect once to open Drive books on all your devices without signing in again.{' '}
            <button onClick={async () => {
              setError(null);
              try { await connectDrive(me.email); setConnected(true); setDriveLogin('connected'); }
              catch (e) { setError(e instanceof Error ? e.message : 'Could not connect Google Drive.'); }
            }}>Connect Google Drive</button>
          </p>
        )}
        {books === null && !error && <p className={styles.empty}>Loading…</p>}
        {books?.length === 0 && googleConfigured() && (
          <p className={styles.empty}>No books yet. Use “Add books” to pick PDFs or EPUBs from your Google Drive.</p>
        )}
        {books && books.length > 0 && (
          <div className={styles.toolbar}>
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
            <div className={styles.segmented} role="group" aria-label="Show">
              {kinds.map((k) => (
                <button key={k} aria-pressed={kind === k} onClick={() => changeView({ kind: k })}>
                  {k === 'all' ? 'All' : LABEL[k]}
                </button>
              ))}
            </div>
            <select
              className={styles.sort}
              value={naming === 'new' ? 'new' : (chosen?.id ?? 'all')}
              onChange={(e) => {
                const v = e.target.value;
                if (v === 'new') setNaming('new');
                else {
                  setNaming(null);
                  changeView({ collection: v === 'all' ? null : Number(v) });
                }
              }}
              aria-label="Collection"
            >
              <option value="all">All books</option>
              {collections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.bookIds.length})
                </option>
              ))}
              <option value="new">New collection…</option>
            </select>
            {naming ? (
              <NameForm key={naming} initial={naming === 'rename' ? chosen?.name : ''} label={naming === 'rename' ? 'Rename collection' : 'New collection name'} onSave={saveName} onCancel={() => setNaming(null)} />
            ) : (
              chosen && (
                <span className={styles.collectionTools}>
                  <button onClick={() => setNaming('rename')}>Rename</button>
                  <button className={styles.danger} onClick={removeCollection}>
                    Delete
                  </button>
                </span>
              )
            )}
            <select className={styles.sort} value={sort} onChange={(e) => changeView({ sort: e.target.value as SortBy })} aria-label="Sort by">
              <option value="read">Recently read</option>
              <option value="added">Recently added</option>
              <option value="title">Title</option>
            </select>
          </div>
        )}
        {query.trim() && books ? (
          <SearchResults books={searchBooks(shown, query)} query={query.trim()} {...card} />
        ) : (
          <>
            <Shelf title="Continue reading" books={s.continueReading} large {...card} />
            <Shelf title="Reading" books={s.reading.filter((b) => !continuing.has(b.id))} {...card} />
            <Shelf title="Not started" books={s.notStarted} {...card} />
            <Shelf title="Finished" books={s.finished} {...card} />
            {books && books.length > 0 && shown.length === 0 && (
              <p className={styles.empty}>
                {chosen
                  ? `No ${kind === 'all' ? '' : kind.toUpperCase() + ' '}books in “${chosen.name}” yet. Use ⋯ › Collections… on a book to add it.`
                  : `No ${kind.toUpperCase()} books on your shelf.`}
              </p>
            )}
          </>
        )}
        {driveLogin === 'connected' && (
          <p className={styles.driveLine}>
            Google Drive stays connected on all your devices.{' '}
            <button
              onClick={async () => {
                if (!confirm('Disconnect Google Drive? You will be asked to connect again to open books from Drive.')) return;
                try {
                  const warning = await disconnectDrive();
                  setConnected(false);
                  setDriveLogin('not-connected');
                  if (warning) setError(warning);
                } catch (e) { setError(e instanceof Error ? e.message : 'Could not disconnect Google Drive.'); }
              }}
            >
              Disconnect
            </button>
          </p>
        )}
      </main>
      {collectionsFor && (
        <BookCollections
          book={collectionsFor}
          collections={collections}
          onToggle={(c, inIt) => toggleIn(c, collectionsFor, inIt)}
          onCreate={(name) => createWith(collectionsFor, name)}
          onClose={() => setCollectionsFor(null)}
        />
      )}
    </div>
  );
}
