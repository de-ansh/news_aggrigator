'use client';
import {useCallback,useRef,useState} from 'react';
import Link from 'next/link';
import {fetchArticle} from '@/lib/api';
import {useListenQueue} from '@/components/QueueButton';
import {BackgroundAudio} from '@/components/BackgroundAudio';
import {moveQueue,removeQueue,type ListenItem} from '@/lib/listen-queue';
import type {SpeechChunk} from '@/lib/read-aloud';
import styles from '../reading/page.module.css';

export default function ListenPage(){
  const {items,update}=useListenQueue();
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
  return <main className={styles.page}>
    <nav className={styles.nav}><Link href="/reading">← My reading</Link><Link href="/">Articles</Link><Link href="/library">Books</Link></nav>
    <h1 className={styles.title}>Listening queue</h1>
    <p className={styles.subtitle}>Line up your articles and listen in order. Keep this page open while the audio plays. Background continuation depends on your device.</p>
    {items.length?<><button className={styles.primary} onClick={start} disabled={playing}>Prepare queue · {items.length} article{items.length===1?'':'s'}</button>
      {now&&<p className={styles.now} role="status">Now listening: {now}</p>}
      <section className={styles.section}><div className={styles.sectionHeading}><h2>Up next</h2><button disabled={playing} onClick={()=>update(()=>[])}>Clear queue</button></div>
        {items.map((item,i)=><div key={item.id} className={styles.row}><span className={styles.kind}>{i+1}</span><div className={styles.rowInfo}><Link href={`/article/${item.id}`}>{item.title}</Link><p className={styles.meta}>{item.source}</p></div>
          <div className={styles.queueControls}><button disabled={playing||i===0} aria-label={`Move ${item.title} up`} onClick={()=>update(q=>moveQueue(q,item.id,-1))}>↑</button><button disabled={playing||i===items.length-1} aria-label={`Move ${item.title} down`} onClick={()=>update(q=>moveQueue(q,item.id,1))}>↓</button><button disabled={playing} onClick={()=>update(q=>removeQueue(q,item.id))}>Remove</button></div>
        </div>)}
      </section></>:<p className={styles.empty}>Nothing queued yet. On any article, select + Listen later to add it here.</p>}
    {playing&&<BackgroundAudio source={source} title="Listening queue" rate={1} onClose={close} continuous />}
  </main>;
}
