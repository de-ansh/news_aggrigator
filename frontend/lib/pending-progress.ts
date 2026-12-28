export type ProgressBody = { position: string; percent: number; finished?: boolean; clientUpdatedAt: string };
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;
const PREFIX = 'reader.pendingProgress.';

export function readPendingProgress(store:Store,bookId:number):ProgressBody|null {
  try{
    const p=JSON.parse(store.getItem(PREFIX+bookId)??'null');
    if(p&&typeof p.position==='string'&&p.position.length>0&&p.position.length<=10000&&
       typeof p.percent==='number'&&Number.isFinite(p.percent)&&p.percent>=0&&p.percent<=1&&
       typeof p.clientUpdatedAt==='string'&&Number.isFinite(Date.parse(p.clientUpdatedAt)))return p;
  }catch{}
  return null;
}

/** Journal immediately, not after a failed network request: Android may discard the page mid-request. */
export function queueProgress(store: Store, bookId: number, body: ProgressBody): void {
  const prior=readPendingProgress(store,bookId);
  if(prior&&Date.parse(prior.clientUpdatedAt)>Date.parse(body.clientUpdatedAt))return;
  try{store.setItem(PREFIX+bookId,JSON.stringify(body));}catch{}
}

export function acknowledgeProgress(store:Store,bookId:number,body:ProgressBody):void {
  try{if(store.getItem(PREFIX+bookId)===JSON.stringify(body))store.removeItem(PREFIX+bookId);}catch{}
}

export function clearBookPending(store:Store,bookId:number):void {
  try{store.removeItem(PREFIX+bookId);}catch{}
}

/** Recover the local movement only when newer than the server, including after process death. */
export function newerLocalProgress(local:ProgressBody|null, server:{updatedAt:string}|null):ProgressBody|null {
  if(!local)return null;
  return !server||Date.parse(local.clientUpdatedAt)>Date.parse(server.updatedAt)?local:null;
}

/** Send queued movements with the original timestamp; the server strictly orders saves. */
export async function sendPending(store: Store, send: (bookId: number, body: ProgressBody) => Promise<boolean>): Promise<void> {
  const keys: string[] = [];
  for (let i = 0; i < store.length; i++) {
    const k = store.key(i);
    if (k?.startsWith(PREFIX)) keys.push(k);
  }
  for (const k of keys) {
    const id=Number(k.slice(PREFIX.length));
    const body=readPendingProgress(store,id);
    if(!body)continue;
    const ok=await send(id,body).catch(()=>false);
    if(ok)acknowledgeProgress(store,id,body);
  }
}

export function clearPending(store: Store): void {
  for (let i = store.length - 1; i >= 0; i--) {
    const k = store.key(i);
    if (k?.startsWith(PREFIX)) store.removeItem(k);
  }
}
