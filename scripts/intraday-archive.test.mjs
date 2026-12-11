import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createLocalD1} from './local-db.mjs';
import {runIntradayCapture,readIntradayDay,readIntradaySample,readIntradayDates,readIntradayStatus,INTRADAY_ARCHIVE_LIMITS} from './intraday-archive.mjs';
import {intradayClock,intradaySession,nextIntradayRun,intradayMinuteBucket,computeIntradayMetrics,computeIntradayInterval,combineIntradayPCR,intradayExpectedBuckets} from '../worker/intraday-model.js';

function sample({bucket='2026-12-10T15:00:00.000Z',call=100,put=120,disclosed=true,symbol='SPY',expiry='2026-12-10',products}={}){
  const product=symbol==='SPX'?'SPXW':'SPY',stats={rows:[{expiry,callVolume:call,putVolume:put,callOi:null,putOi:null}],checkedAt:bucket,sourceUpdatedAt:null,coverageComplete:true,productCoverageDisclosed:disclosed,productCodes:[product],actualProducts:products||[{strike_date:expiry,product_code:product}]};
  return {symbol,minuteBucket:bucket,provider:'moomoo_webapi',providerSymbol:symbol==='SPX'?'US..SPX':'US.SPY',indexOptionType:symbol==='SPX'?1002:null,status:'ok',stats,metrics:computeIntradayMetrics(stats,bucket.slice(0,10))};
}
async function fixture(){
  const directory=await mkdtemp(join(tmpdir(),'pcr-intraday-')),migrations=join(directory,'migrations');await mkdir(join(migrations,'meta'),{recursive:true});
  await writeFile(join(migrations,'0010_intraday_archive.sql'),await readFile(new URL('../drizzle/0010_intraday_archive.sql',import.meta.url)));
  await writeFile(join(migrations,'meta','_journal.json'),JSON.stringify({entries:[{tag:'0010_intraday_archive',idx:0}]}));
  const database=await createLocalD1({databasePath:join(directory,'test.sqlite3'),migrationsDirectory:migrations});
  let clock=Date.parse('2026-12-10T15:00:00Z'),failure=null,expiry='2026-12-10',disclosed=true,gammaSource=Date.parse('2026-12-10T14:59:00Z');
  const calls=[];let held=null;
  const observation=(kind,symbol,data)=>({provider:'moomoo_webapi',kind,symbol,providerSymbol:symbol==='SPX'?'US..SPX':'US.SPY',indexOptionType:symbol==='SPX'?1002:null,checkedAt:new Date(clock).toISOString(),sourceUpdatedAt:null,coverageComplete:true,data});
  const client={
    async minuteStatistics(symbol){calls.push({kind:'stats',symbol,at:clock});if(held)await held;if(failure)throw failure;clock+=10;const product=symbol==='SPX'?'SPXW':'SPY',extra=Math.floor((clock-Date.parse('2026-12-10T15:00:00Z'))/60000)*10;return {...observation('minute_statistics',symbol,{items:[{strike_date:expiry,call_volume:100+extra,put_volume:120+extra*2,call_open_interest:null,put_open_interest:null}]}),productCodes:disclosed?[product]:[],actualProducts:[{strike_date:expiry,product_code:disclosed?product:null}],productCoverageDisclosed:disclosed};},
    async minuteGamma(symbol,{expiries}){calls.push({kind:'gamma',symbol,at:clock,expiries});if(failure)throw failure;clock+=10;return observation('gamma_exposure',symbol,{underlying_price:symbol==='SPX'?7000:700,update_time:gammaSource,call_wall_strike:710,put_wall_strike:690,zero_gamma_points:[700],zero_gamma_disclosed:true,items:[{strike_price:700,call_gex:20,put_gex:-10,net_gex:10}],profile_points:[{spot_price:690,aggregate_gex:-10},{spot_price:710,aggregate_gex:20}],interpolated_points:[]});}
  };
  return {database,calls,client,options:{database,webApiClient:client,now:()=>new Date(clock),sleep:async ms=>{clock+=ms;}},setClock:value=>{clock=Date.parse(value);},setFailure:value=>{failure=value;},setExpiry:value=>{expiry=value;},setDisclosed:value=>{disclosed=value;},setGammaSource:value=>{gammaSource=value===null?null:Date.parse(value);},hold:value=>{held=value;}};
}

