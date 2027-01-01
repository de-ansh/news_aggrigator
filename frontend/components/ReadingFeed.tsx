'use client';

import {useState,useEffect,useCallback,useRef} from 'react';
import {type Article,type Section,type Source,fetchSources,fetchArticles,fetchSections,fetchStarredPage,formatDate,getReadingTime,toggleArticleStar,markAllRead} from '@/lib/api';
import styles from '@/app/page.module.css';
import {fetchEdition,type ReadingEdition,editionFeedRows} from '@/lib/edition';
import {ENGINEERING_SECTION} from '@/lib/engineering-picks';
import EngineeringPicks from '@/components/EngineeringPicks';
import {STUDY_SECTION} from '@/lib/ihatereading-study';
import StudyCollection from '@/components/StudyCollection';
import Sidebar from '@/components/Sidebar';
import MediumImport from '@/components/MediumImport';
import SaveLink from '@/components/SaveLink';
import NewsletterImport from '@/components/NewsletterImport';
import {useMe} from '@/lib/useMe';
import Link from 'next/link';
import {LIST_KEY} from '@/lib/reading';
import {FEED_RETURN_KEY,feedAddress} from '@/lib/feed-return';
import FeedAside from '@/components/FeedAside';
import ContinueArticle from '@/components/ContinueArticle';
import {QueueButton} from '@/components/QueueButton';
import {FEED_LAYOUT_KEY,parseFeedLayout,type FeedLayout} from '@/lib/feed-layout';

const PAGE_SIZE=50;
const FILTERS=[['all','All'],['unread','Unread'],['starred','Saved']] as const;
type Filter=typeof FILTERS[number][0];
type FeedArticle=Pick<Article,'id'|'title'|'source_title'|'published_at'|'word_count'|'is_read'|'is_starred'|'excerpt'|'lead_image'|'has_media'> & {editionTopic?:string};

