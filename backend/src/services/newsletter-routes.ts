import { createHash } from 'node:crypto';
import type { FastifyPluginAsync } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { JSDOM } from 'jsdom';
import sanitizeHtml from 'sanitize-html';
import { canonicalCapturedUrl } from './captured-article.js';
import { MediumProblem } from './medium.js';

type Newsletter = { title?: string; publication?: string; url?: string; format: 'text' | 'html' | 'eml'; content: string; authorized: true };
class NewsletterProblem extends Error {}
const MAX = 350_000;
const removeUrls = (text: string) => text.replace(/(?:https?:\/\/|www\.)[^\s<>"']+/gi, '[link removed]');
const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function decodeMessage(raw: string): { title: string; format: 'text' | 'html'; content: string } {
  const normalized = raw.replace(/\r\n/g, '\n');
  const split = normalized.indexOf('\n\n');
  if (split < 0 || split > 16000) throw new NewsletterProblem('Unsupported email file. Paste the readable newsletter instead.');
  const headers = new Map<string, string>();
  for (const line of normalized.slice(0, split).replace(/\n[\t ]+/g, ' ').split('\n')) {
    const match = /^([\w-]+):\s*(.*)$/.exec(line);
    if (!match) throw new NewsletterProblem('Invalid email headers.');
    const key = match[1].toLowerCase();
    if (['subject', 'content-type', 'content-transfer-encoding', 'content-disposition'].includes(key)) {
      if (headers.has(key)) throw new NewsletterProblem('Ambiguous email headers.');
      headers.set(key, match[2]);
    }
  }
  const type = headers.get('content-type') ?? 'text/plain; charset=utf-8';
  if (!/^text\/(?:plain|html)(?:\s*;|$)/i.test(type) || /attachment/i.test(headers.get('content-disposition') ?? '')) {
    throw new NewsletterProblem('Only single-part text or HTML emails are supported. Paste multipart messages or newsletters with attachments instead.');
  }
  const charset = /charset\s*=\s*"?([^";\s]+)/i.exec(type)?.[1] ?? 'utf-8';
  if (!/^(utf-8|us-ascii)$/i.test(charset)) throw new NewsletterProblem('Only UTF-8 or ASCII email files are supported. Paste the readable text instead.');
  let body = normalized.slice(split + 2);
  const encoding = (headers.get('content-transfer-encoding') ?? '7bit').toLowerCase();
  try {
    if (encoding === 'base64') {
      const encoded = body.replace(/\s/g, '');
      if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) throw new Error();
      body = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(encoded, 'base64'));
    } else if (encoding === 'quoted-printable') {
      const joined = body.replace(/=\n/g, '');
      if (/=(?![0-9a-f]{2})/i.test(joined) || /[^\x00-\x7f]/.test(joined)) throw new Error();
      const bytes = Buffer.from(joined.replace(/=([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16))), 'latin1');
      body = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } else if (!['7bit', '8bit'].includes(encoding)) throw new Error();
  } catch { throw new NewsletterProblem('Unsupported or damaged email encoding. Paste readable text instead.'); }
  const subject = headers.get('subject') ?? '';
  return { title: subject.includes('=?') ? '' : subject.slice(0, 500), format: /^text\/html/i.test(type) ? 'html' : 'text', content: body };
}

