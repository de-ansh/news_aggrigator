'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { fetchInbox, filterTopic, topics, type Inbox, type InboxItem } from '@/lib/inbox';
import styles from './page.module.css';

const day = (t:string) => new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric'}).format(new Date(t));
function Article({a}:{a:InboxItem}) {
  return <div className={styles.article}>
    <div className={styles.meta}><span>{a.source}</span><span>{day(a.published)}</span>{a.words?<span>{Math.max(1,Math.ceil(a.words/230))} min</span>:null}</div>
    <Link href={`/article/${a.id}`} className={styles.title}>{a.title}</Link>
    <div className={styles.meta}>{a.topic} · {a.reasons.join(' · ')||'Read'}</div>
  </div>
}
export default function InboxPage(){
  const [state,setState]=useState('unread'),[source,setSource]=useState(''),[topic,setTopic]=useState('');
  const [data,setData]=useState<Inbox|null>(null),[error,setError]=useState(false),[retry,setRetry]=useState(0);
  const [sources,setSources]=useState<Inbox['sources']>([]);
  useEffect(()=>{
    const ac=new AbortController();setData(null);setError(false);
    void fetchInbox(state,source,ac.signal).then(x=>{ if(!ac.signal.aborted){setData(x);setSources(x.sources);} }).catch(()=>{if(!ac.signal.aborted)setError(true);});
    return()=>ac.abort();
  },[state,source,retry]);
  const groups=filterTopic(data?.groups??[],topic);
  const brief=groups.filter(g=>data?.brief.includes(g.article.id));
  return <main className={styles.page}>
    <nav className={styles.nav}><Link href="/">← Articles</Link><Link href="/reading">My reading</Link><Link href="/edition">Daily edition</Link></nav>
    <header><p className={styles.kicker}>YOUR READING DESK</p><h1>Smart inbox</h1><p className={styles.subtitle}>Find what matters. Related stories stay together, without losing any articles.</p></header>
    <div className={styles.filters}>
      <div className={styles.segment} aria-label="Reading status">{[['unread','Unread'],['saved','Saved'],['all','All']].map(([v,label])=><button type="button" aria-pressed={state===v} key={v} onClick={()=>setState(v)}>{label}</button>)}</div>
      <label>Topic<select aria-label="Topic" value={topic} onChange={e=>setTopic(e.target.value)}><option value="">All topics</option>{topics.map(t=><option key={t}>{t}</option>)}</select></label>
      <label>Source<select aria-label="Source" value={source} onChange={e=>setSource(e.target.value)}><option value="">All sources</option>{sources.map(s=><option key={s.id} value={s.id}>{s.title}</option>)}</select></label>
    </div>
    {error?<div role="alert">Could not load inbox. <button onClick={()=>setRetry(x=>x+1)}>Retry</button></div>:!data?<p role="status">Loading inbox…</p>:<>
      {state==='unread'&&!topic&&!source&&<section className={styles.brief} aria-label="Daily reading brief"><header><p className={styles.kicker}>LAST 24 HOURS</p><h2>Daily reading brief</h2></header>
        {brief.length?<ol>{brief.map(g=><li key={g.article.id}><Link href={`/article/${g.article.id}`}>{g.article.title}</Link><span className={styles.meta}>{g.article.source} · {g.article.topic}</span></li>)}</ol>:<p className={styles.meta}>No recent unread stories in this window.</p>}</section>}
      <section aria-label="Prioritized articles">
        <div className={styles.summary}><h2>{groups.length} {groups.length===1?'group':'groups'}</h2><span className={styles.meta}>{data.limited?`Latest ${data.window}`:`${data.count} articles`} in this selection</span></div>
        <p className={styles.meta}>Ranked by unread (+12), saved (+6), last 24 hours (+3), full text (+2). Topic matching uses title keywords.</p>
        {groups.length?groups.map(g=><article className={styles.group} key={g.article.id}><Article a={g.article}/>
          {g.alternatives.length>0&&<details className={styles.related}><summary>{g.alternatives.length} related {g.alternatives.length===1?'article':'articles'}</summary>{g.alternatives.map(x=><div key={x.article.id} className={styles.relatedEntry}><span className={styles.meta}>{x.reason} · distinct article retained</span><Article a={x.article}/></div>)}</details>}
        </article>):<p className={styles.empty}>No articles match this selection.</p>}
        {data.limited&&<p className={styles.empty}>Older stories are available in <Link href="/">Articles</Link>. Choose a source or status to narrow this window.</p>}
      </section>
    </>}
  </main>
}
