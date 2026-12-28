import { JSDOM } from 'jsdom';
import sanitizeHtml from 'sanitize-html';
import { MediumProblem } from './medium.js';

/** Local rendering of user-supplied, authorized article HTML. No network, scripts or embedded frames. */
export function renderCapturedArticle(html: string, baseUrl: string): string {
  if (html.length > 400_000) throw new MediumProblem('Captured article is too large.');
  const dom = new JSDOM(html, { url: baseUrl });
  try {
    const doc = dom.window.document;
    doc.querySelectorAll('script,style,template,noscript,form,input,button,iframe,object,embed,svg,video,audio,[hidden],[aria-hidden="true"],[style*="display:none"],[style*="display: none"],[style*="visibility:hidden"],[style*="visibility: hidden"]').forEach(n => n.remove());
    const safeUrl = (value: string | null) => {
      if (!value) return '';
      try {
        const u = new URL(value, baseUrl);
        if (u.protocol !== 'https:' || u.username || u.password) return '';
        for (const k of [...u.searchParams.keys()]) {
          if (/^(?:sk|gi|source|token|access_token|key|signature|session|auth|utm_.*)$/i.test(k)) u.searchParams.delete(k);
        }
        return u.href;
      } catch { return ''; }
    };
    for (const el of doc.querySelectorAll('a[href],img[src]')) {
      const name = el.tagName === 'A' ? 'href' : 'src';
      const url = safeUrl(el.getAttribute(name));
      if (url) el.setAttribute(name, url); else el.removeAttribute(name);
    }
    return sanitizeHtml(doc.body.innerHTML, {
      allowedTags: ['h1','h2','h3','h4','h5','h6','p','br','hr','ul','ol','li','blockquote','pre','code','a','strong','em','b','i','u','s','del','sup','sub','kbd','samp','img','figure','figcaption','table','caption','thead','tbody','tfoot','tr','th','td','div','span'],
      allowedAttributes: { a: ['href','title','target','rel'], img: ['src','alt','title','width','height'], th: ['colspan','rowspan'], td: ['colspan','rowspan'], ol: ['start'] },
      allowedSchemes: ['https'],
      allowProtocolRelative: false,
      transformTags: { a: (tagName, attribs) => ({ tagName, attribs: { ...attribs, target: '_blank', rel: 'noopener noreferrer' } }) },
    });
  } finally { dom.window.close(); }
}
