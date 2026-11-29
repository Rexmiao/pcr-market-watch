import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {normalizeRatesCredit,ratesCreditNumber,createRatesCreditController,normalizeAdminHyCredit,createAdminHyCreditController,createHyHistoryController,normalizeHyHistory} from '../web/rates-credit.js';
import {createHyCreditWidget,HY_CREDIT_LINK} from '../web/hy-credit-widget.js';

const payload=()=>({status:'partial',checkedAt:'2026-11-27T20:00:00Z',items:[
  {id:'us2y',value:4.5,date:'2026-11-25',change1dBp:-3,change5dBp:8,comparison1dDate:'2026-11-24',comparison5dDate:'2026-11-18',checkedAt:'2026-11-27T20:00:00Z'},
  {id:'us10y',value:4.25,date:'2026-11-25',change1dBp:2,change5dBp:-1,comparison1dDate:'2026-11-24',comparison5dDate:'2026-11-18',checkedAt:'2026-11-27T20:00:00Z'},
  {id:'us10y2y',value:-.25,date:'2026-11-25',change1dBp:5,change5dBp:-9,comparison1dDate:'2026-11-24',comparison5dDate:'2026-11-18',checkedAt:'2026-11-27T20:00:00Z'},
  {id:'hy_oas',status:'permission_required',sourceUrl:'https://fred.stlouisfed.org/series/BAMLH0A0HYM2'},
]});
const privatePayload=()=>({schemaVersion:1,private:false,frequency:'daily',unit:'percent',item:{id:'hy_oas',status:'available',value:3.77,date:'2026-11-26',change1dBp:0,change5dBp:25,comparison1dDate:'2026-11-25',comparison5dDate:'2026-11-19',checkedAt:'2026-11-29T12:00:00Z',sourceUrl:'https://fred.stlouisfed.org/series/BAMLH0A0HYM2'},refreshStatus:'available',error:null});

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
  const fetcher=async(url,options)=>{if(url==='/api/access'){accessRequests.push({url,method:options.method});return accessFetch?accessFetch():Response.json({authenticated:owner,publicReadOnly:!owner,canRefresh:true});}requests.push({url,method:options.method});if(url.startsWith('/api/hy-credit'))return privateFetch?privateFetch(url,options):Response.json(personal);return Response.json(value);};
  const context=vm.createContext({getLanguage:()=>language,createHyCreditWidget,HY_CREDIT_LINK,document:doc,window:win,URL,Intl,Date,AbortSignal,AbortController,Response,fetch:fetcher,console});
  let source=fs.readFileSync(new URL('../web/rates-credit.js',import.meta.url),'utf8').replace(/^import .*;\r?\n/gm,'').replace(/^export /gm,'');
  source+='\nglobalThis.mountUi=mountRatesCredit;';vm.runInContext(source,context);
  const app=context.mountUi({document:doc,window:win,storage,fetcher,now:()=>clock});
  await settle(app.controller);await settle(app.hyController);
  if(owner)await settle(app.privateController);
  return {app,main,doc,requests,accessRequests,stored,timers,changeLanguage(next){language=next;for(const callback of events['pcr-language-change']||[])callback();},emit(name,detail){for(const callback of events[name]||[])callback({detail});},advance(ms){clock+=ms;},card:id=>walk(app.root,node=>node.dataset.ratesCredit===id)};
}


