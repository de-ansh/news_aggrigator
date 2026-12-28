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
