'use client';

import { useCallback, useEffect, useState } from 'react';
import { Mark, NewMark, addMark, deleteMark, fetchMarks, updateMarkNote } from './api';

/** A book's or an article's marks (owner "books/<id>" or "articles/<id>"), kept on the server so they follow the reader. */
export function useMarks(owner: string) {
  const [marks, setMarks] = useState<Mark[]>([]);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    setMarks([]); // another article or book: never show the last one's marks on it
    fetchMarks(owner).then(setMarks).catch(() => {}); // offline with nothing stored yet: no marks shown
  }, [owner]);

  // Changes need the server; offline they fail and say so, rather than being lost later.
  const fail = useCallback(() => {
    setProblem("Couldn't save. Check your connection and try again.");
    setTimeout(() => setProblem(null), 4000);
  }, []);

  const add = useCallback(
    async (mark: NewMark) => {
      try {
        const created = await addMark(owner, mark);
        setMarks((ms) => [...ms, created]);
        return created;
      } catch {
        fail();
        return null;
      }
    },
    [owner, fail],
  );

  const setNote = useCallback(
    async (id: number, note: string) => {
      try {
        const updated = await updateMarkNote(owner, id, note);
        setMarks((ms) => ms.map((m) => (m.id === id ? updated : m)));
        return true;
      } catch {
        fail();
        return false;
      }
    },
    [owner, fail],
  );

  const remove = useCallback(
    async (id: number) => {
      try {
        await deleteMark(owner, id);
        setMarks((ms) => ms.filter((m) => m.id !== id));
      } catch {
        fail();
      }
    },
    [owner, fail],
  );

  return { marks, add, setNote, remove, problem };
}
