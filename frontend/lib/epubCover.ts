import { comicPages, imageType } from './convert/pictures.ts';
// Reads an EPUB's cover image without downloading the whole book. An EPUB is a zip file: its table of contents
// (the central directory) sits at the end, so a few range requests find container.xml, then the package file (OPF)
// that names the cover, then the cover image itself.
// shortcut: no Zip64 support (archives over 4 GB or 65,535 entries); such books keep their title card.

export type RangeReader = {
  /** The last n bytes of the file, and the file's total size. */
  tail: (n: number) => Promise<{ bytes: Uint8Array; total: number }>;
  /** Bytes [start, end) of the file. */
  range: (start: number, end: number) => Promise<Uint8Array>;
};

type Entry = { method: number; compressedSize: number; localOffset: number };

const u16 = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8);
const u32 = (b: Uint8Array, i: number) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
const utf8 = new TextDecoder();

async function centralDirectory(read: RangeReader): Promise<Map<string, Entry> | null> {
  const { bytes: tail, total } = await read.tail(65_536 + 22); // the end record plus the longest possible zip comment
  let eocd = -1;
  for (let i = tail.length - 22; i >= 0; i--) if (u32(tail, i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) return null;
  const size = u32(tail, eocd + 12);
  const offset = u32(tail, eocd + 16);
  if (offset === 0xffffffff || size === 0xffffffff) return null; // Zip64
  const tailStart = total - tail.length;
  const cd = offset >= tailStart ? tail.subarray(offset - tailStart, offset - tailStart + size) : await read.range(offset, offset + size);
  const entries = new Map<string, Entry>();
  for (let i = 0; i + 46 <= cd.length && u32(cd, i) === 0x02014b50; ) {
    const nameLength = u16(cd, i + 28);
    const name = utf8.decode(cd.subarray(i + 46, i + 46 + nameLength));
    entries.set(name, { method: u16(cd, i + 10), compressedSize: u32(cd, i + 20), localOffset: u32(cd, i + 42) });
    i += 46 + nameLength + u16(cd, i + 30) + u16(cd, i + 32);
  }
  return entries;
}

async function readEntry(read: RangeReader, e: Entry): Promise<Uint8Array> {
  const header = await read.range(e.localOffset, e.localOffset + 30);
  const start = e.localOffset + 30 + u16(header, 26) + u16(header, 28);
  const data = await read.range(start, start + e.compressedSize);
  if (e.method === 0) return data; // stored
  if (e.method !== 8) throw new Error(`unsupported zip compression ${e.method}`);
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const attrs = (tag: string) => {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) out[m[1].toLowerCase()] = m[2] ?? m[3];
  return out;
};

function resolve(base: string, href: string): string {
  const parts = base.split('/').slice(0, -1);
  for (const p of decodeURIComponent(href.split('#')[0]).split('/')) {
    if (p === '..') parts.pop();
    else if (p !== '.' && p !== '') parts.push(p);
  }
  return parts.join('/');
}

/** The cover image named by an EPUB package file (OPF), as a path inside the zip, or null if it names none. */
export function coverHref(opf: string, opfPath: string): { path: string; mime: string } | null {
  const items = [...opf.matchAll(/<(?:\w+:)?item\b[^>]*>/g)].map((m) => attrs(m[0]));
  const isImage = (i: Record<string, string>) => (i['media-type'] ?? '').startsWith('image/');
  const metaCover = [...opf.matchAll(/<(?:\w+:)?meta\b[^>]*>/g)].map((m) => attrs(m[0])).find((m) => m.name === 'cover')?.content;
  const item =
    items.find((i) => isImage(i) && (i.properties ?? '').split(/\s+/).includes('cover-image')) ?? // EPUB 3
    items.find((i) => isImage(i) && metaCover && (i.id === metaCover || i.href === metaCover)) ?? // EPUB 2
    items.find((i) => isImage(i) && /cover/i.test(`${i.id} ${i.href}`)); // neither: guess by name
  return item?.href ? { path: resolve(opfPath, item.href), mime: item['media-type'] } : null;
}

/** The cover image of an EPUB read through ranges, or null if it has none or isn't a readable EPUB zip. */
export async function findEpubCover(read: RangeReader): Promise<{ bytes: Uint8Array; mime: string } | null> {
  const entries = await centralDirectory(read);
  const container = entries?.get('META-INF/container.xml');
  if (!entries || !container) return null;
  const opfPath = utf8.decode(await readEntry(read, container)).match(/full-path\s*=\s*["']([^"']+)["']/)?.[1];
  const opf = opfPath && entries.get(opfPath);
  if (!opfPath || !opf) return null;
  const cover = coverHref(utf8.decode(await readEntry(read, opf)), opfPath);
  const image = cover && entries.get(cover.path);
  return image ? { bytes: await readEntry(read, image), mime: cover.mime } : null;
}

/** A comic's (CBZ's) cover: its first page picture, fetched alone. */
export async function findComicCover(read: RangeReader): Promise<{ bytes: Uint8Array; mime: string } | null> {
  const entries = await centralDirectory(read);
  const first = entries && comicPages([...entries.keys()])[0];
  if (!entries || !first) return null;
  const bytes = await readEntry(read, entries.get(first)!);
  const type = imageType(bytes);
  return type ? { bytes, mime: type.mime } : null;
}
