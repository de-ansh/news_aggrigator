import type {SpeechChunk} from './read-aloud';

export const BACKGROUND_MAX_TEXT = 12_000;
export const BACKGROUND_MAX_PARTS = 48;

/** A section is prepared as one real media file, so the OS need not wake JS every sentence. */
export class SpeechBatcher {
  private pending: SpeechChunk | null = null;
  private ended = false;
  private readonly iterator:AsyncIterator<SpeechChunk>;
  constructor(iterator:AsyncIterator<SpeechChunk>) {this.iterator=iterator;}
  async next(maxText=BACKGROUND_MAX_TEXT,maxParts=BACKGROUND_MAX_PARTS): Promise<SpeechChunk[]> {
    const out:SpeechChunk[]=[];
    let remaining=maxText;
    while(remaining>0 && out.length<maxParts) {
      if (!this.pending) {
        if(this.ended) break;
        const n=await this.iterator.next();
        if(n.done){this.ended=true;break;}
        this.pending={...n.value,text:n.value.text.replace(/\s+/g,' ').trim()};
      }
      const p=this.pending;
      if(!p.text){this.pending=null;continue;}
      if(p.text.length<=remaining){out.push(p);remaining-=p.text.length;this.pending=null;if(p.endSection)break;continue;}
      // End at a word boundary when possible; keep the remainder for the next track.
      const split=p.text.lastIndexOf(' ',remaining);
      if(split<=0 && out.length) break;
      let cut=split>0?split:remaining;
      // Avoid splitting a paired surrogate.
      if(cut>0 && /[\uD800-\uDBFF]/.test(p.text[cut-1]))cut--;
      if(cut<=0)break;
      out.push({...p,text:p.text.slice(0,cut),endSection:false});
      this.pending={...p,text:p.text.slice(cut).trimStart()};
      break;
    }
    return out;
  }
}

export function sectionIndex(offsets:number[],time:number):number {
  for(let i=offsets.length-1;i>=0;i--) if(time>=offsets[i])return i;
  return 0;
}

export type PreparedSection={parts:SpeechChunk[];blob:Blob;offsets:number[]};
type PrepareAudio=(parts:string[],signal:AbortSignal,voice:string)=>Promise<{blob:Blob;offsets:number[]}>;

/** One in-memory lookahead. Failed or cancelled requests retain the same text. */
export class SectionLookahead {
  private parts:SpeechChunk[]|null=null;
  private ready:{voice:string;value:PreparedSection}|null=null;
  private job:{voice:string;controller:AbortController;promise:Promise<PreparedSection|null>}|null=null;
  private closed=false;
  private readonly batcher:SpeechBatcher;
  private readonly generate:PrepareAudio;
  constructor(batcher:SpeechBatcher,generate:PrepareAudio){this.batcher=batcher;this.generate=generate;}
  private async request(voice:string):Promise<PreparedSection|null>{
    if(this.closed)throw new Error('Playback stopped.');
    if(this.ready?.voice===voice)return this.ready.value;
    this.ready=null;
    if(this.job){
      const job=this.job;
      if(job.voice===voice&&!job.controller.signal.aborted)return job.promise;
      job.controller.abort();
      try{await job.promise;}catch{}
      return this.request(voice);
    }
    const controller=new AbortController();
    const promise=(async()=>{
      const parts=this.parts??await (voice==='neural-ljspeech'?this.batcher.next(500,8):this.batcher.next());
      this.parts=parts;
      if(this.closed||controller.signal.aborted)throw new Error('Playback preparation cancelled.');
      if(!parts.length)return null;
      const result=await this.generate(parts.map(p=>p.text),controller.signal,voice);
      if(this.closed||controller.signal.aborted)throw new Error('Playback preparation cancelled.');
      const value={parts,...result};
      this.ready={voice,value};
      return value;
    })();
    const job={voice,controller,promise};
    this.job=job;
    try{return await promise;}finally{if(this.job===job)this.job=null;}
  }
  /** Only short neural sections are prefetched to bound additional memory and CPU. */
  prefetch(voice:string):void{
    if(voice==='neural-ljspeech')void this.request(voice).catch(()=>{});
  }
  async take(voice:string):Promise<PreparedSection|null>{
    const next=await this.request(voice);
    this.ready=null;this.parts=null;
    return next;
  }
  cancel():void{this.ready=null;this.job?.controller.abort();}
  close():void{this.closed=true;this.cancel();}
}
