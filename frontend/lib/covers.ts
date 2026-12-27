'use client';

import { limit } from './limit';
import { openDrivePdf } from './pdf';

const WIDTH = 320; // px; library cards are about 150 px wide, so this stays sharp on phone screens
const key = (fileId: string) => `reader.cover.${fileId}`;
const queue = limit(2); // a long shelf must not open 40 PDFs at once

/** Page 1 of a Drive PDF as a small JPEG data URL, drawn once per device and kept in localStorage. null if it can't be drawn. */
export function pdfCover(fileId: string, token: string): Promise<string | null> {
  const saved = localStorage.getItem(key(fileId));
  if (saved) return Promise.resolve(saved);
  return queue(async () => {
    const task = await openDrivePdf(fileId, token);
    try {
      const page = await (await task.promise).getPage(1);
      const viewport = page.getViewport({ scale: WIDTH / page.getViewport({ scale: 1 }).width });
      const canvas = document.createElement('canvas');
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      await page.render({ canvas, viewport }).promise;
      const url = canvas.toDataURL('image/jpeg', 0.75);
      try {
        localStorage.setItem(key(fileId), url);
      } catch {
        // storage full: the cover still shows now, and is drawn again next visit
      }
      return url;
    } catch {
      return null; // expired token, missing file, unreadable PDF: the card keeps its title
    } finally {
      task.destroy();
    }
  });
}

/** Forget every saved cover, e.g. on sign-out on a shared device. */
export function clearCovers(): void {
  for (const k of Object.keys(localStorage)) if (k.startsWith('reader.cover.')) localStorage.removeItem(k);
}
