// One shared quote-only collector, independent of visitors and chart reads.
// Observations are append-only; missing historical minutes are never fabricated.
import {randomUUID,createHash} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
import {normalizeGammaObservation} from '../worker/option-structure.js';
import {INTRADAY_SYMBOLS,INTRADAY_ZONE,INTRADAY_UNITS,INTRADAY_CALENDAR,validIntradayDate,intradayEpoch,intradayDay,intradayMinuteBucket,intradayClock,intradaySession,nextIntradayRun,intradayCount,computeIntradayMetrics,computeIntradayInterval,combineIntradayPCR,intradayScopeSignature,intradayExpectedBuckets,intradayGapRanges} from '../worker/intraday-model.js';

export const INTRADAY_ARCHIVE_LIMITS=Object.freeze({minGapMs:1000,leaseMs:120000,maxPayloadBytes:300000,maxCompressedBytes:128000,maxDatabaseBytes:480*1024*1024,backupLimitBytes:512*1024*1024,reserveBytes:4*1024*1024});
const CODES=new Set(['NOT_CONFIGURED','AUTH_REQUIRED','AUTH_FAILED','NO_PERMISSION','CREDENTIALS_UNAVAILABLE','TIMEOUT','RATE_LIMITED','NO_DATA','INVALID_RESPONSE','INCOMPLETE_RESPONSE','UNSUPPORTED_PROVIDER','PROVIDER_UNAVAILABLE','RESPONSE_TOO_LARGE','PROVIDER_FILTER_LIMIT','PAYLOAD_LIMIT','SOURCE_TIME_INVALID','BUCKET_EXPIRED','LEASE_LOST','STORAGE_LIMIT','STORAGE_UNAVAILABLE','BACKOFF']);
const STOP_CODES=new Set(['NOT_CONFIGURED','AUTH_REQUIRED','AUTH_FAILED','NO_PERMISSION','CREDENTIALS_UNAVAILABLE','RATE_LIMITED']);
const code=error=>CODES.has(error?.code)?error.code:'PROVIDER_UNAVAILABLE';
const iso=value=>new Date(intradayEpoch(value)).toISOString();
const safeInstant=value=>typeof value==='string'&&Number.isFinite(Date.parse(value));
const rows=result=>Array.isArray(result?.results)?result.results:[];
const changes=result=>result?.meta?.changes??0;
const fail=value=>Object.assign(new Error(value),{code:value});

