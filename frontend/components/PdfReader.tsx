'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { driveRefusal } from '@/lib/google';
import { openDrivePdf, openPdfBytes } from '@/lib/pdf';
import styles from './Reader.module.css';
import { tapSide } from '@/lib/tap';

type Props = {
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

export default function PdfReader({ fileId, token, data, startPosition, onLocation, onMissing, onAuthError }: Props) {
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [page, setPage] = useState(() => Math.max(1, Number(startPosition) || 1));
  const [spread, setSpread] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
        const loading = data ? await openPdfBytes(data) : await openDrivePdf(fileId, token ?? '');
        task = loading;
        const doc = await loading.promise;
        if (cancelled) return;
        setPdf(doc);
        setPage((p) => Math.min(p, doc.numPages));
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
    const check = () => setSpread(window.innerWidth >= SPREAD_MIN_WIDTH);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  // Render the current page (and the next one in a two-page spread), fit to the stage.
  useEffect(() => {
    const stage = stageRef.current;
    if (!pdf || !stage) return;
    let cancelled = false;
    const pages = spread && page < pdf.numPages ? [page, page + 1] : [page];
    (async () => {
      const canvases: HTMLCanvasElement[] = [];
      for (const n of pages) {
        const p = await pdf.getPage(n);
        const base = p.getViewport({ scale: 1 });
        const fit = Math.min((stage.clientWidth / pages.length - 16) / base.width, (stage.clientHeight - 16) / base.height);
        const dpr = window.devicePixelRatio || 1;
        const viewport = p.getViewport({ scale: fit * dpr });
        const canvas = document.createElement('canvas');
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        canvas.style.width = `${viewport.width / dpr}px`;
        canvas.style.height = `${viewport.height / dpr}px`;
        await p.render({ canvas, viewport }).promise;
        canvases.push(canvas);
      }
      if (!cancelled) stage.replaceChildren(...canvases);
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
  }, [pdf, page, spread, onLocation, onAuthError]);

  const step = spread ? 2 : 1;
  const go = useCallback(
    (delta: number) => setPage((p) => (pdf ? Math.min(pdf.numPages, Math.max(1, p + delta)) : p)),
    [pdf],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') go(step);
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') go(-step);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, step]);

  if (error) return <p className={styles.message}>{error}</p>;

  return (
    <div className={styles.reader}>
      <div
        ref={stageRef}
        className={styles.stage}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const side = tapSide((e.clientX - r.left) / r.width);
          if (side) go(side === 'next' ? step : -step);
        }}
        onTouchStart={(e) => (touchX.current = e.touches[0].clientX)}
        onTouchEnd={(e) => {
          if (touchX.current === null) return;
          const dx = e.changedTouches[0].clientX - touchX.current;
          if (Math.abs(dx) > 50) go(dx < 0 ? step : -step);
          touchX.current = null;
        }}
      >
        {!pdf && <p className={styles.message}>Opening…</p>}
      </div>
      {pdf && (
        <div className={styles.footer}>
          Page {page}
          {spread && page < pdf.numPages ? `–${page + 1}` : ''} of {pdf.numPages} · {Math.round((page / pdf.numPages) * 100)}%
        </div>
      )}
    </div>
  );
}
