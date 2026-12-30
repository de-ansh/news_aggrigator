// Use only voices explicitly reported as local by the browser. Never let the
// synthesis engine choose an unspecified default (which might be cloud-backed).

type VoiceInfo = Pick<SpeechSynthesisVoice, 'localService' | 'voiceURI' | 'lang' | 'default' | 'name'>;

/** Show installed, on-device voices first by reading language and regional locale. */
export function rankLocalVoices<T extends VoiceInfo>(voices: readonly T[], locales: readonly string[]): T[] {
  const normalized = locales.map(locale => locale.toLowerCase().replaceAll('_', '-'));
  const seen = new Set<string>();
  const score = (voice: T) => {
    const lang = voice.lang.toLowerCase().replaceAll('_', '-');
    const exact = normalized.indexOf(lang);
    const primary = normalized.findIndex(locale => locale.split('-')[0] === lang.split('-')[0]);
    // Language and locale take priority over device defaults.
    if (exact >= 0) return 3000 - exact * 10 + Number(voice.default);
    if (primary >= 0) return 2000 - primary * 10 + Number(voice.default);
    return Number(voice.default);
  };
  return voices.filter(voice => {
    if (voice.localService !== true || !voice.voiceURI || seen.has(voice.voiceURI)) return false;
    seen.add(voice.voiceURI);
    return true;
  }).sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name));
}

/** A remembered voice is valid only if still explicitly installed and local. */
export function selectLocalVoice<T extends VoiceInfo>(voices: readonly T[], preferred: string, locales: readonly string[]): T | null {
  const ranked = rankLocalVoices(voices, locales);
  const selected = ranked.find(voice => voice.voiceURI === preferred);
  if (selected) return selected;
  const languages = new Set(locales.map(locale => locale.toLowerCase().replaceAll('_', '-').split('-')[0]));
  return ranked.find(voice => languages.has(voice.lang.toLowerCase().replaceAll('_', '-').split('-')[0])) ?? null;
}

/** Only reading-language-compatible browser locale preferences precede the document language. */
export function readingVoiceLocales(documentLang: string, deviceLocales: readonly string[]): string[] {
  const language = (documentLang || 'en').toLowerCase().replaceAll('_', '-');
  const primary = language.split('-')[0];
  const compatible = deviceLocales.filter(locale => locale.toLowerCase().replaceAll('_', '-').split('-')[0] === primary);
  return language.includes('-') ? [language, ...compatible] : [...compatible, language];
}

export const VOICE_SAMPLE = 'Welcome to Clean Reader. This is a short sample of your reading voice. Take a moment to enjoy the next chapter.';


/** A part of the text to read, and how to show the reader where it is (scroll to it, turn to its page). */
export type SpeechChunk = { text: string; show?: () => void; onNarrated?: () => void; endSection?: boolean };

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
