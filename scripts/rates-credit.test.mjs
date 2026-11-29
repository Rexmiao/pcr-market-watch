import test from 'node:test';
import assert from 'node:assert/strict';
import {parseTreasuryXml,parseRatesCsv,buildRatesCreditItems,createRatesCreditHandler,ratesCreditTesting} from '../worker/rates-credit.js';

const dates=['2026-11-18','2026-11-19','2026-11-20','2026-11-23','2026-11-24','2026-11-25'];
const records=dates.map((date,index)=>({date,us2y:4.5+index*.01,us10y:4.2+index*.02}));
function xml(rows){return '<?xml version="1.0"?><feed xmlns:d="urn:d" xmlns:m="urn:m">'+rows.map(row=>'<entry><content><m:properties><d:NEW_DATE>'+row.date+'T00:00:00</d:NEW_DATE>'+['us2y','us10y'].map((id,index)=>'<d:'+['BC_2YEAR','BC_10YEAR'][index]+(row[id]===null?' m:null="true"/>':('>'+row[id]+'</d:'+['BC_2YEAR','BC_10YEAR'][index]+'>'))).join('')+'</m:properties></content></entry>').join('')+'</feed>';}
const request=(path='/api/rates-credit',method='GET',extra={})=>new Request('https://rates.example'+path,{method,...extra});
const response=rows=>new Response(xml(rows),{headers:{'content-type':'application/atom+xml'}});
const csvCell=value=>'"'+String(value).replaceAll('"','""')+'"';
function fedCsv(rows){return [
  ['Series Description','Market yield on U.S. Treasury securities at 10-year constant maturity, quoted on investment basis','Market yield on U.S. Treasury securities at 2-year constant maturity, quoted on investment basis'],
  ['Unit:','Percent:_Per_Year','Percent:_Per_Year'],
  ['Time Period','RIFLGFCY10_N.B','RIFLGFCY02_N.B'],
  ...rows.map(row=>[row.date,row.us10y===null?'ND':row.us10y,row.us2y===null?'ND':row.us2y])
].map(row=>row.map(csvCell).join(',')).join('\r\n');}
const fredCsv=rows=>'observation_date,DGS2,DGS10\n'+rows.map(row=>[row.date,row.us2y??'',row.us10y??''].join(',')).join('\n');

test('Treasury XML uses real dates and preserves absent, null and zero values',()=>{
  const rows=[...records,{date:'2026-11-27',us2y:null,us10y:0}];
  assert.deepEqual(parseTreasuryXml(xml(rows),{year:2026,maxDate:'2026-11-29'}),rows);
  assert.equal(parseTreasuryXml(xml(rows),{year:2026,maxDate:'2026-11-25'}).length,6);
  assert.throws(()=>parseTreasuryXml('<feed/>'));
  assert.throws(()=>parseTreasuryXml(xml([{date:'2026-02-30',us2y:4,us10y:5}])));
  assert.throws(()=>parseTreasuryXml(xml(records),{year:2025}));
  assert.throws(()=>parseTreasuryXml('<!DOCTYPE x>'+xml(records)));
  assert.throws(()=>parseTreasuryXml(xml([...records,{...records[0],us2y:2}])));
});

test('daily and five-session changes use published sessions and basis points; spread uses same-date legs',()=>{
  const items=buildRatesCreditItems(records,{checkedAt:'2026-11-29T15:00:00Z'});
  assert.deepEqual(items.map(item=>item.id),['us2y','us10y','us10y2y','hy_oas']);
  assert.equal(items[0].value,4.55);assert.equal(items[0].change1dBp,1);assert.equal(items[0].change5dBp,5);
  assert.equal(items[1].change1dBp,2);assert.equal(items[1].change5dBp,10);
  assert.equal(items[2].value,-.25);assert.equal(items[2].change1dBp,1);assert.equal(items[2].change5dBp,5);
  assert.equal(items[2].comparison1dDate,'2026-11-24');assert.equal(items[2].comparison5dDate,'2026-11-18');
  assert.equal(items[2].sameDateComponents,true);assert.equal(items[2].unit,'percentage_points');
  assert.equal(items[3].status,'permission_required');assert.equal(items[3].value,null);assert.equal(items[3].date,null);assert.equal(items[3].change5dBp,null);
});

