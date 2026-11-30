// Event calendar page (v0.2.36): a read-only month view of the shared Lévy Quant
// key-dates calendar. The browser reads the public JSON directly (CORS *); nothing is
// written, stored or proxied by PCR Market Watch, for guests and the owner alike.
import {setLanguage,t,getLanguage,initLanguageToggle,registerTranslations} from './i18n.js';
import {CALENDAR_URL,normalizeCalendar,eventsByDate,dayLevel,newYorkDate,monthOf,monthKey,shiftMonth,compareMonths,monthBounds,dateBounds,jumpTarget,validDate,EMPTY_FILTERS,normalizeFilters,filtersActive,filterEvents,CATEGORIES,monthGrid,defaultSelection,shortLabel,eventTitle,localized,categoryLabel,timeLabel} from './event-calendar-model.js';

registerTranslations({
  calendarDocumentTitle:['事件日历 · PCR 观察台','Event calendar · PCR Watch'],
  calendarEyebrow:['Lévy Quant 共享日历','Shared Lévy Quant calendar'],
  calendarTitle:['事件日历','Event calendar'],
  calendarSubtitle:['美联储、通胀、就业等关键日期；日期和时间均为纽约时间。','Fed, inflation, jobs and other key dates. All dates and times are New York time.'],
  calendarPrev:['上个月','Previous month'],
  calendarNext:['下个月','Next month'],
  calendarToday:['回到本月','This month'],
  calendarJumpLabel:['跳到日期','Go to date'],
  calendarJumpOut:['请选择 {first} 至 {last} 之间的日期。','Choose a date from {first} to {last}.'],
  calendarFiltersLabel:['搜索与筛选','Search and filters'],
  calendarSearchLabel:['搜索','Search'],
  calendarSearchPlaceholder:['如 CPI、FOMC、NVDA','e.g. CPI, FOMC, NVDA'],
  calendarFromLabel:['从','From'],
  calendarToLabel:['到','To'],
  calendarCategoryLabel:['类别','Category'],
  calendarCategoryAll:['全部类别','All categories'],
  calendarImportanceLabel:['重要度','Importance'],
  calendarImportanceAll:['全部','All levels'],
  calendarImportanceOnly1:['只看 1（可能影响整体市场）','1 only (can move the whole market)'],
  calendarImportanceUpTo2:['1 和 2','1 and 2'],
  calendarClear:['清除','Clear'],
  calendarResultsHeading:['筛选结果','Matching events'],
  calendarResults:['找到 {count} 个事件，点击可跳到当天。','{count} events found. Select one to open that day.'],
  calendarResult1:['找到 1 个事件，点击可跳到当天。','1 event found. Select it to open that day.'],
  calendarResultsNone:['没有符合条件的事件，请放宽搜索或筛选。','No events match. Try a broader search or fewer filters.'],
  calendarResultsCapped:['只列出前 {limit} 个，可缩小日期范围查看其余事件。','Showing the first {limit}; narrow the date range to see the rest.'],
  calendarHiddenByFilter:['这一天另有 {count} 个事件因筛选未显示。','{count} more events on this day are hidden by the filters.'],
  calendarLoading:['正在读取事件日历…','Loading the event calendar…'],
  calendarFailed:['事件日历暂时无法读取，请稍后重试。','The event calendar could not be loaded. Try again later.'],
  calendarRetry:['重试','Retry'],
  calendarRateLimited:['请求较频繁，请一分钟后重试。','Too many requests. Try again in a minute.'],
  calendarUpdated:['日历生成于 {time}（纽约时间）· 数据来自 Lévy Quant 日报','Calendar built {time} (New York time) · data from the Lévy Quant daily briefing'],
  calendarGaps:['以下来源暂时无法读取，相关日期可能缺失：{list}','These sources could not be read just now, so some dates may be missing: {list}'],
  calendarLegendStrong:['可能影响整体市场','Can move the whole market'],
  calendarLegendLight:['次要','Secondary'],
  calendarLegendSubtle:['通常可忽略','Usually ignorable'],
  calendarLegendLabel:['重要度图例','Importance legend'],
  calendarGridLabel:['{month} 月历','{month} calendar'],
  calendarNoEvents:['这一天没有已知事件。','No known events on this day.'],
  calendarDayEvents:['{count} 个事件','{count} events'],
  calendarDayEvent:['1 个事件','1 event'],
  calendarSource:['来源：{name}','Source: {name}'],
  calendarSourceFallback:['来源链接','Source link'],
  calendarNoSource:['未提供来源链接','No source link provided'],
  calendarTentative:['估算','Estimated'],
  calendarTentativeHelp:['日期为估算，以官方公告为准。','The date is an estimate; the official announcement prevails.'],
  calendarManual:['手动添加','Added manually'],
  calendarImportance1:['重要度 1','Importance 1'],
  calendarImportance2:['重要度 2','Importance 2'],
  calendarImportance3:['重要度 3','Importance 3'],
  calendarEditorial:['编辑观点','Editorial'],
  calendarWhy:['为什么重要','Why it matters'],
  calendarEventNote:['看点','Note'],
  calendarMonthNote:['本月总评','Month note'],
  calendarEditorialHelp:['编辑观点是 Lévy Quant 的看法，不是事实或投资建议。','Editorial notes are Lévy Quant’s opinion, not facts or investment advice.'],
  calendarFooter:['日历数据由 Lévy Quant 日报维护；本页只读，不构成投资建议。','Calendar data is maintained by the Lévy Quant daily briefing. This page is read-only and is not investment advice.'],
  calendarNoscript:['请启用 JavaScript，以读取事件日历。','Enable JavaScript to load the event calendar.'],
});

