import { type Format, formatOf } from './book-formats.ts';
type Shelvable = { progress: { finished: boolean; updatedAt: string } | null };

/** Splits a library into the Library page's shelves. "Continue reading" is the 3 most recently read unfinished books. */
export function shelves<T extends Shelvable>(books: T[]): { continueReading: T[]; reading: T[]; finished: T[]; notStarted: T[] } {
  const reading = books
    .filter((b) => b.progress && !b.progress.finished)
    .sort((x, y) => Date.parse(y.progress!.updatedAt) - Date.parse(x.progress!.updatedAt));
  return {
    continueReading: reading.slice(0, 3),
    reading,
    finished: books.filter((b) => b.progress?.finished),
    notStarted: books.filter((b) => !b.progress),
  };
}

const words = (s: string) => s.toLowerCase().replace(/\.(pdf|epub)$/, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Books whose title or author has every word of the query (any order, any case; underscores and dashes count as spaces). */
export function searchBooks<T extends { title: string; author?: string }>(books: T[], query: string): T[] {
  const wanted = words(query);
  return books.filter((b) => {
    const have = [...words(b.title), ...words(b.author ?? '')].join(' ');
    return wanted.every((w) => have.includes(w));
  });
}

export type SortBy = 'read' | 'added' | 'title';
export type Kind = 'all' | Format;
type Arrangeable = { title: string; mimeType: string; addedAt: string; progress: { updatedAt: string } | null };

/** The Library's sort and format filter. "Recently read" falls back to when a book was added, for unread books. */
export function arrange<T extends Arrangeable>(books: T[], sort: SortBy, kind: Kind): T[] {
  const wanted = books.filter((b) => kind === 'all' || formatOf(b.mimeType) === kind);
  const touched = (b: T) => Date.parse(b.progress?.updatedAt ?? b.addedAt);
  const compare: Record<SortBy, (x: T, y: T) => number> = {
    read: (x, y) => touched(y) - touched(x),
    added: (x, y) => Date.parse(y.addedAt) - Date.parse(x.addedAt),
    title: (x, y) => x.title.localeCompare(y.title, undefined, { sensitivity: 'base', numeric: true }),
  };
  return [...wanted].sort(compare[sort]);
}

/** Under a book: "Page 120 · 32%" for a PDF (its position is the page), "32%" for an EPUB, or New / Finished. */
export function progressLabel(b: { mimeType: string; progress: { position: string; percent: number; finished: boolean } | null }): string {
  if (!b.progress) return 'New';
  if (b.progress.finished) return 'Finished';
  const percent = `${Math.round(b.progress.percent * 100)}%`;
  return b.mimeType === 'application/pdf' && /^\d+$/.test(b.progress.position) ? `Page ${b.progress.position} · ${percent}` : percent;
}
