import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {normalizeIntradayDay,metricOf,intervalOf,combineMinuteSamples,minuteSegments,gexDifference,expiryVolumeRows,minuteChartSvg,createIntradayController,minuteCopy,minuteProductCoverage} from '../web/intraday.js';

const date='2026-12-10';
function observation(symbol='SPY',minute=0,options={}){
  const minuteBucket=`${date}T14:${String(30+minute).padStart(2,'0')}:00.000Z`,callVolume=100+minute*20,putVolume=200+minute*10;
  return {symbol,minuteBucket,requestedAt:minuteBucket,receivedAt:minuteBucket,status:'ok',stats:{coverageComplete:true,productCoverageDisclosed:true,rows:[{expiry:date,callVolume,putVolume}]},metrics:{all:{callVolume,putVolume,pcr:putVolume/callVolume},zeroDte:{callVolume,putVolume,pcr:putVolume/callVolume}},interval:{status:minute?'ok':'first_sample',seconds:60,callVolume:20,putVolume:10,pcr:.5},intervalZeroDte:{status:minute?'ok':'first_sample',seconds:60,callVolume:20,putVolume:10,pcr:.5},actualExpiries:[date],gexState:'fresh',gamma:{underlyingPrice:600,callWall:650,putWall:590,zeroGammaPoints:[610],items:[{strike:600,callGex:100+minute,putGex:-100,netGex:minute}],profile:[{spot:590,gex:-20},{spot:610,gex:0},{spot:650,gex:30}]} ,...options};
}
const day=(symbol='SPY',samples=[observation(symbol)])=>({symbol,date,scope:'0dte',samples,coverage:{recordedSlots:samples.length,missingSlots:0}});

test('standard product scope and excluded series remain visible in both languages',()=>{
  const stats={productCodes:['SPX','SPXW'],actualProducts:[{strike_date:date,product_code:'SPXW'}],excludedProducts:[{strike_date:date,product_code:'SPXO',reason:'outside_declared_standard_scope'},{strike_date:date,product_code:null,reason:'product_identity_unavailable'}]};
  assert.match(minuteProductCoverage(stats),/Included products: SPX, SPXW/);
  assert.match(minuteProductCoverage(stats),/SPXO.*2 expiry\/product rows.*excluded from PCR/);
  assert.match(minuteProductCoverage(stats,'zh'),/纳入产品: SPX, SPXW.*已排除额外系列.*SPXO.*未计入 PCR/);
  assert.doesNotMatch(minuteProductCoverage(stats),/\[object Object\]/);
  assert.match(minuteProductCoverage(undefined,'zh'),/未披露/);
});

