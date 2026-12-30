import {offsetsIn} from './text-search.ts';
import type {ArticlePosition} from './article-progress';

const BLOCKS='p,li,h1,h2,h3,h4,h5,h6,blockquote,figcaption,pre,td';
/** Outermost spoken blocks retain the introductory text next to nested markup. */
export function narrationBlocks(root:HTMLElement):HTMLElement[]{
  const all=[...root.querySelectorAll<HTMLElement>(BLOCKS)].filter(el=>!el.parentElement?.closest(BLOCKS)&&el.innerText.trim()&&el.getClientRects().length);
  return all.length?all:root.innerText.trim()?[root]:[];
}
export function visibleNarrationBlock(blocks:readonly HTMLElement[],line:number):HTMLElement|null{
  return blocks.find(el=>el.getBoundingClientRect().bottom>line)??blocks.at(-1)??null;
}
/** Passages are located by the existing private article digest/text-offset cursor. The
 * fraction is only a fallback when markup/hash changes, never a fabricated word timestamp. */
export function narrationPosition(root:HTMLElement,block:HTMLElement,hash:string|null):ArticlePosition{
  const bounds=root.getBoundingClientRect(),rect=block.getBoundingClientRect();
  const fraction=Math.max(0,Math.min(1,(rect.top-bounds.top)/Math.max(1,bounds.height)));
  if(!hash)return {fraction,anchor:null,contentHash:null};
  try{
    const range=document.createRange();range.selectNodeContents(block);
    const {start}=offsetsIn(root,range);
    if(start>=0&&start<4000000){
      // Existing resume logic treats the first/last 3% as start/finished.
      // A noninitial paragraph being listened to is still an in-progress position.
      const progress=start===0?0:Math.max(.0301,Math.min(.9699,fraction));
      return {fraction:Math.round(progress*10000)/10000,anchor:start,contentHash:hash};
    }
  }catch{}
  return {fraction,anchor:null,contentHash:null};
}
/** Keep a visible passage still; explicit 'read here' always aligns its start. */
export function narrationScrollDelta(rect:Pick<DOMRect,'top'|'bottom'>,top:number,bottom:number,force=false):number{
  if(!force&&rect.bottom>top&&rect.top<bottom)return 0;
  return rect.top-top;
}
export function isReadingScrollKey(key:string):boolean{
  return ['ArrowUp','ArrowDown','PageUp','PageDown','Home','End',' '].includes(key);
}
