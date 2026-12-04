// Element.append/prepend/replaceChildren turn null/false into the text "null"/"false" and arrays into "[object ...]". Make them behave like h().
for (const m of ['append', 'prepend', 'replaceChildren']) { const orig = Element.prototype[m]; Element.prototype[m] = function (...a) { return orig.apply(this, a.flat(Infinity).filter(x => x != null && x !== false)); }; }

// Tiny DOM + fetch helpers. All user/server text goes in through textContent (never innerHTML), so file names, tags and station names cannot inject markup.
export function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'value') e.value = v;
    else if (v === true) e.setAttribute(k, '');
    else e.setAttribute(k, v);
  }
  for (const c of kids.flat()) { if (c == null || c === false) continue; e.append(c.nodeType ? c : document.createTextNode(String(c))); }
  return e;
}

/** 0.7.1 t2042u: the phone certificate card is Settings > Devices (Calibration) > Phone & HTTPS. Inside a hint that phrase is a link that
 *  opens Settings there and highlights the card (an open Settings window switches in place). */
export const PHONE_HTTPS = 'Settings > Devices > Phone & HTTPS';
export function openPhoneHttps() {
  const open = typeof document !== 'undefined' && document.querySelector('dialog.settings-dlg[open]');
  if (open?._goSec) open._goSec('phone'); else window.dispatchEvent(new CustomEvent('wavwiz:go', { detail: 'settings:phone' }));
}
export function linkSettings(text) {
  const s = String(text ?? ''), i = s.indexOf(PHONE_HTTPS); if (i < 0) return s;
  return [s.slice(0, i), h('a', { href: '#sec-phone', class: 'setlink', 'data-go': 'settings:phone', onclick: ev => { ev.preventDefault(); openPhoneHttps(); } }, PHONE_HTTPS), linkSettings(s.slice(i + PHONE_HTTPS.length))].flat();
}

export class ApiError extends Error { constructor(msg, status) { super(msg); this.status = status; } }

// 0.4.0: the zone this page controls. Playback calls (/stream, /queue, saving the queue as a playlist) carry ?zoneId=<playback group> when it is not the house group,
// so every existing call site (buttons, hotkeys, media keys, menus, the mini player) acts on the selected zone without being touched.
let apiZone = null;
export function setApiZone(id) { apiZone = id || null; }
export const getApiZone = () => apiZone;
export function withZone(path, opts = {}, zone = apiZone) {
  if (!zone || /[?&]zoneId=/.test(path)) return path;
  const play = /^\/(stream|queue)(\/|\?|$)/.test(path) && !path.startsWith('/stream/zones'), save = /^\/playlists(\/|\?|$)/.test(path) && opts.body && opts.body.fromQueue === true;
  return play || save ? path + (path.includes('?') ? '&' : '?') + 'zoneId=' + encodeURIComponent(zone) : path;
}

export async function api(path, opts = {}) {
  path = withZone(path, opts);
  const init = { method: opts.method || 'GET', headers: {}, credentials: 'same-origin' };
  if (opts.body !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(opts.body); }
  if (opts.raw) { init.body = opts.raw; init.headers['Content-Type'] = 'application/octet-stream'; }
  if (opts.keepalive) init.keepalive = true;   // t2040u: a save sent while the page closes still arrives
  let r;
  try { r = await fetch('/api/v1' + path, init); } catch (e) { throw new ApiError('Cannot reach the WavWiz server. Check that it is running and you are on the home network.', 0); }
  let data = null; const text = await r.text(); try { data = text ? JSON.parse(text) : null; } catch { /* not json */ }
  if (!r.ok) throw Object.assign(new ApiError((data && data.error) || `Unexpected answer from the server (${r.status}).`, r.status), { data });   // 0.6.8-#14: callers can read the error body (AirPlay error class)
  if (data && data.queueUndo && typeof window !== 'undefined' && !opts.noUndo) window.dispatchEvent(new CustomEvent('wavwiz:queueundo', { detail: { path, token: data.queueUndo } }));   // queue undo toast (queuetools.js)
  return data;
}

export function toast(msg, bad = false, ms = 4500) {
  // 0.4.1: the same message is shown once (its timer restarts), and at most 3 toasts stack, so a repeating error can never flood the screen
  const box = document.getElementById('toasts'); if (!box) return;
  const same = [...box.children].find(t => t.classList?.contains('toast') && !t.classList.contains('undo') && t.dataset.msg === String(msg) && t.classList.contains('bad') === !!bad);
  if (same) { clearTimeout(same._t); same._t = setTimeout(() => same.remove(), ms); return; }
  const t = h('div', { class: 'toast' + (bad ? ' bad' : ''), role: bad ? 'alert' : 'status', 'data-msg': String(msg) }, msg);
  box.append(t); t._t = setTimeout(() => t.remove(), ms);
  while (box.children.length > 3) box.firstElementChild.remove();
}

