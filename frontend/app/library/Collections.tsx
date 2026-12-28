'use client';

import { withoutExtension } from '@/lib/book-formats';
import { useEffect, useRef, useState } from 'react';
import type { Book, Collection } from '@/lib/api';
import styles from './page.module.css';

/** A name box for a new or renamed collection, with Save and Cancel. */
export function NameForm({ initial = '', label, onSave, onCancel }: { initial?: string; label: string; onSave: (name: string) => Promise<string | null>; onCancel: () => void }) {
  const [name, setName] = useState(initial);
  const [problem, setProblem] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <form
      className={styles.nameForm}
      onSubmit={async (e) => {
        e.preventDefault();
        if (!name.trim()) return;
        setProblem(await onSave(name.trim()));
      }}
    >
      <input ref={ref} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && onCancel()} aria-label={label} placeholder="Collection name" />
      <button type="submit" disabled={!name.trim()}>
        Save
      </button>
      <button type="button" onClick={onCancel}>
        Cancel
      </button>
      {problem && (
        <span className={styles.nameProblem} role="alert">
          {problem}
        </span>
      )}
    </form>
  );
}

/** Which collections a book is in: a tick per collection, and a way to start a new one with this book in it. */
export function BookCollections({
  book,
  collections,
  onToggle,
  onCreate,
  onClose,
}: {
  book: Book;
  collections: Collection[];
  onToggle: (c: Collection, inIt: boolean) => void;
  onCreate: (name: string) => Promise<string | null>;
  onClose: () => void;
}) {
  const [adding, setAdding] = useState(collections.length === 0);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !adding && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [adding, onClose]);
  return (
    <div className={styles.dialogBackdrop} onClick={onClose}>
      <div className={styles.dialog} role="dialog" aria-modal="true" aria-label={`Collections for ${book.title}`} onClick={(e) => e.stopPropagation()}>
        <h2>Collections</h2>
        <p className={styles.dialogFor}>{withoutExtension(book.title)}</p>
        {collections.length > 0 && (
          <ul className={styles.collectionChecks}>
            {collections.map((c) => (
              <li key={c.id}>
                <label>
                  <input type="checkbox" checked={c.bookIds.includes(book.id)} onChange={(e) => onToggle(c, e.target.checked)} /> {c.name}
                  <span className={styles.collectionCount}>{c.bookIds.length}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
        {adding ? (
          <NameForm label="New collection name" onSave={async (name) => { const problem = await onCreate(name); if (!problem) setAdding(false); return problem; }} onCancel={() => (collections.length ? setAdding(false) : onClose())} />
        ) : (
          <button className={styles.linkButton} onClick={() => setAdding(true)}>
            + New collection
          </button>
        )}
        <div className={styles.dialogActions}>
          <button onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  );
}
