// The book formats Clean Reader opens. MOBI and CBZ are converted to an EPUB on this device and read as one.

export const MIME = {
  pdf: 'application/pdf',
  epub: 'application/epub+zip',
  mobi: 'application/x-mobipocket-ebook',
  cbz: 'application/vnd.comicbook+zip',
} as const;
export type Format = keyof typeof MIME;

export const LABEL: Record<Format, string> = { pdf: 'PDF', epub: 'EPUB', mobi: 'MOBI', cbz: 'CBZ' };

/** What the Drive picker shows. Drive often types MOBI and CBZ files loosely, so this is wide; pickedFormat narrows it. */
export const PICKER_MIME_TYPES = [...Object.values(MIME), 'application/x-cbz', 'application/zip', 'application/x-zip-compressed', 'application/octet-stream'].join(',');

const EXTENSION: Record<string, Format> = { pdf: 'pdf', epub: 'epub', mobi: 'mobi', prc: 'mobi', cbz: 'cbz' };
const extension = (name: string) => /\.([a-z0-9]{2,5})$/i.exec(name)?.[1].toLowerCase();

/** The format of a picked Drive file, from its name first, then its type; null when it isn't a book this app reads. */
export function pickedFormat(name: string, mimeType: string): Format | null {
  const ext = extension(name);
  if (ext && EXTENSION[ext]) return EXTENSION[ext];
  return (Object.keys(MIME) as Format[]).find((f) => MIME[f] === mimeType) ?? null;
}

export const formatOf = (mimeType: string): Format => (Object.keys(MIME) as Format[]).find((f) => MIME[f] === mimeType) ?? 'epub';

/** Read in the EPUB reader (MOBI and CBZ after converting). */
export const readsAsEpub = (mimeType: string) => formatOf(mimeType) !== 'pdf';

export const withoutExtension = (name: string) => name.replace(/\.(pdf|epub|mobi|prc|cbz)$/i, '');
