import test from 'node:test';
import assert from 'node:assert/strict';
import {createMoomooWebApiClient} from '../worker/moomoo-webapi.js';
import {createMarketHandler} from '../worker/market.js';
import {MARKET_REFERENCE_PAIRS,parseFutureReference,parseEtfExtendedReference} from '../worker/market-references.js';
import {createMarketSessionProvider,normalizeMoomooEtfSession,marketEtfSessionPlan} from './market-session-quotes.mjs';
const pair=MARKET_REFERENCE_PAIRS[0],iso='2026-11-30T22:00:00Z',time=Date.parse(iso),sec=value=>Date.parse(value)/1000;
const reply=value=>new Response(JSON.stringify(value));
function chart(symbol,{price=100,regular='2026-11-30T21:00:00Z',bar='2026-11-30T21:59:00Z',close=102}={}){
  return {chart:{error:null,result:[{meta:{symbol,regularMarketPrice:price,regularMarketTime:sec(regular),previousClose:98,currency:'USD',exchangeTimezoneName:'America/New_York',shortName:symbol+' Dec26',instrumentType:symbol.endsWith('=F')?'ALTSYMBOL':'ETF',currentTradingPeriod:{pre:{start:sec('2026-11-30T09:00:00Z'),end:sec('2026-11-30T14:30:00Z')},regular:{start:sec('2026-11-30T14:30:00Z'),end:sec('2026-11-30T21:00:00Z')},post:{start:sec('2026-11-30T21:00:00Z'),end:sec('2026-12-01T01:00:00Z')}}},timestamp:[sec(bar)],indicators:{quote:[{close:[close]}]}}]}};
}
function session(code='US.SPY',{when=time-60000,price=101,base=100,trade='US_OVERNIGHT'}={}){return {data:{section_list:[{code,trade_section:trade,last_close:base,point_list:[{time:when,cur_price:price}]}]}};}
test('Yahoo references retain source baseline, timestamp, contract and benchmark identity',()=>{
  const future=parseFutureReference(chart('ES=F'),pair,iso);assert.equal(future.price,100);assert.equal(future.changePercent,(100/98-1)*100);assert.equal(future.changeBasis,'provider_previous_close');assert.equal(future.contractName,'ES=F Dec26');assert.equal(future.expiryDate,null);assert.equal(future.expiryBasis,'not_provided');assert.equal(future.quoteStatus,'historical');assert.equal(future.marketStatus,'closed');
  const nasdaq=parseFutureReference(chart('NQ=F'),MARKET_REFERENCE_PAIRS[1],iso);assert.equal(nasdaq.benchmark,'Nasdaq-100');assert.equal(nasdaq.relationship,'different_benchmark_reference');assert.equal(nasdaq.instrumentType,'ALTSYMBOL');
  const inconsistent=chart('ES=F');inconsistent.chart.result[0].meta.currentTradingPeriod.regular={start:sec('2026-11-30T00:00:00Z'),end:sec('2026-12-01T00:00:00Z')};
  const oldWhileSupposedOpen=parseFutureReference(inconsistent,pair,iso);assert.equal(oldWhileSupposedOpen.quoteStatus,'historical');assert.equal(oldWhileSupposedOpen.marketStatus,'unknown','An active metadata interval plus an old trade does not prove an open market');
});
test('ETF Yahoo extended values use their own bar and regular close, never regular metadata as a night quote',()=>{
  const post=parseEtfExtendedReference(chart('SPY'),pair,iso);assert.equal(post.price,102);assert.equal(post.changePercent,2.0000000000000018);assert.equal(post.changeBasis,'same_day_regular_close');assert.equal(post.marketTime,'2026-11-30T21:59:00.000Z');assert.equal(post.session,'post');assert.equal(post.quoteStatus,'current');assert.equal(post.marketStatus,'open');
  const ordinary=parseEtfExtendedReference(chart('SPY',{bar:'2026-11-30T20:59:00Z'}),pair,iso);assert.equal(ordinary.price,null);assert.equal(ordinary.reason,'no_extended_session_bars');
  const missing=chart('SPY');delete missing.chart.result[0].timestamp;assert.throws(()=>parseEtfExtendedReference(missing,pair,iso));
  const prior=parseEtfExtendedReference(chart('SPY',{regular:'2026-11-27T18:00:00Z'}),pair,iso);assert.equal(prior.price,102);assert.equal(prior.changePercent,null,'No same-day normal close means no invented denominator');
  const old=parseEtfExtendedReference(chart('SPY'),pair,'2026-12-01T22:00:00Z');assert.equal(old.quoteStatus,'historical');assert.equal(old.stale,true);
  const pre=parseEtfExtendedReference(chart('SPY',{regular:'2026-11-27T18:00:00Z',bar:'2026-11-30T13:59:00Z'}),pair,'2026-11-30T14:00:00Z');assert.equal(pre.session,'pre');assert.equal(pre.referencePrice,100);assert.equal(pre.changeBasis,'prior_regular_close');
});
test('Node moomoo minute-point capability has a strict 3-ticker and section allowlist and sanitized schema',async()=>{
  let calls=0;const secret='synthetic-secret-only';
  const client=createMoomooWebApiClient({accessToken:secret,fetcher:async(url,options)=>{calls++;assert.equal(url,'https://webapi.moomoo.com/api/v1.0/quote/US.SPY/rt-data?request_section=OVERNIGHT');assert.equal(options.method,'GET');assert.equal(options.redirect,'manual');assert.equal(options.headers.authorization,'Bearer '+secret);return reply({ret_code:0,ret_msg:secret,data:{...session().data,token:secret}});}});
  const result=await client.etfSessionPoints('SPY',{section:'OVERNIGHT'});assert.equal(result.data.section_list[0].point_list[0].time,time-60000);assert(!JSON.stringify(result).includes(secret));assert.equal(client.status().readOnly,true);
  for(const symbol of ['NVDA','spy','US.HK.00700','SPY,QQQ','US.SPY/../accounts',undefined])await assert.rejects(client.etfSessionPoints(symbol),e=>e.code==='INVALID_SYMBOL');
  for(const section of ['NORMAL','ALL','OVERNIGHT&account=1',null])await assert.rejects(client.etfSessionPoints('SPY',{section}),e=>e.code==='INVALID_SECTION');assert.equal(calls,1);
  for(const data of [session('US.QQQ').data,session('US.SPY',{trade:'US_REGULAR'}).data,{section_list:[{...session().data.section_list[0],point_list:[{time:time/1000,cur_price:100}]}]}]){
    const bad=createMoomooWebApiClient({accessToken:secret,fetcher:async()=>reply({ret_code:0,data})});await assert.rejects(bad.etfSessionPoints('SPY',{section:'OVERNIGHT'}),e=>e.code==='INVALID_RESPONSE');
  }
  const empty=createMoomooWebApiClient({accessToken:secret,fetcher:async()=>reply({ret_code:0,data:{section_list:[]}})});assert.deepEqual((await empty.etfSessionPoints('SPY')).data.section_list,[]);
});
test('Node session normalization never borrows times, denomination or live status from another observation',()=>{
  const observed=normalizeMoomooEtfSession(session(),pair,iso);assert.equal(observed.price,101);assert.equal(observed.changePercent,1.0000000000000009);assert.equal(observed.changeBasis,'provider_session_reference');assert.equal(observed.referencePriceField,'section.last_close');assert.equal(observed.session,'overnight');assert.equal(observed.marketTime,new Date(time-60000).toISOString());assert.equal(observed.marketStatus,'unknown');
  const stale=normalizeMoomooEtfSession(session('US.SPY',{when:time-86400000}),pair,iso);assert.equal(stale.quoteStatus,'historical');assert.equal(stale.stale,true);assert.equal(stale.marketTime,new Date(time-86400000).toISOString());
  const noBase=normalizeMoomooEtfSession(session('US.SPY',{base:null}),pair,iso);assert.equal(noBase.price,101);assert.equal(noBase.changePercent,null);
  for(const payload of [{data:{section_list:[]}},session('US.QQQ'),session('US.SPY',{when:time+86400000})])assert.equal(normalizeMoomooEtfSession(payload,pair,iso).price,null);
});
test('Node bridge skips a closed weekend, queries actual overnight when relevant, and leaves empty sections empty',async()=>{
  let calls=[];const client={status:()=>({configured:true}),etfSessionPoints:async(code,options)=>{calls.push({code,options});return {data:{section_list:[]}};}};
  for(const at of ['2026-11-28T15:00:00Z','2026-11-29T23:59:00Z','2026-11-28T01:00:00Z']){const body=await createMarketSessionProvider({webApiClient:client,now:()=>Date.parse(at)})();assert(Object.values(body).every(row=>row.marketStatus==='closed'&&row.price===null));}assert.equal(calls.length,0);
  const body=await createMarketSessionProvider({webApiClient:client,now:()=>Date.parse('2026-11-30T02:00:00Z')})();assert.equal(calls.length,3);assert.deepEqual(calls.map(row=>row.code),['SPY','QQQ','DIA']);assert(calls.every(row=>row.options.section==='OVERNIGHT'));assert(Object.values(body).every(row=>row.price===null&&row.reason==='no_session_points'));
  assert.equal(marketEtfSessionPlan(Date.parse('2026-11-30T14:00:00Z')).section,'FULL');
  assert.equal(await createMarketSessionProvider({webApiClient:{status:()=>({configured:false})},now:()=>time})(),null);
});
test('Market response keeps its fixed seven quotes and nests futures/ETF companions in only the index trio',async()=>{
  let calls=[],clock=time;const fetcher=async(url)=>{calls.push(url);const symbol=decodeURIComponent(new URL(url).pathname.split('/').at(-1));return reply(chart(symbol));};
  const handler=createMarketHandler({fetcher,now:()=>clock});const request=(path='/api/market',method='GET')=>new Request('https://test.example'+path,{method});
  const body=await (await handler(request())).json();assert.equal(calls.length,13);assert.equal(body.quotes.length,7);assert.deepEqual(body.quotes.map(row=>row.symbol),['^GSPC','^IXIC','^DJI','CL=F','GC=F','BTC-USD','DX-Y.NYB']);
  for(const row of body.quotes){assert.equal(row.price,100);assert.equal(row.changePercent,(100-98)/98*100);assert.equal(row.marketTime,'2026-11-30T21:00:00.000Z');}
  for(const row of body.quotes.slice(0,3)){assert(row.references.future);assert(row.references.etf);}assert(body.quotes.slice(3).every(row=>row.references===undefined));
  assert(calls.filter(url=>url.includes('includePrePost=true')).length===3);const firstCalls=calls.length;await handler(request());assert.equal(calls.length,firstCalls);await handler(request('/api/market/refresh','POST'));assert.equal(calls.length,firstCalls,'The same cooldown covers original and companion queries');
  clock+=60001;await handler(request());assert.equal(calls.length,26);
  assert.equal((await handler(new Request('https://test.example/api/market?symbol=OTHER'))).status,400);
  const enriched=createMarketHandler({fetcher,now:()=>time,sessionProvider:async()=>({sp500:normalizeMoomooEtfSession(session(),pair,iso)})});const cloud=await (await enriched(request())).json();assert.equal(cloud.quotes[0].price,100);assert.equal(cloud.quotes[0].references.etf.source,'moomoo WebAPI');assert.equal(cloud.quotes[0].references.etf.price,101);assert.equal(cloud.quotes[1].references.etf.source,'Yahoo Finance');
});
test('Concurrent market refreshes coalesce all references and provider failures retain original source times',async()=>{
  let clock=time,calls=0,sessionCalls=0,fail=false,release;
  const gate=new Promise(resolve=>{release=resolve;});
  const handler=createMarketHandler({now:()=>clock,sessionProvider:async()=>{sessionCalls++;await gate;return null;},fetcher:async url=>{calls++;await gate;const symbol=decodeURIComponent(new URL(url).pathname.split('/').at(-1));if(fail&&symbol==='ES=F')throw Error('synthetic-secret-must-not-be-shown');return reply(chart(symbol));}});
  const request=(method='GET')=>new Request('https://test.example/api/market'+(method==='POST'?'/refresh':''),{method});
  const first=handler(request()),second=handler(request('POST'));await Promise.resolve();await Promise.resolve();assert.equal(calls,13);assert.equal(sessionCalls,1);release();const [one,two]=await Promise.all([first,second]);const saved=await one.json();assert.equal((await two.json()).coalesced,true);
  fail=true;clock+=31000;const retained=await (await handler(request('POST'))).json();const prior=saved.quotes[0].references.future,next=retained.quotes[0].references.future;assert.equal(next.marketTime,prior.marketTime);assert.equal(next.checkedAt,prior.checkedAt);assert.equal(next.price,prior.price);assert.equal(next.quoteStatus,'retained');assert.equal(next.lastAttemptAt,new Date(clock).toISOString());assert(!JSON.stringify(retained).includes('synthetic-secret'));assert.equal(retained.quotes[0].price,100);
});