function encode(payload){
  const raw=Buffer.from(JSON.stringify(payload)),compressed=gzipSync(raw);
  if(raw.length>INTRADAY_ARCHIVE_LIMITS.maxPayloadBytes||compressed.length>INTRADAY_ARCHIVE_LIMITS.maxCompressedBytes)throw fail('PAYLOAD_LIMIT');
  return {payload:compressed.toString('base64'),bytes:raw.length,compressedBytes:compressed.length};
}
function decode(row){
  if(!Number.isSafeInteger(row.payload_bytes)||row.payload_bytes<1||row.payload_bytes>INTRADAY_ARCHIVE_LIMITS.maxPayloadBytes||!Number.isSafeInteger(row.compressed_bytes)||row.compressed_bytes<1||row.compressed_bytes>INTRADAY_ARCHIVE_LIMITS.maxCompressedBytes||typeof row.payload_gzip_base64!=='string'||row.payload_gzip_base64.length>Math.ceil(INTRADAY_ARCHIVE_LIMITS.maxCompressedBytes/3)*4)throw fail('INVALID_RESPONSE');
  const compressed=Buffer.from(row.payload_gzip_base64,'base64');
  if(compressed.length!==row.compressed_bytes||compressed.toString('base64')!==row.payload_gzip_base64)throw fail('INVALID_RESPONSE');
  const raw=gunzipSync(compressed,{maxOutputLength:INTRADAY_ARCHIVE_LIMITS.maxPayloadBytes});
  if(raw.length!==row.payload_bytes)throw fail('INVALID_RESPONSE');
  const value=JSON.parse(raw.toString('utf8'));
  if(value.minuteBucket!==row.minute_bucket||value.symbol!==row.symbol)throw fail('INVALID_RESPONSE');
  return value;
}
async function state(database){return await database.prepare('SELECT * FROM intraday_capture_state WHERE id=?').bind('collector').first();}
async function storageUsage(database){
  const [pages,size]=await Promise.all([database.prepare('PRAGMA page_count').first(),database.prepare('PRAGMA page_size').first()]);
  const count=pages?.page_count,pageSize=size?.page_size;
  if(!Number.isSafeInteger(count)||!Number.isSafeInteger(pageSize)||count<0||pageSize<=0)throw fail('STORAGE_UNAVAILABLE');
  return count*pageSize;
}
function checkedObservation(value,symbol,requested,received){
  if(value?.provider!=='moomoo_webapi'||value.symbol!==symbol||value.providerSymbol!==(symbol==='SPX'?'US..SPX':'US.SPY')||(value.indexOptionType??null)!==(symbol==='SPX'?1002:null)||!safeInstant(value.checkedAt)||!value.data||typeof value.data!=='object'||Array.isArray(value.data))throw fail('INVALID_RESPONSE');
  const time=Date.parse(value.checkedAt);
  if(time<requested-1000||time>received+30000||intradayDay(time)!==intradayDay(requested))throw fail('SOURCE_TIME_INVALID');
  return value;
}
function normalizeStats(value,date){
  if(!Array.isArray(value.data.items)||!value.data.items.length||value.data.items.length>512||value.coverageComplete!==true)throw fail(value.coverageComplete===false?'INCOMPLETE_RESPONSE':'NO_DATA');
  const seen=new Set(),normalized=value.data.items.map(row=>{
    const expiry=row?.strike_date,callVolume=intradayCount(row?.call_volume),putVolume=intradayCount(row?.put_volume);
    if(!validIntradayDate(expiry)||seen.has(expiry)||callVolume===null&&row.call_volume!==null||putVolume===null&&row.put_volume!==null)throw fail('INVALID_RESPONSE');
    seen.add(expiry);
    // The per-expiry endpoint does not disclose OI. No same-day or synthesized OI.
    return {expiry,callVolume,putVolume,callOi:null,putOi:null};
  }).sort((a,b)=>a.expiry.localeCompare(b.expiry));
  const productCodes=Array.isArray(value.productCodes)?value.productCodes:[],actualProducts=Array.isArray(value.actualProducts)?value.actualProducts:[];
  if(productCodes.length>8||productCodes.some(item=>typeof item!=='string'||item.length>16)||actualProducts.length>512)throw fail('INVALID_RESPONSE');
  const excludedProducts=value.excludedProducts??[];
  if(!Array.isArray(excludedProducts)||excludedProducts.length>512||excludedProducts.some(row=>!validIntradayDate(row?.strike_date)||(row.product_code===null?row.reason!=='product_identity_unavailable':typeof row.product_code!=='string'||!/^[A-Z0-9.]{1,16}$/.test(row.product_code)||row.reason!=='outside_declared_standard_scope')))throw fail('INVALID_RESPONSE');
  return {rows:normalized,checkedAt:iso(value.checkedAt),sourceUpdatedAt:null,coverageComplete:true,volumeCoverageComplete:value.volumeCoverageComplete??null,productCodes:[...productCodes].sort(),actualProducts:structuredClone(actualProducts),excludedProducts:structuredClone(excludedProducts),productCoverageDisclosed:value.productCoverageDisclosed===true,coverageBasis:'returned_provider_expiration_statistics; not certified whole-market coverage',standardFilter:value.standardFilter??null};
}
function emptySample(symbol,clock,requestedAt){return {schemaVersion:1,minuteBucket:clock.minuteBucket,requestedAt,receivedAt:requestedAt,symbol,provider:'moomoo_webapi',providerSymbol:symbol==='SPX'?'US..SPX':'US.SPY',indexOptionType:symbol==='SPX'?1002:null,status:'unavailable',errorCode:null,stats:null,statsRequestedAt:null,gamma:null,gammaRequestedAt:null,gammaCheckedAt:null,gammaSourceUpdatedAt:null,actualExpiries:[],metrics:{all:null,zeroDte:null},interval:{seconds:null,callVolume:null,putVolume:null,pcr:null,status:'error',scope:'all'},intervalZeroDte:{seconds:null,callVolume:null,putVolume:null,pcr:null,status:'error',scope:'zeroDte'},gexState:'missing',units:INTRADAY_UNITS,scope:'0dte',oiSettlementDate:null};}
async function predecessor(database,date,symbol,bucket){const row=await database.prepare('SELECT * FROM intraday_minute_samples WHERE observation_date=? AND symbol=? AND minute_bucket<? ORDER BY minute_bucket DESC LIMIT 1').bind(date,symbol,bucket).first();return row?decode(row):null;}
async function dayRows(database,date,symbol){
  // The local SQLite bridge bounds each response to 2 MB. Size-aware pages
  // preserve complete days without allowing a large GEX day to break its GET.
  const maximum=await database.prepare('SELECT MAX(compressed_bytes) AS largest FROM intraday_minute_samples WHERE observation_date=? AND (?=? OR symbol=?)').bind(date,symbol,'combined',symbol).first();
  const pageSize=Math.max(1,Math.min(128,Math.floor(1400000/((maximum?.largest||128000)*4/3+1500)))),result=[];
  for(let offset=0;offset<1000;offset+=pageSize){
    const page=rows(await database.prepare('SELECT * FROM intraday_minute_samples WHERE observation_date=? AND (?=? OR symbol=?) ORDER BY minute_bucket,symbol LIMIT ? OFFSET ?').bind(date,symbol,'combined',symbol,pageSize,offset).all());
    result.push(...page);if(page.length<pageSize)return result;
  }
  throw fail('INVALID_RESPONSE');
}
async function persistSamples(database,clock,samples,completedAt){
  const prepared=samples.map(sample=>{
    let packed;try{packed=encode(sample);}catch(error){if(code(error)!=='PAYLOAD_LIMIT')throw error;sample.gamma=null;sample.gammaCheckedAt=null;sample.gammaSourceUpdatedAt=null;sample.gexState='missing';sample.status=sample.stats?'partial':'unavailable';sample.errorCode='PAYLOAD_LIMIT';packed=encode(sample);}
    return database.prepare('INSERT OR IGNORE INTO intraday_minute_samples(minute_bucket,observation_date,symbol,requested_at,received_at,status,error_code,payload_gzip_base64,payload_bytes,compressed_bytes) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(sample.minuteBucket,clock.date,sample.symbol,sample.requestedAt,sample.receivedAt,sample.status,sample.errorCode,packed.payload,packed.bytes,packed.compressedBytes);
  });
  prepared.push(database.prepare('UPDATE intraday_minute_slots SET status=?,completed_at=? WHERE minute_bucket=?').bind('complete',completedAt,clock.minuteBucket));
  await database.batch(prepared);
}
function retryDelay(error){if(code(error)==='RATE_LIMITED'){const seconds=Number(error?.retryAfterSeconds);return Math.max(60000,Number.isFinite(seconds)&&seconds>0?Math.min(seconds,86400)*1000:60000);}return 15*60000;}

export async function runIntradayCapture({database,webApiClient,now=()=>new Date(),mode='scheduled',sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
  if(!database?.prepare||!database?.batch||!['scheduled','manual'].includes(mode)||typeof now!=='function'||typeof sleep!=='function')throw Error('INVALID_CAPTURE_OPTIONS');
  const started=intradayEpoch(now()),clock=intradayClock(started),requestedAt=iso(started);
  if(!clock.marketOpen)return {status:clock.calendarVerified?'market_closed':'calendar_unverified',date:clock.date,minuteBucket:clock.minuteBucket,nextRunAt:nextIntradayRun(started),calendar:INTRADAY_CALENDAR};
  // Scheduler checks and visitor refreshes of a completed minute are read-only.
  // Recheck after acquiring the lease as well, to close cross-process races.
  const already=await database.prepare('SELECT status FROM intraday_minute_slots WHERE minute_bucket=?').bind(clock.minuteBucket).first();
  if(already?.status==='complete')return {status:'already_captured',date:clock.date,minuteBucket:clock.minuteBucket};
  const priorState=await state(database);
  if(priorState?.backoff_until>started)return {status:'backoff',date:clock.date,minuteBucket:clock.minuteBucket,backoffUntil:iso(priorState.backoff_until),errorCode:CODES.has(priorState.backoff_code)?priorState.backoff_code:'BACKOFF'};
  const bytes=await storageUsage(database);
  if(bytes+INTRADAY_ARCHIVE_LIMITS.reserveBytes>INTRADAY_ARCHIVE_LIMITS.maxDatabaseBytes)return {status:'storage_limit',errorCode:'STORAGE_LIMIT',date:clock.date,minuteBucket:clock.minuteBucket,databaseBytes:bytes,archiveLimitBytes:INTRADAY_ARCHIVE_LIMITS.maxDatabaseBytes,backupLimitBytes:INTRADAY_ARCHIVE_LIMITS.backupLimitBytes};
  await database.prepare('INSERT OR IGNORE INTO intraday_capture_state(id,started_at,updated_at) VALUES(?,?,?)').bind('collector',requestedAt,requestedAt).run();
  const token=randomUUID(),acquired=await database.prepare('UPDATE intraday_capture_state SET lease_token=?,lease_until=?,updated_at=? WHERE id=? AND lease_until<=?').bind(token,started+INTRADAY_ARCHIVE_LIMITS.leaseMs,requestedAt,'collector',started).run();
  if(changes(acquired)!==1)return {status:'busy',date:clock.date,minuteBucket:clock.minuteBucket};
  let stopped=null;
  const samples=[];
  async function renew(){const time=intradayEpoch(now()),result=await database.prepare('UPDATE intraday_capture_state SET lease_until=?,updated_at=? WHERE id=? AND lease_token=? AND lease_until>?').bind(time+INTRADAY_ARCHIVE_LIMITS.leaseMs,iso(time),'collector',token,time).run();if(changes(result)!==1)throw fail('LEASE_LOST');}
  async function request(load){
    if(stopped)throw fail(stopped);
    const current=await state(database),time=intradayEpoch(now()),wait=Math.max(0,INTRADAY_ARCHIVE_LIMITS.minGapMs-(time-(current?.last_request_at||0)));
    if(wait)await sleep(wait);
    const at=intradayEpoch(now());
    if(intradayMinuteBucket(at)!==clock.minuteBucket)throw fail('BUCKET_EXPIRED');
    await renew();
    await database.prepare('UPDATE intraday_capture_state SET last_request_at=?,updated_at=? WHERE id=? AND lease_token=?').bind(at,iso(at),'collector',token).run();
    try{return {value:await load(),requested:at,received:intradayEpoch(now())};}
    catch(error){
      if(STOP_CODES.has(code(error))){stopped=code(error);const until=intradayEpoch(now())+retryDelay(error);await database.prepare('UPDATE intraday_capture_state SET backoff_until=?,backoff_code=?,updated_at=? WHERE id=? AND lease_token=?').bind(until,stopped,iso(now()),'collector',token).run();}
      throw error;
    }
  }
  try{
    const priorSlot=await database.prepare('SELECT status FROM intraday_minute_slots WHERE minute_bucket=?').bind(clock.minuteBucket).first();
    if(priorSlot?.status==='complete')return {status:'already_captured',date:clock.date,minuteBucket:clock.minuteBucket};
    await database.prepare('INSERT OR IGNORE INTO intraday_minute_slots(minute_bucket,observation_date,mode,status,requested_at) VALUES(?,?,?,?,?)').bind(clock.minuteBucket,clock.date,mode,'running',requestedAt).run();
    const currentState=await state(database);
    if(currentState.backoff_until>intradayEpoch(now()))stopped=CODES.has(currentState.backoff_code)?currentState.backoff_code:'BACKOFF';
    for(const symbol of INTRADAY_SYMBOLS){
      // A reclaimed lease can finish this current slot, never overwrite it.
      if(await database.prepare('SELECT symbol FROM intraday_minute_samples WHERE minute_bucket=? AND symbol=?').bind(clock.minuteBucket,symbol).first())continue;
      const sample=emptySample(symbol,clock,iso(now())),previous=await predecessor(database,clock.date,symbol,clock.minuteBucket);
      try{
        if(!webApiClient?.minuteStatistics||!webApiClient?.minuteGamma)throw fail('NOT_CONFIGURED');
        const result=await request(()=>{sample.statsRequestedAt=iso(now());return webApiClient.minuteStatistics(symbol);}),observation=checkedObservation(result.value,symbol,result.requested,result.received);
        sample.providerSymbol=observation.providerSymbol;sample.indexOptionType=observation.indexOptionType??null;
        sample.stats=normalizeStats(observation,clock.date);sample.metrics=computeIntradayMetrics(sample.stats,clock.date);sample.status=sample.metrics.all?'ok':'partial';
        if(sample.stats.rows.some(row=>row.expiry===clock.date)){
          sample.actualExpiries=[clock.date];
          try{
            const gammaResult=await request(()=>{sample.gammaRequestedAt=iso(now());return webApiClient.minuteGamma(symbol,{expiries:[clock.date]});}),gamma=checkedObservation(gammaResult.value,symbol,gammaResult.requested,gammaResult.received);
            sample.gamma=normalizeGammaObservation(gamma,[clock.date]);sample.gammaCheckedAt=sample.gamma.checkedAt;sample.gammaSourceUpdatedAt=sample.gamma.providerUpdatedAt;
            const sourceAt=sample.gammaSourceUpdatedAt?Date.parse(sample.gammaSourceUpdatedAt):null,priorAt=previous?.gammaSourceUpdatedAt?Date.parse(previous.gammaSourceUpdatedAt):null;
            sample.gexState=sourceAt===null?'source_unknown':intradayDay(sourceAt)!==clock.date||sourceAt>gammaResult.received+60000||priorAt!==null&&sourceAt<priorAt?'delayed':sample.gammaSourceUpdatedAt===previous?.gammaSourceUpdatedAt?'repeated_source':'fresh';
            sample.gamma.temporalStatus=sample.gexState;
            if(['delayed','source_unknown'].includes(sample.gexState)){sample.gamma.stale=true;sample.gamma.status='partial';sample.status='partial';}
            if(sample.gamma.status!=='current')sample.status='partial';
          }catch(error){sample.status='partial';sample.errorCode=code(error);}
        }
      }catch(error){sample.status='unavailable';sample.errorCode=code(error);}
      sample.receivedAt=iso(now());sample.interval=computeIntradayInterval(previous,sample);sample.intervalZeroDte=computeIntradayInterval(previous,sample,{scope:'zeroDte'});
      samples.push(sample);
    }
    await renew();
    const completedAt=iso(now());await persistSamples(database,clock,samples,completedAt);
    return {status:samples.length&&samples.every(sample=>sample.status==='ok')?'success':samples.some(sample=>sample.stats)?'partial':'unavailable',date:clock.date,minuteBucket:clock.minuteBucket,startedAt:currentState.started_at,completedAt,samples:samples.map(({symbol,status,errorCode})=>({symbol,status,errorCode})),backoffUntil:stopped?iso((await state(database)).backoff_until):null};
  }finally{await database.prepare('UPDATE intraday_capture_state SET lease_token=NULL,lease_until=0,updated_at=? WHERE id=? AND lease_token=?').bind(iso(now()),'collector',token).run();}
}

function summarySample(sample){
  const result={...sample,scopeSignature:'sha256:'+createHash('sha256').update(intradayScopeSignature(sample)).digest('hex'),gammaDetailAvailable:Boolean(sample.gamma)};
  if(sample.stats){const {rows,actualProducts,...metadata}=sample.stats;result.stats={...metadata,summaryOnly:true,expiryCount:rows?.length??0,actualProductCount:actualProducts?.length??0};}
  if(sample.gamma){const {items,profile,...metadata}=sample.gamma;result.gamma={...metadata,summaryOnly:true,itemCount:items?.length??0,profilePointCount:profile?.length??0};}
  return result;
}
export async function readIntradaySample({database,date,symbol,minuteBucket}={}){
  if(!validIntradayDate(date)||!INTRADAY_SYMBOLS.includes(symbol)||typeof minuteBucket!=='string'||!safeInstant(minuteBucket)||intradayMinuteBucket(minuteBucket)!==minuteBucket||intradayDay(minuteBucket)!==date)throw Error('INVALID_QUERY');
  const row=await database.prepare('SELECT * FROM intraday_minute_samples WHERE observation_date=? AND symbol=? AND minute_bucket=?').bind(date,symbol,minuteBucket).first();
  return {date,symbol,sample:row?decode(row):null};
}
export async function readIntradayDay({database,date,symbol,now=()=>new Date(),includeGamma=false}={}){
  if(!validIntradayDate(date)||!['SPY','SPX','combined'].includes(symbol))throw Error('INVALID_QUERY');
  const currentState=await state(database),session=intradaySession(date);
  let samples=(await dayRows(database,date,symbol)).map(decode);
  if(symbol==='combined'){
    const grouped=new Map();for(const sample of samples){if(!grouped.has(sample.minuteBucket))grouped.set(sample.minuteBucket,{});grouped.get(sample.minuteBucket)[sample.symbol]=sample;}
    samples=[...grouped].map(([minuteBucket,pair])=>({minuteBucket,symbol:'combined',scope:'0dte',metrics:{all:combineIntradayPCR(pair.SPY,pair.SPX),zeroDte:combineIntradayPCR(pair.SPY,pair.SPX,{scope:'zeroDte'})},gamma:null,units:INTRADAY_UNITS,status:pair.SPY&&pair.SPX&&combineIntradayPCR(pair.SPY,pair.SPX)?'ok':'unavailable',components:{SPY:pair.SPY?.status??'missing',SPX:pair.SPX?.status??'missing'},basis:'contract_count_sum; no combined GEX'}));
  }
  if(!includeGamma&&symbol!=='combined')samples=samples.map(summarySample);
  const expected=intradayExpectedBuckets(date,{startedAt:currentState?.started_at,now:now()}),observed=samples.map(sample=>sample.minuteBucket),gaps=intradayGapRanges(expected,observed),available=samples.filter(sample=>sample.metrics?.all).length;
  return {schemaVersion:1,date,symbol,scope:'0dte',timeZone:INTRADAY_ZONE,samples,startedAt:currentState?.started_at??null,calendar:INTRADAY_CALENDAR,coverage:{expectedSlots:expected.length,recordedSlots:samples.length,availableSlots:available,missingSlots:gaps.reduce((sum,gap)=>sum+gap.minutes,0),firstMinute:observed[0]??null,lastMinute:observed.at(-1)??null,calendarVerified:session.calendarVerified,sessionOpen:session.open,sessionClose:session.close},gaps,notice:'Query-time samples only. Missing minutes are not backfilled. OI is not a minute observation; model GEX changes do not prove new position flow.'};
}
export async function readIntradayDates({database}={}){
  const currentState=await state(database),result=await database.prepare('SELECT observation_date,COUNT(*) AS samples,MIN(minute_bucket) AS first_minute,MAX(minute_bucket) AS last_minute FROM intraday_minute_samples GROUP BY observation_date ORDER BY observation_date DESC LIMIT 4000').all();
  const dateDetails=rows(result).map(row=>({date:row.observation_date,samples:row.samples,firstMinute:row.first_minute,lastMinute:row.last_minute}));
  return {dates:dateDetails.map(row=>row.date),dateDetails,startedAt:currentState?.started_at??null,backfill:false};
}
export async function readIntradayStatus({database,now=()=>new Date()}={}){
  const instant=intradayEpoch(now()),currentState=await state(database),last=await database.prepare('SELECT * FROM intraday_minute_slots ORDER BY minute_bucket DESC LIMIT 1').first(),bytes=await storageUsage(database),clock=intradayClock(instant);
  const outcomes=last?rows(await database.prepare('SELECT symbol,status,error_code FROM intraday_minute_samples WHERE minute_bucket=? ORDER BY symbol').bind(last.minute_bucket).all()):[];
  const sourceStatus=outcomes.length===2&&outcomes.every(row=>row.status==='ok')?'success':outcomes.some(row=>row.status==='ok'||row.status==='partial')?'partial':'unavailable';
  return {enabled:true,startedAt:currentState?.started_at??null,running:Boolean(currentState?.lease_token&&currentState.lease_until>instant),lastRun:last?{minuteBucket:last.minute_bucket,date:last.observation_date,status:last.status,sourceStatus,errorCodes:[...new Set(outcomes.map(row=>row.error_code).filter(Boolean))],mode:last.mode,requestedAt:last.requested_at,completedAt:last.completed_at}:null,lastMinute:last?.minute_bucket??null,lastCompletedAt:last?.completed_at??null,nextRunAt:nextIntradayRun(instant),backoffUntil:currentState?.backoff_until>instant?iso(currentState.backoff_until):null,backoffCode:currentState?.backoff_until>instant?currentState.backoff_code:null,schedule:{frequencySeconds:60,timeZone:INTRADAY_ZONE,open:'09:30',close:clock.close,weekdaysOnly:true,scope:'0dte',symbols:[...INTRADAY_SYMBOLS],calendar:INTRADAY_CALENDAR},session:clock,databaseBytes:bytes,storageLimitBytes:INTRADAY_ARCHIVE_LIMITS.maxDatabaseBytes,backupLimitBytes:INTRADAY_ARCHIVE_LIMITS.backupLimitBytes,storageGuard:bytes+INTRADAY_ARCHIVE_LIMITS.reserveBytes>INTRADAY_ARCHIVE_LIMITS.maxDatabaseBytes?'paused':'ok',backfill:false};
}
