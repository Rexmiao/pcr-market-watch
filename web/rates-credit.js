import {getLanguage} from './i18n.js';
import {createHyCreditWidget,HY_CREDIT_LINK} from './hy-credit-widget.js';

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
    hyPrivate:'Personal Admin View',hyPrivateHelp:'This numerical view is for your personal internal use. Guests continue to see the provider-hosted quote. It is not included in the public rates response or archive.',
    hyPrivateEmpty:'Select “Refresh Rates” to load your personal observation.',hyPrivateFailed:'The personal high-yield check failed; saved observations retain their original dates.',hyFive:'5-Obs. Change',hyPrivateReady:count=>`${count} of 3 Treasury indicators have saved observations. Personal high-yield observations are separate from public data.`,
    hyPrivateUnits:'High-yield OAS is shown in %. Changes are absolute differences in basis points: 0.01 percentage point = 1 bp. The 5-observation change compares the value with the fifth earlier published observation; it is not an average or a five-calendar-day return.',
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
    hyPrivate:'管理员个人查看',hyPrivateHelp:'此数值视图仅供你个人内部使用；访客仍查看供应商原生报价。数值不进入公开利率响应或归档。',
    hyPrivateEmpty:'点击“更新利率数据”读取个人观察值。',hyPrivateFailed:'个人高收益债检查失败；已保存观察值保留原有日期。',hyFive:'前5期变化',hyPrivateReady:count=>`三项美债指标中有 ${count} 项已保存观察值；个人高收益债观察与公开数据分开。`,
    hyPrivateUnits:'高收益债 OAS 以 % 显示，变化是基点绝对差：0.01个百分点＝1 bp。前5期变化比较第五个此前已发布观察值，不是平均值，也不是五个日历日收益率。',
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
  if(!value||value.private!==true||value.schemaVersion!==1||value.unit!=='percent'||!value.item||value.item.id!=='hy_oas')return null;
  const raw=value.item,item=normalizeRatesCredit({items:[raw]}).items.find(item=>item.id==='hy_oas');
  return {item,refreshStatus:typeof value.refreshStatus==='string'?value.refreshStatus:'unknown',error:value.error===null?null:typeof value.error==='string'?value.error:null};
}

