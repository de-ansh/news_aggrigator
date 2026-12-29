import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {gzipSync,brotliCompressSync} from 'node:zlib';
import {boundedBody,isPublicIPv4,makePublicFetcher,pinnedRequestOptions,publicDestination,PublicFetchProblem} from './public-fetch.js';

const allowed='93.184.216.34',other='8.8.8.8';
const dns=(...ips:string[])=>async()=>ips.map(address=>({address,family:4}));
const redirect=(location:string)=>new Response(null,{status:302,headers:{location}});
const result=()=>new Response('fixture',{headers:{'content-type':'text/plain'}});

test('canonical URL rejects literals, alternate IP notations, credentials, ports, local names and protocols before DNS',()=>{
  const blocked=['http://127.0.0.1','http://2130706433','http://0x7f000001','http://0177.0.0.1','http://127.1','https://[::1]','https://[::ffff:127.0.0.1]','https://8.8.8.8','http://169.254.169.254','https://user:password@publisher.com','http://publisher.com:8080','https://publisher.com.','http://localhost','http://foo.local','http://x.internal','http://x.onion','http://foo.home','http://foo.arpa','file:///etc/passwd','gopher://publisher.com','ftp://publisher.com','https://-fake.com','https://fake..com'];
  for(const url of blocked)assert.throws(()=>publicDestination(url),PublicFetchProblem,url);
  assert.equal(publicDestination('https://publisher.com:443/blog#section').href,'https://publisher.com/blog');
  assert.equal(publicDestination('http://publisher.com:80/feed').href,'http://publisher.com/feed');
  assert.equal(publicDestination('https://bücher.de/feed').hostname,'xn--bcher-kva.de');
});
test('all special-purpose and mapped IPv4 addresses are rejected, public IPv4 accepted',()=>{
  for(const a of ['0.0.0.0','10.9.8.7','100.64.0.1','100.127.255.254','127.2.3.4','169.254.169.254','172.16.0.1','172.31.255.1','192.0.0.9','192.0.2.1','192.31.196.1','192.52.193.1','192.88.99.2','192.168.0.1','192.175.48.1','198.18.1.1','198.19.1.1','198.51.100.1','203.0.113.1','224.1.1.1','239.1.1.1','240.0.0.1','255.255.255.255','::1','::ffff:8.8.8.8','2001:4860:4860::8888'])assert.equal(isPublicIPv4(a),false,a);
  for(const a of [allowed,other,'100.63.0.1','100.128.0.1','172.15.0.1','172.32.0.1','1.1.1.1'])assert.equal(isPublicIPv4(a),true,a);
});
test('private/mixed DNS, no IPv4, direct IP and media paths never invoke a socket',async()=>{
  let calls=0;
  for(const resolver of [dns('127.0.0.1'),dns(allowed,'10.0.0.1'),dns('169.254.169.254'),dns(),async()=>[{address:'::ffff:127.0.0.1',family:6}]]){
    const get=makePublicFetcher(resolver,async()=>{calls++;return result()});await assert.rejects(get('https://publisher.com/feed'),PublicFetchProblem);
  }
  const get=makePublicFetcher(dns(allowed),async()=>{calls++;return result()});
  await assert.rejects(get('https://127.0.0.1/feed'));await assert.rejects(get('https://publisher.com/episode.mp3'));await assert.rejects(get('https://publisher.com/feed',{method:'POST',body:'x'}));assert.equal(calls,0);
});
test('redirects re-resolve each hop; rebinding, internal redirects, https downgrade and excessive redirects fail closed',async()=>{
  let resolutions=0,calls=0;
  const rebind=makePublicFetcher(async()=>[{address:++resolutions===1?allowed:'127.0.0.1',family:4}],async()=>{calls++;return redirect('/next')});
  await assert.rejects(rebind('https://publisher.com/feed'));assert.equal(resolutions,2);assert.equal(calls,1);
  for(const dest of ['http://publisher.com/next','http://169.254.169.254/latest/meta-data','https://private.internal','https://[::ffff:127.0.0.1]','https://publisher.com:444/next','https://user@publisher.com/next','file:///etc/passwd','https://publisher.com/episode.mp4']){
    let reached=0;const f=makePublicFetcher(dns(allowed),async()=>{reached++;return redirect(dest)});await assert.rejects(f('https://publisher.com/feed'));assert.equal(reached,1,dest);
  }
  let hops=0;const looping=makePublicFetcher(dns(allowed),async()=>redirect('/'+(++hops)));await assert.rejects(looping('https://publisher.com/0'),/limit/);assert.equal(hops,6);
  const fixed=makePublicFetcher(dns(allowed),async()=>redirect('https://other.com/page'));await assert.rejects(fixed('https://publisher.com/feed',{redirect:'error'}),/Unexpected/);
});
test('valid HTTP upgrade and public redirects pin each address, strip credentials and cross-origin validators',async()=>{
  const seen:{url:string;address:string;headers:Record<string,string>}[]=[];
  const f=makePublicFetcher(async host=>[{address:host==='publisher.com'?allowed:other,family:4}],async(url,address,headers)=>{seen.push({url:url.href,address,headers:{...headers}});return seen.length===1?redirect('https://other.com/feed'):result()});
  const response=await f('http://publisher.com/rss',{headers:{Authorization:'Bearer secret',Cookie:'session=secret',Host:'private.internal',Referer:'https://private.internal',Accept:'application/rss+xml','If-None-Match':'old-tag','User-Agent':'Test reader'}});
  assert.equal(await response.text(),'fixture');assert.deepEqual(seen.map(x=>[x.url,x.address]),[['http://publisher.com/rss',allowed],['https://other.com/feed',other]]);assert.equal(seen[0].headers['if-none-match'],'old-tag');assert.equal(seen[1].headers['if-none-match'],undefined);assert.ok(seen.every(x=>!x.headers.cookie&&!x.headers.authorization&&!x.headers.host&&!x.headers.referer&&x.headers['accept-encoding']==='identity'));
});
test('real socket options keep original TLS host and fixed address; no agent or fallback',()=>{
  const signal=AbortSignal.timeout(1000);const opts=pinnedRequestOptions(new URL('https://publisher.com/rss'),allowed,{accept:'text/xml'},signal);
  assert.equal(opts.agent,false);assert.equal(opts.family,4);assert.equal(opts.autoSelectFamily,false);assert.equal(opts.servername,'publisher.com');assert.equal(opts.rejectUnauthorized,true);assert.equal(opts.signal,signal);
  opts.lookup!('publisher.com',{},(error,address,family)=>{assert.equal(error,null);assert.equal(address,allowed);assert.equal(family,4)});
  opts.lookup!('evil.com',{},error=>assert.ok(error));assert.throws(()=>pinnedRequestOptions(new URL('https://publisher.com'), '127.0.0.1',{},signal));
});
test('bounded streaming: wire bytes and decompressed bytes, unsupported encoding, cancellation',async()=>{
  const signal=AbortSignal.timeout(1000);
  const normal=Buffer.from('hello publisher');assert.equal(Buffer.from(await boundedBody(Readable.from([normal]),'identity',100,signal)).toString(),normal.toString());
  assert.equal(Buffer.from(await boundedBody(Readable.from([gzipSync(normal)]),'gzip',100,signal)).toString(),normal.toString());
  assert.equal(Buffer.from(await boundedBody(Readable.from([brotliCompressSync(normal)]),'br',100,signal)).toString(),normal.toString());
  await assert.rejects(boundedBody(Readable.from([Buffer.alloc(51),Buffer.alloc(51)]),'identity',100,signal),/too large/);
  await assert.rejects(boundedBody(Readable.from([gzipSync(Buffer.alloc(100_000))]),'gzip',1000,signal),/too large/);
  await assert.rejects(boundedBody(Readable.from([normal]),'weird',100,signal),/encoding/);
  const ac=new AbortController();let contacted=false;const f=makePublicFetcher(()=>new Promise(()=>{}),async()=>{contacted=true;return result()});const pending=f('https://publisher.com',{signal:ac.signal});ac.abort();await assert.rejects(pending,/timed out/);assert.equal(contacted,false);
});
