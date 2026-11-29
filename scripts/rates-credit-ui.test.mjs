import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {normalizeRatesCredit,ratesCreditNumber,createRatesCreditController,normalizeAdminHyCredit,createAdminHyCreditController} from '../web/rates-credit.js';
import {createHyCreditWidget,HY_CREDIT_LINK} from '../web/hy-credit-widget.js';

const payload=()=>({status:'partial',checkedAt:'2026-11-27T20:00:00Z',items:[
  {id:'us2y',value:4.5,date:'2026-11-25',change1dBp:-3,change5dBp:8,comparison1dDate:'2026-11-24',comparison5dDate:'2026-11-18',checkedAt:'2026-11-27T20:00:00Z'},
  {id:'us10y',value:4.25,date:'2026-11-25',change1dBp:2,change5dBp:-1,comparison1dDate:'2026-11-24',comparison5dDate:'2026-11-18',checkedAt:'2026-11-27T20:00:00Z'},
  {id:'us10y2y',value:-.25,date:'2026-11-25',change1dBp:5,change5dBp:-9,comparison1dDate:'2026-11-24',comparison5dDate:'2026-11-18',checkedAt:'2026-11-27T20:00:00Z'},
  {id:'hy_oas',status:'permission_required',sourceUrl:'https://fred.stlouisfed.org/series/BAMLH0A0HYM2'},
]});
const privatePayload=()=>({schemaVersion:1,private:true,frequency:'daily',unit:'percent',item:{id:'hy_oas',status:'available',value:3.77,date:'2026-11-26',change1dBp:0,change5dBp:25,comparison1dDate:'2026-11-25',comparison5dDate:'2026-11-19',checkedAt:'2026-11-29T12:00:00Z',sourceUrl:'https://fred.stlouisfed.org/series/BAMLH0A0HYM2'},refreshStatus:'available',error:null});

