export const ENGINEERING_SECTION='Engineering Blogs · 2026';
export const ENGINEERING_FEED_LIMIT=30;
/** Avoid importing thousands of archived posts from publishers that expose their entire history.
 * All fifty curated originals remain individually accessible, and existing articles are never deleted.
 */
export function boundedEngineeringFeed<T extends {publishedAt:string|null}>(section:string,entries:T[]):T[]{
  if(section!==ENGINEERING_SECTION||entries.length<=ENGINEERING_FEED_LIMIT)return entries;
  const date=(entry:T)=>{const time=Date.parse(entry.publishedAt??'');return Number.isFinite(time)?time:-Infinity;};
  return [...entries].sort((a,b)=>date(b)-date(a)).slice(0,ENGINEERING_FEED_LIMIT);
}
