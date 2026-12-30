'use client';
import {appendQueue,removeQueue,MAX_QUEUE,type ListenItem} from '@/lib/listen-queue';
import {useListenQueue} from './ListenQueueProvider';
export {useListenQueue} from './ListenQueueProvider';
export function QueueButton({item}:{item:ListenItem}){
 const {items,update,enabled,status}=useListenQueue();
 const queued=items.some(x=>x.id===item.id);
 return <button type="button" aria-pressed={queued} disabled={!enabled||(!queued&&items.length>=MAX_QUEUE)} title={status==='conflict'?'Resolve the queue on the Listening queue page first':undefined} onClick={()=>update(q=>q.some(x=>x.id===item.id)?removeQueue(q,item.id):appendQueue(q,item))}>
  {status==='loading'?'Loading queue…':status==='conflict'?'Resolve queue':queued?'Queued ✓':'+ Listen later'}
 </button>;
}
