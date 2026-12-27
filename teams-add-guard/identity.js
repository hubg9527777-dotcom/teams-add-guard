'use strict';
const Identity = (() => {
  const {clean,mri,email,thread,rank,visible}=Guard;
  const rowSelector='[data-tid*="chat-list-item" i],[data-tid="chat-item"],[role="treeitem"],[data-tid*="chatListItem" i],aside [role="listitem"],[role="navigation"] [role="listitem"],[data-tid*="chat-list" i] [role="listitem"],[data-tid*="chat-list" i] [aria-selected="true"],[data-tid*="chat-list" i] [aria-current="page"],[data-tid*="list-item" i][aria-selected="true"]';
  const headerSelectors=[
    '[data-tid="chat-header-title"]','[data-tid="chat-title"]',
    '[data-tid="chat-header"] [data-tid="entity-name"]',
    '[data-tid*="chat-header" i] [role="heading"]',
    '[data-tid*="chat-header" i] h2','[data-tid*="chat-header" i] h1',
    '[data-tid="entity-name"]','main h2','main h1','[role="main"] h2','[role="main"] h1','h2'
  ];
  const titleExcluded=Scope.sidebar+',[role="dialog"],[role="listbox"],[role="option"],[role="treeitem"],[role="listitem"],[data-tid*="message-body" i],[data-tid*="message-content" i],[data-tid*="chat-list-item" i],'+Scope.owned;
  function titleText(n) {
    if(!n) return '';
    const name=clean(n.getAttribute('title') || n.innerText || n.textContent || n.getAttribute('aria-label'),250);
    if (!name || /^(?:聊天|聊天下拉選單|chats?|chat|新增|添加|add|agregar|搜尋|搜索|search|Teams|Microsoft Teams|未讀取|未读|Unread|會議聊天|会议聊天|Meeting chats?|已取消靜音|Muted|Chat and channels|聊天和頻道)$/i.test(name)) return '';
    return name;
  }
  function probe(n) {
    let data={};
    function receive(e) {
      if (e.target!==n || typeof e.detail!=='string' || e.detail.length>4096) return;
      try { const result=JSON.parse(e.detail); if(result && typeof result==='object' && !Array.isArray(result)) data=result; } catch {}
    }
    n.addEventListener('tg141:row',receive);
    try { n.dispatchEvent(new CustomEvent('tg141:probe',{composed:true})); }
    finally { n.removeEventListener('tg141:row',receive); }
    return {
      mri:mri(data.mri), email:email(data.email), threadId:thread(data.threadId),
      phone:clean(data.phone,26), name:clean(data.displayName), conflict:!!data.conflict,
      direct:!!data.direct, group:!!data.group
    };
  }
  function chatHeader() {
    for(const selector of headerSelectors) {
      for(const n of document.querySelectorAll(selector)) {
        if (n.closest(titleExcluded) || !visible(n)) continue;
        const name=titleText(n);
        if (name) return {name,node:n,explicit:selector.includes('chat-header') || selector.includes('chat-title')};
      }
    }
    return {name:'',node:null,explicit:false};
  }
  function selectedTitle(row) {
    const title=row.querySelector('[data-tid="entity-name"],[data-tid="chat-title"],[data-tid*="chat-name" i],[data-tid*="display-name" i],[data-tid*="conversation-name" i]');
    const attr=clean(row.getAttribute('data-display-name'),250);
    const first=clean((row.innerText || row.textContent || '').split('\n').find(t=>t.trim()),250);
    return titleText(title) || attr || titleText({getAttribute:k=>k==='title'?row.getAttribute('title'):null,innerText:first || row.getAttribute('aria-label')});
  }
  function group() {
    let {node,name,explicit}=chatHeader();
    const selected=rows().filter(active);
    let selectedRow=null, selectedId='', selectedName='';
    if(selected.length===1) {
      selectedRow=selected[0];
      const p=probe(selectedRow);
      if(!p.conflict && !isDirect(p)) {selectedName=selectedTitle(selectedRow);selectedId=p.threadId;}
    }
    // The original extension could see the selected chat even when Teams rendered
    // its heading outside main or temporarily hid it while a portal was open.
    if (selectedName && (!name || !explicit && name!==selectedName)) {node=selectedRow;name=selectedName;}
    const header=node?.closest('[data-thread-id],[data-chat-id],[data-conversation-id],[data-tid*="chat-header" i]') || node;
    const meta=header && probe(header);
    let id=meta && !meta.conflict && !isDirect(meta) ? meta.threadId : '';
    if (!id && node && node!==header) {
      const title=probe(node);
      if (!title.conflict && !isDirect(title)) id=title.threadId;
    }
    if (!id && selectedId && (!name || selectedName===name)) id=selectedId;
    if (!node && selectedRow && selectedName) {node=selectedRow;name=selectedName;}
    return {name,id,node,url:location.href};
  }
  // The composer add dialog can make the chat pane and selected chat inert.
  // Re-read the original chat's metadata even when the DOM is temporarily
  // hidden by that dialog. Never trust an old id if the selection changed.
  function composerEvidence(extra) {
    const selected=[...document.querySelectorAll(rowSelector)].filter(n=>
      active(n) && !n.closest('[role="listbox"],[role="dialog"],[data-tid*="message-body" i],'+Scope.owned) &&
      !n.querySelector('[role="treeitem"]') &&
      (n.matches('[role="treeitem"]') || !n.parentElement?.closest(rowSelector)));
    const heads=[];
    for(const sel of headerSelectors.slice(0,6)) {
      for(const node of document.querySelectorAll(sel)) {
        if(node.closest(titleExcluded) || heads.some(h=>h===node || h.contains(node) || node.contains(h))) continue;
        heads.push(node);
      }
    }
    if(extra?.isConnected && !extra.closest(titleExcluded) &&
      !heads.some(n=>n===extra || n.contains(extra) || extra.contains(n)) && !selected.includes(extra)) {
      const host=extra.closest('[data-thread-id],[data-chat-id],[data-conversation-id]') || extra;
      const data=probe(host);
      if(data.threadId && !data.conflict && !isDirect(data)) heads.push(extra);
    }
    // Prefer a visible explicit header if hidden stale conversation panes
    // also exist; retain hidden headers when the native modal obscures all.
    const visibleHeads=heads.filter(visible);
    const entries=[...selected.map(node=>({node,selected:true})),
      ...(visibleHeads.length?visibleHeads:heads).map(node=>({node,selected:false}))];
    return entries.map(({node,selected})=>{
      const host=selected?node:node.closest('[data-thread-id],[data-chat-id],[data-conversation-id],[data-tid*="chat-header" i]') || node;
      const a=probe(host), b=host===node?a:probe(node);
      const conflict=a.conflict || b.conflict || (a.threadId && b.threadId && a.threadId!==b.threadId);
      return {node,host,selected,name:selected?selectedTitle(node):titleText(node),
        id:!conflict && !isDirect(a) && !isDirect(b)?a.threadId || b.threadId || '':'',
        invalid:!!(conflict || isDirect(a) || isDirect(b))};
    });
  }
  function composerSnapshot(g=group()) {
    const items=composerEvidence(g.node);
    if(items.some(x=>x.invalid) || items.filter(x=>x.selected).length>1) return {conflict:true,url:location.href};
    const ids=[...new Set(items.map(x=>x.id).filter(Boolean))];
    if(ids.length>1 || (g.id && ids.length && g.id!==ids[0])) return {conflict:true,url:location.href};
    const id=g.id || ids[0] || '';
    if(!id) return null;
    const witnesses=items.filter(x=>x.id===id);
    if(!witnesses.length) return null;
    const name=witnesses.find(x=>x.name && !x.selected)?.name || witnesses.find(x=>x.name)?.name || g.name || '';
    return {id,name,node:g.node || witnesses[0].node,url:location.href,
      witnesses:items.filter(x=>x.id===id || (!x.id && x.name===name))};
  }
  function composerGroup(saved) {
    if(!saved?.id || saved.conflict || saved.url!==location.href) return null;
    const fresh=group();
    if(fresh.id && fresh.id!==saved.id) return null;
    const items=composerEvidence(saved.node);
    const selected=items.filter(x=>x.selected);
    // Any different or unidentified active selection vetoes an old snapshot.
    if(selected.length>1 || items.some(x=>x.invalid || (x.id && x.id!==saved.id))) return null;
    if(selected.some(x=>!x.id && !saved.witnesses.some(w=>w.selected && w.node===x.node && w.name===x.name))) return null;
    if(items.some(x=>!x.id && x.name && !x.selected &&
      !saved.witnesses.some(w=>w.node===x.node && w.name===x.name) && x.name!==saved.name)) return null;
    if(!items.some(x=>x.id===saved.id)) return null;
    return {id:saved.id,name:saved.name,node:saved.node,url:saved.url,composer:saved};
  }
  function groupStillVisible(g) {
    if (!g?.node?.isConnected || g.url!==location.href) return false;
    if (g.node.matches(rowSelector)) return active(g.node) && selectedTitle(g.node)===g.name;
    return titleText(g.node)===g.name;
  }
  function person(row) {
    const p=probe(row);
    const img=row.querySelector('img');
    const lines=(row.innerText || row.textContent || '').split(/\n+/).map(s=>clean(s)).filter(Boolean);
    const initials=clean(row.querySelector('[data-tid*="avatar" i],[role="img"]')?.textContent,4);
    if (lines.length>1 && lines[0]===initials) lines.shift();
    const full=row.querySelector('[data-tid*="display-name" i],[data-tid="entity-name"]');
    const first=lines[0] || '';
    const title=clean(full?.getAttribute('title') || full?.textContent || row.getAttribute('data-display-name'));
    const name=p.name || title || clean(first || row.getAttribute('aria-label'));
    // A display name and arbitrary subtitle can be controlled by another account.
    // Only explicitly labelled email fields and typed metadata qualify.
    const mail=[...row.querySelectorAll('[data-email],[data-tid="email"],[data-tid="email-address"],[data-tid="user-email"]')]
      .map(n=>email(n.getAttribute('data-email') || n.textContent)).filter(Boolean);
    if (new Set([...mail,p.email].filter(Boolean)).size>1) p.conflict=true;
    p.email ||= mail[0] || '';
    p.phone ||= lines.find(s=>/^\+?[\d ()-]{7,24}$/.test(s)) || '';
    // A picker often carries its parent group's threadId. Never use it as a private chat.
    if (mri(p.threadId)) {
      if (p.mri && p.threadId!==p.mri) p.conflict=true;
      if (!p.group) p.mri ||= p.threadId;
    }
    if (!isDirect(p)) p.threadId='';
    return {...p,name,img,avatar:img?.currentSrc || img?.getAttribute('src') || ''};
  }
  function isDirect(p) {
    if (p.mri && mri(p.threadId) && p.mri!==p.threadId) return false;
    return !p.conflict && !p.group && (p.direct || /@unq\.gbl\.spaces$/i.test(p.threadId) || Boolean(mri(p.threadId)));
  }
  function rows() {
    return [...document.querySelectorAll(rowSelector)].filter(n=>
      !n.closest('[role="listbox"],[role="dialog"],[data-tid*="message-body" i],'+Scope.owned) &&
      !n.querySelector('[role="treeitem"]') &&
      (n.matches('[role="treeitem"]') || !n.parentElement?.closest(rowSelector)) && visible(n)).slice(0,100);
  }
  const active=n=>n.matches('[aria-selected="true"],[aria-current="page"],[aria-current="true"],[data-selected="true"],[data-is-selected="true"],[aria-current="location"]');
  function best(target, candidates, source={}) {
    const found=[];
    for(const row of candidates) {
      const meta=probe(row);
      if (mri(meta.threadId)) meta.mri ||= meta.threadId;
      if (!isDirect(meta) || (source.id && meta.threadId===source.id) || (!source.id && source.name && selectedTitle(row)===source.name && !meta.threadId)) continue;
      const weight=verifiedRank(target,meta);
      if (weight) found.push({row,meta,weight});
    }
    found.sort((a,b)=>b.weight-a.weight);
    return found.length && found[0].weight!==found[1]?.weight ? found[0] : null;
  }
  function sidebar(target,source) { return best(target,rows(),source); }
  function verifiedRank(target, candidate) {
    const weight=rank(target,candidate);
    if (!weight) return 0;
    if (target.mri && target.mri!==candidate.mri && weight<3) return 0;
    return weight;
  }
  function preview(match) {
    if (!match) return '';
    const snippet=match.row.querySelector('[data-tid*="last-message" i],[data-tid*="preview" i],[data-tid*="message-snippet" i]');
    const time=match.row.querySelector('time,[data-tid*="timestamp" i],[data-tid*="last-time" i]');
    if (!snippet || !visible(snippet)) return '';
    return [time && visible(time) && clean(time.innerText || time.dateTime,40),clean(snippet.innerText,110)].filter(Boolean).join(' · ');
  }
  function avatar(p) {
    const n=Guard.el('div',{id:'teams-guard-avatar'});
    if (p.img?.complete && p.img.naturalWidth) {
      // Draw only an image Teams already loaded. Do not create a second network request.
      const canvas=Guard.el('canvas',{width:128,height:128,'aria-hidden':'true'});
      try {
        const w=p.img.naturalWidth,h=p.img.naturalHeight,d=Math.min(w,h);
        canvas.getContext('2d').drawImage(p.img,(w-d)/2,(h-d)/2,d,d,0,0,128,128);
        n.append(canvas);
      } catch {}
    }
    if (!n.firstChild) n.textContent=Array.from(p.name || '?').slice(0,2).join('');
    return n;
  }
  return {person,group,composerSnapshot,composerGroup,groupStillVisible,probe,sidebar,best,preview,avatar,active,chatHeader,isDirect,verifiedRank};
})();
