/** Session-local context for the shared Articles / Daily Edition list. No arbitrary URLs. */
export const FEED_RETURN_KEY='reader.feed.return';
type FeedContext={edition:boolean;filter:'all'|'unread'|'starred';section:string;query:string;ids:number[]};

export function feedReturn(raw:string|null,list:unknown,id:number):{href:string;label:string}{
  const fallback={href:'/',label:'Articles'};
  try{
    const value=JSON.parse(raw??'null') as FeedContext|null;
    if(!value||!Array.isArray(value.ids)||!Array.isArray(list)||value.ids.length!==list.length||
      !value.ids.every((n,i)=>Number.isSafeInteger(n)&&n===list[i])||!value.ids.includes(id))return fallback;
    const section=typeof value.section==='string'?value.section.slice(0,40):'';
    const query=typeof value.query==='string'?value.query.slice(0,120):'';
    const params=new URLSearchParams();
    if(value.edition!==true){
      if(value.filter==='unread'||value.filter==='starred')params.set('filter',value.filter);
      if(section&&value.filter!=='starred')params.set('section',section);
    }
    if(query)params.set('q',query);
    return {href:(value.edition===true?'/edition':'/')+(params.size?'?'+params.toString():''),label:value.edition===true?'Daily edition':'Articles'};
  }catch{return fallback;}
}

/** The home address for this list, keeping unrelated parameters (such as a search). */
export function feedAddress(current:string,{filter,section,source}:{filter:'all'|'unread'|'starred';section:string;source:number|null}):string{
  const params=new URLSearchParams(current);
  for(const key of ['filter','section','source'])params.delete(key);
  if(filter!=='all')params.set('filter',filter);
  if(filter!=='starred'&&section){
    params.set('section',section.slice(0,40));
    if(source)params.set('source',String(source));
  }
  return '/'+(params.size?'?'+params.toString():'');
}
