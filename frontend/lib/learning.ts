export type StudyStatus='not_started'|'in_progress'|'completed';
export type StudyProgress={status:StudyStatus;notes:string;revision:number;updatedAt:string|null};
export type StudyStep={id:string;title:string;focus:string;goal:string;exercise:string;resources:{label:string;url:string}[];progress:StudyProgress};
export type StudyPath={id:string;title:string;curator:string;description:string;steps:StudyStep[]};
export type LearningSnapshot={scope:string;paths:StudyPath[]};
const BASE=process.env.NEXT_PUBLIC_API_URL??'http://localhost:4000';
export const NOTE_LIMIT=4000;
export const completeCount=(steps:StudyStep[])=>steps.filter(s=>s.progress.status==='completed').length;
export const nextStep=(steps:StudyStep[])=>steps.find(s=>s.progress.status!=='completed')??null;
export const statusLabel=(status:StudyStatus)=>status==='completed'?'Completed':status==='in_progress'?'In progress':'Not started';

export async function fetchLearning(signal?:AbortSignal):Promise<LearningSnapshot>{
  const r=await fetch(BASE+'/api/learning-paths',{cache:'no-store',signal});
  if(!r.ok)throw new Error('Could not load learning paths.');
  return r.json();
}
export type SaveResult={kind:'saved';progress:StudyProgress}|{kind:'conflict';progress:StudyProgress};
export async function saveStudy(path:string,step:string,scope:string,expectedRevision:number,status:StudyStatus,notes:string):Promise<SaveResult>{
  const r=await fetch(BASE+'/api/learning-paths/'+encodeURIComponent(path)+'/'+encodeURIComponent(step),{method:'PUT',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({scope,expectedRevision,status,notes})});
  if(r.status===409){const data=await r.json();if(data.scope!==scope)throw new Error('Reading session changed. Reload this page.');return {kind:'conflict',progress:data.progress};}
  if(!r.ok)throw new Error(r.status===403?'Reading session changed. Reload this page.':'Could not save. Your draft is still here.');
  const data=await r.json();if(data.scope!==scope)throw new Error('Reading session changed. Reload this page.');
  return {kind:'saved',progress:data.progress};
}
