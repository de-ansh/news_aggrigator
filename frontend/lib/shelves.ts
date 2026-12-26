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
