'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { vaultLink, vaultMarkdown, type VaultItem } from '@/lib/vault';
import { VAULT_CATEGORIES, VAULT_LABEL, vaultDate, vaultLocation, vaultPreviews, type VaultCategory, type VaultPageResult, type VaultScope } from '@/lib/vault-search';
import { PRIVATE_CLEARED_EVENT } from '@/lib/reader-audio-focus';
import { obsidianFiles, obsidianZip } from '@/lib/obsidian';
import styles from './page.module.css';
const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

async function loadCategory(kind:VaultCategory,q:string,page:number,signal:AbortSignal):Promise<VaultPageResult>{
  const r=await fetch(API+'/api/vault/search',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind,q,page:String(page)}),cache:'no-store',signal});
  if(!r.ok)throw Error('Could not load your private vault.');
  const data=await r.json();
  if(!Array.isArray(data.items)||typeof data.hasMore!=='boolean')throw Error('Invalid vault response.');
  return {items:data.items,hasMore:data.hasMore};
}

const formatType=(type:string)=>type.charAt(0).toUpperCase()+type.slice(1);
function VaultRow({item,onTopic}:{item:VaultItem;onTopic:(tag:string)=>void}){
  const when=vaultDate(item.date),location=vaultLocation(item);
  return <article className={styles.row}>
    <div className={styles.meta}><span className={styles.itemType}>{formatType(item.type)}{item.note&&item.type==='highlight'?' with note':''}</span>{item.source&&<span>{item.source}</span>}{when&&<time dateTime={item.date}>{when}</time>}</div>
    <h3><Link href={vaultLink(item)} aria-label={`Open ${item.kind}: ${item.title}`}>{item.title}<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h13m-5-5 5 5-5 5"/></svg></Link></h3>
    {item.excerpt&&<blockquote>{item.excerpt}</blockquote>}
    {item.note&&<div className={styles.note}><span>My note</span><p>{item.note}</p></div>}
    {(item.tags.length>0||location)&&<div className={styles.rowFooter}>{location&&<span className={styles.location}>{location}</span>}<div className={styles.tags}>{item.tags.map((t,i)=><button key={i} type="button" onClick={()=>onTopic(t)}>{t}</button>)}</div></div>}
  </article>;
}