export default function ReadingFeed({editionMode=false}:{editionMode?:boolean}){
  const me=useMe();
  const [articles,setArticles]=useState<FeedArticle[]>([]);
  const [filter,setFilter]=useState<Filter>('all');
  const [section,setSection]=useState('');
  const [source,setSource]=useState<number|null>(null);
  const [allSources,setAllSources]=useState<Source[]|null>(null);
  // A small section (postmortems by cause) gets one chip per source; big ones keep the By source page.
  const sectionSources=section&&allSources?allSources.filter(x=>x.section===section):[];
  const chips=sectionSources.length>1&&sectionSources.length<=8?sectionSources:[];
  useEffect(()=>{if(!section||allSources)return;let live=true;void fetchSources().then(list=>{if(live)setAllSources(list);}).catch(()=>{});return()=>{live=false;};},[section,allSources]);
  const [edition,setEdition]=useState<ReadingEdition|null>(null);
  const [sectionList,setSectionList]=useState<Section[]>([]);
  const sections=[...new Set([...sectionList.map(x=>x.name),STUDY_SECTION])];
  const studyMode=!editionMode&&section===STUDY_SECTION;
  useEffect(()=>{let live=true;void fetchSections().then(list=>{if(live)setSectionList(list);}).catch(()=>{});return()=>{live=false;};},[]);
  const [addressReady,setAddressReady]=useState(false);
  useEffect(()=>{setAddressReady(true);const params=new URLSearchParams(location.search);const search=params.get('q');if(search)setQuery(search.slice(0,120));if(editionMode)return;const f=params.get('filter');if(f==='unread'||f==='starred')setFilter(f);const selected=params.get('section');if(selected&&selected.length<=40&&f!=='starred'){setSection(selected);const from=Number(params.get('source'));if(selected===STUDY_SECTION)setFilter('all');else if(Number.isSafeInteger(from)&&from>0)setSource(from);}},[editionMode]);
  // The address follows the list, so a reload, the back button or a shared link keep it.
  useEffect(()=>{if(editionMode||!addressReady)return;const next=feedAddress(location.search,{filter,section,source});if(next!==location.pathname+location.search)history.replaceState(history.state,'',next);},[editionMode,addressReady,filter,section,source]);
  const changeFilter=(value:Filter)=>{if(editionMode){window.location.assign('/?filter='+value);return;}if(value==='starred'||studyMode){setSection('');setSource(null);}setFilter(value);};
  const changeSection=(value:string)=>{if(editionMode){window.location.assign('/?section='+encodeURIComponent(value));return;}setSection(value);setSource(null);if(value&&(filter==='starred'||value===STUDY_SECTION))setFilter('all');};
  const [query,setQuery]=useState('');
  const [layout,setLayout]=useState<FeedLayout>('list');
  const searchRef=useRef<HTMLInputElement>(null);
  useEffect(()=>{try{setLayout(parseFeedLayout(localStorage.getItem(FEED_LAYOUT_KEY)));}catch{}},[]);
  const changeLayout=(value:FeedLayout)=>{setLayout(value);try{localStorage.setItem(FEED_LAYOUT_KEY,value);}catch{}};
  const [drawerOpen,setDrawerOpen]=useState(false);
  const [loading,setLoading]=useState(true);
  const [loadingMore,setLoadingMore]=useState(false);
  const [hasMore,setHasMore]=useState(false);
  const [error,setError]=useState('');
  const [actionError,setActionError]=useState('');
  const [reload,setReload]=useState(0);
  const [selected,setSelected]=useState(-1);
  const [saving,setSaving]=useState<Set<number>>(new Set());
  const [savedRevision,setSavedRevision]=useState(0);
  const savingRef=useRef(new Set<number>());
  const generation=useRef(0);
  const more=useRef<AbortController|null>(null);
  const nextOffset=useRef(0);
  const savedCursor=useRef<string|null>(null);
  const articleRefs=useRef(new Map<number,HTMLAnchorElement>());
  const loadedAt=useRef<string|null>(null);
  const markingRef=useRef(false);
  const [marking,setMarking]=useState(false);

  useEffect(()=>{try{const ids=articles.map(a=>a.id);sessionStorage.setItem(LIST_KEY,JSON.stringify(ids));sessionStorage.setItem(FEED_RETURN_KEY,JSON.stringify({edition:editionMode,filter,section,query,ids}));}catch{}},[articles,editionMode,filter,section,query]);
  useEffect(()=>{
    const id=++generation.current;
    const controller=new AbortController();
    more.current?.abort();more.current=null;nextOffset.current=0;savedCursor.current=null;loadedAt.current=null;
    setArticles([]);setSelected(-1);setHasMore(false);setLoading(!studyMode);setLoadingMore(false);setError('');setActionError('');
    if(studyMode){setEdition(null);return()=>controller.abort();}
    const timer=setTimeout(async()=>{
      const before=new Date().toISOString();
      try{
        const daily=editionMode?await fetchEdition(controller.signal):null;
        const result=daily?{items:editionFeedRows(daily,query),next:null}:filter==='starred'?await fetchStarredPage(query.trim(),PAGE_SIZE,null,controller.signal):{items:await fetchArticles(query.trim(),PAGE_SIZE,0,{unread:filter==='unread',signal:controller.signal,section:section||undefined,source:source??undefined}),next:null};
        const data=result.items;
        if(controller.signal.aborted||id!==generation.current)return;
        setEdition(daily);loadedAt.current=before;nextOffset.current=data.length;savedCursor.current=result.next;setArticles(data);setHasMore(!editionMode&&(filter==='starred'?Boolean(result.next):data.length===PAGE_SIZE));
      }catch{if(!controller.signal.aborted&&id===generation.current)setError('Could not load articles. Check your connection and retry.');}
      finally{if(!controller.signal.aborted&&id===generation.current)setLoading(false);}
    },query.trim()?240:0);
    return()=>{clearTimeout(timer);controller.abort();more.current?.abort();more.current=null;};
  },[filter,query,reload,section,source,editionMode,studyMode]);

  const loadMore=useCallback(async()=>{
    if(editionMode||more.current||!hasMore||loading||(filter==='starred'&&!savedCursor.current))return;
    const controller=new AbortController();more.current=controller;
    const id=generation.current;
    setLoadingMore(true);setActionError('');
    try{
      const result=filter==='starred'?await fetchStarredPage(query.trim(),PAGE_SIZE,savedCursor.current,controller.signal):{items:await fetchArticles(query.trim(),PAGE_SIZE,nextOffset.current,{unread:filter==='unread',signal:controller.signal,section:section||undefined,source:source??undefined}),next:null};
      const data=result.items;
      if(controller.signal.aborted||id!==generation.current)return;
      nextOffset.current+=data.length;savedCursor.current=result.next;
      setArticles(prev=>{const seen=new Set(prev.map(a=>a.id));return [...prev,...data.filter(a=>!seen.has(a.id))];});
      setHasMore(filter==='starred'?Boolean(result.next):data.length===PAGE_SIZE);
    }catch{if(!controller.signal.aborted&&id===generation.current)setActionError('Could not load more articles. Try again.');}
    finally{if(more.current===controller){more.current=null;setLoadingMore(false);}}
  },[articles.length,filter,hasMore,loading,query,section,source,editionMode]);

  const markAll=async()=>{
    const before=loadedAt.current;
    if(editionMode||!me?.isAdmin||!before||markingRef.current||loading||loadingMore||query.trim()||filter==='starred')return;
    if(!window.confirm(section?`Mark all unmuted articles in ${section} as read? Articles arriving after you opened the list stay unread.`:'Mark all articles in this unmuted feed as read? Articles arriving after you opened the list stay unread.'))return;
    markingRef.current=true;setMarking(true);setActionError('');
    const id=generation.current;
    try{
      await markAllRead(before,section||undefined);
      setReload(x=>x+1);
    }catch(e){if(id===generation.current)setActionError(e instanceof Error?e.message:'Could not mark articles as read. Try again.');}
    finally{markingRef.current=false;setMarking(false);}
  };
  const star=async(a:FeedArticle)=>{
    if(savingRef.current.has(a.id))return;
    savingRef.current.add(a.id);setSaving(new Set(savingRef.current));setActionError('');
    const id=generation.current;
    try{
      await toggleArticleStar(a.id);
      setSavedRevision(n=>n+1);
      if(id===generation.current){setArticles(prev=>filter==='starred'?prev.filter(x=>x.id!==a.id):prev.map(x=>x.id===a.id?{...x,is_starred:x.is_starred?0:1}:x));if(filter==='starred'&&articles.length===1&&hasMore)setReload(x=>x+1);}
      else setReload(x=>x+1);
    }catch{if(id===generation.current)setActionError('Could not update saved articles. Try again.');}
    finally{savingRef.current.delete(a.id);setSaving(new Set(savingRef.current));}
  };
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      if(drawerOpen||e.defaultPrevented||e.metaKey||e.ctrlKey||e.altKey||e.shiftKey)return;
      if(e.target instanceof Element&&e.target.closest('input,textarea,select,button,a,[contenteditable],[role="textbox"]'))return;
      if(e.key==='/'){e.preventDefault();searchRef.current?.focus();return;}
      if(!articles.length)return;
      if(e.key==='j'||e.key==='ArrowDown'||e.key==='k'||e.key==='ArrowUp'){
        e.preventDefault();
        const index=e.key==='j'||e.key==='ArrowDown'?Math.min(selected+1,articles.length-1):Math.max(selected-1,0);
        setSelected(index);articleRefs.current.get(articles[index].id)?.scrollIntoView({block:'nearest'});
      }else if(e.key==='Enter'&&articles[selected]){e.preventDefault();window.location.assign('/article/'+articles[selected].id);}
      else if(e.key==='s'&&articles[selected]){e.preventDefault();void star(articles[selected]);}
    };
    window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);
  },[articles,selected,filter,drawerOpen]);

  const feedTitle=studyMode?STUDY_SECTION:editionMode?'Daily edition':filter==='starred'?'Saved articles':section?(filter==='unread'?`Unread · ${section}`:section):filter==='unread'?'Unread articles':'Latest articles';
  const title=query.trim()?'Search results':feedTitle;
  return <div className={styles.pageWrapper}>
    <Sidebar activeEdition={editionMode} activeFilter={filter} onFilterChange={changeFilter} onDrawerChange={setDrawerOpen} sections={sections} activeSection={section} onSectionChange={changeSection}/>
    <div className={styles.container} inert={drawerOpen}>
      <header className={styles.mobileHeader}>
        <span className={styles.mobileBrand}>Clean Reader</span>
        <Link href={editionMode?"/":"/edition"} className={styles.mobileEdition}>{editionMode?"All articles":"Daily edition"} <span aria-hidden="true">→</span></Link>
      </header>
      <main className={styles.main}>
        <nav aria-label="Reading shortcuts" className={styles.shortcuts}>
          <Link href="/reading">My reading</Link><Link href="/library">Library</Link><Link href={'/?section='+encodeURIComponent(STUDY_SECTION)} onClick={e=>{if(!editionMode&&!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&!e.altKey&&e.button===0){e.preventDefault();changeSection(STUDY_SECTION);}}}>Study</Link><Link href="/listen">Listen</Link><Link href="/inbox">Smart inbox</Link>
        </nav>
        <header className={styles.feedHeading}>
          <div className={styles.titleBlock}>
            <h1>{title}</h1>
            <p className={styles.feedContext}>{query.trim()?`${feedTitle} · `:''}{studyMode?'Books, roadmaps, tutorials and articles':loading?'Loading feed…':error?'Feed unavailable':`${articles.length} ${articles.length===1?'article':'articles'} shown`}</p>
          </div>
          {!editionMode&&!studyMode&&me?.isAdmin&&<details className={styles.importDetails}><summary><span aria-hidden="true">＋</span> Add article</summary><div className={styles.imports}><SaveLink/><Link href="/save">Save from your browser bar →</Link><MediumImport/><NewsletterImport/></div></details>}
        </header>
        {!studyMode&&<ContinueArticle/>}
        {editionMode&&edition&&<p className={styles.editionNotice}>Unread English stories from the past {edition.hours} hours · {edition.sourceCount} {edition.sourceCount===1?'source':'sources'} · Selected by technical title matches.</p>}
        {!editionMode&&section===ENGINEERING_SECTION&&<EngineeringPicks query={query}/>}
        <div className={styles.toolbar}>
          <div className={styles.search}>
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4" strokeLinecap="round"/></svg>
            <input ref={searchRef} type="search" maxLength={120} aria-label={studyMode?'Search study resources':'Search articles'} placeholder={studyMode?'Search study resources':editionMode?"Search today’s picks":"Search your articles"} value={query} onChange={e=>setQuery(e.target.value)}/>
            {!query&&<kbd className={styles.searchKey} aria-hidden="true">/</kbd>}
          </div>
          {!studyMode&&<div className={styles.toolbarRow}>
            <div className={styles.filters} role="group" aria-label="Article filter">{editionMode?<Link href="/" className={styles.sourceLink}>All articles</Link>:FILTERS.map(([value,label])=><button type="button" key={value} aria-pressed={filter===value} onClick={()=>changeFilter(value)}>{label}</button>)}</div>
            <Link href="/grouped" className={styles.sourceLink}>By source <span aria-hidden="true">→</span></Link>
          </div>}
          <div className={styles.options}>
            {!editionMode&&!studyMode&&filter!=='starred'&&<Link href={section?`/failed?section=${encodeURIComponent(section)}`:'/failed'} className={styles.sourceLink}>Couldn&rsquo;t load <span aria-hidden="true">→</span></Link>}
            {!editionMode&&!studyMode&&me?.isAdmin&&filter!=='starred'&&!query.trim()&&<Link href="/sources#mute-filters" className={styles.sourceLink}>Mute filters</Link>}
            {!editionMode&&sections.length>0&&<label className={styles.sectionControl}><span>Section</span><select aria-label="Filter by section" value={section} onChange={e=>changeSection(e.target.value)}><option value="">Everything</option>{sections.map(name=><option key={name} value={name}>{name}</option>)}</select></label>}
            {!studyMode&&<div className={styles.layoutSwitch} role="group" aria-label="Article layout">
              <button type="button" aria-pressed={layout==='list'} onClick={()=>changeLayout('list')} title="Compact article list"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" strokeLinecap="round"/></svg>List</button>
              <button type="button" aria-pressed={layout==='cards'} onClick={()=>changeLayout('cards')} title="Expanded article cards"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><rect x="4" y="4" width="16" height="6" rx="1.5"/><rect x="4" y="14" width="16" height="6" rx="1.5"/></svg>Cards</button>
            </div>}
          </div>
        </div>
        {!editionMode&&!studyMode&&filter!=='starred'&&chips.length>0&&<div className={styles.sourceChips} role="group" aria-label={`Narrow ${section}`}>
          <button type="button" aria-pressed={source===null} onClick={()=>setSource(null)}>All</button>
          {chips.map(x=><button type="button" key={x.id} aria-pressed={source===x.id} onClick={()=>setSource(x.id)}>{x.title.startsWith(section+': ')?x.title.slice(section.length+2):x.title}</button>)}
        </div>}
        {studyMode?<StudyCollection query={query}/>:<section aria-label={title} aria-busy={loading} className={styles.feed}>
          <div className={styles.resultsBar}>
            <span role="status">{loading?'Loading articles…':error?'Feed unavailable':query.trim()?`${articles.length} matching ${articles.length===1?'article':'articles'} shown`:`${editionMode?'Daily picks':filter==='unread'?'Unread':filter==='starred'?'Saved':'All'} · ${layout==='list'?'List':'Cards'}`}</span>
            {!editionMode&&me?.isAdmin&&!loading&&!query.trim()&&filter!=='starred'&&articles.some(a=>!a.is_read)&&<button type="button" className={styles.markAll} disabled={marking||loadingMore} onClick={()=>void markAll()}>{marking?'Marking…':'Mark all as read'}</button>}
          </div>
          {actionError&&<p role="alert" className={styles.actionError}>{actionError}</p>}
          {loading?<p role="status" className={styles.message}>Loading articles…</p>:error?<div role="alert" className={styles.message}><p>{error}</p><button type="button" onClick={()=>setReload(x=>x+1)}>Retry</button></div>:!articles.length?<div className={styles.message}>
            <p>{query.trim()?'No matching articles.':filter==='starred'?'Nothing saved yet.':editionMode?'No matching stories in today’s edition yet.':filter==='unread'?'You’re all caught up.':'No articles yet.'}</p>
            {query.trim()?<button onClick={()=>setQuery('')}>Clear search</button>:editionMode?<Link href='/'>Browse all articles</Link>:filter!=='all'?<button onClick={()=>setFilter('all')}>Browse all articles</button>:me?.isAdmin?<Link href="/sources">Add sources</Link>:null}
          </div>:<>
            <ul className={styles.articleList} data-layout={layout}>{articles.map((a,i)=><li key={a.id} className={`${styles.articleItem} ${selected===i?styles.selected:''}`}>
              <Link ref={el=>{if(el)articleRefs.current.set(a.id,el);else articleRefs.current.delete(a.id);}} href={`/article/${a.id}`} onClick={e=>{if(!navigator.onLine){e.preventDefault();window.location.assign(e.currentTarget.href);}}} className={styles.articleLink}>
                <div className={styles.articleCopy}>
                  <div className={styles.articleMeta}><span className={styles.sourceName}>{!a.is_read&&<><span className={styles.unreadDot} aria-hidden="true"/><span className={styles.srOnly}>Unread: </span></>}{a.source_title}</span>{a.published_at?<span>{formatDate(a.published_at)}</span>:<span>Undated</span>}{a.word_count?<span>{getReadingTime(a.word_count)}</span>:null}{a.has_media&&<span className={styles.episodeBadge}>Episode</span>}{a.editionTopic&&<span>{a.editionTopic}</span>}</div>
                  <h2 className={`${styles.articleTitle} ${a.is_read?styles.read:''}`}>{a.title}</h2>
                  {a.excerpt&&<p className={styles.excerpt}>{a.excerpt}</p>}
                </div>
                {/* Pictures stay on their own sites; one that fails to load is hidden rather than shown broken. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {a.lead_image&&<img className={styles.cardImage} src={a.lead_image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={e=>{e.currentTarget.hidden=true;}}/>}
              </Link>
              <button type="button" className={styles.save} aria-label={a.is_starred?'Remove from saved articles':'Save article'} aria-pressed={Boolean(a.is_starred)} disabled={saving.has(a.id)} onClick={()=>void star(a)}>
                <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill={a.is_starred?'currentColor':'none'} stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"><path d="M6 4h12v16l-6-4-6 4Z"/></svg>
              </button>
              <div className={styles.cardActions}><QueueButton item={{id:a.id,title:a.title,source:a.source_title}}/></div>
            </li>)}</ul>
            {hasMore?<button type="button" className={styles.loadMore} disabled={loadingMore||marking} onClick={()=>void loadMore()}>{loadingMore?'Loading…':'Load more articles'}</button>:<p className={styles.end}>You’ve reached the end.</p>}
          </>}
        </section>}
        <FeedAside savedRevision={savedRevision} editionMode={editionMode}/>
      </main>
    </div>
  </div>;
}
