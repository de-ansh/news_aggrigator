// A Kindle MOBI book (the older MOBI7 format, also inside most dual-format .mobi files) as an EPUB.
// Format notes: https://wiki.mobileread.com/wiki/MOBI — record 0 holds the PalmDOC and MOBI headers, the text follows in
// up to 4096-byte records, and the pictures come after it. Links (filepos) are byte offsets into the uncompressed text.
import { type Asset, type Chapter, type TocEntry, buildEpub, escapeXml } from './epub.ts';
import { imageType } from './pictures.ts';

const u16 = (b: Uint8Array, o: number) => (b[o] << 8) | b[o + 1];
const u32 = (b: Uint8Array, o: number) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;

/** One character per byte (not TextDecoder's latin1, which is really windows-1252), so offsets stay byte offsets. */
function bytesToChars(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return s;
}
const charsToBytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));

/** PalmDOC's LZ77: literals, runs of raw bytes, (distance, length) copies, and a space before a letter. */
export function palmDocDecompress(src: Uint8Array): Uint8Array {
  const out = new Uint8Array(src.length * 8 + 16); // a copy turns 2 bytes into at most 10
  let n = 0;
  for (let i = 0; i < src.length; ) {
    const c = src[i++];
    if (c === 0 || (c >= 0x09 && c <= 0x7f)) out[n++] = c;
    else if (c <= 0x08) for (let k = 0; k < c && i < src.length; k++) out[n++] = src[i++];
    else if (c >= 0xc0) {
      out[n++] = 0x20;
      out[n++] = c ^ 0x80;
    } else {
      const pair = (c << 8) | src[i++];
      const dist = (pair >> 3) & 0x7ff;
      const len = (pair & 7) + 3;
      if (dist === 0 || dist > n) break; // a broken record: keep what decoded
      for (let k = 0; k < len; k++, n++) out[n] = out[n - dist];
    }
  }
  return out.slice(0, n);
}

/** How many bytes at the end of a text record aren't text (the trailing entries the extra-data flags announce). As Calibre reads them. */
function trailingSize(rec: Uint8Array, flags: number): number {
  let num = 0;
  for (let f = flags >> 1; f; f >>= 1) {
    if (!(f & 1)) continue;
    let bitpos = 0;
    let result = 0;
    let p = rec.length - num;
    for (;;) {
      const v = rec[p - 1];
      result |= (v & 0x7f) << bitpos;
      bitpos += 7;
      p--;
      if (v & 0x80 || bitpos >= 28 || p <= 0) break;
    }
    num += result;
  }
  if (flags & 1) num += (rec[rec.length - num - 1] & 3) + 1;
  return Math.min(num, rec.length);
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const plainText = (html: string) =>
  html
    .replace(/<br\b[^>]*>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) =>
      e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : (ENTITIES[e.toLowerCase()] ?? m),
    )
    .replace(/\s+/g, ' ')
    .trim();

/** A chapter's name for the contents: its first heading, or else its first paragraph when that's short (MOBI books
 * often set titles as big-font paragraphs, not headings). */
