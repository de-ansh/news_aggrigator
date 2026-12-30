import {test} from 'node:test';
import assert from 'node:assert/strict';
import {filterLibrary,libraryCounts,parseLibraryLayout} from './library-view.ts';
const books=[{driveFileId:'a',progress:null},{driveFileId:'b',progress:{finished:false}},{driveFileId:'c',progress:{finished:true}}];
test('reading state and offline status are orthogonal and count only supplied books',()=>{
 const offline=new Set(['a','c','not-in-library']);
 assert.deepEqual(libraryCounts(books,offline),{all:3,reading:1,'not-started':1,finished:1,offline:2});
 assert.deepEqual(filterLibrary(books,'offline',offline).map(x=>x.driveFileId),['a','c']);
 assert.deepEqual(filterLibrary(books,'reading',offline).map(x=>x.driveFileId),['b']);
 assert.deepEqual(filterLibrary(books.slice(0,1),'finished',offline),[]);
});
test('invalid layout preferences fall back to covers',()=>{assert.equal(parseLibraryLayout('list'),'list');assert.equal(parseLibraryLayout('other'),'covers');assert.equal(parseLibraryLayout(null),'covers');});