// Personal data never shares the public controller's state or its cache. Epochs
// discard a response that arrives after logout, expiry or another owner session.
export function createAdminHyCreditController({fetcher=(...args)=>fetch(...args),onChange=()=>{},now=()=>Date.now()}={}){
  const state={authorized:false,payload:null,busy:false,failed:false,cooldownUntil:0,canRefresh:true};let epoch=0,aborter=null;
  function clear(){epoch++;aborter?.abort();aborter=null;Object.assign(state,{authorized:false,payload:null,busy:false,failed:false,cooldownUntil:0});onChange(state);}
  async function load(refresh=false){
    if(!state.authorized||state.busy||refresh&&(!state.canRefresh||now()<state.cooldownUntil))return false;
    const generation=epoch;aborter=new AbortController();const signal=AbortSignal.any([aborter.signal,AbortSignal.timeout(30000)]);
    state.busy=true;state.failed=false;onChange(state);
    try{
      const response=await fetcher('/api/admin/hy-credit'+(refresh?'/refresh':''),{method:refresh?'POST':'GET',credentials:'same-origin',cache:'no-store',signal,...(refresh?{headers:{'content-type':'application/json'},body:'{}'}:{})});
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
    const owner=value?.authenticated===true&&value?.publicReadOnly===false;
    if(!owner){clear();return false;}
    if(state.authorized){onChange(state);return false;}
    epoch++;state.authorized=true;onChange(state);void load(false);return true;
  }
  return {state,load,setAccess,clear};
}

export function mountRatesCredit({document:doc=globalThis.document,window:win=globalThis.window,storage,fetcher,now=()=>Date.now()}={}){
  const main=doc?.querySelector('main');if(!main||doc.getElementById('rates-credit-panel'))return null;
  const request=fetcher||((...args)=>fetch(...args));
  const make=(tag,className,text)=>{const node=doc.createElement(tag);if(className)node.className=className;if(text!==undefined)node.textContent=text;return node;};
  const root=make('section','panel rates-credit');root.id='rates-credit-panel';root.setAttribute('aria-labelledby','rates-credit-title');
  const details=make('details','rates-credit-details');details.open=true;
  let backing=storage;if(backing===undefined){try{backing=globalThis.localStorage;}catch{backing=null;}}
  try{details.open=backing?.getItem(RATES_CREDIT_EXPANDED_KEY)!=='closed';}catch{}
  const summary=make('summary','rates-credit-summary'),title=make('h2'),toggle=make('span','rates-credit-toggle');title.id='rates-credit-title';toggle.setAttribute('aria-hidden','true');summary.append(title,toggle);
  const content=make('div','rates-credit-content'),toolbar=make('div','rates-credit-toolbar'),refresh=make('button','button secondary');refresh.id='rates-credit-refresh';refresh.type='button';
  const more=make('details','rates-credit-more'),moreSummary=make('summary','rates-credit-more-summary'),contexts=make('div','rates-credit-contexts'),note=make('p','rates-credit-help'),help=make('p','rates-credit-help'),coverage=make('p','rates-credit-help');
  more.id='rates-credit-more';moreSummary.id='rates-credit-more-toggle';more.open=false;more.append(moreSummary,contexts,help,note,coverage);toolbar.append(more,refresh);
  const grid=make('div','rates-credit-grid'),status=make('p','rates-credit-status');status.id='rates-credit-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');
  const hyCard=make('article','rates-credit-card hy-credit-card'),hyHeading=make('h3'),hyUnit=make('p','hy-credit-unit'),hyQuoteHost=make('div','hy-credit-quote-host'),hyOpen=make('button','hy-credit-open'),hyLinks=make('div','hy-credit-links'),hyAttribution=make('a','rates-credit-source'),hyOfficial=make('a','rates-credit-source');
  hyCard.dataset.ratesCredit='hy_oas';hyQuoteHost.id='hy-credit-quote';hyOpen.id='hy-credit-open';hyOpen.type='button';hyOpen.setAttribute('aria-controls','hy-credit-chart-details');hyAttribution.href=HY_CREDIT_LINK;hyAttribution.textContent='TradingView';hyOfficial.href=sourceLinks.hy_oas;
  for(const link of [hyAttribution,hyOfficial]){link.target='_blank';link.rel='noopener noreferrer';}hyLinks.append(hyAttribution,make('span',null,' · '),hyOfficial);hyCard.append(hyHeading,hyUnit,hyQuoteHost,hyOpen,hyLinks);
  grid.append(make('article'),make('article'),make('article'),hyCard);
  const hyChartDetails=make('details','hy-credit-chart-details'),hyChartSummary=make('summary'),hyChartIntro=make('p','rates-credit-help'),hyDateNote=make('p','rates-credit-help'),hyChartHost=make('div','hy-credit-chart-host'),hyProviderNote=make('p','rates-credit-help'),hyChartLink=make('a','rates-credit-source');
  hyChartDetails.id='hy-credit-chart-details';hyChartDetails.hidden=true;hyChartDetails.open=false;hyChartHost.id='hy-credit-chart';hyChartLink.href=HY_CREDIT_LINK;hyChartLink.target='_blank';hyChartLink.rel='noopener noreferrer';hyChartLink.textContent='TradingView';hyChartDetails.append(hyChartSummary,hyChartIntro,hyDateNote,hyChartHost,hyProviderNote,hyChartLink);
  content.append(grid,hyChartDetails,toolbar,status);details.append(summary,content);root.append(details);
  const overview=doc.getElementById('market-overview'),sentinel=overview?.previousElementSibling;
  if(sentinel?.classList.contains('market-overview-sentinel'))sentinel.before(root);else if(overview)overview.before(root);else main.insertBefore(root,main.querySelector('section'));
  let timer=null,controller,privateController,accessObserved=false;
  const language=()=>getLanguage()==='zh'?'zh':'en';
  const checkedTime=value=>value?new Intl.DateTimeFormat(language()==='zh'?'zh-CN':'en-US',{timeZone:'America/New_York',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(value))+' ET':null;
  const hyWidget=createHyCreditWidget({document:doc,quoteHost:hyQuoteHost,chartHost:hyChartHost});
  const owner=()=>privateController?.state.authorized===true;
  function renderHyWidget(){
    const w=ratesCreditWords(language());hyHeading.textContent=w.names.hy_oas;hyHeading.title=w.descriptions.hy_oas;hyUnit.textContent=w.hyUnit;hyOfficial.textContent=w.hyOfficial;hyChartSummary.textContent=w.hyChartTitle;hyChartIntro.textContent=w.hyUnits;hyDateNote.textContent=w.hyDate;hyProviderNote.textContent=w.hyProvider;
    hyOpen.textContent=hyChartDetails.open?w.hyClose:w.hyOpen;hyOpen.setAttribute('aria-expanded',String(hyChartDetails.open));
    if(owner()){hyChartDetails.open=false;hyChartDetails.hidden=true;}
    hyWidget.update({language:language(),theme:doc.documentElement?.dataset?.theme==='light'?'light':'dark',quoteVisible:!owner()&&details.open,chartVisible:!owner()&&details.open&&hyChartDetails.open&&!hyChartDetails.hidden});
  }
  function refreshButton(state){
    if(timer!==null){win.clearTimeout(timer);timer=null;}
    const privateState=privateController?.state,personal=owner(),w=ratesCreditWords(language());
    const remaining=Math.max(0,Math.ceil((Math.max(state.cooldownUntil,personal?privateState.cooldownUntil:0)-now())/1000));
    const busy=state.busy||personal&&privateState.busy;
    refresh.disabled=busy||!state.canRefresh||personal&&!privateState.canRefresh||remaining>0;refresh.textContent=busy?w.refreshing:remaining?w.cooldown(remaining):w.refresh;
    refresh.title=state.canRefresh?'':w.noPermission;
    if(remaining&&!busy)timer=win.setTimeout(()=>{timer=null;refreshButton(state);},Math.min(1000,Math.max(1,remaining*1000)));
  }
  function makeNumberCard(item,failed=false){
    const lang=language(),w=ratesCreditWords(lang),personal=item.id==='hy_oas',card=make('article','rates-credit-card');card.dataset.ratesCredit=item.id;
    const heading=make('h3',null,w.names[item.id]);heading.title=w.descriptions[item.id];
    const spread=item.id==='us10y2y',value=make('strong','rates-credit-value',ratesCreditNumber(item.value===null?null:spread?item.value*100:item.value,{language:lang,signed:spread,bp:spread}));
    const dataDate=make('p','rates-credit-date'),dateValue=make('time',null,item.date||'—');if(item.date)dateValue.dateTime=item.date;dataDate.append(make('span',null,w.dataDate+' · '),dateValue);card.append(heading,value,dataDate);
    const changes=make('dl','rates-credit-changes');
    for(const [key,label,comparison]of [['change1dBp',w.day,'comparison1dDate'],['change5dBp',personal?w.hyFive:w.five,'comparison5dDate']]){
      const row=make('div'),term=make('dt',null,label),detail=make('dd'),comparisonDate=item[comparison],change=comparisonDate?item[key]:null;
      const number=make('span',null,ratesCreditNumber(change,{language:lang,signed:true,bp:true}));number.title=comparisonDate?w.versus+' '+comparisonDate:key==='change5dBp'?w.noHistory:w.noComparison;
      detail.append(number);row.append(term,detail);changes.append(row);
    }
    card.append(changes);
    if(item.value===null)card.append(make('p','rates-credit-message',personal?w.hyPrivateEmpty:w.unavailable));else if(item.stale||failed)card.append(make('p','rates-credit-message',w.retained));
    const host=new URL(item.sourceUrl).hostname,sourceName=personal?w.iceFred:host==='www.federalreserve.gov'?w.federalReserve:host==='fred.stlouisfed.org'?w.fred:w.treasury;
    const source=make('a','rates-credit-source',sourceName);source.href=item.sourceUrl;source.target='_blank';source.rel='noopener noreferrer';card.append(source);if(personal)card.dataset.personal='true';return card;
  }
  function render(state){
    const lang=language(),w=ratesCreditWords(lang),personal=owner(),privateState=privateController?.state;
    root.setAttribute('aria-busy',String(state.busy||personal&&privateState.busy));title.textContent=w.title;toggle.textContent=details.open?w.collapse:w.expand;moreSummary.textContent=w.details;note.textContent=w.noSignal;help.textContent=w.help;refreshButton(state);
    const payload=state.payload,items=payload?.items||normalizeRatesCredit({items:RATES_CREDIT_IDS.map(id=>({id,status:id==='hy_oas'?'permission_required':'unavailable'}))}).items;
    items.filter(item=>item.id!=='hy_oas').forEach((item,index)=>grid.replaceChild(makeNumberCard(item,state.failed),grid.children[index]));
    const privateItem=privateState?.payload?.item||normalizeRatesCredit({items:[{id:'hy_oas',status:'unavailable'}]}).items.find(item=>item.id==='hy_oas');
    grid.replaceChild(personal?makeNumberCard(privateItem,privateState.failed):hyCard,grid.children[3]);renderHyWidget();
    contexts.replaceChildren(...items.map(publicItem=>{
      const item=personal&&publicItem.id==='hy_oas'?privateItem:publicItem;
      const block=make('section','rates-credit-context');block.dataset.ratesDetail=item.id;block.append(make('h3',null,w.names[item.id]),make('p',null,w.descriptions[item.id]));
      if(item.id==='hy_oas'){block.append(make('p',null,personal?w.hyPrivateHelp:w.hyProvider));if(!personal)return block;block.append(make('p',null,w.hyPrivateUnits));}
      const comparisons=make('dl');
      for(const [label,value]of [[w.dataDate,item.date||'—'],[w.day,item.comparison1dDate?w.versus+' '+item.comparison1dDate:w.noComparison],[item.id==='hy_oas'?w.hyFive:w.five,item.comparison5dDate?w.versus+' '+item.comparison5dDate:w.noHistory],[w.checked,checkedTime(item.checkedAt)||'—']]){
        const row=make('div');row.append(make('dt',null,label),make('dd',null,value));comparisons.append(row);
      }
      block.append(comparisons);return block;
    }));
    const count=items.filter(item=>item.id!=='hy_oas'&&numeric(item.value)!==null).length;
    coverage.textContent=personal?w.hyPrivateReady(count):w.ready(count);
    status.textContent=state.busy?(payload?w.refreshing:w.loading):state.failed?w.failed:personal&&privateState.failed?w.hyPrivateFailed:count?'':w.noCache;status.hidden=!status.textContent;
    root.classList.toggle('has-warning',state.failed||personal&&privateState.failed);
  }
  controller=createRatesCreditController({fetcher:request,now,onChange:render});
  privateController=createAdminHyCreditController({fetcher:request,now,onChange:()=>render(controller.state)});
  function applyAccess(value){if(typeof value?.authenticated!=='boolean'||typeof value?.publicReadOnly!=='boolean'){controller.setAccess(value);return;}accessObserved=true;controller.setAccess(value);privateController.setAccess(value);}
  async function readAccess(){
    try{const response=await request('/api/access',{method:'GET',credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(12000)});if(!response.ok)return;const value=await response.json();if(!accessObserved)applyAccess(value);}catch{/* Unknown access remains public; never infer owner rights from a failed request. */}
  }
  async function load(refresh=false){return Promise.all([controller.load(refresh),...(owner()?[privateController.load(refresh)]:[])]);}
  details.addEventListener('toggle',()=>{try{backing?.setItem(RATES_CREDIT_EXPANDED_KEY,details.open?'open':'closed');}catch{}toggle.textContent=details.open?ratesCreditWords(language()).collapse:ratesCreditWords(language()).expand;renderHyWidget();});
  hyOpen.addEventListener('click',()=>{if(owner())return;const open=!hyChartDetails.open;hyChartDetails.hidden=!open;hyChartDetails.open=open;renderHyWidget();if(open)hyChartDetails.scrollIntoView?.({block:'nearest',behavior:'instant'});});
  hyChartDetails.addEventListener('toggle',()=>{hyChartDetails.hidden=owner()||!hyChartDetails.open;renderHyWidget();});
  refresh.addEventListener('click',()=>{void load(true);});
  win.addEventListener('pcr-language-change',()=>render(controller.state));win.addEventListener('pcr-theme-change',renderHyWidget);
  win.addEventListener('pcr-access-change',event=>applyAccess(event.detail));
  win.addEventListener('pcr-data-refresh',()=>{void load(false);});
  win.addEventListener('pagehide',()=>{privateController.clear();if(timer!==null){win.clearTimeout(timer);timer=null;}});
  win.addEventListener('pageshow',event=>{if(event.persisted){accessObserved=false;void readAccess();}});
  render(controller.state);void controller.load(false);void readAccess();
  return {root,details,controller,privateController,render:()=>render(controller.state),load};
}

if(typeof document!=='undefined'&&document.body?.dataset.page==='dashboard')mountRatesCredit();
