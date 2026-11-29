import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {createAdminHyCreditHandler,parseAdminHyCsv} from './admin-hy-credit.mjs';
import {createCloudGateway,cloudConfig} from './cloud-gateway.mjs';
import {createRatesCreditHandler} from '../worker/rates-credit.js';

const origin='https://unit-test.hf.space',path='/api/admin/hy-credit';
const owner={authenticated:true},stamp=Date.parse('2026-11-29T12:00:00Z');
const csv='observation_date,BAMLH0A0HYM2\n2026-11-19,3.52\n2026-11-20,3.76\n2026-11-23,3.63\n2026-11-24,3.72\n2026-11-25,3.77\n2026-11-26,3.77\n';
const request=(suffix='',method='GET',headers={},body={})=>new Request(origin+path+suffix,{method,headers:{...(method==='POST'?{'content-type':'application/json',origin}:{}),...headers},...(method==='POST'?{body:JSON.stringify(body)}:{})});
const fixture=({fetcher=async()=>new Response(csv),now=()=>stamp,...rest}={})=>createAdminHyCreditHandler({fetcher,now,allowedOrigins:[origin],...rest});

test('owner-only handler is cache-only until explicit refresh, with private no-store headers',async()=>{
  let calls=0;const handler=fixture({fetcher:async()=>{calls++;return new Response(csv);}});
  const response=await handler(request(),owner),body=await response.json();assert.equal(response.status,200);assert.equal(body.private,true);assert.equal(body.item.value,null);assert.equal(body.refreshStatus,'not_checked');assert.equal(calls,0);assert.match(response.headers.get('cache-control'),/private.*no-store/);assert.match(response.headers.get('vary'),/Cookie/);
  for(const claim of [{},{authenticated:false},{authenticated:'true'}])assert.equal((await handler(request('', 'GET',{'oai-authenticated-user-id':'owner','x-auth-user':'owner','x-pcr-admin':'true'}),claim)).status,401);
  assert.equal(await handler(new Request(origin+'/api/rates-credit'),owner),null);assert.equal(calls,0);
});

test('fixed personal source returns exact percent value, actual dates, and 1/fifth-prior-observation changes in bp',async()=>{
  let seen;const handler=fixture({fetcher:async(url,init)=>{seen={url,init};return new Response(csv);}});
  const response=await handler(request('/refresh','POST'),owner),body=await response.json();assert.equal(response.status,200);assert.equal(body.unit,'percent');assert.equal(body.item.value,3.77);assert.equal(body.item.date,'2026-11-26');assert.equal(body.item.change1dBp,0);assert.equal(body.item.change5dBp,25);assert.equal(body.item.comparison1dDate,'2026-11-25');assert.equal(body.item.comparison5dDate,'2026-11-19');assert.equal(body.item.checkedAt,new Date(stamp).toISOString());assert.equal(body.refreshStatus,'updated');assert.equal(body.item.status,'available');
  const url=new URL(seen.url);assert.equal(url.origin,'https://fred.stlouisfed.org');assert.equal(url.pathname,'/graph/fredgraph.csv');assert.equal(url.searchParams.get('id'),'BAMLH0A0HYM2');assert.equal(url.searchParams.get('coed'),'2026-11-29');assert.equal(url.searchParams.get('cosd'),'2026-06-02');assert.equal(seen.init.redirect,'error');assert.deepEqual(seen.init.headers,{accept:'text/csv'});assert(!JSON.stringify(body).includes('3.52'),'Raw observation history is never sent to the browser.');
});

test('five published observations include holiday records and cannot be mislabeled a 5-calendar-day change',async()=>{
  const handler=fixture();await handler(request('/refresh','POST'),owner);const body=await(await handler(request(),owner)).json();assert.equal(body.item.date,'2026-11-26');assert.equal(body.item.comparison5dDate,'2026-11-19');assert.equal(body.item.change5dBp,25);assert(!Object.hasOwn(body,'history'));assert(!Object.hasOwn(body.item,'rows'));
});

test('missing rows remain missing; insufficient comparison history stays null',async()=>{
  const handler=fixture({fetcher:async()=>new Response('DATE,BAMLH0A0HYM2\n2026-11-24,.\n2026-11-25,3.77\n2026-11-26,3.77\n')});
  const body=await(await handler(request('/refresh','POST'),owner)).json();assert.equal(body.item.change1dBp,0);assert.equal(body.item.change5dBp,null);assert.equal(body.item.comparison5dDate,null);assert.equal(body.item.date,'2026-11-26');
  const one=fixture({fetcher:async()=>new Response('observation_date,BAMLH0A0HYM2\n2026-11-26,3.77\n')});const value=await(await one(request('/refresh','POST'),owner)).json();assert.equal(value.item.change1dBp,null);assert.equal(value.item.comparison1dDate,null);
});

