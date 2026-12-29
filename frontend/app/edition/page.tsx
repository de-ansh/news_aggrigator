'use client';
import {useEffect,useState} from 'react';
import Link from 'next/link';
import {fetchEdition,type ReadingEdition} from '@/lib/edition';
import {LIST_KEY} from '@/lib/reading';
import {QueueButton} from '@/components/QueueButton';
import styles from './page.module.css';

const date=(s:string)=>new Intl.DateTimeFormat(undefined,{weekday:'long',month:'long',day:'numeric',year:'numeric'}).format(new Date(s));
const shortDate=(s:string)=>new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric'}).format(new Date(s));
export default function EditionPage(){
  const [edition,setEdition]=useState<ReadingEdition|null>(null),[failed,setFailed]=useState(false),[attempt,setAttempt]=useState(0);
  useEffect(()=>{const ac=new AbortController();setEdition(null);setFailed(false);void fetchEdition(ac.signal).then(e=>{if(!ac.signal.aborted)setEdition(e)}).catch(()=>{if(!ac.signal.aborted)setFailed(true)});return()=>ac.abort()},[attempt]);
  useEffect(()=>{if(!edition)return;try{sessionStorage.setItem(LIST_KEY,JSON.stringify(edition.sections.flatMap(s=>s.stories.map(a=>a.id))))}catch{}},[edition]);
  return <main className={styles.page}>
    <nav className={styles.nav} aria-label="Reading navigation"><Link href="/">← Articles</Link><Link href="/inbox">Smart inbox</Link><Link href="/reading">My reading</Link></nav>
    <header className={styles.masthead}>
      <p className={styles.kicker}>THE TECHNICAL READING DESK</p>
      <h1>Daily edition</h1>
      <p className={styles.subtitle}>A focused reading list for the systems you build.</p>
      {edition&&<div className={styles.editionMeta}><span>{date(edition.generatedAt)}</span><span>{edition.count} {edition.count===1?'story':'stories'} · {edition.sourceCount} {edition.sourceCount===1?'source':'sources'}</span></div>}
    </header>
    {failed?<div role="alert" className={styles.empty}>Could not load this edition. <button onClick={()=>setAttempt(n=>n+1)}>Retry</button></div>:!edition?<p role="status" className={styles.empty}>Finding your reading picks…</p>:<>
      <p className={styles.notice}>Unread English articles from the last {edition.hours} hours. Refreshes as you read; topic matches are based on titles, not AI-written summaries.</p>
      {edition.sections.length>0?<>
        <nav className={styles.index} aria-label="Edition sections">{edition.sections.map(s=><a key={s.id} href={`#${s.id}`}>{s.label}<span>{s.stories.length}</span></a>)}</nav>
        {edition.sections.map((section,i)=><section className={styles.section} id={section.id} key={section.id} aria-labelledby={`${section.id}-heading`}>
          <header className={styles.sectionHeader}><span className={styles.number}>{String(i+1).padStart(2,'0')}</span><h2 id={`${section.id}-heading`}>{section.label}</h2></header>
          <div className={styles.stories}>{section.stories.map((story,j)=><article key={story.id} className={`${styles.story} ${j===0?styles.lead:''}`}>
            <div className={styles.meta}><span>{story.source}</span><span>{shortDate(story.published)}</span>{story.words? <span>{Math.max(1,Math.ceil(story.words/230))} min</span>:null}</div>
            <h3><Link href={`/article/${story.id}`}>{story.title}</Link></h3>
            <p className={styles.why}><span>Matched:</span> {story.reasons.join(' · ')}</p>
            <div className={styles.actions}><Link href={`/article/${story.id}`}>Read article →</Link><QueueButton item={{id:story.id,title:story.title,source:story.source}}/></div>
          </article>)}</div>
        </section>)}
        <footer className={styles.footer}><p>Selected from {edition.candidates}{edition.limited?'+ recent': ''} eligible articles. Up to three stories per topic, two per source; related stories remain in your inbox.</p><Link href="/inbox">Browse the full smart inbox →</Link></footer>
      </>:<div className={styles.empty}><h2>No matching stories yet.</h2><p>There’s no need to fill the edition with less relevant articles.</p><Link href="/inbox">Browse the full inbox</Link></div>}
    </>}
  </main>
}
