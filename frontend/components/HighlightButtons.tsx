'use client';

import { useState } from 'react';
import { COLOURS, COLOUR_NAMES, type Colour, lastColour, rememberColour } from '@/lib/highlights';
import styles from './Reader.module.css';

/** In a selection bar: Highlight (in the last colour used), a dot per colour, and Highlight + note. */
export function HighlightButtons({ onHighlight }: { onHighlight: (color: Colour, withNote: boolean) => void }) {
  const [colour, setColour] = useState<Colour>(lastColour);
  const pick = (c: Colour, withNote: boolean) => {
    rememberColour(c);
    setColour(c);
    onHighlight(c, withNote);
  };
  return (
    <>
      <button onClick={() => pick(colour, false)} style={{ boxShadow: `inset 0 -3px 0 ${COLOURS[colour].fill}` }}>
        Highlight
      </button>
      {COLOUR_NAMES.filter((c) => c !== colour).map((c) => (
        <button key={c} className={styles.colourDot} onClick={() => pick(c, false)} aria-label={`Highlight ${COLOURS[c].label.toLowerCase()}`} style={{ background: COLOURS[c].fill }} />
      ))}
      <button onClick={() => pick(colour, true)}>Highlight + note</button>
    </>
  );
}

/** Dots to recolour a saved highlight (in the Notes panel). */
export function ColourDots({ value, onPick }: { value: string; onPick: (c: Colour) => void }) {
  return (
    <span className={styles.colourDots} role="radiogroup" aria-label="Highlight colour">
      {COLOUR_NAMES.map((c) => (
        <button
          key={c}
          role="radio"
          aria-checked={value === c}
          aria-label={COLOURS[c].label}
          className={styles.colourDot}
          style={{ background: COLOURS[c].fill }}
          onClick={() => value !== c && onPick(c)}
        />
      ))}
    </span>
  );
}
