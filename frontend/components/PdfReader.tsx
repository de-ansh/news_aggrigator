'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { driveRefusal } from '@/lib/google';
import { openDrivePdf, openPdfBytes } from '@/lib/pdf';
import styles from './Reader.module.css';
import { tapSide } from '@/lib/tap';
import { defaultSpread, swipeTurn } from '@/lib/turns';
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

const SPREAD_KEY = 'reader.pdf.spread'; // '1' or '2' once the reader has chosen; otherwise by screen shape
const THEME_KEY = 'reader.epub.theme'; // one Light/Dark choice for EPUBs and PDFs
const ZOOMS = [1, 1.25, 1.5, 2, 3];
const KEEP_RENDERED = 8; // drawn pages kept for instant turns (this view, 2 ahead, 1 behind); each can take tens of MB
const DOUBLE_TAP_MS = 280;

export default function PdfReader({ bookId, fileId, token, data, startPosition, onLocation, onMissing, onAuthError }: Props) {
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [page, setPage] = useState(() => Math.max(1, Number(startPosition) || 1));
  const [spreadChoice, setSpreadChoice] = useState<'1' | '2' | null>(null);
  const [turning, setTurning] = useState(false); // the new page is still being drawn: the old one is dimmed
  const [chromeHidden, setChromeHidden] = useState(false);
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
  // One finger: a swipe (x, y, time); two fingers: a pinch (starting distance). Taps in the middle wait for a second tap.
  const touch = useRef<{ x: number; y: number; t: number; dx: number } | null>(null);
  const pinch = useRef<number | null>(null);
  const middleTap = useRef<number | null>(null);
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
    const saved = localStorage.getItem(SPREAD_KEY);
    if (saved === '1' || saved === '2') setSpreadChoice(saved);
  }, []);
  const [stageW, stageH] = stageSize.split('x').map(Number);
  const spread = spreadChoice ? spreadChoice === '2' : defaultSpread(stageW || 0, stageH || 0);
  const chooseSpread = () => {
    const next = spread ? '1' : '2';
    localStorage.setItem(SPREAD_KEY, next);
    setSpreadChoice(next);
  };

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
    if (!pdf || !stage || !stageSize) return;
    let cancelled = false;
    const per = spread ? 2 : 1;
    const view = (first: number) => (spread && first < pdf.numPages ? [first, first + 1] : [first]);
    const pages = view(page);
    setTurning(true);
    (async () => {
      const canvases = await Promise.all(pages.map((n) => draw(n, pages.length)));
      if (cancelled) return;
      stage.replaceChildren(...canvases);
      setTurning(false);
      if (zoom > 1) stage.scrollTo(0, 0);
      // Draw ahead (two views) and keep the one behind, so turning either way is instant.
      for (const first of [page + per, page + 2 * per, page - per])
        if (first >= 1 && first <= pdf.numPages) for (const n of view(first)) draw(n, view(first).length).catch(() => {});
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

  // Safari zooms the whole site on a pinch unless its gesture events are cancelled; the reader zooms the page instead.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const stop = (e: Event) => e.preventDefault();
    stage.addEventListener('gesturestart', stop);
    stage.addEventListener('gesturechange', stop);
    return () => {
      stage.removeEventListener('gesturestart', stop);
      stage.removeEventListener('gesturechange', stop);
    };
  }, []);

  // While a finger drags, the page follows it; it slides back if the drag doesn't turn.
  const shift = (px: number, animate: boolean) => {
    for (const c of Array.from(stageRef.current?.children ?? []) as HTMLElement[]) {
      c.style.transition = animate ? 'transform 0.18s ease-out' : 'none';
      c.style.transform = px ? `translateX(${px}px)` : '';
    }
  };
  const zoomBy = (steps: number) => setZoomIndex((z) => Math.min(ZOOMS.length - 1, Math.max(0, z + steps)));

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
          className={`${styles.stage} ${dark ? styles.dark : ''} ${zoom > 1 ? styles.zoomed : ''} ${turning ? styles.turning : ''}`}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            const side = zoom > 1 ? null : tapSide((e.clientX - r.left) / r.width);
            if (side) return go(side === 'next' ? step : -step);
            // The middle (or anywhere when zoomed): one tap shows or hides the toolbar, a double tap zooms.
            if (middleTap.current) {
              clearTimeout(middleTap.current);
              middleTap.current = null;
              return setZoomIndex((z) => (z === 0 ? ZOOMS.indexOf(2) : 0));
            }
            middleTap.current = window.setTimeout(() => {
              middleTap.current = null;
              setChromeHidden((h) => !h);
            }, DOUBLE_TAP_MS);
          }}
          onTouchStart={(e) => {
            if (e.touches.length === 2) {
              touch.current = null;
              shift(0, true);
              pinch.current = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
            } else if (e.touches.length === 1 && zoom === 1) {
              touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now(), dx: 0 };
            }
          }}
          onTouchMove={(e) => {
            const t = touch.current;
            if (!t || e.touches.length !== 1) return;
            const dx = e.touches[0].clientX - t.x;
            if (Math.abs(dx) > Math.abs(e.touches[0].clientY - t.y)) shift((t.dx = dx), false);
          }}
          onTouchEnd={(e) => {
            if (pinch.current !== null && e.touches.length < 2) {
              const a = e.changedTouches[0];
              const b = e.touches[0] ?? e.changedTouches[1];
              if (a && b) {
                const ratio = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / pinch.current;
                if (ratio > 1.15) zoomBy(ratio > 1.8 ? 2 : 1);
                else if (ratio < 0.87) zoomBy(ratio < 0.55 ? -2 : -1);
              }
              pinch.current = null;
              return;
            }
            const t = touch.current;
            touch.current = null;
            if (!t || e.touches.length) return;
            const end = e.changedTouches[0];
            const turn = swipeTurn({ dx: end.clientX - t.x, dy: end.clientY - t.y, ms: Date.now() - t.t, width: e.currentTarget.clientWidth });
            const atEnd = turn === 'next' ? page + step > (pdf?.numPages ?? 0) : turn === 'prev' && page === 1;
            if (turn && !atEnd) {
              e.preventDefault(); // no click (tap) after a swipe
              shift(0, false);
              go(turn === 'next' ? step : -step);
            } else shift(0, true);
          }}
        >
          {!pdf && <p className={styles.message}>Opening…</p>}
        </div>
        {pdf && (
          <div className={`${styles.footerBar} ${chromeHidden ? styles.chromeHidden : ''}`}>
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
            <button onClick={chooseSpread} aria-label={spread ? 'Show one page at a time' : 'Show two pages side by side'}>
              {spread ? '1 page' : '2 pages'}
            </button>
            <button onClick={() => zoomBy(-1)} disabled={zoomIndex === 0} aria-label="Zoom out">
              −
            </button>
            <button onClick={() => zoomBy(1)} disabled={zoomIndex === ZOOMS.length - 1} aria-label="Zoom in">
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
