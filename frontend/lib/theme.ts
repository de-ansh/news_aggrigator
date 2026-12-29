/**
 * The theme chosen under "Aa" (reading settings), or null for Auto: follow the device.
 * Self-contained on purpose: THEME_SCRIPT inlines its source, so it may not use anything from outside.
 */
export function savedTheme(store: { getItem(key: string): string | null }): 'light' | 'sepia' | 'dark' | null {
  let t: unknown = null;
  try {
    const raw = store.getItem('reader.settings');
    t = raw ? JSON.parse(raw).theme : store.getItem('reader.epub.theme'); // older saves kept only the books' Light/Dark
  } catch {}
  return t === 'light' || t === 'sepia' || t === 'dark' ? t : null;
}

/** Shows every page in the saved theme before it paints (no flash of the device's theme). */
export const THEME_SCRIPT = `try{var t=(${savedTheme.toString()})(localStorage);if(t)document.documentElement.dataset.theme=t}catch(e){}`;

/** Applies a theme choice to every page at once; Auto follows the device. */
export function showTheme(theme: 'auto' | 'light' | 'sepia' | 'dark') {
  if (theme === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
}
