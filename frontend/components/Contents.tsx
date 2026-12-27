'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ContentsEntry } from '@/lib/contents';
import styles from './Reader.module.css';

const DOCK_KEY = 'reader.contentsDock';
const WIDE = '(min-width: 1000px)';

/**
 * Where the contents show: on wide screens docked beside the book (open unless the reader hid it, remembered),
 * on narrower ones as a panel over the book, opened by the Contents button.
 */
export function useContentsPanel() {
  const [wide, setWide] = useState(false);
  const [docked, setDocked] = useState(true);
  const [overlay, setOverlay] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(WIDE);
    const update = () => setWide(mq.matches);
    update();
    setDocked(localStorage.getItem(DOCK_KEY) !== 'hidden');
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);
  const toggle = useCallback(() => {
    if (!wide) return setOverlay((o) => !o);
    setDocked((d) => {
      localStorage.setItem(DOCK_KEY, d ? 'hidden' : 'shown');
      return !d;
    });
  }, [wide]);
  const closeOverlay = useCallback(() => setOverlay(false), []);
  return { docked: wide && docked, overlay: !wide && overlay, toggle, closeOverlay };
}

type ContentsProps<T> = {
  entries: ContentsEntry<T>[];
  onPick: (target: T) => void;
  onClose: () => void;
  /** Beside the book: stays open after a pick. Otherwise a panel over the book. */
  docked?: boolean;
  /** The entry the reader is in, marked and kept in view. */
  activeIndex?: number;
};

/** The book's chapter list; picking a chapter jumps there. */
export function Contents<T>({ entries, onPick, onClose, docked = false, activeIndex = -1 }: ContentsProps<T>) {
  const activeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (docked) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, docked]);
  // A block body: Chrome's scrollIntoView now returns a promise, and React would call it as the effect's cleanup.
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  const list = (
    <ol>
      {entries.map((e, i) => (
        <li key={i}>
          <button
            ref={i === activeIndex ? activeRef : undefined}
            aria-current={i === activeIndex ? 'true' : undefined}
            style={{ paddingLeft: `${0.75 + e.depth}rem` }}
            onClick={() => (onPick(e.target), docked || onClose())}
          >
            {e.label}
          </button>
        </li>
      ))}
    </ol>
  );

  if (docked)
    return (
      <nav className={styles.contentsDock} aria-label="Contents">
        <div className={styles.contentsHeader}>
          <h2>Contents</h2>
          <button onClick={onClose} aria-label="Hide contents">
            ✕
          </button>
        </div>
        {list}
      </nav>
    );

  return (
    <div className={styles.contentsBackdrop} onClick={onClose}>
      <nav className={styles.contents} aria-label="Contents" onClick={(e) => e.stopPropagation()}>
        <div className={styles.contentsHeader}>
          <h2>Contents</h2>
          <button onClick={onClose} aria-label="Close contents">
            ✕
          </button>
        </div>
        {list}
      </nav>
    </div>
  );
}

/** A slider across the whole book. Dragging only previews the label; the jump happens on release. */
export function Scrubber(props: { value: number; min: number; max: number; label: string; format: (v: number) => string; onJump: (v: number) => void }) {
  const { value, min, max, label, format, onJump } = props;
  const [draft, setDraft] = useState<number | null>(null);
  const draftRef = useRef<number | null>(null);
  const commit = () => {
    const d = draftRef.current;
    draftRef.current = null; // release fires as pointer, touch and key events: jump once
    setDraft(null);
    if (d !== null && d !== value) onJump(d);
  };
  const shown = draft ?? value;
  return (
    <div className={styles.scrubber}>
      <input
        type="range"
        min={min}
        max={max}
        value={shown}
        aria-label={label}
        aria-valuetext={format(shown)}
        onChange={(e) => setDraft((draftRef.current = Number(e.target.value)))}
        onPointerUp={commit}
        onTouchEnd={commit}
        onKeyUp={commit}
        onBlur={commit}
      />
      <span>{format(shown)}</span>
    </div>
  );
}
