'use client';

import ArticleFind, {FindIcon} from '@/components/ArticleFind';
import { articleCover } from '@/lib/article-cover';
import {findOrigin,restoreFindOrigin,type FindOrigin} from '@/lib/article-find';
import {PRIVATE_CLEARED_EVENT} from '@/lib/reader-audio-focus';
import OfflineArticleButton from '@/components/OfflineArticleButton';
import KindleDownload from '@/components/KindleDownload';
import { useState, useEffect, useCallback, useLayoutEffect, useRef, type CSSProperties } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Article, ExplainPassageMode, ExplainStatus, explainStatus, fetchArticle, markArticleRead, toggleArticleStar, formatDate, neuralVoiceAvailable } from '@/lib/api';
import { EpisodeLinks } from '@/components/EpisodeLinks';
import { visibleMedia } from '@/lib/article-media';
import { PasteText } from './PasteText';
import {feedReturn,FEED_RETURN_KEY} from '@/lib/feed-return';
import { ALIGN_CSS, FONTS, LINE_HEIGHT, LIST_KEY, Positions, WIDTH_PX, minutesLeft, neighbours, rememberPosition, type Settings } from '@/lib/reading';
import { debounce } from '@/lib/debounce';
import { ReadingSettings, useReadingSettings } from '@/components/ReadingSettings';
import { useMarks } from '@/lib/useMarks';
import { offsetsIn, parseSpan, rangeIn, spanPosition, uniqueEvidenceMatch } from '@/lib/text-search';
import { Marks } from '@/components/Marks';
import readerStyles from '@/components/Reader.module.css';
import { TechnicalLookup } from '@/components/TechnicalLookup';
import { LookUp } from '@/components/LookUp';
import { Explain } from '@/components/Explain';
import { ArticleOutline, type ArticleOutlineEntry } from '@/components/ArticleOutline';
import { WorkspaceNavigationDialog } from '@/components/WorkspaceNavigation';
import { useArticleProgress } from '@/lib/useArticleProgress';
import { articleTextHash,captureArticlePosition,restoreArticlePosition } from '@/lib/article-anchor';
import { canResume,initialPosition,type ArticlePosition } from '@/lib/article-progress';
import { ImageZoom, NotePopup } from '@/components/Overlays';
import { isNoteLink, linkFacts, noteElement, noteText } from '@/lib/footnotes';
import { HighlightButtons } from '@/components/HighlightButtons';
import { COLOURS, colourOf, type Colour } from '@/lib/highlights';
import { QueueButton } from '@/components/QueueButton';
import { KeepAwakeButton } from '@/components/KeepAwakeButton';
import { BackgroundAudio } from '@/components/BackgroundAudio';
import { ReadAloud, canReadAloud } from '@/components/ReadAloud';
import type { SpeechChunk } from '@/lib/read-aloud';
import { ArticleNarrationControls } from '@/components/ArticleNarrationControls';
import { narrationBlocks,visibleNarrationBlock,narrationPosition,narrationScrollDelta,isReadingScrollKey } from '@/lib/article-narration';
import { canLookUp } from '@/lib/look-up';
import styles from './page.module.css';
import {useVaultVisit} from '@/lib/useVaultVisit';
import {isMarkFragment,verifiedSpan} from '@/lib/vault-visit';
import VaultVisitBanner from '@/components/VaultVisitBanner';

const POSITIONS_KEY = 'reader.article.positions';
const MAX_POSITIONS = 300;
const READ_AT = 0.9; // marked read once the reader gets this far, not on opening

