// Picture helpers with no dependencies, so the library's cover code can use them without loading jszip.

const PICTURE = /\.(jpe?g|png|gif|webp|bmp)$/i;

/** The page pictures of a comic, in reading order (page2 before page10), skipping folders, hidden files and metadata. */
export function comicPages(names: string[]): string[] {
  return names
    .filter((n) => PICTURE.test(n) && !n.split('/').some((part) => part.startsWith('.') || part === '__MACOSX'))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
}

/** A picture's type from its first bytes, or null if it isn't one a browser shows. */
export function imageType(b: Uint8Array): { mime: string; ext: string } | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { mime: 'image/png', ext: 'png' };
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return { mime: 'image/gif', ext: 'gif' };
  if (b[0] === 0x42 && b[1] === 0x4d) return { mime: 'image/bmp', ext: 'bmp' };
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45) return { mime: 'image/webp', ext: 'webp' };
  return null;
}
