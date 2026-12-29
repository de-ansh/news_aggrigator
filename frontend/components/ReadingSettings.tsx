'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULTS, SIZE_MAX, SIZE_MIN, Settings, parseSettings, resolveTheme } from '@/lib/reading';
import { showTheme } from '@/lib/theme';
import styles from './ReadingSettings.module.css';

const KEY = 'reader.settings';
const PDF_THEME_KEY = 'reader.epub.theme'; // the PDF reader's Light/Dark; kept in step so books share one choice

/** The reading settings on this device, the theme actually shown (Auto resolved), and a way to change them. */
export function useReadingSettings() {
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const [prefersDark, setPrefersDark] = useState(false);
  const [loaded, setLoaded] = useState(false); // the saved settings are read (DEFAULTS until then)
  useEffect(() => {
    setSettings(parseSettings(localStorage.getItem(KEY), { size: localStorage.getItem('reader.epub.fontSize'), theme: localStorage.getItem(PDF_THEME_KEY) }));
    setLoaded(true);
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const update = () => setPrefersDark(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);
  const change = useCallback((next: Partial<Settings>) => {
    setSettings((s) => {
      const v = { ...s, ...next };
      localStorage.setItem(KEY, JSON.stringify(v));
      if (next.theme && next.theme !== 'auto') localStorage.setItem(PDF_THEME_KEY, next.theme === 'dark' ? 'dark' : 'light');
      return v;
    });
  }, []);
  useEffect(() => {
    if (loaded) showTheme(settings.theme); // the whole app, not only this page, so the list matches what you read
  }, [loaded, settings.theme]);
  return { settings, theme: resolveTheme(settings.theme, prefersDark), change, loaded };
}

function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className={styles.row}>
      <span>{label}</span>
      <div className={styles.segmented} role="group" aria-label={label}>
        {options.map(([v, text]) => (
          <button key={v} aria-pressed={value === v} onClick={() => onChange(v)}>
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The "Aa" button and its panel: text size, font, line spacing, width and theme. */
export function ReadingSettings({ settings, change, showWidth = true, showLayout = false }: { settings: Settings; change: (s: Partial<Settings>) => void; showWidth?: boolean; showLayout?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent) {
        if (e.key !== 'Escape') return;
        e.stopPropagation(); // Escape closes the panel only: on an article page it would also go back to the list
        setOpen(false);
      } else if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);
  const size = (d: number) => change({ size: Math.min(SIZE_MAX, Math.max(SIZE_MIN, settings.size + d)) });
  return (
    <div className={styles.wrap} ref={ref}>
      <button className={styles.aa} onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label="Reading settings">
        Aa
      </button>
      {open && (
        <div className={styles.panel} role="dialog" aria-label="Reading settings">
          <div className={styles.row}>
            <span>Text size</span>
            <div className={styles.segmented}>
              <button onClick={() => size(-10)} disabled={settings.size <= SIZE_MIN} aria-label="Smaller text">
                A−
              </button>
              <button disabled aria-live="polite">
                {settings.size}%
              </button>
              <button onClick={() => size(10)} disabled={settings.size >= SIZE_MAX} aria-label="Larger text">
                A+
              </button>
            </div>
          </div>
          <Choice label="Font" value={settings.font} options={[['serif', 'Serif'], ['sans', 'Sans']]} onChange={(font) => change({ font })} />
          <Choice label="Spacing" value={settings.spacing} options={[['tight', 'Tight'], ['normal', 'Normal'], ['loose', 'Loose']]} onChange={(spacing) => change({ spacing })} />
          <Choice label="Alignment" value={settings.align} options={[['left', 'Left'], ['justify', 'Justified']]} onChange={(align) => change({ align })} />
          {showWidth && <Choice label="Width" value={settings.width} options={[['narrow', 'Narrow'], ['normal', 'Normal'], ['wide', 'Wide']]} onChange={(width) => change({ width })} />}
          {showLayout && <Choice label="Page turns" value={settings.layout} options={[['pages', 'Pages'], ['scroll', 'Scroll']]} onChange={(layout) => change({ layout })} />}
          <Choice label="Theme" value={settings.theme} options={[['auto', 'Auto'], ['light', 'Light'], ['sepia', 'Sepia'], ['dark', 'Dark']]} onChange={(theme) => change({ theme })} />
        </div>
      )}
    </div>
  );
}
