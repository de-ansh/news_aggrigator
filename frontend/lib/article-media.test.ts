import { test } from 'node:test';
import assert from 'node:assert/strict';
import { visibleMedia } from './article-media.ts';
test('episode links render only safe navigation URLs, deduplicated and bounded',()=>{
  const m=(url:string,kind='audio')=>({url,kind,label:'Episode'});
  const links=visibleMedia([m('https://cdn.example/a.mp3'),m('https://cdn.example/a.mp3#duplicate'),m('javascript:alert(1)'),m('http://127.0.0.1/a'),m('https://x.internal/a'),m('https://cdn.example/a?token=private'),m('https://open.spotify.com/episode/ABC','episode'),m('https://cdn.example/b','unknown')]);
  assert.deepEqual(links.map(l=>[l.url,l.host]),[['https://cdn.example/a.mp3','cdn.example'],['https://open.spotify.com/episode/ABC','open.spotify.com']]);
  assert.deepEqual(visibleMedia(undefined),[]);
});

import { playableEpisode, episodeTime } from './article-media.ts';
test('only public direct HTTPS audio, not provider pages or same-origin APIs, is eligible for background playback',()=>{
  const make=(url:string,kind='audio')=>({url,kind,label:'Episode'});
  const origin='https://reader.example';
  assert.equal(playableEpisode(make('https://cdn.example/podcast'),origin)?.url,'https://cdn.example/podcast');
  for (const url of ['http://cdn.example/podcast','https://reader.example/api/articles','https://cdn.example/a?token=private','https://127.0.0.1/audio.mp3','data:audio/wav;base64,AA=='])assert.equal(playableEpisode(make(url),origin),null);
  assert.equal(playableEpisode(make('https://open.spotify.com/episode/ABC','episode'),origin),null);
  assert.equal(episodeTime(65),'1:05');assert.equal(episodeTime(3665),'1:01:05');assert.equal(episodeTime(Infinity),'--:--');
});
