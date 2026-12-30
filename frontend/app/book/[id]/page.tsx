'use client';

import { formatOf, readsAsEpub, withoutExtension } from '@/lib/book-formats';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {WorkspaceMenu} from '@/components/WorkspaceNavigation';
import { useParams, useRouter } from 'next/navigation';
import { Book, fetchBooks, removeBook, saveProgress } from '@/lib/api';
import { DriveAuthError, DriveBusyError, DriveMissingError, clearDriveToken, downloadBook, driveTokenExpiresAt, getDriveToken, googleConfigured, quietDriveToken } from '@/lib/google';
import { renewDelay } from '@/lib/token-cache';
import { debounce } from '@/lib/debounce';
import {queueProgress,readPendingProgress,newerLocalProgress} from '@/lib/pending-progress';
import { useMe } from '@/lib/useMe';
import { readOfflineBook, removeOfflineBook, saveOfflineBook } from '@/lib/offline-books';
import { readElsewhere } from '@/lib/elsewhere';
import { progressLabel } from '@/lib/shelves';
import styles from './page.module.css';
import {useVaultVisit} from '@/lib/useVaultVisit';
import {isMarkFragment} from '@/lib/vault-visit';
import VaultVisitBanner from '@/components/VaultVisitBanner';

// Both readers touch window/canvas, so they load only in the browser.
const PdfReader = dynamic(() => import('@/components/PdfReader'), { ssr: false });
const EpubReader = dynamic(() => import('@/components/EpubReader'), { ssr: false });


