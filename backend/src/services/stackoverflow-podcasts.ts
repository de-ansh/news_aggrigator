import { sqliteWrite } from '../lib/sqlite-write.js';
/**
 * Stack Overflow's general blog feed omits podcast enclosures. Its official podcast
 * feed publishes them via ART19, including for already imported blog articles.
 * This is a fixed, bounded metadata request; never fetch an article's media URL,
 * follow iframe URLs, or create duplicate podcast article records.
 */
import Parser from 'rss-parser';
import { publicFetch } from './public-fetch.js';
import type { PrismaClient } from '@prisma/client';
import { attachTranscript, decodeMedia, encodeMedia, enclosureLinks, mediaFromHtml, mediaUrl, mergeMedia, type MediaLink } from './article-media.js';

export const STACK_OVERFLOW_PODCAST_FEED='https://stackoverflow.blog/podcast/feed/';
const MAX_BYTES=10*1024*1024;
const CHECK_INTERVAL=30*60_000;
const CACHE_MAX_AGE=24*60*60_000;
const MAX_ENTRIES=1600;
const DAY_MS=24*60*60_000;
const UUID='[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const AUDIO_PATH=new RegExp('^/episodes/('+UUID+')\\.mp3$','i');
const ART19_PATH=new RegExp('^/shows/[a-z0-9-]{1,100}/episodes/('+UUID+')(?:/embed)?/?$','i');

type Episode = {title:string; date:number; id:string; links:MediaLink[]};
export type StackPodcastArticle={title:string;url:string;publishedAt:string|null;mediaLinks?:MediaLink[]};
const normalTitle=(s:string)=>s.normalize('NFC').trim().replace(/\s+/g,' ');
const utcDate=(n:number)=>new Date(n).toISOString().slice(0,10);
const asDate=(v:unknown)=>typeof v==='string'?Date.parse(v):NaN;

export function isStackOverflowBlog(feedUrl:string):boolean {
  try{
    const u=new URL(feedUrl);
    return u.origin==='https://stackoverflow.blog'&&u.pathname.replace(/\/$/,'')==='/feed'&&!u.username&&!u.password&&!u.search&&!u.hash;
  }catch{return false;}
}

/** Strictly match public ART19 enclosures in the official publisher feed. Retain only bounded metadata. */
export async function parseStackPodcastFeed(xml:string):Promise<Episode[]> {
  if(xml.length>MAX_BYTES)throw new Error('Podcast metadata too large');
  const feed=await new Parser({customFields:{item:[['podcast:transcript','rawTranscripts',{keepArray:true}]]}}).parseString(xml);
  if(feed.title!=='The Stack Overflow Podcast'||feed.feedUrl!=='https://rss.art19.com/the-stack-overflow-podcast')
    throw new Error('Unexpected podcast feed identity');
  const episodes:Episode[]=[];
  for(const item of feed.items.slice(0,MAX_ENTRIES)){
    const title=typeof item.title==='string'?normalTitle(item.title):'';
    const date=asDate(item.isoDate??item.pubDate);
    if(!title||title.length>500||!Number.isFinite(date))continue;
    for(const audio of attachTranscript({...item},enclosureLinks({...item},STACK_OVERFLOW_PODCAST_FEED),STACK_OVERFLOW_PODCAST_FEED)){
      const u=mediaUrl(audio.url);
      const match=u&&u.origin==='https://rss.art19.com'&&AUDIO_PATH.exec(u.pathname);
      if(audio.kind!=='audio'||!match)continue;
      const id=match[1].toLowerCase();
      episodes.push({title,date,id,links:mergeMedia([audio,
        {kind:'episode',label:'ART19 episode',url:'https://art19.com/shows/the-stack-overflow-podcast/episodes/'+id},
      ])});
    }
  }
  if(!episodes.length)throw new Error('No usable podcast enclosures');
  return episodes;
}

/** Exact title and publication day (within 24 hours), and only one matching episode ID.
 * If a previously extracted ART19 player identifies a different episode, refuse to attach.
 */
export function stackPodcastMatch(article:StackPodcastArticle,episodes:readonly Episode[]):MediaLink[] {
  const u=mediaUrl(article.url);
  if(!u||u.origin!=='https://stackoverflow.blog')return [];
  const datePath=/^\/(20\d{2})\/(\d{2})\/(\d{2})\/[^/]+\/?$/.exec(u.pathname);
  const date=asDate(article.publishedAt);
  if(!datePath||!Number.isFinite(date))return [];
  const canonicalDay=datePath.slice(1,4).join('-');
  const title=normalTitle(article.title);
  const matches=episodes.filter(e=>e.title===title&&utcDate(e.date)===canonicalDay&&Math.abs(e.date-date)<DAY_MS);
  const ids=new Set(matches.map(e=>e.id));
  if(ids.size!==1)return [];
  const expected=matches[0].id;
  const foundIds=(article.mediaLinks??[]).flatMap(m=>{
    const link=mediaUrl(m.url);
    if(!link)return [];
    const match=link.hostname==='art19.com'?ART19_PATH.exec(link.pathname):link.hostname==='rss.art19.com'?AUDIO_PATH.exec(link.pathname):null;
    return match?[match[1].toLowerCase()]:[];
  });
  if(foundIds.some(id=>id!==expected))return [];
  return matches[0].links;
}

