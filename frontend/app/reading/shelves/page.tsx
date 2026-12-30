'use client';

import {useCallback,useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {SMART_SHELVES,fetchSmartShelf,shelfFromHash,type SmartShelf,type ShelfItem} from '@/lib/smart-shelves';
import {useSmartShelfPins} from '@/lib/useSmartShelfPins';
import {PRIVATE_CLEARED_EVENT} from '@/lib/reader-audio-focus';
import {withoutExtension} from '@/lib/book-formats';
import styles from './shelves.module.css';

export default function SmartShelvesPage(){
  const {owner,pins,ready,toggle}=useSmartShelfPins();
  const [selected,setSelected]=useState<SmartShelf>('quick-reads');
  const [selectionReady,setSelectionReady]=useState(false);
  const [result,setResult]=useState<{owner:string;view:SmartShelf;items:ShelfItem[];next:number|null}|null>(null);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState('');
  const aborted=useRef<AbortController|null>(null);
  const sequence=useRef(0);
  const blocked=useRef(false);
  const shelf=SMART_SHELVES.find(s=>s.id===selected)!;
  const current=result?.owner===owner&&result.view===selected?result:null;

  useEffect(()=>{
    const select=()=>{setSelected(shelfFromHash(location.hash)??'quick-reads');setSelectionReady(true);};
    select();window.addEventListener('hashchange',select);
    return()=>window.removeEventListener('hashchange',select);
  },[]);
  function choose(view:SmartShelf){
    if(view!==selected){setSelected(view);location.hash=view;}
  }
  const load=useCallback(async(before:number|null)=>{
    if(!owner||!selectionReady||blocked.current)return;
    aborted.current?.abort();const ac=new AbortController();aborted.current=ac;const id=++sequence.current;
    setLoading(true);setError('');
    if(before===null)setResult(null);
    try{
      const page=await fetchSmartShelf(selected,before,ac.signal);
      if(ac.signal.aborted||id!==sequence.current||blocked.current)return;
      setResult(prev=>{
        const prior=before!==null&&prev?.owner===owner&&prev.view===selected?prev.items:[];
        const seen=new Set(prior.map(x=>x.id));
        return{owner,view:selected,items:[...prior,...page.items.filter(x=>!seen.has(x.id))],next:page.next};
      });
    }catch(e){
      if(!ac.signal.aborted&&id===sequence.current&&!blocked.current)setError(e instanceof Error?e.message:'Could not load this shelf.');
    }finally{if(id===sequence.current&&!ac.signal.aborted&&!blocked.current)setLoading(false);}
  },[owner,selected,selectionReady]);
  useEffect(()=>{
    setResult(null);setError('');
    if(owner&&selectionReady)void load(null);
    return()=>{aborted.current?.abort();sequence.current++;};
  },[owner,selected,selectionReady,load]);
  useEffect(()=>{
    const clear=()=>{blocked.current=true;aborted.current?.abort();sequence.current++;setResult(null);setError('');setLoading(false);};
    const storage=(e:StorageEvent)=>{if(e.key==='reader.offlineGeneration'||e.key===null)clear();};
    window.addEventListener(PRIVATE_CLEARED_EVENT,clear);window.addEventListener('storage',storage);
    return()=>{window.removeEventListener(PRIVATE_CLEARED_EVENT,clear);window.removeEventListener('storage',storage);};
  },[]);
  const rows=SMART_SHELVES.slice().sort((a,b)=>Number(pins.includes(b.id))-Number(pins.includes(a.id))||
    (pins.includes(a.id)&&pins.includes(b.id)?pins.indexOf(a.id)-pins.indexOf(b.id):0));
  const pinButton=(view:SmartShelf)=><button type="button" className={styles.pinButton} disabled={!ready} title={pins.includes(view)?'Unpin shelf':'Pin shelf'}
    aria-label={`${pins.includes(view)?'Unpin':'Pin'} ${SMART_SHELVES.find(s=>s.id===view)!.label}`} aria-pressed={pins.includes(view)} onClick={()=>toggle(view)}>
    <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill={pins.includes(view)?'currentColor':'none'} stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"><path d="M7 3.5h10v17l-5-3.5-5 3.5z"/></svg>
  </button>;
  return <main className={styles.page}>
    <Link href="/reading" className={styles.back} aria-label="Back to My reading">← My reading</Link>
    <header className={styles.header}>
      <p className={styles.kicker}>Your reading</p><h1>Smart shelves</h1>
      <p>Views that keep themselves up to date as your reading changes. Pin the ones you use most to My reading.</p>
    </header>
    <div className={styles.grid}>
      <section className={styles.directory} aria-label="Smart shelf choices">
        <div className={styles.directoryHead}><h2>Views</h2><span>{ready?pins.length+' pinned':''}</span></div>
        <div className={styles.mobileChooser}>
          <label><span>Choose a smart shelf</span><select aria-label="Choose smart shelf" value={selected} onChange={e=>choose(e.target.value as SmartShelf)}>
            {rows.map(view=><option key={view.id} value={view.id}>{view.label}{pins.includes(view.id)?' · Pinned':''}</option>)}
          </select></label>{pinButton(selected)}
        </div>
        <ul className={styles.desktopChooser}>{rows.map(view=><li className={styles.viewRow} key={view.id} data-selected={selected===view.id}>
          <button type="button" aria-pressed={selected===view.id} onClick={()=>choose(view.id)} className={styles.viewButton}>
            <strong>{view.label}</strong><span>{view.rule}</span>
          </button>
          {pinButton(view.id)}
        </li>)}</ul>
        <p className={styles.privacy}>Pins are saved on this browser for your signed-in account and cleared on sign-out. Shelf results stay private.</p>
      </section>
      <section aria-labelledby="shelf-title" aria-busy={loading} className={styles.results}>
        <header className={styles.resultsHead}><div><h2 id="shelf-title">{shelf.label}</h2><p>{shelf.rule}. Newest added first.</p></div>
          <button type="button" onClick={()=>void load(null)} disabled={loading||!owner}>Refresh</button></header>
        {!owner?<p role="status" className={styles.message}>Sign in to load your private reading shelves.</p>
          :error?<div role="alert" className={styles.message}>{error} <button type="button" onClick={()=>void load(current?.next??null)}>Retry</button></div>
          :loading&&!current?<p role="status" className={styles.message}>Loading shelf…</p>
          :current&&!current.items.length?<div className={styles.message}><p>{shelf.empty}</p><Link href={selected==='unfinished-books'?'/library':selected==='highlighted-articles'?'/vault':'/'}>{selected==='unfinished-books'?'Open library':selected==='highlighted-articles'?'Open Vault':'Browse articles'} →</Link></div>:null}
        {current&&current.items.length>0&&<>
          <ul className={styles.items}>{current.items.map(item=><li key={item.id}>
            <span className={styles.kind}>{item.kind==='book'?'Book':'Article'}</span>
            <div className={styles.itemText}>
              <Link href={`/${item.kind}/${item.id}`}>{item.kind==='book'?withoutExtension(item.title):item.title}</Link>
              <p>{[item.source,item.kind==='book'?`${item.percent}% read`:item.wordCount&&`${Math.ceil(item.wordCount/230)} min`,
                item.kind==='article'&&item.highlightCount&&`${item.highlightCount} ${item.highlightCount===1?'highlight':'highlights'}`].filter(Boolean).join(' · ')}</p>
              {item.kind==='book'&&<div className={styles.progress} role="progressbar" aria-label={`${item.title} reading progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={item.percent}><span style={{width:`${item.percent}%`}}/></div>}
            </div><span className={styles.arrow} aria-hidden="true">→</span>
          </li>)}</ul>
          <footer className={styles.footer}><span role="status">{current.items.length} {current.items.length===1?'item':'items'} shown</span>
            {current.next!==null&&<button disabled={loading} onClick={()=>void load(current.next)}>{loading?'Loading…':'Load more'}</button>}</footer>
        </>}
      </section>
    </div>
  </main>;
}
