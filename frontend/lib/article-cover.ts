const place = (url: string) => { try { const u = new URL(url); return u.protocol === 'https:' || u.protocol === 'http:' ? u.origin + u.pathname : null; } catch { return null; } };

/** The article's share picture, when its text doesn't already show the same picture (at any size). */
export function articleCover(leadImage: string | null | undefined, html: string | null | undefined): string | null {
  const cover = leadImage ? place(leadImage) : null;
  if (!cover) return null;
  for (const m of (html ?? '').matchAll(/<img\b[^>]*\bsrc="([^"]+)"/gi)) if (place(m[1].replace(/&amp;/g, '&')) === cover) return null;
  return leadImage!;
}
