import type { Prisma } from '@prisma/client';

/** Keep an English-only automatic feed without hiding intentionally imported items. */
export function automaticFeedWhere():Prisma.ArticleWhereInput {
  return { status:'extracted', AND:[{OR:[{language:'eng'},{source:{type:'manual'}}]}] };
}

/** Filters always use the authenticated account, including articles without a state row.
 * Explicitly starred material remains accessible regardless of its language. */
export function feedWhere(userEmail:string, filter:'all'|'unread'|'saved', q?:string):Prisma.ArticleWhereInput {
  const where:Prisma.ArticleWhereInput=filter==='saved'?{states:{some:{userEmail,isStarred:true}}}:automaticFeedWhere();
  if(filter==='unread')where.states={none:{userEmail,isRead:true}};
  if(q)where.OR=[{title:{contains:q}},{content:{plainText:{contains:q}}}];
  return where;
}
