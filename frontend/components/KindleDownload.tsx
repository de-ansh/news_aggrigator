'use client';
import { useState } from 'react';
import { fetchArticle } from '@/lib/api';
import { kindleEpub, kindleFileName } from '@/lib/kindle';

const MAX = 50;

// shortcut: pictures, video and embeds are dropped (Kindle can't fetch remote images); bundle pictures if missed.
function htmlToXhtml(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.body.querySelectorAll('img,picture,video,audio,iframe,svg,canvas,script,style,object,embed,source,form,input,button,select,textarea').forEach(n => n.remove());
  const xml = new XMLSerializer();
  return [...doc.body.childNodes].map(n => xml.serializeToString(n)).join('');
}

/** Builds an EPUB of these articles in the browser and downloads it, for Amazon's Send to Kindle. */
export default function KindleDownload({ ids, title, label = 'Download for Kindle' }: { ids: number[]; title: string | null; label?: string }) {
  const [state, setState] = useState<{ busy: boolean; notice: string }>({ busy: false, notice: '' });
  const run = async () => {
    setState({ busy: true, notice: '' });
    try {
      const picked = ids.slice(0, MAX);
      const articles = [];
      for (const id of picked) {
        const a = await fetchArticle(id);
        if (a.clean_html) articles.push({ title: a.title, source: a.source_title, author: a.author, url: a.canonical_url, html: a.clean_html });
      }
      const book = await kindleEpub(title, articles, htmlToXhtml);
      const url = URL.createObjectURL(new Blob([book], { type: 'application/epub+zip' }));
      const link = document.createElement('a');
      link.href = url; link.download = kindleFileName(title ?? articles[0].title); link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      const skipped = picked.length - articles.length, over = ids.length - picked.length;
      setState({ busy: false, notice: `E-book downloaded${skipped ? ` (${skipped} without readable text left out)` : ''}${over ? ` with the first ${MAX} articles` : ''}. Send it to your Kindle from amazon.com/sendtokindle or the Send to Kindle app.` });
    } catch (e) {
      setState({ busy: false, notice: e instanceof Error && e.message.startsWith('No articles') ? 'None of these articles has readable text yet.' : 'Could not make the e-book. Try again.' });
    }
  };
  return <>
    <button type="button" onClick={run} disabled={state.busy || !ids.length}>{state.busy ? 'Making e-book…' : label}</button>
    {state.notice && <small role="status">{state.notice}</small>}
  </>;
}
