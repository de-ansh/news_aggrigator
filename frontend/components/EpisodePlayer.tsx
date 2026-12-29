'use client';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { episodeTime, playableEpisode, type ArticleMedia } from '@/lib/article-media';
import { claimAudioFocus, onAudioFocus, ownsAudioFocus, releaseAudioFocus, PRIVATE_CLEARED_EVENT } from '@/lib/reader-audio-focus';
import styles from './EpisodePlayer.module.css';

type Track = ArticleMedia & { title: string };
type Status = 'loading' | 'playing' | 'paused' | 'ended' | 'error';
type Player = { track: Track | null; status: Status; start: (media: ArticleMedia, title: string) => void; pause: () => void; stop: () => void };
const Context = createContext<Player | null>(null);
export const useEpisodePlayer = () => useContext(Context);
const SPEEDS = [0.8, 1, 1.25, 1.5, 2];
const ACTIONS: MediaSessionAction[] = ['play', 'pause', 'stop', 'seekbackward', 'seekforward', 'seekto'];
const session = () => typeof navigator !== 'undefined' && 'mediaSession' in navigator ? navigator.mediaSession : null;

/** A single native media element in the private root layout. It survives client-side navigation and does not pause on hide. */
export default function EpisodePlayerProvider({ children }: { children: ReactNode }) {
  const audio = useRef<HTMLAudioElement>(null);
  const active = useRef<Track | null>(null);
  const operation = useRef(0);
  const switching = useRef(false);
  const ownsSession = useRef(false);
  const rateRef = useRef(1);
  const [track,setTrack] = useState<Track|null>(null);
  const [status,setStatus] = useState<Status>('paused');
  const [time,setTime] = useState(0);
  const [duration,setDuration] = useState(0);
  const [rate,setRate] = useState(1);
  const [problem,setProblem] = useState('');

  const clearSession = useCallback(() => {
    if (!ownsSession.current) return;
    ownsSession.current = false;
    const s = session();
    if (!s) return;
    for (const action of ACTIONS) try { s.setActionHandler(action,null); } catch {}
    try { s.metadata=null; s.playbackState='none'; s.setPositionState(); } catch {}
  }, []);
  const unload = useCallback(() => {
    const a=audio.current;
    if (!a) return;
    a.pause();
    if (!a.hasAttribute('src')) return;
    a.removeAttribute('src');
    a.load(); // cancel the publisher's stream; no cached/offline media is retained by Reader
  }, []);
  const stop = useCallback(() => {
    operation.current++;switching.current=false;
    active.current=null;
    unload();
    clearSession();
    releaseAudioFocus('episode');
    setTrack(null);setTime(0);setDuration(0);setStatus('paused');setProblem('');
  }, [clearSession,unload]);
  const pause = useCallback(() => {
    if (!active.current) return;
    operation.current++;switching.current=false;
    audio.current?.pause();
    setStatus('paused');
    if (ownsAudioFocus('episode')) try { const s=session(); if(s)s.playbackState='paused'; } catch {}
  }, []);
  const updatePosition = useCallback(() => {
    const a=audio.current;
    if (!a || !active.current || !a.getAttribute('src')) return;
    const t=Number.isFinite(a.currentTime)?Math.max(0,a.currentTime):0;
    const d=Number.isFinite(a.duration)&&a.duration>0?a.duration:0;
    setTime(t);setDuration(d);
    if (d && ownsAudioFocus('episode')) try { session()?.setPositionState({duration:d,position:Math.min(t,d),playbackRate:a.playbackRate}); } catch {}
  }, []);
  const seek = useCallback((position: number) => {
    const a=audio.current;
    if (!a||!active.current||!Number.isFinite(position)||!Number.isFinite(a.duration)||a.duration<=0) return;
    try { a.currentTime=Math.max(0,Math.min(position,a.duration));updatePosition(); } catch {}
  }, [updatePosition]);
  const skip = useCallback((amount:number)=>seek((audio.current?.currentTime??0)+amount),[seek]);

  const playActive = useCallback(() => {
    const a=audio.current, selected=active.current;
    if (!a||!selected) return;
    // Claim focus before media starts. A speech player listening to this event closes synchronously.
    claimAudioFocus('episode');
    const n=++operation.current;
    setProblem('');setStatus('loading');
    if (a.getAttribute('src')!==selected.url || a.error) {
      switching.current=true;
      a.pause();a.removeAttribute('src');a.load();
      a.src=selected.url; // only set after a user or lock-screen play action
      a.playbackRate=rateRef.current;
    }
    try {
      void a.play().catch(()=>{
        if(operation.current!==n||active.current!==selected)return;
        switching.current=false;setStatus('error');setProblem('The publisher or browser blocked playback. Open audio at the publisher, or tap Play to retry.');
        unload();
        try { const s=session(); if(s&&ownsAudioFocus('episode'))s.playbackState='paused'; } catch {}
      });
    } catch {
      if(operation.current===n){switching.current=false;setStatus('error');setProblem('Could not play this episode. Open audio at the publisher.');unload();}
    }
  }, [unload]);
  const start = useCallback((media:ArticleMedia,title:string)=>{
    const allowed=playableEpisode(media,location.origin);
    if(!allowed)return;
    if(active.current?.url!==allowed.url){
      operation.current++;
      active.current={...allowed,title:title.slice(0,250)};
      setTrack(active.current);setTime(0);setDuration(0);
    }
    playActive();
  },[playActive]);

  useEffect(()=>{
    const off=onAudioFocus('episode',stop);
    const clear=()=>stop();
    const storage=(event:StorageEvent)=>{if(event.key==='reader.offlineGeneration')stop();};
    window.addEventListener(PRIVATE_CLEARED_EVENT,clear);
    window.addEventListener('storage',storage);
    // Hard navigation/unload ends the private in-memory player. Do not react to visibilitychange.
    window.addEventListener('pagehide',clear);
    return ()=>{
      off();window.removeEventListener(PRIVATE_CLEARED_EVENT,clear);window.removeEventListener('storage',storage);window.removeEventListener('pagehide',clear);
      operation.current++;active.current=null;unload();clearSession();releaseAudioFocus('episode');
    };
  },[stop,unload,clearSession]);

  useEffect(()=>{
    const s=session();
    if(!track||!s||!ownsAudioFocus('episode'))return;
    ownsSession.current=true;
    // Deliberately generic lock-screen metadata, like the private read-aloud player.
    try { s.metadata=new MediaMetadata({title:'Clean Reader',artist:'Podcast listening'}); } catch {}
    const handlers:Partial<Record<MediaSessionAction,MediaSessionActionHandler>>={
      play:playActive,pause,stop,
      seekbackward:({seekOffset})=>skip(-(seekOffset??15)),
      seekforward:({seekOffset})=>skip(seekOffset??15),
      seekto:({seekTime})=>{if(seekTime!==undefined)seek(seekTime);},
    };
    for(const [action,handler] of Object.entries(handlers))try{s.setActionHandler(action as MediaSessionAction,handler);}catch{}
    try { s.playbackState=audio.current?.paused?'paused':'playing'; } catch {}
    updatePosition();
  },[track,playActive,pause,stop,seek,skip,updatePosition]);

  const setPlayback = (next:MediaSessionPlaybackState)=>{
    if(!active.current||!ownsAudioFocus('episode'))return;
    try { const s=session();if(s)s.playbackState=next; } catch {}
  };
  const changeRate=(next:number)=>{
    if(!SPEEDS.includes(next))return;
    rateRef.current=next;setRate(next);
    if(audio.current)audio.current.playbackRate=next;
    updatePosition();
  };

  return <Context.Provider value={{track,status,start,pause,stop}}>
    <div className={track?styles.withPlayer:undefined}>{children}</div>
    <audio hidden ref={audio} crossOrigin="anonymous" preload="none" aria-hidden="true"
      onPlaying={()=>{if(active.current&&!audio.current?.paused){switching.current=false;setStatus('playing');setPlayback('playing');}}}
      onWaiting={()=>{if(active.current&&!audio.current?.paused)setStatus('loading');}}
      onPause={()=>{if(active.current&&!switching.current&&audio.current?.paused&&audio.current.getAttribute('src')){setStatus(s=>s==='ended'||s==='error'?s:'paused');setPlayback('paused');}}}
      onEnded={()=>{if(active.current){setStatus('ended');setPlayback('paused');updatePosition();}}}
      onTimeUpdate={updatePosition} onLoadedMetadata={updatePosition} onDurationChange={updatePosition}
      onError={()=>{if(active.current&&audio.current?.getAttribute('src')){operation.current++;switching.current=false;setStatus('error');setProblem('The publisher or browser blocked playback. Open audio at the publisher, or tap Play to retry.');setPlayback('paused');unload();}}}/>
    {track&&<section className={styles.player} role="region" aria-label="Podcast player">
      <div className={styles.info}><div className={styles.text}><strong>{track.title}</strong><span>{track.label} · {new URL(track.url).hostname}</span></div><button type="button" title="Stop and close player" aria-label="Stop podcast" onClick={stop}>×</button></div>
      {problem?<p className={styles.problem} role="alert">{problem} <a href={track.url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">Open audio ↗</a></p>:null}
      <div className={styles.controls}>
        <button type="button" className={styles.play} aria-label={status==='playing'||status==='loading'?'Pause podcast':'Play podcast'} onClick={status==='playing'||status==='loading'?pause:playActive}>{status==='playing'||status==='loading'?'❚❚':'▶'}</button>
        <button type="button" aria-label="Skip back 15 seconds" disabled={!duration} onClick={()=>skip(-15)}>−15</button>
        <button type="button" aria-label="Skip forward 15 seconds" disabled={!duration} onClick={()=>skip(15)}>+15</button>
        <label className={styles.speed}><span className={styles.sr}>Podcast speed</span><select value={rate} onChange={e=>changeRate(Number(e.target.value))}>{SPEEDS.map(s=><option key={s} value={s}>{s}×</option>)}</select></label>
        <span className={styles.state} role="status">{status==='loading'?'Buffering…':status==='playing'?'Playing':status==='ended'?'Finished':status==='error'?'Unavailable':'Paused'}</span>
      </div>
      <div className={styles.timeline}><span>{episodeTime(time)}</span><input aria-label="Podcast position" type="range" min={0} max={duration||1} step={0.25} value={Math.min(time,duration||1)} disabled={!duration} onChange={e=>seek(Number(e.target.value))}/><span>{duration?episodeTime(duration):'--:--'}</span></div>
    </section>}
  </Context.Provider>;
}
