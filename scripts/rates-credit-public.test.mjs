import test from 'node:test';
import assert from 'node:assert/strict';
import {createPublicAccessHandler} from './public-access.mjs';

const make=(path,method='GET',body={})=>new Request('https://unit-test.hf.space'+path,{method,...(method==='POST'?{headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{})});
const payload={schemaVersion:1,frequency:'daily',items:[{id:'us2y',value:4.55,date:'2026-11-25',change1dBp:-2,change5dBp:4},{id:'hy_oas',value:null,status:'permission_required'}]};
test('anonymous rates reads preserve dates and null values without accessing personal settings',async()=>{
  const seen=[];const handler=createPublicAccessHandler({proxy:async req=>{seen.push(req);return Response.json(payload);}});
  const response=await handler(make('/api/rates-credit'));
  assert.equal(response.status,200);assert.deepEqual(await response.json(),payload);
  assert.equal(seen.length,1);assert.equal(seen[0].method,'GET');
  assert.equal(await handler(make('/api/rates-credit/admin')),null);
});
test('anonymous rates refresh is explicitly scoped, coalesced and limited across visitors',async()=>{
  let calls=0,clock=100000;const handler=createPublicAccessHandler({now:()=>clock,proxy:async()=>{calls++;await new Promise(resolve=>setTimeout(resolve,5));return Response.json(payload);}});
  const values=await Promise.all([handler(make('/api/rates-credit/refresh','POST')),handler(make('/api/rates-credit/refresh','POST'))]);
  assert(values.every(value=>value.status===200));assert.equal(calls,1);
  const limited=await handler(make('/api/rates-credit/refresh','POST'));assert.equal(limited.status,429);assert.equal(limited.headers.get('retry-after'),'60');
  assert.equal((await limited.json()).items[1].value,null);
  clock+=60001;assert.equal((await handler(make('/api/rates-credit/refresh','POST'))).status,200);assert.equal(calls,2);
});
test('arbitrary rate sources and request parameters cannot reach the backend',async()=>{
  let calls=0;const handler=createPublicAccessHandler({proxy:async()=>{calls++;return Response.json(payload);}});
  for(const path of ['/api/rates-credit?url=https://example.com','/api/rates-credit?symbol=AMD','/api/rates-credit/refresh?source=other']){
    assert.equal((await handler(make(path,path.includes('/refresh')?'POST':'GET'))).status,400);
  }
  assert.equal((await handler(make('/api/rates-credit/refresh','POST',{url:'https://example.com'}))).status,400);
  assert.equal(calls,0);
});
