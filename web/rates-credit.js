import {getLanguage} from './i18n.js';

export const RATES_CREDIT_IDS=['us2y','us10y','us10y2y','hy_oas'];
export const RATES_CREDIT_EXPANDED_KEY='pcr-dashboard:rates-credit:expanded:v1';
const sourceLinks={
  us2y:'https://home.treasury.gov/resource-center-data-chart-center/interest-rates',
  us10y:'https://home.treasury.gov/resource-center-data-chart-center/interest-rates',
  us10y2y:'https://home.treasury.gov/resource-center-data-chart-center/interest-rates',
  hy_oas:'https://fred.stlouisfed.org/series/BAMLH0A0HYM2',
};
const copy={
  en:{
    title:'Rates & Credit Conditions',expand:'Expand',collapse:'Collapse',details:'Details',
    refresh:'Refresh Rates',loading:'Reading rates and credit data…',refreshing:'Checking daily rates…',cooldown:seconds=>`Refresh in ${seconds}s`,
    unavailable:'Unavailable',permission:'Public display requires source permission.',permissionBadge:'Official Data',
    noCache:'No saved rates yet. Select “Refresh Rates” to check the daily source.',failed:'The check failed. Previously loaded observations retain their original data dates.',
    dataDate:'Data Date',day:'Daily Change',five:'5-Session Change',versus:'vs',noComparison:'Comparison unavailable',
    noHistory:'Insufficient comparison history',retained:'Retained observation',source:'Source',treasury:'U.S. Treasury',federalReserve:'Federal Reserve H.15',fred:'Federal Reserve H.15 via FRED',iceFred:'ICE BofA via FRED',checked:'Checked',
    help:'1 bp = 0.01 percentage point. Changes are differences in yield or spread, not stock returns. The 5-session change compares the value with five published trading observations earlier; it is not a 5-day average. Missing comparison values remain blank.',
    noSignal:'Rates and spreads provide context; they do not establish market long/short positions or a trading signal.',
    noPermission:'Data refresh is unavailable for this session.',ready:count=>`${count} of 3 Treasury indicators have saved observations. High-yield data are rendered separately by TradingView.`,
    hyOpen:'History & Changes',hyClose:'Close History',hyChartTitle:'High-Yield Credit History',hyOfficial:'Official Series',hyUnit:'OAS (%) · TradingView',
    hyProvider:'TradingView displays this external view; its observations and dates are separate from the saved Treasury data. If it is unavailable, open the official chart.',
    hyUnits:'Daily OAS is shown in %. The quote’s percentage change is relative, not a bp change. Momentum(1) and Momentum(5) are absolute changes in percentage points, not percent returns: 0.01 percentage point = 1 bp.',
    hyDate:'Hover the last daily point to see its actual observation date. The bottom-right readout is a clock, not the observation date.',
    hyPrivate:'Personal Admin View',hyPrivateHelp:'This numerical view and its saved history are for your personal internal use. Guests continue to see the provider-hosted quote; private observations are not included in the public rates response.',
    hyPrivateEmpty:'No saved observation yet; automatic checks run while the backend is awake.',hyPrivateFailed:'The high-yield check failed; saved observations retain their original dates.',hyFive:'5-Obs. Change',hyPrivateReady:count=>`${count} of 3 Treasury indicators have saved observations. Personal high-yield observations are separate from public data.`,
    hyPrivateUnits:'High-yield OAS is shown in %. Changes are absolute differences in basis points: 0.01 percentage point = 1 bp. The 5-observation change compares the value with the fifth earlier published observation; it is not an average or a five-calendar-day return.',
    hyHistory:'High-Yield History',hyQueryDate:'Saved Query Date',hyCaptured:'Queried',hyMode:'Capture',hyScheduled:'Scheduled',hyManual:'Manual',hyStartup:'Startup / Wake',hySnapshot:'Saved Observation',hyNoSnapshot:'No saved observation on this query date.',hyHistoryEmpty:'No saved history yet. Automatic checks save observations while the backend is running.',hyHistoryFailed:'History could not be read. Retained history keeps its original dates.',hyHistoryLoading:'Reading saved history…',hyHistoryHelp:'Dates select the day this workspace queried the source. Earlier source observations imported later are not presented as past captures. A date selects its last saved snapshot; the source date may be older.',hyNext:'Next Check',hyLast:'Status',hyAuto:'Automatic Check',hyEnabled:'Daily, 18:00 ET',hyDisabled:'Not Enabled',hyRunning:'Running',hySourceWait:'No New Source Date',hySaved:'Saved',hyFailed:'Failed',hyNoRun:'Not Run Yet',hyWaiting:'Waiting',hyScheduleHelp:'The cloud must be awake. After a restart or wake, a missed check can run now; missed days are not invented.',hyRefreshHistory:'Reload History',
    names:{us2y:'U.S. 2-Year Yield',us10y:'U.S. 10-Year Yield',us10y2y:'10Y − 2Y Spread',hy_oas:'High-Yield Credit Spread'},
    descriptions:{us2y:'Short-end policy expectations',us10y:'Longer-term financing conditions',us10y2y:'A negative spread denotes inversion',hy_oas:'ICE BofA U.S. High Yield OAS'},
  },
  zh:{
    title:'利率与信用环境',expand:'展开',collapse:'收起',details:'说明',
    refresh:'更新利率数据',loading:'正在读取利率与信用数据…',refreshing:'正在检查日频利率…',cooldown:seconds=>`${seconds} 秒后可更新`,
    unavailable:'暂无数据',permission:'公开展示需来源许可。',permissionBadge:'官方数据入口',
    noCache:'尚无已保存利率；点击“更新利率数据”检查日频来源。',failed:'本次检查失败；已加载的观察值保留原有数据日期。',
    dataDate:'实际数据日期',day:'当日变化',five:'5日变化',versus:'比较日期',noComparison:'暂无可用比较值',
    noHistory:'比较历史不足',retained:'保留此前观察',source:'来源',treasury:'美国财政部',federalReserve:'美联储 H.15',fred:'美联储 H.15，经 FRED',iceFred:'ICE BofA，经 FRED',checked:'检查',
    help:'1 bp＝0.01个百分点。变化为收益率或利差之差，不是股价涨跌幅。5日变化是相对前5个已发布交易日观察值的变化，不是5日平均；比较值不足或缺失时留空。',
    noSignal:'利率与利差仅提供环境参考，不代表市场真实多空头寸或买卖信号。',
    noPermission:'当前会话暂不可更新数据。',ready:count=>`三项美债指标中有 ${count} 项已保存观察值；高收益债由 TradingView 独立展示。`,
    hyOpen:'历史与变化',hyClose:'关闭历史',hyChartTitle:'高收益债信用利差历史',hyOfficial:'官方序列',hyUnit:'利差（%）· TradingView',
    hyProvider:'此处由 TradingView 独立展示；数据与日期和已保存美债数据分开。若未显示，可打开官方图表。',
    hyUnits:'日线 OAS 以 % 显示。报价旁的百分比是相对涨跌，不是基点变化。Momentum(1)／Momentum(5) 为相对前1／5个日线观察值的绝对变化，单位是百分点，不是百分比涨幅：0.01个百分点＝1 bp。',
    hyDate:'悬停最后一个日线点查看实际观察日期；右下角读数是时钟，不是数据日期。',
    hyPrivate:'管理员个人查看',hyPrivateHelp:'此数值与保存历史仅供你个人内部使用；访客仍查看供应商原生报价，私人观察值不进入公开利率响应。',
    hyPrivateEmpty:'尚无保存观察；后台唤醒时会自动检查。',hyPrivateFailed:'高收益债检查失败；已保存观察值保留原有日期。',hyFive:'前5期变化',hyPrivateReady:count=>`三项美债指标中有 ${count} 项已保存观察值；个人高收益债观察与公开数据分开。`,
    hyPrivateUnits:'高收益债 OAS 以 % 显示，变化是基点绝对差：0.01个百分点＝1 bp。前5期变化比较第五个此前已发布观察值，不是平均值，也不是五个日历日收益率。',
    hyHistory:'高收益债历史',hyQueryDate:'已保存查询日',hyCaptured:'查询时间',hyMode:'采集方式',hyScheduled:'定时',hyManual:'手动',hyStartup:'启动／唤醒',hySnapshot:'已保存观察',hyNoSnapshot:'该查询日没有保存记录。',hyHistoryEmpty:'尚无已保存历史；后台运行时，自动检查会保存观察。',hyHistoryFailed:'历史读取失败；保留记录不改变原有日期。',hyHistoryLoading:'正在读取保存历史…',hyHistoryHelp:'日期选择本工作台实际查询的那一天；后来导入的较早源数据，不冒称当时已经采集。每个查询日显示当天最后一次保存快照，实际数据日期可能更早。',hyNext:'下次检查',hyLast:'状态',hyAuto:'自动检查',hyEnabled:'每天美东18:00',hyDisabled:'尚未启用',hyRunning:'运行中',hySourceWait:'来源暂无新日期',hySaved:'已保存',hyFailed:'失败',hyNoRun:'尚未运行',hyWaiting:'等待检查',hyScheduleHelp:'云端须处于唤醒状态；重启或唤醒后可立即补查，但不补造漏采日。',hyRefreshHistory:'重读历史',
    names:{us2y:'美国2年期国债收益率',us10y:'美国10年期国债收益率',us10y2y:'10年减2年国债利差',hy_oas:'高收益债信用利差'},
    descriptions:{us2y:'短端政策预期参考',us10y:'长期融资环境参考',us10y2y:'利差小于零表示倒挂',hy_oas:'ICE BofA 美国高收益债 OAS'},
  },
};

