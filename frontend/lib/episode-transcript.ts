export type TimedCue={start:number;end:number;text:string};
/** Latest active cue wins on overlap; gaps and ended audio do not highlight text. */
export function activeTranscriptCue(cues:readonly TimedCue[],time:number):number{
  if(!Number.isFinite(time)||time<0)return -1;
  for(let i=cues.length-1;i>=0;i--){
    if(cues[i].start<=time&&time<cues[i].end)return i;
  }
  return -1;
}
export function transcriptWindow(length:number,active:number,windowSize=100):{start:number;end:number}{
  const size=Math.max(1,Math.min(250,windowSize));
  const start=active<0?0:Math.max(0,Math.min(Math.floor(Math.max(0,length-1)/size)*size,Math.floor(active/size)*size));
  return {start,end:Math.min(length,start+size)};
}
