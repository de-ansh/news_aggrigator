/** The sections Clean Reader starts with; the owner can type any other. */
export const SECTIONS = ['Engineering Blogs · 2026', 'AI & ML', 'Company engineering', 'Cloud & infrastructure', 'Databases & data', 'Security & identity', 'Newsletters & communities', 'Personal blogs', 'Languages & tools', 'Postmortems'];

/** Items under section headings, in the order they came; ones with no section go last, under "Other". */
export function bySection<T extends { section?: string }>(items: T[]): { name: string; items: T[] }[] {
  const out = new Map<string, T[]>();
  for (const item of [...items.filter((i) => i.section), ...items.filter((i) => !i.section)]) {
    const name = item.section || 'Other';
    out.set(name, [...(out.get(name) ?? []), item]);
  }
  return [...out].map(([name, items]) => ({ name, items }));
}
