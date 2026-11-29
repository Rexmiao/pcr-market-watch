// Companion references never replace an index quote or share its denominator.
export const MARKET_REFERENCE_PAIRS=Object.freeze([
  Object.freeze({id:'sp500',future:'ES=F',etf:'SPY',benchmark:'S&P 500',relationship:'same_benchmark_reference'}),
  Object.freeze({id:'nasdaq',future:'NQ=F',etf:'QQQ',benchmark:'Nasdaq-100',relationship:'different_benchmark_reference'}),
  Object.freeze({id:'dow',future:'YM=F',etf:'DIA',benchmark:'Dow Jones Industrial Average',relationship:'same_benchmark_reference'}),
]);
const MAX_AGE_MS=30*60000;
const text=value=>typeof value==='string'&&value.trim()&&value.length<=200?value.trim():null;
const stamp=value=>Number.isFinite(value)&&value>0&&Number.isFinite(new Date(value*1000).valueOf())?value*1000:null;
function sourceDate(time,timezone='America/New_York'){
  let formatter;
  try{formatter=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'});}catch{timezone='America/New_York';formatter=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'});}
  const parts=Object.fromEntries(formatter.formatToParts(new Date(time)).map(part=>[part.type,part.value]));
  return {sourceSessionDate:`${parts.year}-${parts.month}-${parts.day}`,exchangeTimezoneName:timezone};
}
export function referenceFreshness(marketTime,checkedAt,{session,intervals=[]}={}){
  const time=Date.parse(marketTime),at=Date.parse(checkedAt);
  const valid=Number.isFinite(time)&&Number.isFinite(at)&&time<=at+60000;
  const age=valid?Math.max(0,at-time):null;
  const active=intervals.some(period=>at>=period.start&&at<period.end);
  // A fresh retrieval is not proof of a fresh quote. No exchange calendar is
  // guessed when the provider does not supply a usable current interval.
  const stale=!valid||age>MAX_AGE_MS;
  // Yahoo futures metadata can contain a synthetic all-day interval spanning
  // a weekend while its last trade is still Friday. That interval alone must
  // never establish an open market when no recent trade corroborates it.
  const marketStatus=intervals.length?(active?(stale?'unknown':'open'):'closed'):'unknown';
  return {stale,quoteStatus:!valid?'unavailable':stale?'historical':marketStatus==='closed'?'closed':'current',marketStatus,ageSeconds:age===null?null:Math.floor(age/1000),session};
}
function periods(result,session){
  const found=[];
  function add(value){if(Array.isArray(value)){value.forEach(add);return;}if(!value||typeof value!=='object')return;const start=stamp(value.start),end=stamp(value.end);if(start!==null&&end!==null&&start<end)found.push({start,end});}
  add(result.meta?.currentTradingPeriod?.[session]);
  add(result.tradingPeriods?.[session]);
  return found;
}
function base(pair,kind,checkedAt){const symbol=kind==='future'?pair.future:pair.etf;return {symbol,kind,benchmark:pair.benchmark,relationship:pair.relationship,source:'Yahoo Finance',sourceUrl:'https://finance.yahoo.com/quote/'+encodeURIComponent(symbol),checkedAt,expiryDate:null,expiryBasis:kind==='future'?'not_provided':'not_applicable'};}
function resultFor(payload,symbol){const result=payload?.chart?.result?.[0],meta=result?.meta;if(payload?.chart?.error||!meta||meta.symbol!==symbol)throw Error('The reference response has no verified matching symbol.');return result;}
export function missingMarketReference(pair,kind,checkedAt,{reason='not_checked',source='Yahoo Finance'}={}){
  return {...base(pair,kind,checkedAt),source,price:null,referencePrice:null,referencePriceField:null,change:null,changePercent:null,changeBasis:null,marketTime:null,sourceSessionDate:null,exchangeTimezoneName:null,session:kind==='future'?'futures':null,marketStatus:'unknown',quoteStatus:'unavailable',stale:true,reason};
}
export function parseFutureReference(payload,pair,checkedAt){
  const result=resultFor(payload,pair.future),meta=result.meta,price=meta.regularMarketPrice,marketStamp=stamp(meta.regularMarketTime);
  const field=Number.isFinite(meta.previousClose)&&meta.previousClose>0?'previousClose':'chartPreviousClose',referencePrice=meta[field];
  if(!Number.isFinite(price)||!Number.isFinite(referencePrice)||referencePrice<=0||marketStamp===null)throw Error('The futures reference is missing price, source time or previous close.');
  const marketTime=new Date(marketStamp).toISOString(),expiry=stamp(meta.expireDate),intervals=periods(result,'regular');
  return {...base(pair,'future',checkedAt),price,referencePrice,referencePriceField:field,change:price-referencePrice,changePercent:(price/referencePrice-1)*100,changeBasis:'provider_previous_close',marketTime,...sourceDate(marketStamp,meta.exchangeTimezoneName),currency:text(meta.currency),instrumentType:text(meta.instrumentType),contractName:text(meta.shortName)||text(meta.longName),expiryDate:expiry===null?null:sourceDate(expiry,meta.exchangeTimezoneName).sourceSessionDate,expiryBasis:expiry===null?'not_provided':'provider_expire_date',...referenceFreshness(marketTime,checkedAt,{session:'futures',intervals})};
}
export function parseEtfExtendedReference(payload,pair,checkedAt){
  const result=resultFor(payload,pair.etf),meta=result.meta,at=Date.parse(checkedAt),pre=periods(result,'pre'),post=periods(result,'post');
  const timestamps=result.timestamp,closes=result.indicators?.quote?.[0]?.close;
  if(!Array.isArray(timestamps)||!Array.isArray(closes)||timestamps.length!==closes.length)throw Error('The ETF response has no independently timestamped extended-session bars.');
  let last=null;
  for(let index=0;index<timestamps.length;index++){
    const time=stamp(timestamps[index]),price=closes[index];if(time===null||time>at+60000||!Number.isFinite(price)||price<=0)continue;
    const session=pre.some(period=>time>=period.start&&time<period.end)?'pre':post.some(period=>time>=period.start&&time<period.end)?'post':null;
    if(session&&(!last||time>last.time))last={time,price,session};
  }
  if(!last)return missingMarketReference(pair,'etf',checkedAt,{reason:'no_extended_session_bars'});
  const marketTime=new Date(last.time).toISOString(),date=sourceDate(last.time,meta.exchangeTimezoneName),regularStamp=stamp(meta.regularMarketTime);
  let referencePrice=null,referencePriceField=null,changeBasis=null;
  if(last.session==='post'&&regularStamp!==null&&regularStamp<=last.time&&sourceDate(regularStamp,meta.exchangeTimezoneName).sourceSessionDate===date.sourceSessionDate&&Number.isFinite(meta.regularMarketPrice)&&meta.regularMarketPrice>0){referencePrice=meta.regularMarketPrice;referencePriceField='regularMarketPrice';changeBasis='same_day_regular_close';}
  if(last.session==='pre'){
    // Before today's normal session, the last regular quote is the prior close.
    // A historical pre-market bar with today's later close must instead use the
    // provider's previous-close field; never subtract today's future close.
    if(regularStamp!==null&&regularStamp<last.time&&Number.isFinite(meta.regularMarketPrice)&&meta.regularMarketPrice>0){referencePrice=meta.regularMarketPrice;referencePriceField='regularMarketPrice';changeBasis='prior_regular_close';}
    else if(regularStamp!==null&&sourceDate(regularStamp,meta.exchangeTimezoneName).sourceSessionDate===date.sourceSessionDate&&Number.isFinite(meta.previousClose)&&meta.previousClose>0){referencePrice=meta.previousClose;referencePriceField='previousClose';changeBasis='provider_previous_close';}
  }
  return {...base(pair,'etf',checkedAt),price:last.price,referencePrice,referencePriceField,change:referencePrice===null?null:last.price-referencePrice,changePercent:referencePrice===null?null:(last.price/referencePrice-1)*100,changeBasis,marketTime,...date,currency:text(meta.currency),instrumentType:text(meta.instrumentType),...referenceFreshness(marketTime,checkedAt,{session:last.session,intervals:last.session==='pre'?pre:post})};
}
export const marketReferenceTesting={periods,sourceDate,MAX_AGE_MS};
