import {MAX_QUEUE,parseQueue,type ListenItem} from './listen-queue.ts';
export const QUEUE_JOURNAL='reader.listen.queue.v2';
export type QueueSnapshot={scope:string;revision:number;items:ListenItem[];unavailable:number};
export type QueueJournal={scope:string;revision:number;items:ListenItem[];dirty:boolean;edit:string;legacy?:boolean};
export type QueueConflict={remote:QueueSnapshot;legacy:boolean};
type StorageLike=Pick<Storage,'getItem'|'setItem'|'removeItem'>;
const validScope=(s:unknown):s is string=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const validRev=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0&&n<=2147483647;
export const sameQueue=(a:ListenItem[],b:ListenItem[])=>a.length===b.length&&a.every((x,i)=>x.id===b[i].id);
const itemsOf=(x:unknown):ListenItem[]|null=>{
 if(!Array.isArray(x)||x.length>MAX_QUEUE)return null;
 const items=parseQueue(JSON.stringify(x));return items.length===x.length?items:null;
};
export function parseQueueSnapshot(value:unknown):QueueSnapshot{
 const s=value as QueueSnapshot;
 if(!s||!validScope(s.scope)||!validRev(s.revision)||!Number.isInteger(s.unavailable)||s.unavailable<0||s.unavailable>MAX_QUEUE)throw Error('Invalid listening queue response');
 const items=itemsOf(s.items);if(!items)throw Error('Invalid listening queue response');
 return {...s,items};
}
export function readQueueJournal(store:StorageLike):QueueJournal|null{
 try{const j=JSON.parse(store.getItem(QUEUE_JOURNAL)??'null') as QueueJournal;
   if(!j||!validScope(j.scope)||!validRev(j.revision)||typeof j.dirty!=='boolean'||typeof j.edit!=='string'||j.edit.length>64)return null;
   const items=itemsOf(j.items);return items?{scope:j.scope,revision:j.revision,items,dirty:j.dirty,edit:j.edit,legacy:j.legacy===true}:null;
 }catch{return null;}
}
export function writeQueueJournal(store:StorageLike,journal:QueueJournal):boolean{
 try{store.setItem(QUEUE_JOURNAL,JSON.stringify(journal));return true;}catch{return false;}
}
export const cleanQueue=(s:QueueSnapshot):QueueJournal=>({scope:s.scope,revision:s.revision,items:s.items,dirty:false,edit:''});
/** Preserve a dirty draft against a newer server revision instead of silently replacing either device.
 * An old unscoped list is imported only if the server never had a queue; otherwise the reader chooses. */
export function reconcileQueue(remote:QueueSnapshot,local:QueueJournal|null,legacy:ListenItem[],edit:string):{journal:QueueJournal;conflict:QueueConflict|null;stale?:boolean;scopeChanged?:boolean}{
 if(local&&local.scope!==remote.scope)return {journal:cleanQueue(remote),conflict:null,scopeChanged:true};
 if(local&&remote.revision<local.revision)return {journal:local,conflict:{remote,legacy:false},stale:true};
 if(local){
   if(sameQueue(local.items,remote.items))return {journal:cleanQueue(remote),conflict:null};
   if(local.dirty){
     return {journal:local,conflict:local.revision===remote.revision?null:{remote,legacy:!!local.legacy}};
   }
   return {journal:cleanQueue(remote),conflict:null};
 }
 if(legacy.length&&!sameQueue(legacy,remote.items)){
   const journal:QueueJournal={scope:remote.scope,revision:0,items:legacy,dirty:true,edit,legacy:true};
   return {journal,conflict:remote.revision===0?null:{remote,legacy:true}};
 }
 return {journal:cleanQueue(remote),conflict:null};
}
/** A late acknowledgement cannot discard a newer local edit or roll back a revision already acknowledged by another tab. */
export function acknowledgeQueue(current:QueueJournal,sent:QueueJournal,remote:QueueSnapshot):QueueJournal{
 if(current.scope!==remote.scope||current.revision>remote.revision)return current;
 if(current.edit===sent.edit||sameQueue(current.items,remote.items))return cleanQueue(remote);
 if(current.dirty&&current.revision===sent.revision)return {...current,revision:remote.revision,legacy:false};
 return current;
}
export function unionQueue(remote:ListenItem[],local:ListenItem[]):ListenItem[]|null{
 const ids=new Set(remote.map(x=>x.id));const items=[...remote,...local.filter(x=>!ids.has(x.id))];
 return items.length<=MAX_QUEUE?items:null;
}
export class QueueAuthError extends Error{}
const API=process.env.NEXT_PUBLIC_API_URL??'http://localhost:4000';
async function parseResponse(res:Response){
 if(res.status===401||res.status===403||res.redirected)throw new QueueAuthError('Sign in again.');
 if(!res.ok&&res.status!==409)throw Error('Listening queue unavailable');
 return parseQueueSnapshot(await res.json());
}
export async function fetchQueue(signal:AbortSignal):Promise<QueueSnapshot>{
 return parseResponse(await fetch(`${API}/api/listen-queue`,{cache:'no-store',signal}));
}
export async function putQueue(j:QueueJournal,signal:AbortSignal):Promise<{accepted:boolean;snapshot:QueueSnapshot}>{
 const res=await fetch(`${API}/api/listen-queue`,{method:'PUT',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({scope:j.scope,expectedRevision:j.revision,ids:j.items.map(x=>x.id)}),signal,keepalive:true});
 return {accepted:res.ok,snapshot:await parseResponse(res)};
}
