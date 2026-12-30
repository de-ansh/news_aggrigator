import type {VaultItem} from './vault';
export const VAULT_CATEGORIES = ['highlights','notes','books','articles'] as const;
export type VaultCategory=typeof VAULT_CATEGORIES[number];
export type VaultScope=VaultCategory|'all';
export const VAULT_LABEL:Record<VaultCategory,string>={highlights:'Highlights',notes:'Notes',books:'Books & collections',articles:'Saved articles'};
export type VaultPageResult={items:VaultItem[];hasMore:boolean};
export type VaultPreview={category:VaultCategory;items:VaultItem[];hasMore:boolean;failed:boolean};
const PREVIEW_LIMIT=6;
/** A search across all categories is a bounded preview, not a false global page count.
 * The same highlight can also be a note: show it once in the preview. Category views are unmodified. */
export function vaultPreviews(results:Partial<Record<VaultCategory,VaultPageResult>>,failed:VaultCategory[]):VaultPreview[]{
 const shown=new Set<string>();
 return VAULT_CATEGORIES.map(category=>{
   const result=results[category];
   const unique=(result?.items??[]).filter(item=>!shown.has(item.key));
   const items=unique.slice(0,PREVIEW_LIMIT);items.forEach(item=>shown.add(item.key));
   return {category,items,hasMore:Boolean(result?.hasMore||unique.length>items.length),failed:failed.includes(category)};
 });
}
export function vaultDate(value:string):string{
 if(!value)return '';
 const d=new Date(value);return Number.isFinite(d.getTime())?new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',year:'numeric'}).format(d):'';
}
export function vaultLocation(item:Pick<VaultItem,'kind'|'position'>):string{
 if(!item.position)return '';
 if(item.kind==='article')return 'Saved passage';
 const m=/^(\d+)(?::\d+-\d+)?$/.exec(item.position);
 return m&&Number.isSafeInteger(Number(m[1]))&&Number(m[1])>0?`Page ${Number(m[1])}`:'Book location';
}
