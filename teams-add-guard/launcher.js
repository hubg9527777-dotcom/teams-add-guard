(() => {
  'use strict';
  const {send,msg,el,visible}=Guard;
  function findWebButton() {
    const exact='[data-tid="joinOnWeb"],[data-tid="continueInBrowser"],[data-tid="useWebApp"],[data-tid="open-web-app"]';
    const words=/使用\s*web|改用\s*web|繼續使用\s*web|继续使用\s*web|使用網頁版|使用网页版|在瀏覽器中繼續|在浏览器中继续|在瀏覽器中使用|在浏览器中使用|use (?:the )?web app|continue (?:on this|in) browser|web app instead/i;
    return [...document.querySelectorAll(exact+',button,a,[role="button"],[role="link"]')].find(n=>{
      if (!visible(n) || n.disabled || n.getAttribute('aria-disabled')==='true' || n.closest('[id^="teams-guard-"]')) return false;
      if (n.matches('a[href]')) {
        try {const u=new URL(n.getAttribute('href'),location.href);if(u.origin!==location.origin || u.protocol!=='https:') return false;} catch {return false;}
      }
      const text=(n.innerText||n.textContent||n.getAttribute('aria-label')||'').trim();
      if (/download|install|下載|下载|安裝|安装|open.*desktop|開啟桌面/i.test(text)) return false;
      return n.matches(exact) || (text.length<100 && words.test(text));
    });
  }
  async function start() {
    const r=await send(msg.take);
    if(!r?.ok) return;
    document.dispatchEvent(new CustomEvent('tg142:launcher'));
    if (!document.body) await new Promise(done=>document.addEventListener('DOMContentLoaded',done,{once:true}));
    const status=el('div',{class:'tgv-status',role:'status',text:'正在进入候选人的网页版私聊…'});
    const bar=el('div',{id:'teams-guard-verify-bar'},[
      el('div',{class:'tgv-info'},[el('div',{class:'tgv-title',text:'私聊核实　'+r.person.name}),status]),
      el('button',{type:'button',class:'tgv-btn-return',text:'返回原群聊',click:e=>{if(e.isTrusted) send(msg.back);}})
    ]);
    document.body.append(bar);
    let clicked=false;
    const observer=new MutationObserver(check);
    const timer=setTimeout(()=>{observer.disconnect();status.textContent='若仍停在此页，请选择“继续使用网页版”。不会改为打开原群。';},12000);
    function check(){
      if(clicked) return;
      const button=findWebButton();
      if(button){clicked=true;observer.disconnect();clearTimeout(timer);status.textContent='正在继续网页版私聊…';button.click();}
    }
    observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden','disabled','aria-disabled','style','class']});
    window.addEventListener('pagehide',()=>{observer.disconnect();clearTimeout(timer);},{once:true});
    check();
  }
  start().catch(()=>{});
})();
