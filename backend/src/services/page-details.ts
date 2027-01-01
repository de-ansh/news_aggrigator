/** The share image and author a page declares for itself, for when the article body has neither. */
export type PageDetails = { image: string | null; author: string | null };

const ARTICLE = /^(?:Article|BlogPosting|NewsArticle|TechArticle|Report|ScholarlyArticle|SocialMediaPosting|WebPage)$/;

function imageUrl(value: unknown, base: string): string | null {
  if (typeof value !== 'string' || !value.trim() || value.length > 2000) return null;
  try {
    const u = new URL(value.trim(), base);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
  } catch { return null; }
}

function authorName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const name = value.replace(/\s+/g, ' ').trim();
  // article:author is often a profile link, not a name.
  return name && name.length <= 200 && !/^https?:\/\//i.test(name) ? name : null;
}

const first = <T>(v: unknown, pick: (x: unknown) => T | null): T | null => {
  for (const x of Array.isArray(v) ? v.slice(0, 5) : [v]) { const found = pick(x); if (found) return found; }
  return null;
};

export function pageDetails(doc: Document, base: string): PageDetails {
  const meta = (selector: string) => [...doc.querySelectorAll(selector)].map(el => el.getAttribute('content') ?? el.getAttribute('href'));
  let image = first(meta('meta[property="og:image"],meta[name="og:image"],meta[property="og:image:url"],meta[property="og:image:secure_url"],meta[name="twitter:image"],meta[property="twitter:image"],meta[name="twitter:image:src"],link[rel="image_src"]'), v => imageUrl(v, base));
  let author = first(meta('meta[name="author"],meta[property="article:author"],meta[name="article:author"],meta[name="parsely-author"],meta[name="sailthru.author"]'), authorName);
  if (image && author) return { image, author };
  // JSON-LD is read as data only; a malformed block is skipped.
  const visit = (node: unknown, depth: number) => {
    if (depth > 4 || !node || typeof node !== 'object' || (image && author)) return;
    if (Array.isArray(node)) { node.slice(0, 20).forEach(n => visit(n, depth + 1)); return; }
    const o = node as Record<string, unknown>;
    const types = Array.isArray(o['@type']) ? o['@type'] : [o['@type']];
    if (types.some(t => typeof t === 'string' && ARTICLE.test(t))) {
      image ??= first(o.image, x => imageUrl(typeof x === 'object' && x ? (x as { url?: unknown }).url : x, base));
      author ??= first(o.author, x => authorName(typeof x === 'object' && x ? (x as { name?: unknown }).name : x));
    }
    if (o['@graph']) visit(o['@graph'], depth + 1);
  };
  for (const script of [...doc.querySelectorAll('script[type="application/ld+json"]')].slice(0, 8)) {
    const text = script.textContent ?? '';
    if (text.length > 200_000) continue;
    try { visit(JSON.parse(text), 0); } catch { /* not valid JSON-LD */ }
  }
  return { image, author };
}
