import {fetchArticle} from './api';
import {acknowledgeCursor,bindScope,canResume,fetchArticleProgress,fetchResumeArticles,legacyPositions,putArticleProgress,readJournal,type LocalCursor,type ResumeArticle} from './article-progress';
import {offlineGeneration} from './offline-storage';

const asLocal=(entry:LocalCursor):ResumeArticle=>({id:entry.id,title:entry.title,source:entry.source,...entry.position,revision:entry.revision,updatedAt:new Date(entry.touchedAt).toISOString(),local:true});

/** Server results lead; unsent local movement remains visible. Reopen a conflict to choose, not overwrite.
 * Legacy browser positions are considered only when there is no server cursor for that article. */
export async function resumeArticles(signal?:AbortSignal):Promise<ResumeArticle[]>{
  const store=localStorage,generation=offlineGeneration();
  const valid=()=>!signal?.aborted&&generation===offlineGeneration();
  let scope:string|null=null,online=false;let remote:ResumeArticle[]=[];
  try{
    const data=await fetchResumeArticles(signal);if(!valid())return [];
    scope=data.scope;bindScope(store,scope);remote=data.items;online=true;
    const pending=(readJournal(store)?.entries??[]).filter(x=>x.dirty).slice(-4);
    // A few queued writes can finish when the app comes back online. Conflicts remain journaled for the reader to resolve.
    const results=await Promise.allSettled(pending.map(async entry=>({entry,result:await putArticleProgress(entry.id,data.scope,entry,signal)})));
    if(!valid())return [];
    let accepted=false;
    for(const response of results){if(response.status==='fulfilled'&&response.value.result.accepted&&response.value.result.progress&&response.value.result.scope===scope){const {entry,result}=response.value;const progress=result.progress!;acknowledgeCursor(store,scope,entry,progress);remote=remote.filter(x=>x.id!==entry.id);if(canResume(progress))remote.push({id:entry.id,title:entry.title,source:entry.source,...progress});accepted=true;}}
    if(accepted){const latest=await fetchResumeArticles(signal);if(!valid())return [];if(latest.scope===scope)remote=latest.items;else{bindScope(store,latest.scope);return latest.items;}}
  }catch{if(!valid())return [];}
  const journal=readJournal(store);
  if(!online)scope=journal?.scope??null;
  const map=new Map(remote.map(x=>[x.id,x]));
  if(journal?.scope===scope){for(const entry of journal?.entries??[]){
    if(!online||entry.dirty){if(canResume(entry.position)&&entry.title)map.set(entry.id,asLocal(entry));else map.delete(entry.id);}
  }}
  const candidates=legacyPositions(store,4).filter(([id])=>!map.has(id)&&!journal?.entries.some(x=>x.id===id));
  const old=await Promise.allSettled(candidates.map(async([id,fraction]):Promise<ResumeArticle|null>=>{
    const article=await fetchArticle(id);if(!valid())return null;
    if(online){
      const result=await fetchArticleProgress(id,signal);
      if(result.scope!==scope)return null;
      if(result.progress){return canResume(result.progress)?{id,title:article.title,source:article.source_title,...result.progress}:null;}
    }
    return {id,title:article.title,source:article.source_title,fraction,anchor:null,contentHash:null,revision:0,updatedAt:article.created_at||new Date(0).toISOString(),local:true};
  }));
  if(!valid())return [];
  for(const item of old)if(item.status==='fulfilled'&&item.value&&!map.has(item.value.id))map.set(item.value.id,item.value);
  return [...map.values()].sort((a,b)=>Date.parse(b.updatedAt)-Date.parse(a.updatedAt)).slice(0,8);
}