function cleanNewsletter(format: 'html' | 'text', content: string) {
  if (!content.trim() || content.length > MAX) throw new NewsletterProblem('Enter newsletter content (up to 350,000 characters).');
  const input = format === 'text' ? content.split(/\n\s*\n/).map(p => '<p>' + escape(removeUrls(p)).replace(/\n/g, '<br>') + '</p>').join('') : content;
  // No fetch, no remote resources, no active URLs or hidden content from email.
  const dom = new JSDOM(input);
  try {
    const doc = dom.window.document;
    doc.querySelectorAll('script,style,template,noscript,form,input,button,iframe,object,embed,svg,video,audio,img,picture,source,link,meta,[hidden],[aria-hidden="true"],[style*="display:none"],[style*="display: none"],[style*="visibility:hidden"],[style*="visibility: hidden"]').forEach(n => n.remove());
    doc.querySelectorAll('[style]').forEach(el => { if (/display\s*:\s*none|visibility\s*:\s*hidden/i.test(el.getAttribute('style') ?? '')) el.remove(); });
    const walker = doc.createTreeWalker(doc.body, dom.window.NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) walker.currentNode.nodeValue = removeUrls(walker.currentNode.nodeValue ?? '');
    const cleanHtml = sanitizeHtml(doc.body.innerHTML, {
      allowedTags: ['h1','h2','h3','h4','h5','h6','p','br','hr','ul','ol','li','blockquote','pre','code','strong','em','b','i','u','s','del','sup','sub','kbd','samp','figure','figcaption','table','caption','thead','tbody','tfoot','tr','th','td','div','span'],
      allowedAttributes: { th: ['colspan','rowspan'], td: ['colspan','rowspan'], ol: ['start'] },
    });
    const plainText = sanitizeHtml(cleanHtml.replace(/<\/(?:p|li|h[1-6]|div|tr|blockquote|pre)>|<br\s*\/?\s*>/gi, ' '), { allowedTags: [], allowedAttributes: {} })
      .replace(/&(?:amp|lt|gt|quot|#39);/g, e => ({'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&#39;':"'"}[e] ?? e)).replace(/\s+/g, ' ').trim();
    if (!plainText) throw new NewsletterProblem('The newsletter has no readable text.');
    return { cleanHtml, plainText, wordCount: plainText.split(/\s+/).length, leadImage: null, fromFeed: false };
  } finally { dom.window.close(); }
}

export const newsletterRoutes: FastifyPluginAsync<{ db: PrismaClient }> = async (app, { db }) => {
  app.post<{ Body: Newsletter }>('/api/articles/newsletter/import', {
    preHandler: async (req, reply) => { if (!req.isAdmin) return reply.code(403).send({ error: 'Owner only' }); },
    preValidation: async (req, reply) => { if (req.body?.authorized !== true) return reply.code(422).send({error:'Confirm you have permission to save this newsletter.'}); },
    bodyLimit: 600_000,
    schema: { body: { type: 'object', required: ['format','content','authorized'], additionalProperties: false, properties: {
      format: { type: 'string', enum: ['text','html','eml'] }, content: { type:'string', minLength: 1, maxLength: MAX },
      title: { type:'string', maxLength:500 }, publication: { type:'string', maxLength:200 },
      url: { type:'string', maxLength:4096 }, authorized: { type: 'boolean', const: true },
    } } },
  }, async (request, reply) => {
    try {
      // Explicit confirmation; schema validation alone may coerce strings to booleans.
      if (request.body.authorized !== true) return reply.code(422).send({ error: 'Confirm you have permission to save this newsletter.' });
      const { content, format, publication, url } = request.body;
      const decoded = format === 'eml' ? decodeMessage(content) : { title: '', content, format };
      const title = removeUrls(request.body.title?.trim() || decoded.title.trim());
      if (!title) throw new NewsletterProblem('Enter a newsletter title.');
      const canonicalUrl = url?.trim() ? canonicalCapturedUrl(url.trim()) : '';
      const data = cleanNewsletter(decoded.format, decoded.content);
      const author = removeUrls(publication?.trim() ?? '') || null;
      // Duplicate content never overwrites existing highlights or notes.
      const guid = 'newsletter:' + createHash('sha256').update(JSON.stringify([request.userEmail, title, data.plainText])).digest('hex');
      return await db.$transaction(async tx => {
        const source = await tx.source.upsert({ where: { feedUrl:'manual:newsletter' }, update:{}, create:{ type:'manual', feedUrl:'manual:newsletter', title:'Imported newsletters' } });
        if (source.type !== 'manual') throw new NewsletterProblem('Newsletter source unavailable.');
        const article = await tx.article.upsert({ where:{guid}, update:{}, create:{guid,sourceId:source.id,title,canonicalUrl,status:'extracted',publishedAt:new Date(),
          content:{create:{...data,author}}} });
        await tx.userArticleState.upsert({ where:{articleId_userEmail:{articleId:article.id,userEmail:request.userEmail}}, create:{articleId:article.id,userEmail:request.userEmail,isStarred:true,starredAt:new Date()},update:{} });
        return { id: article.id };
      });
    } catch (error) {
      if (error instanceof NewsletterProblem || error instanceof MediumProblem) return reply.code(422).send({error:error.message});
      request.log.error('Newsletter import failed');
      return reply.code(500).send({error:'Could not save the newsletter.'});
    }
  });
};
