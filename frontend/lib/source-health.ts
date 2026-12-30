import type {Source} from './api';
export const STALE_MS=2*60*60_000;
export type Health='recent'|'stale'|'failed'|'interrupted'|'never'|'checking'|'manual';
export type HealthFilter='all'|'attention'|'recent'|'never'|'manual'|'muted';
export const HEALTH_LABEL:Record<Health,string>={recent:'Recent check',stale:'Stale',failed:'Failed',interrupted:'Interrupted',never:'Not checked',checking:'Checking',manual:'Manual collection'};
export function sourceHealth(s:Source,now:number):Health{
 if(s.type==='manual')return 'manual';
 if(s.refreshing)return 'checking';
 if(s.last_fetch_outcome==='failure')return 'failed';
 if(s.last_fetch_outcome==='running')return 'interrupted';
 const fetched=Date.parse(s.last_fetched_at??'');
 if(!Number.isFinite(fetched))return 'never';
 return now-fetched>STALE_MS?'stale':'recent';
}
export const needsAttention=(h:Health)=>h==='stale'||h==='failed'||h==='interrupted';
export function sourceMatches(s:Source,filter:HealthFilter,query:string,muted:boolean,now:number){
 const h=sourceHealth(s,now);
 const category=filter==='all'||(filter==='attention'&&needsAttention(h))||(filter==='muted'&&muted)||h===filter;
 const words=query.trim().toLowerCase();
 return category&&(!words||[s.title,s.section,sourceAddress(s.feed_url)].some(t=>t.toLowerCase().includes(words)));
}
/** Avoid accidentally displaying credential-bearing query strings, fragments, or userinfo. */
export function sourceAddress(address:string):string{
 try{const u=new URL(address);return (u.host+u.pathname).slice(0,180);}
 catch{return 'Saved source address';}
}
export function ageLabel(value:string|null|undefined,now:number):string{
 const stamp=Date.parse(value??'');if(!Number.isFinite(stamp))return 'Never';
 const minutes=Math.floor(Math.max(0,now-stamp)/60_000);
 if(minutes<1)return 'Just now';
 if(minutes<60)return `${minutes} min ago`;
 const hours=Math.floor(minutes/60);
 if(hours<24)return `${hours}h ago`;
 return `${Math.floor(hours/24)}d ago`;
}
export function retrySeconds(s:Source,elapsed:number):number{return Math.ceil(Math.max(0,(s.retry_after_ms??0)-Math.max(0,elapsed))/1000);}
