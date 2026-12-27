/** Whether a finished horizontal drag turns the page: past a fifth of the page, or a quick flick. Mostly vertical is never a turn. */
export function swipeTurn({ dx, dy, ms, width }: { dx: number; dy: number; ms: number; width: number }): 'next' | 'prev' | null {
  if (Math.abs(dy) > Math.abs(dx) || Math.abs(dx) < 30) return null;
  const far = Math.abs(dx) > width / 5;
  const flick = Math.abs(dx) / Math.max(ms, 1) > 0.5; // px per ms
  if (!far && !flick) return null;
  return dx < 0 ? 'next' : 'prev';
}

/** Two pages side by side only when each would still be readable: a wide, landscape reading area. */
export function defaultSpread(width: number, height: number): boolean {
  return width >= 1100 && width > height;
}
