'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {acknowledgeCursor,bindScope,canResume,fetchArticleProgress,initialPosition,legacyPositions,localCursor,putArticleProgress,readJournal,samePosition,saveCursor,scopedResume,type ArticlePosition,type LocalCursor,type SyncedPosition} from './article-progress';
import {offlineGeneration} from './offline-storage';
import {PRIVATE_CLEARED_EVENT} from './reader-audio-focus';

type SyncStatus='loading'|'saved'|'syncing'|'local'|'conflict';
type Conflict={local:ArticlePosition;remote:SyncedPosition|null};
type Controls={record:(position:ArticlePosition,force?:boolean)=>void;flush:()=>void;resolve:(remote:boolean)=>void};

/** Keep a local journal before writes, then serialize CAS saves. Remote movement never jumps an
 * already-reading device without an explicit choice. A cleared session cannot write local state again. */
export function useArticleProgress({id,enabled,title,source,onRestore}:{id:number;enabled:boolean;title:string;source:string;onRestore:(position:ArticlePosition)=>void}){
  const restore=useRef(onRestore);restore.current=onRestore;
  const controls=useRef<Controls|null>(null);
  const [status,setStatus]=useState<SyncStatus>('loading');
  const [conflict,setConflict]=useState<Conflict|null>(null);
  useEffect(()=>{
    if(!enabled)return;
    const store=localStorage;const generation=offlineGeneration();
    let active=true,cleared=false,ready=false,fetching=false,writing=false,moved=false,restored=false;
    let timer:ReturnType<typeof setTimeout>|null=null;
    const prior=readJournal(store);let scope=prior?.scope??null;
    const cached=scope?localCursor(store,scope,id):null;
    const legacy=legacyPositions(store,300).find(([key])=>key===id)?.[1]??null;
    let position=cached?.position??(legacy!==null?{fraction:legacy,anchor:null,contentHash:null}:initialPosition);
    let revision=cached?.revision??0,dirty=cached?.dirty??false,touchedAt=cached?.touchedAt??Date.now();
    let other:SyncedPosition|null|undefined;
    const permitted=()=>!cleared&&offlineGeneration()===generation;
    const updateStatus=(next:SyncStatus)=>{if(active&&permitted())setStatus(next);};
    const updateConflict=()=>{if(active&&permitted())setConflict(other===undefined?null:{local:position,remote:other});};
    const ownEntry=():LocalCursor=>({id,title,source,position,revision,dirty,touchedAt});
    const stamp=()=>Math.max(Date.now(),touchedAt+1,(scope?localCursor(store,scope,id)?.touchedAt??0:0)+1);
    const persist=()=>{if(scope&&permitted())saveCursor(store,scope,ownEntry());};
    const show=(next:ArticlePosition)=>{if(active&&permitted()){restored=true;restore.current(next);}};
    const clearTimer=()=>{if(timer!==null)clearTimeout(timer);timer=null;};
    setConflict(null);setStatus('loading');
    // Online, verify the authenticated scope before restoring cached reading history. Offline only uses this browser’s local journal.
    if(!navigator.onLine&&canResume(position))show(position);

    const schedule=()=>{
      clearTimer();
      if(!ready||!dirty||!scope||other!==undefined||!active||!permitted())return;
      timer=setTimeout(()=>{void flush();},1200);
    };
    const flush=async()=>{
      clearTimer();
      if(!ready||!scope||!dirty||other!==undefined||writing||!permitted()||!navigator.onLine)return;
      const sent=ownEntry(),sentScope=scope;
      writing=true;updateStatus('syncing');let accepted=false;
      try{
        const response=await putArticleProgress(id,sentScope,sent,AbortSignal.timeout(10000));
        if(!permitted()||response.scope!==sentScope)return;
        if(response.accepted&&response.progress){
          accepted=true;
          acknowledgeCursor(store,sentScope,sent,response.progress);
          if(active&&scope===sentScope){
            revision=response.progress.revision;
            dirty=!(touchedAt===sent.touchedAt&&samePosition(position,sent.position));
            if(!dirty)touchedAt=Math.max(touchedAt,Date.parse(response.progress.updatedAt));
            if(dirty)persist(); // acknowledgeCursor already kept a newer movement from a second tab
            updateStatus(dirty?'syncing':'saved');
          }
        }else if(!response.accepted&&active&&scope===sentScope){
          other=response.progress;persist();updateStatus('conflict');updateConflict();
        }
      }catch{updateStatus('local');}
      finally{writing=false;if(accepted&&dirty)schedule();}
    };

    const initialize=async(initial:boolean)=>{
      if(fetching||writing||!active||!permitted())return;
      fetching=true;
      try{
        const response=await fetchArticleProgress(id,AbortSignal.timeout(5000));
        if(!active||!permitted())return;
        const oldScope=scope,changedScope=oldScope!==null&&oldScope!==response.scope;
        if(!bindScope(store,response.scope))return;
        scope=response.scope;
        const remote=response.progress,remoteRev=remote?.revision??0;
        if(changedScope){
          // Prior account's journal/legacy positions were cleared before considering any server data.
          position=remote??initialPosition;revision=remoteRev;dirty=false;other=undefined;
          touchedAt=Date.now();show(position);
        }else if(initial){
          if(moved){
            // A slow initial fetch must not silently overwrite either this device or a newer server cursor.
            if(remote&&revision!==remoteRev&&!samePosition(position,remote)){other=remote;dirty=true;}
            else{revision=remoteRev;if(remote&&samePosition(position,remote)){dirty=false;touchedAt=Math.max(touchedAt,Date.parse(remote.updatedAt));}else dirty=true;}
          }else{
            const local=localCursor(store,scope,id);
            const resolved=scopedResume(remote,local,legacy);
            const before=position;position=resolved.position;revision=resolved.revision;dirty=resolved.dirty;other=resolved.conflict;
            touchedAt=dirty?(local?.touchedAt??stamp()):Math.max(touchedAt,local?.touchedAt??0,remote?Date.parse(remote.updatedAt):Date.now());
            if(!samePosition(before,position)||(!restored&&canResume(position)))show(position);
          }
        }else if(remoteRev!==revision){
          if(remote&&samePosition(position,remote)){revision=remoteRev;dirty=false;other=undefined;touchedAt=Math.max(touchedAt,Date.parse(remote.updatedAt));}
          else other=remote; // even clean local cursor: offer a choice rather than jump while reading
        }
        ready=true;persist();updateConflict();updateStatus(other!==undefined?'conflict':dirty?'syncing':'saved');
        if(dirty&&other===undefined)schedule();
      }catch{ready=true;if(!moved&&!restored&&canResume(position))show(position);updateStatus('local');}
      finally{fetching=false;}
    };
    const resumeNetwork=()=>{
      if(!active||!permitted()||!navigator.onLine)return;
      if(!scope||!ready)void initialize(true);
      else if(dirty&&other===undefined)void flush();
      else if(!dirty&&other===undefined)void initialize(false);
    };
    const record=(next:ArticlePosition,force=false)=>{
      if(!active||!permitted())return;
      if(!force&&samePosition(next,position))return;
      position=next;moved=true;dirty=true;touchedAt=stamp();persist();updateConflict();
      updateStatus(other!==undefined?'conflict':navigator.onLine&&scope?'syncing':'local');
      if(force)void flush();else schedule();
    };
    const resolve=(useRemote:boolean)=>{
      if(other===undefined||!scope||!permitted())return;
      const remote=other;other=undefined;revision=remote?.revision??0;
      if(useRemote){position=remote??initialPosition;dirty=false;touchedAt=stamp();show(position);}
      else{dirty=true;touchedAt=stamp();}
      persist();updateConflict();updateStatus(dirty?'syncing':'saved');if(dirty)void flush();
    };
    controls.current={record,flush:()=>{void flush();},resolve};
    const endSession=()=>{cleared=true;clearTimer();};
    window.addEventListener('online',resumeNetwork);window.addEventListener('focus',resumeNetwork);window.addEventListener(PRIVATE_CLEARED_EVENT,endSession);
    void initialize(true);
    return()=>{
      clearTimer();window.removeEventListener('online',resumeNetwork);window.removeEventListener('focus',resumeNetwork);window.removeEventListener(PRIVATE_CLEARED_EVENT,endSession);
      // Issue the last small keepalive only if still authorized. The journal is already durable even if the tab dies.
      if(!cleared)void flush();active=false;controls.current=null;
    };
  },[id,enabled,title,source]);
  return {status,conflict,record:useCallback((p:ArticlePosition,force=false)=>controls.current?.record(p,force),[]),flush:useCallback(()=>controls.current?.flush(),[]),resolve:useCallback((remote:boolean)=>controls.current?.resolve(remote),[])};
}
