type ScreenLock=Pick<WakeLockSentinel,'released'|'release'|'addEventListener'>;

/** Keep one visible-reader lock. A stale asynchronous acquisition is released, never leaked. */
export function manageScreenWakeLock(request:()=>Promise<ScreenLock>,visible:()=>boolean,onActive:(active:boolean)=>void) {
  let lock:ScreenLock|null=null;
  let generation=0;
  let stopped=false;
  const release=()=>{
    ++generation;
    const prior=lock;lock=null;
    if(prior&&!prior.released)void prior.release().catch(()=>{});
    if(!stopped)onActive(false);
  };
  const update=async()=>{
    if(stopped)return;
    if(!visible()){release();return;}
    if(lock&&!lock.released)return;
    const run=++generation;
    try{
      const next=await request();
      if(stopped||run!==generation||!visible()){void next.release().catch(()=>{});return;}
      lock=next;onActive(!next.released);
      next.addEventListener('release',()=>{if(lock===next){lock=null;if(!stopped)onActive(false);}},{once:true});
    }catch{if(!stopped&&run===generation)onActive(false);}
  };
  return {update,close:()=>{stopped=true;release();}};
}