/** 0.3.7 L14: a short toast with an Undo button (6 s). */
export function undoToast(msg, undo, ms = 6000, label = 'Undo') {
  const b = h('button', { class: 'btn sm', type: 'button', 'data-act': label.toLowerCase(), onclick: async () => { t.remove(); try { await undo(); } catch (e) { toast(e.message || 'Could not undo', true); } } }, label);
  const t = h('div', { class: 'toast undo', role: 'status' }, h('span', null, msg), b);
  document.getElementById('toasts').append(t); setTimeout(() => t.remove(), ms); return t;
}
export const fmtTime = ms => { if (ms == null || !isFinite(ms) || ms < 0) return '--:--'; const s = Math.floor(ms / 1000); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
export const fmtDur = ms => { const s = Math.floor(ms / 1000), hh = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return hh ? `${hh}:${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${m}:${String(s % 60).padStart(2, '0')}`; };

export function dialog(title, body, buttons = [], opts = {}) {
  const d = h('dialog', { 'aria-label': title, class: opts.cls || '' });
  const close = () => { d.close(); d.remove(); opts.onClose && opts.onClose(); };
  d.append(h('header', null, h('span', { class: 'grow' }, title), h('button', { class: 'iconbtn ww-close', 'aria-label': 'Close', onclick: close }, '✕')));
  d.append(h('div', { class: 'body' }, body));
  if (buttons.length) d.append(h('footer', null, buttons.map(b => h('button', { class: 'btn ' + (b.cls || ''), onclick: async ev => { const r = b.onclick ? await b.onclick(ev, d) : null; if (r !== false && !b.keep) close(); } }, b.text))));
  d.addEventListener('cancel', () => { opts.onClose && opts.onClose(); });
  document.body.append(d); d.showModal(); return { el: d, close };
}

export const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

/** 0.7.1 t2035u: the control the user just pressed - a confirm opens next to it. Focus first (Chromium / WebView2 focus a clicked button);
 *  else the last pressed control (Safari does not focus buttons) if it is still on screen. Never a menu item (the menu is gone by now). */
const ANCHOR_SEL = 'button,[role="button"],a,input,select,.wwsel';
let lastPress = null;
if (typeof document !== 'undefined' && document.addEventListener) document.addEventListener('pointerdown', ev => { const b = ev.target?.closest?.(ANCHOR_SEL); lastPress = b ? { el: b, t: Date.now() } : null; }, true);
const anchorOk = el => !!el && typeof document !== 'undefined' && el !== document.body && el !== document.documentElement && el.isConnected && !el.closest?.('.ctxmenu,.wwpop') && !!el.matches?.(ANCHOR_SEL);
/** A focused row / card (a context menu gives focus back to it on close) is a fine anchor too, unless it is a whole big list. */
const focusOk = el => anchorOk(el) || (!!el && el !== document.body && el !== document.documentElement && el.isConnected && !el.closest?.('.ctxmenu,.wwpop,dialog.page') && el.hasAttribute?.('tabindex') && !((el.getBoundingClientRect?.().height || 0) > 240));
export function askAnchor() {
  if (typeof document === 'undefined') return null;
  const a = document.activeElement; if (focusOk(a)) return a;
  return lastPress && Date.now() - lastPress.t < 4000 && anchorOk(lastPress.el) ? lastPress.el : null;
}
/** 0.3.0: the app's confirm (replaces window.confirm). Resolves true/false.
 *  0.7.1 t2035u: a small popover next to the pressed button (`anchor`: an element or a function returning one; default: askAnchor()).
 *  A real phone gets a bottom sheet. No anchor on a PC (or anchor: null) = the old centered window. */
export function ask(title, text, { ok = 'OK', danger = false, cancel = 'Cancel', anchor } = {}) {
  let at = typeof anchor === 'function' ? anchor() : anchor;
  if (at === undefined) at = askAnchor();
  if (at && !at.isConnected) at = null;
  const phone = typeof document !== 'undefined' && !!document.documentElement?.classList?.contains('handset');
  if (at || (phone && anchor !== null)) return import('./popover.js').then(m => m.confirmAt(at || null, { title, text, ok, cancel, danger }));
  return new Promise(res => {
    let done = false; const fin = v => { if (!done) { done = true; res(v); } };
    dialog(title, h('p', null, text), [{ text: ok, cls: danger ? 'danger' : 'primary', onclick: () => fin(true) }, { text: cancel, onclick: () => fin(false) }], { cls: 'ask-dlg', onClose: () => fin(false) });
  });
}

/** 0.3.0 §7.10: a friendly error: plain sentence + next step + optional Retry; raw detail only under "Details". */
export function friendlyError(err, { what = 'That didn’t work.', next = 'Check that the WavWiz server is running, then try again.', retry } = {}) {
  const msg = err && err.status === 0 ? 'WavWiz can’t reach the server.' : what;
  return h('div', { class: 'ferr', role: 'alert' }, h('p', null, h('b', null, msg), ' ', next),
    retry ? h('button', { class: 'btn', type: 'button', onclick: retry }, 'Retry') : null,
    err ? h('details', null, h('summary', null, 'Details'), h('pre', { class: 'small mono' }, String(err.message || err))) : null);
}

/** 0.8.1 t2722u: on a real phone (html.handset) a sub-tab row swipes sideways - bring the selected chip fully into view (no page scroll). */
export function chipIntoView(btn) {
  if (typeof document === 'undefined' || !document.documentElement?.classList?.contains('handset')) return;
  const row = btn?.parentElement; if (!row || row.scrollWidth <= row.clientWidth + 1) return;
  const pad = 14, l = btn.offsetLeft - row.offsetLeft, r = l + btn.offsetWidth;
  const left = l - pad < row.scrollLeft ? l - pad : (r + pad > row.scrollLeft + row.clientWidth ? r + pad - row.clientWidth : null);
  if (left != null) row.scrollTo?.({ left: Math.max(0, left), behavior: 'smooth' });
}
