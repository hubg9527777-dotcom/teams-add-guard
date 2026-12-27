'use strict';
const {build,read,root}=require('./dom.cjs');
const assert=require('node:assert/strict'),test=require('node:test'),vm=require('node:vm');
const fs=require('node:fs');
const flush=()=>new Promise(setImmediate);
async function setup(kind='A'){
  const h=build(); await flush(); Object.assign(h,h.fixture(kind)); h.advance();
  h.confirm=(wait=true)=>{if(wait) h.advance(1500);h.fire(h.by('confirm'),'pointerdown');return h.fire(h.by('confirm'),'click');};
  h.enter=(node=h.input,props={})=>h.fire(node,'keydown',{key:'Enter',...props});
  h.esc=()=>h.fire(h.doc.activeElement,'keydown',{key:'Escape'});
  h.click=n=>h.fire(n,'click');
  h.picks=[];for(const n of [h.a,h.b])n.addEventListener('click',()=>h.picks.push(n.id));
  return h;
}
test('MV3, single permission, v2 and narrowly scoped chat launcher assets, banned sinks and timer scans',()=>{
  const m=JSON.parse(read('manifest.json'));
  assert.equal(m.name,'teams-add-guard');assert.equal(m.action.default_title,'teams-add-guard');assert.equal(m.manifest_version,3);assert.equal(m.version,'1.0.0');assert.deepEqual(m.permissions,['storage']);
  for(const item of m.content_scripts){
    assert.equal(item.run_at,'document_start');assert.equal(item.all_frames,false);
    assert.ok(item.matches.every(x=>/^https:\/\/teams\.live\.com\/(?:v2(?:\/\*)?|l\/chat\/\*|dl\/launcher\/\*)$/.test(x)));
    for(const name of [...item.js,...(item.css||[])])assert.ok(read(name).length);
  }
  for(const file of fs.readdirSync(root).filter(f=>f.endsWith('.js'))){
    const source=read(file);new vm.Script(source);
    for(const key of ['inner','outer','insertAdjacent'])assert.ok(!source.includes(key+'HTML'));
    assert.ok(!source.includes('ev'+'al('));
    assert.doesNotMatch(source,/new\s+Function|setInterval|sendBeacon|new\s+WebSocket/);
  }
});
for(const kind of ['A','B']) for(const type of ['pointerdown','mousedown','pointerup','mouseup','click']){
  test(kind+' intercept '+type,async()=>{
    const h=await setup(kind);assert.ok(h.by('hint-pill'));
    const ev=h.fire(h.a,type);
    assert.ok(ev.defaultPrevented && ev.immediate);assert.deepEqual(h.picks,[]);
    if(!type.endsWith('up'))assert.match(h.by('modal').textContent,/8:live:alpha1/);
  });
}
for (const [name,tag,attrs,inputAttrs,chips] of [
  ['sidebar','aside',{role:'dialog'},{},''],
  ['chip cluster','div',{role:'dialog'},{},'聊天\n未讀取\n會議聊天\n已取消靜音'],
  ['filter id','div',{role:'dialog'},{'data-tid':'chat-list-filter'},''],
  ['global','header',{role:'dialog'},{},''],
  ['global autosuggest','div',{role:'dialog'},{'data-tid':'AUTOSUGGEST_INPUT'},''],
  ['composer','div',{role:'dialog'},{'aria-multiline':'true'},''],
  ['ordinary mention','div',{role:'dialog','data-tid':'mention-menu'},{},''],
  ['no local surface','section',{}, {}, '']
])test('no badge, pointer or Enter interception for '+name,async()=>{
  const h=build();await flush();
  const panel=h.add(h.doc.body,tag,attrs);
  for(const text of ['新增','分享連結',chips])h.add(panel,'span',{},text);
  const field=h.add(panel,'input',{...inputAttrs,'aria-controls':'options'});field.focus();
  const row=h.add(h.add(h.doc.body,'div',{role:'listbox',id:'options'}),'div',{role:'option'},'Alex');
  h.advance();assert.equal(h.by('hint-pill'),null);
  assert.equal(h.Scope.findActiveAddInput(true),null);
  for (const e of [h.fire(row,'click'),h.fire(field,'keydown',{key:'Enter'})])assert.ok(!e.defaultPrevented);
});
test('generic Add without entry proof cannot arm the filter',async()=>{
  const h=await setup('generic');assert.equal(h.by('hint-pill'),null);
  assert.ok(!h.click(h.a).defaultPrevented);
});
test('nearby heading outside dialog does not qualify',async()=>{
  const h=await setup();h.heading.remove();h.add(h.doc.body,'h3',{},'新增');
  assert.equal(h.Scope.findActiveAddInput(true),null);
});
test('member removal, ordinary mentions and share controls untouched while open',async()=>{
  const h=await setup();
  const remove=h.add(h.dialog,'button',{'aria-label':'移除 Alex'},'×');
  const mention=h.add(h.doc.body,'div',{role:'option','data-tid':'mention-item'},'Alex');
  for(const n of [remove,mention,h.dialog.querySelector('button')])assert.ok(!h.click(n).defaultPrevented);
});
test('unlinked positioned portal aligned with a focused picker',async()=>{
  const h=await setup('B');delete h.input.attrs['aria-controls'];
  h.list.attrs['data-portal-node']='true';assert.ok(h.click(h.b).defaultPrevented);
  assert.match(h.by('modal').textContent,/beta22/);
});
test('foreign owner of overlapping portal is respected',async()=>{
  const h=await setup();delete h.input.attrs['aria-controls'];
  h.add(h.doc.body,'input',{'aria-controls':'results'});assert.ok(!h.click(h.a).defaultPrevented);
});
test('ordinary Enter with add popup still mounted',async()=>{
  const h=await setup();const other=h.add(h.doc.body,'input');other.focus();
  assert.ok(!h.enter(other).defaultPrevented);
});
test('ambiguous Enter stops without guessing first candidate',async()=>{
  const h=await setup();assert.ok(h.enter().defaultPrevented);assert.ok(!h.by('modal'));
  assert.match(h.by('toast').textContent,/高亮/);
});
test('IME Enter and keycode 229 do not cause confirmation',async()=>{
  const h=await setup();h.input.attrs['aria-activedescendant']='alpha';
  for(const props of [{isComposing:true},{keyCode:229}])assert.ok(!h.enter(h.input,props).defaultPrevented);
  assert.ok(!h.by('modal'));
});
test('Enter uses highlighted ID, repeated Enter cannot confirm, Escape cancels',async()=>{
  const h=await setup('B');h.input.attrs['aria-activedescendant']='beta';
  assert.ok(h.enter().defaultPrevented);assert.match(h.by('modal').textContent,/beta22/);
  assert.ok(h.enter(h.by('confirm')).defaultPrevented);h.esc();assert.ok(!h.by('modal'));assert.deepEqual(h.picks,[]);
});
test('modal button defaults, delay, untrusted confirm and one replay',async()=>{
  const h=await setup();
  const seq=[];for(const type of ['pointerdown','mousedown','pointerup','mouseup','click'])h.a.addEventListener(type,()=>seq.push(type));
  h.fire(h.a,'pointerdown');const btn=h.by('confirm');
  assert.equal(btn.disabled,true);assert.ok(!h.fire(btn,'pointerdown').defaultPrevented);
  h.advance(1499);h.confirm(false);assert.ok(h.by('modal'));h.advance(1);
  btn.click();assert.ok(h.by('modal'));h.confirm(false);assert.deepEqual(h.picks,['alpha']);
  assert.deepEqual(seq,['pointerdown','mousedown','pointerup','mouseup','click']);
  assert.ok(h.click(h.b).defaultPrevented);assert.deepEqual(h.picks,['alpha']);
});
test('metadata stays on row and rejects contradictory selectors',async()=>{
  const h=await setup();
  h.a.__reactProps$abc={user:{mri:'8:live:alpha1',displayName:'Alejandro García',email:'a@example.net',phone:'+1 (123) 1234567'},results:[{mri:'8:live:beta22'}],threadId:'19:group1@thread.v2'};
  const p=h.Identity.person(h.a);assert.equal(p.name,'Alejandro García');assert.equal(p.email,'a@example.net');
  assert.equal(p.phone,'+1 (123) 1234567');assert.equal(p.threadId,'');assert.equal(p.conflict,false);
  h.a.attrs['data-mri']='8:live:beta22';h.click(h.a);assert.equal(h.by('confirm'),null);
});
test('private preview requires a unique direct match, never name or avatar',async()=>{
  const h=await setup(),p=h.Identity.person(h.a);
  const n=h.add(h.doc.body,'div',{role:'treeitem','data-chat-type':'group','data-mri':p.mri},'Alex');
  h.add(n,'time',{},'13:15');h.add(n,'span',{'data-tid':'last-message'},'test preview');
  assert.equal(h.Identity.sidebar(p),null);
  n.attrs['data-chat-type']='oneOnOne';delete n.attrs['data-mri'];assert.equal(h.Identity.sidebar(p),null);
  n.attrs['data-mri']=p.mri;
  assert.match(h.Identity.preview(h.Identity.sidebar(p)),/13:15 · test preview/);
  h.add(h.doc.body,'div',{...n.attrs},'Alex');assert.equal(h.Identity.sidebar(p),null);
});
test('verify card keeps original and sends only minimal binding',async()=>{
  const h=await setup();h.click(h.a);h.click(h.by('user'));await flush();
  const m=h.sent.find(x=>x.type==='verify.open');assert.equal(m.target.mri,'8:live:alpha1');
  assert.deepEqual(Object.keys(m.target).sort(),['email','mri','name','threadId']);
  assert.equal(m.source.id,'19:group1@thread.v2');assert.equal(m.source.name,'小组甲');
  assert.ok(h.by('modal'));assert.deepEqual(h.picks,[]);
});
test('global people search only selects unique strong matches',async()=>{
  const h=await setup();h.list.attrs['data-tid']='people-search';
  assert.equal(h.Verify.result(h.input,{name:'Alex'}),null);
  assert.equal(h.Verify.result(h.input,h.Identity.person(h.b)),h.b);
  h.b.attrs['data-mri']='8:live:alpha1';assert.equal(h.Verify.result(h.input,h.Identity.person(h.a)),null);
});
test('recycled candidate blocks replay',async()=>{
  const h=await setup();h.click(h.a);h.a.attrs['data-mri']='8:live:beta22';h.confirm();assert.deepEqual(h.picks,[]);
});
test('same-name group changes block replay',async()=>{
  const h=await setup();h.click(h.a);h.head.attrs['data-thread-id']='19:group2@thread.v2';h.confirm();assert.deepEqual(h.picks,[]);
});
test('detached row one-use pass consumes entire physical click',async()=>{
  const h=await setup();const trusted=[];h.a.addEventListener('click',e=>trusted.push(e.isTrusted));h.click(h.a);h.a.remove();h.confirm();h.list.append(h.a);h.input.focus();
  for (const type of ['pointerdown','mousedown','pointerup','mouseup','click'])h.fire(h.a,type);
  assert.deepEqual(h.picks,['alpha']);assert.deepEqual(trusted,[true]);assert.ok(!h.by('modal'));h.click(h.a);assert.ok(h.by('modal'));assert.deepEqual(h.picks,['alpha']);
});
for(const kind of ['wrong person','expired','Esc','different group','missing group id','different avatar'])test('detached pass denied on '+kind,async()=>{
  const h=await setup();
  const img=h.add(h.a,'img',{src:'https://teams.live.com/avatar1'});
  if(kind==='missing group id')delete h.head.attrs['data-thread-id'];
  h.click(h.a);h.a.remove();h.confirm();h.list.append(h.a);h.input.focus();
  if(kind==='expired')h.advance(20001);
  if(kind==='Esc')h.esc();
  if(kind==='different group')h.head.attrs['data-thread-id']='19:group2@thread.v2';
  if(kind==='different avatar')img.attrs.src='https://teams.live.com/avatar2';
  h.click(kind==='wrong person'?h.b:h.a);assert.ok(h.by('modal'));assert.deepEqual(h.picks,[]);
});
test('no MRI to email downgrade and no nickname pass',async()=>{
  const {Guard:g}=await setup();
  const a={email:'a@x.net',mri:'8:live:alpha1',name:'Alex'};
  assert.equal(g.samePerson(a,{email:a.email}),false);
  assert.equal(g.rank(a,{...a,mri:'8:live:beta22'}),0);
  assert.equal(g.rank(a,{name:a.name}),0);
  assert.equal(g.rank(a,{email:a.email}),1);
  assert.equal(g.rank(a,a),2);
  const t={...a,threadId:'19:abc@unq.gbl.spaces'};assert.equal(g.rank(t,t),3);
});
test('diagnosis is local, redacted and intercepts click and Enter',async()=>{
  const h=await setup();
  for(const type of ['click','keydown']){
    h.listeners.msg({type:'sample.toggle'},{id:'test'},()=>{});
    h.fire(h.a,type,{key:'Enter'});const text=h.by('inspect-pre').textContent;
    assert.doesNotMatch(text,/Alex|alpha1|beta22|https|小组甲/);
    h.esc();
  }
  assert.deepEqual(h.picks,[]);
});
test('legacy off settings cannot disable protection and popup has no checkboxes',async()=>{
  const h=await setup();h.click(h.a);h.listeners.config?.({enabled:{newValue:false},layer1Enabled:{newValue:false}},'local');h.advance();
  assert.ok(h.by('modal'));h.esc();h.advance();assert.ok(h.by('hint-pill'));assert.ok(h.click(h.a).defaultPrevented);
  assert.doesNotMatch(read('popup.html'),/type="checkbox"/);
});
const url='https://teams.live.com/threads/19%3Agroup1%40thread.v2/members/';
test('network receipt is single-use and scoped to account and group',async()=>{
  const h=await setup();h.click(h.a);h.confirm();
  const send=id=>h.win.fetch(url+id,{method:'PUT'});
  assert.equal(await send('8:live:alpha1'),200);
  const pending=send('8:live:alpha1');assert.ok(h.by('modal'));h.esc();await assert.rejects(pending,{name:'AbortError'});
  h.click(h.a);h.confirm();const other=send('8:live:beta22');assert.ok(h.by('modal'));h.esc();await assert.rejects(other);
  assert.equal(h.requests.length,1);
});
test('ordinary fetch unaffected, ambiguous batches and wrong group aborted',async()=>{
  const h=await setup();
  assert.equal(await h.win.fetch('/messages',{method:'POST'}),200);
  await assert.rejects(h.win.fetch(url,{method:'PUT',body:JSON.stringify({members:[{id:'8:live:alpha1'},{id:'8:live:beta22'}]})}));
  await assert.rejects(h.win.fetch(url.replace('group1','group2')+'8:live:alpha1',{method:'PUT'}));
  assert.equal(h.requests.length,1);
});
test('concurrent request never replaces modal, timeout cleans up',async()=>{
  const h=await setup();const req=()=>h.win.fetch(url+'8:live:alpha1',{method:'PUT'});
  const pending=req(), box=h.by('modal');await assert.rejects(req());assert.equal(box,h.by('modal'));
  h.advance(60001);await assert.rejects(pending);assert.ok(!h.by('modal'));
});
test('XHR denied once and no delayed send after abort',async()=>{
  const h=await setup(), x=new h.env.XMLHttpRequest();let aborted=0;
  x.addEventListener('abort',()=>aborted++);
  x.open('PUT',url+'8:live:alpha1');x.send();h.esc();await flush();assert.equal(aborted,1);
  x.open('PUT',url+'8:live:alpha1');x.send();x.abort();h.confirm();await flush();assert.deepEqual(h.requests,[]);
});
test('worker opens the candidate deep link after session binding and trusts stored opener only',async()=>{
  const binds={},records={},ops=[],logWrites=[];
  const api=k=>({addListener:f=>binds[k]=f});
  const chrome={runtime:{id:'test',getManifest:()=>JSON.parse(read('manifest.json')),onMessage:api('message'),onStartup:api('start'),onInstalled:api('install')},
    storage:{onChanged:api('config'),local:{get:async()=>({logs:[]}),set:async data=>logWrites.push(data)},session:{get:async()=>records,set:async d=>{ops.push('bind');Object.assign(records,d);},remove:async k=>delete records[k]}},
    tabs:{onRemoved:api('removed'),create:async opts=>{ops.push(opts.url);return {id:9};},
      update:async(id,opts)=>{ops.push(opts.url||id);return {windowId:5};},remove:async id=>ops.push('remove'+id)},
    windows:{update:async()=>{}}};
  const ctx=vm.createContext({chrome,importScripts:n=>vm.runInContext(read(n),ctx)});
  vm.runInContext(read('background.js'),ctx);
  const send=(id,type,data={},url='https://teams.live.com/v2/')=>new Promise(done=>binds.message({type,version:JSON.parse(read('manifest.json')).version,build:'20261227-release',...data},{tab:{id,windowId:5},frameId:0,id:'test',url},done));
  assert.equal((await send(3,'audit.append',{entry:null})).ok,false);assert.deepEqual(logWrites,[]);
  assert.equal((await send(3,'verify.open',{target:{name:'Alex'}})).ok,false);
  assert.equal((await send(3,'verify.open',{version:'1.4.3',target:{mri:'8:live:alpha1'}})).code,'VERSION');
  assert.equal((await send(3,'verify.open',{build:'old-build',target:{mri:'8:live:alpha1'}})).code,'VERSION');
  assert.deepEqual(ops,[]);
  assert.equal((await send(3,'verify.open',{target:{mri:'8:live:alpha1',threadId:'19:group1@thread.v2'},source:{id:'19:group1@thread.v2',name:'小组甲'}})).ok,true);
  assert.deepEqual(ops,['about:blank','bind','https://teams.live.com/l/chat/0/0?users=8%3Alive%3Aalpha1#tg_autoweb=1']);
  const launch=await send(9,'verify.take',{},'https://teams.live.com/dl/launcher/launcher.html');
  assert.ok(launch.ok);assert.equal(launch.source.name,'小组甲');assert.equal(launch.person.threadId,'');
  assert.ok((await send(9,'verify.take')).ok);assert.ok((await send(9,'verify.take')).ok);
  assert.equal((await send(8,'verify.take',{},'https://teams.live.com/dl/launcher/launcher.html')).ok,false);
  await send(9,'verify.back',{openerTabId:55});assert.deepEqual(ops.slice(-2),[3,'remove9']);
});
test('button candidates starting with X are people, not close actions',async()=>{
  const h=await setup();
  h.a.tagName='BUTTON';h.a.textContent='Ximena';
  assert.ok(h.click(h.a).defaultPrevented);assert.match(h.by('name').textContent,/Ximena/);
});
test('IME default commit preserved but React cannot treat it as Add',async()=>{
  const h=await setup('B');let seen=false;h.input.addEventListener('keydown',()=>seen=true);
  assert.ok(!h.enter(h.input,{isComposing:true}).defaultPrevented);assert.ok(!seen);
  assert.ok(!h.by('modal'));
});
test('combobox wrapper owns portal when inner editor has no aria-controls',async()=>{
  const h=await setup('B');h.input.remove();delete h.input.attrs['aria-controls'];
  const wrap=h.add(h.dialog,'div',{role:'combobox','aria-owns':'results','aria-activedescendant':'beta'});
  wrap.append(h.input);h.input.focus();
  assert.ok(h.enter().defaultPrevented);assert.match(h.by('modal').textContent,/beta22/);
});
test('unknown account has no verify or add action',async()=>{
  const h=await setup();delete h.a.attrs['data-mri'];h.click(h.a);
  assert.ok(h.by('modal'));assert.ok(!h.by('confirm'));assert.ok(!h.by('chat-pill'));
});
test('conflicting private account and MRI do not authorize a chat',async()=>{
  const h=await setup();h.a.attrs['data-thread-id']='8:live:beta22';
  assert.ok(h.Identity.person(h.a).conflict);h.click(h.a);assert.ok(!h.by('confirm'));
});
test('missing group id never silently approves a network mutation',async()=>{
  const h=await setup();delete h.head.attrs['data-thread-id'];
  await assert.rejects(h.win.fetch(url+'8:live:alpha1',{method:'PUT'}));assert.equal(h.requests.length,0);
});
test('verify web tab directly clicks the one exact chat and never its namesake',async()=>{
  const h=build();await flush();const clicks=[];
  const p={mri:'8:live:alpha1',name:'Alex'};
  h.env.chrome.runtime.sendMessage=async()=>({ok:true,person:p,until:700000});
  for (const id of ['8:live:beta22',p.mri]) {
    const row=h.add(h.doc.body,'div',{role:'treeitem','data-chat-type':'oneOnOne','data-mri':id},p.name);
    row.addEventListener('click',()=>clicks.push(id));
  }
  await h.Verify.init();assert.deepEqual(clicks,[p.mri]);h.advance(22001);
  assert.match(h.by('verify-bar').textContent,/手动核对/);
});
for(const mode of ['manual','missing','unique','ambiguous'])test('verification search '+mode,async()=>{
  const h=build();await flush();const clicks=[];
  const p={mri:'8:live:alpha1',name:'Alex'};
  h.env.chrome.runtime.sendMessage=async()=>({ok:true,person:p,until:700000});
  const input=h.add(h.doc.body,'input',{'data-tid':'AUTOSUGGEST_INPUT','aria-controls':'searchResults'});
  const list=h.add(h.doc.body,'div',{role:'listbox','data-tid':'people-search',id:'searchResults'});
  for(const id of mode==='ambiguous'?[p.mri,p.mri]:mode==='missing'?['8:live:beta22']:['8:live:beta22',p.mri]) {
    const row=h.add(list,'div',{role:'option','data-mri':id},'Alex');
    row.addEventListener('click',()=>clicks.push(id));
  }
  await h.Verify.init();if(mode==='manual')h.fire(input,'pointerdown');
  h.advance(1600);h.advance(350);
  assert.equal(input.value,mode==='manual'?'':'Alex');
  assert.deepEqual(clicks,mode==='unique'?[p.mri]:[]);
  if (mode==='missing'||mode==='ambiguous'){h.advance(23000);assert.match(h.by('verify-bar').textContent,/手动核对/);}
});
test('page version is sourced from manifest and appears on modal',async()=>{
  const h=await setup();let response;
  h.listeners.msg({type:'sample.status'},{id:'test'},r=>response=r);
  assert.equal(response.version,JSON.parse(read('manifest.json')).version);
  h.click(h.a);assert.match(h.by('layer-tag').textContent,/v1\.0\.0/);
  assert.match(read('popup.js'),/chrome\.runtime\.getManifest\(\)\.version/);
});
test('first physical click cannot confirm overlay with mandatory delay',async()=>{
  const h=await setup();h.fire(h.a,'pointerdown');h.advance(1500);
  h.fire(h.by('confirm'),'click');assert.ok(h.by('modal'));assert.deepEqual(h.picks,[]);
  h.confirm();assert.deepEqual(h.picks,['alpha']);
});
test('display name and arbitrary subtitle cannot be used as email identity',async()=>{
  const h=await setup();delete h.a.attrs['data-mri'];h.a.textContent='other@example.net';
  assert.equal(h.Identity.person(h.a).email,'');h.click(h.a);assert.ok(!h.by('confirm'));
});
test('verify does not downgrade a known MRI to email-only',async()=>{
  const h=await setup();
  assert.equal(h.Identity.verifiedRank({mri:'8:live:alpha1',email:'a@example.net'},{email:'a@example.net'}),0);
});
test('owned option with exact MRI works even if no people type label',async()=>{
  const h=await setup();assert.equal(h.Verify.result(h.input,h.Identity.person(h.b)),h.b);
});
test('network request snapshots URL, init method and headers before confirmation',async()=>{
  const h=await setup();const init={method:'PUT',headers:{'x-test':'original'}};
  const pending=h.win.fetch(url+'8:live:alpha1',init);
  assert.ok(h.by('modal'));init.method='DELETE';init.headers['x-test']='changed';
  h.confirm();await pending;
  assert.equal(h.requests[0].method,'PUT');
  assert.equal(h.requests[0].headers.get('x-test'),'original');
});
test('body of native Request is decoded and cannot hide additional members',async()=>{
  const h=await setup();
  const req=new Request(url,{method:'POST',body:JSON.stringify({members:[{id:'8:live:alpha1'},{id:'8:live:beta22'}]})});
  await assert.rejects(h.win.fetch(req),{name:'AbortError'});assert.equal(h.requests.length,0);
});
test('malformed encoded account path does not bypass guard',async()=>{
  const h=await setup();await assert.rejects(h.win.fetch(url+'%ZZ',{method:'PUT'}),{name:'AbortError'});
  assert.equal(h.requests.length,0);
});
test('untrusted verification card does not open a tab',async()=>{
  const h=await setup();h.click(h.a);h.by('user').click();await flush();assert.ok(!h.sent.some(m=>m.type==='verify.open'));
});