test('missing comparison or intervening value is not replaced with zero or an older observation',()=>{
  const gap=records.map((row,index)=>index===2?{...row,us2y:null}:row),items=buildRatesCreditItems(gap);
  assert.equal(items[0].change5dBp,null);assert.equal(items[0].coverage.comparison5dReason,'INCOMPLETE_COMPARISON_WINDOW');
  assert.equal(items[1].change5dBp,10);assert.equal(items[2].change5dBp,null);
  assert.equal(buildRatesCreditItems(records.slice(-5))[0].change5dBp,null);
  const missingLatest=buildRatesCreditItems([...records,{date:'2026-11-27',us2y:null,us10y:4.4}]);
  assert.equal(missingLatest[0].value,null);assert.equal(missingLatest[0].date,'2026-11-27');assert.equal(missingLatest[2].value,null);
  assert.equal(missingLatest[1].value,4.4);
});

test('zero and negative spread values remain valid numeric data',()=>{
  const items=buildRatesCreditItems([{date:'2026-11-25',us2y:0,us10y:0}]);
  assert.equal(items[0].value,0);assert.equal(items[0].status,'available');assert.equal(items[2].value,0);
});

test('cold and cached GET are provider-free; POST queries only the fixed Treasury source',async()=>{
  const urls=[],handler=createRatesCreditHandler({fetcher:async url=>{urls.push(url);return response(records);},now:()=>Date.parse('2026-11-29T15:00:00Z')});
  const cold=await (await handler(request())).json();assert.equal(urls.length,0);assert.equal(cold.refreshStatus,'not_checked');assert.equal(cold.items[3].status,'permission_required');
  const refreshed=await (await handler(request('/api/rates-credit/refresh','POST'))).json();assert.equal(refreshed.items[0].date,'2026-11-25');assert.equal(refreshed.cached,false);
  assert.equal(urls.length,1);assert.equal(urls[0],ratesCreditTesting.sourceUrl(2026));assert(!urls.some(url=>url.includes('fred')||url.includes('ice')));
  const cached=await (await handler(request())).json();assert.equal(cached.items[0].checkedAt,refreshed.items[0].checkedAt);assert.equal(urls.length,1);
  const cooldown=await (await handler(request('/api/rates-credit/refresh','POST'))).json();assert.equal(cooldown.refreshStatus,'cooldown');assert.equal(urls.length,1);
});

test('cross-year comparison fetches previous Treasury year without inventing missing January dates',async()=>{
  const urls=[],early=[{date:'2027-01-04',us2y:4.6,us10y:4.3}],prior=records.map((row,index)=>({...row,date:['2026-12-23','2026-12-24','2026-12-28','2026-12-29','2026-12-30','2026-12-31'][index]}));
  const handler=createRatesCreditHandler({fetcher:async url=>{urls.push(url);return response(url.includes('2027')?early:prior);},now:()=>Date.parse('2027-01-04T22:00:00Z')});
  const value=await (await handler(request('/api/rates-credit/refresh','POST'))).json();
  assert.equal(urls.length,2);assert.equal(value.items[0].date,'2027-01-04');assert.equal(value.items[0].comparison1dDate,'2026-12-31');assert.equal(value.items[0].comparison5dDate,'2026-12-24');
});

test('failed refresh retains original source date, checked time and values while marking retained state',async()=>{
  let at=Date.parse('2026-11-29T15:00:00Z'),fail=false;
  const handler=createRatesCreditHandler({fetcher:async()=>{if(fail)throw Error('private raw error');return response(records);},now:()=>at});
  const first=await (await handler(request('/api/rates-credit/refresh','POST'))).json();at+=31000;fail=true;
  const last=await (await handler(request('/api/rates-credit/refresh','POST'))).json();
  assert.equal(last.items[0].value,first.items[0].value);assert.equal(last.items[0].date,first.items[0].date);assert.equal(last.items[0].checkedAt,first.items[0].checkedAt);
  assert.equal(last.items[0].status,'retained');assert.equal(last.items[0].stale,true);assert.equal(last.error,'TREASURY_REFRESH_FAILED');assert(!JSON.stringify(last).includes('private raw'));
  assert.equal(last.items[3].status,'permission_required');assert.equal(last.items[3].stale,false);
});

test('simultaneous explicit refreshes coalesce while a GET never waits for or initiates the source',async()=>{
  let release,calls=0;const gate=new Promise(resolve=>release=resolve);
  const handler=createRatesCreditHandler({fetcher:async()=>{calls++;await gate;return response(records);},now:()=>Date.parse('2026-11-29T15:00:00Z')});
  const first=handler(request('/api/rates-credit/refresh','POST')),second=handler(request('/api/rates-credit/refresh','POST'));
  const during=await (await handler(request())).json();assert.equal(during.refreshStatus,'refreshing');assert.equal(during.items[0].value,null);assert.equal(calls,1);
  release();const values=await Promise.all([first,second]);assert.equal((await values[1].json()).coalesced,true);assert.equal(calls,1);
});

