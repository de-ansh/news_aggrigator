// An e-book of saved articles, for Amazon's Send to Kindle (which takes EPUB and converts it itself).
import { buildEpub, escapeXml, type Chapter } from './convert/epub.ts';

export type KindleArticle = { title: string; source: string; author: string | null; url: string; html: string };

/** `toXhtml` turns an article's HTML body into well-formed XHTML (the browser's DOM does it; Kindle refuses loose HTML). */
export async function kindleEpub(bookTitle: string | null, articles: KindleArticle[], toXhtml: (html: string) => string): Promise<ArrayBuffer> {
  if (!articles.length) throw new Error('No articles to put in the book.');
  const chapters: Chapter[] = articles.map((a, i) => {
    const byline = [a.source, a.author].filter(Boolean).join(' · ');
    return {
      id: `article${i + 1}`,
      href: `article${i + 1}.xhtml`,
      html: `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="en"><head><title>${escapeXml(a.title)}</title></head><body>
<h1>${escapeXml(a.title)}</h1>${byline ? `<p><em>${escapeXml(byline)}</em></p>` : ''}${a.url ? `<p><small>Original: ${escapeXml(a.url)}</small></p>` : ''}
${toXhtml(a.html)}
</body></html>`,
    };
  });
  const single = articles.length === 1 ? articles[0] : null;
  return buildEpub(
    { title: bookTitle ?? single?.title ?? 'Clean Reader', author: single?.author ?? undefined },
    chapters,
    [],
    chapters.map((c, i) => ({ href: c.href, title: articles[i].title })),
  );
}

export function kindleFileName(title: string): string {
  const name = title.replace(/[^\p{L}\p{N}]+/gu, ' ').trim().slice(0, 80).trim();
  return (name || 'Clean Reader') + '.epub';
}
