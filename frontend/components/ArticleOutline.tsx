'use client';

import { useEffect, useRef } from 'react';
import { useDialog } from './useDialog';
import styles from './Reader.module.css';

export type ArticleOutlineEntry = { index: number; label: string; depth: number };

/** The displayed article's original headings, never generated or sent to a model. */
export function ArticleOutline({ entries, onPick, onClose }: { entries: ArticleOutlineEntry[]; onPick: (index: number) => void; onClose: () => void }) {
  const panel = useRef<HTMLElement>(null);
  useDialog(panel);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return <div className={styles.contentsBackdrop} onClick={onClose}>
    <aside ref={panel} className={styles.contents} role="dialog" aria-modal="true" aria-labelledby="article-outline-title" onClick={e=>e.stopPropagation()}>
      <div className={styles.contentsHeader}>
        <h2 id="article-outline-title">In this article</h2>
        <button type="button" onClick={onClose} aria-label="Close contents">✕</button>
      </div>
      <ol>{entries.map(entry=><li key={entry.index}><button type="button" style={{paddingLeft:`${1+entry.depth*.7}rem`}} onClick={()=>onPick(entry.index)}>{entry.label}</button></li>)}</ol>
    </aside>
  </div>;
}
