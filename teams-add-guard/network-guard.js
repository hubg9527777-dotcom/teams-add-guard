(() => {
  'use strict';
  // MAIN world. Keep page data on the current row, out of page attributes and storage.
  const prefix = 'tg141:';
  function readRow(row) {
    const out = {};
    const put = (key, val) => {
      if (typeof val !== 'string' || !val.trim() || val.length>260) return;
      const s = val.trim();
      if (key==='mri' && !/^8:(?:live|orgid|teamsvisitor|skype|sfb|acs):[\w.:@+-]{2,160}$/i.test(s)) return;
      if (key==='email' && (!/^[\w.+%-]+@[\w.-]+\.[a-z]{2,}$/i.test(s) || /@(?:thread\.|unq\.gbl\.)/i.test(s))) return;
      if (key==='phone' && !/^\+?[\d ()-]{6,26}$/.test(s)) return;
      if (key==='threadId' && !/^(?:19:[\w.:+-]+@(?:thread\.(?:v2|skype)|unq\.gbl\.spaces)|8:live:[\w.:+-]+)$/i.test(s)) return;
      if (out[key] && out[key]!==s && (key==='mri' || key==='threadId' || (key==='email' && out[key].toLowerCase()!==s.toLowerCase()))) out.conflict=true;
      out[key] ||= s;
    };
    function id(val) {
      if (typeof val!=='string') return;
      put('mri', /^live:/i.test(val)?'8:'+val:val);
    }
    const seen=new Set();
    function scan(obj, depth=0) {
      if (!obj || typeof obj!=='object' || Array.isArray(obj) || obj instanceof Node ||
          obj===window || seen.has(obj) || depth>4 || seen.size>=40) return;
      seen.add(obj);
      for(const k of Object.keys(obj).slice(0,64)) {
        const v=Object.getOwnPropertyDescriptor(obj,k)?.value;
        const field=k.toLowerCase().replace(/^data-/,'').replace(/[-_]/g,'');
        if (typeof v==='object' && /^(?:person|persona|user|contact|profile|identity|participant|member|result|item|option|data|value|chat|conversation|model|persondetails|userdetails|suggestion|recipient|attributes)$/.test(field)) scan(v,depth+1);
        if (/^(?:isgroupchat|ismeetingchat|isgroup)$/.test(field) && v===true) out.group=true;
        if (/^(?:isonetoone|isoneonone|isoneononechat|is1to1chat|isdirectchat)$/.test(field) && v===true) out.direct=true;
        if (typeof v!=='string') continue;
        if (/^(?:mri|id|userid|memberid|skypeid|personid|contactid|participantid|usermri|participantmri|value)$/.test(field)) id(v);
        if (field==='id' && /^19:/.test(v)) put('threadId',v);
        if (/^(?:threadid|chatid|conversationid|onetoonechatid|directchatid)$/.test(field)) {
          put('threadId',v);
          if (/^(?:onetoonechatid|directchatid)$/.test(field)) out.direct=true;
        }
        if (/^(?:chat|conversation|thread)type$/.test(field)) {
          if (/^(?:oneonone(?:chat)?|onetoone(?:chat)?|1:1|one-to-one|direct|privatechat)$/i.test(v)) out.direct=true;
          if (/group|meeting|channel/i.test(v)) out.group=true;
        }
        if (/^(?:email|emailaddress|mail|upn|userprincipalname|primaryemail)$/.test(field)) put('email',v);
        if (/^(?:phone|phonenumber|mobilephone|mobile|mobilephonenumber)$/.test(field)) put('phone',v);
        if (/^(?:displayname|friendlyname|fullname|primarytext)$/.test(field)) put('displayName',v);
      }
    }
    const descendants=row.querySelectorAll('img,[data-mri],[data-user-id],[data-email],[data-tid*="avatar" i],[data-tid*="display-name" i]');
    for (const n of [row,...Array.from(descendants).slice(0,6)]) {
      for (const attr of ['data-mri','data-user-id','data-person-id','data-member-id','data-contact-id']) id(n.getAttribute(attr));
      put('email',n.getAttribute('data-email'));
      if (n===row) {
        put('displayName',n.getAttribute('data-display-name'));
        put('phone',n.getAttribute('data-phone'));
        for (const attr of ['data-thread-id','data-chat-id','data-conversation-id']) put('threadId',n.getAttribute(attr));
        scan({chatType:n.getAttribute('data-chat-type')});
      }
      if (n.tagName==='IMG') {
        let src=n.currentSrc || n.getAttribute('src') || '';
        if (src.length<1800) {
          try { src=decodeURIComponent(src); } catch {}
          id(src.match(/(?:^|[/?=&])((?:8:)?live:[\w.:-]+|8:(?:orgid|skype):[\w.-]+)(?=$|[/?&#=])/i)?.[1]);
        }
      }
      for (const key of Object.keys(n)) {
        if (key.startsWith('__reactProps$')) scan(n[key]);
        if (!/^__react(?:Fiber|InternalInstance)\$/.test(key)) continue;
        let f=n[key];
        for (let level=0; f && level<7; level++,f=f.return) {
          if (f.stateNode instanceof Element && f.stateNode!==row && !row.contains(f.stateNode)) break;
          const props=f.memoizedProps;
          if (Array.isArray(props?.items) || Array.isArray(props?.results) || Array.isArray(props?.members)) break;
          scan(props);
        }
      }
    }
    return out;
  }
  document.addEventListener(prefix+'probe', e=>{
    e.stopImmediatePropagation();
    const node=e.composedPath()[0];
    if (!(node instanceof Element)) return;
    try {
      node.dispatchEvent(new CustomEvent(prefix+'row',{detail:JSON.stringify(readRow(node))}));
    } catch {}
  },true);

  // No outgoing calls of our own. Only mediate member mutations already issued by the page.
  function parse(url,method,body) {
    if (!/^(POST|PUT)$/i.test(method)) return null;
    try {
      const u=new URL(url,location.href);
      if (u.protocol!=='https:' || !/(^|\.)(?:teams\.live\.com|teams\.microsoft\.com|skype\.com|teams\.cloud\.microsoft|graph\.microsoft\.com)$/i.test(u.hostname)) return null;
      const match=u.pathname.match(/\/(?:threads|chats)\/([^/]+)\/(?:members|addmembers?|addparticipants?)(?:\/([^/]+))?\/?$/i);
      if (!match && !/\/(?:addmembers?|addparticipants?)\/?$/i.test(u.pathname)) return null;
      const info={group:'',who:'',ambiguous:false};
      try {if(match) info.group=decodeURIComponent(match[1]);} catch {info.ambiguous=true;}
      const candidates=new Set();
      function add(v) {
        if (typeof v==='string' && v.length<=200 && v) candidates.add(v);
      }
      if (match?.[2]) {try {add(decodeURIComponent(match[2]));} catch {info.ambiguous=true;}}
      if (body!=null && body!=='') {
        if (typeof body!=='string'||body.length>32768) info.ambiguous=true;
        else try {
          const data=JSON.parse(body);
          const fields=['members','participants','users','member','user'].filter(k=>data[k]!=null);
          if (fields.length>1) info.ambiguous=true;
          const members=Array.isArray(data)?data:data.members ?? data.participants ?? data.users ?? [data.member ?? data.user ?? data];
          if (!Array.isArray(members) || members.length!==1) info.ambiguous=true;
          else {
            const p=members[0];
            if (typeof p==='string') add(p);
            else {
              add(p.mri); add(p.id); add(p.userId); add(p.user?.mri); add(p.user?.id);
              if (p.email && !p.mri && !p.id && !p.userId && !p.user?.mri && !p.user?.id) add(p.email);
            }
          }
          if (data.threadId && data.threadId!==info.group) info.ambiguous=true;
        } catch { info.ambiguous=true; }
      }
      if (candidates.size===1 && !info.ambiguous) info.who=[...candidates][0];
      else info.ambiguous=true;
      return info;
    } catch { return null; }
  }
  const pending=new Map();
  const emit=(name,data)=>document.dispatchEvent(new CustomEvent(prefix+name,{detail:JSON.stringify(data)}));
  document.addEventListener(prefix+'answer',e=>{
    try {
      e.stopImmediatePropagation();
      if (typeof e.detail!=='string' || e.detail.length>256) return;
      const {id,ok}=JSON.parse(e.detail);
      pending.get(id)?.(ok===true);
    } catch {}
  });
  function decide(info) {
    if (pending.size>=4) return Promise.resolve(false);
    return new Promise(resolve=>{
      const id=crypto.randomUUID();
      const timer=setTimeout(()=>{finish(false);emit('timeout',{id});},60000);
      function finish(ok) {
        clearTimeout(timer); pending.delete(id); resolve(ok);
      }
      pending.set(id,finish);
      emit('request',{id,...info});
    });
  }
  window.addEventListener('pagehide',()=>{for (const finish of pending.values()) finish(false);});
  const original=window.fetch;
  const NativeRequest=window.Request || Request;
  // Snapshot the actual request before asking for confirmation. Later mutations of
  // the caller's init object, URL, or headers must not change the approved request.
  window.fetch=function(input,init) {
    const initial=parse(input?.url ?? input,init?.method ?? input?.method ?? 'GET',null);
    if (!initial) return original.apply(this,arguments);
    let snapshot;
    try {
      snapshot=new NativeRequest(typeof input==='string'?new URL(input,location.href):input,init);
    } catch (err) {return Promise.reject(err);}
    const exact=parse(snapshot.url,snapshot.method,null);
    if (!exact) return Promise.reject(new DOMException('请求目标已变化','AbortError'));
    const invoke=info=>decide(info).then(ok=>{
      if (!ok || snapshot.signal.aborted) throw new DOMException('已取消添加','AbortError');
      return original.call(this,snapshot);
    });
    if (!snapshot.body) return invoke(exact);
    // Stream bodies and Request inputs cannot be trusted from init alone. Decode a
    // bounded clone, preserving the actual snapshot for native fetch.
    return (async()=>{
      const stream=snapshot.clone().body.getReader();
      const decoder=new TextDecoder();
      let size=0, text='', timer;
      const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('body timeout')),5000);});
      try {
        while (true) {
          const {done,value}=await Promise.race([stream.read(),deadline]);
          if (done) break;
          size+=value.byteLength;
          if(size>32768) {
            void stream.cancel().catch(()=>{});
            return invoke({...exact,ambiguous:true});
          }
          text+=decoder.decode(value,{stream:true});
        }
        text+=decoder.decode();
      } catch {void stream.cancel().catch(()=>{});return invoke({...exact,ambiguous:true});}
      finally {clearTimeout(timer);stream.releaseLock();}
      return invoke(parse(snapshot.url,snapshot.method,text));
    })();
  };
  const xhr=XMLHttpRequest.prototype, open=xhr.open, send=xhr.send, abort=xhr.abort;
  const requests=new WeakMap();
  xhr.open=function(method,url,...rest) {
    if (arguments.length<2) return open.apply(this,arguments);
    // Convert once, before native open, and retain that exact target.
    const verb=String(method), address=String(url);
    const absolute=new URL(address,document.baseURI || location.href).href;
    const async=rest[0]===undefined?true:Boolean(rest[0]);
    const rv=open.call(this,verb,absolute,...rest);
    requests.set(this,{method:verb,url:absolute,async});
    return rv;
  };
  xhr.abort=function() {
    requests.delete(this);
    return abort.apply(this,arguments);
  };
  xhr.send=function(body) {
    const req=requests.get(this);
    const info=req && parse(req.url,req.method,body);
    if (!info) return send.apply(this,arguments);
    if (req.pending) throw new DOMException('请求已待确认','InvalidStateError');
    if (!req.async) throw new DOMException('同步加人请求无法确认','AbortError');
    req.pending=true;
    decide(info).then(ok=>{
      if (requests.get(this)!==req || this.readyState!==1) return;
      if (ok && !info.ambiguous && (typeof body==='string' || body==null)) {
        try { send.call(this,body); return; } catch {}
      }
      this.abort();
      for (const name of ['abort','loadend']) this.dispatchEvent(new ProgressEvent(name));
    });
  };
})();
