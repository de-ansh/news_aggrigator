'use client';

import { useEffect, useRef, useState } from 'react';
import { Book, updateBook } from '@/lib/api';
import { withoutExtension } from '@/lib/book-formats';
import styles from './page.module.css';

/** Edit details: the title and author the reader wants shown. The file in Google Drive keeps its own name. */
export function EditDetails({ book, onSaved, onClose }: { book: Book; onSaved: () => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [title, setTitle] = useState(withoutExtension(book.title));
  const [author, setAuthor] = useState(book.author);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => ref.current?.showModal(), []); // a modal dialog: Escape and focus come with it

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return setError('A book needs a title.');
    setSaving(true);
    try {
      await updateBook(book.id, { title, author });
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the details.');
      setSaving(false);
    }
  };

  return (
    <dialog ref={ref} className={styles.editDialog} onClose={onClose} aria-labelledby="edit-details-title">
      <form onSubmit={save}>
        <h2 id="edit-details-title">Edit details</h2>
        <label>
          Title
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} required autoFocus />
        </label>
        <label>
          Author
          <input value={author} onChange={(e) => setAuthor(e.target.value)} maxLength={200} placeholder="Not set" />
        </label>
        <p className={styles.editHint}>Only changes how the book is shown here. The file in your Google Drive keeps its name.</p>
        {error && (
          <p className={styles.editError} role="alert">
            {error}
          </p>
        )}
        <div className={styles.editActions}>
          <button type="button" onClick={() => ref.current?.close()}>
            Cancel
          </button>
          <button type="submit" className={styles.editSave} disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