test('failed refresh preserves original source value/date/check time, and cold failure invents none',async()=>{
  let clock=stamp,fail=false;const handler=fixture({now:()=>clock,fetcher:async()=>{if(fail)throw Error('private upstream details');return new Response(csv);}});
  const first=await(await handler(request('/refresh','POST'),owner)).json();clock+=30001;fail=true;const body=await(await handler(request('/refresh','POST'),owner)).json();assert.equal(body.refreshStatus,'failed');assert.equal(body.error,'HY_REFRESH_FAILED');assert.equal(body.item.stale,true);for(const key of ['value','date','checkedAt','change1dBp','change5dBp'])assert.equal(body.item[key],first.item[key]);assert(!JSON.stringify(body).includes('private upstream details'));
  const cold=fixture({fetcher:async()=>new Response('<html>error</html>')});const empty=await(await cold(request('/refresh','POST'),owner)).json();assert.equal(empty.item.value,null);assert.equal(empty.item.checkedAt,null);assert.equal(empty.item.stale,false);
});

test('owner refreshes coalesce and share a bounded 30-second cooldown',async()=>{
  let clock=stamp,calls=0,release;const gate=new Promise(resolve=>release=resolve),handler=fixture({now:()=>clock,fetcher:async()=>{calls++;await gate;return new Response(csv);}});
  const one=handler(request('/refresh','POST'),owner),two=handler(request('/refresh','POST'),owner);await new Promise(resolve=>setTimeout(resolve,0));release();const responses=await Promise.all([one,two]);assert(responses.every(response=>response.status===200));assert.equal(calls,1);
  const limited=await handler(request('/refresh','POST'),owner);assert.equal(limited.status,429);assert.equal(limited.headers.get('retry-after'),'30');assert.equal((await limited.json()).refreshStatus,'cooldown');assert.equal((await handler(request(),owner)).status,200);assert.equal(calls,1);clock+=30001;await handler(request('/refresh','POST'),owner);assert.equal(calls,2);
});

test('arbitrary sources, parameters, cross-origin requests and malformed bodies cannot trigger a source fetch',async()=>{
  let calls=0;const handler=fixture({fetcher:async()=>{calls++;return new Response(csv);}});
  for(const suffix of ['?url=https://evil.example','/refresh?source=other','?admin=true'])assert.equal((await handler(request(suffix,suffix.includes('/refresh')?'POST':'GET'),owner)).status,400);
  assert.equal((await handler(request('/refresh','POST',{}, {source:'other'}),owner)).status,400);assert.equal((await handler(request('/refresh','POST',{'content-type':'text/plain'}),owner)).status,400);assert.equal((await handler(request('/refresh','POST',{origin:'https://evil.example'}),owner)).status,403);assert.equal((await handler(request('','GET',{'sec-fetch-site':'cross-site'}),owner)).status,403);assert.equal((await handler(request('/refresh','GET'),owner)).status,405);assert.equal(calls,0);
});

test('CSV validation rejects future/duplicate/invalid dates, invalid values and empty or oversized sources',()=>{
  for(const value of ['date,OTHER\n2026-11-26,3.77','DATE,BAMLH0A0HYM2\n2026-02-30,3.77','DATE,BAMLH0A0HYM2\n2026-12-01,3.77','DATE,BAMLH0A0HYM2\n2026-11-26,NaN','DATE,BAMLH0A0HYM2\n2026-11-26,-1','DATE,BAMLH0A0HYM2\n2026-11-26,101','DATE,BAMLH0A0HYM2\n2026-11-26,.','DATE,BAMLH0A0HYM2\n2026-11-26,3\n2026-11-26,3'])assert.throws(()=>parseAdminHyCsv(value,{through:'2026-11-29'}));
  assert.throws(()=>parseAdminHyCsv('x'.repeat(524289)));assert.deepEqual(parseAdminHyCsv('\uFEFFDATE,BAMLH0A0HYM2\r\n2026-11-26,3.77\r\n'),[{date:'2026-11-26',value:3.77}]);
});

test('owner-only process cache never enters public rates results and disappears in a fresh instance',async()=>{
  const handler=fixture();await handler(request('/refresh','POST'),owner);assert.equal((await(await handler(request(),owner)).json()).item.value,3.77);
  const publicHandler=createRatesCreditHandler();const publicBody=await(await publicHandler(new Request(origin+'/api/rates-credit'))).json();const hy=publicBody.items.find(item=>item.id==='hy_oas');for(const key of ['value','date','checkedAt','change1dBp','change5dBp'])assert.equal(hy[key],null);assert.equal(hy.status,'permission_required');
  const fresh=fixture({fetcher:()=>{throw Error('GET must not fetch');}});assert.equal((await(await fresh(request(),owner)).json()).item.value,null);
});

