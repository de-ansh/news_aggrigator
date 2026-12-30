"use client";
import { useState } from 'react';
import { addMute, removeMute, updateMute, type Mute, type MuteDuration, type Source } from '@/lib/api';
import { MUTE_DURATIONS, muteLabel, muteStatus } from '@/lib/mute-rules';
import styles from './MuteRules.module.css';

function RuleRow({rule,sources,now,run,busy}:{rule:Mute;sources:Source[];now:number;run:(work:()=>Promise<unknown>,message:string)=>Promise<boolean>;busy:boolean}) {
  const [duration,setDuration]=useState<MuteDuration>('week');
  const status=muteStatus(rule,now),label=muteLabel(rule,sources);
  const kind=rule.kind==='word'?'Title phrase':rule.kind==='source'?'Publisher':'Topic section';
  return <li className={styles.rule}>
    <div className={styles.identity}>
      <strong>{label}</strong>
      <p>{kind} · <span>{status==='active'?'Active':status==='paused'?'Paused':'Expired'}</span></p>
      {rule.expiresAt&&<p>{status==='expired'?'Ended ':'Ends '}<time dateTime={rule.expiresAt}>{new Date(rule.expiresAt).toLocaleString([], {dateStyle:'medium',timeStyle:'short'})}</time></p>}
      {!rule.expiresAt&&<p>No expiry</p>}
    </div>
    <div className={styles.actions}>
      {status!=='expired'&&<button type="button" disabled={busy} aria-label={`${status==='active'?'Pause':'Resume'} mute for ${label}`} onClick={()=>void run(()=>updateMute(rule.id,{paused:status==='active'}),status==='active'?'Filter paused.':'Filter resumed.')}>{status==='active'?'Pause':'Resume'}</button>}
      <button type="button" disabled={busy} aria-label={`Remove mute for ${label}`} onClick={()=>void run(()=>removeMute(rule.id),'Filter removed.')}>Remove</button>
      <details className={styles.renew}>
        <summary>{status==='expired'?'Reactivate':'Change duration'}</summary>
        <div className={styles.renewFields}><label>Duration<select value={duration} aria-label={`New duration for ${label}`} onChange={e=>setDuration(e.target.value as MuteDuration)}>{MUTE_DURATIONS.map(([value,text])=><option key={value} value={value}>{text}</option>)}</select></label><button type="button" disabled={busy} onClick={()=>void run(()=>updateMute(rule.id,{duration}),'Filter duration updated.')}>{status==='active'?'Apply':'Activate'}</button></div>
      </details>
    </div>
  </li>;
}

export default function MuteRules({rules,sources,now,onChanged,notify}:{rules:Mute[];sources:Source[];now:number;onChanged:()=>Promise<boolean>;notify:(error:unknown,message:string)=>void}) {
  const [kind,setKind]=useState<Mute['kind']>('word'),[value,setValue]=useState(''),[duration,setDuration]=useState<MuteDuration>('week');
  const [busy,setBusy]=useState(false);
  const feeds=sources.filter(s=>s.type!=='manual'),sections=[...new Set(feeds.map(s=>s.section).filter(Boolean))].sort();
  const run=async(work:()=>Promise<unknown>,message:string)=>{if(busy)return false;setBusy(true);try{await work();const refreshed=await onChanged();notify(null,refreshed?message:`${message} Refresh this page to see the current filters.`);return true;}catch(error){notify(error,'Could not update the filter.');return false;}finally{setBusy(false);}};
  const active=rules.filter(r=>muteStatus(r,now)==='active').length;
  return <section className={styles.panel} aria-label="Mute filters">
    <p className={styles.intro}>Quiet your automatic feeds, grouped view, inbox and daily edition. Nothing is deleted or marked as read; saved items, explicit imports, search and direct article links remain available.</p>
    <form className={styles.form} onSubmit={async e=>{e.preventDefault();if(!value.trim())return;if(await run(()=>addMute(kind,value,duration),'Filter added.'))setValue('');}}>
      <label>Filter by<select aria-label="Filter by" value={kind} onChange={e=>{setKind(e.target.value as Mute['kind']);setValue('');}}><option value="word">Keyword or phrase in title</option><option value="source">Publisher / source</option><option value="section">Topic section</option></select></label>
      {kind==='word'?<label>Title contains<input aria-label="Word to mute" placeholder="e.g. crypto prices" maxLength={100} value={value} required onChange={e=>setValue(e.target.value)}/></label>:kind==='source'?<label>Publisher<select aria-label="Publisher to mute" value={value} required onChange={e=>setValue(e.target.value)}><option value="">Choose a publisher…</option>{feeds.map(s=><option key={s.id} value={s.id}>{s.title}</option>)}</select></label>:<label>Topic section<select aria-label="Topic section to mute" value={value} required onChange={e=>setValue(e.target.value)}><option value="">Choose a section…</option>{sections.map(s=><option key={s}>{s}</option>)}</select></label>}
      <label>Duration<select aria-label="Mute duration" value={duration} onChange={e=>setDuration(e.target.value as MuteDuration)}>{MUTE_DURATIONS.map(([key,text])=><option key={key} value={key}>{text}</option>)}</select></label>
      <button type="submit" disabled={busy||!value.trim()}>Mute</button>
    </form>
    <div className={styles.listHeading}><h3>Your filters</h3><span>{active} active · {rules.length} total</span></div>
    {rules.length?<ul className={styles.rules}>{rules.map(rule=><RuleRow key={rule.id} {...{rule,sources,now,run,busy}}/>)}</ul>:<p className={styles.empty}>No filters yet. Start with a topic or publisher that adds noise.</p>}
  </section>;
}
