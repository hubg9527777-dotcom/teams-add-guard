(() => {
  'use strict';
  // The marker is attached exclusively to a private-chat verification link.
  // It is scoped to this tab and the short launcher flow.
  let activeUntil=0;
  try {
    if (new URLSearchParams(location.hash.slice(1)).get('tg_autoweb')==='1') sessionStorage.setItem('tg142:web',String(Date.now()+30000));
    activeUntil=Math.min(Number(sessionStorage.getItem('tg142:web')) || 0,Date.now()+30000);
  } catch {}
  // The isolated script can activate the guard once the background confirms the tab binding.
  document.addEventListener('tg142:launcher',()=>{activeUntil=Date.now()+30000;},{once:true});
  const app=v=>Date.now()<activeUntil && typeof v==='string' && /^(?:ms-?teams|msteams):/i.test(v.trim());
  try {
    const d=Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype,'src');
    if(d?.set) Object.defineProperty(HTMLIFrameElement.prototype,'src',{...d,set(v){if(!app(v)) d.set.call(this,v);}});
  } catch {}
  const attr=Element.prototype.setAttribute;
  Element.prototype.setAttribute=function(k,v){
    if (/^(src|href)$/i.test(k) && app(v)) return;
    return attr.apply(this,arguments);
  };
  const open=window.open;
  window.open=function(u){return app(u)?null:open.apply(this,arguments);};
  window.addEventListener('click',e=>{
    const a=e.target?.closest?.('a[href]');
    if(a && app(a.getAttribute('href'))) {e.preventDefault();e.stopImmediatePropagation();}
  },true);
})();
