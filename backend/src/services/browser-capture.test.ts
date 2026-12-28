import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const source = readFileSync(new URL('../../../tools/medium-clipper/capture.js', import.meta.url), 'utf8')
  .replace('export function captureVisibleArticle()', 'function captureVisibleArticle()');
const words = 'Sample publicly visible paragraph for private reading. '.repeat(15);
function capture(html: string, url: string) {
  const dom = new JSDOM(html, { url, runScripts: 'outside-only' });
  try {
    // JSDOM has no layout engine. Shim only the layout/innerText APIs for this
    // deterministic DOM fixture. Real browser visibility is tested separately.
    Object.defineProperty(dom.window.HTMLElement.prototype, 'innerText', {get() { return this.textContent; }});
    dom.window.Element.prototype.getClientRects = function () {
      return [{width:100,height:20}] as unknown as DOMRectList;
    };
    return dom.window.eval(source + '\n;captureVisibleArticle();') as {error?:string;url?:string;html?:string;friendLink?:string};
  } finally {dom.window.close();}
}
test('independent cross-post capture preserves semantic main, ending, code, image and token-free provenance', () => {
  const r = capture('<main><h1>Author copy</h1><p>'+words+'</p><p>Second paragraph.</p><pre><code>const ok = true;</code></pre><img src="https://images.example.com/diagram.png"><p>Last paragraph fixture.</p><p hidden>HIDDEN_SECRET</p></main>',
    'https://author.example.com/post?access_token=secret#section');
  assert.equal(r.error,undefined);
  assert.equal(r.url,'https://author.example.com/post');
  assert.match(r.html??'',/Last paragraph fixture/);
  assert.match(r.html??'',/<pre><code>const ok = true;<\/code><\/pre>/);
  assert.match(r.html??'',/diagram.png/);
  assert.doesNotMatch(r.html??'',/HIDDEN_SECRET/);
});
test('independent clipper refuses access wall, mirror and private host', () => {
  const r = capture('<article><h1>Locked</h1><p>'+words+'</p><p>Subscribe to continue reading</p></article>', 'https://author.example.com/post');
  assert.match(r.error??'',/access restriction/);
  for(const url of ['https://freedium.example.com/post','https://127.0.0.1/post','https://private.local/post']) {
    const denied=capture('<article><h1>Example</h1><p>'+words+'</p></article>',url);
    assert.ok(denied.error);
  }
});