test('excluded product coverage survives immutable full and lightweight archive reads',async()=>{
  const f=await fixture(),original=f.client.minuteStatistics;
  f.client.minuteStatistics=async symbol=>({...await original(symbol),volumeCoverageComplete:true,standardFilter:{basis:'declared_standard_products',includedProductCodes:symbol==='SPX'?['SPX','SPXW']:['SPY']},excludedProducts:[{strike_date:'2026-12-10',product_code:symbol==='SPX'?'SPXO':'B1SPY',reason:'outside_declared_standard_scope'}]});
  await runIntradayCapture(f.options);
  for(const symbol of ['SPY','SPX']){
    const day=await readIntradayDay({database:f.database,date:'2026-12-10',symbol,now:()=>new Date('2026-12-10T15:02:00Z')});
    assert.equal(day.samples[0].stats.excludedProducts[0].product_code,symbol==='SPX'?'SPXO':'B1SPY');
    assert.equal(day.samples[0].stats.standardFilter.basis,'declared_standard_products');
    assert.equal(day.samples[0].metrics.zeroDte.callVolume,100);
    const full=await readIntradayDay({database:f.database,date:'2026-12-10',symbol,now:()=>new Date('2026-12-10T15:02:00Z'),includeGamma:true});
    assert.deepEqual(full.samples[0].stats.excludedProducts,day.samples[0].stats.excludedProducts);
    assert.equal(full.samples[0].stats.rows.length,1);
  }
});

