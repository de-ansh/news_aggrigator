'use client';

import { useEffect, useRef, useState } from 'react';
import { useDialog } from './useDialog';
import { LookUpResult, lookUp } from '@/lib/api';
import styles from './Reader.module.css';

/** The meaning of a selected word or name: dictionary definitions and a Wikipedia summary. */
export function LookUp({ text, onClose }: { text: string; onClose: () => void }) {
  const [result, setResult] = useState<LookUpResult | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    setResult(null);
    setFailed(false);
    lookUp(text)
      .then((r) => live && setResult(r))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [text]);

  const panel = useRef<HTMLElement>(null);
  useDialog(panel);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation(); // closes this panel only, not the article or book behind it
      onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const nothing = result && !result.meanings.length && !result.wiki;
  return (
    <div className={styles.contentsBackdrop} onClick={onClose}>
      <aside ref={panel} role="dialog" aria-modal="true" aria-labelledby="look-up-title" className={`${styles.contents} ${styles.lookUp}`} onClick={(e) => e.stopPropagation()}>
        <div className={styles.contentsHeader}>
          <h2 id="look-up-title">{text}</h2>
          <button onClick={onClose} aria-label="Close look up">
            ✕
          </button>
        </div>
        <p className={styles.srOnly} role="status">
          {failed ? 'Couldn’t look that up.' : result ? (nothing ? 'Nothing found.' : 'Meaning found.') : 'Looking up…'}
        </p>
        <div className={styles.lookUpBody}>
          {!result && !failed && <p className={styles.lookUpMuted}>Looking up…</p>}
          {failed && <p className={styles.lookUpMuted}>Couldn&rsquo;t look that up. Check your connection and try again.</p>}
          {nothing && <p className={styles.lookUpMuted}>No definition or Wikipedia article found.</p>}
          {result?.phonetic && <p className={styles.lookUpMuted}>{result.phonetic}</p>}
          {result?.meanings.map((m) => (
            <section key={m.partOfSpeech}>
              {m.partOfSpeech && <h3>{m.partOfSpeech}</h3>}
              <ol>
                {m.definitions.map((d) => (
                  <li key={d}>{d}</li>
                ))}
              </ol>
            </section>
          ))}
          {result?.wiki && (
            <section>
              <h3>Wikipedia: {result.wiki.title}</h3>
              <p>{result.wiki.extract}</p>
              <a href={result.wiki.url} target="_blank" rel="noopener noreferrer">
                Read on Wikipedia ↗
              </a>
            </section>
          )}
        </div>
      </aside>
    </div>
  );
}
