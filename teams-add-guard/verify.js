'use strict';
const Verify = (() => {
  const {send,msg,el,visible}=Guard;
  const rank=Identity.verifiedRank;
  const globalSelector='input[data-tid="AUTOSUGGEST_INPUT"],[data-tid="global-search"] input,[role="banner"] input[role="combobox"],header input[role="searchbox"],[data-tid="search-box"] input,[role="banner"] input[type="search"],header input[type="search"],input[data-tid*="global-search" i]';
  function webRow(row) {
    if (!row || !visible(row) || row.closest('[role="dialog"],[data-tid*="mention" i],form')) return false;
    const anchor=row.closest('a[href]') || row.querySelector('a[href]');
    if (anchor && (anchor.origin!==location.origin || !/^\/v2(?:\/|$)/.test(anchor.pathname) || anchor.target==='_blank')) return false;
    return !row.matches('[disabled],[aria-disabled="true"]');
  }
  // Only native global people results with explicit ownership and strong identity.
  function result(input,target) {
    const candidates=[];
    const attached=Scope.linked(input);
    const lists=attached.length?attached:[...document.querySelectorAll('[role="listbox"][data-tid*="global-search" i],[role="listbox"][data-tid*="autosuggest" i],[role="listbox"][data-tid*="people-search" i]')].filter(list=>{
      if (!target.mri || document.activeElement!==input) return false;
      if ([...document.querySelectorAll('[aria-controls],[aria-owns]')].some(n=>n!==input && !n.contains(input) && Scope.linked(n).includes(list))) return false;
      const a=input.getBoundingClientRect(),b=list.getBoundingClientRect();
      return Math.min(a.right,b.right)-Math.max(a.left,b.left)>0 && Math.abs(b.top-a.bottom)<200;
    });
    for (const list of lists) {
      if (!visible(list) || list.contains(input) || list.closest('[role="dialog"],'+Scope.sidebar)) continue;
      for (const row of list.querySelectorAll('[role="option"],[data-tid*="search-result" i],[data-tid*="people-result" i],[data-tid*="person-result" i]')) {
        if (!webRow(row) || row.querySelector('button,a,[role="button"]')) continue;
        const type=[row.getAttribute('data-type'),row.getAttribute('data-tid'),row.getAttribute('data-result-type'),list.getAttribute('data-tid')].join(' ');
        if (/invite|add-|group|meeting|message/i.test(type)) continue;
        const p=Identity.person(row);
        // Exact MRI on an owned option is sufficient when Teams omits the people label.
        const personEvidence=/person|people|contact|user[-_]?result/i.test(type) ||
          (row.matches('[role="option"]') && Boolean(target.mri && p.mri===target.mri));
        if (personEvidence && !p.group && rank(target,p) && !candidates.some(n=>n.contains(row))) candidates.push(row);
      }
    }
    return candidates.length===1 ? candidates[0] : null;
  }
  async function init() {
    const rec=await send(msg.take);
    if (!rec?.ok) return;
    if (!document.body) await new Promise(done=>document.addEventListener('DOMContentLoaded',done,{once:true}));
    try {sessionStorage.removeItem('tg142:web');} catch {}
    const p=rec.person, source=rec.source || {}, code=p.mri || p.email || p.threadId;
    const status=el('div',{class:'tgv-status',role:'status',text:'正在核对目标私聊，若仍显示原群请等待定位…'});
    const bar=el('div',{id:'teams-guard-verify-bar'},[
      el('div',{class:'tgv-info'},[el('div',{},[
        el('div',{class:'tgv-title',text:'待核实　'+p.name+' · '+code}),status
      ])]),
      el('div',{class:'tgv-actions'},[
        el('button',{type:'button',class:'tgv-btn-ghost',text:'重试私聊',click:e=>{
          if(!e.isTrusted) return;
          const url=Guard.privateChatUrl(p,source.id);
          if(url) {stop('正在重新打开目标私聊…');location.assign(url);}
        }}),
        el('button',{type:'button',class:'tgv-btn-ghost',text:'复制账号',click:async e=>{
          if (!e.isTrusted) return;
          try {await navigator.clipboard.writeText(p.email || code);stop('账号已复制，请核对当前会话。');}
          catch {stop('无法复制，请手动核对上方账号。');}
        }}),
        el('button',{type:'button',class:'tgv-btn-return',text:'返回原群聊',click:async e=>{
          if (!e.isTrusted) return;
          stop('正在返回…');
          if (!(await send(msg.back))?.ok) status.textContent='原标签页已关闭或记录过期，请手动返回。';
        }}),
        el('button',{type:'button',class:'tgv-btn-ghost',text:'×','aria-label':'关闭核实条',click:e=>{if(e.isTrusted) close();}})
      ])
    ]);
    document.body.append(bar);
    let stopped=false, timer, input, query, clicked=false, firstReady=0, lastScan=0;
    const observer=new MutationObserver(schedule);
    const deadline=setTimeout(()=>stop('未能唯一定位私聊。可使用“复制账号”，在 Teams 中手动核对。'),22000);
    const expiry=setTimeout(close,Math.max(0,rec.until-Date.now()));
    function stop(text) {
      stopped=true;
      observer.disconnect();
      clearTimeout(timer); clearTimeout(deadline);
      for(const type of ['pointerdown','keydown']) window.removeEventListener(type,interact,true);
      if (text) status.textContent=text;
    }
    function close() {
      window.removeEventListener('pagehide',close);
      stop(); clearTimeout(expiry); bar.remove(); send(msg.close);
    }
    function interact(e) {
      if (e.isTrusted && !bar.contains(e.target)) stop('自动定位已停止，请核对当前对话的账号。');
    }
    function schedule() {
      if (stopped || timer) return;
      timer=setTimeout(scan,Math.max(80,300-(Date.now()-lastScan)));
    }
    function scan() {
      timer=null;
      if (stopped || !bar.isConnected) return stop();
      lastScan=Date.now();
      const hit=Identity.sidebar(p,source);
      if (hit && Identity.active(hit.row)) return stop('已匹配选中的一对一会话，请查看记录并核实身份。');
      const header=Identity.chatHeader().node;
      if (header) {
        const shell=header.closest('[data-tid="chat-header"],[data-thread-id],[data-chat-id]') || header;
        const now=Identity.probe(shell);
        if (!now.mri && Guard.mri(now.threadId)) now.mri=now.threadId;
        if ((!source.id || now.threadId!==source.id) && !(source.name && !now.threadId && Identity.chatHeader().name===source.name) && Identity.isDirect(now) && rank(p,now)) return stop('会话账号相符，请查看聊天记录。');
      }
      if (clicked) return;
      if (hit && webRow(hit.row)) {
        clicked=true;
        status.textContent='已选中匹配的私聊，正在检查当前会话…';
        hit.row.click();
        return;
      }
      if (input) {
        if (!input.isConnected || input.value!==query) {
          const replacement=[...document.querySelectorAll(globalSelector)].filter(n=>visible(n) && n.value===query);
          if (replacement.length!==1) return stop('搜索状态已改变，请手动核对。');
          input=replacement[0];
        }
        const row=result(input,p);
        if (row) {
          clicked=true;
          status.textContent='已按账号选择人员，等待会话信息…';
          row.click();
        }
        return;
      }
      const fields=[...document.querySelectorAll(globalSelector)].filter(n=>
        visible(n) && !n.closest(Scope.sidebar+',[role="dialog"]') && !n.disabled && !n.readOnly && !n.value);
      if (fields.length!==1 || !Guard.strong(p)) return;
      if (!firstReady) {
        firstReady=Date.now();
        timer=setTimeout(scan,600);
        return;
      }
      // Name is only a search query. It cannot authorize a result or a pass.
      query=p.email || p.name || p.mri;
      if (!query || /^[\/@>]/.test(query) || query.length>120) return;
      input=fields[0];
      input.focus({preventScroll:true});
      if (!input.isConnected || input.value || document.activeElement!==input) return stop('请在顶部搜索中手动核对。');
      status.textContent='正在 Teams 搜索中比对账号，不会按昵称选人。';
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,query);
      input.dispatchEvent(new Event('input',{bubbles:true,composed:true}));
      schedule();
    }
    observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['aria-selected','aria-current','aria-controls','data-selected','data-mri']});
    for(const type of ['pointerdown','keydown']) window.addEventListener(type,interact,true);
    window.addEventListener('pagehide',()=>{stop();clearTimeout(expiry);},{once:true});
    scan();
  }
  return {init,result};
})();
