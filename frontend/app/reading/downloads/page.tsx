'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {DOWNLOAD_CHANGE,listOfflineArticles,type OfflineCatalog} from '@/lib/offline-article-catalog';
import {dropOffline} from '@/lib/saved-articles';
import {offlineGeneration} from '@/lib/offline-storage';
import {PRIVATE_CLEARED_EVENT} from '@/lib/reader-audio-focus';
import styles from './downloads.module.css';

const EMPTY:OfflineCatalog={items:[],incomplete:[],limited:false};
export default function Downloads(){
  const [catalog,setCatalog]=useState(EMPTY),[q,setQ]=useState(''),[online,setOnline]=useState(true),[loading,setLoading]=useState(true);
  const [error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState<number|null>(null),[ended,setEnded]=useState(false);
  const active=useRef<AbortController|null>(null),closed=useRef(false),generation=useRef<string|null>(null);
  const permitted=useCallback(()=>!closed.current&&generation.current===offlineGeneration(),[]);
  const refresh=useCallback(()=>{
    if(!permitted())return;
    active.current?.abort();const controller=new AbortController();active.current=controller;setLoading(true);setError('');
    void listOfflineArticles(controller.signal).then(data=>{if(permitted()&&!controller.signal.aborted)setCatalog(data);})
      .catch(e=>{if(permitted()&&!controller.signal.aborted)setError(e instanceof Error?e.message:'Could not open downloads.');})
      .finally(()=>{if(permitted()&&!controller.signal.aborted)setLoading(false);});
  },[permitted]);
  useEffect(()=>{
    generation.current=offlineGeneration();closed.current=false;setOnline(navigator.onLine);
    const network=()=>{setOnline(navigator.onLine);refresh();};
    const clear=()=>{closed.current=true;active.current?.abort();setCatalog(EMPTY);setQ('');setNotice('');setError('');setBusy(null);setEnded(true);setLoading(false);};
    const storage=(event:StorageEvent)=>{if(event.key==='reader.offlineGeneration')clear();};
    window.addEventListener(DOWNLOAD_CHANGE,refresh);window.addEventListener('focus',refresh);window.addEventListener('online',network);window.addEventListener('offline',network);
    window.addEventListener(PRIVATE_CLEARED_EVENT,clear);window.addEventListener('storage',storage);refresh();
    return()=>{closed.current=true;active.current?.abort();window.removeEventListener(DOWNLOAD_CHANGE,refresh);window.removeEventListener('focus',refresh);window.removeEventListener('online',network);window.removeEventListener('offline',network);window.removeEventListener(PRIVATE_CLEARED_EVENT,clear);window.removeEventListener('storage',storage);};
  },[refresh]);
  const remove=async(id:number)=>{
    if(!permitted()||busy!==null)return;
    setBusy(id);setError('');setNotice('');
    try{await dropOffline(id);if(permitted())setNotice('Offline copy removed from this device. Your saved list and notes have not changed.');}
    catch(e){if(permitted())setError(e instanceof Error?e.message:'Could not remove the copy.');}
    finally{if(permitted()){setBusy(null);refresh();}}
  };
  const needle=q.trim().toLocaleLowerCase(),rows=catalog.items.filter(a=>!needle||(a.title+' '+a.source).toLocaleLowerCase().includes(needle));
  return <main className={styles.page}>
    <a href="/reading" className={styles.back}>← My reading</a>
    <header className={styles.heading}><div><h1>Downloads</h1><p>Article copies stored on this browser, ready to read without internet.</p></div><span className={styles.connection} role="status">{online?'Online':'Offline'}</span></header>
    {ended?<p role="status">Private session ended. Sign in again to use downloads.</p>:<>
      <div className={styles.info}><div><strong>{loading?'Checking downloads…':`${catalog.items.length} article${catalog.items.length===1?'':'s'} available`}</strong><p>Downloads stay on this device. Saved articles and book downloads are separate.</p></div><button onClick={refresh} disabled={loading||busy!==null}>Refresh</button></div>
      <label className={styles.search}>Find a download<input value={q} maxLength={120} type="search" placeholder="Title or publisher" onChange={e=>setQ(e.target.value)}/></label>
      {error&&<p className={styles.message} role="alert">{error}</p>}{notice&&<p className={styles.message} role="status">{notice}</p>}
      {catalog.limited&&<p className={styles.message}>Showing up to 500 downloaded articles. Remove copies to see more.</p>}
      {!loading&&!rows.length&&<p className={styles.empty}>{needle?'No downloads match your search.':'No complete article downloads yet. Open an article while online, then select Download offline.'}</p>}
      <ul className={styles.list}>
        {rows.map(a=><li className={styles.row} key={a.id}>
          <div><a className={styles.title} href={`/article/${a.id}`}>{a.title}</a><p>{a.source}{a.words?` · ${Math.ceil(a.words/230)} min`:''}{a.fromFeed?' · Feed copy (may be a summary)':''}</p></div>
          <button aria-label={`Remove download for ${a.title}`} disabled={busy!==null} onClick={()=>void remove(a.id)}>{busy===a.id?'Removing…':'Remove download'}</button>
        </li>)}
      </ul>
      {catalog.incomplete.length>0&&<section className={styles.incomplete}><h2>Incomplete copies ({catalog.incomplete.length})</h2><p>These are missing article data or reader assets. Remove them, then open the original online to download again.</p>
        {catalog.incomplete.map(id=><div className={styles.row} key={id}><a href={`/article/${id}`}>Article #{id}</a><button onClick={()=>void remove(id)} disabled={busy!==null} aria-label={`Remove incomplete download ${id}`}>Remove</button></div>)}
      </section>}
      <p className={styles.foot}>Remote images may require internet. <a href="/library">Book library and offline books</a></p>
    </>}
  </main>;
}
