'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { importMedium, retryMedium, findMediumFreeVersion, type FreeVersion } from '@/lib/api';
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
  const [free, setFree] = useState<FreeVersion | null>(null);
  async function saveArticle(selectedUrl: string, usePaste: boolean) {
    setBusy(true); setMessage('');
    try {
      const result = await importMedium({ url: selectedUrl, ...(usePaste ? { title, text } : {}) });
      setUrl(''); setTitle(''); setText(''); setOpen(false);
      router.push('/article/' + result.id);
    } catch (e) {
      setMessage((e instanceof Error ? e.message : 'Import failed') + (free?.friendLink && !usePaste ? ' Open the matching link in your browser and capture the readable article if access is available.' : ''));
    } finally { setBusy(false); }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    await saveArticle(!paste && free?.friendLink ? free.friendLink : url, paste);
  }
  async function findFree() {
    setBusy(true); setMessage(''); setFree(null);
    try {
      const result = await findMediumFreeVersion(url);
      setFree(result);
      setMessage(result.status === 'provided' ? 'You entered a Friend Link. Open it to check access.'
        : result.status === 'found' ? 'The article advertises an author-provided Friend Link. Open it to check access.'
        : result.status === 'indexed' ? 'A matching Friend Link was found in the public search index. Access has not been verified.'
        : result.status === 'candidates' ? 'Found possible public copies. Check the author and availability before saving.'
        : result.searchStatus === 'rate_limited' ? 'The automatic search service has reached its free request limit. Try again later; a free copy may still exist.'
        : result.searchStatus === 'unavailable' ? 'Automatic web search is temporarily unavailable. A free copy may still exist.'
        : 'Automatic public search completed, but no matching free link was found.');
    } catch (e) { setMessage(e instanceof Error ? e.message : 'Free-version lookup failed'); }
    finally { setBusy(false); }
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
          <input id="medium-url" type="url" placeholder="https://medium.com/…" value={url} onChange={e => { setUrl(e.target.value); setFree(null); setMessage(''); }} disabled={busy} maxLength={4096} required autoComplete="off" />
          <p>Medium and Level Up Coding links are supported. Clean Reader opens articles using normal publisher access. If it is locked, open it in Medium and use the text you are authorized to read.</p>
          <label className={styles.check}><input type="checkbox" checked={paste} onChange={e => setPaste(e.target.checked)} /> Paste article text I can already read</label>
          {paste && <>
            <label htmlFor="medium-title">Article title</label>
            <input id="medium-title" value={title} onChange={e => setTitle(e.target.value)} maxLength={500} required />
            <label htmlFor="medium-text">Article text</label>
            <textarea id="medium-text" value={text} onChange={e => setText(e.target.value)} maxLength={500000} rows={8} required />
          </>}
          <button type="button" className={styles.retry} disabled={busy || !url.trim()} onClick={findFree}>Find free version</button>
          <p>Searches the publisher and public web index (Tavily) using the article title and ID only.</p>
          {free && <div className={styles.links}>
            {free.friendLink && <a href={free.friendLink} target="_blank" rel="noopener noreferrer">Open {free.status === 'indexed' ? 'matching indexed Friend Link' : 'publisher access link'} ↗</a>}
            {free.candidates?.filter(c => c.url !== free.friendLink).map(c => <a key={c.url} href={c.url} target="_blank" rel="noopener noreferrer">{c.title} · {c.source} ({c.kind === 'indexed_friend' ? 'indexed Friend Link' : 'possible public copy'}) ↗</a>)}
            {free.candidates?.some(c => c.kind === 'title_match') && <p>Open a matching copy and confirm it's the author's full article before capturing it with the local clipper. A matching search result is not a saved article.</p>}
            <a href={free.searchUrl} target="_blank" rel="noopener noreferrer">Search manually ↗</a>
          </div>}
          <button type="submit" className={styles.primary} disabled={busy}>{busy ? 'Working…' : !paste && free?.friendLink ? 'Save found version & read' : 'Save & read'}</button>
        </form>
        <button type="button" className={styles.retry} disabled={busy} onClick={retry}>Retry failed Medium articles</button>
        {message && <p role="status" className={styles.status}>{message}</p>}
      </div>}
    </section>
  );
}
