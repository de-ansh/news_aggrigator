/** Private browser-local cursor journal; the server orders changes with an atomic revision. */
export type ArticlePosition={fraction:number;anchor:number|null;contentHash:string|null};
export type SyncedPosition=ArticlePosition&{revision:number;updatedAt:string};
export type ResumeArticle=SyncedPosition&{id:number;title:string;source:string;local?:boolean};
export type LocalCursor={id:number;title:string;source:string;position:ArticlePosition;revision:number;dirty:boolean;touchedAt:number};
export type CursorJournal={scope:string;entries:LocalCursor[]};
type Store=Pick<Storage,'getItem'|'setItem'|'removeItem'>;
export const JOURNAL_KEY='reader.articleProgress.v1';
export const LEGACY_KEY='reader.article.positions';
const MAX_ENTRIES=300;
const HASH=/^[a-f0-9]{64}$/;
export const initialPosition:ArticlePosition={fraction:0,anchor:null,contentHash:null};
export const canResume=(p:ArticlePosition)=>p.fraction>.03&&p.fraction<.97;
export const plainPosition=(p:ArticlePosition):ArticlePosition=>({fraction:p.fraction,anchor:p.anchor,contentHash:p.contentHash});
export const samePosition=(a:ArticlePosition,b:ArticlePosition)=>a.fraction===b.fraction&&a.anchor===b.anchor&&a.contentHash===b.contentHash;

function position(v:unknown):v is ArticlePosition{
  if(!v||typeof v!=='object')return false;
  const p=v as ArticlePosition;
  return Number.isFinite(p.fraction)&&p.fraction>=0&&p.fraction<=1&&((p.anchor===null&&p.contentHash===null)||
    (Number.isInteger(p.anchor)&&p.anchor!>=0&&p.anchor!<=4000000&&typeof p.contentHash==='string'&&HASH.test(p.contentHash)));
}
export function isSyncedPosition(v:unknown):v is SyncedPosition{
  if(!position(v))return false;
  const p=v as SyncedPosition;
  return Number.isSafeInteger(p.revision)&&p.revision>0&&typeof p.updatedAt==='string'&&Number.isFinite(Date.parse(p.updatedAt));
}
export function readJournal(store:Store):CursorJournal|null{
  try{
    const value=JSON.parse(store.getItem(JOURNAL_KEY)??'null');
    if(!value||typeof value.scope!=='string'||!HASH.test(value.scope)||!Array.isArray(value.entries))return null;
    const entries=value.entries.filter((e:LocalCursor)=>e&&Number.isSafeInteger(e.id)&&e.id>0&&typeof e.title==='string'&&e.title.length<=300&&typeof e.source==='string'&&e.source.length<=200&&position(e.position)&&Number.isSafeInteger(e.revision)&&e.revision>=0&&typeof e.dirty==='boolean'&&Number.isFinite(e.touchedAt)).slice(-MAX_ENTRIES);
    return {scope:value.scope,entries};
  }catch{return null;}
}
function write(store:Store,journal:CursorJournal){try{store.setItem(JOURNAL_KEY,JSON.stringify(journal));}catch{/* local storage may be unavailable */}}
/** Never adopt a prior account's reading history when the authenticated scope changes. */
export function bindScope(store:Store,scope:string):boolean{
  if(!HASH.test(scope))return false;
  const journal=readJournal(store);
  if(journal?.scope===scope)return true;
  if(journal){try{store.removeItem(LEGACY_KEY);}catch{}}
  write(store,{scope,entries:[]});return true;
}
export function localCursor(store:Store,scope:string,id:number):LocalCursor|null{
  const j=readJournal(store);
  return j?.scope===scope?j.entries.find(e=>e.id===id)??null:null;
}
export function saveCursor(store:Store,scope:string,cursor:LocalCursor):boolean{
  const j=readJournal(store);if(j?.scope!==scope)return false;
  const current=j.entries.find(e=>e.id===cursor.id);
  if(current&&current.touchedAt>cursor.touchedAt)return false;
  const trimmed={...cursor,position:plainPosition(cursor.position),title:cursor.title.slice(0,300),source:cursor.source.slice(0,200)};
  write(store,{scope,entries:[...j.entries.filter(e=>e.id!==cursor.id),trimmed].slice(-MAX_ENTRIES)});return true;
}
export function dropCursor(store:Store,scope:string,id:number){const j=readJournal(store);if(j?.scope===scope)write(store,{scope,entries:j.entries.filter(e=>e.id!==id)});}
/** A late acknowledgement updates revision but never drops newer local movement. */
export function acknowledgeCursor(store:Store,scope:string,sent:LocalCursor,remote:SyncedPosition):void{
  const current=localCursor(store,scope,sent.id);
  if(!current||current.revision!==sent.revision)return;
  if(current.touchedAt===sent.touchedAt&&samePosition(current.position,sent.position)){
    saveCursor(store,scope,{...current,position:plainPosition(remote),revision:remote.revision,dirty:false,touchedAt:Math.max(current.touchedAt,Date.parse(remote.updatedAt))});
  }else{saveCursor(store,scope,{...current,revision:remote.revision,dirty:true});}
}
export function legacyPositions(store:Store,limit=4):[number,number][]{
  try{const p=JSON.parse(store.getItem(LEGACY_KEY)??'[]');return Array.isArray(p)?p.filter((x:unknown)=>Array.isArray(x)&&Number.isSafeInteger(x[0])&&x[0]>0&&typeof x[1]==='number'&&x[1]>.03&&x[1]<.97).slice(-limit).reverse():[];}catch{return[];}
}
export function scopedResume(remote:SyncedPosition|null,local:LocalCursor|null,legacy:number|null):{position:ArticlePosition;revision:number;dirty:boolean;conflict:SyncedPosition|null|undefined}{
  const rev=remote?.revision??0;
  if(local?.dirty){
    if(remote&&samePosition(local.position,remote))return {position:plainPosition(remote),revision:rev,dirty:false,conflict:undefined};
    return {position:local.position,revision:local.revision,dirty:true,conflict:local.revision===rev?undefined:remote};
  }
  if(remote)return {position:plainPosition(remote),revision:rev,dirty:false,conflict:undefined};
  if(local&&canResume(local.position))return {position:local.position,revision:0,dirty:false,conflict:undefined};
  if(legacy!==null&&legacy>.03&&legacy<.97)return {position:{fraction:legacy,anchor:null,contentHash:null},revision:0,dirty:true,conflict:undefined};
  return {position:initialPosition,revision:0,dirty:false,conflict:undefined};
}

