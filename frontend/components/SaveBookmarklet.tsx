'use client';

import { useEffect, useRef, useState } from 'react';
import { bookmarklet } from '@/lib/bookmarklet';

/** A button to drag to the browser's bookmarks bar; a click there saves the page being read. */
export default function SaveBookmarklet() {
  const link = useRef<HTMLAnchorElement>(null);
  const [hint, setHint] = useState('');
  // React refuses javascript: in href, so set it on the element itself.
  useEffect(() => { link.current?.setAttribute('href', bookmarklet(location.origin)); }, []);
  return (
    <section aria-labelledby="bookmarklet-title" style={{ marginTop: '2rem' }}>
      <h2 id="bookmarklet-title" style={{ fontSize: '1.05rem', margin: '0 0 .5rem' }}>Save from your browser</h2>
      <p style={{ margin: '0 0 .75rem' }}>Drag this button to your bookmarks bar. On any page, click it to save that page here.</p>
      <a ref={link} draggable onClick={(e) => { e.preventDefault(); setHint('Drag it to your bookmarks bar instead of clicking it here.'); }}
        style={{ display: 'inline-flex', alignItems: 'center', minHeight: 44, padding: '0 1rem', borderRadius: 8, border: '1px solid var(--border)', fontWeight: 600, cursor: 'grab', textDecoration: 'none' }}>
        Save to Clean Reader
      </a>
      {hint && <p role="status" style={{ margin: '.5rem 0 0' }}>{hint}</p>}
      <p style={{ margin: '.75rem 0 0', fontSize: '.85rem', opacity: .8 }}>No bookmarks bar? Press Ctrl+Shift+B (⌘+Shift+B on a Mac). On a phone, use the Share button instead.</p>
    </section>
  );
}
