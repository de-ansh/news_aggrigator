// Matches the server's rule in backend/src/lookup.ts: 1 to 4 words, once punctuation at the ends is dropped.
export function canLookUp(text: string): boolean {
  const t = text.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').replace(/\s+/g, ' ');
  return t.length > 0 && t.length <= 80 && t.split(' ').length <= 4;
}
