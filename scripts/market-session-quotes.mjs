// Node-only enrichment for /api/market. Credentials stay inside webApiClient;
// this module projects a fixed trio of public ETF minute observations only.
import {MARKET_REFERENCE_PAIRS,missingMarketReference,referenceFreshness,marketReferenceTesting} from '../worker/market-references.js';
const SESSIONS={US_PREMARKET:'pre',US_AFTERHOURS:'post',US_OVERNIGHT:'overnight'};
export function marketEtfSessionPlan(at){
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(at)).map(part=>[part.type,part.value]));
  const minute=Number(parts.hour)*60+Number(parts.minute),day=parts.weekday;
  const weekend=day==='Sat'||day==='Sun'&&minute<20*60||day==='Fri'&&minute>=20*60;
  return {closed:weekend,section:minute>=20*60||minute<4*60?'OVERNIGHT':'FULL'};
}
export function normalizeMoomooEtfSession(result,pair,checkedAt){
  const empty=reason=>({...missingMarketReference(pair,'etf',checkedAt,{reason,source:'moomoo WebAPI'}),sourceUrl:'https://open.moomoo.com/zh-cn/api/quote/realtime/rt-data'});
  const rows=result?.data?.section_list;
  if(!Array.isArray(rows))return empty('invalid_response');
  const at=Date.parse(checkedAt);let last=null;
  for(const row of rows){
    if(row?.code!=='US.'+pair.etf||!SESSIONS[row.trade_section]||!Array.isArray(row.point_list))continue;
    for(const point of row.point_list){
      const time=point?.time,price=point?.cur_price;
      if(!Number.isSafeInteger(time)||time<946684800000||time>at+60000||!Number.isFinite(price)||price<=0)continue;
      if(!last||time>last.time)last={time,price,session:SESSIONS[row.trade_section],referencePrice:Number.isFinite(row.last_close)&&row.last_close>0?row.last_close:null};
    }
  }
  if(!last)return empty('no_session_points');
  const marketTime=new Date(last.time).toISOString(),reference=last.referencePrice;
  return {...empty(null),price:last.price,referencePrice:reference,referencePriceField:reference===null?null:'section.last_close',change:reference===null?null:last.price-reference,changePercent:reference===null?null:(last.price/reference-1)*100,changeBasis:reference===null?null:'provider_session_reference',marketTime,...marketReferenceTesting.sourceDate(last.time),currency:'USD',instrumentType:'ETF',...referenceFreshness(marketTime,checkedAt,{session:last.session}),reason:null};
}
export function createMarketSessionProvider({webApiClient,now=()=>Date.now()}={}){
  return async()=>{
    const at=now(),checkedAt=new Date(at).toISOString(),plan=marketEtfSessionPlan(at);
    const unavailable=(pair,reason)=>({...missingMarketReference(pair,'etf',checkedAt,{reason,source:'moomoo WebAPI'}),sourceUrl:'https://open.moomoo.com/zh-cn/api/quote/realtime/rt-data',marketStatus:plan.closed?'closed':'unknown',requestedSection:plan.section});
    if(plan.closed)return Object.fromEntries(MARKET_REFERENCE_PAIRS.map(pair=>[pair.id,unavailable(pair,'weekend_closed')]));
    let configured=false;try{configured=Boolean(webApiClient?.status?.().configured)&&typeof webApiClient.etfSessionPoints==='function';}catch{}
    // null allows the public Yahoo pre/post fallback when no cloud quote grant
    // is configured. An authorized provider's empty result stays empty.
    if(!configured)return null;
    return Object.fromEntries(await Promise.all(MARKET_REFERENCE_PAIRS.map(async pair=>{
      try{
        const result=await webApiClient.etfSessionPoints(pair.etf,{section:plan.section});
        const observation=normalizeMoomooEtfSession(result,pair,new Date(now()).toISOString());
        return [pair.id,{...observation,requestedSection:plan.section}];
      }catch{return [pair.id,unavailable(pair,'provider_unavailable')];}
    })));
  };
}
