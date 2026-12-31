import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {readerDatabaseUrl} from './prisma.js';
test('PostgreSQL runtime forces a bounded pool while preserving scoped URL options',()=>{
 const url=new URL(readerDatabaseUrl('postgresql://reader_app:fixture@db:5432/reader?schema=private&connection_limit=99&pool_timeout=1000'));
 assert.equal(url.searchParams.get('schema'),'private');
 assert.equal(url.searchParams.get('connection_limit'),'4');
 assert.equal(url.searchParams.get('pool_timeout'),'5');
 assert.equal(url.searchParams.get('connect_timeout'),'5');
 assert.equal(url.hostname,'db');
});
