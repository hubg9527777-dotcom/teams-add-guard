'use strict';
// A picker must be inside a local surface. Never borrow a heading elsewhere.
const Scope = (() => {
  const {visible} = Guard;
  const inputSel = 'input:not([type]),input[type="text"],input[type="search"],[role="combobox"],[role="searchbox"],[contenteditable="true"]';
  const surface = '[role="dialog"],[role="alertdialog"],[popover],[data-popper-placement],[data-portal-node],[data-tid*="popover" i],[data-tid*="add-member" i],[data-tid*="add-people" i]';
  const sidebar = 'aside,nav,[role="navigation"],[role="tree"],[data-tid*="chat-list" i],[data-tid*="chatlist" i],[data-tid*="left-rail" i]';
  const excluded = sidebar + ',header,[role="banner"],[role="search"],[aria-multiline="true"],[data-tid*="ckeditor" i],[data-tid*="compose-box" i],[data-tid*="global-search" i],[data-tid="AUTOSUGGEST_INPUT"],[data-tid*="mention" i],[data-tid*="message-body" i]';
  const rowSel = '[role="option"],[role="menuitem"],[role="listitem"],li,[data-tid*="suggestion" i],[data-tid*="search-result" i],[data-tid*="picker-item" i]';
  const listSel = '[role="listbox"],[role="menu"],[data-tid*="suggestions" i],[data-tid*="picker-list" i]';
  const owned = '[id^="teams-guard-"]';
  const entryB = /^(?:將某人新增至聊天|将某人(?:新增|添加)(?:至|到)聊天|add someone to (?:this |the )?chat|agregar a alguien al chat)$/i;
  const entryA = /新增(?:人員|成員|參與者)|添加(?:人员|成员|参与者)|查看(?:和|并|與)?添加|檢視(?:和|及|與|並)?新增|(?:view (?:and|&) )?add (?:people|members|participants)|agregar (?:personas|miembros|participantes)|(?:people|member|participant)s?[-_]?(?:picker|button|count|list-button)|add[-_]?(?:people|members|participants)/i;
  const add = /^(?:新增|添加|加入|add|agregar|añadir)(?:\s*(?:人員|人员|成員|成员|聯絡人|联系人|people|members|participants|personas|miembros))?(?:\s*(?:至聊天|到聊天|to (?:this |the )?chat|al chat))?[:：]?$/i;
  const share = /^(?:分享連結|分享链接|共享链接|共用連結|share (?:a |chat )?link|compartir (?:vínculo|enlace))$/i;
  const action = /^(?:×$|✕$|✖$|x$|移除|刪除|删除|關閉|关闭|清除|複製連結|复制链接|通知聊天中的每|remove\b|delete\b|clear\b|close\b|copy link|notify everyone|quitar\b|eliminar\b)/i;
  const desc = el => ['aria-label','title','data-tid','placeholder','name','id'].map(k=>el.getAttribute(k)||'').join(' ');
  const label = el => (el.getAttribute('aria-label') || el.innerText || el.textContent || '').trim().replace(/\s+/g,' ');
  const value = el => (el.value ?? el.innerText ?? '').trim();
  const ids = (n, attr) => (n?.getAttribute(attr)||'').trim().split(/\s+/).filter(Boolean);
  function linked(n) {
    const owner = n.parentElement?.closest?.('[role="combobox"]');
    const tokens = [n,owner].flatMap(x=>[...ids(x,'aria-controls'),...ids(x,'aria-owns')]);
    return [...new Set(tokens.map(id=>n.getRootNode().getElementById(id) || document.getElementById(id)).filter(Boolean))];
  }
  const isFilter = (n, root) => {
    if (n.closest(excluded) || /filter|篩選|筛选|filtrar|chat[-_ ]?list|rail-search|global[-_ ]?search|搜尋聊天|搜索聊天|search chats|搜尋訊息|搜索消息|type a message|輸入訊息|输入消息/i.test(desc(n))) return true;
    const text = root.innerText || '';
    const count = [/未讀取|未读|unread|no leídos/i,/會議聊天|会议聊天|meeting chats?|chats de reuniones/i,
      /已取消靜音|已靜音|已静音|muted|silenciados/i].filter(re=>re.test(text)).length;
    return count>=2 || (count>=1 && /(?:^|\n)\s*(聊天|chats?)\s*(?:\n|$)/i.test(text));
  };
  let entry = null, cached = null;
  const known = new WeakMap();
  function entryButton(node) {
    if (node.closest(sidebar + ',' + owned)) return;
    const button=node.closest('button,[role="button"],[role="menuitem"],[role="option"],li') ||
      node.closest('[data-tid]') || node;
    const text=button.childElementCount<14 && button.textContent.length<180 ? label(button) : '';
    const shortText=button.textContent.length<100 && button.textContent.trim();
    const b=entryB.test(text) || entryB.test(shortText) || (node.textContent.length<100 && entryB.test(label(node))) ||
      /add[-_]?someone[-_]?to[-_]?chat/i.test(desc(button));
    const a=entryA.test(desc(button)+' '+text) || /^\d+\s*[+＋]$/.test(text);
    return a || b ? {button,kind:b?'B':'A'} : null;
  }
  function remember(node) {
    const result=entryButton(node);
    if (!result) return null;
    entry={until:Date.now()+6000,url:location.href,kind:result.kind};
    return result;
  }
  function proof(input, root) {
    if (isFilter(input, root)) return null;
    const prior = known.get(root);
    const evidence = prior?.url === location.href ? prior : (entry?.url === location.href && entry.until>Date.now()?entry:null);
    const attr = [input,root].map(x=>x.getAttribute('aria-label')||'');
    const labels = [...attr, input.getAttribute('placeholder')||''];
    for (const key of ids(input,'aria-labelledby')) {
      const text=document.getElementById(key);
      if (text && root.contains(text) && visible(text)) labels.push(label(text));
    }
    const walker = document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
    for (let i=0, t; i<240 && (t=walker.nextNode()); i++) {
      const s = t.nodeValue.trim();
      if (!s || s.length>65 || !(add.test(s)||share.test(s)||entryB.test(s))) continue;
      const p=t.parentElement;
      if (p && !p.closest('[role="option"],[role="listbox"],[role="menuitem"],[role="listitem"],[hidden],[aria-hidden="true"]') &&
          visible(p) && (!p.closest('button,[role="button"]') || share.test(s))) labels.push(s);
    }
    for (const btn of root.querySelectorAll('button[aria-label],[role="button"][aria-label]')) {
      if (visible(btn) && share.test(btn.getAttribute('aria-label'))) labels.push(btn.getAttribute('aria-label'));
    }
    const anchor = labels.some(s=>add.test(s)||entryB.test(s));
    if (!anchor) return null;
    const hasShare = labels.some(s=>share.test(s));
    const explicit = labels.some(s=>entryB.test(s)|| (add.test(s) && /聊天|chat/i.test(s))) ||
      /(?:chat.*add[-_]?(people|member)|add[-_]?(people|member).*chat)/i.test(desc(root)+' '+desc(input));
    if (!hasShare && !explicit && !evidence) return null;
    const kind = hasShare?'A':evidence?.kind||'B';
    known.set(root,{kind,url:location.href});
    if (entry && evidence===entry) entry=null;
    return {input,root,kind};
  }
  function qualify(n) {
    if (!n?.matches(inputSel) || n.closest(owned+','+excluded) || n.disabled || !visible(n)) return null;
    if (!n.matches('input,[contenteditable="true"]') && n.querySelector('input,[contenteditable="true"]')) return null;
    for (let root=n.parentElement; root && root!==document.body && root!==document.documentElement; root=root.parentElement) {
      if (!root.matches(surface) && !['absolute','fixed'].includes(getComputedStyle(root).position)) continue;
      const r=root.getBoundingClientRect();
      if (r.width>850 && r.height>innerHeight*0.85) continue;
      const hit=proof(n,root);
      if (hit) return hit;
    }
    return null;
  }
  function findActiveAddInput(scan=false) {
    const active = document.activeElement;
    const found = qualify(active) || (cached?.input!==active && qualify(cached?.input));
    if (found) return cached=found;
    cached=null;
    if (scan) {
      for (const input of document.querySelectorAll(inputSel)) {
        const context=qualify(input);
        if (context) return cached=context;
      }
    }
    return null;
  }
  function aligned(row,input) {
    const a=row.getBoundingClientRect(), b=input.getBoundingClientRect();
    const x=Math.min(a.right,b.right)-Math.max(a.left,b.left);
    const y=Math.max(a.top-b.bottom,b.top-a.bottom);
    return x>=Math.min(70,b.width*0.45) && y>=-18 && y<Math.max(540,innerHeight*0.75);
  }
  function findDropdownOption(target, ctx) {
    if (!ctx || !target?.closest || target.closest(owned+','+excluded)) return null;
    const {input,root}=ctx;
    if (input.contains(target) || target.contains(input)) return null;
    const button=target.closest('button,[role="button"],a');
    if (button && (action.test(label(button)) || share.test(label(button)) || entryB.test(label(button)) ||
        /(?:remove|delete|dismiss|clear|share-link)/i.test(desc(button)))) return null;
    const links=linked(input);
    const owner=links.find(n=>n.contains(target) && !n.contains(input));
    const list=target.closest(listSel);
    const activeId=ids(input,'aria-activedescendant')[0] || ids(input.parentElement?.closest('[role="combobox"]'),'aria-activedescendant')[0];
    const active=activeId && document.getElementById(activeId);
    const direct=active && active.contains(target);
    if (/mention|notify-everyone/i.test(desc(target.closest('[role="option"],[role="menuitem"]') || target))) return null;
    const local=root.contains(target);
    if (list && !owner && list.id) {
      for (const other of document.querySelectorAll('[aria-controls],[aria-owns]')) {
        if (other!==input && !other.contains(input) && linked(other).includes(list)) return null;
      }
    }
    const portal=target.closest('[data-portal-node],[data-popper-placement],[popover]');
    let row=target.closest('[role="option"],[role="menuitem"],[role="listitem"],li') || target.closest(rowSel);
    if (row && (row===list || row===owner || row.contains(input))) row=null;
    if (!row && direct) row=active;
    if (!row) {
      for(let n=target; n && n!==root && n!==owner && n!==list && n!==document.body; n=n.parentElement) {
        const r=n.getBoundingClientRect();
        if (r.width>=96 && r.height>=24 && r.height<=132 &&
            (owner || n.querySelector('img,[role="img"],[data-tid*="avatar" i],[data-mri]') || n.hasAttribute('data-mri'))) {
          row=n; break;
        }
      }
    }
    if (!row || row.contains(input) || !visible(row) || row.closest('[aria-disabled="true"],[disabled]')) return null;
    const text=label(row);
    if (entryB.test(text) || share.test(text) || (action.test(text) && button===row)) return null;
    if (!owner && !direct && row.querySelector('[data-tid*="remove" i],button[aria-label*="移除"],button[aria-label*="Remove" i]')) return null;
    if (owner || direct) return row;
    if (links.some(n=>n.matches(listSel) && visible(n))) return null;
    const explicitOption=row.matches('[role="option"]') && list;
    if ((!value(input) && !explicitOption) || !aligned(row,input)) return null;
    if (local && (list || row.matches('[role="option"],[data-tid*="suggestion" i]') || row.querySelector('img,[role="img"],[data-tid*="avatar" i]'))) return row;
    // Unlinked React portals must be positioned near the picker. Reject a foreign active editor.
    const focus=document.activeElement;
    if (focus && focus!==document.body && !input.contains(focus) && !row.contains(focus) && !focus.closest(owned)) return null;
    if (list || portal) return row;
    for (let n=row; n && n!==document.body; n=n.parentElement) {
      if (['absolute','fixed'].includes(getComputedStyle(n).position) && (row.matches(rowSel) || row.querySelector('img,[role="img"],[data-tid*="avatar" i]'))) return row;
    }
    return null;
  }
  // Recovery never guesses among multiple visible pickers or candidate rows.
  function recoveryInputs() {
    return [...document.querySelectorAll(inputSel)].map(qualify).filter(Boolean);
  }
  function recoveryInput(original) {
    const exact=original?.input && qualify(original.input);
    if(exact && exact.root===original.root) return exact;
    const contexts=recoveryInputs();
    return contexts.length===1 ? contexts[0] : null;
  }
  function recoveryRows(ctx) {
    const boxes=[...new Set([ctx.root,...linked(ctx.input),...document.querySelectorAll(listSel+',[data-portal-node],[data-popper-placement],[popover]')])].slice(0,80);
    const rows=new Set();
    for (const box of boxes) {
      if (!visible(box)) continue;
      for (const n of box.querySelectorAll(rowSel+',[data-mri],[data-email],img,[role="img"],[data-tid*="avatar" i],button')) {
        const row=findDropdownOption(n,ctx);
        if (row) rows.add(row);
      }
    }
    return [...rows].filter(row=>![...rows].some(other=>other!==row && other.contains(row)));
  }
  const triggerSel='button,[role="button"],[aria-haspopup],[aria-expanded]';
  const headerSel='[data-tid*="chat-header" i],[data-tid*="chatHeader" i],main header,[role="main"] header,[role="toolbar"]';
  const outside=sidebar+','+owned+',[role="listbox"],[role="option"],[role="menu"],[role="dialog"],[data-tid*="message-body" i],[contenteditable="true"],a[href]';
  function safeTrigger(n) {
    return n && visible(n) && !n.disabled && !n.closest(outside) &&
      !n.matches('[aria-disabled="true"]') && !action.test(label(n)) &&
      !/remove|delete|leave-chat|hangup|start-call|share-link/i.test(desc(n));
  }
  function triggerKey(n) {
    return ['data-tid','aria-label','title','aria-haspopup'].map(k=>n.getAttribute(k)||'').join('|')+'|'+label(n).slice(0,100);
  }
  function candidateTrigger(node) {
    const button=node.closest(triggerSel);
    if (!safeTrigger(button)) return null;
    const text=label(button);
    const count=/^\d{1,6}\s*[+＋]?$/.test(text) || /^\d{1,6}\s*[+＋]?$/.test(button.textContent.trim());
    const people=/成員|成员|參與者|参与者|人員|人员|人數|人数|participants?|members?|people|roster|miembros|participantes/i.test(desc(button)+' '+text);
    const popup=button.matches('[aria-expanded],[aria-haspopup],[aria-controls]');
    if (!count && !people && !popup && !button.closest(headerSel)) return null;
    return {button,kind:'A',key:triggerKey(button),count,people,expanded:button.getAttribute('aria-expanded')};
  }
  function bindTrigger(saved,ctx) {
    if(!saved || ctx.kind!=='A' || !safeTrigger(saved.button) || ctx.root.contains(saved.button)) return null;
    const button=saved.button;
    const linkedRoot=linked(button).some(n=>n===ctx.root || n.contains(ctx.input));
    const expanded=saved.expanded!=='true' && button.getAttribute('aria-expanded')==='true';
    if(!linkedRoot && !expanded && !saved.count && !saved.people) return null;
    return {...saved,key:triggerKey(button),bound:true};
  }
  function recoveryOpener(saved) {
    if(saved?.bound) {
      const n=saved.button;
      if(safeTrigger(n) && triggerKey(n)===saved.key) return n.getAttribute('aria-expanded')==='true'?null:n;
      const copies=[...document.querySelectorAll(triggerSel)].filter(b=>safeTrigger(b) && triggerKey(b)===saved.key &&
        (b.closest(headerSel) || (saved.people && b.getAttribute('data-tid'))));
      if(copies.length===1 && copies[0].getAttribute('aria-expanded')!=='true') return copies[0];
    }
    if (!saved?.bound && saved?.button?.isConnected && visible(saved.button) && entryButton(saved.button)?.kind===saved.kind &&
        saved.button.matches('button,[role="button"],[role="menuitem"],[role="option"]') &&
        saved.button.getAttribute('aria-expanded')!=='true' && !saved.button.disabled) return saved.button;
    const candidates=[...document.querySelectorAll(triggerSel)].filter(n=>n.closest(headerSel) && safeTrigger(n) &&
      n.getAttribute('aria-expanded')!=='true' && entryButton(n)?.kind==='A');
    return candidates.length===1 ? candidates[0] : null;
  }
  function selected(ctx) {
    const {input,root}=ctx;
    const aid=ids(input,'aria-activedescendant')[0] || ids(input.parentElement?.closest('[role="combobox"]'),'aria-activedescendant')[0];
    if (aid) return findDropdownOption(document.getElementById(aid),ctx);
    const lists=linked(input);
    const boxes=lists.length ? lists : [root,...document.querySelectorAll(listSel)];
    const choice=new Set();
    for(const box of boxes) {
      for(const n of box.querySelectorAll('[aria-selected="true"],[data-active="true"],[data-highlighted="true"]')) {
        const row=findDropdownOption(n,ctx);
        if (row) choice.add(row);
      }
    }
    return choice.size===1 ? [...choice][0] : null;
  }
  return {findActiveAddInput,findDropdownOption,selected,remember,entryButton,candidateTrigger,bindTrigger,recoveryInputs,recoveryInput,recoveryRows,recoveryOpener,linked,inputSel,surface,sidebar,owned,rowSel,entryB,label,value,excluded};
})();