const numeric=value=>typeof value==='number'&&Number.isFinite(value)?value:null;
function validDate(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return null;
  const parsed=new Date(value+'T00:00:00Z');return Number.isFinite(parsed.valueOf())&&parsed.toISOString().slice(0,10)===value?value:null;
}
function validTimestamp(value){return typeof value==='string'&&Number.isFinite(new Date(value).valueOf())?value:null;}
function sourceUrl(id,value){
  try{const url=new URL(value);if(url.protocol==='https:'&&['home.treasury.gov','fred.stlouisfed.org','www.federalreserve.gov'].includes(url.hostname)&&!url.username&&!url.password)return url.href;}catch{}
  return sourceLinks[id];
}
export function normalizeRatesCredit(value){
  if(!value||typeof value!=='object'||!Array.isArray(value.items))return null;
  return {status:typeof value.status==='string'?value.status:'unknown',checkedAt:validTimestamp(value.checkedAt),items:RATES_CREDIT_IDS.map(id=>{
    const item=value.items.find(candidate=>candidate&&candidate.id===id)||{},restricted=item.status==='permission_required';
    const date=restricted?null:validDate(item.date),current=date?numeric(item.value):null;
    return {id,value:current,date,change1dBp:restricted||current===null?null:numeric(item.change1dBp),change5dBp:restricted||current===null?null:numeric(item.change5dBp),
      comparison1dDate:restricted?null:validDate(item.comparison1dDate),comparison5dDate:restricted?null:validDate(item.comparison5dDate),
      checkedAt:restricted?null:validTimestamp(item.checkedAt),sourceUrl:sourceUrl(id,item.sourceUrl),status:restricted?'permission_required':typeof item.status==='string'?item.status:'unavailable',stale:item.stale===true};
  })};
}
export function ratesCreditWords(language='en'){return copy[language==='zh'?'zh':'en'];}
export function ratesCreditNumber(value,{language='en',signed=false,bp=false}={}){
  if(numeric(value)===null)return '—';
  const text=new Intl.NumberFormat(language==='zh'?'zh-CN':'en-US',{minimumFractionDigits:bp?1:2,maximumFractionDigits:bp?2:2}).format(Object.is(value,-0)?0:value);
  return (signed&&value>0?'+':'')+text+(bp?' bp':'%');
}