async function gatewayFixture(){
  let fetched=0,proxied=0;
  const backend=http.createServer((req,res)=>{proxied++;res.setHeader('content-type','application/json');res.end(JSON.stringify({items:[{id:'hy_oas',value:null,date:null,status:'permission_required'}]}));});
  await new Promise(resolve=>backend.listen(0,'127.0.0.1',resolve));
  const config={...cloudConfig({PCR_CLOUD_PASSWORD:'unit-owner-password-only',PCR_CLOUD_PUBLIC_ORIGIN:origin}),internalPort:backend.address().port,internalOrigin:'http://127.0.0.1:'+backend.address().port};
  const gateway=createCloudGateway(config,{publicAccess:true,now:()=>stamp,hyFetcher:async()=>{fetched++;return new Response(csv);},onSecurityEvent:()=>{}});await new Promise(resolve=>gateway.listen(0,'127.0.0.1',resolve));
  return {base:'http://127.0.0.1:'+gateway.address().port,config,auth:'Basic '+Buffer.from('pcr:unit-owner-password-only').toString('base64'),get fetched(){return fetched;},get proxied(){return proxied;},async close(){await Promise.all([new Promise(resolve=>gateway.close(resolve)),new Promise(resolve=>backend.close(resolve))]);}};
}

test('actual public gateway refuses anonymous/spoofed owner requests before fetching or proxying private HY',async()=>{
  const f=await gatewayFixture();try{
    for(const headers of [{},{'oai-authenticated-user-id':'owner','x-auth-user':'owner','x-pcr-admin':'true'},{authorization:'Bearer unit-hf-token'},{'x-pcr-authorization':'Basic '+Buffer.from('pcr:wrong-password').toString('base64')}]){
      for(const [suffix,method]of [['','GET'],['/refresh','POST']]){const response=await fetch(f.base+path+suffix,{method,headers:{...headers,...(method==='POST'?{origin,'content-type':'application/json'}:{})},...(method==='POST'?{body:'{}'}:{})});assert.equal(response.status,401);assert.equal((await response.json()).error,'AUTH_REQUIRED');}
    }
    assert.equal(f.fetched,0);assert.equal(f.proxied,0);
    const options={method:'POST',headers:{origin,'content-type':'application/json','x-pcr-authorization':f.auth},body:'{}'};
    assert.equal((await fetch(f.base+path+'/refresh',{...options,headers:{...options.headers,origin:'https://evil.example'}})).status,403);assert.equal(f.fetched,0);
  }finally{await f.close();}
});

test('actual owner credentials and signed browser session grant private HY, public rates remain null',async()=>{
  const f=await gatewayFixture();try{
    const first=await fetch(f.base+path,{headers:{'x-pcr-authorization':f.auth}});assert.equal(first.status,200);assert.equal((await first.json()).item.value,null);assert.equal(f.fetched,0);
    const response=await fetch(f.base+path+'/refresh',{method:'POST',headers:{origin,'content-type':'application/json','x-pcr-authorization':f.auth},body:'{}'});assert.equal(response.status,200);assert.equal((await response.json()).item.value,3.77);assert.equal(f.fetched,1);assert.equal(f.proxied,0);
    const login=await fetch(f.base+'/_pcr/login',{method:'POST',redirect:'manual',headers:{origin,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({username:'pcr',password:'unit-owner-password-only'})});assert.equal(login.status,303);const cookie=login.headers.get('set-cookie').split(';')[0];const signed=await fetch(f.base+path,{headers:{cookie}});assert.equal(signed.status,200);assert.equal((await signed.json()).item.change5dBp,25);
    const publicRate=await fetch(f.base+'/api/rates-credit');assert.equal(publicRate.status,200);assert.equal((await publicRate.json()).items[0].value,null);assert.equal((await fetch(f.base+path)).status,401);assert.equal(f.fetched,1);
  }finally{await f.close();}
});

test('worker artifact always rejects owner HY routes even with forged identity headers',async()=>{
  const text=await readFile(new URL('../dist/server/index.js',import.meta.url),'utf8'),worker=(await import('data:text/javascript;base64,'+Buffer.from(text).toString('base64'))).default;
  for(const suffix of ['', '/refresh','/other']){const response=await worker.fetch(new Request(origin+path+suffix,{headers:{'oai-authenticated-user-id':'owner','x-pcr-admin':'true'}}),{},{});assert.equal(response.status,401);assert.match(response.headers.get('cache-control'),/private.*no-store/);}
});
