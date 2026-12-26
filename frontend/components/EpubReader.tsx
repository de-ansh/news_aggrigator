'use client';

import { useEffect, useRef, useState } from 'react';
import type { Book as EpubBook, Rendition } from 'epubjs';
import styles from './Reader.module.css';

type Props = {
  data: ArrayBuffer;
  startPosition: string | null;
  onLocation: (position: string, percent: number) => void;
};

const SIZE_KEY = 'reader.epub.fontSize';
const THEME_KEY = 'reader.epub.theme';
const THEMES = {
  light: { body: { background: '#fafafa', color: '#1a1a1a' } },
  dark: { body: { background: '#1a1a1a', color: '#e8e8e8' } },
};

export default function EpubReader({ data, startPosition, onLocation }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const renditionRef = useRef<Rendition | null>(null);
  const [fontSize, setFontSize] = useState(100);
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [percent, setPercent] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const touchX = useRef(0);
  // Read once at mount: a later prop change must not reopen the book at an old position.
  const startRef = useRef(startPosition);
  // Only a page turn by the reader is saved, never the position the book was opened at (see PdfReader).
  const navigated = useRef(false);
  const fontSizeRef = useRef(fontSize);
  fontSizeRef.current = fontSize;
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const onLocationRef = useRef(onLocation);
  onLocationRef.current = onLocation;

  useEffect(() => {
    setFontSize(Number(localStorage.getItem(SIZE_KEY)) || 100);
    const saved = localStorage.getItem(THEME_KEY);
    setTheme(saved === 'dark' || saved === 'light' ? saved : window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let book: EpubBook | null = null;
    let cancelled = false;
    let onKey: ((e: KeyboardEvent) => void) | null = null;
    (async () => {
      const { default: ePub } = await import('epubjs');
      book = ePub(data);
      const rendition = book.renderTo(host, { width: '100%', height: '100%', flow: 'paginated', spread: 'auto' });
      renditionRef.current = rendition;
      rendition.themes.register('light', THEMES.light);
      rendition.themes.register('dark', THEMES.dark);
      rendition.themes.select(themeRef.current); // saved theme and size apply from the first page
      rendition.themes.fontSize(`${fontSizeRef.current}%`);

      let locationsReady = false;
      let current: string | null = null;
      let lastReported: string | null = null; // a re-layout (e.g. resize) re-fires 'relocated' at the same spot
      const report = () => {
        if (!current || !locationsReady || !book) return;
        const pct = book.locations.percentageFromCfi(current);
        setPercent(pct);
        if (navigated.current && current !== lastReported) {
          lastReported = current;
          onLocationRef.current(current, pct);
        }
      };
      rendition.on('relocated', (location: { start: { cfi: string } }) => {
        current = location.start.cfi;
        report();
      });
      onKey = (e: KeyboardEvent) => {
        if (e.key === 'ArrowRight' || e.key === 'PageDown') turn('next');
        if (e.key === 'ArrowLeft' || e.key === 'PageUp') turn('prev');
      };
      rendition.on('keyup', onKey); // key presses inside the book's iframe
      window.addEventListener('keyup', onKey);

      try {
        await rendition.display(startRef.current || undefined);
      } catch {
        await rendition.display(); // a saved position from an older edition of the file: start at the beginning
      }
      // Percentages need generated locations; that can take a few seconds on a long book, so it runs after first display.
      await book.locations.generate(1600);
      if (cancelled) return;
      locationsReady = true;
      report();
    })().catch(() => !cancelled && setError('Could not open this EPUB.'));
    return () => {
      cancelled = true;
      if (onKey) window.removeEventListener('keyup', onKey);
      book?.destroy();
      renditionRef.current = null;
    };
  }, [data]);

  useEffect(() => {
    renditionRef.current?.themes.fontSize(`${fontSize}%`);
    localStorage.setItem(SIZE_KEY, String(fontSize));
  }, [fontSize]);

  useEffect(() => {
    renditionRef.current?.themes.select(theme);
    localStorage.setItem(THEME_KEY, theme);
  }, [theme]);

  if (error) return <p className={styles.message}>{error}</p>;

  function turn(direction: 'next' | 'prev') {
    navigated.current = true;
    if (direction === 'next') renditionRef.current?.next();
    else renditionRef.current?.prev();
  }

  return (
    <div className={styles.reader}>
      <div className={styles.controls}>
        <button onClick={() => setFontSize((s) => Math.max(80, s - 10))} aria-label="Smaller text">
          A−
        </button>
        <button onClick={() => setFontSize((s) => Math.min(200, s + 10))} aria-label="Larger text">
          A+
        </button>
        <button onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}>{theme === 'dark' ? 'Light' : 'Dark'}</button>
        <button onClick={() => turn('prev')} aria-label="Previous page">
          ←
        </button>
        <button onClick={() => turn('next')} aria-label="Next page">
          →
        </button>
      </div>
      <div
        ref={hostRef}
        className={styles.epub}
        onTouchStart={(e) => (touchX.current = e.touches[0].clientX)}
        onTouchEnd={(e) => {
          const dx = e.changedTouches[0].clientX - touchX.current;
          if (Math.abs(dx) > 50) turn(dx < 0 ? 'next' : 'prev');
        }}
      />
      <div className={styles.footer}>{percent === null ? 'Preparing…' : `${Math.round(percent * 100)}%`}</div>
    </div>
  );
}
