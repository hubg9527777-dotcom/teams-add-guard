'use strict';
// Shared only by the extension worker, popup and isolated world.
const Guard = (() => {
  const build='20261227-release';
  const settings = Object.freeze({
    debugMode: false
  });
  const msg = Object.freeze({
    open: 'verify.open', take: 'verify.take', back: 'verify.back', close: 'verify.close',
    log: 'audit.append', clear: 'audit.clear', sample: 'sample.toggle', status: 'sample.status'
  });
  const clean = (v, n = 180) => typeof v === 'string'
    ? v.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ').trim().slice(0, n) : '';
  const valid = (v, re) => typeof v === 'string' && re.test(v) ? v : '';
  const mri = v => valid(v, /^8:(?:live|orgid|teamsvisitor|skype|sfb|acs):[a-z0-9._:@+-]{2,160}$/i);
  const email = v => !/@(?:thread\.|unq\.gbl\.spaces|s\.whatsapp\.net)/i.test(v)
    ? valid(v, /^[\w.+%-]{1,100}@[a-z0-9.-]{1,140}\.[a-z]{2,24}$/i).toLowerCase() : '';
  const thread = v => mri(v) || valid(v, /^19:[\w.:+-]{3,220}@(?:thread\.(?:v2|skype)|unq\.gbl\.spaces)$/i);
  function target(p) {
    return {name: clean(p?.name), threadId: thread(p?.threadId), mri: mri(p?.mri), email: email(p?.email)};
  }
  // Never give an ordinary group thread to the chat link builder. A person
  // MRI belongs in users=; a dedicated one-to-one thread is an optional shortcut.
  function privateChatUrl(person, sourceThread='') {
    const p=target(person);
    if(person?.conflict) return '';
    const base='https://teams.live.com/l/chat/';
    const privateThread=/@unq\.gbl\.spaces$/i.test(p.threadId) && p.threadId!==sourceThread;
    if (privateThread) return base+encodeURIComponent(p.threadId)+'/0#tg_autoweb=1';
    const user=p.mri || p.email;
    return user ? base+'0/0?users='+encodeURIComponent(user)+'#tg_autoweb=1' : '';
  }
  const strong = p => Boolean(!p?.conflict && (mri(p?.mri) || email(p?.email)));
  // Disagreement on any known key invalidates weaker evidence.
  function rank(a, b) {
    if (!a || !b || a.conflict || b.conflict) return 0;
    const x = target(a), y = target(b);
    let score = 0;
    for (const [key, weight] of [['threadId', 3], ['mri', 2], ['email', 1]]) {
      if (!x[key] || !y[key]) continue;
      if (x[key] !== y[key]) return 0;
      score ||= weight;
    }
    return score;
  }
  function samePerson(first, next) {
    if (!strong(first) || !strong(next) || !rank(first, next)) return false;
    return first.mri ? first.mri === next.mri : email(first.email) === email(next.email);
  }
  function sameGroup(a, b, ticket = false) {
    if (!a || !b || a.url !== b.url || a.name !== b.name || a.id !== b.id) return false;
    if (a.id) return true;
    return !ticket && Boolean(a.node && a.node === b.node && a.node.isConnected);
  }
  function avatarMatches(a,b) {
    if(!a.avatar || !b.avatar || a.avatar===b.avatar) return true;
    // Blob URLs are per-object handles, not image identity. Only an exact MRI
    // (with other known identifiers consistent) can survive a blob reallocation.
    return Boolean(mri(a.mri) && a.mri===b.mri && samePerson(a,b) &&
      a.avatar.startsWith('blob:') && b.avatar.startsWith('blob:'));
  }
  function ticketMatches(pass, person, group, now) {
    return !!pass && pass.until > now && sameGroup(pass.group, group, true) &&
      samePerson(pass.person, person) && pass.person.name === person.name &&
      avatarMatches(pass.person,person);
  }
  const visible = n => {
    if (!n?.isConnected || n.closest('[hidden],[inert],[aria-hidden="true"]')) return false;
    const r = n.getBoundingClientRect();
    if (!r.width || !r.height) return false;
    const s = getComputedStyle(n);
    return s.visibility !== 'hidden' && s.display !== 'none' && s.opacity !== '0';
  };
  const el = (tag, attrs = {}, children = []) => {
    const n = document.createElement(tag);
    for (const [k,v] of Object.entries(attrs)) {
      if (k === 'text') n.textContent = v;
      else if (k === 'click') n.addEventListener('click', v);
      else n.setAttribute(k, v);
    }
    n.append(...children.filter(Boolean));
    return n;
  };
  const send = (type, data = {}) => {
    try { return chrome.runtime.sendMessage({ type, ...data }).catch(() => null); }
    catch { return Promise.resolve(null); }
  };
  return {build, settings, msg, clean, mri, email, thread, target, privateChatUrl, strong, rank, samePerson,
    sameGroup, avatarMatches, ticketMatches, visible, el, send};
})();
