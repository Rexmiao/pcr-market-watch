// Public provider snapshots. Market timestamps are separate from retrieval time.
import {MARKET_REFERENCE_PAIRS,parseFutureReference,parseEtfExtendedReference,missingMarketReference} from './market-references.js';
const MARKET_QUOTES = Object.freeze([
  {id:'sp500',symbol:'^GSPC',name:'S&P 500'},
  {id:'nasdaq',symbol:'^IXIC',name:'Nasdaq Composite'},
  {id:'dow',symbol:'^DJI',name:'Dow Jones Industrial Average'},
  {id:'oil',symbol:'CL=F',name:'WTI Crude Oil'},
  {id:'gold',symbol:'GC=F',name:'Gold'},
  {id:'bitcoin',symbol:'BTC-USD',name:'Bitcoin / U.S. dollar'},
  // ICE owns the U.S. Dollar Index; Yahoo is a public, unofficial redistributor.
  {id:'dxy',symbol:'DX-Y.NYB',name:'U.S. Dollar Index (DXY)'},
]);
const MARKET_TTL = 60000;
const MARKET_COOLDOWN = 30000;
const MARKET_TIMEOUT = 12000;

function marketJson(body,status=200,headers={}) {
  return new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff',...headers}});
}

function marketSessionDate(stamp,timezone) {
  let exchangeTimezoneName=typeof timezone==='string'?timezone:'America/New_York';
  let formatter;
  try {formatter=new Intl.DateTimeFormat('en-CA',{timeZone:exchangeTimezoneName,year:'numeric',month:'2-digit',day:'2-digit'});}
  catch {exchangeTimezoneName='America/New_York';formatter=new Intl.DateTimeFormat('en-CA',{timeZone:exchangeTimezoneName,year:'numeric',month:'2-digit',day:'2-digit'});}
  const values=Object.fromEntries(formatter.formatToParts(new Date(stamp)).map(part=>[part.type,part.value]));
  return {sourceSessionDate:`${values.year}-${values.month}-${values.day}`,exchangeTimezoneName};
}

function parseMarketQuote(payload,definition,checkedAt) {
  const meta=payload?.chart?.result?.[0]?.meta;
  if(payload?.chart?.error||!meta||typeof meta!=='object'||Array.isArray(meta))throw Error('Yahoo Finance returned no usable chart metadata.');
  if(typeof meta.symbol==='string'&&meta.symbol!==definition.symbol)throw Error('Yahoo Finance returned a different symbol.');
  const price=meta.regularMarketPrice;
  if(!Number.isFinite(price))throw Error('The provider market price is missing or invalid.');
  if(definition.id==='bitcoin'&&(meta.symbol!=='BTC-USD'||meta.currency!=='USD'||price<=0))throw Error('The Bitcoin USD quote is missing its verified symbol, currency or positive price.');
  if(definition.id==='dxy'&&(meta.symbol!=='DX-Y.NYB'||price<=0))throw Error('The U.S. Dollar Index quote is missing its verified symbol or positive value.');
  if(definition.id==='bitcoin'){try{if(typeof meta.exchangeTimezoneName!=='string'||!meta.exchangeTimezoneName)throw Error();new Intl.DateTimeFormat('en-US',{timeZone:meta.exchangeTimezoneName});}catch{throw Error('The Bitcoin source timezone is missing or invalid.');}}
  // The endpoint is fixed to range=1d; only this range permits the chart baseline fallback.
  const previousCloseField=Number.isFinite(meta.previousClose)&&meta.previousClose>0?'previousClose':'chartPreviousClose';
  const previousClose=meta[previousCloseField];
  if(!Number.isFinite(previousClose)||previousClose<=0)throw Error('The provider previous close is missing or invalid.');
  if(!Number.isFinite(meta.regularMarketTime)||meta.regularMarketTime<=0)throw Error('The provider market timestamp is missing or invalid.');
  const stamp=meta.regularMarketTime*1000;
  if(!Number.isFinite(stamp)||!Number.isFinite(new Date(stamp).getTime()))throw Error('The provider market timestamp is invalid.');
  const change=price-previousClose,changePercent=change/previousClose*100;
  if(!Number.isFinite(change)||!Number.isFinite(changePercent))throw Error('The provider change calculation is invalid.');
  const text=value=>typeof value==='string'&&value.trim()&&value.length<=200?value.trim():null;
  const contractName=['oil','gold'].includes(definition.id)?text(meta.shortName)||text(meta.longName):null;
  return {...definition,price,previousClose,previousCloseField,change,changePercent,
    changeBasis:'provider_previous_close',...(definition.id==='bitcoin'?{tradingSchedule:'continuous_24_7',rolling24HourChange:false}:{}),
    marketTime:new Date(stamp).toISOString(),...marketSessionDate(stamp,meta.exchangeTimezoneName),
    currency:text(meta.currency),instrumentType:text(meta.instrumentType),
    ...(contractName?{contractName}:{}),sourceUrl:'https://finance.yahoo.com/quote/'+encodeURIComponent(definition.symbol),
    checkedAt,stale:false};
}

