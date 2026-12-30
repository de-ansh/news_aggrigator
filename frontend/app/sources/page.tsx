'use client';

import {useCallback,useEffect,useRef,useState} from 'react';
import {Source,fetchSources,addSource,deleteSource,findFeed,importOpml,OPML_EXPORT_URL,fetchMutes,addMute,updateMute,setSourceSection,refreshSource,type Mute,type MuteDuration} from '@/lib/api';
import {SECTIONS,bySection} from '@/lib/sections';
import {sourceHealth,sourceMatches,sourceAddress,ageLabel,retrySeconds,needsAttention,HEALTH_LABEL,type HealthFilter} from '@/lib/source-health';
import {PRIVATE_CLEARED_EVENT} from '@/lib/reader-audio-focus';
import {useMe} from '@/lib/useMe';
import MuteRules from '@/components/MuteRules';
import {MUTE_DURATIONS,muteStatus} from '@/lib/mute-rules';
import styles from './page.module.css';

function Stamp({value,now}:{value?:string|null;now:number}){
 return value&&Number.isFinite(Date.parse(value))?<time dateTime={value} title={new Date(value).toLocaleString()}>{ageLabel(value,now)}</time>:<span>Never</span>;
}

function SourceRow({source,muted,topicMuted,now,receivedAt,busy,onRefresh,onMute,onDelete,onSection}:{source:Source;muted:boolean;topicMuted:boolean;now:number;receivedAt:number;busy:boolean;onRefresh:()=>void;onMute:(duration:MuteDuration)=>void;onDelete:()=>void;onSection:(s:string)=>Promise<boolean>}){
 const health=sourceHealth(source,now),seconds=retrySeconds(source,now-receivedAt);
 const [section,setSection]=useState(source.section),[saving,setSaving]=useState(false);
 const [duration,setDuration]=useState<MuteDuration>('forever');
 useEffect(()=>{setSection(source.section);},[source.section]);
 return <article className={styles.sourceRow} aria-label={source.title}>
   <div className={styles.sourceIdentity}>
     <h3>{source.title}</h3>
     {health!=='manual'&&<p className={styles.address}>{sourceAddress(source.feed_url)}{source.type==='scale-engineer'?' · Index cached up to 6h':''}</p>}
     <div className={styles.stateLine}><span className={styles.health} data-health={health}><span aria-hidden="true"/>{HEALTH_LABEL[health]}</span>{muted?<span className={styles.muted}>Muted</span>:topicMuted&&<span className={styles.muted}>Muted by topic</span>}</div>
     {health==='failed'&&<p className={styles.diagnostic}>{source.last_fetch_failure||'Could not read or save this feed.'}</p>}
     {health==='interrupted'&&<p className={styles.diagnostic}>The previous check did not finish. Retry when the reader is idle.</p>}
     {health==='stale'&&<p className={styles.diagnostic}>No successful check in the last 2 hours.</p>}
   </div>
   <div className={styles.timing}>
     {health==='manual'?<span>Imported directly; no polling.</span>:<>
       <div><span>Last success</span><Stamp value={source.last_fetched_at} now={now}/></div>
       {source.last_attempt_at&&<div><span>Last attempt</span><Stamp value={source.last_attempt_at} now={now}/></div>}
       {source.last_fetch_outcome==='success'&&typeof source.last_added_count==='number'&&<p>{source.last_added_count===0?'No new entries':`${source.last_added_count} new ${source.last_added_count===1?'entry':'entries'}`}</p>}
       {source.last_fetch_outcome==='failure'&&Boolean(source.last_added_count)&&<p>{source.last_added_count} entries saved before failure</p>}
     </>}
   </div>
   <div className={styles.rowActions}>
     {health!=='manual'&&<button type="button" className={styles.refresh} disabled={busy||seconds>0} onClick={onRefresh} aria-label={`Check ${source.title}`}>{source.refreshing?'Checking…':seconds>0?`Wait ${seconds}s`:needsAttention(health)?'Retry feed':'Check feed'}</button>}
     <details className={styles.manage}>
       <summary aria-label={`Manage ${source.title}`}>Manage</summary>
       <div className={styles.managePanel}>
         <form onSubmit={async e=>{e.preventDefault();setSaving(true);try{await onSection(section.trim());}finally{setSaving(false);}}}>
           <label htmlFor={`section-${source.id}`}>Section</label><div><input id={`section-${source.id}`} list="section-names" value={section} maxLength={100} onChange={e=>setSection(e.target.value)} placeholder="Other"/><button disabled={saving||section.trim()===source.section}>Save</button></div>
         </form>
         {health!=='manual'&&<div className={styles.muteSourceActions}>{!muted&&<label>Mute duration<select aria-label={`Mute duration for ${source.title}`} value={duration} onChange={e=>setDuration(e.target.value as MuteDuration)}>{MUTE_DURATIONS.map(([key,text])=><option key={key} value={key}>{text}</option>)}</select></label>}<button type="button" aria-pressed={muted} onClick={()=>onMute(duration)}>{muted?'Pause mute':'Mute source'}</button></div>}
         <div className={styles.manageActions}><button type="button" className={styles.danger} onClick={onDelete}>Delete source</button></div>
       </div>
     </details>
   </div>
 </article>;
}

