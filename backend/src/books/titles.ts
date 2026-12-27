/**
 * The same book in the same format, however its file is named: a second upload of a book to Drive is a new file, often
 * named a little differently ("Kent Beck" vs "(Kent Beck)", "Book (1).pdf", "Copy of Book.pdf").
 */
export function sameBookKey(title: string, mimeType: string): string {
  const name = title
    .toLowerCase()
    .replace(/\.(pdf|epub)$/, '')
    .replace(/^copy of /, '')
    .replace(/\s*\(\d+\)\s*$/, '') // Drive's "(1)" for a second copy
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  return `${mimeType}:${name}`;
}