for(const kind of ['A','B'])test('source group title outside main remains available for entry '+kind,async()=>{
  const h=await setup(kind==='B'?'generic':kind);h.head.remove();
  h.add(h.doc.body,'h2',{},'当前小组｜测试');
  if(kind==='B'){h.opener.textContent='將某人新增至聊天';h.click(h.opener);}
  h.click(h.a);
  assert.match(h.by('modal').textContent,/当前小组｜测试/);
  h.click(h.by('user'));await flush();
  assert.equal(h.sent.find(x=>x.type==='verify.open').source.name,'当前小组｜测试');
});
test('selected sidebar supplies group name even without exposed group ID',async()=>{
  const h=await setup();h.head.remove();
  const sidebar=h.add(h.doc.body,'aside');
  const active=h.add(sidebar,'div',{'data-tid':'chat-list-item','aria-selected':'true'});
  h.add(active,'span',{'data-tid':'entity-name'},'当前来源群');
  h.add(h.doc.body,'h2',{},'无关标题');
  h.click(h.a);assert.match(h.by('modal').textContent,/当前来源群/);
});
test('private URL never points at source group, nickname or bare Teams home',async()=>{
  const {Guard:g}=await setup();
  const source='19:group1@thread.v2',privateId='19:private1@unq.gbl.spaces';
  const mri='8:live:alpha1',email='alpha@example.net';
  assert.equal(g.privateChatUrl({threadId:source},source),'');
  assert.equal(g.privateChatUrl({name:'Alex'}),'');
  assert.match(g.privateChatUrl({threadId:source,mri,email},source),/users=8%3Alive%3Aalpha1/);
  assert.match(g.privateChatUrl({threadId:privateId,mri,email},source),/19%3Aprivate1%40unq.gbl.spaces/);
  assert.match(g.privateChatUrl({threadId:privateId,mri},privateId),/users=8%3Alive%3Aalpha1/);
  assert.match(g.privateChatUrl({email}),/users=alpha%40example.net/);
});
test('verification never selects current source group even if candidate MRI leaked into it',async()=>{
  const h=build();await flush();const clicks=[];
  const p={mri:'8:live:alpha1',name:'Alex'},source={id:'19:group1@thread.v2',name:'来源群'};
  h.env.chrome.runtime.sendMessage=async()=>({ok:true,person:p,source,until:700000});
  for(const [id,thread] of [['group',source.id],['person','19:private1@unq.gbl.spaces']]){
    const row=h.add(h.doc.body,'div',{role:'treeitem','data-chat-type':'oneOnOne','data-mri':p.mri,'data-thread-id':thread},id);
    row.addEventListener('click',()=>clicks.push(id));
  }
  await h.Verify.init();assert.deepEqual(clicks,['person']);
});

