'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { type SpeechChunk, splitForSpeech } from '@/lib/read-aloud';
import styles from './Reader.module.css';

const RATE_KEY = 'reader-speech-rate';
const RATES = [0.8, 1, 1.25, 1.5, 2];

export const canReadAloud = () => typeof window !== 'undefined' && 'speechSynthesis' in window;

type Props = {
  /** The text from where the reader is, as it comes (a PDF or EPUB loads its pages along the way). */
  source: () => AsyncIterator<SpeechChunk>;
  onClose: () => void;
};

/** A small player that reads the text aloud, chunk by chunk, and shows each chunk as it starts. */
export function ReadAloud({ source, onClose }: Props) {
  const [playing, setPlaying] = useState(false);
  const [done, setDone] = useState(false);
  const [rate, setRate] = useState(() => Number(typeof localStorage !== 'undefined' && localStorage.getItem(RATE_KEY)) || 1);
  const iterator = useRef<AsyncIterator<SpeechChunk> | null>(null);
  const pieces = useRef<string[]>([]);
  const at = useRef(0);
  const run = useRef(0); // bumped on pause and stop, so a finished utterance from before doesn't carry on
  const utterance = useRef<SpeechSynthesisUtterance | null>(null); // kept: Chrome drops onend for collected utterances
  const rateRef = useRef(rate);
  rateRef.current = rate;

  const speakFrom = useCallback(async (myRun: number) => {
    while (run.current === myRun) {
      if (at.current >= pieces.current.length) {
        const next = await iterator.current?.next();
        if (run.current !== myRun) return;
        if (!next || next.done) {
          setPlaying(false);
          setDone(true);
          return;
        }
        pieces.current = splitForSpeech(next.value.text);
        at.current = 0;
        next.value.show?.();
        continue;
      }
      const u = new SpeechSynthesisUtterance(pieces.current[at.current]);
      u.rate = rateRef.current;
      u.lang = document.documentElement.lang || 'en';
      utterance.current = u;
      const finished = await new Promise<boolean>((resolve) => {
        u.onend = () => resolve(true);
        u.onerror = (e) => resolve(e.error !== 'interrupted' && e.error !== 'canceled');
        speechSynthesis.speak(u);
      });
      if (run.current !== myRun) return;
      if (!finished) return setPlaying(false);
      at.current++;
    }
  }, []);

  const play = () => {
    // Speaking during the tap itself lets iPhone and iPad speak the rest, which starts after the text has loaded.
    speechSynthesis.cancel();
    speechSynthesis.speak(new SpeechSynthesisUtterance(''));
    if (!iterator.current || done) {
      iterator.current = source();
      pieces.current = [];
      at.current = 0;
      setDone(false);
    }
    setPlaying(true);
    void speakFrom(++run.current);
  };

  // Pause is a stop that remembers the piece: speechSynthesis.pause() doesn't work on Android Chrome.
  const pause = () => {
    run.current++;
    speechSynthesis.cancel();
    setPlaying(false);
  };

  const close = useCallback(() => {
    run.current++;
    speechSynthesis.cancel();
    onClose();
  }, [onClose]);

  useEffect(() => {
    play();
    return () => {
      run.current++;
      speechSynthesis.cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- starts once, when opened
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      close();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [close]);

  const changeRate = (r: number) => {
    setRate(r);
    localStorage.setItem(RATE_KEY, String(r));
    if (playing) {
      // The new speed takes effect from the start of the current piece.
      rateRef.current = r;
      run.current++;
      speechSynthesis.cancel();
      void speakFrom(++run.current);
    }
  };

  return (
    <div className={styles.readAloud} role="region" aria-label="Read aloud">
      {playing ? (
        <button onClick={pause} aria-label="Pause">
          ⏸
        </button>
      ) : (
        <button onClick={play} aria-label={done ? 'Read again' : 'Play'}>
          ▶
        </button>
      )}
      <span className={styles.readAloudState}>{done ? 'Finished' : playing ? 'Reading aloud' : 'Paused'}</span>
      <select value={rate} onChange={(e) => changeRate(Number(e.target.value))} aria-label="Speed">
        {RATES.map((r) => (
          <option key={r} value={r}>
            {r}×
          </option>
        ))}
      </select>
      <button onClick={close} aria-label="Stop reading aloud">
        ✕
      </button>
    </div>
  );
}
