'use client';

import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { readReflowStream, type ReflowResult } from '@/lib/pdf-reflow';
import styles from './PdfReflowPage.module.css';

const SIZES = [17, 19, 21, 24, 28];
type LoadingResult = ReflowResult | { kind: 'loading' | 'failed' };

type Props = {
  pdf: PDFDocumentProxy;
  page: number;
  dark: boolean;
  sizeIndex: number;
  setSizeIndex: (index: number) => void;
  wide: boolean;
  setWide: (wide: boolean) => void;
  onPage: (page: number) => void;
  onOriginal: () => void;
  onAuthError: () => void;
};

export default function PdfReflowPage({ pdf, page, dark, sizeIndex, setSizeIndex, wide, setWide, onPage, onOriginal, onAuthError }: Props) {
  const [loaded, setLoaded] = useState<{ page: number; pdf: PDFDocumentProxy; result: LoadingResult } | null>(null);
  const result: LoadingResult = loaded?.page === page && loaded.pdf === pdf ? loaded.result : { kind: 'loading' };
  const region = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const publish = (result: LoadingResult) => { if (active) setLoaded({ page, pdf, result }); };
    // Don't hold forever if a damaged PDF or inaccessible Drive range stalls.
    const timeout = window.setTimeout(() => { publish({ kind: 'failed' }); controller.abort(); }, 12_000);
    region.current?.scrollTo(0, 0);
    (async () => {
      const source = await pdf.getPage(page);
      if (controller.signal.aborted) return;
      const result = await readReflowStream(source.streamTextContent(), controller.signal);
      if (!controller.signal.aborted) publish(result);
    })().catch((error) => {
      if (controller.signal.aborted) return;
      if ((error as { status?: number }).status === 401) onAuthError();
      publish({ kind: 'failed' });
    }).finally(() => clearTimeout(timeout));
    return () => { active = false; clearTimeout(timeout); controller.abort(); };
  }, [pdf, page, onAuthError]);

  const turnTo = (next: number) => {
    region.current?.focus({ preventScroll: true });
    onPage(next);
  };
  return (
    <section className={`${styles.view} ${dark ? styles.dark : ''}`} aria-label="PDF reading view">
      <header className={styles.tools}>
        <div className={styles.caption}>
          <strong>Text view</strong>
          <span aria-live="polite">Page {page} of {pdf.numPages}</span>
        </div>
        <div className={styles.adjustments} role="group" aria-label="Reading text settings">
          <button type="button" aria-label="Decrease text size" disabled={sizeIndex === 0} onClick={() => setSizeIndex(sizeIndex - 1)}>A−</button>
          <button type="button" aria-label="Increase text size" disabled={sizeIndex === SIZES.length - 1} onClick={() => setSizeIndex(sizeIndex + 1)}>A+</button>
          <button type="button" aria-pressed={wide} onClick={() => setWide(!wide)}>{wide ? 'Narrower' : 'Wider'}</button>
        </div>
      </header>
      <div ref={region} className={styles.scroll} tabIndex={0} role="region" aria-label="Reflowed page text">
        <div className={styles.measure} style={{ maxWidth: wide ? '70ch' : '48ch', fontSize: SIZES[sizeIndex] }}>
          {result.kind === 'ready' ? (
            <>
              <p className={styles.note}>Text only. Use the original PDF for diagrams, tables and highlights.</p>
              <article aria-label={`Text from page ${page}`} className={styles.prose}>
                {result.paragraphs.map((paragraph, index) => <p key={index} dir="auto">{paragraph}</p>)}
              </article>
            </>
          ) : (
            <div className={styles.notice}>
              <p role="status">{{
                loading: 'Preparing page text…',
                empty: 'This page has little or no usable text. It may be scanned or image-only.',
                complex: 'This page has a complex layout. The original PDF is more reliable for columns, tables and rotated text.',
                limit: 'This page has too much text to reflow safely.',
                failed: 'Could not prepare this page as text. You can still use the original PDF.',
              }[result.kind]}</p>
              {result.kind !== 'loading' && <button type="button" onClick={onOriginal}>Open original page</button>}
            </div>
          )}
          <nav className={styles.pageNav} aria-label="Text view page navigation">
            <button type="button" disabled={page === 1} onClick={() => turnTo(page - 1)}>← Previous page</button>
            <button type="button" disabled={page === pdf.numPages} onClick={() => turnTo(page + 1)}>Next page →</button>
          </nav>
        </div>
      </div>
    </section>
  );
}
