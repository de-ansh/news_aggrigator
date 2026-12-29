/** The private model is small and may ignore heading instructions. Keep its answer intact and
 * offer a useful fallback rather than inventing an absent implication or leaving the panel blank. */
export type ExplainSections = { takeaway: string; deepDive: string; whyItMatters: string; fromSource: boolean };
type Section = 'takeaway' | 'deepDive' | 'whyItMatters';
const heading = /^\s*(?:#{1,6}\s*)?(?:\*{1,2})?(quick takeaway|takeaway|how it works|technical detail(?:s)?|deep dive|why it matters|implications(?: and limitations)?)(?:\*{1,2})?\s*(?::\s*(?:\*{1,2})?\s*|$)(.*)$/i;
const cleanBullet = (line: string) => line.replace(/^\s*(?:[-•*]\s+|\d+[.)]\s+)/, '').trim();
const sectionOf = (name: string): Section => /^(?:quick )?takeaway$/i.test(name) ? 'takeaway' : /^(?:why it matters|implications)/i.test(name) ? 'whyItMatters' : 'deepDive';

export function explainSections(plain: string | null, quotes: string[]): ExplainSections {
  const fallback = quotes[0] ?? '';
  if (!plain?.trim()) return { takeaway: fallback, deepDive: '', whyItMatters: '', fromSource: true };
  const lines = plain.trim().split(/\r?\n/);
  const parts: Record<Section, string[]> = { takeaway: [], deepDive: [], whyItMatters: [] };
  const preamble: string[] = [];
  let section: Section | null = null;
  for (const line of lines) {
    const match = heading.exec(line);
    if (match) {
      section = sectionOf(match[1]);
      if (match[2].trim()) parts[section].push(match[2].trim());
    } else if (line.trim()) {
      if (section) parts[section].push(line.trim());
      else preamble.push(line.trim());
    }
  }
  if (!section) {
    const first = cleanBullet(lines[0]);
    const sentences = first.split(/(?<=[.!?])\s+/);
    return { takeaway: sentences[0] || fallback, deepDive: [...sentences.slice(1), ...lines.slice(1)].filter(Boolean).join('\n'), whyItMatters: '', fromSource: !sentences[0] };
  }
  const first = parts.takeaway.map(cleanBullet).filter(Boolean).join(' ');
  return { takeaway: first || fallback, deepDive: [...preamble, ...parts.deepDive].join('\n'), whyItMatters: parts.whyItMatters.join('\n'), fromSource: !first };
}