test('all visitors see four native cards, with exact dates/units and no provider frame',async()=>{
 const f=await fixture();assert.deepEqual(f.main.children.map(x=>x.id),['rates-credit-panel','market-sentinel','market-overview','pcr-summary']);
 assert.match(f.card('us2y').textContent,/4\.50%/);assert.match(f.card('us10y2y').textContent,/-25\.0 bp/);assert.match(f.card('hy_oas').textContent,/3\.77%/);assert.match(f.card('hy_oas').textContent,/\+25\.0 bp/);assert.match(f.card('hy_oas').textContent,/2026-11-26/);
 assert(!f.card('hy_oas').textContent.includes('Retained observation'));assert(!f.card('us10y').textContent.includes('Retained observation'));assert(!walk(f.app.root,n=>n.tagName==='IFRAME'));assert.deepEqual(f.requests,[{url:'/api/rates-credit',method:'GET'},{url:'/api/hy-credit',method:'GET'}]);assert.equal(f.accessRequests.length,0);assert(!f.requests.some(x=>x.url.startsWith('/api/admin/')));
 assert.equal(f.doc.getElementById('hy-credit-history').open,false);assert.equal(f.timers.size,0);
});
test('language, theme and folding preserve numeric observations without fetching',async()=>{
 const f=await fixture({saved:'closed'}),before=f.requests.length;f.changeLanguage('zh');assert.equal(f.app.details.open,false);assert.match(f.card('hy_oas').textContent,/前5期变化/);assert.match(f.doc.getElementById('hy-credit-history').textContent,/高收益债历史/);f.app.details.open=true;f.app.details.emit('toggle');assert.equal(f.requests.length,before);
 f.changeLanguage('en');assert.match(f.app.root.textContent,/Rates & Credit Conditions/);assert.match(f.card('hy_oas').textContent,/3\.77%/);
});
test('public refresh checks independent sources; failures retain dates and do not create zero values',async()=>{
 let fail=false;const f=await fixture({privateFetch:async()=>{if(fail)throw Error();return Response.json(privatePayload());}});fail=true;await f.app.load(true);assert.match(f.card('hy_oas').textContent,/3\.77%/);assert.match(f.card('hy_oas').textContent,/2026-11-26/);assert.match(f.card('hy_oas').textContent,/Retained observation/);
 assert.deepEqual(f.requests.filter(x=>x.method==='POST'),[{url:'/api/rates-credit/refresh',method:'POST'},{url:'/api/hy-credit/refresh',method:'POST'}]);
 const data=privatePayload();data.item.value=null;data.item.date=null;data.item.change1dBp=null;data.item.change5dBp=null;const empty=await fixture({personal:data});assert.match(empty.card('hy_oas').textContent,/—/);assert(!empty.card('hy_oas').textContent.includes('0.0 bp'));
});
test('anonymous refresh capability remains independent from settings edits',async()=>{
 const f=await fixture();f.emit('pcr-access-change',{authenticated:false,publicReadOnly:true,canRefresh:true});assert.match(f.card('hy_oas').textContent,/3\.77%/);f.emit('pcr-access-change',{authenticated:false,publicReadOnly:true,canRefresh:false});assert.equal(f.doc.getElementById('rates-credit-refresh').disabled,true);
});
test('history reads archive dates and old snapshots without a source refresh or private endpoint',async()=>{
 const calls=[],c=createHyHistoryController({fetcher:async(url)=>{calls.push(url);return Response.json(url.endsWith('/daily')?{schemaVersion:1,private:false,enabled:true,nextRunAt:'2026-11-29T23:00:00Z',status:'ready'}:url.endsWith('/index')?{schemaVersion:1,private:false,items:[{queryDate:'2026-11-29'},{queryDate:'2026-11-28'}],daily:{enabled:true,nextRunAt:'2026-11-29T23:00:00Z',lastRun:null}}:{schemaVersion:1,private:false,queryDate:'2026-11-28',snapshot:{queryDate:'2026-11-28',capturedAt:'2026-11-28T23:00:00Z',item:{...privatePayload().item,value:3.5,date:'2026-11-25',change5dBp:12}}});}});
 await c.read();assert.deepEqual(c.state.index.dates,['2026-11-29','2026-11-28']);await c.read('2026-11-28');assert.equal(c.state.payload.snapshot.item.value,3.5);assert.equal(c.state.payload.snapshot.item.date,'2026-11-25');assert.equal(c.state.payload.snapshot.queriedAt,'2026-11-28T23:00:00Z');assert(calls.every(x=>x.startsWith('/api/hy-credit/')&&!x.includes('refresh')));
});
test('a history date race and page teardown cannot restore a stale snapshot',async()=>{
 let release;const c=createHyHistoryController({fetcher:async()=>new Promise(resolve=>release=resolve)});const pending=c.read('2026-11-28');c.clear();release(Response.json({schemaVersion:1,private:false,queryDate:'2026-11-28',snapshot:{queryDate:'2026-11-28',capturedAt:'2026-11-28T23:00:00Z',item:privatePayload().item}}));await pending;assert.equal(c.state.payload,null);
});
test('missing or malformed history does not substitute the latest value for a selected date',()=>{
 assert.equal(normalizeHyHistory({schemaVersion:1,private:false,queryDate:'2026-02-30'}),null);
 const v=normalizeHyHistory({schemaVersion:1,private:false,queryDate:'2026-11-20',snapshot:null});assert.equal(v.snapshot,null);
});