for(const kind of ['A','B'])test('automatically reopens original picker and adds only the confirmed identity '+kind,async()=>{
  const h=await setup(kind);h.click(h.opener);h.advance();h.click(h.a);
  h.dialog.remove();h.list.remove();
  let reopened=0;
  h.opener.addEventListener('click',()=>{
    reopened++;
    h.doc.body.append(h.dialog);h.doc.body.append(h.list);
    h.input.value='';h.input.focus();
    h.a.remove();h.b.remove();
    h.input.addEventListener('input',()=>{
      assert.equal(h.input.value,'Alex');h.list.append(h.b,h.a);
    });
  });
  h.confirm();assert.equal(reopened,1);assert.deepEqual(h.picks,[]);
  h.advance(160);h.advance(320);assert.equal(h.input.value,'Alex');h.advance(160);
  assert.deepEqual(h.picks,['alpha']);
  h.advance(1000);assert.deepEqual(h.picks,['alpha']);
});
test('recreated row is automatically selected once without a second manual click',async()=>{
  const h=await setup();h.click(h.a);h.a.remove();h.confirm();
  const replacement=h.add(h.list,'div',{role:'option','data-mri':'8:live:alpha1'},'Alex');
  replacement.addEventListener('click',()=>h.picks.push('replacement'));
  h.advance(160);assert.deepEqual(h.picks,['replacement']);h.advance(5000);assert.deepEqual(h.picks,['replacement']);
});
for(const mode of ['duplicate','wrong account','changed group','hidden','Escape','user input'])test('recovery must not auto-submit: '+mode,async()=>{
  const h=await setup();h.click(h.a);h.a.remove();h.confirm();
  if(mode==='duplicate'){h.list.append(h.a);h.add(h.list,'div',{role:'option','data-mri':'8:live:alpha1'},'Alex');}
  if(mode==='wrong account'){h.a.attrs['data-mri']='8:live:other';h.list.append(h.a);}
  if(mode==='changed group'){h.head.attrs['data-thread-id']='19:group2@thread.v2';h.list.append(h.a);}
  if(mode==='hidden'){h.doc.hidden=true;h.fire(h.doc,'visibilitychange');h.list.append(h.a);}
  if(mode==='Escape'){h.esc();h.list.append(h.a);}
  if(mode==='user input'){h.fire(h.input,'keydown',{key:'a'});h.list.append(h.a);}
  h.advance(160);h.advance(5500);assert.deepEqual(h.picks,[]);
});
test('no automatic retry when first replay event removed the candidate',async()=>{
  const h=await setup();let downs=0;
  h.a.addEventListener('pointerdown',()=>{downs++;h.a.remove();});
  h.click(h.a);h.confirm();h.list.append(h.a);h.advance(1000);
  assert.equal(downs,1);assert.deepEqual(h.picks,[]);assert.match(h.by('toast').textContent,/未自动重试/);
});
test('native fallback never lets a different candidate receive the tail',async()=>{
  const h=await setup();h.click(h.a);h.a.remove();h.confirm();h.list.append(h.a);
  const first=h.fire(h.a,'pointerdown');assert.ok(!first.defaultPrevented);
  assert.ok(h.fire(h.b,'click').defaultPrevented);assert.deepEqual(h.picks,[]);
  h.click(h.b);assert.ok(h.by('modal'));
});
test('network receipt during native pointerdown does not swallow click tail',async()=>{
  const h=await setup();h.click(h.a);h.a.remove();h.confirm();h.list.append(h.a);
  h.fire(h.a,'pointerdown');assert.equal(await h.win.fetch(url+'8:live:alpha1',{method:'PUT'}),200);
  for(const t of ['mousedown','pointerup','mouseup','click']) assert.ok(!h.fire(h.a,t).defaultPrevented);
  assert.deepEqual(h.picks,['alpha']);
});

