import {Worker} from 'node:worker_threads';
import {PageProblem,type Extracted,type FeedEntry} from './publisher-content.js';
export type PublisherTask={kind:'page';url:string}|{kind:'rss';xml:string;url:string;section:string}|{kind:'clean';html:string;url:string};
export class PublisherWorkerError extends Error { constructor(message='Publisher parsing worker unavailable'){super(message);this.name='PublisherWorkerError';} }
type Pending={id:number;resolve:(value:unknown)=>void;reject:(error:Error)=>void;timer:ReturnType<typeof setTimeout>};
let worker:Worker|undefined,pending:Pending|undefined,sequence=0,idle:ReturnType<typeof setTimeout>|undefined;
const idleMs=30_000;
function stop(current:Worker){
  if(worker!==current)return;
  worker=undefined;if(idle)clearTimeout(idle);idle=undefined;
  void current.terminate().catch(()=>{});
}
function finish(current:Worker,error?:Error,value?:unknown,replace=false){
  if(current!==worker)return;
  const request=pending;pending=undefined;
  if(request){clearTimeout(request.timer);if(error)request.reject(error);else request.resolve(value);}
  if(replace){stop(current);return;}
  current.unref();idle=setTimeout(()=>stop(current),idleMs);idle.unref();
}
function getWorker(){
  if(worker)return worker;
  const source=import.meta.url.endsWith('.ts');
  const current=new Worker(new URL(source?'./publisher-worker-bootstrap.mjs':'./publisher-worker.js',import.meta.url),{
    // The worker never receives database/model/Drive credentials. It performs the same public-only requests.
    env:{NODE_ENV:process.env.NODE_ENV??'production'},execArgv:[],
    resourceLimits:{maxOldGenerationSizeMb:384,maxYoungGenerationSizeMb:32,stackSizeMb:4},
  });
  worker=current;
  current.on('message',(message:{id:number;value?:unknown;error?:{message:string;page:boolean;retry:boolean}})=>{
    if(current!==worker||!pending||message.id!==pending.id)return;
    if(message.error){const e=message.error;finish(current,e.page?new PageProblem(e.message,e.retry):new Error(e.message));}
    else finish(current,undefined,message.value);
  });
  current.on('error',()=>finish(current,new PublisherWorkerError(),undefined,true));
  current.on('exit',()=>{if(current===worker)finish(current,new PublisherWorkerError(),undefined,true);});
  return current;
}
/** Single job, no unbounded queue; the existing maintenance lane serializes callers. */
export function runPublisherTask<T>(task:PublisherTask,deadlineMs=45_000):Promise<T>{
  if(pending)return Promise.reject(new PublisherWorkerError('Publisher parsing worker busy'));
  if(idle)clearTimeout(idle);idle=undefined;
  return new Promise<T>((resolve,reject)=>{
    let current:Worker;
    try{current=getWorker();current.ref();}catch{reject(new PublisherWorkerError());return;}
    const id=++sequence;
    const timer=setTimeout(()=>finish(current,new PublisherWorkerError('Publisher parsing worker deadline exceeded'),undefined,true),deadlineMs);
    pending={id,resolve:v=>resolve(v as T),reject,timer};
    try{current.postMessage({id,task});}catch{finish(current,new PublisherWorkerError(),undefined,true);}
  });
}
export const workerReadPage=(url:string)=>runPublisherTask<Extracted & {title?:string}>({kind:'page',url});
export const workerClean=(html:string,url:string)=>runPublisherTask<Omit<Extracted,'author'>>({kind:'clean',html,url});
export const workerParseRss=(xml:string,url:string,section='')=>runPublisherTask<FeedEntry[]>({kind:'rss',xml,url,section},60_000);
export function stopPublisherWorker(){if(worker)finish(worker,new PublisherWorkerError('Publisher worker stopped'),undefined,true);}