const API=process.env.NEXT_PUBLIC_API_URL??'http://localhost:4000';
export type ProgressResponse={scope:string;progress:SyncedPosition|null};
const parseResponse=(value:unknown):ProgressResponse=>{
  const data=value as ProgressResponse;
  if(!data||typeof data.scope!=='string'||!HASH.test(data.scope)||!(data.progress===null||isSyncedPosition(data.progress)))throw Error('Invalid reading progress');
  return data;
};
export async function fetchArticleProgress(id:number,signal?:AbortSignal):Promise<ProgressResponse>{
  const res=await fetch(`${API}/api/articles/${id}/progress`,{cache:'no-store',signal});if(!res.ok)throw Error('Reading progress unavailable');return parseResponse(await res.json());
}
export async function putArticleProgress(id:number,scope:string,entry:LocalCursor,signal?:AbortSignal):Promise<ProgressResponse&{accepted:boolean}>{
  const {fraction,anchor,contentHash}=entry.position;
  const res=await fetch(`${API}/api/articles/${id}/progress`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({scope,expectedRevision:entry.revision,fraction,anchor,contentHash}),cache:'no-store',keepalive:true,signal});
  if(!res.ok&&res.status!==409)throw Error('Reading progress unavailable');
  return {...parseResponse(await res.json()),accepted:res.ok};
}
export async function fetchResumeArticles(signal?:AbortSignal):Promise<{scope:string;items:ResumeArticle[]}>{
  const res=await fetch(`${API}/api/reading-progress`,{cache:'no-store',signal});if(!res.ok)throw Error('Reading progress unavailable');
  const data=await res.json();if(!data||typeof data.scope!=='string'||!HASH.test(data.scope)||!Array.isArray(data.items))throw Error('Invalid reading progress');
  const items=data.items.filter((x:ResumeArticle)=>x&&Number.isSafeInteger(x.id)&&x.id>0&&typeof x.title==='string'&&typeof x.source==='string'&&isSyncedPosition(x)).slice(0,8);
  return {scope:data.scope,items};
}