export default function SourcesPage(){
 const me=useMe();
 const [sources,setSources]=useState<Source[]>([]),[mutes,setMutes]=useState<Mute[]>([]);
 const [loading,setLoading]=useState(true),[error,setError]=useState(''),[message,setMessage]=useState('');
 const [title,setTitle]=useState(''),[address,setAddress]=useState('');
 const [submitting,setSubmitting]=useState(false),[checking,setChecking]=useState<number|null>(null);
 const [query,setQuery]=useState(''),[filter,setFilter]=useState<HealthFilter>('all');
 const [now,setNow]=useState(0),[receivedAt,setReceivedAt]=useState(0);
 const [cleared,setCleared]=useState(false);
 const closed=useRef(false),read=useRef<AbortController|null>(null),requestBusy=useRef(false);
 const pendingCheck=useRef<{id:number;title:string}|null>(null);
 const loadSources=useCallback(async(force=false)=>{
   if(closed.current||requestBusy.current&&!force)return;
   if(force)read.current?.abort();
   requestBusy.current=true;
   const ctrl=new AbortController();read.current=ctrl;
   try{
     const data=await fetchSources(ctrl.signal);
     if(!ctrl.signal.aborted&&!closed.current){
       setSources(data);const t=Date.now();setNow(t);setReceivedAt(t);setError('');
       const pending=pendingCheck.current;
       if(pending){
         const row=data.find(s=>s.id===pending.id);
         if(!row||!row.refreshing){
           pendingCheck.current=null;
           if(!row)setMessage('That source is no longer available.');
           else if(row.last_fetch_outcome==='success')setMessage(`${pending.title}: check succeeded. ${row.last_added_count===0?'No new entries.':`New entries saved: ${row.last_added_count??0}.`}`);
           else if(row.last_fetch_outcome==='failure')setMessage(`${pending.title}: ${row.last_fetch_failure||'The check failed.'}`);
           else setMessage(`${pending.title}: check did not finish. Try again when the reader is idle.`);
         }
       }
     }
   }catch{if(!ctrl.signal.aborted&&!closed.current)setError('Could not load source health. Check your connection and try again.');}
   finally{if(read.current===ctrl){requestBusy.current=false;read.current=null;}if(!closed.current)setLoading(false);}
 },[]);
 const loadMutes=useCallback(async()=>{try{const data=await fetchMutes();if(!closed.current)setMutes(data);return !closed.current;}catch{if(!closed.current)setMessage('Could not load mute filters.');return false;}},[]);
 useEffect(()=>{
   if(!me?.isAdmin||closed.current)return;
   void loadSources();void loadMutes();
   const clear=()=>{closed.current=true;pendingCheck.current=null;read.current?.abort();setSources([]);setMutes([]);setMessage('');setError('');setQuery('');setTitle('');setAddress('');setCleared(true);};
   window.addEventListener(PRIVATE_CLEARED_EVENT,clear);
   const storage=(e:StorageEvent)=>{if(e.key==='reader.offlineGeneration')clear();};
   window.addEventListener('storage',storage);
   const update=()=>{if(document.visibilityState==='visible'){void loadSources();void loadMutes();}};
   window.addEventListener('focus',update);document.addEventListener('visibilitychange',update);
   return()=>{read.current?.abort();requestBusy.current=false;window.removeEventListener(PRIVATE_CLEARED_EVENT,clear);window.removeEventListener('storage',storage);window.removeEventListener('focus',update);document.removeEventListener('visibilitychange',update);};
 },[me?.isAdmin,loadSources,loadMutes]);
 useEffect(()=>{
   if(!me?.isAdmin||cleared)return;
   const openFromLink=()=>{if(window.location.hash==='#mute-filters'){const panel=document.getElementById('mute-filters');if(panel instanceof HTMLDetailsElement){panel.open=true;panel.scrollIntoView({block:'start',behavior:'instant'});}}};
   openFromLink();window.addEventListener('hashchange',openFromLink);
   return()=>window.removeEventListener('hashchange',openFromLink);
 },[me?.isAdmin,cleared]);
 const refreshBusy=checking!==null||sources.some(s=>s.refresh_busy||s.refreshing);
 useEffect(()=>{
   if(!me?.isAdmin||cleared)return;
   let ticks=0;const timer=setInterval(()=>{if(document.visibilityState==='visible'){setNow(Date.now());if(refreshBusy||++ticks%12===0)void loadSources();}},5000);
   return()=>clearInterval(timer);
 },[me?.isAdmin,cleared,refreshBusy,loadSources]);
 const mutedSource=(id:number)=>mutes.find(m=>m.kind==='source'&&m.value===String(id)&&muteStatus(m,now)==='active');
 const mutedTopic=(source:Source)=>source.type!=='manual'&&mutes.some(m=>m.kind==='section'&&m.value===source.section&&muteStatus(m,now)==='active');
 const notify=(err:unknown,fallback:string)=>{if(!closed.current)setMessage(err instanceof Error?err.message:fallback);};
 const toggleMute=async(id:number,duration:MuteDuration)=>{
   try{const m=mutedSource(id);await(m?updateMute(m.id,{paused:true}):addMute('source',String(id),duration));await loadMutes();}
   catch(e){notify(e,'Could not change muted source.');}
 };
 const submit=async(e:React.FormEvent)=>{
   e.preventDefault();if(!address.trim()||submitting)return;
   setSubmitting(true);setMessage('');
   try{const feed=await findFeed(address);const name=title.trim()||feed.title;await addSource(name,feed.feed_url,feed.type);if(closed.current)return;setTitle('');setAddress('');await loadSources();notify(null,`Added ${name}. Its entries arrive after the next check.`);}
   catch(e){notify(e,'Could not add the source.');}finally{setSubmitting(false);}
 };
 const start=async(source:Source)=>{
   if(refreshBusy||closed.current)return;
   setChecking(source.id);setMessage('');
   try{await refreshSource(source.id);if(closed.current)return;pendingCheck.current={id:source.id,title:source.title};setSources(all=>all.map(s=>({...s,refresh_busy:true,refreshing:s.id===source.id})));notify(null,`Checking ${source.title}. New entries are processed on the normal extraction schedule.`);}
   catch(e){notify(e,'Could not start this feed check.');}
   finally{setChecking(null);await loadSources(true);}
 };
 const visible=sources.filter(s=>sourceMatches(s,filter,query,!!mutedSource(s.id)||mutedTopic(s),now||receivedAt));
 const filters:{key:HealthFilter;label:string;count:number}[]=[
   {key:'all',label:'All sources',count:sources.length},
   {key:'attention',label:'Needs attention',count:sources.filter(s=>needsAttention(sourceHealth(s,now))).length},
   {key:'recent',label:'Recent check',count:sources.filter(s=>sourceHealth(s,now)==='recent').length},
   {key:'never',label:'Not checked',count:sources.filter(s=>sourceHealth(s,now)==='never').length},
   {key:'manual',label:'Manual',count:sources.filter(s=>sourceHealth(s,now)==='manual').length},
   {key:'muted',label:'Muted',count:sources.filter(s=>mutedSource(s.id)||mutedTopic(s)).length},
 ];
 return <main className={styles.page}>
   <header className={styles.heading}><div><h1>Sources</h1><p>Manage your subscriptions and see which feeds need attention.</p></div>{me?.isAdmin&&!cleared&&<button type="button" onClick={()=>void loadSources(true)} className={styles.statusButton}>Refresh status</button>}</header>
   {!me?<p role="status" className={styles.empty}>Checking your signed-in session…</p>:!me.isAdmin||cleared?<p className={styles.empty}>Sign in as the owner to manage sources.</p>:<>
   <section className={styles.overview} aria-label="Feed health">
     <div className={styles.overviewHeader}><h2>Feed health</h2><p>{refreshBusy?'A feed check is running.':receivedAt?`Status updated ${ageLabel(new Date(receivedAt).toISOString(),now).toLowerCase()}.`:'Waiting for status.'}</p></div>
     <div className={styles.filters} role="group" aria-label="Filter sources by health">{filters.map(f=><button key={f.key} type="button" aria-pressed={filter===f.key} onClick={()=>setFilter(f.key)}><span>{f.label}</span><strong>{f.count}</strong></button>)}</div>
     <p className={styles.explainer}>Recent means successful ingestion within two hours, not a new article. Manual imports aren’t fetched.</p>
   </section>
   <div className={styles.tools}>
     <details className={styles.toolPanel} open={sources.length===0&&!loading&&!error?true:undefined}><summary>Add source or import subscriptions</summary>
       <form className={styles.form} onSubmit={submit}>
         <label>Website or feed address<input type="text" inputMode="url" value={address} onChange={e=>setAddress(e.target.value)} required placeholder="stripe.com/blog"/></label>
         <label>Name (optional)<input type="text" maxLength={200} value={title} onChange={e=>setTitle(e.target.value)} placeholder="Use publisher name"/></label>
         <button type="submit" className={styles.primary} disabled={submitting}>{submitting?'Finding feed…':'Add source'}</button>
       </form>
       <div className={styles.opml}><a href={OPML_EXPORT_URL} download>Export subscriptions (OPML)</a><label>Import OPML…<input type="file" accept=".opml,.xml,text/xml,text/x-opml,application/xml" onChange={async e=>{const file=e.target.files?.[0];e.target.value='';if(!file)return;try{if(file.size>2_000_000)throw Error('OPML file is too large (maximum 2 MB).');const {added,skipped}=await importOpml(await file.text());await loadSources();notify(null,`Imported ${added} feeds; ${skipped} already followed.`);}catch(err){notify(err,'Could not import the subscriptions.');}}}/></label></div>
     </details>
     <details id="mute-filters" className={styles.toolPanel}><summary>Mute filters ({mutes.filter(m=>muteStatus(m,now)==='active').length} active)</summary>
       <MuteRules rules={mutes} sources={sources} now={now} onChanged={loadMutes} notify={notify}/>
     </details>
   </div>
   {message&&<p className={styles.message} role="status">{message}</p>}
   {error&&<p className={styles.error} role="alert">{error} <button type="button" onClick={()=>void loadSources(true)}>Retry status</button></p>}
   <section className={styles.subscriptions} aria-label="Subscriptions">
     <div className={styles.listHeading}><div><h2>Subscriptions</h2><p>{visible.length} of {sources.length} sources</p></div><label className={styles.search}><span className={styles.srOnly}>Search sources</span><input type="search" placeholder="Find a publisher or section…" value={query} onChange={e=>setQuery(e.target.value)}/></label></div>
     <datalist id="section-names">{[...new Set([...SECTIONS,...sources.map(s=>s.section).filter(Boolean)])].map(n=><option key={n} value={n}/>)}</datalist>
     {loading?<p role="status" className={styles.empty}>Loading your subscriptions…</p>:sources.length===0&&!error?<div className={styles.empty}><h3>No subscriptions yet</h3><p>Add a publisher above to start your feed.</p></div>:visible.length===0&&!error?<div className={styles.empty}><h3>No matching sources</h3><button type="button" onClick={()=>{setFilter('all');setQuery('');}}>Clear filters</button></div>:bySection(visible).map(({name,items})=><section key={name} aria-label={name}><h3 className={styles.sectionTitle}>{name} <span>{items.length}</span></h3>{items.map(source=><SourceRow key={source.id} source={{...source,refreshing:checking===source.id||source.refreshing}} muted={!!mutedSource(source.id)} topicMuted={mutedTopic(source)} now={now} receivedAt={receivedAt} busy={refreshBusy}
      onRefresh={()=>void start(source)} onMute={duration=>void toggleMute(source.id,duration)} onDelete={async()=>{if(!confirm('Delete this source and all its articles?'))return;try{await deleteSource(source.id);setSources(all=>all.filter(s=>s.id!==source.id));await loadSources(true);}catch(err){notify(err,'Could not delete this source.');}}}
      onSection={async section=>{try{await setSourceSection(source.id,section);setSources(all=>all.map(s=>s.id===source.id?{...s,section}:s));await loadSources(true);return true;}catch(err){notify(err,'Could not change this section.');return false;}}}/>)}</section>)}
   </section>
   </>}
 </main>;
}
