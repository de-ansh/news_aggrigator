import type { MaintenanceQueue } from '../lib/maintenance.js';
import { francAll } from 'franc-min';
import { Prisma, type PrismaClient } from '@prisma/client';

/** Keep uncertain articles in the database, but out of the automatic English feed. */
export type ArticleLanguage = 'eng' | 'other' | 'und';
const MAX_SAMPLE = 3000;
const ENGLISH_FUNCTION_WORDS = new Set('a an the of to for on in at by with from and or but as is are was were be been being have has had can could would should will may might must this that these those it its you your we our they their he she not no how what why when where which who more than into about without after before through over under between during if so because there here some any each all both do does did'.split(' '));

/** Inspect bounded local prose, not URL/code tokens or site-wide HTML language claims. */
function prose(value: string) {
  return value.slice(0, MAX_SAMPLE)
    .replace(/```[\s\S]*?(?:```|$)/g, ' ')
    .replace(/`[^`\n]*`/g, ' ')
    .replace(/(?:https?:\/\/|www\.)\S+/gi, ' ')
    .replace(/\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/gi, ' ')
    .replace(/<[^>]{0,500}>/g, ' ')
    .replace(/&(?:#\d+|#x[0-9a-f]+|[a-z]{2,12});/gi, ' ')
    .replace(/^.*(?:=>|\b(?:import|const|let|var|return)\s+\w+\s*[=(]|[{}][;\s]*$).*$/gm, line => line.length < 240 ? ' ' : line)
    .replace(/\b[\p{L}\p{N}]+(?:[._:/\\][\p{L}\p{N}]+)+\b/gu, ' ')
    .replace(/\b[A-Z][A-Z0-9_-]{1,}\b/g, ' ')
    .replace(/[^\p{L}\p{M}\s']/gu, ' ')
    .replace(/\s+/g, ' ').trim();
}
function letters(text: string) {
  const all = text.match(/\p{L}/gu)?.length ?? 0;
  const latin = text.match(/\p{Script=Latin}/gu)?.length ?? 0;
  return { all, foreign: all-latin };
}
function englishWords(text: string) {
  const words = text.toLowerCase().match(/\b[a-z]+\b/g) ?? [];
  return { count: words.length, glue: words.filter(w => ENGLISH_FUNCTION_WORDS.has(w)).length };
}
function identify(text: string, short = false): ArticleLanguage {
  const { all, foreign } = letters(text);
  if (all >= 5 && foreign / all >= 0.35) return 'other';
  if (all < 15) return 'und';
  const ranked = francAll(text, { minLength: 15 });
  const first = ranked[0];
  if (!first || first[0] === 'und') return 'und';
  const margin = first[1] - (ranked[1]?.[1] ?? 0);
  const words = englishWords(text);
  if (first[0] === 'eng' && margin >= 0.035 && words.glue >= 2 && words.glue/Math.max(1,words.count) >= 0.05) return 'eng';
  // A high-confidence non-English result needs enough prose; short technical
  // titles and ambiguous Latin-script input are left uncertain, not guessed.
  if (first[0] !== 'eng' && all >= (short ? 45 : 60) && margin >= (short ? 0.12 : 0.05)) return 'other';
  return 'und';
}
export function articleLanguage(title: string, body = ''): ArticleLanguage {
  const safeTitle = prose(title);
  const safeBody = prose(body);
  const t = letters(safeTitle), b = letters(safeBody);
  // A predominantly non-Latin title or article is not an English feed entry,
  // even if it contains familiar English technical terms.
  if (t.all >= 5 && t.foreign/t.all >= 0.35) return 'other';
  if (b.all >= 20 && b.foreign/b.all >= 0.35) return 'other';
  if (identify(safeTitle,true)==='other') return 'other';
  const bodyResult = identify(safeBody);
  if (bodyResult !== 'und') return bodyResult;
  // Repeated terminology can flatten n-gram margins. When the whole
  // sample was uncertain, require agreement across separated windows.
  // A strong opposing window keeps mixed-language prose out of the feed.
  if (safeBody.length >= 300) {
    const windows = [safeBody.slice(0,240), safeBody.slice(Math.floor((safeBody.length-240)/2),Math.floor((safeBody.length-240)/2)+240), safeBody.slice(-240)].map(w=>identify(w));
    if (!windows.includes('other') && windows.filter(w=>w==='eng').length >= 2) return 'eng';
    if (!windows.includes('eng') && windows.filter(w=>w==='other').length >= 2) return 'other';
    if (windows.includes('other') && windows.includes('eng')) return 'und';
  }
  const together = identify((safeTitle + ' ' + safeBody).slice(0,MAX_SAMPLE));
  if (together !== 'und') return together;
  if (b.all < 25) return identify(safeTitle,true);
  return 'und';
}

const BATCH = 200;
type Unclassified = { id: number; title: string; body: string | null };

/** Backfill only unclassified extracted feed rows, newest first. It is restartable
 * and writes only the new metadata field. No network calls; no text is logged. */
export async function classifyUnclassifiedArticles(db: PrismaClient, requested = BATCH): Promise<number> {
  const limit = Math.min(BATCH, Math.max(1, Math.trunc(requested) || BATCH));
  const rows = await db.$queryRaw<Unclassified[]>`
    SELECT a.id, substr(a.title,1,3000) AS title, substr(c.plain_text,1,3000) AS body
    FROM articles AS a
    JOIN sources AS s ON s.id = a.source_id
    LEFT JOIN article_content AS c ON c.article_id = a.id
    WHERE a.status = 'extracted' AND a.language IS NULL AND s.type <> 'manual'
    ORDER BY a.published_at DESC NULLS LAST, a.id DESC
    LIMIT ${limit}`;
  const classified: {id:number;language:ArticleLanguage}[] = [];
  for (const row of rows) {
    classified.push({ id: row.id, language: articleLanguage(row.title, row.body ?? '') });
    if (classified.length % 20 === 0) await new Promise<void>(resolve => setImmediate(resolve));
  }
  // Classifications are independent and restartable. Use bounded standalone
  // statements, not Prisma's array transaction: when a rollback-journal
  // COMMIT is blocked by an external reader, Prisma 6's array transaction
  // can leave the pooled connection holding an uncommitted write transaction.
  // Group by the computed value, preserving the conditional null/status guard.
  for (let i=0; i<classified.length; i+=50) {
    const group=classified.slice(i,i+50);
    for (const language of ['eng','other','und'] as const) {
      const ids=group.filter(row=>row.language===language).map(row=>row.id);
      // Prisma updateMany itself can use an internal transaction, so issue
      // a single parameter-bound SQL statement (all values are bound).
      if (ids.length) await db.$executeRaw`
        UPDATE articles SET language=${language}
        WHERE id IN (${Prisma.join(ids)}) AND status='extracted' AND language IS NULL`;
    }
  }
  return rows.length;
}

export function startArticleLanguageBackfill(db: PrismaClient, queue: MaintenanceQueue) {
  const run = async () => {
    let delay = 5*60_000;
    try {
      await queue.schedule('language', async () => {
        if (await classifyUnclassifiedArticles(db) > 0) delay = 2000;
      });
    } catch {
      console.warn('[Language] Could not classify article metadata; will retry.');
      delay = 60_000;
    }
    setTimeout(() => void run(),delay).unref();
  };
  void run();
}