export default function VaultPage(){
  const [kind,setKind]=useState<VaultScope>('highlights'),[input,setInput]=useState(''),[q,setQ]=useState(''),[page,setPage]=useState(1);
  const [results,setResults]=useState<Partial<Record<VaultCategory,VaultPageResult>>>({});
  const [failed,setFailed]=useState<VaultCategory[]>([]),[review,setReview]=useState<VaultItem[]>([]),[loading,setLoading]=useState(true),[reviewFailed,setReviewFailed]=useState(false),[retry,setRetry]=useState(0);
  const searchRef=useRef<HTMLInputElement>(null),cleared=useRef(false),active=useRef<AbortController|null>(null),reviewActive=useRef<AbortController|null>(null);
  useEffect(()=>{
    const clear=()=>{cleared.current=true;active.current?.abort();reviewActive.current?.abort();setResults({});setReview([]);setInput('');setQ('');setFailed([]);setLoading(false);};
    window.addEventListener(PRIVATE_CLEARED_EVENT,clear);
    const key=(e:KeyboardEvent)=>{const t=e.target;if(e.key==='/'&&!e.metaKey&&!e.ctrlKey&&!e.altKey&&!(t instanceof HTMLElement&&(t.isContentEditable||t.closest('input,textarea,select')))){e.preventDefault();searchRef.current?.focus();}};
    window.addEventListener('keydown',key);
    return()=>{window.removeEventListener(PRIVATE_CLEARED_EVENT,clear);window.removeEventListener('keydown',key);};
  },[]);
  useEffect(()=>{
    if(cleared.current)return;
    const controller=new AbortController();reviewActive.current=controller;setReviewFailed(false);
    fetch(API+'/api/vault/review',{cache:'no-store',signal:controller.signal}).then(r=>{if(!r.ok)throw Error();return r.json()}).then(r=>{if(!controller.signal.aborted&&!cleared.current)setReview(Array.isArray(r.items)?r.items:[]);}).catch(()=>{if(!controller.signal.aborted&&!cleared.current)setReviewFailed(true);});
    return()=>controller.abort();
  },[]);
  useEffect(()=>{
    if(cleared.current)return;
    const controller=new AbortController();active.current=controller;setLoading(true);setResults({});setFailed([]);
    const scopes=kind==='all'?VAULT_CATEGORIES:[kind];
    Promise.allSettled(scopes.map(scope=>loadCategory(scope,q,kind==='all'?1:page,controller.signal))).then(rows=>{
      if(controller.signal.aborted||cleared.current)return;
      const found:Partial<Record<VaultCategory,VaultPageResult>>={},missing:VaultCategory[]=[];
      rows.forEach((row,i)=>{const scope=scopes[i];if(row.status==='fulfilled')found[scope]=row.value;else missing.push(scope);});
      setResults(found);setFailed(missing);setLoading(false);
    });
    return()=>controller.abort();
  },[kind,q,page,retry]);
  const submit=()=>{const value=input.trim();setQ(value);setKind(value?'all':'highlights');setPage(1);};
  const choose=(scope:VaultScope)=>{setKind(scope);setPage(1);};
  const clearSearch=()=>{setInput('');setQ('');setKind('highlights');setPage(1);searchRef.current?.focus();};
  const topic=(tag:string)=>{setInput(tag);setQ(tag);setKind('books');setPage(1);searchRef.current?.focus();};
  const previews=kind==='all'?vaultPreviews(results,failed):[];
  const items=kind==='all'?previews.flatMap(g=>g.items):results[kind]?.items??[];
  const more=kind!=='all'&&Boolean(results[kind]?.hasMore);
  const exportPage=()=>{
    if(!items.length||cleared.current)return;
    const url=URL.createObjectURL(new Blob([vaultMarkdown(items,location.origin)],{type:'text/markdown;charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download='clean-reader-vault.md';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  const [exporting,setExporting]=useState(''),[exportError,setExportError]=useState('');
  const exportAll=async()=>{
    if(exporting||cleared.current)return;
    setExporting('Collecting your highlights and notes…');setExportError('');
    try{
      const all:VaultItem[]=[];
      // shortcut: stops at 100 pages (3,000 per source) per list; page through by date if a vault ever outgrows it.
      for(const scope of ['highlights','notes'] as const)for(let page=1;page<=100;page++){
        const r=await loadCategory(scope,'',page,new AbortController().signal);
        if(cleared.current)return;
        all.push(...r.items);if(!r.hasMore)break;
      }
      const files=obsidianFiles(all,location.origin,new Date().toISOString().slice(0,10));
      if(!files.length){setExportError('No highlights or notes to export yet.');return;}
      const url=URL.createObjectURL(await obsidianZip(files));
      const a=document.createElement('a');a.href=url;a.download='clean-reader-obsidian.zip';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
      setExporting(`Downloaded ${files.length} note${files.length===1?'':'s'}. Unzip into your Obsidian vault.`);
      setTimeout(()=>setExporting(''),6000);return;
    }catch{setExportError('Could not prepare the export. Try again.');}
    setExporting('');
  };
  const visibleGroups=previews.filter(x=>x.items.length||x.hasMore||x.failed);
  return <main className={styles.page}>
    <header className={styles.header}><div><h1>Knowledge Vault</h1><p>Find the ideas you kept. Your notes stay private.</p></div><div className={styles.headerActions}><button type="button" className={styles.export} onClick={exportAll} disabled={Boolean(exporting)&&!exporting.startsWith('Downloaded')} title="One Markdown note per article and book, with every highlight and note">Download all for Obsidian</button><Link href="/library" className={styles.libraryLink}>Book library</Link></div></header>
    {(exporting||exportError)&&<p role={exportError?'alert':'status'} className={styles.exportStatus}>{exportError||exporting}</p>}
    <form className={styles.searchForm} onSubmit={e=>{e.preventDefault();submit();}}>
      <label htmlFor="vault-search">Search everything in your vault</label>
      <div className={styles.searchRow}><input ref={searchRef} id="vault-search" type="search" value={input} maxLength={120} onChange={e=>setInput(e.target.value)} placeholder="A topic, quote, book or note…" onKeyDown={e=>{if(e.key==='Escape')clearSearch();}}/><button type="submit" className={styles.searchButton}>Search</button>{(input||q)&&<button type="button" onClick={clearSearch} className={styles.clear}>Clear</button>}</div>
    </form>
    <div className={styles.tabs} role="group" aria-label="Vault categories">{q&&<button type="button" aria-pressed={kind==='all'} onClick={()=>choose('all')}>All results</button>}{VAULT_CATEGORIES.map(c=><button key={c} type="button" aria-pressed={kind===c} onClick={()=>choose(c)}>{VAULT_LABEL[c]}</button>)}</div>
    <div className={styles.workspace}>
      <section className={styles.results} aria-label="Vault results">
        <div className={styles.resultsHeader}><div><h2>{kind==='all'?'Search results':VAULT_LABEL[kind]}</h2><p>{q?`For “${q}”`:kind==='highlights'?'Passages you marked while reading.':kind==='notes'?'Your own thoughts and annotations.':kind==='books'?'Books and your collections.':'Articles saved to read again.'}</p></div><button type="button" className={styles.export} disabled={loading||!items.length} onClick={exportPage} title="Download only the items displayed below">Export shown · Markdown</button></div>
        {loading?<p className={styles.empty} role="status">Searching your private vault…</p>:failed.length>0&&items.length===0?<div className={styles.empty} role="alert"><h3>Couldn't load your vault</h3><p>Check your connection or sign in again.</p><button onClick={()=>setRetry(n=>n+1)}>Try again</button></div>:items.length===0&&!visibleGroups.length?<div className={styles.empty} role="status"><h3>{q?'No matching items':'Nothing saved here yet'}</h3><p>{q?'Try a shorter query or a different topic.':'Save an article, book or highlight while reading to build your vault.'}</p>{q&&<button onClick={clearSearch}>Clear search</button>}</div>:kind==='all'?<div className={styles.groups}>{visibleGroups.map(group=><section key={group.category} className={styles.group}><div className={styles.groupHeading}><h3>{VAULT_LABEL[group.category]}</h3>{(group.hasMore||group.items.length>0)&&<button type="button" onClick={()=>choose(group.category)}>{group.hasMore?'See more':'View category'}</button>}</div>{group.failed?<p role="alert" className={styles.partial}>Couldn't search this category. <button type="button" onClick={()=>setRetry(n=>n+1)}>Retry</button></p>:group.items.map(x=><VaultRow key={x.key} item={x} onTopic={topic}/>)}</section>)}</div>:<><div>{items.map(x=><VaultRow key={x.key} item={x} onTopic={topic}/>)}</div>{(page>1||more)&&<div className={styles.pager}><button disabled={page===1||loading} onClick={()=>setPage(p=>p-1)}>Previous</button><span>Page {page}</span><button disabled={!more||loading} onClick={()=>setPage(p=>p+1)}>Next</button></div>}</>}
      </section>
      {!q&&<aside className={styles.review}><details><summary><span>Revisit today</span><span className={styles.reviewCount}>{review.length?review.length+' saved '+(review.length===1?'passage':'passages'):''}</span></summary>{reviewFailed?<p className={styles.reviewEmpty}>Couldn't load today's review.</p>:review.length===0?<p className={styles.reviewEmpty}>Highlights you save will appear here for a daily revisit.</p>:review.map(x=><VaultRow key={x.key} item={x} onTopic={topic}/>)}</details></aside>}
    </div>
  </main>;
}