export function createRatesCreditController({fetcher=(...args)=>fetch(...args),onChange=()=>{},now=()=>Date.now()}={}){
  const state={payload:null,busy:false,failed:false,cooldownUntil:0,canRefresh:true};
  async function load(refresh=false){
    if(state.busy||refresh&&(!state.canRefresh||now()<state.cooldownUntil))return false;
    state.busy=true;state.failed=false;onChange(state);
    try{
      const response=await fetcher('/api/rates-credit'+(refresh?'/refresh':''),{method:refresh?'POST':'GET',credentials:'same-origin',cache:'no-store',...(refresh?{headers:{'content-type':'application/json'},body:'{}'}:{}),signal:AbortSignal.timeout(30000)});
      let value;try{value=await response.json();}catch{throw Error('INVALID_RESPONSE');}
      const retry=numeric(value?.retryAfterSeconds);
      if(retry!==null&&retry>0)state.cooldownUntil=Math.max(state.cooldownUntil,now()+Math.min(3600,retry)*1000);
      if(response.status===429){if(retry===null||retry<=0)state.cooldownUntil=Math.max(state.cooldownUntil,now()+30000);const retained=normalizeRatesCredit(value?.data||value);if(retained)state.payload=retained;return false;}
      if(!response.ok)throw Error('REQUEST_FAILED');
      const payload=normalizeRatesCredit(value);if(!payload)throw Error('INVALID_RESPONSE');
      state.payload=payload;return true;
    }catch{state.failed=true;return false;}
    finally{state.busy=false;onChange(state);}
  }
  return {state,load,setAccess(value){if(typeof value?.canRefresh==='boolean'){state.canRefresh=value.canRefresh;onChange(state);}}};
}

