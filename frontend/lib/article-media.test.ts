import { test } from 'node:test';
import assert from 'node:assert/strict';
import { visibleMedia } from './article-media.ts';
test('episode links render only safe navigation URLs, deduplicated and bounded',()=>{
  const m=(url:string,kind='audio')=>({url,kind,label:'Episode'});
  const links=visibleMedia([m('https://cdn.example/a.mp3'),m('https://cdn.example/a.mp3#duplicate'),m('javascript:alert(1)'),m('http://127.0.0.1/a'),m('https://x.internal/a'),m('https://cdn.example/a?token=private'),m('https://open.spotify.com/episode/ABC','episode'),m('https://cdn.example/b','unknown')]);
  assert.deepEqual(links.map(l=>[l.url,l.host]),[['https://cdn.example/a.mp3','cdn.example'],['https://open.spotify.com/episode/ABC','open.spotify.com']]);
  assert.deepEqual(visibleMedia(undefined),[]);
});
