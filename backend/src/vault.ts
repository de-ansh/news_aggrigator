import {textMatch} from './lib/text-match.js';
import type { FastifyInstance } from 'fastify';
import type { PrismaClient } from '@prisma/client';

const LIMIT = 30;
const kinds = ['highlights', 'notes', 'books', 'articles'] as const;
type Kind = typeof kinds[number];
export type VaultItem = {
  key: string; kind: 'book' | 'article'; title: string; source: string;
  excerpt: string; note: string; position: string; tags: string[];
  type: 'highlight' | 'bookmark' | 'note' | 'book' | 'saved article'; id: number;
  date: string;
};
const bounded = (v: string | null | undefined, max: number) => (v ?? '').slice(0, max);
const bookSelect = { id: true, title: true, author: true, collections: { take: 30, select: { collection: { select: { name: true, userEmail: true } } } } } as const;
const articleSelect = { id: true, title: true, source: { select: { title: true } } } as const;
type Book = { id: number; title: string; author: string; collections: { collection: { name: string; userEmail: string } }[] };
type Article = { id: number; title: string; source: { title: string } };
const book = (b: Book, email: string) => ({ kind: 'book' as const, id: b.id, title: bounded(b.title, 400), source: bounded(b.author, 300),
  tags: b.collections.filter(c => c.collection.userEmail === email).slice(0, 30).map(c => bounded(c.collection.name, 100)) });
const article = (a: Article) => ({ kind: 'article' as const, id: a.id, title: bounded(a.title, 400), source: bounded(a.source.title, 300), tags: [] as string[] });
const iso = (date: Date | null) => date?.toISOString() ?? '';
const content = (x: { id: number; excerpt: string; note: string; position: string; updatedAt: Date }) => ({
  excerpt: bounded(x.excerpt, 4000), note: bounded(x.note, 4000), position: bounded(x.position, 500), date: iso(x.updatedAt)
});