test('method, origin and query restrictions cannot turn the endpoint into a general data proxy',async()=>{
  let calls=0;const handler=createRatesCreditHandler({fetcher:async()=>{calls++;return response(records);}});
  assert.equal((await handler(request('/api/rates-credit','POST'))).status,405);
  assert.equal((await handler(request('/api/rates-credit/refresh'))).status,405);
  assert.equal((await handler(request('/api/rates-credit?url=https://example.org'))).status,400);
  assert.equal((await handler(request('/api/rates-credit','GET',{headers:{origin:'https://other.example'}}))).status,403);
  assert.equal(await handler(request('/api/unrelated')),null);assert.equal(calls,0);
});

test('oversized or redirected provider responses cannot populate the cache',async()=>{
  const oversized=createRatesCreditHandler({fetcher:async()=>new Response('x',{headers:{'content-length':String(ratesCreditTesting.MAX_BYTES+1)}})});
  const result=await (await oversized(request('/api/rates-credit/refresh','POST'))).json();assert.equal(result.items[0].value,null);assert.equal(result.error,'TREASURY_REFRESH_FAILED');
  const unavailable=createRatesCreditHandler({fetcher:async()=>new Response('not data',{status:503})});
  assert.equal((await (await unavailable(request('/api/rates-credit/refresh','POST'))).json()).error,'TREASURY_REFRESH_FAILED');
});

test('New York source year is based on the real clock rather than execution host timezone',()=>{
  assert.equal(ratesCreditTesting.sessionDate(Date.parse('2027-01-01T02:00:00Z')),'2026-12-31');
  assert.equal(ratesCreditTesting.sessionDate(Date.parse('2027-01-01T12:00:00Z')),'2027-01-01');
});

test('a valid empty new-year feed uses actual prior-year dates without relabeling them as January',async()=>{
  const prior=['2026-12-23','2026-12-24','2026-12-28','2026-12-29','2026-12-30','2026-12-31'].map((date,index)=>({date,us2y:4+index*.01,us10y:4.5+index*.02})),urls=[];
  const handler=createRatesCreditHandler({now:()=>Date.parse('2027-01-01T15:00:00Z'),fetcher:async url=>{urls.push(url);return url.endsWith('2027')?new Response('<feed xmlns="http://www.w3.org/2005/Atom"/>'):response(prior);}});
  const payload=await (await handler(request('/api/rates-credit/refresh','POST'))).json();
  assert.equal(urls.length,2);assert(urls.every(url=>url.startsWith('https://home.treasury.gov/')));assert.equal(payload.items[0].date,'2026-12-31');assert.equal(payload.items[0].change5dBp,5);assert.equal(payload.items[0].comparison5dDate,'2026-12-23');
});

test('Fed H.15 CSV identifies exact business-day series and units despite quoted descriptions and reordered columns',()=>{
  assert.deepEqual(parseRatesCsv(fedCsv(records),{sourceId:'federal_reserve'}).rows,records);
  assert.throws(()=>parseRatesCsv(fedCsv(records).replace('RIFLGFCY02_N.B','RIFLGFCY02_N.M'),{sourceId:'federal_reserve'}));
  assert.throws(()=>parseRatesCsv(fedCsv(records).replace('Percent:_Per_Year','BasisPoints'),{sourceId:'federal_reserve'}));
  assert.throws(()=>parseRatesCsv(fredCsv(records),{sourceId:'federal_reserve'}));
});

test('CSV all-missing dates are disclosed as source-no-publication; single-leg missing dates remain in the comparison window',()=>{
  const withGaps=[...records,{date:'2026-11-26',us2y:null,us10y:null},{date:'2026-11-27',us2y:null,us10y:4.5}];
  for(const [sourceId,csv]of [['federal_reserve',fedCsv(withGaps)],['fred',fredCsv(withGaps)]]){
    const parsed=parseRatesCsv(csv,{sourceId,maxDate:'2026-11-29',minDate:'2026-11-01'});
    assert.equal(parsed.rows.length,7);assert.deepEqual(parsed.omittedAllMissingDates,['2026-11-26']);
    const items=buildRatesCreditItems(parsed.rows,{sourceId,omittedAllMissingDates:parsed.omittedAllMissingDates});
    assert.equal(items[0].value,null);assert.equal(items[1].value,4.5);assert.equal(items[2].value,null);
    assert.equal(items[0].change5dBp,null);assert.equal(items[0].coverage.omittedDateReason,'SOURCE_NO_PUBLICATION_BOTH_MATURITIES');
    assert.deepEqual(items[0].coverage.omittedAllMissingDates,['2026-11-26']);
  }
});

