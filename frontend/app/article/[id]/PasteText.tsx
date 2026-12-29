'use client';

import { useState } from 'react';
import { pasteArticleText } from '@/lib/api';
import styles from './page.module.css';

/** Paste the full text of an article Clean Reader could only get a summary of, copied where the owner can read it. */
export function PasteText({ articleId, host, onSaved }: { articleId: number; host: string; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [html, setHtml] = useState<string | null>(null); // the clipboard's formatted copy, while the box holds exactly that paste
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  if (!open)
    return (
      <button className={styles.pasteOpen} onClick={() => setOpen(true)}>
        Paste the full text
      </button>
    );
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await pasteArticleText(articleId, text, html);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the text.');
      setSaving(false);
    }
  };
  return (
    <form className={styles.pasteForm} onSubmit={save}>
      <label htmlFor="paste-text">
        Open the article on {host} where you can read it, copy all of its text and paste it here. It replaces the summary, and only you can see it.
      </label>
      <textarea
        id="paste-text"
        value={text}
        onChange={(e) => (setText(e.target.value), setHtml(null))}
        onPaste={(e) => {
          const formatted = e.clipboardData.getData('text/html');
          if (!formatted || formatted.length > 400_000) return;
          e.preventDefault(); // the whole box becomes this paste, so its formatted copy matches what you see
          setText(e.clipboardData.getData('text/plain'));
          setHtml(formatted);
        }}
        rows={8}
        autoFocus
        required
      />
      {html && <small>Formatting kept: headings, lists, links and code. Typing here keeps only the plain text.</small>}
      {error && <p role="alert">{error}</p>}
      <div>
        <button type="button" onClick={() => setOpen(false)}>
          Cancel
        </button>
        <button type="submit" disabled={saving || !text.trim()}>
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>
    </form>
  );
}
