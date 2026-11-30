// Key market dates under the PCR history charts (v0.2.39). Reads the same shared Lévy Quant
// calendar as the event calendar page (browser GET, no credentials, nothing stored).
// The feed covers about the last 31 days and the coming year, so older chart ranges
// simply list nothing; a failed read hides the list and leaves the charts unchanged.
import {CALENDAR_URL,normalizeCalendar,eventTitle} from './event-calendar-model.js';

export const KEY_DATES_LIMIT=12;
let pending=null;
export function loadKeyDates({fetcher=globalThis.fetch}={}){
  if(!pending)pending=(async()=>{
    if(typeof fetcher!=='function')return null;
    const response=await fetcher(CALENDAR_URL,{method:'GET',mode:'cors',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000)});
    if(!response.ok)return null;
    const text=await response.text();if(text.length>2*1024*1024)return null;
    return normalizeCalendar(JSON.parse(text));
  })().catch(()=>null);
  return pending;
}

// Title in the page language; tentative dates get one "(estimated)" mark unless the
// source title already carries it.
export function keyDateTitle(event,language){
  const zh=language==='zh',title=eventTitle(event,zh?'zh':'en');
  if(!event.tentative||/估算|estimated/i.test(title))return title;
  return title+(zh?'（估算）':' (estimated)');
}

// Importance 1-2 events whose date falls inside [from, to] (inclusive), oldest first.
export function eventsInRange(calendar,from,to,language,{maxImportance=2}={}){
  if(!calendar||!from||!to)return [];
  return (calendar.events||[]).filter(event=>event.importance<=maxImportance&&event.date>=from&&event.date<=to)
    .sort((a,b)=>a.date.localeCompare(b.date)||a.importance-b.importance)
    .map(event=>({date:event.date,title:keyDateTitle(event,language)}));
}

// Render the list into host: a heading, up to KEY_DATES_LIMIT chips linking to the event
// calendar day, and a "+N more" link. Hidden when there is nothing to show.
export function renderKeyDates(host,items,language){
  if(!host)return;
  const zh=language==='zh';
  if(!items?.length){host.hidden=true;host.replaceChildren();return;}
  const doc=host.ownerDocument,el=(tag,cls,text)=>{const node=doc.createElement(tag);if(cls)node.className=cls;if(text!=null)node.textContent=text;return node;};
  const link=(href,cls,text)=>{const node=el('a',cls,text);node.href=href;return node;};
  const title=el('span','key-dates-title',zh?'图中日期范围内的重要事件：':'Key events in the chart range:');
  const list=el('span','key-dates-list');
  for(const item of items.slice(0,KEY_DATES_LIMIT)){
    const chip=link('/event-calendar.html#'+item.date,'key-dates-chip');
    chip.append(el('b',null,item.date.slice(5)),doc.createTextNode(' '+item.title));
    chip.title=item.date+' · '+item.title;list.append(chip);
  }
  const extra=items.length-KEY_DATES_LIMIT;
  if(extra>0)list.append(link('/event-calendar.html#'+items[KEY_DATES_LIMIT].date,'key-dates-more',zh?`另有 ${extra} 项 →`:`+${extra} more →`));
  const note=el('small','key-dates-note',zh?'点击事件可在事件日历中查看当天。事件日历只保留最近约一个月的过去事件。':'Select an event to open that day in the event calendar. The calendar keeps only about the last month of past events.');
  host.replaceChildren(title,list,note);host.hidden=false;
}