export function normalizeAdminHyCredit(value){
  if(!value||typeof value.private!=='boolean'||value.schemaVersion!==1||value.unit!=='percent'||!value.item||value.item.id!=='hy_oas')return null;
  const raw=value.item,item=normalizeRatesCredit({items:[raw]}).items.find(item=>item.id==='hy_oas');
  return {item,refreshStatus:typeof value.refreshStatus==='string'?value.refreshStatus:'unknown',error:value.error===null?null:typeof value.error==='string'?value.error:null,daily:normalizeHyDaily(value.daily)};
}

export function normalizeHyDaily(value){
  if(!value||typeof value!=='object')return null;
  const last=value.lastRun;
  return {enabled:value.enabled===true,running:value.running===true,status:typeof value.status==='string'?value.status:'unknown',nextRunAt:validTimestamp(value.nextRunAt),lastRun:last&&typeof last==='object'?{queryDate:validDate(last.queryDate),checkedAt:validTimestamp(last.checkedAt),status:typeof last.status==='string'?last.status:'unknown',mode:typeof last.mode==='string'?last.mode:'unknown'}:null};
}
export function normalizeHyHistory(value,index=false){
  if(!value||value.schemaVersion!==1||typeof value.private!=='boolean')return null;
  if(index){if(!Array.isArray(value.items))return null;return {dates:[...new Set(value.items.map(row=>validDate(row?.queryDate)).filter(Boolean))].sort().reverse(),daily:normalizeHyDaily(value.daily)};}
  const queryDate=validDate(value.queryDate);if(!queryDate)return null;
  const raw=value.snapshot,normalized=raw?normalizeAdminHyCredit({schemaVersion:1,private:true,unit:'percent',item:raw.item,error:null}):null;
  const capturedAt=raw?.capturedAt||raw?.queriedAt;const snapshot=normalized&&validTimestamp(capturedAt)&&validDate(raw.queryDate)===queryDate?{item:normalized.item,queriedAt:capturedAt,mode:typeof raw.mode==='string'?raw.mode:'unknown'}:null;
  return {queryDate,snapshot};
}
export function createHyHistoryController({fetcher=(...args)=>fetch(...args),onChange=()=>{},onUnauthorized=()=>{},publicView=true}={}){
  const state={authorized:publicView,index:null,payload:null,date:null,busy:false,failed:false};let epoch=0,sequence=0,aborter=null;
  function clear(){epoch++;sequence++;aborter?.abort();aborter=null;Object.assign(state,{authorized:publicView,index:null,payload:null,date:null,busy:false,failed:false});onChange(state);}
  async function read(date=null){
    if(!state.authorized||date!==null&&!validDate(date))return false;
    aborter?.abort();aborter=new AbortController();const generation=epoch,request=++sequence,signal=AbortSignal.any([aborter.signal,AbortSignal.timeout(30000)]);
    state.busy=true;state.failed=false;if(date!==null){state.date=date;state.payload=null;}onChange(state);
    const current=()=>generation===epoch&&request===sequence&&state.authorized;
    try{
      const response=await fetcher('/api/hy-credit/history'+(date===null?'/index':'?date='+encodeURIComponent(date)),{method:'GET',credentials:'same-origin',cache:'no-store',signal});
      if(!current())return false;if(response.status===401||response.status===403){clear();onUnauthorized();return false;}
      const raw=await response.json();if(!current())return false;
      const payload=normalizeHyHistory(raw,date===null);if(!response.ok||!payload)throw Error('INVALID_HISTORY');
      if(date===null){const status=await fetcher('/api/hy-credit/daily',{method:'GET',credentials:'same-origin',cache:'no-store',signal});if(!current())return false;if(status.ok){const rawDaily=await status.json();if(!current())return false;payload.daily=normalizeHyDaily(rawDaily);}state.index=payload;if(state.date&&!payload.dates.includes(state.date)){state.date=null;state.payload=null;}}
      else if(payload.queryDate===date)state.payload=payload;else throw Error('INVALID_HISTORY_DATE');return true;
    }catch{if(current())state.failed=true;return false;}
    finally{if(current()){state.busy=false;aborter=null;onChange(state);}}
  }
  function setAccess(value){if(publicView){state.authorized=true;return true;}const owner=publicView||value?.authenticated===true&&value?.publicReadOnly===false;if(!owner){clear();return false;}state.authorized=true;return true;}
  return {state,read,setAccess,clear};
}

