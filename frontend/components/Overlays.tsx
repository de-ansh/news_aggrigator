'use client';

import { useEffect, useState } from 'react';
import styles from './Reader.module.css';

// Escape closes the overlay only, not the article or book behind it.
function useEscape(onClose: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onClose();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [onClose]);
}

/** A footnote, shown where the reader is instead of jumping to the notes. */
export function NotePopup({ text, onGo, onClose }: { text: string; onGo?: () => void; onClose: () => void }) {
  useEscape(onClose);
  return (
    <div className={styles.noteBackdrop} onClick={onClose}>
      <div className={styles.notePopup} role="dialog" aria-label="Footnote" onClick={(e) => e.stopPropagation()}>
        <p>{text || 'This note is empty.'}</p>
        <div className={styles.noteActions}>
          {onGo && (
            <button
              onClick={() => {
                onClose();
                onGo();
              }}
            >
              Go to note
            </button>
          )}
          {/* Focus here: after a tap in an EPUB the keyboard is in the book's frame, where Escape wouldn't reach. */}
          <button onClick={onClose} autoFocus>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

/** A picture on its own, fitted to the screen; tap to see it at full size (then scroll or pinch around it). */
export function ImageZoom({ src, alt, onClose }: { src: string; alt: string; onClose: () => void }) {
  const [full, setFull] = useState(false);
  useEscape(onClose);
  return (
    <div className={styles.zoom} role="dialog" aria-label={alt ? `Picture: ${alt}` : 'Picture'} onClick={onClose}>
      <button className={styles.zoomClose} onClick={onClose} aria-label="Close picture" autoFocus>
        ✕
      </button>
      <div className={full ? styles.zoomFull : styles.zoomFit} onClick={(e) => e.stopPropagation()}>
        {/* eslint-disable-next-line @next/next/no-img-element -- a picture from the book or article, any size */}
        <img src={src} alt={alt} onClick={() => setFull((f) => !f)} />
      </div>
    </div>
  );
}
