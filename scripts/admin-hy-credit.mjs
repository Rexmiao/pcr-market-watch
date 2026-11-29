// ICE's FRED series is for the owner's personal/internal use. Keep this handler
// outside the public worker and its durable/public caches. No observations are
// written to SQLite, exports, seeds or static assets.
export const ADMIN_HY_SOURCE='https://fred.stlouisfed.org/series/BAMLH0A0HYM2';
const PATH='/api/admin/hy-credit',SERIES='BAMLH0A0HYM2',COOLDOWN_MS=30000,MAX_BYTES=524288;
const date=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+'T00:00:00Z'))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
const rounded=value=>Math.round((value+Number.EPSILON)*1e6)/1e6;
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

export function createAdminHyCreditHandler({fetcher=(...args)=>fetch(...args),now=()=>Date.now(),allowedOrigins=[]}={}){
  let item=emptyItem(),lastAttempt=null,pending=null,lastRefresh='not_checked',lastError=null;
  const payload=(refreshStatus=lastRefresh)=>({schemaVersion:1,private:true,frequency:'daily',unit:'percent',item:{...item},refreshStatus,retryAfterSeconds:lastAttempt===null?0:Math.max(0,Math.ceil((lastAttempt+COOLDOWN_MS-now())/1000)),error:lastError});
  async function refresh(){
    lastAttempt=now();
    try{
      const through=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now()));
      const start=new Date(through+'T00:00:00Z');start.setUTCDate(start.getUTCDate()-180);
      const source=new URL('https://fred.stlouisfed.org/graph/fredgraph.csv');source.searchParams.set('id',SERIES);source.searchParams.set('cosd',start.toISOString().slice(0,10));source.searchParams.set('coed',through);
      const response=await fetcher(source.href,{headers:{accept:'text/csv'},redirect:'error',signal:AbortSignal.timeout(15000)});
      const rows=parseAdminHyCsv(await boundedText(response),{through});
      item=observationItem(rows,new Date(now()).toISOString());lastRefresh='updated';lastError=null;
    }catch{item={...item,stale:item.value!==null};lastRefresh='failed';lastError='HY_REFRESH_FAILED';}
  }
  return async function handleAdminHyCredit(request,{authenticated=false}={}){
    const url=new URL(request.url);if(![PATH,PATH+'/refresh'].includes(url.pathname))return null;
    // Caller authority is an explicit server-side argument, never a request
    // header, query flag, bearer/HF token, cookie or claimed user identity.
    if(authenticated!==true)return json({error:'AUTH_REQUIRED'},401);
    if([...url.searchParams].length)return json({error:'INVALID_PARAMS'},400);
    const refreshRoute=url.pathname===PATH+'/refresh';
    if(request.method!==(refreshRoute?'POST':'GET'))return json({error:'METHOD_NOT_ALLOWED'},405,{allow:refreshRoute?'POST':'GET'});
    const origin=request.headers.get('origin');
    if(origin&&!allowedOrigins.includes(origin)||request.headers.get('sec-fetch-site')==='cross-site')return json({error:'ORIGIN_DENIED'},403);
    if(!refreshRoute)return json(payload());
    if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type')||''))return json({error:'INVALID_BODY'},400);
    if(Number(request.headers.get('content-length')||0)>512)return json({error:'BODY_TOO_LARGE'},413);
    let raw;try{raw=await request.text();if(Buffer.byteLength(raw)>512)return json({error:'BODY_TOO_LARGE'},413);const body=JSON.parse(raw);if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length)throw Error();}catch{return json({error:'INVALID_BODY'},400);}
    if(pending){await pending;return json(payload());}
    if(lastAttempt!==null&&now()<lastAttempt+COOLDOWN_MS){const value=payload('cooldown');return json(value,429,{'retry-after':String(value.retryAfterSeconds)});}
    pending=refresh();try{await pending;return json(payload());}finally{pending=null;}
  };
}