export function mergeStackPodcastMedia(existing:MediaLink[],incoming:MediaLink[]):MediaLink[]{
  // The public RSS adds a browser-tracking query. Preserve the first saved URL for
  // the same published audio ID instead of accumulating another tracked URL at each refresh.
  const key=(m:MediaLink)=>{
    const u=mediaUrl(m.url);
    const match=u&&u.origin==='https://rss.art19.com'&&AUDIO_PATH.exec(u.pathname);
    return match?'art19/audio/'+match[1].toLowerCase():m.url;
  };
  const keys=new Set(existing.map(key));
  const enriched=existing.map(m=>{
    const candidate=incoming.find(i=>key(i)===key(m)&&i.kind==='audio'&&i.transcript);
    return m.kind==='audio'&&!m.transcript&&candidate?.transcript?{...m,transcript:candidate.transcript}:m;
  });
  return mergeMedia(enriched,incoming.filter(m=>!keys.has(key(m)))).map(({url,kind,label,transcript})=>({url,kind,label,...(transcript?{transcript}:{})}));
}
export function withStackPodcast(article:StackPodcastArticle,episodes:readonly Episode[]):MediaLink[] {
  return mergeStackPodcastMedia(article.mediaLinks??[],stackPodcastMatch(article,episodes));
}

/** Recover historical rows from this exact source, without touching content or user state. */
export async function backfillStackPodcastEpisodes(db:PrismaClient,sourceId:number,episodes:readonly Episode[]):Promise<number>{
  const titles=[...new Set(episodes.map(e=>e.title))];
  let updated=0;
  for(let offset=0;offset<titles.length;offset+=100){
    const rows=await db.article.findMany({where:{sourceId,title:{in:titles.slice(offset,offset+100)}},
      select:{id:true,title:true,canonicalUrl:true,publishedAt:true,feedMediaLinks:true,feedHtml:true,content:{select:{mediaLinks:true}}}});
    for(const row of rows){
      const previous=mergeMedia(decodeMedia(row.feedMediaLinks),row.feedMediaLinks?[]:mediaFromHtml(row.feedHtml,row.canonicalUrl));
      const all=mergeMedia(previous,decodeMedia(row.content?.mediaLinks));
      const incoming=stackPodcastMatch({title:row.title,url:row.canonicalUrl,publishedAt:row.publishedAt?.toISOString()??null,mediaLinks:all},episodes);
      if(!incoming.length)continue;
      // Only the feed metadata is written; a previous page-level episode stays intact.
      const next=encodeMedia(mergeStackPodcastMedia(previous,incoming));
      if(next===row.feedMediaLinks)continue;
      const result=await sqliteWrite(db, tx => tx.article.updateMany({where:{id:row.id,sourceId,canonicalUrl:row.canonicalUrl,feedMediaLinks:row.feedMediaLinks},data:{feedMediaLinks:next}}));
      updated+=result.count;
    }
  }
  return updated;
}

async function boundedXml(response:Response):Promise<string>{
  if(!response.ok||!response.body||!/(?:xml|atom\+xml|rss\+xml)/i.test(response.headers.get('content-type')??'')||Number(response.headers.get('content-length'))>MAX_BYTES){
    await response.body?.cancel().catch(()=>{});
    throw new Error('Invalid podcast metadata response');
  }
  const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
  const parts:string[]=[];let bytes=0;
  try{
    for(;;){
      const n=await reader.read();if(n.done)break;
      bytes+=n.value.byteLength;if(bytes>MAX_BYTES)throw new Error('Podcast metadata too large');
      parts.push(decoder.decode(n.value,{stream:true}));
    }
    parts.push(decoder.decode());
    return parts.join('');
  }finally{await reader.cancel().catch(()=>{});}
}

/** Fixed HTTPS location, no redirects/credentials, conditional GET and bounded cache.
 * A publisher/network failure never blocks the general blog feed.
 */
export class StackPodcastCatalog {
  private items:Episode[]=[];
  private checked=0;
  private fetched=0;
  private lastModified='';
  private inFlight:Promise<Episode[]>|null=null;
  constructor(private readonly transport:typeof fetch=(input,init)=>publicFetch(input,init,MAX_BYTES),private readonly now=()=>Date.now()){}
  async get():Promise<Episode[]>{
    if(this.inFlight)return this.inFlight;
    if(this.checked&&this.now()-this.checked<CHECK_INTERVAL){
      return this.now()-this.fetched<=CACHE_MAX_AGE?this.items:[];
    }
    this.checked=this.now();
    const task=this.refresh();
    this.inFlight=task;
    try{return await task;}finally{if(this.inFlight===task)this.inFlight=null;}
  }
  private async refresh():Promise<Episode[]>{
    try{
      const headers:Record<string,string>={'Accept':'application/rss+xml, application/xml, text/xml','User-Agent':'CleanReader/1.0 (RSS metadata reader)'};
      if(this.lastModified)headers['If-Modified-Since']=this.lastModified;
      const r=await this.transport(STACK_OVERFLOW_PODCAST_FEED,{headers,redirect:'error',signal:AbortSignal.timeout(20000),credentials:'omit'});
      if(r.status===304&&this.items.length){this.fetched=this.now();return this.items;}
      const items=await parseStackPodcastFeed(await boundedXml(r));
      const modified=r.headers.get('last-modified')??'';
      this.lastModified=modified.length<100&&Number.isFinite(Date.parse(modified))?modified:'';
      this.items=items;this.fetched=this.now();return items;
    }catch{
      // No old feed forever: expire it after a day. Never propagate into regular feed import.
      return this.now()-this.fetched<=CACHE_MAX_AGE?this.items:[];
    }
  }
}

export const stackPodcastCatalog=new StackPodcastCatalog();