// Personal data never shares the public controller's state or its cache. Epochs
// discard a response that arrives after logout, expiry or another owner session.
export function createAdminHyCreditController({fetcher=(...args)=>fetch(...args),onChange=()=>{},now=()=>Date.now(),publicView=false}={}){
  const state={authorized:publicView,payload:null,busy:false,failed:false,cooldownUntil:0,canRefresh:true};let epoch=0,aborter=null;
  function clear(){epoch++;aborter?.abort();aborter=null;Object.assign(state,{authorized:publicView,payload:null,busy:false,failed:false,cooldownUntil:0});onChange(state);}
  async function load(refresh=false){
    if(!state.authorized||state.busy||refresh&&(!state.canRefresh||now()<state.cooldownUntil))return false;
    const generation=epoch;aborter=new AbortController();const signal=AbortSignal.any([aborter.signal,AbortSignal.timeout(30000)]);
    state.busy=true;state.failed=false;onChange(state);
    try{
      const response=await fetcher((publicView?'/api/hy-credit':'/api/admin/hy-credit')+(refresh?'/refresh':''),{method:refresh?'POST':'GET',credentials:'same-origin',cache:'no-store',signal,...(refresh?{headers:{'content-type':'application/json'},body:'{}'}:{})});
      if(generation!==epoch||!state.authorized)return false;
      if(response.status===401||response.status===403){clear();return false;}
      let value;try{value=await response.json();}catch{throw Error('INVALID_RESPONSE');}
      if(generation!==epoch||!state.authorized)return false;
      const retry=numeric(value?.retryAfterSeconds);if(retry!==null&&retry>0)state.cooldownUntil=Math.max(state.cooldownUntil,now()+Math.min(3600,retry)*1000);
      const payload=normalizeAdminHyCredit(value);
      if(response.status===429){if(retry===null||retry<=0)state.cooldownUntil=Math.max(state.cooldownUntil,now()+30000);if(payload)state.payload=payload;return false;}
      if(!response.ok||!payload)throw Error('REQUEST_FAILED');
      state.payload=payload;state.failed=payload.error!==null;return !state.failed;
    }catch{if(generation===epoch&&state.authorized)state.failed=true;return false;}
    finally{if(generation===epoch&&state.authorized){state.busy=false;aborter=null;onChange(state);}}
  }
  function setAccess(value){
    if(typeof value?.canRefresh==='boolean')state.canRefresh=value.canRefresh;
    if(publicView){state.authorized=true;onChange(state);return false;}
    const owner=publicView||value?.authenticated===true&&value?.publicReadOnly===false;
    if(!owner){clear();return false;}
    if(state.authorized){onChange(state);return false;}
    epoch++;state.authorized=true;onChange(state);void load(false);return true;
  }
  return {state,load,setAccess,clear};
}

