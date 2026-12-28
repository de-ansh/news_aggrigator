/** Reading settings shared by blog articles and EPUBs, kept per device. */
export type Settings = {
  size: number; // percent of the default text size
  font: 'serif' | 'sans';
  spacing: 'tight' | 'normal' | 'loose';
  width: 'narrow' | 'normal' | 'wide';
  theme: 'auto' | 'light' | 'sepia' | 'dark';
  /** justify also hyphenates: justified lines without it leave wide gaps between words. */
  align: 'left' | 'justify';
  /** EPUBs: turn pages, or scroll through the book as one long page. */
  layout: 'pages' | 'scroll';
};
export const DEFAULTS: Settings = { size: 100, font: 'serif', spacing: 'normal', width: 'normal', theme: 'auto', align: 'left', layout: 'pages' };
export const SIZE_MIN = 80;
export const SIZE_MAX = 160;

const pick = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(v as T) ? (v as T) : fallback);

/** Saved settings, checked value by value. Before these existed, EPUBs kept only their own size and Light/Dark. */
export function parseSettings(raw: string | null, legacy: { size?: string | null; theme?: string | null }): Settings {
  let v: Record<string, unknown> = {};
  try {
    v = raw ? JSON.parse(raw) : { size: Number(legacy.size) || undefined, theme: legacy.theme ?? undefined };
  } catch {}
  const size = typeof v.size === 'number' && v.size >= SIZE_MIN && v.size <= SIZE_MAX ? v.size : DEFAULTS.size;
  return {
    size,
    font: pick(v.font, ['serif', 'sans'] as const, DEFAULTS.font),
    spacing: pick(v.spacing, ['tight', 'normal', 'loose'] as const, DEFAULTS.spacing),
    width: pick(v.width, ['narrow', 'normal', 'wide'] as const, DEFAULTS.width),
    theme: pick(v.theme, ['auto', 'light', 'sepia', 'dark'] as const, DEFAULTS.theme),
    align: pick(v.align, ['left', 'justify'] as const, DEFAULTS.align),
    layout: pick(v.layout, ['pages', 'scroll'] as const, DEFAULTS.layout),
  };
}

export function resolveTheme(theme: Settings['theme'], prefersDark: boolean): 'light' | 'sepia' | 'dark' {
  return theme === 'auto' ? (prefersDark ? 'dark' : 'light') : theme;
}

// light and dark match the site's own colours (globals.css), so Auto looks the same as before.
export const PALETTE = {
  light: { background: '#fafafa', color: '#1a1a1a', muted: '#666', bgAlt: '#f0f0f0', border: '#e0e0e0', accent: '#0066cc' },
  sepia: { background: '#f4ecd8', color: '#3b2f20', muted: '#7a6a55', bgAlt: '#ebe0c6', border: '#d8c9a6', accent: '#8a4b14' },
  dark: { background: '#1a1a1a', color: '#e8e8e8', muted: '#999', bgAlt: '#252525', border: '#333', accent: '#4da3ff' },
};
export const FONTS = { serif: "Georgia, 'Iowan Old Style', 'Times New Roman', serif", sans: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" };
export const LINE_HEIGHT = { tight: 1.45, normal: 1.75, loose: 2.05 };
export const WIDTH_PX = { narrow: 560, normal: 680, wide: 860 };

const WPM = 230;

/** Minutes left of `words` once `fraction` (0..1) has been read; at least 1 until the very end. */
export function minutesLeft(words: number, fraction: number): number {
  if (fraction >= 1) return 0;
  return Math.max(1, Math.ceil((words * (1 - fraction)) / WPM));
}

const CHARS_PER_LOCATION = 1600; // what EpubReader passes to locations.generate
const CHARS_PER_WORD = 6;
const chapterOf = (cfi: string) => cfi.slice(0, cfi.indexOf('!'));

/** Minutes left in the chapter, from the book's generated locations: the ones after `index` in the same spine item. */
export function chapterMinutesLeft(locations: string[], index: number): number | null {
  if (!locations.length || index < 0 || index >= locations.length) return null;
  const chapter = chapterOf(locations[index]);
  let left = 0;
  for (let i = index + 1; i < locations.length && chapterOf(locations[i]) === chapter; i++) left++;
  return Math.max(1, Math.ceil((left * CHARS_PER_LOCATION) / CHARS_PER_WORD / WPM));
}

/** Where each article was left, as [id, fraction scrolled] newest last (a list: object keys that are numbers lose order). */
export type Positions = [number, number][];
export function rememberPosition(list: Positions, id: number, fraction: number, max: number): Positions {
  return [...list.filter(([k]) => k !== id), [id, fraction] as [number, number]].slice(-max);
}

/** The articles before and after `id` in the list the reader opened it from. */
export function neighbours(ids: number[], id: number): { prev: number | null; next: number | null } {
  const i = ids.indexOf(id);
  if (i < 0) return { prev: null, next: null };
  return { prev: ids[i - 1] ?? null, next: ids[i + 1] ?? null };
}

/** sessionStorage: the ids of the article list last shown, in order, so an article can offer the next one. */
export const LIST_KEY = 'reader.list.ids';

/** The CSS for the alignment setting. */
export const ALIGN_CSS = {
  left: { textAlign: 'left', hyphens: 'manual' },
  justify: { textAlign: 'justify', hyphens: 'auto' },
} as const;
