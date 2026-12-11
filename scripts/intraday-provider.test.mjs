import test from 'node:test';
import assert from 'node:assert/strict';
import {createMoomooWebApiClient} from '../worker/moomoo-webapi.js';

// All provider I/O below is a synthetic fetcher; no token, OAuth flow or live
// quote is used. The fixtures follow the documented chain-statistic items.
const token='synthetic-minute-test-token';
const expiry='2026-12-18';
const reply=(body,status=200,headers={})=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json',...headers}});
const statistics=(items=[{strike_date:expiry,product_code:'SPY',call_volume:'100',put_volume:'150'}],extra={})=>({ret_code:0,data:{items},...extra});
const gamma=()=>({ret_code:0,data:{call_wall_strike:'700',put_wall_strike:'650',underlying_price:'680',update_time:1796985000000,zero_gamma_points:[675],items:[{strike_price:'680',call_gex:'1000',put_gex:'-1200',net_gex:'-200'}],profile_points:[{spot_price:'670',aggregate_gex:'-300'},{spot_price:'690',aggregate_gex:'200'}]}});
function fixture(payload=statistics(),options={}){
  const calls=[];
  const client=createMoomooWebApiClient({accessToken:token,fetcher:async(url,init)=>{calls.push({url:new URL(url),init});return typeof payload==='function'?payload(url,init):reply(payload);},...options});
  return {client,calls};
}
const invalid=error=>error.code==='INVALID_RESPONSE';
const incomplete=error=>error.code==='INCOMPLETE_RESPONSE';

test('SPY minute statistics use the exact read-only endpoint and discard unrequested fields',async()=>{
  const raw=statistics([{strike_date:expiry,strike_timestamp:1797570000,product_code:'SPY',call_volume:'100',put_volume:'150',call_open_interest:'777',put_open_interest:'888',access_token:token},{strike_date:'2026-12-11',product_code:'SPY',call_volume:0,put_volume:'25'}]);
  raw.ret_msg=token;raw.data.update_time=1796985000000;
  const {client,calls}=fixture(raw),value=await client.minuteStatistics('SPY'),call=calls[0];
  assert.equal(call.url.origin,'https://webapi.moomoo.com');
  assert.equal(call.url.pathname,'/api/v1.0/quote/US.SPY/option-chain-statistic');
  assert.equal(call.url.search,'');assert.equal(call.init.method,'GET');assert.equal(call.init.redirect,'manual');
  assert.equal(call.init.headers.authorization,'Bearer '+token);assert(!call.url.href.includes(token));
  assert.equal(value.kind,'minute_statistics');assert.equal(value.symbol,'SPY');assert.equal(value.providerSymbol,'US.SPY');assert.equal(value.indexOptionType,null);
  assert.equal(value.sourceUpdatedAt,null,'Retrieval time is not a provider observation timestamp');
  assert.equal(value.coverageComplete,true);assert.match(value.coverage,/not independently verified all-exchange/);
  assert.equal(value.volumeBasis,'cumulative_provider_day');assert.equal(value.oiSettlementDate,null);
  assert.deepEqual(value.data.items,[{strike_date:'2026-12-11',call_volume:0,put_volume:25,call_open_interest:null,put_open_interest:null},{strike_date:expiry,call_volume:100,put_volume:150,call_open_interest:null,put_open_interest:null}]);
  assert.deepEqual(value.productCodes,['SPY']);assert.equal(value.productCoverageDisclosed,true);
  assert(!JSON.stringify(value).includes(token));assert(Number.isFinite(Date.parse(value.checkedAt)));
  assert(client.status().capabilities.includes('minute_statistics'));assert.equal(client.status().connectionStatus,'connected');
});

test('SPX uses US..SPX and index type 1002, retaining SPX/SPXW coverage when summing a date',async()=>{
  const raw=statistics([{strike_date:expiry,product_code:'SPXW',call_volume:'30',put_volume:'50'},{strike_date:expiry,product_code:'SPX',call_volume:'100',put_volume:'200'}],{pagination:{completed:true,total:2}});
  raw.data.code='US..SPX';raw.data.index_option_type=1002;
  const {client,calls}=fixture(raw),value=await client.minuteStatistics('SPX');
  assert.equal(calls[0].url.pathname,'/api/v1.0/quote/US..SPX/option-chain-statistic');
  assert.deepEqual([...calls[0].url.searchParams],[['index_option_type','1002']]);
  assert.equal(value.symbol,'SPX');assert.equal(value.providerSymbol,'US..SPX');assert.equal(value.indexOptionType,1002);
  assert.deepEqual(value.productCodes,['SPX','SPXW']);
  assert.deepEqual(value.actualProducts,[{strike_date:expiry,product_code:'SPX'},{strike_date:expiry,product_code:'SPXW'}]);
  assert.deepEqual(value.data.items,[{strike_date:expiry,call_volume:130,put_volume:250,call_open_interest:null,put_open_interest:null}]);
});

