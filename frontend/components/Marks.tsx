'use client';

import { useEffect, useState } from 'react';
import type { Mark } from '@/lib/api';
import styles from './Reader.module.css';

type Props = {
  marks: Mark[];
  /** Opens with this mark's note being written (after "Highlight + note"). */
  editId?: number | null;
  onGo: (mark: Mark) => void;
  onSetNote: (id: number, note: string) => Promise<boolean>;
  onRemove: (id: number) => void;
  onClose: () => void;
};

/** Bookmarks and highlights in reading order, each with its note. */
export function Marks({ marks, editId = null, onGo, onSetNote, onRemove, onClose }: Props) {
  const [editing, setEditing] = useState<number | null>(editId);
  const [draft, setDraft] = useState(() => marks.find((m) => m.id === editId)?.note ?? '');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const edit = (m: Mark) => {
    setEditing(m.id);
    setDraft(m.note);
  };

  return (
    <div className={styles.contentsBackdrop} onClick={onClose}>
      <aside className={styles.contents} aria-label="Notes and bookmarks" onClick={(e) => e.stopPropagation()}>
        <div className={styles.contentsHeader}>
          <h2>Notes &amp; bookmarks</h2>
          <button onClick={onClose} aria-label="Close notes">
            ✕
          </button>
        </div>
        {marks.length === 0 && <p className={styles.marksEmpty}>Bookmark a page, or select text in an EPUB to highlight it.</p>}
        <ol className={styles.marks}>
          {marks.map((m) => (
            <li key={m.id} className={m.kind === 'highlight' ? styles.markHighlight : styles.markBookmark}>
              <button className={styles.markGo} onClick={() => (onGo(m), onClose())}>
                {m.kind === 'highlight' ? `“${m.excerpt}”` : `🔖 ${m.excerpt || 'Bookmark'}`}
              </button>
              {editing === m.id ? (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (await onSetNote(m.id, draft.trim())) setEditing(null);
                  }}
                >
                  <textarea value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={10000} rows={3} autoFocus aria-label="Note" />
                  <div className={styles.markActions}>
                    <button type="submit">Save</button>
                    <button type="button" onClick={() => setEditing(null)}>
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  {m.note && <p className={styles.markNote}>{m.note}</p>}
                  <div className={styles.markActions}>
                    <button onClick={() => edit(m)}>{m.note ? 'Edit note' : 'Add note'}</button>
                    <button onClick={() => onRemove(m.id)} aria-label={`Delete ${m.kind}`}>
                      Delete
                    </button>
                  </div>
                </>
              )}
            </li>
          ))}
        </ol>
      </aside>
    </div>
  );
}
