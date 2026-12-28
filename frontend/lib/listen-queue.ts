export const QUEUE_KEY='reader.listen.queue';
export type ListenItem={id:number;title:string;source:string};
export const MAX_QUEUE=100;

export function parseQueue(raw:string|null):ListenItem[]{
  try{
    const list=JSON.parse(raw??'[]');
    if(!Array.isArray(list))return [];
    const seen=new Set<number>();
    const items:ListenItem[]=[];
    for(const x of list){
      if(!x||!Number.isSafeInteger(x.id)||x.id<=0||seen.has(x.id)||typeof x.title!=='string'||typeof x.source!=='string')continue;
      seen.add(x.id);items.push({id:x.id,title:x.title.slice(0,500),source:x.source.slice(0,200)});
      if(items.length===MAX_QUEUE)break;
    }
    return items;
  }catch{return [];}
}
export function appendQueue(items:ListenItem[],item:ListenItem):ListenItem[]{
  return items.some(x=>x.id===item.id)||items.length>=MAX_QUEUE?items:[...items,item];
}
export function moveQueue(items:ListenItem[],id:number,delta:-1|1):ListenItem[]{
  const i=items.findIndex(x=>x.id===id),next=i+delta;
  if(i<0||next<0||next>=items.length)return items;
  const copy=[...items];[copy[i],copy[next]]=[copy[next],copy[i]];return copy;
}
export function removeQueue(items:ListenItem[],id:number){return items.filter(x=>x.id!==id);}
export function getQueue(){try{return parseQueue(localStorage.getItem(QUEUE_KEY));}catch{return [];}}
export function writeQueue(items:ListenItem[]){
  try{localStorage.setItem(QUEUE_KEY,JSON.stringify(items));window.dispatchEvent(new Event('reader-queue-change'));}catch{}
}
export function clearListenQueue(){try{localStorage.removeItem(QUEUE_KEY);window.dispatchEvent(new Event('reader-queue-change'));}catch{}}
