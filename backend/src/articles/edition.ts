import type { FastifyInstance } from 'fastify';
import type { Prisma, PrismaClient } from '@prisma/client';
import { feedWhere } from './feed-filter.js';
import { muteFilter } from './mutes.js';
import { DAY, similar, type InboxArticle } from './inbox.js';

export const EDITION_WINDOW = 1000;
export const EDITION_HOURS = 48;
export const PER_LANE = 3;
export const PER_SOURCE = 2;
const specs = [
  { id: 'agents', label: 'Applied AI & agents', signals: [
    ['Agent architecture', /\b(?:agentic|(?:ai|coding|llm) agents?|agent (?:architecture|workflows?|systems?|orchestration)|tool[- ]calling|function[- ]calling|mcp|langgraph|agent loops?|multi[- ]agent)\b/i, 5],
    ['AI evaluation & reliability', /\b(?:evals?|evaluations?|guardrails?|prompt engineering|structured outputs?|hallucinations?|llm testing)\b/i, 4],
    ['LLM applications', /\b(?:llms?|language models?|ai coding|coding assistants?|copilots?|generative ai|ai engineering)\b/i, 3],
  ] },
  { id: 'ml', label: 'ML & retrieval systems', signals: [
    ['Retrieval & ranking', /\b(?:vector search|vector databases?|embeddings?|rerank(?:ing|ers?)?|rescoring|rag|retrieval|ann|nearest neighbou?rs?|semantic search|faiss|pgvector)\b/i, 5],
    ['Vision & multimodal', /\b(?:computer vision|multimodal|segmentation|image[- ]text|visual search|clip|sam3|vision models?)\b/i, 5],
    ['Model infrastructure', /\b(?:inference|quantization|fine[- ]tun(?:ing|ed)|model training|training models?|transformers?|self[- ]attention|attention mechanisms?|gpu|vram|model compression|distillation|token throughput|machine learning|deep learning|neural networks?)\b/i, 4],
  ] },
  { id: 'backend', label: 'Backend & distributed systems', signals: [
    ['Distributed architecture', /\b(?:distributed systems?|microservices?|system design|consensus|replication|sharding|load balancing|event[- ]driven|sagas?|message queues?|kafka|orchestration|consistency|idempotency)\b/i, 5],
    ['Databases & performance', /\b(?:databases?|postgres(?:ql)?|sqlite|mysql|redis|sql|query optimiz(?:ation|er)|cach(?:e|ing)|storage engines?|b[- ]trees?|lsm[- ]trees?|data pipelines?)\b/i, 4],
    ['Backend engineering', /\b(?:backend|apis?|fastapi|spring boot|concurrency|async(?:hronous)?|threading|runtime|memory allocation|memory management|lock[- ]free|tail latency|throughput)\b/i, 3],
  ] },
  { id: 'infra', label: 'Infrastructure & reliability', signals: [
    ['Operations & resilience', /\b(?:kubernetes|docker|containers?|terraform|cloud infrastructure|service mesh|sre|ci\/cd|(?:build|ci|deployment) pipelines?|deployment|incident|postmortems?|disaster recovery|backups?)\b/i, 4],
    ['Observability & profiling', /\b(?:observability|profiling|tracing|opentelemetry|monitoring|flame graphs?|benchmarking|ebpf|performance engineering)\b/i, 4],
    ['Security & identity', /\b(?:security|vulnerabilit(?:y|ies)|authentication|authorization|oauth|supply[- ]chain|cve|zero[- ]trust|sandboxing)\b/i, 4],
  ] },
] as const;
type Lane = typeof specs[number]['id'];
type Pick = { article: InboxArticle; lane: Lane; score: number; reasons: string[] };

