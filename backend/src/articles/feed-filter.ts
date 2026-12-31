import {textMatch} from '../lib/text-match.js';
import type { Prisma } from '@prisma/client';

/** A short feed copy may be a teaser; this is a display heuristic, not proof of completeness. */
export const FULL_ARTICLE_WORDS = 300;

/** Preserve explicit imports and published episode notes; empty media envelopes are not episodes. */
const nonTeaser: Prisma.ArticleWhereInput = { OR: [
  { source: { type: 'manual' } },
  { feedMediaLinks: { not: null, notIn: ['', '[]', 'null'] } },
  { content: { is: { mediaLinks: { not: null, notIn: ['', '[]', 'null'] } } } },
  { NOT: { content: { is: { fromFeed: true, OR: [{ wordCount: { lt: FULL_ARTICLE_WORDS } }, { wordCount: null }] } } } },
] };

/** English-only automatic feed and full-article cutoff apply before counts/pagination. */
export function automaticFeedWhere():Prisma.ArticleWhereInput {
  return { status:'extracted', AND:[{OR:[{language:'eng'},{source:{type:'manual'}}]},nonTeaser] };
}

/** Filters always use the authenticated account, including articles without a state row.
 * Explicitly starred material remains accessible regardless of its language or completeness. */
export function feedWhere(userEmail:string, filter:'all'|'unread'|'saved', q?:string):Prisma.ArticleWhereInput {
  const where:Prisma.ArticleWhereInput=filter==='saved'?{states:{some:{userEmail,isStarred:true}}}:automaticFeedWhere();
  if(filter==='unread')where.states={none:{userEmail,isRead:true}};
  if(q)where.OR=[{title:textMatch({contains:q})},{content:{plainText:textMatch({contains:q})}}];
  return where;
}
