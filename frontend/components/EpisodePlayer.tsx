'use client';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { episodeTime, playableEpisode, type ArticleMedia } from '@/lib/article-media';
import { claimAudioFocus, onAudioFocus, ownsAudioFocus, releaseAudioFocus, PRIVATE_CLEARED_EVENT } from '@/lib/reader-audio-focus';
import styles from './EpisodePlayer.module.css';
import {ReaderGlyph} from './ReaderGlyph';
import {usePathname} from 'next/navigation';
import {workspaceDestination} from '@/lib/navigation';

type Track = ArticleMedia & { title: string };
type Status = 'loading' | 'playing' | 'paused' | 'ended' | 'error';
type Player = { track: Track | null; status: Status; time:number; start: (media: ArticleMedia, title: string, position?:number) => void; pause: () => void; stop: () => void };
const Context = createContext<Player | null>(null);
export const useEpisodePlayer = () => useContext(Context);
const SPEEDS = [0.8, 1, 1.25, 1.5, 2];
const ACTIONS: MediaSessionAction[] = ['play', 'pause', 'stop', 'seekbackward', 'seekforward', 'seekto'];
const session = () => typeof navigator !== 'undefined' && 'mediaSession' in navigator ? navigator.mediaSession : null;

/** A single native media element in the private root layout. It survives client-side navigation and does not pause on hide. */
export default function EpisodePlayerProvider({ children }: { children: ReactNode }) {
  const path=usePathname();
  const audio = useRef<HTMLAudioElement>(null);
  const active = useRef<Track | null>(null);
  const operation = useRef(0);
  const pendingSeek=useRef<number|null>(null);
  const switching = useRef(false);
  const ownsSession = useRef(false);
  const rateRef = useRef(1);
  const [track,setTrack] = useState<Track|null>(null);
  const [status,setStatus] = useState<Status>('paused');
  const [time,setTime] = useState(0);
  const [duration,setDuration] = useState(0);
  const [rate,setRate] = useState(1);
  const [problem,setProblem] = useState('');
  const [expanded,setExpanded] = useState(false);
  const detailsId=useId();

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
    active.current=null;pendingSeek.current=null;
    unload();
    clearSession();
    releaseAudioFocus('episode');
    setTrack(null);setTime(0);setDuration(0);setStatus('paused');setProblem('');setExpanded(false);
  }, [clearSession,unload]);
  useEffect(()=>{if(path&&!workspaceDestination(path)&&active.current)stop();},[path,stop]);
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
    if(d && pendingSeek.current!==null){
      const requested=pendingSeek.current;pendingSeek.current=null;
      try{a.currentTime=Math.min(d,requested);}catch{pendingSeek.current=requested;}
    }
    setTime(Number.isFinite(a.currentTime)?Math.max(0,a.currentTime):t);setDuration(d);
    if (d && ownsAudioFocus('episode')) try { session()?.setPositionState({duration:d,position:Math.min(Number.isFinite(a.currentTime)?a.currentTime:t,d),playbackRate:a.playbackRate}); } catch {}
  }, []);
  const seek = useCallback((position: number) => {
    const a=audio.current;
    if (!a||!active.current||!Number.isFinite(position)) return;
    pendingSeek.current=null;
    if(!Number.isFinite(a.duration)||a.duration<=0)return;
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
  const start = useCallback((media:ArticleMedia,title:string,position?:number)=>{
    const allowed=playableEpisode(media,location.origin);
    if(!allowed)return;
    if(active.current?.url!==allowed.url){
      operation.current++;pendingSeek.current=null;
      active.current={...allowed,title:title.slice(0,250)};
      setTrack(active.current);setTime(0);setDuration(0);setExpanded(false);
    }
    if(typeof position==='number'&&Number.isFinite(position)&&position>=0&&position<=43200){
      const a=audio.current;
      if(a?.getAttribute('src')===allowed.url&&Number.isFinite(a.duration)&&a.duration>0)seek(position);
      else pendingSeek.current=position;
    }
    playActive();
  },[playActive,seek]);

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

  return <Context.Provider value={{track,status,time,start,pause,stop}}>
    <div className={track?[styles.withPlayer,expanded?styles.withExpanded:''].join(' '):undefined}>{children}</div>
    <audio hidden ref={audio} crossOrigin="anonymous" preload="none" aria-hidden="true"
      onPlaying={()=>{if(active.current&&!audio.current?.paused){switching.current=false;setStatus('playing');setPlayback('playing');}}}
      onWaiting={()=>{if(active.current&&!audio.current?.paused)setStatus('loading');}}
      onPause={()=>{if(active.current&&!switching.current&&audio.current?.paused&&audio.current.getAttribute('src')){setStatus(s=>s==='ended'||s==='error'?s:'paused');setPlayback('paused');}}}
      onEnded={()=>{if(active.current){setStatus('ended');setPlayback('paused');updatePosition();}}}
      onTimeUpdate={updatePosition} onLoadedMetadata={updatePosition} onDurationChange={updatePosition}
      onError={()=>{if(active.current&&audio.current?.getAttribute('src')){operation.current++;switching.current=false;setStatus('error');setProblem('The publisher or browser blocked playback. Open audio at the publisher, or tap Play to retry.');setPlayback('paused');unload();}}}/>
    {track&&<section className={styles.player} role="region" aria-label="Podcast player">
      {expanded&&<div className={styles.details} id={detailsId} role="group" aria-label="Podcast details">
        <div className={styles.detailsTop}><p className={styles.detailLabel}>Now playing</p><button type="button" aria-label="Collapse podcast details" title="Collapse podcast details" onClick={()=>setExpanded(false)}><ReaderGlyph name="collapse"/></button></div>
        <h2>{track.title}</h2>
        <p>{track.label} · {new URL(track.url).hostname}</p>
        <div className={styles.transport}>
          <button type="button" aria-label="Skip back 15 seconds" disabled={!duration} onClick={()=>skip(-15)}>−15</button>
          <button type="button" className={styles.play} aria-label={status==='playing'||status==='loading'?'Pause podcast':'Play podcast'} onClick={status==='playing'||status==='loading'?pause:playActive}><ReaderGlyph name={status==='playing'||status==='loading'?'pause':'play'}/></button>
          <button type="button" aria-label="Skip forward 15 seconds" disabled={!duration} onClick={()=>skip(15)}>+15</button>
        </div>
        <p className={styles.detailHint}>Streams from the publisher only after you press Play. <a href={track.url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">Publisher audio ↗</a></p>
      </div>}
      {problem?<p className={styles.problem} role="alert">{problem} <a href={track.url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">Open audio ↗</a></p>:null}
      <div className={styles.controls}>
        {!expanded&&<button type="button" className={styles.play} aria-label={status==='playing'||status==='loading'?'Pause podcast':'Play podcast'} title={status==='playing'||status==='loading'?'Pause podcast':'Play podcast'} onClick={status==='playing'||status==='loading'?pause:playActive}><ReaderGlyph name={status==='playing'||status==='loading'?'pause':'play'}/></button>}
        {expanded?<div className={styles.text}><strong role="status">{status==='loading'?'Buffering…':status==='playing'?'Playing':status==='ended'?'Finished':status==='error'?'Unavailable':'Paused'}</strong><span>Podcast</span></div>:<button type="button" className={styles.text} aria-label="Podcast details" aria-expanded={false} onClick={()=>setExpanded(true)}>
          <strong>{track.title}</strong><span role="status">{status==='loading'?'Buffering…':status==='playing'?'Playing':status==='ended'?'Finished':status==='error'?'Unavailable':'Paused'} · Podcast</span>
        </button>}
        <label className={styles.speed}><span className={styles.sr}>Podcast speed</span><select aria-label="Podcast speed" value={rate} onChange={e=>changeRate(Number(e.target.value))}>{SPEEDS.map(s=><option key={s} value={s}>{s}×</option>)}</select></label>
        {!expanded&&<button type="button" aria-label={expanded?'Collapse podcast details':'Expand podcast details'} title={expanded?'Collapse podcast details':'Expand podcast details'} aria-expanded={expanded} aria-controls={expanded?detailsId:undefined} onClick={()=>setExpanded(v=>!v)}><ReaderGlyph name={expanded?'collapse':'expand'}/></button>}
        <button type="button" title="Stop and close player" aria-label="Stop podcast" onClick={stop}><ReaderGlyph name="close"/></button>
      </div>
      <div className={styles.timeline}><span>{episodeTime(time)}</span><input aria-label="Podcast position" aria-valuetext={episodeTime(time)+' of '+(duration?episodeTime(duration):'unknown')} type="range" min={0} max={duration||1} step={0.25} value={Math.min(time,duration||1)} disabled={!duration} onChange={e=>seek(Number(e.target.value))}/><span>{duration?episodeTime(duration):'--:--'}</span></div>
    </section>}
  </Context.Provider>;
}