test('documented missing product and volume stay unknown, including an empty returned universe',async()=>{
  const {client}=fixture(statistics([{strike_date:expiry,product_code:null,put_volume:'0'}]));
  const value=await client.minuteStatistics('SPX');assert.equal(value.productCoverageDisclosed,false);assert.deepEqual(value.productCodes,[]);
  assert.deepEqual(value.actualProducts,[{strike_date:expiry,product_code:null}]);
  assert.equal(value.data.items[0].call_volume,null);assert.equal(value.data.items[0].put_volume,0);
  const empty=await fixture(statistics([])).client.minuteStatistics('SPY');assert.deepEqual(empty.data.items,[]);assert.equal(empty.productCoverageDisclosed,false);
  const partial=await fixture(statistics([{strike_date:expiry,product_code:'SPX',put_volume:'1'},{strike_date:expiry,product_code:'SPXW',call_volume:'2',put_volume:'3'}])).client.minuteStatistics('SPX');
  assert.equal(partial.data.items[0].call_volume,null,'Unknown product volume cannot silently become zero');assert.equal(partial.data.items[0].put_volume,4);
});

test('minute methods accept only the literal pair, without widening the generic symbol parser',async()=>{
  const {client,calls}=fixture(gamma());
  for(const symbol of ['QQQ','spy','spx','US.SPY','US..SPX','.SPX','SPX/option-max-pain','SPY?token=x','__proto__','constructor','',null,{}]){
    await assert.rejects(client.minuteStatistics(symbol),error=>error.code==='INVALID_SYMBOL');
    await assert.rejects(client.minuteGamma(symbol,{expiries:[expiry]}),error=>error.code==='INVALID_SYMBOL');
  }
  for(const method of ['expirations','gammaExposure','maxPain','overview','events'])await assert.rejects(client[method]('US..SPX',{expiry,expiries:[expiry]}),error=>error.code==='INVALID_SYMBOL');
  assert.equal(calls.length,0,'No other index operation or input reaches transport');
});

test('cross-symbol, cross-product and conflicting index identity reject instead of mixing counters',async()=>{
  const payloads=[statistics([{strike_date:expiry,product_code:'QQQ',call_volume:'1',put_volume:'2'}]),statistics([{strike_date:expiry,product_code:'SPXW',call_volume:'1',put_volume:'2'}]),statistics([{strike_date:expiry,product_code:'US.SPY',call_volume:'1',put_volume:'2'}]),statistics([{strike_date:expiry,product_code:'SPY',code:'US.QQQ',call_volume:'1',put_volume:'2'}])];
  for(const payload of payloads)await assert.rejects(fixture(payload).client.minuteStatistics('SPY'),invalid);
  for(const patch of [{code:'US.SPY'},{code:'US.SPX'},{underlying_code:'US..NDX'},{index_option_type:1004}]){
    const payload=statistics([{strike_date:expiry,product_code:'SPX',call_volume:'1',put_volume:'2'}]);Object.assign(payload.data,patch);
    await assert.rejects(fixture(payload).client.minuteStatistics('SPX'),invalid);
  }
});

test('dates, count precision, duplicate product dates and ambiguous product overlap are validated',async()=>{
  const base={strike_date:expiry,product_code:'SPX',call_volume:'1',put_volume:'2'};
  for(const date of ['2026-02-30','2026-13-01','2026-2-01','18/12/2026',null])await assert.rejects(fixture(statistics([{...base,strike_date:date}])).client.minuteStatistics('SPX'),invalid);
  for(const count of ['','-1','1.5','1e3','0x10',' 10','01','9007199254740992',-1,1.2,true,{}])await assert.rejects(fixture(statistics([{...base,call_volume:count}])).client.minuteStatistics('SPX'),invalid);
  for(const rows of [[base,{...base}],[{...base,product_code:null},{...base,product_code:null}],[base,{...base,product_code:null}],[{...base,product_code:null},base]])await assert.rejects(fixture(statistics(rows)).client.minuteStatistics('SPX'),invalid);
  await assert.rejects(fixture(statistics([{...base,call_volume:String(Number.MAX_SAFE_INTEGER)},{...base,product_code:'SPXW'}])).client.minuteStatistics('SPX'),invalid);
  for(const items of [undefined,{},null,Array(513).fill(base)])await assert.rejects(fixture({ret_code:0,data:{items}}).client.minuteStatistics('SPX'),invalid);
});

