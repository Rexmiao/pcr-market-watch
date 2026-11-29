import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {marketReferenceView,appendMarketReferences} from '../web/market-reference-view.js';

const sample={symbol:'ES=F',kind:'future',benchmark:'S&P 500',price:7060.25,referencePrice:7000,changePercent:.860714,changeBasis:'provider_previous_close',marketTime:'2026-11-30T23:42:00Z',checkedAt:'2026-11-30T23:43:00Z',sourceSessionDate:'2026-11-30',source:'Yahoo Finance',contractName:'E-mini S&P 500 Dec26',session:'futures',marketStatus:'open',quoteStatus:'current',stale:false};
test('inline labels stay compact while hover and tap details retain exact price, own clock, contract and denominator',()=>{
  const view=marketReferenceView(sample);
  assert.equal(view.label,'ES +0.86%');
  assert(view.title.includes('Price: 7,060.25'));
  assert(view.title.includes('11/30/2026, 18:42 ET'));
  assert(view.title.includes('11/30/2026, 18:43 ET'));
  assert(view.title.includes('E-mini S&P 500 Dec26'));
  assert(view.title.includes('Source previous close'));
  assert(view.title.includes('Session: Futures'));
  assert(!view.title.includes('provider_previous_close'));
  assert(view.title.includes('Source session date: 2026-11-30'));
  assert(view.notes[0].includes('not the index change'));
  const zh=marketReferenceView(sample,{language:'zh'});
  assert(zh.title.includes('价格: 7,060.25'));assert(zh.title.includes('期货'));assert(zh.notes[0].includes('不等于指数涨跌'));
});
test('ETF premarket, after-hours and true overnight quotes cannot silently change sessions',()=>{
  for(const [session,label,zh]of [['pre','premarket','盘前'],['post','after-hours','盘后'],['overnight','overnight','隔夜']]){
    const quote={...sample,symbol:'SPY',session,changeBasis:'same_day_regular_close'};
    const en=marketReferenceView(quote,{kind:'etf'}),cn=marketReferenceView(quote,{kind:'etf',language:'zh'});
    assert.equal(en.label,`SPY ${label} +0.86%`);assert.equal(cn.label,`SPY${zh} +0.86%`);
  }
  const post=marketReferenceView({...sample,symbol:'SPY',session:'post',quoteStatus:'historical',stale:true},{kind:'etf'});
  assert.equal(post.label,'SPY after-hours +0.86% (old)');assert(!post.label.includes('overnight'));
});
test('closed, retained and unavailable quotes are explicit, and missing values are never zero',()=>{
  const closed=marketReferenceView({...sample,price:null,changePercent:null,marketTime:null,marketStatus:'closed',quoteStatus:'closed'});
  assert.equal(closed.label,'ES closed');assert(!closed.title.includes('0.00%'));assert(closed.title.includes('Price: —'));
  const unavailable=marketReferenceView({...sample,marketTime:null});assert.equal(unavailable.label,'ES unavailable');
  const partial=marketReferenceView({...sample,changePercent:null});assert.equal(partial.label,'ES unavailable');assert(partial.title.includes('Price: 7,060.25'));assert(partial.title.includes('Change: —'));
  for(const status of ['historical','retained'])assert.equal(marketReferenceView({...sample,quoteStatus:status}).label,'ES +0.86% (old)');
  assert.equal(marketReferenceView({...sample,changePercent:-0}).label,'ES 0.00%');
});
test('Nasdaq-100 reference is labelled independently of Nasdaq Composite',()=>{
  const view=marketReferenceView({...sample,symbol:'NQ=F',benchmark:'Nasdaq-100',relationship:'different_benchmark_reference'});
  assert.equal(view.benchmarkLabel,'100 ref.');assert(view.title.includes('main quote is Nasdaq Composite'));
  assert.equal(marketReferenceView({...sample,relationship:'different_benchmark_reference'},{language:'zh'}).benchmarkLabel,'100参考');
});
class Element{
  constructor(tag){this.tag=tag;this.children=[];this.dataset={};this.attributes={};this.handlers={};this.classes=new Set();this.classList={toggle:(name,on)=>on?this.classes.add(name):this.classes.delete(name)};}
  append(...children){this.children.push(...children);}
  setAttribute(key,value){this.attributes[key]=value;}
  addEventListener(key,handler){this.handlers[key]=handler;}
}
test('references append only an inline span with two accessible clickable details, preserving main fields',()=>{
  const doc={createElement:tag=>new Element(tag)},host=new Element('article'),main=new Element('strong');main.textContent='7,297.49';host.append(main);
  let details;
  const references={future:{...sample,symbol:'NQ=F',relationship:'different_benchmark_reference'},etf:{...sample,symbol:'QQQ',session:'post',relationship:'different_benchmark_reference'}};
  const inline=appendMarketReferences({document:doc,host,references,onDetails:(button,view)=>{details={button,view};}});
  assert.equal(host.children.length,2);assert.equal(main.textContent,'7,297.49');assert.equal(inline.tag,'span');
  const buttons=inline.children.filter(child=>child.tag==='button');assert.equal(buttons.length,2);assert(buttons.every(button=>button.attributes['aria-expanded']==='false'&&button.attributes['aria-haspopup']==='dialog'));
  buttons[0].handlers.click({stopPropagation(){}});assert.equal(details.view.rows[0][1],'7,060.25');assert.equal(details.button,buttons[0]);
  assert(inline.children.some(child=>child.textContent===' · 100 ref.'));
  assert.equal(appendMarketReferences({document:doc,host,references:null}),null);
});
test('overview integrates popup details and closes them as scrolling moves the anchor',async()=>{
  const source=await readFile(new URL('../web/market-overview.js',import.meta.url),'utf8');
  assert(source.includes("referencePopup.setAttribute('role','dialog')"));
  assert(source.includes('for(const [label,value]of view.rows)'));
  assert(source.includes("window.addEventListener('scroll'"));
  assert(source.includes('references:quote?.references'));
});
