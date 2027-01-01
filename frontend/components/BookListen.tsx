'use client';
import { useEffect, useState } from 'react';
import { neuralVoiceAvailable } from '@/lib/api';
import type { SpeechChunk } from '@/lib/read-aloud';
import { BackgroundAudio } from './BackgroundAudio';
import { ReadAloud } from './ReadAloud';

export type BookVoice = 'natural' | 'device';

/** Whether the server's private natural voice is on: null while checking. */
export function useNaturalVoice(): boolean | null {
  const [natural, setNatural] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    neuralVoiceAvailable().then(ok => live && setNatural(ok)).catch(() => live && setNatural(false));
    return () => { live = false; };
  }, []);
  return natural;
}

/** The book player: the natural voice (server audio, keeps playing with the screen off) or an on-device voice. */
export function BookListen({ voice, source, title, onClose, onDevice }: {
  voice: BookVoice; source: () => AsyncIterator<SpeechChunk>; title?: string; onClose: () => void; onDevice?: () => void;
}) {
  if (voice === 'device') return <ReadAloud source={source} onClose={onClose} title={title} />;
  return <BackgroundAudio key="natural" source={source} onClose={onClose} title={title ?? "Reading aloud"} rate={1} initialVoice="neural-ljspeech" continuous prepareOnOpen
    continuity={onDevice && <button type="button" onClick={onDevice}>Use device voice</button>} />;
}