test('incomplete or malformed pagination never becomes a complete minute observation',async()=>{
  const markers=[{pagination:{completed:false,total:2}},{pagination:{completed:true,total:2}},{pagination:{total:1}},{pagination:{completed:true,total:1,next_cursor:'opaque-secret'}},{pagination:{completed:true,total:1,hasMore:true}},{pagination:{completed:true,has_more:'true'}},{next_cursor:'opaque-secret'},{has_more:true},{hasMore:true},{completed:false},{truncated:true},{has_more:'true'}];
  for(const marker of markers){
    await assert.rejects(fixture({...statistics(),...marker}).client.minuteStatistics('SPY'),incomplete);
    const payload=statistics();Object.assign(payload.data,marker);await assert.rejects(fixture(payload).client.minuteStatistics('SPY'),incomplete);
  }
  const complete=await fixture({...statistics(),pagination:{completed:true,total:1,has_more:false}}).client.minuteStatistics('SPY');assert.equal(complete.coverageComplete,true);
});

test('minute GEX requires a bounded explicit expiry set and requests no interpolation',async()=>{
  const raw=gamma();raw.data.code='US..SPX';raw.data.index_option_type=1002;raw.data.access_token=token;
  const {client,calls}=fixture(raw),value=await client.minuteGamma('SPX',{expiries:['2026-12-24',expiry]});
  const call=calls[0];assert.equal(call.url.pathname,'/api/v1.0/quote/US..SPX/option-gamma-exposure');
  assert.deepEqual(Object.fromEntries(call.url.searchParams),{filter_standard:'ALL',point_count:'0',expire_time:expiry+',2026-12-24',index_option_type:'1002'});
  assert.equal(call.init.method,'GET');assert.equal(call.init.redirect,'manual');assert.equal(calls.length,1,'No unsupported SPX expiration lookup is performed');
  assert.equal(value.kind,'gamma_exposure');assert.equal(value.symbol,'SPX');assert.equal(value.providerSymbol,'US..SPX');assert.equal(value.indexOptionType,1002);
  assert.equal(value.units,'provider_gex_unspecified');assert.equal(value.positioning,'provider_model_assumptions');assert.equal(value.oiSettlementDate,null);
  assert.deepEqual(value.requestedExpiries,[expiry,'2026-12-24']);assert.equal(value.data.items[0].net_gex,-200);assert.equal(value.data.update_time,raw.data.update_time);
  assert(!JSON.stringify(value).includes(token));assert.match(value.coverage,/not observed dealer positions or new capital flow/);
  const spy=fixture(gamma());await spy.client.minuteGamma('SPY',{expiries:[expiry]});assert.equal(spy.calls[0].url.pathname,'/api/v1.0/quote/US.SPY/option-gamma-exposure');assert.equal(spy.calls[0].url.searchParams.has('index_option_type'),false);
  for(const expiries of [undefined,null,[],[expiry,expiry],['2026-02-30'],'all',Array.from({length:25},(_,i)=>new Date(Date.UTC(2027,0,i+1)).toISOString().slice(0,10))])await assert.rejects(client.minuteGamma('SPX',{expiries}),error=>['INVALID_EXPIRY','PROVIDER_FILTER_LIMIT'].includes(error.code));
  assert.equal(calls.length,1);
});

test('minute GEX rejects cross-symbol data, malformed numeric values and duplicate price/strike arrays',async()=>{
  for(const mutate of [data=>{data.code='US.SPY';},data=>{data.index_option_type=1004;},data=>{data.items.push({...data.items[0]});},data=>{data.items[0].call_gex='not-a-number';},data=>{data.profile_points[0].aggregate_gex='';},data=>{data.update_time=-1;},data=>{data.zero_gamma_points=[675,'675'];},data=>{data.profile_points.push({...data.profile_points[0]});},data=>{delete data.items;}]){
    const payload=gamma();mutate(payload.data);await assert.rejects(fixture(payload).client.minuteGamma('SPX',{expiries:[expiry]}),invalid);
  }
  const payload=gamma();payload.pagination={completed:false};await assert.rejects(fixture(payload).client.minuteGamma('SPX',{expiries:[expiry]}),incomplete);
  const missing=gamma();missing.data.items[0].call_gex=null;delete missing.data.zero_gamma_points;const value=await fixture(missing).client.minuteGamma('SPX',{expiries:[expiry]});assert.equal(value.data.items[0].call_gex,null);assert.equal(value.data.zero_gamma_disclosed,false);
});

