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
      if(p.text.length<=remaining){out.push(p);remaining-=p.text.length;this.pending=null;continue;}
      // End at a word boundary when possible; keep the remainder for the next track.
      const split=p.text.lastIndexOf(' ',remaining);
      if(split<=0 && out.length) break;
      let cut=split>0?split:remaining;
      // Avoid splitting a paired surrogate.
      if(cut>0 && /[\uD800-\uDBFF]/.test(p.text[cut-1]))cut--;
      if(cut<=0)break;
      out.push({...p,text:p.text.slice(0,cut)});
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
