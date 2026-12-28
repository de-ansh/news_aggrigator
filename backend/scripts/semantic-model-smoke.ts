import assert from 'node:assert/strict';
import { localEmbedding } from '../src/services/semantic-search.js';
const embed = localEmbedding(process.env);
if (!embed) throw new Error('Enable the approved local model explicitly before the synthetic smoke test.');
const docs = ['Brokered messages decouple producers and consumers. A worker processes each job when ready.',
  'A balanced fund spreads capital across stocks and bonds to reduce exposure to downturns.',
  'Leaves turn sunlight, water and carbon dioxide into stored chemical energy.',
  'A transaction journal replays committed operations on recovery after sudden shutdown.',
  'Children learn pronunciation by listening and imitating speech sounds.'];
const queries = [
  ['asynchronous communication across distributed services',0],
  ['diversifying investments to manage financial risk',1],
  ['how plants make food using light',2],
  ['database durability in a crash',3],
  ['language acquisition in youngsters',4]];
async function main(){
 const t0=performance.now();
 const vectors=await embed!(docs.map(x=>'search_document: '+x),AbortSignal.timeout(45000));
 console.log('document vectors',vectors.length,'dimensions',vectors[0].length,'ms',Math.round(performance.now()-t0));
 const t=performance.now();
 const q=await embed!(queries.map(x=>'search_query: '+x[0]),AbortSignal.timeout(45000));
 for(let i=0;i<q.length;i++){
   const ranked=vectors.map((v,j)=>[j,v.reduce((s,x,k)=>s+x*q[i][k],0)]).sort((a,b)=>b[1]-a[1]);
   console.log(JSON.stringify({query:queries[i][0],expected:queries[i][1],top:ranked[0][0],similarity:Math.round(ranked[0][1]*1000)/1000}));
   assert.equal(ranked[0][0],queries[i][1]);
 }
 console.log('PASS top-1 5/5 synthetic questions, query batch ms',Math.round(performance.now()-t));
}
main().catch(e=>{console.error(e);process.exitCode=1})
