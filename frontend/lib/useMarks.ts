'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Mark, NewMark, addMark, deleteMark, fetchMarks, updateMark } from './api';
import { MarkRefreshGate } from './mark-refresh';

type Scope = { owner: string; gate: MarkRefreshGate; refresh: (initial?: boolean) => void; problemTimer?: ReturnType<typeof setTimeout> };
const REFRESH_INTERVAL = 30_000;

/** Server-owned marks follow the reader across devices. Refresh on return/online and while visible, without letting
 * older GETs roll back a local edit. Offline edits fail explicitly; no mutation is silently queued or replayed. */
export function useMarks(owner: string) {
  const [view, setView] = useState<{ owner: string; marks: Mark[]; problem: string | null }>({ owner, marks: [], problem: null });
  const scope = useRef<Scope | null>(null);
  const active = useCallback((s: Scope) => scope.current === s, []);
  const patch = useCallback((s: Scope, modify: (marks: Mark[]) => Mark[]) => {
    if (active(s)) setView((v) => v.owner === s.owner ? { ...v, marks: modify(v.marks) } : v);
  }, [active]);
  const fail = useCallback((s: Scope, message = navigator.onLine ? "Couldn't save. Check your connection and try again." : 'Offline highlights are read-only. Reconnect to save changes.') => {
    if (!active(s)) return;
    clearTimeout(s.problemTimer);
    setView((v) => v.owner === s.owner ? { ...v, problem: message } : v);
    s.problemTimer = setTimeout(() => {
      if (active(s)) setView((v) => v.owner === s.owner ? { ...v, problem: null } : v);
    }, 4000);
  }, [active]);

  useEffect(() => {
    const gate = new MarkRefreshGate();
    const s: Scope = { owner, gate, refresh: () => {} };
    scope.current = s;
    setView({ owner, marks: [], problem: null });
    s.refresh = (initial = false) => {
      if (!initial && (!navigator.onLine || document.visibilityState !== 'visible')) return;
      const ticket = gate.beginRefresh();
      if (!ticket) return;
      // Initial reads may use an offline snapshot; refreshes after a successful edit must be genuinely live.
      const get = initial ? fetchMarks(owner) : fetchMarks(owner, true);
      void get.then((marks) => {
        if (active(s) && gate.accepts(ticket)) patch(s, () => marks);
      }).catch(() => {});
    };
    const refresh = () => s.refresh();
    s.refresh(true);
    window.addEventListener('online', refresh);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    // only while the tab is visible: a forgotten tab shouldn't keep the server busy
    const timer = setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, REFRESH_INTERVAL);
    return () => {
      gate.dispose();
      if (scope.current === s) scope.current = null;
      clearInterval(timer); clearTimeout(s.problemTimer);
      window.removeEventListener('online', refresh);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [owner, active, patch]);

  const mutate = useCallback(async <T,>(request: () => Promise<T>, modify: (marks: Mark[], value: T) => Mark[]): Promise<T | null> => {
    const s = scope.current;
    if (!s || s.owner !== owner) return null;
    if (!navigator.onLine) { fail(s); return null; }
    const done = s.gate.beginMutation();
    if (!done) return null;
    try {
      const value = await request();
      if (!active(s)) return null;
      patch(s, (marks) => modify(marks, value));
      return value;
    } catch { fail(s); return null; }
    finally {
      done();
      if (active(s)) s.refresh();
    }
  }, [owner, active, fail, patch]);

  const add = useCallback((mark: NewMark) => mutate(() => addMark(owner, mark), (marks, made) => [...marks.filter((m) => m.id !== made.id), made]), [owner, mutate]);
  const change = useCallback(async (id: number, edit: { note?: string; color?: string }) => {
    const result = await mutate(() => updateMark(owner, id, edit), (marks, updated) => marks.map((m) => m.id === id ? updated : m));
    return result !== null;
  }, [owner, mutate]);
  const remove = useCallback(async (id: number) => { await mutate(() => deleteMark(owner, id), (marks) => marks.filter((m) => m.id !== id)); }, [owner, mutate]);
  const setNote = useCallback((id: number, note: string) => change(id, { note }), [change]);
  const setColor = useCallback((id: number, color: string) => change(id, { color }), [change]);

  return { marks: view.owner === owner ? view.marks : [], add, setNote, setColor, remove, problem: view.owner === owner ? view.problem : null };
}
