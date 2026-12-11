import {runIntradayCapture,readIntradayDay,readIntradaySample,readIntradayDates,readIntradayStatus} from './intraday-archive.mjs';
import {intradayDay} from '../worker/intraday-model.js';

const json=(value,status=200,headers={})=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff',...headers}});
const validDate=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+'T12:00:00Z'))&&new Date(value+'T12:00:00Z').toISOString().slice(0,10)===value;
const allowedKeys=(url,keys)=>{const seen=new Set();for(const [key]of url.searchParams){if(!keys.includes(key)||seen.has(key))return false;seen.add(key);}return true;};

// Fixed public market references only. Reading archives never calls a provider.
// All refresh callers use the same persistent minute reservation as the timer.
export function createIntradayHandler({database,webApiClient,enabled=true,now=()=>new Date(),capture=runIntradayCapture}={}){
  let pending=null;
  const handler=async request=>{
    const url=new URL(request.url),path=url.pathname;
    if(path!=='/api/intraday'&&!path.startsWith('/api/intraday/'))return null;
    if(!['/api/intraday','/api/intraday/sample','/api/intraday/dates','/api/intraday/status','/api/intraday/refresh'].includes(path))return json({error:'NOT_FOUND'},404);
    if(request.method!==(path.endsWith('/refresh')?'POST':'GET'))return json({error:'METHOD_NOT_ALLOWED'},405);
    if(!allowedKeys(url,path==='/api/intraday'?['date','symbol']:path==='/api/intraday/sample'?['date','symbol','minute']:[]))return json({error:'INVALID_QUERY'},400);
    try{
      if(path==='/api/intraday'||path==='/api/intraday/sample'){
        const date=url.searchParams.get('date'),symbol=url.searchParams.get('symbol');
        if(!validDate(date)||!['SPY','SPX'].includes(symbol))return json({error:'INVALID_QUERY'},400);
        if(path==='/api/intraday/sample'){
          const minuteBucket=url.searchParams.get('minute');
          if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\.000Z$/.test(minuteBucket||'')||!Number.isFinite(Date.parse(minuteBucket))||intradayDay(minuteBucket)!==date)return json({error:'INVALID_QUERY'},400);
          return json(await readIntradaySample({database,date,symbol,minuteBucket}));
        }
        return json(await readIntradayDay({database,date,symbol,now}));
      }
      if(path==='/api/intraday/dates')return json(await readIntradayDates({database}));
      if(path==='/api/intraday/status')return json({...await readIntradayStatus({database,now}),enabled,provider:webApiClient?.status?.()||null});
      if(!request.headers.get('content-type')?.toLowerCase().startsWith('application/json'))return json({error:'INVALID_QUERY'},400);
      if(request.headers.get('sec-fetch-site')==='cross-site')return json({error:'SAME_ORIGIN_REQUIRED'},403);
      const text=await request.text();if(text.length>512)return json({error:'INVALID_QUERY'},400);
      let body;try{body=JSON.parse(text);}catch{return json({error:'INVALID_QUERY'},400);}
      if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length)return json({error:'INVALID_QUERY'},400);
      if(!enabled)return json({status:'disabled',error:'INTRADAY_DISABLED'},503);
      if(!pending)pending=Promise.resolve().then(()=>capture({database,webApiClient,now,mode:'manual'})).finally(()=>{pending=null;});
      return json(await pending);
    }catch{return json({status:'unavailable',error:'INTRADAY_UNAVAILABLE'},503);}
  };
  handler.waitForIdle=()=>pending||Promise.resolve();
  return handler;
}