const linkedLanguage=new URLSearchParams(location.search).get('lang');
if(linkedLanguage==='zh'||linkedLanguage==='en')setLanguage(linkedLanguage);
initLanguageToggle();

const root=document.getElementById('event-calendar');
// byDate holds the events that pass the current filters; allByDate holds every event.
const state={calendar:null,byDate:new Map(),allByDate:new Map(),matches:[],filters:{...EMPTY_FILTERS},today:newYorkDate(),month:null,selected:null,error:null,loading:true,jumpRejected:false};
const RESULT_LIMIT=60;

function el(tag,attributes={},...children){
  const node=document.createElement(tag);
  for(const [key,value]of Object.entries(attributes)){if(value===undefined||value===null||value===false)continue;if(key==='class')node.className=value;else if(key==='text')node.textContent=value;else node.setAttribute(key,value===true?'':String(value));}
  for(const child of children.flat())if(child!==null&&child!==undefined&&child!==false)node.append(child instanceof Node?child:document.createTextNode(String(child)));
  return node;
}
function lang(){return getLanguage()==='zh'?'zh':'en';}
function monthName(month,language=lang()){return new Intl.DateTimeFormat(language==='zh'?'zh-CN':'en-US',{year:'numeric',month:'long',timeZone:'UTC'}).format(new Date(Date.UTC(month.year,month.month-1,1)));}
function weekdayNames(language=lang()){const format=new Intl.DateTimeFormat(language==='zh'?'zh-CN':'en-US',{weekday:'short',timeZone:'UTC'});return [0,1,2,3,4,5,6].map(day=>format.format(new Date(Date.UTC(2026,10,1+day))));}
function longDate(date,language=lang()){return new Intl.DateTimeFormat(language==='zh'?'zh-CN':'en-US',{year:'numeric',month:'long',day:'numeric',weekday:'long',timeZone:'UTC'}).format(new Date(date+'T12:00:00Z'));}
function generatedLabel(value){const date=new Date(value||'');if(!Number.isFinite(date.valueOf()))return null;return new Intl.DateTimeFormat(lang()==='zh'?'zh-CN':'en-US',{timeZone:'America/New_York',year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).format(date);}

function editorialBlock(label,body){
  return el('div',{class:'ec-editorial'},el('span',{class:'ec-editorial-tag',text:t('calendarEditorial')}),el('strong',{text:label+' '}),el('span',{text:body}));
}

function renderEvent(event){
  const language=lang(),calendar=state.calendar;
  const badges=el('div',{class:'ec-event-badges'},
    el('span',{class:'ec-badge importance-'+event.importance,text:t('calendarImportance'+event.importance)}),
    el('span',{class:'ec-badge',text:categoryLabel(calendar,event.category,language)}),
    event.tentative?el('span',{class:'ec-badge tentative',title:t('calendarTentativeHelp'),text:t('calendarTentative')}):null,
    event.manual?el('span',{class:'ec-badge manual',text:t('calendarManual')}):null,
    ...event.tickers.map(ticker=>el('span',{class:'ec-badge ticker',text:ticker})));
  const source=event.sourceUrl
    ?el('a',{class:'ec-source',href:event.sourceUrl,target:'_blank',rel:'noopener noreferrer',text:event.sourceName?t('calendarSource',{name:event.sourceName}):t('calendarSourceFallback')})
    :el('span',{class:'ec-source muted',text:t('calendarNoSource')});
  const why=localized(calendar.why[event.category],language),note=localized(event.note,language);
  return el('li',{class:'ec-event importance-'+event.importance},
    el('div',{class:'ec-event-time',text:timeLabel(event,language)}),
    el('div',{class:'ec-event-body'},
      el('h3',{text:eventTitle(event,language)}),badges,
      event.tentative?el('p',{class:'ec-tentative-note',text:t('calendarTentativeHelp')}):null,
      note?editorialBlock(t('calendarEventNote'),note):null,
      why?editorialBlock(t('calendarWhy'),why):null,
      source));
}

function renderDay(){
  const date=state.selected,events=state.byDate.get(date)||[],hidden=(state.allByDate.get(date)||[]).length-events.length;
  const count=events.length===1?t('calendarDayEvent'):t('calendarDayEvents',{count:events.length});
  return el('section',{class:'ec-day panel',id:'ec-day','aria-live':'polite','aria-labelledby':'ec-day-title'},
    el('div',{class:'section-heading'},el('div',{},el('h2',{id:'ec-day-title',text:longDate(date)}),el('p',{class:'metric-note',text:events.length?count:t('calendarNoEvents')}))),
    hidden>0?el('p',{class:'metric-note ec-hidden-note',text:t('calendarHiddenByFilter',{count:hidden})}):null,
    events.length?el('ol',{class:'ec-events'},events.map(renderEvent)):null);
}

// With any search or filter active, a list of matching events sits above the calendar.
function renderResults(){
  if(!filtersActive(state.filters))return null;
  const language=lang(),matches=state.matches;
  const summary=!matches.length?t('calendarResultsNone'):matches.length===1?t('calendarResult1'):t('calendarResults',{count:matches.length});
  const items=matches.slice(0,RESULT_LIMIT).map(event=>el('li',{},el('button',{type:'button',class:'ec-result importance-'+event.importance+(event.date===state.selected?' current':''),'data-date':event.date},
    el('span',{class:'ec-result-date',text:event.date}),
    el('span',{class:'ec-result-time',text:timeLabel(event,language)}),
    el('span',{class:'ec-result-title',text:eventTitle(event,language)}),
    el('span',{class:'ec-badge importance-'+event.importance,text:t('calendarImportance'+event.importance)}),
    event.tentative?el('span',{class:'ec-badge tentative',text:t('calendarTentative')}):null)));
  return el('section',{class:'panel ec-results','aria-labelledby':'ec-results-title'},
    el('h2',{id:'ec-results-title',text:t('calendarResultsHeading')}),
    el('p',{class:'metric-note',role:'status',text:summary}),
    items.length?el('ol',{class:'ec-result-list'},items):null,
    matches.length>RESULT_LIMIT?el('p',{class:'metric-note',text:t('calendarResultsCapped',{limit:RESULT_LIMIT})}):null);
}

function renderGrid(){
  const language=lang(),grid=monthGrid(state.month),weekdays=weekdayNames(language);
  const head=el('thead',{},el('tr',{},weekdays.map(name=>el('th',{scope:'col',text:name}))));
  const body=el('tbody',{},grid.map(week=>el('tr',{},week.map(cell=>{
    const events=state.byDate.get(cell.date)||[],level=dayLevel(events),selected=cell.date===state.selected;
    const visible=events.filter(event=>event.importance<=2).slice(0,3);
    const label=longDate(cell.date,language)+(events.length?' · '+(events.length===1?t('calendarDayEvent'):t('calendarDayEvents',{count:events.length}))+': '+events.map(event=>eventTitle(event,language)).join('; '):'');
    const button=el('button',{type:'button',class:'ec-cell level-'+level+(cell.inMonth?'':' outside')+(cell.weekend?' weekend':'')+(cell.date===state.today?' today':''),'data-date':cell.date,'aria-pressed':String(selected),'aria-label':label,tabindex:selected?'0':'-1'},
      el('span',{class:'ec-daynum',text:String(cell.day)}),
      events.length?el('span',{class:'ec-tags','aria-hidden':'true'},visible.map(event=>el('span',{class:'ec-tag importance-'+event.importance,text:shortLabel(event,language)})),events.length>visible.length?el('span',{class:'ec-dot',text:visible.length?'+'+(events.length-visible.length):''}):null):null);
    return el('td',{class:cell.inMonth?'':'outside'},button);
  }))));
  return el('table',{class:'ec-grid','aria-label':t('calendarGridLabel',{month:monthName(state.month,language)})},head,body);
}

// Date lookup lives outside the re-rendered area (#ec-jump in the page), so typing a
// date segment by segment never loses focus; render only refreshes its labels and range.
const jumpBox=document.getElementById('ec-jump'),jumpInput=document.getElementById('ec-jump-input'),jumpNote=document.getElementById('ec-jump-note');
function syncJump(bounds){
  if(!jumpBox||!jumpInput)return;
  jumpBox.hidden=!bounds;
  const label=jumpBox.querySelector('label');if(label)label.textContent=t('calendarJumpLabel');
  if(!bounds)return;
  jumpInput.min=bounds.first;jumpInput.max=bounds.last;
  if(document.activeElement!==jumpInput&&state.selected)jumpInput.value=state.selected;
  if(jumpNote){jumpNote.hidden=!state.jumpRejected;jumpNote.textContent=state.jumpRejected?t('calendarJumpOut',{first:bounds.first,last:bounds.last}):'';}
  if(state.jumpRejected){jumpInput.setAttribute('aria-invalid','true');jumpInput.setAttribute('aria-describedby','ec-jump-note');}
  else{jumpInput.removeAttribute('aria-invalid');jumpInput.removeAttribute('aria-describedby');}
}

// The search/filter controls are also static page elements (#ec-filters): changing them
// re-renders the calendar without rebuilding the inputs, so typing keeps focus.
const filterBox=document.getElementById('ec-filters');
const filterInputs={query:document.getElementById('ec-filter-query'),from:document.getElementById('ec-filter-from'),to:document.getElementById('ec-filter-to'),category:document.getElementById('ec-filter-category'),importance:document.getElementById('ec-filter-importance')};
const clearButton=document.getElementById('ec-filter-clear');
let optionsSignature='';
function setText(id,key){const node=document.getElementById(id);if(node)node.textContent=t(key);}
function fillSelect(select,options){
  if(!select)return;const value=select.value;
  select.replaceChildren(...options.map(([optionValue,label])=>el('option',{value:optionValue,text:label})));
  select.value=options.some(([optionValue])=>optionValue===value)?value:'';
}
function syncFilters(){
  if(!filterBox)return;
  filterBox.hidden=!state.calendar;
  filterBox.setAttribute('aria-label',t('calendarFiltersLabel'));
  setText('ec-filter-query-label','calendarSearchLabel');setText('ec-filter-from-label','calendarFromLabel');setText('ec-filter-to-label','calendarToLabel');
  setText('ec-filter-category-label','calendarCategoryLabel');setText('ec-filter-importance-label','calendarImportanceLabel');
  if(clearButton){clearButton.textContent=t('calendarClear');clearButton.disabled=!filtersActive(state.filters);}
  if(filterInputs.query)filterInputs.query.placeholder=t('calendarSearchPlaceholder');
  if(!state.calendar)return;
  const language=lang(),present=new Set(state.calendar.events.map(event=>event.category));
  const categories=CATEGORIES.filter(key=>present.has(key));
  const signature=language+'|'+categories.join(',');
  if(signature!==optionsSignature){
    optionsSignature=signature;
    fillSelect(filterInputs.category,[['',t('calendarCategoryAll')],...categories.map(key=>[key,categoryLabel(state.calendar,key,language)])]);
    fillSelect(filterInputs.importance,[['',t('calendarImportanceAll')],['1',t('calendarImportanceOnly1')],['2',t('calendarImportanceUpTo2')]]);
  }
  const bounds=dateBounds(monthBounds(state.calendar.events,state.today));
  for(const input of [filterInputs.from,filterInputs.to])if(input){input.min=bounds.first;input.max=bounds.last;}
}
// Recompute the visible events. When the filters change and the shown month has no
// match, move to the first matching day so a search always lands on a result.
function applyFilters({moveToResults=false}={}){
  const calendar=state.calendar;if(!calendar)return;
  state.filters=normalizeFilters(Object.fromEntries(Object.entries(filterInputs).map(([key,input])=>[key,input?.value||''])));
  const visible=filterEvents(calendar.events,state.filters,calendar);
  state.matches=filtersActive(state.filters)?visible:[];state.byDate=eventsByDate(visible);
  if(moveToResults&&state.matches.length&&state.month&&!state.matches.some(event=>event.date.startsWith(monthKey(state.month)))){
    state.month=monthOf(state.matches[0].date);state.selected=state.matches[0].date;
  }
}

function render(){
  document.title=t('calendarDocumentTitle');
  if(!root)return;
  syncFilters();
  if(!state.calendar)syncJump(null);
  if(state.loading&&!state.calendar){root.replaceChildren(el('p',{class:'status',role:'status',text:t('calendarLoading')}));return;}
  if(!state.calendar){
    const retry=el('button',{type:'button',class:'button secondary',text:t('calendarRetry')});retry.addEventListener('click',()=>void load());
    root.replaceChildren(el('p',{class:'status error',role:'alert',text:state.error==='rate'?t('calendarRateLimited'):t('calendarFailed')}),retry);return;
  }
  const language=lang(),calendar=state.calendar,{min,max}=monthBounds(calendar.events,state.today);
  const prev=el('button',{type:'button',class:'button secondary ec-nav-button','data-shift':'-1','aria-label':t('calendarPrev'),disabled:compareMonths(state.month,min)<=0},'‹');
  const next=el('button',{type:'button',class:'button secondary ec-nav-button','data-shift':'1','aria-label':t('calendarNext'),disabled:compareMonths(state.month,max)>=0},'›');
  const current=monthOf(state.today),thisMonth=el('button',{type:'button',class:'button secondary','data-shift':'today',disabled:compareMonths(state.month,current)===0,text:t('calendarToday')});
  const toolbar=el('div',{class:'ec-toolbar'},prev,el('h2',{class:'ec-month',id:'ec-month','aria-live':'polite',text:monthName(state.month,language)}),next,thisMonth);
  syncJump(dateBounds({min,max}));
  const legend=el('ul',{class:'ec-legend','aria-label':t('calendarLegendLabel')},
    el('li',{},el('span',{class:'ec-swatch level-strong','aria-hidden':'true'}),'1 · '+t('calendarLegendStrong')),
    el('li',{},el('span',{class:'ec-swatch level-light','aria-hidden':'true'}),'2 · '+t('calendarLegendLight')),
    el('li',{},el('span',{class:'ec-swatch level-subtle','aria-hidden':'true'}),'3 · '+t('calendarLegendSubtle')));
  const monthNote=localized(calendar.monthNotes[monthKey(state.month)],language);
  const generated=generatedLabel(calendar.generatedAt);
  root.replaceChildren(
    calendar.gaps.length?el('p',{class:'ec-gaps',role:'note',text:t('calendarGaps',{list:calendar.gaps.join(language==='zh'?'、':', ')})}):'',
    renderResults()||'',
    el('section',{class:'panel ec-month-panel','aria-labelledby':'ec-month'},toolbar,
      monthNote?editorialBlock(t('calendarMonthNote'),monthNote):null,
      el('div',{class:'ec-grid-wrap'},renderGrid()),legend,
      el('p',{class:'metric-note ec-editorial-help',text:t('calendarEditorialHelp')}),
      generated?el('p',{class:'metric-note',text:t('calendarUpdated',{time:generated})}):null),
    renderDay());
}

function showMonth(month,{focus=false}={}){
  state.month=month;state.selected=defaultSelection(month,state.byDate,state.today);render();
  if(focus)root.querySelector('.ec-cell[aria-pressed="true"]')?.focus();
}
function select(date,{focus=false}={}){
  const month=monthOf(date);
  if(compareMonths(month,state.month)!==0){const {min,max}=monthBounds(state.calendar.events,state.today);if(compareMonths(month,min)<0||compareMonths(month,max)>0)return;state.month=month;}
  state.selected=date;state.jumpRejected=false;render();
  // Keep the chosen day in the address (#YYYY-MM-DD) so it can be shared or reloaded.
  try{history.replaceState(null,'',location.pathname+location.search+'#'+date);}catch{}
  if(focus)root.querySelector('.ec-cell[aria-pressed="true"]')?.focus();
}
function addDays(date,days){const value=new Date(date+'T12:00:00Z');value.setUTCDate(value.getUTCDate()+days);return value.toISOString().slice(0,10);}

root?.addEventListener('click',event=>{
  if(!state.calendar)return;
  const shift=event.target.closest?.('[data-shift]');
  if(shift&&!shift.disabled){showMonth(shift.dataset.shift==='today'?monthOf(state.today):shiftMonth(state.month,Number(shift.dataset.shift)));return;}
  const result=event.target.closest?.('.ec-result');
  if(result){select(result.dataset.date);document.getElementById('ec-day')?.scrollIntoView?.({block:'nearest'});return;}
  const cell=event.target.closest?.('.ec-cell');
  if(cell)select(cell.dataset.date,{focus:true});
});
let searchTimer=null;
function onFiltersChanged(){if(!state.calendar)return;applyFilters({moveToResults:true});render();}
filterInputs.query?.addEventListener('input',()=>{clearTimeout(searchTimer);searchTimer=setTimeout(onFiltersChanged,200);});
for(const key of ['from','to','category','importance'])filterInputs[key]?.addEventListener('change',onFiltersChanged);
clearButton?.addEventListener('click',()=>{for(const input of Object.values(filterInputs))if(input)input.value='';onFiltersChanged();filterInputs.query?.focus();});
root?.addEventListener('keydown',event=>{
  const cell=event.target.closest?.('.ec-cell');if(!cell||!state.calendar)return;
  const step={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7}[event.key];
  if(step){event.preventDefault();select(addDays(cell.dataset.date,step),{focus:true});}
});
jumpInput?.addEventListener('change',()=>{
  if(!state.calendar)return;
  const value=jumpInput.value;if(!value)return;
  const target=jumpTarget(value,dateBounds(monthBounds(state.calendar.events,state.today)));
  if(target){if(target!==state.selected)select(target);}
  else{state.jumpRejected=true;render();}
});
window.addEventListener('pcr-language-change',render);

async function load(){
  state.loading=true;state.error=null;render();
  try{
    // Plain GET without a query string (the source rejects one); the browser cache
    // honours the source's five-minute max-age, keeping well under its rate limit.
    const response=await fetch(CALENDAR_URL,{method:'GET',mode:'cors',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000)});
    if(response.status===429)throw Error('rate');
    if(!response.ok)throw Error('http');
    const text=await response.text();if(text.length>2*1024*1024)throw Error('size');
    state.calendar=normalizeCalendar(JSON.parse(text));state.allByDate=eventsByDate(state.calendar.events);
    applyFilters();
    state.today=newYorkDate();state.loading=false;
    const requested=/^#(\d{4}-\d{2}-\d{2})$/.exec(location.hash)?.[1];
    const linked=requested&&validDate(requested)?jumpTarget(requested,dateBounds(monthBounds(state.calendar.events,state.today))):null;
    if(linked){state.month=monthOf(linked);state.selected=linked;render();}
    else showMonth(monthOf(state.today));
  }catch(error){state.loading=false;state.error=error?.message==='rate'?'rate':'failed';if(!state.calendar)render();}
}
render();
void load();
