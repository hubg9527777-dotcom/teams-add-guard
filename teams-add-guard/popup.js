'use strict';
const VERSION=chrome.runtime.getManifest().version;
document.getElementById('running-version').textContent='v'+VERSION;
const inspect=document.getElementById('inspect-btn');
const diagnosticButton=document.getElementById('diagnostic-btn');
let latestDiagnostic=null;
async function sample(type) {
  let result;
  try {
    const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
    result=await chrome.tabs.sendMessage(tab.id,{type},{frameId:0});
  } catch {}
  const page=document.getElementById('page-version');
  const matches=result?.version===VERSION && result?.build===Guard.build;
  latestDiagnostic=matches?result.diagnostic:null;
  diagnosticButton.disabled=!latestDiagnostic;
  const pill=document.getElementById('status-pill');
  pill.textContent=matches?'已连接':result?'需刷新':'未连接';
  pill.className='status-pill '+(matches?'status-on':'status-off');
  page.textContent=matches?'页面脚本 v'+result.version+' · 版本一致':result?'页面构建不一致，请重新加载扩展并刷新 Teams':'未连接 Teams 页面，请打开并刷新';
  inspect.disabled=!matches || !result?.ready;
  inspect.classList.toggle('active',!!result?.sample);
  inspect.textContent=!matches?'请打开或刷新 Teams 网页后取样':!result?.ready?'请先关闭确认框':
    result.sample?'退出取样模式':'一键安全取样 · 拦截下次点击或回车';
  if (type===Guard.msg.sample && result?.sample) window.close();
}
function renderLogs(logs) {
  const list = document.getElementById('log-list');
  list.textContent = '';
  if (!Array.isArray(logs) || logs.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'log-empty';
    empty.textContent = '暂无记录';
    list.appendChild(empty);
    return;
  }
  for (const item of logs.slice(0,20)) {
    if (!item || typeof item!=='object') continue;
    const row = document.createElement('div');
    row.className = 'log-item';

    const left = document.createElement('div');
    const tag = document.createElement('span');
    tag.className = 'tag ' + (item.layer === 'NET' ? 'tag-net' : 'tag-ui');
    tag.textContent = item.layer || 'UI';

    const time = document.createElement('span');
    time.textContent = (item.time || '') + ' ';

    const target = document.createElement('strong');
    target.textContent = [item.target,item.group].filter(Boolean).join(' → ');

    left.appendChild(tag);
    left.appendChild(time);
    left.appendChild(target);

    const act = document.createElement('span');
    const actionText = Guard.clean(item.action,32);
    if (actionText.includes('拦截') || actionText.includes('阻断')) {
      act.className = 'act-block';
    } else if (actionText.includes('核实')) {
      act.className = 'act-verify';
    } else {
      act.className = 'act-allow';
    }
    act.textContent = actionText;

    row.appendChild(left);
    row.appendChild(act);
    list.appendChild(row);
  }
}


chrome.storage.local.get({logs:[]}).then(res=>renderLogs(res.logs));
chrome.storage.onChanged.addListener((changes,area)=>{
  if(area==='local' && changes.logs) renderLogs(changes.logs.newValue);
});
diagnosticButton.addEventListener('click',async()=>{
  if(!latestDiagnostic) return;
  const text=JSON.stringify(latestDiagnostic,null,2);
  try {await navigator.clipboard.writeText(text);diagnosticButton.textContent='诊断已复制（不含账号）';}
  catch {const field=document.getElementById('diagnostic-text');field.hidden=false;field.value=text;field.focus();field.select();}
});
inspect.addEventListener('click',()=>sample(Guard.msg.sample));
sample(Guard.msg.status);
document.getElementById('clear-logs').addEventListener('click',()=>Guard.send(Guard.msg.clear));
