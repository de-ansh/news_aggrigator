'use client';
import {useEffect,useRef,useState} from 'react';
import {fetchMarks,type Mark} from './api';
import {isMarkFragment,markIdFromFragment} from './vault-visit';
import {offlineGeneration} from './offline-storage';
import {PRIVATE_CLEARED_EVENT} from './reader-audio-focus';

export type VisitStatus='loading'|'found'|'missing'|'changed'|'error';
type Visit={owner:string;hash:string;active:boolean;mark:Mark|null;status:VisitStatus};
/** Resolve only through the existing authenticated, document-scoped marks endpoint.
 * A deleted or another account's mark has the same unavailable result. No offline fallback for this lookup. */
export function useVaultVisit(owner:string){
  const [visit,setVisit]=useState<Visit|null>(null);
  const [attempt,setAttempt]=useState(0);
  const blocked=useRef(false);
  const [request,setRequest]=useState<{owner:string;hash:string}|null>(null);
  useEffect(()=>{
    const read=()=>setRequest(previous=>{
      const hash=location.hash;
      // Removing the fragment within a visit must not silently enable progress writes.
      if(previous?.owner===owner&&isMarkFragment(previous.hash)&&!isMarkFragment(hash))return previous;
      return previous?.owner===owner&&previous.hash===hash?previous:{owner,hash};
    });
    read();window.addEventListener('hashchange',read);window.addEventListener('popstate',read);
    return()=>{window.removeEventListener('hashchange',read);window.removeEventListener('popstate',read);};
  },[owner]);
  useEffect(()=>{
    if(request?.owner!==owner)return;
    let live=true;const generation=offlineGeneration();
    const hash=request.hash,active=isMarkFragment(hash),id=markIdFromFragment(hash);
    const update=(mark:Mark|null,status:VisitStatus)=>{if(live&&!blocked.current&&offlineGeneration()===generation)setVisit({owner,hash,active,mark,status});};
    const clear=()=>{blocked.current=true;setVisit({owner,hash,active,mark:null,status:'missing'});};
    window.addEventListener(PRIVATE_CLEARED_EVENT,clear);
    const storage=(e:StorageEvent)=>{if(e.key==='reader.offlineGeneration')clear();};
    window.addEventListener('storage',storage);
    if(blocked.current)clear();
    else if(!active)update(null,'missing');
    else if(id===null)update(null,'missing');
    else {
      update(null,'loading');
      fetchMarks(owner,true).then(marks=>{
        const mark=marks.find(m=>m.id===id);
        update(mark??null,mark?'loading':'missing');
      }).catch(()=>update(null,'error'));
    }
    return()=>{live=false;window.removeEventListener(PRIVATE_CLEARED_EVENT,clear);window.removeEventListener('storage',storage);};
  },[owner,attempt,request]);
  const current=visit?.owner===owner&&request?.owner===owner&&visit.hash===request.hash?visit:null;
  return {ready:current!==null,active:request?.owner===owner&&isMarkFragment(request.hash),mark:current?.mark??null,status:current?.status??'loading' as VisitStatus,
    report:(status:VisitStatus)=>setVisit(v=>v?.owner===owner&&v.mark===current?.mark&&!!v.mark&&!blocked.current?{...v,status}:v),
    retry:()=>setAttempt(n=>n+1)};
}
