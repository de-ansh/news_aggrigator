import type { Mark } from './api';

/** Highlight colours, as the server accepts them (backend/src/books/routes.ts). */
export const COLOURS = {
  yellow: { label: 'Yellow', fill: '#f5c400', css: 'rgba(245, 196, 0, 0.38)' },
  green: { label: 'Green', fill: '#4cc36a', css: 'rgba(76, 195, 106, 0.35)' },
  blue: { label: 'Blue', fill: '#4a9df8', css: 'rgba(74, 157, 248, 0.33)' },
  pink: { label: 'Pink', fill: '#f067a6', css: 'rgba(240, 103, 166, 0.33)' },
} as const;
export type Colour = keyof typeof COLOURS;
export const COLOUR_NAMES = Object.keys(COLOURS) as Colour[];

const LAST_KEY = 'reader-highlight-colour';
export const lastColour = (): Colour => {
  const c = typeof localStorage !== 'undefined' ? localStorage.getItem(LAST_KEY) : null;
  return c && c in COLOURS ? (c as Colour) : 'yellow';
};
export const rememberColour = (c: Colour) => localStorage.setItem(LAST_KEY, c);
export const colourOf = (m: Pick<Mark, 'color'>): Colour => (m.color in COLOURS ? (m.color as Colour) : 'yellow');

/** Highlights and notes as Markdown: a title, then each highlight as a quote, with where it is and its note. */
export function marksMarkdown(title: string, marks: Mark[], where: (m: Mark) => string | null): string {
  const highlights = marks.filter((m) => m.kind === 'highlight');
  const head = [`# ${title}`, '', highlights.length ? `${highlights.length} highlight${highlights.length === 1 ? '' : 's'}, exported from Clean Reader.` : 'No highlights yet.', ''];
  const items = highlights.map((m) => {
    const lines = [m.excerpt.split('\n').map((l) => `> ${l}`).join('\n'), '', `— ${[where(m), colourOf(m)].filter(Boolean).join(' · ')}`, ''];
    if (m.note.trim()) lines.push(m.note.trim(), '');
    return lines.join('\n');
  });
  return head.join('\n') + '\n' + items.join('\n---\n\n');
}

/** Saves text as a file on the reader's device. */
export function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name.replace(/[\\/:*?"<>|]+/g, ' ').trim() + '.md';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
