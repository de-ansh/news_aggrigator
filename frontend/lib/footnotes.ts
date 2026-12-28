// Footnotes: which links point at a note, and the note's text for a pop-up.

export type LinkFacts = {
  hash: boolean; // the link goes to a place (#id), not just another page
  text: string;
  inSup: boolean;
  linkType: string; // epub:type
  linkRole: string;
  targetType: string; // of the target or the note that holds it
  targetRole: string;
  targetClass: string;
};

const NOTE_TYPES = /\b(footnote|endnote|rearnote|note)\b/;
const MARKER = /^(\[\s*\d{1,3}\s*\]|\(\s*\d{1,3}\s*\)|[*†‡§¶]+|\d{1,3})$/;

export function isNoteLink(l: LinkFacts): boolean {
  if (/\bnoteref\b/.test(l.linkType) || l.linkRole === 'doc-noteref') return true;
  if (!l.hash) return false;
  if (NOTE_TYPES.test(l.targetType) || /^doc-(foot|end)note/.test(l.targetRole) || /note/i.test(l.targetClass)) return true;
  const t = l.text.trim();
  // A bare number only when raised (12 in <sup>); bracketed numbers and note symbols on their own.
  return MARKER.test(t) && (l.inSup || !/^\d+$/.test(t));
}

/** The note as plain text, without the "↩" link back to where it was referenced. */
export const noteText = (text: string) =>
  text
    .replace(/[↩⤴]\uFE0E?\uFE0F?/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const OPS = 'http://www.idpf.org/2007/ops';
// epub:type is namespaced in XHTML chapters and a plain attribute in HTML, so read it both ways.
const epubType = (el: Element | null | undefined) => (el ? (el.getAttributeNS(OPS, 'type') ?? el.getAttribute('epub:type') ?? '') : '');
const isHolder = (el: Element) => !!epubType(el) || el.hasAttribute('role') || /^(aside|li|p|div|section)$/i.test(el.localName);

/** The element holding a note: the target itself, or the note around it (when the target is a small anchor inside it). */
export function noteElement(target: Element): Element {
  for (let el: Element | null = target, n = 0; el && n < 4; el = el.parentElement, n++) {
    if (el.localName === 'body') break;
    if (isHolder(el) && (el.textContent ?? '').trim().length > 1) return el;
  }
  return target;
}

/** Facts about a link, read from the DOM, and the element it points at, if it's on this document. */
export function linkFacts(a: HTMLAnchorElement | Element, target: Element | null): LinkFacts {
  const href = a.getAttribute('href') ?? a.getAttributeNS('http://www.w3.org/1999/xlink', 'href') ?? '';
  const holder = target ? noteElement(target) : null;
  return {
    hash: href.includes('#'),
    text: a.textContent ?? '',
    inSup: !!a.closest('sup') || !!a.querySelector('sup'),
    linkType: epubType(a),
    linkRole: a.getAttribute('role') ?? '',
    targetType: `${epubType(target)} ${epubType(holder)}`,
    targetRole: target?.getAttribute('role') || holder?.getAttribute('role') || '',
    targetClass: `${target?.getAttribute('class') ?? ''} ${holder?.getAttribute('class') ?? ''}`,
  };
}
