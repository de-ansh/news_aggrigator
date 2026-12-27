'use client';

import { findEpubCover, type RangeReader } from './epubCover';
import { driveFileUrl } from './google';
import { limit } from './limit';
import { openDrivePdf } from './pdf';

const WIDTH = 320; // px; library cards are about 150 px wide, so this stays sharp on phone screens
const key = (fileId: string) => `reader.cover.${fileId}`;
const queue = limit(2); // a long shelf must not open 40 books at once

/** Page 1 of a PDF: pdf.js range-loads only what that page needs. */
async function drawPdfCover(fileId: string, token: string, canvas: HTMLCanvasElement): Promise<void> {
  const task = await openDrivePdf(fileId, token);
  try {
    const page = await (await task.promise).getPage(1);
    const viewport = page.getViewport({ scale: WIDTH / page.getViewport({ scale: 1 }).width });
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    await page.render({ canvas, viewport }).promise;
  } finally {
    task.destroy();
  }
}

/** Drive's file download, read in byte ranges, so only the EPUB's table of contents and cover image are fetched. */
function driveRanges(fileId: string, token: string): RangeReader {
  const auth = { Authorization: `Bearer ${token}` };
  const get = async (start: number, end: number) => {
    const res = await fetch(driveFileUrl(fileId), { headers: { ...auth, Range: `bytes=${start}-${end - 1}` } });
    if (!res.ok) throw new Error(`Google Drive returned ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  };
  return {
    tail: async (n) => {
      const meta = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=size`, { headers: auth });
      if (!meta.ok) throw new Error(`Google Drive returned ${meta.status}`);
      const total = Number((await meta.json()).size);
      return { bytes: await get(Math.max(0, total - n), total), total };
    },
    range: get,
  };
}

/** The cover image an EPUB names, scaled down. Throws if it has none. */
async function drawEpubCover(fileId: string, token: string, canvas: HTMLCanvasElement): Promise<void> {
  const cover = await findEpubCover(driveRanges(fileId, token));
  if (!cover) throw new Error('no cover image');
  const image = await createImageBitmap(new Blob([cover.bytes as BlobPart], { type: cover.mime }));
  canvas.width = WIDTH;
  canvas.height = Math.round((image.height / image.width) * WIDTH);
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
}

/**
 * A book's cover as a small JPEG data URL: page 1 for a PDF, the cover image for an EPUB. Drawn once per device and kept
 * in localStorage. null if it can't be drawn (expired token, missing file, no cover): the card keeps its title.
 */
export function bookCover(fileId: string, mimeType: string, token: string): Promise<string | null> {
  const saved = localStorage.getItem(key(fileId));
  if (saved) return Promise.resolve(saved);
  return queue(async () => {
    try {
      const canvas = document.createElement('canvas');
      await (mimeType === 'application/pdf' ? drawPdfCover : drawEpubCover)(fileId, token, canvas);
      const url = canvas.toDataURL('image/jpeg', 0.75);
      try {
        localStorage.setItem(key(fileId), url);
      } catch {
        // storage full: the cover still shows now, and is drawn again next visit
      }
      return url;
    } catch {
      return null;
    }
  });
}

/** Forget every saved cover, e.g. on sign-out on a shared device. */
export function clearCovers(): void {
  for (const k of Object.keys(localStorage)) if (k.startsWith('reader.cover.')) localStorage.removeItem(k);
}
