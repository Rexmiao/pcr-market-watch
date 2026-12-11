// Pure, browser-safe minute observation rules. Counts describe returned option
// products, never observed investor positioning or net capital inflows.
export const INTRADAY_ZONE='America/New_York';
export const INTRADAY_SYMBOLS=Object.freeze(['SPY','SPX']);
export const INTRADAY_UNITS='provider_gex_unspecified';
export const INTRADAY_CALENDAR=Object.freeze({source:'https://www.nyse.com/trade/hours-calendars',checkedAt:'2026-12-10',firstYear:2026,lastYear:2028,basis:'published_core_equity_session; excludes extended option sessions and unannounced closures'});
const HOLIDAYS=new Set([
  '2026-01-01','2026-01-19','2026-02-16','2026-04-03','2026-05-25','2026-06-19','2026-07-03','2026-09-07','2026-11-26','2026-12-25',
  '2027-01-01','2027-01-18','2027-02-15','2027-03-26','2027-05-31','2027-06-18','2027-07-05','2027-09-06','2027-11-25','2027-12-24',
  '2028-01-17','2028-02-21','2028-04-14','2028-05-29','2028-06-19','2028-07-04','2028-09-04','2028-11-23','2028-12-25'
]);
const EARLY_CLOSES=new Set(['2026-11-27','2026-12-24','2027-11-26','2028-07-03','2028-11-24']);
const formatter=new Intl.DateTimeFormat('en-CA',{timeZone:INTRADAY_ZONE,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export const validIntradayDate=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+'T12:00:00Z'))&&new Date(value+'T12:00:00Z').toISOString().slice(0,10)===value;
export function intradayEpoch(value){const result=value instanceof Date?value.valueOf():typeof value==='number'?value:Date.parse(value);if(!Number.isFinite(result))throw Error('INVALID_TIME');return result;}
export function intradayMinuteBucket(value){return new Date(Math.floor(intradayEpoch(value)/60000)*60000).toISOString();}
function localParts(value){return Object.fromEntries(formatter.formatToParts(new Date(intradayEpoch(value))).filter(part=>part.type!=='literal').map(part=>[part.type,part.value]));}
export function intradayDay(value){const p=localParts(value);return `${p.year}-${p.month}-${p.day}`;}
export function intradaySession(date){
  if(!validIntradayDate(date))throw Error('INVALID_DATE');
  const year=Number(date.slice(0,4)),calendarVerified=year>=2026&&year<=2028,weekday=new Date(date+'T12:00:00Z').getUTCDay();
  const tradingDay=calendarVerified&&![0,6].includes(weekday)&&!HOLIDAYS.has(date),closeMinute=EARLY_CLOSES.has(date)?780:960;
  return {date,timeZone:INTRADAY_ZONE,calendarVerified,tradingDay,openMinute:570,closeMinute,open:'09:30',close:closeMinute===780?'13:00':'16:00',earlyClose:tradingDay&&closeMinute===780,calendar:INTRADAY_CALENDAR};
}
export function intradayClock(value){const p=localParts(value),date=`${p.year}-${p.month}-${p.day}`,minute=Number(p.hour)*60+Number(p.minute),session=intradaySession(date);return {...session,minute,marketOpen:session.tradingDay&&minute>=session.openMinute&&minute<session.closeMinute,minuteBucket:intradayMinuteBucket(value)};}
export function intradaySessionInstant(date,minute){
  const target=Date.parse(date+'T00:00:00Z')+minute*60000;let guess=target;
  for(let i=0;i<4;i++){const p=localParts(guess);guess+=target-Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`);}
  return guess;
}
function nextDate(date){return new Date(Date.parse(date+'T12:00:00Z')+86400000).toISOString().slice(0,10);}
export function nextIntradayRun(value){
  const instant=intradayEpoch(value),clock=intradayClock(instant);
  if(!clock.calendarVerified)return null;
  if(clock.marketOpen&&Math.floor(instant/60000)*60000+60000<intradaySessionInstant(clock.date,clock.closeMinute))return new Date(Math.floor(instant/60000)*60000+60000).toISOString();
  let date=clock.date;
  if(clock.tradingDay&&clock.minute<clock.openMinute)return new Date(intradaySessionInstant(date,570)).toISOString();
  for(let count=0;count<370;count++){date=nextDate(date);const session=intradaySession(date);if(!session.calendarVerified)return null;if(session.tradingDay)return new Date(intradaySessionInstant(date,570)).toISOString();}
  return null;
}
export function intradayCount(value){if(typeof value==='string'&&!/^\d+$/.test(value))return null;const count=typeof value==='number'?value:typeof value==='string'?Number(value):NaN;return Number.isSafeInteger(count)&&count>=0?count:null;}
function totals(rows){let callVolume=0,putVolume=0;for(const row of rows){const call=intradayCount(row.callVolume),put=intradayCount(row.putVolume);if(call===null||put===null||!Number.isSafeInteger(callVolume+call)||!Number.isSafeInteger(putVolume+put))return null;callVolume+=call;putVolume+=put;}return {callVolume,putVolume,pcr:callVolume>0?putVolume/callVolume:null};}
export function computeIntradayMetrics(stats,date){
  const rows=Array.isArray(stats)?stats:stats?.rows;
  if(!validIntradayDate(date)||!Array.isArray(rows)||!rows.length||stats?.coverageComplete===false)return {all:null,zeroDte:null};
  const seen=new Set();for(const row of rows){if(!validIntradayDate(row?.expiry)||seen.has(row.expiry))return {all:null,zeroDte:null};seen.add(row.expiry);}
  const active=rows.filter(row=>row.expiry>=date),zero=active.filter(row=>row.expiry===date);
  return {all:active.length?totals(active):null,zeroDte:zero.length?totals(zero):null};
}
function canonical(value){if(Array.isArray(value))return value.map(canonical).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])]));return value;}
export function intradayScopeSignature(sample){const stats=sample?.stats;return JSON.stringify(canonical({provider:sample?.provider,providerSymbol:sample?.providerSymbol,indexOptionType:sample?.indexOptionType??null,expiries:stats?.rows?.map(row=>row.expiry),productCodes:stats?.productCodes,actualProducts:stats?.actualProducts,filter:stats?.standardFilter??null}));}
export function computeIntradayInterval(previous,current,{scope='all'}={}){
  if(!['all','zeroDte'].includes(scope))throw Error('INVALID_SCOPE');
  const empty=status=>({seconds:null,callVolume:null,putVolume:null,pcr:null,status,scope});
  if(!previous)return empty('first_sample');
  const previousBucket=Date.parse(previous.minuteBucket),currentBucket=Date.parse(current?.minuteBucket);
  const elapsed=Date.parse(current?.stats?.checkedAt)-Date.parse(previous?.stats?.checkedAt);
  if(!Number.isFinite(previousBucket)||!Number.isFinite(currentBucket)||currentBucket<=previousBucket)return empty('error');
  if(intradayDay(previousBucket)!==intradayDay(currentBucket))return empty('counter_reset');
  if(!previous?.stats||!current?.stats||previous.stats.coverageComplete!==true||current.stats.coverageComplete!==true||!previous.metrics?.[scope]||!current.metrics?.[scope])return empty('error');
  const disclosed=stats=>stats.productCoverageDisclosed===true&&Array.isArray(stats.productCodes)&&stats.productCodes.length>0&&Array.isArray(stats.actualProducts)&&stats.actualProducts.length>0&&stats.actualProducts.every(row=>validIntradayDate(row?.strike_date)&&typeof row.product_code==='string'&&stats.productCodes.includes(row.product_code));
  if(!disclosed(previous.stats)||!disclosed(current.stats))return empty('source_unknown');
  if(intradayScopeSignature(previous)!==intradayScopeSignature(current))return empty('scope_changed');
  const a=previous.metrics[scope],b=current.metrics[scope],callVolume=b.callVolume-a.callVolume,putVolume=b.putVolume-a.putVolume;
  if(callVolume<0||putVolume<0)return empty('counter_reset');
  if(!Number.isFinite(elapsed)||elapsed<=0)return empty('error');
  const result={seconds:elapsed/1000,callVolume,putVolume,pcr:callVolume>0?putVolume/callVolume:null,status:callVolume>0?'ok':'zero_calls',scope};
  // Preserve a real multi-minute observation interval, visibly marked as a gap.
  if(currentBucket-previousBucket!==60000||elapsed<30000||elapsed>90000)result.status='gap';
  return result;
}
export function combineIntradayPCR(spy,spx,{scope='all'}={}){
  if(!spy||!spx||spy.symbol!=='SPY'||spx.symbol!=='SPX'||spy.minuteBucket!==spx.minuteBucket||spy.stats?.coverageComplete!==true||spx.stats?.coverageComplete!==true)return null;
  const a=spy.metrics?.[scope],b=spx.metrics?.[scope];if(!a||!b)return null;
  const callVolume=a.callVolume+b.callVolume,putVolume=a.putVolume+b.putVolume;
  if(!Number.isSafeInteger(callVolume)||!Number.isSafeInteger(putVolume))return null;
  return {callVolume,putVolume,pcr:callVolume>0?putVolume/callVolume:null,basis:'contract_count_sum',productCoverageDisclosed:spy.stats.productCoverageDisclosed===true&&spx.stats.productCoverageDisclosed===true};
}
export function intradayExpectedBuckets(date,{startedAt,now=Date.now()}={}){
  const session=intradaySession(date);if(!session.tradingDay||!startedAt)return [];
  const activation=intradayEpoch(startedAt),instant=intradayEpoch(now),start=Math.max(intradaySessionInstant(date,570),Math.floor(activation/60000)*60000),end=Math.min(intradaySessionInstant(date,session.closeMinute)-60000,Math.floor(instant/60000)*60000),result=[];
  for(let cursor=start;cursor<=end;cursor+=60000)result.push(new Date(cursor).toISOString());
  return result;
}
export function intradayGapRanges(expected,observed){const seen=new Set(observed),gaps=[];for(const bucket of expected){if(seen.has(bucket))continue;const last=gaps.at(-1);if(last&&Date.parse(bucket)-Date.parse(last.end)===60000){last.end=bucket;last.minutes++;}else gaps.push({start:bucket,end:bucket,minutes:1});}return gaps;}
