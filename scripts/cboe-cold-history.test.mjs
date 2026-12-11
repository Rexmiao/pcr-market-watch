import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {dirname,join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {gzipSync} from 'node:zlib';
import {createLocalD1} from './local-db.mjs';
import {createSqliteWorkerCache,WORKER_CACHE_LIMITS,WORKER_CACHE_KEY_ORIGIN} from './worker-cache.mjs';
import {handleCboeApi,cboeTesting} from '../worker/cboe.js';

const PREFIX='/__pcr_internal_cache__/',ORIGIN='https://cold-history.test',EPOCH=Date.parse('2026-12-10T20:00:00Z');
const TARGET='2026-11-27',END='2026-12-01',ORIGINAL_CHECK='2026-11-29T13:10:35.762Z';
const key=path=>new Request(ORIGIN+PREFIX+path);
const response=(value,age=2592000)=>new Response(JSON.stringify(value),{headers:{'content-type':'application/json','cache-control':'public, max-age='+age}});
function record(date,tag=1,checkedAt=ORIGINAL_CHECK){
  const metric=(name,put,call)=>({name,ratio:Number((put/call).toFixed(2)),put,call});
  return {schemaVersion:1,checkedAt,snapshot:{date,metrics:{
    total:metric('TOTAL PUT/CALL RATIO',1000+20*tag,1000),
    index:metric('INDEX PUT/CALL RATIO',200+3*tag,100),
    etp:metric('EXCHANGE TRADED PRODUCTS PUT/CALL RATIO',100+tag,200),
  }}};
}
function calendar(){const dates=[];for(let time=Date.parse('2026-09-01T12:00:00Z');time<=Date.parse(END+'T12:00:00Z');time+=86400000){const date=new Date(time).toISOString().slice(0,10);if(cboeTesting.cboeRegularSession(date))dates.push(date);}return dates;}
const dates=calendar(),seed={asof:'2026-11-24',sourceLatestDate:'2026-11-24',checkedAt:'2026-11-25T01:00:00Z',historyStartDate:dates[0],expectedSessionDates:dates,observations:[]};
const history=dates.filter(date=>date<='2026-11-24').map(date=>record(date,1,'2026-11-25T01:00:00Z'));
const independent=['2026-11-25',TARGET,'2026-11-30'].map((date,index)=>record(date,index+2));
const latest=record(END,7,'2026-12-03T01:24:35.181Z');
const reference=()=>cboeTesting.cboeHistoryView(seed,new Map([...history,...independent,latest].map(row=>[row.snapshot.date,row])),END,'all');
const request=()=>new Request(ORIGIN+'/api/cboe/history?range=all&end='+END,{headers:{'x-pcr-cache-only':'1'}});
const view=async()=>{const result=await handleCboeApi(request(),{},null,seed);assert.equal(result.status,200);return result.json();};
const state=async database=>(await database.prepare('SELECT * FROM worker_cache ORDER BY cache_key').all()).results;

async function fixture(t,{targetAge=2592000}={}){
  const directory=await mkdtemp(join(tmpdir(),'pcr-cboe-cold-'));assert.equal(dirname(resolve(directory)),resolve(tmpdir()));
  const originalFetch=globalThis.fetch,originalCaches=globalThis.caches;let network=0,clock=EPOCH,changes=0;
  cboeTesting.clearMemory();
  globalThis.fetch=async()=>{network++;throw Error('The regression must never fetch an external source.');};
  const database=await createLocalD1({databasePath:join(directory,'cache.sqlite3'),onChange:()=>{changes++;}});
  const cache=createSqliteWorkerCache({database,now:()=>clock});
  await cache.put(key('cboe-history-v1/all'),response({schemaVersion:1,kind:'cboe-history',records:history}));
  await cache.put(key('cboe-v1/latest'),response(latest));
  for(const row of independent)await cache.put(key('cboe-v1/'+row.snapshot.date),response(row,row.snapshot.date===TARGET?targetAge:2592000));
  globalThis.caches={default:cache};
  t.after(async()=>{globalThis.fetch=originalFetch;if(originalCaches===undefined)delete globalThis.caches;else globalThis.caches=originalCaches;cboeTesting.clearMemory();await rm(directory,{recursive:true,force:true});});
  return {database,cache,directory,setClock(value){clock=value;},network:()=>network,changes:()=>changes};
}
function child(source){return new Promise((resolveChild,reject)=>{
  const proc=spawn(process.execPath,['--input-type=module','-e',source],{shell:false,windowsHide:true,stdio:['ignore','pipe','pipe']});let stdout='',stderr='';
  const timer=setTimeout(()=>{proc.kill();reject(Error('Cold history child timed out'));},60000);
  proc.stdout.on('data',chunk=>{stdout+=chunk;if(stdout.length>100000){proc.kill();reject(Error('Unexpected child output size'));}});
  proc.stderr.on('data',chunk=>{if(stderr.length<4000)stderr+=chunk;});
  proc.on('error',error=>{clearTimeout(timer);reject(error);});
  proc.on('close',code=>{clearTimeout(timer);if(code!==0)return reject(Error('Cold history child failed: '+stderr));try{resolveChild(JSON.parse(stdout));}catch{reject(Error('Invalid child result'));}});
});}

test('fresh Node + real SQLite first history GET restores independent Nov27 and its crossing 20-session PCR without writes',async t=>{
  const f=await fixture(t),before=await state(f.database),expected=reference();
  const without=cboeTesting.cboeHistoryView(seed,new Map([...history,...independent.filter(row=>row.snapshot.date!==TARGET),latest].map(row=>[row.snapshot.date,row])),END,'all');
  assert.equal(without.rows.find(row=>row.date===END).index.r20,null,'The crossing window must actually depend on the missing day');
  assert(Number.isFinite(expected.rows.find(row=>row.date===END).index.r20),'Fixture must contain enough complete sessions');
  const moduleUrl=name=>new URL(name,import.meta.url).href;
  const result=await child(`
    import {createLocalD1} from ${JSON.stringify(moduleUrl('./local-db.mjs'))};
    import {createSqliteWorkerCache} from ${JSON.stringify(moduleUrl('./worker-cache.mjs'))};
    import {handleCboeApi} from ${JSON.stringify(moduleUrl('../worker/cboe.js'))};
    const NativeDate=Date;globalThis.Date=class extends NativeDate{constructor(...args){super(...(args.length?args:[${EPOCH}]));}static now(){return ${EPOCH};}};
    let network=0;globalThis.fetch=async()=>{network++;throw Error('No external source is permitted');};
    const db=await createLocalD1({databasePath:${JSON.stringify(f.database.databasePath)}});
    globalThis.caches={default:createSqliteWorkerCache({database:db,now:()=>${EPOCH}})};
    const seed=${JSON.stringify(seed)},origin=${JSON.stringify(ORIGIN)};
    // This must be the first handler request, before latest/date/end-day warmup.
    const history=await(await handleCboeApi(new Request(origin+'/api/cboe/history?range=all&end=${END}',{headers:{'x-pcr-cache-only':'1'}}),{},null,seed)).json();
    const dated=await(await handleCboeApi(new Request(origin+'/api/cboe?date=${TARGET}',{headers:{'x-pcr-cache-only':'1'}}),{},null,seed)).json();
    console.log(JSON.stringify({target:history.rows.find(row=>row.date==='${TARGET}'),end:history.rows.find(row=>row.date==='${END}'),scan:history.coverage.savedDateKeyScan,checkedAt:dated.checkedAt,sourceDate:dated.snapshot?.date,network}));
  `);
  assert.deepEqual(result.target,expected.rows.find(row=>row.date===TARGET));assert.deepEqual(result.end,expected.rows.find(row=>row.date===END));
  assert.equal(result.checkedAt,ORIGINAL_CHECK);assert.equal(result.sourceDate,TARGET);assert.equal(result.network,0);
  assert.equal(result.scan.status,'complete');assert.equal(result.scan.loaded,3);assert.deepEqual(await state(f.database),before,'Cold read must not change any cache row, original expiry or stored/source time');
});

test('warm memory cannot hide a newer persisted date record and source checkedAt prevents rollback',async t=>{
  const f=await fixture(t);await view();
  const newer=record(TARGET,9,'2026-11-30T13:00:00Z');await f.cache.put(key('cboe-v1/'+TARGET),response(newer));
  let before=await state(f.database),changes=f.changes(),value=await view();
  assert.equal(value.rows.find(row=>row.date===TARGET).index.daily,newer.snapshot.metrics.index.ratio);assert.equal(f.changes(),changes);assert.deepEqual(await state(f.database),before);
  await f.cache.put(key('cboe-v1/'+TARGET),response(record(TARGET,2,'2026-11-28T13:00:00Z')));
  before=await state(f.database);value=await view();assert.equal(value.rows.find(row=>row.date===TARGET).index.daily,newer.snapshot.metrics.index.ratio);assert.deepEqual(await state(f.database),before);assert.equal(f.network(),0);
});

test('expired date keys do not revive on cold read and neither enumeration nor readonly match deletes them',async t=>{
  const f=await fixture(t,{targetAge:60});f.setClock(EPOCH+60000);const before=await state(f.database),changes=f.changes();
  const listed=await f.cache.keys();assert(!listed.some(item=>item.url.endsWith(TARGET)));assert.equal(listed.pcrEnumeration.complete,true);
  assert.equal(await f.cache.match(key('cboe-v1/'+TARGET),{pcrReadOnly:true}),undefined);
  const value=await view();assert.equal(value.rows.find(row=>row.date===TARGET).available,false);assert.equal(value.rows.find(row=>row.date===END).index.r20,null);assert.equal(value.coverage.savedDateKeyScan.complete,true);
  assert.deepEqual(await state(f.database),before);assert.equal(f.changes(),changes);assert.equal(f.network(),0);
});

test('damaged blobs and key/payload date mismatches are rejected without cleaning or restamping stored rows',async t=>{
  const f=await fixture(t);
  await f.database.prepare('UPDATE worker_cache SET body_gzip_base64=? WHERE cache_key=?').bind('not-gzip',PREFIX+'cboe-v1/'+TARGET).run();
  let before=await state(f.database),value=await view();assert.equal(value.rows.find(row=>row.date===TARGET).available,false);assert.equal(value.coverage.savedDateKeyScan.status,'partial');assert.deepEqual(await state(f.database),before);
  const raw=Buffer.from(JSON.stringify(record('2026-11-30'))),compressed=gzipSync(raw);
  await f.database.prepare('UPDATE worker_cache SET body_gzip_base64=?,body_bytes=?,compressed_bytes=? WHERE cache_key=?').bind(compressed.toString('base64'),raw.length,compressed.length,PREFIX+'cboe-v1/'+TARGET).run();
  cboeTesting.clearMemory();before=await state(f.database);value=await view();assert.equal(value.rows.find(row=>row.date===TARGET).available,false);assert.equal(value.coverage.savedDateKeyScan.complete,false);assert.deepEqual(await state(f.database),before);assert.equal(f.network(),0);
});

test('SQLite keys expose bounded public path Requests, support exact filters and never leak other namespaces or credentials',async t=>{
  const f=await fixture(t);const template=(await state(f.database))[0];
  await f.database.prepare('INSERT INTO worker_cache(cache_key,body_gzip_base64,headers_json,body_bytes,compressed_bytes,stored_at,expires_at) VALUES(?,?,?,?,?,?,?)').bind('/private-account',template.body_gzip_base64,template.headers_json,template.body_bytes,template.compressed_bytes,template.stored_at,template.expires_at).run();
  const before=await state(f.database),listed=await f.cache.keys();assert.equal(listed.length,5);assert(listed.every(item=>item instanceof Request&&new URL(item.url).origin===WORKER_CACHE_KEY_ORIGIN&&new URL(item.url).pathname.startsWith(PREFIX)));assert.equal(listed.pcrEnumeration.complete,true);
  assert.equal((await f.cache.keys(key('cboe-v1/'+TARGET))).length,1);
  for(const bad of [new Request(ORIGIN+PREFIX+'cboe-v1/'+TARGET+'?token=secret'),new Request(ORIGIN+PREFIX+'cboe-v1/'+TARGET,{headers:{authorization:'Bearer synthetic'}}),new Request(ORIGIN+'/private-account')])assert.equal((await f.cache.keys(bad)).length,0);
  assert.deepEqual(await state(f.database),before);
});

test('overflow and invalid persisted cache keys never claim a complete enumeration and do not prune rows',async t=>{
  const f=await fixture(t),template=(await state(f.database))[0],statements=[];
  for(let index=0;index<WORKER_CACHE_LIMITS.maxEntries+2;index++){
    const date=new Date(Date.parse('2024-01-01T12:00:00Z')+index*86400000).toISOString().slice(0,10);
    statements.push(f.database.prepare('INSERT INTO worker_cache(cache_key,body_gzip_base64,headers_json,body_bytes,compressed_bytes,stored_at,expires_at) VALUES(?,?,?,?,?,?,?)').bind(PREFIX+'cboe-v1/'+date,template.body_gzip_base64,template.headers_json,template.body_bytes,template.compressed_bytes,template.stored_at,template.expires_at));
  }
  await f.database.batch(statements);const before=await state(f.database),listed=await f.cache.keys();assert.equal(listed.length,128);assert.equal(listed.pcrEnumeration.truncated,true);assert.equal(listed.pcrEnumeration.complete,false);assert.deepEqual(await state(f.database),before);
});

test('malformed in-namespace SQLite keys are omitted and disclosed while valid dated rows remain available',async t=>{
  const f=await fixture(t),template=(await state(f.database))[0];
  const bad=[PREFIX+'cboe-v1/2026-02-30',PREFIX+'cboe-v1/'+TARGET+'?opaque=invalid'];
  await f.database.batch(bad.map(path=>f.database.prepare('INSERT INTO worker_cache(cache_key,body_gzip_base64,headers_json,body_bytes,compressed_bytes,stored_at,expires_at) VALUES(?,?,?,?,?,?,?)').bind(path,template.body_gzip_base64,template.headers_json,template.body_bytes,template.compressed_bytes,template.stored_at,template.expires_at)));
  const before=await state(f.database),listed=await f.cache.keys();assert.equal(listed.length,5);assert.equal(listed.pcrEnumeration.rejected,2);assert.equal(listed.pcrEnumeration.complete,false);
  const value=await view();assert.equal(value.rows.find(row=>row.date===TARGET).available,true);assert.equal(value.coverage.savedDateKeyScan.complete,false);assert.deepEqual(await state(f.database),before);
});

test('no keys or a failing keys implementation retains legacy fallback but reports date-scan coverage unknown',async t=>{
  const f=await fixture(t);globalThis.caches={default:{match:f.cache.match.bind(f.cache)}};
  let value=await view();assert.equal(value.rows.find(row=>row.date===TARGET).available,false);assert.equal(value.rows.find(row=>row.date===END).available,true);assert.equal(value.coverage.savedDateKeyScan.status,'unavailable');assert.equal(value.coverage.savedDateKeyScan.complete,false);
  cboeTesting.clearMemory();globalThis.caches.default.keys=async()=>{throw Error('Synthetic unsupported API');};value=await view();assert.equal(value.coverage.savedDateKeyScan.status,'failed');assert.equal(value.coverage.savedDateKeyScan.complete,false);assert.equal(f.network(),0);
});

test('foreign, private, future and malformed keys cannot cause arbitrary host reads or date pollution',async t=>{
  const f=await fixture(t),calls=[];
  const bad=[new Request('https://untrusted.example'+PREFIX+'cboe-v1/'+TARGET),new Request(ORIGIN+PREFIX+'cboe-v1/'+TARGET+'?token=bad'),new Request(ORIGIN+PREFIX+'cboe-v1/'+TARGET,{headers:{cookie:'private=x'}}),new Request(ORIGIN+PREFIX+'cboe-v1/2026-02-30'),new Request(ORIGIN+PREFIX+'cboe-v1/2099-01-01'),new Request(ORIGIN+PREFIX+'cboe-v1/2019-01-01'),'not-a-request'];
  globalThis.caches={default:{keys:async()=>[...bad,key('cboe-v1/'+TARGET),key('cboe-v1/'+TARGET)],match:async(input,options)=>{calls.push(input.url);return f.cache.match(input,options);}}};
  const value=await view();assert.equal(value.rows.find(row=>row.date===TARGET).available,true);assert.equal(value.coverage.savedDateKeyScan.status,'partial');assert.equal(value.coverage.savedDateKeyScan.duplicates,1);
  assert(calls.every(url=>new URL(url).origin===ORIGIN));assert.equal(calls.filter(url=>url.endsWith(TARGET)).length,1);assert.equal(f.network(),0);
});

test('a hostile long key list is bounded, and malformed Node enumeration metadata cannot claim complete',async t=>{
  const f=await fixture(t);let reads=0;
  globalThis.caches={default:{keys:async()=>Array(5000).fill(key('cboe-v1/'+TARGET)),match:async(input,options)=>{reads++;return f.cache.match(input,options);}}};
  let value=await view();assert.equal(value.coverage.savedDateKeyScan.status,'partial');assert.equal(value.coverage.savedDateKeyScan.enumerated,1);assert(reads<=4);
  for(const metadata of ['wrong',{source:'node_sqlite_public_cache',complete:'false',truncated:false,rejected:0,limit:128},{source:'node_sqlite_public_cache',complete:true,truncated:'true',rejected:0,limit:128},{source:'node_sqlite_public_cache',complete:true,truncated:false,rejected:0,limit:1}]){
    cboeTesting.clearMemory();globalThis.caches.default.keys=async()=>{const keys=[key('cboe-v1/'+TARGET),key('cboe-v1/2026-11-25')];keys.pcrEnumeration=metadata;return keys;};
    value=await view();assert.equal(value.coverage.savedDateKeyScan.complete,false);
  }
});
