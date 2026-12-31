'use client';
import {useState,useEffect,useRef} from 'react';
import Link from 'next/link';
import {fetchLearning,saveStudy,completeCount,nextStep,statusLabel,NOTE_LIMIT,type LearningSnapshot,type StudyPath,type StudyStep,type StudyProgress,type StudyStatus} from '@/lib/learning';
import styles from './page.module.css';

function StepCard({pathId,scope,step,number,onSaved}:{pathId:string;scope:string;step:StudyStep;number:number;onSaved:(progress:StudyProgress)=>void}){
  const [note,setNote]=useState(step.progress.notes),[busy,setBusy]=useState(false),[error,setError]=useState(''),[conflict,setConflict]=useState<StudyProgress|null>(null),[saved,setSaved]=useState(false);
  const inFlight=useRef(false);
  const dirty=note!==step.progress.notes;
  const submit=async(status:StudyStatus)=>{
    if(inFlight.current||conflict||note.length>NOTE_LIMIT)return;
    inFlight.current=true;setBusy(true);setError('');setSaved(false);
    try{
      const result=await saveStudy(pathId,step.id,scope,step.progress.revision,status,note);
      if(result.kind==='conflict'){setConflict(result.progress);return;}
      onSaved(result.progress);setNote(result.progress.notes);setSaved(true);
    }catch(e){setError(e instanceof Error?e.message:'Could not save your progress.');}
    finally{inFlight.current=false;setBusy(false);}
  };
  const action=step.progress.status==='not_started'?'Start':step.progress.status==='in_progress'?'Mark complete':'Reopen';
  const next:StudyStatus=step.progress.status==='in_progress'?'completed':'in_progress';
  return <article id={pathId+'-'+step.id} className={styles.step}>
    <header className={styles.stepHeader}>
      <span aria-hidden="true" className={styles.number}>{String(number).padStart(2,'0')}</span>
      <div className={styles.stepTitle}><p className={styles.focus}>{step.focus}</p><h3>{step.title}</h3><span className={styles.status} data-status={step.progress.status}>{statusLabel(step.progress.status)}</span></div>
      <button type="button" className={styles.action} onClick={()=>void submit(next)} disabled={busy||!!conflict} aria-label={action+' '+step.title}>{action}</button>
    </header>
    <p className={styles.goal}>{step.goal}</p>
    <nav className={styles.resources} aria-label={step.title+' resources'}>{step.resources.map(r=><a key={r.url} href={r.url} target="_blank" rel="noopener noreferrer">{r.label} <span aria-hidden="true">↗</span></a>)}</nav>
    <details className={styles.details}>
      <summary>Practice &amp; notes{dirty&&<span> · unsaved</span>}</summary>
      <div className={styles.practice}><p className={styles.eyebrow}>Practice</p><p>{step.exercise}</p></div>
      <label className={styles.noteLabel} htmlFor={'notes-'+step.id}>Your notes</label>
      <textarea id={'notes-'+step.id} maxLength={NOTE_LIMIT} rows={3} value={note} disabled={busy} onChange={e=>{setNote(e.target.value);setSaved(false)}} placeholder="What did you learn? What still needs practice?"/>
      <div className={styles.noteActions}><small>{note.length}/{NOTE_LIMIT}</small><button type="button" onClick={()=>void submit(step.progress.status)} disabled={!dirty||busy||!!conflict}>{busy?'Saving…':'Save notes'}</button></div>
    </details>
    {conflict&&<div className={styles.conflict} role="alert"><p>This step changed on another device. Your draft hasn’t been overwritten. Copy it before loading the latest version.</p><button type="button" onClick={()=>{onSaved(conflict);setNote(conflict.notes);setConflict(null);setSaved(false);}}>Load latest</button></div>}
    {error&&<p className={styles.error} role="alert">{error}</p>}
    {saved&&<p className={styles.saved} role="status">Saved across devices</p>}
  </article>
}
function PathView({path,scope,onProgress}:{path:StudyPath;scope:string;onProgress:(stepId:string,progress:StudyProgress)=>void}){
  const completed=completeCount(path.steps),next=nextStep(path.steps);
  return <section aria-labelledby={'heading-'+path.id} className={styles.path}>
    <header className={styles.pathHeader}><p className={styles.eyebrow}>{path.curator}</p><h2 id={'heading-'+path.id}>{path.title}</h2><p className={styles.description}>{path.description}</p>
      <div className={styles.progressHeader}><span>{completed} / {path.steps.length} completed</span>{next&&<a href={'#'+path.id+'-'+next.id}>Continue learning →</a>}{!next&&<span>Path complete</span>}</div>
      <progress aria-label={path.title+' progress'} max={path.steps.length} value={completed}/>
    </header>
    <div className={styles.steps}>{path.steps.map((step,i)=><StepCard key={scope+path.id+step.id} pathId={path.id} scope={scope} step={step} number={i+1} onSaved={p=>onProgress(step.id,p)}/>)}</div>
  </section>
}
export default function LearningPage(){
  const [snapshot,setSnapshot]=useState<LearningSnapshot|null>(null),[error,setError]=useState(''),[attempt,setAttempt]=useState(0);
  useEffect(()=>{const c=new AbortController();setError('');setSnapshot(null);fetchLearning(c.signal).then(x=>{if(!c.signal.aborted)setSnapshot(x)}).catch(()=>{if(!c.signal.aborted)setError('Could not load your learning paths.')});return()=>c.abort()},[attempt]);
  return <main className={styles.page}>
    <header className={styles.heading}><p className={styles.eyebrow}><Link href="/reading">My reading</Link> / Learning paths</p><h1>Learning paths</h1><p>Work through practical projects and keep private notes as you go.</p></header>
    {error?<div role="alert" className={styles.empty}>{error} <button type="button" onClick={()=>setAttempt(n=>n+1)}>Retry</button></div>:!snapshot?<p role="status" className={styles.empty}>Loading learning paths…</p>:snapshot.paths.map(path=><PathView key={snapshot.scope+path.id} path={path} scope={snapshot.scope} onProgress={(stepId,progress)=>setSnapshot(s=>s?{...s,paths:s.paths.map(p=>p.id===path.id?{...p,steps:p.steps.map(step=>step.id===stepId?{...step,progress}:step)}:p)}:s)}/>)}
    <p className={styles.footer}>Study resources open externally. Clean Reader never starts training, executes repository code, or sends your notes to a model.</p>
  </main>
}
