'use client';

import { useCallback, useEffect, useState } from 'react';
import { Mark, NewMark, addMark, deleteMark, fetchMarks, updateMarkNote } from './api';

/** A book's bookmarks and highlights, kept on the server so they follow the reader across devices. */
export function useMarks(bookId: number) {
  const [marks, setMarks] = useState<Mark[]>([]);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    fetchMarks(bookId).then(setMarks).catch(() => {}); // offline with nothing stored yet: no marks shown
  }, [bookId]);

  // Changes need the server; offline they fail and say so, rather than being lost later.
  const fail = useCallback(() => {
    setProblem("Couldn't save. Check your connection and try again.");
    setTimeout(() => setProblem(null), 4000);
  }, []);

  const add = useCallback(
    async (mark: NewMark) => {
      try {
        const created = await addMark(bookId, mark);
        setMarks((ms) => [...ms, created]);
        return created;
      } catch {
        fail();
        return null;
      }
    },
    [bookId, fail],
  );

  const setNote = useCallback(
    async (id: number, note: string) => {
      try {
        const updated = await updateMarkNote(bookId, id, note);
        setMarks((ms) => ms.map((m) => (m.id === id ? updated : m)));
        return true;
      } catch {
        fail();
        return false;
      }
    },
    [bookId, fail],
  );

  const remove = useCallback(
    async (id: number) => {
      try {
        await deleteMark(bookId, id);
        setMarks((ms) => ms.filter((m) => m.id !== id));
      } catch {
        fail();
      }
    },
    [bookId, fail],
  );

  return { marks, add, setNote, remove, problem };
}
