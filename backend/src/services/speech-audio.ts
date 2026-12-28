import { existsSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import type { FastifyPluginAsync } from 'fastify';

export const MAX_TEXT = 12_000;
export const MAX_PARTS = 48;
const MAX_WAVE_BYTES = 36 * 1024 * 1024;
const SAMPLE_RATE = 22_050;
export const SPEECH_VOICES = ['en-us','en-us+m3','en-us+f3','en-gb','en-gb+f3','en-in'] as const;
export const NEURAL_VOICE = 'neural-ljspeech' as const;
export type SpeechVoice = typeof SPEECH_VOICES[number] | typeof NEURAL_VOICE;
export const NEURAL_MAX_TEXT=500, NEURAL_MAX_PARTS=8;

function neuralRoot():string|null {
  if (process.env.READER_NEURAL_TRANSPORT && process.env.READER_NEURAL_TRANSPORT !== 'subprocess') return null;
  const root=process.env.READER_NEURAL_ROOT??'/opt/clean-reader-neural';
  return process.env.READER_NEURAL_TTS==='1' && isAbsolute(root) &&
    existsSync(join(root,'env/bin/python')) && existsSync(join(root,'model/en_US-ljspeech-medium.onnx')) &&
    existsSync(join(root,'model/en_US-ljspeech-medium.onnx.json')) ? root : null;
}

function privateNeuralEnabled(): boolean {
  return process.env.READER_NEURAL_TTS === '1' && process.env.READER_NEURAL_TRANSPORT === 'private-compose';
}

export class SpeechError extends Error {}

/** eSpeak stdout uses a streaming RIFF header; trust the actual bytes, not its placeholder lengths. */
export function pcmFromWave(wave: Buffer): Buffer {
  if (wave.length < 44 || wave.toString('ascii', 0, 4) !== 'RIFF' || wave.toString('ascii', 8, 12) !== 'WAVE') throw new SpeechError('Invalid speech audio');
  let offset = 12, pcm = false;
  while (offset + 8 <= wave.length) {
    const tag = wave.toString('ascii', offset, offset + 4);
    const size = wave.readUInt32LE(offset + 4);
    const start = offset + 8;
    if (tag === 'fmt ') {
      if (size < 16 || start + 16 > wave.length || wave.readUInt16LE(start) !== 1 || wave.readUInt16LE(start+2) !== 1 ||
          wave.readUInt32LE(start+4) !== SAMPLE_RATE || wave.readUInt16LE(start+12) !== 2 || wave.readUInt16LE(start+14) !== 16) throw new SpeechError('Unsupported speech format');
      pcm = true;
    }
    if (tag === 'data' && pcm) {
      const bytes = wave.subarray(start, Math.min(wave.length, start + size));
      if (bytes.length === 0 || bytes.length % 2) throw new SpeechError('Incomplete speech audio');
      return bytes;
    }
    if (size > wave.length - start) break;
    offset = start + size + (size % 2);
  }
  throw new SpeechError('No speech audio');
}

export function makeWave(parts: Buffer[]): Buffer {
  const dataSize = parts.reduce((n, b) => n + b.length, 0);
  if (dataSize <= 0 || dataSize > MAX_WAVE_BYTES || dataSize % 2) throw new SpeechError('Speech audio is too large');
  const header = Buffer.alloc(44);
  header.write('RIFF',0); header.writeUInt32LE(36+dataSize,4); header.write('WAVEfmt ',8);
  header.writeUInt32LE(16,16); header.writeUInt16LE(1,20); header.writeUInt16LE(1,22);
  header.writeUInt32LE(SAMPLE_RATE,24); header.writeUInt32LE(SAMPLE_RATE*2,28);
  header.writeUInt16LE(2,32); header.writeUInt16LE(16,34); header.write('data',36); header.writeUInt32LE(dataSize,40);
  return Buffer.concat([header,...parts],44+dataSize);
}

type Synthesize = (text: string, signal: AbortSignal,voice:SpeechVoice) => Promise<Buffer>;
/** Fixed executable and arguments; text only through stdin, no shell, files or provider. */
export const synthesize: Synthesize = (text, signal,voice) => new Promise((resolve,reject) => {
  const child = spawn('espeak-ng', ['--stdin','--stdout','-v',voice,'-s','175'], {stdio:['pipe','pipe','ignore'],signal});
  let total = 0;
  const chunks: Buffer[] = [];
  child.stdout.on('data',(chunk:Buffer) => {
    total += chunk.length;
    if (total > MAX_WAVE_BYTES) { child.kill('SIGKILL'); reject(new SpeechError('Speech audio is too large')); }
    else chunks.push(chunk);
  });
  child.on('error',()=>reject(new SpeechError('Background audio engine unavailable')));
  child.stdin.on('error',()=>reject(new SpeechError('Background audio preparation failed')));
  child.on('close',code=> {
    if (code !== 0) return reject(new SpeechError('Background audio preparation failed'));
    try { resolve(pcmFromWave(Buffer.concat(chunks))); } catch(e) {reject(e);}
  });
  child.stdin.end(text,'utf8');
});

/** One model load per bounded request; framed PCM preserves exact part offsets. */
export function neuralAudio(parts:string[], root:string):Promise<{wave:Buffer;offsets:number[]}> {
  return new Promise((resolve,reject)=>{
    const script=fileURLToPath(new URL('../../scripts/piper-synthesize.py',import.meta.url));
    const child=spawn(join(root,'env/bin/python'),['-I',script,root],{
      stdio:['pipe','pipe','ignore'],
      env:{PATH:'/usr/bin:/bin',OMP_NUM_THREADS:'1',OPENBLAS_NUM_THREADS:'1'},
    });
    const chunks:Buffer[]=[];let size=0, failed=false;
    const stop=()=>{failed=true;child.kill('SIGKILL');};
    const timer=setTimeout(stop,25_000);
    const failure=()=>reject(new SpeechError('Neural voice could not prepare audio. Choose an English basic voice to retry.'));
    child.on('error',()=>{failed=true;});child.stdin.on('error',stop);
    child.stdout.on('data',(chunk:Buffer)=>{
      size+=chunk.length;
      if(size>MAX_WAVE_BYTES+NEURAL_MAX_PARTS*4){stop();}
      else chunks.push(chunk);
    });
    child.on('close',code=>{
      clearTimeout(timer);
      if(failed||code!==0)return failure();
      try {
        resolve(decodeNeuralFrames(Buffer.concat(chunks), parts.length));
      }catch{failure();}
    });
    child.stdin.end(JSON.stringify(parts),'utf8');
  });
}

/** The production worker shares only a dedicated internal Docker network with this API. */
function decodeNeuralFrames(framed:Buffer, count:number) {
  const pcm:Buffer[]=[],offsets:number[]=[];
  let cursor=0,bytes=0;
  for(let i=0;i<count;i++) {
    if(cursor+4>framed.length) throw new SpeechError('Invalid neural audio');
    const length=framed.readUInt32LE(cursor);cursor+=4;
    if(!length||length%2||cursor+length>framed.length) throw new SpeechError('Invalid neural audio');
    offsets.push(bytes/(SAMPLE_RATE*2));bytes+=length;
    if(bytes>MAX_WAVE_BYTES) throw new SpeechError('Invalid neural audio');
    pcm.push(framed.subarray(cursor,cursor+length));cursor+=length;
  }
  if(cursor!==framed.length) throw new SpeechError('Invalid neural audio');
  return {wave:makeWave(pcm),offsets};
}
export async function privateNeuralAudio(parts:string[], transport:typeof fetch=fetch) {
  if(!parts.length||parts.length>NEURAL_MAX_PARTS||parts.some(p=>typeof p!=='string'||!p.trim()||p.includes('\u0000'))||parts.reduce((n,p)=>n+p.length,0)>NEURAL_MAX_TEXT) throw new SpeechError('Choose a shorter neural listening section.');
  try {
    const response=await transport('http://reader-neural:11435/render',{method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify(parts),signal:AbortSignal.timeout(25_000)});
    if(!response.ok||!response.body||response.headers.get('content-type')!=='application/octet-stream')throw new Error();
    const reader=response.body.getReader();const chunks:Uint8Array[]=[];let bytes=0;
    try {for(;;){const {value,done}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>MAX_WAVE_BYTES+NEURAL_MAX_PARTS*4)throw new Error();chunks.push(value);}}finally{await reader.cancel().catch(()=>{});}
    return decodeNeuralFrames(Buffer.concat(chunks),parts.length);
  }catch{throw new SpeechError('Neural voice could not prepare audio. Choose an English basic voice to retry.');}
}

