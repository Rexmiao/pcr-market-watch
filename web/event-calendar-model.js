// Event calendar model (v0.2.36). The Lévy Quant daily briefing owns the shared
// key-dates calendar (schema levyquant-calendar/1); this page only reads and shows it.
// Pure functions only, so Node tests can import this file without a browser.
export const CALENDAR_URL='https://daily.levyquant.ai/api/calendar.json';
export const CALENDAR_SCHEMA='levyquant-calendar/1';
export const CATEGORIES=['fomc','cpi','nfp','pce','gdp','ppi','jolts','sec_filing','earnings','funding','lockup','other'];
const DATE=/^\d{4}-\d{2}-\d{2}$/,TIME=/^([01]\d|2[0-3]):[0-5]\d$/,MONTH=/^\d{4}-(0[1-9]|1[0-2])$/,TICKER=/^[A-Z][A-Z0-9.\-]{0,9}$/;
const MAX_EVENTS=2000,MAX_TEXT=600;

export function validDate(value){
  if(typeof value!=='string'||!DATE.test(value))return false;
  const date=new Date(value+'T12:00:00Z');
  return Number.isFinite(date.valueOf())&&date.toISOString().slice(0,10)===value;
}
function text(value,limit=MAX_TEXT){return typeof value==='string'?value.trim().slice(0,limit):'';}
// Only absolute https links are rendered; anything else is dropped rather than guessed.
export function safeHttpsUrl(value){
  if(typeof value!=='string'||value.length>2048)return '';
  try{const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password?url.href:'';}catch{return '';}
}
function bilingual(en,zh){const a=text(en),b=text(zh);return {en:a||b,zh:b||a};}

export function normalizeEvent(raw){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
  if(typeof raw.id!=='string'||!raw.id||raw.id.length>120||!validDate(raw.date))return null;
  const importance=Number(raw.importance);
  if(![1,2,3].includes(importance))return null;
  const title=bilingual(raw.title_en,raw.title_zh);
  if(!title.en)return null;
  const category=CATEGORIES.includes(raw.category)?raw.category:'other';
  return {
    id:raw.id,date:raw.date,time:typeof raw.time==='string'&&TIME.test(raw.time)?raw.time:null,
    category,importance,title,
    tickers:Array.isArray(raw.tickers)?raw.tickers.filter(item=>typeof item==='string'&&TICKER.test(item)).slice(0,12):[],
    period:typeof raw.period==='string'&&MONTH.test(raw.period)?raw.period:null,
    tentative:raw.status==='tentative',
    manual:raw.origin==='manual',
    sourceName:text(raw.source_name,160),sourceUrl:safeHttpsUrl(raw.source_url),
    // Per-event notes are the operator's editorial view; either language may be empty.
    note:{en:text(raw.note_en),zh:text(raw.note_zh)},
  };
}

// Throws on a document that is not levyquant-calendar/1; skips malformed events.
export function normalizeCalendar(doc){
  if(!doc||typeof doc!=='object'||Array.isArray(doc)||doc.schema!==CALENDAR_SCHEMA)throw Error('CALENDAR_SCHEMA');
  if(!Array.isArray(doc.events))throw Error('CALENDAR_SCHEMA');
  const seen=new Set(),events=[];
  for(const raw of doc.events.slice(0,MAX_EVENTS)){const event=normalizeEvent(raw);if(event&&!seen.has(event.id)){seen.add(event.id);events.push(event);}}
  events.sort(compareEvents);
  const categories={};
  for(const key of CATEGORIES){const label=doc.categories?.[key];if(label&&typeof label==='object')categories[key]=bilingual(label.en,label.zh);}
  const why={};
  const byCategory=doc.editorial?.by_category;
  if(byCategory&&typeof byCategory==='object')for(const key of CATEGORIES){const item=byCategory[key];if(item&&typeof item==='object'){const value={en:text(item.why_en),zh:text(item.why_zh)};if(value.en||value.zh)why[key]=value;}}
  const monthNotes={};
  const notes=doc.month_notes?.notes;
  if(notes&&typeof notes==='object')for(const [key,item]of Object.entries(notes)){if(MONTH.test(key)&&item&&typeof item==='object'){const value={en:text(item.en,1200),zh:text(item.zh,1200)};if(value.en||value.zh)monthNotes[key]=value;}}
  const gaps=Array.isArray(doc.gaps)?doc.gaps.filter(item=>typeof item==='string'&&item.trim()).map(item=>item.trim().slice(0,120)).slice(0,20):[];
  return {generatedAt:typeof doc.generated_at==='string'?doc.generated_at:null,events,categories,why,monthNotes,gaps};
}

export function compareEvents(a,b){
  return a.date.localeCompare(b.date)||(a.time===null)-(b.time===null)||String(a.time||'').localeCompare(String(b.time||''))||a.importance-b.importance||a.id.localeCompare(b.id);
}

export function eventsByDate(events){
  const map=new Map();
  for(const event of events){if(!map.has(event.date))map.set(event.date,[]);map.get(event.date).push(event);}
  return map;
}
export function topImportance(events){return events?.length?Math.min(...events.map(event=>event.importance)):null;}
// 1 = strong mark, 2 = light mark, 3 = subtle dot only.
export function dayLevel(events){const top=topImportance(events);return top===1?'strong':top===2?'light':top===3?'subtle':'none';}