export default function BookPage() {
  const id = Number(useParams<{ id: string }>().id);
  const router = useRouter();
  const visit=useVaultVisit(`books/${id}`);
  const me = useMe();
  const [book, setBook] = useState<Book | null | undefined>(undefined); // undefined = loading, null = not on this shelf
  const [token, setToken] = useState<string | null>(null);
  const [needsConnect, setNeedsConnect] = useState(false);
  const [missing, setMissing] = useState(false);
  const [epubData, setEpubData] = useState<ArrayBuffer | null>(null);
  // The copy stored on this device: undefined while checking, null when there is none.
  const [stored, setStored] = useState<ArrayBuffer | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [offlineBusy, setOfflineBusy] = useState(false);
  const [offlineSaved, setOfflineSaved] = useState(false);
  const [offlineNotice, setOfflineNotice] = useState<string | null>(null);
  const [finishFailed, setFinishFailed] = useState(false);
  const [finished, setFinished] = useState(false);
  const last = useRef<{ position: string; percent: number } | null>(null);
  const keepalive = useRef(false);
  const retriedAuth = useRef(false);
  const tokenRef = useRef<string | null>(null);
  tokenRef.current = token;
  const [downloadAttempt, setDownloadAttempt] = useState(0);
  // Progress saved on another device while this page was open, offered as "Go there".
  const [elsewhere, setElsewhere] = useState<NonNullable<Book['progress']> | null>(null);
  const movedAt = useRef(Date.now()); // when this device last moved in the book (or opened it)
  const [readerKey, setReaderKey] = useState(0); // a new key reopens the reader at startPosition

  useEffect(() => {
    // Snapshot the journal before OfflineSupport flushes it in parallel.
    const local=readPendingProgress(localStorage,id);
    fetchBooks()
      .then((books) => {
        const found = books.find((b) => b.id === id) ?? null;
        const recovered=found?newerLocalProgress(local,found.progress):null;
        if(recovered){last.current={position:recovered.position,percent:recovered.percent};movedAt.current=Date.parse(recovered.clientUpdatedAt);}
        setBook(found);
        setFinished(Boolean(found?.progress?.finished));
      })
      .catch(() => setError('Could not load this book.'));
  }, [id]);

  // MOBI and CBZ are converted to an EPUB here, then read like one. A book that can't be converted says why.
  const openAsEpub = useCallback((mimeType: string, title: string, data: ArrayBuffer) => {
    const format = formatOf(mimeType);
    const convert =
      format === 'mobi'
        ? import('@/lib/convert/mobi').then((m) => m.mobiToEpub(data, withoutExtension(title)))
        : format === 'cbz'
          ? import('@/lib/convert/cbz').then((m) => m.cbzToEpub(data, withoutExtension(title)))
          : Promise.resolve(data);
    convert.then(setEpubData).catch((e) => setError(e instanceof Error ? e.message : 'Could not open this book.'));
  }, []);

  const fileId = book?.driveFileId;
  useEffect(() => {
    if (!fileId) return;
    readOfflineBook(fileId)
      .catch(() => null)
      .then((data) => {
        setStored(data);
        setOfflineSaved(Boolean(data));
        if (data && book && readsAsEpub(book.mimeType)) openAsEpub(book.mimeType, book.title, data);
      });
  }, [fileId, book?.mimeType]);

  // On load and on renewals: without a popup (the server-kept login, if any). From the Connect button: may ask Google.
  const connect = useCallback(
    (interactive = false) => {
      if (!me) return;
      (interactive ? getDriveToken(me.email) : quietDriveToken(me.email).then((t) => t ?? Promise.reject(new DriveAuthError('not connected'))))
        .then((t) => {
          setToken(t);
          setNeedsConnect(false);
        })
        .catch(() => setNeedsConnect(true));
    },
    [me],
  );

  useEffect(() => {
    if (book && me && googleConfigured() && stored === null) connect();
  }, [book, me, connect, stored]);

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
    if (!book || !hasToken || !tokenRef.current || !readsAsEpub(book.mimeType)) return;
    let cancelled = false;
    downloadBook(book.driveFileId, tokenRef.current)
      .then((res) => res.arrayBuffer())
      .then((buf) => {
        if (!cancelled) openAsEpub(book.mimeType, book.title, buf);
      })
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

  // Full-file storage is explicit, even when the PDF reader only needed the first few byte ranges.
  const toggleOffline = async () => {
    if (!book || offlineBusy) return;
    setOfflineBusy(true);
    setOfflineNotice(null);
    try {
      if (offlineSaved) {
        await removeOfflineBook(book.driveFileId);
        setOfflineSaved(false);
        // Keep the already-open reader in memory until the page closes.
        setOfflineNotice('Offline copy removed. Your current reading session stays open.');
      } else {
        const currentToken = tokenRef.current ?? (me && (await quietDriveToken(me.email)));
        if (!currentToken) throw new Error('Connect Google Drive before downloading this book.');
        await saveOfflineBook(book.driveFileId, () => downloadBook(book.driveFileId, currentToken), book.id);
        setOfflineSaved(true);
        setOfflineNotice('Downloaded on this device. Open the library while online so it is available offline.');
      }
    } catch (e) {
      setOfflineNotice(e instanceof Error ? e.message : 'Could not change the offline copy.');
    } finally { setOfflineBusy(false); }
  };

  // Saves at most every 2 s while reading; the last position is flushed when leaving the page.
  const saver = useMemo(
    () =>
      debounce((position: string, percent: number, updatedAt:string) => {
        saveProgress(id, { position, percent }, keepalive.current,updatedAt).catch(() => {});
      }, 2000),
    [id],
  );

  useEffect(() => {
    const onHide = () => {
      keepalive.current = true;
      saver.flush();
    };
    const onVisibility=()=>{if(document.visibilityState==='hidden')onHide();else keepalive.current=false;};
    document.addEventListener('visibilitychange',onVisibility);
    window.addEventListener('pagehide', onHide);
    return () => {
      document.removeEventListener('visibilitychange',onVisibility);
      window.removeEventListener('pagehide', onHide);
      saver.flush();
    };
  }, [saver]);

  const onLocation = useCallback(
    (position: string, percent: number) => {
      if(!visit.ready||visit.active||isMarkFragment(location.hash))return;
      movedAt.current = Math.max(Date.now(),movedAt.current+1);
      setElsewhere(null);
      last.current = { position, percent };
      const updatedAt=new Date(movedAt.current).toISOString();
      queueProgress(localStorage,id,{position,percent:Math.min(1,Math.max(0,percent)),clientUpdatedAt:updatedAt});
      saver.call(position, percent,updatedAt);
    },
    [id,saver,visit.ready,visit.active],
  );

  const onMissing = useCallback(() => setMissing(true), []);

  // Back to this page (another app, tab or device was in use): did another device read on?
  useEffect(() => {
    const check = () => {
      if (document.visibilityState !== 'visible' || !navigator.onLine) return;
      fetchBooks()
        .then((books) => {
          const p = books.find((b) => b.id === id)?.progress ?? null;
          const mine = { position: last.current?.position ?? book?.progress?.position ?? null, since: movedAt.current };
          if (p && readElsewhere(p, mine)) setElsewhere(p);
        })
        .catch(() => {});
    };
    document.addEventListener('visibilitychange', check);
    window.addEventListener('online', check);
    return () => {
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('online', check);
    };
  }, [id, book?.progress?.position]);

  const goElsewhere = () => {
    if (!elsewhere) return;
    last.current = { position: elsewhere.position, percent: elsewhere.percent };
    movedAt.current = Date.now();
    setElsewhere(null);
    setReaderKey((k) => k + 1);
  };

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
    if (book) await removeOfflineBook(book.driveFileId).catch(() => {});
    router.push('/library');
  };

  // After a reconnect the reader remounts; it reopens where this session got to, not where the page was loaded.
  const startPosition = last.current?.position ?? book?.progress?.position ?? null;

  let body: React.ReactNode;
  if (error) body = <p className={styles.message}>{error}</p>;
  else if (book === undefined) body = <p className={styles.message}>Loading…</p>;
  else if (book === null) body = <p className={styles.message}>Book not found.</p>;
  else if (!googleConfigured() && !stored) body = <p className={styles.message}>Book library isn&apos;t set up yet.</p>;
  else if (stored === undefined) body = <p className={styles.message}>Opening…</p>;
  else if (stored && book.mimeType === 'application/pdf')
    body = (
      <PdfReader key={readerKey} bookId={id} title={book.title} fileId={book.driveFileId} token={null} data={stored} startPosition={startPosition} visitMark={visit.mark} onVisitResult={visit.report}
        onLocation={onLocation}
        onMissing={onMissing}
        onAuthError={onAuthError}
      />
    );
  else if (stored && readsAsEpub(book.mimeType) && !epubData) body = <p className={styles.message}>Opening…</p>;
  else if (epubData && readsAsEpub(book.mimeType)) body = <EpubReader key={readerKey} bookId={id} title={book.title} data={epubData} startPosition={startPosition} visitMark={visit.mark} onVisitResult={visit.report} onLocation={onLocation} />;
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
        <button className={styles.action} onClick={() => connect(true)}>
          Connect Google Drive
        </button>
      </div>
    );
  else if (!token) body = <p className={styles.message}>Connecting to Google Drive…</p>;
  else if (book.mimeType === 'application/pdf')
    body = (
      <PdfReader key={readerKey} bookId={id} title={book.title} fileId={book.driveFileId} token={token} data={null} startPosition={startPosition} visitMark={visit.mark} onVisitResult={visit.report}
        onLocation={onLocation}
        onMissing={onMissing}
        onAuthError={onAuthError}
      />
    );
  else body = <p className={styles.message}>Downloading…</p>;

  return (
    <div className={`${styles.container} ${visit.active?styles.visitContainer:''}`}>
      <header className={styles.header}>
        <Link href="/library" className={styles.back}>
          ← Library
        </Link>
        <WorkspaceMenu compact/>
        <h1>{book ? withoutExtension(book.title) : ''}</h1>
        {book && !missing && (stored || (token && (book.mimeType === 'application/pdf' || epubData))) && (
          <button className={styles.finish} onClick={toggleOffline} disabled={offlineBusy} aria-label={offlineBusy?'Working':offlineSaved?'Remove download':'Download offline'} title="Keep a copy on this device (64 MB maximum)">
            <span className={styles.finishLong}>{offlineBusy ? 'Working…' : offlineSaved ? 'Remove download' : 'Download offline'}</span><span className={styles.finishShort} aria-hidden="true">{offlineBusy?'Working…':offlineSaved?'Offline ✓':'Offline'}</span>
          </button>
        )}
        {book && !missing && !visit.active && (
          <button className={styles.finish} onClick={markFinished} disabled={finished} aria-label={finished?'Finished':finishFailed?'Not saved — try again':'Mark as finished'}>
            <span className={styles.finishLong}>{finished ? 'Finished ✓' : finishFailed ? 'Not saved — try again' : 'Mark as finished'}</span><span className={styles.finishShort} aria-hidden="true">{finished?'Done ✓':finishFailed?'Retry':'Finish'}</span>
          </button>
        )}
      </header>
      {offlineNotice && <p className={styles.offlineNotice} role="status">{offlineNotice}</p>}
      {visit.active&&<VaultVisitBanner status={visit.status} retry={visit.retry}/>}
      {!visit.active && elsewhere && book && (
        <div className={styles.elsewhere} role="status">
          <span>
            {elsewhere.finished
              ? 'You finished this book on another device.'
              : `You got to ${progressLabel({ mimeType: book.mimeType, progress: elsewhere })} on another device.`}
          </span>
          <button onClick={goElsewhere}>Go there</button>
          <button onClick={() => setElsewhere(null)}>Stay here</button>
        </div>
      )}
      {visit.active?<div className={styles.visitBody}>{body}</div>:body}
    </div>
  );
}
