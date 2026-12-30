'use client';

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { type SpeechChunk, rankLocalVoices, selectLocalVoice, readingVoiceLocales, VOICE_SAMPLE, splitForSpeech, waitForSpeech } from '@/lib/read-aloud';
import styles from './Reader.module.css';
import { claimAudioFocus, onAudioFocus, releaseAudioFocus, PRIVATE_CLEARED_EVENT } from '@/lib/reader-audio-focus';
import {ReaderGlyph} from './ReaderGlyph';
import { BackgroundAudio } from './BackgroundAudio';

const RATE_KEY = 'reader-speech-rate';
const VOICE_KEY = 'reader-speech-voice';
const MAX_UTTERANCE_CHARS = 140;
const localVoiceHelp = 'No matching on-device voice is available. Choose another installed voice, download local voice data in your device text-to-speech settings, or choose Background playback.';
const voiceLocales = () => readingVoiceLocales(document.documentElement.lang, navigator.languages ?? [navigator.language]);
function availableVoices() {
  try { return rankLocalVoices(speechSynthesis.getVoices(), voiceLocales()); } catch { return []; }
}
const RATES = [0.8, 1, 1.25, 1.5, 2];

export const canReadAloud = () => typeof window !== 'undefined' && 'speechSynthesis' in window;

type Props = {
  /** The text from where the reader is, as it comes (a PDF or EPUB loads its pages along the way). */
  source: () => AsyncIterator<SpeechChunk>;
  onClose: () => void;
  title?: string;
  continuity?: ReactNode;
  onSwitchToBackground?:()=>void;
};

