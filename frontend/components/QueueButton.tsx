'use client';
import {useEffect,useState} from 'react';
import {appendQueue,getQueue,removeQueue,writeQueue,MAX_QUEUE,type ListenItem} from '@/lib/listen-queue';

export function useListenQueue(){
  const [items,setItems]=useState<ListenItem[]>([]);
  useEffect(()=>{
    const sync=()=>setItems(getQueue());
    sync();window.addEventListener('reader-queue-change',sync);window.addEventListener('storage',sync);
    return ()=>{window.removeEventListener('reader-queue-change',sync);window.removeEventListener('storage',sync);};
  },[]);
  return {items,update:(fn:(items:ListenItem[])=>ListenItem[])=>writeQueue(fn(getQueue()))};
}
export function QueueButton({item}:{item:ListenItem}){
  const {items,update}=useListenQueue();
  const queued=items.some(x=>x.id===item.id);
  return <button type="button" aria-pressed={queued} disabled={!queued&&items.length>=MAX_QUEUE} onClick={()=>update(q=>queued?removeQueue(q,item.id):appendQueue(q,item))}>
    {queued?'Queued ✓':'+ Listen later'}
  </button>;
}
