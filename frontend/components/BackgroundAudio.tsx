'use client';
import {useCallback,useEffect,useId,useRef,useState,type ReactNode} from 'react';
import {prepareBackgroundAudio,neuralVoiceAvailable} from '@/lib/api';
import {claimAudioFocus,onAudioFocus,ownsAudioFocus,mayClearAudioSession,releaseAudioFocus,PRIVATE_CLEARED_EVENT} from '@/lib/reader-audio-focus';
import {SpeechBatcher,SectionLookahead,sectionIndex} from '@/lib/background-audio';
import type {SpeechChunk} from '@/lib/read-aloud';
import styles from './Reader.module.css';
import {ReaderGlyph} from './ReaderGlyph';

export type BackgroundVoice='neural-ljspeech'|'en-us'|'en-us+m3'|'en-us+f3'|'en-gb'|'en-gb+f3'|'en-in';
type Props={source:()=>AsyncIterator<SpeechChunk>;title:string;rate:number;onClose:()=>void;continuous?:boolean;initialVoice?:BackgroundVoice;prepareOnOpen?:boolean;inline?:boolean;onFinished?:()=>void;onVoiceChange?:(voice:BackgroundVoice)=>void;onSpeedChange?:(speed:number)=>void;continuity?:ReactNode};

/** Opt-in server-local speech, delivered as standard media for background/lock-screen controls. */
export function BackgroundAudio({source,title,rate,onClose,continuous=false,initialVoice,prepareOnOpen=false,inline=false,onFinished,onVoiceChange,onSpeedChange,continuity}:Props){
  const audio=useRef<HTMLAudioElement>(null);
  const queue=useRef<SectionLookahead|null>(null);
  const retry=useRef<SpeechChunk[]|null>(null);
  const switching=useRef(false);
  const current=useRef<SpeechChunk[]>([]);
  const offsets=useRef<number[]>([]);
  const shown=useRef(-1);
  const narrated=useRef(-1);
  const started=useRef(false);
  const operation=useRef<AbortController|null>(null);
  const autoplayNext=useRef(false);
  const alive=useRef(true);
  const urlRef=useRef<string|null>(null);
  const [url,setUrl]=useState<string|null>(null);
  const [status,setStatus]=useState<'idle'|'preparing'|'ready'|'playing'|'paused'|'ended'|'finished'|'error'>('idle');
  const [error,setError]=useState('');
  const [voice,setVoice]=useState<string>(initialVoice??'en-us');
  const [neural,setNeural]=useState(initialVoice==='neural-ljspeech');
  const [speed,setSpeed]=useState(rate);
  const [autoContinue,setAutoContinue]=useState(continuous);
  const [settingsOpen,setSettingsOpen]=useState(false);
  const [expanded,setExpanded]=useState(false);
  const settingsId=useId(),nowPlayingId=useId();
  const [position,setPosition]=useState({elapsed:0,duration:0});
  const autoContinueRef=useRef(continuous);
  useEffect(()=>{if(inline&&status==='error')setSettingsOpen(true);},[inline,status]);
  useEffect(()=>{if(initialVoice)return;try{const v=localStorage.getItem('reader-background-voice');if(v&&['en-us','en-us+m3','en-us+f3','en-gb','en-gb+f3','en-in'].includes(v))setVoice(v);}catch{}},[initialVoice]);
  useEffect(()=>{let alive=true;void neuralVoiceAvailable().then(value=>{if(alive)setNeural(value);}).catch(()=>{});return ()=>{alive=false;};},[]);
  const sync=useCallback((visibleAgain=false)=>{
    if(!audio.current || !offsets.current.length || switching.current)return;
    const i=sectionIndex(offsets.current,audio.current.currentTime);
    // Preparation/prefetch is not listening. The timestamps are actual server audio offsets.
    if(started.current&&(i!==narrated.current||visibleAgain)&&current.current[i]){narrated.current=i;current.current[i].onNarrated?.();}
    if(document.visibilityState==='visible'&&i!==shown.current&&current.current[i]){shown.current=i;current.current[i].show?.();}
  },[]);
  useEffect(()=>{
    alive.current=true;
    const visible=()=>{if(document.visibilityState==='visible')sync(true);};
    document.addEventListener('visibilitychange',visible);
    return ()=>{
      alive.current=false;operation.current?.abort();queue.current?.close();queue.current=null;document.removeEventListener('visibilitychange',visible);
      if(urlRef.current)URL.revokeObjectURL(urlRef.current);
      releaseAudioFocus('speech');
    };
  },[sync]);
  useEffect(()=>{
    const stop=()=>{
      if(!alive.current)return;
      alive.current=false;operation.current?.abort();queue.current?.close();audio.current?.pause();onClose();
    };
    const off=onAudioFocus('speech',stop);
    const storage=(event:StorageEvent)=>{if(event.key==='reader.offlineGeneration')stop();};
    window.addEventListener(PRIVATE_CLEARED_EVENT,stop);
    window.addEventListener('storage',storage);
    return()=>{off();window.removeEventListener(PRIVATE_CLEARED_EVENT,stop);window.removeEventListener('storage',storage);};
  },[onClose]);
  useEffect(()=>{if(audio.current)audio.current.playbackRate=speed;},[speed,url]);
  useEffect(()=>{if(url)return ()=>URL.revokeObjectURL(url);},[url]);
  useEffect(()=>{
    if(!url||!('mediaSession' in navigator)||!ownsAudioFocus('speech'))return;
    const session=navigator.mediaSession;
    try{session.metadata=new MediaMetadata({title:'Clean Reader',artist:'Private listening'});}catch{}
    const handlers:Partial<Record<MediaSessionAction,MediaSessionActionHandler>>={
      play:()=>{void audio.current?.play().catch(()=>{});},
      pause:()=>audio.current?.pause(),
      stop:()=>{audio.current?.pause();onClose();},
      seekbackward:({seekOffset})=>{const a=audio.current;if(a)a.currentTime=Math.max(0,a.currentTime-(seekOffset??15));},
      seekforward:({seekOffset})=>{const a=audio.current;if(a)a.currentTime=Math.min(a.duration,a.currentTime+(seekOffset??15));},
      seekto:({seekTime})=>{if(audio.current&&seekTime!==undefined)audio.current.currentTime=seekTime;},
    };
    for(const [action,handler] of Object.entries(handlers))try{session.setActionHandler(action as MediaSessionAction,handler);}catch{}
    return ()=>{if(!mayClearAudioSession('speech'))return;for(const action of Object.keys(handlers))try{session.setActionHandler(action as MediaSessionAction,null);}catch{};session.metadata=null;session.playbackState='none';};
  },[url,title,onClose]);
  const playback=(state:MediaSessionPlaybackState)=>{if('mediaSession'in navigator&&ownsAudioFocus('speech'))navigator.mediaSession.playbackState=state;};
  const prepare=async(auto=false)=>{
    if(operation.current)return;
    claimAudioFocus('speech');
    const controller=new AbortController();operation.current=controller;
    setError('');setStatus('preparing');
    try{
      if(!queue.current)queue.current=new SectionLookahead(new SpeechBatcher(source()),prepareBackgroundAudio);
      const retryParts=retry.current;
      const section=retryParts?{parts:retryParts,...await prepareBackgroundAudio(retryParts.map(p=>p.text),controller.signal,voice)}:await queue.current.take(voice);
      if(!alive.current||controller.signal.aborted)return;
      if(!section){setStatus('finished');onFinished?.();return;}
      const {parts,blob,offsets:times}=section;
      switching.current=true;
      audio.current?.pause();
      const next=URL.createObjectURL(blob);urlRef.current=next;
      current.current=parts;offsets.current=times;shown.current=-1;narrated.current=-1;started.current=false;retry.current=null;autoplayNext.current=auto&&autoContinueRef.current;
      setPosition({elapsed:0,duration:0});setUrl(next);setStatus('ready');
    }catch(e){if(alive.current&&!controller.signal.aborted){setError(e instanceof Error?e.message:'Audio preparation failed.');setStatus('error');}}
    finally{if(operation.current===controller)operation.current=null;}
  };
  // Article Listen is an explicit user action. Prepare just the first short section;
  // the timer cancels on a StrictMode test mount or if the reader is closed immediately.
  useEffect(()=>{
    if(!prepareOnOpen)return;
    const timer=window.setTimeout(()=>{if(alive.current)void prepare(true);},0);
    return()=>window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- prepare once for this explicit open
  },[prepareOnOpen]);
  useEffect(()=>{
    if(!autoContinue){if(status!=='preparing')queue.current?.cancel();return;}
    if(status==='playing'&&voice==='neural-ljspeech')queue.current?.prefetch(voice);
  },[autoContinue,status,voice,url]);
  const updatePosition=()=>{
    sync();
    const a=audio.current;
    if(a&&Number.isFinite(a.duration)&&a.duration>0){
      setPosition({elapsed:Math.min(a.duration,a.currentTime),duration:a.duration});
    }
    if(a&&'mediaSession'in navigator&&ownsAudioFocus('speech')&&Number.isFinite(a.duration)&&a.duration>0){
      try{navigator.mediaSession.setPositionState({duration:a.duration,playbackRate:a.playbackRate,position:Math.min(a.duration,a.currentTime)});}catch{}
    }
  };
  const media=url&&<audio ref={audio} src={url} preload="metadata" aria-label={`Background audio for ${title}`}
      onPlay={()=>{claimAudioFocus('speech');setError('');setStatus('playing');playback('playing');}}
      onPlaying={()=>{started.current=true;sync();}}
      onPause={()=>{if(switching.current||!audio.current?.paused)return;setStatus(s=>s==='ended'||s==='finished'||s==='preparing'||s==='error'?s:'paused');playback('paused');}}
      onEnded={()=>{sync();setStatus('ended');playback('paused');if(autoContinue)void prepare(true);}}
      onTimeUpdate={updatePosition}
      onLoadedMetadata={()=>{switching.current=false;updatePosition();if(autoplayNext.current){autoplayNext.current=false;if(autoContinueRef.current)void audio.current?.play().catch(()=>setStatus('ready'));}}}
      onError={()=>{if(switching.current&&audio.current?.src!==urlRef.current)return;switching.current=false;queue.current?.cancel();retry.current=current.current;setError('The device could not play this audio. Retry the same section.');setStatus('error');}}/>;
  const voicePicker=<label>Background voice <select aria-label="Background voice" value={voice} disabled={status==='preparing'||status==='playing'||status==='ready'||status==='paused'} onChange={e=>{queue.current?.cancel();setVoice(e.target.value);onVoiceChange?.(e.target.value as BackgroundVoice);try{localStorage.setItem('reader-background-voice',e.target.value);}catch{}}}>
      {(neural||voice==='neural-ljspeech')&&<option value="neural-ljspeech">{neural?'US English · Natural neural voice':'Natural neural voice (unavailable)'}</option>}<option value="en-us">US English</option><option value="en-us+m3">US English · deeper</option><option value="en-us+f3">US English · female</option><option value="en-gb">UK English</option><option value="en-gb+f3">UK English · female</option><option value="en-in">Indian English</option>
    </select></label>;
  const speedPicker=<select aria-label="Background speed" value={speed} onChange={e=>{const next=Number(e.target.value);setSpeed(next);onSpeedChange?.(next);}}>{[0.8,1,1.25,1.5,2].map(n=><option key={n} value={n}>{n}×</option>)}</select>;
  const continuePicker=<label><input type="checkbox" checked={autoContinue} onChange={e=>{autoContinueRef.current=e.target.checked;setAutoContinue(e.target.checked);}}/> Continue automatically</label>;
  const needsPreparation=status==='idle'||status==='error'||status==='ended';
  const prepareLabel=status==='ended'?'Prepare next section':status==='error'?'Retry audio':'Prepare background audio';
  const narration=voice==='neural-ljspeech'?'Natural narration':'Basic narration';
  const playing=status==='playing';
  const stateLabel=status==='preparing'?'Preparing…':status==='finished'?'Finished':status==='error'?'Audio unavailable':status==='ended'?'Section finished':status==='ready'?'Ready to play':status==='paused'?'Paused':narration;
  const playLabel=playing?'Pause':needsPreparation?prepareLabel:status==='preparing'?'Preparing audio':status==='finished'?'Finished':'Play';
  const onPlayPause=()=>{
    if(playing){audio.current?.pause();return;}
    if(needsPreparation){void prepare();return;}
    setError('');
    void audio.current?.play().catch(()=>setError('Playback could not start. Tap play again.'));
  };
  const formatTime=(seconds:number)=>{const value=Math.max(0,Math.floor(seconds));return Math.floor(value/60)+':'+String(value%60).padStart(2,'0');};
  const canSeek=Boolean(position.duration)&&status!=='preparing'&&status!=='error'&&status!=='finished';
  const seek=(seconds:number)=>{const a=audio.current;if(a&&canSeek&&Number.isFinite(a.duration)){a.currentTime=Math.max(0,Math.min(a.duration,seconds));updatePosition();}};
  const transport=<button className={styles.backgroundAudioPrimary} aria-label={playLabel} title={playLabel} disabled={status==='preparing'||status==='finished'} onClick={onPlayPause}>
    {status==='preparing'?<span aria-hidden="true">…</span>:<ReaderGlyph name={playing?'pause':'play'}/>}
  </button>;
  const settingsButton=<button aria-label="Listening settings" title="Listening settings" aria-expanded={settingsOpen} aria-controls={settingsOpen?settingsId:undefined} onClick={()=>setSettingsOpen(open=>!open)}><ReaderGlyph name="settings"/></button>;
  const stopButton=<button aria-label="Stop background playback" title="Stop playback" onClick={onClose}><ReaderGlyph name="close"/></button>;
  const progress=<div className={styles.backgroundAudioProgress}>
    <span>{formatTime(position.elapsed)}</span>
    <input type="range" aria-label="Seek within listening section" aria-valuetext={formatTime(position.elapsed)+' of '+formatTime(position.duration)} min={0} max={position.duration||1} step={0.1} value={position.elapsed} disabled={!canSeek} onChange={e=>seek(Number(e.target.value))}/>
    <span>{formatTime(position.duration)}</span>
  </div>;
  const settingsPanel=settingsOpen&&<div className={styles.backgroundAudioSettings} id={settingsId} role="group" aria-label="Listening settings">
    <p><strong>{narration} · private server</strong><br/>Screen-off playback on supported devices. No third-party service or stored audio.</p>
    {voicePicker}
    {continuePicker}
    {continuity}
    {voice==='neural-ljspeech'&&<p>Natural audio is prepared in short sections, with the next section prepared while you listen. Choose a basic voice explicitly if natural narration is unavailable.</p>}
    {(status==='playing'||status==='ready'||status==='paused')&&<p>Stop playback before changing the voice.</p>}
  </div>;
  const skipTransport=<div className={styles.nowPlayingTransport}>
    <button aria-label="Skip back 15 seconds" disabled={!canSeek} onClick={()=>seek(position.elapsed-15)}>−15</button>
    {transport}
    <button aria-label="Skip forward 30 seconds" disabled={!canSeek} onClick={()=>seek(position.elapsed+30)}>+30</button>
  </div>;
  if(inline)return <div className={styles.inlineAudio} role="region" aria-label="Background playback">
    {media}
    {skipTransport}
    {progress}
    <div className={styles.backgroundAudioControls}>
      <div className={styles.backgroundAudioState}><strong role="status">{status==='error'?error:stateLabel}</strong><small>Private audio</small></div>
      {speedPicker}{settingsButton}{stopButton}
    </div>
    {settingsPanel}
  </div>;
  return <div className={styles.backgroundAudio} role="region" aria-label="Background playback">
    {media}
    {expanded&&<div className={styles.nowPlaying} id={nowPlayingId} role="group" aria-label="Now playing">
      <div className={styles.nowPlayingTop}><span>Now playing</span><button type="button" aria-label="Collapse now playing" onClick={()=>{setExpanded(false);setSettingsOpen(false);}}><ReaderGlyph name="collapse"/></button></div>
      <h2>{title}</h2><p>{narration} · {stateLabel===narration?'Playing':stateLabel}</p>
      {skipTransport}
      {!settingsOpen&&continuity}
    </div>}
    {settingsPanel}
    {error&&<p className={styles.backgroundAudioError} role="alert">{error}</p>}
    <div className={styles.backgroundAudioControls}>
      {!expanded&&transport}
      {expanded?<div className={styles.backgroundAudioState}><strong role="status">{stateLabel}</strong><small>Private audio</small></div>:<button className={`${styles.backgroundAudioState} ${styles.nowPlayingToggle}`} aria-label="Expand now playing" aria-expanded={false} onClick={()=>{setExpanded(true);setSettingsOpen(false);}}>
        <strong title={title}>{title}</strong><small role="status">{playing?'Playing':stateLabel} · <span aria-hidden="true">↑</span></small>
      </button>}
      {speedPicker}{settingsButton}{stopButton}
    </div>
    {expanded&&<p className={styles.sectionProgressLabel}>Current section</p>}
    {progress}
  </div>;
}
