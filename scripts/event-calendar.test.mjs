import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as cal from '../web/event-calendar-model.js';
import * as keyDates from '../web/key-dates.js';
import {t} from '../web/i18n.js';
import {publicStaticPath,createPublicAccessHandler} from './public-access.mjs';

const read=path=>fs.readFileSync(new URL('../web/'+path,import.meta.url),'utf8');
const event=(overrides={})=>({id:'cpi-2026-12-10',date:'2026-12-10',time:'08:30',category:'cpi',importance:1,title_en:'Consumer Price Index (CPI), November 2026',title_zh:'消费者价格指数（CPI）（2026年11月）',tickers:[],period:'2026-11',status:'confirmed',origin:'official',source_name:'U.S. Bureau of Labor Statistics',source_url:'https://www.bls.gov/schedule/news_release/cpi.htm',note_en:'',note_zh:'',updated_at:null,...overrides});
const doc=(events,extra={})=>({schema:'levyquant-calendar/1',generated_at:'2026-11-30T15:00:00Z',timezone:'America/New_York',categories:{cpi:{en:'Inflation (CPI)',zh:'通胀（CPI）'},fomc:{en:'Fed decision',zh:'美联储决议'}},events,editorial:{label:'editorial',by_category:{cpi:{why_en:'Main inflation reading.',why_zh:'最主要的通胀数据。'}}},month_notes:{label:'editorial',notes:{'2026-12':{en:'Busy month.',zh:''}}},gaps:[],...extra});

test('calendar documents must use schema levyquant-calendar/1',()=>{
  for(const bad of [null,[],{},{schema:'levyquant-calendar/2',events:[]},{schema:'levyquant-calendar/1'}])assert.throws(()=>cal.normalizeCalendar(bad),/CALENDAR_SCHEMA/);
  assert.equal(cal.normalizeCalendar(doc([])).events.length,0);
});

test('malformed events are skipped, duplicates dropped and links limited to https',()=>{
  const result=cal.normalizeCalendar(doc([
    event(),event(),
    event({id:'bad-date',date:'2026-02-30'}),event({id:'bad-importance',importance:4}),event({id:'no-title',title_en:'',title_zh:''}),
    event({id:'http-link',date:'2026-12-11',source_url:'http://example.com/x'}),
    event({id:'js-link',date:'2026-12-11',source_url:'javascript:alert(1)'}),
    event({id:'zh-only',date:'2026-12-12',title_en:'',title_zh:'只有中文',category:'unknown',tickers:['NVDA','bad ticker','<b>']}),
  ]));
  assert.deepEqual(result.events.map(item=>item.id),['cpi-2026-12-10','http-link','js-link','zh-only']);
  assert.equal(result.events[1].sourceUrl,'');assert.equal(result.events[2].sourceUrl,'');
  const zh=result.events[3];assert.equal(zh.title.en,'只有中文');assert.equal(zh.category,'other');assert.deepEqual(zh.tickers,['NVDA']);
});

test('events sort by date, known time first, then importance and keep editorial, manual and tentative markers',()=>{
  const result=cal.normalizeCalendar(doc([
    event({id:'b',date:'2026-12-04',time:null,importance:2,category:'sec_filing',status:'tentative',tickers:['NVDA']}),
    event({id:'a',date:'2026-12-04',time:'08:30',importance:1,category:'nfp'}),
    event({id:'m',date:'2026-12-01',time:'10:00',importance:3,origin:'manual',note_en:'Watch quits.',note_zh:''}),
  ],{gaps:['BEA release schedule','  ',7]}));
  assert.deepEqual(result.events.map(item=>item.id),['m','a','b']);
  assert.equal(result.events[0].manual,true);assert.equal(result.events[2].tentative,true);
  assert.deepEqual(result.gaps,['BEA release schedule']);
  assert.equal(cal.localized(result.why.cpi,'zh'),'最主要的通胀数据。');
  assert.equal(cal.localized(result.monthNotes['2026-12'],'en'),'Busy month.');assert.equal(cal.localized(result.monthNotes['2026-12'],'zh'),'');
  assert.equal(cal.localized(result.events[0].note,'en'),'Watch quits.');
});

test('importance drives the day mark: 1 strong, 2 light, 3 subtle',()=>{
  assert.equal(cal.dayLevel([]),'none');assert.equal(cal.dayLevel([{importance:3}]),'subtle');
  assert.equal(cal.dayLevel([{importance:3},{importance:2}]),'light');assert.equal(cal.dayLevel([{importance:2},{importance:1}]),'strong');
});

