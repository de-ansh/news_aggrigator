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

// Article highlights: a character range of the article's text as shown ("10-42").
export const spanPosition = (start: number, end: number) => `${start}-${end}`;

export function parseSpan(position: string): { start: number; end: number } | null {
  const m = /^(\d+)-(\d+)$/.exec(position);
  return m && Number(m[1]) < Number(m[2]) ? { start: Number(m[1]), end: Number(m[2]) } : null;
}

/** Where a DOM range starts and ends in the text of `root` (offsets match `root.textContent`). */
export function offsetsIn(root: Node, range: Range): { start: number; end: number } {
  const upTo = (node: Node, offset: number) => {
    const r = document.createRange();
    r.setStart(root, 0);
    r.setEnd(node, offset);
    return r.toString().length;
  };
  return { start: upTo(range.startContainer, range.startOffset), end: upTo(range.endContainer, range.endOffset) };
}

/** The DOM range for characters start..end of `root`'s text, or null if the text is shorter. */
export function rangeIn(root: Node, start: number, end: number): Range | null {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const r = document.createRange();
  let pos = 0;
  let started = false;
  for (let t = walk.nextNode() as Text | null; t; t = walk.nextNode() as Text | null) {
    if (!started && pos + t.length > start) {
      r.setStart(t, start - pos);
      started = true;
    }
    if (started && pos + t.length >= end) {
      r.setEnd(t, end - pos);
      return r;
    }
    pos += t.length;
  }
  return null;
}

/** Jump only when an exact, whitespace-insensitive source quote has a unique location. */
export function uniqueEvidenceMatch(text: string, quote: string): { start: number; end: number } | null {
  if (quote.trim().length < 25) return null;
  const matches = findMatches(text, quote);
  return matches.length === 1 ? matches[0] : null;
}
