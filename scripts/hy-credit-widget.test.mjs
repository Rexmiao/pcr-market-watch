import test from 'node:test';
import assert from 'node:assert/strict';
import {HY_CREDIT_SYMBOL,HY_QUOTE_HEIGHT,hyCreditWidgetUrls,createHyCreditWidget} from '../web/hy-credit-widget.js';

const config=url=>JSON.parse(decodeURIComponent(new URL(url).hash.slice(1)));
class Host{constructor(){this.children=[];}replaceChildren(...children){this.children=children;}}
const fixture=()=>{const created=[],doc={createElement(tag){const element={tagName:tag.toUpperCase(),attributes:{},setAttribute(name,value){this.attributes[name]=String(value);}};created.push(element);return element;}},quoteHost=new Host(),chartHost=new Host();return {created,quoteHost,chartHost,widget:createHyCreditWidget({document:doc,quoteHost,chartHost})};};

test('fixed provider URLs retain the raw FRED daily series and absolute Momentum 1/5 studies',()=>{
  const urls=hyCreditWidgetUrls({language:'zh',theme:'light',publisher:'pcr.levyquant.ai'}),quote=config(urls.quote),chart=config(urls.chart);
  assert.equal(new URL(urls.quote).origin,'https://www.tradingview-widget.com');assert.equal(new URL(urls.quote).pathname,'/embed-widget/single-quote/');
  assert.equal(new URL(urls.chart).origin,'https://s.tradingview.com');assert.equal(new URL(urls.chart).pathname,'/widgetembed/');
  assert.equal(quote.symbol,HY_CREDIT_SYMBOL);assert.equal(chart.symbol,HY_CREDIT_SYMBOL);assert(!chart.symbol.includes('*100'));assert.equal(quote.height,HY_QUOTE_HEIGHT);assert.equal(quote.width,'100%');
  assert.equal(chart.interval,'D');assert.equal(chart.style,'2');assert.equal(chart.range,undefined);assert.equal(chart.save_image,'0');assert.equal(chart.allow_symbol_change,'0');
  assert.deepEqual(JSON.parse(chart.studies),[{id:'MOM@tv-basicstudies',inputs:{length:1}},{id:'MOM@tv-basicstudies',inputs:{length:5}}]);
  assert.equal(new URL(urls.chart).searchParams.get('locale'),'zh_CN');assert.equal(quote.colorTheme,'light');assert.equal(chart.theme,'light');
});

test('normal updates preserve the live quote frame and do not create a hidden chart',()=>{
  const f=fixture();f.widget.update({quoteVisible:true,chartVisible:false,language:'en',theme:'dark'});const quote=f.widget.frames.quote;
  assert.equal(f.created.length,1);assert.equal(f.widget.frames.chart,null);assert.equal(quote.tagName,'IFRAME');assert.equal(quote.height,'101');assert.equal(quote.loading,'lazy');assert.match(quote.title,/TradingView/);
  f.widget.update({quoteVisible:true,chartVisible:false,language:'en',theme:'dark'});assert.equal(f.widget.frames.quote,quote);assert.equal(f.created.length,1);
  f.widget.update({quoteVisible:true,chartVisible:true,language:'en',theme:'dark'});assert.equal(f.widget.frames.quote,quote);assert.equal(f.created.length,2);assert.equal(f.widget.frames.chart.height,'500');
  f.widget.update({quoteVisible:true,chartVisible:false,language:'en',theme:'dark'});assert.equal(f.widget.frames.chart,null);assert.equal(f.widget.frames.quote,quote);assert.equal(f.created.length,2);
});

test('closing clears frames without new loads; closed language/theme changes remain inert',()=>{
  const f=fixture();f.widget.update({quoteVisible:true,chartVisible:true,language:'en',theme:'dark'});assert.equal(f.created.length,2);
  f.widget.update({quoteVisible:false,chartVisible:false,language:'en',theme:'dark'});assert.equal(f.quoteHost.children.length,0);assert.equal(f.chartHost.children.length,0);assert.equal(f.created.length,2);
  f.widget.update({quoteVisible:false,chartVisible:false,language:'zh',theme:'light'});assert.equal(f.created.length,2);
  f.widget.update({quoteVisible:true,chartVisible:false,language:'zh',theme:'light'});assert.equal(f.created.length,3);assert.match(f.widget.frames.quote.src,/locale=zh_CN/);assert.equal(config(f.widget.frames.quote.src).colorTheme,'light');
  f.widget.destroy();assert.deepEqual(f.widget.frames,{quote:null,chart:null});assert.equal(f.created.length,3);
});
