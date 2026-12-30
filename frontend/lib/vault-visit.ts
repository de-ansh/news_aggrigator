/** A fragment contains only an opaque mark ID. The server never receives the fragment or private quote. */
export function markIdFromFragment(fragment: string): number | null {
  const match = /^#mark-([1-9]\d{0,14})$/.exec(fragment);
  const id = match ? Number(match[1]) : 0;
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}
export const isMarkFragment = (s: string) => s.startsWith('#mark-');
const normalized = (s: string) => s.replace(/\s+/g, ' ').trim();
/** The original excerpt is capped at 2,000 characters when selected. Never match an unrelated range. */
export function agreesWithExcerpt(text: string, excerpt: string): boolean {
  const quote=normalized(excerpt), actual=normalized(text);
  return Boolean(quote && (actual === quote || (quote.length === 2000 && actual.startsWith(quote))));
}
export function verifiedSpan(text: string, start: number, end: number, excerpt: string): {start:number;end:number}|null {
  if(Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&start>=0&&end>start&&end<=text.length&&agreesWithExcerpt(text.slice(start,end),excerpt))return {start,end};
  // A modified article may have shifted the passage. Recover only one exact sufficiently long quote.
  const quote=normalized(excerpt);
  if(quote.length<25)return null;
  const pattern=quote.split(' ').map(w=>w.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('\\s+');
  const matches=text.matchAll(new RegExp(pattern,'g'));
  const first=matches.next();if(first.done||!matches.next().done)return null;
  return {start:first.value.index!,end:first.value.index!+first.value[0].length};
}
