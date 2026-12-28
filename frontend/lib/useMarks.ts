'use client';

import { useCallback, useEffect, useState } from 'react';
import { Mark, NewMark, addMark, deleteMark, fetchMarks, updateMark } from './api';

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

  const change = useCallback(
    async (id: number, edit: { note?: string; color?: string }) => {
      try {
        const updated = await updateMark(owner, id, edit);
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

  const setNote = useCallback((id: number, note: string) => change(id, { note }), [change]);
  const setColor = useCallback((id: number, color: string) => change(id, { color }), [change]);

  return { marks, add, setNote, setColor, remove, problem };
}
