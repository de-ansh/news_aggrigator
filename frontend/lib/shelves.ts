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

/** Books whose title has every word of the query (any order, any case; underscores and dashes count as spaces). */
export function searchBooks<T extends { title: string }>(books: T[], query: string): T[] {
  const wanted = words(query);
  return books.filter((b) => {
    const have = words(b.title).join(' ');
    return wanted.every((w) => have.includes(w));
  });
}
