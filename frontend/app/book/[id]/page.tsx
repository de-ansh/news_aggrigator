'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { Book, fetchBooks, removeBook, saveProgress } from '@/lib/api';
import { DriveAuthError, DriveBusyError, DriveMissingError, clearDriveToken, downloadBook, driveTokenExpiresAt, getDriveToken, googleConfigured } from '@/lib/google';
import { renewDelay } from '@/lib/token-cache';
import { debounce } from '@/lib/debounce';
import { useMe } from '@/lib/useMe';
import styles from './page.module.css';

// Both readers touch window/canvas, so they load only in the browser.
const PdfReader = dynamic(() => import('@/components/PdfReader'), { ssr: false });
const EpubReader = dynamic(() => import('@/components/EpubReader'), { ssr: false });


export default function BookPage() {
  const id = Number(useParams<{ id: string }>().id);
  const router = useRouter();
  const me = useMe();
  const [book, setBook] = useState<Book | null | undefined>(undefined); // undefined = loading, null = not on this shelf
  const [token, setToken] = useState<string | null>(null);
  const [needsConnect, setNeedsConnect] = useState(false);
  const [missing, setMissing] = useState(false);
  const [epubData, setEpubData] = useState<ArrayBuffer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [finishFailed, setFinishFailed] = useState(false);
  const [finished, setFinished] = useState(false);
  const last = useRef<{ position: string; percent: number } | null>(null);
  const keepalive = useRef(false);
  const retriedAuth = useRef(false);
  const tokenRef = useRef<string | null>(null);
  tokenRef.current = token;
  const [downloadAttempt, setDownloadAttempt] = useState(0);

  useEffect(() => {
    fetchBooks()
      .then((books) => {
        const found = books.find((b) => b.id === id) ?? null;
        setBook(found);
        setFinished(Boolean(found?.progress?.finished));
      })
      .catch(() => setError('Could not load this book.'));
  }, [id]);

  const connect = useCallback(
    () => {
      if (!me) return;
      getDriveToken(me.email)
        .then((t) => {
          setToken(t);
          setNeedsConnect(false);
        })
        .catch(() => setNeedsConnect(true));
    },
    [me],
  );

  useEffect(() => {
    if (book && me && googleConfigured()) connect();
  }, [book, me, connect]);

  // Drive tokens last about an hour, and the cached one may be older than this page; renew 5 minutes before it expires,
  // so a long PDF session keeps loading pages.
  useEffect(() => {
    if (!token) return;
    const expiresAt = driveTokenExpiresAt() ?? Date.now() + 60 * 60_000;
    const timer = setTimeout(() => {
      clearDriveToken();
      connect();
    }, renewDelay(expiresAt, Date.now()));
    return () => clearTimeout(timer);
  }, [token, connect]);

  const onAuthError = useCallback(() => {
    clearDriveToken();
    connect();
  }, [connect]);

  // EPUBs are read whole, so download once: a renewed token must not re-download (that would reopen the book at its
  // starting position). A 401 means the token went stale: drop it, get one fresh token, and retry once.
  const hasToken = token !== null;
  useEffect(() => {
    if (!book || !hasToken || !tokenRef.current || book.mimeType !== 'application/epub+zip') return;
    let cancelled = false;
    downloadBook(book.driveFileId, tokenRef.current)
      .then((res) => res.arrayBuffer())
      .then((buf) => !cancelled && setEpubData(buf))
      .catch((e) => {
        if (cancelled) return;
        if (e instanceof DriveMissingError) setMissing(true);
        else if (e instanceof DriveAuthError && !retriedAuth.current) {
          retriedAuth.current = true;
          clearDriveToken();
          connect();
          setDownloadAttempt((n) => n + 1);
        } else setError(e instanceof DriveBusyError ? e.message : 'Could not download this book from Google Drive.');
      });
    return () => {
      cancelled = true;
    };
  }, [book, hasToken, connect, downloadAttempt]);

  // Saves at most every 2 s while reading; the last position is flushed when leaving the page.
  const saver = useMemo(
    () =>
      debounce((position: string, percent: number) => {
        saveProgress(id, { position, percent }, keepalive.current).catch(() => {});
      }, 2000),
    [id],
  );

  useEffect(() => {
    const onHide = () => {
      keepalive.current = true;
      saver.flush();
    };
    window.addEventListener('pagehide', onHide);
    return () => {
      window.removeEventListener('pagehide', onHide);
      saver.flush();
    };
  }, [saver]);

  const onLocation = useCallback(
    (position: string, percent: number) => {
      last.current = { position, percent };
      saver.call(position, percent);
    },
    [saver],
  );

  const onMissing = useCallback(() => setMissing(true), []);

  const markFinished = async () => {
    // No flush first: a flushed page save and this one could share a millisecond, and the server keeps only a strictly
    // newer write. The server also keeps "finished" when the pending page save lands later without it.
    const p = last.current ?? { position: book?.progress?.position ?? '1', percent: book?.progress?.percent ?? 0 };
    const saved = await saveProgress(id, { ...p, finished: true });
    setFinishFailed(!saved); // shown on the button: an error here must not replace the book being read
    if (saved) setFinished(true);
  };

  const removeFromShelf = async () => {
    await removeBook(id).catch(() => {});
    router.push('/library');
  };

  // After a reconnect the reader remounts; it reopens where this session got to, not where the page was loaded.
  const startPosition = last.current?.position ?? book?.progress?.position ?? null;

  let body: React.ReactNode;
  if (error) body = <p className={styles.message}>{error}</p>;
  else if (book === undefined) body = <p className={styles.message}>Loading…</p>;
  else if (book === null) body = <p className={styles.message}>Book not found.</p>;
  else if (!googleConfigured()) body = <p className={styles.message}>Book library isn&apos;t set up yet.</p>;
  else if (missing)
    body = (
      <div className={styles.message}>
        <p>This book is no longer available in your Google Drive.</p>
        <button className={styles.action} onClick={removeFromShelf}>
          Remove from shelf
        </button>
      </div>
    );
  else if (needsConnect)
    body = (
      <div className={styles.message}>
        <p>Connect Google Drive to open this book.</p>
        <button className={styles.action} onClick={() => connect()}>
          Connect Google Drive
        </button>
      </div>
    );
  else if (!token) body = <p className={styles.message}>Connecting to Google Drive…</p>;
  else if (book.mimeType === 'application/pdf')
    body = (
      <PdfReader fileId={book.driveFileId} token={token} startPosition={startPosition}
        onLocation={onLocation}
        onMissing={onMissing}
        onAuthError={onAuthError}
      />
    );
  else if (!epubData) body = <p className={styles.message}>Downloading…</p>;
  else body = <EpubReader data={epubData} startPosition={startPosition} onLocation={onLocation} />;

  return (
    <div className={styles.container}>
      <header className={styles.header}>
        <Link href="/library" className={styles.back}>
          ← Library
        </Link>
        <h1>{book?.title.replace(/\.(pdf|epub)$/i, '') ?? ''}</h1>
        {book && !missing && (
          <button className={styles.finish} onClick={markFinished} disabled={finished}>
            {finished ? 'Finished ✓' : finishFailed ? 'Not saved — try again' : 'Mark as finished'}
          </button>
        )}
      </header>
      {body}
    </div>
  );
}
