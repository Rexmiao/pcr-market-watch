// Provider-owned documents render the HY observations. The application never
// reads, transforms, proxies or stores data from these cross-origin frames.
export const HY_CREDIT_SYMBOL='FRED:BAMLH0A0HYM2';
export const HY_QUOTE_HEIGHT=101;
export const HY_CHART_HEIGHT=500;
export const HY_CREDIT_LINK='https://www.tradingview.com/symbols/FRED-BAMLH0A0HYM2/';

function settings(value={}){
  const language=value.language==='zh'?'zh':'en',theme=value.theme==='light'?'light':'dark';
  let publisher='localhost';try{const host=String(value.publisher||globalThis.location?.hostname||'localhost');publisher=new URL('https://'+host).hostname;}catch{}
  return {language,locale:language==='zh'?'zh_CN':'en',theme,publisher};
}
export function hyCreditWidgetUrls(value={}){
  const {locale,theme,publisher}=settings(value),attribution={utm_source:publisher,utm_medium:'widget_new'};
  const quote={symbol:HY_CREDIT_SYMBOL,width:'100%',height:HY_QUOTE_HEIGHT,isTransparent:false,colorTheme:theme,...attribution,utm_campaign:'single-quote'};
  const chart={symbol:HY_CREDIT_SYMBOL,frameElementId:'hy-credit-chart-frame',interval:'D',allow_symbol_change:'0',save_image:'0',details:'0',hide_top_toolbar:'0',withdateranges:'0',theme,style:'2',timezone:'America/New_York',
    studies:JSON.stringify([{id:'MOM@tv-basicstudies',inputs:{length:1}},{id:'MOM@tv-basicstudies',inputs:{length:5}}]),studies_overrides:'{}',...attribution,utm_campaign:'chart',utm_term:HY_CREDIT_SYMBOL};
  return {quote:'https://www.tradingview-widget.com/embed-widget/single-quote/?locale='+locale+'#'+encodeURIComponent(JSON.stringify(quote)),
    chart:'https://s.tradingview.com/widgetembed/?hideideas=1&overrides=%7B%7D&enabled_features=%5B%5D&disabled_features=%5B%5D&locale='+locale+'#'+encodeURIComponent(JSON.stringify(chart))};
}

export function createHyCreditWidget({document:doc=globalThis.document,quoteHost,chartHost}={}){
  if(!doc||!quoteHost||!chartHost)throw new TypeError('Widget hosts are required.');
  const slots={quote:{host:quoteHost,frame:null,url:null},chart:{host:chartHost,frame:null,url:null}};
  function update(value={}){
    const normalized=settings(value),urls=hyCreditWidgetUrls(normalized);
    for(const kind of ['quote','chart']){
      const slot=slots[kind],visible=value[kind+'Visible']===true;
      if(!visible){if(slot.frame){slot.host.replaceChildren();slot.frame=null;slot.url=null;}continue;}
      if(slot.frame&&slot.url===urls[kind])continue;
      const frame=doc.createElement('iframe');frame.id='hy-credit-'+kind+'-frame';frame.className='hy-credit-frame hy-credit-'+kind+'-frame';
      frame.title=normalized.language==='zh'?(kind==='quote'?'TradingView 高收益债信用利差报价':'TradingView 高收益债日线与前1／5个观察值的绝对变化'):(kind==='quote'?'TradingView High-Yield Credit Spread Quote':'TradingView Daily High-Yield Spread and 1/5-Observation Absolute Changes');
      frame.width='100%';frame.height=String(kind==='quote'?HY_QUOTE_HEIGHT:HY_CHART_HEIGHT);frame.loading='lazy';frame.referrerPolicy='strict-origin-when-cross-origin';
      frame.setAttribute('frameborder','0');if(kind==='chart')frame.setAttribute('allowfullscreen','');
      frame.src=urls[kind];slot.host.replaceChildren(frame);slot.frame=frame;slot.url=urls[kind];
    }
  }
  return {update,destroy(){update({});},get frames(){return {quote:slots.quote.frame,chart:slots.chart.frame};}};
}