/** A small player that reads the text aloud, chunk by chunk, and shows each chunk as it starts. */
export function ReadAloud({ source, onClose, title='Reading aloud', continuity, onSwitchToBackground }: Props) {
  const [playing, setPlaying] = useState(false);
  const [settingsOpen,setSettingsOpen]=useState(false);
  const settingsId=useId();
  const [background,setBackground]=useState(false);
  const [done, setDone] = useState(false);
  const [message,setMessage]=useState('');
  const [voices,setVoices]=useState<SpeechSynthesisVoice[]>([]);
  const [previewing,setPreviewing]=useState(false);
  const [voice,setVoice]=useState('');
  const [rate, setRate] = useState(() => Number(typeof localStorage !== 'undefined' && localStorage.getItem(RATE_KEY)) || 1);
  const iterator = useRef<AsyncIterator<SpeechChunk> | null>(null);
  const nextPending=useRef<Promise<IteratorResult<SpeechChunk>>|null>(null);
  const settleUtterance=useRef<(()=>void)|null>(null);
  const pieces = useRef<string[]>([]);
  const announce=useRef<(()=>void)|undefined>(undefined);
  const at = useRef(0);
  const run = useRef(0); // bumped on pause and stop, so a finished utterance from before doesn't carry on
  const utterance = useRef<SpeechSynthesisUtterance | null>(null); // kept: Chrome drops onend for collected utterances
  const preferredVoice=useRef('');
  // The inventory can change while reading; resolve a fresh explicit local
  // voice at each utterance instead of ever falling back to a remote default.
  const currentVoice=()=>selectLocalVoice(availableVoices(),preferredVoice.current,voiceLocales());
  const activeVoice=voices.length?selectLocalVoice(voices,voice,voiceLocales()):null;
  const recommendedVoice=voices.length?selectLocalVoice(voices,'',voiceLocales()):null;
  const rateRef = useRef(rate);
  rateRef.current = rate;

  useEffect(()=>{
    try{preferredVoice.current=localStorage.getItem(VOICE_KEY)??'';}catch{}
    setVoice(preferredVoice.current);
    const load=()=>setVoices(availableVoices());
    load(); speechSynthesis.addEventListener('voiceschanged',load);
    return ()=>speechSynthesis.removeEventListener('voiceschanged',load);
  },[]);
  const speakFrom = useCallback(async (myRun: number) => {
    let retried=false;
    try {
    while (run.current === myRun) {
      if (at.current >= pieces.current.length) {
        if(!iterator.current){setPlaying(false);return;}
        const waiting=nextPending.current??Promise.resolve(iterator.current.next());
        nextPending.current=waiting;
        const next=await waiting;
        if (run.current !== myRun) return;
        if(nextPending.current===waiting)nextPending.current=null;
        if (!next || next.done) {
          setPlaying(false);
          setDone(true);
          return;
        }
        pieces.current = splitForSpeech(next.value.text,MAX_UTTERANCE_CHARS);
        at.current = 0;
        announce.current=next.value.onNarrated;
        next.value.show?.();
        continue;
      }
      const local=currentVoice();
      if(!local){setMessage(localVoiceHelp);setPlaying(false);return;}
      const u = new SpeechSynthesisUtterance(pieces.current[at.current]);
      u.rate = rateRef.current;
      u.voice=local;u.lang=local.lang;
      utterance.current = u;
      const began=()=>{if(run.current===myRun&&utterance.current===u){const notify=announce.current;announce.current=undefined;notify?.();}};
      u.onstart=began;
      const task=waitForSpeech(u,()=>speechSynthesis.speak(u),Math.max(25_000,u.text.length*200/rateRef.current));
      settleUtterance.current=task.cancel;
      const finished=await task.result;
      if(settleUtterance.current===task.cancel)settleUtterance.current=null;
      if (run.current !== myRun) return;
      if(finished)began(); // a completed utterance proves it played, even if onstart was omitted
      u.onstart=null;utterance.current=null;
      if (!finished) {
        speechSynthesis.cancel();
        if(!retried&&document.visibilityState==='visible'){retried=true;continue;}
        setMessage('Device voice paused. Tap Play to resume at the same point, or use Background playback.');
        return setPlaying(false);
      }
      retried=false;
      at.current++;
    }
    } catch {
      if(run.current===myRun){utterance.current=null;announce.current=undefined;nextPending.current=null;iterator.current=null;pieces.current=[];at.current=0;setMessage('Could not continue reading. Tap Play to retry from this page.');setPlaying(false);}
    }
  }, []);

  const play = () => {
    setMessage('');
    settleUtterance.current?.();run.current++;speechSynthesis.cancel();setPreviewing(false);
    const local=currentVoice();
    if(!local){setPlaying(false);setMessage(localVoiceHelp);return;}
    claimAudioFocus('speech');
    // Prime the chosen on-device voice in the tap itself for iOS, never an
    // unspecified default engine. Content still starts only after this check.
    const prime=new SpeechSynthesisUtterance('');
    prime.voice=local;prime.lang=local.lang;
    try{speechSynthesis.speak(prime);}catch{setMessage('Device voice could not start. Try another installed voice.');setPlaying(false);return;}
    if (!iterator.current || done) {
      iterator.current = source();
      nextPending.current=null;
      pieces.current = [];
      announce.current=undefined;
      at.current = 0;
      setDone(false);
    }
    setPlaying(true);
    void speakFrom(++run.current);
  };

  // Pause is a stop that remembers the piece: speechSynthesis.pause() doesn't work on Android Chrome.
  const pause = () => {
    run.current++;
    settleUtterance.current?.();
    speechSynthesis.cancel();
    setPlaying(false);
    setPreviewing(false);
  };

  const close = useCallback(() => {
    run.current++;
    settleUtterance.current?.();
    speechSynthesis.cancel();
    releaseAudioFocus('speech');
    onClose();
  }, [onClose]);

  useEffect(() => {
    play();
    return () => {
      run.current++;
      settleUtterance.current?.();
      speechSynthesis.cancel();
      releaseAudioFocus('speech');
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- starts once, when opened
  }, []);

  useEffect(()=>{
    const off=onAudioFocus('speech',close);
    const storage=(event:StorageEvent)=>{if(event.key==='reader.offlineGeneration')close();};
    window.addEventListener(PRIVATE_CLEARED_EVENT,close);
    window.addEventListener('storage',storage);
    return()=>{off();window.removeEventListener(PRIVATE_CLEARED_EVENT,close);window.removeEventListener('storage',storage);};
  },[close]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      if(settingsOpen){setSettingsOpen(false);return;}
      close();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [close,settingsOpen]);

  const changeVoice=(uri:string)=>{
    setVoice(uri);preferredVoice.current=uri;
    try{localStorage.setItem(VOICE_KEY,uri);}catch{}
    if(previewing){pause();setMessage('');}
    if(playing){run.current++;settleUtterance.current?.();speechSynthesis.cancel();void speakFrom(++run.current);}
  };
  const audition = async () => {
    pause();setMessage('');
    const local=currentVoice();
    if(!local){setMessage(localVoiceHelp);return;}
    claimAudioFocus('speech');
    const myRun=++run.current;
    setPreviewing(true);
    const u=new SpeechSynthesisUtterance(VOICE_SAMPLE);
    u.voice=local;u.lang=local.lang;u.rate=rateRef.current;
    utterance.current=u;
    const task=waitForSpeech(u,()=>speechSynthesis.speak(u),30_000);
    settleUtterance.current=task.cancel;
    const finished=await task.result;
    if(settleUtterance.current===task.cancel)settleUtterance.current=null;
    if(run.current!==myRun)return;
    utterance.current=null;setPreviewing(false);
    if(!finished){speechSynthesis.cancel();setMessage('Could not play that sample. Try another installed voice.');}
  };
  const changeRate = (r: number) => {
    setRate(r);
    try{localStorage.setItem(RATE_KEY, String(r));}catch{}
    if(previewing){pause();setMessage('');}
    if (playing) {
      // The new speed takes effect from the start of the current piece.
      rateRef.current = r;
      run.current++;
      settleUtterance.current?.();
      speechSynthesis.cancel();
      void speakFrom(++run.current);
    }
  };

  if(background)return <BackgroundAudio source={source} title={title} rate={rate} onClose={close} continuity={continuity}/>;
  return (
    <div className={styles.backgroundAudio} role="region" aria-label="Read aloud">
      {settingsOpen&&<div className={`${styles.backgroundAudioSettings} ${styles.deviceVoiceSettings}`} id={settingsId} role="group" aria-label="Device voice settings">
        <label>Voice <select value={voices.some(v=>v.voiceURI===voice)?voice:''} onChange={e=>changeVoice(e.target.value)} aria-label="Voice" disabled={!voices.length}>
          <option value="">{recommendedVoice?`Recommended · ${recommendedVoice.name}`:voices.length?'Choose an installed voice':'No local voices'}</option>
          {voices.map(v=><option key={v.voiceURI} value={v.voiceURI}>{v.name} ({v.lang})</option>)}
        </select></label>
        <div className={styles.deviceVoiceActions}>
          <button onClick={previewing?pause:audition} disabled={!activeVoice} aria-label={previewing?'Stop voice sample':'Preview voice'} title="Play a short English sample with the selected local voice">{previewing?'Stop sample':'Preview voice'}</button>
          <button onClick={()=>{pause();onSwitchToBackground?.();setBackground(true);}} aria-label="Background playback">Background playback</button>
        </div>
        {continuity}
        <p>Use an installed voice, or choose private server audio for screen-off listening on supported devices.</p>
        {message===localVoiceHelp&&<p>{activeVoice?'Local voices are ready. Tap Play or preview a voice.':localVoiceHelp}</p>}
      </div>}
      {message&&<p className={styles.backgroundAudioError} role="status">{message===localVoiceHelp?(activeVoice?'Local voices are ready. Tap Play.':'No matching local voice. Open voice settings.'):message}</p>}
      <div className={styles.backgroundAudioControls}>
        <button className={styles.backgroundAudioPrimary} onClick={playing?pause:play} aria-label={playing?'Pause':done?'Read again':'Play'} title={playing?'Pause':'Play'}><ReaderGlyph name={playing?'pause':'play'}/></button>
        <div className={styles.backgroundAudioState}><strong role="status">{previewing?'Voice sample':done?'Finished':playing?'Reading aloud':'Paused'}</strong><small>On-device voice</small></div>
        <select value={rate} onChange={e=>changeRate(Number(e.target.value))} aria-label="Speed">{RATES.map(r=><option key={r} value={r}>{r}×</option>)}</select>
        <button aria-label="Voice settings" title="Voice settings" aria-expanded={settingsOpen} aria-controls={settingsOpen?settingsId:undefined} onClick={()=>setSettingsOpen(open=>!open)}><ReaderGlyph name="settings"/></button>
        <button onClick={close} aria-label="Stop reading aloud" title="Stop reading aloud"><ReaderGlyph name="close"/></button>
      </div>
    </div>
  );
}
