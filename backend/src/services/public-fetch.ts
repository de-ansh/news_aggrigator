import { lookup } from 'node:dns/promises';
import { get as httpGet, type IncomingMessage, type RequestOptions } from 'node:http';
import { get as httpsGet } from 'node:https';
import { isIP } from 'node:net';
import { Transform, Writable, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';

export const PUBLIC_PAGE_BYTES = 5 * 1024 * 1024;
export const PUBLIC_FEED_BYTES = 10 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const MAX_TIME = 15_000;
const REDIRECTS = new Set([301,302,303,307,308]);
const SAFE_HEADERS = new Set(['accept','accept-language','user-agent','if-modified-since','if-none-match']);
const MEDIA_PATH = /\.(?:mp3|mp4|m4a|m4v|m4b|ogg|oga|ogv|opus|wav|flac|aac|webm|mov|m3u8)$/i;

export class PublicFetchProblem extends Error {
  constructor(message:string, readonly retry=false){super(message);this.name='PublicFetchProblem';}
}

/** Fail closed on every IANA IPv4 special-purpose block (including globally reachable
 * special services), multicast, and all IPv6 / mapped addresses. No IPv6 fallback. */
export function isPublicIPv4(address:string):boolean {
  if(isIP(address)!==4)return false;
  const [a,b,c]=address.split('.').map(Number);
  return !(a===0||a===10||a===127||a>=224||
    a===100&&b>=64&&b<=127||a===169&&b===254||a===172&&b>=16&&b<=31||
    a===192&&(b===0||b===168||b===88&&c===99||b===31&&c===196||b===52&&c===193||b===175&&c===48)||
    a===198&&(b===18||b===19||b===51&&c===100)||a===203&&b===0&&c===113);
}

/** WHATWG URL parsing canonicalizes decimal/hex/octal IPv4 before the literal check.
 * Both native and IPv4-mapped IPv6 literals are rejected. Public DNS names only. */
export function publicDestination(input:string|URL):URL {
  let u:URL;
  try {u=new URL(input);}catch{throw new PublicFetchProblem('Invalid publisher address');}
  const host=u.hostname;
  if(u.href.length>4096||!['https:','http:'].includes(u.protocol)||u.username||u.password||u.port||
    isIP(host.replace(/^\[|\]$/g,''))||!host.includes('.')||host.endsWith('.')||
    !host.split('.').every(p=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(p))||
    /\.(?:localhost|local|internal|home|lan|test|invalid|example|onion|arpa)$/i.test(host))throw new PublicFetchProblem('Unsafe publisher address');
  u.hash='';
  return u;
}

type Answer={address:string;family:number};
type Resolver=(host:string)=>Promise<Answer[]>;
type OneRequest=(url:URL,address:string,headers:Record<string,string>,signal:AbortSignal,maxBytes:number)=>Promise<Response>;
const resolveIPv4:Resolver=host=>lookup(host,{all:true,family:4});

async function resolvePublic(host:string,resolve:Resolver,signal:AbortSignal):Promise<string>{
  if(signal.aborted)throw new PublicFetchProblem('Publisher request timed out',true);
  const answers=await new Promise<Answer[]>((ok,bad)=>{
    const abort=()=>bad(new PublicFetchProblem('Publisher DNS timed out',true));
    signal.addEventListener('abort',abort,{once:true});
    if(signal.aborted){signal.removeEventListener('abort',abort);abort();return;}
    Promise.resolve().then(()=>resolve(host)).then(ok,()=>bad(new PublicFetchProblem('Publisher DNS lookup failed',true))).finally(()=>signal.removeEventListener('abort',abort));
  });
  // Reject mixed public/private answers too. The connection uses one validated answer,
  // never a second DNS lookup, and never retries another address behind our back.
  if(!answers.length||answers.length>64||answers.some(a=>a.family!==4||!isPublicIPv4(a.address)))throw new PublicFetchProblem('Publisher resolved to an unsafe or unavailable IPv4 address');
  return answers[0].address;
}

/** Bound wire bytes and decompressed bytes, including chunked or mislabelled lengths. */
export async function boundedBody(stream:Readable,encoding:string,maxBytes:number,signal:AbortSignal):Promise<Uint8Array>{
  let wire=0,decoded=0;const chunks:Buffer[]=[];
  const limit=new Transform({transform(chunk:Buffer,_enc,cb){wire+=chunk.length;cb(wire>maxBytes?new PublicFetchProblem('Publisher response too large'):null,chunk);}});
  const sink=new Writable({write(chunk:Buffer,_enc,cb){decoded+=chunk.length;if(decoded>maxBytes){cb(new PublicFetchProblem('Publisher response too large'));return;}chunks.push(chunk);cb();}});
  const decoder=encoding==='gzip'?createGunzip():encoding==='br'?createBrotliDecompress():encoding==='deflate'?createInflate():null;
  if(encoding&&encoding!=='identity'&&!decoder)throw new PublicFetchProblem('Unsupported publisher content encoding');
  if(decoder)await pipeline(stream,limit,decoder,sink,{signal});else await pipeline(stream,limit,sink,{signal});
  return new Uint8Array(Buffer.concat(chunks,decoded));
}

/** The exact socket is pinned to the resolved IPv4, preserving original Host, TLS SNI and certificate checks. */
export function pinnedRequestOptions(url:URL,address:string,headers:Record<string,string>,signal:AbortSignal):RequestOptions & {autoSelectFamily:boolean;servername?:string;rejectUnauthorized?:boolean} {
  if(!isPublicIPv4(address))throw new PublicFetchProblem('Unsafe pinned address');
  return {agent:false,family:4,autoSelectFamily:false,signal,maxHeaderSize:32*1024,headers,
    lookup:(hostname,_options,cb)=>{if(hostname!==url.hostname){cb(new Error('Unexpected DNS hostname'),'',4);return;}cb(null,address,4);},
    ...(url.protocol==='https:'?{servername:url.hostname,rejectUnauthorized:true}:{}),
  };
}

function asResponse(res:IncomingMessage,url:URL,body:Uint8Array|null):Response {
  const status=res.statusCode??500;const headers=new Headers();
  for(const name of ['content-type','location','last-modified','etag','retry-after']){const v=res.headers[name];if(typeof v==='string')headers.set(name,v);}
  // Content-Length of a compressed response is not the decoded body length.
  if(body)headers.set('content-length',String(body.byteLength));
  const out=new Response(body as BodyInit|null,{status,headers});Object.defineProperty(out,'url',{value:url.href});return out;
}

const requestOne:OneRequest=(url,address,headers,signal,maxBytes)=>new Promise((resolve,reject)=>{
  const request=(url.protocol==='https:'?httpsGet:httpGet)(url,pinnedRequestOptions(url,address,headers,signal),res=>{
    void (async()=>{
      try{
        const status=res.statusCode??0;
        if(status<200||status>599)throw new PublicFetchProblem('Invalid publisher HTTP response');
        // Redirect/error bodies and media are never collected. The caller may still
        // recognise extensionless audio/video from its headers and keep an inert link.
        if(status<200||status>=300||status===204||status===205||/^(?:audio|video|image)\//i.test(String(res.headers['content-type']??''))){
          resolve(asResponse(res,url,null));res.destroy();return;
        }
        if(Number(res.headers['content-length'])>maxBytes)throw new PublicFetchProblem('Publisher response too large');
        const bytes=await boundedBody(res,String(res.headers['content-encoding']??'').trim().toLowerCase(),maxBytes,signal);
        resolve(asResponse(res,url,bytes));
      }catch(e){res.destroy();reject(e instanceof PublicFetchProblem?e:new PublicFetchProblem('Publisher response interrupted or invalid',true));}
    })();
  });
  request.on('socket',socket=>{socket.once('connect',()=>{if(socket.remoteAddress!==address)request.destroy(new PublicFetchProblem('Publisher socket address did not match validated DNS'));});});
  request.on('error',e=>reject(e instanceof PublicFetchProblem?e:new PublicFetchProblem('Publisher request failed or timed out',true)));
  request.on('upgrade',(_r,socket)=>{socket.destroy();reject(new PublicFetchProblem('Publisher protocol upgrade denied'));});
});

/** GET only; no cookies, credentials, proxy, raw media paths, arbitrary ports or
 * HTTPS-to-HTTP downgrade. Every redirect is parsed, resolved and pinned independently.
 * The timeout spans DNS, redirects, headers and body. The returned Response is bounded. */
export function makePublicFetcher(resolve:Resolver=resolveIPv4,request:OneRequest=requestOne){
  return async(input:string|URL|Request,init:RequestInit={},maxBytes=PUBLIC_PAGE_BYTES):Promise<Response>=>{
    if(input instanceof Request||init.body||init.method&&init.method.toUpperCase()!=='GET'||init.credentials==='include'||!Number.isSafeInteger(maxBytes)||maxBytes<1||maxBytes>PUBLIC_FEED_BYTES)throw new PublicFetchProblem('Unsupported publisher request');
    const headers:Record<string,string>={'accept-encoding':'identity'};
    for(const [key,value] of new Headers(init.headers)){if(SAFE_HEADERS.has(key))headers[key]=value;}
    const signal=AbortSignal.any([AbortSignal.timeout(MAX_TIME),...(init.signal?[init.signal]:[])]);
    let url=publicDestination(input);
    const visited=new Set<string>();
    for(let hop=0;hop<=MAX_REDIRECTS;hop++){
      if(MEDIA_PATH.test(url.pathname))throw new PublicFetchProblem('Direct media is not fetched by the reader');
      if(visited.has(url.href))throw new PublicFetchProblem('Publisher redirect loop');
      visited.add(url.href);
      const address=await resolvePublic(url.hostname,resolve,signal);
      if(signal.aborted)throw new PublicFetchProblem('Publisher request timed out',true);
      const response=await request(url,address,headers,signal,maxBytes);
      if(!REDIRECTS.has(response.status))return response;
      const location=response.headers.get('location');await response.body?.cancel().catch(()=>{});
      if(init.redirect==='error')throw new PublicFetchProblem('Unexpected publisher redirect');
      if(init.redirect==='manual')return response;
      if(!location||hop===MAX_REDIRECTS)throw new PublicFetchProblem('Publisher redirect limit exceeded');
      let next:URL;
      try{next=publicDestination(new URL(location,url));}catch{throw new PublicFetchProblem('Unsafe publisher redirect');}
      if(url.protocol==='https:'&&next.protocol!=='https:')throw new PublicFetchProblem('Publisher HTTPS downgrade denied');
      // Conditional validators are for the original resource, not another host.
      if(next.origin!==url.origin){delete headers['if-none-match'];delete headers['if-modified-since'];}
      url=next;
    }
    throw new PublicFetchProblem('Publisher redirect limit exceeded');
  }
}
export const publicFetch=makePublicFetcher();
