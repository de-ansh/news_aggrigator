'use client';
import {useCallback,useEffect,useState} from 'react';
import Link from 'next/link';
import {neuralVoiceAvailable} from '@/lib/api';
import {useListenQueue} from '@/components/QueueButton';
import {QueuePlayback} from '@/components/QueuePlayback';
import type {BackgroundVoice} from '@/components/BackgroundAudio';
import {PRIVATE_CLEARED_EVENT} from '@/lib/reader-audio-focus';
import {moveQueue,removeQueue,type ListenItem} from '@/lib/listen-queue';
import {unionQueue} from '@/lib/listen-queue-sync';
import styles from '../reading/page.module.css';

export default function ListenPage(){
  const {items,scope,update,status,conflict,notice,enabled,resolve,retry}=useListenQueue();
  const [session,setSession]=useState<{items:ListenItem[];startIndex:number;voice:BackgroundVoice;scope:string|null}|null>(null);
  const [finished,setFinished]=useState(false);
  const [natural,setNatural]=useState<boolean|null>(null);
  const [voice,setVoice]=useState<BackgroundVoice>('neural-ljspeech');
  const playing=session!==null&&session.scope===scope;
  const close=useCallback(()=>{setSession(null);setFinished(false);},[]);
  const complete=useCallback(()=>{setSession(null);setFinished(true);},[]);
  useEffect(()=>{let live=true;void neuralVoiceAvailable().then(value=>{if(live)setNatural(value);}).catch(()=>{if(live)setNatural(false);});return()=>{live=false;};},[]);
  useEffect(()=>{if(status==='ended'||(session&&session.scope!==scope))close();},[status,scope,session,close]);
  useEffect(()=>{window.addEventListener(PRIVATE_CLEARED_EVENT,close);return()=>window.removeEventListener(PRIVATE_CLEARED_EVENT,close);},[close]);
  const start=(index=0)=>{if(!items.length||!enabled||playing||natural===null)return;setFinished(false);setSession({items:[...items],startIndex:index,voice:natural?voice:'en-us',scope});};
  return <main className={styles.page}>
    <h1 className={styles.title}>Listening queue</h1>
    <p className={styles.subtitle}>Your private listening list, on every device.</p>
    {playing&&session&&<QueuePlayback items={session.items} startIndex={session.startIndex} voice={session.voice} onClose={close} onFinished={complete}/>}
    <section className={styles.queueSync} aria-label="Listening queue sync">
      <div><strong role="status">{status==='loading'?'Loading your private queue…':status==='synced'?'Synced across your devices':status==='syncing'?'Saving changes…':status==='local'?'On this device · sync pending':status==='conflict'?'Queue changed on another device':'Private session ended'}</strong>
      {notice&&<p>{notice}</p>}{status==='local'&&<p>Your queue is still available locally. Changes sync when you reconnect.</p>}</div>
      {status==='local'&&<button type="button" onClick={retry}>Retry sync</button>}
      {status==='synced'&&<button type="button" onClick={retry}>Refresh queue</button>}
      {conflict&&<div className={styles.queueConflict}><p>{conflict.legacy?'You have an older device-only queue and a synced queue. Choose which entries to keep.':'Your device and the server both changed the queue. Choose which list to keep.'}</p>
      <div className={styles.queueCompare}><div><strong>This device · {items.length}</strong><ol>{items.slice(0,4).map(x=><li key={x.id}>{x.title}</li>)}{items.length>4&&<li>And {items.length-4} more</li>}</ol></div><div><strong>Synced queue · {conflict.remote.items.length}</strong><ol>{conflict.remote.items.slice(0,4).map(x=><li key={x.id}>{x.title}</li>)}{conflict.remote.items.length>4&&<li>And {conflict.remote.items.length-4} more</li>}</ol></div></div>
      <div className={styles.queueControls}><button type="button" onClick={()=>resolve('remote')} disabled={playing}>Use synced queue</button><button type="button" onClick={()=>resolve('local')} disabled={playing}>Keep this device's queue</button>{conflict.legacy&&unionQueue(conflict.remote.items,items)&&<button type="button" onClick={()=>resolve('union')} disabled={playing}>Add device entries</button>}</div></div>}
    </section>
    {finished&&<p className={styles.now} role="status">Listening session finished. Your queue is still saved.</p>}
    {items.length?<>
      {!playing&&<div className={styles.queueStart}>
        <div><strong>{natural===null?'Checking private voice…':natural?'Choose a narration voice':'Natural voice is unavailable'}</strong>
        <p>{natural===false?'You can explicitly start with the basic private voice. No automatic fallback.':'Natural narration uses your private server, not a third-party service.'}</p></div>
        {natural===true&&<label>Voice <select aria-label="Queue narration voice" value={voice} onChange={e=>setVoice(e.target.value as BackgroundVoice)}><option value="neural-ljspeech">Natural neural voice</option><option value="en-us">Basic private voice</option></select></label>}
        <button className={styles.primary} onClick={()=>start()} disabled={!enabled||natural===null}>{natural===false||voice==='en-us'?'Play with basic voice':'Play queue'} · {items.length}</button>
      </div>}
      <section className={styles.section}><div className={styles.sectionHeading}><h2>Up next</h2><button disabled={playing||!enabled} onClick={()=>{if(confirm('Clear your listening queue on every synced device?'))update(()=>[]);}}>Clear queue</button></div>
        {items.map((item,i)=><div key={item.id} className={styles.row}><span className={styles.kind}>{i+1}</span><div className={styles.rowInfo}><Link href={`/article/${item.id}`}>{item.title}</Link><p className={styles.meta}>{item.source}</p></div>
          <div className={styles.queueControls}>{!playing&&<button disabled={!enabled||natural===null} aria-label={`Listen from ${item.title}`} onClick={()=>start(i)}>{natural===false||voice==='en-us'?'Play basic':'Play from here'}</button>}<button disabled={playing||!enabled||i===0} aria-label={`Move ${item.title} up`} onClick={()=>update(q=>moveQueue(q,item.id,-1))}>↑</button><button disabled={playing||!enabled||i===items.length-1} aria-label={`Move ${item.title} down`} onClick={()=>update(q=>moveQueue(q,item.id,1))}>↓</button><button disabled={playing||!enabled} onClick={()=>update(q=>removeQueue(q,item.id))}>Remove</button></div>
        </div>)}
      </section></>:status==='loading'?null:<p className={styles.empty}>Nothing queued yet. On any article, select + Listen later to add it here.</p>}
  </main>;
}
