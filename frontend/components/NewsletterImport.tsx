'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { importNewsletter } from '@/lib/api';
import styles from './MediumImport.module.css';

export default function NewsletterImport() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [format, setFormat] = useState<'text' | 'html' | 'eml'>('text');
  const [title, setTitle] = useState('');
  const [publication, setPublication] = useState('');
  const [url, setUrl] = useState('');
  const [content, setContent] = useState('');
  const [authorized, setAuthorized] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!authorized || !content.trim()) return;
    setBusy(true); setMessage('');
    try {
      const { id } = await importNewsletter({ format, title, publication, url, content, authorized: true });
      setContent(''); setTitle(''); setPublication(''); setUrl(''); setAuthorized(false); setOpen(false);
      router.push('/article/' + id);
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Import failed.'); }
    finally { setBusy(false); }
  }
  return <section className={styles.wrap} aria-label="Import newsletter">
    <button type="button" className={styles.toggle} onClick={() => {setOpen(!open); if (open) { setContent(''); setAuthorized(false); setMessage(''); }}} aria-expanded={open}>{open ? 'Close newsletter import' : '+ Newsletter'}</button>
    {open && <div className={styles.panel}><form onSubmit={submit}>
      <p>Import a newsletter you already have permission to read. No mailbox connection, remote images or tracking links.</p>
      <label htmlFor="newsletter-format">Format</label>
      <select id="newsletter-format" value={format} onChange={e => {setFormat(e.target.value as typeof format);setContent('');setMessage('');}} disabled={busy}><option value="text">Paste text</option><option value="html">Paste HTML</option><option value="eml">Upload email (.eml)</option></select>
      <label htmlFor="newsletter-title">Title {format === 'eml' ? '(optional if email has plain subject)' : ''}</label>
      <input id="newsletter-title" value={title} onChange={e=>setTitle(e.target.value)} maxLength={500} required={format !== 'eml'} disabled={busy}/>
      <label htmlFor="newsletter-publication">Publication (optional)</label>
      <input id="newsletter-publication" value={publication} onChange={e=>setPublication(e.target.value)} maxLength={200} disabled={busy}/>
      <label htmlFor="newsletter-url">Public original URL (optional)</label>
      <input type="url" id="newsletter-url" value={url} onChange={e=>setUrl(e.target.value)} maxLength={4096} disabled={busy}/>
      {format === 'eml' ? <>
        <label htmlFor="newsletter-file">Email file</label>
        <input type="file" id="newsletter-file" accept=".eml,message/rfc822" disabled={busy} onChange={async e=> {
          const file = e.target.files?.[0]; setContent(''); setMessage('');
          if (!file) return;
          if (file.size > 350000) { setMessage('Email is too large. Paste readable text instead.'); return; }
          try { setContent(new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())); }
          catch { setMessage('Only UTF-8 or ASCII email files are supported. Paste readable text instead.'); }
        }}/>
        <p>Single-part text/HTML emails only. For multipart messages or attachments, paste the readable content.</p>
      </> : <><label htmlFor="newsletter-content">Newsletter content</label><textarea id="newsletter-content" rows={7} required maxLength={350000} value={content} onChange={e=>setContent(e.target.value)} disabled={busy}/></>}
      <label className={styles.check}><input type="checkbox" checked={authorized} onChange={e=>setAuthorized(e.target.checked)} required disabled={busy}/>I have permission to save this newsletter.</label>
      <button type="submit" className={styles.primary} disabled={busy || !authorized || !content.trim()}>{busy ? 'Saving…' : 'Save & read'}</button>
      {message && <p role="status">{message}</p>}
      <p>For public Substack issues, add the publication’s public RSS feed in <a href="/sources">Sources</a> instead.</p>
    </form></div>}
  </section>;
}
