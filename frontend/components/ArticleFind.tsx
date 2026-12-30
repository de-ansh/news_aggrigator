'use client';
import {useEffect,useRef,useState,type RefObject} from 'react';
import {articleMatches,indexArticle,rangeForMatch,matchContext,stepMatch,FIND_QUERY_LIMIT,type ArticleIndex,type FindSpan} from '@/lib/article-find';
import styles from './ArticleFind.module.css';
type Match={range:Range;span:FindSpan};
type Results={matches:Match[];more:boolean;selected:number;partial:boolean};
const EMPTY:Results={matches:[],more:false,selected:-1,partial:false};
const supportsHighlights=()=>typeof CSS!=='undefined'&&'highlights' in CSS&&typeof Highlight!=='undefined';
const clearHighlights=()=>{if(supportsHighlights()){CSS.highlights.delete('reader-find-all');CSS.highlights.delete('reader-find-current');}};
export function FindIcon(){return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>;}
function Arrow({up}:{up?:boolean}){return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={up?'m6 15 6-6 6 6':'m6 9 6 6 6-6'}/></svg>;}
export default function ArticleFind({root,revision,focusRequest,onJump,onClose}:{root:RefObject<HTMLElement|null>;revision:string|null;focusRequest:number;onJump:(range:Range)=>void;onClose:(returnToSpot:boolean)=>void}){
 const input=useRef<HTMLInputElement>(null);
 const [query,setQuery]=useState(''),[index,setIndex]=useState<ArticleIndex|null>(null),[results,setResults]=useState<Results>(EMPTY),[searching,setSearching]=useState(false);
 const jump=useRef(onJump);jump.current=onJump;
 useEffect(()=>{input.current?.focus({preventScroll:true});input.current?.select();},[focusRequest]);
 useEffect(()=>{
  const el=root.current;
  setResults(EMPTY);
  setIndex(el?indexArticle(el):null);
  return clearHighlights;
 },[root,revision]);
 useEffect(()=>{
  clearHighlights();setResults(EMPTY);
  if(!query.trim()||!index||!root.current){setSearching(false);return;}
  setSearching(true);
  const el=root.current;
  const timer=window.setTimeout(()=>{
    const {spans,more}=articleMatches(index.text,query);
    const matches=spans.flatMap(span=>{const range=rangeForMatch(el,index,span);return range&&range.getClientRects().length?[{span,range}]:[]});
    // Start with the first occurrence at/after the visible reading spot, then cycle through the document.
    const visibleTop=el.closest('main')?.previousElementSibling?.getBoundingClientRect().bottom??0;
    const at=matches.findIndex(m=>m.range.getBoundingClientRect().bottom>visibleTop+10);
    setResults({matches,more,selected:matches.length?Math.max(0,at):-1,partial:index.partial});
    setSearching(false);
  },110);
  return()=>{clearTimeout(timer);clearHighlights();};
 },[query,index,root]);
 const active=results.matches[results.selected];
 useEffect(()=>{
  if(!active)return;
  if(supportsHighlights()){
    const all=new Highlight(...results.matches.map(m=>m.range));CSS.highlights.set('reader-find-all',all);
    const current=new Highlight(active.range);current.priority=3;CSS.highlights.set('reader-find-current',current);
  }
  const frame=requestAnimationFrame(()=>jump.current(active.range));
  return()=>{cancelAnimationFrame(frame);clearHighlights();};
 },[active,results.matches]);
 const step=(delta:number)=>setResults(r=>({...r,selected:stepMatch(r.selected,delta,r.matches.length)}));
 const count=results.matches.length;
 const status=searching?'Searching…':!query.trim()?'Find a word or phrase':count?`${results.selected+1} of ${results.more?count+'+':count}`: 'No matches';
 return <section role="search" aria-label="Find in article" className={styles.panel} onKeyDown={e=>{
   if(e.key==='Escape'){e.preventDefault();e.stopPropagation();onClose(true);}
   else if(e.target===input.current&&e.key==='Enter'){e.preventDefault();e.stopPropagation();if(count)step(e.shiftKey?-1:1);}
 }}>
  <div className={styles.controls}>
   <label className={styles.input}><FindIcon/><input ref={input} aria-label="Find text in this article" type="search" value={query} maxLength={FIND_QUERY_LIMIT} placeholder="Find in article…" autoComplete="off" spellCheck={false} onChange={e=>{setResults(EMPTY);clearHighlights();setSearching(Boolean(e.target.value.trim()));setQuery(e.target.value);}}/></label>
   <output className={styles.count} role="status" aria-live="polite">{status}</output>
   <div className={styles.steps}>
     <button type="button" aria-label="Previous match" title="Previous match (Shift+Enter)" disabled={!count||searching} onClick={()=>step(-1)}><Arrow up/></button>
     <button type="button" aria-label="Next match" title="Next match (Enter)" disabled={!count||searching} onClick={()=>step(1)}><Arrow/></button>
     <button type="button" aria-label="Close search and return to reading spot" title="Close search (Escape)" onClick={()=>onClose(true)}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17"/></svg></button>
   </div>
  </div>
  <div className={styles.foot}>
   <p className={styles.context}>{active&&index?matchContext(index.text,active.span,18):'Your reading position is paused while searching.'}</p>
   <div className={styles.actions}><button type="button" onClick={()=>onClose(true)}>Back to reading spot</button><button type="button" onClick={()=>onClose(false)}>Read here</button></div>
  </div>
  {results.partial&&<p className={styles.notice}>Search covers the first part of this unusually large article.</p>}
  {!supportsHighlights()&&count>0&&<p className={styles.notice}>This browser can jump to matches, but cannot draw highlights.</p>}
 </section>;
}