function missingMarketQuote(definition,at,error) {
  return {...definition,price:null,previousClose:null,previousCloseField:null,change:null,changePercent:null,
    changeBasis:'provider_previous_close',...(definition.id==='bitcoin'?{tradingSchedule:'continuous_24_7',rolling24HourChange:false}:{}),
    marketTime:null,sourceSessionDate:null,exchangeTimezoneName:null,currency:null,instrumentType:null,
    sourceUrl:'https://finance.yahoo.com/quote/'+encodeURIComponent(definition.symbol),checkedAt:null,lastAttemptAt:at,stale:true,error};
}

export function createMarketHandler({fetcher=(...args)=>fetch(...args),now=()=>Date.now(),includeReferences=true,sessionProvider}={}) {
  const quotes=new Map();
  const references=new Map();
  let active=null,lastAttempt=null,lastCheck=null;
  const iso=()=>new Date(now()).toISOString();
  function body(extras={}) {
    const values=MARKET_QUOTES.map(definition=>{
      const quote=quotes.get(definition.id)||missingMarketQuote(definition,null,'Not checked yet.'),pair=includeReferences&&MARKET_REFERENCE_PAIRS.find(pair=>pair.id===definition.id);
      if(!pair)return quote;
      const saved=references.get(pair.id)||{future:missingMarketReference(pair,'future',null),etf:missingMarketReference(pair,'etf',null)};
      // Cached output ages according to each bar's time, never the index time.
      const age=reference=>!reference?.marketTime?reference:{...reference,...(now()-Date.parse(reference.marketTime)>30*60000?{stale:true,quoteStatus:reference.quoteStatus==='retained'?'retained':'historical',ageSeconds:Math.floor((now()-Date.parse(reference.marketTime))/1000)}:{})};
      return {...quote,references:{future:age(saved.future),etf:age(saved.etf)}};
    });
    const current=values.filter(quote=>!quote.stale&&Number.isFinite(quote.price)).length;
    return {provider:'Yahoo Finance',checkedAt:lastCheck===null?null:new Date(lastCheck).toISOString(),quotes:values,
      status:current===MARKET_QUOTES.length?'current':current?'partial':'failed',
      notice:'Provider snapshots, not a guarantee of real-time quotes. Market time is separate from checkedAt. Changes use the provider previous close; futures may use a settlement-related baseline, not calendar midnight. Bitcoin is BTC/USD and trades continuously; its displayed change is not a rolling 24-hour return. The U.S. Dollar Index (DXY) is an ICE index read from Yahoo Finance, not an official ICE feed, and may be delayed.',
      cacheSeconds:MARKET_TTL/1000,...extras};
  }
  async function refresh() {
    lastAttempt=now();
    await Promise.all([Promise.all(MARKET_QUOTES.map(async definition=>{
      const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),MARKET_TIMEOUT);
      try {
        const url='https://query1.finance.yahoo.com/v8/finance/chart/'+encodeURIComponent(definition.symbol)+'?interval=1m&range=1d';
        const response=await fetcher(url,{headers:{accept:'application/json','user-agent':'Mozilla/5.0'},redirect:'manual',signal:controller.signal});
        if(response.status<200||response.status>=300)throw Error('Yahoo Finance HTTP '+response.status);
        const quote=parseMarketQuote(await response.json(),definition,iso());
        quotes.set(definition.id,quote);
      }catch(error) {
        const at=iso(),message=String(error?.message||error).slice(0,160),previous=quotes.get(definition.id);
        // Keep the original successful check and market times when retaining an old price.
        quotes.set(definition.id,previous?{...previous,stale:true,lastAttemptAt:at,error:message}:missingMarketQuote(definition,at,message));
      }finally{clearTimeout(timer);}
    })),includeReferences?refreshReferences():Promise.resolve()]);
    lastCheck=now();
    return body({cached:false,refreshStatus:'checked',retryAfterSeconds:MARKET_COOLDOWN/1000});
  }
  async function refreshReferences(){
    const load=async(pair,kind)=>{
      const symbol=kind==='future'?pair.future:pair.etf,controller=new AbortController(),timer=setTimeout(()=>controller.abort(),MARKET_TIMEOUT);
      try{
        const response=await fetcher('https://query1.finance.yahoo.com/v8/finance/chart/'+encodeURIComponent(symbol)+'?interval=1m&range=1d'+(kind==='etf'?'&includePrePost=true':''),{headers:{accept:'application/json','user-agent':'Mozilla/5.0'},redirect:'manual',signal:controller.signal});
        if(response.status<200||response.status>=300)throw Error();
        const payload=await response.json();return (kind==='future'?parseFutureReference:parseEtfExtendedReference)(payload,pair,iso());
      }catch{
        const prior=references.get(pair.id)?.[kind];
        return prior?.price!==null&&prior?.marketTime?{...prior,stale:true,quoteStatus:'retained',reason:'provider_unavailable',lastAttemptAt:iso()}:missingMarketReference(pair,kind,iso(),{reason:'provider_unavailable'});
      }finally{clearTimeout(timer);}
    };
    const yahoo=Promise.all(MARKET_REFERENCE_PAIRS.map(async pair=>{const [future,etf]=await Promise.all([load(pair,'future'),load(pair,'etf')]);return [pair.id,{future,etf}];}));
    // Node may enrich this fixed public response using the existing server-only
    // quote:read grant. The worker itself never receives or exposes a token.
    const sessions=typeof sessionProvider==='function'?Promise.resolve().then(()=>sessionProvider()).catch(()=>null):Promise.resolve(null);
    const [loaded,sessionRows]=await Promise.all([yahoo,sessions]);
    for(const [id,value]of loaded){
      const pair=MARKET_REFERENCE_PAIRS.find(pair=>pair.id===id),extra=sessionRows?.[id];
      if(extra?.symbol===pair.etf&&extra?.kind==='etf'&&extra?.source==='moomoo WebAPI')value.etf=extra;
      references.set(id,value);
    }
  }
  return async request=>{
    const url=new URL(request.url);
    if(!['/api/market','/api/market/refresh'].includes(url.pathname))return null;
    const origin=request.headers.get('origin');
    if(origin&&origin!==url.origin)return marketJson({error:'Only same-origin requests are accepted.'},403);
    const force=url.pathname==='/api/market/refresh';
    if(request.method!==(force?'POST':'GET'))return marketJson({error:'Method not allowed.'},405,{allow:force?'POST':'GET'});
    if([...url.searchParams].length)return marketJson({error:'This endpoint has a fixed market-symbol allowlist and accepts no query parameters.'},400);
    if(active)return marketJson({...await active,coalesced:true});
    const elapsed=lastAttempt===null?Infinity:now()-lastAttempt;
    if(force&&elapsed<MARKET_COOLDOWN)return marketJson(body({cached:true,refreshStatus:'cooldown',retryAfterSeconds:Math.ceil((MARKET_COOLDOWN-elapsed)/1000)}));
    if(!force&&lastCheck!==null&&now()-lastCheck<MARKET_TTL)return marketJson(body({cached:true,refreshStatus:'cached'}));
    active=refresh();
    try{return marketJson(await active);}finally{active=null;}
  };
}

const marketHandler=createMarketHandler();
export async function handleMarketApi(request,env,ctx) {return marketHandler(request);}
export const marketTesting={createMarketHandler,parseMarketQuote,marketSessionDate};
