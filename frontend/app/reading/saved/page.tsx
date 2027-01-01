'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import KindleDownload from '@/components/KindleDownload';
import {QueueButton} from '@/components/QueueButton';
import {PRIVATE_CLEARED_EVENT} from '@/lib/reader-audio-focus';
import {savedCollections,searchSavedArticles,newSavedCollection,renameSavedCollection,deleteSavedCollection,setSavedCollection,SavedAuthError,type SavedArticle,type SavedCollection,type SavedFilter} from '@/lib/saved-collections';
import styles from './saved.module.css';

const initial:SavedFilter={q:'',read:'all',collection:'all',page:1};
const savedDate=(value:string|null)=>value?new Date(value).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}):'Date unknown';

export default function SavedArticles(){
  const [filter,setFilter]=useState(initial),[rows,setRows]=useState<SavedArticle[]>([]),[total,setTotal]=useState(0),[more,setMore]=useState(false);
  const [collections,setCollections]=useState<SavedCollection[]>([]),[limited,setLimited]=useState(false);
  const [collectionError,setCollectionError]=useState(''),[error,setError]=useState(''),[mutationError,setMutationError]=useState(''),[notice,setNotice]=useState('');
  const [pending,setPending]=useState(true),[busy,setBusy]=useState(false),[revision,setRevision]=useState(0),[ended,setEnded]=useState(false);
  const [expanded,setExpanded]=useState<number|null>(null),[naming,setNaming]=useState<{mode:'new'|'rename';id?:number}|null>(null),[name,setName]=useState('');
  const closed=useRef(false),read=useRef<AbortController|null>(null),catalog=useRef<AbortController|null>(null),mutation=useRef<AbortController|null>(null);
  const clear=useCallback(()=>{closed.current=true;read.current?.abort();catalog.current?.abort();mutation.current?.abort();setRows([]);setCollections([]);setTotal(0);setMore(false);setFilter(initial);setExpanded(null);setNaming(null);setName('');setError('');setMutationError('');setCollectionError('');setNotice('');setEnded(true);setBusy(false);setPending(false);},[]);
  useEffect(()=>{
    closed.current=false;
    const storage=(event:StorageEvent)=>{if(event.key==='reader.offlineGeneration')clear();};
    window.addEventListener(PRIVATE_CLEARED_EVENT,clear);window.addEventListener('storage',storage);
    return()=>{closed.current=true;read.current?.abort();catalog.current?.abort();mutation.current?.abort();window.removeEventListener(PRIVATE_CLEARED_EVENT,clear);window.removeEventListener('storage',storage);};
  },[clear]);
  useEffect(()=>{
    if(ended||closed.current)return;
    const c=new AbortController();catalog.current=c;setCollectionError('');
    void savedCollections(c.signal).then(data=>{if(!c.signal.aborted&&!closed.current){setCollections(data.items);setLimited(data.hasMore);}})
      .catch(e=>{if(c.signal.aborted||closed.current)return;if(e instanceof SavedAuthError)clear();else setCollectionError('Could not load collections. Retry below.');});
    return()=>c.abort();
  },[revision,ended,clear]);
  useEffect(()=>{
    if(ended||closed.current)return;
    const c=new AbortController();read.current=c;setPending(true);setError('');
    const timer=setTimeout(()=>{void searchSavedArticles(filter,c.signal).then(data=>{
      if(c.signal.aborted||closed.current)return;
      setRows(data.items);setTotal(data.total);setMore(data.hasMore);
      if(data.items.length===0&&filter.page>1)setFilter(f=>({...f,page:Math.max(1,f.page-1)}));
    }).catch(e=>{if(c.signal.aborted||closed.current)return;if(e instanceof SavedAuthError)clear();else{setRows([]);setError(e instanceof Error?e.message:'Could not load saved articles.');}})
      .finally(()=>{if(!c.signal.aborted&&!closed.current)setPending(false);});},180);
    return()=>{clearTimeout(timer);c.abort();};
  },[filter,revision,ended,clear]);
  const apply=(patch:Partial<SavedFilter>)=>{if(closed.current)return;read.current?.abort();setRows([]);setTotal(0);setMore(false);setPending(true);setExpanded(null);setError('');setFilter(f=>({...f,page:1,...patch}));};
  const refresh=()=>setRevision(v=>v+1);
  const perform=async(action:(signal:AbortSignal)=>Promise<void>)=>{
    if(closed.current||mutation.current)return;
    const controller=new AbortController();mutation.current=controller;setBusy(true);setMutationError('');setNotice('');
    try{await action(controller.signal);}
    catch(e){if(!controller.signal.aborted&&!closed.current){if(e instanceof SavedAuthError)clear();else setMutationError(e instanceof Error?e.message:'Could not change the collection.');}}
    finally{if(mutation.current===controller)mutation.current=null;if(!controller.signal.aborted&&!closed.current){setPending(true);setBusy(false);refresh();}}
  };
  const live=(signal:AbortSignal)=>!signal.aborted&&!closed.current;
  const chosen=collections.find(c=>c.id===filter.collection);
  const saveName=()=>{if(!naming||!name.trim())return;const action=naming,value=name.trim();
    void perform(async signal=>{
      if(action.mode==='new'){const created=await newSavedCollection(value,signal);if(!live(signal))return;setNotice(`Created “${created.name}”. Add saved articles with Organize.`);}
      else if(action.id){await renameSavedCollection(action.id,value,signal);if(!live(signal))return;setNotice('Collection renamed.');}
      if(live(signal)){setNaming(null);setName('');}
    });
  };
  const remove=()=>{if(!chosen||!confirm(`Delete “${chosen.name}”? Its books and saved articles stay in your reading library.`))return;
    void perform(async signal=>{await deleteSavedCollection(chosen.id,signal);if(live(signal)){apply({collection:'all'});setNotice('Collection removed. All books and saved articles are kept.');}});
  };
  const toggle=(a:SavedArticle,c:SavedCollection,inIt:boolean)=>void perform(async signal=>{
    await setSavedCollection(a.id,c.id,inIt,signal);
    if(live(signal))setNotice(inIt?`Added to “${c.name}”.`:`Removed from “${c.name}” (article stays saved).`);
  });
  return <main className={styles.page}>
    <Link className={styles.back} href="/reading">← My reading</Link>
    <header className={styles.heading}><div><h1>Saved articles</h1><p>Keep the articles worth returning to, organized by topic or project.</p></div>{!ended&&<button className={styles.primary} onClick={()=>{setNaming({mode:'new'});setName('');}} disabled={busy}>New collection</button>}</header>
    {ended?<p role="status">Private session ended. Sign in again to see your saved articles.</p>:<>
      <section className={styles.filters} aria-label="Filter saved articles">
        <label className={styles.search}>Search <input type="search" value={filter.q} maxLength={120} placeholder="Title, publisher or collection" onChange={e=>apply({q:e.target.value})}/></label>
        <label>Collection <select aria-label="Collection" value={String(filter.collection)} onChange={e=>apply({collection:e.target.value==='all'||e.target.value==='unfiled'?e.target.value:Number(e.target.value)})}>
          <option value="all">All saved</option><option value="unfiled">Unfiled</option>{collections.map(c=><option value={c.id} key={c.id}>{c.name} ({c.articleCount})</option>)}
        </select></label>
        <label>Reading status <select aria-label="Reading status" value={filter.read} onChange={e=>apply({read:e.target.value as SavedFilter['read']})}><option value="all">All</option><option value="unread">Unread</option><option value="read">Read</option></select></label>
        {(filter.q||filter.collection!=='all'||filter.read!=='all')&&<button onClick={()=>apply(initial)} disabled={busy}>Clear filters</button>}
      </section>
      <div className={styles.collectionInfo}>
        <p>Collections are shared with your <Link href="/library">book library</Link>. Add an article to several without duplicating it.</p>
        {chosen&&<div className={styles.actions}><button disabled={busy} onClick={()=>{setNaming({mode:'rename',id:chosen.id});setName(chosen.name);}}>Rename</button><button disabled={busy} onClick={remove}>Delete collection</button></div>}
      </div>
      {naming&&<form className={styles.nameForm} onSubmit={e=>{e.preventDefault();saveName();}}><label>{naming.mode==='rename'?'Rename collection':'New collection name'}<input autoFocus maxLength={80} value={name} onChange={e=>setName(e.target.value)} /></label><button className={styles.primary} disabled={busy||!name.trim()} type="submit">{naming.mode==='rename'?'Save name':'Create'}</button><button type="button" disabled={busy} onClick={()=>{setNaming(null);setName('');}}>Cancel</button></form>}
      {limited&&<p className={styles.message}>Showing the first 200 collections. You can manage the full list in your book library.</p>}
      {collectionError&&<p role="alert" className={styles.message}>{collectionError} <button onClick={refresh}>Retry</button></p>}
      {error&&<p role="alert" className={styles.message}>{error} <button onClick={refresh}>Refresh</button></p>}
      {mutationError&&<p role="alert" className={styles.message}>{mutationError}</p>}
      {busy&&<p role="status" className={styles.message}>Saving collection changes…</p>}
      {notice&&<p role="status" className={styles.message}>{notice}</p>}
      <div className={styles.resultsHeading}><h2>{chosen?.name??(filter.collection==='unfiled'?'Unfiled':'Saved articles')}</h2><span role="status">{pending?'Loading…':`${total} article${total===1?'':'s'}`}</span></div>
      {!pending&&rows.length>0&&<div className={styles.kindle}><KindleDownload key={rows.map(r=>r.id).join()} ids={rows.map(r=>r.id)} title={chosen?.name??(filter.collection==='unfiled'?'Unfiled saved articles':'Saved articles')} label={`Download these ${rows.length} for Kindle`}/></div>}
      {!pending&&!error&&!rows.length&&<p className={styles.empty}>{filter.q||filter.collection!=='all'||filter.read!=='all'?'No saved articles match this view. Try another filter.':'Nothing saved yet. Use Save for later on an article.'} <Link href="/">Browse articles</Link></p>}
      <ul className={styles.list}>
        {rows.map(a=><li key={a.id} className={styles.row}>
          <div className={styles.article}><Link className={styles.title} href={`/article/${a.id}`}>{a.title}</Link><p className={styles.meta}>{a.source}{a.wordCount? ` · ${Math.ceil(a.wordCount/230)} min`:''} · {a.isRead?'Read':'Unread'} · Saved {savedDate(a.savedAt)}</p>
            {a.collections.length>0&&<div className={styles.labels}>{a.collections.map(c=><button key={c.id} onClick={()=>apply({collection:c.id})} disabled={busy}>{c.name}</button>)}</div>}
          </div>
          <div className={styles.actions}><button onClick={()=>setExpanded(v=>v===a.id?null:a.id)} aria-expanded={expanded===a.id} aria-controls={`organize-${a.id}`} disabled={busy}>{expanded===a.id?'Done':'Organize'}</button><QueueButton item={{id:a.id,title:a.title,source:a.source}}/></div>
          {expanded===a.id&&<div className={styles.organize} id={`organize-${a.id}`} aria-label={`Collections for ${a.title}`}>
            <strong>Add or remove collections</strong>
            {collections.length?<div className={styles.checks}>{collections.map(c=><label key={c.id}><input type="checkbox" checked={a.collections.some(x=>x.id===c.id)} disabled={busy||pending} onChange={e=>toggle(a,c,e.target.checked)}/><span>{c.name}</span></label>)}</div>:<p>No collections yet. Create one above to organize this article.</p>}
          </div>}
        </li>)}
      </ul>
      {(filter.page>1||more)&&<div className={styles.pagination}><button disabled={pending||busy||filter.page===1} onClick={()=>apply({page:filter.page-1})}>Previous</button><span>Page {filter.page}</span><button disabled={pending||busy||!more} onClick={()=>apply({page:filter.page+1})}>Next</button></div>}
    </>}
  </main>;
}
