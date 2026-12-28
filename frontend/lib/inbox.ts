export type InboxItem = { id:number; title:string; sourceId:number; source:string; published:string; read:boolean; saved:boolean; full:boolean; words:number|null; topic:string; score:number; reasons:string[] };
export type InboxGroup = { article:InboxItem; alternatives:{article:InboxItem;reason:string}[] };
export type Inbox = { groups:InboxGroup[]; brief:number[]; sources:{id:number;title:string}[]; count:number; limited:boolean; window:number };
export const topics = ['AI & ML','Engineering','Design','Business','Science','Other'];
export function filterTopic(groups:InboxGroup[],topic:string) {
  if(!topic)return groups;
  return groups.flatMap(group=>{
    const items = [{article:group.article,reason:'Similar title'},...group.alternatives].filter(x=>x.article.topic===topic);
    return items.length?[{article:items[0].article,alternatives:items.slice(1).map(x=>items[0].article.id===group.article.id?x:{...x,reason:'Grouped with another story'})}]:[];
  });
}
export async function fetchInbox(state:string,source:string,signal:AbortSignal):Promise<Inbox> {
  const params=new URLSearchParams({state}); if(source)params.set('source',source);
  const res=await fetch(`${process.env.NEXT_PUBLIC_API_URL??'http://localhost:4000'}/api/reading-inbox?${params}`,{cache:'no-store',signal});
  if(!res.ok)throw new Error('Could not load the reading inbox.');
  return res.json();
}
