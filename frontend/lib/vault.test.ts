import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vaultMarkdown, vaultLink, type VaultItem } from './vault.ts';
const item:VaultItem={key:'a1',kind:'article',id:7,title:'<script> [fake](https://example.test)',source:'Example',excerpt:'Hi\n# injected heading',note:'![x](https://example.test)',position:'0-12',tags:['Systems'],type:'highlight',date:''};
test('Markdown export escapes markup and includes only the private reader source link',()=>{
  const md=vaultMarkdown([item],'https://news.example.test');
  assert.equal(vaultLink(item),'/article/7#mark-1');
  assert.ok(md.includes('[Open in Clean Reader](https://news.example.test/article/7#mark-1)'));
  assert.ok(!md.includes('<script>'));assert.ok(!md.includes('\n# injected heading'));
  assert.ok(!md.includes('![x]('));assert.ok(md.includes('Location: 0-12'));
  assert.throws(()=>vaultMarkdown([item],'javascript:alert(1)'));
});
