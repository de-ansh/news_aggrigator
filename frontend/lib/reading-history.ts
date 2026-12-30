export type HistoryItem={id:number;title:string;source:string;markedReadAt:string|null;saved:boolean;wordCount:number|null};
export type HistoryCursor={readAt:string|null;stateId:number};
export type HistoryQuery={q:string;savedOnly:boolean;limit?:number;cursor?:HistoryCursor|null};
export type HistoryPage={items:HistoryItem[];next:HistoryCursor|null};
const API=process.env.NEXT_PUBLIC_API_URL??'http://localhost:4000';
const dateOrNull=(v:unknown)=>v===null||typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const validId=(n:unknown)=>typeof n==='number'&&Number.isSafeInteger(n)&&n>0&&n<=2147483647;
export function parseHistory(value:unknown):HistoryPage{
 const page=value as HistoryPage;
 if(!page||!Array.isArray(page.items)||page.items.length>30||!page.items.every(r=>r&&validId(r.id)&&typeof r.title==='string'&&typeof r.source==='string'&&dateOrNull(r.markedReadAt)&&typeof r.saved==='boolean'&&(r.wordCount===null||Number.isSafeInteger(r.wordCount)&&r.wordCount>=0))
 ||new Set(page.items.map(r=>r.id)).size!==page.items.length
 ||!(page.next===null||page.next&&validId(page.next.stateId)&&dateOrNull(page.next.readAt)))throw Error('Invalid history response');
 return page;
}
export async function fetchReadingHistory(query:HistoryQuery,signal?:AbortSignal):Promise<HistoryPage>{
 const res=await fetch(`${API}/api/reading-history/search`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(query),cache:'no-store',signal});
 if(!res.ok||res.redirected)throw Error('Could not load reading history.');
 return parseHistory(await res.json());
}
export class ReadStateConflict extends Error{}
export async function markHistoryUnread(item:HistoryItem,signal?:AbortSignal):Promise<void>{
 const res=await fetch(`${API}/api/articles/${item.id}/unread`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({expectedReadAt:item.markedReadAt}),cache:'no-store',signal});
 if(res.status===409)throw new ReadStateConflict('This article changed on another device. Refreshing history.');
 if(!res.ok||res.redirected)throw Error('Could not mark the article unread. Try again.');
}
export function appendHistory(old:HistoryItem[],more:HistoryItem[]):HistoryItem[]{
 const seen=new Set(old.map(x=>x.id));
 return [...old,...more.filter(x=>!seen.has(x.id))];
}
const dayKey=(d:Date)=>`${d.getFullYear()}-${d.getMonth()+1}-${d.getDate()}`;
/** Group by the reader's local calendar day, not UTC midnight or a fixed 24-hour daylight-savings assumption. */
export function groupHistory(items:HistoryItem[],now=new Date()):{key:string;label:string;items:HistoryItem[]}[]{
 const today=dayKey(now),yesterday=new Date(now);yesterday.setDate(yesterday.getDate()-1);
 const prior=dayKey(yesterday),groups=new Map<string,{key:string;label:string;items:HistoryItem[]}>();
 for(const item of items){
   const date=item.markedReadAt?new Date(item.markedReadAt):null;
   const valid=date&&Number.isFinite(date.getTime()),key=valid?dayKey(date!):'unknown';
   const label=!valid?'Date unavailable':key===today?'Today':key===prior?'Yesterday':new Intl.DateTimeFormat(undefined,{month:'long',day:'numeric',...(date!.getFullYear()!==now.getFullYear()?{year:'numeric'}:{})}).format(date!);
   if(!groups.has(key))groups.set(key,{key,label,items:[]});
   groups.get(key)!.items.push(item);
 }
 return [...groups.values()];
}