export function mountRatesCredit({document:doc=globalThis.document,window:win=globalThis.window,storage,fetcher,now=()=>Date.now()}={}){
  const main=doc?.querySelector('main');if(!main||doc.getElementById('rates-credit-panel'))return null;
  const request=fetcher||((...args)=>fetch(...args)),make=(tag,className,text)=>{const node=doc.createElement(tag);if(className)node.className=className;if(text!==undefined)node.textContent=text;return node;};
  const root=make('section','panel rates-credit');root.id='rates-credit-panel';root.setAttribute('aria-labelledby','rates-credit-title');
  const details=make('details','rates-credit-details');details.open=true;let backing=storage;if(backing===undefined){try{backing=globalThis.localStorage;}catch{backing=null;}}try{details.open=backing?.getItem(RATES_CREDIT_EXPANDED_KEY)!=='closed';}catch{}
  const summary=make('summary','rates-credit-summary'),title=make('h2'),toggle=make('span','rates-credit-toggle');title.id='rates-credit-title';toggle.setAttribute('aria-hidden','true');summary.append(title,toggle);
  const content=make('div','rates-credit-content'),grid=make('div','rates-credit-grid'),toolbar=make('div','rates-credit-toolbar'),refresh=make('button','button secondary');refresh.id='rates-credit-refresh';refresh.type='button';
  const more=make('details','rates-credit-more'),moreSummary=make('summary','rates-credit-more-summary'),contexts=make('div','rates-credit-contexts'),note=make('p','rates-credit-help'),help=make('p','rates-credit-help'),coverage=make('p','rates-credit-help');more.id='rates-credit-more';more.open=false;more.append(moreSummary,contexts,help,note,coverage);toolbar.append(more,refresh);
  const status=make('p','rates-credit-status');status.id='rates-credit-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');
  const history=make('details','hy-credit-history'),historySummary=make('summary'),historyContent=make('div','hy-credit-history-content'),historyStatus=make('p','rates-credit-help'),historySchedule=make('p','rates-credit-help'),historyHelp=make('p','rates-credit-help'),historyControls=make('div','hy-credit-history-controls'),historyLabel=make('label'),historySelect=make('select'),historyReload=make('button','button secondary'),historySnapshot=make('div','hy-credit-history-snapshot');
  history.id='hy-credit-history';history.open=false;historySelect.id='hy-credit-history-date';historyLabel.htmlFor=historySelect.id;historyReload.type='button';historyReload.id='hy-credit-history-reload';historyStatus.id='hy-credit-history-status';historyStatus.setAttribute('role','status');historyControls.append(historyLabel,historySelect,historyReload);historyContent.append(historySchedule,historyControls,historyStatus,historySnapshot,historyHelp);history.append(historySummary,historyContent);
  content.append(grid,history,toolbar,status);details.append(summary,content);root.append(details);
  const overview=doc.getElementById('market-overview'),sentinel=overview?.previousElementSibling;if(sentinel?.classList.contains('market-overview-sentinel'))sentinel.before(root);else if(overview)overview.before(root);else main.insertBefore(root,main.querySelector('section'));
  let timer=null,controller,hyController,historyController,pageActive=true;
  const language=()=>getLanguage()==='zh'?'zh':'en',checkedTime=value=>value?new Intl.DateTimeFormat(language()==='zh'?'zh-CN':'en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(value))+' ET':'—';
  function makeNumberCard(item,failed=false){
    const w=ratesCreditWords(language()),card=make('article','rates-credit-card');card.dataset.ratesCredit=item.id;const heading=make('h3',null,w.names[item.id]);heading.title=w.descriptions[item.id];
    const spread=item.id==='us10y2y',value=make('strong','rates-credit-value',ratesCreditNumber(item.value===null?null:spread?item.value*100:item.value,{language:language(),signed:spread,bp:spread})),date=make('p','rates-credit-date');const dateValue=make('time',null,item.date||'—');if(item.date)dateValue.dateTime=item.date;date.append(make('span',null,w.dataDate+' · '),dateValue);card.append(heading,value,date);
    const changes=make('dl','rates-credit-changes');for(const [key,label,comparison]of [['change1dBp',w.day,'comparison1dDate'],['change5dBp',item.id==='hy_oas'?w.hyFive:w.five,'comparison5dDate']]){const row=make('div'),number=make('span',null,ratesCreditNumber(item[comparison]?item[key]:null,{language:language(),signed:true,bp:true})),dd=make('dd');number.title=item[comparison]?w.versus+' '+item[comparison]:w.noHistory;dd.append(number);row.append(make('dt',null,label),dd);changes.append(row);}card.append(changes);
    if(item.value===null)card.append(make('p','rates-credit-message',w.hyPrivateEmpty));if(item.stale||failed)card.append(make('p','rates-credit-message',w.retained));
    const host=new URL(item.sourceUrl).hostname,source=make('a','rates-credit-source',item.id==='hy_oas'?w.iceFred:host==='www.federalreserve.gov'?w.federalReserve:host==='fred.stlouisfed.org'?w.fred:w.treasury);source.href=item.sourceUrl;source.target='_blank';source.rel='noopener noreferrer';card.append(source);return card;
  }
  function renderHistory(){
    const w=ratesCreditWords(language()),state=historyController?.state;historySummary.textContent=w.hyHistory;
    const daily=state?.index?.daily||hyController?.state.payload?.daily,last=daily?.lastRun,states={not_checked:w.hyNoRun,no_update:w.hySourceWait,no_new_observation:w.hySourceWait,running:w.hyRunning,unchanged:w.hySourceWait,source_wait:w.hySourceWait,saved:w.hySaved,success:w.hySaved,updated:w.hySaved,failed:w.hyFailed};
    historySchedule.textContent=w.hyAuto+': '+(daily?.enabled?w.hyEnabled:w.hyDisabled)+' · '+w.hyNext+': '+checkedTime(daily?.nextRunAt)+' · '+w.hyLast+': '+(daily?.running?w.hyRunning:last?(states[last.status]||last.status):daily?(states[daily.status]||daily.status):w.hyNoRun)+(last?.checkedAt?' · '+checkedTime(last.checkedAt):'');
    historyLabel.textContent=w.hyQueryDate;historyReload.textContent=w.hyRefreshHistory;historyReload.disabled=!!state?.busy;historySelect.disabled=!!state?.busy||!state?.index?.dates.length;
    const dates=state?.index?.dates||[];historySelect.replaceChildren(...dates.map(date=>{const option=make('option',null,date);option.value=date;return option;}));historySelect.value=state?.date||dates[0]||'';
    historyStatus.textContent=state?.busy?w.hyHistoryLoading:state?.failed?w.hyHistoryFailed:!dates.length?w.hyHistoryEmpty:state?.payload&&!state.payload.snapshot?w.hyNoSnapshot:'';historyStatus.hidden=!historyStatus.textContent;
    historyHelp.textContent=w.hyHistoryHelp+' '+w.hyScheduleHelp;historySnapshot.replaceChildren();const snapshot=state?.payload?.snapshot;if(!snapshot)return;const item=snapshot.item,card=makeNumberCard(item),meta=make('p','rates-credit-help');card.dataset.history='true';
    meta.textContent=w.hyQueryDate+': '+state.payload.queryDate+' · '+w.hyCaptured+': '+checkedTime(snapshot.queriedAt);
    const comparisons=make('p','rates-credit-help');comparisons.textContent=w.day+' '+w.versus+' '+(item.comparison1dDate||'—')+' · '+w.hyFive+' '+w.versus+' '+(item.comparison5dDate||'—');historySnapshot.append(card,meta,comparisons);
  }
  function render(){
    const w=ratesCreditWords(language()),state=controller?.state,hy=hyController?.state;if(!state)return;root.setAttribute('aria-busy',String(state.busy||hy?.busy));title.textContent=w.title;toggle.textContent=details.open?w.collapse:w.expand;moreSummary.textContent=w.details;note.textContent=w.noSignal;help.textContent=w.help;
    const items=state.payload?.items||normalizeRatesCredit({items:[]}).items,hyItem=hy?.payload?.item||normalizeRatesCredit({items:[{id:'hy_oas'}]}).items.find(row=>row.id==='hy_oas'),all=items.filter(row=>row.id!=='hy_oas').concat(hyItem);grid.replaceChildren(...all.map(item=>makeNumberCard(item,item.id==='hy_oas'?hy?.failed:state.failed)));
    contexts.replaceChildren(...all.map(item=>{const block=make('section','rates-credit-context');block.append(make('h3',null,w.names[item.id]));const text=make('p');text.textContent=w.descriptions[item.id]+(item.id==='hy_oas'?' '+w.hyPrivateUnits:'');block.append(text);for(const [label,value]of [[w.dataDate,item.date],[w.day,item.comparison1dDate?w.versus+' '+item.comparison1dDate:w.noComparison],[item.id==='hy_oas'?w.hyFive:w.five,item.comparison5dDate?w.versus+' '+item.comparison5dDate:w.noHistory],[w.checked,checkedTime(item.checkedAt)]])block.append(make('p',null,label+' · '+(value||'—')));return block;}));
    coverage.textContent='';status.textContent=state.failed?w.failed:hy?.failed?w.hyPrivateFailed:!hyItem.date?w.hyPrivateEmpty:'';status.hidden=!status.textContent;root.classList.toggle('has-warning',state.failed||hy?.failed);
    if(timer!==null)win.clearTimeout(timer);const remaining=Math.max(0,Math.ceil((Math.max(state.cooldownUntil,hy?.cooldownUntil||0)-now())/1000));refresh.disabled=state.busy||hy?.busy||state.canRefresh===false||hy?.canRefresh===false||remaining>0;refresh.textContent=state.busy||hy?.busy?w.refreshing:remaining?w.cooldown(remaining):w.refresh;if(remaining&&!state.busy)timer=win.setTimeout(render,1000);renderHistory();
  }
  controller=createRatesCreditController({fetcher:request,now,onChange:render});hyController=createAdminHyCreditController({fetcher:request,now,onChange:render,publicView:true});historyController=createHyHistoryController({fetcher:request,onChange:render});
  async function loadHistory(){if(!pageActive||!history.open)return;await historyController.read();const date=historyController.state.date||historyController.state.index?.dates[0];if(date&&pageActive&&history.open)await historyController.read(date);}
  async function load(refresh=false){const result=await Promise.all([controller.load(refresh),hyController.load(refresh)]);if(history.open&&pageActive)await loadHistory();return result;}
  details.addEventListener('toggle',()=>{try{backing?.setItem(RATES_CREDIT_EXPANDED_KEY,details.open?'open':'closed');}catch{}render();});history.addEventListener('toggle',()=>{if(history.open)void loadHistory();});historySelect.addEventListener('change',()=>{void historyController.read(historySelect.value);});historyReload.addEventListener('click',()=>{void loadHistory();});refresh.addEventListener('click',()=>{void load(true);});
  win.addEventListener('pcr-language-change',render);win.addEventListener('pcr-theme-change',render);win.addEventListener('pcr-access-change',event=>{controller.setAccess(event.detail);hyController.setAccess(event.detail);});win.addEventListener('pcr-data-refresh',()=>{void load(false);});
  win.addEventListener('pagehide',()=>{pageActive=false;hyController.clear();historyController.clear();if(timer!==null)win.clearTimeout(timer);});win.addEventListener('pageshow',event=>{if(event.persisted){pageActive=true;hyController.setAccess({});historyController.setAccess({});void load(false);}});
  render();void load(false);return {root,details,controller,hyController,privateController:hyController,historyController,render,load};
}

if(typeof document!=='undefined'&&document.body?.dataset.page==='dashboard')mountRatesCredit();
