/** A private, bounded evidence search. A question cannot invoke tools or retrieve a different article.
 * The result is deliberately extractive: related source sentences, never a model's unsupported answer. */
const MAX_SOURCE = 240_000;
const MAX_CANDIDATES = 8;
const MAX_BYTES = 3_000;
const MAX_QUOTE = 420;
const STOP = new Set(('a an the and or but of for to from with without in on at by about as is are was were be been being not do does did can could would should will may might must how what why when where who which whose many much more less than it its they them their themselves this that these those we our you your i me my he she his her have has had get got use used using tell explain please article passage selected text source author according find show describe answer question say says said happened happens happen important matter matters mean meaning relates related example give').split(' '));
const flat = (value: string) => value.replace(/\s+/g, ' ').trim();
const stem = (word: string) => {
  if (word.length > 5 && word.endsWith('ies')) return word.slice(0,-3) + 'y';
  if (word.length > 5 && /(?:ss|ch|sh|x)es$/.test(word)) return word.slice(0,-2);
  if (word.length > 5 && word.endsWith('ed')) return word.slice(0,-2);
  return word.length > 4 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0,-1) : word;
};
const terms = (value: string) => [...new Set((value.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}+#.-]*/gu) ?? []).map(w => w.replace(/[.-]+$/g, '')).filter(w => w.length >= 2 && !STOP.has(w)).map(stem))];

export type QuestionCandidate = { quote: string; order: number };
export type ReadingQuestion = { evidence: string[]; scope: 'article' | 'passage'; refined: boolean };

function boundedSource(text: string): string[] {
  if (text.length <= MAX_SOURCE) return [text];
  // Never concatenate discontinuous source ranges into a synthetic citation. Sample three ranges
  // independently and discard boundary fragments, preserving original order.
  const span = MAX_SOURCE / 3;
  return [[0,span], [Math.floor(text.length/2-span/2),Math.floor(text.length/2+span/2)], [text.length-span,text.length]]
    .map(([start,end]) => {
      const part = text.slice(start,end);
      const first = start ? part.search(/[.!?]/) : -1;
      const last = end < text.length ? Math.max(part.lastIndexOf('.'),part.lastIndexOf('!'),part.lastIndexOf('?')) + 1 : part.length;
      return (start && first < 0) || last <= first ? '' : part.slice(first + 1,last);
    });
}
export function questionCandidates(text: string, question: string): QuestionCandidate[] {
  const asked = terms(question).slice(0, 32);
  if (!asked.length) return [];
  const need = asked.length === 1 ? 1 : Math.min(3, Math.max(2, Math.ceil(asked.length / 2)));
  const ranked: Array<QuestionCandidate & { score: number }> = [];
  let order = 0;
  for (const segment of boundedSource(text)) {
    const lines = flat(segment).split(/(?<=[.!?])\s+/);
    for (const quote of lines) {
      order++;
      if (quote.length < 12 || quote.length > MAX_QUOTE) continue;
      const words = new Set(terms(quote));
      const overlap = asked.filter(t => words.has(t)).length;
      if (overlap < need) continue;
      // Prefer fewer irrelevant words for the same overlap; avoid a single matching term
      // appearing on every page dominating specific matching evidence.
      const score = overlap * 100 + overlap / Math.max(1, words.size);
      ranked.push({ quote, order, score });
    }
  }
  ranked.sort((a,b) => b.score-a.score || a.order-b.order);
  const candidates: QuestionCandidate[] = [];
  const seen = new Set<string>();
  let size = 0;
  for (const { quote, order } of ranked) {
    if (seen.has(quote) || size + Buffer.byteLength(quote) > MAX_BYTES) continue;
    seen.add(quote);
    candidates.push({ quote, order });
    size += Buffer.byteLength(quote);
    if (candidates.length === MAX_CANDIDATES) break;
  }
  return candidates;
}

/** Model output never becomes prose. Only bounded, validated IDs can choose from already relevant quotes.
 * An empty array, malformed output or out-of-range IDs cannot invent an answer. */
export function questionIds(candidates: QuestionCandidate[], output: string): number[] | null {
  try {
    const ids: unknown = JSON.parse(output.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ''));
    if (Array.isArray(ids) && ids.length >= 1 && ids.length <= 3 &&
        ids.every(id => Number.isInteger(id) && id >= 1 && id <= candidates.length) &&
        new Set(ids).size === ids.length) return ids;
  } catch { /* deterministic evidence remains available */ }
  return null;
}
export function questionSelection(candidates: QuestionCandidate[], output?: string): string[] {
  const ids = output ? questionIds(candidates, output) : null;
  const selected = ids ? ids.map(id => candidates[id-1]) : candidates.slice(0,3);
  return [...selected].sort((a,b) => a.order-b.order).map(c => c.quote);
}