// New York calendar date for an instant (events are dated in New York time).
export function newYorkDate(instant=new Date()){
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(instant).map(part=>[part.type,part.value]));
  return parts.year+'-'+parts.month+'-'+parts.day;
}
export function monthOf(date){return {year:Number(date.slice(0,4)),month:Number(date.slice(5,7))};}
export function monthKey({year,month}){return year+'-'+String(month).padStart(2,'0');}
export function shiftMonth({year,month},delta){const index=year*12+(month-1)+delta;return {year:Math.floor(index/12),month:index%12+1};}
export function compareMonths(a,b){return (a.year*12+a.month)-(b.year*12+b.month);}

// Navigation stays within the months that have events, plus the current month.
export function monthBounds(events,today){
  const months=[monthOf(today),...events.map(event=>monthOf(event.date))];
  let min=months[0],max=months[0];
  for(const item of months){if(compareMonths(item,min)<0)min=item;if(compareMonths(item,max)>0)max=item;}
  return {min,max};
}

// First and last selectable dates for the date picker: whole months within monthBounds.
export function dateBounds({min,max}){
  return {first:monthKey(min)+'-01',last:new Date(Date.UTC(max.year,max.month,0)).toISOString().slice(0,10)};
}
// A date typed or picked by the visitor: valid ISO date inside the bounds, else null.
export function jumpTarget(value,bounds){
  return validDate(value)&&value>=bounds.first&&value<=bounds.last?value:null;
}

// Search and filters (v0.2.38). All are optional and combine with AND.
// importance: '' = all levels, '1' = importance 1 only, '2' = importance 1 and 2.
export const EMPTY_FILTERS=Object.freeze({query:'',from:'',to:'',category:'',importance:''});
export function normalizeFilters(raw={}){
  const query=typeof raw.query==='string'?raw.query.trim().toLowerCase().replace(/\s+/g,' ').slice(0,80):'';
  let from=validDate(raw.from)?raw.from:'',to=validDate(raw.to)?raw.to:'';
  if(from&&to&&from>to)[from,to]=[to,from];
  return {query,from,to,category:CATEGORIES.includes(raw.category)?raw.category:'',importance:['1','2'].includes(String(raw.importance))?String(raw.importance):''};
}
export function filtersActive(filters){return Boolean(filters&&(filters.query||filters.from||filters.to||filters.category||filters.importance));}
// Text search looks at both titles, tickers, the category (key and both labels) and the source name.
export function matchesFilters(event,filters,calendar){
  if(filters.from&&event.date<filters.from)return false;
  if(filters.to&&event.date>filters.to)return false;
  if(filters.category&&event.category!==filters.category)return false;
  if(filters.importance&&event.importance>Number(filters.importance))return false;
  if(filters.query){
    const label=calendar?.categories?.[event.category];
    const haystack=[event.title.en,event.title.zh,event.category,label?.en,label?.zh,event.sourceName,...event.tickers].filter(Boolean).join(' ').toLowerCase();
    if(!filters.query.split(' ').every(term=>haystack.includes(term)))return false;
  }
  return true;
}
export function filterEvents(events,filters,calendar){return filtersActive(filters)?events.filter(event=>matchesFilters(event,filters,calendar)):events;}

// Weeks start on Sunday (U.S. convention). Every cell carries its ISO date.
export function monthGrid({year,month}){
  const first=new Date(Date.UTC(year,month-1,1)),start=new Date(first);
  start.setUTCDate(1-first.getUTCDay());
  const last=new Date(Date.UTC(year,month,0));
  const weeks=[];
  for(const cursor=new Date(start);cursor<=last||cursor.getUTCDay()!==0;cursor.setUTCDate(cursor.getUTCDate()+1)){
    if(cursor.getUTCDay()===0)weeks.push([]);
    weeks.at(-1).push({date:cursor.toISOString().slice(0,10),day:cursor.getUTCDate(),inMonth:cursor.getUTCMonth()===month-1,weekend:[0,6].includes(cursor.getUTCDay())});
  }
  return weeks;
}

// The day opened when a month is shown: today in the current month, otherwise
// the first day in that month with an importance-1 event, then any event, then day 1.
export function defaultSelection(month,byDate,today){
  const key=monthKey(month);
  if(today.startsWith(key))return today;
  const days=[...byDate.keys()].filter(date=>date.startsWith(key)).sort();
  return days.find(date=>topImportance(byDate.get(date))===1)||days[0]||key+'-01';
}

const SHORT={fomc:['FOMC','FOMC'],cpi:['CPI','CPI'],nfp:['NFP','非农'],pce:['PCE','PCE'],gdp:['GDP','GDP'],ppi:['PPI','PPI'],jolts:['JOLTS','JOLTS'],sec_filing:['SEC','SEC'],earnings:['EPS','财报'],funding:['Funding','拨款'],lockup:['Lock-up','解禁'],other:['Event','事件']};
export function shortLabel(event,lang){
  if(['earnings','sec_filing','lockup'].includes(event.category)&&event.tickers.length)return event.tickers[0];
  return (SHORT[event.category]||SHORT.other)[lang==='zh'?1:0];
}
export function eventTitle(event,lang){return lang==='zh'?event.title.zh:event.title.en;}
export function localized(value,lang){return value?(lang==='zh'?value.zh:value.en)||'':'';}
export function categoryLabel(calendar,category,lang){return localized(calendar.categories[category],lang)||category;}
export function timeLabel(event,lang){
  if(!event.time)return lang==='zh'?'时间未定':'Time TBA';
  return lang==='zh'?'美东 '+event.time:event.time+' ET';
}
// Upcoming importance-1 dates (New York), for chart markers or summaries.
export function majorDates(events,{from,to}={}){
  return [...new Set(events.filter(event=>event.importance===1&&(!from||event.date>=from)&&(!to||event.date<=to)).map(event=>event.date))].sort();
}
