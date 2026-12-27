import { JSDOM } from 'jsdom';
import { Readability } from '@mozilla/readability';
import sanitizeHtml from 'sanitize-html';
import { prisma, disconnectPrisma } from '../lib/prisma.js';

const FETCH_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.5',
  'Accept-Encoding': 'gzip, deflate',
  Connection: 'keep-alive',
};

const SANITIZE_OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'p', 'br', 'hr',
    'ul', 'ol', 'li',
    'blockquote', 'pre', 'code',
    'a', 'strong', 'em', 'b', 'i', 'u', 's',
    'img', 'figure', 'figcaption',
    'table', 'thead', 'tbody', 'tr', 'th', 'td',
    'div', 'span',
  ],
  allowedAttributes: {
    a: ['href', 'title'],
    img: ['src', 'alt', 'title', 'width', 'height'],
    '*': ['class'],
  },
  allowedSchemes: ['http', 'https', 'data'],
  transformTags: {
    a: (tagName, attribs) => ({
      tagName,
      attribs: {
        ...attribs,
        target: '_blank',
        rel: 'noopener noreferrer',
      },
    }),
  },
};

function resolveUrl(base: string, relative: string): string {
  try {
    return new URL(relative, base).href;
  } catch {
    return relative;
  }
}

function fixRelativeUrls(html: string, baseUrl: string): string {
  const dom = new JSDOM(html);
  const doc = dom.window.document;

  doc.querySelectorAll('img[src]').forEach((img) => {
    const src = img.getAttribute('src');
    if (src && !src.startsWith('http') && !src.startsWith('data:')) {
      img.setAttribute('src', resolveUrl(baseUrl, src));
    }
    const lazySrc = img.getAttribute('data-src') || img.getAttribute('data-lazy-src');
    if (lazySrc) {
      img.setAttribute('src', resolveUrl(baseUrl, lazySrc));
    }
  });

  doc.querySelectorAll('a[href]').forEach((a) => {
    const href = a.getAttribute('href');
    if (href && !href.startsWith('http') && !href.startsWith('#') && !href.startsWith('mailto:')) {
      a.setAttribute('href', resolveUrl(baseUrl, href));
    }
  });

  return doc.body.innerHTML;
}

async function fetchHtml(url: string): Promise<string> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);

  try {
    const response = await fetch(url, {
      headers: FETCH_HEADERS,
      redirect: 'follow',
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const html = await response.text();
    
    if (!html || html.length < 100) {
      throw new Error('Response too short or empty');
    }

    return html;
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : 'Unknown error';
    if (errorMsg.includes('abort')) {
      throw new Error('Request timeout (15s)');
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

interface ExtractedContent {
  cleanHtml: string;
  plainText: string;
  leadImage: string | null;
  author: string | null;
  wordCount: number;
}

function extractContent(html: string, url: string): { content: ExtractedContent; error: null } | { content: null; error: string } {
  try {
    const dom = new JSDOM(html, { url });
    const reader = new Readability(dom.window.document, {
      charThreshold: 100,
    });

    const article = reader.parse();

    if (!article || !article.content) {
      return { content: null, error: 'No content extracted by Readability' };
    }

    let cleanHtml = fixRelativeUrls(article.content, url);
    cleanHtml = sanitizeHtml(cleanHtml, SANITIZE_OPTIONS);

    const textDom = new JSDOM(cleanHtml);
    const plainText = textDom.window.document.body.textContent || '';
    const wordCount = plainText
      .trim()
      .split(/\s+/)
      .filter((w) => w.length > 0).length;

    if (wordCount < 50) {
      return { content: null, error: `Content too short (${wordCount} words)` };
    }

    let leadImage: string | null = null;
    const firstImg = textDom.window.document.querySelector('img[src]');
    if (firstImg) {
      leadImage = firstImg.getAttribute('src');
    }

    return {
      content: {
        cleanHtml,
        plainText: plainText.trim(),
        leadImage,
        author: article.byline || null,
        wordCount,
      },
      error: null,
    };
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : 'Unknown error';
    return { content: null, error: `Parse error: ${errorMsg}` };
  }
}

async function processArticle(article: { id: number; title: string; canonicalUrl: string }): Promise<boolean> {
  try {
    const html = await fetchHtml(article.canonicalUrl);

    await prisma.article.update({
      where: { id: article.id },
      data: { status: 'fetched' },
    });

    const result = extractContent(html, article.canonicalUrl);

    if (!result.content) {
      console.log(`  ✗ ${article.title.substring(0, 50)}: ${result.error}`);
      await prisma.article.update({
        where: { id: article.id },
        data: { status: 'extract_failed' },
      });
      return false;
    }

    const content = result.content;

    await prisma.articleContent.upsert({
      where: { articleId: article.id },
      update: {
        cleanHtml: content.cleanHtml,
        plainText: content.plainText,
        leadImage: content.leadImage,
        author: content.author,
        wordCount: content.wordCount,
      },
      create: {
        articleId: article.id,
        cleanHtml: content.cleanHtml,
        plainText: content.plainText,
        leadImage: content.leadImage,
        author: content.author,
        wordCount: content.wordCount,
      },
    });

    await prisma.article.update({
      where: { id: article.id },
      data: { status: 'extracted' },
    });

    console.log(`  ✓ ${article.title.substring(0, 50)}: ${content.wordCount} words`);
    return true;
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : 'Unknown error';
    console.log(`  ✗ ${article.title.substring(0, 50)}: ${errorMsg}`);
    await prisma.article.update({
      where: { id: article.id },
      data: { status: 'fetch_failed' },
    });
    return false;
  }
}

async function extractAllPending() {
  const articles = await prisma.article.findMany({
    where: { status: 'pending' },
    orderBy: { createdAt: 'asc' },
    take: 20,
  });

  if (articles.length === 0) {
    console.log('No pending articles to process.');
    return;
  }

  console.log(`Processing ${articles.length} articles...\n`);

  let success = 0;
  for (const article of articles) {
    if (await processArticle(article)) {
      success++;
    }
    await new Promise((r) => setTimeout(r, 500));
  }

  console.log(`\nDone. ${success}/${articles.length} articles extracted successfully.`);
}

extractAllPending()
  .catch(console.error)
  .finally(() => disconnectPrisma());