test('published 2026–2028 calendar handles holidays, early closes and DST; other years stay unverified',()=>{
  assert.equal(intradayClock('2026-12-10T14:29:59Z').marketOpen,false);
  assert.equal(intradayClock('2026-12-10T14:30:00Z').marketOpen,true);
  assert.equal(intradayClock('2026-07-02T13:30:00Z').marketOpen,true);
  assert.equal(intradayClock('2026-11-26T15:00:00Z').marketOpen,false);
  assert.equal(intradayClock('2026-11-27T17:59:59Z').marketOpen,true);
  assert.equal(intradayClock('2026-11-27T18:00:00Z').marketOpen,false);
  assert.equal(intradayClock('2027-07-05T15:00:00Z').marketOpen,false);
  assert.equal(intradaySession('2028-07-03').close,'13:00');
  assert.equal(intradaySession('2027-12-31').tradingDay,true);
  assert.equal(intradaySession('2029-01-02').calendarVerified,false);
  assert.equal(nextIntradayRun('2026-12-10T14:29:30Z'),'2026-12-10T14:30:00.000Z');
  assert.equal(nextIntradayRun('2026-11-27T17:59:10Z'),'2026-11-30T14:30:00.000Z');
  assert.equal(intradayMinuteBucket('2026-12-10T15:00:59.999Z'),'2026-12-10T15:00:00.000Z');
});
test('metrics sum counts, exclude expired rows and preserve zero or missing denominators',()=>{
  assert.deepEqual(computeIntradayMetrics([{expiry:'2026-12-09',callVolume:10000,putVolume:1},{expiry:'2026-12-10',callVolume:20,putVolume:40},{expiry:'2026-12-11',callVolume:80,putVolume:10}],'2026-12-10'),{all:{callVolume:100,putVolume:50,pcr:0.5},zeroDte:{callVolume:20,putVolume:40,pcr:2}});
  assert.equal(sample({call:0}).metrics.all.pcr,null);
  assert.equal(sample({expiry:'2026-12-11'}).metrics.zeroDte,null);
  assert.deepEqual(computeIntradayMetrics([{expiry:'2026-12-10',callVolume:null,putVolume:3}],'2026-12-10'),{all:null,zeroDte:null});
  const incomplete=sample();incomplete.stats.coverageComplete=false;assert.equal(computeIntradayMetrics(incomplete.stats,'2026-12-10').all,null);
});
test('incremental PCR rejects revisions, undisclosed/changing coverage and failed predecessors',()=>{
  const a=sample(),b=sample({bucket:'2026-12-10T15:01:00.000Z',call:110,put:140});
  assert.deepEqual(computeIntradayInterval(a,b),{seconds:60,callVolume:10,putVolume:20,pcr:2,status:'ok',scope:'all'});
  assert.equal(computeIntradayInterval(null,b).status,'first_sample');
  assert.equal(computeIntradayInterval(a,sample({bucket:b.minuteBucket,call:90})).status,'counter_reset');
  assert.equal(computeIntradayInterval(a,sample({bucket:b.minuteBucket,disclosed:false})).status,'source_unknown');
  assert.equal(computeIntradayInterval(a,sample({bucket:b.minuteBucket,products:[{strike_date:'2026-12-10',product_code:'SPY'},{strike_date:'2026-12-11',product_code:'SPY'}]})).status,'scope_changed');
  assert.equal(computeIntradayInterval({...a,stats:null},b).status,'error');
  const gap=computeIntradayInterval(a,sample({bucket:'2026-12-10T15:02:00.000Z',call:120,put:180}));assert.equal(gap.status,'gap');assert.equal(gap.seconds,120);assert.equal(gap.pcr,3);
  assert.equal(computeIntradayInterval(a,sample({bucket:b.minuteBucket,call:100,put:130})).status,'zero_calls');
});
test('SPY+SPX PCR sums matched-slot contracts, never averages ratios or combines GEX',()=>{
  const combined=combineIntradayPCR(sample({call:100,put:200}),sample({symbol:'SPX',call:300,put:300}));
  assert.equal(combined.pcr,1.25);assert.equal(combined.basis,'contract_count_sum');assert(!Object.hasOwn(combined,'gamma'));
  assert.equal(combineIntradayPCR(sample(),sample({symbol:'SPX',bucket:'2026-12-10T15:01:00.000Z'})),null);
  assert.equal(combineIntradayPCR(sample(),null),null);
});
test('real SQLite capture is compressed, append-only, shared-slot idempotent and correctly timed',async()=>{
  const f=await fixture(),first=await runIntradayCapture(f.options);assert.equal(first.status,'success');assert.equal(f.calls.length,4);
  for(let index=1;index<f.calls.length;index++)assert(f.calls[index].at-f.calls[index-1].at>=1000);
  assert.equal((await runIntradayCapture({...f.options,mode:'manual'})).status,'already_captured');assert.equal(f.calls.length,4);
  const dbRows=(await f.database.prepare('SELECT * FROM intraday_minute_samples').all()).results;assert.equal(dbRows.length,2);assert(dbRows.every(row=>row.payload_bytes>row.compressed_bytes));
  await assert.rejects(f.database.prepare('UPDATE intraday_minute_samples SET status=?').bind('changed').run(),/immutable/);
  await assert.rejects(f.database.prepare('DELETE FROM intraday_minute_samples').run(),/append-only/);
  f.setClock('2026-12-10T15:01:00Z');await runIntradayCapture(f.options);
  const day=await readIntradayDay({...f.options,date:'2026-12-10',symbol:'SPY'});assert.equal(day.samples.length,2);assert.equal(day.samples[1].interval.status,'ok');assert.equal(day.samples[1].gexState,'repeated_source');assert.equal(day.samples[0].stats.sourceUpdatedAt,null);assert.equal(day.samples[0].stats.rows,undefined);assert.equal(day.samples[0].stats.expiryCount,1);assert.equal(day.samples[0].stats.actualProducts,undefined);assert.match(day.samples[0].scopeSignature,/^sha256:[a-f0-9]{64}$/);
  assert.equal(day.samples[0].gammaDetailAvailable,true);assert.equal(day.samples[0].gamma.summaryOnly,true);assert.equal(day.samples[0].gamma.items,undefined);assert.equal(day.samples[0].gamma.profile,undefined);
  const detail=await readIntradaySample({...f.options,date:'2026-12-10',symbol:'SPY',minuteBucket:day.samples[0].minuteBucket});assert.equal(detail.sample.gamma.items[0].callGex,20);assert.equal(detail.sample.gamma.profile.length,2);
  const fullDay=await readIntradayDay({...f.options,date:'2026-12-10',symbol:'SPY',includeGamma:true});assert.equal(fullDay.samples[0].gamma.items.length,1);assert.equal(fullDay.samples[0].stats.rows[0].callOi,null);
  assert.equal((await readIntradaySample({...f.options,date:'2026-12-10',symbol:'SPY',minuteBucket:'2026-12-10T14:30:00.000Z'})).sample,null);
  await assert.rejects(readIntradaySample({...f.options,date:'2026-12-10',symbol:'SPY',minuteBucket:'2026-12-10T15:00:00.001Z'}),/INVALID_QUERY/);
  assert.deepEqual((await readIntradayDates(f.options)).dates,['2026-12-10']);
  const combined=await readIntradayDay({...f.options,date:'2026-12-10',symbol:'combined'});assert.equal(combined.samples[0].metrics.all.callVolume,200);assert.equal(combined.samples[0].gamma,null);
  const status=await readIntradayStatus(f.options);assert.equal(status.running,false);assert.equal(status.lastRun.status,'complete');assert.equal(status.backfill,false);
});
test('no 0DTE expiry never requests nearest expiry as a substitute',async()=>{
  const f=await fixture();f.setExpiry('2026-12-11');assert.equal((await runIntradayCapture(f.options)).status,'success');assert.equal(f.calls.length,2);assert(f.calls.every(call=>call.kind==='stats'));
  const day=await readIntradayDay({...f.options,date:'2026-12-10',symbol:'SPY'});assert.equal(day.samples[0].gamma,null);assert.equal(day.samples[0].metrics.zeroDte,null);assert.deepEqual(day.samples[0].actualExpiries,[]);
});
test('auth and 429 failures archive safe statuses and persist backoff across collector instances',async()=>{
  for(const failure of [{code:'AUTH_REQUIRED',message:'secret-token'},{code:'RATE_LIMITED',retryAfterSeconds:180,message:'secret-token'}]){
    const f=await fixture();f.setFailure(failure);const first=await runIntradayCapture(f.options);assert.equal(first.status,'unavailable');assert.equal(f.calls.length,1);assert(first.backoffUntil);
    f.setClock('2026-12-10T15:01:00Z');f.setFailure(null);const retry=await runIntradayCapture(f.options);assert.equal(retry.status,'backoff');assert.equal(f.calls.length,1);
    const day=await readIntradayDay({...f.options,date:'2026-12-10',symbol:'SPY'});assert.equal(day.samples.length,1);assert.equal(day.samples[0].errorCode,failure.code);assert.equal(day.coverage.missingSlots,1);assert(!JSON.stringify(day).includes('secret-token'));
  }
});
test('durable lease prevents concurrent/manual collectors and recovers only a current expired slot',async()=>{
  const f=await fixture();let release;f.hold(new Promise(resolve=>{release=resolve;}));
  const one=runIntradayCapture(f.options);while(f.calls.length===0)await new Promise(resolve=>setTimeout(resolve,10));
  assert.equal((await runIntradayCapture({...f.options,mode:'manual'})).status,'busy');release();f.hold(null);assert.equal((await one).status,'success');
  f.setClock('2026-12-10T15:03:00Z');await runIntradayCapture(f.options);
  const day=await readIntradayDay({...f.options,date:'2026-12-10',symbol:'SPY'});assert.equal(day.samples.length,2);assert.equal(day.coverage.missingSlots,2);assert.deepEqual(day.gaps,[{start:'2026-12-10T15:01:00.000Z',end:'2026-12-10T15:02:00.000Z',minutes:2}]);assert.equal(day.samples[1].interval.status,'gap');assert.equal(day.samples[1].interval.seconds,180);
});
test('weekends/holidays and unverified calendar years never call the provider or manufacture past coverage',async()=>{
  const f=await fixture();f.setClock('2026-12-12T15:00:00Z');assert.equal((await runIntradayCapture(f.options)).status,'market_closed');f.setClock('2029-01-02T15:00:00Z');assert.equal((await runIntradayCapture(f.options)).status,'calendar_unverified');assert.equal(f.calls.length,0);
  assert.deepEqual(intradayExpectedBuckets('2026-12-09',{startedAt:'2026-12-10T15:00:00Z',now:'2026-12-10T15:02:00Z'}),[]);
  const day=await readIntradayDay({...f.options,date:'2026-12-09',symbol:'SPY'});assert.equal(day.samples.length,0);assert.equal(day.coverage.expectedSlots,0);
});
test('storage guard pauses new captures before existing 512 MiB backup ceiling without deleting anything',async()=>{
  const f=await fixture(),database={prepare(sql){if(sql==='PRAGMA page_count')return {first:async()=>({page_count:Math.ceil(INTRADAY_ARCHIVE_LIMITS.maxDatabaseBytes/4096)})};return f.database.prepare(sql);},batch:statements=>f.database.batch(statements)};
  const result=await runIntradayCapture({...f.options,database});assert.equal(result.status,'storage_limit');assert.equal(f.calls.length,0);assert.equal((await f.database.prepare('SELECT COUNT(*) AS n FROM intraday_minute_samples').first()).n,0);
});
test('old-day, future, unknown or regressing GEX source time remains explicitly non-current',async()=>{
  const f=await fixture();
  const cases=[['2026-12-09T20:00:00Z','delayed'],['2026-12-10T20:00:00Z','delayed'],[null,'source_unknown'],['2026-12-10T15:03:00Z','fresh'],['2026-12-10T15:02:00Z','delayed']];
  for(let index=0;index<cases.length;index++){
    f.setClock(`2026-12-10T15:0${index}:00Z`);f.setGammaSource(cases[index][0]);await runIntradayCapture(f.options);
  }
  const day=await readIntradayDay({...f.options,date:'2026-12-10',symbol:'SPY'});assert.deepEqual(day.samples.map(row=>row.gexState),cases.map(row=>row[1]));
  for(const row of day.samples.filter(row=>row.gexState!=='fresh')){assert.equal(row.gamma.stale,true);assert.equal(row.gamma.status,'partial');assert.equal(row.status,'partial');}
});
test('already completed and durable-backoff scheduler ticks do not mutate the database',async()=>{
  const f=await fixture();await runIntradayCapture(f.options);
  let writes=0;const wrap=sql=>{const inner=f.database.prepare(sql);return {bind(...values){const bound=inner.bind(...values);return {...bound,first:(...args)=>bound.first(...args),all:()=>bound.all(),run:()=>{writes++;return bound.run();}};},first:(...args)=>inner.first(...args),all:()=>inner.all(),run:()=>{writes++;return inner.run();}};};
  const database={prepare:wrap,batch:async statements=>{writes++;return f.database.batch(statements);}};
  for(let i=0;i<3;i++)assert.equal((await runIntradayCapture({...f.options,database})).status,'already_captured');
  assert.equal(writes,0);
  f.setClock('2026-12-10T15:01:00Z');f.setFailure({code:'AUTH_REQUIRED'});await runIntradayCapture(f.options);f.setClock('2026-12-10T15:02:00Z');
  assert.equal((await runIntradayCapture({...f.options,database})).status,'backoff');assert.equal(writes,0);
});
test('a process-interrupted current slot may be reclaimed; previous minutes never get backfilled',async()=>{
  const f=await fixture();
  await f.database.batch([
    f.database.prepare('INSERT INTO intraday_capture_state(id,started_at,updated_at,lease_token,lease_until) VALUES(?,?,?,?,?)').bind('collector','2026-12-10T14:59:00Z','2026-12-10T14:59:00Z','crashed',Date.parse('2026-12-10T14:59:59Z')),
    f.database.prepare('INSERT INTO intraday_minute_slots(minute_bucket,observation_date,mode,status,requested_at) VALUES(?,?,?,?,?)').bind('2026-12-10T15:00:00.000Z','2026-12-10','scheduled','running','2026-12-10T15:00:00Z'),
  ]);
  assert.equal((await runIntradayCapture(f.options)).status,'success');
  const day=await readIntradayDay({...f.options,date:'2026-12-10',symbol:'SPY'});assert.equal(day.samples.length,1);assert.equal(day.coverage.missingSlots,1);assert.equal(day.gaps[0].start,'2026-12-10T14:59:00.000Z');
});
