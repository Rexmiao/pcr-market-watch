import http from 'node:http';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createLocalD1} from './local-db.mjs';
import {createMoomooClient,createMoomooLocalHandler} from './moomoo-client.mjs';
import {readLocalMoomooKey} from './local-secrets.mjs';
import {createOptionsMonitorHandler} from './option-monitor.mjs';
import {createMoomooWebApiClient} from '../worker/moomoo-webapi.js';
import {createRuntimeMoomooAuth} from './runtime-auth.mjs';
import {createOiSummaryHandler} from './oi-summaries.mjs';
import {createQuoteReviewArchiveHandler} from './quote-review-archive.mjs';
import {createBriefQuotesHandler} from './brief-quotes.mjs';
import {createOiDailyStatusHandler,nextOiDailyRun} from './oi-daily.mjs';
import {installCloudWorkerCache} from './worker-cache.mjs';
import {createOptionStructureHandler} from '../worker/option-structure.js';
import {createStructureArchiveHandler,nextStructureDailyRun} from './structure-archive.mjs';
import {windowsStructureTaskStatus} from './structure-scheduler.mjs';
import {createAdminHyCreditHandler} from './admin-hy-credit.mjs';
import {createMarketHandler} from '../worker/market.js';
import {createMarketSessionProvider} from './market-session-quotes.mjs';
import {createIntradayHandler} from './intraday-handler.mjs';
import {runIntradayCapture} from './intraday-archive.mjs';
const {default:worker}=await import(pathToFileURL(resolve('dist/server/index.js')));
const database=await createLocalD1(process.env.PCR_RUNTIME==='cloud'?{onChange:()=>{process.send?.({type:'pcr_database_changed'});}}:{});
installCloudWorkerCache({database});
const environment={DB:database,WATCHLIST_STORAGE:process.env.PCR_RUNTIME==='cloud'?'cloud':'local'};
let localMoomooKey='';
try {if(process.env.PCR_RUNTIME!=='cloud')localMoomooKey=await readLocalMoomooKey()||'';} catch {console.warn('Local moomoo credentials unavailable; PCR remains available');}
const moomooClient=createMoomooClient({appKey:localMoomooKey});
const moomooHandler=createMoomooLocalHandler(moomooClient);
const webApiAuth=createRuntimeMoomooAuth();
const webApiClient=createMoomooWebApiClient({accessTokenProvider:webApiAuth.getAccessToken,isConfigured:webApiAuth.isConfigured});
const marketHandler=createMarketHandler({sessionProvider:createMarketSessionProvider({webApiClient})});
const optionMonitorHandler=createOptionsMonitorHandler({client:moomooClient,webApiClient,database});
const oiSummaryHandler=createOiSummaryHandler({webApiClient,database});
const optionStructureHandler=createOptionStructureHandler({webApiClient});
const intradayEnabled=process.env.PCR_INTRADAY_ENABLED!=='0';
const intradayHandler=createIntradayHandler({database,webApiClient,enabled:intradayEnabled});
let intradayPending=null;
function intradayTick(){if(!intradayEnabled||intradayPending)return intradayPending;intradayPending=runIntradayCapture({database,webApiClient,mode:'scheduled'}).catch(()=>{}).finally(()=>{intradayPending=null;});return intradayPending;}
const structureArchiveHandler=createStructureArchiveHandler({database,webApiClient,authorizationStatus:()=>webApiAuth.getAuthorizationStatus(),schedulerStatus:process.env.PCR_RUNTIME==='cloud'?async()=>({available:process.env.PCR_STRUCTURE_DAILY_ENABLED==='1',state:process.env.PCR_STRUCTURE_DAILY_ENABLED==='1'?'Ready':'Disabled',nextRunAt:process.env.PCR_STRUCTURE_DAILY_ENABLED==='1'?nextStructureDailyRun():null,kind:'cloud_process'}):windowsStructureTaskStatus});
const dailyOiHandler=createOiDailyStatusHandler({database,authorizationStatus:()=>webApiAuth.getAuthorizationStatus(),...(process.env.PCR_RUNTIME==='cloud'?{schedulerStatus:async()=>({available:process.env.PCR_OI_DAILY_ENABLED==='1',state:process.env.PCR_OI_DAILY_ENABLED==='1'?'Ready':'Disabled',nextRunAt:process.env.PCR_OI_DAILY_ENABLED==='1'?nextOiDailyRun():null,kind:'cloud_process'})}:{})});
const quoteReviewArchiveHandler=createQuoteReviewArchiveHandler({rootDirectory:process.env.PCR_QUOTE_REVIEW_ROOT?resolve(process.env.PCR_QUOTE_REVIEW_ROOT):join(dirname(database.databasePath),'quote-reviews')});
const briefQuotesHandler=createBriefQuotesHandler({webApiClient,desktopClient:moomooClient});
const port=Number(process.env.PCR_PREVIEW_PORT||8765);
if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Invalid preview port');
const origin='http://127.0.0.1:'+port;
// This server binds loopback. Cloud owner HY requests are handled after login
// by cloud-gateway.mjs; fail closed if an internal cloud request reaches here.
const adminHyHandler=createAdminHyCreditHandler({database,automatic:process.env.PCR_RUNTIME!=='cloud'&&process.env.PCR_HY_DAILY_ENABLED!=='0',publicDisplay:process.env.PCR_RUNTIME!=='cloud',allowedOrigins:[origin]});
const server=http.createServer(async(req,res)=>{try{const chunks=[];let length=0;for await(const chunk of req){length+=chunk.length;if(length>1048576){res.writeHead(413);res.end('Request too large.');return;}chunks.push(chunk);}const headers=new Headers(req.headers);if(['/api/watchlist-settings','/api/market-pcr-settings'].includes(new URL(req.url,origin).pathname))headers.set('oai-authenticated-user-id','local_user');const request=new Request(origin+req.url,{method:req.method,headers,...(!['GET','HEAD'].includes(req.method)?{body:Buffer.concat(chunks)}:{})});const response=await intradayHandler(request)||await marketHandler(request)||await adminHyHandler(request,{authenticated:process.env.PCR_RUNTIME!=='cloud'})||await structureArchiveHandler(request)||await optionStructureHandler(request)||await dailyOiHandler(request)||await briefQuotesHandler(request)||await quoteReviewArchiveHandler(request)||await oiSummaryHandler(request)||await optionMonitorHandler(request)||await moomooHandler(request)||await worker.fetch(request,environment, {waitUntil(p){p.catch(()=>{});}});res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));}catch{res.writeHead(500);res.end('The local request could not be completed.');}});
server.listen(port,'127.0.0.1',()=>console.log('PCR preview: '+origin));
if(process.env.PCR_RUNTIME!=='cloud'&&intradayEnabled){void intradayTick();setInterval(()=>void intradayTick(),15000).unref();}
  if(process.env.PCR_RUNTIME!=='cloud'){void adminHyHandler.runDaily({startup:true}).catch(()=>{});setInterval(()=>void adminHyHandler.runDaily().catch(()=>{}),60000).unref();}
if(process.env.PCR_RUNTIME==='cloud')process.on('message',message=>{
  if(message&&typeof message==='object'&&!Array.isArray(message)&&Object.keys(message).length===1&&message.type==='pcr_shutdown')server.close(()=>{void Promise.all([intradayHandler.waitForIdle(),structureArchiveHandler.waitForIdle(),adminHyHandler.waitForIdle()]).finally(()=>process.exit(0));});
});
