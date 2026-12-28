import {test} from 'node:test';
import assert from 'node:assert/strict';
import {manageScreenWakeLock} from './wake-lock.ts';

class FakeLock extends EventTarget {
  released=false;
  async release(){this.released=true;this.dispatchEvent(new Event('release'));}
}

test('visible reader acquires one lock, background releases it, returning reacquires, close releases',async()=>{
  let visible=true;
  const locks:FakeLock[]=[];
  const states:boolean[]=[];
  const controller=manageScreenWakeLock(async()=>{const l=new FakeLock();locks.push(l);return l;},()=>visible,s=>states.push(s));
  await controller.update();await controller.update();
  assert.equal(locks.length,1);assert.equal(states.at(-1),true);
  visible=false;await controller.update();
  assert.ok(locks[0].released);assert.equal(states.at(-1),false);
  visible=true;await controller.update();
  assert.equal(locks.length,2);assert.equal(states.at(-1),true);
  controller.close();assert.ok(locks[1].released);
});

test('a late acquisition after leaving reader is released immediately',async()=>{
  const lock=new FakeLock();let resolve:(l:FakeLock)=>void=()=>{};
  const controller=manageScreenWakeLock(()=>new Promise<FakeLock>(r=>{resolve=r;}),()=>true,()=>{assert.fail('stale acquisition was reported active');});
  const pending=controller.update();controller.close();resolve(lock);await pending;
  assert.ok(lock.released);
});
