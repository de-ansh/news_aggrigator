/** Which way a tap turns the page: left third back, right third forward, middle nothing. x is 0..1 across the page. */
export function tapSide(x: number): 'prev' | 'next' | null {
  if (x < 1 / 3) return 'prev';
  if (x > 2 / 3) return 'next';
  return null;
}
