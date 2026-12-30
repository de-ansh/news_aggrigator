/** A bounded, local-only, literal search. No regular-expression syntax is accepted from the reader. */
export const FIND_LIMIT=300;
export const FIND_QUERY_LIMIT=120;
const MAX_TEXT=4_000_000;
const MAX_NODES=60_000;
export type FindSpan={start:number;end:number};
export function articleMatches(text:string,query:string):{spans:FindSpan[];more:boolean}{
 const words=query.trim().slice(0,FIND_QUERY_LIMIT).split(/\s+/).filter(Boolean);
 if(!words.length)return {spans:[],more:false};
 const pattern=words.map(w=>w.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('\\s+');
 const spans:FindSpan[]=[];
 for(const match of text.matchAll(new RegExp(pattern,'gi'))){
   if(spans.length===FIND_LIMIT)return {spans,more:true};
   spans.push({start:match.index!,end:match.index!+match[0].length});
 }
 return {spans,more:false};
}
export function stepMatch(index:number,delta:number,count:number):number{
 if(count<=0)return -1;
 return ((index+delta)%count+count)%count;
}
export function matchContext(text:string,span:FindSpan,radius=50):string{
 const from=Math.max(0,span.start-radius),to=Math.min(text.length,span.end+radius);
 return (from>0?'…':'')+text.slice(from,to).replace(/\s+/g,' ')+(to<text.length?'…':'');
}

const BLOCKS='p,h1,h2,h3,h4,h5,h6,li,dt,dd,pre,blockquote,figcaption,td,th,div,section,article';
type Segment={node:Text;start:number;end:number};
export type ArticleIndex={text:string;segments:Segment[];partial:boolean};
/** Insert separators between blocks and line breaks without inserting nodes into the reader's actual markup.
 * Store an offset-to-text-node map once; finding each range is O(log n), not another traversal of the article. */
export function indexArticle(root:HTMLElement):ArticleIndex{
 const walker=root.ownerDocument.createTreeWalker(root,NodeFilter.SHOW_TEXT|NodeFilter.SHOW_ELEMENT);
 const parts:string[]=[],segments:Segment[]=[];let length=0,lastBlock:Element|null=null,partial=false,visited=0;
 const add=(s:string)=>{parts.push(s);length+=s.length;};
 for(let n=walker.nextNode();n;n=walker.nextNode()){
   if(++visited>MAX_NODES||length>=MAX_TEXT){partial=true;break;}
   if(n instanceof Element){if(n.tagName==='BR'&&!n.closest('[hidden],script,style,template,noscript'))add('\n');continue;}
   const node=n as Text,parent=node.parentElement;
   if(!parent||!node.length||parent.closest('[hidden],script,style,template,noscript,[aria-hidden="true"]'))continue;
   const block=parent.closest(BLOCKS)??root;
   if(lastBlock&&block!==lastBlock)add('\n');
   lastBlock=block;
   const value=node.data.slice(0,Math.max(0,MAX_TEXT-length));
   if(value.length<node.length)partial=true;
   if(value){const start=length;add(value);segments.push({node,start,end:length});}
 }
 return {text:parts.join(''),segments,partial};
}
function segmentAt(segments:Segment[],offset:number):Segment|null{
 let low=0,high=segments.length-1;
 while(low<=high){const mid=(low+high)>>1,s=segments[mid];if(offset<s.start)high=mid-1;else if(offset>=s.end)low=mid+1;else return s;}
 return null;
}
export function rangeForMatch(root:HTMLElement,index:ArticleIndex,span:FindSpan):Range|null{
 const start=segmentAt(index.segments,span.start),end=segmentAt(index.segments,span.end-1);
 if(!start||!end||!root.contains(start.node)||!root.contains(end.node))return null;
 try{const range=root.ownerDocument.createRange();range.setStart(start.node,span.start-start.start);range.setEnd(end.node,span.end-end.start);return range;}catch{return null;}
}

/** A live visual anchor survives typography changes and toolbar expansion. The fallback is the article's top offset. */
export type FindOrigin={root:HTMLElement;range:Range|null;top:number;rootTop:number;scrollY:number};
export function findOrigin(root:HTMLElement,chromeBottom:number):FindOrigin{
 const bounds=root.getBoundingClientRect(),y=Math.max(chromeBottom+18,Math.min(innerHeight*.28,innerHeight-32));
 const x=bounds.left+Math.min(bounds.width*.25,120);
 let range:Range|null=null;
 try{
  const doc=root.ownerDocument as Document&{caretRangeFromPoint?:(x:number,y:number)=>Range|null;caretPositionFromPoint?:(x:number,y:number)=>{offsetNode:Node;offset:number}|null};
  range=doc.caretRangeFromPoint?.(x,y)??null;
  if(!range){const p=doc.caretPositionFromPoint?.(x,y);if(p){range=doc.createRange();range.setStart(p.offsetNode,p.offset);range.collapse(true);}}
  if(!range||!root.contains(range.startContainer)||!range.getClientRects().length)range=null;
 }catch{range=null;}
 return {root,range,top:range?.getBoundingClientRect().top??bounds.top,rootTop:bounds.top,scrollY:window.scrollY};
}
export function restoreFindOrigin(origin:FindOrigin,minimumTop=0):void{
 const {root,range,top,rootTop,scrollY}=origin;
 if(!root.isConnected)return;
 if(scrollY<8){window.scrollTo({top:scrollY,behavior:'instant'});return;}
 if(range&&root.contains(range.startContainer)&&range.getClientRects().length){
   window.scrollBy({top:range.getBoundingClientRect().top-Math.max(top,minimumTop),behavior:'instant'});return;
 }
 window.scrollBy({top:root.getBoundingClientRect().top-rootTop,behavior:'instant'});
}
