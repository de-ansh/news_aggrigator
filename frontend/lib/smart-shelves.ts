/** Fixed, bounded smart views. Only presentation choices are stored locally, not reading contents. */
export const SMART_SHELVES = [
  { id: 'quick-reads', label: 'Quick reads', rule: 'Unread articles · up to 5 min', empty:'Nothing short and unread matches right now.' },
  { id: 'unfinished-books', label: 'Unfinished books', rule:'Started, not finished', empty:'Start a book and it will appear here until you finish.' },
  { id: 'ai-deep-dives', label: 'AI deep dives', rule:'Unread · 8+ min · AI-related titles', empty:'No unread longer articles with an AI-related title right now.' },
  { id: 'highlighted-articles', label: 'Highlighted articles', rule:'Articles you have highlighted', empty:'Highlight a passage in an article to bring it here.' },
] as const;
export type SmartShelf = typeof SMART_SHELVES[number]['id'];
export type ShelfItem = {
  id: number; title: string; source: string;
} & ({ kind:'article'; wordCount:number|null; highlightCount?:number } | {kind:'book'; percent:number});
export type ShelfPage = { items: ShelfItem[]; next: number | null };
export const DEFAULT_SHELF_PINS:SmartShelf[] = ['quick-reads','unfinished-books','ai-deep-dives','highlighted-articles'];
export const SHELF_PIN_KEY='reader.smartShelves.v1';

export function isSmartShelf(value:unknown): value is SmartShelf {
  return SMART_SHELVES.some(s => s.id === value);
}
export function shelfFromHash(hash:string): SmartShelf | null {
  const value=hash.startsWith('#')?hash.slice(1):hash;
  return isSmartShelf(value)?value:null;
}
export function shelfPath(id:SmartShelf):string {return '/reading/shelves#'+id;}
export function parseShelfPins(raw:string|null, owner:string):SmartShelf[]{
  if(!owner||!raw)return [...DEFAULT_SHELF_PINS];
  try{
    const parsed=JSON.parse(raw);
    if(!parsed||parsed.owner!==owner||!Array.isArray(parsed.pins)||parsed.pins.length>SMART_SHELVES.length||!parsed.pins.every(isSmartShelf))return [...DEFAULT_SHELF_PINS];
    return [...new Set<SmartShelf>(parsed.pins)];
  }catch{return [...DEFAULT_SHELF_PINS];}
}
export function toggleShelfPin(current:SmartShelf[], id:SmartShelf):SmartShelf[]{
  return current.includes(id)?current.filter(pin=>pin!==id):[...current,id];
}

const API=process.env.NEXT_PUBLIC_API_URL??'http://localhost:4000';
export async function fetchSmartShelf(view:SmartShelf, before:number|null, signal:AbortSignal):Promise<ShelfPage>{
  const params=new URLSearchParams({view});
  if(before!==null)params.set('before',String(before));
  const res=await fetch(API+'/api/smart-shelves?'+params,{cache:'no-store',signal});
  if(res.redirected||res.status===401||res.status===403)throw new Error('Sign in again to see your shelves.');
  if(!res.ok)throw new Error('Could not load this shelf. Please try again.');
  return res.json();
}
