'use client';

import { useEffect, useRef, useState } from 'react';
import type { ContentsEntry } from '@/lib/contents';
import styles from './Reader.module.css';

/** The book's chapter list as a panel; picking a chapter jumps there. */
export function Contents<T>({ entries, onPick, onClose }: { entries: ContentsEntry<T>[]; onPick: (target: T) => void; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className={styles.contentsBackdrop} onClick={onClose}>
      <nav className={styles.contents} aria-label="Contents" onClick={(e) => e.stopPropagation()}>
        <div className={styles.contentsHeader}>
          <h2>Contents</h2>
          <button onClick={onClose} aria-label="Close contents">
            ✕
          </button>
        </div>
        <ol>
          {entries.map((e, i) => (
            <li key={i}>
              <button style={{ paddingLeft: `${0.75 + e.depth}rem` }} onClick={() => (onPick(e.target), onClose())}>
                {e.label}
              </button>
            </li>
          ))}
        </ol>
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
