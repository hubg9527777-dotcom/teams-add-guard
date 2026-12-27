// Minimal deterministic event & DOM fixture. No browser, account or network.
const vm=require('node:vm'), fs=require('node:fs'), path=require('node:path');
const root=path.resolve(__dirname,'../teams-add-guard');
const read=name=>fs.readFileSync(path.join(root,name),'utf8');
class Evt {
  constructor(type,props={}) {Object.assign(this,{type,bubbles:false,cancelable:true,button:0,isTrusted:false},props);}
  preventDefault(){if(this.cancelable)this.defaultPrevented=true;}
  stopPropagation(){this.stopped=true;}
  stopImmediatePropagation(){this.stopped=this.immediate=true;}
  composedPath(){return this.path;}
}
class Hub {
  events={};
  addEventListener(type,fn,opts={}){(this.events[type]??=[]).push({fn,capture:opts===true||opts.capture,once:opts.once});}
  removeEventListener(type,fn){this.events[type]=(this.events[type]||[]).filter(x=>x.fn!==fn);}
  dispatchEvent(e){
    e.target=this;
    const path=e.path=[this];
    while(path.at(-1).parentElement)path.push(path.at(-1).parentElement);
    for(const capture of [true,false]){
      for(const n of capture?[...path].reverse():path){
        if(e.stopped)break;
        if(!capture && !e.bubbles && n!==this)break;
        for(const l of (n.events[e.type]||[]).slice()){
          if(!!l.capture!==capture)continue;
          if(l.once)n.removeEventListener(e.type,l.fn);
          l.fn(e);
          if(e.immediate)break;
        }
      }
    }
    return !e.defaultPrevented;
  }
}
function build() {
  const win=new Hub(), doc=new Hub();
  doc.parentElement=win;
  function simple(n,s){
    if(!n?.tagName)return false;
    if(s.includes(':not(')){
      const [full,inner]=s.match(/:not\((.+)\)/);
      if(inner===':disabled'?n.disabled:simple(n,inner))return false;
      s=s.replace(full,'');
    }
    const tag=s.match(/^\w+/)?.[0];
    if(tag && n.tagName!==tag.toUpperCase())return false;
    for(const [,k,op,v,i] of s.matchAll(/\[([\w-]+)(?:([*^]?=)"([^"]*)"( i)?)?\]/g)){
      let a=n.getAttribute(k);
      if(a===null)return false;
      if(!op)continue;
      if(i)a=a.toLowerCase();
      const b=i?v.toLowerCase():v;
      if(!(op==='*='?a.includes(b):op==='^='?a.startsWith(b):a===b))return false;
    }
    return true;
  }
  class El extends Hub {
    children=[]; attrs={}; style={}; text=''; nodeType=1; get value(){return this._value||'';} set value(s){this._value=s;}
    constructor(tag,attrs={},text=''){super();this.tagName=tag.toUpperCase();this.attrs=attrs;this.text=text;}
    get parentElement(){return this.parent;}
    get id(){return this.attrs.id||'';}
    get childElementCount(){return this.children.length;}
    get textContent(){return [this.text,...this.children.map(n=>n.textContent)].filter(Boolean).join('\n');}
    set textContent(v){this.text=v;this.children=[];}
    get innerText(){return this.textContent;}
    get isConnected(){return doc.documentElement.contains(this);}
    getRootNode(){return doc;}
    getAttribute(k){return this.attrs[k]??null;}
    setAttribute(k,v){this.attrs[k]=String(v);}
    hasAttribute(k){return k in this.attrs;}
    contains(n){return !!n && (this===n || this.children.some(c=>c.contains(n)));}
    append(...items){for(const item of items){if(typeof item==='string'){this.text+=item;continue;}item.parent=this;this.children.push(item);}}
    remove(){if(this.contains(doc.activeElement))doc.activeElement=doc.body;if(this.parent){this.parent.children=this.parent.children.filter(n=>n!==this);this.parent=null;}}
    focus(){doc.activeElement=this;}
    click(){this.dispatchEvent(new Evt('click',{bubbles:true}));}
    matches(sel){return sel.split(',').some(s=>{
      const parts=s.trim().replace(/ i\]/g,'~i]').split(' ').map(x=>x.replace(/~i\]/g,' i]'));
      return simple(this,parts.pop()) && (!parts.length || !!this.parent?.closest?.(parts.join(' ')));
    });}
    closest(s){return this.matches(s)?this:this.parent?.closest?.(s)||null;}
    all(){return this.children.flatMap(c=>[c,...c.all()]);}
    querySelectorAll(s){return this.all().filter(c=>c.matches(s));}
    querySelector(s){return this.querySelectorAll(s)[0]||null;}
    getBoundingClientRect(){const top=this.y??100;return {left:50,right:350,width:300,height:36,top,bottom:top+36};}
  }
  const add=(parent,tag,attrs={},text='')=>{const n=new El(tag,attrs,text);parent.append(n);return n;};
  doc.documentElement=new El('html');
  doc.documentElement.parent=doc;
  doc.body=add(doc.documentElement,'body'); doc.activeElement=doc.body;
  doc.createElement=tag=>new El(tag);
  doc.querySelectorAll=s=>doc.documentElement.querySelectorAll(s);
  doc.querySelector=s=>doc.documentElement.querySelector(s);
  doc.getElementById=id=>id && doc.documentElement.all().find(c=>c.id===id)||null;
  doc.createTreeWalker=n=>{
    const a=[n,...n.all()].filter(c=>c.text).map(c=>({nodeValue:c.text,parentElement:c}));
    return {nextNode:()=>a.shift()};
  };
  const now={t:100000};
  const sent=[], requests=[], frames=[], timers=new Map();
  let count=0;
  const listeners={};
  const chrome={runtime:{id:'test',getManifest:()=>JSON.parse(read('manifest.json')),onMessage:{addListener:f=>listeners.msg=f},
    sendMessage:async m=>{sent.push(m);return {ok:m.type==='verify.open'};}},
    storage:{local:{get:async obj=>({...obj,delayConfirm:false})},onChanged:{addListener:f=>listeners.config=f}}};
  class Observer{observe(){}disconnect(){}}
  class Xhr extends Hub{open(){this.readyState=1;}send(){requests.push('xhr');}abort(){this.readyState=0;}}
  win.fetch=async url=>{requests.push(url);return 200;};
  const env=vm.createContext({document:doc,window:win,location:{origin:'https://teams.live.com',href:'https://teams.live.com/v2/'},
    XMLHttpRequest:Xhr,Node:El,Element:El,HTMLInputElement:El,NodeFilter:{SHOW_TEXT:4},innerHeight:850,innerWidth:1280,
    getComputedStyle:n=>n.style,chrome,Event:Evt,PointerEvent:Evt,MouseEvent:Evt,CustomEvent:Evt,ProgressEvent:Evt,
    MutationObserver:Observer,ResizeObserver:Observer,requestAnimationFrame:f=>frames.push(f),cancelAnimationFrame:()=>{},
    Date:{now:()=>now.t},performance:{now:()=>now.t},setTimeout:(f,ms)=>{timers.set(++count,{f,time:now.t+ms});return count;},
    clearTimeout:i=>timers.delete(i),URL,Request,TextDecoder,console,DOMException,crypto:require('node:crypto').webcrypto});
  for(const script of JSON.parse(read('manifest.json')).content_scripts.filter(s=>s.matches.some(x=>x.includes('/v2'))).flatMap(s=>s.js))vm.runInContext(read(script),env,{filename:script});
  const api=vm.runInContext('({Guard,Scope,Identity,Verify})',env);
  const fire=(target,type,props={})=>{const e=new Evt(type,{isTrusted:true,bubbles:true,...props});target.dispatchEvent(e);return e;};
  function advance(ms=0){now.t+=ms;for(const [k,t] of timers)if(t.time<=now.t){timers.delete(k);t.f();}while(frames.length)frames.shift()();}
  function fixture(kind='A'){
    const main=add(doc.body,'main');
    const head=add(main,'h2',{'data-tid':'chat-title','data-thread-id':'19:group1@thread.v2'},'小组甲');
    const opener=add(main,'button',{},kind==='B'?'將某人新增至聊天':'View and add people');
    if(kind==='B') fire(opener,'click');
    const dialog=add(doc.body,'div',{role:'dialog'});
    const heading=add(dialog,'h3',{},'新增');
    if(kind==='A')add(dialog,'button',{},'分享連結');
    const input=add(dialog,'input',{'aria-controls':'results',role:'combobox'});
    input.value='Alex';input.focus();
    const list=add(doc.body,'div',{id:'results',role:'listbox'});
    const a=add(list,'div',{role:'option',id:'alpha','data-mri':'8:live:alpha1'},'Alex');
    const b=add(list,'div',{role:'option',id:'beta','data-mri':'8:live:beta22'},'Alex');
    a.y=150;b.y=190;
    return {head,opener,dialog,input,list,a,b,heading};
  }
  return {...api,win,doc,env,add,advance,fire,fixture,sent,requests,listeners,by:id=>doc.getElementById('teams-guard-'+id)};
}
module.exports={build,read,root};