const readPositions = (): Positions => {
  try {
    const v = JSON.parse(localStorage.getItem(POSITIONS_KEY) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};

// Below this a feed copy is only a teaser, not the article.
const SUMMARY_WORDS = 150;

export default function ArticlePage() {
  const params = useParams();
  const router = useRouter();
  const id = parseInt(params.id as string);
  const visit=useVaultVisit(`articles/${id}`);
  const [article, setArticle] = useState<Article | null>(null);
  const [loading, setLoading] = useState(true);
  const [saveProblem,setSaveProblem]=useState('');
  const savingArticle=useRef(false);
  const [saveBusy,setSaveBusy]=useState(false);
  const [fraction, setFraction] = useState(0);
  const [resumed, setResumed] = useState(false);
  const [next, setNext] = useState<{ prev: number | null; next: number | null }>({ prev: null, next: null });
  const [returnFeed,setReturnFeed]=useState({href:'/',label:'Articles'});
  const [nextTitle, setNextTitle] = useState<string | null>(null);
  const { marks, add, setNote, setColor, remove, problem } = useMarks(`articles/${id}`);
  const [picked, setPicked] = useState<{ start: number; end: number; text: string } | null>(null);

  const [showMarks, setShowMarks] = useState<{ editId: number | null } | null>(null);
  const [showOutline, setShowOutline] = useState(false);
  const [focusMode,setFocusMode]=useState(false);
  const focusExit=useRef<HTMLButtonElement>(null);
  const focusLayout=useRef<{top:number;atStart:boolean;entering:boolean}|null>(null);
  const layoutSuppressUntil=useRef(0);
  const typographyLayout=useRef<{range:Range|null;block:Element|null;top:number}|null>(null);
  const [showNavigation,setShowNavigation]=useState(false);
  const [outline, setOutline] = useState<ArticleOutlineEntry[]>([]);
  const outlineElements=useRef<HTMLElement[]>([]);
  const [activeHeading,setActiveHeading]=useState<number|null>(null);
  const moreRef=useRef<HTMLDetailsElement>(null);
  const closeMore=()=>{const panel=moreRef.current;if(panel?.open){panel.open=false;panel.querySelector('summary')?.focus({preventScroll:true});}};
  useEffect(()=>{
    const outside=(e:PointerEvent)=>{const panel=moreRef.current;if(panel?.open&&!panel.contains(e.target as Node))panel.open=false;};
    const escape=(e:KeyboardEvent)=>{const panel=moreRef.current;if(e.key==='Escape'&&panel?.open){e.preventDefault();e.stopPropagation();panel.open=false;panel.querySelector('summary')?.focus({preventScroll:true});}};
    document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape);
    return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape);};
  },[]);
  const [lookingUp, setLookingUp] = useState<string | null>(null);
  const [dictionary, setDictionary] = useState<string | null>(null);
  const [explaining, setExplaining] = useState<{ passage?: string; mode?: ExplainPassageMode; ask?: boolean; question?: string } | null>(null);
  const [explainOn, setExplainOn] = useState<ExplainStatus>({ enabled: false, simpler: false });
  useEffect(() => {
    explainStatus().then(setExplainOn).catch(() => {});
  }, []);
  const [footnote, setFootnote] = useState<{ text: string; target: Element } | null>(null);
  const [zoom, setZoom] = useState<{ src: string; alt: string } | null>(null);

  // A footnote link opens the note in a pop-up; a picture (not a link) opens on its own, to zoom.
  const onContentClick = (e: React.MouseEvent) => {
    const el = e.target as Element;
    const root = contentRef.current;
    if (!root || document.getSelection()?.toString()) return; // selecting text, not tapping
    const a = el.closest('a[href]');
    if (a) {
      const href = a.getAttribute('href') ?? '';
      const at = href.indexOf('#');
      // The original page's own address with a #place counts as this page: extracted articles keep it.
      const samePage = at === 0 || (article && href.slice(0, at).replace(/\/$/, '') === article.canonical_url.split('#')[0].replace(/\/$/, ''));
      if (at < 0 || !samePage) return;
      const id = decodeURIComponent(href.slice(at + 1));
      const target = id ? root.querySelector(`[id="${CSS.escape(id)}"], [name="${CSS.escape(id)}"]`) : null;
      if (!target || !isNoteLink(linkFacts(a, target))) return;
      e.preventDefault();
      setFootnote({ text: noteText(noteElement(target).textContent ?? ''), target });
      return;
    }
    if (el instanceof HTMLImageElement && el.closest('article') === root) setZoom({ src: el.currentSrc || el.src, alt: el.alt });
  };
  const [back, setBack] = useState<number | null>(null); // scroll position before jumping to a highlight
  const [listeningMode,setListeningMode]=useState<'natural'|'device'|'basic'|null>(null);
  const listening=Boolean(listeningMode);
  const [followingNarration,setFollowingNarration]=useState(false);
  const [hasNarration,setHasNarration]=useState(false);
  const narrationFollow=useRef(false);
  const narrationOwnsCursor=useRef(false);
  const narrationStart=useRef<HTMLElement|null>(null);
  const narrationCurrent=useRef<HTMLElement|null>(null);
  const narrationRun=useRef(0);
  const narrationScroll=useRef<{y:number;until:number}|null>(null);
  const [speechOk,setSpeechOk]=useState(false);
  const [naturalVoice,setNaturalVoice]=useState<boolean|null>(null);
  useEffect(()=>{
    setSpeechOk(canReadAloud());
    let live=true;
    void neuralVoiceAvailable().then(available=>{if(live)setNaturalVoice(available);}).catch(()=>{if(live)setNaturalVoice(false);});
    return()=>{live=false;};
  },[]);
  const contentRef = useRef<HTMLElement>(null);
  const contentHash=useRef<string|null>(null);
  const chromeRef=useRef<HTMLDivElement>(null);
  const findButton=useRef<HTMLButtonElement>(null);
  const [findOpen,setFindOpen]=useState(false);
  const [findFocus,setFindFocus]=useState(0);
  const findSession=useRef<{origin:FindOrigin;opening:boolean;deferred?:ArticlePosition}|null>(null);
  const findClosing=useRef<{origin:FindOrigin;deferred?:ArticlePosition;back:boolean}|null>(null);

  // The article's HTML is put in once per article, not on every render: re-inserting it (as dangerouslySetInnerHTML
  // did on each state change, e.g. scroll progress) replaced the text under a selection and lost it.
  const hasEpisode = visibleMedia(article?.media_links).length > 0;
  const episodeOnly = hasEpisode && (article?.word_count ?? 0) < 20;
  const html = article ? article.clean_html || (hasEpisode ? '' : '<p>Content not available</p>') : null;
  useLayoutEffect(() => {
    const root=contentRef.current;
    if(!root||html===null)return;
    root.innerHTML=html;
    contentHash.current=null;let live=true;
    void articleTextHash(root).then(hash=>{if(live)contentHash.current=hash;});
    const headings=[...root.querySelectorAll<HTMLElement>('h2,h3,h4')].filter(el=>Boolean(el.textContent?.trim())).slice(0,60);
    outlineElements.current=headings;
    setOutline(headings.map((el,index)=>({index,label:el.textContent!.replace(/\s+/g,' ').trim().slice(0,200),depth:Number(el.tagName.slice(1))-2})));
    return()=>{live=false;};
  }, [html, loading]); // loading: the <article> element exists only once loading is over
  const markedRead = useRef(false);
  const suppressReadUntil = useRef(0); // jumping to evidence is not the same as reading the article
  const { settings, change } = useReadingSettings();
  const setReaderFocus=useCallback((entering:boolean)=>{
    const root=contentRef.current;
    if(!root)return;
    focusLayout.current={top:root.getBoundingClientRect().top,atStart:window.scrollY<8,entering};
    layoutSuppressUntil.current=Date.now()+350;
    suppressReadUntil.current=Math.max(suppressReadUntil.current,Date.now()+1800);
    setFocusMode(entering);
  },[]);
  useLayoutEffect(()=>{
    const pending=focusLayout.current,root=contentRef.current;
    if(!pending||!root)return;
    focusLayout.current=null;
    // The toolbar keeps its height; collapsing secondary header actions cannot move the passage.
    if(!pending.atStart)window.scrollBy({top:root.getBoundingClientRect().top-pending.top,behavior:'instant'});
    if(pending.entering)focusExit.current?.focus({preventScroll:true});
    else moreRef.current?.querySelector('summary')?.focus({preventScroll:true});
  },[focusMode]);

  const changeReadingLayout=useCallback((next:Partial<Settings>)=>{
    const root=contentRef.current;
    // The article HTML is not reinserted on a settings change, so a live text range
    // tracks the same passage even when the line breaks and paragraph heights change.
    const reflows=Object.keys(next).some(k=>k!=='theme');
    if(reflows){
      layoutSuppressUntil.current=Date.now()+350;
      suppressReadUntil.current=Math.max(suppressReadUntil.current,Date.now()+1800);
    }
    if(root&&window.scrollY>=8&&reflows){
      const bounds=root.getBoundingClientRect();
      const y=Math.max(92,Math.min(window.innerHeight*.25,window.innerHeight-24));
      const x=bounds.left+Math.min(bounds.width*.3,100);
      let range:Range|null=null;
      try{
        const doc=document as Document&{caretRangeFromPoint?:(x:number,y:number)=>Range|null;caretPositionFromPoint?:(x:number,y:number)=>{offsetNode:Node;offset:number}|null};
        range=doc.caretRangeFromPoint?.(x,y)??null;
        if(!range){const caret=doc.caretPositionFromPoint?.(x,y);if(caret){range=doc.createRange();range.setStart(caret.offsetNode,caret.offset);range.collapse(true);}}
        if(!range||!root.contains(range.startContainer)||!range.getClientRects().length)range=null;
      }catch{range=null;}
      const block=range?null:[...root.querySelectorAll('p,h2,h3,h4,li,pre,blockquote,figcaption')].find(el=>el.getBoundingClientRect().bottom>y)??null;
      const rect=range?.getBoundingClientRect()??block?.getBoundingClientRect();
      typographyLayout.current=rect?{range,block,top:rect.top}:null;
    }
    change(next);
  },[change]);
  useLayoutEffect(()=>{
    const pending=typographyLayout.current,root=contentRef.current;
    typographyLayout.current=null;
    if(!pending||!root)return;
    const rect=pending.range&&root.contains(pending.range.startContainer)?pending.range.getBoundingClientRect():pending.block&&root.contains(pending.block)?pending.block.getBoundingClientRect():null;
    if(rect)window.scrollBy({top:rect.top-pending.top,behavior:'instant'});
  },[settings]);

  const loadArticle = useCallback(async () => {
    try {
      setArticle(await fetchArticle(id));
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    findSession.current=null;findClosing.current=null;setFindOpen(false);
    markedRead.current = false;
    suppressReadUntil.current = 0;
    setResumed(false);
    setFocusMode(false);
    focusLayout.current=null;
    typographyLayout.current=null;
    layoutSuppressUntil.current=0;
    setFraction(0);
    loadArticle();
    try {
      const ids = JSON.parse(sessionStorage.getItem(LIST_KEY) ?? '[]');
      setNext(neighbours(Array.isArray(ids) ? ids : [], id));
      setReturnFeed(feedReturn(sessionStorage.getItem(FEED_RETURN_KEY),ids,id));
    } catch {
      setNext({ prev: null, next: null });
      setReturnFeed({href:'/',label:'Articles'});
    }
  }, [id, loadArticle]);

  useEffect(() => {
    setNextTitle(null);
    if (next.next) fetchArticle(next.next).then((a) => setNextTitle(a.title)).catch(() => {});
  }, [next.next]);

  // How far through the article text the bottom of the screen is: 0 at the start, 1 at its end.
  const measure = useCallback(() => {
    const el = contentRef.current;
    if (!el) return 0;
    const r = el.getBoundingClientRect();
    if (r.height <= 0) return 1;
    return Math.min(1, Math.max(0, (window.innerHeight - r.top) / r.height));
  }, []);

  const restoreSynced=useCallback((position:ArticlePosition)=>{
    const root=contentRef.current;if(!root||isMarkFragment(location.hash))return;
    suppressReadUntil.current=Date.now()+1800;
    requestAnimationFrame(()=>{
      if(!root.isConnected)return;
      if(findSession.current){findSession.current.deferred=position;return;}
      restoreArticlePosition(root,position,contentHash.current);
      setResumed(canResume(position));
      try{localStorage.setItem(POSITIONS_KEY,JSON.stringify(rememberPosition(readPositions(),id,position.fraction,MAX_POSITIONS)));}catch{}
    });
  },[id]);
  const eligible=Boolean(visit.ready&&!visit.active&&article&&article.id===id&&!episodeOnly&&article.word_count);
  const synced=useArticleProgress({id,enabled:eligible,title:article?.title??'',source:article?.source_title??'',onRestore:restoreSynced});
  const {record:recordSynced,flush:flushSynced}=synced;

  // Only actual scrolling advances the synchronized cursor. Resizing, initial restoration and source/outline jumps do not.
  useEffect(()=>{
    if(!article||article.id!==id)return;
    const save=debounce((f:number)=>{try{localStorage.setItem(POSITIONS_KEY,JSON.stringify(rememberPosition(readPositions(),id,f,MAX_POSITIONS)));}catch{}},500);
    let frame=0;let lastRecord=0;
    const capture=()=>{
      if(!eligible||isMarkFragment(location.hash)||Date.now()<Math.max(suppressReadUntil.current,layoutSuppressUntil.current))return;
      const f=Math.round(measure()*10000)/10000;
      if(findSession.current)return; // search movement never updates the saved cursor
      recordSynced(captureArticlePosition(contentRef.current,f,contentHash.current));
    };
    const trailing=debounce(capture,350);
    const update=(movement:boolean,initial=false)=>{
      cancelAnimationFrame(frame);
      frame=requestAnimationFrame(()=>{
        if(findSession.current)return; // freeze progress display and prevent automatic read marking while searching
        const f=measure();setFraction(f);
        const allowed=visit.ready&&!visit.active&&!isMarkFragment(location.hash)&&Date.now()>=Math.max(suppressReadUntil.current,layoutSuppressUntil.current);
        if(movement&&allowed&&!episodeOnly){
          save.call(f);
          if(Date.now()-lastRecord>=400){lastRecord=Date.now();capture();}
          trailing.call();
        }
        if((movement||initial)&&allowed&&f>=READ_AT&&!episodeOnly&&!markedRead.current){markedRead.current=true;markArticleRead(id).catch(()=>{});}
      });
    };
    const onScroll=()=>update(true),onResize=()=>update(false);
    update(false,true);
    window.addEventListener('scroll',onScroll,{passive:true});window.addEventListener('resize',onResize);
    const persist=()=>{
      cancelAnimationFrame(frame);
      // Persist only a recorded/trailing genuine scroll, never a new fraction from a settings or focus reflow.
      save.flush();trailing.flush();flushSynced();
    };
    const onVisibility=()=>{if(document.visibilityState==='hidden')persist();};
    document.addEventListener('visibilitychange',onVisibility);window.addEventListener('pagehide',persist);
    return()=>{document.removeEventListener('visibilitychange',onVisibility);window.removeEventListener('pagehide',persist);cancelAnimationFrame(frame);save.flush();trailing.flush();window.removeEventListener('scroll',onScroll);window.removeEventListener('resize',onResize);};
  },[id,article?.id,eligible,measure,episodeOnly,recordSynced,flushSynced,visit.ready,visit.active]);

  const openFind=useCallback(()=>{
    const root=contentRef.current;
    if(!root||!root.textContent?.trim()||loading||article?.id!==id)return;
    if(!findSession.current){
      narrationFollow.current=false;narrationOwnsCursor.current=false;setFollowingNarration(false);
      findSession.current={origin:findOrigin(root,chromeRef.current?.getBoundingClientRect().bottom??0),opening:true};
      setFindOpen(true);
    }
    setFindFocus(n=>n+1);
  },[loading,article?.id,id]);
  const closeFind=useCallback((back:boolean)=>{
    const session=findSession.current,root=contentRef.current;
    if(!session||!root)return;
    findClosing.current={origin:back?session.origin:findOrigin(root,chromeRef.current?.getBoundingClientRect().bottom??0),deferred:session.deferred,back};
    suppressReadUntil.current=Date.now()+2000;
    setFindOpen(false);
  },[]);
  const jumpFind=useCallback((range:Range)=>{
    const root=contentRef.current;
    if(!findSession.current||!root?.contains(range.startContainer)||!range.getClientRects().length)return;
    const chrome=chromeRef.current?.getBoundingClientRect().bottom??0;
    const target=Math.min(window.innerHeight-36,Math.max(chrome+22,window.innerHeight*.46));
    window.scrollBy({top:range.getBoundingClientRect().top-target,behavior:'instant'});
  },[]);
  useLayoutEffect(()=>{
    const session=findSession.current;
    if(findOpen&&session?.opening){
      session.opening=false;restoreFindOrigin(session.origin,(chromeRef.current?.getBoundingClientRect().bottom??0)+18);
    }else if(!findOpen&&findClosing.current){
      const closing=findClosing.current;findClosing.current=null;findSession.current=null;
      if(closing.back&&closing.deferred)restoreSynced(closing.deferred);
      else restoreFindOrigin(closing.origin);
      findButton.current?.focus({preventScroll:true});
    }
  },[findOpen,restoreSynced]);
  useEffect(()=>{
    const clear=()=>{suppressReadUntil.current=Date.now()+2000;findSession.current=null;findClosing.current=null;setFindOpen(false);};
    window.addEventListener(PRIVATE_CLEARED_EVENT,clear);
    const storage=(event:StorageEvent)=>{if(event.key==='reader.offlineGeneration')clear();};
    window.addEventListener('storage',storage);
    return()=>{window.removeEventListener(PRIVATE_CLEARED_EVENT,clear);window.removeEventListener('storage',storage);};
  },[]);

  const handleStar = useCallback(async () => {
    if (!article||savingArticle.current) return;
    savingArticle.current=true;setSaveBusy(true);setSaveProblem('');
    try{
      await toggleArticleStar(article.id);
      setArticle(current=>current?.id===article.id?{...current,is_starred:current.is_starred?0:1}:current);
    }catch{setSaveProblem('Could not update saved articles. Try again.');}
    finally{savingArticle.current=false;setSaveBusy(false);}
  }, [article]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if(e.defaultPrevented)return;
      const t = e.target;
      const otherPanel=showMarks||showOutline||showNavigation||explaining||lookingUp||dictionary||footnote||zoom||!!moreRef.current?.open||!!document.querySelector('[role="dialog"]');
      if(!otherPanel&&!episodeOnly&&!loading&&(e.ctrlKey||e.metaKey)&&!e.altKey&&e.key.toLowerCase()==='f'){
        if(!(t instanceof HTMLElement&&t.matches('textarea,[contenteditable="true"],input:not([type="search"])'))){e.preventDefault();openFind();return;}
      }
      if(!otherPanel&&findSession.current&&e.key==='Escape'){e.preventDefault();closeFind(true);return;}
      if (t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || t.closest('[role="textbox"]'))) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (showMarks || showOutline || showNavigation || explaining || lookingUp || dictionary) return; // an open panel has the keyboard (Escape closes it, not the article)
      if(findSession.current)return; // don't navigate away via single-letter shortcuts while searching
      if (e.key === 'Escape') {
        e.preventDefault();
        if(focusMode)setReaderFocus(false);else router.push('/');
      } else if (e.key === 's' && article) {
        e.preventDefault();
        handleStar();
      } else if (e.key === 'n' && next.next) {
        router.push(`/article/${next.next}`);
      } else if (e.key === 'p' && next.prev) {
        router.push(`/article/${next.prev}`);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [article, router, handleStar, next, showMarks, showOutline, showNavigation, explaining, lookingUp, dictionary,focusMode,setReaderFocus,openFind,closeFind,footnote,zoom,episodeOnly,loading]);

  // Selected text in the article: where it is in the article's text, for a highlight.
  useEffect(() => {
    let clear: number | undefined;
    const onSelect = () => {
      const root = contentRef.current;
      const sel = document.getSelection();
      clearTimeout(clear);
      if (!root || !sel || sel.isCollapsed || !sel.rangeCount) {
        clear = window.setTimeout(() => setPicked(null), 400); // after a tap on the bar's buttons has been handled
        return;
      }
      const range = sel.getRangeAt(0);
      if (!root.contains(range.commonAncestorContainer)) return;
      const { start, end } = offsetsIn(root, range);
      const text = range.toString().replace(/\s+/g, ' ').trim();
      setPicked(text && end > start ? { start, end, text: text.slice(0, 2000) } : null);
    };
    document.addEventListener('selectionchange', onSelect);
    return () => {
      clearTimeout(clear);
      document.removeEventListener('selectionchange', onSelect);
    };
  }, []);

  // Highlights are drawn with the browser's highlight feature, so the article's own markup is never changed.
  useEffect(() => {
    const root = contentRef.current;
    if (!root || !article || typeof CSS === 'undefined' || !('highlights' in CSS)) return;
    // One highlight set per colour (::highlight(reader-mark-<colour>) in globals.css).
    for (const c of Object.keys(COLOURS) as Colour[]) {
      const ranges = marks.flatMap((m) => {
        const span = m.id!==visit.mark?.id&&colourOf(m) === c ? parseSpan(m.position) : null;
        const r = span && rangeIn(root, span.start, span.end);
        return r ? [r] : [];
      });
      CSS.highlights.set(`reader-mark-${c}`, new Highlight(...ranges));
    }
    return () => (Object.keys(COLOURS) as Colour[]).forEach((c) => CSS.highlights.delete(`reader-mark-${c}`));
  }, [marks, article,visit.mark]);

  const highlightPicked = async (color: Colour, withNote: boolean) => {
    if (!picked) return;
    const created = await add({ kind: 'highlight', position: spanPosition(picked.start, picked.end), excerpt: picked.text, color });
    document.getSelection()?.removeAllRanges();
    setPicked(null);
    if (created && withNote) setShowMarks({ editId: created.id });
  };

  // The spoken cursor is separate from browsing. Merely preparing audio never advances it.
  // Scrolling independently hands control back to reading until Follow audio is explicitly enabled.
  const narrationLine=useCallback(()=>Math.max(
    (chromeRef.current?.getBoundingClientRect().bottom??0)+18,
    Math.min(window.innerHeight*.25,window.innerHeight-32)
  ),[]);
  const clearNarration=useCallback(()=>{
    narrationCurrent.current?.removeAttribute('data-reader-narrating');
    narrationCurrent.current=null;
    if(typeof CSS!=='undefined'&&'highlights' in CSS)CSS.highlights.delete('reader-speaking');
    setHasNarration(false);
  },[]);
  const jumpToNarration=useCallback((block:HTMLElement,force=false)=>{
    const root=contentRef.current;
    if(!root?.contains(block)||findSession.current||document.visibilityState!=='visible')return;
    const player=document.querySelector<HTMLElement>('[aria-label="Background playback"],[aria-label="Read aloud"]');
    const bottom=Math.min(window.innerHeight-16,(player?.getBoundingClientRect().top??window.innerHeight)-16);
    const delta=narrationScrollDelta(block.getBoundingClientRect(),narrationLine(),bottom,force);
    if(Math.abs(delta)<1)return;
    suppressReadUntil.current=Math.max(suppressReadUntil.current,Date.now()+900);
    window.scrollBy({top:delta,behavior:'instant'});
    narrationScroll.current={y:window.scrollY,until:Date.now()+1000};
  },[narrationLine]);
  const recordNarration=useCallback((block:HTMLElement,force=false)=>{
    const root=contentRef.current;
    if(!root?.contains(block)||!eligible||findSession.current||isMarkFragment(location.hash))return;
    const position=narrationPosition(root,block,contentHash.current);
    recordSynced(position,force);
  },[eligible,recordSynced]);
  const beginListening=useCallback((mode:'natural'|'device'|'basic')=>{
    const root=contentRef.current;
    if(!root)return;
    narrationRun.current++;
    clearNarration();
    narrationFollow.current=false;setFollowingNarration(false);
    narrationOwnsCursor.current=true;
    narrationStart.current=visibleNarrationBlock(narrationBlocks(root),narrationLine());
    setListeningMode(mode);
  },[clearNarration,narrationLine]);
  const stopListening=useCallback(()=>{
    narrationRun.current++;
    narrationFollow.current=false;setFollowingNarration(false);
    narrationOwnsCursor.current=false;
    narrationStart.current=null;narrationScroll.current=null;
    setListeningMode(null);clearNarration();
  },[clearNarration]);
  const followAudio=useCallback((enabled:boolean)=>{
    narrationFollow.current=enabled;setFollowingNarration(enabled);
    narrationOwnsCursor.current=enabled;
    if(enabled&&narrationCurrent.current){
      jumpToNarration(narrationCurrent.current,true);
      recordNarration(narrationCurrent.current);
    }
  },[jumpToNarration,recordNarration]);
  const readFromNarration=useCallback(()=>{
    const block=narrationCurrent.current;
    if(!block||!contentRef.current?.contains(block)||findSession.current)return;
    jumpToNarration(block,true);
    recordNarration(block,true);
    stopListening();
    // The player button disappears; keep keyboard reading focus without another scroll.
    contentRef.current?.focus({preventScroll:true});
  },[jumpToNarration,recordNarration,stopListening]);
  const switchNarrationVoice=useCallback(()=>{
    narrationStart.current=narrationCurrent.current;
  },[]);
  const speechSource=useCallback(():AsyncIterator<SpeechChunk>=>{
    const root=contentRef.current;
    if(!root)return [][Symbol.iterator]() as unknown as AsyncIterator<SpeechChunk>;
    const blocks=narrationBlocks(root),run=narrationRun.current;
    const requested=narrationStart.current;narrationStart.current=null;
    const first=blocks.indexOf(requested&&blocks.includes(requested)?requested:visibleNarrationBlock(blocks,narrationLine())!);
    const chunks:SpeechChunk[]=blocks.slice(Math.max(0,first)).map(block=>({
      text:block.innerText,
      onNarrated:()=>{
        if(run!==narrationRun.current||contentRef.current!==root||!root.contains(block))return;
        if(narrationCurrent.current!==block){
          narrationCurrent.current?.removeAttribute('data-reader-narrating');
          narrationCurrent.current=block;block.setAttribute('data-reader-narrating','true');
          setHasNarration(true);
          if(typeof CSS!=='undefined'&&'highlights' in CSS){
            const range=document.createRange();range.selectNodeContents(block);
            CSS.highlights.set('reader-speaking',new Highlight(range));
          }
          if(narrationOwnsCursor.current)recordNarration(block);
        }
        if(narrationFollow.current)jumpToNarration(block);
      },
    }));
    return chunks.values() as unknown as AsyncIterator<SpeechChunk>;
  },[narrationLine,recordNarration,jumpToNarration]);
  useEffect(()=>{
    if(!listening)return;
    const independent=()=>{
      narrationScroll.current=null;
      narrationOwnsCursor.current=false;
      if(narrationFollow.current){narrationFollow.current=false;setFollowingNarration(false);}
    };
    const onScroll=()=>{
      const own=narrationScroll.current;
      if(own&&Date.now()<=own.until&&Math.abs(window.scrollY-own.y)<2)return;
      independent();
    };
    const onKey=(event:KeyboardEvent)=>{
      const target=event.target;
      if(target instanceof Element&&target.closest('button,input,textarea,select,a,[contenteditable]'))return;
      if(isReadingScrollKey(event.key))independent();
    };
    window.addEventListener('scroll',onScroll,{passive:true});
    window.addEventListener('wheel',independent,{passive:true});
    window.addEventListener('touchmove',independent,{passive:true});
    window.addEventListener('keydown',onKey);
    return()=>{
      window.removeEventListener('scroll',onScroll);window.removeEventListener('wheel',independent);
      window.removeEventListener('touchmove',independent);window.removeEventListener('keydown',onKey);
    };
  },[listening]);
  useEffect(()=>()=>stopListening(),[id,html,stopListening]); // another article or rewritten text: stop
  const evidenceTimer = useRef<number | null>(null);
  useEffect(() => {
    setBack(null); // a scroll position belongs to its article
    return () => {
      if (evidenceTimer.current !== null) window.clearTimeout(evidenceTimer.current);
      if (typeof CSS !== 'undefined' && 'highlights' in CSS) CSS.highlights.delete('reader-evidence');
    };
  }, [id]);
  useEffect(() => {
    // Panels belong to their article too: don't carry one (or its passage) into the next.
    setExplaining(null);
    setLookingUp(null);
    setShowOutline(false);
    setShowNavigation(false);
    setShowMarks(null);
    if(moreRef.current)moreRef.current.open=false;
  }, [id]);

  // Visit an owner-resolved mark after the actual article DOM is in place. Keep all progress writes disabled
  // for the whole visit, including scrolling, focus changes, pagehide and delayed initialization.
  useEffect(()=>{
    if(!visit.active||!visit.mark||loading||article?.id!==id)return;
    const root=contentRef.current,span=parseSpan(visit.mark.position);
    const at=root&&span?verifiedSpan(root.textContent??'',span.start,span.end,visit.mark.excerpt):null;
    const range=root&&at?rangeIn(root,at.start,at.end):null;
    if(!root||!range||!range.getClientRects().length){visit.report('changed');return;}
    const frame=requestAnimationFrame(()=>{
      if(!root.isConnected)return;
      window.scrollBy({top:range.getBoundingClientRect().top-window.innerHeight*.44,behavior:'instant'});
      if(typeof CSS!=='undefined'&&'highlights' in CSS)CSS.highlights.set('reader-vault-visit',new Highlight(range));
      visit.report('found');
    });
    return()=>{cancelAnimationFrame(frame);if(typeof CSS!=='undefined'&&'highlights' in CSS)CSS.highlights.delete('reader-vault-visit');};
    // report is tied to the current visit; do not jump repeatedly when status or scroll changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[visit.active,visit.mark,loading,article?.id,html,id]);

  const goToMark = (position: string) => {
    const span = parseSpan(position);
    const r = span && contentRef.current && rangeIn(contentRef.current, span.start, span.end);
    if (!r) return;
    setShowMarks(null);
    suppressReadUntil.current=Date.now()+2000;
    setBack(window.scrollY);
    window.scrollBy({ top: r.getBoundingClientRect().top - window.innerHeight / 3, behavior: 'smooth' });
  };

  const goToEvidence = (quote: string): boolean => {
    const root = contentRef.current;
    if (!root) return false;
    const span = uniqueEvidenceMatch(root.textContent ?? '', quote);
    const range = span && rangeIn(root, span.start, span.end);
    if (!range || !range.getClientRects().length) return false;
    setBack(window.scrollY);
    suppressReadUntil.current = Date.now() + 2000;
    setExplaining(null);
    // The dialog restores focus on close; scroll afterward so focus can't undo the jump.
    requestAnimationFrame(() => {
      if (!root.isConnected) return;
      const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.scrollBy({ top: range.getBoundingClientRect().top - window.innerHeight / 3, behavior: reduceMotion ? 'instant' : 'smooth' });
      if (typeof CSS !== 'undefined' && 'highlights' in CSS) {
        CSS.highlights.set('reader-evidence', new Highlight(range));
        if (evidenceTimer.current !== null) window.clearTimeout(evidenceTimer.current);
        evidenceTimer.current = window.setTimeout(() => CSS.highlights.delete('reader-evidence'), 6000);
      }
    });
    return true;
  };

  // The wide-screen rail follows headings visually. It never advances the reading cursor or marks content read.
  useEffect(()=>{
    const wide=window.matchMedia('(min-width:1200px)');
    let frame=0;
    const measureHeading=()=>{
      frame=0;
      if(!wide.matches||focusMode){setActiveHeading(null);return;}
      const headings=outlineElements.current;
      const boundary=(chromeRef.current?.getBoundingClientRect().bottom??0)+40;
      let lo=0,hi=headings.length-1,current:number|null=null;
      while(lo<=hi){
        const mid=(lo+hi)>>1;
        if(headings[mid].getBoundingClientRect().top<=boundary){current=mid;lo=mid+1;}
        else hi=mid-1;
      }
      setActiveHeading(current);
    };
    const schedule=()=>{if(wide.matches&&!focusMode&&!frame)frame=requestAnimationFrame(measureHeading);};
    const onWidth=()=>{if(wide.matches&&!focusMode)schedule();else setActiveHeading(null);};
    onWidth();
    window.addEventListener('scroll',schedule,{passive:true});window.addEventListener('resize',schedule);
    wide.addEventListener('change',onWidth);
    const chrome=chromeRef.current,container=chrome?.parentElement;
    const updateChrome=()=>{if(chrome&&container)container.style.setProperty('--reader-chrome-height',`${chrome.getBoundingClientRect().height}px`);};
    updateChrome();
    const observer=chrome&&typeof ResizeObserver!=='undefined'?new ResizeObserver(updateChrome):null;
    if(chrome)observer?.observe(chrome);
    return()=>{if(frame)cancelAnimationFrame(frame);window.removeEventListener('scroll',schedule);window.removeEventListener('resize',schedule);wide.removeEventListener('change',onWidth);observer?.disconnect();container?.style.removeProperty('--reader-chrome-height');};
  },[outline,focusMode,settings.width,settings.size,settings.spacing,settings.font,id,loading]);


  const goToHeading=(index:number)=>{
    const target=outlineElements.current[index];
    if(!target?.isConnected)return;
    setBack(window.scrollY);suppressReadUntil.current=Date.now()+2000;setShowOutline(false);
    requestAnimationFrame(()=>{
      if(target.isConnected)target.scrollIntoView({block:'start',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
    });
  };

  const explainSelection = (mode: ExplainPassageMode) => {
    if (!picked) return;
    setExplaining({ passage: picked.text, mode });
    document.getSelection()?.removeAllRanges();
    setPicked(null);
  };


  if (loading) {
    return <div className={styles.loading}>Loading...</div>;
  }

  if (!article) {
    return (
      <div className={styles.loading}>
        <p>Article not found.</p>
        <p>
          <button className={styles.linkButton} onClick={() => router.push(returnFeed.href)}>
            ← Back to list
          </button>
        </p>
      </div>
    );
  }

  const left = article.word_count ? minutesLeft(article.word_count, fraction) : null;
  const continuity=<ArticleNarrationControls follow={followingNarration} hasPosition={hasNarration} onFollow={followAudio} onRead={readFromNarration}/>;

  return (
    <div className={`${styles.container} ${focusMode?styles.focusMode:''}`} data-find-active={findOpen} data-background-listening={listening} data-reader-audio-dock={!focusMode&&!episodeOnly&&article.word_count?settings.width:undefined}>
      <div className={styles.readerChrome} ref={chromeRef}>
        <div className={styles.chromeInner}>
          <button className={styles.backBtn} onClick={() => router.push(returnFeed.href)} aria-label="Back to the article list">
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="m14 6-6 6 6 6M8 12h12" strokeLinecap="round" strokeLinejoin="round"/></svg><span>{returnFeed.label}</span>
          </button>
          <button className={styles.workspaceAction} type="button" aria-label="Navigate workspace" aria-haspopup="dialog" title="Navigate workspace" onClick={()=>{closeMore();setShowNavigation(true);}}><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg></button>
          <div className={styles.chromeContext}>
            <span className={styles.chromeTitle} title={article.title}>{article.title}</span>
            <span className={styles.chromeSource} title={article.source_title}>{article.source_title}</span>
            {!episodeOnly&&left!==null&&<span className={styles.chromeProgress} title={`${Math.round(fraction*100)}% ${visit.active?'through article':'read'} · ${left>0?`${left} min left`:'At the end'}${synced.status==='local'?' · saved on this device':''}`}>
              <span className={styles.progressLong}>{Math.round(fraction*100)}% {visit.active?'through article':'read'} · {left>0?`${left} min left`:'At the end'}{synced.status==='local'?' · saved on this device':''}</span>
              <span className={styles.progressShort}>{Math.round(fraction*100)}% {visit.active?'through':'read'}{synced.status==='local'?' · local':''}</span>
            </span>}
          </div>
          <div className={styles.chromeTools}>
            {Boolean(article.word_count)&&<button type="button" className={styles.listenAction} aria-label={listening?'Stop':'Listen'} disabled={naturalVoice===null||(!listening&&eligible&&synced.status==='loading')} aria-pressed={listening} title={listening?'Stop listening':naturalVoice===null?'Checking available voices':naturalVoice?'Listen with the private natural neural voice':speechOk?'Read aloud with an installed device voice':'Listen with the private basic voice'} onClick={()=>listening?stopListening():beginListening(naturalVoice?'natural':speechOk?'device':'basic')}>
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">{listening?<rect x="6" y="6" width="12" height="12" rx="1.5"/>:<path d="m9 5 11 7-11 7Z"/>}</svg><span>{listening?'Stop':'Listen'}</span>
            </button>}
            {Boolean(article.word_count)&&<button type="button" className={styles.explainAction} aria-label={explainOn.enabled ? "Explain" : "Ask the source"} onClick={()=>setExplaining({ask: !explainOn.enabled})} title="Quick takeaway, technical details and source evidence from your private reading companion"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M4 5h16v11H9l-5 4V5Zm4 4h8m-8 3h5"/></svg><span>{explainOn.enabled ? 'Explain' : 'Ask'}</span></button>}
            {Boolean(article.word_count)&&!episodeOnly&&<button ref={findButton} type="button" className={styles.findAction} aria-label="Find in article" aria-keyshortcuts="Control+F Meta+F" aria-expanded={findOpen} title="Find in article (Ctrl/⌘+F)" onClick={openFind}><FindIcon/></button>}
            <div className={styles.settingsWrap}><ReadingSettings settings={settings} change={changeReadingLayout}/></div>
            <details ref={moreRef} className={styles.more}>
              <summary aria-label="More actions" title="More reading actions"><svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg></summary>
              <div className={styles.moreMenu}>
                <p className={styles.menuLabel}>Reading tools</p>
                {Boolean(article.word_count)&&!episodeOnly&&<button type="button" onClick={()=>{closeMore();setReaderFocus(true);}}>Focus mode</button>}
                <button type="button" onClick={handleStar} disabled={saveBusy} aria-pressed={Boolean(article.is_starred)}>{article.is_starred?'Remove from saved':'Save for later'}</button>
                {Boolean(article.is_starred)&&<button type="button" onClick={()=>router.push('/reading/saved')}>Saved articles &amp; collections</button>}
                <button type="button" onClick={()=>{closeMore();setShowMarks({editId:null});}}>Notes{marks.length?` (${marks.length})`:''}</button>
                {outline.length>=2&&<button type="button" onClick={()=>{closeMore();setShowOutline(true);}}>Contents ({outline.length})</button>}
                {article.canonical_url&&<a href={article.canonical_url} target="_blank" rel="noopener noreferrer" onClick={closeMore}>Open original →</a>}
                <QueueButton item={{id:article.id,title:article.title,source:article.source_title}}/>
                <KeepAwakeButton/>
                {naturalVoice&&speechOk&&Boolean(article.word_count)&&listeningMode!=='device'&&<button type="button" onClick={()=>{closeMore();beginListening('device');}}>Use device voice</button>}
                {listening&&<><button type="button" aria-pressed={followingNarration} onClick={()=>{closeMore();followAudio(!followingNarration);}}>{followingNarration?'Stop following audio':'Follow audio'}</button><button type="button" disabled={!hasNarration} onClick={()=>{closeMore();readFromNarration();}}>Read from here</button></>}
                <OfflineArticleButton key={article.id} id={article.id}/>
                {Boolean(article.clean_html)&&!episodeOnly&&<KindleDownload key={'kindle'+article.id} ids={[article.id]} title={null}/>}
              </div>
            </details>
            {focusMode&&<button type="button" ref={focusExit} className={styles.focusExit} onClick={()=>setReaderFocus(false)} aria-label="Exit focus mode" title="Exit focus (Esc)"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M9 3v6H3m12-6v6h6M3 15h6v6m12-6h-6v6"/></svg><span>Exit focus</span></button>}
          </div>
        </div>
        {visit.active&&<VaultVisitBanner status={visit.status} retry={visit.retry}/>}
        {!visit.active&&synced.conflict&&<div className={styles.syncConflict} role="status">
          <span>Reading position changed on another device{synced.conflict.remote?` (${Math.round(synced.conflict.remote.fraction*100)}% read)`:''}.</span>
          <div><button type="button" onClick={()=>synced.resolve(true)}>Go there</button><button type="button" onClick={()=>synced.resolve(false)}>Keep this spot</button></div>
        </div>}
        {findOpen&&<ArticleFind root={contentRef} revision={html} focusRequest={findFocus} onJump={jumpFind} onClose={closeFind}/>}
        {!episodeOnly&&<div className={styles.progress} role="progressbar" aria-label="Reading progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(fraction*100)}><div style={{width:`${fraction*100}%`}}/></div>}
      </div>
      <div className={styles.readingSpread} data-reading-rail={!episodeOnly&&Boolean(article.word_count)} data-reading-width={settings.width} style={{'--article-base-column': `${WIDTH_PX[settings.width]}px`} as CSSProperties}>
      <main className={styles.main}>
        <header className={styles.readerHeader}>
          <h1 className={styles.title} data-long-title={article.title.length > 120} style={{fontFamily:FONTS[settings.font]}}>{article.title}</h1>
          <div className={styles.byline}>
            <span className={styles.sourceChip}>{article.source_title}</span>
            {article.author&&<span className={styles.bylineAuthor}>By {article.author}</span>}
            {hasEpisode&&<span className={styles.episodeLabel}>Episode available</span>}
          </div>
          <div className={styles.meta}>
            <span>{article.published_at?formatDate(article.published_at):'Undated'}</span>
            {!!article.word_count&&<span>{Math.ceil(article.word_count/230)} min read · {article.word_count.toLocaleString()} words</span>}
          </div>
          <div className={styles.headerActions}>
            {Boolean(article.word_count)&&!episodeOnly&&<button type="button" onClick={()=>setReaderFocus(true)} title="Read without distractions" aria-label="Focus mode"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6"/></svg><span>Focus</span></button>}
            <button type="button" onClick={handleStar} disabled={saveBusy} aria-pressed={Boolean(article.is_starred)} title="Save this article to your reading list" aria-label={article.is_starred?'Saved':'Save for later'}><svg aria-hidden="true" viewBox="0 0 24 24" fill={article.is_starred?'currentColor':'none'} stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"><path d="M6 4h12v16l-6-4-6 4Z"/></svg><span>{article.is_starred?'Saved':'Save'}</span></button>
            <button type="button" onClick={()=>setShowMarks({editId:null})} title="Select text in the article to highlight it"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M5 4h14v16H5zm4 5h6m-6 4h6m-6 4h4"/></svg>Notes{marks.length?` (${marks.length})`:''}</button>
            {outline.length>=2&&<button type="button" onClick={()=>setShowOutline(true)} aria-label={`Contents (${outline.length})`}><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d="M9 6h11M9 12h11M9 18h11M4 6h1M4 12h1M4 18h1"/></svg>Contents <span className={styles.actionCount}>{outline.length}</span></button>}
            {article.canonical_url&&<a href={article.canonical_url} target="_blank" rel="noopener noreferrer" title="Open original" aria-label="Original"><span>Original</span><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M14 4h6v6m0-6L10 14M20 13v7H4V4h7"/></svg></a>}
            {episodeOnly&&<button disabled={Boolean(article.is_read)} onClick={async()=>{try{await markArticleRead(article.id);setArticle(current=>current?.id===article.id?{...current,is_read:1}:current);}catch{setSaveProblem('Could not mark the episode finished. Try again.');}}}>{article.is_read?'Finished':'Mark finished'}</button>}
          </div>
          {saveProblem&&<p className={styles.actionError} role="alert">{saveProblem}</p>}
        </header>
        {!episodeOnly&&<ArticleCoverImage src={articleCover(article.lead_image,article.clean_html)}/>}

        <EpisodeLinks links={article.media_links} title={article.title} articleId={article.id} />
        {hasEpisode && (article.word_count ?? 0) < SUMMARY_WORDS ? (
          <p className={styles.feedNote}>This entry includes an episode. Only the available written notes are shown; open the episode above to listen at the publisher.</p>
        ) : article.from_feed && (article.word_count ?? 0) < SUMMARY_WORDS ? (
          // The site blocks readers and its feed only has a teaser: say so, and send the reader to the site.
          <div className={`${styles.feedNote} ${styles.summaryOnly}`}>
            <p>Only a short summary is available: the site doesn&rsquo;t let readers fetch the page.</p>
            <a className={styles.readOnSite} href={article.canonical_url} target="_blank" rel="noopener noreferrer">
              Read the full article on {new URL(article.canonical_url).hostname.replace(/^www\./, '')} ↗
            </a>
            <PasteText articleId={article.id} host={new URL(article.canonical_url).hostname.replace(/^www\./, '')} onSaved={loadArticle} />
          </div>
        ) : article.from_feed && (
          <p className={styles.feedNote}>
            This is the version from the site&rsquo;s feed: the page itself couldn&rsquo;t be read, so it may be shortened.{' '}
            <a href={article.canonical_url} target="_blank" rel="noopener noreferrer">
              Read the full article on the site
            </a>
          </p>
        )}
        <article
          ref={contentRef}
          tabIndex={-1}
          onClick={onContentClick}
          className={styles.content}
          style={{ fontFamily: FONTS[settings.font], fontSize: `${1.125 * (settings.size / 100)}rem`, lineHeight: LINE_HEIGHT[settings.spacing], ...ALIGN_CSS[settings.align] }}
        />

        <nav className={styles.after} aria-label="More to read">
          {next.next ? (
            <button className={styles.nextCard} onClick={() => router.push(`/article/${next.next}`)}>
              <span>Next article</span>
              <strong>{nextTitle ?? '…'}</strong>
            </button>
          ) : (
            <button className={styles.nextCard} onClick={() => router.push(returnFeed.href)}>
              <span>You&apos;re at the end of the list</span>
              <strong>Back to {returnFeed.label.toLowerCase()}</strong>
            </button>
          )}
          {next.prev && (
            <button className={styles.prevLink} onClick={() => router.push(`/article/${next.prev}`)}>
              ← Previous article
            </button>
          )}
        </nav>
      </main>
      {!episodeOnly&&Boolean(article.word_count)&&<aside className={styles.readingRail} aria-label="Reading companion">
        <div className={styles.railProgress}>
          <p className={styles.railLabel}>Reading progress</p>
          <div className={styles.railProgressValue}><strong>{Math.round(fraction*100)}%</strong><span>{left!==null?(left>0?`${left} min left`:'At the end'):'Read'}</span></div>
          <div className={styles.railTrack} aria-hidden="true"><div style={{width:`${fraction*100}%`}}/></div>
          {synced.status==='local'&&<p className={styles.railMuted}>Saved on this device</p>}
        </div>
        {outline.length>=2&&<nav className={styles.railOutline} aria-label="Article sections">
          <h2>In this article</h2>
          <ol>{outline.map(entry=><li key={entry.index}><button type="button" aria-current={activeHeading===entry.index?'location':undefined} style={{paddingInlineStart:`${0.45+Math.min(2,entry.depth)*.5}rem`}} onClick={()=>goToHeading(entry.index)}>{entry.label}</button></li>)}</ol>
        </nav>}
        <div className={styles.railNotes}>
          <h2>Notes &amp; highlights</h2>
          <p>{marks.length===0?'Select any passage to highlight it or add a private note.':`${marks.length} saved ${marks.length===1?'item':'items'} in this article.`}</p>
          <button type="button" onClick={()=>setShowMarks({editId:null})} aria-label="Open notes and highlights">Open notes <span aria-hidden="true">→</span></button>
        </div>
        {next.next&&nextTitle&&<div className={styles.railNext}>
          <h2>Up next</h2>
          <button type="button" onClick={()=>router.push(`/article/${next.next}`)}>{nextTitle}<span aria-hidden="true">→</span></button>
        </div>}
      </aside>}
      </div>

      {picked && (
        <div className={`${readerStyles.selectionBar} ${readerStyles.articleSelectionBar}`} role="toolbar" aria-label="Selected text" onMouseDown={(e) => e.preventDefault()}>
          <HighlightButtons onHighlight={highlightPicked} />
          {canLookUp(picked.text) && (
            <button
              onClick={() => {
                setLookingUp(picked.text);
                document.getSelection()?.removeAllRanges();
                setPicked(null);
              }}
            >
              Define term
            </button>
          )}
          {picked.text.trim().length >= 20 && picked.text.trim().length <= 1500 && (
            <button onClick={() => {
              setExplaining({ passage: picked.text, ask: true });
              document.getSelection()?.removeAllRanges();
              setPicked(null);
            }}>Ask about this</button>
          )}
          {explainOn.simpler && picked.text.trim().length >= 20 && picked.text.trim().length <= 1500 && (
            <>
              <button onClick={() => explainSelection('simpler')}>Simplify</button>
              <button onClick={() => explainSelection('detail')}>Explain further</button>
            </>
          )}
          <button
            onClick={() => {
              document.getSelection()?.removeAllRanges();
              setPicked(null);
            }}
            aria-label="Cancel"
          >
            ✕
          </button>
        </div>
      )}
      {showNavigation&&<WorkspaceNavigationDialog onClose={()=>setShowNavigation(false)}/>}
      {showOutline&&<ArticleOutline entries={outline} onPick={goToHeading} onClose={()=>setShowOutline(false)}/>}
      {lookingUp && <TechnicalLookup text={lookingUp} onClose={() => setLookingUp(null)} onAsk={(term) => {
        setLookingUp(null);
        setExplaining({ ask: true, question: `What does ${term.slice(0,80)} mean in this article?` });
      }} onDictionary={(term) => { setLookingUp(null); setDictionary(term); }} />}
      {dictionary && <LookUp text={dictionary} onClose={() => setDictionary(null)} />}
      {explaining && (
        <Explain
          articleId={article.id}
          passage={explaining.passage}
          initialMode={explaining.mode}
          initialAsk={explaining.ask}
          initialQuestion={explaining.question}
          summaryAvailable={explainOn.enabled}
          writerAvailable={explainOn.simpler}
          onJump={goToEvidence}
          onClose={() => setExplaining(null)}
          onLookUp={(term) => {
            setExplaining(null);
            setLookingUp(term);
          }}
        />
      )}
      {footnote && (
        <NotePopup
          text={footnote.text}
          onGo={() => (setBack(window.scrollY), suppressReadUntil.current=Date.now()+2000, footnote.target.scrollIntoView({ block: 'center', behavior: 'smooth' }))}
          onClose={() => setFootnote(null)}
        />
      )}
      {zoom && <ImageZoom src={zoom.src} alt={zoom.alt} onClose={() => setZoom(null)} />}
      {listeningMode==='device' && <ReadAloud source={speechSource} onClose={stopListening} title={article?.title} continuity={continuity} onSwitchToBackground={switchNarrationVoice} />}
      {(listeningMode==='natural'||listeningMode==='basic')&&<BackgroundAudio key={listeningMode} source={speechSource} onClose={stopListening} title={article.title} rate={1}
        initialVoice={listeningMode==='natural'?'neural-ljspeech':'en-us'} continuous={listeningMode==='natural'} prepareOnOpen={listeningMode==='natural'} continuity={continuity} />}
      {back !== null && !findOpen && !picked && !explaining && !showOutline && !showNavigation && (
        <div className={readerStyles.backPill} role="group" aria-label="Back after a jump">
          <button
            onClick={() => {
              const to = back;
              suppressReadUntil.current=Date.now()+2000;
              setBack(window.scrollY);
              window.scrollTo({ top: to, behavior: 'smooth' });
            }}
          >
            ← Back to where you were
          </button>
          <button onClick={() => setBack(null)} aria-label="Hide back button">
            ✕
          </button>
        </div>
      )}
      {showMarks && (
        <Marks
          marks={marks}
          editId={showMarks.editId}
          onGo={(m) => goToMark(m.position)}
          onSetNote={setNote}
          onSetColor={setColor}
          onRemove={remove}
          onClose={() => setShowMarks(null)}
          title={article.title}
        />
      )}
      {problem && (
        <div className={readerStyles.toast} role="status">
          {problem}
        </div>
      )}
      {!visit.active && resumed && fraction < 0.97 && (
        <button className={styles.resumed} onClick={()=>{synced.record(initialPosition,true);restoreSynced(initialPosition);setResumed(false);}}>
          Continued where you left off · Start over
        </button>
      )}

      <div className={styles.keyboardHints}>
        <kbd>Esc</kbd> back
        <kbd>s</kbd> star
        {next.next && (
          <>
            <kbd>n</kbd> next
          </>
        )}
        {next.prev && (
          <>
            <kbd>p</kbd> previous
          </>
        )}
      </div>
    </div>
  );
}

/** The page's own picture above the text; hidden if the publisher's server refuses it. */
function ArticleCoverImage({src}:{src:string|null}){
  const [failed,setFailed]=useState<string|null>(null);
  if(!src||failed===src)return null;
  return <figure className={styles.cover}><img src={src} alt="" referrerPolicy="no-referrer" decoding="async" onError={()=>setFailed(src)}/></figure>;
}
