const API=process.env.NEXT_PUBLIC_API_URL??'http://localhost:4000';
export type SavedCollection={id:number;name:string;articleCount:number;bookCount:number};
export type SavedArticle={id:number;title:string;source:string;wordCount:number|null;isRead:boolean;savedAt:string|null;collections:{id:number;name:string}[]};
export type SavedFilter={q:string;read:'all'|'read'|'unread';collection:'all'|'unfiled'|number;page:number};
export type SavedPage={items:SavedArticle[];total:number;page:number;hasMore:boolean};
export class SavedAuthError extends Error{}
async function call<T>(path:string,signal:AbortSignal,method='GET',body?:object):Promise<T>{
  const res=await fetch(API+path,{signal,cache:'no-store',method,...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
  if(res.redirected||res.status===401||res.status===403)throw new SavedAuthError('Sign in again.');
  if(!res.ok){const data=await res.json().catch(()=>({}));throw new Error(typeof data.error==='string'?data.error:'Could not save your reading collection.');}
  return res.json();
}
export const savedCollections=(signal:AbortSignal)=>call<{items:SavedCollection[];hasMore:boolean}>('/api/saved-articles/collections',signal);
export const searchSavedArticles=(filter:SavedFilter,signal:AbortSignal)=>call<SavedPage>('/api/saved-articles/search',signal,'POST',filter);
export const newSavedCollection=(name:string,signal:AbortSignal)=>call<{id:number;name:string}>('/api/collections',signal,'POST',{name});
export const renameSavedCollection=(id:number,name:string,signal:AbortSignal)=>call<{id:number;name:string}>(`/api/collections/${id}`,signal,'PATCH',{name});
export const deleteSavedCollection=(id:number,signal:AbortSignal)=>call<{success:true}>(`/api/collections/${id}`,signal,'DELETE');
export const setSavedCollection=(articleId:number,collectionId:number,add:boolean,signal:AbortSignal)=>call<{success:true}>(`/api/saved-articles/${articleId}/collections/${collectionId}`,signal,add?'PUT':'DELETE');
