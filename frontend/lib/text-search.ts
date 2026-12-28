/** Every place `query` occurs in `text` (case ignored; any run of spaces in the query matches any run in the text). */
export function findMatches(text: string, query: string): { start: number; end: number }[] {
  const words = query.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const re = new RegExp(words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+'), 'gi');
  return [...text.matchAll(re)].map((m) => ({ start: m.index!, end: m.index! + m[0].length }));
}

/** The match with `radius` characters either side, … where text was cut. */
export function snippet(text: string, start: number, end: number, radius: number): string {
  const from = Math.max(0, start - radius);
  const to = Math.min(text.length, end + radius);
  return `${from > 0 ? '…' : ''}${text.slice(from, to).replace(/\s+/g, ' ')}${to < text.length ? '…' : ''}`;
}

// PDF marks: a bookmark is a page ("12"); a highlight is a page and a character range of that page's text ("12:40-95").
export const pdfMarkPosition = (page: number, start: number, end: number) => `${page}:${start}-${end}`;

export function parsePdfMark(position: string): { page: number; start: number | null; end: number | null } | null {
  const m = /^(\d+)(?::(\d+)-(\d+))?$/.exec(position);
  if (!m) return null;
  return { page: Number(m[1]), start: m[2] ? Number(m[2]) : null, end: m[3] ? Number(m[3]) : null };
}
