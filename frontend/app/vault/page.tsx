'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { vaultLink, vaultMarkdown, type VaultItem } from '@/lib/vault';
import styles from './page.module.css';
const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';
const categories = ['highlights','notes','books','articles'] as const;
const label = { highlights:'Highlights', notes:'Notes', books:'Books & collections', articles:'Saved articles' };
export default function VaultPage(){
  const [kind,setKind]=useState<typeof categories[number]>('highlights'), [input,setInput]=useState(''), [q,setQ]=useState(''), [page,setPage]=useState(1);
  const [items,setItems]=useState<VaultItem[]>([]), [review,setReview]=useState<VaultItem[]>([]), [more,setMore]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState('');
  useEffect(()=>{
    const controller=new AbortController();
    fetch(API+'/api/vault/review',{cache:'no-store',signal:controller.signal}).then(r=>{if(!r.ok)throw Error();return r.json()}).then(r=>setReview(r.items)).catch(()=>{});
    return()=>controller.abort();
  },[]);
  useEffect(()=>{
    const controller=new AbortController();setLoading(true);setError('');setItems([]);setMore(false);
    fetch(API+'/api/vault/search',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind,q,page:String(page)}),cache:'no-store',signal:controller.signal})
      .then(r=>{if(!r.ok)throw Error('Could not load your private vault.');return r.json()})
      .then(r=>{if(!controller.signal.aborted){setItems(r.items);setMore(r.hasMore);setLoading(false)}})
      .catch(()=>{if(!controller.signal.aborted){setError('Could not load your private vault. Check your connection or sign in again.');setLoading(false);}});
    return()=>controller.abort();
  },[kind,q,page]);
  const exportPage=()=>{
    const url=URL.createObjectURL(new Blob([vaultMarkdown(items,location.origin)],{type:'text/markdown;charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download='clean-reader-vault.md';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  const card=(x:VaultItem)=><article key={x.key} className={styles.card}>
    <div className={styles.meta}>{x.type}{x.source?' · '+x.source:''}</div><Link href={vaultLink(x)}>{x.title}</Link>
    {x.tags.length>0&&<div className={styles.tags}>{x.tags.map((t,i)=><button key={i} onClick={()=>{setKind('books');setQ(t);setInput(t);setPage(1)}}>{t}</button>)}</div>}
    {x.excerpt&&<blockquote>{x.excerpt}</blockquote>}{x.note&&<p className={styles.note}>{x.note}</p>}
    {x.position&&<small className={styles.meta}>Location: {x.position}</small>}
  </article>;
  return <main className={styles.page}><nav><Link href="/reading">← My reading</Link><Link href="/library">Library</Link></nav>
    <h1>Knowledge Vault</h1><p className={styles.intro}>Find the ideas you kept, and revisit what mattered. Your notes stay private.</p>
    {review.length>0&&<section className={styles.review}><h2>Revisit today</h2><div className={styles.grid}>{review.map(card)}</div></section>}
    <section><div className={styles.toolbar}><form onSubmit={e=>{e.preventDefault();setQ(input.trim());setPage(1)}}><label htmlFor="vault-search">Search your vault</label><div><input id="vault-search" value={input} maxLength={120} onChange={e=>setInput(e.target.value)} placeholder="A topic, quote or note…"/><button type="submit">Search</button></div></form>
    <button disabled={loading||!items.length} onClick={exportPage}>Export this page · Markdown</button></div>
    <div className={styles.tabs} aria-label="Vault categories">{categories.map(c=><button key={c} aria-pressed={kind===c} onClick={()=>{setKind(c);setPage(1)}}>{label[c]}</button>)}</div>
    {loading?<p role="status">Loading…</p>:error?<p role="alert">{error}</p>:items.length===0?<p>No matching items. Save an article or add a highlight to start your vault.</p>:<div className={styles.grid}>{items.map(card)}</div>}
    <div className={styles.pager}><button disabled={page===1||loading} onClick={()=>setPage(p=>p-1)}>Previous</button><span>Page {page}</span><button disabled={!more||loading} onClick={()=>setPage(p=>p+1)}>Next</button></div></section>
  </main>;
}
