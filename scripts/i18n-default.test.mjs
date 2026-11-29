import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source=fs.readFileSync(new URL('../web/i18n.js',import.meta.url),'utf8').replace(/^export\s+/gm,'');
const key='pcr-dashboard:language:session:v1',legacy='pcr-dashboard:language:v1';

function store(values,writes,blocked){return {getItem(name){if(blocked)throw Error('storage unavailable');return values.get(name)??null;},
  setItem(name,value){if(blocked)throw Error('storage unavailable');writes.push([name,value]);values.set(name,value);},
  removeItem(name){if(blocked)throw Error('storage unavailable');values.delete(name);}};}
// `session` models this tab's sessionStorage (survives reloads, not new visits);
// `persistent` models localStorage, which must never receive a language.
function fixture({saved,session,persistent,blocked=false,browserLanguage='zh-CN',url='http://localhost/'}={}){
  const sessionValues=session||new Map(saved===undefined?[]:[[key,saved]]),localValues=persistent||new Map(),writes=[],localWrites=[],events=[];
  const option=lang=>{const item={dataset:{lang},attrs:{},textContent:lang==='en'?'English':'中文',setAttribute(name,value){this.attrs[name]=value;}};item.closest=()=>item;return item;};
  const options=[option('en'),option('zh')],classes=new Set();
  const toggle={textContent:'',dataset:{},options,classList:{add:name=>classes.add(name)},classes,querySelectorAll:()=>options,querySelector:()=>options[0],contains:item=>options.includes(item),
    addEventListener(type,handler){this[type]=handler;},setAttribute(name,value){this[name]=value;}};
  const document={documentElement:{lang:'zh-CN'},body:{dataset:{page:'fixture'}},
    querySelectorAll:()=>[],getElementById:id=>id==='language-toggle'?toggle:null};
  const context=vm.createContext({document,URL,location:{href:url},navigator:{language:browserLanguage,languages:[browserLanguage]},
    sessionStorage:store(sessionValues,writes,blocked),localStorage:store(localValues,localWrites,blocked),
    window:{dispatchEvent:event=>events.push(event)},CustomEvent:class{constructor(type,options){this.type=type;this.detail=options.detail;}},
    fetch(){throw Error('Language changes must not request data');}});
  vm.runInContext(source,context);
  return {context,document,toggle,sessionValues,localValues,writes,localWrites,events};
}

test('a first visit defaults to English even with a Chinese browser locale',()=>{
  const f=fixture();
  assert.equal(f.context.getLanguage(),'en');
  f.context.translatePage();
  assert.equal(f.document.documentElement.lang,'en');
  assert.equal(f.context.t('search'),'Search');
  assert.deepEqual(f.toggle.options.map(item=>item.attrs['aria-pressed']),['true','false']);
  assert.deepEqual(f.writes,[]);
});

test('a former permanent Chinese choice is ignored and removed on load',()=>{
  const f=fixture({persistent:new Map([[legacy,'zh']])});
  assert.equal(f.context.getLanguage(),'en');
  assert.equal(f.localValues.has(legacy),false);
});

test('Chinese lasts for this tab visit only and is never written to permanent storage',()=>{
  const first=fixture();
  first.context.setLanguage('zh');
  assert.equal(first.document.documentElement.lang,'zh-CN');
  assert.equal(first.sessionValues.get(key),'zh');
  assert.equal(first.events[0].type,'pcr-language-change');
  assert.equal(first.events[0].detail.language,'zh');
  // Reload or in-site navigation in the same tab keeps Chinese.
  const reload=fixture({session:first.sessionValues,persistent:first.localValues});
  assert.equal(reload.context.getLanguage(),'zh');
  // A new visit (new tab, browser restart, sign out and back in) starts in English.
  assert.equal(fixture({persistent:first.localValues}).context.getLanguage(),'en');
  assert.deepEqual([...first.localValues.keys()],[]);assert.deepEqual(first.localWrites,[]);
});

test('?lang= selects the language for this visit without persisting it',()=>{
  const linked=fixture({url:'https://pcr.example/?lang=zh'});
  assert.equal(linked.context.getLanguage(),'zh');
  assert.deepEqual(linked.localWrites,[]);
  assert.equal(fixture({saved:'zh',url:'https://pcr.example/?lang=en'}).context.getLanguage(),'en');
  assert.equal(fixture({saved:'zh',url:'https://pcr.example/?lang=fr'}).context.getLanguage(),'zh');
});

test('missing, invalid or unavailable session values fall back to English',()=>{
  for(const saved of [undefined,'','auto','en-US','ZH'])assert.equal(fixture({saved}).context.getLanguage(),'en');
  const blocked=fixture({blocked:true});
  assert.equal(blocked.context.getLanguage(),'en');
  assert.doesNotThrow(()=>blocked.context.setLanguage('zh'));
  assert.equal(blocked.context.getLanguage(),'zh');
  assert.deepEqual(blocked.writes,[]);
});

test('the EN | 中 slider marks the current end and switches on click or swipe',()=>{
  const f=fixture();
  f.context.initLanguageToggle();
  const [en,zh]=f.toggle.options;
  assert(f.toggle.classes.has('lang-slider'));
  assert.deepEqual([en.textContent,zh.textContent],['EN','中']);
  assert.equal(f.toggle.dataset.current,'en');
  assert.deepEqual([en.attrs['aria-pressed'],zh.attrs['aria-pressed']],['true','false']);
  f.toggle.click({target:zh});
  assert.equal(f.context.getLanguage(),'zh');assert.equal(f.toggle.dataset.current,'zh');
  assert.equal(f.document.documentElement.lang,'zh-CN');
  assert.deepEqual([en.attrs['aria-pressed'],zh.attrs['aria-pressed']],['false','true']);
  assert.deepEqual(f.writes,[[key,'zh']]);
  // Clicking the current end flips the slider like a switch.
  f.toggle.click({target:zh});
  assert.equal(f.context.getLanguage(),'en');
  f.toggle.click({target:en});
  assert.equal(f.context.getLanguage(),'zh');
  // A horizontal swipe moves the thumb in that direction; the trailing click is ignored.
  f.toggle.pointerdown({clientX:80});f.toggle.pointerup({clientX:40});f.toggle.click({target:en});
  assert.equal(f.context.getLanguage(),'en');
  f.toggle.pointerdown({clientX:10});f.toggle.pointerup({clientX:50});f.toggle.click({target:zh});
  assert.equal(f.context.getLanguage(),'zh');
  // A tiny movement is still a click.
  f.toggle.pointerdown({clientX:10});f.toggle.pointerup({clientX:14});f.toggle.click({target:en});
  assert.equal(f.context.getLanguage(),'en');
  assert.deepEqual(f.localWrites,[]);
});

test('invalid choices do not overwrite the current language',()=>{
  const f=fixture({saved:'zh'});
  f.context.setLanguage('fr');
  assert.equal(f.context.getLanguage(),'zh');
  assert.deepEqual(f.writes,[]);
});
