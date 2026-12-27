'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {build}=require('./dom.cjs');
async function scenario(attrs={},text='37'){
  const h=build();await new Promise(setImmediate);
  const f=h.fixture('A');Object.assign(h,f);
  h.dialog.remove();h.list.remove();
  h.opener.attrs=attrs;h.opener.textContent=text;
  h.opener.addEventListener('click',()=>{
    if(!h.dialog.isConnected){
      h.doc.body.append(h.dialog,h.list);h.input.focus();
      if('aria-expanded' in h.opener.attrs)h.opener.attrs['aria-expanded']='true';
    }
  });
  h.fire(h.opener,'pointerdown');h.fire(h.opener,'click');h.advance();
  h.fire(h.a,'pointerdown');h.advance(1600);
  const clicks=[];h.a.addEventListener('click',()=>clicks.push('a'));h.b.addEventListener('click',()=>clicks.push('b'));
  const confirm=()=>{for(const t of ['pointerdown','mousedown','pointerup','mouseup','click'])h.fire(h.by('confirm'),t);};
  const status=()=>{let r;h.listeners.msg({type:'sample.status'},{id:'test'},v=>r=v);return r.diagnostic;};
  return {...h,clicks,confirm,status};
}
for(const [title,attrs,text] of [['numeric only',{},'37'],['expanded icon',{'aria-expanded':'false'},''],['localized label',{'aria-label':'聊天參與者清單'},'']]){
  test('reopen '+title+' after entire group panel unmounts',async()=>{
    const h=await scenario(attrs,text);
    h.dialog.remove();h.list.remove();
    if('aria-expanded' in attrs)h.opener.attrs['aria-expanded']='false';
    h.confirm();for(let i=0;i<42;i++)h.advance(160);
    assert.deepEqual(h.clicks,['a'],JSON.stringify(h.status()));
  });
}
test('document capture outside dismissal and native mousedown focus loss',async()=>{
  const h=build();await new Promise(setImmediate);
  h.env.Element.prototype.showPopover=function(){this.open=true;};
  const f=h.fixture();h.advance();
  h.doc.addEventListener('pointerdown',e=>{
    if(!f.dialog.contains(e.target) && !f.list.contains(e.target)){f.dialog.remove();f.list.remove();}
  },true);
  let clicks=0;f.a.addEventListener('click',()=>clicks++);
  h.fire(f.a,'pointerdown');h.advance(1600);
  const btn=h.by('confirm');
  const pointer=h.fire(btn,'pointerdown');
  assert.ok(!pointer.defaultPrevented);
  const mouse=h.fire(btn,'mousedown');if(!mouse.defaultPrevented){btn.focus();f.list.remove();}
  h.fire(btn,'pointerup');h.fire(btn,'mouseup');h.fire(btn,'click');
  assert.equal(clicks,1);
});
test('recycled numeric button must not be used as opener',async()=>{
  const h=await scenario();h.dialog.remove();h.list.remove();
  h.opener.textContent='删除聊天';h.confirm();h.advance(6500);
  assert.deepEqual(h.clicks,[]);assert.equal(h.status().opened,false);
});
test('known original picker remains usable with another matching editor',async()=>{
  const h=await scenario();h.add(h.dialog,'input',{'aria-label':'新增'});
  h.confirm();assert.deepEqual(h.clicks,['a']);
});
