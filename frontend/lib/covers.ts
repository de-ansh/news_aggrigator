'use client';

import { formatOf } from './book-formats.ts';
import { findComicCover, findEpubCover, type RangeReader } from './epubCover';
import { driveFileUrl } from './google';
import { limit } from './limit';
import { openDrivePdf } from './pdf';
import { offlineGeneration } from './offline-storage';

const WIDTH = 320; // px; library cards are about 150 px wide, so this stays sharp on phone screens
const key = (fileId: string) => `reader.cover.${fileId}`;
const queue = limit(2); // a long shelf must not open 40 books at once

const COVER_TIMEOUT = 60_000; // a cover that can't be drawn by then must not hold up the rest of the shelf
// Most PDFs draw page 1 from 1-3 MB; a few need 50 MB (a huge cover image). Those keep their title card.
const COVER_MAX_BYTES = 12 * 1024 * 1024;
const NO_COVER = 'none';

/** Page 1 of a PDF: only the byte ranges that page needs are downloaded. */
async function drawPdfCover(fileId: string, token: string, canvas: HTMLCanvasElement): Promise<void> {
  let fail: (e: Error & { status?: number }) => void = () => {};
  const failed = new Promise<never>((_, reject) => (fail = reject));
  const timer = setTimeout(() => fail(new Error('cover timed out')), COVER_TIMEOUT);
  // A failed range would leave pdf.js waiting for data forever; give up instead.
  const task = await openDrivePdf(fileId, token, (status) => fail(Object.assign(new Error(`cover range failed: ${status}`), { status })), COVER_MAX_BYTES);
  try {
    const doc = await Promise.race([task.promise, failed]);
    const page = await Promise.race([doc.getPage(1), failed]);
    const viewport = page.getViewport({ scale: WIDTH / page.getViewport({ scale: 1 }).width });
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    await Promise.race([page.render({ canvas, viewport }).promise, failed]);
  } finally {
    clearTimeout(timer);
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

/** The cover image an EPUB names (or a comic's first page), scaled down. Throws if it has none. */
async function drawEpubCover(fileId: string, token: string, canvas: HTMLCanvasElement, comic = false): Promise<void> {
  const cover = await (comic ? findComicCover : findEpubCover)(driveRanges(fileId, token));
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
  const generation = offlineGeneration();
  const saved = localStorage.getItem(key(fileId));
  if (saved) return Promise.resolve(saved === NO_COVER ? null : saved);
  return queue(async () => {
    try {
      const canvas = document.createElement('canvas');
      const format = formatOf(mimeType);
      // shortcut: a MOBI keeps its title card; its cover is a picture record, found by reading the MOBI header ranges.
      if (format === 'mobi') throw new Error('no MOBI covers yet');
      if (format === 'pdf') await drawPdfCover(fileId, token, canvas);
      else await drawEpubCover(fileId, token, canvas, format === 'cbz');
      if (generation !== offlineGeneration()) return null;
      const url = canvas.toDataURL('image/jpeg', 0.75);
      try {
        localStorage.setItem(key(fileId), url);
      } catch {
        // storage full: the cover still shows now, and is drawn again next visit
      }
      return url;
    } catch (e) {
      // Too big to draw: remembered, so it isn't downloaded again on every visit. Other failures are retried next time.
      if (generation === offlineGeneration() && (e as { status?: number }).status === 413) localStorage.setItem(key(fileId), NO_COVER);
      return null;
    }
  });
}

/** Forget every saved cover, e.g. on sign-out on a shared device. */
export function clearCovers(): void {
  for (const k of Object.keys(localStorage)) if (k.startsWith('reader.cover.')) localStorage.removeItem(k);
}
