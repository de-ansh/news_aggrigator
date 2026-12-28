// Independent DOM-to-document renderer. Runs only on the user-selected active tab.
// No networking, cookies, hidden app state, browser history, private API or paywall queries.
export function captureVisibleArticle() {
  const source = new URL(location.href);
  const id = source.pathname.match(/(?:-|\/)([a-f0-9]{12})\/?$/i)?.[1]?.toLowerCase();
  const host = source.hostname;
  const medium = host === 'medium.com' || host.endsWith('.medium.com') || host === 'levelup.gitconnected.com';
  const publicHttps = u => u.protocol === 'https:' && !u.username && !u.password && !u.port &&
    u.hostname.includes('.') && !u.hostname.endsWith('.') && !/^[\d.]+$/.test(u.hostname) && !u.hostname.includes(':') &&
    !/\.(?:local|internal|localhost|test|home|lan)$/.test(u.hostname);
  if (!publicHttps(source) || source.pathname === '/' || (medium && !id) ||
      /freedium|paywall|unpaywall|bypass|mirror|archive\.(?:is|ph|today)/i.test(host)) {
    return { error: 'Open the actual author or publisher article, not a mirror or private URL.' };
  }
  source.search = ''; source.hash = '';
  const canonical = medium ? 'https://medium.com/p/' + id : source.href;
  const visible = el => {
    if (el.hidden || el.getAttribute('aria-hidden') === 'true') return false;
    const s = getComputedStyle(el);
    if (s.display === 'none' || s.visibility !== 'visible' || s.opacity === '0' || s.contentVisibility === 'hidden') return false;
    return s.display === 'contents' || [...el.getClientRects()].some(r => r.width > 1 && r.height > 1);
  };
  const safeUrl = (value) => {
    if (!value) return '';
    try {
      const u = new URL(value, location.href);
      if (!publicHttps(u)) return '';
      for (const k of [...u.searchParams.keys()]) {
        if (/^(?:sk|gi|source|token|access_token|key|signature|session|auth|utm_.*)$/i.test(k)) u.searchParams.delete(k);
      }
      return u.href;
    } catch { return ''; }
  };
  const roots = [...document.querySelectorAll('article')].filter(visible);
  // Independent technical blogs and documentation often use a single semantic main
  // instead of an article element. Never expand the Medium capture to whole-page fallback.
  if (!medium && roots.length === 0) {
    const mains = [...document.querySelectorAll('main,[role="main"]')].filter(el => visible(el) && el.querySelector('h1') && el.querySelectorAll('p').length >= 3);
    if (mains.length === 1) roots.push(mains[0]);
  }
  const article = roots.sort((a,b) => b.innerText.length - a.innerText.length)[0];
  if (!article) return { error: 'The article has not loaded, or the page is a sign-in/security challenge.' };
  let friendLink = null;
  for (const a of medium ? article.querySelectorAll('a[href]') : []) {
    if (!visible(a) || !/friend link|read.{0,50}free|non.member.{0,60}read|free .{0,20}(?:version|article)/i.test(a.parentElement?.innerText ?? '')) continue;
    try {
      const u = new URL(a.href), otherId = u.pathname.match(/(?:-|\/)([a-f0-9]{12})\/?$/i)?.[1]?.toLowerCase();
      if (u.protocol !== 'https:' || u.username || u.password || u.port || !(u.hostname === 'medium.com' || u.hostname.endsWith('.medium.com')) || otherId !== id || !u.searchParams.get('sk')) continue;
      const token = u.searchParams.get('sk'); u.search = ''; u.hash = ''; u.searchParams.set('sk', token); friendLink = u.href; break;
    } catch { /* only explicit same-story access links */ }
  }
  // Explicit lock prompts must never be treated as full article content.
  const text = article.innerText;
  const lock = /read (?:the full|this) story (?:with|as) (?:a |an )?member|unlock (?:the|this) (?:full )?story|become a member to (?:read|continue)|sign in to (?:read|continue reading)|subscribe to continue reading/i;
  if (lock.test(text) || lock.test(document.body.innerText)) return { error: 'The publisher is showing an access restriction. Open its legitimate free link or sign in first.', friendLink };
  const title = (article.querySelector('h1')?.innerText || document.title).trim().slice(0,500);
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  if (!title || words < 50) return { error: 'The visible article is too short to save as a full article.', friendLink };
  const escape = s => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  const allowed = new Set(['H1','H2','H3','H4','H5','H6','P','BR','HR','UL','OL','LI','BLOCKQUOTE','PRE','CODE','A','STRONG','EM','B','I','U','S','DEL','SUP','SUB','KBD','SAMP','IMG','FIGURE','FIGCAPTION','TABLE','CAPTION','THEAD','TBODY','TFOOT','TR','TH','TD','DIV','SPAN']);
  const skip = new Set(['SCRIPT','STYLE','TEMPLATE','NOSCRIPT','FORM','INPUT','BUTTON','NAV','ASIDE','FOOTER','SVG','OBJECT','EMBED','VIDEO','AUDIO']);
  let nodes = 0;
  const render = (n, depth = 0) => {
    if (++nodes > 20000 || depth > 80) throw Error('Article structure is too large.');
    if (n.nodeType === 3) return escape(n.nodeValue ?? '');
    if (n.nodeType !== 1 || !visible(n) || skip.has(n.tagName)) return '';
    const tag = n.tagName.toLowerCase();
    if (tag === 'iframe') {
      const url = safeUrl(n.getAttribute('src') ?? '');
      return url ? '<p><a href="' + escape(url) + '">Open embedded content</a></p>' : '';
    }
    if (tag === 'img') {
      const url = safeUrl(n.currentSrc || n.getAttribute('src') || '');
      return url ? '<img src="' + escape(url) + '" alt="' + escape(n.getAttribute('alt') || '') + '">' : '';
    }
    if (tag === 'pre') return '<pre><code>' + escape(n.innerText) + '</code></pre>';
    const children = [...n.childNodes].map(c => render(c, depth + 1)).join('');
    if (!allowed.has(n.tagName)) return children;
    if (tag === 'br' || tag === 'hr') return '<' + tag + '>';
    let attrs = '';
    if (tag === 'a') { const url = safeUrl(n.getAttribute('href') ?? ''); if (url) attrs = ' href="' + escape(url) + '"'; }
    if (tag === 'th' || tag === 'td') for (const k of ['colspan','rowspan']) {
      const v = Number(n.getAttribute(k)); if (Number.isInteger(v) && v > 1 && v <= 20) attrs += ' ' + k + '="' + v + '"';
    }
    if (tag === 'ol') { const start = Number(n.getAttribute('start')); if (Number.isInteger(start) && start > 0 && start < 10000) attrs = ' start="' + start + '"'; }
    return '<' + tag + attrs + '>' + children + '</' + tag + '>';
  };
  try {
    const html = [...article.childNodes].map(n => render(n)).join('');
    if (!html || html.length > 400000) return {error:'Article exceeds the capture limit.', friendLink};
    const author = document.querySelector('meta[name="author"]')?.getAttribute('content')?.trim().slice(0,200);
    return { url: canonical, title, html, author: author || undefined, words, friendLink };
  } catch (e) { return { error: e instanceof Error ? e.message : 'Could not capture the visible article.', friendLink }; }
}