export async function vaultRoutes(app: FastifyInstance, { db }: { db: PrismaClient }) {
  app.post<{ Body: { kind?: string; q?: string; page?: string } }>('/api/vault/search', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const email = request.userEmail;
    if (!email) return reply.code(401).send({ error: 'Not signed in' });
    const { kind = 'highlights', q = '', page = '1' } = request.body ?? {};
    if (!kinds.includes(kind as Kind) || typeof q !== 'string' || q.length > 120 || !/^[1-9]\d{0,3}$/.test(page))
      return reply.code(400).send({ error: 'Invalid vault search' });
    const skip = (Number(page) - 1) * LIMIT, query = q.trim(), match = textMatch({contains:query});
    const filterBook = { userEmail: email, ...(query ? { OR: [{ title: match }, { author: match }, { collections: { some: { collection: { userEmail: email, name: match } } } }] } : {}) };
    let items: VaultItem[] = [], total = 0;
    if (kind === 'books') {
      const [rows, count] = await Promise.all([db.book.findMany({ where: filterBook, select: { ...bookSelect, addedAt: true }, orderBy: [{ addedAt: 'desc' }, { id: 'desc' }], skip, take: LIMIT }), db.book.count({ where: filterBook })]);
      items = rows.map(b => ({ ...book(b, email), key: 'b'+b.id, type: 'book', excerpt: '', note: '', position: '', date: iso(b.addedAt) }));
      total = count;
    } else if (kind === 'articles') {
      const where = { userEmail: email, isStarred: true, ...(query ? { OR: [{ article: { title: match } }, { article: { source: { title: match } } }, { notes: match }, { collections: { some: { collection: { userEmail: email, name: match } } } }] } : {}) };
      const [rows, count] = await Promise.all([db.userArticleState.findMany({ where, select: { id:true, article: { select: articleSelect }, notes: true, starredAt: true, collections: { where: { collection: { userEmail: email } }, take: 30, select: { collection: { select: { name: true } } } } }, orderBy: [{ starredAt: {sort:'desc',nulls:'last'} }, { id: 'desc' }], skip, take: LIMIT }), db.userArticleState.count({ where })]);
      items = rows.map(s => ({ ...article(s.article), tags:s.collections.map(c=>bounded(c.collection.name,100)), key: 's'+s.id, type:'saved article', excerpt:'', note: bounded(s.notes,4000), position:'', date:iso(s.starredAt) }));
      total = count;
    } else {
      // Each source has its own stable page; merging three bounded lists gives predictable memory and query cost.
      const bookmark = kind === 'notes' ? { note: { not: '' } } : { kind: 'highlight' };
      const am = { userEmail: email, ...(kind === 'notes' ? { note: { not: '' } } : {}), ...(query ? { OR: [{ excerpt: match }, { note: match }, { article: { title: match } }] } : {}) };
      const bm = { book: { userEmail: email }, ...bookmark, ...(query ? { OR: [{ excerpt: match }, { note: match }, { book: { title: match } }, { book: { author: match } }] } : {}) };
      const an = { userEmail: email, AND: [{ notes: { not: null } }, { notes: { not: '' } }], ...(query ? { OR: [{ notes: match }, { article: { title: match } }] } : {}) };
      const [a,b,n,ac,bc,nc] = await Promise.all([
        db.articleMark.findMany({ where:am, include:{article:{select:articleSelect}}, orderBy:[{updatedAt:'desc'},{id:'desc'}], skip,take:LIMIT }),
        db.bookMark.findMany({where:bm,include:{book:{select:bookSelect}},orderBy:[{updatedAt:'desc'},{id:'desc'}],skip,take:LIMIT}),
        kind==='notes' ? db.userArticleState.findMany({where:an,select:{id:true,article:{select:articleSelect},notes:true,starredAt:true,readAt:true},orderBy:{id:'desc'},skip,take:LIMIT}) : [],
        db.articleMark.count({where:am}),db.bookMark.count({where:bm}),kind==='notes'?db.userArticleState.count({where:an}):0
      ]);
      items = [...a.map(x=>({...article(x.article),...content(x),key:'a'+x.id,type:'highlight' as const})),
        ...b.map(x=>({...book(x.book,email),...content(x),key:'m'+x.id,type:x.kind==='bookmark'?'bookmark' as const:'highlight' as const})),
        ...n.map(x=>({...article(x.article),key:'n'+x.id,type:'note' as const,excerpt:'',note:bounded(x.notes,4000),position:'',date:iso(x.readAt??x.starredAt)}))];
      items.sort((a,b)=>b.date.localeCompare(a.date)||a.key.localeCompare(b.key));
      total = Math.max(ac,bc,nc); // page count per source, not a misleading global pagination
    }
    return {items, hasMore: skip+LIMIT<total, page:Number(page)};
  });

  app.get('/api/vault/review', async (request,reply)=>{
    reply.header('Cache-Control','no-store');
    const email=request.userEmail;
    if (!email) return reply.code(401).send({error:'Not signed in'});
    const day=Math.floor(Date.now()/86400000), aw={userEmail:email}, bw={book:{userEmail:email},kind:'highlight'};
    const [ac,bc]=await Promise.all([db.articleMark.count({where:aw}),db.bookMark.count({where:bw})]);
    const size=ac+bc, indices=Array.from({length:Math.min(3,size)},(_,i)=>(day*3+i)%size);
    const results=await Promise.all(indices.map(async index=>{
      if(index<ac){const x=await db.articleMark.findFirst({where:aw,orderBy:{id:'asc'},skip:index,include:{article:{select:articleSelect}}});return x?{...article(x.article),...content(x),key:'a'+x.id,type:'highlight' as const}:null;}
      const x=await db.bookMark.findFirst({where:bw,orderBy:{id:'asc'},skip:index-ac,include:{book:{select:bookSelect}}});return x?{...book(x.book,email),...content(x),key:'m'+x.id,type:'highlight' as const}:null;
    }));
    return {items:results.filter(Boolean)};
  });
}
