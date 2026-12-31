import type {PrismaClient,Prisma} from '@prisma/client';
import type {Extracted} from '../services/publisher-content.js';

export const EXTRACTION_TX_TIMEOUT=15_000;
export const EXTRACTION_DEFER_MS=10*60_000;
/** Only known transient database errors are retried. Never retry constraints, missing rows, or arbitrary failures. */
export function transientExtractionWrite(error:unknown):boolean{
  return ['P2028','P1008','P2024','P2034'].includes(String((error as {code?:unknown}|null)?.code??''));
}
export async function retryExtractionWrite<T>(write:()=>Promise<T>,pause:(ms:number)=>Promise<void>=ms=>new Promise(r=>setTimeout(r,ms))):Promise<T>{
  try{return await write();}catch(error){if(!transientExtractionWrite(error))throw error;await pause(300);return write();}
}
type ExtractionData=Omit<Extracted,'mediaLinks'>&{mediaLinks:string|null;fromFeed:boolean};
/** Short, interactive transaction; CAS protects concurrent manual imports. Avoid returning potentially large text fields. */
export async function persistExtraction(db:PrismaClient,id:number,data:ExtractionData,language:string):Promise<boolean>{
  return retryExtractionWrite(()=>db.$transaction(async tx=>{
    const changed=await tx.article.updateMany({where:{id,status:'pending'},data:{status:'extracted',nextTryAt:null,language}});
    if(!changed.count)return false;
    await tx.articleContent.upsert({where:{articleId:id},update:data,create:{articleId:id,...data},select:{id:true}});
    return true;
  },{timeout:EXTRACTION_TX_TIMEOUT,maxWait:3000}));
}
export async function updateExtractionState(db:PrismaClient,id:number,data:Prisma.ArticleUpdateManyMutationInput):Promise<boolean>{
  const result=await retryExtractionWrite(()=>db.$transaction(tx=>tx.article.updateMany({where:{id,status:'pending'},data}),{timeout:EXTRACTION_TX_TIMEOUT,maxWait:3000}));
  return result.count>0;
}
/** After bounded retry exhaustion, keep the item pending and defer it without touching publisher attempts. */
export function deferExtraction(db:PrismaClient,id:number,now=Date.now()):Promise<boolean>{
  return updateExtractionState(db,id,{nextTryAt:new Date(now+EXTRACTION_DEFER_MS)});
}
