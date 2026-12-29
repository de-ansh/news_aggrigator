/** GitHub's anchor for a heading: "Hardware/Power Failures" → "hardwarepower-failures". */
export const headingSlug = (heading: string) => heading.trim().toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s/g, '-');

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH = String.raw`(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?`;

/** When a postmortem happened, if its link or text says: /2018/08/, "november-8-2021", "On 4 October 2023". */
function dateIn(url: string, text: string): string | null {
  const iso = (y: string, m: number, d = '1') => new Date(Date.UTC(Number(y), m, Number(d))).toISOString();
  const path = url.match(/\/((?:19|20)\d\d)\/(0[1-9]|1[0-2])\//);
  if (path) return iso(path[1], Number(path[2]) - 1);
  const words = `${url.replace(/[-_/]/g, ' ')} ${text}`.toLowerCase();
  const dayFirst = words.match(new RegExp(String.raw`\b(\d{1,2})(?:st|nd|rd|th)?\s+${MONTH},?\s+((?:19|20)\d\d)\b`));
  if (dayFirst) return iso(dayFirst[3], MONTHS.indexOf(dayFirst[2]), dayFirst[1]);
  const monthFirst = words.match(new RegExp(String.raw`\b${MONTH}\s+(?:(\d{1,2})(?:st|nd|rd|th)?,?\s+)?((?:19|20)\d\d)\b`));
  if (monthFirst) return iso(monthFirst[3], MONTHS.indexOf(monthFirst[1]), monthFirst[2]);
  return null;
}

export type ListedLink = { title: string; url: string; description: string; publishedAt: string | null };

/**
 * A curated markdown list such as github.com/danluu/post-mortems: lines like "[Name](url). What happened."
 * Only the part under the heading whose anchor is `heading` (all of it when ''); links with no description are skipped.
 */
export function linksInMarkdown(markdown: string, heading: string): ListedLink[] {
  const out: ListedLink[] = [];
  let inside = !heading;
  for (const line of markdown.split('\n')) {
    const h = line.match(/^#{2,6}\s+(.+?)\s*#*$/);
    if (h) {
      if (heading) inside = headingSlug(h[1]) === heading;
      continue;
    }
    const m = inside && line.match(/^\s*(?:[-*]\s+)?\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)\.?\s+(\S.*)$/);
    if (!m) continue;
    const [, name, url, description] = m;
    const sentence = description.match(/^.*?[.!?](?=\s|$)/)?.[0] ?? description;
    out.push({ title: `${name.trim()}: ${sentence.length > 160 ? `${sentence.slice(0, 157)}…` : sentence}`, url, description: description.trim(), publishedAt: dateIn(url, description) });
  }
  return out;
}
