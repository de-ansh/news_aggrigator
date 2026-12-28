'use client';

import { useEffect, useState } from 'react';
import type { Mark } from '@/lib/api';
import styles from './Reader.module.css';
import { ColourDots } from './HighlightButtons';
import { COLOURS, colourOf, download, marksMarkdown } from '@/lib/highlights';

type Props = {
  marks: Mark[];
  /** Opens with this mark's note being written (after "Highlight + note"). */
  editId?: number | null;
  onGo: (mark: Mark) => void;
  onSetNote: (id: number, note: string) => Promise<boolean>;
  onRemove: (id: number) => void;
  onClose: () => void;
  onSetColor?: (id: number, color: string) => void;
  /** Export: the book's or article's title, and where a mark is ("Page 12", a chapter), if known. */
  title?: string;
  where?: (mark: Mark) => string | null;
};

/** Bookmarks and highlights in reading order, each with its note. */
export function Marks({ marks, editId = null, onGo, onSetNote, onRemove, onClose, onSetColor, title, where = () => null }: Props) {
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
          {title && marks.some((m) => m.kind === 'highlight') && (
            <button onClick={() => download(`${title} highlights`, marksMarkdown(title, marks, where))} title="Save highlights and notes as a Markdown file">
              Export
            </button>
          )}
          <button onClick={onClose} aria-label="Close notes">
            ✕
          </button>
        </div>
        {marks.length === 0 && <p className={styles.marksEmpty}>Select text to highlight it, or bookmark a page in a book.</p>}
        <ol className={styles.marks}>
          {marks.map((m) => (
            <li
              key={m.id}
              className={m.kind === 'highlight' ? styles.markHighlight : styles.markBookmark}
              style={m.kind === 'highlight' ? { borderLeftColor: COLOURS[colourOf(m)].fill } : undefined}
            >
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
                    {m.kind === 'highlight' && onSetColor && <ColourDots value={colourOf(m)} onPick={(c) => onSetColor(m.id, c)} />}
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