export async function renderAudio(parts: string[], generate: Synthesize = synthesize,voice:SpeechVoice='en-us') {
  if(voice!==NEURAL_VOICE && !(SPEECH_VOICES as readonly string[]).includes(voice))throw new SpeechError('Unsupported background voice');
  if (!Array.isArray(parts) || !parts.length || parts.length > MAX_PARTS ||
      parts.some(p=>typeof p !== 'string' || !p.trim() || p.includes('\u0000')) ||
      parts.reduce((n,p)=>n+p.length,0) > MAX_TEXT) throw new SpeechError('Choose a shorter listening section');
  if(voice===NEURAL_VOICE){
    const root=neuralRoot();
    if(!root&&!privateNeuralEnabled())throw new SpeechError('Neural voice is not enabled. Choose a basic English voice.');
    if(parts.length>NEURAL_MAX_PARTS || parts.reduce((n,p)=>n+p.length,0)>NEURAL_MAX_TEXT)throw new SpeechError('Choose a shorter neural listening section.');
    return privateNeuralEnabled()?privateNeuralAudio(parts):neuralAudio(parts,root!);
  }
  const signal=AbortSignal.timeout(25_000);
  const pcm:Buffer[]=[];
  const offsets:number[]=[];
  let bytes=0;
  for (const part of parts) {
    offsets.push(bytes/(SAMPLE_RATE*2));
    const next=await generate(part,signal,voice);
    bytes+=next.length;
    if (bytes > MAX_WAVE_BYTES) throw new SpeechError('Choose a shorter listening section');
    pcm.push(next);
  }
  return {wave:makeWave(pcm),offsets};
}

