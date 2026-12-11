import test from 'node:test';
import assert from 'node:assert/strict';
import {createIntradayHandler} from './intraday-handler.mjs';

const post=(path='/api/intraday/refresh',body='{}',headers={})=>new Request('http://localhost'+path,{method:'POST',headers:{'content-type':'application/json',...headers},body});
test('minute refresh validates its fixed, body-free scope before any source call',async()=>{
  let calls=0;const handle=createIntradayHandler({capture:async()=>{calls++;return {status:'saved'};}});
  for(const request of [post('/api/intraday/refresh?symbol=SPY'),post(undefined,'{"symbol":"SPX"}'),post(undefined,'[]'),post(undefined,'{}',{'sec-fetch-site':'cross-site'})])assert.ok((await handle(request)).status>=400);
  assert.equal(calls,0);
  assert.equal((await handle(new Request('http://localhost/api/intraday?date=2026-02-30&symbol=SPY'))).status,400);
  assert.equal((await handle(new Request('http://localhost/api/intraday?date=2026-12-10&symbol=NVDA'))).status,400);
});
test('minute refresh coalesces concurrent visitors, and disabled collectors make no calls',async()=>{
  let calls=0,release;const wait=new Promise(resolve=>{release=resolve;});
  const handle=createIntradayHandler({capture:async()=>{calls++;await wait;return {status:'saved'};}});
  const a=handle(post()),b=handle(post());await new Promise(resolve=>setImmediate(resolve));assert.equal(calls,1);release();
  assert.equal((await a).status,200);assert.equal((await b).status,200);
  const disabled=createIntradayHandler({enabled:false,capture:()=>{throw Error('must not call');}});assert.equal((await disabled(post())).status,503);
});
