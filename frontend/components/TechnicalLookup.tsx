'use client';

import { useEffect, useRef } from 'react';
import { useDialog } from './useDialog';
import { technicalDefinition } from '@/lib/technical-glossary';
import styles from './TechnicalCompanion.module.css';
import reader from './Reader.module.css';

/** The article's default lookup is instant and offline. The selected term is not shared with any API. */
export function TechnicalLookup({ text, onClose, onAsk, onDictionary }: {
  text: string; onClose: () => void; onAsk: (term: string) => void; onDictionary: (term: string) => void;
}) {
  const panel = useRef<HTMLElement>(null);
  useDialog(panel);
  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [onClose]);
  const definition = technicalDefinition(text);
  return (
    <div className={reader.contentsBackdrop} onClick={onClose}>
      <aside ref={panel} role="dialog" aria-modal="true" aria-labelledby="technical-term-title" className={`${reader.contents} ${reader.lookUp} ${reader.explainPanel}`} onClick={event => event.stopPropagation()}>
        <header className={reader.contentsHeader}>
          <h2 id="technical-term-title" className={styles.termTitle}>{definition?.term ?? text}</h2>
          <button onClick={onClose} aria-label="Close term definition">✕</button>
        </header>
        <div className={reader.lookUpBody}>
          <section className={styles.definition}>
            <span className={reader.explainPrivate}>Local glossary{definition ? ` · ${definition.category}` : ''}</span>
            {definition ? <p>{definition.definition}</p> : <p>No verified local definition for this term. Ask what it means in this article instead.</p>}
            <p className={reader.lookUpMuted}>No dictionary request leaves your device unless you choose the online dictionary. Definitions are general reference, not claims about the article.</p>
            <button className={styles.secondary} type="button" onClick={() => onAsk(text)}>Ask about this term in the article</button>
            <button className={styles.secondary} type="button" onClick={() => onDictionary(text)}>Look up in the online dictionary</button>
          </section>
        </div>
      </aside>
    </div>
  );
}
