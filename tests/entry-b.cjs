'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {build}=require('./dom.cjs');
async function setup(){
  const h=build();await new Promise(setImmediate);Object.assign(h,h.fixture('B')); h.advance();
  h.clicks=[];h.a.addEventListener('click',()=>h.clicks.push('a'));h.b.addEventListener('click',()=>h.clicks.push('b'));
  h.select=()=>{h.fire(h.a,'pointerdown');h.advance(1600);};
  h.confirm=()=>{const b=h.by('confirm');assert.ok(b);for(const t of ['pointerdown','mousedown','pointerup','mouseup','click'])h.fire(b,t);};
  h.status=()=>{let r;h.listeners.msg({type:'sample.status'},{id:'test'},v=>r=v);return r.diagnostic;};
  return h;
}
test('composer modal hides original chat between candidate and confirmation',async()=>{
  const h=await setup();h.select();h.head.parentElement.setAttribute('inert','');
  h.confirm();assert.deepEqual(h.clicks,['a'],JSON.stringify(h.status()));
});
test('composer modal obscures header before candidate, generic heading does not replace source',async()=>{
  const h=await setup();h.head.parentElement.setAttribute('aria-hidden','true');
  h.add(h.doc.body,'h2',{},'无关标题');
  h.select();assert.match(h.by('group').textContent,/小组甲/);
  h.confirm();assert.deepEqual(h.clicks,['a'],JSON.stringify(h.status()));
});
test('same group id despite header name changing',async()=>{
  const h=await setup();h.select();h.head.textContent='新标题';h.confirm();
  assert.deepEqual(h.clicks,['a']);
});
test('different live group id still blocks even if same name',async()=>{
  const h=await setup();h.select();h.head.setAttribute('data-thread-id','19:group2@thread.v2');
  h.confirm();assert.deepEqual(h.clicks,[]);assert.equal(h.status().stage,'group-changed');
});
test('old hidden header cannot override new active sidebar selection',async()=>{
  const h=await setup();h.select();h.head.parentElement.setAttribute('aria-hidden','true');
  h.add(h.add(h.doc.body,'aside'),'div',{'role':'treeitem','aria-selected':'true','data-thread-id':'19:group2@thread.v2'},'小组甲');
  h.confirm();assert.deepEqual(h.clicks,[]);assert.equal(h.status().stage,'group-changed');
});
test('old hidden header cannot override unknown new selected row',async()=>{
  const h=await setup();h.select();h.head.parentElement.setAttribute('aria-hidden','true');
  h.add(h.add(h.doc.body,'aside'),'div',{'role':'treeitem','aria-selected':'true'},'小组甲');
  h.confirm();assert.deepEqual(h.clicks,[]);assert.equal(h.status().stage,'group-changed');
});
test('detached original chat metadata cannot be used as proof',async()=>{
  const h=await setup();h.select();h.head.remove();h.confirm();
  assert.deepEqual(h.clicks,[]);assert.equal(h.status().stage,'group-changed');
});
test('composer network receipt during hidden header is exact and single use',async()=>{
  const h=await setup();h.select();h.head.parentElement.setAttribute('inert','');h.confirm();
  const u='https://teams.live.com/threads/19%3Agroup1%40thread.v2/members/8%3Alive%3Aalpha1';
  assert.equal(await h.win.fetch(u,{method:'PUT'}),200);
  assert.equal(h.requests.length,1);
});
test('composer confirmation stays inside native dialog to avoid outside dismissal',async()=>{
  const h=build();await new Promise(setImmediate);
  h.env.Element.prototype.showPopover=function(){this.open=true;};
  const f=h.fixture('B');h.advance();
  h.doc.addEventListener('pointerdown',e=>{
    if(!f.dialog.contains(e.target) && !f.list.contains(e.target)){f.dialog.remove();f.list.remove();}
  },true);
  let picks=0;f.a.addEventListener('click',()=>picks++);
  h.fire(f.a,'pointerdown');h.advance(1600);
  const btn=h.by('confirm');assert.ok(f.dialog.contains(btn));
  for(const t of ['pointerdown','mousedown','pointerup','mouseup','click'])h.fire(btn,t);
  assert.equal(picks,1);
});
test('composer native Add and Cancel buttons remain usable after verified selection',async()=>{
  const h=await setup();
  const add=h.add(h.dialog,'button',{},'新增'),cancel=h.add(h.dialog,'button',{},'取消');
  let added=0,cancelled=0;
  add.addEventListener('click',()=>added++);cancel.addEventListener('click',()=>cancelled++);
  h.select();h.confirm();
  h.fire(add,'click');h.fire(cancel,'click');
  assert.deepEqual(h.clicks,['a']);assert.equal(added,1);assert.equal(cancelled,1);
});
test('composer network receipt refuses a different group even while the header is hidden',async()=>{
  const h=await setup();h.select();h.head.parentElement.setAttribute('inert','');h.confirm();
  const u='https://teams.live.com/threads/19%3Agroup2%40thread.v2/members/8%3Alive%3Aalpha1';
  await assert.rejects(h.win.fetch(u,{method:'PUT'}));assert.equal(h.requests.length,0);
});
test('conflicting group evidence at composer entry cannot downgrade into name-only confirmation',async()=>{
  const h=await setup();
  // Two active-source witnesses conflict before the candidate is selected.
  h.add(h.add(h.doc.body,'aside'),'div',{'role':'treeitem','aria-selected':'true','data-thread-id':'19:group2@thread.v2'},'小组甲');
  h.fire(h.opener,'pointerdown');h.fire(h.opener,'click');
  h.select();
  assert.equal(h.by('confirm'),null);assert.deepEqual(h.clicks,[]);
});
