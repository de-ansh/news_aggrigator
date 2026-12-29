import type { Prisma } from '@prisma/client';

/** A feed copy this short is the feed's teaser, not the article: the page itself could not be read. */
export const FULL_ARTICLE_WORDS = 300;

/** Readable articles that are the whole piece: the page's text, or a feed copy long enough to be the full post. */
export const fullArticle: Prisma.ArticleWhereInput = {
  status: 'extracted',
  NOT: { content: { is: { fromFeed: true, wordCount: { lt: FULL_ARTICLE_WORDS } } } },
};

/** Filters always use the authenticated account, including articles without a state row. Saved keeps everything the reader starred. */
export function feedWhere(userEmail:string, filter:'all'|'unread'|'saved', q?:string):Prisma.ArticleWhereInput {
  const where:Prisma.ArticleWhereInput=filter==='saved'?{states:{some:{userEmail,isStarred:true}}}:{...fullArticle};
  if(filter==='unread')where.states={none:{userEmail,isRead:true}};
  if(q)where.OR=[{title:{contains:q}},{content:{plainText:{contains:q}}}];
  return where;
}
