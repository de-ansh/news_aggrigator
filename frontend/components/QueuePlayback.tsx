'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {fetchArticle} from '@/lib/api';
import {BackgroundAudio,type BackgroundVoice} from './BackgroundAudio';
import type {ListenItem} from '@/lib/listen-queue';
import type {SpeechChunk} from '@/lib/read-aloud';
import styles from './QueuePlayback.module.css';

type PlaybackProps={items:ListenItem[];startIndex:number;voice:BackgroundVoice;onClose:()=>void;onFinished:()=>void};

/** One private, immutable playback snapshot. Reordering on another device only changes the next session. */
export function QueuePlayback({items,startIndex,voice,onClose,onFinished}:PlaybackProps){
  const [start,setStart]=useState(startIndex);
  const [current,setCurrent]=useState(startIndex);
  const [unavailable,setUnavailable]=useState(false);
  const [generation,setGeneration]=useState(0);
  const [selectedVoice,setSelectedVoice]=useState(voice);
  const [speed,setSpeed]=useState(1);
  const jump=(index:number)=>{
    if(index<0||index>=items.length)return;
    setStart(index);setCurrent(index);setUnavailable(false);setGeneration(g=>g+1);
  };
  const now=items[current];
  const show=useCallback((index:number,missing:boolean)=>{setCurrent(index);setUnavailable(missing);},[]);
  return <section className={styles.player} aria-label="Queue player">
    <div className={styles.eyebrow}>Listening session <span>{current+1} of {items.length}</span></div>
    <div className={styles.track} role="status"><p>{unavailable?'Article unavailable':now.source}</p><h2><Link href={`/article/${now.id}`}>{now.title}</Link></h2></div>
    <div className={styles.trackControls}>
      <button onClick={()=>jump(current-1)} disabled={current===0} aria-label="Previous article">← Previous</button>
      <button onClick={()=>jump(current)} aria-label="Restart current article">Restart</button>
      <button onClick={()=>jump(current+1)} disabled={current===items.length-1} aria-label="Next article">Next →</button>
    </div>
    <QueueAudio key={generation} items={items} start={start} voice={selectedVoice} speed={speed} show={show} onClose={onClose} onFinished={onFinished} onVoiceChange={setSelectedVoice} onSpeedChange={setSpeed}/>
    {current+1<items.length&&<p className={styles.next}>Up next: <strong>{items[current+1].title}</strong></p>}
    <p className={styles.hint}>Your saved queue stays unchanged during playback. Keep this page open; screen-off playback depends on your device.</p>
  </section>;
}

function QueueAudio({items,start,voice,speed,show,onClose,onFinished,onVoiceChange,onSpeedChange}:{
  items:ListenItem[];start:number;voice:BackgroundVoice;speed:number;show:(index:number,missing:boolean)=>void;
  onClose:()=>void;onFinished:()=>void;onVoiceChange:(voice:BackgroundVoice)=>void;onSpeedChange:(speed:number)=>void;
}){
  const signal=useRef<AbortController|null>(null);
  useEffect(()=>{const controller=new AbortController();signal.current=controller;return()=>controller.abort();},[]);
  const source=useCallback(()=>(async function*():AsyncGenerator<SpeechChunk>{
    const controller=signal.current;
    if(!controller)return;
    for(let index=start;index<items.length;index++){
      if(controller.signal.aborted)return;
      const item=items[index];
      const article=await fetchArticle(item.id,controller.signal).catch(error=>{
        if(!controller.signal.aborted&&(error?.status===401||error?.status===403)){onClose();throw new Error('Private session ended.');}
        return null;
      });
      if(controller.signal.aborted)return;
      const raw=article?.plain_text?.trim()??'';
      if(!article||!raw){
        yield {text:'This queued article is unavailable. Moving to the following article.',endSection:true,show:()=>{if(!controller.signal.aborted)show(index,true);}};
        continue;
      }
      const reveal=()=>{if(!controller.signal.aborted)show(index,false);};
      const blocks=raw.split(/\n+/).map(text=>text.trim()).filter(Boolean);
      const prefix=article.from_feed?'Feed-provided copy. This may be a summary. ':'';
      yield {text:prefix+article.title+'.',show:reveal};
      // Only authorized stored text, never a publisher request or detached HTML with remote images.
      for(let j=0;j<blocks.length;j++)yield {text:blocks[j],show:reveal,endSection:j===blocks.length-1};
    }
  })(),[items,start,show,onClose]);
  return <BackgroundAudio source={source} title="Listening queue" rate={speed} onClose={onClose} initialVoice={voice} continuous prepareOnOpen inline onFinished={onFinished} onVoiceChange={onVoiceChange} onSpeedChange={onSpeedChange}/>;
}
