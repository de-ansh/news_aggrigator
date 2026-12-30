'use client';
import {useEffect,useRef,useState} from 'react';
import {loadEpisodeTranscript,type EpisodeCue} from '@/lib/api';
import {episodeTime,type ArticleMedia} from '@/lib/article-media';
import {activeTranscriptCue,transcriptWindow} from '@/lib/episode-transcript';
import {useEpisodePlayer} from './EpisodePlayer';
import styles from './EpisodeTranscript.module.css';

const LIMIT=512*1024;
export function EpisodeTranscript({articleId,media,title}:{articleId:number;media:ArticleMedia;title:string}){
  const player=useEpisodePlayer();
  const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [cues,setCues]=useState<EpisodeCue[]>([]),[source,setSource]=useState<'publisher'|'file'|null>(null);
  const [follow,setFollow]=useState(true),[page,setPage]=useState(0);
  const request=useRef<AbortController|null>(null),version=useRef(0);
  const scroll=useRef<HTMLDivElement>(null),activeRow=useRef<HTMLButtonElement>(null);
  const current=player?.track?.url===media.url;
  const active=current&&player.status!=='ended'?activeTranscriptCue(cues,player.time):-1;
  const shown=follow?transcriptWindow(cues.length,active):transcriptWindow(cues.length,page*100);

  useEffect(()=>{
    const clear=()=>{version.current++;request.current?.abort();setOpen(false);setBusy(false);setCues([]);setSource(null);setError('');};
    window.addEventListener('reader:private-cleared',clear);
    const storage=(e:StorageEvent)=>{if(e.key==='reader.offlineGeneration')clear();};
    window.addEventListener('storage',storage);
    return()=>{request.current?.abort();version.current++;window.removeEventListener('reader:private-cleared',clear);window.removeEventListener('storage',storage);};
  },[articleId,media.url]);
  useEffect(()=>{
    const viewport=scroll.current,row=activeRow.current;
    if(!follow||!viewport||!row||active<0)return;
    const v=viewport.getBoundingClientRect(),r=row.getBoundingClientRect();
    if(r.top<v.top||r.bottom>v.bottom)viewport.scrollTop+=r.top-v.top-(v.height-r.height)/2;
  },[follow,active,shown.start]);

  async function load(upload?:{text:string;type:'text/vtt'|'application/x-subrip'}){
    request.current?.abort();
    const controller=new AbortController();request.current=controller;
    const epoch=++version.current;setBusy(true);setError('');
    try{
      const result=await loadEpisodeTranscript(articleId,media.url,controller.signal,upload);
      if(epoch!==version.current)return;
      setCues(result.cues);setSource(result.source);setFollow(true);setPage(0);
    }catch(e){if(!controller.signal.aborted&&epoch===version.current)setError(e instanceof Error?e.message:'Could not load transcript.');}
    finally{if(epoch===version.current)setBusy(false);}
  }
  async function selectFile(file:File|undefined){
    if(!file)return;
    if(file.size>LIMIT||!/\.(?:vtt|srt)$/i.test(file.name)){setError('Choose a VTT or SRT file under 512 KB.');return;}
    const epoch=++version.current;request.current?.abort();
    try{
      const text=await file.text();
      if(epoch!==version.current)return;
      await load({text,type:/\.vtt$/i.test(file.name)?'text/vtt':'application/x-subrip'});
    }catch{if(epoch===version.current)setError('Could not read this caption file.');}
  }
  function stopFollowing(){
    if(follow){setPage(Math.floor(shown.start/100));setFollow(false);}
  }
  return <div className={styles.transcript}>
    <button type="button" className={styles.toggle} aria-expanded={open} onClick={()=>{setOpen(!open);if(open){request.current?.abort();version.current++;setBusy(false);}}}>
      <span>Episode transcript</span><span className={styles.muted}>{media.transcript?'Timed captions available':'Add timed captions'} {open?'−':'+'}</span>
    </button>
    {open&&<div className={styles.panel}>
      <p className={styles.hint}>Use publisher-provided timed captions or a VTT/SRT file you’re authorized to use. Captions are held only in this session; no audio is uploaded or transcribed.</p>
      <div className={styles.actions}>
        {media.transcript&&<button type="button" disabled={busy} onClick={()=>void load()}>{source==='publisher'?'Reload publisher captions':'Load publisher captions'}</button>}
        <label className={styles.file}>Choose VTT/SRT file<input aria-label="Choose authorized transcript file" type="file" accept=".vtt,.srt,text/vtt,application/x-subrip" disabled={busy} onChange={e=>{const f=e.target.files?.[0];e.target.value='';void selectFile(f);}}/></label>
      </div>
      {busy&&<p role="status" className={styles.hint}>Preparing timed captions…</p>}
      {error&&<p role="alert" className={styles.error}>{error}</p>}
      {cues.length>0&&<>
        <div className={styles.captionBar}>
          <span>{source==='publisher'?'Publisher captions':'Your caption file'} · {cues.length} cues</span>
          <button type="button" aria-pressed={follow} onClick={()=>{if(follow)stopFollowing();else setFollow(true);}}>{follow?'Following audio':'Follow audio'}</button>
        </div>
        <p className={styles.hint}>Select a timestamp to play from that point.</p>
        <div ref={scroll} className={styles.timeline} tabIndex={0} aria-label="Timed episode captions" onWheel={stopFollowing} onTouchMove={stopFollowing} onKeyDown={e=>{if(['ArrowUp','ArrowDown','PageUp','PageDown','Home','End'].includes(e.key))stopFollowing();}}>
          {cues.slice(shown.start,shown.end).map((cue,i)=>{
            const index=shown.start+i;
            return <button key={index} ref={index===active?activeRow:null} className={styles.cue} type="button" aria-current={index===active?'true':undefined} onClick={()=>player?.start(media,title,cue.start)} disabled={!player}>
              <span className={styles.timestamp}>{episodeTime(cue.start)}</span><span>{cue.text}</span>
            </button>;
          })}
        </div>
        {cues.length>100&&<div className={styles.pager}>
          <button type="button" disabled={shown.start===0} onClick={()=>{setFollow(false);setPage(Math.max(0,Math.floor(shown.start/100)-1));}}>Previous</button>
          <span>{shown.start+1}–{shown.end} of {cues.length}</span>
          <button type="button" disabled={shown.end>=cues.length} onClick={()=>{setFollow(false);setPage(Math.floor(shown.start/100)+1);}}>Next</button>
        </div>}
      </>}
    </div>}
  </div>;
}
