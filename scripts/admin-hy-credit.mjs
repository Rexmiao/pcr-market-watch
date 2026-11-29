// Fixed FRED observations are archived privately. Public projection is enabled
// explicitly by this deployment; raw CSV, database and run diagnostics stay private.
import {randomUUID} from 'node:crypto';
import {createHyCreditArchive} from './admin-hy-archive.mjs';
export const ADMIN_HY_SOURCE='https://fred.stlouisfed.org/series/BAMLH0A0HYM2';
const PATH='/api/admin/hy-credit',SERIES='BAMLH0A0HYM2',COOLDOWN_MS=30000,MAX_BYTES=524288;
const date=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+'T00:00:00Z'))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
const rounded=value=>Math.round((value+Number.EPSILON)*1e6)/1e6;
export const HY_DAILY_TIME='18:00',HY_DAILY_ZONE='America/New_York';
const clockParts=value=>Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:HY_DAILY_ZONE,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(value)).filter(p=>p.type!=='literal').map(p=>[p.type,p.value]));
export function hyQueryDate(value){const p=clockParts(value);return `${p.year}-${p.month}-${p.day}`;}
export function hyDailyAt(day){const target=Date.parse(day+'T18:00:00Z');let guess=target;for(let n=0;n<4;n++){const p=clockParts(guess);guess+=target-Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`);}return guess;}
const nextDay=day=>new Date(Date.parse(day+'T00:00:00Z')+86400000).toISOString().slice(0,10);
const json=(value,status=200,headers={})=>Response.json(value,{status,headers:{'cache-control':'private, no-store','pragma':'no-cache','vary':'Cookie, Authorization, X-PCR-Authorization','x-content-type-options':'nosniff','referrer-policy':'no-referrer',...headers}});

export function parseAdminHyCsv(text,{through}={}){
  if(typeof text!=='string'||Buffer.byteLength(text)>MAX_BYTES)throw Error('HY_INVALID_CSV');
  const lines=text.replace(/^\uFEFF/,'').trim().split(/\r?\n/),header=lines.shift()?.trim();
  if(!['observation_date,'+SERIES,'DATE,'+SERIES].includes(header))throw Error('HY_INVALID_CSV');
  const seen=new Set(),rows=[];
  for(const line of lines){
    if(!line.trim())continue;
    const columns=line.split(',');if(columns.length!==2)throw Error('HY_INVALID_CSV');
    const [day,raw]=columns.map(value=>value.trim());
    if(!date(day)||seen.has(day)||through&&day>through)throw Error('HY_INVALID_CSV');seen.add(day);
    if(raw===''||raw==='.')continue; // Source explicitly has no published observation.
    if(!/^\d+(?:\.\d+)?$/.test(raw))throw Error('HY_INVALID_CSV');
    const value=Number(raw);if(!Number.isFinite(value)||value<0||value>100)throw Error('HY_INVALID_CSV');
    rows.push({date:day,value});
  }
  if(!rows.length||rows.length>366)throw Error('HY_INVALID_CSV');
  return rows.sort((a,b)=>a.date.localeCompare(b.date));
}

function emptyItem(){return {id:'hy_oas',value:null,date:null,change1dBp:null,change5dBp:null,comparison1dDate:null,comparison5dDate:null,checkedAt:null,stale:false,source:'ICE BofA via FRED',sourceUrl:ADMIN_HY_SOURCE,status:'unavailable'};}
function observationItem(rows,checkedAt){
  const latest=rows.at(-1),prior=rows.at(-2),fifth=rows.at(-6);
  return {...emptyItem(),value:latest.value,date:latest.date,change1dBp:prior?rounded((latest.value-prior.value)*100):null,change5dBp:fifth?rounded((latest.value-fifth.value)*100):null,comparison1dDate:prior?.date||null,comparison5dDate:fifth?.date||null,checkedAt,status:'available'};
}
async function boundedText(response){
  if(!response.ok||Number(response.headers.get('content-length')||0)>MAX_BYTES)throw Error('HY_SOURCE_FAILED');
  if(!response.body)throw Error('HY_SOURCE_FAILED');
  const reader=response.body.getReader(),chunks=[];let bytes=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>MAX_BYTES){await reader.cancel();throw Error('HY_SOURCE_FAILED');}chunks.push(value);}}
  finally{reader.releaseLock();}
  return Buffer.concat(chunks).toString('utf8');
}

export function createAdminHyCreditHandler({fetcher=(...args)=>fetch(...args),now=()=>Date.now(),allowedOrigins=[],database,automatic=false,publicDisplay=false}={}){
  const archive=createHyCreditArchive(database);
  let item=emptyItem(),lastAttempt=null,pending=null,lastRefresh='not_checked',lastError=null,init=null,state=null;
  async function initialize(){
    if(init)return init;
    init=(async()=>{state=await archive.state()||{monitoringSince:new Date(now()).toISOString(),lastRun:null,attemptDate:null,attempts:0,autoAttemptDate:null,autoAttempts:0,lastAutoRun:null};const latest=await archive.latest();if(latest){item={...latest.item};lastRefresh='restored';}if(state.lastRun?.status==='failed'){item={...item,stale:item.value!==null};lastRefresh='failed';lastError=state.lastRun.error;}})();
    try{return await init;}catch(e){init=null;throw e;}
  }
  const payload=(refreshStatus=lastRefresh)=>({schemaVersion:1,private:true,frequency:'daily',unit:'percent',item:{...item},refreshStatus,retryAfterSeconds:lastAttempt===null?0:Math.max(0,Math.ceil((lastAttempt+COOLDOWN_MS-now())/1000)),error:lastError});
  async function capture(mode){
    lastAttempt=now();const startedAt=new Date(now()).toISOString(),queryDate=hyQueryDate(now());let snapshot=null,error=null;
    try{
      const start=new Date(queryDate+'T00:00:00Z');start.setUTCDate(start.getUTCDate()-180);
      const source=new URL('https://fred.stlouisfed.org/graph/fredgraph.csv');source.searchParams.set('id',SERIES);source.searchParams.set('cosd',start.toISOString().slice(0,10));source.searchParams.set('coed',queryDate);
      const response=await fetcher(source.href,{headers:{accept:'text/csv'},redirect:'error',signal:AbortSignal.timeout(15000)});
      const rows=parseAdminHyCsv(await boundedText(response),{through:queryDate}),at=new Date(now()).toISOString();
      snapshot={captureId:randomUUID(),queryDate,capturedAt:at,mode,firstSeenAt:at,item:observationItem(rows,at),rows};
    }catch{error='HY_REFRESH_FAILED';}
    const completedAt=new Date(now()).toISOString(),run={runId:randomUUID(),queryDate,mode,startedAt,completedAt,status:snapshot?'success':'failed',error};
    const automaticRun=['bootstrap','scheduled','catch_up'].includes(mode);
    const nextState={...state,lastRun:run,attemptDate:queryDate,attempts:(state.attemptDate===queryDate?state.attempts:0)+1,...(automaticRun?{autoAttemptDate:queryDate,autoAttempts:(state.autoAttemptDate===queryDate?state.autoAttempts:0)+1,lastAutoRun:run}:{}),updatedAt:completedAt};
    try{await archive.save({snapshot,run,state:nextState});state=nextState;}catch{snapshot=null;error='HY_ARCHIVE_SAVE_FAILED';}
    if(snapshot){item={...snapshot.item};lastRefresh='updated';lastError=null;}
    else{item={...item,stale:item.value!==null};lastRefresh='failed';lastError=error;}
    return {captured:!!snapshot,status:snapshot?'success':'failed'};
  }
  async function refresh(mode='manual'){
    await initialize();if(pending)return pending;
    if(lastAttempt!==null&&now()<lastAttempt+COOLDOWN_MS)return {captured:false,status:'cooldown'};
    pending=capture(mode);try{return await pending;}finally{pending=null;}
  }
  async function daily(){
    await initialize();const today=hyQueryDate(now()),records=await archive.index(),todaySaved=records.some(row=>row.queryDate===today&&Date.parse(row.lastCapturedAt)>=hyDailyAt(today)),last=state.lastRun,attempts=state.autoAttemptDate===today?state.autoAttempts:0;
    const next=now()<hyDailyAt(today)?hyDailyAt(today):todaySaved||attempts>=3?hyDailyAt(nextDay(today)):last?Math.max(now(),Date.parse(last.completedAt)+900000):now();
    return {schemaVersion:1,private:true,enabled:automatic,timeZone:HY_DAILY_ZONE,scheduledTime:HY_DAILY_TIME,nextRunAt:automatic?new Date(next).toISOString():null,status:pending?'running':!automatic?'disabled':last?.status==='failed'?'failed':todaySaved?'success':'waiting',running:!!pending,lastRun:last,monitoringSince:state.monitoringSince,snapshotCount:records.reduce((n,r)=>n+r.snapshotCount,0),archiveDays:records.length};
  }
  async function runDaily({startup=false}={}){
    await initialize();if(!automatic)return {captured:false,status:'disabled'};
    const today=hyQueryDate(now()),records=await archive.index(),last=state.lastRun;
    if(records.some(row=>row.queryDate===today&&Date.parse(row.lastCapturedAt)>=hyDailyAt(today)))return {captured:false,status:'already_saved'};
    if(state.autoAttemptDate===today&&state.autoAttempts>=3)return {captured:false,status:'attempt_limit'};
    if(last&&now()<Date.parse(last.completedAt)+900000)return {captured:false,status:'retry_wait'};
    if(startup&&records.length===0)return refresh('bootstrap');
    const latestDue=now()>=hyDailyAt(today)?today:new Date(Date.parse(today+'T00:00:00Z')-86400000).toISOString().slice(0,10);
    if(startup&&(records[0]?.queryDate<latestDue||records[0]?.queryDate===latestDue&&Date.parse(records[0].lastCapturedAt)<hyDailyAt(latestDue)))return refresh('catch_up');
    if(now()<hyDailyAt(today))return {captured:false,status:'not_due'};
    return refresh(startup?'catch_up':'scheduled');
  }
  const projectDaily=value=>({schemaVersion:1,private:false,enabled:value.enabled,timeZone:value.timeZone,scheduledTime:value.scheduledTime,nextRunAt:value.nextRunAt,status:value.status,running:value.running});
  const projection=value=>({...value,private:false,...(value.daily?{daily:projectDaily(value.daily)}:{})});
  const validRoutes=new Set([PATH,PATH+'/refresh',PATH+'/history',PATH+'/history/index',PATH+'/daily']),publicPath='/api/hy-credit';
  const handler=async function handleAdminHyCredit(request,{authenticated=false}={}){
    const url=new URL(request.url),isPublic=url.pathname===publicPath||url.pathname.startsWith(publicPath+'/'),route=isPublic?PATH+url.pathname.slice(publicPath.length):url.pathname;
    if(!validRoutes.has(route))return null;
    if(isPublic?!publicDisplay:authenticated!==true)return json({error:isPublic?'PUBLIC_DISPLAY_DISABLED':'AUTH_REQUIRED'},isPublic?403:401);
    const historyRoute=route===PATH+'/history',keys=[...url.searchParams.keys()];
    if(historyRoute?(keys.length!==1||keys[0]!=='date'||url.searchParams.getAll('date').length!==1||!date(url.searchParams.get('date'))):keys.length)return json({error:'INVALID_PARAMS'},400);
    const refreshRoute=route===PATH+'/refresh';if(request.method!==(refreshRoute?'POST':'GET'))return json({error:'METHOD_NOT_ALLOWED'},405,{allow:refreshRoute?'POST':'GET'});
    const origin=request.headers.get('origin');if(origin&&!allowedOrigins.includes(origin)||request.headers.get('sec-fetch-site')==='cross-site')return json({error:'ORIGIN_DENIED'},403);
    try{await initialize();}catch{return json({error:'HY_STORAGE_UNAVAILABLE'},503);}
    if(route===PATH+'/history/index'){const rows=await archive.index();const value={schemaVersion:1,private:true,dates:rows.map(r=>r.queryDate),items:rows,count:rows.length,daily:await daily()};return json(isPublic?projection(value):value);}
    if(historyRoute){const stored=await archive.forDate(url.searchParams.get('date')),snapshot=stored?{...(!isPublic?{captureId:stored.captureId,mode:stored.mode}:{}),queryDate:stored.queryDate,capturedAt:stored.capturedAt,firstSeenAt:stored.firstSeenAt,item:stored.item}:null;return json({schemaVersion:1,private:!isPublic,available:!!snapshot,selection:'query_date',queryDate:url.searchParams.get('date'),snapshot});}
    if(route===PATH+'/daily'){const value=await daily();return json(isPublic?{schemaVersion:1,private:false,enabled:value.enabled,timeZone:value.timeZone,scheduledTime:value.scheduledTime,nextRunAt:value.nextRunAt,status:value.running?'running':value.lastRun?.status||'waiting',running:value.running}:value);}
    if(!refreshRoute)return json(isPublic?projection(payload()):payload());
    if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type')||''))return json({error:'INVALID_BODY'},400);
    if(Number(request.headers.get('content-length')||0)>512)return json({error:'BODY_TOO_LARGE'},413);
    try{const raw=await request.text();if(Buffer.byteLength(raw)>512)return json({error:'BODY_TOO_LARGE'},413);const body=JSON.parse(raw);if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length)throw Error();}catch{return json({error:'INVALID_BODY'},400);}
    const result=await refresh(isPublic?'public_refresh':'manual'),value={...payload(result.status==='cooldown'?'cooldown':lastRefresh),daily:await daily()};return json(isPublic?projection(value):value,result.status==='cooldown'?429:200,result.status==='cooldown'?{'retry-after':String(value.retryAfterSeconds)}:{});
  };
  return Object.assign(handler,{initialize,runDaily,refresh,daily,waitForIdle:()=>pending||Promise.resolve()});
}
