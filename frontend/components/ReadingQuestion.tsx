'use client';

import { FormEvent, useEffect, useRef, useState } from 'react';
import { askArticle, ReadingQuestionResult } from '@/lib/api';
import styles from './TechnicalCompanion.module.css';
import reader from './Reader.module.css';

/** Questions stay scoped to this article. Evidence is exact stored text, not an invented answer. */
export function ReadingQuestion({ articleId, passage, initialQuestion = '', writerAvailable, onJump }: {
  articleId: number; passage?: string; initialQuestion?: string; writerAvailable: boolean; onJump: (quote: string) => boolean;
}) {
  const [question, setQuestion] = useState(initialQuestion);
  const [selectedOnly, setSelectedOnly] = useState(Boolean(passage));
  const [result, setResult] = useState<ReadingQuestionResult | null>(null);
  const [submitted, setSubmitted] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [sourceProblem, setSourceProblem] = useState(false);
  const [loading, setLoading] = useState(false);
  const [attemptedRefine, setAttemptedRefine] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  const reset = () => {
    active.current?.abort();
    setLoading(false);
    setAttemptedRefine(false);
    setResult(null);
    setProblem(null);
    setSourceProblem(false);
  };
  const run = async (refine = false) => {
    const asked = (refine ? submitted : question).trim();
    if (asked.length < 3) return;
    reset();
    const controller = new AbortController();
    active.current = controller;
    setLoading(true);
    setAttemptedRefine(refine);
    setSubmitted(asked);
    try {
      const answer = await askArticle(articleId, asked, selectedOnly ? passage : undefined, refine, controller.signal);
      if (!controller.signal.aborted) setResult(answer);
    } catch (error) {
      if (!controller.signal.aborted) setProblem(error instanceof Error ? error.message : 'Could not search this article. Try again.');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  };
  const submit = (event: FormEvent) => { event.preventDefault(); void run(); };
  return (
    <section className={styles.question}>
      <p className={reader.lookUpMuted}>Ask about a mechanism, term or reported result. Search only the text stored in Clean Reader; no web lookup or external model.</p>
      {passage && selectedOnly && <blockquote className={reader.explainSelected}>{passage}</blockquote>}
      {passage && (
        <div className={reader.explainModes} role="group" aria-label="Question scope">
          <button type="button" aria-pressed={selectedOnly} onClick={() => { reset(); setSelectedOnly(true); }}>Selection</button>
          <button type="button" aria-pressed={!selectedOnly} onClick={() => { reset(); setSelectedOnly(false); }}>Whole article</button>
        </div>
      )}
      <form className={styles.form} onSubmit={submit}>
        <label htmlFor="reading-question">Your question</label>
        <input id="reading-question" autoComplete="off" value={question} maxLength={400} onChange={e => { setQuestion(e.target.value); reset(); }} placeholder="Why did the cache miss occur?" />
        <button type="submit" disabled={loading || question.trim().length < 3}>{loading ? 'Finding evidence…' : 'Find evidence'}</button>
      </form>
      {loading && <p className={reader.lookUpMuted} role="status">Searching the stored {selectedOnly ? 'selection' : 'article'}…</p>}
      {problem && <p role="alert" className={reader.explainError}>{problem}</p>}
      {result && (
        <section className={styles.answer} aria-live="polite">
          <h3>{result.evidence.length ? 'Related source evidence' : 'Not enough evidence'}</h3>
          <p className={reader.lookUpMuted}>
            {result.evidence.length ? 'These are exact excerpts related to your question, not a generated conclusion. The source may not answer it fully.' : 'I could not find enough matching detail in this text. Ask a more specific question, or select a passage about the topic.'}
          </p>
          <div className={reader.explainQuotes}>
            {result.evidence.map((quote, i) => <button key={i} type="button" className={reader.explainQuote} onClick={() => setSourceProblem(!onJump(quote))}><span>{quote}</span><span className={reader.explainFind}>Find passage ↗</span></button>)}
          </div>
          {sourceProblem && <p role="status" className={reader.lookUpMuted}>That excerpt could not be uniquely located in the displayed article. You can still read it here.</p>}
          {attemptedRefine && <p className={reader.lookUpMuted}>{result.refined ? 'Source excerpts ranked by the private model.' : 'Private refinement was unavailable or inconclusive; exact-source results kept.'}</p>}
          {writerAvailable && result.evidence.length > 1 && !attemptedRefine && (
            <button type="button" className={styles.secondary} onClick={() => void run(true)}>Refine relevance with private model</button>
          )}
        </section>
      )}
    </section>
  );
}