function chapterTitle(html: string): string | null {
  const heading = /<h([1-3])\b[^>]*>([\s\S]*?)<\/h\1>/i.exec(html);
  if (heading && plainText(heading[2])) return plainText(heading[2]);
  for (const m of html.matchAll(/<(p|div|h[1-6])\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
    const text = plainText(m[2]);
    if (text) return text.length <= 80 ? text : null;
  }
  return null;
}

const fail = (message: string): never => {
  throw new Error(message);
};

export async function mobiToEpub(data: ArrayBuffer, fallbackTitle: string): Promise<ArrayBuffer> {
  const b = new Uint8Array(data);
  const kind = b.length > 86 ? bytesToChars(b.subarray(60, 68)) : '';
  if (kind !== 'BOOKMOBI' && kind !== 'TEXtREAd') fail('This file isn’t a MOBI book.');
  const count = u16(b, 76);
  const offsets = Array.from({ length: count }, (_, i) => u32(b, 78 + i * 8));
  const record = (i: number) => b.subarray(offsets[i], i + 1 < count ? offsets[i + 1] : b.length);

  const r0 = record(0);
  const compression = u16(r0, 0);
  const textRecords = u16(r0, 8);
  if (u16(r0, 12) !== 0) fail('This book is copy-protected (DRM), so only a Kindle app can open it.');
  if (compression === 17480) fail('This MOBI uses a compression Clean Reader can’t read yet (HUFF/CDIC). Converting it to EPUB, for example with Calibre, works.');
  if (compression !== 1 && compression !== 2) fail('This MOBI uses a compression Clean Reader doesn’t know.');

  const isMobi = bytesToChars(r0.subarray(16, 20)) === 'MOBI';
  let encoding = 1252;
  let firstImage = -1;
  let extraFlags = 0;
  let title = '';
  let coverIndex = -1;
  const authors: string[] = [];
  const decode = (bytes: Uint8Array) => new TextDecoder(encoding === 65001 ? 'utf-8' : 'windows-1252').decode(bytes); // reads encoding when called
  if (isMobi) {
    const headerLen = u32(r0, 20);
    encoding = u32(r0, 28);
    const version = u32(r0, 36);
    if (version >= 8) fail('This is a newer Kindle book (KF8/AZW3), which Clean Reader can’t open yet. Converting it to EPUB, for example with Calibre, works.');
    firstImage = u32(r0, 108);
    if (version >= 5 && headerLen >= 0xe4) extraFlags = u16(r0, 0xf2);
    title = decode(r0.subarray(u32(r0, 84), u32(r0, 84) + u32(r0, 88)));
    if (u32(r0, 128) & 0x40) {
      const at = 16 + headerLen;
      if (bytesToChars(r0.subarray(at, at + 4)) === 'EXTH') {
        for (let i = 0, p = at + 12; i < u32(r0, at + 8) && p + 8 <= r0.length; i++) {
          const type = u32(r0, p);
          const len = u32(r0, p + 4);
          const value = r0.subarray(p + 8, p + len);
          if (type === 100) authors.push(decode(value).trim());
          if (type === 503) title = decode(value);
          if (type === 201 && value.length >= 4) coverIndex = u32(value, 0);
          if (len < 8) break;
          p += len;
        }
      }
    }
  }
  const parts: Uint8Array[] = [];
  for (let i = 1; i <= textRecords && i < count; i++) {
    let rec = record(i);
    if (extraFlags) rec = rec.subarray(0, rec.length - trailingSize(rec, extraFlags));
    parts.push(compression === 2 ? palmDocDecompress(rec) : rec);
  }
  const raw = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  parts.reduce((at, p) => (raw.set(p, at), at + p.length), 0);
  if (!raw.length) fail('This MOBI book has no text in it.');

  // Pictures, by the recindex the text names (1 is the first picture record), added as they're used.
  const pictures = new Map<number, Asset>();
  const picture = (n: number): Asset | null => {
    if (pictures.has(n)) return pictures.get(n)!;
    const index = firstImage + n - 1;
    if (firstImage <= 0 || n < 1 || index >= count) return null;
    const bytes = record(index);
    const type = imageType(bytes);
    if (!type) return null;
    const asset = { id: `img${n}`, href: `images/img${n}.${type.ext}`, bytes: bytes.slice(), mime: type.mime, cover: coverIndex >= 0 && n === coverIndex + 1 };
    pictures.set(n, asset);
    return asset;
  };

  let t = bytesToChars(raw);
  if (isMobi) {
    // An anchor at each byte a link points to (moved to the start of a tag it would fall inside), from the end back.
    const targets = new Set([...t.matchAll(/filepos=["']?0*(\d+)/gi)].map((m) => Number(m[1])));
    for (const pos of [...targets].sort((x, y) => y - x)) {
      let at = Math.min(pos, t.length);
      const lt = t.lastIndexOf('<', at);
      if (lt > t.lastIndexOf('>', at - 1)) at = lt;
      t = `${t.slice(0, at)}<a id="fp${pos}"></a>${t.slice(at)}`;
    }
    t = t
      .replace(/<guide>[\s\S]*?<\/guide>/gi, '')
      .replace(/<\/?(html|head|body)\b[^>]*>/gi, '')
      .replace(/filepos=["']?0*(\d+)["']?/gi, 'href="#fp$1"')
      .replace(/\s(hi|lo)recindex=["']?\d+["']?/gi, '')
      .replace(/\brecindex=["']?0*(\d+)["']?/gi, (_, n: string) => {
        const a = picture(Number(n));
        return a ? `src="${a.href}"` : '';
      })
      .replace(/<\/mbp:pagebreak\s*>/gi, '') // kindlegen writes <mbp:pagebreak></mbp:pagebreak>
      .replace(/<\/?mbp:(?!pagebreak)[^>]*>/gi, '')
      .replace(/<(p|div)\b([^>]*)>/gi, (_, tag: string, attrs: string) => {
        // MOBI's paragraph spacing: height is the space above, width the first-line indent (as Calibre reads them).
        const style: string[] = [];
        const rest = attrs.replace(/\s(height|width)=["']?([^"'\s>]+)["']?/gi, (__, name: string, value: string) => {
          if (!/^0(\.0+)?([a-z%]+)?$/i.test(value)) style.push(`${name.toLowerCase() === 'height' ? 'margin-top' : 'text-indent'}: ${value}`);
          return '';
        });
        return `<${tag}${style.length ? ` style="${style.join('; ')}"` : ''}${rest}>`;
      });
  } else {
    // A plain PalmDOC text file: one paragraph per line.
    t = decode(charsToBytes(t))
      .split(/\r?\n/)
      .filter((line) => line.trim())
      .map((line) => `<p>${escapeXml(line)}</p>`)
      .join('\n');
    t = bytesToChars(new TextEncoder().encode(t));
    encoding = 65001;
  }
  if (coverIndex >= 0) picture(coverIndex + 1); // the cover, even when the text never shows it

  // Chapters at each page break. Empty ones are dropped, and any link targets in them move to the next chapter.
  const pieces: string[] = [];
  let carry = '';
  for (const chunk of t.split(/<mbp:pagebreak[^>]*>/i)) {
    const html = decode(charsToBytes(chunk));
    if (!plainText(html) && !/<img\b/i.test(html)) {
      carry += (html.match(/<a id="fp\d+"><\/a>/g) ?? []).join('');
      continue;
    }
    pieces.push(carry + html);
    carry = '';
  }
  if (!pieces.length) fail('This MOBI book has no text in it.');
  if (carry) pieces[pieces.length - 1] += carry;

  const fileOf = new Map<string, string>();
  pieces.forEach((html, i) => {
    for (const m of html.matchAll(/<a id="(fp\d+)"><\/a>/g)) fileOf.set(m[1], `part${i + 1}.html`);
  });
  const bookTitle = title.trim() || fallbackTitle;
  const chapters: Chapter[] = [];
  const toc: TocEntry[] = [];
  pieces.forEach((piece, i) => {
    const href = `part${i + 1}.html`;
    const html = piece.replace(/href="#(fp\d+)"/g, (m, id: string) => (fileOf.has(id) ? `href="${fileOf.get(id)}#${id}"` : m));
    toc.push({ href, title: chapterTitle(html) ?? `Part ${i + 1}` });
    chapters.push({
      id: `part${i + 1}`,
      href,
      html: `<!DOCTYPE html><html><head><meta charset="utf-8"/><title>${escapeXml(bookTitle)}</title></head><body>${html}</body></html>`,
    });
  });
  return buildEpub({ title: bookTitle, author: authors.filter(Boolean).join(' & ') || undefined }, chapters, [...pictures.values()], toc);
}