test('429 and business rate limits expose only bounded Retry-After seconds',async()=>{
  for(const body of [{ret_code:-11,ret_msg:token,data:{}},{code:-11,message:token},{error:{code:'rate_limited',message:token}}]){
    const {client}=fixture(()=>reply(body,200,{'retry-after':'37'}));
    await assert.rejects(client.minuteStatistics('SPY'),error=>error.code==='RATE_LIMITED'&&error.status===429&&error.retryAfterSeconds===37&&!JSON.stringify(error).includes(token));
  }
  for(const [header,expected]of [['99999999',86400],['0',0],['-1',undefined],[token,undefined],['1.5',undefined]]){
    const {client}=fixture(()=>reply({secret:token},429,{'retry-after':header}));
    await assert.rejects(client.minuteStatistics('SPY'),error=>error.code==='RATE_LIMITED'&&error.retryAfterSeconds===expected&&!error.message.includes(token));
  }
  const future=new Date(Date.now()+120000).toUTCString();
  await assert.rejects(fixture(()=>reply({},429,{'retry-after':future})).client.minuteStatistics('SPY'),error=>error.retryAfterSeconds>=118&&error.retryAfterSeconds<=120);
});

test('existing authorization retry, entitlement failures and sanitized errors work for the new methods',async()=>{
  let requests=0,forced=0;
  const {client}=fixture(()=>++requests===1?reply({},401):reply(statistics()),{accessTokenProvider:async({forceRefresh})=>{if(forceRefresh)forced++;return token;},isConfigured:()=>true});
  await client.minuteStatistics('SPY');assert.equal(requests,2);assert.equal(forced,1);
  for(const [status,body,code]of [[401,{},'AUTH_FAILED'],[403,{},'NO_PERMISSION'],[200,{ret_code:-9,data:{},ret_msg:token},'NO_PERMISSION'],[302,{},'REDIRECT_BLOCKED'],[200,{ret_code:-10,data:{}},'NO_DATA']]){
    const failed=fixture(()=>reply(body,status));await assert.rejects(failed.client.minuteStatistics('SPY'),error=>error.code===code&&!error.message.includes(token));assert.equal(failed.client.status().lastErrorCode,code);
  }
  await assert.rejects(fixture(()=>{throw Error(token);}).client.minuteStatistics('SPY'),error=>error.code==='PROVIDER_UNAVAILABLE'&&!error.message.includes(token));
  const unconfigured=fixture(statistics(),{accessToken:''});await assert.rejects(unconfigured.client.minuteStatistics('SPY'),error=>error.code==='NOT_CONFIGURED');assert.equal(unconfigured.calls.length,0);
});

test('transport bounds and same-symbol coalescing apply without merging different instruments',async()=>{
  await assert.rejects(fixture(()=>new Response('x'.repeat(2_000_001))).client.minuteStatistics('SPY'),error=>error.code==='RESPONSE_TOO_LARGE');
  await assert.rejects(fixture(()=>new Response('not-json')).client.minuteStatistics('SPY'),invalid);
  await assert.rejects(fixture(()=>new Promise(()=>{}),{timeoutMs:10}).client.minuteStatistics('SPY'),error=>error.code==='TIMEOUT');
  let release;const gate=new Promise(resolve=>{release=resolve;});
  const f=fixture(async url=>{await gate;return reply(statistics([{strike_date:expiry,product_code:url.includes('US..SPX')?'SPX':'SPY',call_volume:'1',put_volume:'2'}]));});
  const first=f.client.minuteStatistics('SPY'),again=f.client.minuteStatistics('SPY'),other=f.client.minuteStatistics('SPX');
  assert.equal(f.calls.length,2);release();const values=await Promise.all([first,again,other]);assert.deepEqual(values[0],values[1]);assert.equal(values[2].symbol,'SPX');
});
