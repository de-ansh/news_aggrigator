/**
 * Stateless, deliberately conservative PDF text reflow. PDF.js's extracted text
 * is untrusted; no HTML, annotations, external links or scripts are consumed.
 * A page that can't be read in its extracted order remains in the original viewer.
 */
export const REFLOW_LIMITS = { items: 12_000, chars: 60_000, lines: 2_000 } as const;
export type ReflowResult =
  | { kind: 'ready'; paragraphs: string[] }
  | { kind: 'empty' | 'complex' | 'limit' };

type TextItem = { str: string; transform: number[]; width: number; height: number; hasEOL: boolean; dir?: string };
type Line = { text: string; x: number; right: number; y: number; size: number };
function textItem(value: unknown): value is TextItem {
  if (typeof value !== 'object' || value === null) return false;
  const item = value as Partial<TextItem>;
  return typeof item.str === 'string' && Array.isArray(item.transform) &&
    item.transform.length === 6 && item.transform.every(Number.isFinite) &&
    Number.isFinite(item.width) && Number.isFinite(item.height) && typeof item.hasEOL === 'boolean';
}
const clean = (text: string) => text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '').replace(/\s+/gu, ' ').trim();

/** Keep PDF.js's reading order. Never guess the order of columns or tables. */
export function reflowItems(items: readonly unknown[]): ReflowResult {
  if (items.length > REFLOW_LIMITS.items) return { kind: 'limit' };
  const lines: Line[] = [];
  let line: Line | undefined;
  let chars = 0;
  let complex = false;
  const flush = () => {
    if (line?.text.trim()) lines.push({ ...line, text: line.text.trim() });
    line = undefined;
  };
  for (const value of items) {
    if (!textItem(value)) {
      // A malformed text item's geometry cannot be safely reflowed; marked-content
      // metadata, on the other hand, carries no text and can be ignored.
      if (typeof value === 'object' && value !== null && 'str' in value && typeof value.str === 'string' && value.str.trim()) complex = true;
      continue;
    }
    const raw = value.str;
    chars += raw.length;
    if (chars > REFLOW_LIMITS.chars || lines.length >= REFLOW_LIMITS.lines) return { kind: 'limit' };
    const text = clean(raw);
    if (!text) {
      if (line && /\s/u.test(raw) && !/\s$/u.test(line.text)) line.text += ' ';
      if (value.hasEOL) flush();
      continue;
    }
    const [a,b,c,d,x,y] = value.transform;
    const size = Math.max(1, Math.abs(value.height), Math.hypot(c,d), Math.hypot(a,b));
    // Rotated/vertical labels or drawing-like coordinates have no dependable linear order.
    if (Math.abs(b) > size * .15 || Math.abs(c) > size * .15 || a < 0 || d < 0 || value.dir === 'ttb') complex = true;
    const right = x + Math.abs(value.width);
    if (!Number.isFinite(size) || !Number.isFinite(right)) { complex = true; continue; }
    const same = line && Math.abs(y - line.y) <= Math.max(size, line.size) * .45;
    if (!same) {
      flush();
      line = { text, x, right, y, size };
    } else if (line) {
      // A substantial horizontal gap at the same baseline is likely a table or a second column.
      const gap = value.dir === 'rtl' ? line.x - right : x - line.right;
      if (gap > Math.max(40, size * 4) || gap < -size * 2) complex = true;
      const separator = !/\s$/u.test(line.text) && (/^\s/u.test(raw) || gap > size * .12) ? ' ' : '';
      line.text += separator + text + (/\s$/u.test(raw) ? ' ' : '');
      line.x = Math.min(line.x,x);
      line.right = Math.max(line.right,right);
      line.size = Math.max(line.size,size);
    }
    if (line && /\s$/u.test(raw) && !/\s$/u.test(line.text)) line.text += ' ';
    if (value.hasEOL) flush();
  }
  flush();
  if (lines.length > REFLOW_LIMITS.lines) return { kind: 'limit' };
  // A new column frequently resets y to the top; same-y separate lines are also ambiguous.
  for (let i = 1; i < lines.length; i++) {
    const prev = lines[i - 1], next = lines[i];
    const size = Math.max(prev.size, next.size);
    if (next.y > prev.y + size * .75 || (Math.abs(next.y - prev.y) < size * .35 &&
          Math.abs(next.x - prev.x) > size * 2)) complex = true;
  }
  if (complex) return { kind: 'complex' };
  if (lines.length === 0 || lines.map(l => l.text).join('').replace(/[^\p{L}\p{N}]/gu,'').length < 4) {
    return { kind: 'empty' };
  }
  const paragraphs: string[] = [];
  let paragraph = '';
  let prev: Line | undefined;
  for (const next of lines) {
    const size = prev ? Math.max(prev.size,next.size) : next.size;
    if (prev && (prev.y - next.y > size * 1.8 || Math.abs(next.x - prev.x) > size * 1.5 ||
        Math.max(prev.size,next.size) / Math.min(prev.size,next.size) > 1.25)) {
      if (paragraph) paragraphs.push(paragraph);
      paragraph = '';
    }
    paragraph += (paragraph ? ' ' : '') + next.text;
    prev = next;
  }
  if (paragraph) paragraphs.push(paragraph);
  return { kind: 'ready', paragraphs };
}

/** Consume only one page's streaming text with a bounded buffer. Cancel on navigation,
 * limit overflow, or timeout; the original viewer remains available. */
export async function readReflowStream(stream: ReadableStream<{items: unknown[]}>, signal: AbortSignal): Promise<ReflowResult> {
  const reader = stream.getReader();
  const items: unknown[] = [];
  let chars = 0;
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    if (signal.aborted) throw new DOMException('Cancelled','AbortError');
    while (!signal.aborted) {
      const { value, done } = await reader.read();
      if (signal.aborted) throw new DOMException('Cancelled','AbortError');
      if (done) return reflowItems(items);
      for (const item of value.items) {
        if (textItem(item)) chars += item.str.length;
        if (chars > REFLOW_LIMITS.chars || items.length >= REFLOW_LIMITS.items) return { kind: 'limit' };
        items.push(item);
      }
    }
    throw new DOMException('Cancelled','AbortError');
  } finally {
    signal.removeEventListener('abort', cancel);
    cancel();
    reader.releaseLock();
  }
}
