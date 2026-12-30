'use client';

import { useEffect, useRef, useState } from 'react';
import { useDialog } from './useDialog';
import { Explanation, explainArticle, explainPassage } from '@/lib/api';
import styles from './Reader.module.css';

const ASK_EVERY_MS = 4000;
const ASK_TIMES = 10; // each ask waits up to 20 s on the server, then 4 s here: about 4 minutes in all

/** Help to understand an article (or a selected passage), from the server's private models. */
export function Explain({ articleId, passage, onClose, onLookUp }: { articleId: number; passage?: string; onClose: () => void; onLookUp: (term: string) => void }) {
  const [result, setResult] = useState<Explanation | { simpler: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setResult(null);
    setProblem(null);
    // The server answers "pending" while its models work (requests can't wait past 30 s): ask again until ready.
    (async () => {
      for (let tries = 0; tries < ASK_TIMES && live; tries++) {
        const r = await (passage ? explainPassage(articleId, passage) : explainArticle(articleId));
        if (!('pending' in r)) return live && setResult(r);
        await new Promise((done) => setTimeout(done, ASK_EVERY_MS));
      }
      if (live) setProblem('This is taking longer than usual. Close the panel and try again in a few minutes.');
    })().catch((e: Error) => live && setProblem(e.message));
    return () => {
      live = false;
    };
  }, [articleId, passage]);

  const panel = useRef<HTMLElement>(null);
  useDialog(panel);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation(); // closes this panel only, not the article behind it
      onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className={styles.contentsBackdrop} onClick={onClose}>
      <aside ref={panel} role="dialog" aria-modal="true" aria-labelledby="explain-title" className={`${styles.contents} ${styles.lookUp}`} onClick={(e) => e.stopPropagation()}>
        <div className={styles.contentsHeader}>
          <h2 id="explain-title">{passage ? 'In simpler words' : 'Explain'}</h2>
          <button onClick={onClose} aria-label="Close explain">
            ✕
          </button>
        </div>
        <p className={styles.srOnly} role="status">
          {problem ?? (result ? 'Explanation ready.' : 'Explaining…')}
        </p>
        <div className={styles.lookUpBody}>
          {!result && !problem && <p className={styles.lookUpMuted}>Thinking it over… the private models on your server can take a minute or two. You can keep reading: close this and open it again later.</p>}
          {problem && <p className={styles.lookUpMuted}>{problem}</p>}
          {result && 'simpler' in result && (
            <>
              <p>{result.simpler}</p>
              <p className={styles.lookUpMuted}>Written by a small private model: check the article for anything important.</p>
            </>
          )}
          {result && 'mainPoint' in result && (
            <>
              {result.plain && (
                <section>
                  <h3>In plain words</h3>
                  <p>{result.plain}</p>
                  <p className={styles.lookUpMuted}>Written by a small private model: check the article for anything important.</p>
                </section>
              )}
              <section>
                <h3>The main point, from the article</h3>
                {result.mainPoint.map((s) => (
                  <blockquote key={s}>{s}</blockquote>
                ))}
              </section>
              {result.keyTerms.length > 0 && (
                <section>
                  <h3>Key terms</h3>
                  <p className={styles.lookUpMuted}>Tap one to look it up.</p>
                  <div className={styles.explainTerms}>
                    {result.keyTerms.map((t) => (
                      <button key={t} onClick={() => onLookUp(t)}>
                        {t}
                      </button>
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
