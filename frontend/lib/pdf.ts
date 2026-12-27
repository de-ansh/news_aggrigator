'use client';

import { driveFileUrl } from './google';

/**
 * Starts loading a Drive PDF with pdf.js, downloading only the parts the pages drawn need. The byte ranges are fetched
 * here, not by pdf.js: Drive doesn't expose Accept-Ranges to browsers, so pdf.js's own loader would fetch the whole file.
 * Throws with `status` if Drive refuses the file; `onRangeError` reports a range that failed later (e.g. 401 on expiry),
 * or 413 once more than `maxBytes` would be downloaded.
 */
export async function openDrivePdf(fileId: string, token: string, onRangeError?: (status: number) => void, maxBytes = Infinity) {
  const auth = { Authorization: `Bearer ${token}` };
  const meta = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=size`, { headers: auth });
  if (!meta.ok) throw Object.assign(new Error(`Google Drive returned ${meta.status}`), { status: meta.status });
  const size = Number((await meta.json()).size);
  const pdfjs = await import('pdfjs-dist');
  const transport = new pdfjs.PDFDataRangeTransport(size, null);
  let requested = 0;
  transport.requestDataRange = (begin: number, end: number) => {
    requested += end - begin;
    if (requested > maxBytes) return onRangeError?.(413);
    fetch(driveFileUrl(fileId), { headers: { ...auth, Range: `bytes=${begin}-${end - 1}` } })
      .then(async (res) => {
        if (!res.ok) throw Object.assign(new Error(`Google Drive returned ${res.status}`), { status: res.status });
        const bytes = new Uint8Array(await res.arrayBuffer());
        transport.onDataRange(res.status === 206 ? begin : 0, bytes); // a 200 is the whole file, from byte 0
      })
      .catch((e: { status?: number }) => onRangeError?.(e.status ?? 0));
  };
  return open({ range: transport, disableAutoFetch: true, rangeChunkSize: 1 << 19 });
}

/** Opens a PDF already stored on this device. pdf.js takes ownership of the bytes it is given, so it gets a copy. */
export async function openPdfBytes(data: ArrayBuffer) {
  return open({ data: new Uint8Array(data.slice(0)) });
}

async function open(source: { range: import('pdfjs-dist').PDFDataRangeTransport; disableAutoFetch: boolean; rangeChunkSize: number } | { data: Uint8Array }) {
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
