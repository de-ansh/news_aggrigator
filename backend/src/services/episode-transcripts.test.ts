import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import {createTempDb} from '../test/temp-db.js';
import {installOwnerAuth} from '../owner-auth.js';
import {articleMedia,encodeMedia,decodeMedia,attachTranscript,transcriptReference} from './article-media.js';
import {feedParser,rssEntry} from './feed-service.js';
import {episodeTranscriptRoutes,parseTimedTranscript,MAX_TRANSCRIPT_BYTES,loadPublisherTranscript} from './episode-transcripts.js';

const captions='WEBVTT\n\n00:00.000 --> 00:04.000\nFirst fictional cue.\n\n00:05.000 --> 00:09.000\nSecond fictional cue.';
const audio='https://podcast.example.com/episode.mp3';
const transcript='https://podcast.example.com/captions.vtt';
const media=[{kind:'audio' as const,url:audio,label:'Episode',transcript:{url:transcript,type:'text/vtt' as const}}];

test('RSS timed captions associate with only an unambiguous audio enclosure, roundtrip metadata',async()=>{
  const xml='<rss version="2.0" xmlns:podcast="https://podcastindex.org/namespace/1.0"><channel><title>Fixture</title><link>https://podcast.example.com</link><description>Fixture</description><item><title>Fictional</title><guid>fixture</guid><link>https://podcast.example.com/article</link><enclosure url="'+audio+'" type="audio/mpeg"/><podcast:transcript url="'+transcript+'" type="text/vtt" language="en"/><podcast:transcript url="https://podcast.example.com/fr.vtt" type="text/vtt" language="fr"/></item></channel></rss>';
  const feed=await feedParser.parseString(xml);
  const result=rssEntry({...feed.items[0]},'https://podcast.example.com/feed')!;
  assert.equal(result.mediaLinks?.length,1);
  assert.deepEqual(result.mediaLinks?.[0].transcript,media[0].transcript);
  assert.deepEqual(decodeMedia(encodeMedia(media)),media);
  assert.deepEqual(articleMedia({canonicalUrl:'https://podcast.example.com/article',feedMediaLinks:encodeMedia(media)}),media);
  assert.equal(attachTranscript({rawTranscripts:[{$:{url:transcript,type:'text/vtt'}}]},[...media.map(({transcript,...m})=>m),{kind:'audio',url:'https://podcast.example.com/other.mp3',label:'Other'}],'https://podcast.example.com/feed')[0].transcript,undefined);
});
test('reject private, signed, non-timed and direct audio references',()=>{
  for(const url of ['file:///tmp/secret.vtt','http://podcast.example.com/captions.vtt','https://127.0.0.1/a.vtt','https://podcast.example.com/a.vtt?token=secret','https://podcast.example.com/a.mp3','https://podcast.example.com/a.m3u8'])
    assert.equal(transcriptReference({url,type:'text/vtt'}),null);
  assert.equal(transcriptReference({url:transcript,type:'text/html'}),null);
});
test('strict cues preserve actual timestamps, support SRT, remove styling and reject limits',()=>{
  assert.deepEqual(parseTimedTranscript(captions,'text/vtt'),[{start:0,end:4,text:'First fictional cue.'},{start:5,end:9,text:'Second fictional cue.'}]);
  assert.deepEqual(parseTimedTranscript('1\n00:01:03,100 --> 00:01:05,500\n<b>Caption</b><img src=x>','application/x-subrip'),[{start:63.1,end:65.5,text:'Caption'}]);
  for(const input of ['WEBVTT\n\n00:05.000 --> 00:02.000\nBad','WEBVTT\n\n90:00:00.000 --> 90:01:00.000\nBad','WEBVTT\n\nhtml only','x'.repeat(MAX_TRANSCRIPT_BYTES+1)])
    assert.throws(()=>parseTimedTranscript(input,'text/vtt'));
});
test('publisher loader rejects redirect / HTML and uses bounded request with no credentials',async()=>{
  let calls=0;
  const fake=async(url: string|URL|Request,init:RequestInit={},max?:number)=>{calls++;assert.equal(String(url),transcript);assert.equal(init.redirect,'error');assert.equal(max,MAX_TRANSCRIPT_BYTES);assert.equal(init.credentials,undefined);return new Response(captions,{headers:{'Content-Type':'text/vtt'}});};
  assert.equal((await loadPublisherTranscript(media[0].transcript,fake)).length,2);assert.equal(calls,1);
  await assert.rejects(loadPublisherTranscript(media[0].transcript,async()=>new Response('<html>not caption</html>',{headers:{'Content-Type':'text/html'}})));
});

const temp=createTempDb(),app=Fastify();
const owner={'x-forwarded-email':'owner@example.test'};
installOwnerAuth(app,owner['x-forwarded-email']);
let fetches=0;
await app.register(episodeTranscriptRoutes,{db:temp.db,get:async()=>{fetches++;return new Response(captions,{headers:{'Content-Type':'text/vtt'}});}});
after(async()=>{await app.close();await temp.cleanup();});

test('owner-only exact stored audio, publisher or explicit upload, no data mutation',async()=>{
  const source=await temp.db.source.create({data:{type:'rss',title:'Fictional source',feedUrl:'https://podcast.example.com/feed'}});
  const article=await temp.db.article.create({data:{sourceId:source.id,guid:'fixture',title:'Fictional episode',canonicalUrl:'https://podcast.example.com/article',feedMediaLinks:encodeMedia(media)}});
  const url='/api/articles/'+article.id+'/transcript';
  for(const h of [{},{'x-forwarded-email':'wrong@example.test'}]){
    const bad=await app.inject({method:'POST',url,headers:h,payload:{audioUrl:audio}});
    assert.equal(bad.statusCode,Object.keys(h).length?403:401);
  }
  const bad=await app.inject({method:'POST',url,headers:owner,payload:{audioUrl:'https://elsewhere.example.com/arbitrary.mp3',transcript:'https://evil.example.com/a.vtt'}});
  assert.equal(bad.statusCode,404);assert.equal(fetches,0);
  const good=await app.inject({method:'POST',url,headers:owner,payload:{audioUrl:audio}});
  assert.equal(good.statusCode,200,good.body);assert.equal(good.headers['cache-control'],'no-store');assert.equal(good.json().source,'publisher');assert.equal(fetches,1);
  const uploaded=await app.inject({method:'POST',url,headers:owner,payload:{audioUrl:audio,upload:{text:captions,type:'text/vtt'}}});
  assert.equal(uploaded.statusCode,200,uploaded.body);assert.equal(uploaded.json().source,'file');assert.equal(fetches,1);
  assert.deepEqual(await temp.db.article.findUnique({where:{id:article.id}}),article);
});