export const speechAudioRoutes: FastifyPluginAsync<{render?:typeof renderAudio}> = async (app,opts) => {
  let active=false;
  app.get('/api/reading/audio/voices',async(req,reply)=>{
    reply.header('Cache-Control','no-store');
    if(!req.isAdmin)return reply.code(403).send({error:'Owner only'});
    return {neural:privateNeuralEnabled()||Boolean(neuralRoot())};
  });
  app.post<{Body:{parts:string[],authorized:true,voice:SpeechVoice}}>('/api/reading/audio',{
    bodyLimit:60_000,
    schema:{body:{type:'object',required:['parts','authorized','voice'],additionalProperties:false,properties:{
      authorized:{type:'boolean',const:true},voice:{type:'string',enum:[...SPEECH_VOICES,NEURAL_VOICE]},parts:{type:'array',minItems:1,maxItems:MAX_PARTS,items:{type:'string',minLength:1,maxLength:MAX_TEXT}},
    }}},
  },async(req,reply)=>{
    reply.header('Cache-Control','no-store');
    if (!req.isAdmin) return reply.code(403).send({error:'Owner only'});
    if (active) return reply.code(429).send({error:'Another listening section is being prepared. Try again shortly.'});
    active=true;
    try {
      const result=await (opts.render??renderAudio)(req.body.parts,undefined,req.body.voice);
      return reply.type('audio/wav').header('X-Reader-Speech-Offsets',JSON.stringify(result.offsets)).send(result.wave);
    } catch(e) {
      // Deliberately never log submitted book/article text or generated audio.
      const message=e instanceof SpeechError?e.message:'Background audio preparation failed';
      return reply.code(422).send({error:message});
    } finally {active=false;}
  });
};
