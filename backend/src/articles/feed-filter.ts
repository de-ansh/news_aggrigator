import type { Prisma } from '@prisma/client';

/** Filters always use the authenticated account, including articles without a state row. */
export function feedWhere(userEmail:string, filter:'all'|'unread'|'saved', q?:string):Prisma.ArticleWhereInput {
  const where:Prisma.ArticleWhereInput=filter==='saved'?{states:{some:{userEmail,isStarred:true}}}:{status:'extracted'};
  if(filter==='unread')where.states={none:{userEmail,isRead:true}};
  if(q)where.OR=[{title:{contains:q}},{content:{plainText:{contains:q}}}];
  return where;
}
