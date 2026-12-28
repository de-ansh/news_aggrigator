// A comic (CBZ: a zip of page pictures) as an EPUB with one picture per page.
import JSZip from 'jszip';
import { type Asset, type Chapter, type TocEntry, buildEpub, escapeXml } from './epub.ts';
import { comicPages, imageType } from './pictures.ts';

export { comicPages };

// The page number as hidden text: the reader measures position (and the slider) by text, and a comic has none.
const page = (n: number, src: string) => `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Page ${n}</title><style>
html, body { margin: 0; padding: 0; height: 100%; }
body { display: flex; align-items: center; justify-content: center; }
img { display: block; max-width: 100%; max-height: 96vh; object-fit: contain; margin: 0 auto; }
.page-label { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); margin: 0; }
</style></head><body><img src="${escapeXml(src)}" alt="Page ${n}"/><p class="page-label">Page ${n}</p></body></html>`;

export async function cbzToEpub(data: ArrayBuffer, title: string): Promise<ArrayBuffer> {
  const zip = await JSZip.loadAsync(data);
  const names = comicPages(Object.keys(zip.files).filter((n) => !zip.files[n].dir));
  const chapters: Chapter[] = [];
  const assets: Asset[] = [];
  // Contents: where each folder (often a chapter or issue) starts; a comic without folders gets just its first page.
  const toc: TocEntry[] = [];
  let folder: string | null = null;
  for (const name of names) {
    const bytes = await zip.file(name)!.async('uint8array');
    const type = imageType(bytes);
    if (!type) continue; // named like a picture but isn't one
    const n = chapters.length + 1;
    const href = `images/${String(n).padStart(4, '0')}.${type.ext}`;
    assets.push({ id: `img${n}`, href, bytes, mime: type.mime, cover: n === 1 });
    chapters.push({ id: `page${n}`, href: `page${n}.xhtml`, html: page(n, href) });
    const dir = name.includes('/') ? name.slice(0, name.lastIndexOf('/')) : '';
    if (dir !== folder) toc.push({ href: `page${n}.xhtml`, title: dir.split('/').pop() || title });
    folder = dir;
  }
  if (!chapters.length) throw new Error('This comic has no pictures in it.');
  return buildEpub({ title }, chapters, assets, toc);
}
