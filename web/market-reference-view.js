// These companion quotes keep their own source, clock and denominator.
const words={
  en:{future:'Futures',pre:'premarket',post:'after-hours',overnight:'overnight',missing:'unavailable',closed:'closed',old:'old',retained:'retained',unknown:'Session unconfirmed',price:'Price',change:'Change',basis:'Reference price',time:'Quote time',checked:'Checked',source:'Source',session:'Session',sessionDate:'Source session date',contract:'Contract',expiry:'Expiry',benchmark:'Benchmark',note:'Reference only: its percentage change is not the index change or a return since the overnight session began.',different:'Nasdaq-100 reference; the main quote is Nasdaq Composite.',show:'Show quote details',close:'Close'},
  zh:{future:'期货',pre:'盘前',post:'盘后',overnight:'隔夜',missing:'暂无',closed:'闭市',old:'旧',retained:'保留',unknown:'时段未确认',price:'价格',change:'涨跌',basis:'参考价',time:'报价时间',checked:'查询时间',source:'来源',session:'时段',sessionDate:'来源交易日',contract:'合约',expiry:'到期日',benchmark:'基准',note:'仅供参考：这里的涨跌不等于指数涨跌，也不一定是夜盘开盘以来的涨跌。',different:'纳指100参考；主报价为纳斯达克综合指数。',show:'查看报价详情',close:'关闭'},
};
const finite=value=>typeof value==='number'&&Number.isFinite(value);
const safe=value=>typeof value==='string'&&value.trim()?value.trim():null;
const percent=value=>finite(value)?(value>0?'+':'')+(Object.is(value,-0)?0:value).toFixed(2)+'%':'—';
const number=(value,language)=>finite(value)?new Intl.NumberFormat(language==='zh'?'zh-CN':'en-US',{minimumFractionDigits:2,maximumFractionDigits:2}).format(value):'—';
function dateTime(value,language){
  if(typeof value!=='string'||!Number.isFinite(Date.parse(value)))return '—';
  return new Intl.DateTimeFormat(language==='zh'?'zh-CN':'en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(value))+' ET';
}
export function marketReferenceView(value,{language='en',kind='future',fallbackSymbol=''}={}){
  const lang=language==='zh'?'zh':'en',w=words[lang],r=value&&typeof value==='object'?value:{},symbol=safe(r.symbol)||fallbackSymbol;
  const session=['pre','post','overnight'].includes(r.session)?r.session:null;
  const isFuture=kind==='future',shortSymbol=symbol.replace('=F',''),name=isFuture?shortSymbol:(shortSymbol+(session?(lang==='en'?' '+w[session]:w[session]):''));
  const available=finite(r.price)&&finite(r.changePercent)&&typeof r.marketTime==='string'&&Number.isFinite(Date.parse(r.marketTime));
  const old=r.stale===true||['historical','retained'].includes(r.quoteStatus),closed=r.marketStatus==='closed'||r.quoteStatus==='closed';
  const status=!available?(closed?w.closed:w.missing):old?w.old:closed?w.closed:'';
  const label=name+' '+(available?percent(r.changePercent):status)+(available&&status?' ('+status+')':'');
  const basisWords=lang==='zh'?{provider_previous_close:'来源前收',same_day_regular_close:'当日常规收盘',prior_regular_close:'此前常规收盘',provider_session_reference:'供应商时段参考价'}:{provider_previous_close:'Source previous close',same_day_regular_close:'Same-day regular close',prior_regular_close:'Prior regular close',provider_session_reference:'Source session reference'};
  const rows=[[w.price,number(r.price,lang)],[w.change,percent(r.changePercent)],[w.basis,number(r.referencePrice,lang)+(basisWords[r.changeBasis]?' · '+basisWords[r.changeBasis]:'')],[w.time,dateTime(r.marketTime,lang)],[w.checked,dateTime(r.checkedAt,lang)],[w.source,safe(r.source)||'—']];
  if(isFuture||session)rows.push([w.session,isFuture?w.future:w[session]]);
  if(safe(r.sourceSessionDate))rows.push([w.sessionDate,r.sourceSessionDate]);
  if(safe(r.contractName))rows.push([w.contract,r.contractName]);
  if(safe(r.expiryDate))rows.push([w.expiry,r.expiryDate]);
  if(safe(r.benchmark))rows.push([w.benchmark,r.benchmark]);
  if(!closed&&r.marketStatus==='unknown')rows.push([w.unknown,'']);
  const notes=[w.note,...(r.relationship==='different_benchmark_reference'?[w.different]:[])];
  return {label,title:[...rows.map(([key,value])=>key+': '+value),...notes].join('\n'),rows,notes,available,old,closed,
    positive:available&&r.changePercent>0,negative:available&&r.changePercent<0,kind,symbol,showLabel:w.show,closeLabel:w.close,
    benchmarkLabel:r.relationship==='different_benchmark_reference'?(lang==='en'?'100 ref.':'100参考'):null};
}

export function appendMarketReferences({document:doc,host,references,language='en',onDetails=()=>{}}){
  const pairs=[['future',references?.future],['etf',references?.etf]].filter(([,value])=>value&&typeof value==='object');
  if(!pairs.length)return null;
  const inline=doc.createElement('span');inline.className='market-reference-inline';
  for(const [kind,reference]of pairs){
    const view=marketReferenceView(reference,{language,kind}),separator=doc.createElement('span');separator.className='market-reference-separator';separator.textContent=' · ';separator.setAttribute('aria-hidden','true');
    const button=doc.createElement('button');button.type='button';button.className='market-reference';button.dataset.reference=kind;button.title=view.title;
    button.classList.toggle('is-reference-old',view.old);button.classList.toggle('market-up',view.positive);button.classList.toggle('market-down',view.negative);
    button.textContent=view.label;button.setAttribute('aria-label',view.label+' · '+view.showLabel);button.setAttribute('aria-expanded','false');button.setAttribute('aria-haspopup','dialog');
    button.addEventListener('click',event=>{event.stopPropagation();onDetails(button,view);});inline.append(separator,button);
  }
  const different=pairs.some(([,value])=>value.relationship==='different_benchmark_reference');
  if(different){const note=doc.createElement('span');note.className='market-reference-benchmark';note.textContent=language==='zh'?' · 100参考':' · 100 ref.';note.title=words[language==='zh'?'zh':'en'].different;inline.append(note);}
  host.append(inline);return inline;
}
