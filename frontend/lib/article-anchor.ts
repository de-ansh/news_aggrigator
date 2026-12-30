import { offsetsIn, rangeIn } from './text-search';
import type { ArticlePosition } from './article-progress';

/** Only a digest and a text offset leave the browser, never the article's selected text. */
export async function articleTextHash(root:HTMLElement):Promise<string|null>{
  try{
    const text=root.textContent??'';
    if(!text||text.length>4000000||typeof crypto.subtle==='undefined')return null;
    const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
    return [...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,'0')).join('');
  }catch{return null;}
}
export function captureArticlePosition(root:HTMLElement|null,fraction:number,hash:string|null):ArticlePosition{
  if(!root||!hash||fraction<=.03||fraction>=.97)return {fraction,anchor:null,contentHash:null};
  try{
    const box=root.getBoundingClientRect();const y=Math.max(80,Math.min(innerHeight*.25,innerHeight-24));
    const x=box.left+Math.min(box.width*.3,100);
    if(y<box.top||y>box.bottom||x<0||x>innerWidth)return {fraction,anchor:null,contentHash:null};
    const d=document as Document&{caretRangeFromPoint?:(x:number,y:number)=>Range|null;caretPositionFromPoint?:(x:number,y:number)=>{offsetNode:Node;offset:number}|null};
    const r=d.caretRangeFromPoint?.(x,y)??(()=>{const p=d.caretPositionFromPoint?.(x,y);if(!p)return null;const range=d.createRange();range.setStart(p.offsetNode,p.offset);range.collapse(true);return range;})();
    if(r&&root.contains(r.startContainer)){
      const {start}=offsetsIn(root,r);if(start>=0&&start<4000000)return {fraction,anchor:start,contentHash:hash};
    }
  }catch{}
  return {fraction,anchor:null,contentHash:null};
}
export function restoreArticlePosition(root:HTMLElement,position:ArticlePosition,hash:string|null):void{
  if(position.fraction<=.03||position.fraction>=.97){window.scrollTo({top:0,behavior:'instant'});return;}
  if(hash&&position.contentHash===hash&&position.anchor!==null){
    const range=rangeIn(root,position.anchor,position.anchor+1);const r=range?.getBoundingClientRect();
    if(r&&range?.getClientRects().length){window.scrollBy({top:r.top-Math.max(80,innerHeight*.25),behavior:'instant'});return;}
  }
  const r=root.getBoundingClientRect();window.scrollTo({top:Math.max(0,scrollY+r.top+position.fraction*r.height-innerHeight),behavior:'instant'});
}
