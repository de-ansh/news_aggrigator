import type { FastifyPluginAsync } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { articleMedia, type TranscriptReference } from './article-media.js';
import { publicFetch } from './public-fetch.js';

export const MAX_TRANSCRIPT_BYTES=512*1024;
const MAX_CUES=2500;
const MAX_CUE_TEXT=1200;
const MAX_DURATION=12*3600;
export type TranscriptCue={start:number;end:number;text:string};
export type TranscriptFormat=TranscriptReference['type'];
class TranscriptProblem extends Error {}

function timestamp(raw:string):number {
  const match=/^(?:(\d{1,2}):)?([0-5]\d):([0-5]\d)[.,](\d{3})$/.exec(raw);
  if(!match)return NaN;
  return Number(match[1]??0)*3600+Number(match[2])*60+Number(match[3])+Number(match[4])/1000;
}

/** Parse only timed plain-text caption formats; discard VTT metadata/styles, never
 * interpret caption markup as HTML, and reject excessive/invalid timelines. */
export function parseTimedTranscript(input:string,format:TranscriptFormat):TranscriptCue[]{
  if(Buffer.byteLength(input,'utf8')>MAX_TRANSCRIPT_BYTES || input.includes('\u0000'))throw new TranscriptProblem('Transcript is too large or invalid.');
  const normalized=input.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim();
  const blocks=normalized.split(/\n[ \t]*\n+/);
  if(format==='text/vtt'){
    const header=blocks.shift();
    if(!header || !/^WEBVTT(?:[ \t][^\n]*)?(?:\n|$)/.test(header))throw new TranscriptProblem('Not a valid WebVTT transcript.');
  }
  const cues:TranscriptCue[]=[];
  for(const block of blocks){
    if(!block.trim() || (format==='text/vtt' && /^(?:NOTE(?:\s|$)|STYLE(?:\s|$)|REGION(?:\s|$))/.test(block)))continue;
    const rows=block.split('\n');
    const line=rows[0].includes('-->')?0:1;
    const times=/^([^\s]+)\s+-->\s+([^\s]+)(?:\s+[^\n]*)?$/.exec(rows[line]??'');
    if(!times)throw new TranscriptProblem('Transcript has an invalid timed cue.');
    const start=timestamp(times[1]),end=timestamp(times[2]);
    if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end<=start||end>MAX_DURATION)throw new TranscriptProblem('Transcript timestamps are invalid.');
    const text=rows.slice(line+1).join(' ')
      .replace(/<[^<>\n]{0,256}>/g,'')
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g,'')
      .replace(/\s+/g,' ').trim();
    if(!text)continue;
    if(text.length>MAX_CUE_TEXT||cues.length>=MAX_CUES)throw new TranscriptProblem('Transcript exceeds supported limits.');
    cues.push({start,end,text});
  }
  if(!cues.length)throw new TranscriptProblem('No playable transcript cues were found.');
  return cues.sort((a,b)=>a.start-b.start||a.end-b.end);
}

export async function loadPublisherTranscript(ref:TranscriptReference,get:typeof publicFetch=publicFetch):Promise<TranscriptCue[]>{
  // Explicitly disallow redirects here; never request media, credentials or signed locations.
  const response=await get(ref.url,{headers:{Accept:'text/vtt, application/x-subrip, application/srt, text/plain'},signal:AbortSignal.timeout(10_000),redirect:'error'},MAX_TRANSCRIPT_BYTES);
  const mime=response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if(!response.ok || !mime || !['text/vtt','application/x-subrip','application/srt','text/plain','application/octet-stream'].includes(mime))throw new TranscriptProblem('The publisher did not return a timed transcript.');
  if(Number(response.headers.get('content-length'))>MAX_TRANSCRIPT_BYTES)throw new TranscriptProblem('Publisher transcript is too large.');
  return parseTimedTranscript(await response.text(),ref.type);
}

/** The only fetch target is a timed text reference explicitly declared by the saved
 * publisher feed for that exact audio. Uploads are explicitly chosen, parsed in memory
 * and returned, never saved or sent to any other service. */
export const episodeTranscriptRoutes:FastifyPluginAsync<{db:PrismaClient;get?:typeof publicFetch}>=async(app,{db,get=publicFetch})=>{
  let active=false;
  app.post<{Params:{id:string};Body:{audioUrl?:unknown;upload?:unknown}}>('/api/articles/:id/transcript',{bodyLimit:MAX_TRANSCRIPT_BYTES*2+4096},async(req,reply)=>{
    reply.header('Cache-Control','no-store');
    const id=Number(req.params.id),body=req.body;
    if(!Number.isSafeInteger(id)||id<1||!body||typeof body.audioUrl!=='string'||body.audioUrl.length>4096)return reply.code(400).send({error:'Select an episode first.'});
    const article=await db.article.findUnique({where:{id},select:{canonicalUrl:true,feedHtml:true,feedMediaLinks:true,content:{select:{cleanHtml:true,mediaLinks:true}}}});
    const media=article&&articleMedia(article).find(m=>m.kind==='audio'&&m.url===body.audioUrl&&m.url.startsWith('https://'));
    if(!media)return reply.code(404).send({error:'Episode not available.'});
    if(active)return reply.code(429).send({error:'Another transcript is being prepared. Try again shortly.'});
    active=true;
    try{
      if(body.upload!==undefined){
        const u=body.upload as {text?:unknown;type?:unknown}|null;
        if(!u || typeof u.text!=='string'||(u.type!=='text/vtt'&&u.type!=='application/x-subrip'))return reply.code(400).send({error:'Choose a VTT or SRT transcript file.'});
        return {source:'file',cues:parseTimedTranscript(u.text,u.type)};
      }
      if(!media.transcript)return reply.code(404).send({error:'The publisher has not provided timed captions for this episode.'});
      return {source:'publisher',cues:await loadPublisherTranscript(media.transcript,get)};
    }catch(e){
      return reply.code(422).send({error:e instanceof TranscriptProblem?e.message:'The timed transcript could not be loaded safely. Try an authorized VTT or SRT file.'});
    }finally{active=false;}
  });
};
