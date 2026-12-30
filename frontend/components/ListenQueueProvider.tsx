'use client';
import {createContext,useCallback,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {getQueue,writeQueue,QUEUE_KEY,parseQueue,type ListenItem} from '@/lib/listen-queue';
import {QUEUE_JOURNAL,acknowledgeQueue,cleanQueue,reconcileQueue,readQueueJournal,writeQueueJournal,fetchQueue,putQueue,sameQueue,unionQueue,QueueAuthError,type QueueJournal,type QueueConflict,type QueueSnapshot} from '@/lib/listen-queue-sync';
import {offlineGeneration} from '@/lib/offline-storage';
import {PRIVATE_CLEARED_EVENT} from '@/lib/reader-audio-focus';

type Status='loading'|'synced'|'syncing'|'local'|'conflict'|'ended';
type Choice='local'|'remote'|'union';
type View={items:ListenItem[];scope:string|null;status:Status;conflict:QueueConflict|null;notice:string;enabled:boolean};
type Controls={update:(fn:(items:ListenItem[])=>ListenItem[])=>void;resolve:(choice:Choice)=>void;retry:()=>void};
const EMPTY:View={items:[],scope:null,status:'loading',conflict:null,notice:'',enabled:false};
const Context=createContext<(View&Controls)|null>(null);
const FALLBACK:View&Controls={...EMPTY,update:()=>{},resolve:()=>{},retry:()=>{}};
export function ListenQueueProvider({children}:{children:ReactNode}){
 const [view,setView]=useState<View>(EMPTY),control=useRef<Controls|null>(null);
 useEffect(()=>{
   // Public pages must not initiate a private queue lookup.
   if(['/about','/privacy','/terms','/drive/callback'].includes(location.pathname))return;
   const store=localStorage,generation=offlineGeneration();
   let live=true,ended=false,verified=false,fetching=false,writing=false;
   let journal=readQueueJournal(store),legacy=getQueue(),conflict:QueueConflict|null=null,notice='';
   let timer:ReturnType<typeof setTimeout>|null=null,request:AbortController|null=null;
   const permitted=()=>live&&!ended&&offlineGeneration()===generation;
   const items=()=>journal?.items??legacy;
   const viewStatus=(status:Status)=>{if(permitted())setView({items:items(),scope:journal?.scope??null,status,conflict,notice,enabled:status!=='loading'&&status!=='conflict'});};
   const cancelTimer=()=>{if(timer!==null)clearTimeout(timer);timer=null;};
   // Prefer the shared browser draft if another tab edited it since our last operation.
   const latest=()=>{if(!journal){legacy=getQueue();return;}const current=readQueueJournal(store);if(current?.scope===journal.scope&&current.revision>=journal.revision&&(current.revision>journal.revision||current.edit!==journal.edit||current.dirty!==journal.dirty))journal=current;};
   const persist=()=>{if(permitted()&&journal&&writeQueueJournal(store,journal)){legacy=[];store.removeItem(QUEUE_KEY);}};
   // Web Locks serialize local-storage mutations across tabs on supported browsers; server revision is always authoritative.
   const locked=async(fn:()=>void)=>{
     let ran=false;
     const perform=()=>{ran=true;if(permitted())fn();};
     try{if(navigator.locks?.request)await navigator.locks.request('reader-listen-queue-v2',perform);else perform();}
     catch{if(!ran)try{perform();}catch{notice='Could not save the local queue.';viewStatus('local');}else{notice='Could not save the local queue.';viewStatus('local');}}
   };
   const invalidate=()=>{ended=true;verified=false;cancelTimer();request?.abort();journal=null;legacy=[];conflict=null;notice='';try{store.removeItem(QUEUE_JOURNAL);store.removeItem(QUEUE_KEY);}catch{}if(live)setView({...EMPTY,status:'ended'});};
   const schedule=()=>{
     cancelTimer();if(!permitted()||!verified||!navigator.onLine||!journal?.dirty||conflict)return;
     timer=setTimeout(()=>{void flush();},300);
   };
   const reportUnavailable=(r:QueueSnapshot)=>{if(r.unavailable>0)notice=`${r.unavailable} queued ${r.unavailable===1?'article is':'articles are'} no longer available.`;};
   const flush=async()=>{
     cancelTimer();
     if(!permitted()||!verified||!navigator.onLine||writing||fetching||conflict)return;
     latest();if(!journal?.dirty)return;
     const sent=journal;writing=true;viewStatus('syncing');
     const abort=new AbortController();request=abort;
     const deadline=setTimeout(()=>abort.abort(),10_000);
     let saved=false;
     try{
       const {accepted,snapshot}=await putQueue(sent,abort.signal);
       if(!permitted())return;
       if(snapshot.scope!==sent.scope){invalidate();return;}
       await locked(()=>{
         latest();if(!journal||journal.scope!==sent.scope)return;
         reportUnavailable(snapshot);
         if(accepted){journal=acknowledgeQueue(journal,sent,snapshot);conflict=null;saved=true;}
         else {const result=reconcileQueue(snapshot,journal,[],crypto.randomUUID());journal=result.journal;conflict=result.conflict;saved=!conflict;}
         persist();viewStatus(conflict?'conflict':journal.dirty?'syncing':'synced');
       });
     }catch(error){if(permitted()){if(error instanceof QueueAuthError)invalidate();else{verified=false;viewStatus('local');}}}
     finally{clearTimeout(deadline);writing=false;if(request===abort)request=null;if(saved&&journal?.dirty&&!conflict)schedule();}
   };
   const refresh=async()=>{
     if(!permitted()||fetching||writing)return;
     if(!navigator.onLine){verified=false;viewStatus(conflict?'conflict':'local');return;}
     fetching=true;const abort=new AbortController();request=abort;
     const deadline=setTimeout(()=>abort.abort(),8000);
     try{
       const remote=await fetchQueue(abort.signal);
       if(!permitted())return;
       await locked(()=>{
         latest();if(!journal){const stored=readQueueJournal(store);if(stored)journal=stored;}
         const result=reconcileQueue(remote,journal,legacy,crypto.randomUUID());
         journal=result.journal;conflict=result.conflict;verified=true;
         if(result.scopeChanged){legacy=[];notice='Listening queue is now for the signed-in account.';}
         reportUnavailable(remote);persist();
         viewStatus(conflict?'conflict':journal.dirty?'syncing':'synced');
       });
     }catch(error){if(permitted()){if(error instanceof QueueAuthError)invalidate();else{verified=false;viewStatus(conflict?'conflict':'local');}}}
     finally{clearTimeout(deadline);fetching=false;if(request===abort)request=null;if(verified&&journal?.dirty&&!conflict)schedule();}
   };
   const update=(fn:(items:ListenItem[])=>ListenItem[])=>{
     if(!permitted()||conflict)return;
     void locked(()=>{
       latest();
       const next=parseQueue(JSON.stringify(fn(items())));
       if(sameQueue(items(),next))return;
       notice='';
       if(journal){journal={...journal,items:next,dirty:true,edit:crypto.randomUUID()};persist();}
       else{legacy=next;writeQueue(next);}
       viewStatus(verified&&navigator.onLine?'syncing':'local');
       if(verified)schedule();else if(navigator.onLine)void refresh();
     });
   };
   const resolve=(choice:Choice)=>{
     if(!permitted()||!journal||!conflict)return;
     const shownEdit=journal.edit,shownRevision=journal.revision,shownConflict=conflict;
     void locked(()=>{
       if(!journal||!conflict)return;
       latest();
       if(journal.edit!==shownEdit||journal.revision!==shownRevision||conflict!==shownConflict){
         conflict=null;notice='The queue changed while you were reviewing. Checking again.';viewStatus('local');void refresh();return;
       }
       const remote=conflict.remote;
       if(choice==='remote'){journal=cleanQueue(remote);conflict=null;persist();viewStatus(verified&&navigator.onLine?'synced':'local');return;}
       const next=choice==='union'?unionQueue(remote.items,journal.items):journal.items;
       if(!next){notice='The combined queue exceeds 100 entries. Choose one list.';viewStatus('conflict');return;}
       journal={scope:remote.scope,revision:remote.revision,items:next,dirty:true,edit:crypto.randomUUID()};
       conflict=null;persist();viewStatus(navigator.onLine?'syncing':'local');if(verified)schedule();else void refresh();
     });
   };
   control.current={update,resolve,retry:()=>{if(journal?.dirty&&verified&&!conflict)void flush();else void refresh();}};
   const storage=(event:StorageEvent)=>{
     if(event.key==='reader.offlineGeneration'){invalidate();return;}
     if(!permitted())return;
     if(event.key===QUEUE_KEY&&!journal){legacy=getQueue();viewStatus('local');if(navigator.onLine)void refresh();return;}
     if(event.key!==QUEUE_JOURNAL)return;
     const incoming=readQueueJournal(store);
     // Never adopt a different scope until the authenticated GET verifies identity.
     if(!journal&&incoming){if(navigator.onLine)void refresh();return;}
     if(journal&&incoming?.scope===journal.scope&&incoming.revision>=journal.revision){journal=incoming;conflict=null;viewStatus(verified?(journal.dirty?'syncing':'synced'):'local');if(journal.dirty){if(verified)schedule();else void refresh();}}
   };
   const online=()=>void refresh();
   const offline=()=>{verified=false;cancelTimer();viewStatus(conflict?'conflict':'local');};
   const visible=()=>{if(document.visibilityState==='visible')void refresh();};
   const hide=()=>{if(journal?.dirty&&verified&&!conflict)void flush();};
   window.addEventListener('storage',storage);window.addEventListener(PRIVATE_CLEARED_EVENT,invalidate);
   window.addEventListener('online',online);window.addEventListener('offline',offline);window.addEventListener('focus',visible);
   window.addEventListener('pagehide',hide);document.addEventListener('visibilitychange',visible);
   const interval=setInterval(visible,30000);
   if(!navigator.onLine)viewStatus('local');else void refresh();
   return()=>{live=false;cancelTimer();request?.abort();clearInterval(interval);control.current=null;
     window.removeEventListener('storage',storage);window.removeEventListener(PRIVATE_CLEARED_EVENT,invalidate);
     window.removeEventListener('online',online);window.removeEventListener('offline',offline);window.removeEventListener('focus',visible);window.removeEventListener('pagehide',hide);document.removeEventListener('visibilitychange',visible);};
 },[]);
 const update=useCallback((fn:(items:ListenItem[])=>ListenItem[])=>control.current?.update(fn),[]);
 const resolve=useCallback((choice:Choice)=>control.current?.resolve(choice),[]);
 const retry=useCallback(()=>control.current?.retry(),[]);
 return <Context.Provider value={{...view,update,resolve,retry}}>{children}</Context.Provider>;
}
export function useListenQueue(){return useContext(Context)??FALLBACK;}
