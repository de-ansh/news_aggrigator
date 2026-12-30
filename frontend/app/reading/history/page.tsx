'use client';
import Link from 'next/link';
import {useCallback,useEffect,useRef,useState} from 'react';
import {appendHistory,fetchReadingHistory,groupHistory,markHistoryUnread,ReadStateConflict,type HistoryItem,type HistoryCursor} from '@/lib/reading-history';
import {PRIVATE_CLEARED_EVENT} from '@/lib/reader-audio-focus';
import {offlineGeneration} from '@/lib/offline-storage';
import base from '../page.module.css';
import styles from './page.module.css';

type Filters={q:string;savedOnly:boolean};
export default function ReadingHistoryPage(){
 const [input,setInput]=useState(''),[filters,setFilters]=useState<Filters>({q:'',savedOnly:false});
 const [items,setItems]=useState<HistoryItem[]>([]),[next,setNext]=useState<HistoryCursor|null>(null);
 const [loading,setLoading]=useState(true),[error,setError]=useState(''),[message,setMessage]=useState('');
 const [marking,setMarking]=useState<number|null>(null),[cleared,setCleared]=useState(false);
 const active=useRef<AbortController|null>(null),mutation=useRef<AbortController|null>(null),closed=useRef(false),generation=useRef<string|null>(null);
 const search=useRef<HTMLInputElement>(null),currentFilters=useRef(filters);currentFilters.current=filters;
 const permitted=useCallback(()=>!closed.current&&generation.current===offlineGeneration(),[]);
 const load=useCallback(async(f:Filters,cursor:HistoryCursor|null=null)=>{
   if(!permitted())return;
   active.current?.abort();const controller=new AbortController();active.current=controller;
   setLoading(true);setError('');if(!cursor){setItems([]);setNext(null);}
   try{
     const data=await fetchReadingHistory({...f,cursor},controller.signal);
     if(!controller.signal.aborted&&permitted()){setItems(old=>cursor?appendHistory(old,data.items):data.items);setNext(data.next);}
   }catch{if(!controller.signal.aborted&&permitted())setError('Could not load reading history. Check your connection and try again.');}
   finally{if(active.current===controller&&permitted())setLoading(false);}
 },[permitted]);
 useEffect(()=>{
   generation.current=offlineGeneration();closed.current=false;
   const clear=()=>{closed.current=true;active.current?.abort();mutation.current?.abort();setInput('');setFilters({q:'',savedOnly:false});setItems([]);setNext(null);setError('');setMessage('');setCleared(true);};
   const changed=(e:StorageEvent)=>{if(e.key==='reader.offlineGeneration')clear();};
   window.addEventListener(PRIVATE_CLEARED_EVENT,clear);window.addEventListener('storage',changed);
   return()=>{closed.current=true;active.current?.abort();mutation.current?.abort();window.removeEventListener(PRIVATE_CLEARED_EVENT,clear);window.removeEventListener('storage',changed);};
 },[]);
 useEffect(()=>{if(!cleared)void load(filters);},[filters,load,cleared]);
 const unread=async(item:HistoryItem)=>{
   if(!permitted()||mutation.current)return;
   const controller=new AbortController();mutation.current=controller;setMarking(item.id);setMessage('');
   try{await markHistoryUnread(item,controller.signal);
     if(!controller.signal.aborted&&permitted()){setItems(rows=>rows.filter(r=>r.id!==item.id));setMessage(`Marked “${item.title}” unread. Saved items, notes, highlights and your reading position are unchanged.`);}
   }catch(e){
     if(!controller.signal.aborted&&permitted()){setMessage(e instanceof Error?e.message:'Could not change read status.');if(e instanceof ReadStateConflict)void load(currentFilters.current);}
   }finally{if(mutation.current===controller){mutation.current=null;if(permitted())setMarking(null);}}
 };
 const query=filters.q||filters.savedOnly;
 const groups=groupHistory(items);
 return <main className={`${base.page} ${styles.history}`}>
   <header className={styles.header}><div><Link href="/reading" className={styles.back}><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="m14 6-6 6 6 6M8 12h12"/></svg>My reading</Link><h1 className={base.title}>Reading history</h1><p className={styles.intro}>Revisit articles marked read, including those marked read in bulk.</p></div>
   {!cleared&&<button type="button" disabled={loading||marking!==null} onClick={()=>{setMessage('');void load(filters);}}>Refresh history</button>}</header>
   {cleared?<p role="status" className={base.empty}>Private session ended. Sign in again to see your history.</p>:<>
   <form className={styles.search} role="search" aria-label="Search reading history" onSubmit={e=>{e.preventDefault();setMessage('');setFilters({q:input.trim(),savedOnly:filters.savedOnly});}}>
     <label className={styles.srOnly} htmlFor="history-search">Find previously read articles</label>
     <input id="history-search" type="search" ref={search} value={input} maxLength={120} onChange={e=>setInput(e.target.value)} placeholder="Find a title, publisher or section…"/>
     <button type="submit" className={base.primary}>Search</button>
     {(input||query)&&<button type="button" onClick={()=>{setInput('');setFilters({q:'',savedOnly:false});setMessage('');search.current?.focus();}}>Clear</button>}
   </form>
   <div className={styles.filterRow}><div role="group" aria-label="Filter reading history">
     <button type="button" aria-pressed={!filters.savedOnly} onClick={()=>setFilters({...filters,savedOnly:false})}>All marked read</button>
     <button type="button" aria-pressed={filters.savedOnly} onClick={()=>setFilters({...filters,savedOnly:true})}>Saved only</button>
   </div><p>Mark unread changes only the read marker.</p></div>
   {message&&<p className={styles.message} role="status">{message}</p>}
   {error&&<p className={styles.error} role="alert">{error} <button type="button" onClick={()=>void load(filters,items.length?next:null)}>Retry</button></p>}
   <section aria-label="History results">
    {query&&<h2 className={styles.resultsTitle}>{filters.savedOnly?'Saved articles marked read':'Search results'}{filters.q?' for “'+filters.q+'”':''}</h2>}
    <p className={styles.count} aria-live="polite">{loading&&!items.length?'Loading your private history…':items.length?`${items.length} ${items.length===1?'article':'articles'} shown`:''}</p>
    {!loading&&!items.length&&!error&&!next?<div className={styles.empty}><h2>{query?'No matching articles':'No reading history yet'}</h2><p>{query?'Try a different title or publisher, or clear the filters.':'Articles marked read will appear here. Your saved articles and reading positions stay separate.'}</p>{query?<button onClick={()=>{setInput('');setFilters({q:'',savedOnly:false});}}>Clear filters</button>:<Link href="/">Browse articles</Link>}</div>:null}
    {groups.map(group=><section key={group.key} aria-label={group.label} className={styles.day}>
      <h2>{group.label}</h2>
      {group.items.map(item=><article key={item.id} className={styles.row} aria-label={item.title}>
        <div className={styles.identity}><Link href={`/article/${item.id}`} className={styles.titleLink}>{item.title}</Link>
          <div className={styles.meta}><span>{item.source}</span>{!!item.wordCount&&<span>{Math.ceil(item.wordCount/230)} min read</span>}{item.saved&&<span className={styles.saved}>Saved</span>}{item.markedReadAt&&<time dateTime={item.markedReadAt} title={new Date(item.markedReadAt).toLocaleString()}>{new Intl.DateTimeFormat(undefined,{hour:'numeric',minute:'2-digit'}).format(new Date(item.markedReadAt))}</time>}</div>
        </div><button type="button" className={styles.unread} disabled={marking!==null||loading} aria-label={`Mark unread: ${item.title}`} onClick={()=>void unread(item)}>{marking===item.id?'Updating…':'Mark unread'}</button>
      </article>)}
    </section>)}
    {next&&<div className={styles.more}><button type="button" disabled={loading||marking!==null} onClick={()=>void load(filters,next)}>{loading?'Loading…':'Load more history'}</button></div>}
   </section>
   </>}
 </main>;
}