test('CSV rejects missing or duplicate series, malformed values, conflicting dates and invalid calendar dates',()=>{
  assert.throws(()=>parseRatesCsv(fredCsv(records).replace('DGS2','DGS3'),{sourceId:'fred'}));
  assert.throws(()=>parseRatesCsv('observation_date,DGS2,DGS2,DGS10\n2026-11-25,4,4,5',{sourceId:'fred'}));
  assert.throws(()=>parseRatesCsv('observation_date,DGS2,DGS10\n2026-11-25,not-a-number,5',{sourceId:'fred'}));
  assert.throws(()=>parseRatesCsv(fredCsv([...records,{...records[0],us2y:8}]),{sourceId:'fred'}));
  assert.throws(()=>parseRatesCsv('observation_date,DGS2,DGS10\n2026-02-30,4,5',{sourceId:'fred'}));
});

test('Treasury failure falls back to one complete Fed source, keeps dates and source attribution, and caches reads without re-fetch',async()=>{
  const urls=[],handler=createRatesCreditHandler({now:()=>Date.parse('2026-11-29T15:00:00Z'),fetcher:async url=>{
    urls.push(url);if(url.startsWith('https://home.treasury.gov/'))throw Error('source unreachable');
    assert.equal(url,ratesCreditTesting.FED_CSV);return new Response(fedCsv([...records,{date:'2026-11-26',us2y:null,us10y:null}]));
  }});
  const refreshed=await (await handler(request('/api/rates-credit/refresh','POST'))).json();
  assert.equal(urls.length,2);assert.equal(refreshed.items[0].date,'2026-11-25');assert.equal(refreshed.items[0].sourceId,'federal_reserve');
  assert.equal(refreshed.items[0].source,'Federal Reserve H.15');assert.equal(refreshed.items[2].sourceId,'federal_reserve');
  assert.equal(refreshed.items[0].change5dBp,5);assert.equal(refreshed.items[2].change5dBp,5);
  assert.deepEqual(refreshed.items[0].coverage.omittedAllMissingDates,['2026-11-26']);assert.equal(refreshed.items[3].status,'permission_required');
  const cached=await (await handler(request())).json();assert.equal(urls.length,2);assert.deepEqual(cached.items,refreshed.items);assert.equal(cached.checkedAt,refreshed.checkedAt);
});

test('FRED fallback is government DGS2/DGS10 only and never queries ICE; no cross-source leg mixing',async()=>{
  const urls=[],handler=createRatesCreditHandler({now:()=>Date.parse('2026-11-29T15:00:00Z'),fetcher:async url=>{
    urls.push(url);if(url!==ratesCreditTesting.FRED_CSV)throw Error('unavailable');return new Response(fredCsv(records));
  }});
  const value=await (await handler(request('/api/rates-credit/refresh','POST'))).json();
  assert.equal(urls.length,3);assert.equal(value.items[0].sourceId,'fred');assert.equal(value.items[2].sourceId,'fred');
  assert.equal(value.items[2].value,-.25);assert.equal(value.items[3].value,null);assert(!urls.some(url=>url.includes('BAMLH')||url.includes('ICE')));
  assert.deepEqual(value.sourceAttempts.map(item=>item.sourceId),['treasury','federal_reserve','fred']);
});

test('retired Fed DDP is omitted from March 31 2027 and FRED remains the fixed fallback',async()=>{
  const currentRows=records.map((row,index)=>({...row,date:['2027-03-22','2027-03-23','2027-03-24','2027-03-25','2027-03-26','2027-03-29'][index]}));
  const urls=[],handler=createRatesCreditHandler({now:()=>Date.parse('2027-03-31T18:00:00Z'),fetcher:async url=>{
    urls.push(url);if(url===ratesCreditTesting.FRED_CSV)return new Response(fredCsv(currentRows));throw Error('unavailable');
  }});
  const value=await (await handler(request('/api/rates-credit/refresh','POST'))).json();
  assert.equal(urls.length,2);assert(!urls.includes(ratesCreditTesting.FED_CSV));assert.equal(value.items[0].sourceId,'fred');
});