test('recovery refreshes retained search value after the result list disappears',async()=>{
  const h=await setup();h.click(h.a);h.a.remove();h.b.remove();
  const values=[];
  h.input.addEventListener('input',()=>{values.push(h.input.value);if(h.input.value==='Alex')h.list.append(h.b,h.a);});
  h.confirm();assert.deepEqual(h.picks,[]);
  h.advance(320);assert.equal(h.input.value,'');h.advance(160);assert.equal(h.input.value,'Alex');h.advance(160);
  assert.deepEqual(values,['','Alex']);assert.deepEqual(h.picks,['alpha']);
});
test('blob URL regenerated with the same MRI permits exact account, not namesake',async()=>{
  const h=await setup();const img=h.add(h.a,'img',{src:'blob:old'});
  h.click(h.a);h.a.remove();h.confirm();img.attrs.src='blob:new';h.list.append(h.a);
  h.advance(160);assert.deepEqual(h.picks,['alpha']);
  assert.equal(h.Guard.avatarMatches({mri:'8:live:alpha1',avatar:'blob:a'},{mri:'8:live:beta22',avatar:'blob:b'}),false);
});
test('confirmation opening does not steal focus from Teams add input',async()=>{
  const h=await setup();h.click(h.a);assert.equal(h.doc.activeElement,h.input);
});
test('recovery diagnostic reveals stage without identities or chat content',async()=>{
  const h=await setup();h.click(h.a);h.a.remove();h.confirm();h.advance(6500);
  let res;h.listeners.msg({type:'sample.status'},{id:'test'},r=>res=r);
  assert.equal(res.version,'1.0.0');assert.equal(res.build,'20261227-release');
  assert.equal(res.diagnostic.stage,'recovery-timeout');
  assert.doesNotMatch(JSON.stringify(res.diagnostic),/Alex|alpha1|beta22|小组甲|https/);
});
test('confirmed native Enter is scoped to exact selected candidate, repeated Enter blocked',async()=>{
  const h=await setup();h.click(h.a);h.a.remove();h.confirm();h.list.append(h.a);
  h.input.attrs['aria-activedescendant']='alpha';
  assert.ok(!h.enter().defaultPrevented);assert.ok(h.enter(h.input,{repeat:true}).defaultPrevented);
  h.fire(h.input,'keyup',{key:'Enter'});h.enter();assert.ok(h.by('modal'));
});

