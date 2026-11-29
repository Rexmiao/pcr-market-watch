// Daily Treasury observations. Reads never query a provider; refresh is explicit.
const TREASURY_SOURCE='https://home.treasury.gov/resource-center/data-chart-center/interest-rates/TextView?type=daily_treasury_yield_curve';
const HY_SOURCE='https://fred.stlouisfed.org/series/BAMLH0A0HYM2';
const FED_CSV='https://www.federalreserve.gov/datadownload/Output.aspx?rel=H15&series=bf17364827e38702b42a58cf8eaa3f78&lastobs=&from=&to=&filetype=csv&label=include&layout=seriescolumn&type=package';
const FRED_CSV='https://fred.stlouisfed.org/graph/fredgraph.csv?id=DGS2%2CDGS10';
const SOURCES=Object.freeze({treasury:{id:'treasury',name:'U.S. Department of the Treasury',url:TREASURY_SOURCE},
  federal_reserve:{id:'federal_reserve',name:'Federal Reserve H.15',url:'https://www.federalreserve.gov/releases/h15/'},
  fred:{id:'fred',name:'Federal Reserve H.15 via FRED',url:'https://fred.stlouisfed.org/graph/?id=DGS2,DGS10'}});
const TIMEOUT=8000,TREASURY_TIMEOUT=3000,OVERALL_TIMEOUT=24000,MAX_BYTES=4*1024*1024,COOLDOWN=30000;
const RATE_IDS=['us2y','us10y','us10y2y'];
const sourceUrl=year=>'https://home.treasury.gov/resource-center-data-chart-center/interest-rates/pages/xml?data=daily_treasury_yield_curve&field_tdr_date_value='+year;
const json=(body,status=200,headers={})=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff',...headers}});

