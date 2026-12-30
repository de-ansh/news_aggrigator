'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {fetchArticle} from '@/lib/api';
import {useListenQueue} from '@/components/QueueButton';
import {BackgroundAudio} from '@/components/BackgroundAudio';
import {moveQueue,removeQueue,type ListenItem} from '@/lib/listen-queue';
import {unionQueue} from '@/lib/listen-queue-sync';
import type {SpeechChunk} from '@/lib/read-aloud';
import styles from '../reading/page.module.css';

export default function ListenPage(){
  const {items,update,status,conflict,notice,enabled,resolve,retry}=useListenQueue();
  const [playing,setPlaying]=useState(false);
  const [now,setNow]=useState('');
  const snapshot=useRef<ListenItem[]>([]);
  const source=useCallback(()=> (async function*():AsyncGenerator<SpeechChunk>{
    for(const item of snapshot.current){
      // The same private article API used by the normal reader. No publisher fetching or search snippets.
      const article=await fetchArticle(item.id).catch(()=>null);
      const raw=article?.plain_text?.trim()??'';
      if(!article||!raw){
        yield {text:'The next queued article is unavailable. Moving to the following article.',show:()=>setNow(item.title+' · unavailable')};
        continue;
      }
      const doc=article.clean_html?new DOMParser().parseFromString(article.clean_html,'text/html'):null;
      const sel='p,li,h1,h2,h3,h4,h5,h6,blockquote,figcaption,pre,td,dd,dt';
      const blocks=doc?[...doc.body.querySelectorAll(sel)].filter(el=>!el.parentElement?.closest(sel)).map(el=>el.textContent?.trim()??'').filter(Boolean):[];
      const prefix=article.from_feed?'Feed-provided copy. This may be a summary. ':'';
      yield {text:prefix+article.title+'.',show:()=>setNow(article.title)};
      for(const text of (blocks.length?blocks:raw.split(/\n+/).filter(Boolean)))yield {text,show:()=>setNow(article.title)};
    }
  })(),[]);
  const close=useCallback(()=>{setPlaying(false);setNow('');},[]);
  const start=()=>{snapshot.current=[...items];setPlaying(true);};
  useEffect(()=>{if(status==='ended'){snapshot.current=[];close();}},[status,close]);
  return <main className={styles.page}>
    <h1 className={styles.title}>Listening queue</h1>
    <p className={styles.subtitle}>Line up articles on any of your devices. Keep this page open while audio plays; background playback depends on your device.</p>
    <section className={styles.queueSync} aria-label="Listening queue sync">
      <div><strong role="status">{status==='loading'?'Loading your private queue…':status==='synced'?'Synced across your devices':status==='syncing'?'Saving changes…':status==='local'?'On this device · sync pending':status==='conflict'?'Queue changed on another device':'Private session ended'}</strong>
      {notice&&<p>{notice}</p>}{status==='local'&&<p>Your queue is still available locally. Changes sync when you reconnect.</p>}</div>
      {status==='local'&&<button type="button" onClick={retry}>Retry sync</button>}
      {status==='synced'&&<button type="button" onClick={retry}>Refresh queue</button>}
      {conflict&&<div className={styles.queueConflict}><p>{conflict.legacy?'You have an older device-only queue and a synced queue. Choose which entries to keep.':'Your device and the server both changed the queue. Choose which list to keep.'}</p>
      <div className={styles.queueCompare}><div><strong>This device · {items.length}</strong><ol>{items.slice(0,4).map(x=><li key={x.id}>{x.title}</li>)}{items.length>4&&<li>And {items.length-4} more</li>}</ol></div><div><strong>Synced queue · {conflict.remote.items.length}</strong><ol>{conflict.remote.items.slice(0,4).map(x=><li key={x.id}>{x.title}</li>)}{conflict.remote.items.length>4&&<li>And {conflict.remote.items.length-4} more</li>}</ol></div></div>
      <div className={styles.queueControls}><button type="button" onClick={()=>resolve('remote')} disabled={playing}>Use synced queue</button><button type="button" onClick={()=>resolve('local')} disabled={playing}>Keep this device's queue</button>{conflict.legacy&&unionQueue(conflict.remote.items,items)&&<button type="button" onClick={()=>resolve('union')} disabled={playing}>Add device entries</button>}</div></div>}
    </section>
    {items.length?<><button className={styles.primary} onClick={start} disabled={playing||!enabled}>Prepare queue · {items.length} article{items.length===1?'':'s'}</button>
      {playing&&<p className={styles.empty}>Listening to the queue as it was when playback started.</p>}{now&&<p className={styles.now} role="status">Now listening: {now}</p>}
      <section className={styles.section}><div className={styles.sectionHeading}><h2>Up next</h2><button disabled={playing||!enabled} onClick={()=>{if(confirm('Clear your listening queue on every synced device?'))update(()=>[]);}}>Clear queue</button></div>
        {items.map((item,i)=><div key={item.id} className={styles.row}><span className={styles.kind}>{i+1}</span><div className={styles.rowInfo}><Link href={`/article/${item.id}`}>{item.title}</Link><p className={styles.meta}>{item.source}</p></div>
          <div className={styles.queueControls}><button disabled={playing||!enabled||i===0} aria-label={`Move ${item.title} up`} onClick={()=>update(q=>moveQueue(q,item.id,-1))}>↑</button><button disabled={playing||!enabled||i===items.length-1} aria-label={`Move ${item.title} down`} onClick={()=>update(q=>moveQueue(q,item.id,1))}>↓</button><button disabled={playing||!enabled} onClick={()=>update(q=>removeQueue(q,item.id))}>Remove</button></div>
        </div>)}
      </section></>:status==='loading'?null:<p className={styles.empty}>Nothing queued yet. On any article, select + Listen later to add it here.</p>}
    {playing&&<BackgroundAudio source={source} title="Listening queue" rate={1} onClose={close} continuous />}
  </main>;
}
