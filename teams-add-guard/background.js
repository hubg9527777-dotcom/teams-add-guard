'use strict';
importScripts('shared.js');
const {msg, target, clean} = Guard;
const store = chrome.storage.session;
const key = id => 'verify:' + id;
const VERSION=chrome.runtime.getManifest().version;
const opening=new Set();
const TTL = 15 * 60 * 1000;
const local = chrome.storage.local;

async function badge() {
  await chrome.action.setBadgeText({text:'ON'});
  await chrome.action.setBadgeBackgroundColor({color:'#166534'});
}
chrome.runtime.onInstalled.addListener(async () => {
  const old = await local.get(null);
  const obsolete=new Set(['enabled','layer1Enabled','layer2Enabled','showHintBadge','delayConfirm','debugMode','inspectMode']);
  await local.remove(Object.keys(old).filter(k => k.startsWith('tg_verify_') || obsolete.has(k)));
  await badge();
});
chrome.runtime.onStartup.addListener(badge);
async function prune(closed) {
  const all = await store.get(null);
  const expired = Object.keys(all).filter(k => k.startsWith('verify:') &&
    (k === key(closed) || all[k]?.from === closed || !Number.isFinite(all[k]?.until) || all[k].until <= Date.now()));
  if (expired.length) await store.remove(expired);
}
chrome.tabs.onRemoved.addListener(id => prune(id));
let queue = Promise.resolve();
function audit(entry) {
  queue = queue.catch(() => {}).then(async () => {
    const logs = [];
    if (entry) {
      const old = (await local.get('logs')).logs;
      logs.push({time:new Date().toLocaleTimeString('zh-CN',{hour12:false}),
        layer:entry.layer === 'NET' ? 'NET' : 'UI', action:clean(entry.action, 32),
        target:clean(entry.target, 48), group:clean(entry.group, 64)});
      if (Array.isArray(old)) logs.push(...old.slice(0,19));
    }
    await local.set({logs});
    return {ok:true};
  });
  return queue;
}
async function handle(m, sender) {
  if (sender.id !== chrome.runtime.id) return;
  if (m.type === msg.clear && sender.url === chrome.runtime.getURL('popup.html')) return audit(null);
  const id = sender.tab?.id;
  if (!Number.isInteger(id) || sender.frameId!==0) return;
  const app=/^https:\/\/teams\.live\.com\/v2(?:[/?#]|$)/.test(sender.url);
  const launcher=/^https:\/\/teams\.live\.com\/(?:l\/chat|dl\/launcher)(?:[/?#]|$)/.test(sender.url);
  if (!app && !(launcher && [msg.take,msg.back,msg.close].includes(m.type))) return;
  if (m.type === msg.log) {
    const entry=m.entry;
    if (!entry || typeof entry!=='object' || Array.isArray(entry) ||
        !['UI','NET'].includes(entry.layer) || typeof entry.action!=='string' || !clean(entry.action,32)) return {ok:false};
    return audit(entry);
  }
  if (m.type === msg.open) {
    if (m.version!==VERSION || m.build!==Guard.build) return {ok:false,code:'VERSION'};
    if (m.target?.conflict || opening.has(id)) return {ok:false};
    const person = target(m.target);
    const source={id:Guard.thread(m.source?.id),name:clean(m.source?.name,250)};
    if(person.threadId===source.id || !/@unq\.gbl\.spaces$/i.test(person.threadId)) person.threadId='';
    const entryUrl=Guard.privateChatUrl(person,source.id);
    if (!entryUrl) return {ok:false,code:'NO_ID'};
    opening.add(id);
    let tab;
    try {
      await prune(-1);
      const all=await store.get(null);
      if (Object.keys(all).filter(k=>k.startsWith('verify:') && all[k]?.from===id).length>=3) return {ok:false};
      // Persist the binding before the first Teams document can ask for it.
      tab=await chrome.tabs.create({url:'about:blank', active:false, windowId:sender.tab.windowId, openerTabId:id});
      await store.set({[key(tab.id)]:{from:id, person, source, until:Date.now()+TTL}});
      await chrome.tabs.update(tab.id,{url:entryUrl,active:true});
      return {ok:true};
    } catch (err) {
      if (tab?.id!=null) {
        await store.remove(key(tab.id));
        await chrome.tabs.remove(tab.id).catch(() => {});
      }
      throw err;
    } finally {opening.delete(id);}

  }
  const k = key(id), rec = (await store.get(k))[k];
  if (!rec || rec.until <= Date.now() || m.type === msg.close) {
    if (rec) await store.remove(k);
    return {ok:false};
  }
  if (m.type === msg.take) {
    // Same verification tab can pass through Microsoft's launcher and reload.
    // The target cannot be supplied or replaced by a redirected page.
    if (!rec.taken) await store.set({[k]:{...rec,taken:true}});
    return {ok:true, person:rec.person, source:rec.source, until:rec.until};
  }
  if (m.type === msg.back && rec.taken) {
    const opener = await chrome.tabs.update(rec.from, {active:true});
    await chrome.windows.update(opener.windowId, {focused:true});
    await store.remove(k);
    await chrome.tabs.remove(id);
    return {ok:true};
  }
}
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (!m || !Object.values(msg).includes(m.type)) return;
  handle(m, sender).then(reply, () => reply({ok:false}));
  return true;
});