/** Title matches are evidence of topical relevance, not a claim to have read or fact-checked the article. */
function match(a: InboxArticle, now: number): Pick | null {
  const age = now - Date.parse(a.published);
  if (a.read || !Number.isFinite(age) || age < 0 || age > EDITION_HOURS * 3_600_000) return null;
  const title = a.title.normalize('NFKC').slice(0, 1000);
  let best: Pick | null = null;
  for (const spec of specs) {
    const signals = spec.signals.filter(([, re]) => re.test(title));
    if (!signals.length) continue;
    const relevance = signals.reduce((n, [, , weight]) => n + weight, 0);
    const score = relevance * 4 + Number(age <= DAY) * 3 + Number(a.full) * 2 + Number(a.saved);
    if (!best || score > best.score) best = { article: a, lane: spec.id, score, reasons: signals.map(([label]) => label) };
  }
  return best;
}

export function curateEdition(articles: InboxArticle[], now: number) {
  const ranked = articles.slice(0, EDITION_WINDOW).flatMap(a => match(a, now) ?? []).sort((a,b) => b.score-a.score || Date.parse(b.article.published)-Date.parse(a.article.published) || b.article.id-a.article.id);
  const lanes = specs.map(s => ({ id: s.id, label: s.label, picks: [] as Pick[] }));
  const selected: Pick[] = [];
  const sourceCounts = new Map<number,number>();
  // One round in each lane before any lane gets a second/third pick. This gives quieter topics a fair share.
  for (let round=0; round<PER_LANE; round++) for (const lane of lanes) {
    const candidate = ranked.find(p => p.lane===lane.id && (sourceCounts.get(p.article.sourceId)??0)<PER_SOURCE && !selected.some(s=>s.article.id===p.article.id||similar(s.article,p.article)));
    if (!candidate) continue;
    selected.push(candidate);
    lane.picks.push(candidate);
    sourceCounts.set(candidate.article.sourceId,(sourceCounts.get(candidate.article.sourceId)??0)+1);
  }
  const sections = lanes.filter(l=>l.picks.length).map(l=>({id:l.id,label:l.label,stories:l.picks.map(({article,reasons})=>({id:article.id,title:article.title,source:article.source,published:article.published,words:article.words,full:article.full,saved:article.saved,reasons}))}));
  return {sections,count:selected.length,sourceCount:sourceCounts.size,matched:ranked.length};
}

export async function editionRoutes(app: FastifyInstance, { db }: { db: PrismaClient }) {
  app.get('/api/reading-edition', async (request, reply) => {
    if (!request.userEmail) return reply.code(401).send({error:'Not signed in'});
    if (!request.isAdmin) return reply.code(403).send({error:'Owner only'});
    reply.header('Cache-Control','no-store');
    const now=Date.now(), from=new Date(now-EDITION_HOURS*3_600_000), to=new Date(now);
    const where:Prisma.ArticleWhereInput={AND:[
      feedWhere(request.userEmail,'unread'), {language:'eng',source:{type:{not:'manual'}}},
      {OR:[{publishedAt:{gte:from,lte:to}},{publishedAt:null,createdAt:{gte:from,lte:to}}]},
      await muteFilter(db,request.userEmail),
    ]};
    const rows=await db.article.findMany({where,take:EDITION_WINDOW+1,orderBy:[{publishedAt:{sort:'desc',nulls:'last'}},{createdAt:'desc'},{id:'desc'}],select:{
      id:true,title:true,canonicalUrl:true,sourceId:true,publishedAt:true,createdAt:true,source:{select:{title:true}},content:{select:{wordCount:true,fromFeed:true}},states:{where:{userEmail:request.userEmail},select:{isStarred:true}},
    }});
    const recent=rows.slice(0,EDITION_WINDOW).map(r=>({id:r.id,title:r.title.slice(0,1000),url:r.canonicalUrl,sourceId:r.sourceId,source:r.source.title.slice(0,200),published:(r.publishedAt??r.createdAt).toISOString(),read:false,saved:!!r.states[0]?.isStarred,full:!!r.content&&!r.content.fromFeed,words:r.content?.wordCount??null}));
    return {...curateEdition(recent,now),generatedAt:to.toISOString(),hours:EDITION_HOURS,candidates:recent.length,limited:rows.length>EDITION_WINDOW};
  });
}