test('month grids start on Sunday, cover whole weeks and mark days outside the month',()=>{
  const december=cal.monthGrid({year:2026,month:12});
  assert(december.every(week=>week.length===7));
  assert.equal(december[0][0].date,'2026-11-29');assert.equal(december[0][0].inMonth,false);assert.equal(december[0][2].date,'2026-12-01');
  assert.equal(december.at(-1).at(-1).date,'2027-01-02');assert.equal(december.flat().filter(cell=>cell.inMonth).length,31);
  const february=cal.monthGrid({year:2026,month:2});assert.equal(february.length,4);assert.equal(february[0][0].date,'2026-02-01');
});

test('month navigation helpers wrap years and stay within the calendar window',()=>{
  assert.deepEqual(cal.shiftMonth({year:2026,month:12},1),{year:2027,month:1});assert.deepEqual(cal.shiftMonth({year:2026,month:1},-1),{year:2025,month:12});
  const events=cal.normalizeCalendar(doc([event({id:'x',date:'2026-10-28'}),event({id:'y',date:'2027-12-15'})])).events;
  assert.deepEqual(cal.monthBounds(events,'2026-11-30'),{min:{year:2026,month:10},max:{year:2027,month:12}});
  assert.equal(cal.monthKey({year:2027,month:3}),'2027-03');
});

test('the opened day is today in the current month, otherwise the first importance-1 day',()=>{
  const events=cal.normalizeCalendar(doc([event({id:'j',date:'2026-12-01',importance:3}),event({id:'n',date:'2026-12-04',importance:1})])).events,byDate=cal.eventsByDate(events);
  assert.equal(cal.defaultSelection({year:2026,month:11},byDate,'2026-11-30'),'2026-11-30');
  assert.equal(cal.defaultSelection({year:2026,month:12},byDate,'2026-11-30'),'2026-12-04');
  assert.equal(cal.defaultSelection({year:2027,month:2},byDate,'2026-11-30'),'2027-02-01');
});

test('dates follow New York time and labels follow the language',()=>{
  assert.equal(cal.newYorkDate(new Date('2026-12-01T03:30:00Z')),'2026-11-30');
  assert.equal(cal.newYorkDate(new Date('2026-12-01T05:30:00Z')),'2026-12-01');
  const [timed,untimed]=cal.normalizeCalendar(doc([event(),event({id:'s',date:'2026-12-11',time:null,importance:2,category:'sec_filing',tickers:['NVDA']})])).events;
  assert.equal(cal.timeLabel(timed,'en'),'08:30 ET');assert.equal(cal.timeLabel(timed,'zh'),'美东 08:30');
  assert.equal(cal.timeLabel(untimed,'en'),'Time TBA');assert.equal(cal.timeLabel(untimed,'zh'),'时间未定');
  assert.equal(cal.shortLabel(timed,'en'),'CPI');assert.equal(cal.shortLabel(untimed,'zh'),'NVDA');
  assert.equal(cal.eventTitle(timed,'zh'),'消费者价格指数（CPI）（2026年11月）');
  assert.deepEqual(cal.majorDates([timed,untimed],{from:'2026-12-01'}),['2026-12-10']);
});

