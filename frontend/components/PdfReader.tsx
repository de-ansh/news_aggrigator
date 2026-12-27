'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { driveRefusal } from '@/lib/google';
import { openDrivePdf, openPdfBytes } from '@/lib/pdf';
import styles from './Reader.module.css';
import { tapSide } from '@/lib/tap';
import { ContentsEntry, flattenContents } from '@/lib/contents';
import { Contents, Scrubber, useContentsPanel } from './Contents';
import { Marks } from './Marks';
import { useMarks } from '@/lib/useMarks';

type Dest = string | unknown[];

type Props = {
  bookId: number;
  fileId: string;
  /** Read from Drive with this token, or, when the book is stored on this device, from `data`. */
  token: string | null;
  data: ArrayBuffer | null;
  startPosition: string | null;
  onLocation: (position: string, percent: number) => void;
  onMissing: () => void;
  onAuthError: () => void;
};

const SPREAD_MIN_WIDTH = 1100;
const THEME_KEY = 'reader.epub.theme'; // one Light/Dark choice for EPUBs and PDFs
const ZOOMS = [1, 1.25, 1.5, 2, 3];
const KEEP_RENDERED = 6; // drawn pages kept for instant turns; each can take tens of MB

export default function PdfReader({ bookId, fileId, token, data, startPosition, onLocation, onMissing, onAuthError }: Props) {
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [page, setPage] = useState(() => Math.max(1, Number(startPosition) || 1));
  const [spread, setSpread] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dark, setDark] = useState(false);
  const [zoomIndex, setZoomIndex] = useState(0);
  const zoom = ZOOMS[zoomIndex];
  const rendered = useRef(new Map<string, Promise<HTMLCanvasElement>>());
  const { marks, add, setNote, remove, problem } = useMarks(bookId);
  const [showMarks, setShowMarks] = useState(false);
  const [outline, setOutline] = useState<ContentsEntry<Dest>[]>([]);
  const panel = useContentsPanel();
  const [outlinePages, setOutlinePages] = useState<(number | null)[]>([]);
  const [stageSize, setStageSize] = useState('');
  const stageRef = useRef<HTMLDivElement>(null);
  const touchX = useRef<number | null>(null);
  // Saved only when the page actually changes. Re-reporting the same page (on open, or when a token renewal reloads
  // the document in a tab left open) would send an old position with a fresh time and roll back another device.
  const reported = useRef(String(page));

  // Open the document from Drive. disableAutoFetch + range chunks: only the pages being read are downloaded.
  useEffect(() => {
    let cancelled = false;
    let task: { destroy: () => Promise<void> } | null = null;
    (async () => {
      try {
        const loading = data
          ? await openPdfBytes(data)
          : await openDrivePdf(fileId, token ?? '', (status) => {
              // A page's bytes failed to arrive: an expired token reconnects (and reopens); anything else is shown.
              if (cancelled) return;
              if (status === 401) onAuthError();
              else setError('Could not load this page from Google Drive. Try again in a minute.');
            });
        task = loading;
        const doc = await loading.promise;
        if (cancelled) return;
        setPdf(doc);
        setPage((p) => Math.min(p, doc.numPages));
        doc
          .getOutline()
          .then((items) => !cancelled && setOutline(flattenContents(items ?? [], (n) => n.title, (n) => n.items, (n) => n.dest as Dest | null)))
          .catch(() => {});
      } catch (e) {
        if (cancelled) return;
        const status = (e as { status?: number }).status;
        if (status === 401) onAuthError();
        else if (status === 404) onMissing();
        else if (status === 403) {
          // A 403 is either rate limiting or a file the app can no longer open; ask Drive which.
          const why = await driveRefusal(fileId, token ?? '').catch(() => 'busy' as const);
          if (cancelled) return;
          if (why === 'missing') onMissing();
          else if (why === 'auth') onAuthError();
          else setError('Google Drive is busy right now. Try again in a minute.');
        }
        else setError('Could not open this PDF.');
      }
    })();
    return () => {
      cancelled = true;
      task?.destroy();
    };
  }, [fileId, token, data, onMissing, onAuthError]);

  useEffect(() => {
    const saved = localStorage.getItem(THEME_KEY);
    setDark(saved ? saved === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches);
  }, []);

  useEffect(() => {
    const check = () => setSpread(window.innerWidth >= SPREAD_MIN_WIDTH);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  useEffect(() => {
    rendered.current.clear();
  }, [pdf]);

  // Draw page n fitted to the stage (perRow pages side by side), at the current zoom. Drawings are kept by size, so a
  // page drawn ahead, or one just left, shows instantly.
  const draw = useCallback(
    (n: number, perRow: number): Promise<HTMLCanvasElement> => {
      const stage = stageRef.current;
      if (!pdf || !stage) return Promise.reject(new Error('not ready'));
      const key = `${n}:${perRow}:${stage.clientWidth}x${stage.clientHeight}:${zoom}`;
      const cache = rendered.current;
      let canvas = cache.get(key);
      if (canvas) cache.delete(key); // re-added below as the most recent
      else
        canvas = (async () => {
          const p = await pdf.getPage(n);
          const base = p.getViewport({ scale: 1 });
          const fit = Math.min((stage.clientWidth / perRow - 16) / base.width, (stage.clientHeight - 16) / base.height);
          const dpr = window.devicePixelRatio || 1;
          const viewport = p.getViewport({ scale: fit * zoom * dpr });
          const c = document.createElement('canvas');
          c.width = viewport.width;
          c.height = viewport.height;
          c.style.width = `${viewport.width / dpr}px`;
          c.style.height = `${viewport.height / dpr}px`;
          await p.render({ canvas: c, viewport }).promise;
          return c;
        })();
      cache.set(key, canvas);
      canvas.catch(() => cache.get(key) === canvas && cache.delete(key));
      while (cache.size > KEEP_RENDERED) cache.delete(cache.keys().next().value!);
      return canvas;
    },
    [pdf, zoom],
  );

  // Render the current page (and the next one in a two-page spread), then draw the following view ahead of time.
  useEffect(() => {
    const stage = stageRef.current;
    if (!pdf || !stage) return;
    let cancelled = false;
    const view = (first: number) => (spread && first < pdf.numPages ? [first, first + 1] : [first]);
    const pages = view(page);
    (async () => {
      const canvases = await Promise.all(pages.map((n) => draw(n, pages.length)));
      if (cancelled) return;
      stage.replaceChildren(...canvases);
      if (zoom > 1) stage.scrollTo(0, 0);
      const next = page + pages.length;
      if (next <= pdf.numPages) for (const n of view(next)) draw(n, view(next).length).catch(() => {});
    })().catch((e) => {
      if (cancelled) return;
      if ((e as { status?: number }).status === 401) onAuthError(); // token expired while loading pages
      else setError('Could not render this page.');
    });
    if (String(page) !== reported.current) {
      reported.current = String(page);
      onLocation(String(page), pages[pages.length - 1] / pdf.numPages);
    }
    return () => {
      cancelled = true;
    };
  }, [pdf, page, spread, zoom, draw, stageSize, onLocation, onAuthError]);

  const step = spread ? 2 : 1;
  const go = useCallback(
    (delta: number) => setPage((p) => (pdf ? Math.min(pdf.numPages, Math.max(1, p + delta)) : p)),
    [pdf],
  );

  // An outline entry points at a named or explicit destination; only its page matters here.
  const pageOfDest = useCallback(
    async (dest: Dest): Promise<number | null> => {
      if (!pdf) return null;
      const explicit = typeof dest === 'string' ? await pdf.getDestination(dest) : dest;
      const ref = explicit?.[0];
      if (ref == null) return null;
      const index = typeof ref === 'number' ? ref : await pdf.getPageIndex(ref as Parameters<PDFDocumentProxy['getPageIndex']>[0]);
      return index + 1;
    },
    [pdf],
  );
  const openDest = useCallback(async (dest: Dest) => {
    const p = await pageOfDest(dest);
    if (p) setPage(p);
  }, [pageOfDest]);

  // Each outline entry's page, so the contents can mark the section being read.
  useEffect(() => {
    let cancelled = false;
    Promise.all(outline.map((e) => pageOfDest(e.target).catch(() => null))).then((pages) => !cancelled && setOutlinePages(pages));
    return () => {
      cancelled = true;
    };
  }, [outline, pageOfDest]);
  const activeSection = outlinePages.reduce<number>((best, p, i) => (p !== null && p <= page && (best < 0 || p >= (outlinePages[best] ?? 0)) ? i : best), -1);

  // Re-fit the page when the stage changes size (contents shown or hidden, window resized).
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const ro = new ResizeObserver(() => setStageSize(`${stage.clientWidth}x${stage.clientHeight}`));
    ro.observe(stage);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') go(step);
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') go(-step);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, step]);

  // PDF pages are drawn as images here (no text layer), so marks are page bookmarks, each with an optional note.
  const onScreen = useMemo(() => (spread && pdf && page < pdf.numPages ? [page, page + 1] : [page]), [spread, pdf, page]);
  const bookmarksHere = marks.filter((m) => m.kind === 'bookmark' && onScreen.includes(Number(m.position)));
  const sortedMarks = useMemo(() => [...marks].sort((a, b) => Number(a.position) - Number(b.position)), [marks]);
  const toggleBookmark = async () => {
    if (bookmarksHere.length) for (const m of bookmarksHere) await remove(m.id);
    else await add({ kind: 'bookmark', position: String(page), excerpt: `Page ${page}` });
  };

  if (error) return <p className={styles.message}>{error}</p>;

  return (
    <div className={styles.layout}>
      {panel.docked && outline.length > 0 && (
        <Contents docked entries={outline} onPick={(d) => void openDest(d).catch(() => {})} onClose={panel.toggle} activeIndex={activeSection} />
      )}
      <div className={styles.reader}>
        <div
          ref={stageRef}
          className={`${styles.stage} ${dark ? styles.dark : ''} ${zoom > 1 ? styles.zoomed : ''}`}
          onClick={(e) => {
            if (zoom > 1) return;
            const r = e.currentTarget.getBoundingClientRect();
            const side = tapSide((e.clientX - r.left) / r.width);
            if (side) go(side === 'next' ? step : -step);
          }}
          onTouchStart={(e) => (touchX.current = e.touches[0].clientX)}
          onTouchEnd={(e) => {
            if (touchX.current === null || zoom > 1) return;
            const dx = e.changedTouches[0].clientX - touchX.current;
            if (Math.abs(dx) > 50) go(dx < 0 ? step : -step);
            touchX.current = null;
          }}
        >
          {!pdf && <p className={styles.message}>Opening…</p>}
        </div>
        {pdf && (
          <div className={styles.footerBar}>
            {outline.length > 0 && (
              <button onClick={panel.toggle} aria-pressed={panel.docked}>
                Contents
              </button>
            )}
            <Scrubber
              value={page}
              min={1}
              max={pdf.numPages}
              label="Page"
              format={(v) => `Page ${v}${spread && v < pdf.numPages ? `–${v + 1}` : ''} of ${pdf.numPages}`}
              onJump={setPage}
            />
            <button onClick={() => setZoomIndex((z) => Math.max(0, z - 1))} disabled={zoomIndex === 0} aria-label="Zoom out">
              −
            </button>
            <button onClick={() => setZoomIndex((z) => Math.min(ZOOMS.length - 1, z + 1))} disabled={zoomIndex === ZOOMS.length - 1} aria-label="Zoom in">
              +
            </button>
            <button
              onClick={() => {
                localStorage.setItem(THEME_KEY, dark ? 'light' : 'dark');
                setDark(!dark);
              }}
            >
              {dark ? 'Light' : 'Dark'}
            </button>
            <button onClick={toggleBookmark} aria-pressed={bookmarksHere.length > 0} aria-label="Bookmark this page">
              🔖
            </button>
            <button onClick={() => setShowMarks(true)}>Notes</button>
          </div>
        )}
        {showMarks && (
          <Marks
            marks={sortedMarks}
            onGo={(m) => setPage(Math.min(pdf?.numPages ?? 1, Math.max(1, Number(m.position))))}
            onSetNote={setNote}
            onRemove={remove}
            onClose={() => setShowMarks(false)}
          />
        )}
        {problem && (
          <div className={styles.toast} role="status">
            {problem}
          </div>
        )}
        {panel.overlay && (
          <Contents entries={outline} onPick={(d) => void openDest(d).catch(() => {})} onClose={panel.closeOverlay} activeIndex={activeSection} />
        )}
      </div>
    </div>
  );
}