test('saved observations reject wrong dates, symbols and expiry scope and preserve the minute timestamp',()=>{
  assert.throws(()=>normalizeIntradayDay(day('SPX'),{date,symbol:'SPY'}),/SCOPE_MISMATCH/);
  assert.throws(()=>normalizeIntradayDay({...day(),date:'2026-12-09'},{date,symbol:'SPY'}),/SCOPE_MISMATCH/);
  assert.throws(()=>normalizeIntradayDay({...day(),scope:'30d'},{date,symbol:'SPY'}),/SCOPE_MISMATCH/);
  const sample=observation();assert.equal(normalizeIntradayDay(day('SPY',[{...sample,symbol:'SPX'},sample]),{date,symbol:'SPY'}).samples[0].minuteBucket,sample.minuteBucket);
});
test('the 0DTE interval uses actual incremental volumes, never a cumulative ratio difference',()=>{
  const sample=observation('SPY',1);assert.equal(metricOf(sample).pcr,210/120);assert.equal(intervalOf(sample).pcr,.5);
  sample.interval={status:'ok',seconds:60,callVolume:1,putVolume:9,pcr:9};assert.equal(intervalOf(sample,'all').pcr,9);assert.equal(intervalOf(sample,'zeroDte').pcr,.5);
  for(const status of ['first_sample','gap','counter_reset','scope_changed','source_unknown','error'])assert.equal(intervalOf({...sample,intervalZeroDte:{...sample.intervalZeroDte,status}}).pcr,null);
  assert.equal(metricOf({...sample,stats:{coverageComplete:false}}),null);
  assert.equal(metricOf({...sample,metrics:{zeroDte:{callVolume:0,putVolume:30,pcr:null}}}).pcr,null);
});
test('combined PCR sums counts at the same minute and keeps a missing component blank',()=>{
  const spy=observation('SPY',1),spx=observation('SPX',1,{metrics:{zeroDte:{callVolume:10,putVolume:90,pcr:9}}});
  const combined=combineMinuteSamples(spy,spx);assert.equal(combined.pcr,300/130);assert.notEqual(combined.pcr,(210/120+9)/2);assert.equal(combined.intervalPcr,.5);assert.equal(combined.gamma,undefined);
  assert.equal(combineMinuteSamples(spy,undefined),null);assert.equal(combineMinuteSamples(spy,observation('SPX',2)),null);
  assert.equal(combineMinuteSamples(spy,{...spx,stats:{coverageComplete:false}}),null);
  assert.equal(combineMinuteSamples(spy,{...spx,intervalZeroDte:{...spx.intervalZeroDte,seconds:120}}).intervalPcr,null);
  assert.equal(combineMinuteSamples(spy,{...spx,intervalZeroDte:{status:'zero_calls',seconds:60,callVolume:0,putVolume:30,pcr:null}}).intervalPcr,2);
});
test('missing PCR points and skipped minutes break a time line instead of being filled',()=>{
  assert.deepEqual(minuteSegments([{x:0,y:1},{x:60000,y:2},{x:120000,y:null},{x:180000,y:3},{x:360000,y:4}]),[[{x:0,y:1},{x:60000,y:2}],[{x:180000,y:3}],[{x:360000,y:4}]]);
});
test('GEX deltas require matching expirations and matching strikes; missing values are not zeros',()=>{
  const before=observation(),after=observation('SPY',1);after.gamma.items.push({strike:620,callGex:50,putGex:-20,netGex:30});
  assert.deepEqual(gexDifference(after,before),[{strike:600,callGex:1,putGex:0,netGex:1}]);
  after.actualExpiries=['2026-12-11'];assert.equal(gexDifference(after,before),null);
  after.actualExpiries=[date];after.gamma.items[0].netGex=null;assert.equal(gexDifference(after,before)[0].netGex,null);
});
test('expiry-level evidence shows real additions only for a comparable actual interval',()=>{
  const before=observation(),after=observation('SPY',1);assert.deepEqual(expiryVolumeRows(after,before),[{expiry:date,callVolume:120,putVolume:210,callAdded:20,putAdded:10}]);
  after.stats.rows.push({expiry:'2026-12-11',callVolume:10,putVolume:20});assert.equal(expiryVolumeRows(after,before)[1].callAdded,null);
  after.interval.status='gap';assert.equal(expiryVolumeRows(after,before)[0].putAdded,null);
  after.interval.status='ok';after.stats.rows[0].callVolume=90;assert.equal(expiryVolumeRows(after,before)[0].callAdded,null);
  assert.equal(expiryVolumeRows(observation('SPY',3),before)[0].callAdded,null);
});
test('SVG distributions retain a call wall beyond returned strikes and zero-valued net GEX',()=>{
  const points=[{x:590,y:-10},{x:600,y:0}],svg=minuteChartSvg({title:'GEX <model>',xLabel:'Strike',yLabel:'Provider units',points,series:[{label:'Net',color:'#fff',point:true,points}],markers:[{x:900,label:'Call wall 900',color:'#0f0'}],lines:false});
  assert(svg.includes('Call wall 900'));assert(svg.includes('GEX &lt;model&gt;'));assert(svg.includes('cy='));assert(!svg.includes('NaN'));assert(!svg.includes('Infinity'));
  const marker=/<line x1="([\d.]+)"[^>]*stroke="#0f0"/.exec(svg);assert(marker);assert(+marker[1]>74&&+marker[1]<932);
});
test('opening and replaying use cache-only GET and refresh is one explicit POST with no credentials in payload',async()=>{
  const calls=[],controller=createIntradayController({fetcher:async(path,options)=>{calls.push({path,options});if(path.endsWith('/dates'))return Response.json({dates:[date]});if(path.endsWith('/status'))return Response.json({enabled:true,startedAt:date+'T14:30:00Z'});if(options.method==='POST')return Response.json({accepted:true});return Response.json(day(new URL(path,'https://fixture').searchParams.get('symbol')));}});
  await controller.load(date);await controller.loadMeta();assert(calls.every(call=>!call.options.method||call.options.method==='GET'));assert.equal(controller.state.days.SPX.symbol,'SPX');assert.deepEqual(controller.state.dates,[date]);
  await controller.refresh();assert.equal(calls.filter(call=>call.options.method==='POST').length,1);assert.equal(calls.at(-1).path,'/api/intraday/refresh');assert.equal(calls.at(-1).options.body,'{}');
});
test('late responses cannot overwrite a newer date and failed reads retain only the same date',async()=>{
  let finish;const delayed=new Promise(resolve=>{finish=resolve;});let first=true;
  const controller=createIntradayController({fetcher:async path=>{const url=new URL(path,'https://fixture');if(first){await delayed;}return Response.json({...day(url.searchParams.get('symbol')),date:url.searchParams.get('date')});}});
  const old=controller.load('2026-12-09');first=false;await controller.load(date);finish();await old;assert.equal(controller.state.days.SPY.date,date);
});
test('refresh failures preserve original source times and respect the collector cooldown',async()=>{
  const controller=createIntradayController({fetcher:async(path,options)=>options.method==='POST'?Response.json({errorCode:'COLLECTOR_COOLDOWN',retryAfterSeconds:120},{status:429}):Response.json(day(new URL(path,'https://fixture').searchParams.get('symbol')))});await controller.load(date);const original=controller.state.days.SPY.samples[0].requestedAt;assert.equal(await controller.refresh(),false);assert.equal(controller.state.days.SPY.samples[0].requestedAt,original);assert.equal(controller.state.error,'COLLECTOR_COOLDOWN');assert(controller.state.retryAt>Date.now()+110000);assert.equal(await controller.refresh(),false);
});
test('Gamma detail is an exact-minute saved GET, requested once, and a mismatched response stays unavailable',async()=>{
  const full=observation(),summary={...full,gamma:{...full.gamma,items:undefined,profile:undefined,summaryOnly:true},gammaDetailAvailable:true};const calls=[];
  const controller=createIntradayController({fetcher:async(path,options)=>{calls.push({path,options});const url=new URL(path,'https://fixture');if(url.pathname==='/api/intraday/sample')return Response.json({date,symbol:'SPY',sample:full});return Response.json(day(url.searchParams.get('symbol'),url.searchParams.get('symbol')==='SPY'?[summary]:[]));}});
  await controller.load(date);assert.equal(controller.state.days.SPY.samples[0].gamma.items,undefined);await Promise.all([controller.loadDetail('SPY',full.minuteBucket),controller.loadDetail('SPY',full.minuteBucket)]);assert.equal(calls.filter(call=>call.path.startsWith('/api/intraday/sample?')).length,1);assert.equal(new URL(calls.at(-1).path,'https://fixture').searchParams.get('minute'),full.minuteBucket);assert(controller.state.days.SPY.samples[0].detailLoaded);assert.equal(controller.state.days.SPY.samples[0].gamma.items[0].netGex,0);assert(calls.every(call=>!call.options.method||call.options.method==='GET'));
  const bad=createIntradayController({fetcher:async path=>path.startsWith('/api/intraday/sample?')?Response.json({date,symbol:'SPX',sample:{...full,symbol:'SPX'}}):Response.json(day(new URL(path,'https://fixture').searchParams.get('symbol'),[summary]))});await bad.load(date);assert.equal(await bad.loadDetail('SPY',full.minuteBucket),false);assert.equal(bad.state.days.SPY.samples[0].gamma.items,undefined);
});
test('volume details can be read when Gamma is unavailable, without manufacturing a Gamma snapshot',async()=>{
  const full={...observation(),gamma:null,gammaDetailAvailable:false},summary={...full,stats:{...full.stats,rows:undefined,summaryOnly:true}};
  const controller=createIntradayController({fetcher:async path=>path.startsWith('/api/intraday/sample?')?Response.json({date,symbol:'SPY',sample:full}):Response.json(day(new URL(path,'https://fixture').searchParams.get('symbol'),[summary]))});
  await controller.load(date);assert.equal(await controller.loadDetail('SPY',full.minuteBucket),true);assert.equal(controller.state.days.SPY.samples[0].gamma,null);assert.equal(controller.state.days.SPY.samples[0].stats.rows[0].callVolume,100);
});
test('page offers volume evidence, source dates and shared language/theme controls in both languages',async()=>{
  const html=await readFile(new URL('../web/intraday.html',import.meta.url),'utf8');assert(html.includes('<html lang="en">'));assert(html.includes('/theme-mode.js'));assert(html.includes('lang-slider'));
  for(const id of ['minute-date','minute-timeline','minute-pcr-chart','minute-strikes','minute-compare','minute-delta','minute-expiries','minute-log'])assert(html.includes(`id="${id}"`));
  for(const key of [...html.matchAll(/data-minute-copy="([^"]+)"/g)].map(match=>match[1]))for(const lang of ['en','zh'])assert.notEqual(minuteCopy(key,lang),key,`${key}/${lang}`);
  assert(minuteCopy('deltaHelp','en').includes('not observed money flow'));assert(minuteCopy('sleepHelp','zh').includes('不重建'));assert(minuteCopy('delayed','en').includes('not a current-minute'));assert(minuteCopy('repeated','zh').includes('重复'));
});
