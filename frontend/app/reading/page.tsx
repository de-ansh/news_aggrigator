'use client';
import {useEffect,useState} from 'react';
import Link from 'next/link';
import {fetchBooks,fetchStarredArticles,type Article,type Book} from '@/lib/api';
import {withoutExtension,formatOf,LABEL} from '@/lib/book-formats';
import {QueueButton,useListenQueue} from '@/components/QueueButton';
import ReadingHistoryPreview from '@/components/ReadingHistoryPreview';
import PinnedSmartShelves from '@/components/PinnedSmartShelves';
import {useResumeArticles} from '@/lib/useResumeArticles';
import styles from './page.module.css';

type Ongoing={id:number;kind:'book'|'article';title:string;meta:string;fraction:number};
const bookCard=(b:Book):Ongoing=>({id:b.id,kind:'book',title:withoutExtension(b.title),meta:[b.author,LABEL[formatOf(b.mimeType)]].filter(Boolean).join(' · '),fraction:b.progress?.percent??0});

export default function ReadingPage(){
  const [books,setBooks]=useState<Book[]>([]);
  const [saved,setSaved]=useState<Article[]>([]);
  const recent=useResumeArticles().map(a=>({id:a.id,kind:'article' as const,title:a.title,meta:a.source+(a.local?' · On this device':''),fraction:a.fraction}));
  const [loading,setLoading]=useState(true);
  const [partial,setPartial]=useState(false);
  const {items,status}=useListenQueue();
  useEffect(()=>{
    let living=true;const controller=new AbortController();
    void Promise.allSettled([fetchBooks(),fetchStarredArticles(undefined, controller.signal, 12)]).then(([b,a])=>{
      if(!living)return;
      if(b.status==='fulfilled')setBooks(b.value);else setPartial(true);
      if(a.status==='fulfilled')setSaved(a.value);else setPartial(true);
      setLoading(false);
    });
    return()=>{living=false;controller.abort();};
  },[]);
  const ongoing=[...books.filter(b=>b.progress&&!b.progress.finished&&b.progress.percent>0&&b.progress.percent<1).sort((a,b)=>Date.parse(b.progress!.updatedAt)-Date.parse(a.progress!.updatedAt)).slice(0,4).map(bookCard),...recent];
  const ongoingBooks=new Set(ongoing.filter(x=>x.kind==='book').map(x=>x.id));
  const moreBooks=books.filter(b=>!ongoingBooks.has(b.id));
  const row=(x:Ongoing)=><div key={x.kind+x.id} className={styles.row}>
    <span className={styles.kind}>{x.kind==='book'?'BOOK':'ARTICLE'}</span><div className={styles.rowInfo}>
    <Link href={`/${x.kind}/${x.id}`}>{x.title}</Link><p className={styles.meta}>{x.meta} · {Math.round(x.fraction*100)}% read</p>
    <div className={styles.progress} aria-hidden><div style={{width:`${Math.min(100,Math.max(0,x.fraction*100))}%`}}/></div></div></div>;
  return <main className={`${styles.page} ${styles.readingPage}`}>
    <h1 className={styles.title}>My reading</h1><p><Link href="/semantic">Find by meaning →</Link><> · <Link href="/listen">Listening queue ({items.length}){status==='conflict'?' · review changes':''}</Link></></p><p className={styles.subtitle}>Pick up where you left off. Your books, saved articles and listening list, together.</p>
    {loading?<p>Loading…</p>:<>
      {partial&&<p className={styles.empty} role="status">Some items could not be loaded. Showing the available library.</p>}
      <section className={styles.section}><div className={styles.sectionHeading}><h2>Learning paths</h2><Link href="/reading/learning">Continue learning →</Link></div><p className={styles.meta}>Build AI engineering skills with ordered, practical projects and private notes.</p></section>
      <div className={styles.readingGrid}><div className={styles.readingColumn}>
      <section className={styles.section}><div className={styles.sectionHeading}><h2>Continue reading</h2><Link href="/reading/history">Reading history</Link></div>
        {ongoing.length?ongoing.map(row):<p className={styles.empty}>Start a book or article and it will appear here.</p>}</section>
      <section className={styles.section}><div className={styles.sectionHeading}><h2>Saved articles</h2><div><a href="/reading/downloads">Downloads</a> · <Link href="/reading/saved">All saved &amp; collections</Link></div></div>
        {saved.length?saved.slice(0,12).map(a=><div className={styles.row} key={a.id}><span className={styles.kind}>ARTICLE</span><div className={styles.rowInfo}>
          <Link href={`/article/${a.id}`}>{a.title}</Link><p className={styles.meta}>{a.source_title}{a.word_count?` · ${Math.ceil(a.word_count/230)} min`:''}</p>
        </div><QueueButton item={{id:a.id,title:a.title,source:a.source_title}}/></div>):<p className={styles.empty}>Save articles from your feed to return to later.</p>}</section>
      <ReadingHistoryPreview/>
      </div><div className={styles.bookColumn}><PinnedSmartShelves/><section className={styles.section}><div className={styles.sectionHeading}><h2>{ongoingBooks.size?'More books':'Books'}</h2><Link href="/library">All books · {books.length}</Link></div>
        {moreBooks.length?moreBooks.slice(0,8).map(b=>row(bookCard(b))):<p className={styles.empty}>{books.length?'Your current books are listed in Continue reading.':'Add books from Google Drive in your book library.'}</p>}</section></div>
      </div>
    </>}
  </main>;
}