test('the event calendar page follows the shared page conventions',()=>{
  const html=read('event-calendar.html');
  assert.match(html,/<html lang="en">/);assert.match(html,/<link rel="icon" href="\/favicon.svg" type="image\/svg\+xml">/);
  assert(html.indexOf('/theme-mode.js')<html.indexOf('/style.css'),'theme-mode.js loads before the stylesheets');
  assert(html.indexOf('/event-calendar.css')<html.indexOf('/theme-dark.css'));
  assert.match(html,/id="language-toggle" class="language-switch lang-slider" data-current="en"/);
  assert.match(html,/data-lang="en"[^>]*>EN<\/button><button type="button" data-lang="zh"[^>]*>中<\/button>/);
  assert.match(html,/<a href="\/event-calendar.html" aria-current="page" data-i18n="navCalendar">/);
  assert.match(html,/src="\/public-access.js"/);assert.match(html,/src="\/event-calendar.js"/);
  assert.doesNotMatch(html,/<script>(?!<\/script>)/,'no inline scripts');
  const script=read('event-calendar.js');
  assert.doesNotMatch(script,/innerHTML|insertAdjacentHTML|document\.write/,'calendar text is rendered as text');
  assert.match(script,/fetch\(CALENDAR_URL,\{method:'GET',mode:'cors',credentials:'omit'/);
  assert.doesNotMatch(script,/localStorage|sessionStorage|method:'(?:POST|PUT|DELETE)'/,'the page stores and writes nothing');
  assert.equal(cal.CALENDAR_URL,'https://daily.levyquant.ai/api/calendar.json');
  assert.equal(t('navCalendar',{},'en'),'Event calendar');assert.equal(t('navCalendar',{},'zh'),'事件日历');
});

test('every page links the event calendar once, visible to guests',()=>{
  for(const page of ['index.html','charts.html','option-structure.html','options-monitor.html','quote-reviews.html','market-brief.html','event-calendar.html']){
    const nav=read(page).match(/<nav class="site-nav"[\s\S]*?<\/nav>/)[0];
    const links=[...nav.matchAll(/<a [^>]*href="\/event-calendar.html"[^>]*>/g)];
    assert.equal(links.length,1,page);assert.doesNotMatch(links[0][0],/data-owner-only/,page);
  }
  assert(read('pages-i18n.js').includes("'事件日历':'Event calendar'"));
  assert(read('market-brief.js').includes("'brief-nav-calendar':'calendar'"));
});

test('guests can open the event calendar page through the public gateway rules',async()=>{
  assert.equal(publicStaticPath('/event-calendar.html'),true);
  for(const path of ['/event-calendar.js','/event-calendar-model.js','/event-calendar.css'])assert.equal(publicStaticPath(path),true,path);
  const handler=createPublicAccessHandler({database:null,proxy:async request=>new Response('ok:'+new URL(request.url).pathname)});
  const page=await handler(new Request('https://pcr.example/event-calendar.html'));
  assert.equal(page.status,200);assert.equal(await page.text(),'ok:/event-calendar.html');
  assert.equal(await handler(new Request('https://pcr.example/event-calendar.html',{method:'POST'})),null,'no public writes');
});

test('the date lookup accepts any valid date inside the calendar window and rejects the rest',()=>{
  const bounds=cal.dateBounds({min:{year:2026,month:11},max:{year:2027,month:12}});
  assert.deepEqual(bounds,{first:'2026-11-01',last:'2027-12-31'});
  assert.deepEqual(cal.dateBounds({min:{year:2028,month:2},max:{year:2028,month:2}}),{first:'2028-02-01',last:'2028-02-29'},'Leap-year February ends on the 29th');
  for(const date of ['2026-11-01','2026-12-09','2027-06-15','2027-12-31'])assert.equal(cal.jumpTarget(date,bounds),date);
  for(const value of ['2026-10-31','2028-01-01','2027-02-30','2027-13-01','20270101','',null,'2027-1-1'])assert.equal(cal.jumpTarget(value,bounds),null,String(value));
});

test('the page has a fixed date picker outside the re-rendered calendar, wired to the lookup',()=>{
  const html=fs.readFileSync(new URL('../web/event-calendar.html',import.meta.url),'utf8');
  const jumpAt=html.indexOf('id="ec-jump"'),calendarAt=html.indexOf('id="event-calendar"');
  assert(jumpAt>0&&jumpAt<calendarAt,'The picker sits before, not inside, #event-calendar');
  assert.match(html,/<label for="ec-jump-input" data-i18n="calendarJumpLabel">/);assert.match(html,/<input type="date" id="ec-jump-input"/);
  const js=fs.readFileSync(new URL('../web/event-calendar.js',import.meta.url),'utf8');
  assert(js.includes("jumpInput?.addEventListener('change'"));assert(js.includes('jumpTarget('));assert(js.includes("calendarJumpLabel:['跳到日期','Go to date']"));
  assert(js.includes("history.replaceState(null,'',location.pathname+location.search+'#'+date)"),'The chosen day is kept in the address');
});

test('search and filters combine: words, date range, category and importance',()=>{
  const doc={schema:'levyquant-calendar/1',categories:{fomc:{en:'Fed decision',zh:'美联储决议'},cpi:{en:'Inflation (CPI)',zh:'通胀（CPI）'},sec_filing:{en:'SEC filing',zh:'SEC 文件'}},events:[
    {id:'fomc-2026-12-09',date:'2026-12-09',time:'14:00',category:'fomc',importance:1,title_en:'FOMC rate decision',title_zh:'美联储议息决议',tickers:[],status:'confirmed',origin:'official',source_name:'Federal Reserve',source_url:'https://www.federalreserve.gov/'},
    {id:'cpi-2026-12-10',date:'2026-12-10',time:'08:30',category:'cpi',importance:1,title_en:'Consumer Price Index',title_zh:'消费者物价指数',tickers:[],status:'confirmed',origin:'official',source_name:'BLS',source_url:'https://www.bls.gov/'},
    {id:'sec-nvda-2026-12-04',date:'2026-12-04',time:null,category:'sec_filing',importance:2,title_en:'NVDA 10-Q deadline',title_zh:'NVDA 10-Q 截止日',tickers:['NVDA'],status:'tentative',origin:'official',source_name:'SEC',source_url:'https://www.sec.gov/'},
    {id:'cpi-2027-01-13',date:'2027-01-13',time:'08:30',category:'cpi',importance:3,title_en:'Consumer Price Index',title_zh:'消费者物价指数',tickers:[],status:'confirmed',origin:'official',source_name:'BLS',source_url:'https://www.bls.gov/'}]};
  const calendar=cal.normalizeCalendar(doc),ids=filters=>cal.filterEvents(calendar.events,cal.normalizeFilters(filters),calendar).map(event=>event.id);
  assert.equal(cal.filtersActive(cal.EMPTY_FILTERS),false);assert.equal(ids({}).length,4,'No filters shows everything');
  assert.deepEqual(ids({query:'cpi'}),['cpi-2026-12-10','cpi-2027-01-13'],'Case-insensitive, matches the category key');
  assert.deepEqual(ids({query:'  NVDA  '}),['sec-nvda-2026-12-04'],'Matches tickers and trims spaces');
  assert.deepEqual(ids({query:'美联储'}),['fomc-2026-12-09'],'Matches Chinese titles and labels');
  assert.deepEqual(ids({query:'consumer 2027'}),[],'Every word must match');
  assert.deepEqual(ids({query:'通胀'}),['cpi-2026-12-10','cpi-2027-01-13'],'Matches the Chinese category label');
  assert.deepEqual(ids({from:'2026-12-05',to:'2026-12-31'}),['fomc-2026-12-09','cpi-2026-12-10'],'Inclusive date range');
  assert.deepEqual(ids({from:'2026-12-31',to:'2026-12-05'}),['fomc-2026-12-09','cpi-2026-12-10'],'A reversed range is swapped');
  assert.deepEqual(ids({category:'sec_filing'}),['sec-nvda-2026-12-04']);
  assert.deepEqual(ids({importance:'1'}),['fomc-2026-12-09','cpi-2026-12-10'],'Importance 1 only');
  assert.deepEqual(ids({importance:'2'}),['sec-nvda-2026-12-04','fomc-2026-12-09','cpi-2026-12-10'],'Importance 1 and 2');
  assert.deepEqual(ids({query:'cpi',importance:'1',to:'2026-12-31'}),['cpi-2026-12-10'],'Filters combine with AND');
  const junk=cal.normalizeFilters({query:'x'.repeat(200),from:'2026-02-30',to:'nope',category:'<script>',importance:'3'});
  assert.equal(junk.query.length,80);assert.deepEqual([junk.from,junk.to,junk.category,junk.importance],['','','',''],'Invalid values are dropped');
});

test('the page has static search and filter controls outside the re-rendered calendar',()=>{
  const html=fs.readFileSync(new URL('../web/event-calendar.html',import.meta.url),'utf8');
  const filtersAt=html.indexOf('id="ec-filters"'),calendarAt=html.indexOf('id="event-calendar"');
  assert(filtersAt>0&&filtersAt<calendarAt,'The controls sit before, not inside, #event-calendar');
  for(const id of ['ec-filter-query','ec-filter-from','ec-filter-to','ec-filter-category','ec-filter-importance','ec-filter-clear'])assert(html.includes('id="'+id+'"'),id);
  assert.match(html,/<input type="search" id="ec-filter-query"/);assert.match(html,/role="search"/);
  const js=fs.readFileSync(new URL('../web/event-calendar.js',import.meta.url),'utf8');
  assert(js.includes("calendarSearchLabel:['搜索','Search']"));assert(js.includes("calendarClear:['清除','Clear']"));
  assert(js.includes('applyFilters({moveToResults:true})'),'A search moves to the first match when the shown month has none');
  assert(js.includes('calendarHiddenByFilter'),'The day panel says how many events the filters hide');
});

// Key events under the PCR history charts (v0.2.39).
const fakeDocument=()=>{const make=tag=>({tagName:tag,className:'',textContent:'',title:'',href:'',hidden:false,children:[],append(...nodes){this.children.push(...nodes);},replaceChildren(...nodes){this.children=nodes;}});return {createElement:make,createTextNode:text=>({tagName:'#text',textContent:text})};};
const textOf=node=>node.tagName==='#text'?node.textContent:(node.textContent||'')+(node.children||[]).map(textOf).join('');

test('key events in a chart range keep importance 1-2, sort by date and mark tentative dates once',()=>{
  const calendar=cal.normalizeCalendar(doc([
    event({id:'cpi',date:'2026-11-13'}),
    event({id:'minor',date:'2026-11-14',importance:3,title_en:'Minor',title_zh:'次要'}),
    event({id:'gdp',date:'2026-11-25',category:'gdp',importance:2,title_en:'GDP',title_zh:'国内生产总值'}),
    event({id:'est',date:'2026-11-20',status:'tentative',importance:2,title_en:'NVDA 10-Q deadline (estimated)',title_zh:'NVDA 季报截止日（估算）'}),
    event({id:'est2',date:'2026-11-21',status:'tentative',importance:2,title_en:'Retail sales',title_zh:'零售销售'}),
    event({id:'after',date:'2026-12-10'}),
  ]));
  const zh=keyDates.eventsInRange(calendar,'2026-11-01','2026-11-25','zh');
  assert.deepEqual(zh.map(item=>item.date),['2026-11-13','2026-11-20','2026-11-21','2026-11-25']);
  assert.equal(zh[1].title,'NVDA 季报截止日（估算）','No second estimated mark');
  assert.equal(zh[2].title,'零售销售（估算）');
  const en=keyDates.eventsInRange(calendar,'2026-11-01','2026-11-25','en');
  assert.equal(en[1].title,'NVDA 10-Q deadline (estimated)');assert.equal(en[2].title,'Retail sales (estimated)');
  assert.deepEqual(keyDates.eventsInRange(calendar,'2026-10-01','2026-10-31','en'),[]);
  assert.deepEqual(keyDates.eventsInRange(null,'2026-11-01','2026-11-30','en'),[]);
  assert.deepEqual(keyDates.eventsInRange(calendar,undefined,undefined,'en'),[]);
});

test('the key events list links each day to the event calendar, caps its length and hides when empty',()=>{
  const host={...fakeDocument().createElement('div'),ownerDocument:fakeDocument(),hidden:true};
  const items=Array.from({length:keyDates.KEY_DATES_LIMIT+3},(_,index)=>({date:`2026-11-${String(index+1).padStart(2,'0')}`,title:'Event '+(index+1)}));
  keyDates.renderKeyDates(host,items,'en');
  assert.equal(host.hidden,false);
  const [title,list,note]=host.children;
  assert.equal(title.textContent,'Key events in the chart range:');
  assert.equal(list.children.length,keyDates.KEY_DATES_LIMIT+1);
  assert.equal(list.children[0].href,'/event-calendar.html#2026-11-01');assert.equal(textOf(list.children[0]),'11-01 Event 1');
  assert.equal(list.children.at(-1).textContent,'+3 more →');assert.equal(list.children.at(-1).href,'/event-calendar.html#2026-11-13');
  assert.match(note.textContent,/about the last month/);
  keyDates.renderKeyDates(host,items.slice(0,2),'zh');
  assert.equal(host.children[0].textContent,'图中日期范围内的重要事件：');assert.equal(host.children[1].children.length,2);
  keyDates.renderKeyDates(host,[],'zh');assert.equal(host.hidden,true);assert.equal(host.children.length,0);
});

test('both PCR history charts have a key events list and no event tooltip column',()=>{
  const index=read('index.html'),app=read('app.js'),panel=read('market-pcr-panel.js'),model=read('model.js'),cboe=read('cboe-model.js');
  assert(index.indexOf('id="history-events"')>index.indexOf('id="history"'),'The list sits under the watchlist history chart');
  assert(panel.includes('<div id="cboe-history-chart" class="chart-host cboe-history-chart"></div><div id="cboe-history-events" class="key-dates"'));
  assert(app.includes("renderKeyDates($('history-events')"));assert(panel.includes("renderKeyDates(find('cboe-history-events')"));
  assert(!/eventLabels|withEventTooltip|'事件'/.test(model+cboe),'Tooltips stay unchanged');
  const js=read('key-dates.js');assert(js.includes("credentials:'omit'"));assert(!/localStorage|sessionStorage|setInterval/.test(js),'One read per page load, nothing stored');
});