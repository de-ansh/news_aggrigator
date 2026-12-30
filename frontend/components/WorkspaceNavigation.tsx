'use client';

import {useCallback,useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {usePathname} from 'next/navigation';
import {useMe} from '@/lib/useMe';
import {WORKSPACE_GROUPS,WORKSPACE_PRIMARY,usesWorkspaceBar,workspaceDestination,workspaceLabel} from '@/lib/navigation';
import styles from './WorkspaceNavigation.module.css';
import readerStyles from './Reader.module.css';
import {useDialog} from './useDialog';

/** Same grouped destinations in the app header and inside distraction-free reader controls. */
export function WorkspaceLinks({onNavigate}:{onNavigate?:()=>void}){
  const path=usePathname()??'/';
  const me=useMe();
  const current=workspaceDestination(path);
  return <nav className={styles.groups} aria-label="Workspace destinations">
    {WORKSPACE_GROUPS.map(group=><section key={group.label}>
      <h3>{group.label}</h3>
      {group.links.filter(link=>!link.admin||me?.isAdmin).map(link=>link.href==='/reading/downloads'?<a key={link.href} href={link.href} aria-current={current===link.href?'page':undefined} onClick={onNavigate}>{link.label}</a>:<Link key={link.href} href={link.href} aria-current={current===link.href?'page':undefined} onClick={onNavigate}>{link.label}</Link>)}
    </section>)}
  </nav>;
}

/** Native disclosure with outside click and Escape handling. Only mount private destinations when opened. */
export function WorkspaceMenu({compact=false}:{compact?:boolean}){
  const path=usePathname();
  const detail=useRef<HTMLDetailsElement>(null);
  const [open,setOpen]=useState(false);
  const previousPath=useRef(path);
  const close=useCallback((focus=false)=>{const el=detail.current;if(el){el.open=false;if(focus)el.querySelector('summary')?.focus({preventScroll:true});}setOpen(false);},[]);
  useEffect(()=>{
    if(previousPath.current!==path){previousPath.current=path;close();}
    else setOpen(Boolean(detail.current?.open)); // a native disclosure may have opened before hydration
  },[path,close]);
  useEffect(()=>{
    if(!open)return;
    const outside=(e:PointerEvent)=>{if(!detail.current?.contains(e.target as Node))close();};
    const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'&&detail.current?.open){e.preventDefault();e.stopPropagation();close(true);}};
    document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape);
    return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape);};
  },[open,close]);
  return <details ref={detail} className={`${styles.menu} ${compact?styles.compact:''}`} onToggle={()=>setOpen(Boolean(detail.current?.open))}>
    <summary aria-label="Navigate workspace" title="Navigate workspace"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg>{!compact&&<span>Navigate</span>}</summary>
    {open&&<div className={styles.panel}><WorkspaceLinks onNavigate={()=>close()}/></div>}
  </details>;
}


/** Distraction-free article readers can reach the same destinations from one modal. */
export function WorkspaceNavigationDialog({onClose}:{onClose:()=>void}){
  const panel=useRef<HTMLElement>(null);useDialog(panel);
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();onClose();}};
    document.addEventListener('keydown',key);return()=>document.removeEventListener('keydown',key);
  },[onClose]);
  return <div className={readerStyles.contentsBackdrop} onClick={onClose}>
    <aside ref={panel} role="dialog" aria-modal="true" aria-labelledby="workspace-dialog-title" className={readerStyles.contents} onClick={e=>e.stopPropagation()}>
      <div className={readerStyles.contentsHeader}><h2 id="workspace-dialog-title">Go to page</h2><button type="button" aria-label="Close navigation" onClick={onClose}>✕</button></div>
      <div className={styles.dialogLinks}><WorkspaceLinks onNavigate={onClose}/></div>
    </aside>
  </div>;
}

export default function WorkspaceNavigation(){
  const path=usePathname()??'/';
  if(!usesWorkspaceBar(path))return null; // no private API/UI on public pages or OAuth callbacks
  const current=workspaceDestination(path);
  return <header className={styles.bar} aria-label="Clean Reader navigation">
    <div className={styles.barInner}>
      <Link href="/" className={styles.brand} aria-label="Clean Reader articles"><img src="/icon.svg" alt="" width={28} height={28}/> <span>Clean Reader</span></Link>
      <nav className={styles.primary} aria-label="Main navigation">{WORKSPACE_PRIMARY.map(link=><Link key={link.href} href={link.href} aria-current={current===link.href?'page':undefined}>{link.label}</Link>)}</nav>
      <span className={styles.current}>{workspaceLabel(path)}</span>
      <WorkspaceMenu/>
    </div>
  </header>;
}
