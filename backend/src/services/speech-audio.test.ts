import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {installOwnerAuth} from '../owner-auth.js';
import {makeWave,pcmFromWave,renderAudio,speechAudioRoutes,SPEECH_VOICES} from './speech-audio.js';

test('rebuild streaming WAV lengths, combine exact PCM and timestamps',async()=>{
  const samples=Buffer.alloc(22_050*2);
  samples.writeInt16LE(420,44);
  const streaming=makeWave([samples]);streaming.writeUInt32LE(0x7ffff024,4);streaming.writeUInt32LE(0x7ffff000,40);
  assert.deepEqual(pcmFromWave(streaming),samples);
  const result=await renderAudio(['First','Second'],async(_,__,voice)=>{assert.equal(voice,'en-us+f3');return samples;},'en-us+f3');
  assert.deepEqual(result.offsets,[0,1]);
  assert.equal(result.wave.readUInt32LE(40),samples.length*2);
  assert.deepEqual(pcmFromWave(result.wave),Buffer.concat([samples,samples]));
  assert.throws(()=>pcmFromWave(Buffer.from('bad')));
  await assert.rejects(renderAudio(['x'.repeat(12001)],async()=>samples),/shorter/);
});

const app=Fastify();
installOwnerAuth(app,'owner@example.test');
let releases:()=>void=()=>{};
let entered:()=>void=()=>{};
let waiting=false;
await app.register(speechAudioRoutes,{render:async(parts,_,voice)=>{
  assert.equal(voice,'en-gb');
  if(waiting)await new Promise<void>(r=>{releases=r;entered();});
  return renderAudio(parts,async()=>Buffer.alloc(4410),'en-gb');
}});
after(()=>app.close());
const url='/api/reading/audio';
const headers={'x-forwarded-email':'owner@example.test'};
const body={parts:['One paragraph','Another paragraph'],authorized:true,voice:'en-gb'};
test('background audio is owner-only, explicit consent, voice allowlist, no cache',async()=>{
  for(const h of [{},{'x-forwarded-email':'stranger@example.test'}]){
    const r=await app.inject({method:'POST',url,headers:h,payload:body});
    assert.equal(r.statusCode,Object.keys(h).length?403:401);
  }
  for(const invalid of [{...body,authorized:false},{...body,voice:'--output=evil'},{...body,parts:[]}]){
    assert.equal((await app.inject({method:'POST',url,headers,payload:invalid})).statusCode,400);
  }
  const r=await app.inject({method:'POST',url,headers,payload:body});
  assert.equal(r.statusCode,200,r.body);
  assert.equal(r.headers['cache-control'],'no-store');assert.match(String(r.headers['content-type']),/audio\/wav/);
  assert.deepEqual(JSON.parse(String(r.headers['x-reader-speech-offsets'])),[0,.1]);
  assert.ok(pcmFromWave(r.rawPayload).length>0);
});
test('one bounded preparation at a time',async()=>{
  waiting=true;
  const started=new Promise<void>(r=>{entered=r;});
  const first=app.inject({method:'POST',url,headers,payload:body}).then(r=>r);
  await started;
  const second=await app.inject({method:'POST',url,headers,payload:body});
  assert.equal(second.statusCode,429);
  releases();await first;waiting=false;
});

test('real installed eSpeak produces non-silent WAV for every supported voice', {skip:process.env.READER_TTS_SMOKE!=='1'},async()=>{
  for(const voice of SPEECH_VOICES){
    const r=await renderAudio(['This is a synthetic test of background audio.', 'The next paragraph is also audible.'],undefined,voice);
    assert.ok(r.wave.length>44100);
    assert.ok(r.offsets[1]>0);
    assert.ok(pcmFromWave(r.wave).some(n=>n!==0));
  }
});
