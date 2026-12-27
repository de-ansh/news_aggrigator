'use client';

import { driveFileUrl } from './google';

/** Starts loading a Drive PDF with pdf.js. Only the parts needed for the pages drawn are downloaded (range requests). */
export async function openDrivePdf(fileId: string, token: string) {
  return open({ url: driveFileUrl(fileId), httpHeaders: { Authorization: `Bearer ${token}` }, disableAutoFetch: true, rangeChunkSize: 1 << 20 });
}

/** Opens a PDF already stored on this device. pdf.js takes ownership of the bytes it is given, so it gets a copy. */
export async function openPdfBytes(data: ArrayBuffer) {
  return open({ data: new Uint8Array(data.slice(0)) });
}

async function open(source: { url: string; httpHeaders: Record<string, string>; disableAutoFetch: boolean; rangeChunkSize: number } | { data: Uint8Array }) {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
  return pdfjs.getDocument({
    ...source,
    // Without these, scanned books (JBIG2 page images) render as blank pages, and some fonts and CJK text go missing.
    wasmUrl: '/pdfjs/wasm/',
    standardFontDataUrl: '/pdfjs/standard_fonts/',
    cMapUrl: '/pdfjs/cmaps/',
    iccUrl: '/pdfjs/iccs/',
  });
}
