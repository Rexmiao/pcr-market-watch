import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createLocalD1} from './local-db.mjs';
import {createAdminHyCreditHandler,hyDailyAt} from './admin-hy-credit.mjs';

const origin='https://unit.example',owner={authenticated:true},source='observation_date,BAMLH0A0HYM2\n2026-11-19,3.52\n2026-11-20,3.76\n2026-11-23,3.63\n2026-11-24,3.72\n2026-11-25,3.77\n2026-11-26,3.77\n';
const request=(suffix='',method='GET',privateRoute=false)=>new Request(origin+(privateRoute?'/api/admin/hy-credit':'/api/hy-credit')+suffix,{method,headers:method==='POST'?{'content-type':'application/json',origin}:{},...(method==='POST'?{body:'{}'}:{})});
const body=async(handler,suffix='',method='GET',privateRoute=false)=>{const r=await handler(request(suffix,method,privateRoute),owner);assert.equal(r.status,200);return r.json();};

test('public enablement is explicit and raw observations and private diagnostics never enter public history',async()=>{
  let calls=0;const handler=createAdminHyCreditHandler({fetcher:async()=>{calls++;return new Response(source);},now:()=>Date.parse('2026-11-29T15:00:00Z'),allowedOrigins:[origin]});
  assert.equal((await handler(request())).status,403);assert.equal((await handler(request('/history?date=2026-11-29', 'GET',true))).status,401);
  assert.equal(calls,0);
  const publicHandler=createAdminHyCreditHandler({publicDisplay:true,fetcher:async()=>new Response(source),now:()=>Date.parse('2026-11-29T15:00:00Z'),allowedOrigins:[origin]});
  await body(publicHandler,'/refresh','POST');const value=await body(publicHandler,'/history?date=2026-11-29');
  assert.equal(value.private,false);assert.equal(value.queryDate,'2026-11-29');assert.equal(value.snapshot.item.value,3.77);assert.equal(value.snapshot.item.change5dBp,25);
  assert(!JSON.stringify(value).includes('3.52'));assert(!JSON.stringify(value).includes('captureId'));assert(!JSON.stringify(value).includes('rows'));
  const daily=await body(publicHandler,'/daily');assert(!Object.hasOwn(daily,'lastRun'));assert(!Object.hasOwn(daily,'monitoringSince'));
  const missing=await body(publicHandler,'/history?date=2026-11-28');assert.equal(missing.available,false);assert.equal(missing.snapshot,null);assert.equal(missing.queryDate,'2026-11-28');
});

test('bootstrap remains distinct from the 18:00 run and daily targets follow daylight saving',async()=>{
  let clock=Date.parse('2026-11-29T15:00:00Z');const handler=createAdminHyCreditHandler({automatic:true,publicDisplay:true,fetcher:async()=>new Response(source),now:()=>clock,allowedOrigins:[origin]});
  await handler.runDaily({startup:true});assert.equal((await handler.daily()).lastRun.mode,'bootstrap');assert.equal((await handler.daily()).nextRunAt,'2026-11-29T23:00:00.000Z');
  clock=hyDailyAt('2026-11-29');assert.equal((await handler.runDaily()).captured,true);assert.equal((await handler.daily()).lastRun.mode,'scheduled');assert.equal((await handler.runDaily()).status,'already_saved');
  clock=Date.parse('2026-12-01T11:00:00Z');assert.equal((await handler.runDaily({startup:true})).captured,true);assert.equal((await handler.daily()).lastRun.mode,'catch_up');assert.equal((await body(handler,'/history?date=2026-11-30')).available,false);
  assert.equal(new Date(hyDailyAt('2026-07-01')).toISOString(),'2026-07-01T22:00:00.000Z');
  const index=await body(handler,'/history/index');assert.deepEqual(index.dates,['2026-12-01','2026-11-29']);assert.equal(index.items.find(r=>r.queryDate==='2026-11-29').snapshotCount,2);
});

test('bounded automatic retries do not overwrite values or fabricate missing query days',async()=>{
  let clock=Date.parse('2026-11-29T23:01:00Z');const handler=createAdminHyCreditHandler({automatic:true,publicDisplay:true,fetcher:async()=>{throw Error('private upstream detail');},now:()=>clock,allowedOrigins:[origin]});
  for(let n=0;n<3;n++){await handler.runDaily();clock+=900000;}
  assert.equal((await handler.runDaily()).status,'attempt_limit');assert.equal((await body(handler)).item.value,null);assert.deepEqual((await body(handler,'/history/index')).dates,[]);
  assert(!JSON.stringify(await handler.daily()).includes('private upstream'));
});

test('SQLite snapshots restore after restart and retain earlier source revisions without fetching on GET',async()=>{
  const folder=await mkdtemp(join(tmpdir(),'pcr-hy-'));try{
    const database=await createLocalD1({databasePath:join(folder,'hy.sqlite3')});let clock=Date.parse('2026-11-29T15:00:00Z');let value=source;
    const handler=createAdminHyCreditHandler({database,publicDisplay:true,fetcher:async()=>new Response(value),now:()=>clock,allowedOrigins:[origin]});
    await body(handler,'/refresh','POST');
    const restarted=createAdminHyCreditHandler({database,publicDisplay:true,fetcher:async()=>{throw Error('No fetch on GET');},now:()=>clock,allowedOrigins:[origin]});
    assert.equal((await body(restarted)).item.value,3.77);assert.equal((await body(restarted)).refreshStatus,'restored');
    assert.equal((await body(restarted,'/history?date=2026-11-29')).snapshot.item.value,3.77);
    const row=await database.prepare('SELECT payload_json FROM hy_credit_snapshots LIMIT 1').first();const saved=JSON.parse(row.payload_json);assert.equal(saved.rows[0].value,3.52);assert.equal(saved.firstSeenAt,new Date(clock).toISOString());
    const run=JSON.parse((await database.prepare('SELECT payload_json FROM hy_credit_runs LIMIT 1').first()).payload_json);assert.equal(run.mode,'public_refresh');
    value=source.replace('2026-11-26,3.77','2026-11-26,3.80');clock+=30001;await body(handler,'/refresh','POST');
    assert.equal((await body(handler,'/history?date=2026-11-29')).snapshot.item.value,3.8);
    const revisions=(await database.prepare('SELECT payload_json FROM hy_credit_snapshots ORDER BY rowid').all()).results.map(r=>JSON.parse(r.payload_json));
    assert.deepEqual(revisions.map(r=>r.item.value),[3.77,3.8]);assert.equal(revisions[0].rows.at(-1).value,3.77);
  }finally{await rm(folder,{recursive:true});}
});