test('normalization keeps zero and signed spread while withholding restricted or unverified data',()=>{
  const value=payload();value.items[0].value=0;value.items[0].change1dBp=0;value.items[1].date='2026-02-30';
  value.items[2].sourceUrl='javascript:alert(1)';Object.assign(value.items[3],{value:3.77,date:'2026-11-26',change1dBp:1,checkedAt:'2026-11-27T20:00:00Z'});
  const normalized=normalizeRatesCredit(value);assert.equal(normalized.items[0].value,0);assert.equal(normalized.items[0].change1dBp,0);
  assert.equal(normalized.items[1].date,null);assert.equal(normalized.items[1].value,null);assert.equal(normalized.items[2].value,-.25);
  assert.match(normalized.items[2].sourceUrl,/^https:\/\/home\.treasury\.gov\//);
  for(const key of ['value','date','change1dBp','change5dBp','checkedAt'])assert.equal(normalized.items[3][key],null,key);
  assert.equal(ratesCreditNumber(null,{bp:true}),'—');assert.equal(ratesCreditNumber(0),'0.00%');assert.equal(ratesCreditNumber(-25,{bp:true,signed:true}),'-25.0 bp');
});

test('explicit refresh failure retains original observations and does not relabel their dates',async()=>{
  const calls=[];let fail=false;
  const controller=createRatesCreditController({fetcher:async(url,options)=>{calls.push({url,method:options.method});if(options.method==='POST'){assert.equal(options.headers['content-type'],'application/json');assert.equal(options.body,'{}');}if(fail)throw Error('offline');return Response.json(payload());}});
  assert.equal(await controller.load(),true);const original=structuredClone(controller.state.payload);fail=true;
  assert.equal(await controller.load(true),false);assert.equal(controller.state.failed,true);assert.deepEqual(controller.state.payload,original);
  assert.deepEqual(calls,[{url:'/api/rates-credit',method:'GET'},{url:'/api/rates-credit/refresh',method:'POST'}]);
});

test('refresh respects cooldown and capability changes without creating requests',async()=>{
  let clock=1000,calls=0;
  const controller=createRatesCreditController({now:()=>clock,fetcher:async()=>{calls++;return Response.json({...payload(),retryAfterSeconds:20},{status:429});}});
  await controller.load(true);assert.equal(controller.state.failed,false);assert.equal(controller.state.cooldownUntil,21000);assert.equal(controller.state.payload.items[0].date,'2026-11-25');
  assert.equal(await controller.load(true),false);assert.equal(calls,1);clock=22000;controller.setAccess({canRefresh:false});assert.equal(await controller.load(true),false);assert.equal(calls,1);
  controller.setAccess({canRefresh:true});await controller.load(true);assert.equal(calls,2);
});

test('a pending cache read cannot accidentally launch a second source refresh',async()=>{
  let release,calls=0;const response=new Promise(resolve=>{release=resolve;});
  const controller=createRatesCreditController({fetcher:async()=>{calls++;return response;}});
  const first=controller.load();assert.equal(await controller.load(true),false);assert.equal(calls,1);release(Response.json(payload()));await first;
});

class Element{
  constructor(tag){this.tagName=tag.toUpperCase();this.children=[];this.parentNode=null;this.dataset={};this.listeners={};this.attributes={};this._text='';this.className='';this.classList={toggle:()=>{},contains:value=>this.className.split(/\s+/).includes(value)};}
  get previousElementSibling(){if(!this.parentNode)return null;const siblings=this.parentNode.children;return siblings[siblings.indexOf(this)-1]||null;}
  set textContent(value){this._text=String(value);this.children=[];}
  get textContent(){return this._text+this.children.map(child=>child.textContent).join('');}
  append(...children){for(const child of children){this.children.push(child);child.parentNode=this;}}
  replaceChildren(...children){this._text='';this.children=[];this.append(...children);}
  replaceChild(node,previous){const index=this.children.indexOf(previous);if(index<0)throw Error('Missing child');this.children[index]=node;node.parentNode=this;previous.parentNode=null;return previous;}
  setAttribute(name,value){this.attributes[name]=String(value);}
  addEventListener(name,callback){(this.listeners[name]??=[]).push(callback);}
  emit(name,event={}){for(const callback of this.listeners[name]||[])callback(event);}
  after(node){const siblings=this.parentNode.children;siblings.splice(siblings.indexOf(this)+1,0,node);node.parentNode=this.parentNode;}
  before(node){this.parentNode.insertBefore(node,this);}
  insertBefore(node,before){const index=this.children.indexOf(before);this.children.splice(index<0?this.children.length:index,0,node);node.parentNode=this;}
  querySelector(selector){return this.children.find(child=>child.tagName.toLowerCase()===selector)||null;}
}
const walk=(node,predicate)=>{if(predicate(node))return node;for(const child of node.children){const found=walk(child,predicate);if(found)return found;}return null;};
async function settle(controller){
  // Response body parsing can finish on a later event-loop turn across Node
  // versions. Wait for the operation, rather than a fixed microtask count.
  for(let attempt=0;attempt<100&&controller.state.busy;attempt++)await new Promise(resolve=>setImmediate(resolve));
  assert.equal(controller.state.busy,false,'The fixture request must finish before UI assertions.');
}
async function fixture({value=payload(),saved=null,blockedStorage=false,owner=false,personal=privatePayload(),privateFetch,accessFetch}={}){
  let language='en',clock=1000;const main=new Element('main'),sentinel=new Element('div'),overview=new Element('section'),pcr=new Element('section');sentinel.id='market-sentinel';sentinel.className='market-overview-sentinel';overview.id='market-overview';pcr.id='pcr-summary';main.append(sentinel,overview,pcr);
  const requests=[],accessRequests=[],stored=new Map(),events={},timers=new Map();let sequence=0;
  if(saved)stored.set('pcr-dashboard:rates-credit:expanded:v1',saved);
  const doc={body:{dataset:{page:'test'}},querySelector:selector=>selector==='main'?main:null,createElement:tag=>new Element(tag),getElementById:id=>walk(main,node=>node.id===id)};
  const win={addEventListener(name,callback){(events[name]??=[]).push(callback);},setTimeout(callback){timers.set(++sequence,callback);return sequence;},clearTimeout(id){timers.delete(id);}};
  const storage={getItem:key=>{if(blockedStorage)throw Error('blocked');return stored.get(key)||null;},setItem:(key,val)=>{if(blockedStorage)throw Error('blocked');stored.set(key,val);}};
  const fetcher=async(url,options)=>{if(url==='/api/access'){accessRequests.push({url,method:options.method});return accessFetch?accessFetch():Response.json({authenticated:owner,publicReadOnly:!owner,canRefresh:true});}requests.push({url,method:options.method});if(url.startsWith('/api/admin/hy-credit'))return privateFetch?privateFetch(url,options):Response.json(personal);return Response.json(value);};
  const context=vm.createContext({getLanguage:()=>language,createHyCreditWidget,HY_CREDIT_LINK,document:doc,window:win,URL,Intl,Date,AbortSignal,AbortController,Response,fetch:fetcher,console});
  let source=fs.readFileSync(new URL('../web/rates-credit.js',import.meta.url),'utf8').replace(/^import .*;\r?\n/gm,'').replace(/^export /gm,'');
  source+='\nglobalThis.mountUi=mountRatesCredit;';vm.runInContext(source,context);
  const app=context.mountUi({document:doc,window:win,storage,fetcher,now:()=>clock});
  await settle(app.controller);
  if(owner)await settle(app.privateController);
  return {app,main,doc,requests,accessRequests,stored,timers,changeLanguage(next){language=next;for(const callback of events['pcr-language-change']||[])callback();},emit(name,detail){for(const callback of events[name]||[])callback({detail});},advance(ms){clock+=ms;},card:id=>walk(app.root,node=>node.dataset.ratesCredit===id)};
}

test('section mounts above the market sticky sentinel with real dates and distinct yield/spread units',async()=>{
  const f=await fixture();assert.deepEqual(f.main.children.map(node=>node.id),['rates-credit-panel','market-sentinel','market-overview','pcr-summary']);assert.equal(f.app.details.open,true);
  assert.match(f.app.root.textContent,/Rates & Credit Conditions/);assert.match(f.card('us2y').textContent,/4\.50%/);assert.match(f.card('us10y2y').textContent,/-25\.0 bp/);
  assert.match(f.card('us2y').textContent,/2026-11-25/);assert.match(f.doc.getElementById('rates-credit-more').textContent,/vs 2026-11-18/);
  assert.match(f.card('us2y').textContent,/-3\.0 bp/);assert.match(f.card('us2y').textContent,/\+8\.0 bp/);
  assert.deepEqual(f.requests,[{url:'/api/rates-credit',method:'GET'}]);assert.equal(f.timers.size,0);
  const link=walk(f.card('hy_oas'),node=>node.tagName==='A'&&node.href==='https://fred.stlouisfed.org/series/BAMLH0A0HYM2');assert(link);assert.equal(link.rel,'noopener noreferrer');
});

test('fold preference and language changes preserve observations without fetching or resetting the fold',async()=>{
  const f=await fixture({saved:'closed'});assert.equal(f.app.details.open,false);f.changeLanguage('zh');
  assert.match(f.app.root.textContent,/利率与信用环境/);assert.match(f.app.root.textContent,/当日变化/);assert.match(f.app.root.textContent,/5日变化/);assert.equal(f.app.details.open,false);
  assert.match(f.card('us2y').textContent,/4\.50%/);assert.match(f.card('us2y').textContent,/2026-11-25/);assert.equal(f.requests.length,1);
  f.app.details.open=true;f.app.details.emit('toggle');assert.equal(f.stored.get('pcr-dashboard:rates-credit:expanded:v1'),'open');f.changeLanguage('en');assert.equal(f.app.details.open,true);
});

test('missing government comparisons stay blank while high yield is an independent provider frame',async()=>{
  const value=payload();value.items[0].change5dBp=null;value.items[0].comparison5dDate=null;
  const f=await fixture({value});assert.match(f.doc.getElementById('rates-credit-more').textContent,/Insufficient comparison history/);assert.match(f.card('us2y').textContent,/—/);
  assert(walk(f.card('hy_oas'),node=>node.tagName==='IFRAME'));assert.match(f.card('hy_oas').textContent,/TradingView/);assert(!f.card('hy_oas').textContent.includes('Data Date'));assert(!f.card('hy_oas').textContent.includes('Comparison unavailable'));assert(!f.card('hy_oas').textContent.includes('0.0 bp'));assert.equal(f.app.controller.state.payload.items.find(item=>item.id==='hy_oas').value,null);
});

test('provider frames survive Treasury rerenders and chart loading is an explicit independent action',async()=>{
  const f=await fixture(),quoteHost=f.doc.getElementById('hy-credit-quote'),chartHost=f.doc.getElementById('hy-credit-chart'),chartDetails=f.doc.getElementById('hy-credit-chart-details'),quote=quoteHost.children[0];
  assert.equal(chartDetails.open,false);assert.equal(chartDetails.hidden,true);assert.equal(chartHost.children.length,0);
  await f.app.load(false);assert.equal(quoteHost.children[0],quote);f.emit('pcr-access-change',{canRefresh:false});assert.equal(quoteHost.children[0],quote);
  const ownRequests=f.requests.length;f.doc.getElementById('hy-credit-open').emit('click');assert.equal(chartDetails.open,true);assert.equal(chartDetails.hidden,false);assert.equal(chartHost.children.length,1);assert.equal(quoteHost.children[0],quote);assert.equal(f.requests.length,ownRequests);
  f.changeLanguage('zh');assert.equal(chartDetails.open,true);assert.match(quoteHost.children[0].src,/locale=zh_CN/);
  chartDetails.open=false;chartDetails.emit('toggle');assert.equal(chartHost.children.length,0);assert.equal(chartDetails.hidden,true);
  f.app.details.open=false;f.app.details.emit('toggle');assert.equal(quoteHost.children.length,0);f.changeLanguage('en');assert.equal(quoteHost.children.length,0);assert.equal(f.requests.length,ownRequests);
});

test('compact details retain comparison dates, query time and methodology without requesting data',async()=>{
  const f=await fixture(),more=f.doc.getElementById('rates-credit-more');assert.equal(more.open,false);
  assert(!f.card('us2y').textContent.includes('2026-11-18'));assert(!f.card('us2y').textContent.includes('Checked'));
  assert(!f.app.root.textContent.includes('Daily observations · A reference for the funding environment'));
  const before=JSON.stringify(f.app.controller.state.payload);more.open=true;more.emit('toggle');
  assert.match(more.textContent,/vs 2026-11-24/);assert.match(more.textContent,/vs 2026-11-18/);assert.match(more.textContent,/Checked11\/27,? 15:00 ET/);assert.match(more.textContent,/not a 5-day average/);
  f.changeLanguage('zh');assert.equal(more.open,true);assert.match(more.textContent,/比较日期 2026-11-18/);assert.match(more.textContent,/不是5日平均/);
  assert.equal(f.requests.length,1);assert.equal(JSON.stringify(f.app.controller.state.payload),before);
});

test('blocked optional storage leaves the details and bilingual controls usable',async()=>{
  const f=await fixture({blockedStorage:true});assert.equal(f.app.details.open,true);f.app.details.open=false;assert.doesNotThrow(()=>f.app.details.emit('toggle'));f.changeLanguage('zh');assert.match(f.app.root.textContent,/利率与信用环境/);
  f.emit('pcr-access-change',{canRefresh:false});assert.equal(f.doc.getElementById('rates-credit-refresh').disabled,true);
  await f.app.controller.load(true);assert.equal(f.requests.length,1);
  f.emit('pcr-data-refresh');await settle(f.app.controller);assert.equal(f.requests.length,2);assert.equal(f.requests.at(-1).method,'GET');
});

test('personal HY requests require positive owner access and never populate the public controller',async()=>{
  const f=await fixture();assert.equal(f.accessRequests.length,1);assert(!f.requests.some(row=>row.url.startsWith('/api/admin/')));
  f.emit('pcr-access-change',{authenticated:true,publicReadOnly:false,canRefresh:true});await settle(f.app.privateController);
  assert.match(f.card('hy_oas').textContent,/3\.77%/);assert.match(f.card('hy_oas').textContent,/0\.0 bp/);assert.match(f.card('hy_oas').textContent,/\+25\.0 bp/);
  assert.match(f.card('hy_oas').textContent,/2026-11-26/);assert(!walk(f.card('hy_oas'),node=>node.tagName==='IFRAME'));
  assert(!f.doc.getElementById('hy-credit-quote-frame'));assert.equal(f.app.controller.state.payload.items.find(item=>item.id==='hy_oas').value,null);
  assert.deepEqual(f.requests.at(-1),{url:'/api/admin/hy-credit',method:'GET'});
  f.changeLanguage('zh');assert.match(f.card('hy_oas').textContent,/前5期变化/);assert.match(f.doc.getElementById('rates-credit-more').textContent,/个人/);
  f.emit('pcr-access-change',{authenticated:false,publicReadOnly:true,canRefresh:true});assert.equal(f.app.privateController.state.payload,null);assert(!f.app.root.textContent.includes('3.77%'));assert(walk(f.card('hy_oas'),node=>node.tagName==='IFRAME'));
  const before=f.requests.length;await f.app.privateController.load(true);assert.equal(f.requests.length,before);
});

test('owner refresh explicitly checks both independent sources and private failure retains its own original date',async()=>{
  let fail=false;const f=await fixture({owner:true,privateFetch:async()=>{if(fail)throw Error('offline');return Response.json(privatePayload());}});
  assert.match(f.card('hy_oas').textContent,/3\.77%/);assert.equal(f.requests.filter(row=>row.method==='POST').length,0);
  fail=true;await f.app.load(true);assert.match(f.card('hy_oas').textContent,/3\.77%/);assert.match(f.card('hy_oas').textContent,/2026-11-26/);assert.match(f.card('hy_oas').textContent,/Retained observation/);
  assert.deepEqual(f.requests.filter(row=>row.method==='POST'),[{url:'/api/rates-credit/refresh',method:'POST'},{url:'/api/admin/hy-credit/refresh',method:'POST'}]);
  assert.match(f.doc.getElementById('rates-credit-status').textContent,/personal high-yield/);
});

test('logout invalidates in-flight personal responses, including a later owner session',async()=>{
  let pendingResolve;const pending=new Promise(resolve=>pendingResolve=resolve);let calls=0;
  const c=createAdminHyCreditController({fetcher:async()=>{calls++;if(calls===1)return pending;const next=privatePayload();next.item.value=3.51;return Response.json(next);}});
  c.setAccess({authenticated:true,publicReadOnly:false});assert.equal(c.state.busy,true);c.clear();assert.equal(c.state.payload,null);
  c.setAccess({authenticated:true,publicReadOnly:false});await settle(c);assert.equal(c.state.payload.item.value,3.51);
  pendingResolve(Response.json(privatePayload()));await new Promise(resolve=>setImmediate(resolve));assert.equal(c.state.payload.item.value,3.51);
});

test('private auth rejection clears the card and cannot retain previously loaded personal numbers',async()=>{
  let forbidden=false;const f=await fixture({owner:true,privateFetch:async()=>forbidden?Response.json({error:'AUTH_REQUIRED'},{status:401}):Response.json(privatePayload())});
  assert.match(f.card('hy_oas').textContent,/3\.77%/);forbidden=true;await f.app.privateController.load();assert.equal(f.app.privateController.state.authorized,false);assert.equal(f.app.privateController.state.payload,null);
  assert(!f.app.root.textContent.includes('3.77%'));assert(walk(f.card('hy_oas'),node=>node.tagName==='IFRAME'));
});

test('private normalization rejects public payloads and invalid dates without manufacturing comparisons',()=>{
  assert.equal(normalizeAdminHyCredit(payload()),null);const p=privatePayload();p.item.date='2026-02-30';const result=normalizeAdminHyCredit(p);assert.equal(result.item.value,null);assert.equal(result.item.change5dBp,null);
  const p2=privatePayload();p2.item.change5dBp=null;p2.item.comparison5dDate=null;assert.equal(normalizeAdminHyCredit(p2).item.change5dBp,null);
});

test('a delayed access JSON response cannot override a later logout event',async()=>{
  let completeJson;const body=new Promise(resolve=>completeJson=resolve);
  const f=await fixture({accessFetch:async()=>({ok:true,json:()=>body})});
  f.emit('pcr-access-change',{authenticated:false,publicReadOnly:true,canRefresh:true});
  completeJson({authenticated:true,publicReadOnly:false,canRefresh:true});await new Promise(resolve=>setImmediate(resolve));
  assert.equal(f.app.privateController.state.authorized,false);assert.equal(f.app.privateController.state.payload,null);assert(!f.requests.some(row=>row.url.startsWith('/api/admin/')));
});
