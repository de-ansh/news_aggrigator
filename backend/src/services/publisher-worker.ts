/** Runs only publisher parsing and the existing SSRF-safe public page fetcher. No Prisma import or database access. */
import {parentPort} from 'node:worker_threads';
import {clean,readPage,parseRss,PageProblem} from './publisher-content.js';
import type {PublisherTask} from './publisher-worker-client.js';
if(!parentPort)throw new Error('Publisher worker requires a parent');
parentPort.on('message',async ({id,task}:{id:number;task:PublisherTask})=>{
  try {
    const value=task.kind==='page'?await readPage(task.url):task.kind==='rss'?await parseRss(task.xml,task.url,task.section):clean(task.html,task.url);
    parentPort!.postMessage({id,value});
  }catch(error){
    parentPort!.postMessage({id,error:{message:error instanceof Error?error.message.slice(0,200):'Publisher task failed',page:error instanceof PageProblem,retry:error instanceof PageProblem&&error.retry}});
  }
});
