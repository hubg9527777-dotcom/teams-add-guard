(() => {
  'use strict';
  const {el,visible,send,msg,strong,sameGroup,samePerson}=Guard;
  const VERSION=chrome.runtime.getManifest().version;
  const pointerTypes=['pointerdown','mousedown','pointerup','mouseup','click'];
  const replayEvents=new WeakSet();
  let freshGesture=null, heldEnter=false, nativeEnter=false, entryGroup=null;
  let lastDiagnostic=null, pendingTrigger=null;
  const pickerGroups=new WeakMap(), pickerEntries=new WeakMap(), composerGroups=new WeakMap();
  function rememberEntry(n) {
    const entry=Scope.remember(n);
    if(entry) {
      const g=Identity.group();
      if(entry.kind==='B') {
        const snapshot=Identity.composerSnapshot(g);
        // Preserve the first trusted entry capture if the click follows a
        // pointerdown that already caused Teams to obscure the chat.
        if(entryGroup?.entry.kind==='B' && entryGroup.entry.button===entry.button &&
          entryGroup.until>Date.now() && entryGroup.composer && !snapshot) return;
        if(g.name || g.id || snapshot) entryGroup={group:g,composer:snapshot,entry,until:Date.now()+6000};
      } else if(g.name || g.id) entryGroup={group:g,entry,until:Date.now()+6000};
    }
  }
  function groupFor(ctx) {
    const current=Identity.group();
    if(ctx?.kind==='B') {
      let snapshot=composerGroups.get(ctx.root);
      const prior=entryGroup?.entry.kind==='B' && entryGroup.until>Date.now()?entryGroup:null;
      if(ctx.root.isConnected && (!snapshot || (prior?.composer && prior.composer!==snapshot && Identity.composerGroup(prior.composer)))) {
        snapshot=prior?.composer || Identity.composerSnapshot(current);
        if(snapshot) {
          composerGroups.set(ctx.root,snapshot);
          if(prior) pickerEntries.set(ctx.root,prior.entry);
        }
      }
      if(snapshot) {
        const match=Identity.composerGroup(snapshot);
        if(match) return match;
        // Do not replace a bound snapshot with a different active chat.
        return {id:'',name:'',node:null,url:location.href,conflict:true};
      }
    }
    if(!ctx?.root?.isConnected) return current;
    if(current.name || current.id) {
      // Retain the visible group name if Teams momentarily exposes only its ID.
      const prior=pickerGroups.get(ctx.root);
      if (!current.name && prior?.name && current.id && current.id===prior.id) current.name=prior.name;
      if (!pickerEntries.get(ctx.root)?.bound && entryGroup?.until>Date.now() && sameGroup(entryGroup.group,current) && entryGroup.entry.kind===ctx.kind) pickerEntries.set(ctx.root,entryGroup.entry);
      if (pendingTrigger && pendingTrigger.until>Date.now() && sameGroup(pendingTrigger.group,current)) {
        const trigger=Scope.bindTrigger(pendingTrigger.trigger,ctx);
        if(trigger) {pickerEntries.set(ctx.root,trigger);pendingTrigger=null;}
      }
      pickerGroups.set(ctx.root,current);return current;
    }
    const prior=pickerGroups.get(ctx.root) || (entryGroup?.until>Date.now()?entryGroup.group:null);
    if (prior && Identity.groupStillVisible(prior) && visible(ctx.input)) {pickerGroups.set(ctx.root,prior);return prior;}
    return current;
  }
  let modal=null, pass=null, passTimer, networkPass=null, netTimer, sample=false, sampleTimer;
  let recovery=null, recoveryTimer, nativeGesture=null, nativeTimer;
  let badge=null, frame=0, scanNeeded=false, tracked=null, toastTimer;
  const block=e=>{if (e.cancelable) e.preventDefault(); e.stopImmediatePropagation();};
  const getTarget=e=>e.composedPath()[0];
  function diag(stage,fields={}) {
    lastDiagnostic={version:VERSION,build:Guard.build,stage,...fields};
  }
  function log(action,person,group,layer='UI') {
    send(msg.log,{entry:{action,layer,target:person?.name,group:group?.name}});
  }
  function toast(text,ms=4000) {
    clearTimeout(toastTimer);
    document.getElementById('teams-guard-toast')?.remove();
    const n=el('div',{id:'teams-guard-toast',role:'status',text});
    document.body?.append(n);
    toastTimer=setTimeout(()=>n.remove(),ms);
  }
  function stopRecovery() {clearTimeout(recoveryTimer);recovery=null;}
  function interruptRecovery() {
    if (!recovery) return;
    stopRecovery();
    if(pass) toast('自动恢复已停止，尚未添加。请在本群重选同一账号；Esc 撤销。',8000);
  }
  function revoke() {
    stopRecovery();clearTimeout(nativeTimer);nativeGesture=null;
    clearTimeout(passTimer); pass=null;
    clearTimeout(netTimer); networkPass=null;
  }

  // Observe picker lifetimes and coalesce layout reads to one per frame.
  const resize=new ResizeObserver(()=>schedule());
  function schedule(scan=false) {
    scanNeeded ||= scan===true;
    if (!frame && !document.hidden) frame=requestAnimationFrame(refresh);
  }
  function refresh() {
    frame=0;
    const scan=scanNeeded; scanNeeded=false;
    const ctx=!modal && document.body && Scope.findActiveAddInput(scan);
    if (tracked!==ctx?.input) {
      resize.disconnect();
      tracked=ctx?.input;
      if (tracked) {resize.observe(tracked);resize.observe(ctx.root);groupFor(ctx);}
    }
    if (!tracked || !visible(tracked)) {
      badge?.remove(); badge=null;
      return;
    }
    const rect=tracked.getBoundingClientRect();
    if (!badge) {
      badge=el('div',{id:'teams-guard-hint-pill',text:'🛡 加人防误触保护中'});
      document.body.append(badge);
    }
    const top=Math.max(4,Math.round(rect.top-27))+'px';
    const left=Math.max(4,Math.min(innerWidth-badge.offsetWidth-6,Math.round(rect.right-badge.offsetWidth)))+'px';
    if (badge.style.top!==top) badge.style.top=top;
    if (badge.style.left!==left) badge.style.left=left;
  }
  const watch=new MutationObserver(records=>{
    if (modal) {
      if(modal.anchored && (!modal.overlay.isConnected || !visible(modal.ctx.root))) modal.detach();
      return;
    }
    for (const r of records) {
      if (r.target.closest?.(Scope.owned)) continue;
      if (tracked && (!tracked.isConnected || tracked.closest(Scope.surface)?.contains(r.target) || r.target.contains(tracked))) return schedule();
      if (r.type==='attributes') {
        if (r.target.matches(Scope.inputSel+','+Scope.surface)) return schedule(true);
      } else {
        for (const n of r.addedNodes) {
          if (n.nodeType===1 && !n.matches(Scope.owned) && (n.matches(Scope.inputSel) || n.querySelector(Scope.inputSel))) return schedule(true);
        }
        if (r.target.closest?.(Scope.surface) && r.target.querySelector?.(Scope.inputSel)) return schedule(true);
      }
    }
  });
  function observe() {
    watch.disconnect();
    watch.observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden','aria-hidden','aria-expanded','placeholder','role','aria-label']});
    schedule(true);
  }
  for (const type of ['focusin','input','transitionend','animationend']) {
    window.addEventListener(type,e=>{if(tracked || e.target.matches?.(Scope.inputSel+','+Scope.surface)) schedule();},true);
  }
  for (const type of ['scroll','resize']) window.addEventListener(type,()=>{if(tracked)schedule();},{capture:true,passive:true});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden) schedule(true);else if(recovery || pass) revoke();});
  for(const type of ['blur','focusout']) {
    window.addEventListener(type,e=>{
      if (modal?.ctx && (e.target===window || modal.ctx.root.contains(e.target) || modal.overlay.contains(e.target))) e.stopImmediatePropagation();
    },true);
  }

  function setSample(on) {
    clearTimeout(sampleTimer);
    document.getElementById('teams-guard-inspect-banner')?.remove();
    sample=Boolean(on && document.body && !modal);
    if (!sample) return;
    revoke();
    const exit=el('button',{type:'button',text:'退出',click:()=>setSample(false)});
    document.body.append(el('div',{id:'teams-guard-inspect-banner'},[
      '取样中 · 下次左键或回车将被拦截，请点候选人。60 秒后自动退出。',exit
    ]));
    sampleTimer=setTimeout(()=>setSample(false),60000);
  }
  chrome.runtime.onMessage.addListener((m,sender,reply)=>{
    if (sender.id!==chrome.runtime.id || ![msg.sample,msg.status].includes(m?.type)) return;
    if (m.type===msg.sample) setSample(!sample);
    reply({sample,version:VERSION,build:Guard.build,diagnostic:lastDiagnostic,ready:!modal && Boolean(document.body)});
  });
  function inspect(node,ctx,row) {
    setSample(false);
    const path=[];
    for(let n=node;n instanceof Element && path.length<9;n=n.parentElement) {
      const r=n.getBoundingClientRect();
      path.push({tag:/^(DIV|SPAN|BUTTON|LI|UL|IMG|INPUT|SVG|PATH|SECTION|MAIN|BODY|HTML)$/i.test(n.tagName)?n.tagName:'other',
        role:/^(option|menuitem|button|listbox|listitem|dialog|combobox|treeitem|img|menu|group)$/.test(n.getAttribute('role'))?n.getAttribute('role'):'-',
        size:[Math.round(r.width),Math.round(r.height)],hasTid:n.hasAttribute('data-tid'),hasControls:n.hasAttribute('aria-controls')});
    }
    const p=row && Identity.person(row);
    const report=JSON.stringify({version:chrome.runtime.getManifest().version,entry:ctx?.kind||'-',matched:!!row,
      hasMRI:!!p?.mri,hasEmail:!!p?.email,conflict:!!p?.conflict,path},null,2);
    const copy=el('button',{type:'button',id:'teams-guard-confirm',text:'复制诊断',click:async()=>{
      try {await navigator.clipboard.writeText(report);toast('已复制，不含账号和聊天内容。');}
      catch {toast('请手动选中诊断文字复制。');}
    }});
    dialog({title:'已拦截本次取样',tag:'本地诊断',body:[el('pre',{id:'teams-guard-inspect-pre',text:report})],extra:copy});
  }

  function dialog({title,tag,body,ctx,cancel,confirm,extra,netId}) {
    const cancelBtn=el('button',{id:'teams-guard-cancel',type:'button',text:confirm?'取消（不添加）':'关闭'});
    const confirmBtn=confirm && el('button',{id:'teams-guard-confirm',type:'button',text:'确认添加'});
    const box=el('div',{id:'teams-guard-modal',role:'alertdialog','aria-modal':'true','aria-labelledby':'teams-guard-title'},[
      el('div',{id:'teams-guard-badge-row'},[
        el('div',{id:'teams-guard-title',text:title}),el('span',{id:'teams-guard-layer-tag',text:tag+' · v'+VERSION})
      ]),...body,el('div',{id:'teams-guard-actions'},[cancelBtn,confirmBtn || extra])
    ]);
    const overlay=el('div',{id:'teams-guard-overlay'},[box]);
    let timer;
    function finish(allow=false) {
      if (modal?.overlay!==overlay) return;
      clearTimeout(timer);
      overlay.remove(); modal=null;
      schedule(true);
      if (allow) confirm();
      else {
        cancel?.();
        if(ctx?.input.isConnected && visible(ctx.input)) ctx.input.focus({preventScroll:true});
      }
    }
    freshGesture=null;
    modal={overlay,ctx,netId,cancel:()=>finish(false)};
    // Bubble only. Do not cancel pointer defaults inside the dialog.
    for (const type of [...pointerTypes,'dblclick','keyup','keydown']) overlay.addEventListener(type,e=>e.stopPropagation(),false);
    cancelBtn.addEventListener('click',()=>finish(false));
    if (confirmBtn) {
      const due=performance.now()+1500;
      function tick() {
        const left=due-performance.now();
        confirmBtn.disabled=left>0;
        confirmBtn.textContent=left>0?'确认添加 ('+(Math.ceil(left/100)/10).toFixed(1)+'s)':'确认添加';
        if (left>0) timer=setTimeout(tick,Math.min(100,Math.ceil(left)));
      }
      tick();
      confirmBtn.addEventListener('click',e=>{
        if (e.isTrusted && freshGesture===confirmBtn && !confirmBtn.disabled && performance.now()>=due) {freshGesture=null;finish(true);}
      });
    }
    badge?.remove(); badge=null;
    // A body-level overlay looks like an outside click to document capture
    // listeners. Anchor it inside the original picker while it is available.
    const state=modal;
    function mount(parent) {
      parent.append(overlay);
      if (typeof overlay.showPopover==='function') {
        try {
          overlay.setAttribute('popover','manual');
          overlay.showPopover();
        } catch {overlay.removeAttribute('popover');}
      }
    }
    state.detach=()=>{
      if(modal!==state || !state.anchored) return;
      state.anchored=false;
      overlay.remove();
      mount(document.body);
    };
    state.anchored=!!(ctx && visible(ctx.root) && typeof overlay.showPopover==='function');
    if(state.anchored) mount(ctx.root);
    else document.body.append(overlay);
    if(ctx) overlay.addEventListener('mousedown',e=>{
      if(e.button===0 && ctx.input.contains(document.activeElement)) e.preventDefault();
    },false);
    // Retain picker focus to avoid closing the list when opening confirmation.
    if(!ctx) cancelBtn.focus({preventScroll:true});
  }

  function prompt(row,ctx,raw,p,g) {
    revoke();
    const intent={query:Scope.value(ctx.input).slice(0,180),entry:pickerEntries.get(ctx.root),kind:ctx.kind};
    log('已拦截',p,g);
    const hit=!p.conflict && (strong(p) || p.threadId) && Identity.sidebar(p,g);
    const profile=Guard.target(p);
    if (hit && hit.meta.threadId!==g.id && /@unq\.gbl\.spaces$/i.test(hit.meta.threadId)) profile.threadId=hit.meta.threadId;
    if(profile.threadId===g.id || !/@unq\.gbl\.spaces$/i.test(profile.threadId)) profile.threadId='';
    const source={id:g.id,name:g.name};
    const recent=Identity.preview(hit);
    const canVerify=!p.conflict && Boolean(Guard.privateChatUrl(profile,g.id));
    const verifyStatus=el('div',{class:'tg-verify-status',role:'status'});
    const details=[p.email && '邮箱　'+p.email,p.phone && '电话　'+p.phone,p.mri && '账号　'+p.mri].filter(Boolean);
    const card=el(canVerify?'button':'div',{id:'teams-guard-user',...(canVerify?{class:'tg-clickable',type:'button'}:{})},[
      Identity.avatar(p),el('span',{id:'teams-guard-user-text'},[
        el('span',{id:'teams-guard-name',text:p.name || '未读取到姓名'}),
        el('span',{id:'teams-guard-sub',text:details.join('\n') || '页面未提供账号标识'}),
        canVerify && el('span',{id:'teams-guard-chat-pill',text:'在新标签页打开私聊核实 ↗'})
      ])
    ]);
    if (canVerify) card.addEventListener('click',async e=>{
      if (!e.isTrusted || card.disabled) return;
      card.disabled=true;
      verifyStatus.textContent='正在打开独立核实页…';
      const res=await send(msg.open,{target:profile,source,version:VERSION,build:Guard.build});
      card.disabled=false;
      if (res?.ok) {
        log('打开核实页',p,g);
        verifyStatus.textContent='已打开候选人的私聊链接，核对聊天记录后返回。';
      } else {
        verifyStatus.textContent=res?.code==='VERSION'?'扩展已更新，请刷新本页后重新核实。':'未能打开核实页，请重新加载扩展并刷新 Teams。';
        toast(verifyStatus.textContent,6500);
      }
    });
    const problem=p.conflict?'检测到多个账号信息，请重新选择。':!strong(p)?'缺少唯一账号，已停止添加。请使用取样诊断。':
      !g.name && !g.id?'无法识别目标群，请重新打开群聊。':'';
    dialog({ctx,title:'确认把此人加入群聊？',tag:ctx.kind==='A'?'群成员':'聊天内新增',
      body:[el('div',{class:'tg-warning',text:'加入后，对方可能看到群内历史消息。请核对账号和群名。'}),card,canVerify && verifyStatus,
        recent && el('div',{id:'teams-guard-recent',text:'最近私聊　'+recent}),
        el('div',{id:'teams-guard-group'},['目标群聊　',el('strong',{text:g.name || g.id || '未识别'})]),
        problem && el('div',{class:'tg-warning',text:problem})],
      cancel:()=>log('已取消',p,g),confirm:problem?null:()=>release(row,ctx,raw,p,g,intent)});
  }

  function sameCandidate(p,next) {
    return samePerson(p,next) && p.name===next.name &&
      Guard.avatarMatches(p,next);
  }
  function armNetwork(p,g) {
    clearTimeout(netTimer);
    networkPass=g.id?{person:Guard.target(p),group:g.id,composer:g.composer,until:Date.now()+8000}:null;
    if(networkPass) netTimer=setTimeout(()=>{networkPass=null;},8000);
  }
  function replay(row,ctx,raw,p,g) {
    const current=Scope.recoveryInput(ctx);
    if (!current || current.input!==ctx.input || Scope.findDropdownOption(row,current)!==row ||
        !sameCandidate(p,Identity.person(row)) || !sameGroup(g,groupFor(ctx)) || modal) return false;
    // Focus the original picker again before sending the interaction.
    ctx.input.focus({preventScroll:true});
    if (!visible(row) || !sameCandidate(p,Identity.person(row)) || !sameGroup(g,groupFor(ctx)) ||
        Scope.findDropdownOption(row,Scope.recoveryInput(ctx))!==row) return false;
    stopRecovery();clearTimeout(passTimer);pass=null;
    const target=raw?.isConnected && row.contains(raw)?raw:row;
    const rect=target.getBoundingClientRect();
    const common={bubbles:true,cancelable:true,composed:true,view:window,button:0,detail:1,
      clientX:rect.left+rect.width/2,clientY:rect.top+rect.height/2};
    armNetwork(p,g);
    diag('synthetic-replay',{groupId:!!g.id,entry:ctx.kind});
    for (const type of pointerTypes) {
      if (!target.isConnected || !row.contains(target) || !visible(row) || !sameCandidate(p,Identity.person(row)) ||
          !sameGroup(g,groupFor(ctx)) || modal) {
        // An earlier event might have submitted the selection. Never retry it automatically.
        diag('replay-interrupted',{groupId:!!g.id,entry:ctx.kind,event:type});
        log('已尝试放行，结果待核对',p,g);
        toast('已尝试提交，请检查群成员列表；未自动重试。');return true;
      }
      const opts={...common,buttons:type.endsWith('down')?1:0};
      const e=type.startsWith('pointer')?new PointerEvent(type,{...opts,pointerId:1,pointerType:'mouse',isPrimary:true}):new MouseEvent(type,opts);
      replayEvents.add(e);
      try {target.dispatchEvent(e);} finally {replayEvents.delete(e);}
    }
    diag('replay-dispatched',{groupId:!!g.id,entry:ctx.kind});
    log('已放行一次（待核对）',p,g);
    toast('已提交本次选择，请以 Teams 群成员列表为准。');
    return true;
  }
  function release(row,ctx,raw,p,g,intent) {
    revoke();
    if (!sameGroup(g,groupFor(ctx))) {
      const now=Identity.group();
      diag('group-changed',{entry:ctx.kind,groupId:!!g.id,currentGroupId:!!now.id,
        sameId:!!g.id && g.id===now.id,sameName:g.name===now.name,sameUrl:g.url===now.url,
        originalConnected:!!g.node?.isConnected,originalVisible:visible(g.node),
        composerBound:!!g.composer});
      log('群聊变更，已阻断',p,g);
      return toast('目标群已变化或无法核对，未执行添加。请重新选择。');
    }
    if (visible(row) && visible(ctx.input) && ctx.root.isConnected) {
      if (!sameCandidate(p,Identity.person(row))) {
        log('候选变化，已阻断',p,g);
        return toast('候选人已变化，未执行添加。请重新选择。');
      }
      if (replay(row,ctx,raw,p,g)) return;
    }
    if (!g.id || !strong(p)) {diag('missing-stable-identity',{groupId:!!g.id,hasMRI:!!p.mri,hasEmail:!!p.email});return toast('名单已收起，缺少稳定的群或账号 ID。请重新选择并确认。',5500);}
    // Only an explicit confirmation can create this short, same-account/same-group intent.
    const job={original:ctx,person:p,group:g,intent,until:Date.now()+6000,opened:false,phase:'start',focusAt:0,rows:0,matches:0,opener:false,field:'missing'};
    pass={person:{...Guard.target(p),avatar:p.avatar},group:{...g,node:null},until:Date.now()+20000};
    passTimer=setTimeout(()=>{pass=null;stopRecovery();},20000);
    recovery=job;
    log('正在恢复名单',p,g);
    toast('正在恢复名单并按账号重新定位「'+p.name+'」…',6500);
    recover(job);
  }
  function updateRecoveryDiag(job,stage) {
    diag(stage,{groupId:!!job.group.id,entry:job.intent?.kind||'-',opener:job.opener,opened:job.opened,
      field:job.field,originalConnected:job.original.input.isConnected,remembered:!!job.intent.entry,bound:!!job.intent.entry?.bound,inputs:job.inputs??0,phase:job.phase,rows:job.rows,matches:job.matches,hasQuery:!!job.intent?.query});
  }
  function writeSearch(input,value) {
    if(input.matches('input')) {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,value);
    } else if(input.matches('[contenteditable="true"]')) {
      input.textContent=value;
    } else return false;
    input.dispatchEvent(new Event('input',{bubbles:true,composed:true}));
    return true;
  }
  const currentGroupFor=g=>g.composer?Identity.composerGroup(g.composer):Identity.group();
  function recover(job) {
    if(recovery!==job || !pass) return;
    const {person:p,group:g,intent}=job;
    if(document.hidden || !sameGroup(g,currentGroupFor(g)) || modal || sample) {
      updateRecoveryDiag(job,'context-changed');
      revoke();return toast('群聊或页面状态已改变，已取消本次授权。');
    }
    if(Date.now()>=job.until) {
      updateRecoveryDiag(job,'recovery-timeout');
      stopRecovery();log('等待原生点选',p,g);
      const reason=job.field==='ambiguous'?'检测到多个新增框':job.field==='missing'?
        (job.opened?'人数按钮未打开名单':'未找到原人数按钮'):job.matches>1?'匹配到重复候选项':job.rows?'未匹配到已确认账号':'新增框未返回名单';
      return toast(reason+'，尚未添加。请在本群点“人数＋”，重选刚确认的账号。Esc 撤销。',12000);
    }
    const inputs=Scope.recoveryInputs();job.inputs=inputs.length;
    const ctx=inputs.find(x=>x.input===job.original.input && x.root===job.original.root) || (inputs.length===1?inputs[0]:null);
    if(ctx) {
      if (ctx.kind!==intent?.kind && !job.opened) {updateRecoveryDiag(job,'entry-changed');revoke();return toast('新增入口已改变，请重新确认。');}
      const rows=Scope.recoveryRows(ctx);
      const matches=rows.filter(row=>sameCandidate(p,Identity.person(row)));
      job.rows=rows.length;job.matches=matches.length;
      const query=intent?.query || p.email || p.name;
      const value=Scope.value(ctx.input);
      job.field=!value?'empty':value===query?'original':'changed';
      if(matches.length===1 && replay(matches[0],ctx,matches[0],p,g)) return;
      // Never overwrite a new query the user or Teams has entered.
      if(query && job.field!=='changed' && matches.length===0 && job.phase!=='filled') {
        if(job.phase==='start') {
          ctx.input.focus({preventScroll:true});
          job.focusAt=Date.now();job.phase='focused';
        }
        if(job.phase==='focused' && Date.now()-job.focusAt>=320 && visible(ctx.input) && sameGroup(g,currentGroupFor(g))) {
          if(Scope.value(ctx.input)===query) {
            // React may keep the old input value while unmounting its list.
            // Change it to empty first, then restore it on a later scan.
            job.phase='cleared';job.clearedAt=Date.now();
            if(!writeSearch(ctx.input,'')) job.phase='unsupported';
          } else if(!Scope.value(ctx.input)) {
            job.phase='cleared';job.clearedAt=Date.now()-160;
          }
        }
        if(job.phase==='cleared' && Date.now()-job.clearedAt>=160 && !Scope.value(ctx.input) &&
            visible(ctx.input) && sameGroup(g,currentGroupFor(g))) {
          job.phase='filled';
          if(!writeSearch(ctx.input,query)) job.phase='unsupported';
        }
      }
    } else if(inputs.length>1) {
      job.field='ambiguous';
    } else if(!job.opened) {
      job.field='missing';
      const opener=Scope.recoveryOpener(intent?.entry);
      job.opener=!!opener;
      if(opener && sameGroup(g,currentGroupFor(g))) {
        job.opened=true;rememberEntry(opener);opener.click();
      }
    }
    updateRecoveryDiag(job,'recovering');
    recoveryTimer=setTimeout(()=>recover(job),160);
  }
  function endNative() {clearTimeout(nativeTimer);nativeGesture=null;}
  function nativeContinuation(e,node) {
    if(!nativeGesture) return false;
    if(e.type==='pointerdown') {endNative();return false;}
    const a=nativeGesture;
    if (a.invalid || !e.isTrusted || !a.row.contains(node) || !visible(a.row) ||
        !sameCandidate(a.person,Identity.person(a.row)) || !sameGroup(a.group,currentGroupFor(a.group)) || modal) {
      block(e);a.invalid=true;
      diag('trusted-selection-tail-blocked',{groupId:!!a.group.id,event:e.type});
      clearTimeout(netTimer);networkPass=null;
      if(e.type==='click') endNative();
      return true;
    }
    if(e.type==='click') endNative();
    return true;
  }
  function nativeStart(e,row,p,g) {
    stopRecovery();clearTimeout(passTimer);pass=null;
    armNetwork(p,g);
    if(e.type!=='click') {
      nativeGesture={row,person:p,group:g};
      nativeTimer=setTimeout(endNative,1500);
    }
    diag('trusted-selection',{groupId:!!g.id,event:e.type});
    log('原生点选放行（待核对）',p,g);
    toast('已授权本次原生点选，请检查 Teams 群成员列表。');
  }

  function handlePointer(e) {
    if (replayEvents.has(e) || e.button!==0) return;
    const node=getTarget(e);
    if (nativeContinuation(e,node)) return;
    if(recovery && e.isTrusted) interruptRecovery();
    if (!node?.closest) return;
    if (modal?.overlay.contains(node)) {
      if (e.isTrusted && (e.type==='pointerdown'||e.type==='mousedown')) {
        freshGesture=node.closest('button');
      }
      return;
    }
    if (modal) {if (e.type==='pointerdown'||e.type==='mousedown') freshGesture=null;return block(e);}
    if (node.closest('[id="teams-guard-inspect-banner"],[id="teams-guard-verify-bar"]')) return;
    if (sample) {
      block(e);
      if (['pointerdown','mousedown','click'].includes(e.type)) {
        const ctx=Scope.findActiveAddInput(true);
        inspect(node,ctx,Scope.findDropdownOption(node,ctx));
      }
      return;
    }
    if(e.isTrusted && (e.type==='pointerdown' || e.type==='click')) {
      const trigger=Scope.candidateTrigger(node);
      if(e.type==='pointerdown' && !trigger && !visible(tracked) && !node.closest(Scope.surface)) pendingTrigger=null;
      if(trigger && !visible(tracked) && (e.type==='pointerdown' || !pendingTrigger || pendingTrigger.until<Date.now())) {
        const group=Identity.group();
        if(group.id) pendingTrigger={trigger,group,until:Date.now()+4000};
      }
    }
    if (e.type==='pointerdown' || e.type==='click') rememberEntry(node);
    if (node.closest(Scope.excluded)) return;
    const scan=!tracked && (e.type==='pointerdown'||e.type==='click'||e.type==='mousedown') &&
      Boolean(node.closest(Scope.rowSel+','+Scope.surface+', [role="listbox"],[data-mri]'));
    const ctx=Scope.findActiveAddInput(scan);
    if (!ctx) return;
    const row=Scope.findDropdownOption(node,ctx);
    if (!row) return;
    const p=Identity.person(row), g=groupFor(ctx);
    if (pass && e.isTrusted && ['pointerdown','mousedown','click'].includes(e.type)) {
      if(Guard.ticketMatches(pass,p,g,Date.now())) return nativeStart(e,row,p,g);
      diag('native-selection-mismatch',{groupId:!!g.id,sameGroup:sameGroup(pass.group,g,true),
        sameAccount:samePerson(pass.person,p),sameName:pass.person.name===p.name,
        sameAvatar:Guard.avatarMatches(pass.person,p),hasMRI:!!p.mri,hasEmail:!!p.email});
    }
    block(e);
    if (e.type==='mouseup' || e.type==='pointerup') return;
    prompt(row,ctx,node,p,g);
  }
  for (const type of pointerTypes) window.addEventListener(type,handlePointer,{capture:true,passive:false});

  window.addEventListener('keydown',e=>{
    if (modal) {
      if (e.key==='Escape') {block(e);modal.cancel();return;}
      if (e.key==='Enter') {heldEnter=true;return block(e);}
      if (e.isTrusted && e.key===' ' && !e.repeat && modal.overlay.contains(getTarget(e))) freshGesture=getTarget(e).closest('button');
      if (e.key==='Tab') {
        block(e);
        const controls=[...modal.overlay.querySelectorAll('button:not(:disabled)')];
        const i=controls.indexOf(document.activeElement);
        controls[(i+(e.shiftKey?-1:1)+controls.length)%controls.length]?.focus();
      } else if (!modal.overlay.contains(getTarget(e)) && !e.ctrlKey && !e.metaKey && !e.altKey) block(e);
      return;
    }
    if(e.key==='Escape' && (pass || sample || nativeGesture)) {
      revoke();setSample(false);toast('已取消临时授权或取样。');return;
    }
    if(recovery && e.isTrusted) interruptRecovery();
    if (e.key!=='Enter') return;
    if(nativeEnter && e.repeat) return block(e);
    const node=getTarget(e);
    if (!node?.closest || node.closest(Scope.owned)) return;
    if (e.isComposing || e.keyCode===229) {
      // Preserve the native IME commit but keep it out of the picker's React Enter handler.
      if (sample || Scope.findActiveAddInput(false)?.input.contains(node)) e.stopImmediatePropagation();
      return;
    }
    if (sample) {
      block(e);
      const ctx=Scope.findActiveAddInput(true);
      return inspect(node,ctx,ctx && Scope.selected(ctx));
    }
    rememberEntry(node);
    const desc=document.getElementById(node.getAttribute('aria-activedescendant') || '');
    if(desc) rememberEntry(desc);
    if (node.closest(Scope.excluded)) return;
    const ctx=Scope.findActiveAddInput(true);
    if (!ctx) return;
    const inInput=ctx.input.contains(node);
    const row=inInput?Scope.selected(ctx):Scope.findDropdownOption(node,ctx);
    if (!inInput && !row) return;
    if(row && pass && e.isTrusted && !e.repeat) {
      const p=Identity.person(row),g=groupFor(ctx);
      if(Guard.ticketMatches(pass,p,g,Date.now())) {
        nativeEnter=true;heldEnter=false;nativeStart({type:'click'},row,p,g);return;
      }
    }
    block(e);heldEnter=true;
    if (e.repeat) return;
    if (!row) return toast('无法确认高亮账号，已拦截回车。请用鼠标点选具体人员。');
    prompt(row,ctx,row,Identity.person(row),groupFor(ctx));
  },true);
  window.addEventListener('keyup',e=>{
    if(e.key==='Enter') nativeEnter=false;
    if ((heldEnter && e.key==='Enter') || (modal && (e.key==='Enter' || e.key==='Escape'))) {heldEnter=false;block(e);}
  },true);

  function answer(id,ok) {
    document.dispatchEvent(new CustomEvent('tg141:answer',{detail:JSON.stringify({id,ok})}));
  }
  document.addEventListener('tg141:timeout',e=>{
    try {
      if (modal?.netId && modal.netId===JSON.parse(e.detail).id) {
        modal.cancel();toast('网络确认超时，本次请求已取消。');
      }
    } catch {}
  });
  document.addEventListener('tg141:request',e=>{
    let req;
    try {if(typeof e.detail!=='string' || e.detail.length>4096) return;req=JSON.parse(e.detail);} catch {return;}
    if (!req || typeof req.id!=='string' || req.id.length>64) return;
    const {id,who,group,ambiguous}=req;
    if (typeof who!=='string' || who.length>260 || typeof group!=='string' || group.length>260 || typeof ambiguous!=='boolean') return;
    if (sample) return answer(id,false);
    const g=networkPass?.composer?Identity.composerGroup(networkPass.composer)||{id:'',name:''}:Identity.group();
    const p={mri:Guard.mri(who),email:Guard.email(who),name:'成员请求'};
    if (modal || !document.body || ambiguous || !strong(p) || !Guard.thread(group) || !g.id || g.id!==group) {
      log('请求不明或冲突，已阻断',p,g,'NET');
      if (!modal) toast('无法唯一核对加人请求，已阻止。请检查群成员后重试。');
      return answer(id,false);
    }
    if (networkPass && networkPass.until>Date.now() && networkPass.group===group && g.id===group &&
        samePerson(networkPass.person,p)) {
      clearTimeout(netTimer);networkPass=null;
      diag('network-request-authorized',{groupId:true});
      log('单次请求放行',p,g,'NET');
      return answer(id,true);
    }
    revoke();
    log('已拦截请求',p,g,'NET');
    dialog({title:'请核对加人请求',tag:'网络辅助',netId:id,
      body:[el('div',{class:'tg-warning',text:'没有匹配到本次授权，请核对下列账号和群 ID。'}),
        el('div',{id:'teams-guard-user',text:p.mri || p.email}),
        el('div',{id:'teams-guard-group',text:g.name+' · '+group})],
      cancel:()=>{log('已阻断请求',p,g,'NET');answer(id,false);},
      confirm:()=>{
        const latest=Identity.group();
        const ok=latest.id===group && sameGroup(g,latest);
        answer(id,ok);
        log(ok?'请求放行':'无法核对群，已阻断',p,g,'NET');
        if (!ok) toast('当前群与请求不一致或缺少群 ID，请重新打开群聊。');
      }});
  });
  window.addEventListener('pagehide',()=>{
    modal?.cancel();revoke();setSample(false);
    watch.disconnect();resize.disconnect();tracked=null;
    if (frame) cancelAnimationFrame(frame);
    frame=0;
    clearTimeout(toastTimer);document.getElementById('teams-guard-toast')?.remove();
  });
  window.addEventListener('pageshow',e=>{if(e.persisted) observe();});
  observe();
  Verify.init().catch(()=>{});
})();
