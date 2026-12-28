'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {prepareBackgroundAudio,neuralVoiceAvailable} from '@/lib/api';
import {SpeechBatcher,sectionIndex} from '@/lib/background-audio';
import type {SpeechChunk} from '@/lib/read-aloud';
import styles from './Reader.module.css';

type Props={source:()=>AsyncIterator<SpeechChunk>;title:string;rate:number;onClose:()=>void;continuous?:boolean};

/** Opt-in server-local speech, delivered as standard media for background/lock-screen controls. */
export function BackgroundAudio({source,title,rate,onClose,continuous=false}:Props){
  const audio=useRef<HTMLAudioElement>(null);
  const batcher=useRef<SpeechBatcher|null>(null);
  const pending=useRef<SpeechChunk[]|null>(null);
  const current=useRef<SpeechChunk[]>([]);
  const offsets=useRef<number[]>([]);
  const shown=useRef(-1);
  const operation=useRef<AbortController|null>(null);
  const autoplayNext=useRef(false);
  const alive=useRef(true);
  const urlRef=useRef<string|null>(null);
  const [url,setUrl]=useState<string|null>(null);
  const [status,setStatus]=useState<'idle'|'preparing'|'ready'|'playing'|'paused'|'ended'|'finished'|'error'>('idle');
  const [error,setError]=useState('');
  const [voice,setVoice]=useState('en-us');
  const [neural,setNeural]=useState(false);
  const [speed,setSpeed]=useState(rate);
  const [autoContinue,setAutoContinue]=useState(continuous);
  useEffect(()=>{try{const v=localStorage.getItem('reader-background-voice');if(v&&['en-us','en-us+m3','en-us+f3','en-gb','en-gb+f3','en-in'].includes(v))setVoice(v);}catch{}},[]);
  useEffect(()=>{let alive=true;void neuralVoiceAvailable().then(value=>{if(alive)setNeural(value);}).catch(()=>{});return ()=>{alive=false;};},[]);
  const sync=useCallback(()=>{
    if(!audio.current || document.visibilityState!=='visible' || !offsets.current.length)return;
    const i=sectionIndex(offsets.current,audio.current.currentTime);
    if(i!==shown.current && current.current[i]){shown.current=i;current.current[i].show?.();}
  },[]);
  useEffect(()=>{
    alive.current=true;
    document.addEventListener('visibilitychange',sync);
    return ()=>{
      alive.current=false;operation.current?.abort();document.removeEventListener('visibilitychange',sync);
      if(urlRef.current)URL.revokeObjectURL(urlRef.current);
    };
  },[sync]);
  useEffect(()=>{if(audio.current)audio.current.playbackRate=speed;},[speed,url]);
  useEffect(()=>{
    if(!url||!('mediaSession' in navigator))return;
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
    return ()=>{for(const action of Object.keys(handlers))try{session.setActionHandler(action as MediaSessionAction,null);}catch{};session.metadata=null;session.playbackState='none';};
  },[url,title,onClose]);
  const playback=(state:MediaSessionPlaybackState)=>{if('mediaSession'in navigator)navigator.mediaSession.playbackState=state;};
  const prepare=async(auto=false)=>{
    if(operation.current)return;
    const controller=new AbortController();operation.current=controller;
    setError('');setStatus('preparing');
    try{
      if(!batcher.current)batcher.current=new SpeechBatcher(source());
      const parts=pending.current??await (voice==='neural-ljspeech'?batcher.current.next(500,8):batcher.current.next());
      pending.current=parts;
      if(!parts.length){setStatus('finished');return;}
      const {blob,offsets:times}=await prepareBackgroundAudio(parts.map(p=>p.text),controller.signal,voice);
      if(!alive.current||controller.signal.aborted)return;
      audio.current?.pause();
      if(urlRef.current)URL.revokeObjectURL(urlRef.current);
      const next=URL.createObjectURL(blob);urlRef.current=next;
      current.current=parts;offsets.current=times;shown.current=-1;pending.current=null;autoplayNext.current=auto;
      setUrl(next);setStatus('ready');
    }catch(e){if(alive.current&&!controller.signal.aborted){setError(e instanceof Error?e.message:'Audio preparation failed.');setStatus('error');}}
    finally{if(operation.current===controller)operation.current=null;}
  };
  const updatePosition=()=>{
    sync();
    const a=audio.current;
    if(a&&'mediaSession'in navigator&&Number.isFinite(a.duration)&&a.duration>0){
      try{navigator.mediaSession.setPositionState({duration:a.duration,playbackRate:a.playbackRate,position:Math.min(a.duration,a.currentTime)});}catch{}
    }
  };
  return <div className={styles.backgroundAudio} role="region" aria-label="Background playback">
    <p>Listen with the screen off. This prepares a real audio section on your private Clean Reader server; no third-party service or server-side audio storage. Choose an English voice before preparing each section.</p>
    <label>Background voice <select aria-label="Background voice" value={voice} disabled={status==='preparing'||status==='playing'||status==='ready'||status==='paused'} onChange={e=>{setVoice(e.target.value);try{localStorage.setItem('reader-background-voice',e.target.value);}catch{}}}>
      {neural&&<option value="neural-ljspeech">US English · Neural (short sections)</option>}<option value="en-us">US English</option><option value="en-us+m3">US English · deeper</option><option value="en-us+f3">US English · female</option><option value="en-gb">UK English</option><option value="en-gb+f3">UK English · female</option><option value="en-in">Indian English</option>
    </select></label>
    {voice==='neural-ljspeech'&&<p>Neural audio is prepared in short sections. If preparation fails, select a basic voice to retry the same text.</p>}
    <label>Speed <select aria-label="Background speed" value={speed} onChange={e=>setSpeed(Number(e.target.value))}>{[0.8,1,1.25,1.5,2].map(n=><option key={n} value={n}>{n}×</option>)}</select></label>
    <label><input type="checkbox" checked={autoContinue} onChange={e=>setAutoContinue(e.target.checked)}/> Continue automatically</label>
    {url&&<audio key={url} ref={audio} src={url} controls preload="metadata" aria-label={`Background audio for ${title}`}
      onPlay={()=>{setStatus('playing');playback('playing');sync();}}
      onPause={()=>{setStatus(s=>s==='ended'||s==='finished'||s==='preparing'||s==='error'?s:'paused');playback('paused');}}
      onEnded={()=>{sync();setStatus('ended');playback('paused');if(autoContinue)void prepare(true);}}
      onTimeUpdate={updatePosition}
      onLoadedMetadata={()=>{updatePosition();if(autoplayNext.current){autoplayNext.current=false;void audio.current?.play().catch(()=>setStatus('ready'));}}}
      onError={()=>{pending.current=current.current;setError('The device could not play this audio. Retry the same section.');setStatus('error');}}/>}
    {(status==='idle'||status==='error'||status==='ended')&&<button onClick={()=>void prepare()}>{status==='ended'?'Prepare next section':status==='error'?'Retry audio':'Prepare background audio'}</button>}
    <span role="status">{status==='preparing'?'Preparing listening section…':status==='ready'?'Ready. Tap play, then lock the screen if you like.':status==='ended'?'Section finished. Prepare the next section to continue.':status==='finished'?'Finished':error}</span>
    <button onClick={onClose} aria-label="Stop background playback">Stop</button>
  </div>;
}
