// Read aloud with the device's own voices (speechSynthesis): nothing is sent anywhere.

/** A part of the text to read, and how to show the reader where it is (scroll to it, turn to its page). */
export type SpeechChunk = { text: string; show?: () => void };

/**
 * Text in pieces short enough to speak: some browsers stop a long utterance part way (Chrome after about 15 s).
 * Whole sentences where they fit, then commas, then spaces.
 */
export function splitForSpeech(text: string, max = 220): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const sentences = clean.match(/[^.!?…]+(?:[.!?…]+["'”’)\]]*|$)/g)?.map((s) => s.trim()).filter(Boolean) ?? [clean];
  const out: string[] = [];
  const add = (s: string) => {
    // Code/URLs may be a single long token. Cap these too without splitting a surrogate pair.
    if(s.length>max){
      let rest=s;
      while(rest.length>max){
        let cut=max;
        if(/[\uD800-\uDBFF]/.test(rest[cut-1])&&cut>1)cut--;
        out.push(rest.slice(0,cut));rest=rest.slice(cut);
      }
      if(rest)out.push(rest);
      return;
    }
    const last = out.length - 1;
    if (last >= 0 && out[last].length + 1 + s.length <= max) out[last] += ' ' + s;
    else out.push(s);
  };
  for (const s of sentences) {
    if (s.length <= max) {
      add(s);
      continue;
    }
    for (const part of s.split(/(?<=,)\s/)) {
      if (part.length <= max) add(part);
      else for (const word of part.split(' ')) add(word);
    }
  }
  return out;
}

/** A missing end event is a failed piece, not a completed one. Cancellation settles immediately. */
export function waitForSpeech(u: Pick<SpeechSynthesisUtterance,'onend'|'onerror'>, speak:()=>void, deadlineMs:number) {
  let cancel=()=>{};
  const result=new Promise<boolean>(resolve=>{
    let finished=false;
    const finish=(ok:boolean)=>{
      if(finished)return;
      finished=true;clearTimeout(timer);u.onend=null;u.onerror=null;resolve(ok);
    };
    const timer=setTimeout(()=>finish(false),deadlineMs);
    cancel=()=>finish(false);
    u.onend=()=>finish(true);
    u.onerror=()=>finish(false);
    try{speak();}catch{finish(false);}
  });
  return {result,cancel};
}
