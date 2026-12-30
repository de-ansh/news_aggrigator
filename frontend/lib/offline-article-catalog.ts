import {ARTICLE_LIMIT,boundedBody,checkGeneration,offlineGeneration,offlineResponse} from './offline-storage.ts';

export const DOWNLOAD_SHELF='/reading/downloads';
export const SAVED_CACHE='reader-saved-v1';
export const DOWNLOAD_CHANGE='reader:offline-articles-changed';
const PAGES='reader-pages-v2',STATIC='reader-static-v2';
const MAX_CATALOG=500,MAX_ASSETS=64,ASSET_LIMIT=8*1024*1024;
export type OfflineArticle={id:number;title:string;source:string;words:number|null;fromFeed:boolean};
export type OfflineCatalog={items:OfflineArticle[];incomplete:number[];limited:boolean};

export function offlineArticlePath(url:string,origin:string):{id:number;kind:'page'|'api'}|null{
  try{
    const p=new URL(url,origin);
    if(p.origin!==origin||p.search||p.hash)return null;
    const result=/^\/(article|api\/articles)\/([1-9]\d*)$/.exec(p.pathname);
    if(!result)return null;
    const id=Number(result[2]);if(!Number.isSafeInteger(id)||id>2147483647)return null;
    return {id,kind:result[1]==='article'?'page':'api'};
  }catch{return null;}
}
export function offlineArticleMetadata(value:unknown,id:number):OfflineArticle|null{
  if(!value||typeof value!=='object'||Array.isArray(value))return null;
  const a=value as Record<string,unknown>;
  if(a.id!==id||typeof a.title!=='string'||!a.title.trim()||typeof a.source_title!=='string')return null;
  return {id,title:a.title.trim().slice(0,500),source:a.source_title.slice(0,200),words:typeof a.word_count==='number'&&Number.isSafeInteger(a.word_count)&&a.word_count>0?a.word_count:null,fromFeed:a.from_feed===true};
}
const content=(res:Response|undefined,type:string)=>!!res&&res.ok&&!res.redirected&&(res.headers.get('Content-Type')??'').includes(type);
const abort= (signal?:AbortSignal)=>{if(signal?.aborted)throw new DOMException('Cancelled','AbortError');};

/** The list is derived from existing explicit downloads, never from stars, URLs, or network requests. */
export async function listOfflineArticles(signal?:AbortSignal):Promise<OfflineCatalog>{
  const empty:OfflineCatalog={items:[],incomplete:[],limited:false};
  const generation=offlineGeneration();abort(signal);
  if(typeof caches==='undefined'||!await caches.has(SAVED_CACHE))return empty;
  checkGeneration(generation);
  const cache=await caches.open(SAVED_CACHE);
  const ids=[...new Set((await cache.keys()).map(r=>offlineArticlePath(r.url,location.origin)?.id).filter((id):id is number=>id!==undefined))].sort((a,b)=>b-a);
  const items:OfflineArticle[]=[],incomplete:number[]=[];
  for(const id of ids.slice(0,MAX_CATALOG)){
    abort(signal);checkGeneration(generation);
    const [page,api]=await Promise.all([cache.match(`/article/${id}`),cache.match(`/api/articles/${id}`)]);
    if(!content(page,'text/html')||!content(api,'application/json')){incomplete.push(id);continue;}
    try{
      const html=await boundedBody(page!,ARTICLE_LIMIT);
      const paths=readerAssetPaths(html);
      if(!paths.length||!(await Promise.all(paths.map(async path=>validAsset(path,await caches.match(path,{cacheName:STATIC}))))).every(Boolean)){incomplete.push(id);continue;}
      const data=await boundedBody(api!,ARTICLE_LIMIT);
      const a=offlineArticleMetadata(JSON.parse(new TextDecoder().decode(data)),id);
      if(a)items.push(a);else incomplete.push(id);
    }catch{incomplete.push(id);}
  }
  abort(signal);checkGeneration(generation);
  return {items,incomplete,limited:ids.length>MAX_CATALOG};
}

/** Inert HTML inspection, restricted to same-origin hashed Next JS/CSS files. */
function readerAssetPaths(bytes:ArrayBuffer):string[]{
  const template=document.createElement('template');template.innerHTML=new TextDecoder().decode(bytes);
  const paths=new Set<string>();
  for(const el of template.content.querySelectorAll('script[src],link[rel="stylesheet"],link[rel="preload"][as="script"],link[rel="preload"][as="style"],link[rel="modulepreload"]')){
    const ref=el.getAttribute('src')??el.getAttribute('href');if(!ref)continue;
    const url=new URL(ref,location.origin);
    if(url.origin===location.origin&&url.pathname.startsWith('/_next/static/')&&/\.(?:js|css)$/.test(url.pathname))paths.add(url.href);
  }
  if(paths.size>MAX_ASSETS)throw new Error('Reader assets exceed the offline limit.');
  return [...paths];
}
function validAsset(path:string,response:Response|undefined):boolean{
  if(!response?.ok||response.redirected)return false;
  const mime=response.headers.get('Content-Type')??'';
  return new URL(path).pathname==='/icon.svg'?mime.includes('image/svg+xml'):/(?:javascript|text\/css)/i.test(mime);
}

/** A first visit may precede worker control: explicitly prime required JS/CSS before declaring a download ready. */
export async function primeReaderAssets(bytes:ArrayBuffer,generation:string|null):Promise<void>{
  checkGeneration(generation);
  const paths=readerAssetPaths(bytes);
  if(!paths.length)throw new Error('Reader assets are not ready.');
  paths.push(new URL('/icon.svg',location.origin).href);
  const staticCache=await caches.open(STATIC);
  for(const path of paths){
    checkGeneration(generation);
    const hit=await staticCache.match(path);if(validAsset(path,hit))continue;
    const response=await fetch(path,{cache:'no-store',credentials:'same-origin'});
    if(!validAsset(path,response))throw new Error('Reader assets are not ready.');
    const data=await boundedBody(response,ASSET_LIMIT);checkGeneration(generation);
    await staticCache.put(path,offlineResponse(data,response));
  }
  checkGeneration(generation);
}

/** Explicit download also prepares the downloads workspace document and initial reader assets. */
export async function primeDownloadsShelf(generation:string|null):Promise<void>{
  checkGeneration(generation);
  const shell=await fetch(DOWNLOAD_SHELF,{cache:'no-store',credentials:'same-origin'});
  if(!content(shell,'text/html'))throw new Error('Downloads shelf is not ready.');
  const bytes=await boundedBody(shell,ARTICLE_LIMIT);checkGeneration(generation);
  await primeReaderAssets(bytes,generation);
  const pageCache=await caches.open(PAGES);checkGeneration(generation);
  await pageCache.put(DOWNLOAD_SHELF,offlineResponse(bytes,shell));
  checkGeneration(generation);
}
