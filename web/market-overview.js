import {getLanguage,t} from './i18n.js';
import {appendMarketReferences} from './market-reference-view.js';

const main=document.querySelector('main');
if(main){
  const panel=document.createElement('section');panel.id='market-overview';panel.className='panel market-overview';panel.setAttribute('aria-labelledby','market-overview-title');
  panel.innerHTML='<div class="market-head"><div><h2 id="market-overview-title"></h2><p id="market-overview-note"></p></div><div class="market-actions"><button id="market-pin" class="button secondary" type="button"></button><button id="market-refresh" class="button secondary" type="button"></button></div></div><div id="market-quotes" class="market-grid" aria-live="polite"></div><p id="market-status" class="market-source-line" role="status"></p>';
  let shortcuts=null;
  if(document.getElementById('watchlist-panel')){
    shortcuts=document.createElement('nav');shortcuts.id='market-shortcuts';shortcuts.className='market-shortcuts';
    for(const [key,id,hash,label]of [['macro','market-overall-jump','cboe-panel','navMarketPcr'],['etf','market-etf-jump','market-etf-reference','navIndexEtfs'],['watchlist','market-watchlist-jump','watchlist-panel','navWatchlist'],['history','market-history-jump','history-panel','navHistory']]){
      const link=document.createElement('a');link.id=id;link.className='pcr-jump';link.href='#'+hash;link.dataset.pcrJump=key;link.dataset.shortcutLabel=label;
      if(['macro','etf'].includes(key)){link.setAttribute('aria-disabled','true');link.tabIndex=-1;link.dataset.disabledReason='navReferenceLoading';}
      shortcuts.append(link);
    }
    // Page-position shortcuts share the bar's first row; site navigation stays in .site-nav.
    panel.querySelector('.market-actions').before(shortcuts);
  }
  main.insertBefore(panel,main.querySelector('section'));
  // A zero-height sentinel marks where the floating bar starts to stick. Once
  // stuck it collapses to a compact strip; its height feeds scroll padding so
  // anchors, focused controls and sticky table headers are not covered.
  const sentinel=document.createElement('div');sentinel.className='market-overview-sentinel';sentinel.setAttribute('aria-hidden','true');panel.before(sentinel);
  let stuck=false;
  function syncOffset(){const floating=panel.classList.contains('is-floating'),height=floating?Math.ceil(panel.getBoundingClientRect().height)+8:0;document.documentElement.style.setProperty('--pcr-float-offset',height+'px');document.documentElement.style.scrollPaddingTop=floating?(height+12)+'px':'';}
  function setStuck(value){const next=!!value&&panel.classList.contains('is-floating');if(next===stuck)return;stuck=next;panel.classList.toggle('is-stuck',stuck);syncOffset();}
  // The observed area extends far below the viewport, so the only state change
  // is crossing the top edge; an instant jump from below to above still reports.
  if(typeof IntersectionObserver==='function')new IntersectionObserver(entries=>{for(const entry of entries)setStuck(!entry.isIntersecting&&entry.boundingClientRect.top<0);},{rootMargin:'0px 0px 100000px 0px'}).observe(sentinel);
  if(typeof ResizeObserver==='function')new ResizeObserver(syncOffset).observe(panel);else window.addEventListener('resize',syncOffset);
  let payload=null,busy=false,failure=false,pinned=true,lastLoad=0,cooldownUntil=0;
  try{pinned=localStorage.getItem('pcr-dashboard:market-sticky:v1')!=='off';}catch{}
  const ids=['sp500','nasdaq','dow','oil','gold','dxy','bitcoin'];
  const names={zh:{sp500:'标普 500',nasdaq:'纳斯达克综合',dow:'道琼斯',oil:'WTI 原油期货',gold:'COMEX 黄金期货',dxy:'美元指数 DXY',bitcoin:'比特币 BTC/USD'},en:{sp500:'S&P 500',nasdaq:'Nasdaq Composite',dow:'Dow Jones',oil:'WTI crude futures',gold:'COMEX gold futures',dxy:'U.S. Dollar Index · DXY',bitcoin:'Bitcoin · BTC/USD'}};
  const node=id=>document.getElementById(id);
  let referencePopup=null,referenceButton=null;
  function closeReference(){if(referenceButton){referenceButton.setAttribute('aria-expanded','false');referenceButton.removeAttribute('aria-controls');}referencePopup?.remove();referencePopup=null;referenceButton=null;}
  function showReference(button,view){
    if(referenceButton===button){closeReference();return;}
    closeReference();referenceButton=button;referencePopup=document.createElement('div');referencePopup.className='market-reference-popup';referencePopup.id='market-reference-popup';referencePopup.setAttribute('role','dialog');referencePopup.setAttribute('aria-label',view.label);
    const title=document.createElement('strong');title.textContent=view.label;const close=document.createElement('button');close.type='button';close.className='market-reference-close';close.textContent='×';close.setAttribute('aria-label',view.closeLabel);close.addEventListener('click',()=>{closeReference();button.focus();});
    const list=document.createElement('dl');for(const [label,value]of view.rows){const row=document.createElement('div'),term=document.createElement('dt'),detail=document.createElement('dd');term.textContent=label;detail.textContent=value;row.append(term,detail);list.append(row);}
    referencePopup.append(title,close,list);for(const note of view.notes){const line=document.createElement('p');line.textContent=note;referencePopup.append(line);}document.body.append(referencePopup);
    const r=button.getBoundingClientRect(),width=referencePopup.getBoundingClientRect().width;referencePopup.style.left=Math.max(8,Math.min(r.left,innerWidth-width-8))+'px';
    const height=referencePopup.getBoundingClientRect().height;referencePopup.style.top=(r.bottom+height+8<=innerHeight?r.bottom+5:Math.max(8,r.top-height-5))+'px';button.setAttribute('aria-expanded','true');button.setAttribute('aria-controls',referencePopup.id);
  }
  document.addEventListener('click',event=>{if(referencePopup&&!referencePopup.contains(event.target)&&event.target!==referenceButton)closeReference();});
  document.addEventListener('keydown',event=>{if(event.key==='Escape'&&referencePopup){const button=referenceButton;closeReference();button?.focus();}});
  window.addEventListener('resize',closeReference);
  // The compact strip can change position independently of its quote button.
  // Close a detached detail panel on page/grid scroll, while allowing its own scroll.
  window.addEventListener('scroll',event=>{if(referencePopup&&!referencePopup.contains(event.target))closeReference();},true);
  const words=()=>getLanguage()==='en'?{
    title:'Market overview',note:'Source snapshots · Quotes may be delayed',pin:'Float while scrolling',unpin:'Floating',refresh:'Refresh quotes',loading:'Checking market quotes…',failed:'Quotes could not be refreshed. Previously loaded observations retain their own timestamps.',partial:'Some quotes are unavailable or retained from an earlier check.',source:'Yahoo Finance',checked:'Checked',reference:'Change versus the source’s previous close; futures use the named contract. BTC change is not a rolling 24h return.',cryptoBasis:'Source previous close · 24/7',cryptoNote:'BTC/USD trades continuously. Change uses Yahoo’s previous close, not a rolling 24-hour return. Quote times are displayed in New York time.',dxyBasis:'ICE index · via Yahoo',chartLink:'Open the chart on Yahoo Finance (new tab)',dxyNote:'The U.S. Dollar Index is compiled by ICE. This site reads it from Yahoo Finance, which is not an official ICE feed; the value may be delayed or unavailable.',quoteTime:'Quote',regular:'Regular session',old:'Retained',missing:'Unavailable',noPrice:'No verified quote',
  }:{title:'行情概览',note:'供应商行情快照 · 可能延迟',pin:'悬浮显示',unpin:'已悬浮',refresh:'刷新行情',loading:'正在检查市场行情…',failed:'行情更新失败；保留此前数据及其原有时间。',partial:'部分行情尚未取得，或保留了此前快照。',source:'Yahoo Finance',checked:'检查',reference:'涨跌相对源前收价；期货使用注明的源合约。BTC 涨跌不是滚动24小时收益。',cryptoBasis:'源前收 · 24/7',cryptoNote:'BTC/USD 全天候交易。涨跌相对 Yahoo 源前收价，不是滚动24小时收益；行情时间以美东显示。',dxyBasis:'ICE 指数 · 经 Yahoo',chartLink:'在 Yahoo Finance 查看走势图（新标签页）',dxyNote:'美元指数由 ICE 编制；本站经 Yahoo Finance 取得，并非 ICE 官方行情，可能延迟或暂时取不到。',quoteTime:'行情时间',regular:'常规时段报价',old:'保留快照',missing:'未取得',noPrice:'暂无可核实行情'};
  function time(value){const stamp=new Date(value);if(!value||!Number.isFinite(stamp.valueOf()))return '—';return new Intl.DateTimeFormat(getLanguage()==='en'?'en-US':'zh-CN',{timeZone:'America/New_York',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).format(stamp)+' ET';}
  function refreshControl(){const remaining=Math.max(0,Math.ceil((cooldownUntil-Date.now())/1000)),w=words();node('market-refresh').disabled=busy||remaining>0;node('market-refresh').textContent=busy?w.loading:remaining>0?(getLanguage()==='en'?`Refresh in ${remaining}s`:`${remaining} 秒后可刷新`):w.refresh;}
  function render(){
    closeReference();
    const w=words(),language=getLanguage()==='en'?'en':'zh';
    if(shortcuts){shortcuts.setAttribute('aria-label',t('navPcrSections'));for(const link of shortcuts.children){link.textContent=t(link.dataset.shortcutLabel);link.title=link.dataset.disabledReason?t(link.dataset.disabledReason):link.textContent;}}
    node('market-overview-title').textContent=w.title;node('market-overview-note').textContent=w.note;
    panel.classList.toggle('is-floating',pinned);setStuck(pinned&&sentinel.getBoundingClientRect().top<0);syncOffset();node('market-pin').textContent=pinned?w.unpin:w.pin;node('market-pin').setAttribute('aria-pressed',String(pinned));
    refreshControl();
    const quotes=Array.isArray(payload?.quotes)?payload.quotes:[];
    node('market-quotes').replaceChildren(...ids.map(id=>{
      const quote=quotes.find(item=>item.id===id),card=document.createElement('article');card.className='market-card';card.dataset.market=id;if(quote?.stale)card.classList.add('is-stale');
      const heading=document.createElement('h3'),sourceUrl=typeof quote?.sourceUrl==='string'&&/^https:\/\/finance\.yahoo\.com\/quote\/[A-Za-z0-9%.=-]+$/.test(quote.sourceUrl)?quote.sourceUrl:null;
      // Only the fixed Yahoo quote page is linked; it opens the provider's own chart in a new tab.
      if(sourceUrl){const link=document.createElement('a');link.className='market-source-link';link.href=sourceUrl;link.target='_blank';link.rel='noopener noreferrer';link.textContent=names[language][id];link.title=w.chartLink;link.setAttribute('aria-label',names[language][id]+' · '+w.chartLink);const mark=document.createElement('span');mark.className='market-source-mark';mark.setAttribute('aria-hidden','true');mark.textContent='↗';link.append(mark);heading.append(link);}
      else heading.textContent=names[language][id];
      const price=document.createElement('strong');price.className='market-price';price.textContent=Number.isFinite(quote?.price)?new Intl.NumberFormat(language==='en'?'en-US':'zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2,...(id==='bitcoin'?{style:'currency',currency:'USD'}:{})}).format(quote.price):'—';
      const change=document.createElement('span');change.className='market-change '+(quote?.changePercent>0?'market-up':quote?.changePercent<0?'market-down':'market-flat');change.textContent=Number.isFinite(quote?.changePercent)?(quote.changePercent>0?'+':'')+quote.changePercent.toFixed(2)+'%':'—';
      const stamp=document.createElement('small');stamp.textContent=quote?.marketTime?[`${['sp500','nasdaq','dow'].includes(id)?w.regular+' · ':''}${quote.stale?w.old+' · ':''}${time(quote.marketTime)}`,['oil','gold'].includes(id)?quote.contractName:'',id==='bitcoin'?w.cryptoBasis:'',id==='dxy'?w.dxyBasis:''].filter(Boolean).join(' · '):w.noPrice;
      card.title=[quote?.name,quote?.sourceUrl,quote?.marketTime?time(quote.marketTime):'',Number.isFinite(quote?.previousClose)?(language==='en'?'Previous close: ':'源前收：')+quote.previousClose:'',id==='bitcoin'?w.cryptoNote:'',id==='dxy'?w.dxyNote:''].filter(Boolean).join('\n');
      const contract=document.createElement('small');contract.className='market-contract';contract.textContent=['oil','gold'].includes(id)?quote?.contractName||quote?.name||'':quote?.symbol||'';
      card.append(heading,price,change);appendMarketReferences({document,host:card,references:quote?.references,language,onDetails:showReference});card.append(stamp,contract);return card;
    }));
    const partial=quotes.some(q=>q.stale||!Number.isFinite(q.price));panel.classList.toggle('has-issue',failure||partial);
    node('market-status').title=node('market-status').textContent=busy?w.loading:failure?w.failed:[partial?w.partial:'',w.source,payload?.checkedAt?w.checked+' '+time(payload.checkedAt):'',w.reference].filter(Boolean).join(' · ');
  }
  async function load(refresh=false){
    if(busy||(refresh&&Date.now()<cooldownUntil))return;busy=true;failure=false;render();
    try{
      const response=await fetch(refresh?'/api/market/refresh':'/api/market',{method:refresh?'POST':'GET',credentials:'same-origin',...(refresh?{headers:{'content-type':'application/json'},body:'{}'}:{}),signal:AbortSignal.timeout(25000)});
      const incoming=await response.json();if(!response.ok||!Array.isArray(incoming.quotes))throw Error('UNAVAILABLE');
      payload=incoming;failure=incoming.status==='failed';lastLoad=incoming.cached?(Date.parse(incoming.checkedAt)||Date.now()):Date.now();
      if(Number.isFinite(incoming.retryAfterSeconds)&&incoming.retryAfterSeconds>0&&incoming.retryAfterSeconds<=60)cooldownUntil=Date.now()+incoming.retryAfterSeconds*1000;
    }catch{failure=true;}finally{busy=false;render();}
  }
  node('market-pin').addEventListener('click',()=>{pinned=!pinned;try{localStorage.setItem('pcr-dashboard:market-sticky:v1',pinned?'on':'off');}catch{}render();});
  node('market-refresh').addEventListener('click',()=>load(true));
  window.addEventListener('pcr-language-change',render);
  window.addEventListener('pcr-data-refresh',event=>load(!event.detail?.alreadyRefreshed));
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&Date.now()-lastLoad>60000)load();});
  setInterval(()=>{if(!document.hidden&&Date.now()-lastLoad>60000)load();},60000);
  setInterval(()=>{if(!document.hidden)refreshControl();},1000);
  render();load();
}
