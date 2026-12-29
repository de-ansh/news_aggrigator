'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { saveLink } from '@/lib/api';
import styles from './MediumImport.module.css';

/** Save any web page to read here. When the site can't be read, ask for its text. `shared`: a link from the Share menu, saved at once. */
export default function SaveLink({ shared }: { shared?: { url: string; title: string } }) {
  const router = useRouter();
  const [open, setOpen] = useState(!!shared);
  const [url, setUrl] = useState(shared?.url ?? '');
  const [paste, setPaste] = useState(false);
  const [title, setTitle] = useState(shared?.title ?? '');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const started = useRef(false);

  async function save(withText: boolean) {
    setBusy(true);
    setMessage('');
    try {
      const { id } = await saveLink({ url, ...(withText ? { title, text } : {}) });
      router.push('/article/' + id);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Could not save the link.');
      if ((e as { canPaste?: boolean }).canPaste) setPaste(true);
      setBusy(false);
    }
  }
  useEffect(() => {
    if (shared?.url && !started.current) {
      started.current = true;
      save(false);
    }
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = (e: FormEvent) => {
    e.preventDefault();
    save(paste);
  };
  const form = (
    <form onSubmit={submit}>
      <label htmlFor="save-link-url">Web address</label>
      <input id="save-link-url" type="url" inputMode="url" placeholder="https://…" value={url} onChange={(e) => (setUrl(e.target.value), setPaste(false))} required autoFocus={!shared} />
      {paste && (
        <>
          <label htmlFor="save-link-title">Title</label>
          <input id="save-link-title" value={title} onChange={(e) => setTitle(e.target.value)} required />
          <label htmlFor="save-link-text">The article&rsquo;s text</label>
          <textarea id="save-link-text" rows={8} value={text} onChange={(e) => setText(e.target.value)} required />
        </>
      )}
      {message && <p role="status">{message}</p>}
      <button className={styles.primary} type="submit" disabled={busy}>
        {busy ? 'Saving…' : paste ? 'Save the text' : 'Save'}
      </button>
    </form>
  );
  if (shared) return <div className={`${styles.panel} ${styles.page}`}>{form}</div>;
  return (
    <section className={styles.wrap} aria-label="Save a link">
      <button type="button" className={styles.toggle} onClick={() => setOpen(!open)} aria-expanded={open}>
        {open ? 'Close' : '+ Save link'}
      </button>
      {open && <div className={styles.panel}>{form}</div>}
    </section>
  );
}
