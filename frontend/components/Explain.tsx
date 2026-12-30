'use client';

import { useEffect, useRef, useState } from 'react';
import { useDialog } from './useDialog';
import { Explanation, ExplainPassageMode, explainArticle, explainPassage } from '@/lib/api';
import { pollExplanation } from '@/lib/explain-poll';
import { ReadingQuestion } from './ReadingQuestion';
import { explainSections } from '@/lib/explain-sections';
import styles from './Reader.module.css';

/** A reading companion: one useful takeaway, then detail and the original evidence on demand. */
export function Explain({ articleId, passage, initialMode = 'simpler', initialAsk = false, initialQuestion, summaryAvailable = true, writerAvailable, onClose, onLookUp, onJump }: {
  articleId: number; passage?: string; initialMode?: ExplainPassageMode; initialAsk?: boolean; initialQuestion?: string; summaryAvailable?: boolean; writerAvailable: boolean;
  onClose: () => void; onLookUp: (term: string) => void; onJump: (quote: string) => boolean;
}) {
  const canSummarize = passage ? writerAvailable : summaryAvailable;
  const [ask, setAsk] = useState(initialAsk || !canSummarize);
  const [mode, setMode] = useState<ExplainPassageMode>(initialMode);
  const [result, setResult] = useState<Explanation | { simpler: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [sourceProblem, setSourceProblem] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (ask || !canSummarize) return;
    let live = true;
    setResult(null);
    setProblem(null);
    setSourceProblem(null);
    const controller = new AbortController();
    pollExplanation<Explanation | { simpler: string }>(signal => passage ? explainPassage(articleId, passage, mode, signal) : explainArticle(articleId, signal), controller.signal)
      .then(r => live && setResult(r))
      .catch((e: Error) => live && !controller.signal.aborted && setProblem(e.message));
    return () => { live = false; controller.abort(); };
  }, [articleId, passage, mode, retry, ask, canSummarize]);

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

  const articleResult = result && 'mainPoint' in result ? result : null;
  const sections = articleResult && explainSections(articleResult.plain, articleResult.mainPoint);
  const sources = articleResult ? articleResult.evidence ?? articleResult.mainPoint : [];
  const locate = (quote: string) => {
    setSourceProblem(null);
    if (!onJump(quote)) setSourceProblem('That exact passage could not be uniquely located in the displayed article. You can still read it here.');
  };

  return (
    <div className={styles.contentsBackdrop} onClick={onClose}>
      <aside ref={panel} role="dialog" aria-modal="true" aria-labelledby="explain-title" className={`${styles.contents} ${styles.lookUp} ${styles.explainPanel}`} onClick={(e) => e.stopPropagation()}>
        <div className={styles.contentsHeader}>
          <h2 id="explain-title">{ask ? 'Ask the source' : passage ? 'Selected passage' : 'Explain article'}</h2>
          <button onClick={onClose} aria-label="Close explain">✕</button>
        </div>
        <div className={styles.lookUpBody}>
          <header className={styles.explainIntro}>
            <p>Understand the {passage ? 'passage' : 'article'} without leaving your reading flow.</p>
            <span className={styles.explainPrivate}>{ask ? 'Stored article · private source search' : 'Private models on your server'}</span>
          </header>
          {canSummarize && <div className={styles.explainModes} role="group" aria-label="Reading companion mode">
            <button type="button" aria-pressed={!ask} onClick={() => setAsk(false)}>Explain</button>
            <button type="button" aria-pressed={ask} onClick={() => setAsk(true)}>Ask the source</button>
          </div>}
          {ask ? <ReadingQuestion articleId={articleId} passage={passage} initialQuestion={initialQuestion} writerAvailable={writerAvailable} onJump={onJump} /> : <>
          {passage && (
            <>
              <blockquote className={styles.explainSelected}>{passage}</blockquote>
              <div className={styles.explainModes} role="group" aria-label="Explain selected passage">
                <button type="button" aria-pressed={mode === 'simpler'} onClick={() => setMode('simpler')}>Simplify</button>
                <button type="button" aria-pressed={mode === 'detail'} onClick={() => setMode('detail')}>Explain further</button>
              </div>
            </>
          )}
          <div role="status" aria-live="polite" className={!result && !problem ? styles.explainLoading : styles.srOnly}>
            {problem ?? (result ? 'Explanation ready.' : 'Reading the source… private models can take a minute or two. You can close this panel and return later.')}
          </div>
          {problem && (
            <div className={styles.explainError}>
              <p>{problem}</p>
              <button type="button" onClick={() => setRetry(n => n + 1)}>Try again</button>
            </div>
          )}
          {result && 'simpler' in result && (
            <section className={styles.explainTakeaway}>
              <h3>{mode === 'simpler' ? 'In simpler words' : 'How to understand it'}</h3>
              <p className={styles.explainPlain}>{result.simpler}</p>
              <p className={styles.lookUpMuted}>Generated by a small private model. Verify important facts against the article.</p>
            </section>
          )}
          {articleResult && sections && (
            <>
              <section className={styles.explainTakeaway}>
                <h3>Quick takeaway</h3>
                {sections.takeaway && <p className={styles.explainPlain}>{sections.takeaway}</p>}
                <p className={styles.lookUpMuted}>{sections.fromSource || articleResult.sourceStructured ? 'Source-led explanation using exact article wording.' : 'Private model explanation. Verify important facts in the article.'}</p>
                {!articleResult.plain && writerAvailable && <button className={styles.explainRetry} onClick={() => setRetry(n => n + 1)}>Try the detailed explanation again</button>}
              </section>
              {sections.deepDive && (
                <details className={styles.explainDisclosure}>
                  <summary>Technical deep dive <span>How it works</span></summary>
                  <p className={styles.explainPlain}>{sections.deepDive}</p>
                </details>
              )}
              {sections.whyItMatters && (
                <details className={styles.explainDisclosure}>
                  <summary>Why it matters <span>Implications & limitations</span></summary>
                  <p className={styles.explainPlain}>{sections.whyItMatters}</p>
                </details>
              )}
              {sources.length > 0 && (
                <details className={styles.explainDisclosure} open={!articleResult.plain ? true : undefined}>
                  <summary>Source evidence <span>{sources.length} original excerpts</span></summary>
                  <p className={styles.lookUpMuted}>These are exact excerpts from the article, not model-generated citations. Tap one to find it in the text.</p>
                  <div className={styles.explainQuotes}>
                    {sources.map((source, i) => (
                      <button key={`${i}-${source}`} type="button" className={styles.explainQuote} onClick={() => locate(source)}>
                        <span>{source}</span><span className={styles.explainFind}>Find passage ↗</span>
                      </button>
                    ))}
                  </div>
                  {sourceProblem && <p className={styles.lookUpMuted} role="status">{sourceProblem}</p>}
                </details>
              )}
              {articleResult.keyTerms.length > 0 && (
                <details className={styles.explainDisclosure}>
                  <summary>Key terms <span>{articleResult.keyTerms.length} to look up</span></summary>
                  <p className={styles.lookUpMuted}>Tap a term for its local definition.</p>
                  <div className={styles.explainTerms}>
                    {articleResult.keyTerms.map(term => <button key={term} onClick={() => onLookUp(term)}>{term}</button>)}
                  </div>
                </details>
              )}
            </>
          )}
          </>}
        </div>
      </aside>
    </div>
  );
}