function validDate(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const stamp=new Date(value+'T12:00:00Z');return Number.isFinite(stamp.valueOf())&&stamp.toISOString().slice(0,10)===value;
}
function sessionDate(at){
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(at)).map(part=>[part.type,part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}
function field(properties,name){
  const match=new RegExp('<(?:[A-Za-z_][\\w.-]*:)?'+name+'\\b([^>]*?)(?:\\/\\s*>|>([\\s\\S]*?)<\\/(?:[A-Za-z_][\\w.-]*:)?'+name+'\\s*>)','i').exec(properties);
  if(!match||/\b(?:m:)?null\s*=\s*["']true["']/i.test(match[1]))return null;
  return (match[2]||'').trim();
}
function rate(value){
  if(typeof value!=='string'||!/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value))return null;
  const numeric=Number(value);return Number.isFinite(numeric)&&Math.abs(numeric)<=1000?numeric:null;
}

export function parseTreasuryXml(xml,{year,maxDate,allowEmpty=false}={}){
  if(typeof xml!=='string'||new TextEncoder().encode(xml).length>MAX_BYTES||/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error('INVALID_TREASURY_SOURCE');
  const records=new Map();
  for(const match of xml.matchAll(/<(?:[A-Za-z_][\w.-]*:)?properties\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z_][\w.-]*:)?properties\s*>/gi)){
    const properties=match[1],rawDate=field(properties,'NEW_DATE');
    if(!rawDate||!/^\d{4}-\d{2}-\d{2}(?:T00:00:00(?:Z|[-+]00:00)?)?$/.test(rawDate))throw Error('INVALID_TREASURY_DATE');
    const date=rawDate.slice(0,10);
    if(!validDate(date))throw Error('INVALID_TREASURY_DATE');
    if(Number.isInteger(year)&&Number(date.slice(0,4))!==year)throw Error('TREASURY_YEAR_MISMATCH');
    if(maxDate&&date>maxDate)continue;
    // Source-dated missing fields remain observations with null values. They
    // must not silently turn a five-session comparison into a longer window.
    const row={date,us2y:rate(field(properties,'BC_2YEAR')),us10y:rate(field(properties,'BC_10YEAR'))};
    const prior=records.get(date);
    if(prior&&(prior.us2y!==row.us2y||prior.us10y!==row.us10y))throw Error('CONFLICTING_TREASURY_DATE');
    records.set(date,row);
    if(records.size>370)throw Error('TOO_MANY_TREASURY_OBSERVATIONS');
  }
  if(!records.size&&!(allowEmpty&&/<(?:[A-Za-z_][\w.-]*:)?feed\b[^>]*(?:\/>|>[\s\S]*<\/(?:[A-Za-z_][\w.-]*:)?feed\s*>)/i.test(xml)))throw Error('NO_TREASURY_OBSERVATIONS');
  return [...records.values()].sort((a,b)=>a.date.localeCompare(b.date));
}

function csvRows(text){
  if(typeof text!=='string'||new TextEncoder().encode(text).length>MAX_BYTES)throw Error('INVALID_RATE_CSV');
  const rows=[];let cells=[],cell='',quoted=false,closed=false;
  for(let i=0;i<text.length;i++){
    const character=text[i];
    if(quoted){if(character==='"'){if(text[i+1]==='"'){cell+='"';i++;}else{quoted=false;closed=true;}}else cell+=character;continue;}
    if(character==='"'){if(cell||closed)throw Error('INVALID_RATE_CSV');quoted=true;continue;}
    if(character===','||character==='\n'||character==='\r'){
      cells.push(cell);cell='';closed=false;
      if(character!==','){if(character==='\r'&&text[i+1]==='\n')i++;if(cells.some(value=>value!==''))rows.push(cells);cells=[];}
      if(cells.length>100||rows.length>30000)throw Error('RATE_CSV_TOO_LARGE');
      continue;
    }
    if(closed&&character!==' '&&character!=='\t')throw Error('INVALID_RATE_CSV');
    if(!closed)cell+=character;
  }
  if(quoted)throw Error('INVALID_RATE_CSV');
  cells.push(cell);if(cells.some(value=>value!==''))rows.push(cells);
  return rows;
}

// Both official CSVs contain empty/ND rows for dates with no publication.
// Omit only all-missing pairs, recording those exact dates as source gaps;
// single-leg missing dates remain so comparisons cannot silently skip them.
export function parseRatesCsv(text,{sourceId,maxDate,minDate}={}){
  if(!['federal_reserve','fred'].includes(sourceId))throw Error('INVALID_RATE_SOURCE');
  const parsed=csvRows(text.replace(/^\uFEFF/,''));
  const names=sourceId==='fred'?['DGS2','DGS10']:['RIFLGFCY02_N.B','RIFLGFCY10_N.B'];
  for(let i=0;i<parsed.length;i++){
    const cells=parsed[i],key=sourceId==='fred'?'observation_date':'Time Period';
    if(cells[0]!==key)continue;
    if(cells.filter(value=>value===names[0]).length!==1||cells.filter(value=>value===names[1]).length!==1)throw Error('INVALID_RATE_CSV_SERIES');
    const indices=names.map(name=>cells.indexOf(name)),records=new Map(),omitted=[];
    if(sourceId==='federal_reserve'){
      const units=parsed.slice(0,i).find(row=>row[0]==='Unit:');
      if(!units||!indices.every(index=>units[index]==='Percent:_Per_Year'))throw Error('INVALID_RATE_CSV_UNITS');
    }
    for(const row of parsed.slice(i+1)){
      if(row.length!==cells.length||!validDate(row[0]))throw Error('INVALID_RATE_CSV_DATE');
      const date=row[0];if((maxDate&&date>maxDate)||(minDate&&date<minDate))continue;
      const values=indices.map(index=>row[index].trim());
      const missing=values.map(value=>['','ND','NA','N/A','.'].includes(value));
      if(missing.every(Boolean)){omitted.push(date);continue;}
      const numeric=values.map((value,index)=>missing[index]?null:rate(value));
      if(numeric.some((value,index)=>value===null&&!missing[index]))throw Error('INVALID_RATE_CSV_VALUE');
      const record={date,us2y:numeric[0],us10y:numeric[1]},prior=records.get(date);
      if(prior&&(prior.us2y!==record.us2y||prior.us10y!==record.us10y))throw Error('CONFLICTING_RATE_CSV_DATE');
      if(omitted.includes(date))throw Error('CONFLICTING_RATE_CSV_DATE');
      records.set(date,record);
    }
    if(omitted.some(date=>records.has(date)))throw Error('CONFLICTING_RATE_CSV_DATE');
    if(!records.size)throw Error('NO_RATE_CSV_OBSERVATIONS');
    return {rows:[...records.values()].sort((a,b)=>a.date.localeCompare(b.date)),omittedAllMissingDates:[...new Set(omitted)].sort()};
  }
  throw Error('INVALID_RATE_CSV_HEADER');
}

function permissionItem(){
  return {id:'hy_oas',value:null,date:null,change1dBp:null,change5dBp:null,comparison1dDate:null,comparison5dDate:null,
    unit:'percentage_points',changeUnit:'bp',comparisonBasis:'published_observation',checkedAt:null,lastAttemptAt:null,
    source:'ICE BofA via FRED',sourceUrl:HY_SOURCE,stale:false,status:'permission_required',error:null,
    unavailableReason:'PUBLIC_REDISTRIBUTION_PERMISSION_REQUIRED',
    coverage:{availableObservations:0,requiredFor5d:6,comparison1dAvailable:false,comparison5dAvailable:false}};
}
const rowValue=(row,id)=>!row?null:id==='us10y2y'?(Number.isFinite(row.us2y)&&Number.isFinite(row.us10y)?row.us10y-row.us2y:null):row[id];
const rounded=value=>Number.isFinite(value)?Math.round((value+Number.EPSILON)*1e8)/1e8:null;

export function buildRatesCreditItems(rows,{checkedAt=null,lastAttemptAt=null,stale=false,sourceId='treasury',omittedAllMissingDates=[]}={}){
  const source=SOURCES[sourceId];if(!source)throw Error('INVALID_RATE_SOURCE');
  const ordered=[...rows].sort((a,b)=>a.date.localeCompare(b.date));
  const latest=ordered.at(-1),previous=ordered.at(-2),fifth=ordered.at(-6),latestSix=ordered.slice(-6);
  return [...RATE_IDS.map(id=>{
    const value=rowValue(latest,id),base1=rowValue(previous,id),base5=rowValue(fifth,id);
    const finite=Number.isFinite(value),oneAvailable=finite&&Number.isFinite(base1),fiveAvailable=finite&&ordered.length>=6&&latestSix.every(row=>Number.isFinite(rowValue(row,id)));
    return {id,value:finite?rounded(value):null,date:latest?.date||null,
      change1dBp:oneAvailable?rounded((value-base1)*100):null,
      change5dBp:fiveAvailable?rounded((value-base5)*100):null,
      comparison1dDate:previous?.date||null,comparison5dDate:fifth?.date||null,
      unit:id==='us10y2y'?'percentage_points':'percent',changeUnit:'bp',comparisonBasis:'published_observation',
      checkedAt,lastAttemptAt,source:source.name,sourceName:source.name,sourceId:source.id,sourceUrl:source.url,
      ...(id==='us10y2y'?{components:['us10y','us2y'],sameDateComponents:true}:{}),
      stale:Boolean(stale),status:finite?(stale?'retained':'available'):'unavailable',error:finite?null:'MISSING_TREASURY_VALUE',
      coverage:{availableObservations:ordered.filter(row=>Number.isFinite(rowValue(row,id))).length,requiredFor5d:6,
        omittedAllMissingDates:[...omittedAllMissingDates],omittedAllMissingCount:omittedAllMissingDates.length,
        omittedDateReason:omittedAllMissingDates.length?'SOURCE_NO_PUBLICATION_BOTH_MATURITIES':null,
        comparison1dAvailable:oneAvailable,comparison5dAvailable:fiveAvailable,
        comparison1dReason:oneAvailable?null:!previous?'INSUFFICIENT_OBSERVATIONS':'MISSING_COMPARISON_VALUE',
        comparison5dReason:fiveAvailable?null:ordered.length<6?'INSUFFICIENT_OBSERVATIONS':'INCOMPLETE_COMPARISON_WINDOW'}};
  }),permissionItem()];
}

async function readBounded(response){
  const length=response.headers.get('content-length');
  if(length!==null&&(!/^\d+$/.test(length)||Number(length)>MAX_BYTES))throw Error('TREASURY_RESPONSE_TOO_LARGE');
  if(!response.body){const value=await response.text();if(new TextEncoder().encode(value).length>MAX_BYTES)throw Error('TREASURY_RESPONSE_TOO_LARGE');return value;}
  const reader=response.body.getReader(),decoder=new TextDecoder();let total=0,text='';
  try{for(;;){const {value,done}=await reader.read();if(done)break;total+=value.byteLength;if(total>MAX_BYTES)throw Error('TREASURY_RESPONSE_TOO_LARGE');text+=decoder.decode(value,{stream:true});}return text+decoder.decode();}
  catch(error){await reader.cancel().catch(()=>{});throw error;}
  finally{reader.releaseLock();}
}

export function createRatesCreditHandler({fetcher=(...args)=>fetch(...args),now=()=>Date.now()}={}){
  let saved=null,active=null,lastAttempt=null,lastError=null,sourceAttempts=[];
  const stamp=()=>new Date(now()).toISOString();
  function body(extras={}){
    const items=saved?saved.items.map(item=>({...item,...(item.id==='hy_oas'?{}:lastError?{stale:true,status:Number.isFinite(item.value)?'retained':'unavailable',lastAttemptAt:new Date(lastAttempt).toISOString(),error:lastError}:{})})):
      buildRatesCreditItems([],{lastAttemptAt:lastAttempt===null?null:new Date(lastAttempt).toISOString()});
    const available=items.filter(item=>Number.isFinite(item.value)).length;
    return {schemaVersion:1,provider:(saved?.items[0]?.source||SOURCES.treasury.name)+'; ICE BofA source link only',frequency:'daily',intraday:false,
      status:available?'partial':'unavailable',checkedAt:saved?.checkedAt||null,lastAttemptAt:lastAttempt===null?null:new Date(lastAttempt).toISOString(),
      items,availableCount:available,totalCount:4,permissionRequiredCount:1,
      comparisonBasis:'published_observation',cached:true,error:lastError,sourceAttempts:sourceAttempts.map(attempt=>({...attempt})),
      notice:'Daily published observations, not live quotes. Basis-point changes use source dates, not calendar-day averages. ICE BofA data require permission for public redistribution.',...extras};
  }
  async function fetchText(url,timeout,deadline,accept){
    const remaining=deadline-Date.now();if(remaining<=0)throw Error('RATE_SOURCE_DEADLINE');
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),Math.min(timeout,remaining));
    try{
      const response=await fetcher(url,{headers:{accept,'user-agent':'Mozilla/5.0'},signal:controller.signal,redirect:'error'});
      if(!response.ok)throw Error('TREASURY_SOURCE_UNAVAILABLE');
      return await readBounded(response);
    }finally{clearTimeout(timer);}
  }
  async function yearRows(year,maxDate,deadline){return parseTreasuryXml(await fetchText(sourceUrl(year),TREASURY_TIMEOUT,deadline,'application/atom+xml, application/xml, text/xml'),{year,maxDate,allowEmpty:true});}
  async function readSource(sourceId,today,deadline){
    if(sourceId==='treasury'){
      const year=Number(today.slice(0,4));let rows=await yearRows(year,today,deadline);
      if(rows.length<6)rows=[...await yearRows(year-1,today,deadline),...rows].sort((a,b)=>a.date.localeCompare(b.date));
      return {rows,omittedAllMissingDates:[]};
    }
    const minDate=new Date(Date.parse(today+'T12:00:00Z')-120*86400000).toISOString().slice(0,10);
    return parseRatesCsv(await fetchText(sourceId==='federal_reserve'?FED_CSV:FRED_CSV,TIMEOUT,deadline,'text/csv, application/csv'),{sourceId,maxDate:today,minDate});
  }
  async function refresh(){
    lastAttempt=now();const attemptedAt=stamp(),today=sessionDate(now()),deadline=Date.now()+OVERALL_TIMEOUT;sourceAttempts=[];
    try{
      let selected=null;
      for(const sourceId of ['treasury',...(today<'2027-03-31'?['federal_reserve']:[]),'fred']){
        try{
          const {rows,omittedAllMissingDates}=await readSource(sourceId,today,deadline);
          const checkedAt=stamp(),items=buildRatesCreditItems(rows,{checkedAt,lastAttemptAt:attemptedAt,sourceId,omittedAllMissingDates});
          if(!items.slice(0,3).some(item=>Number.isFinite(item.value)))throw Error('NO_USABLE_TREASURY_VALUES');
          sourceAttempts.push({sourceId,status:'available'});selected={checkedAt,items};break;
        }catch{sourceAttempts.push({sourceId,status:'failed',code:'RATE_SOURCE_UNAVAILABLE'});}
      }
      if(!selected)throw Error('NO_USABLE_TREASURY_VALUES');
      saved=selected;lastError=null;
    }catch{lastError='TREASURY_REFRESH_FAILED';}
    return body({cached:false,refreshStatus:lastError?'failed':'checked',retryAfterSeconds:COOLDOWN/1000});
  }
  return async request=>{
    const url=new URL(request.url);
    if(!['/api/rates-credit','/api/rates-credit/refresh'].includes(url.pathname))return null;
    const origin=request.headers.get('origin');
    if(origin&&origin!==url.origin)return json({error:'SAME_ORIGIN_REQUIRED'},403);
    const force=url.pathname.endsWith('/refresh');
    if(request.method!==(force?'POST':'GET'))return json({error:'METHOD_NOT_ALLOWED'},405,{allow:force?'POST':'GET'});
    if([...url.searchParams].length)return json({error:'FIXED_SOURCE_NO_QUERY_PARAMETERS'},400);
    // A normal read remains cache-only even while a refresh is in flight.
    if(!force)return json(body({refreshStatus:active?'refreshing':saved?'cached':'not_checked'}));
    if(active)return json({...await active,coalesced:true});
    const elapsed=lastAttempt===null?Infinity:now()-lastAttempt;
    if(elapsed<COOLDOWN)return json(body({refreshStatus:'cooldown',retryAfterSeconds:Math.ceil((COOLDOWN-elapsed)/1000)}));
    active=refresh();try{return json(await active);}finally{active=null;}
  };
}

const ratesCreditHandler=createRatesCreditHandler();
export async function handleRatesCreditApi(request,env,ctx){return ratesCreditHandler(request);}
export const ratesCreditTesting={sessionDate,sourceUrl,readBounded,MAX_BYTES,COOLDOWN,TIMEOUT,TREASURY_TIMEOUT,OVERALL_TIMEOUT,FED_CSV,FRED_CSV,SOURCES};
