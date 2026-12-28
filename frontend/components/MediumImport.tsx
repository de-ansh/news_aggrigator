'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { importMedium, retryMedium } from '@/lib/api';
import styles from './MediumImport.module.css';

export default function MediumImport() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [paste, setPaste] = useState(false);
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setMessage('');
    try {
      const result = await importMedium({ url, ...(paste ? { title, text } : {}) });
      setUrl(''); setTitle(''); setText(''); setOpen(false);
      router.push('/article/' + result.id);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Import failed');
    } finally { setBusy(false); }
  }
  async function retry() {
    setBusy(true); setMessage('');
    try {
      const { queued } = await retryMedium();
      setMessage(queued ? `Queued ${queued} failed Medium articles for the next extraction run.` : 'No supported failed Medium articles to retry.');
    } catch { setMessage('Could not queue articles.'); }
    finally { setBusy(false); }
  }
  return (
    <section className={styles.wrap} aria-label="Save a Medium article">
      <button type="button" className={styles.toggle} onClick={() => setOpen(!open)} aria-expanded={open}>
        {open ? 'Close Medium import' : '+ Save Medium article'}
      </button>
      {open && <div className={styles.panel}>
        <form onSubmit={submit}>
          <label htmlFor="medium-url">Medium article or Friend Link</label>
          <input id="medium-url" type="url" placeholder="https://medium.com/…" value={url} onChange={e => setUrl(e.target.value)} maxLength={4096} required autoComplete="off" />
          <p>Clean Reader opens the article using normal publisher access. If it is locked, open it in Medium and use the text you are authorized to read.</p>
          <label className={styles.check}><input type="checkbox" checked={paste} onChange={e => setPaste(e.target.checked)} /> Paste article text I can already read</label>
          {paste && <>
            <label htmlFor="medium-title">Article title</label>
            <input id="medium-title" value={title} onChange={e => setTitle(e.target.value)} maxLength={500} required />
            <label htmlFor="medium-text">Article text</label>
            <textarea id="medium-text" value={text} onChange={e => setText(e.target.value)} maxLength={500000} rows={8} required />
          </>}
          <button type="submit" className={styles.primary} disabled={busy}>{busy ? 'Working…' : 'Save & read'}</button>
        </form>
        <button type="button" className={styles.retry} disabled={busy} onClick={retry}>Retry failed Medium articles</button>
        {message && <p role="status" className={styles.status}>{message}</p>}
      </div>}
    </section>
  );
}
