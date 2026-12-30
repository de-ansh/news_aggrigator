'use client';
import Link from 'next/link';
import {useEffect,useState} from 'react';
import {fetchReadingHistory,type HistoryItem} from '@/lib/reading-history';
import {offlineGeneration} from '@/lib/offline-storage';
import {PRIVATE_CLEARED_EVENT} from '@/lib/reader-audio-focus';
import styles from '@/app/reading/page.module.css';
export default function ReadingHistoryPreview(){
 const [items,setItems]=useState<HistoryItem[]>([]),[status,setStatus]=useState<'loading'|'ready'|'error'|'cleared'>('loading');
 useEffect(()=>{
   let live=true;const controller=new AbortController(),generation=offlineGeneration();
   const clear=()=>{live=false;controller.abort();setItems([]);setStatus('cleared');};
   const storage=(event:StorageEvent)=>{if(event.key==='reader.offlineGeneration')clear();};
   window.addEventListener(PRIVATE_CLEARED_EVENT,clear);window.addEventListener('storage',storage);
   fetchReadingHistory({q:'',savedOnly:false,limit:3},controller.signal).then(r=>{if(live&&!controller.signal.aborted&&generation===offlineGeneration()){setItems(r.items);setStatus('ready');}}).catch(()=>{if(live&&!controller.signal.aborted)setStatus('error');});
   return()=>{live=false;controller.abort();window.removeEventListener(PRIVATE_CLEARED_EVENT,clear);window.removeEventListener('storage',storage);};
 },[]);
 if(status==='cleared')return null;
 return <section className={styles.section} aria-label="Recently marked read">
   <div className={styles.sectionHeading}><h2>Recently marked read</h2><Link href="/reading/history">View history</Link></div>
   {status==='loading'?<p className={styles.empty}>Loading recent articles…</p>:status==='error'?<p className={styles.empty}>History is temporarily unavailable.</p>:items.length===0?<p className={styles.empty}>Articles you mark read will appear here.</p>:items.map(item=><article className={styles.row} key={item.id}><div className={styles.rowInfo}><Link href={`/article/${item.id}`}>{item.title}</Link><p className={styles.meta}>{item.source}{item.markedReadAt?' · '+new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric'}).format(new Date(item.markedReadAt)):''}{item.saved?' · Saved':''}</p></div></article>)}
 </section>;
}