test('manual mismatch reports only comparison flags, not identity',async()=>{
  const h=await setup();h.click(h.a);h.a.remove();h.confirm();h.click(h.b);
  let res;h.listeners.msg({type:'sample.status'},{id:'test'},r=>res=r);
  assert.equal(res.diagnostic.stage,'native-selection-mismatch');
  assert.equal(res.diagnostic.sameAccount,false);
  assert.doesNotMatch(JSON.stringify(res.diagnostic),/Alex|alpha1|beta22|小组甲|https/);
});
test('recovery never clears a newly entered different search value',async()=>{
  const h=await setup();h.click(h.a);h.a.remove();h.input.value='Different query';
  const values=[];h.input.addEventListener('input',()=>values.push(h.input.value));h.confirm();
  h.advance(320);h.advance(160);assert.equal(h.input.value,'Different query');assert.deepEqual(values,[]);
});
test('synchronous XHR member request cannot be allowed by a page event veto',async()=>{
  const h=await setup(), x=new h.env.XMLHttpRequest();
  h.doc.addEventListener('tg141:sync',e=>e.preventDefault());
  x.open('PUT',url+'8:live:alpha1',false);
  assert.throws(()=>x.send(),{name:'AbortError'});
  assert.deepEqual(h.requests,[]);
});
test('XHR method and URL are converted once before opening',async()=>{
  const h=await setup(),x=new h.env.XMLHttpRequest();
  let methods=0,urls=0;
  const verb={toString(){methods++;return 'PUT';}};
  const address={toString(){urls++;return url+'8:live:alpha1';}};
  x.open(verb,address);x.send();h.esc();await flush();
  assert.equal(methods,1);assert.equal(urls,1);assert.deepEqual(h.requests,[]);
});
test('launcher protocol suppression expires after 30 seconds',()=>{
  let now=100,opened=0,activate;
  class Iframe {set src(v){this.value=v;}}
  class El {setAttribute(k,v){this[k]=v;}}
  const ctx=vm.createContext({location:{hash:'#tg_autoweb=1'},sessionStorage:{setItem(){},getItem(){return String(30100);}},
    Date:{now:()=>now},URLSearchParams,HTMLIFrameElement:Iframe,Element:El,
    document:{addEventListener:(key,cb)=>activate=cb},
    window:{open(){opened++;return true;},addEventListener(){}}});
  vm.runInContext(read('launcher-main.js'),ctx);
  assert.equal(ctx.window.open('msteams://chat'),null);assert.equal(opened,0);
  now=30101;assert.equal(ctx.window.open('msteams://chat'),true);assert.equal(opened,1);
  activate();assert.equal(ctx.window.open('msteams://chat'),null);
});
