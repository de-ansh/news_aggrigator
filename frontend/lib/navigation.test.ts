import {test} from 'node:test';
import assert from 'node:assert/strict';
import {WORKSPACE_GROUPS,WORKSPACE_PRIMARY,usesWorkspaceBar,workspaceDestination,workspaceLabel} from './navigation.ts';

test('all workspace destinations are uniquely represented and primary links are real',()=>{
  const hrefs=WORKSPACE_GROUPS.flatMap(g=>g.links.map(l=>l.href));
  assert.equal(new Set(hrefs).size,hrefs.length);
  assert.ok(WORKSPACE_PRIMARY.every(l=>hrefs.includes(l.href)));
  for(const path of ['/inbox','/grouped','/reading','/reading/shelves','/reading/learning','/reading/history','/reading/saved','/reading/downloads','/library','/listen','/vault','/semantic','/stats','/save','/sources'])assert.equal(usesWorkspaceBar(path),true,path);
  for(const path of ['/','/edition','/article/1','/book/1','/about','/privacy','/terms','/drive/callback','/unknown'])assert.equal(usesWorkspaceBar(path),false,path);
  assert.equal(workspaceDestination('/article/123'),'/');assert.equal(workspaceDestination('/book/123'),'/library');
  assert.equal(workspaceLabel('/reading/history'),'Reading history');assert.equal(workspaceLabel('/vault'),'Knowledge Vault');assert.equal(workspaceLabel('/book/1'),'Book library');
  assert.deepEqual(WORKSPACE_GROUPS.flatMap(g=>g.links.filter(l=>l.admin).map(l=>l.href)),['/save','/sources']);
});
