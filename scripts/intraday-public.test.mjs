import test from 'node:test';
import assert from 'node:assert/strict';
import {createPublicAccessHandler,publicStaticPath} from './public-access.mjs';

const json=value=>new Response(JSON.stringify(value),{headers:{'content-type':'application/json'}});
test('public minute archives are fixed SPY/SPX reads without source or settings access',async()=>{
  const requests=[];
  const handle=createPublicAccessHandler({database:{prepare(){throw Error('must not read personal settings');}},proxy:async request=>{requests.push([request.method,request.url]);return json({date:'2026-12-10',symbol:'SPX',samples:[],access_token:'must-be-removed'});}});
  for(const path of ['/api/intraday?date=2026-12-10&symbol=SPX','/api/intraday/dates','/api/intraday/status','/api/intraday/sample?date=2026-12-10&symbol=SPY&minute=2026-12-10T15%3A00%3A00.000Z']){
    const result=await handle(new Request('https://pcr.example'+path));assert.equal(result.status,200);assert.equal((await result.json()).access_token,undefined);
  }
  assert.ok(requests.every(([method])=>method==='GET'));
  for(const path of ['/api/intraday?date=2026-12-10&symbol=NVDA','/api/intraday?date=2026-02-30&symbol=SPY','/api/intraday?date=2026-12-10&symbol=SPY&symbol=SPX','/api/intraday/status?force=1'])assert.equal((await handle(new Request('https://pcr.example'+path))).status,400);
  assert.equal(requests.length,4);assert.ok(publicStaticPath('/intraday.html'));assert.ok(publicStaticPath('/event-calendar.html'));
});
test('public minute refresh has one shared budget, never a caller-selected product/date',async()=>{
  let calls=0;const handle=createPublicAccessHandler({now:()=>1000,proxy:async()=>{calls++;return json({status:'success'});}});
  const post=(body='{}')=>new Request('https://pcr.example/api/intraday/refresh',{method:'POST',headers:{'content-type':'application/json'},body});
  assert.equal((await handle(post('{"symbol":"SPX"}'))).status,400);assert.equal(calls,0);
  assert.equal((await handle(post())).status,200);const again=await handle(post());assert.equal(again.status,429);assert.equal(calls,1);assert.ok(Number(again.headers.get('retry-after'))>0);
  assert.equal(await handle(new Request('https://pcr.example/api/intraday/config',{method:'POST',body:'{}'})),null);
});
