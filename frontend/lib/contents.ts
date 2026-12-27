export type ContentsEntry<T> = { label: string; depth: number; target: T };

/** A book's nested chapter list (EPUB toc, PDF outline) as one flat list in reading order, with each entry's depth. */
export function flattenContents<N, T>(
  nodes: N[] | undefined,
  label: (n: N) => string,
  children: (n: N) => N[] | undefined,
  target: (n: N) => T | null | undefined,
  depth = 0,
): ContentsEntry<NonNullable<T>>[] {
  return (nodes ?? []).flatMap((n) => {
    const text = (label(n) ?? '').replace(/\s+/g, ' ').trim();
    const to = target(n);
    const self = text && to != null ? [{ label: text, depth, target: to as NonNullable<T> }] : [];
    return [...self, ...flattenContents(children(n), label, children, target, depth + 1)];
  });
}
