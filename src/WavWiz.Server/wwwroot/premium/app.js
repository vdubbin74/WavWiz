let composing = false, renderAfterCompose = false;
const inputSel = i => 'input.pmin' + [...i.attributes].filter(a => a.name.startsWith('data-') && a.name !== 'data-i').map(a => '[' + a.name + (a.value ? '="' + CSS.escape(a.value) + '"' : '') + ']').join('');
document.addEventListener('compositionstart', () => { composing = true; });
document.addEventListener('compositionend', () => { composing = false; if (renderAfterCompose) { renderAfterCompose = false; setTimeout(render, 0); } });
// WavWiz Premium 0.1.0 UI (desktop rail shell + iPhone Home Screen shell). Private build.
// Replaces only the UI: every action goes to the same /api/v1 endpoints and live socket the classic UI uses.
// Markup and class names follow the approved renders (premium-010-package/design-src, phone/src); premium.css is generated from them.
// Layout classes: html.pm = premium; html.handset = phone layout; html.phonelook stays look-only; TV keeps the classic UI (index.html).
import { api, toast as classicToast, setApiZone } from '/js/util.js';
import { installPremiumTitlebar } from './titlebar.js';
import { installPanels } from './panels.js';
import { qualityOf, tileLine, playedLabel, addedLabel, lastPlayedLabel, playsLabel, ratedLabel } from '/js/libquality.js';
import { installContextMenus } from './ctxmenu.js';
import { installAccounts } from './accounts.js';
import { installCal5 } from './cal5.js';
import { installSet5 } from './set5.js';
import { installInp5, inputCardHtml, inputsShown, INPUTS_INTRO } from './inp5.js';   // HWMP-118: redesigned Inputs cards
import { installPc5 } from './pc5.js';
import { installMus5, applyPmTileSize } from './mus5.js';
import { installLook5, applyLook } from './look5.js';
import { coverSvg, portraitSvg, categorySvg } from '/js/gencover.js';
import { isSavedStation } from '/js/radiotab.js';
import { installShare5 } from './share5.js';
import { installBk5 } from './bk5.js';
import { installLib5 } from './lib5.js';
import { createLibCache } from './libcache.js';
import { visibleRemoteHome, renderRemoteHome, remoteHomeShelfInfo } from './homeremote.js';
import { arrowState, scrollStep, favoriteAlbums, genreCards, yearCards, playlistCards, recentStations, HOME_MAX } from './homerows.js';
import { installRadd5 } from './radd5.js';
import { installRate5 } from './rate5.js';
import { installTools5 } from './tools5.js';
import { installSched5 } from './sched5.js';
import { installJb5 } from './jb5.js';
import { activeQueueId, activeQueueObj, lockSvg, speakerTags, speakerOutputLabel, speakerBtnHtml, queuePillHtml, speakerChecklistHtml, speakersGroupedHtml, zoneQueueSplit, zoneSplitNoteHtml, phoneSpeakerSheetHtml, queueTabsHtml, sceneRecipeCardHtml, queueCardsHtml, queueDetailVolHtml } from './queues5.js';
import { loadLayout as plLoad, saveLayout as plSave } from '../js/plcols.js';
import { loadLibPrefs, saveLibPrefs, resetLibView } from '../js/libsort.js';   // Reset sections: Library view
import { installZone5 } from './zone5.js';
import { installViz5 } from './viz5.js';   // HWMP-58 item 7: live ring + classic visualizer on Now Playing
import { installMedia5 } from './media5.js';   // HWMP-58: lock screen / Dynamic Island / media keys (silent keep-alive audio on a phone while the zone plays)
import { installSliders5 } from './sliders5.js';   // HWMP-104: slider hover glow, wheel fine-tune, - / + volume buttons
import { installSelect5 } from './select5.js';   // HWMP-133: themed in-app dropdowns replace every native <select> in Premium
import { targetName as zoneTargetName, targetKeys as zoneTargetKeys } from '../js/zones40.js';   // Scenes page: alarm zone names, sleep timer targets
import { isRadio, liveLabel } from '/js/livecore.js';   // Dec 16 2026: live radio line (LIVE label), shared with the classic UI
import { isLive } from '/js/art.js';
import { setLiveWave } from '/js/livewave.js';   // Dec 16 2026: live radio wave on the position line, shared with the classic UI
let player5 = null;   // Dec 13 2026: this browser as a speaker (player5.js)
let media5 = null, viz5 = null;
let zone5 = null;   // Premium r5 zone panel Sound / Timing & sync / Output (zone5.js)
let set5 = null;   // Premium r5 Settings › Sound and Zones & speakers Advanced (set5.js)
let cal5 = null;
let inp5 = null;
let pc5 = null, gs5 = null;
let mus5 = null;
let look5 = null;
let share5 = null;
let bk5 = null;
let lib5 = null;
let rate5 = null;   // Phase 3 (HWMP-74): song ratings popover / sheet
let radd5 = null;
let tools5 = null, plio5 = null;
let sched5 = null;
let jb5 = null;     // Premium r5 Jukebox popovers + big screen (jb5.js)
// HWMP-58: toggle buttons (shuffle / repeat / queue lock) glow when on; repeat defaults to ALL and cycles all -> one -> off
const tgb = (act, on, icon, cls = '', title = '', extra = '') => '<span class="' + (cls ? cls + ' ' : '') + 'tgb' + (on ? ' glow' : '') + '" role="button" tabindex="0" aria-pressed="' + !!on + '" data-act="' + act + '"' + (title ? ' title="' + title + '" aria-label="' + title + '"' : '') + extra + '>' + icon + '</span>';
const repMode = n => n?.repeat || 'all';
const repBtn = (n, sz, cls = '') => { const m = repMode(n); return tgb('repeat', m !== 'off', I('repeat', sz) + (m === 'one' ? '<i class="rb1">1</i>' : ''), (cls ? cls + ' ' : '') + 'rep' + (m === 'one' ? ' one' : ''), 'Repeat: ' + m); };
/** Up next in display order. With Shuffle on the server picks the next song itself (NowPlaying.nextIndex), so that song is listed first: turning shuffle on / off visibly changes Up next. */
// Dec 25 2026 (Trevor, shuffle on: "not seeing the next song in the queue"): shuffle does not reorder the list, and the server's pick (nextIndex) can sit
// BEFORE the current song, so it was never moved into Up next (and on the last song in list order Up next said nothing follows). The pick is now listed first
// wherever it sits, as long as it is a real queue index other than the current song (Repeat One reports the current song itself). Shuffle off is unchanged.
const shuffleNextIndex = (cur, n) => { if (!S.now?.shuffle) return -1; const nx = S.now.nextIndex; return Number.isInteger(nx) && nx >= 0 && nx < n && nx !== cur ? nx : -1; };
// Dec 26 2026 (Trevor, phone, shuffle on: "When moving an item in the queue it's not staying in place" / "Goes back to where it was"):
// when the shuffle pick sits later in the queue it is listed first, so Up next is not in stored order. A drag then saved the visual slot as a
// stored index (sometimes the song's own index, so nothing was sent), and even a saved move was redrawn with the pick back on top.
// After a drag in that state, the stored upcoming order is rewritten to the order shown at the drop, and the pick stays where it is in that
// order until the current song, the pick or shuffle changes. Otherwise the pick is still listed first, as on Dec 25.
// The hold is stored on the server (NowPlaying.manualOrder), so every browser and the desktop show the same dropped order.
const shufflePinHeld = () => !!S.now?.shuffle && !!S.now?.manualOrder;
const upOrder = (from, to) => { const o = []; for (let i = from; i < to; i++) o.push(i); if (shufflePinHeld()) return o; const nx = shuffleNextIndex(from - 1, to), k = o.indexOf(nx); if (k > 0) { o.splice(k, 1); o.unshift(nx); } else if (nx >= 0 && k < 0) o.unshift(nx); return o; };
// The shuffle pick when it sits before the current song (it is then shown in Up next, so it is left out of the songs before the current one). -1 = none.
const shuffleNextBefore = (cur, n) => { const nx = shuffleNextIndex(cur, n); return nx >= 0 && nx < cur ? nx : -1; };
const qLocked = () => { try { return !!plLoad(true).locked; } catch { return false; } };
const QLOCK_HINT = 'The queue is locked - click the padlock to unlock it.';
// Dec 25 2026 (Trevor, queue lock slide-up: "can we just have it pop a notification and toggle the icon"): tapping the padlock now toggles the lock straight away,
// the padlock redraws in its new state (it glows while locked, as before) and the usual notification says Queue locked / Queue unlocked. No slide-up or popover.
function qLockToggle() { const l = plLoad(true), on = !l.locked; plSave({ ...l, locked: on }, true); render(); toast(on ? 'Queue locked' : 'Queue unlocked'); }
// Premium r5 scene / alarm / schedule editors (sched5.js)  // Premium r5 Library tools, tag editor, smart playlist editor (tools5.js)   // Premium r5 Radio › Add station / Add podcast (radd5.js)    // Premium r5 Library › Music pills, views, sort (lib5.js)     // Premium r5 This computer › Backup (bk5.js)  // Premium r5 Settings › Sharing & access (share5.js)   // Premium r5 Settings › Appearance (look5.js)   // Premium r5 Settings › Music tabs (mus5.js)   // Premium r5 Settings › This computer tabs (pc5.js)   // Premium r5 Library › Inputs settings / turn on (inp5.js)   // Premium r5 calibrate / check with phone / by ear / delay defaults (cal5.js)
let accounts = null, panelApi = null;   // Premium r5 user accounts (accounts.js)
import { liveSocket } from '/js/wsconn.js';
import { PRODUCT, emblemSvg } from './brand.js';
import { installGs5 } from './gs5.js';   // Dec 25 2026 (Trevor): Help > Getting started opens the detailed Getting started page again
import { installPlayer5, installUnlock5 } from './player5.js';
import { installSheets5 } from './sheets5.js';
import { installSegFade5 } from './segfade5.js';   // Dec 25 2026: phone toggles fade at the right edge only while they scroll sideways
import { installPlio5 } from './plio5.js';   // HWMP-170: Premium playlist import / export   // Dec 14 2026: phone bottom sheets slide up/down, drag to dismiss, backdrop, Back   // Dec 13 2026: "Plays audio" really joins this browser as a speaker

const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const I = (n, sz) => '<svg class="i"' + (sz ? ' style="width:' + sz + 'px;height:' + sz + 'px"' : '') + '><use href="#i-' + n + '"/></svg>';
const fmt = ms => { if (!ms || ms < 0) return '0:00'; const s = Math.floor(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const H = document.documentElement;
export const isPhone = () => H.classList.contains('handset');

// ------------------------------------------------------------------ state
const S = { auth: null, groups: [], devices: [], now: null, qstate: null, activeQueue: localStorage.getItem('pm.queue') || 'default', spkOpen: false, spkExp: {}, spkDetail: null, zSub: 'zones', zCol: {}, openSpk: null, openPl: null, qView: null, queue: [], scenes: [], schedules: [], sleep: null, history: [], albums: [], playlists: [], radio: [], inputs: [], status: null,
  zone: localStorage.getItem('pm.zone') || null, route: 'home', sub: {}, libTab: 'music', libPill: 'albums', setGroup: 'zones', adv: false, open: null, pos: 0, posAt: 0 };
S.tipFirst = !localStorage.getItem('pm.tipSeen');   // the talk tip shows by itself once, then only on hover
if (S.tipFirst) { localStorage.setItem('pm.tipSeen', '1'); setTimeout(() => { S.tipFirst = false; document.querySelectorAll('.tip').forEach(t => t.classList.add('hidden')); }, 8000); }
window.__pm = S;   // tests and diagnostics only
const curGroup = () => S.groups.find(g => String(g.id) === String(S.zone)) || S.groups.find(g => g.now?.state === 'playing') || S.groups[0] || null;
const zoneParam = () => { if (S.qstate?.queues?.length) return '?zoneId=' + encodeURIComponent(activeQueueId(S)); const g = curGroup(); return g?.playbackId ? '?zoneId=' + encodeURIComponent(g.playbackId) : ''; };
const zp = p => p + (zoneParam() ? (p.includes('?') ? '&' : '?') + zoneParam().slice(1) : '');
// 0.1.8 (Trevor): on the Jukebox page, transport (play / pause, next, previous, seek) acts on the Jukebox session's own zone, never the zone
// the player bar has selected. While the Jukebox is off there is no Jukebox zone, so the player bar keeps working as usual.
const jbZone = () => S.route === 'jukebox' && S.jukebox?.running ? (S.jukebox.queueRouted ? 'jukebox' : S.jukebox.zoneKey || null) : null;   // HWMP-132: a Jukebox started on picked speakers plays in its own conductor
const tzp = p => { const k = jbZone(); return k ? p + (p.includes('?') ? '&' : '?') + 'zoneId=' + encodeURIComponent(k) : zp(p); };
const tNow = () => jbZone() ? (S.jbb?.now || null) : S.now;
/** Library Queue picker: the toast after Play / Add to queue / Play next names the zone it went to ("Added to Basement's queue") */
function zoneMsg(path, body, ok) {
  const add = path.startsWith('/queue/add'), play = path.startsWith('/stream/play') && body && body.kind;
  if (!(add || play)) return ok;
  const name = S.qstate?.queues?.length ? activeQueueObj(S).name : curGroup()?.name;
  if (!name) return ok;
  if (add) return body && body.next ? 'Will play next in ' + name : 'Added to ' + name;
  return 'Playing in ' + name;
}
// ---- Library queue picker (Trevor Dec 15 2026): which zone's queue Play / Add to queue go to is S.zone (curGroup()). It is shown in the Library header
// and can be changed there; "Add to queue in..." in the ••• menus queues to another zone without changing S.zone.
const zoneDotState = g => speakersOf(g).some(d => spkState(d) === 'ok') ? 'ok' : 'off';
const zoneHint = z => isPlaying(z.now) ? 'Playing · ' + (z.now.title || 'now') + (z.now.artist ? ' · ' + z.now.artist : '') : '';
function setTargetZone(id) { S.zone = String(id); localStorage.setItem('pm.zone', S.zone); refresh(); }   // same as the Now Playing zonepick popover
function zoneItems(head, run, cur) { return [{ h: head }, ...S.groups.map(z => ({ label: z.name, dot: zoneDotState(z), sub: zoneHint(z), on: cur && String(z.id) === String(cur.id), run: () => run(z) }))]; }
function pickZoneMenu(x, y) { showMenu(x, y, zoneItems('Queue zone', z => setTargetZone(z.id), curGroup())); }
/** "Add to queue in...": a second menu listing the zones; queues to the chosen zone only (S.zone stays as it is) */
function queueInMenu(x, y, body) {
  const qs = S.qstate?.queues || [];
  const aq = activeQueueId(S);
  const head = body && body.next ? 'Play next in queue…' : 'Add to queue…';
  showMenu(x, y, [{ h: head }, ...qs.map(q => ({
    label: q.name,
    dot: q.playing ? 'ok' : (q.deviceIds?.length ? 'ok' : 'off'),
    sub: (q.deviceIds?.length || 0) + ' device' + ((q.deviceIds?.length || 0) === 1 ? '' : 's'),
    on: q.id === aq,
    run: async () => {
      try {
        await api('/queue/add?zoneId=' + encodeURIComponent(q.id), { method: 'POST', body: body ?? {} });
        toast(body && body.next ? 'Will play next in ' + q.name : 'Added to ' + q.name);
        setTimeout(refresh, 150);
      } catch (e) { toast(e.message || 'That did not work.', true); }
    }
  }))]);
}
const zpOf = (g, p) => p + (g?.playbackId ? (p.includes('?') ? '&' : '?') + 'zoneId=' + encodeURIComponent(g.playbackId) : '');
function qChip() {
  if (S.qstate?.queues?.length) { const aq = activeQueueObj(S); return '<span class="glass qpick" role="button" tabindex="0" data-act="qswitch" title="Play and Add to queue go to this queue. Click to switch queues."><span class="sdot' + (aq.playing ? ' live' : '') + '"></span><span class="qk">Queue:</span><b>' + esc(aq.name) + '</b>' + I('down', 14) + '</span>'; }
  const g = curGroup(); if (!g) return '';
  return '<span class="glass qpick" role="button" tabindex="0" aria-haspopup="menu" data-act="qpick" title="Play and Add to queue go to this zone. Click to change it."><span class="sdot ' + zoneDotState(g) + '"></span><span class="qk">Queue:</span><b>' + esc(g.name) + '</b>' + I('down', 14) + '</span>';
}
// HWMP-91 (Trevor, Dec 20 2026): the phone Library title row carries Local ▾, the sort button and the Tiles / List toggle (they were their own
// row under the tabs); that row is gone. Same controls, same handlers (libsrcsheet / sortsheet / view), same rules: only on the Music tab, and no
// view toggle on Folders / Favorites (as before). The srcrow class is kept so the existing phone styles for these controls still apply.
function phLibTools() {
  const view = S.libPill === 'folders' || S.libPill === 'fav' ? '' : '<div class="seg v5" role="radiogroup" aria-label="View">' + [['grid', 'Tiles', 'grid'], ['list', 'List', 'list']].map(([v, l, ic]) => '<span role="radio" tabindex="0" aria-label="' + l + '" aria-checked="' + (lib5.view() === v) + '"' + (lib5.view() === v ? ' class="on"' : '') + ' data-lb5="view" data-v="' + v + '">' + I(ic, 15) + '</span>').join('') + '</div>';
  return '<div class="libhdr5 srcrow">' + srcDrop() + '<div class="srcend5"><div class="seg v5 srt5" aria-label="Sort"><span role="button" tabindex="0" aria-haspopup="dialog" aria-label="Sort: ' + esc(lib5.sortLabel()) + '" data-lb5="sortsheet">' + I('sort', 15) + '</span></div>' + view + '</div></div>';
}
// HWMP-91 (Trevor): the active Queue switcher moved out of the Library header into the Library ••• menu. The menu starts with a
// "Queue" heading and one row per queue (the active one checked, its speaker count beside it), then + New queue; with a single queue the row
// still shows which queue Play / Add to queue go to. Before the queue list has loaded, the old zone target is listed instead (like the old chip).
function libQueueItems() {
  const qs = S.qstate?.queues || [];
  if (qs.length) {
    const aq = activeQueueId(S);
    return [{ h: 'Queue' }, ...qs.map(x => ({ label: x.name, icon: x.locked ? 'lock' : '', sub: plural5(x.deviceIds?.length || 0, 'device'), on: x.id === aq, run: () => { if (x.id === aq) return; S.activeQueue = x.id; localStorage.setItem('pm.queue', x.id); refresh(); } })), { label: '+ New queue', icon: 'plus', run: async () => { const nm = await askName('Queue name'); if (nm == null) return; const res = await api('/queues', { method: 'POST', body: { name: nm || undefined } }).catch(e => { toast(e.message, true); return null; }); if (res?.queue?.id) { S.activeQueue = res.queue.id; localStorage.setItem('pm.queue', S.activeQueue); if (res.state) S.qstate = res.state; refresh(); } } }, '-'];
  }
  const g = curGroup(); if (!g) return [];
  return [{ h: 'Queue' }, ...S.groups.map(z => ({ label: z.name, dot: zoneDotState(z), on: String(z.id) === String(g.id), run: () => setTargetZone(z.id) })), '-'];
}
// HWMP-91 (Trevor, Dec 20 2026): the phone Now Playing ••• lists the queues (active one checked) so the queue can be switched after the old top-center zone pill was removed.
function npQueueItems() {
  const qs = S.qstate?.queues || []; if (!qs.length) return [];
  const aq = activeQueueId(S);
  return [{ h: 'Queue' }, ...qs.map(x => ({ label: x.name, icon: x.locked ? 'lock' : '', sub: plural5(x.deviceIds?.length || 0, 'device'), on: x.id === aq, run: () => { if (x.id === aq) return; S.activeQueue = x.id; localStorage.setItem('pm.queue', x.id); refresh(); } })), '-'];
}
async function act(path, body, ok) {
  try { const msg = zoneMsg(path, body, ok); await api(path, { method: 'POST', body: body ?? {} }); if (msg) toast(msg); setTimeout(refresh, 150); }
  catch (e) { toast(e.message || 'That did not work.', true); }
}
/** ONE notification stack: every message is a card in #pm-toasts (newest on top, max 4, same message counts up, tap or ✕ to dismiss, errors stay longer). */
function toast(msg, bad) {
  msg = String(msg ?? ''); if (!msg) return;
  let st = document.getElementById('pm-toasts');
  if (!st) { st = document.createElement('div'); st.id = 'pm-toasts'; st.setAttribute('role', 'status'); st.setAttribute('aria-live', 'polite'); document.body.append(st); }
  const life = bad ? 6500 : 3800, kill = c => { clearTimeout(c.__tm); c.classList.add('out'); setTimeout(() => c.remove(), 180); };
  const dup = [...st.children].find(c => c.dataset.m === msg && c.dataset.bad === (bad ? '1' : '0'));
  if (dup) { const n = (+dup.dataset.n || 1) + 1; dup.dataset.n = n; dup.querySelector('.tn').textContent = '×' + n; clearTimeout(dup.__tm); dup.__tm = setTimeout(() => kill(dup), life); st.prepend(dup); return; }
  const t = document.createElement('div'); t.className = 'glass pm-toast' + (bad ? ' bad' : ''); t.dataset.m = msg; t.dataset.bad = bad ? '1' : '0'; t.dataset.n = '1';
  t.innerHTML = '<span class="ti">' + I(bad ? 'info' : 'check', 16) + '</span><span class="tx"></span><span class="tn"></span><button type="button" class="tc" aria-label="Dismiss">' + I('x', 13) + '</button>';
  t.querySelector('.tx').textContent = msg; t.addEventListener('click', () => kill(t));
  st.prepend(t); while (st.children.length > 4) st.lastElementChild.remove();
  t.__tm = setTimeout(() => kill(t), life);
}
// Dec 14 2026: every background read has a hard timeout (a hung request can no longer freeze the refresh loop)
const safe = (p, ms) => fetchJson(p, { timeout: ms || 12000 }).catch(() => null);

// Dec 14 2026: only one refresh runs at a time; a tick that arrives meanwhile asks for one more run when it finishes
let refreshing = null, refreshAgain = false;
const refresh = bg(function refresh() {
  if (refreshing) { refreshAgain = true; return refreshing; }
  return (refreshing = refreshOnce().finally(() => { refreshing = null; if (refreshAgain) { refreshAgain = false; setTimeout(refresh, 80); } }));
});
async function refreshOnce() {
  const [groups, devices, stream, sleep, qstate] = await Promise.all([safe('/groups'), safe('/zones'), safe(zp('/stream')), safe('/sleep'), safe('/queues')]);
  if (qstate && Array.isArray(qstate.queues)) S.qstate = qstate;
  vslKeepHeld(groups, devices);   // a slider being dragged keeps its dragged value
  if (groups) { S.groups = groups; for (const g of S.groups) g.volume = Math.round(g.volume || 0); }   /* Dec 15 2026: a zone volume is always a whole number (the server sends one; this keeps an older server honest) */
  if (devices) S.devices = devices; if (sleep) S.sleep = sleep;
  // Premium 0.1.0: real AirPlay session state per speaker (timing handshake + keep-alive), so 'Playing' is never shown over a silent speaker
  if (S.devices.some(d => /^airplay:/.test(d.playerId || ''))) { const [h, st] = await Promise.all([safe('/airplay/health'), safe('/airplay/status')]); S.aph = Object.fromEntries((h || []).map(x => [x.playerId, x])); for (const d of S.devices) { const k = S.aph[d.playerId]?.kind; if (k) d.apHealthKind = k; } S.aps = Object.fromEntries((st || []).map(x => [x.playerId, x])); } else { S.aph = {}; S.aps = {}; }
  const it = stream?.now?.item; S.fmt = S.fmt || {};
  // Dec 16 2026 (false "Lossless"): only library songs are looked up, and a failed / incomplete lookup is not remembered as "no codec"
  // (it used to stay cached as '' forever, and the chip then said Lossless). If the album listing doesn't hold the song, it is found by its title.
  if (it?.refId && it.kind === 'track' && !S.fmt[it.refId] && !(S.fmtTry?.[it.refId] > Date.now())) {
    S.fmtTry = S.fmtTry || {}; S.fmtTry[it.refId] = Date.now() + 30000;
    const put = ts => (ts || []).forEach(t => { if (t && t.id != null) S.fmt[t.id] = { codec: t.codec || '', sampleRate: t.sampleRate || 0 }; });
    put(await safe('/library/tracks?artist=' + encodeURIComponent(it.artist || '') + '&album=' + encodeURIComponent(it.album || '')));
    if (!S.fmt[it.refId] && it.title) { const f = await safe('/library/find?q=' + encodeURIComponent(it.title)); put(f?.tracks); }
  }
  if (S.open != null) {
    const og = S.groups.find(x => String(x.id) === String(S.open));
    const sp = og ? speakersOf(og) : [];
    S.dsp = S.dsp || {};
    const need = sp.map(d => ((d.outputs || []).find(o => o.active) || (d.outputs || [])[0])?.deviceId || d.activeDeviceId).filter(id => id && !S.dsp[id]);
    if (need.length) {
      const [ps, ...asgs] = await Promise.all([safe('/dsp/presets'), ...need.map(id => safe('/dsp/assignments/' + encodeURIComponent(id)))]);
      need.forEach((id, idx) => {
        const asg = asgs[idx], p = (ps || []).find(x => x.id === asg?.presetId);
        S.dsp[id] = { preset: p?.json || null, name: p?.name || 'Flat', bypass: !!asg?.bypass, presetId: asg?.presetId ?? null };
      });
    }
  }
  if (stream) { S.now = stream.now; S.queue = stream.queue?.items || []; S.qIndex = stream.queue?.index || 0; S.pos = S.now?.positionMs || 0; S.posAt = performance.now(); }
  await loadZoneNows();   // HWMP-103: Zone cards show the queue each zone's speakers play, with its album art
  media5?.sync();
  render();
  if (S.route === 'jukebox') safe('/jukebox').then(j => { if (j && JSON.stringify(j) !== JSON.stringify(S.jukebox)) { S.jukebox = j; render(); } });
  if (S.route === 'jukebox' && S.jukebox?.running) safe('/jukebox/board').then(b => { if (b && JSON.stringify(b) !== JSON.stringify(S.jbb)) { S.jbb = b; render(); } });
}
// Phase 3: the Albums list (the biggest Library payload) is cached stale-while-revalidate too: after a reload the saved list shows at once and the
// fresh one replaces it quietly when it differs.
const ALBC = globalThis.__pmLibCatCache || (globalThis.__pmLibCatCache = createLibCache());
let albFirst = true;
async function albumsSWR() {
  if (albFirst) { albFirst = false; const c = ALBC.peek('albums'); if (Array.isArray(c) && c.length && !(S.albums || []).length) { S.albums = c; render(); } }
  try { const r = await ALBC.revalidate('albums', '/api/v1/library/albums'); return Array.isArray(r.data) ? r.data : (S.albums || []); }
  catch { return S.albums?.length ? S.albums : ((await safe('/library/albums')) || []); }
}
const loadAll = bg(async function loadAll() {
  const [auth, scenes, schedules, history, albums, playlists, radio, status, inputs] = await Promise.all([safe('/auth/state'), safe('/scenes'), safe('/schedules'), safe('/history?limit=40'), albumsSWR(), safe('/playlists'), safe('/radio'), safe('/status'), safe('/inputs')]);
  Object.assign(S, { auth, scenes: scenes || [], schedules: schedules || [], history: history || [], albums: albums || [], playlists: playlists || [], radio: radio || [], status, inputs: Array.isArray(inputs) ? inputs : (inputs?.inputs || []), inputsNote: inputs?.note || null });
  await refresh();
});

// ------------------------------------------------------------------ shared bits
// Dec 13 2026 (Trevor, iPhone: no art on Now Playing): the art layer always sits on the placeholder gradient, so a missing or still-downloading
// cover shows the placeholder instead of an empty box; URLs are quoted (remote-library cover ids can hold spaces, quotes or brackets).
// Dec 14 2026 review: a tile with no cover was a plain grey gradient; the last layer is now the logo on that gradient (placeholder.svg), same look as remote albums.
// The logo placeholder is NOT a background layer of the tile any more: it is painted by CSS on the tile itself (behind the inline layers), and only
// shows where the inline layers are transparent, i.e. when there is no art URL or every cover failed to load. Real covers always paint on top.
// Dec 14 2026 blocker: the logo placeholder must never cover a real cover. It is no longer a layer inside the inline list; the tile paints it
// itself (CSS background, see premium.css) and the covers go in --cover, stacked ON TOP of it by CSS. ART_FB is a fully transparent layer, so a
// missing / failed cover lets the placeholder show through, and a real cover always paints over it.
const ART_FB = 'linear-gradient(transparent,transparent)';
const cssUrl = u => "url('" + String(u).replace(/'/g, '%27').replace(/"/g, '%22').replace(/[()]/g, c => encodeURIComponent(c)).replace(/&/g, '&amp;').replace(/</g, '%3C') + "')";
const artTrack = id => id ? cssUrl('/api/v1/art/track/' + id) + ',' + ART_FB : ART_FB;
// A queue / now-playing item: its own artUrl (remote library, live streams), else the library track (refId - NOT item.id, which is the queue row id), else radio art.
// Dec 15 2026 (Trevor: station logos slow on every open, and Now Playing / mini player / lock screen showed the generated cover instead of the logo): a radio
// item carries the station's REMOTE logo address in artUrl (the AirPlay sender needs it), which the page cannot load (CSP img-src 'self') - so for a saved
// station the picture is always our own proxy /art/radio/{id}. cv (the server's art version) + l (a hash of the logo address) make the URL stable, so the
// browser keeps it for a week; the live variant (the song's own picture) changes, so it stays revalidated.
const strHash = s => { let h = 5381; for (const c of String(s || '')) h = ((h << 5) + h + c.codePointAt(0)) >>> 0; return h.toString(36); };
const artCvQ = () => S.auth?.artCv ? '&cv=' + encodeURIComponent(S.auth.artCv) : '';
const radioArtUrl = (id, logo, size = 192) => '/api/v1/art/radio/' + id + '?size=' + size + artCvQ() + (logo ? '&l=' + strHash(logo) : '');
const artItem = (x, live) => !x ? ART_FB
  : x.kind === 'radio' && x.refId ? cssUrl(live ? '/api/v1/art/radio/' + x.refId + '/live?size=384' : radioArtUrl(x.refId, /^https?:/i.test(x.artUrl || '') ? x.artUrl : '', 384)) + ',' + ART_FB
  : x.artUrl ? cssUrl(x.artUrl) + ',' + ART_FB
  : x.kind === 'radio' ? ART_FB
  : x.album && (x.artist || x.albumArtist) && x.kind !== 'input' ? cssUrl('/api/v1/art/album?artist=' + encodeURIComponent(x.albumArtist || x.artist) + '&album=' + encodeURIComponent(x.album)) + ',' + artTrack(x.refId ?? x.trackId ?? null)
  : artTrack(x.refId ?? x.trackId ?? null);
// now = the stream "now" ({ item: {...} }) or a zone's now from /groups (fields at top level)
const artOf = n => artItem(n?.item ?? (n && (n.refId != null || n.artUrl) ? n : null), !!n?.liveArt);
// Dec 14 2026: /art/album picks a song of the album that HAS a cover (has_art first); the album row's artTrackId is its lowest
// track id, which can be a song without one. Unknown albums (artTrackId 0) keep the placeholder.
const albumArtUrl = a => '/api/v1/art/album?artist=' + encodeURIComponent(a.artist || '') + '&album=' + encodeURIComponent(a.album || '');
const albumArt = a => a.artTrackId ? cssUrl(albumArtUrl(a)) + ',' + artTrack(a.artTrackId) + ',' + ART_FB : artTrack(null);
const track = (pct, idle) => '<div class="track"><i style="width:' + pct + '%' + (idle ? ';background:rgba(255,255,255,.35)' : '') + '"></i>' + (idle ? '' : '<b style="left:' + pct + '%"></b>') + '</div>';
const isPlaying = n => n?.state === 'playing';
// Dec 14 2026 (Trevor): nothing loaded -> generated cover from the zone name (e.g. "UP" for Upstairs) instead of an empty dark square
const zoneGen = g => ' data-gk="album" data-gn="' + esc(g?.name || 'WavWiz') + '"';
const nowTitle = n => isRadio(n?.item)
  ? (n?.liveSong || n?.liveTitle || n?.item?.title || n?.title || 'Nothing playing')
  : (n?.item?.title || n?.liveSong || n?.liveTitle || n?.title || 'Nothing playing');
const nowArtist = n => {
  if (isRadio(n?.item)) {
    const st = n?.item?.title || '';
    if (n?.liveSong && n?.liveArtist) return n.liveArtist + (st ? ' · ' + st : '');
    if (n?.liveSong || n?.liveTitle) return st || 'Internet radio';
    return 'Internet radio';
  }
  return n?.item?.artist || n?.liveArtist || n?.artist || '';
};
const role = () => S.auth?.role || 'view';
const roleLabel = () => ({ admin: 'Admin', control: 'Control', view: 'View' })[role()] || 'View';
const avatarLetter = () => role() === 'view' ? I('users', 18) : ((S.auth?.userName || S.auth?.name || '').trim()[0] || 'A').toUpperCase();
// who leads a linked group: the zone whose own group id the others joined (zg:<id>); in the house group, the first zone
const leaderOf = g => { if (!g.linked?.length) return null; const peers = S.groups.filter(x => x.playbackId === g.playbackId); const m = /^zg:(\d+)/.exec(g.playbackId || ''); return (m && peers.find(x => x.id === +m[1])) || peers[0] || null; };
const followOf = g => { const l = leaderOf(g); return l && l.id !== g.id ? l : null; };
// the leader says "Grouped · <follower>" (teal on the settings cards), a follower says the plain "Following <leader>"
const gchip = (g, teal) => { const f = followOf(g), a = teal ? ' style="margin-left:auto"' : ''; if (f) return '<span class="chip"' + a + '>Following ' + esc(f.name) + '</span>'; if (!g.linked?.length) return '';
  const nm = esc(g.linked[0]) + (g.linked.length > 1 ? ' +' + (g.linked.length - 1) : ''); return teal ? '<span class="chip teal"' + a + '><span class="dot"></span>Grouped · ' + nm + '</span>' : '<span class="chip">Grouped · ' + nm + '</span>'; };
// codec + rate of the playing song (looked up once per album from the library) for the Lossless chips
const codecName = c => /flac/i.test(c) ? 'FLAC' : /alac|apple lossless/i.test(c) ? 'ALAC' : /wav|pcm/i.test(c) ? 'WAV' : /aiff/i.test(c) ? 'AIFF' : /layer 3|mp3/i.test(c) ? 'MP3' : /aac|mp4/i.test(c) ? 'AAC' : /vorbis|ogg/i.test(c) ? 'Ogg Vorbis' : /opus/i.test(c) ? 'Opus' : '';
const LOSSLESS = ['FLAC', 'ALAC', 'WAV', 'AIFF'];
// Dec 16 2026 (Trevor: "Lossless" floating around with MP3s): Lossless means only FLAC / ALAC / WAV / AIFF. A song whose codec is not
// known (yet), a remote-library song, or nothing playing shows NO format (it used to fall back to "Lossless"). A station shows its own
// stream format ("128 kbps AAC") when the server knows it, never Lossless.
const radioFmt = n => { const lab = liveLabel(n); return lab.startsWith('LIVE · ') ? lab.slice(7) : ''; };
const trackFmt = n => { const it = n?.item; if (!it || it.kind !== 'track' || it.refId == null) return { nm: '', khz: 0 }; const t = S.fmt?.[it.refId]; const nm = t ? codecName(t.codec || '') : ''; return { nm, khz: t?.sampleRate ? +(t.sampleRate / 1000).toFixed(1) : 0 }; };
const fmtLabel = n => { if (isRadio(n?.item)) return radioFmt(n); const { nm, khz } = trackFmt(n), ll = LOSSLESS.includes(nm); if (!nm) return ''; return (ll ? 'Lossless · ' : '') + nm + (khz ? ' ' + khz + ' kHz' : ''); };
const fmtShort = n => { if (isRadio(n?.item)) return radioFmt(n); const { nm } = trackFmt(n); return !nm ? '' : LOSSLESS.includes(nm) ? 'Lossless' : nm; };
// HWMP-128: desktop bar - the format ("192 kbps MP3", "Lossless · FLAC 24 kHz") is quiet muted text after the artist / "Internet radio"
// subtitle, with a middot only when both are present (never a dangling separator).
const barFmtHtml = (n, sub) => { const f = fmtLabel(n); return f ? '<span class="bar-fmt">' + (sub ? '<span class="bar-fmtsep" aria-hidden="true">·</span>' : '') + '<span class="bar-fmtt">' + esc(f) + '</span></span>' : ''; };
const fmtChip = (txt, cls) => txt ? '<span class="chip' + (cls || '') + '">' + esc(txt) + '</span>' : '';
// Dec 16 2026: the format + In sync chips sit on the subtitle line under the title (they used to be a row of their own under it, which
// reached down onto the progress bar on the phone)
const npSubLine = (n, sync, short) => { const sub = [nowArtist(n), n?.item?.album].filter(Boolean).join(' · '), f = short && !isRadio(n?.item) ? fmtLabel(n).replace(/ \d+(\.\d+)? kHz$/, '') : fmtLabel(n);   // phone: without the sample rate (MP3 / Lossless · FLAC) so the artist · album still fits
  return '<p class="npsub">' + (sub ? '<span class="npsubt">' + esc(sub) + '</span>' : '') + fmtChip(f)  + '</p>'; };
// live radio / receiver: the right-hand time becomes "LIVE"
const liveNow = n => isLive(n?.item);
// HWMP-115 (t3573u): just "LIVE" - the stream format ("256 kbps MP3") already shows in the format pill beside it, so it is not repeated here.
const endLabel = n => liveNow(n) ? 'LIVE' : null;
const skHtml = (n, pct) => { const e = endLabel(n); return '<div class="sk"><span class="pos">' + fmt(livePos()) + '</span><div class="track" data-act="seek"><i style="width:' + (e ? 0 : pct) + '%"></i><b style="left:' + (e ? 0 : pct) + '%"></b></div><span class="dur' + (isRadio(n?.item) ? ' lw-lbl' : '') + '">' + (e ?? fmt(n?.durationMs)) + '</span></div>'; };
const speakersOf = g => S.devices.filter(d => (g.deviceIds || []).includes(d.id));
const zoneChips = g => {
  const n = g.members ?? speakersOf(g).length, on = n >= 1, c = [];
  c.push('<span class="chip' + (on ? ' teal' : '') + '">' + (on ? '<span class="dot"></span>' : '') + n + ' device' + (n === 1 ? '' : 's') + '</span>');
  c.push(gchip(g, false));
  if (g.now?.live) c.push('<span class="chip org">Radio</span>');
  if (g.cap && g.cap < 100) c.push('<span class="chip">CAP ' + g.cap + '% ' + I('lock', 12) + '</span>');
  return c.join('');
};
function timeOfDay() { const d = new Date(), h = d.getHours(); return d.toLocaleDateString('en-US', { weekday: 'long' }) + ' ' + (h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening'); }
// cut-off lines auto-scroll sideways back-and-forth (PC & Phone): pause 2 s, scroll, pause 2 s, return; ellipsis with Reduce motion
function marquee(root = document) {
  const rm = matchMedia('(prefers-reduced-motion: reduce)').matches || H.hasAttribute('data-rm');
  root.querySelectorAll('.ttl').forEach(el => {
    const sp = el.firstElementChild; if (!sp) return;
    const dx = Math.ceil(sp.scrollWidth - el.clientWidth), on = dx > 2 && !rm, txt = sp.textContent || '';
    el.classList.toggle('scroll', on); el.classList.toggle('ell', dx > 2 && rm);
    if (on && sp._anim && sp._mDx === dx && sp._mTxt === txt) return;   // keep smooth motion across 1 s ticks
    sp._anim?.cancel(); sp._anim = null; sp._mDx = dx; sp._mTxt = txt;
    if (on) {
      const sc = Math.max(1.8, dx / 32), T = 4 + 2 * sc, X = v => 'translateX(' + v + ')';   // 2 s pause, scroll, 2 s pause, back
      sp._anim = sp.animate([{ transform: X('0'), offset: 0 }, { transform: X('0'), offset: 2 / T }, { transform: X(-dx + 'px'), offset: (2 + sc) / T }, { transform: X(-dx + 'px'), offset: (4 + sc) / T }, { transform: X('0'), offset: 1 }], { duration: T * 1000, iterations: Infinity, easing: 'ease-in-out' });
    }
  });
}
const ttl = (txt, style = '') => '<div class="ttl"' + (style ? ' style="' + style + '"' : '') + '><span>' + esc(txt) + '</span></div>';

// ------------------------------------------------------------------ desktop shell
const NAV = [['home', 'Home', 'home'], ['zones', 'Devices', 'rooms'], ['library', 'Library', 'library'], ['queue', 'Queue', 'queue'], ['scenes', 'Scenes', 'calendar'], ['jukebox', 'Jukebox', 'party']];
function rail() {
  const a = S.route === 'np' ? 'home' : S.route;
  return '<aside class="rail">' + emblemSvg('emblem') +   // HWMP-115: inline emblem follows the theme Accent / Second colors
    NAV.map(([k, l, i]) => '<div class="nav' + (a === k ? ' on' : '') + '" data-go="' + k + '">' + I(i) + l + '</div>').join('') +
    '<div class="sp"></div><div class="nav' + (a === 'settings' ? ' on' : '') + '" data-go="settings">' + I('sliders') + 'Settings</div><div class="nav' + (a === 'help' ? ' on' : '') + '" data-go="help">' + I('help') + 'Help</div>' +
    '<div class="acct" data-act="acct" title="Account"><div class="av">' + avatarLetter() + '</div><span class="role' + (role() !== 'admin' ? ' notadmin' : '') + '">' + (role() === 'admin' ? 'ADMIN' : 'NOT ADMIN') + '</span></div>' +
    (role() !== 'admin' ? '<button type="button" class="pm-signin" data-act="signinadmin" title="Some changes need the administrator">Sign in as admin</button>' : '') + '</aside>';
}
const canTalk = () => !!window.isSecureContext;
function bar() {
  const n = S.now, g = curGroup(), pct = n?.durationMs ? Math.min(100, livePos() / n.durationMs * 100) : 0;
  const sub = nowArtist(n) || '';   // 0.1.9: just the artist; the speaker button shows how many speakers play
  return '<div class="glass bar"><div class="row" style="gap:14px;min-width:0" data-act="np"><div class="art" ' + (n?.item || n?.title || n?.liveTitle ? ' data-gk="album" data-gn="' + esc(n?.item?.album || nowTitle(n)) + '" data-ga="' + esc(n?.item?.artist || '') + '"' : zoneGen(g)) + ' style="--cover:' + artOf(n) + '"></div><div class="grow" style="min-width:0;overflow:hidden">' + ttl(nowTitle(n), 'font-weight:600;font-size:14.5px') + '<div class="bar-subrow"><div class="dim" style="font-size:12.5px;min-width:0;overflow:hidden">' + ttl(sub) + '</div>' + barFmtHtml(n, sub) + '</div></div></div>' +
    '<div class="bctl"><div class="btns">' + tgb('shuffle', n?.shuffle, I('shuffle'), '', 'Shuffle') + '<span data-act="prev">' + I('prev', 20) + '</span><div class="pp" data-act="pp">' + I(isPlaying(n) ? 'pause' : 'play') + '</div><span data-act="next">' + I('next', 20) + '</span>' + repBtn(n, 0) + '</div>' +
    skHtml(n, pct) + '</div>' +
    // HWMP-128 (Trevor, Dec 21 2026): one clean right-hand row - a quiet split Queue | Speakers pill, then borderless Announce and Sleep icons.
    '<div class="rt"><div class="rt-row"><span class="qspk-pill">' + queuePillHtml(S, I, false) + speakerBtnHtml(S, I) + '</span>' +
    (canTalk() ? '<div class="ann"><span class="micb" data-act="talk" data-target="everywhere" title="Hold to talk to all zones">' + I('mic', 18) + '</span><span class="arr" data-act="annpick">' + I('down', 13) + '</span><span class="tip' + (S.tipFirst ? '' : ' hidden') + '">Hold to talk to all zones</span></div>' : '') +
    '<span class="ibtn plain' + (sleepOn() ? ' slp-on' : '') + '" title="Sleep timer" data-act="sleep">' + I('moon') + '</span></div></div></div>';
}
const livePos = () => isPlaying(S.now) ? S.pos + (performance.now() - S.posAt) : S.pos;
const srchPill = (ph, w, h) => '<div class="glass srch" style="' + (w ? 'width:' + w + 'px;' : '') + (h ? 'height:' + h + 'px' : '') + '">' + I('search', 18) + '<input class="pmin" data-search placeholder="' + ph + '"' + SRCH_ATTR + (S.libSearch && S.route === 'library' ? ' value="' + esc(S.libSearch.q) + '"' : '') + '><kbd>Ctrl K</kbd></div>';

// ---------------- Home
// Premium r5 first sound: on a fresh install point to the one missing step (music folder, a speaker)
function firstSound() {
  if (S.route !== 'home' && S.route !== 'library') return '';
  const card = (t, d, b) => '<div class="glass firsts"><div class="grow"><b>' + t + '</b><small>' + d + '</small></div>' + b + '</div>';
  if (!S.albums.length) return card('Add your music', 'WavWiz has no songs yet. Choose the folder that holds your music; it scans in the background.', '<span class="btn pri" data-act="classic" data-what="library">' + I('folder', 15) + 'Music folders…</span>');
  // HWMP-123 (t3645u): zones are optional speaker groups now; speakers play straight from queues, so only a missing speaker is worth a banner.
  if (!S.devices.length) return card('Add a device', 'Connect a computer, phone, or smart speaker to start listening.', '<span class="btn pri" data-go="zones">' + I('rooms', 15) + 'Devices</span>');
  return '';
}

// ---------------- Dec 15 2026 (Trevor): Premium Home carries the same shelves as the classic Home, under the zones.
// Data: /library/home (jump, onRepeat, recent, topRated, rediscover, stale, hasRatings) + /smart. Loaded lazily AFTER the zone cards are on screen
// (never awaited by render), refreshed when Home is opened. Cover art loads only when a card nears the viewport (IntersectionObserver), so a long
// Home does not fetch hundreds of covers up front; until then the card shows its generated cover. Premium has no album page, so tapping a card opens
// that artist's albums in the Library (the same drill-down as an artist tile) and the round play button plays the album in the current zone.
// cssUrl() writes & as &amp; because the strings go into HTML attributes; a value set from script (style.setProperty) must carry a plain & or the album URL answers 400.
const jsCss = v => v && String(v).replace(/&amp;/g, '&');
const HOME = { d: null, smart: [], at: 0, busy: false, art: new Set(), cov: new Map(), fav: null, genres: null, years: null };
// Phase 3 (HWMP-69): four more Home rows - Favorites, Genres, Years, Your playlists - from the same endpoints the Library uses. Genres / Years /
// Favorites share the Library's stale-while-revalidate cache (libcache.js), so a saved copy shows at once and a slow link never holds Home back.
async function homeExtra(key, url) {
  const cached = ALBC.peek(key); if (cached !== undefined && HOME[key === 'favitems' ? 'fav' : key] == null) HOME[key === 'favitems' ? 'fav' : key] = cached;
  try { const r = await ALBC.revalidate(key, '/api/v1' + url); return r?.data ?? cached ?? null; } catch { return cached ?? null; }
}
async function loadHome(force) {
  if (HOME.busy || (!force && HOME.d && Date.now() - HOME.at < 20000)) return;
  HOME.busy = true;
  try { const [d, sm, fav, gen, yrs] = await Promise.all([safe('/library/home?limit=' + HOME_MAX), safe('/smart'), homeExtra('favitems', '/favorites/items'), homeExtra('genres', '/library/genres'), homeExtra('years', '/library/years')]);
    if (fav && typeof fav === 'object') HOME.fav = fav; if (Array.isArray(gen)) HOME.genres = gen; if (Array.isArray(yrs)) HOME.years = yrs;
    if (d && typeof d === 'object') { HOME.d = d; HOME.smart = Array.isArray(sm) ? sm : []; HOME.at = Date.now(); } else if (!HOME.d) HOME.d = { jump: [], recent: [], rediscover: [], onRepeat: [], stale: [], topRated: [], failed: true }; }
  finally { HOME.busy = false; }
  if (S.route === 'home') render();
}
const HIO = typeof IntersectionObserver === 'function' ? new IntersectionObserver(es => { for (const e of es) { if (!e.isIntersecting) continue; HIO.unobserve(e.target); const k = e.target.dataset.hk; if (!k) continue; HOME.art.add(k); e.target.style.setProperty('--cover', jsCss(HOME.cov.get(k)) || ART_FB); } }, { rootMargin: '400px 700px' }) : null;
// Phase 3 glass arrows: show / hide per row from its scroll position. Runs after every render (after the scroll restore), on row scroll, and on resize.
function syncHomeArrows(r) {
  if (isPhone()) return;
  (r || document).querySelectorAll('.hrowwrap').forEach(w => { const row = w.querySelector(':scope > .hrow'); if (!row) return;
    const st = arrowState(row.scrollLeft, row.clientWidth, row.scrollWidth);
    if (typeof ResizeObserver === 'function') { HRO.observe(row); }
    w.classList.toggle('hl', st.left); w.classList.toggle('hr', st.right);
    for (const [sel, on] of [['.hglass-l', st.left], ['.hglass-r', st.right]]) { const b = w.querySelector(':scope > ' + sel); if (b) { b.setAttribute('aria-hidden', on ? 'false' : 'true'); b.tabIndex = on ? 0 : -1; } }
  });
}
// content-visibility shelves have no size until they near the viewport; re-check the arrows when a row gets its size
const HRO = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { if (!homeArrowRaf) homeArrowRaf = requestAnimationFrame(() => { homeArrowRaf = 0; syncHomeArrows(); }); }) : null;
let homeArrowRaf = 0;
document.addEventListener('scroll', ev => { const t = ev.target; if (t && t.nodeType === 1 && t.classList.contains('hrow') && !homeArrowRaf) homeArrowRaf = requestAnimationFrame(() => { homeArrowRaf = 0; syncHomeArrows(); }); }, true);
addEventListener('resize', () => { if (!homeArrowRaf) homeArrowRaf = requestAnimationFrame(() => { homeArrowRaf = 0; syncHomeArrows(); }); });
// Dec 27 2026 (Trevor: "if I keep hitting the button to scroll it seems to freeze and only scroll a little bit"):
// a Home redraw (for example when newly shown covers load) puts every scrolled row back to its saved sideways position, and writing
// scrollLeft stops a smooth slide even when the value is the same. Also, a new smooth scrollBy counts from wherever the row is right now,
// so a press during the previous slide aimed less than a full page past the last stop. Now each arrow press aims one page past the place
// the previous press was heading (while that slide is unfinished), and if a redraw stops a slide short of its target, the slide is
// started again toward that same target. One press on a resting row still slides one page, as before. Dragging, swiping, wheeling or
// key-scrolling the row drops the target.
const hArrowGoal = new Map();   // shelf id -> scrollLeft the arrow slide is heading for
const hArrowBehavior = () => matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
const hArrowMax = row => Math.max(0, row.scrollWidth - row.clientWidth);
const hShelfKey = row => row.closest('.hshelf')?.dataset.shelf || '';
function hArrowPress(row, dir) {
  const sid = hShelfKey(row), max = hArrowMax(row), goal = sid ? hArrowGoal.get(sid) : undefined;
  const pending = goal != null && Math.abs(row.scrollLeft - goal) > 2;
  const base = pending ? Math.max(0, Math.min(max, goal)) : row.scrollLeft;
  const target = Math.max(0, Math.min(max, base + dir * scrollStep(row.clientWidth)));
  if (sid) { if (Math.abs(target - row.scrollLeft) <= 2 && !pending) hArrowGoal.delete(sid); else hArrowGoal.set(sid, target); }
  row.scrollTo({ left: target, behavior: hArrowBehavior() });
}
if (!window.__pmHArrowCancel) {
  window.__pmHArrowCancel = true;
  const cancelFrom = e => { const row = e.target.closest?.('.hrow'); const sid = row && hShelfKey(row); if (sid) hArrowGoal.delete(sid); };
  document.addEventListener('wheel', cancelFrom, { capture: true, passive: true });
  document.addEventListener('pointerdown', cancelFrom, true);
  document.addEventListener('touchstart', cancelFrom, { capture: true, passive: true });
  document.addEventListener('keydown', e => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) cancelFrom(e); }, true);
  // once the slide has arrived, forget the target, so a later move of the row (for example Home putting a shelf back where it was) is not pulled back
  document.addEventListener('scroll', e => { const row = e.target; if (!hArrowGoal.size || !row || row.nodeType !== 1 || !row.classList.contains('hrow')) return;
    const sid = hShelfKey(row), goal = sid ? hArrowGoal.get(sid) : undefined; if (goal != null && Math.abs(row.scrollLeft - goal) <= 2) hArrowGoal.delete(sid); }, true);
}
function resumeHomeArrowSlides() {
  if (!hArrowGoal.size || isPhone()) return;
  const seen = [];
  document.querySelectorAll('.hshelf[data-shelf] .hrow').forEach(row => {
    const sid = hShelfKey(row); if (!sid || !hArrowGoal.has(sid)) return;
    const target = Math.max(0, Math.min(hArrowMax(row), hArrowGoal.get(sid))); hArrowGoal.set(sid, target);
    if (Math.abs(row.scrollLeft - target) <= 2) { hArrowGoal.delete(sid); return; }
    seen.push([sid, row.scrollLeft]);
  });
  if (!seen.length) return;
  // a moment later: if the row has not moved, the redraw stopped its slide, so slide on to the target
  setTimeout(() => { for (const [sid, was] of seen) {
    if (!hArrowGoal.has(sid)) continue;
    const row = [...document.querySelectorAll('.hshelf[data-shelf] .hrow')].find(r => hShelfKey(r) === sid); if (!row) continue;
    const target = hArrowGoal.get(sid);
    if (Math.abs(row.scrollLeft - target) <= 2) { hArrowGoal.delete(sid); continue; }
    if (Math.abs(row.scrollLeft - was) > 2) continue;
    row.scrollTo({ left: target, behavior: hArrowBehavior() });
  } }, 60);
}
function homeArtWatch(r) { r.querySelectorAll('.hc .art[data-hk]').forEach(el => { if (HOME.art.has(el.dataset.hk)) return; if (HIO) HIO.observe(el); else { HOME.art.add(el.dataset.hk); el.style.setProperty('--cover', jsCss(HOME.cov.get(el.dataset.hk)) || ART_FB); } }); }
function hCard(al, t3, badge) {
  const k = (al.artist || '') + '\u001f' + (al.album || ''); HOME.cov.set(k, albumArt(al));
  const live = HOME.art.has(k);
  return '<div class="hc" role="listitem" tabindex="0" draggable="true" data-act="hopen" data-artist="' + esc(al.artist || '') + '" data-album="' + esc(al.album || '') + '" title="' + esc((al.album || '') + ' · ' + (al.artist || '')) + '">' +
    '<div class="art' + (al.artTrackId ? '' : ' noart') + '" data-gk="album" data-gn="' + esc(al.album || '') + '" data-ga="' + esc(al.artist || '') + '" data-hk="' + esc(k) + '"' + (live ? ' style="--cover:' + HOME.cov.get(k) + '"' : '') + '>' +
      (badge ? '<span class="hbadge">' + esc(badge) + '</span>' : '') + '<span class="tinyp" role="button" aria-label="Play ' + esc(al.album || '') + '" data-act="playalbum">' + I('play', 18) + '</span></div>' +
    '<b>' + esc(al.album || '') + '</b><span>' + esc(al.artist || '') + '</span>' + (t3 ? '<small>' + esc(t3) + '</small>' : '') + '</div>';
}
function hSmart(sp) {
  return '<div class="hc" role="listitem" tabindex="0" data-act="hsmart" data-id="' + esc(sp.id) + '" title="' + esc(sp.name) + '"><div class="art noart" data-gk="album" data-gn="' + esc(sp.name) + '" data-ga="Smart playlist"><span class="hbadge sm">SMART</span>' +
    '<span class="tinyp" role="button" aria-label="Play ' + esc(sp.name) + '" data-act="hsmartplay" data-id="' + esc(sp.id) + '">' + I('play', 18) + '</span></div><b>' + esc(sp.name) + '</b><span>' + (sp.count ?? 0) + ' song' + (sp.count === 1 ? '' : 's') + '</span></div>';
}
// Phase 3 (HWMP-69, Trevor: "glass arrow buttons on the left and right of each Home row", replacing the small header arrows): the row sits in a
// wrapper with two round frosted-glass arrows over the edge tiles. Desktop only (CSS); they fade in when the pointer is over the row, the left one
// hides at the start and the right one at the end, and a click scrolls about one screen. The phone keeps plain swiping. .hrow stays the scroller, so
// the per-shelf scroll memory (25adffb) still finds it.
const hRowHtml = cards => '<div class="hrowwrap"><span class="hglass hglass-l" role="button" tabindex="0" aria-label="Scroll left" data-act="hscroll" data-d="-1" title="Scroll left">' + I('right', 18) + '</span>' +
  '<div class="hrow" role="list">' + cards.join('') + '</div>' +
  '<span class="hglass hglass-r" role="button" tabindex="0" aria-label="Scroll right" data-act="hscroll" data-d="1" title="Scroll right">' + I('right', 18) + '</span></div>';
// Phase 3 rows: category tiles (genre / year) use the Library's one /art/category picture (collage, single cover, or the generated full-name cover).
const hCatCover = (k, v) => cssUrl('/api/v1/art/category?kind=' + k + '&name=' + encodeURIComponent(v) + '&size=384');
const plural5h = (n, w) => (n ?? 0) + ' ' + w + (n === 1 ? '' : 's');
function hCatCard(k, x) {
  return '<div class="hc hcat" role="listitem" tabindex="0" data-act="hcat" data-k="' + k + '" data-v="' + esc(x.name) + '" title="' + esc(x.name) + '">' +
    '<div class="art" data-gk="cat" data-gcat="' + k + '" data-gn="' + esc(x.name) + '" style="--cover:' + hCatCover(k, x.name) + '">' +
    '<span class="tinyp" role="button" aria-label="Play ' + esc(x.name) + '" data-act="hcatplay" data-k="' + k + '" data-v="' + esc(x.name) + '">' + I('play', 18) + '</span></div>' +
    '<b>' + esc(x.name) + '</b><span>' + plural5h(x.albums, 'album') + ' · ' + plural5h(x.tracks, 'song') + '</span></div>';
}
function hPlCard(p) {
  const ids = [...new Set((p.artIds || []).filter(Boolean))];
  return '<div class="hc" role="listitem" tabindex="0" data-act="hpl" data-pl="' + esc(p.id) + '" title="' + esc(p.name) + '">' +
    '<div class="art' + (ids.length ? '' : ' noart') + '" data-gk="album" data-gn="' + esc(p.name) + '" data-ga="Playlist" style="--cover:' + (ids.length ? artTrack(ids[0]) : ART_FB) + '">' +
    '<span class="tinyp" role="button" aria-label="Play ' + esc(p.name) + '" data-act="playpl">' + I('play', 18) + '</span></div>' +
    '<b>' + esc(p.name) + '</b><span>' + plural5h(p.count ?? p.tracks ?? 0, 'song') + (p.imported ? ' · imported' : '') + '</span></div>';
}
// HWMP-180: a saved station tile on Home looks like a Home card, with the Radio library's picture: the station logo (stLogo, same proxy and same
// load / error handling) over the initials on the station's gradient, which stays as the placeholder when there is no logo or it fails to load.
// The gradient index follows the station's place in the Radio library, so a station keeps the same color there and here.
// Tapping the tile (or its play button) is data-act="playradio", exactly like tapping the station in the Radio library.
function hRadioCard(r) {
  const i = Math.max(0, (S.radio || []).indexOf(r));
  return '<div class="hc hstn" role="listitem" tabindex="0" data-act="playradio" data-id="' + r.id + '" title="' + stTip(r) + '">' +
    '<div class="art" style="--stg:' + grad(i) + '"><span>' + esc(initials(r.name)) + '</span>' + stLogo(r) +
    '<span class="tinyp" role="button" aria-label="Play ' + esc(r.name) + '" data-act="playradio" data-id="' + r.id + '">' + I('play', 18) + '</span></div>' +
    '<b>' + esc(r.name) + '</b><span>' + esc(r.genre || r.tags || 'Station') + '</span></div>';
}
function hNewRows() {
  const fav = favoriteAlbums(HOME.fav), gen = genreCards(HOME.genres), yrs = yearCards(HOME.years), pls = playlistCards(S.playlists), rst = recentStations(S.radio);
  // a row with nothing in it is left out completely (no empty shell), e.g. Favorites before anything is favorited
  return (fav.length ? hShelf('favorites', 'Favorites', 'Albums you favorited, and albums of your favorite songs', fav.map(a => hCard(a, a.year ? String(a.year) : '')), true) : '') +
    (rst.length ? hShelf('recentradio', 'Recent radio stations', 'Your saved stations, recently played first', rst.map(hRadioCard), true) : '') +
    (gen.length ? hShelf('genres', 'Genres', 'Browse your library by genre', gen.map(x => hCatCard('genre', x)), true) : '') +
    (yrs.length ? hShelf('years', 'Years', 'Browse your library by release year', yrs.map(x => hCatCard('year', x)), true) : '') +
    remoteHomeHtml() +
    (pls.length ? hShelf('playlists', 'Your playlists', 'Playlists you made or imported', pls.map(hPlCard), true) : '');
}
function hShelf(id, title, sub, cards, all, empty) {
  if (!cards.length && !empty) return '';
  return '<section class="hshelf" data-shelf="' + id + '"><div class="hsh"><div class="grow"><h2>' + esc(title) + '</h2><small>' + esc(sub) + '</small></div>' +
    (cards.length && all ? '<span class="hall" role="button" tabindex="0" data-act="hall" data-id="' + id + '">See all</span>' : '') + '</div>' +
    (cards.length ? hRowHtml(cards) : '<p class="hempty">' + esc(empty) + '</p>') + '</section>';
}
function homeShelves() {
  const d = HOME.d, now = Date.now();
  if (!d) { loadHome(); return '<div class="hshelves"><section class="hshelf hsk"><div class="hsh"><div class="grow"><h2>Jump back in</h2><small>Pick up where you left off</small></div></div><div class="hrow">' + Array.from({ length: 8 }, () => '<div class="hc"><div class="art noart"></div><b>&nbsp;</b><span>&nbsp;</span></div>').join('') + '</div></section>' + hNewRows() + '</div>'; }
  // HWMP-111: Favorites / Genres / Years / Your playlists come from their own endpoints, so they still show when /library/home failed or has no Recently added
  if (d.failed || !(d.recent || []).length) return '<div class="hshelves"><p class="hempty">' + (d.failed ? 'Couldn’t load your library shelves. They’ll appear when the server answers.' : 'No music yet. Add a music folder in Settings › Library.') + '</p>' + hNewRows() + '</div>';
  const ex = (id, title, sub, list, t3) => hShelf(id, title, sub, (list || []).map(x => hCard(x.album, t3(x))), true);
  return '<div class="hshelves">' +
    hShelf('jump', 'Jump back in', 'Pick up where you left off', (d.jump || []).map(x => hCard(x.album, playedLabel(x.lastPlayed, now))), true, 'Albums you play show up here.') +
    ex('onRepeat', 'On repeat', 'Most-played albums you’ve listened to in the last 30 days', d.onRepeat, x => playsLabel(x.plays)) +
    hShelf('recent', 'Recently added', 'New in your library', (d.recent || []).map(x => x.album || x).map(a => hCard(a, addedLabel(a.addedAt, now), qualityOf(a)?.hires ? 'HI-RES' : null)), true) +
    ex('topRated', 'Top rated', 'Albums with your 4★ and 5★ songs', d.topRated, x => ratedLabel(x.plays)) +
    ex('rediscover', 'Rediscover', 'Songs you rated 4★ or more and haven’t played in 6 months', d.rediscover, x => lastPlayedLabel(x.lastPlayed, now)) +   // hidden when empty, like Top rated
    ex('stale', 'Haven’t heard in a while', 'Songs you played 3+ times but not in the last 3 months', d.stale, x => lastPlayedLabel(x.lastPlayed)) +
    hShelf('smart', 'Your smart playlists', 'Fill themselves from rules', (HOME.smart || []).map(hSmart), true) + hNewRows() + '</div>';
}
const HLISTS = { jump: ['Jump back in', d => d.jump], onRepeat: ['On repeat', d => d.onRepeat], topRated: ['Top rated', d => d.topRated], rediscover: ['Rediscover', d => d.rediscover], stale: ['Haven’t heard in a while', d => d.stale] };
// Dedicated remote Home sections. Loading is independent of the local shelves and never shows a placeholder.
const HREMOTE = { sections: [], at: 0, busy: false, again: false, started: false };
async function loadHomeRemote(force = false) {
  if (HREMOTE.busy) { if (force) HREMOTE.again = true; return; }
  if (!force && HREMOTE.started && Date.now() - HREMOTE.at < 20000) return;
  HREMOTE.busy = true; HREMOTE.started = true;
  let next = [];
  try { const r = await fetchJson('/remote/home', { timeout: 15000 }); next = visibleRemoteHome(r?.sections); } catch { next = []; }
  const changed = JSON.stringify(next) !== JSON.stringify(HREMOTE.sections);
  HREMOTE.sections = next; HREMOTE.at = Date.now(); HREMOTE.busy = false;
  if (changed && (S.route === 'home' || (S.route === 'library' && S.libList?.remote))) render();
  if (HREMOTE.again) {
    HREMOTE.again = false;
    if (S.route === 'home' || (S.route === 'library' && S.libList?.remote)) loadHomeRemote(true);
    else HREMOTE.started = false;
  }
}
function remoteHomeHtml() {
  if (!HREMOTE.started) queueMicrotask(() => { if (!HREMOTE.started) loadHomeRemote(); });
  return renderRemoteHome(HREMOTE.sections, { esc, I, cssUrl, fallback: ART_FB, hShelf, covers: HOME.cov, loaded: HOME.art, playedLabel, playsLabel, fmt });
}
function refreshHomeRemote() {
  if (S.route === 'home' || (S.route === 'library' && S.libList?.remote)) loadHomeRemote(true);
  else HREMOTE.started = false;
}
setInterval(() => { if (!document.hidden && (S.route === 'home' || (S.route === 'library' && S.libList?.remote))) loadHomeRemote(true); }, 30000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshHomeRemote(); });
addEventListener('offline', () => {
  if (!HREMOTE.sections.length) return;
  HREMOTE.sections = [];
  if (S.route === 'home' || (S.route === 'library' && S.libList?.remote)) render();
});
addEventListener('online', () => refreshHomeRemote());

function homeSeeAll(id) {
  if (String(id).startsWith('remote-')) {
    for (const s of visibleRemoteHome(HREMOTE.sections)) for (const sh of s.shelves) {
      if (id === 'remote-' + encodeURIComponent(s.id) + '-' + sh.key) {
        S.libTab = 'music'; S.libTool = null; S.libSearch = null; go('library');
        S.libList = { title: remoteHomeShelfInfo(s, sh.key)[0] + ' · ' + s.label, albums: [], remote: { sid: s.id, key: sh.key } };
        render(); return;
      }
    }
    return;
  }
  if (id === 'recent') { S.libTab = 'music'; S.libPill = 'recent'; lib5?.clearFilter?.(); go('library'); return; }
  if (id === 'recentradio') { S.libTab = 'radio'; go('library'); return; }   // HWMP-180: See all opens the Radio library
  if (id === 'smart' || id === 'playlists') { S.libTab = 'playlists'; go('library'); return; }
  if (id === 'favorites' || id === 'genres' || id === 'years') { S.libTab = 'music'; S.libTool = ''; S.libPill = { favorites: 'fav', genres: 'genres', years: 'years' }[id]; lib5?.clearFilter?.(); go('library'); return; }
  const h = HLISTS[id]; if (!h || !HOME.d) return;
  const albums = (h[1](HOME.d) || []).map(x => x.album);
  S.libTab = 'music'; go('library'); S.libList = { title: h[0], albums }; render();
}
// "See all" list: the shelf's albums as a normal Library album grid (play / queue / ••• work like any album tile).
function libListBody() {
  const L = S.libList;
  if (L.remote) {
    if (RM.open) return rmOpenBody();
    const s = visibleRemoteHome(HREMOTE.sections).find(x => x.id === L.remote.sid);
    const sh = s?.shelves.find(x => x.key === L.remote.key);
    const albums = sh ? sh.albums.map(a => ({ ...a, _sid: s.id, _label: s.label })) : [];
    return '<div class="lb5crumb"><span class="chip" role="button" tabindex="0" data-go="home">‹ Home</span><b>' + esc(L.title) + '</b>' +
      (albums.length ? '<span class="dim">' + albums.length + ' album' + (albums.length === 1 ? '' : 's') + '</span>' : '') + '</div>' +
      (albums.length ? rmAlbumGrid(albums, true) : '');
  }
  return '<div class="lb5crumb"><span class="chip" role="button" tabindex="0" data-go="home">‹ Home</span><b>' + esc(L.title) + '</b><span class="dim">' + L.albums.length + ' album' + (L.albums.length === 1 ? '' : 's') + '</span></div>' +
    (L.albums.length ? '<div class="agrid">' + L.albums.map(albumTile).join('') + '</div>' : '<div class="lb5empty">Nothing here yet.</div>');
}
// Premium Phase 3 (Dec 19 2026, Trevor): Home is dedicated to music suggestions. The zone cards, the "Your zones"
// title, "Edit zones" and the Scenes strip moved off Home; zones live on the Zones page (Scenes has its own page on desktop).
function pageHome() {
  return '<div class="hd"><div><div class="eyebrow">' + timeOfDay() + '</div><h1>Home</h1></div><div class="row" style="gap:12px"><span class="btn ghost" data-act="pauseall">' + I('pause', 15) + 'Pause all</span></div></div>' +
    homeShelves();
}

// ---------------- Premium 0.1.0: AirPlay session state + per-speaker Test sound
const aphOf = d => (S.aph || {})[d?.playerId || ''] || null;
const badOf = g => speakersOf(g).map(aphOf).find(h => h && h.state === 'error') || null;
// Premium 0.1.4: one dot per speaker. green = online, amber = offline and WavWiz keeps trying ("reconnecting"), gray = switched off / offline.
const myWebRoomId = () => { try { return localStorage.getItem('wavwiz.webRoom.id') || ''; } catch { return ''; } };
const isRemoteOnlyPhone = d => !!(d && d.isWeb && !d.connected && (d.remoteOnly || (myWebRoomId() && d.playerId === myWebRoomId() && localStorage.getItem('wavwiz.remoteOnly') === '1')));
const apsOf = d => (S.aps || {})[d?.playerId || ''] || null;
const spkState = d => { const a = apsOf(d); if (a) return a.status === 'reconnecting' ? 'wait' : a.status === 'offline' ? 'off' : 'ok'; if (isRemoteOnlyPhone(d)) return 'remote'; return d && d.connected === false && d.enabled !== false ? 'off' : 'ok'; };
const spkStateText = d => { const a = apsOf(d), st = spkState(d); return st === 'ok' ? 'Online' : st === 'remote' ? 'Remote' : st === 'wait' ? (d?.name || 'Speaker') + ' offline · reconnecting' + (a?.detail ? ' (' + a.detail + ')' : '') : (d?.name || 'Speaker') + ' offline'; };
const spkDot = d => '<span class="sdot ' + spkState(d) + '" title="' + esc(spkStateText(d)) + '" aria-label="' + esc(spkStateText(d)) + '"></span>';
const reconOf = g => speakersOf(g).filter(d => spkState(d) === 'wait');
const reconChip = g => { const r = reconOf(g); return r.length ? '<span class="chip amber" title="' + esc(r.map(spkStateText).join('\n')) + '"><span class="sdot wait"></span>' + esc(r.map(d => d.name).join(', ')) + ' offline · reconnecting</span>' : ''; };
async function reconnectNow(d) {
  if (!d?.playerId || !/^airplay:/.test(d.playerId)) return toast('Reconnect now works for AirPlay speakers.', true);
  try { await api('/airplay/reconnect', { method: 'POST', body: { key: d.playerId.slice(8) } }); toast(d.name + ': reconnecting…'); } catch (e) { toast(e.message, true); }
  setTimeout(() => refresh(), 1500); setTimeout(() => refresh(), 6000);
}
function playChip(g) {
  const rc = reconChip(g); if (rc) return rc;
  if (!isPlaying(g.now)) return '<span class="chip">Idle</span>';
  const bad = badOf(g); if (bad) return '<span class="chip aperr" title="' + esc(bad.detail || '') + '">No audio · ' + esc(bad.name) + '</span>';
  if (speakersOf(g).map(aphOf).some(h => h && h.state === 'connecting')) return '<span class="chip">Connecting…</span>';
  return '<span class="chip teal"><span class="dot"></span>Playing</span>';
}
function spkChip(d, g) {
  const h = aphOf(d), st = spkState(d);
  if (st === 'remote') return '<span class="chip teal">Remote</span>';
  if (st === 'wait') return '<span class="chip amber" title="' + esc(spkStateText(d)) + '">Reconnecting…</span>';
  if (st === 'off') return '<span class="chip">Offline</span>';
  if (h?.state === 'error') return '<span class="chip aperr" title="' + esc(h.detail || '') + '">No audio</span>';
  if (h?.state === 'connecting') return '<span class="chip">Connecting…</span>';
  return isPlaying(g.now) ? '<span class="chip teal"><span class="dot"></span>Playing</span>' : '<span class="chip">Idle</span>';
}
const spkErr = d => { const h = aphOf(d); return h?.state === 'error' ? '<div class="aperr-t">' + esc(h.detail || 'No audio') + '</div>' : ''; };
const spkTest = d => '<span class="spt" role="button" tabindex="0" data-act="spktest" data-dev="' + esc(d.id) + '" title="Play a short chime on ' + esc(d.name) + '" aria-label="Test sound">' + I('play', 14).replace('class="i"', 'class="i spt-ic"') + '<span class="spt-t">Test sound</span></span>';
async function testSpeaker(d) {
  try { await api('/zones/' + d.id + '/test-sound', { method: 'POST', body: {} }); }
  catch (e) { toast(d.name + ': ' + (e.message || 'test sound failed'), true); return; }
  if (!/^airplay:/.test(d.playerId || '')) { toast('Test sound sent to ' + d.name + '. Did you hear the chime?'); return; }
  toast('Test sound sent to ' + d.name + '. Checking the AirPlay session…');
  await new Promise(r => setTimeout(r, 3500));
  const h = ((await safe('/airplay/health')) || []).find(x => x.playerId === d.playerId);
  S.aph = { ...(S.aph || {}), ...(h ? { [h.playerId]: h } : {}) }; render();
  if (!h) toast(d.name + ' is not connected. Remove it and add it again.', true);
  else if (h.state === 'ok') toast(d.name + ': AirPlay session OK (timing + keep-alive confirmed). Did you hear the chime?');
  else if (h.state === 'connecting') toast(d.name + ': still connecting. Press Test sound again in a few seconds.');
  else toast(h.detail || (d.name + ': no audio'), true);
}
// ---------------- Zones & speakers (edit mode)
// speaker connection + Reference, from the real /zones fields: output kind, browser/AirPlay/Cast/DLNA players, and the speaker's own reference flag
const outOf = d => (d.outputs || []).find(o => o.active) || (d.outputs || []).find(o => o.deviceId === d.chosenDeviceId) || (d.outputs || [])[0] || null;
function connOf(d, phone) {   // HWMP-107: the selected output (HDMI, Optical, Analog, USB...), AirPlay 2 / AirPlay 1, Cast, DLNA, Browser
  return speakerOutputLabel(d, phone, aphOf(d)?.kind);
}
const spkDetail = (d, phone) => [connOf(d, phone), d.reference ? 'Reference' : ''].filter(Boolean).join(' · ');
const spkIcon = d => /^(airplay|cast):/.test(d.playerId || '') ? 'cast' : /^dlna:/.test(d.playerId || '') || d.externalState != null ? 'wifi' : 'speaker';
// "Whole zone" summary: L + R for a left/right pair (channels, else names ending in L and R), else the speaker count
function wholeOf(sp) {
  if (sp.length === 2) { const ch = sp.map(d => d.channel), nm = sp.map(d => (d.name || '').trim());
    if ((ch.includes('left') && ch.includes('right')) || (nm.some(n => / L$/.test(n)) && nm.some(n => / R$/.test(n)))) return 'L + R'; }
  return sp.length + ' device' + (sp.length === 1 ? '' : 's');
}
const isRef = (d, g) => !!d.reference || d.id === g.referenceId;
// HWMP-103 (Dec 20 2026, Trevor: "the zone cards all are different sizes. They should also display what's playing also with art ... like the old
// cards changed colors with the album art"): every Zone card is the same height (header, one now-playing row, one speaker-chip line, volume at the
// bottom). The now-playing row comes from the QUEUE the zone's speakers are checked onto (queue-first: "default", "q:<id>", "jukebox"), read from
// /stream?zoneId=<queue id>, never from the old per-zone group (g.now), which no longer carries the music. Playing cards get a blurred, saturated
// copy of the album art behind a dark scrim, like the zone overview card.
async function loadZoneNows() {
  if (S.route !== 'zones' && !(S.route === 'queue' && S.qView == null)) return;   // HWMP-123: queue cards show each queue's album art too   // HWMP-115: also while a Zone detail is open (its background and Now playing pill need the queue's album art)
  // HWMP-122: also load queues that only some speakers of a split zone are on, so the majority queue's track can be shown.
  const ids = S.route === 'queue' ? (S.qstate?.queues || []).map(q => q.id) : [...new Set([...(S.qstate?.zones || []).map(z => z.queueId), ...(S.qstate?.speakers || []).map(x => x.queueId)].filter(Boolean))];
  if (!ids.length) { S.qNow = {}; return; }
  const res = await Promise.all(ids.map(id => safe('/stream?zoneId=' + encodeURIComponent(id))));
  const m = { ...(S.qNow || {}) }; ids.forEach((id, i) => { if (res[i]?.now) m[id] = res[i].now; }); S.qNow = m;
}
// what a zone plays: { q, n, title, has, playing } or null when none of its speakers is on a queue
function zoneQueueNow(g) {
  const zi = (S.qstate?.zones || []).find(z => String(z.id) === String(g.id));
  // HWMP-122: when the zone's speakers are split across queues, follow the primary (majority) queue.
  const split = zoneQueueSplit(g, S);
  const qid = (split.split && split.primary) ? split.primary : zi?.queueId;
  if (!qid) return null;
  const q = (S.qstate?.queues || []).find(x => String(x.id) === String(qid)) || { id: qid, name: String(qid) === String(zi?.queueId) ? zi?.queueName : '' };
  const n = S.qNow?.[qid] || null;
  const title = n ? (isRadio(n.item) ? (n.liveSong || n.liveTitle || n.item?.title || '') : (n.item?.title || n.liveSong || n.liveTitle || '')) : (q.nowTitle || '');
  const playing = n ? n.state === 'playing' : !!q.playing;
  return { q, n, title, has: !!title, playing };
}
function zoneNowRow(g, phone) {
  const z = zoneQueueNow(g);
  if (!z || !z.has) {
    const why = z ? esc(z.q.name || 'Queue') + ' · nothing loaded' : 'Idle · not on a queue';
    return '<div class="zq-now idle"><div class="zq-art ph">' + I('music', phone ? 18 : 20) + '</div><div class="zq-tx"><b>Nothing playing</b><small>' + why + '</small></div></div>';
  }
  const n = z.n, it = n?.item;
  const artist = n ? nowArtist(n) : (z.q.nowArtist || '');
  const gen = ' data-gk="album" data-gn="' + esc(it?.album || z.title) + '" data-ga="' + esc(artist) + '"';
  const cover = n ? artOf(n) : ART_FB;
  const tag = z.playing ? '' : '<i class="zq-paused">Paused</i>';
  return '<div class="zq-now' + (z.playing ? ' live' : '') + '"><div class="zq-art"' + gen + ' style="--cover:' + cover + '"></div><div class="zq-tx"><b>' + esc(z.title) + tag + '</b><small>' + esc(artist || z.q.name || '') + '</small></div></div>';
}
function zoneArtBg(g) {
  const z = zoneQueueNow(g); if (!z || !z.has) return '';
  const it = z.n?.item, artist = z.n ? (it?.artist || z.n.liveArtist || '') : (z.q.nowArtist || '');
  return '<div class="zq-bg" aria-hidden="true" data-gk="album" data-gn="' + esc(it?.album || z.title) + '" data-ga="' + esc(artist) + '" style="--cover:' + (z.n ? artOf(z.n) : ART_FB) + '"></div><div class="zq-veil" aria-hidden="true"></div>';
}
const zoneLit = g => { const z = zoneQueueNow(g); return !!(z && z.has); };
// HWMP-115: what the Zone detail Now playing pill shows for this zone (null when nothing is loaded on its queue).
function zoneNowInfo(g) {
  const z = zoneQueueNow(g); if (!z || !z.has) return null;
  const n = z.n, it = n?.item;
  const artist = n ? nowArtist(n) : (z.q.nowArtist || '');
  return { qid: z.q.id, qname: z.q.name || '', splitNote: zoneSplitNoteHtml(zoneQueueSplit(g, S)), title: z.title, artist, album: it?.album || '', cover: n ? artOf(n) : ART_FB, playing: !!z.playing };
}
// HWMP-115: full-bleed playing album-art wash behind the whole desktop right pane (<main>), edge to edge.
function zoneMainBg(g) {
  const bg = zoneArtBg(g); if (!bg) return '';
  return bg.replace('class="zq-bg"', 'class="zq-bg zd-fullbg"').replace('class="zq-veil"', 'class="zq-veil zd-fullveil"');
}
const anyQueuePlaying = () => (S.qstate?.queues || []).some(q => q.playing);
function pausePlayAllBtn(sm) {
  const playing = anyQueuePlaying();
  const canPlay = !playing && ((S.pausedAllIds && S.pausedAllIds.length > 0) || (S.qstate?.queues || []).some(q => q.state === 'paused'));
  if (canPlay) return '<span class="btn ' + (sm ? 'sm ' : '') + 'pri" data-act="playall">' + I('play', sm ? 13 : 14) + 'Play all</span>';
  return '<span class="btn ' + (sm ? 'sm ' : '') + 'ghost" data-act="pauseall">' + I('pause', sm ? 13 : 14) + 'Pause all</span>';
}
function zoneLockPillsHtml(zi) {
  if (!zi.zoneLock) return '';
  return '<div class="zq-locks"><span class="sc-chip lock-chip">' + lockSvg(11) + '<span>Locked</span></span></div>';
}
function unassignedSpeakersHtml(phone) {
  const inZone = new Set(S.groups.flatMap(g => g.deviceIds || []));
  const unas = S.devices.filter(d => !inZone.has(d.id));
  if (!unas.length) return '';
  const rows = unas.map(d => {
    const st = spkState(d);
    return '<div class="unas-row' + (st === 'ok' || st === 'remote' ? '' : ' offl') + '" data-dev="' + esc(d.id) + '">' +
      '<div class="unas-l">' + spkDot(d) + '<div class="unas-tx"><b>' + esc(d.name) + '</b><small>' + esc(speakerOutputLabel(d, phone, S.apHealthByPlayer?.[d.playerId])) + (st === 'off' ? ' · offline' : st === 'wait' ? ' · reconnecting' : '') + '</small></div></div>' +
      '<div class="unas-r"><button type="button" class="btn sm ghost" data-act="assignunassigned" data-did="' + d.id + '">' + I('plus', 13) + 'Add to zone</button>' +
      '<button type="button" class="ibtn sm" data-act="spkmenu" data-dev="' + esc(d.id) + '" title="Speaker options">' + I('dots', 15) + '</button></div></div>';
  }).join('');
  return '<section class="card zq-unas"><div class="zq-unas-h"><div><div class="eyebrow">Unassigned</div><h3>Unassigned speakers</h3></div>' +
    '<button type="button" class="btn sm ghost" data-act="addspk">' + I('plus', 14) + 'Add a device</button></div>' +
    '<div class="zq-unas-list">' + rows + '</div></section>';
}
function pageZones() {
  if (S.zoneEdit) return pageZonesEdit();
  const remote = localStorage.getItem('wavwiz.remoteOnly') === '1';
  const total = (S.devices || []).length;
  const online = (S.devices || []).filter(d => d.connected).length;
  return '<div class="hd"><div><div class="eyebrow">Devices</div><h1>Devices</h1><div class="dim spg-sub">' + online + ' online · ' + total + ' total</div></div><div class="row zq-hd-acts" style="gap:10px;flex-wrap:wrap">' +
    (player5?.isPlayerApp?.() ? '' : '<div class="glass dev zq-dev"><span class="dot"></span><span>This device:</span><div class="seg"><span class="' + (remote ? '' : 'on') + '" data-act="remote" data-v="0">Plays audio</span><span class="' + (remote ? 'on' : '') + '" data-act="remote" data-v="1">Control only</span></div></div>') +
    '<button type="button" class="btn pri" data-act="addspk">' + I('plus', 14) + 'Add a device</button>' +
    '<button type="button" class="btn ghost" data-act="newzone">' + I('plus', 14) + 'New zone</button>' +
    '</div></div>' +
    speakersGroupedHtml(S, I, { isPhone: false, canTalk: canTalk() });
}
function pageZonesEdit() {
  const inZone = new Set(S.groups.flatMap(g => g.deviceIds || []));
  const spk = d => '<div class="spk' + (spkState(d) === 'ok' || spkState(d) === 'remote' ? '' : ' offl') + '" draggable="true" data-dev="' + esc(d.id) + '"><span class="gr">' + I('grip', 16) + '</span><span class="ic">' + I(spkIcon(d), 18) + '</span>' + spkDot(d) + esc(d.name) + '<small>' + esc(spkDetail(d, false)) + (spkState(d) === 'remote' ? ' · Remote' : spkState(d) === 'wait' ? ' · reconnecting' : spkState(d) === 'off' ? ' · offline' : '') + '</small>' + spkTest(d) + '</div>';
  const remote = localStorage.getItem('wavwiz.remoteOnly') === '1';   // Dec 13 2026: same rule as the phone - plays only when switched to Plays audio
  return '<div class="hd"><div><div class="eyebrow">Edit mode</div><h1>Zones</h1></div><div class="row" style="gap:12px"><div class="glass dev"><span class="dot"></span><span>This device: <b>' + esc(S.auth?.machineName || 'This PC') + '</b></span><div class="seg"><span class="' + (remote ? '' : 'on') + '" data-act="remote" data-v="0">Plays audio</span><span class="' + (remote ? 'on' : '') + '" data-act="remote" data-v="1">Control only</span></div></div><span class="btn pri" data-act="zoneedit">Done</span></div></div>' +
    '<div class="grid">' + S.groups.map(g => '<div class="rm" data-zone="' + g.id + '" data-zid="' + g.id + '"><div class="h"><span class="gr zgrip" role="button" aria-label="Drag to reorder ' + esc(g.name) + '" title="Drag to reorder zones">' + I('grip', 18) + '</span><h3>' + esc(g.name) + '</h3>' + (canTalk() ? '<span class="zmic" title="Hold to talk to this zone" data-act="talk" data-target="' + g.id + '">' + I('mic', 15) + '</span>' : '') +
      gchip(g, true) + '</div>' + speakersOf(g).map(spk).join('') +
      '</div>').join('') +
    '<div class="add" data-act="newzone"><div class="ibtn">' + I('plus', 22) + '</div>New zone</div></div>' +
    '<div class="glass tray" data-zone="0"><div class="row" style="justify-content:space-between"><div><div class="lbl">Not in a zone · silent</div></div><span class="btn sm" data-act="addspk">' + I('plus', 14) + 'Add a device</span></div><div class="row">' + S.devices.filter(d => !inZone.has(d.id)).map(spk).join('') + '</div></div>';
}
// 0.1.9: Zone detail shows the speaker settings (EQ, tone, balance, trim, delay, output) in the main window once a speaker is picked.
function desktopZoneDetailView(g) {
  const sel = selSpk(g) || (S.openSpk != null ? S.devices.find(d => String(d.id) === String(S.openSpk)) : null);
  if (sel && zone5) {
    const gEff = g || { id: 0, name: 'Devices', deviceIds: [sel.id] };
    zone5.load(gEff);
    return '<div class="zd-wrap zd-spk"><div class="ph"><div><button type="button" class="back-lnk" data-act="backspeakers">‹ Devices</button><h1>' + esc(sel.name) + '</h1></div></div>' +
      '<div class="r5 zd-spksettings">' + zone5.right(gEff) + '</div></div>';
  }
  // The old Zone detail page (desktopZoneDetailHtml) was removed Dec 23 2026 (Trevor, t3871u); a zone open with no speaker shows the Speakers page.
  return pageZones();
}
// ---------------- Zone panel (overlay over Home)
// Dec 13 2026 (Trevor): Max volume was a static grey track with a fake lock (g.cap never existed). It is now a real control: the zone's cap is the lowest
// per-speaker cap (PUT /zones/{id}/volcap, admin only, same setting as zone5 Output > Speaker > Max volume); the lock toggles volLocked.
// Dec 21 2026: an ungrouped speaker opens with no zone (g null) - no zone means no zone speaker is selected (the open speaker comes from S.openSpk).
const selSpk = g => { const id = zone5 && zone5.Z.spk; if (!g || id == null) return null; return speakersOf(g).find(d => String(d.id) === String(id)) || null; };   // null = Whole zone
// Premium 0.1.4: the zone has its own max volume (PUT /groups/{id}/volcap) next to each speaker's (PUT /zones/{id}/volcap); the zone cap limits the zone slider; a speaker's max is its own 100 % and scales that speaker (server).
const capInfo = (g, d) => d ? { cap: Math.round(d.volCap ?? 100), locked: !!d.volLocked } : { cap: Math.round(g.volCap ?? 100), locked: !!g.volLocked };
const effCap = d => d && d.volLocked && d.volCap != null ? d.volCap : 100;
/** the highest the zone slider may go: the ZONE's own cap. Dec 15 2026 (Trevor): a speaker's Max volume is that speaker's own 100 %, it scales the speaker's output and never limits, averages or chalks the zone slider. */
const zoneCeil = g => g.volLocked && g.volCap != null ? Math.floor(g.volCap) : 100;
const capCtl = (g, d) => { const { cap, locked } = capInfo(g, d), who = d ? esc(d.name) : 'zone', act = d ? 'dcap' : 'gcap', id = d ? d.id : g.id;
  return '<div class="capctl"><div class="l">Max volume · ' + who + ' <span class="caplk' + (locked ? ' on' : '') + '" role="button" tabindex="0" data-act="caplock" data-kind="' + (d ? 'd' : 'g') + '" data-id="' + esc(id) + '" title="' + (locked ? 'Locked: nothing can go above this. Click to unlock.' : 'Not locked. Click to lock the max volume.') + '">' + I('lock', 12) + ' ' + cap + '%</span></div><div class="track' + (locked ? '' : ' unlocked') + '" data-act="' + act + '" data-id="' + esc(id) + '" role="slider" tabindex="0" aria-label="Max volume" aria-valuemin="10" aria-valuemax="100" aria-valuenow="' + cap + '"><i style="width:' + cap + '%"></i><b style="left:' + cap + '%"></b></div>' + (d ? '' : '<div class="dim capnote">Each speaker\'s max is its 100%.</div>') + '</div>'; };
async function setCap(kind, id, cap, locked, at) {
  if (role() !== 'admin') return needAdmin(at, 'Only an administrator can change the max volume.', () => setCap(kind, id, cap, locked, at));
  cap = Math.max(10, Math.min(100, Math.round(cap)));
  try { await api((kind === 'd' ? '/zones/' : '/groups/') + id + '/volcap', { method: 'PUT', body: { cap, locked } }); toast(locked ? 'Max volume locked at ' + cap + '%' : 'Max volume ' + cap + '% (not locked)'); }
  catch (e) { toast(e.message, true); }
  await refresh();
}
/** "Speakers in this zone": Whole zone and the speakers are ONE exclusive choice. The whole row is the tap target; only the Test sound pill is its own button. */
function sppHtml(g, phone) {
  const sp = speakersOf(g), sel = selSpk(g), sz = phone ? 17 : 16;
  return '<div class="spp" role="listbox" aria-label="Speakers in this zone">' +
    '<div role="option" tabindex="0" class="' + (sel ? '' : 'on') + '" aria-selected="' + !sel + '" data-act="spkwhole" data-id="' + g.id + '">' + I('rooms', sz) + 'Whole zone<small>' + wholeOf(sp) + '</small></div>' +
    sp.map(d => '<div role="option" tabindex="0" class="' + (sel && String(sel.id) === String(d.id) ? 'on' : '') + '" aria-selected="' + !!(sel && String(sel.id) === String(d.id)) + '" data-act="spkset" data-dev="' + esc(d.id) + '" data-id="' + g.id + '">' + spkDot(d) + I('speaker', sz) + '<span class="spn">' + esc(d.name) + '</span>' + (isRef(d, g) ? '<small>Reference</small>' : '') + spkTest(d) + '</div>').join('') + '</div>';
}
// ---------------- Whole-zone overview (Dec 15 2026, Trevor: the right side of an opened zone was an empty panel with one note).
// Desktop only. Now playing for the zone, a card per speaker (own volume capped at min(zone cap, speaker cap), Test sound, Sound settings) and the zone's Up next.
// Clicking a card (or Sound settings) selects that speaker exactly like its row in the left list; right-click opens the speaker menu.
const zoneCap = g => g.volLocked && g.volCap != null ? g.volCap : 100;
const spkCeil = (d, g) => Math.round(effCap(d) * (g ? zoneCap(g) : 100) / 100);   // a speaker's output ceiling = its own max x the zone cap
const zspkIcon = d => { const i = spkIcon(d); return i === 'speaker' && !d.isWeb && /usb|wasapi|asio|pc/i.test(d.outputs?.[0]?.kind || '') ? 'chip' : i; };
function zoneNowCard(g) {
  const n = g.now || {}, has = !!(n.title || n.liveTitle || n.item?.title), cur = String(curGroup()?.id) === String(g.id), playing = isPlaying(n);
  if (!has) return '<section class="zov-now idle glass"><div class="zbg" ' + zoneGen(g).trim() + ' style="--cover:' + artOf(null) + '"></div><div class="zveil"></div>' +
    '<div class="art" ' + zoneGen(g).trim() + ' style="--cover:' + artOf(null) + '"></div><div class="zi"><div class="eyebrow">Idle</div><h3>Nothing playing in ' + esc(g.name) + '</h3><p>Pick something from your Library to start this zone.</p>' +
    '<div class="row" style="gap:10px;margin-top:14px"><span class="btn sm pri" role="button" tabindex="0" data-go="library">' + I('library', 15) + 'Open Library</span></div></div></section>';
  const pos = cur ? livePos() : (n.positionMs || 0), pct = n.durationMs ? Math.max(0, Math.min(100, pos / n.durationMs * 100)) : 0, gen = ' data-gk="album" data-gn="' + esc(n.album || n.title || n.liveTitle || '') + '" data-ga="' + esc(n.artist || '') + '"';
  return '<section class="zov-now glass"><div class="zbg"' + gen + ' style="--cover:' + artOf(n) + '"></div><div class="zveil"></div><div class="art"' + gen + ' style="--cover:' + artOf(n) + '"></div>' +
    '<div class="zi"><div class="eyebrow">' + (playing ? 'Now playing' : 'Paused') + '</div><h3>' + esc(n.title || n.liveTitle || n.item?.title || '') + '</h3><p>' + esc([n.artist || n.liveArtist, n.album].filter(Boolean).join(' · ')) + '</p>' +
    '<div class="zprog"><span>' + fmt(pos) + '</span><div class="zpb"><i style="width:' + pct + '%"></i></div><span>' + (n.durationMs ? fmt(n.durationMs) : 'Live') + '</span></div>' +
    '<div class="ztr"><span class="ib" role="button" tabindex="0" aria-label="Previous" data-act="zprev" data-id="' + g.id + '">' + I('prev', 20) + '</span><span class="big" role="button" tabindex="0" aria-label="' + (playing ? 'Pause' : 'Play') + '" data-act="zpp" data-id="' + g.id + '">' + I(playing ? 'pause' : 'play', 22) + '</span><span class="ib" role="button" tabindex="0" aria-label="Next" data-act="znext" data-id="' + g.id + '">' + I('next', 20) + '</span></div></div></section>';
}
function zoneSpkCard(d, g) {
  const st = spkState(d), cap = spkCeil(d, g), vol = Math.round(d.volume || 0), air = /^airplay:/.test(d.playerId || '');
  const off = st === 'ok' ? '' : '<div class="zoff"><span class="chip amber"><span class="sdot ' + (st === 'wait' ? 'wait' : 'off') + '"></span>Offline' + (st === 'wait' ? ' · reconnecting' : '') + '</span>' + (air ? '<span class="btn sm ghost" role="button" tabindex="0" data-act="spkrecon" data-dev="' + esc(d.id) + '">Reconnect now</span>' : '') + '</div>';
  return '<div class="zsc glass' + (st === 'ok' ? '' : ' offl') + '" role="button" tabindex="0" aria-label="Sound settings for ' + esc(d.name) + '" data-act="spkset" data-dev="' + esc(d.id) + '" data-id="' + g.id + '">' +
    '<div class="zh"><span class="ic">' + I(zspkIcon(d), 20) + '</span><div class="grow"><b>' + esc(d.name) + '</b><small>' + esc(spkDetail(d, false) || 'Speaker') + '</small></div>' + spkDot(d) + '</div>' + off +
    '<div class="zsv"><span class="vi">' + I('vol', 16) + '</span><div data-act="svol" data-id="' + esc(d.id) + '" data-g="' + g.id + '" role="slider" tabindex="0" aria-label="Volume · ' + esc(d.name) + '" aria-valuemin="0" aria-valuemax="' + cap + '" aria-valuenow="' + vol + '">' + track(vol) + '</div><span>' + vol + '</span></div>' +
    '<div class="zft"><span class="btn sm ghost" role="button" tabindex="0" data-act="spktest" data-dev="' + esc(d.id) + '">' + I('sound', 14) + 'Test sound</span><span class="btn sm zgo" role="button" tabindex="0" data-act="spkset" data-dev="' + esc(d.id) + '" data-id="' + g.id + '">Sound settings ›</span></div></div>';
}
function zoneUpNext(g) {
  const isCur = String(curGroup()?.id) === String(g.id), q = isCur ? S.queue : [], idx = S.qIndex || 0, up = isCur ? upOrder(idx + 1, q.length) : [];
  const head = '<div class="zsh"><h4>Up next' + (up.length ? ' <small>' + up.length + (up.length === 1 ? ' song' : ' songs') + '</small>' : '') + '</h4>' + (up.length ? '<span class="btn sm ghost" role="button" tabindex="0" data-act="zqall" data-id="' + g.id + '">See all ' + I('right', 13) + '</span>' : '') + '</div>';
  if (!up.length) return '<section class="zov-q">' + head + '<div class="zqe">Queue is empty</div></section>';
  return '<section class="zov-q">' + head + '<div class="zql glass">' + up.slice(0, 8).map((i, k) => { const x = q[i] || {};
    return '<div class="zq"><span class="n">' + (k + 1) + '</span><div class="art" data-gk="album" data-gn="' + esc(x.album || x.title || '') + '" data-ga="' + esc(x.artist || '') + '" style="--cover:' + artItem(x) + '"></div><div class="grow"><b>' + esc(x.title || '') + '</b><small>' + esc(x.artist || '') + '</small></div><small class="t">' + (x.durationMs ? fmt(x.durationMs) : '') + '</small></div>'; }).join('') + '</div></section>';
}
function zoneOverview(g) {
  const sp = speakersOf(g);
  return '<div class="zov">' + zoneNowCard(g) +
    '<section><div class="zsh"><h4>Speakers <small>' + sp.length + '</small></h4></div><p class="zcap">Pick a speaker to set its sound, timing and output.</p>' +
    (sp.length ? '<div class="zsg">' + sp.map(d => zoneSpkCard(d, g)).join('') + '</div>' : '<div class="zqe">No speaker in this zone. Add one in Zones &amp; speakers.</div>') + '</section>' + zoneUpNext(g) + '</div>';
}
function zonePanel(g) {
  const n = g.now || {}, sp = speakersOf(g), sel = selSpk(g);
  if (sel) zone5?.load(g);
  return '<div class="scrim" data-act="closezone"></div><div class="sh"><div class="lc"><div class="bg" data-gk="album" data-gn="' + esc(n.album || n.title || n.liveTitle || '') + '" data-ga="' + esc(n.artist || '') + '" style="--cover:' + artOf(n) + '"></div><div class="vv"></div>' +
    '<div class="row" style="justify-content:space-between"><span class="eyebrow">Zone</span><span class="ibtn plain" style="width:34px;height:34px" data-act="closezone">' + I('x') + '</span></div><h2>' + esc(g.name) + '</h2>' +
    '<div class="row" style="gap:8px;margin-top:10px">' + playChip(g) + gchip(g, false) + '</div>' +
    (canTalk() ? '<div class="talk" data-act="talk" data-target="' + g.id + '"><span class="micb">' + I('mic', 20) + '</span><div class="grow"><b>' + (isPhone() ? 'Tap to talk to ' : 'Hold to talk to ') + esc(g.name) + '</b><small>' + (isPhone() ? 'Tap again to send · chime, then music turns down' : 'Release to send · chime, then music turns down') + '</small></div></div>' : '') +
    sppHtml(g, false) +
    '<div class="fr"><div><div class="l">Volume <span>' + Math.round(g.volume || 0) + '</span></div><div data-act="gvol" data-id="' + g.id + '">' + track(Math.round(g.volume || 0)) + '</div></div>' +
    capCtl(g, sel) +
    '<div class="row" style="gap:10px"><span class="btn sm" data-act="mute" data-id="' + g.id + '">' + I('vol', 14) + (g.muted ? 'Unmute' : 'Mute') + '</span><span class="btn sm" data-act="testsound" data-id="' + g.id + '">Test sound</span></div>' +
    (sel ? '<div><div class="l">Profile · ' + esc(sel.name) + '</div><div class="glass" style="padding:10px 14px;border-radius:14px;font-size:13.5px;display:flex;justify-content:space-between" role="button" tabindex="0" data-act="profiles" data-id="' + g.id + '" data-dev="' + esc(sel.id) + '">Choose a profile ' + I('down', 15) + '</div></div>' +
    '<div class="row" style="gap:12px"><div class="grow"><div class="l" style="margin:0">Direct (no processing)</div><div class="dim" style="font-size:11.5px">Skips EQ, tone, loudness, limiter</div></div><div class="sw' + (zone5?.Z.cur?.direct ? ' on' : '') + '" role="switch" tabindex="0" data-z5="direct"></div></div>' : '') + '</div></div>' +
    '<div class="rc r5' + (zone5 && !sel ? ' zovw' : '') + '">' + (zone5 ? (sel ? zone5.right(g) : zoneOverview(g)) : '') + '</div></div>';
}
// ---------------- Library
function libHead(extra, src) { return '<div class="lib-stick">' + libHeadInner(extra, src) + '</div>'; }
function libHeadInner(extra, src) {
  const songs = S.albums.reduce((a, x) => a + (x.tracks || 0), 0);
  const tabs = [['music', 'music', 'Music'], ['playlists', 'list', 'Playlists'], ['radio', 'radio', 'Radio'], ['inputs', 'sound', 'Inputs']];
  return '<div class="ph"><div><div class="eyebrow">Your music · ' + songs.toLocaleString('en-US') + ' songs</div><h1>Library</h1></div><div class="row libhrow" style="gap:10px">' + (src ? srcDropDesktop() : '') + srchPill('Songs, albums, artists') + '</div></div>' +
    '<div class="top2"><div class="tabs2">' + tabs.map(([k, i, l]) => '<span class="' + (S.libTab === k ? 'on' : '') + '" data-lib="' + k + '">' + I(i) + l + '</span>').join('') + '</div><span class="ibtn libtools5" data-act="libtools" role="button" tabindex="0" aria-label="Library tools" title="Library tools">' + I('sliders') + '</span>' + extra + '</div>';
}
const PILLS = [['artists', 'Artists'], ['albums', 'Albums'], ['genres', 'Genres'], ['years', 'Years'], ['recent', 'Recently added'], ['folders', 'Folders'], ['fav', I('heart', 13) + ' Favorites']];
// Album tile (desktop and phone Library grids, lib5.js)
// Dec 15 2026 (Trevor): album tiles say how many songs they hold. The artist can shorten with an ellipsis, but the " · 2011 · 14 songs" tail never does.
const songsLabel = n => n == null || n === '' || isNaN(+n) ? '' : (+n).toLocaleString('en-US') + ' song' + (+n === 1 ? '' : 's');
const albSub = (artist, year, n, extra = '') => { const tail = [year || null, songsLabel(n) || null].filter(Boolean).join(' · ');
  return '<span class="sub"><i class="sa">' + esc(artist || '') + '</i>' + (tail || extra ? '<i class="sn">' + (tail ? ' · ' + tail : '') + extra + '</i>' : '') + '</span>'; };
function albumTile(a) { return '<div class="al" role="button" tabindex="0" data-artist="' + esc(a.artist) + '" data-album="' + esc(a.album) + '"><div class="art' + (a.artTrackId ? '' : ' noart') + '" data-gk="album" data-gn="' + esc(a.album) + '" data-ga="' + esc(a.artist) + '" style="--cover:' + albumArt(a) + '"><div class="ov"><div class="tinyp" role="button" tabindex="0" aria-label="Play" data-act="playalbum">' + I('play') + '</div><div class="mb"><span role="button" tabindex="0" aria-label="Add to queue" data-act="queuealbum" title="Add to queue">' + I('plus', 16) + '</span><span role="button" tabindex="0" aria-label="Favorite" data-act="fav" title="Favorite">' + I('heart', 16) + '</span><span role="button" tabindex="0" aria-label="More" data-act="almenu" title="More">' + I('dots', 16) + '</span></div></div></div><b>' + esc(a.album) + '</b>' + albSub(a.artist, a.year, a.tracks) + '</div>'; }
// Dec 13 2026 (Trevor): remote libraries (Subsonic / Navidrome) in the Premium Library. 0.8.4 shows them under Library > Remote
// (/remote/servers, /remote/{sid}/albums|artists|album|artist|search); Premium never called those, its Source chips were decoration only.
const RM = { servers: null, loading: false, sid: 'all', pill: 'albums', data: {}, open: null, err: {} };
async function rmServers() {
  if (RM.loading || RM.servers) return; RM.loading = true;
  try { const r = await api('/remote/servers'); RM.servers = r?.servers || []; } catch { RM.servers = []; }
  RM.loading = false; render();
}
async function rmLoad(key, urls) {
  if (RM.data[key] || RM.busyKey === key) return; RM.busyKey = key;
  const out = [];
  for (const [sid, url, label] of urls) { try { const r = await api(url); const rows = Array.isArray(r) ? r : []; rows.forEach(x => out.push({ ...x, _sid: sid, _label: label })); } catch (e) { RM.err[sid] = e.message; } }
  RM.data[key] = out; RM.busyKey = null; render();
}
const rmTargets = () => (RM.servers || []).filter(s => RM.sid === 'all' || s.id === RM.sid);
const rmArt = u => u ? "url('" + String(u).replace(/'/g, '%27') + "')" : ART_FB;   // a missing remote cover falls through to the placeholder underneath   // Dec 14 2026: a remote cover that is missing (204) falls through to the emblem instead of a blank tile
function rmChips() {
  if (!RM.servers) rmServers();
  const n = RM.servers?.length || 0, sel = srcSel();
  const chip = (k, label) => '<span class="chip sc2 srcpick' + (sel[k] ? ' teal on' : '') + '" role="button" tabindex="0" aria-pressed="' + !!sel[k] + '" data-act="libsrc" data-v="' + k + '">' + (sel[k] ? I('check', 13) + ' ' : '') + label + '</span>';
  return chip('local', 'Local') + chip('remote', 'Remote' + (n ? ' · ' + n : ''));
}
// Dec 15 2026 (Trevor, iPhone): the phone Source row is one chip showing the current source with a caret ("Local ▾" / "Remote · 1 ▾" / "All ▾"); it opens a
// bottom sheet (a .pm-sheet, so swipe / backdrop / Back dismiss come from sheets5.js) with the three choices the app already has: Local, Remote, Local + Remote.
// Same state as the desktop chips (srcSel / wwp.libSources); the desktop keeps its Local / Remote chips.
const srcName = (sel, n) => sel.local && sel.remote ? 'All' : sel.remote ? 'Remote' + (n ? ' · ' + n : '') : 'Local';
function srcDrop() {
  if (!RM.servers) rmServers();
  const lab = srcName(srcSel(), RM.servers?.length || 0);
  return '<span class="chip sc2 srcdrop teal on" role="button" tabindex="0" aria-haspopup="dialog" aria-label="Source: ' + esc(lab) + '" data-act="libsrcsheet"><span class="sl5">' + esc(lab) + '</span>' + I('down', 13) + '</span>';
}
function srcSheet() {
  const n = RM.servers?.length || 0, sel = srcSel(), cur = sel.local && sel.remote ? 'all' : sel.remote ? 'remote' : 'local';
  const opts = [['local', 'Local', 'This server'], ['remote', 'Remote' + (n ? ' · ' + n : ''), n ? 'Saved remote ' + (n === 1 ? 'library' : 'libraries') : 'No remote library saved'], ['all', 'All', 'Local + Remote together']];
  document.querySelectorAll('.pm-pop, .pm-sheet').forEach(x => x.remove());
  const w = document.createElement('div'); w.className = 'pm-sheet pm-sort5 pm-src5';
  w.innerHTML = '<div class="pm-sheet-bg"></div><div class="glass pm-pop pm-sheet-c"><div class="pm-sheet-grip"></div><div class="h">Source</div><div class="s5rows">' + opts.map(([k, l, sub]) =>
    '<div class="s5r' + (k === cur ? ' on' : '') + '" role="menuitemradio" aria-checked="' + (k === cur) + '" tabindex="0" data-src="' + k + '"><span class="ck">' + (k === cur ? I('check', 17) : '') + '</span><span class="pl2"><b>' + esc(l) + '</b><small>' + esc(sub) + '</small></span></div>').join('') + '</div></div>';
  document.body.append(w);
  w.onclick = e => {
    if (e.target.closest('.pm-sheet-bg')) return w.remove();
    const r = e.target.closest('[data-src]'); if (!r) return;
    const k = r.dataset.src; w.remove();
    if (k === cur) return;
    const s = srcSel(); s.local = k !== 'remote'; s.remote = k !== 'local';
    try { localStorage.setItem(SRC_KEY, JSON.stringify(s)); } catch { }
    S.libSource = srcRemoteOnly() ? 'remote' : 'local'; S.libSearch = null; RM.open = null; S.la = null; render();
  };
}
// HWMP-122 (Trevor, Dec 20 2026): desktop Library Source pill dropdown, left of the Search bar. Same three choices and same saved state
// (srcSel / wwp.libSources) as the phone chip + sheet; it opens the standard anchored Premium popover (clamped on screen, never centered).
function srcDropDesktop() {
  if (!RM.servers) rmServers();
  const lab = srcName(srcSel(), RM.servers?.length || 0);
  return '<span class="glass srcpill5" role="button" tabindex="0" aria-haspopup="menu" aria-expanded="false" aria-label="Source: ' + esc(lab) + '" title="Library source" data-act="libsrcmenu"><span class="sl5">' + esc(lab) + '</span>' + I('down', 13) + '</span>';
}
function srcMenuDesktop(btn) {
  const open = document.querySelector('.pm-pop.pm-srcmenu5'); if (open) { open.remove(); btn?.setAttribute('aria-expanded', 'false'); return; }
  const n = RM.servers?.length || 0, sel = srcSel(), cur = sel.local && sel.remote ? 'all' : sel.remote ? 'remote' : 'local';
  const opts = [['local', 'Local', 'This server'], ['remote', 'Remote' + (n ? ' · ' + n : ''), n ? 'Saved remote ' + (n === 1 ? 'library' : 'libraries') : 'No remote library saved'], ['all', 'All', 'Local + Remote together']];
  document.querySelectorAll('.pm-pop, .pm-sheet').forEach(x => x.remove());
  const p = document.createElement('div'); p.className = 'glass pm-pop pm-srcmenu5'; p.setAttribute('role', 'menu'); p.setAttribute('aria-label', 'Source');
  p.innerHTML = '<div class="h">Source</div>' + opts.map(([k, l, sub]) =>
    '<div class="s5r' + (k === cur ? ' on' : '') + '" role="menuitemradio" aria-checked="' + (k === cur) + '" tabindex="-1" data-src="' + k + '"><span class="ck">' + (k === cur ? I('check', 16) : '') + '</span><span class="pl2"><b>' + esc(l) + '</b><small>' + esc(sub) + '</small></span></div>').join('');
  document.body.append(p);
  const r = (btn || document.body).getBoundingClientRect();
  placeAt(p, { x: r.left, y: r.bottom + 6 });
  btn?.setAttribute('aria-expanded', 'true');
  const rows = [...p.querySelectorAll('[data-src]')];
  const close = (back) => { p.remove(); document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', keys, true); document.querySelector('.srcpill5')?.setAttribute('aria-expanded', 'false'); if (back) document.querySelector('.srcpill5')?.focus(); };
  const outside = e => { if (!p.contains(e.target) && !e.target.closest?.('.srcpill5')) close(false); };
  const keys = e => {
    if (!p.isConnected) return;
    const i = rows.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); rows[(i + (e.key === 'ArrowDown' ? 1 : rows.length - 1) + rows.length) % rows.length].focus(); }
    else if (e.key === 'Home') { e.preventDefault(); rows[0].focus(); }
    else if (e.key === 'End') { e.preventDefault(); rows[rows.length - 1].focus(); }
    else if ((e.key === 'Enter' || e.key === ' ') && i >= 0) { e.preventDefault(); rows[i].click(); }
    else if (e.key === 'Tab') close(false);
  };
  p.onclick = e => {
    const row = e.target.closest('[data-src]'); if (!row) return;
    const k = row.dataset.src; close(false);
    if (k === cur) return;
    const s = srcSel(); s.local = k !== 'remote'; s.remote = k !== 'local';
    try { localStorage.setItem(SRC_KEY, JSON.stringify(s)); } catch { }
    S.libSource = srcRemoteOnly() ? 'remote' : 'local'; S.libSearch = null; RM.open = null; S.la = null; render();
  };
  setTimeout(() => { document.addEventListener('pointerdown', outside, true); document.addEventListener('keydown', keys, true); }, 0);
  (rows.find(x => x.dataset.src === cur) || rows[0]).focus({ preventScroll: true });
}
function rmAlbumGrid(rows, multi) {
  return '<div class="agrid">' + rows.map(a => '<div class="al rmal" role="button" tabindex="0" data-act="rmalbum" data-sid="' + esc(a._sid) + '" data-v="' + esc(a.id) + '" data-n="' + esc(a.album) + '"><div class="art' + (a.artUrl ? '' : ' noart') + '" data-gk="album" data-gn="' + esc(a.album) + '" data-ga="' + esc(a.artist || '') + '" style="--cover:' + rmArt(a.artUrl) + '"><div class="ov"><div class="tinyp" role="button" tabindex="0" aria-label="Play" data-act="rmplayalbum" data-sid="' + esc(a._sid) + '" data-v="' + esc(a.id) + '">' + I('play') + '</div></div></div><b>' + esc(a.album) + '</b>' + albSub(a.artist, a.year, a.tracks, ' · Remote' + (multi && a._label ? ' · ' + esc(a._label) : '')) + '</div>').join('') + '</div>';
}
function remoteBody() {
  if (!RM.servers) { rmServers(); return '<div class="empty">Loading remote libraries…</div>'; }
  if (!RM.servers.length) return '<div class="empty">No remote library is saved. Add one in Settings › Music › Remote libraries.</div>';
  const multi = RM.servers.length > 1;
  const srvPick = multi ? '<span class="chip" role="button" tabindex="0" data-act="rmsrv">' + esc(RM.sid === 'all' ? 'All remote libraries' : (RM.servers.find(s => s.id === RM.sid)?.label || 'Remote')) + ' ' + I('down', 12) + '</span>' : '<span class="dim">' + esc(RM.servers[0].label || '') + '</span>';
  const pills = '<div class="toolbar rmpills"><div class="pills">' + [['artists', 'Artists'], ['albums', 'Albums'], ['recent', 'Recently added']].map(([k, l]) => '<span class="' + (RM.pill === k && !RM.open ? 'on' : '') + '" role="button" tabindex="0" data-act="rmpill" data-v="' + k + '">' + l + '</span>').join('') + '</div><div class="row" style="gap:10px">' + srvPick + '</div></div>';
  if (RM.open) return pills + rmOpenBody();
  const kind = RM.pill, key = kind + ':' + RM.sid;
  if (!RM.data[key]) {
    rmLoad(key, rmTargets().map(s => [s.id, '/remote/' + encodeURIComponent(s.id) + (kind === 'artists' ? '/artists' : '/albums?size=500&type=' + (kind === 'recent' ? 'newest' : 'alphabeticalByName')), s.label]));
    return pills + '<div class="empty">Loading…</div>';
  }
  const rows = RM.data[key];
  if (!rows.length) return pills + '<div class="empty">Nothing came back from the remote library.' + (Object.values(RM.err).length ? ' ' + esc(Object.values(RM.err)[0]) : '') + '</div>';
  if (kind === 'artists') return pills + '<div class="agrid lb5g rd">' + rows.map(a => '<div class="lb5t rmart" role="button" tabindex="0" data-act="rmartist" data-sid="' + esc(a._sid) + '" data-v="' + esc(a.id) + '" data-n="' + esc(a.name) + '"><div class="art" data-gk="artist" data-gn="' + esc(a.name) + '" style="--cover:' + rmArt(a.artUrl) + ';border-radius:50%"></div><b>' + esc(a.name) + '</b><span>' + (a.albums || 0) + ' albums · Remote</span></div>').join('') + '</div>';
  return pills + rmAlbumGrid(rows, multi);
}
// Dec 15 2026 (Trevor: albums would not open): the open remote artist / album page. It is the same page in every Source mode (Local, Remote, Local + Remote);
// before, only Remote-only drew it, so a click in Local + Remote opened it behind the scenes and the grid just stayed.
function rmOpenBody() {
  const o = RM.open, back = t => '<span class="back-lnk qd5-back" role="button" tabindex="0" data-act="rmback">‹ ' + t + '</span>';
  const parentLab = o.parent ? o.parent.title : o.fromHome ? 'Home' : o.kind === 'artist' ? 'Artists' : 'Back';
  if (!o.data) return '<div class="lb5crumb">' + back(esc(parentLab)) + '<b>' + esc(o.title) + '</b></div><div class="empty">Loading…</div>';
  if (o.kind === 'artist') {
    const lst = (RM.data['artists:' + RM.sid] || []).concat(...Object.values(RM.data)), me = lst.find(x => x && x.id === o.id && x.name), photo = me?.artUrl ? [rmArt(me.artUrl), o.title] : null;
    return pmHero({ kind: 'artist', back: back(esc(parentLab)), eyebrow: 'ARTIST · REMOTE', title: o.title, photo, covers: o.data.map(a => [rmArt(a.artUrl), a.album, a.artist || o.title]),
      meta: '<b>' + o.data.length + ' album' + (o.data.length === 1 ? '' : 's') + '</b>' }) + '<h3 class="lb5h">Albums</h3>' + rmAlbumGrid(o.data, false);
  }
  const songs = o.data.songs || [], al = o.data.album || {}, mins = Math.max(1, Math.round(songs.reduce((x, t) => x + (t.durationMs || 0), 0) / 60000));
  return albHead({ back: back(esc(parentLab)), title: al.album || o.title, artist: al.artist || '', year: al.year || songs.find(t => t.year)?.year, n: songs.length, mins, cover: rmArt(al.artUrl), remote: true,
      acts: '<span class="btn pri" role="button" tabindex="0" data-act="rmplayalbum" data-sid="' + esc(o.sid) + '" data-v="' + esc(o.id) + '">' + I('play', 15) + ' Play<span class="lg"> album</span></span>' +
        '<span class="btn" role="button" tabindex="0" data-act="rmshuffle">' + I('shuffle', 15) + ' Shuffle</span><span class="btn" role="button" tabindex="0" data-act="rmqueue">' + I('plus', 15) + ' Add<span class="lg"> to</span> queue</span>' }) +
    (songs.length ? albSongRows(songs.map((t, i) => ({ n: t.trackNo || i + 1, title: t.title || '', sub: t.artist || '', dur: fmt(t.durationMs || 0), attrs: 'data-act="rmplaysong" data-sid="' + esc(o.sid) + '" data-i="' + i + '"' }))) : '<div class="empty">No songs came back for this album.</div>');
}
/** Dec 15 2026 (Trevor: "Not liking all this wasted space ... like the other app with the artist banner"): ONE hero banner for album, genre, year and artist pages.
 *  A blurred, darkened copy of the cover (or a mosaic of the covers) is the backdrop; the cover / collage sits on the left with a big title, a meta line and the buttons.
 *  o: { kind, back (html chip), eyebrow, title, meta (html), acts (html), cover:[css,name,artist] one cover, covers:[[css,name,artist]...] collage, photo:[css,name] artist picture, attrs }.
 *  Covers go through the normal [data-gk] cover painter, so a missing picture is the theme gencover, never a logo. */
function pmCell(c, gk) { return '<i class="art pmc" data-gk="' + (gk || 'album') + '" data-gn="' + esc(c[1] || '') + '" data-ga="' + esc(c[2] || '') + '" style="--cover:' + c[0] + '"></i>'; }
const pmCycle = (cs, n) => Array.from({ length: n }, (_, i) => cs[i % cs.length]);
function pmHero(o) {
  const cs = (o.covers || []).filter(Boolean), one = o.cover || (o.photo ? [o.photo[0], o.photo[1], ''] : cs.length === 1 ? cs[0] : null);
  const mosaic = !one && cs.length > 1, bg = one ? pmCell(one) : mosaic ? pmCycle(cs, 12).map(c => pmCell(c)).join('') : pmCell([ART_FB, o.title, '']);
  const cov = o.photo ? pmCell([o.photo[0], o.photo[1], ''], 'artist') : o.cover ? pmCell(o.cover) : cs.length > 3 ? pmCycle(cs, 4).map(c => pmCell(c)).join('') : pmCell(cs[0] || [ART_FB, o.title, '']);
  // Dec 27 2026 (Trevor): the album / artist / playlist back link sits on its own line above the banner, plain text like the Queues back, not a pill inside the banner.
  return (o.back ? '<div class="pmh-backline">' + o.back + '</div>' : '') + '<div class="pmh ' + o.kind + '"' + (o.attrs || '') + '><div class="pmh-bg' + (mosaic ? ' mos' : '') + '" aria-hidden="true">' + bg + '</div>' +
    '<div class="pmh-body"><div class="pmh-cov' + (o.photo ? ' rd' : !o.cover && !o.photo && cs.length > 3 ? ' mos4' : '') + '" aria-hidden="true">' + cov + '</div>' +
    '<div class="pmh-info"><div class="k">' + o.eyebrow + '</div><h1 title="' + esc(o.title) + '">' + esc(o.title) + '</h1><div class="s">' + o.meta + '</div>' + (o.acts ? '<div class="acts">' + o.acts + '</div>' : '') + '</div></div></div>';
}
const ARTP = new Map();   // artist name -> true (the server has a picture) / false; probed once, then the page redraws
function artistPhoto(name) {
  if (ARTP.has(name)) return ARTP.get(name);
  ARTP.set(name, undefined);
  artProbe('/api/v1/art/artist?name=' + encodeURIComponent(name) + '&size=64').then(ok => { ARTP.set(name, !!ok); if (ok && (S.l5?.filter?.v === name || RM.open?.title === name)) render(); });
  return undefined;
}
const artistPhotoCss = name => cssUrl('/api/v1/art/artist?name=' + encodeURIComponent(name) + '&size=640') + ',' + ART_FB;
// Dec 27 2026 (Trevor): artist tiles (Library search results, Local + Remote Artists) put the saved artist photo on top of their album covers; 204 falls through.
const artistTileCss = (name, covers) => artistPhotoCss(name) + ',' + covers;
function albHead(o) {
  return pmHero({ kind: 'album', back: o.back, eyebrow: 'ALBUM' + (o.remote ? ' · REMOTE' : ''), title: o.title, cover: [o.cover, o.title, o.artist], acts: o.acts,
    attrs: ' data-artist="' + esc(o.artist) + '" data-album="' + esc(o.title) + '"',
    meta: '<b>' + esc(o.artist) + '</b>' + (o.year ? ' · ' + o.year : '') + ' · ' + songsLabel(o.n) + (o.mins ? ', ' + o.mins + ' min' : '') });
}
/** The song list of an album page: a table on the desktop, two-line rows on the phone. Every row opens the same menus as any song (••• button, right-click, long-press). */
function albSongRows(rows) {
  const dots = '<span class="ibtn sm" role="button" tabindex="0" aria-label="More" title="More" data-act="songmenu">' + I('dots', 14) + '</span>';
  if (isPhone()) return '<div class="srqlist albsongs">' + rows.map(r => '<div class="srqrow lb5r' + (r.cls ? ' ' + r.cls : '') + '" role="button" tabindex="0" ' + r.attrs + '><span class="num">' + r.n + '</span><div class="grow"><b>' + esc(r.title) + '</b><small>' + esc(r.sub) + (r.badgeHtml || '') + '</small></div><span class="dur">' + r.dur + '</span>' + dots + '</div>').join('') + '</div>';
  return '<table class="lb5tbl albtbl"><tr><th>#</th><th>Title</th><th>Artist</th><th>Time</th><th></th></tr>' + rows.map(r => '<tr class="lb5r' + (r.cls ? ' ' + r.cls : '') + '" role="button" tabindex="0" ' + r.attrs + '><td>' + r.n + '</td><td><b>' + esc(r.title) + '</b>' + (r.badgeHtml || '') + '</td><td>' + esc(r.sub) + '</td><td>' + r.dur + '</td><td class="lb5a">' + dots + '</td></tr>').join('') + '</table>';
}
// the local album page: tapping / clicking an album tile or row opens it (title, buttons, every song)
const LAC = new Map();   // "artist\u001falbum" -> songs
const laKey = o => o.artist + '\u001f' + o.album;
async function laOpen(artist, album) {
  S.la = { artist, album }; S.l5 = S.l5 || {}; render();
  if (LAC.has(laKey(S.la))) return;
  try { LAC.set(laKey({ artist, album }), (await api('/library/tracks?artist=' + encodeURIComponent(artist) + '&album=' + encodeURIComponent(album))) || []); }
  catch (e) { toast(e.message, true); if (S.la && S.la.album === album) S.la = null; }
  render();
}
function laBody() {
  const o = S.la, key = laKey(o), songs = LAC.get(key);
  const al = S.albums.find(x => x.album === o.album && x.artist === o.artist) || S.albums.find(x => x.album === o.album) || {};
  const crumb = '<div class="lb5crumb"><span class="back-lnk qd5-back" role="button" tabindex="0" data-act="alback">‹ Back</span><b>' + esc(o.album) + '</b></div>', back = '<span class="back-lnk qd5-back" role="button" tabindex="0" data-act="alback">‹ Back</span>';
  if (!songs) { laLoadSoon(o); return crumb + '<div class="empty">Loading…</div>'; }
  S.l5.alb = { key, ids: songs.map(t => t.id) };   // lib5 plays "from this song on" with these
  const mins = Math.max(1, Math.round(songs.reduce((x, t) => x + (t.durationMs || 0), 0) / 60000));
  return albHead({ back, title: o.album, artist: o.artist, year: al.year || songs.find(t => t.year)?.year, n: songs.length, mins, cover: albumArt({ artist: o.artist, album: o.album, artTrackId: al.artTrackId || songs[0]?.id }),
    acts: '<span class="btn pri" role="button" tabindex="0" data-act="playalbum">' + I('play', 15) + ' Play<span class="lg"> album</span></span><span class="btn" role="button" tabindex="0" data-act="alshuffle">' + I('shuffle', 15) + ' Shuffle</span>' +
      '<span class="btn" role="button" tabindex="0" data-act="queuealbum">' + I('plus', 15) + ' Add<span class="lg"> to</span> queue</span><span class="ibtn" role="button" tabindex="0" aria-label="More" title="More" data-act="almenu">' + I('dots', 18) + '</span>' }) +
    (songs.length ? albSongRows(songs.map((t, i) => ({ n: t.trackNo || i + 1, title: t.title || t.name || '', sub: t.artist || '', dur: fmt(t.durationMs || 0), attrs: 'data-lb5="track" data-v="' + t.id + '" data-alb="' + i + '"' }))) : '<div class="empty">No songs in this album.</div>');
}
let laTimer = 0;
function laLoadSoon(o) { if (laTimer) return; laTimer = setTimeout(() => { laTimer = 0; if (S.la && !LAC.has(laKey(S.la))) laOpen(S.la.artist, S.la.album); }, 0); }   // back / forward onto an album that is not cached yet
async function rmOpen(kind, sid, id, title) {
  const parent = RM.open && RM.open.data ? RM.open : null;   // artist -> album: Back returns to the artist
  RM.open = { kind, sid, id, title, data: null, parent }; render();
  try { const d = await api('/remote/' + encodeURIComponent(sid) + (kind === 'artist' ? '/artist/' : '/album/') + encodeURIComponent(id)); if (RM.open?.id === id) RM.open.data = kind === 'artist' ? (Array.isArray(d) ? d : []).map(x => ({ ...x, _sid: sid })) : d; }
  catch (e) { toast(e.message, true); RM.open = parent; }
  render();
}
function pageLibrary() {
  if (S.la && S.libTab === 'music') return libHead('') + laBody();
  if (S.libList && S.libTab === 'music') return libHead('') + libListBody();
  if (S.libTab === 'radio') return pageRadio(); if (S.libTab === 'inputs') return pageInputs(); if (S.libTab === 'playlists') return pagePlaylists();
  if (S.libTool) return tools5.page();
  if (S.la) return libHead('') + laBody();   // Dec 15 2026: an open local album (same page whichever Source is on)
  if (RM.open && (S.libSearch || !srcRemoteOnly())) return libHead('') + rmOpenBody();   // an open remote artist / album in Local + Remote, or one opened from search results
  if (S.libSearch) return searchResultsPage();
  const nRemote = S.status?.remoteServers?.length || 0;
  // HWMP-122 (Trevor, Dec 20 2026): the bulky Source row (Source / This server / Local / Remote chips) on the tab row is gone; a compact
  // Source pill dropdown ("Local ▾") sits on the title row, directly left of the Search bar.
  if (srcRemoteOnly()) return libHead('', true) + remoteBody();
  return libHead('', true) +
    lib5.toolbar(PILLS) +
    (srcBoth() ? mergedBody() : lib5.body()) +
    (S.l5?.filter ? '' : '<div class="abc' + (abcSortedAlpha() ? '' : ' abcoff') + '">' + ['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map(c => '<span data-abc="' + c + '">' + c + '</span>').join('') + '</div>');   // Dec 15 2026: the rail is for the long lists only; on a banner page it sat over the buttons
}
const tabHit = (...f) => { const q = lc((S.tabQ && S.tabQ[S.libTab]) || ''); return !q || f.some(x => lc(x || '').includes(q)); };
async function openPlaylist(id) {
  const pl = S.playlists.find(x => String(x.id) === String(id)) || { id, name: 'Playlist' };
  S.openPl = { id: pl.id, name: pl.name, items: null };
  render();
  try {
    const d = await api('/playlists/' + pl.id);
    if (S.openPl && String(S.openPl.id) === String(pl.id)) { S.openPl = d; render(); }
  } catch (e) { toast(e.message, true); S.openPl = null; render(); }
}
function playlistDetailBody() {
  const pl = S.openPl;
  const back = '<span class="back-lnk qd5-back" role="button" tabindex="0" data-act="plback">‹ Playlists</span>';
  if (!pl.items) return '<div class="lb5crumb">' + back + '<b>' + esc(pl.name) + '</b></div><div class="empty">Loading…</div>';
  const items = pl.items || [];
  const totalMs = items.reduce((sum, x) => sum + (x.durationMs || 0), 0);
  const mins = Math.max(1, Math.round(totalMs / 60000));
  const remItems = items.filter(x => x.kind === 'remote');
  let remNote = '';
  if (remItems.length) {
    const labs = [...new Set(remItems.map(x => x.sourceLabel || 'Remote'))];
    remNote = labs.length === 1
      ? ' · ' + remItems.length + ' ' + (remItems.length === 1 ? 'song' : 'songs') + ' only on ' + esc(labs[0])
      : ' · ' + remItems.length + ' songs on remote libraries';
  }
  const meta = songsLabel(items.length) + (items.length ? ', ' + mins + ' min' : '') + remNote;
  let acts = isPhone()
    ? '<span class="btn sm" role="button" tabindex="0" data-act="plplay" data-pl="' + pl.id + '">' + I('play', 14) + 'Play</span><span class="btn sm" role="button" tabindex="0" data-act="plshuf" data-pl="' + pl.id + '">' + I('shuffle', 14) + 'Shuffle</span><span class="btn sm" role="button" tabindex="0" data-act="plqueue" data-pl="' + pl.id + '">' + I('plus', 14) + 'Add queue</span>'
    : '<span class="btn pri" role="button" tabindex="0" data-act="plplay" data-pl="' + pl.id + '">' + I('play', 14) + 'Play playlist</span><span class="btn" role="button" tabindex="0" data-act="plshuf" data-pl="' + pl.id + '">' + I('shuffle', 14) + 'Shuffle</span><span class="btn" role="button" tabindex="0" data-act="plqueue" data-pl="' + pl.id + '">' + I('plus', 14) + 'Add to queue</span>';
  acts += '<span class="ibtn" role="button" tabindex="0" aria-label="More" title="More" data-act="plmenu" data-pl="' + esc(pl.id) + '">' + I('dots', 18) + '</span>';
  const covers = items.filter(x => x.kind === 'track' && x.refId).slice(0, 4).map(x => [artTrack(x.refId), x.album || pl.name, x.artist || '']);
  const hero = pmHero({ kind: 'playlist', back, eyebrow: 'PLAYLIST', title: pl.name, meta, acts, covers: covers.length ? covers : null, cover: covers.length ? null : [ART_FB, pl.name, ''] });
  const rows = items.map((x, i) => {
    const isRem = x.kind === 'remote';
    const dim = isRem && (x.serverOffline || x.serverRemoved);
    const pillText = isRem ? (x.serverRemoved ? 'Removed' : x.serverOffline ? (x.sourceLabel || 'Remote') + ' · Offline' : (x.sourceLabel || 'Remote')) : '';
    const badgeHtml = isRem ? '<span class="pl-srcpill' + (dim ? ' off' : '') + '">' + esc(pillText) + '</span>' : '';
    const attrs = 'data-act="plsong" data-pl="' + pl.id + '" data-i="' + i + '"' + (dim ? ' data-off="' + esc(x.serverRemoved ? 'That remote library was removed.' : (x.sourceLabel || 'Remote library') + ' is offline.') + '"' : '');
    return { n: i + 1, title: x.title || '', sub: x.artist || '', dur: fmt(x.durationMs || 0), badgeHtml, cls: dim ? 'pl-row-dim' : '', attrs };
  });
  return hero + (rows.length ? albSongRows(rows) : '<div class="empty">This playlist has no songs yet.</div>');
}
function pagePlaylists() {
  if (S.openPl) return libHead('') + playlistDetailBody();
  return libHead('<div class="row" style="gap:8px"><span class="btn sm ghost" data-act="classic" data-what="smart">' + I('sparkle', 14) + 'New smart playlist</span><span class="btn sm" data-act="newpl">' + I('plus', 14) + 'New playlist</span>' + (plio5 ? plio5.desktopBtn() : '') + '</div>') +
    '<div class="agrid">' + S.playlists.filter(p => tabHit(p.name)).map(p => '<div class="al" data-pl="' + p.id + '" data-act="openpl"><div class="art' + (p.artTrackId ? '' : ' noart') + '" data-gk="album" data-gn="' + esc(p.name) + '" style="--cover:' + artTrack(p.artTrackId) + '"><div class="ov"><div class="tinyp" role="button" tabindex="0" aria-label="Play" data-act="playpl">' + I('play') + '</div></div></div><b>' + esc(p.name) + '</b><span>' + (p.count ?? p.tracks ?? '') + ' songs' + (p.smart ? ' · smart' : '') + '</span></div>').join('') + '</div>' +
    (S.playlists.length ? '' : '<div class="empty">No playlists yet. Pick albums, a genre or a year and choose Add to playlist…</div>');
}
const grad = i => ['linear-gradient(135deg,#ff7a45,#7a2cff)', 'linear-gradient(135deg,#12d6c2,#2b6bff)', 'linear-gradient(135deg,#ffcb3d,#ff6a2b)', 'linear-gradient(135deg,#c25bff,#ff3c8a)', 'linear-gradient(135deg,#7be0c3,#3a5bff)', 'linear-gradient(135deg,#a6e22e,#12d6c2)'][i % 6];
const initials = s => String(s || '?').split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
// Dec 15 2026 (Trevor: Radio cards): the station's own graphic. Saved stations: /radio gives logoUrl, the server proxies+resizes it at /art/radio/{id} (204 = none).
// Directory hits: Radio Browser gives faviconArt (an opaque hash the server issued), proxied at /art/remote/{hash}. Lazy; any failure removes the <img> so the
// initials tile underneath shows (delegated capture listener below - error events do not bubble, and inline onerror would break the CSP).
const RLG_BAD = new Set();
// Dec 15 2026: the <img> stays invisible (the initials tile shows) until it has loaded - no blank grey square while the logo is on its way. RLG_OK
// remembers loaded pictures so a re-render draws them already visible.
const RLG_OK = new Set();
const stLogo = r => { const u = r.logoUrl && r.id != null ? radioArtUrl(r.id, r.logoUrl, 192) : r.faviconArt ? '/api/v1/art/remote/' + encodeURIComponent(r.faviconArt) + '?size=96' + artCvQ() : ''; return u && !RLG_BAD.has(u) ? '<img class="rlg' + (RLG_OK.has(u) ? ' ld' : '') + '" loading="lazy" decoding="async" draggable="false" alt="" src="' + u + '">' : ''; };
const stTip = r => esc([r.name, r.genre || r.tags].filter(Boolean).join(' \u2014 '));
document.addEventListener('load', e => { const t = e.target; if (t && t.tagName === 'IMG' && t.classList.contains('rlg')) { RLG_OK.add(t.getAttribute('src')); t.classList.add('ld'); } }, true);
document.addEventListener('error', e => { const t = e.target; if (t && t.tagName === 'IMG' && t.classList.contains('rlg')) { RLG_BAD.add(t.getAttribute('src')); t.remove(); } }, true);
function pageRadio() {
  const playingId = isRadio(S.now?.item) ? (S.now.item.radioId ?? S.now.item.refId ?? null) : null;
  return libHead('<div class="quiet"><span data-act="classic" data-what="radioadd">' + I('plus', 15) + 'Add station</span><span data-act="classic" data-what="podcastadd">' + I('plus', 15) + 'Add podcast</span><div class="seg" style="margin-left:8px"><span class="on">' + I('grid', 15) + '</span><span>' + I('list', 15) + '</span></div></div>') +
    '<div class="st">' + S.radio.map((r, i) => '<div class="glass s" data-act="playradio" data-id="' + r.id + '" title="' + stTip(r) + '"><div class="lg" style="background:' + grad(i) + '"><span>' + esc(initials(r.name)) + '</span>' + stLogo(r) + '<span class="tinyp rplay" role="button" tabindex="0" aria-label="Play ' + esc(r.name) + '" data-act="playradio" data-id="' + r.id + '">' + I('play') + '</span>' + '</div>' + (playingId === r.id ? '<span class="pl">' + I('pause') + '</span>' : '') + '<b>' + esc(r.name) + '</b><small>' + (playingId === r.id ? '<span class="live"><span class="dot" style="width:6px;height:6px;background:var(--accent);box-shadow:0 0 8px var(--accent)"></span>PLAYING</span> · ' : '') + esc(r.genre || r.tags || '') + '</small></div>').join('') + '</div>' +
    (S.radio.length ? '' : '<div class="empty">No saved stations yet.</div>') +
    '<div class="sh"><h3>Find a station</h3><span class="dim" style="font-size:13px">Powered by the community Radio Browser directory</span></div><div class="find"><div class="fld">' + I('search', 17) + '<input class="pmin" data-rfind placeholder="Search by name…"></div><div class="fld">Genre <span style="margin-left:auto;color:var(--ink)">Any</span>' + I('down', 15) + '</div><div class="fld">Country <span style="margin-left:auto;color:var(--ink)">Any</span>' + I('down', 15) + '</div></div><div class="res" id="pmres">' + radioResults() + '</div>';
}
function pageInputs() {
  // Premium r5: real /inputs fields (enabled, playing, source, peakDb); the gear opens Input settings (inp5.js), the dashed card Turn on another input
  // HWMP-118 (Trevor, Dec 20 2026): redesigned cards (inp5.inputCardHtml): type badge row, full-width name, loopback / mic "to server" subtitle, meter + actions.
  const on = inputsShown(S.inputs).filter(x => tabHit(x.name, x.pcName, x.source, x.pc)), adm = role() === 'admin';
  const qNameOf = x => (S.qstate?.queues || []).find(q => q.id === x.groupId)?.name || activeQueueObj(S).name;
  return libHead('<div class="row in5intro" style="gap:10px;color:var(--dim);font-size:13px">' + I('info', 16) + '<span>' + esc(INPUTS_INTRO) + '</span></div>') +
    '<div class="g in5grid">' + on.map(x => inputCardHtml(x, { I, esc, adm, queueName: qNameOf(x) })).join('') +
    (adm ? '<div class="glass in in5add" role="button" tabindex="0" style="border-style:dashed;background:transparent;display:grid;place-items:center;color:var(--dim);text-align:center;cursor:pointer" data-act="inturnon"><div><div class="ibtn" style="margin:0 auto 12px;width:48px;height:48px">' + I('plus', 22) + '</div>Turn on another input<br><small style="font-size:12px">Admin · from any PC with WavWiz Player</small></div></div>' : '') + '</div>' +
    (on.length || adm ? '' : '<div class="empty">' + esc(S.inputsNote || 'No inputs are turned on yet.') + '</div>');
}
// ---------------- Queue
// HWMP-123 (Trevor, Dec 21 2026): Queues works like Zones. #queue shows a card grid of all queues; clicking a card (or "Up next" /
// the Now Playing queue button) opens that queue's full-width Up next view with a "‹ Queues" back link. No top queue pills, no right sidebar.
const queueDetailId = () => { const qs = S.qstate?.queues; if (S.qView == null) return null; if (!qs?.length) return S.qView; return qs.some(q => q.id === S.qView) ? S.qView : null; };
function setQueueView(id) {
  S.qView = id ?? null;
  if (id != null) { S.activeQueue = id; try { localStorage.setItem('pm.queue', id); } catch { } }
  const h = '#queue' + (id != null ? '/' + encodeURIComponent(id) : '');
  if (location.hash !== h) history.replaceState(history.state, '', h);
}
const queueCtx = () => ({ I, artOf, isRadio, plural: plural5 });
function queueNewFormHtml() {
  return S.newQueueOpen ? '<div class="q-newform qc5-newform"><input type="text" data-newq maxlength="60" placeholder="Queue name" aria-label="New queue name"><button type="button" class="btn pri sm" data-act="newqueuecreate">Create</button><button type="button" class="btn sm ghost" data-act="newqueuecancel">Cancel</button></div>' : '';
}
function queuesOverviewHtml(phone) {
  const n = (S.qstate?.queues || []).length;
  const acts = pausePlayAllBtn(phone) + '<button type="button" class="btn pri qc5-new" data-act="newqueue">' + I('plus', 14) + 'New queue</button>';
  const head = phone
    ? '<div class="hdr"><div class="grow"><div class="eyebrow">Queues</div><h1>Queues</h1></div>' + acts + '</div>'
    : '<div class="ph"><div><div class="eyebrow">Queues</div><h1>Queues</h1></div><div class="row" style="gap:12px">' + acts + '</div></div>';
  return '<div class="' + (phone ? 'pg' : '') + ' qc5-page">' + head + queueNewFormHtml() +
    (n ? '<div class="qc5-sub dim">' + n + ' queue' + (n === 1 ? '' : 's') + ' · ' + (phone ? 'tap' : 'click') + ' a queue to see what\u2019s up next</div>' : '') +
    queueCardsHtml(S, queueCtx()) + '</div>';
}
function queueDetailHeadHtml(phone) {
  const cur = activeQueueObj(S), q = S.queue, total = q.reduce((a, x) => a + (x.durationMs || 0), 0);
  const many = (S.qstate?.queues?.length || 0) > 1;
  // Dec 25 2026 (Trevor): a queue that is only a live station showed "1 song · 0:00"; leave the 0:00 off when every item is live.
  const liveOnly = q.length > 0 && q.every(isLive);
  const acts = speakerBtnHtml(S, I) +
    '<button type="button" class="btn sm ghost qpill5" data-act="renamequeue" data-qid="' + esc(cur.id) + '" title="Rename this queue">' + I('pencil', 14) + 'Rename</button>' +
    (many ? '<button type="button" class="btn sm ghost qpill5" data-act="closequeue" data-qid="' + esc(cur.id) + '">' + I('x', 14) + 'Close queue</button>' : '');
  return '<div class="qd5-head"><button type="button" class="back-lnk qd5-back" data-act="queuesback">‹ Queues</button>' +
    '<div class="' + (phone ? 'hdr' : 'ph') + ' qd5-title"><div class="' + (phone ? 'grow' : '') + '"><div class="row qd5-h1"><h1>' + esc(cur.name) + '</h1>' +
    '<span class="qd5-count">' + q.length + ' song' + (q.length === 1 ? '' : 's') + (liveOnly ? '' : ' · ' + fmt(total)) + '</span></div></div>' +
    '<div class="row qd5-acts" style="gap:8px;flex-wrap:wrap">' + acts + '</div></div></div>';
}
function pageQueue() {
  if (queueDetailId() == null) return queuesOverviewHtml(false);
  const g = curGroup(), q = S.queue, idx = S.qIndex || 0, total = q.reduce((a, x) => a + (x.durationMs || 0), 0), upO = upOrder(idx + 1, q.length), nextShown = upO.length ? upO[0] : -1;
  const row = (x, i) => '<div class="qr' + (i === idx ? ' now' : '') + '" data-qi="' + i + '"' + (i === idx ? ' style="--cover:' + artItem(x) + '"' : '') + '>' + (i === idx ? '<span class="eqb' + (isPlaying(S.now) ? '' : ' paused') + '"><i></i><i></i><i></i></span>' : '<span class="gr dim2"' + (i === nextShown ? ' style="font-size:12px;font-weight:600"' : '') + '>' + (i === nextShown ? 'UP NEXT' : i + 1) + '</span>') +
    '<div class="art" data-gk="album" data-gn="' + esc(x.album || x.title) + '" data-ga="' + esc(x.artist || '') + '" style="--cover:' + artItem(x) + '"></div><div class="qti"><b>' + ttl(x.title) + '</b><small>' + esc(x.artist) + '</small></div><span class="c">' + esc(x.album) + '</span><span class="chip">' + (isLive(x) ? 'Streaming' : x.remote ? 'Remote' : 'Local') + '</span><span class="c" style="text-align:right">' + (isLive(x) ? '' : fmt(x.durationMs)) + '</span><span class="gr">' + I('grip', 18) + '</span></div>';
  return queueDetailHeadHtml(false) + queueDetailVolHtml(S) +
    '<div class="qd5-list"><div class="qt"><span style="flex:1"></span>' + tgb('shuffle', S.now?.shuffle, I('shuffle', 18), 'ibtn', 'Shuffle') + repBtn(S.now, 18, 'ibtn') + '<span class="ibtn" title="Save as playlist" data-act="savequeue">' + I('list', 18) + '</span>' + tgb('qlock', qLocked(), I('lock', 18), 'ibtn', qLocked() ? 'Queue locked' : 'Lock the queue order') + '<span class="btn sm ghost" data-act="clearq">Clear</span></div>' +
    '<div class="qr h"><span></span><span></span><span>Title</span><span>Album</span><span>Source</span><span style="text-align:right">Time</span><span></span></div>' + [...Array(Math.min(idx + 1, q.length)).keys()].filter(i => i !== shuffleNextBefore(idx, q.length)).concat(upO).map(i => row(q[i], i)).join('') +
    '<div class="row" style="gap:10px;margin-top:14px;color:var(--dim);font-size:13px;padding-left:10px">' + I('plus', 16) + 'Drag songs, albums or folders here from the Library</div></div>' +
    '<div class="card" style="margin-top:18px;padding:18px 20px"><div class="row" style="gap:12px">' + I('info', 18) + '<div class="d" style="margin:0">Right-click a song for Play next, Move to top, Remove. Ctrl+Z undoes a change.</div></div></div></div>';
}
// ---------------- Scenes & schedules

// HWMP-123: speakers a scene sets, as "<speaker> <volume>" chips. Sources, in order: the recipe's speakers and the speakers of the
// recipe's zones (a speaker volume wins over its zone volume), else the saved scene members (per speaker).
function sceneSpeakerTargets(s) {
  const r = s.recipe || null, out = [], seen = new Set();
  const vols = (r && r.volumes) || {};
  const dev = id => (S.devices || []).find(x => String(x.id) === String(id));
  const mem = id => (s.members || []).find(m => String(m.deviceId) === String(id));
  const add = (id, v, off) => {
    const k = String(id); if (seen.has(k)) return; seen.add(k);
    const d = dev(id), m = mem(id);
    const name = d?.name || ''; if (!name) return;
    if (v == null && m && !off) v = m.volume;
    out.push(esc(name) + ' <i' + (off ? ' class="s167offv"' : '') + '>' + (off ? 'Off' : v != null ? Math.round(v) + '%' : '') + '</i>');
  };
  if (r && ((r.zoneIds || []).length || (r.deviceIds || []).length)) {
    for (const did of r.deviceIds || []) add(did, vols['d:' + did]);
    for (const zid of r.zoneIds || []) {
      const g = (S.groups || []).find(x => String(x.id) === String(zid));
      for (const did of g?.deviceIds || []) add(did, vols['d:' + did] ?? vols['z:' + zid]);
    }
    return out;
  }
  for (const m of s.members || []) add(m.deviceId, m.enabled ? m.volume : null, !m.enabled);
  return out;
}
// Phase 2 review (Trevor): scene cards show the recipe at a glance: speakers & volumes, and the active options.
function sceneDetailHtml(s, devName) {
  const r = s.recipe || null;
  // HWMP-123 (Trevor, Dec 21 2026, t3642u): Scene cards list only the speakers (with their saved volume / off), never zones,
  // since zones no longer have their own volume. A zone saved in the recipe is expanded to the speakers in it.
  const targets = sceneSpeakerTargets(s);
  const opts = [];
  if (r && r.volumeLock) opts.push(lockSvg(11) + '<span>Volume Lock</span>');
  if (r && r.zoneLock) opts.push(lockSvg(11) + '<span>Zone Lock</span>');
  if (r && r.fadeInSec > 0) opts.push('Fade-in ' + (r.fadeInSec >= 60 ? Math.round(r.fadeInSec / 60) + ' min' : r.fadeInSec + ' s'));
  if (r && r.sleepMin > 0) opts.push('Sleep ' + r.sleepMin + ' min');
  if (r) opts.push(r.queueMode === 'dedicated' ? 'Own queue' : 'Main Queue');
  // HWMP-161 (Trevor, Dec 23 2026): scenes don't control the source, so the "Source" row is no longer shown on scene cards.
  // The card lists only the speaker chips and the option chips; with neither, the details block is left out so no empty gap is left.
  const det = (targets.length ? '<div class="rs sc5tg">' + targets.map(t => '<span>' + t + '</span>').join('') + '</div>' : '') +
    (opts.length ? '<div class="sc5opts">' + opts.map(o => '<span class="sc-chip' + (o.indexOf('Lock') >= 0 ? ' teal lock-chip' : '') + '">' + (o.indexOf('Lock') >= 0 ? o : esc(o)) + '</span>').join('') + '</div>' : '');
  return det ? '<div class="sc5det">' + det + '</div>' : '';
}
// The server marks alarms with alarm:true (older UI code looked for kind === 'alarm').
const isAlarm = s => s.kind === 'alarm' || s.alarm === true;
// HWMP-110 (Dec 20 2026): Scenes, Alarms & schedules and Sleep timer redesigned as Premium frosted-glass tiles on desktop and phone.
// Sleep timer targets picked on the page: [] = Everywhere, ['g:<id>', ...] = one or more zones (HWMP-130 multi-zone); null = follow the running timer / Everywhere.
// Older sessions stored a single key string ('' = Everywhere); that still reads fine.
let sleepPick = null;
try { const raw = sessionStorage.getItem('pm.sleepTarget'); if (raw != null) sleepPick = parseSleepPick(raw); } catch { }
function parseSleepPick(raw) {
  try { const j = JSON.parse(raw); if (Array.isArray(j)) return j.filter(k => typeof k === 'string' && k); } catch { }
  return raw ? [String(raw)] : [];
}
function saveSleepPick(keys) { sleepPick = keys.slice(); try { sessionStorage.setItem('pm.sleepTarget', JSON.stringify(sleepPick)); } catch { } }
const sleepOn = () => !!(S.sleep?.mode && S.sleep.mode !== 'off');
// The zones a running timer is on, from the server state (zoneKeys for 2+, else the legacy single zoneKey).
function sleepRunKeys() { const sl = S.sleep || {}; if (Array.isArray(sl.zoneKeys) && sl.zoneKeys.length) return sl.zoneKeys.filter(Boolean); return sl.zoneKey ? [sl.zoneKey] : []; }
// HWMP-130: the zones shown as picked: while a timer runs, the running timer's zones (unless this page picked since); otherwise the page's pick.
function sleepSelKeys() {
  if (sleepOn()) return sleepRunKeys();   // the active pills reflect the running timer's zones
  return (sleepPick ?? []).slice();
}
function sleepTargetName(k) { return k ? zoneTargetName(k, S.groups, S.jukebox) || 'zone' : 'Everywhere'; }
// Status text: Everywhere / Basement / Basement, Kitchen / 3 zones.
function sleepTargetsName(keys) {
  if (!keys || !keys.length) return 'Everywhere';
  if (keys.length <= 2) return keys.map(sleepTargetName).join(', ');
  return keys.length + ' zones';
}
// HWMP-130: pure toggle. '' (Everywhere) selects Everywhere and clears zone picks; a zone toggles on / off (and switches Everywhere off);
// unchecking the last zone falls back to Everywhere.
function sleepToggleKeys(keys, k) {
  const cur = (keys || []).filter(Boolean);
  if (!k) return [];
  return cur.includes(k) ? cur.filter(x => x !== k) : cur.concat([k]);
}
// Which preset is running: Off, End of song, or the minute preset this page (or the Now Playing menu) last started while the timer still runs.
function sleepSelKey() {
  if (!sleepOn()) return 'off';
  if (S.sleep.mode === 'song' || S.sleep.mode === 'album') return 'song';
  let pick = null; try { pick = JSON.parse(sessionStorage.getItem('pm.sleepPick') || 'null'); } catch { }
  if (pick && pick.endsAt && pick.endsAt === S.sleep.endsAt) return String(pick.v);
  return '';
}
// Request body: Everywhere sends no target (as before), one zone sends the legacy zoneKey, several zones send zoneKeys.
function sleepBody(v, keys) {
  const b = v === 'off' ? { mode: 'off' } : v === 'song' ? { mode: 'song' } : { mode: 'minutes', minutes: +v };
  const ks = Array.isArray(keys) ? keys.filter(Boolean) : keys ? [keys] : [];
  if (v !== 'off' && ks.length === 1) b.zoneKey = ks[0];
  else if (v !== 'off' && ks.length >= 2) { b.zoneKeys = ks.slice(); b.zoneKey = ks[0]; }
  return b;
}
function sleepTargetsHtml(keys, attr) {
  const targets = [['', 'Everywhere']].concat(zoneTargetKeys(S.groups || [], S.jukebox).map(([k, n]) => [k, n]));
  for (const k of keys) if (!targets.some(([t]) => t === k)) targets.push([k, sleepTargetName(k)]);
  return targets.map(([k, n]) => { const on = k ? keys.includes(k) : !keys.length; return '<button type="button" class="slp5-pill slp5-tp' + (on ? ' on' : '') + '" aria-pressed="' + on + '" ' + attr + '="' + esc(k) + '">' + esc(n) + '</button>'; }).join('');
}
function sleepStateText() {
  const sl = S.sleep || {}, on = sleepOn(), rem = sl.remainingSec || 0, who = sleepTargetsName(sleepRunKeys());
  return !on ? 'Sleep timer is off'
    : sl.mode === 'song' ? 'Stops after this song \u00b7 ' + who
    : sl.mode === 'album' ? 'Stops after this album \u00b7 ' + who
    : 'Stops in ' + fmt(rem * 1000) + ' \u00b7 ' + who;
}
// HWMP-167 (revised mockups, Dec 24 2026): simpler sleep display. Big countdown (or Off), presets 15 / 30 / 45 / 60, "After this song",
// "Cancel sleep timer" only while running, and "Applies to Everywhere · Change" (Change shows the Everywhere / zone picks).
let sleepTargetsOpen = false;
function sleepCardHtml() {
  const sl = S.sleep || {}, on = sleepOn(), rem = sl.remainingSec || 0;
  const total = sl.mode === 'minutes' ? (() => { let pick = null; try { pick = JSON.parse(sessionStorage.getItem('pm.sleepPick') || 'null'); } catch { } return pick && pick.endsAt === sl.endsAt ? +pick.v * 60 : 0; })() : 0;
  const pct = !on ? 0 : total ? Math.max(0, Math.min(100, rem / total * 100)) : Math.min(100, rem / 3600 * 100);
  const keys = sleepSelKeys(), sel = sleepSelKey();
  const big = !on ? 'Off' : sl.mode === 'song' ? 'Song' : sl.mode === 'album' ? 'Album' : fmt(rem * 1000);
  const sub = !on ? 'Pick how long to play before stopping' : sl.mode === 'song' ? 'stops after this song · fades out' : sl.mode === 'album' ? 'stops after this album · fades out' : 'left · fades out, then stops';
  return '<div class="glass sleep slp5 s167sl' + (on ? ' on' : '') + '">' +
    '<div class="s167sl-top"><div class="s167sl-big">' + big + '</div><div class="s167sl-sub">' + sub + '</div>' +
    (on && sl.mode === 'minutes' ? '<div class="s167sl-bar"><i style="width:' + pct.toFixed(1) + '%"></i></div>' : '') + '</div>' +
    '<div class="s167sl-lbl">' + (on ? 'Change to' : 'Stop after') + '</div>' +
    '<div class="s167sl-grid">' + [15, 30, 45, 60].map(v => '<button type="button" class="s167sl-b' + (String(v) === sel ? ' on' : '') + '" aria-pressed="' + (String(v) === sel) + '" data-act="setsleep" data-v="' + v + '">' + v + '<small>min</small></button>').join('') + '</div>' +
    '<button type="button" class="s167sl-wide' + (sel === 'song' ? ' on' : '') + '" aria-pressed="' + (sel === 'song') + '" data-act="setsleep" data-v="song">' + I('music', 16) + 'After this song</button>' +
    (on ? '<button type="button" class="s167sl-wide s167sl-cancel" data-act="setsleep" data-v="off">Cancel sleep timer</button>' : '') +
    '<div class="s167sl-apply"><span>Applies to <b>' + esc(sleepTargetsName(keys)) + '</b></span><button type="button" class="s167sl-chg" data-act="sleepchange" aria-expanded="' + sleepTargetsOpen + '">' + (sleepTargetsOpen ? 'Done' : 'Change') + '</button></div>' +
    (sleepTargetsOpen ? '<div class="slp5-tg s167sl-tg" role="group" aria-label="Sleep timer targets">' + sleepTargetsHtml(keys, 'data-act="sleepzone" data-k') + '</div>' : '') + '</div>';
}
function sleepCardHtmlLegacy() {
  const sl = S.sleep || {}, on = sleepOn(), rem = sl.remainingSec || 0;
  const total = sl.mode === 'minutes' ? (() => { let pick = null; try { pick = JSON.parse(sessionStorage.getItem('pm.sleepPick') || 'null'); } catch { } return pick && pick.endsAt === sl.endsAt ? +pick.v * 60 : 0; })() : 0;
  const pct = !on ? 0 : total ? Math.max(0, Math.min(100, rem / total * 100)) : Math.min(100, rem / 3600 * 100);
  const keys = sleepSelKeys(), sel = sleepSelKey(), state = sleepStateText();
  const opts = [[15, '15 min'], [30, '30 min'], [45, '45 min'], [60, '60 min'], ['song', 'After this song'], ['off', 'Off']];
  return '<div class="glass sleep slp5' + (on ? ' on' : '') + '">' +
    '<div class="slp5-tgt"><span class="slp5-lbl">' + I('cast', 14) + 'Applies to</span><div class="slp5-tg" role="group" aria-label="Sleep timer targets">' +
    sleepTargetsHtml(keys, 'data-act="sleepzone" data-k') + '</div></div>' +
    '<div class="ring" style="--p:' + pct.toFixed(1) + '%"><div><div class="n">' + (on && rem ? fmt(rem * 1000) : on && sl.mode === 'song' ? 'Song' : 'Off') + '</div><small>' + (on ? 'then fades out' : 'not running') + '</small></div></div>' +
    '<div class="slp5-state' + (on ? ' on' : '') + '" role="status">' + (on ? I('moon', 14) : '') + '<span>' + esc(state) + '</span></div>' +
    '<div class="pl slp5-pl">' + opts.map(([v, l]) => '<button type="button" class="slp5-pill' + (String(v) === sel ? ' on' : '') + (v === 'off' ? ' slp5-off' : '') + '" aria-pressed="' + (String(v) === sel) + '" data-act="setsleep" data-v="' + v + '">' + l + '</button>').join('') + '</div></div>';
}
// HWMP-130: pick zones on the card or in the moon popover. A running timer keeps its remaining time and moves to the new zones.
async function sleepPickZone(k) {
  const keys = sleepToggleKeys(sleepSelKeys(), k); saveSleepPick(keys);
  if (!sleepOn()) { render(); sleepPopRefresh(); return; }
  const sl = S.sleep, sa = sl.mode === 'song' || sl.mode === 'album', b = sleepBody(sa ? sl.mode : 'minutes', keys);
  if (sa && S.qstate?.queues?.length) b.queueId = activeQueueId(S);
  if (!sa) b.minutes = Math.max(1 / 60, (sl.remainingSec || 1) / 60);   // keep the remaining time
  let pick = null; try { pick = JSON.parse(sessionStorage.getItem('pm.sleepPick') || 'null'); } catch { }
  try { await api('/sleep', { method: 'POST', body: b }); } catch (e) { toast(e.message || 'That did not work.', true); return; }
  S.sleep = await safe('/sleep') || S.sleep;
  if (pick) { try { sessionStorage.setItem('pm.sleepPick', JSON.stringify({ v: pick.v, endsAt: S.sleep?.endsAt || null })); } catch { } }
  render(); sleepPopRefresh();
}
// HWMP-130: start / stop from the card or the moon popover, for every picked zone (or Everywhere).
async function sleepStart(v) {
  const keys = sleepSelKeys();
  if (v !== 'off') saveSleepPick(keys);
  const b = sleepBody(v, keys);
  // The viewed queue tells End of song which song to time. Everywhere still stops every queue.
  if ((b.mode === 'song' || b.mode === 'album') && S.qstate?.queues?.length) b.queueId = activeQueueId(S);
  try { await api('/sleep', { method: 'POST', body: b }); } catch (e) { toast(e.message || 'That did not work.', true); return false; }
  S.sleep = await safe('/sleep') || S.sleep;
  try { if (v === 'off') sessionStorage.removeItem('pm.sleepPick'); else sessionStorage.setItem('pm.sleepPick', JSON.stringify({ v: String(v), endsAt: S.sleep?.endsAt || null })); } catch { }
  render(); sleepPopRefresh(); return true;
}
// HWMP-130: the moon-button Sleep timer popover (Now Playing bar and full-screen Now Playing, desktop and phone): Applies to pills +
// 15 / 30 / 45 / 60 min, After this song, Off. Shares the picks and the running timer with the Scenes > Sleep timer card.
let sleepPopEl = null;
function sleepPopHtml() {
  const on = sleepOn(), sel = sleepSelKey();
  const opts = [[15, '15 min'], [30, '30 min'], [45, '45 min'], [60, '60 min'], ['song', 'After this song'], ['off', 'Off']];
  return '<div class="h slp5-poph">' + I('moon', 14) + 'Sleep timer</div>' +
    '<div class="slp5-poptgt"><span class="slp5-lbl">Applies to</span><div class="slp5-tg" role="group" aria-label="Sleep timer targets">' + sleepTargetsHtml(sleepSelKeys(), 'data-slpp') + '</div></div>' +
    (on ? '<div class="slp5-popst" role="status">' + esc(sleepStateText()) + '</div>' : '') +
    '<div class="slp5-popo">' + opts.map(([v, l]) => '<button type="button" class="slp5-pill' + (String(v) === sel ? ' on' : '') + (v === 'off' ? ' slp5-off' : '') + '" aria-pressed="' + (String(v) === sel) + '" data-slpv="' + v + '">' + l + '</button>').join('') + '</div>';
}
function sleepPopRefresh() { if (sleepPopEl && sleepPopEl.isConnected) sleepPopEl.innerHTML = sleepPopHtml(); else sleepPopEl = null; }
function sleepPopClose() { if (sleepPopEl) sleepPopEl.remove(); sleepPopEl = null; }
function openSleepPop(a) {
  document.querySelectorAll('.pm-pop, .pm-sheet').forEach(p => p.remove()); sleepPopEl = null;
  const p = document.createElement('div'); p.className = 'glass pm-pop slp5-pop' + (isPhone() ? ' slp5-pop-phone' : ''); p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', 'Sleep timer');
  p.innerHTML = sleepPopHtml(); document.body.append(p); sleepPopEl = p;
  const r = a.getBoundingClientRect();
  if (!isPhone()) { const w = p.offsetWidth, h = p.offsetHeight; p.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.right - w)) + 'px'; p.style.top = Math.max(8, r.top - h - 8) + 'px'; if (r.top - h - 8 < 8) p.style.top = Math.min(innerHeight - h - 8, r.bottom + 8) + 'px'; }
  p.onclick = async e => {
    const z = e.target.closest('[data-slpp]'); if (z) { e.stopPropagation(); await sleepPickZone(z.dataset.slpp || ''); return; }
    const v = e.target.closest('[data-slpv]'); if (v) { e.stopPropagation(); await sleepStart(v.dataset.slpv); }
  };
  setTimeout(() => document.addEventListener('pointerdown', function off(e) { if (!p.contains(e.target)) { if (p === sleepPopEl) sleepPopClose(); else p.remove(); document.removeEventListener('pointerdown', off, true); } }, true));
}
function pageScenes() {
  // Premium r5 (render desktop-scene-editor / desktop-alarm-schedule-editor background): big scene cards with zone chips, alarm cards (time, days, what, zone,
  // volume, fade, snooze, on/off), schedule rows, and the sleep timer. The on/off switch saves at once (PUT /schedules/{id} {enabled}).
  const alarms = S.schedules.filter(isAlarm), other = S.schedules.filter(s => !isAlarm(s));
  const devName = id => { const g = (S.groups || []).find(z => (z.deviceIds || []).includes(id)); return g ? g.name : (S.devices.find(d => d.id === id)?.name || ''); };
  const t12 = t => { const [h, m] = String(t || '0:0').split(':').map(Number); return { hm: ((h % 12) || 12) + ':' + String(m || 0).padStart(2, '0'), ap: h < 12 ? 'AM' : 'PM' }; };
  const zn = a => a.zoneName || (a.payload?.zoneKey ? zoneTargetName(a.payload.zoneKey, S.groups, S.jb) : 'Everywhere');
  // Schedule days come from the server as a digit string ('0123456' = Sun..Sat), but tolerate 7-flag arrays ([1,1,1,1,1,1,1]) too.
  const daysKey = a => { const d = a.days; if (Array.isArray(d)) return d.length === 7 && d.every(x => x === 0 || x === 1 || x === true || x === false) ? d.map((x, i) => x ? String(i) : '').join('') : d.map(String).join(''); return String(d ?? ''); };
  const daysLbl = a => { const k = daysKey(a); return a.onceDate ? 'Once ' + a.onceDate : k === '0123456' ? 'Every day' : k === '12345' ? 'Weekdays' : k === '06' ? 'Weekends' : k === '01234' ? 'Weeknights' : [...k].map(x => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][+x]).filter(Boolean).join(', '); };
  const sw = a => '<div class="sw' + (a.enabled ? ' on' : '') + '" role="switch" tabindex="0" aria-checked="' + !!a.enabled + '" aria-label="' + esc(a.name || 'Alarm') + ' on or off" data-act="sch5on" data-id="' + a.id + '"></div>';
  const menuBtn = (kind, id, name) => '<button type="button" class="ibtn sm sc5menu" data-act="sc5menu" data-kind="' + kind + '" data-id="' + id + '" title="More" aria-label="More options for ' + esc(name || '') + '" aria-haspopup="menu">' + I('dots', 16) + '</button>';
  const plays = a => a.action === 'play' || a.action === 'play_radio';
  const alarmCard = a => { const t = t12(a.time), p = a.payload || {};
    const kv = (k, v) => '<div class="al5kv"><span>' + k + '</span><b>' + v + '</b></div>';
    return '<div class="glass al al5c' + (a.enabled ? '' : ' al5off') + '" data-act="sch5" data-id="' + a.id + '" data-sc5kind="alarm" role="button" tabindex="0">' +
      '<div class="al5hd"><span class="al5kind">' + I('bell', 13) + 'Alarm</span><span class="al5nm">' + esc(a.name || '') + '</span><span class="al5sp"></span>' + sw(a) + menuBtn('alarm', a.id, a.name) + '</div>' +
      '<div class="al5time"><span class="tm">' + t.hm + '</span><span class="ap">' + t.ap + '</span><span class="al5dl">' + esc(daysLbl(a)) + '</span></div>' +
      '<div class="dl" aria-hidden="true">' + ['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => '<span class="' + (!a.onceDate && daysKey(a).includes(String(i)) ? 'on' : '') + '">' + d + '</span>').join('') + (a.onceDate ? '<em>Once ' + esc(a.onceDate) + '</em>' : '') + '</div>' +
      (plays(a) && p.sceneId
        ? '<div class="al5grid s167algrid">' + kv('Scene', '<span class="s167scene">' + esc(S.scenes.find(x => String(x.id) === String(p.sceneId))?.name || 'unavailable') + '</span>') + kv(a.action === 'play_radio' ? 'Station' : 'Plays', esc(p.name || 'music')) +
          kv('Fade in', (p.fadeMin ?? 5) ? (p.fadeMin ?? 5) + ' min' : 'Off') + kv('Snooze', (p.snoozeMin ?? 9) + ' min') +
          (p.autoStopMin ? kv('Stops after', p.autoStopMin + ' min') : '') + '</div>'
      : plays(a)
        ? '<div class="al5grid">' + kv(a.action === 'play_radio' ? 'Station' : 'Plays', esc(p.name || 'music')) + kv('Zone', esc(zn(a))) +
          kv('Volume', (p.startVol ?? 10) + ' \u2192 ' + (p.endVol ?? 40) + '%') + kv('Fade in', (p.fadeMin ?? 5) + ' min') + kv('Snooze', (p.snoozeMin ?? 9) + ' min') +
          (p.autoStopMin ? kv('Stops after', p.autoStopMin + ' min') : '') + '</div>'
        : '<div class="meta">' + esc(a.actionLabel || a.name || '') + '</div>') + '</div>'; };
  const schedWhat = a => { const p = a.payload || {};
    if (a.action === 'scene') { const sc = S.scenes.find(x => String(x.id) === String(p.sceneId)); return 'Runs scene <b>' + esc(sc?.name || 'unavailable') + '</b>'; }
    if (plays(a)) return 'Plays <b>' + esc(p.name || 'music') + '</b> in <b>' + esc(zn(a)) + '</b>';
    if (a.action === 'stop') return 'Stops <b>' + esc(p.zoneKey ? zn(a) : 'everything') + '</b>';
    return esc(a.actionLabel || a.name || ''); };
  const t12s = t => { const x = t12(t); return x.hm + ' ' + x.ap; };
  // HWMP-167: scene schedules: "Weekdays · Scene: Everywhere" then "Starts 7:00 AM · Off 11:00 PM" (either time can be missing).
  const sceneSchedRow = a => { const p = a.payload || {}, sc = S.scenes.find(x => String(x.id) === String(p.sceneId));
    const startOn = a.sceneSchedule ? a.startOn !== false : true, off = a.sceneSchedule ? a.offTime : null;
    const l3 = (startOn ? '<span class="s167nw">Starts <b>' + t12s(a.time) + '</b></span>' : '') + (startOn && off ? ' \u00b7 ' : '') + (off ? '<span class="s167nw">Off <b>' + t12s(off) + '</b></span>' : '');
    return '<div class="glass al al5s' + (a.enabled ? '' : ' al5off') + '" data-act="sch5" data-id="' + a.id + '" data-sc5kind="schedule" role="button" tabindex="0"><div class="al5s-top"><b>' + esc(a.name || daysLbl(a)) + '</b><span class="al5sp"></span>' + sw(a) + menuBtn('schedule', a.id, a.name) + '</div><div class="row al5sr"><span class="ibtn al5sic">' + I('calendar', 18) + '</span><div class="grow"><div class="al5sw"><span class="s167nw">' + esc(daysLbl(a)) + ' <span class="s167sep">\u00b7</span> <span class="s167nw">Scene: <b class="s167scene">' + esc(sc?.name || 'unavailable') + '</b></span></span></div><div class="al5swhat">' + l3 + '</div></div></div></div>'; };
  const schedRow = a => { if (a.action === 'scene') return sceneSchedRow(a); const t = t12(a.time); return '<div class="glass al al5s' + (a.enabled ? '' : ' al5off') + '" data-act="sch5" data-id="' + a.id + '" data-sc5kind="schedule" role="button" tabindex="0"><div class="al5s-top"><b>' + esc(a.name || daysLbl(a)) + '</b><span class="al5sp"></span>' + sw(a) + menuBtn('schedule', a.id, a.name) + '</div><div class="row al5sr"><span class="ibtn al5sic">' + I(a.action === 'scene' ? 'calendar' : 'clock', 18) + '</span><div class="grow"><div class="al5sw">' + esc(daysLbl(a)) + ' \u00b7 ' + t.hm + ' ' + t.ap + '</div><div class="al5swhat">' + schedWhat(a) + '</div></div></div></div>'; };
  // HWMP-167: scene cards are plain (no colour wash), show the scene's icon, and built-in scenes carry a small "Built-in" tag.
  const SC_ICON = { '✨': 'sparkle', '🌙': 'moon', '🎉': 'party', '🎵': 'music', '❤️': 'heart', '⭐': 'star', '🏠': 'home' };
  const sceneIcon = s => s.builtin === 'everywhere' ? 'home' : s.builtin === 'alloff' ? 'moon' : SC_ICON[s.icon] || (typeof s.icon === 'string' && /^[a-z]+$/.test(s.icon) ? s.icon : 'sparkle');
  const sceneCard = (s, i) => '<div class="glass sc sc5card sc5rich s167card' + (s.active ? ' sc5on' : '') + '" data-sc5kind="scene" data-id="' + s.id + '"><div class="bgc" style="background-image:' + grad(i) + '"></div>' +
    '<div class="sc5hd"><span class="s167ic">' + I(sceneIcon(s), 15) + '</span><b>' + esc(s.name) + '</b>' + (s.builtin ? '<span class="s167blt">Built-in</span>' : '') + (s.active ? '<span class="sc5live">' + I('play', 11) + 'Active</span>' : '') + '<span class="al5sp"></span>' + menuBtn('scene', s.id, s.name) + '</div>' +
    sceneDetailHtml(s, devName) + '<div class="row sc5acts"><span class="btn sm' + (s.active ? ' pri' : '') + '" data-act="scene" data-id="' + s.id + '">' + I('play', 14) + 'Run</span><span class="btn sm ghost" data-act="sc5edit" data-id="' + s.id + '">' + I('pencil', 14) + 'Edit</span></div></div>';
  return '<div class="ph"><div><div class="eyebrow">Plan your house</div><h1>Scenes &amp; schedules</h1></div></div><div class="c3 sc5page">' +
    '<section class="sc5sec"><div class="sh"><h3>Scenes</h3><div class="row sc5shb"><span class="btn sm ghost" data-act="capture">From current setup</span><span class="btn sm" data-act="sc5new">' + I('plus', 14) + 'New</span></div></div>' +
    S.scenes.map(sceneCard).join('') +
    (S.scenes.length ? '' : '<div class="empty">No scenes yet. Set up your zones, then choose From current setup.</div>') + '</section>' +
    '<section class="sc5sec"><div class="sh"><h3>Alarms &amp; schedules</h3><div class="row sc5shb"><span class="btn sm" data-act="sch5" data-k="play">' + I('bell', 14) + 'Alarm</span><span class="btn sm ghost" data-act="sch5" data-k="scene">' + I('plus', 14) + 'Schedule</span></div></div>' +
    alarms.map(alarmCard).join('') + other.map(schedRow).join('') +
    (S.schedules.length ? '' : '<div class="empty">No alarms or schedules yet.</div>') + '</section>' +
    '<section class="sc5sec"><div class="sh"><h3>Sleep timer</h3></div>' + sleepCardHtml() +
    '<div class="card ed sc5note"><div class="row">' + I('info', 18) + '<div class="d">Alarms ring on every phone and show a Snooze / Stop banner. Control and Admin users can run scenes.</div></div></div></section></div>';
}
// ---------------- Jukebox
// Dec 16 2026: the Jukebox is not a zone; it plays in the normal zone picked in Start Jukebox (GET /jukebox .zoneKey).
// The Jukebox page shows the Jukebox's own now playing + next songs (GET /jukebox/board = the chosen zone), not the zone this screen controls.
const loadJb = () => safe('/jukebox').then(async j => { S.jukebox = j; S.jbb = j?.running ? await safe('/jukebox/board') : null; render(); });
function jbZoneName() { const j = S.jukebox || {}; if (j.running && (j.speakers || []).length && jb5?.playsOn) return jb5.playsOn(j.speakers, S.groups, S.devices) || null; const k = j.zoneKey; return k ? (S.groups.find(g => 'g:' + g.id === k)?.name || null) : null; }   // HWMP-132: the picked speakers (or their zone)
function pageJukebox() {
// 0.1.8 (Trevor: "the jukebox page itself is playing what's in the now playing bar"): only the Jukebox's own board (GET /jukebox/board = the
// Jukebox's zone). Never the player bar's zone (S.now / S.queue); while the Jukebox is off, nothing is shown as now playing.
const j = S.jukebox || {}, run = !!j.running, jb = run && S.jbb ? S.jbb : null, n = jb ? (jb.now || {}) : {};
  const up = jb ? (jb.next || []).slice(0, 4) : [];
  return '<div class="ph"><div><div class="eyebrow">Party mode · beta</div><h1>Jukebox</h1></div><div class="live">' + (run ? '<span class="chip teal"><span class="dot"></span>Running · ' + (j.guests || 0) + ' guests</span>' : '<span class="chip">Not running</span>') + '<span class="btn" data-act="jb5" data-v="big">' + I('expand', 16) + 'Open big screen</span><span class="btn pri" data-act="jb5" data-v="start">' + (run ? 'Stop Jukebox' : 'Start Jukebox') + '</span></div></div>' +
    '<div class="g2"><div>' + jb5.previewHtml() + '</div>' +
    '<div class="set"><div class="card s"><div class="row"><h3 class="grow">Look</h3><div class="seg"><span class="' + (j.style === 'retro' ? '' : 'on') + '" role="button" tabindex="0" data-act="jbstyle" data-v="modern">Modern</span><span class="' + (j.style === 'retro' ? 'on' : '') + '" role="button" tabindex="0" data-act="jbstyle" data-v="retro">Retro CD</span></div></div><div class="sr"><div class="grow"><b>Plays on</b><small>' + (run ? 'Guests’ songs play on these speakers until the Jukebox stops' : 'Chosen when you start the Jukebox') + '</small></div><span class="chip' + (run && jbZoneName() ? ' teal' : '') + '">' + esc(run ? (jbZoneName() || 'Default') : 'Pick speakers at start') + '</span></div></div>' +
    jb5.rulesHtml() +
    '<div class="card s jb5 jb5card" data-jb5host="look"></div><div class="card s jb5 jb5card" data-jb5host="guest"></div></div></div>';
}
// ---------------- Now Playing (full screen)
// HWMP-58 item 7: Now Playing shows the cover with a live ring around it (default) or the classic visualizer in its place. One slim pill holds the switch
// (Cover | Visualizer) and, in Visualizer mode, the style picker.
const npMode = () => localStorage.getItem('pm.npMode') === 'viz' ? 'viz' : 'cover';
const npPill = () => { const m = npMode(); return '<div class="npill" role="group" aria-label="Now Playing view"><span class="' + (m === 'cover' ? 'on' : '') + '" role="button" tabindex="0" data-act="npshow" data-v="cover">Cover</span><span class="' + (m === 'viz' ? 'on' : '') + '" role="button" tabindex="0" data-act="npshow" data-v="viz">Visualizer</span>' +
  (m === 'viz' ? '<span class="sty" role="button" tabindex="0" data-act="vizpick" aria-label="Visualizer style"><span class="styn">' + esc(S.vizName || 'Style') + '</span>' + I('down', 12) + '</span>' : '') + '</div>'; };
const npStage = (n, phone) => {
  const cov = '<div class="cov" ' + (n?.item || n?.title || n?.liveTitle ? ' data-gk="album" data-gn="' + esc(n?.item?.album || nowTitle(n)) + '" data-ga="' + esc(n?.item?.artist || '') + '"' : zoneGen(curGroup())) + ' style="--cover:' + artOf(n) + '"></div>';
  const ring = '<img src="/premium/art/ring.svg" alt=""><canvas class="pmring" data-vz5="ring" aria-hidden="true"></canvas>', vz = '<div class="cov vizc" data-vz5="viz" aria-hidden="true"></div>';
  if (phone) return '<div class="ringw' + (npMode() === 'viz' ? ' vz' : '') + '">' + (npMode() === 'viz' ? vz : ring + cov) + '</div>';
  return npMode() === 'viz' ? '' : '<div class="ringw">' + ring + '</div>' + cov;   // HWMP-97: desktop Visualizer is the wide landscape stage outside the scaled design
}
const npAnnHtml = () => canTalk() ? '<div class="ann"><span class="micb" data-act="talk" data-target="everywhere" title="Hold to talk to all zones">' + I('mic', 18) + '</span><span class="arr" data-act="annpick">' + I('down', 13) + '</span><span class="tip' + (S.tipFirst ? '' : ' hidden') + '">Hold to talk to all zones</span></div>' : '';;
function pageNp() {
  const n = S.now, pct = n?.durationMs ? livePos() / n.durationMs * 100 : 0, aq = activeQueueObj(S), qv = Math.round(aq?.volume || 0), viz = npMode();
  // HWMP-97 (Trevor, Dec 20 2026): no top-left floating source box; the volume sits centered under the transport; the Main Queue pill,
  // speaker selector and Announce join Sleep / Queue / Close in the bottom-right corner like the Now Playing bar; Visualizer mode is a wide landscape stage.
  return '<div class="amb"><div class="b" data-gk="none" style="--cover:' + artOf(n) + '"></div><div class="s"></div></div>' + '<div class="stg"><div class="dsg">' + npStage(n) + '<div class="info"><h1>' + ttl(nowTitle(n)) + '</h1>' + npSubLine(n, true) + '</div>' + '<div class="ctrl">' + skHtml(n, pct) + '<div class="btns">' + tgb('shuffle', n?.shuffle, I('shuffle'), '', 'Shuffle') + '<span data-act="prev">' + I('prev', 28) + '</span><div class="big" data-act="pp">' + I(isPlaying(n) ? 'pause' : 'play') + '</div><span data-act="next">' + I('next', 28) + '</span>' + repBtn(n, 0) + '</div>' +
    '<div class="npvol">' + I('vol', 18) + '<div class="npvol-t" data-act="qvol" data-id="' + esc(aq.id) + '">' + track(qv) + '</div><b>' + qv + '</b></div>' + '</div>' + '</div></div>' +
    (viz === 'viz' ? '<div class="cov vizc vizland" data-vz5="viz" aria-hidden="true"></div>' : '') +
    npPill() +
    // HWMP-128 (Trevor, Dec 21 2026): Close moves to the top-right corner; the bottom-right corner is one clean row -
    // the quiet split Queue | Speakers pill plus borderless Queue, Sleep and Announce icons.
    '<span class="ibtn npx npclose" data-act="closenp" title="Close" aria-label="Close" role="button">' + I('x', 18) + '</span>' +
    '<div class="tools"><div class="tools-row"><span class="qspk-pill">' + queuePillHtml(S, I, false) + speakerBtnHtml(S, I) + '</span><span class="ibtn" data-go="queue" title="Queue" aria-label="Queue">' + I('queue') + '</span><span class="ibtn' + (sleepOn() ? ' slp-on' : '') + '" title="Sleep timer" data-act="sleep">' + I('moon') + '</span>' + npAnnHtml() + '</div></div>';
}
// ---------------- HWMP-165: Settings search (desktop "Search all settings" and phone "Search settings")
// Typing shows matching settings from every Settings group, with where each one lives. Picking a result opens that
// Settings page (and tab), scrolls to the card or control and highlights it for a moment. Escape or clearing the box
// goes back to the normal Settings view. Ctrl K still focuses the box.
// Entry: [title, group, tab, where, keywords, find, phoneOnly]
//   find = text of the card title (h3) or row label (b) to scroll to; several alternatives separated by '|'.
const SS_INDEX = [
  ['Add a device', 'zones', '', 'Devices & zones', 'airplay cast dlna chromecast google tv lg sonos speaker device discover network', 'Add a device'],
  ['Pair a phone or a PC player', 'share', '', 'Sharing & access', 'pair pairing code qr token pc player phone approve', 'Pair a phone or a PC player'],
  ['AirPlay & Spotify Connect', 'zones', '', 'Devices & zones', 'airplay spotify connect sonos receiver mac iphone sender', 'AirPlay & Spotify Connect'],
  ['AirPlay on / off', 'zones', '', 'Devices & zones › AirPlay & Spotify Connect', 'airplay switch enable disable receiver everywhere', 'AirPlay & Spotify Connect'],
  ['Spotify Connect', 'zones', '', 'Devices & zones › AirPlay & Spotify Connect', 'spotify premium connect', 'AirPlay & Spotify Connect'],
  ['AirPlay 2 speakers', 'zones', '', 'Devices & zones › AirPlay & Spotify Connect', 'airplay 2 sonos wiim tv experimental udp firewall windows', 'AirPlay & Spotify Connect'],
  ['Buffered audio (AAC)', 'zones', '', 'Devices & zones › AirPlay & Spotify Connect', 'airplay buffered aac pause seek realtime uncompressed', 'AirPlay & Spotify Connect'],
  ['AirPlay boost', 'zones', '', 'Devices & zones › AirPlay & Spotify Connect', 'airplay boost level db loudness volume', 'AirPlay & Spotify Connect'],
  ['Spotify Connect boost', 'zones', '', 'Devices & zones › AirPlay & Spotify Connect', 'spotify boost level db loudness volume', 'AirPlay & Spotify Connect'],
  ['Limiter on AirPlay, Spotify and inputs', 'zones', '', 'Devices & zones › AirPlay & Spotify Connect', 'limiter peaks boost loud airplay spotify inputs', 'AirPlay & Spotify Connect'],
  ['Delay defaults', 'zones', '', 'Devices & zones', 'delay latency sync bluetooth wired hdmi airplay dlna ms', 'Delay defaults'],
  ['Calibration', 'zones', '', 'Devices & zones', 'calibrate calibration microphone mic delay sync test sound level by ear', 'Calibration'],
  ['Phone role', 'zones', '', 'Devices & zones', 'phone role remote only plays audio silent', 'Phone role', true],
  ['This phone: Plays audio / Control only', 'settings', '', 'Settings', 'phone role remote only plays audio silent', 'This phone', true],
  ['Crossfade', 'sound', '', 'Sound', 'crossfade blend gapless transition seconds', 'Crossfade'],
  ['Volume leveling (ReplayGain)', 'sound', '', 'Sound', 'replaygain replay gain leveling loudness r128 album', 'Volume leveling (ReplayGain)'],
  ['Streaming quality', 'sound', '', 'Sound', 'quality stream bitrate sample rate 48 96 khz studio', 'Streaming quality'],
  ['Announcements', 'sound', '', 'Sound', 'announce announcement chime talk loudness microphone', 'Announcements'],
  ['Music folders', 'music', 'folders', 'Music › Folders & view', 'music folders library scan shares nas network', 'Music folders'],
  ['Network share logins (NAS)', 'music', 'folders', 'Music › Folders & view', 'nas smb share login password network', 'Network share logins (NAS)'],
  ['Remote libraries', 'music', 'folders', 'Music › Folders & view', 'remote library subsonic navidrome jellyfin other server', 'Remote libraries'],
  ['Library view', 'music', 'folders', 'Music › Folders & view', 'library view tiles list tile size sort', 'Library view'],
  ['Online art', 'music', 'art', 'Music › Artwork & history', 'artwork art covers online photos', 'Online art'],
  ['AcoustID / Chromaprint', 'music', 'art', 'Music › Artwork & history', 'acoustid chromaprint tags fingerprint lookup', 'AcoustID / Chromaprint (tag auto-fill)'],
  ['Listening history', 'music', 'art', 'Music › Artwork & history', 'history listening played scrobble', 'Listening history'],
  ['Last.fm', 'music', 'art', 'Music › Artwork & history', 'lastfm last.fm scrobble', 'Last.fm'],
  ['Theme', 'look', '', 'Appearance', 'theme color colour dark light preset custom', 'Theme'],
  ['Display size', 'look', '', 'Appearance', 'display size scale zoom text bigger', 'Display size'],
  ['Glass effects', 'look', '', 'Appearance', 'glass transparency blur tint solid effects', 'Glass effects'],
  ['Reduce motion', 'look', '', 'Appearance › Effects', 'effects motion animation reduce', 'Effects'],
  ['Slider style', 'look', '', 'Appearance › Controls', 'slider style gradient flat controls', 'Controls'],
  ['Home network', 'share', '', 'Sharing & access', 'home network private public', 'Home network'],
  ['Phone & HTTPS', 'share', '', 'Sharing & access', 'https secure certificate microphone announce phone iphone', 'Phone & HTTPS'],
  ['Away-from-home access (Tailscale)', 'share', '', 'Sharing & access', 'tailscale remote away internet https', 'Away-from-home access (Tailscale)'],
  ['Advanced', 'share', '', 'Sharing & access', 'advanced redirect https', 'Advanced'],
  ['Users', 'pc', 'accounts', 'This server › Accounts & password', 'users accounts admin password pin role add user sign in', 'Users'],
  ['This device', 'pc', 'accounts', 'This server › Accounts & password', 'this device sign out account', 'This device'],
  ['Roles', 'pc', 'accounts', 'This server › Accounts & password', 'roles admin user permissions', 'Roles'],
  ['Paired devices & tokens', 'pc', 'accounts', 'This server › Accounts & password', 'paired devices tokens revoke ip address unpair', 'Paired devices & tokens'],
  ['Back up now', 'pc', 'backup', 'This server › Backup', 'backup back up restore', 'Back up now'],
  ['Export or import a file', 'pc', 'backup', 'This server › Backup', 'export import backup file', 'Export or import a file'],
  ['Saved backups', 'pc', 'backup', 'This server › Backup', 'backup saved restore', 'Saved backups on this PC|Saved backups'],
  ['Reset sections', 'pc', 'backup', 'This server › Backup', 'reset defaults sections', 'Reset sections'],
  ['Getting started', 'pc', 'diag', 'This server › Diagnostics', 'getting started checklist setup', 'Getting started'],
  ['Status', 'pc', 'diag', 'This server › Diagnostics', 'status health diagnostics version', 'Status'],
  ['Receivers (AirPlay & Spotify)', 'pc', 'diag', 'This server › Diagnostics', 'receivers airplay spotify restart orphans receiver status', 'Receivers (AirPlay & Spotify)'],
  ['Network check', 'pc', 'diag', 'This server › Diagnostics', 'network check ports firewall diagnostics', 'Network check'],
  ['Devices', 'pc', 'diag', 'This server › Diagnostics', 'devices speakers players ip address revoke forget diagnostics', 'Devices'],
  ['About', 'pc', 'about', 'This server › About', 'about version whats new', 'WavWiz'],
  ['What’s new', 'pc', 'about', 'This server › About', 'whats new changelog changes', 'What’s new'],
  ['Privacy', 'pc', 'about', 'This server › About', 'privacy data', 'Privacy'],
  ['Licenses and source', 'pc', 'about', 'This server › About', 'licenses source mit open source', 'Licenses and source'],
  ['Scenes & schedules', 'scenes', '', 'Settings', 'scenes schedules alarms sleep timer', '', true],
  ['Jukebox', 'jukeboxpage', '', 'Settings', 'jukebox guests party host pin', '', true],
  ['Help', 'getting', '', 'Settings', 'help guide troubleshooting', '', true],
];
const ssNorm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, '');
function ssActive() { return !!(S.ssQ && S.ssQ.trim()); }
function ssAttrs() { return ' data-setsearch autocomplete="off" spellcheck="false" role="searchbox" aria-label="Search settings" value="' + esc(S.ssQ || '') + '"'; }
function ssHits() {
  const words = ssNorm(S.ssQ).split(/\s+/).filter(Boolean); if (!words.length) return [];
  const phone = isPhone();
  return SS_INDEX.map((e, i) => ({ e, i })).filter(({ e }) => phone || !e[6]).map(x => {
    const t = ssNorm(x.e[0]), kw = ssNorm(x.e[4] + ' ' + x.e[3]);
    if (!words.every(w => t.includes(w) || kw.includes(w))) return null;
    const q = words.join(' ');
    const score = t === q ? 0 : t.startsWith(q) ? 1 : t.includes(q) ? 2 : words.every(w => t.includes(w)) ? 3 : 4;
    return { ...x, score };
  }).filter(Boolean).sort((a, b) => a.score - b.score || a.i - b.i);
}
function ssResultsHtml() {
  const hits = ssHits(), q = esc((S.ssQ || '').trim());
  return '<div class="ssres" role="listbox" aria-label="Settings search results"><div class="ssres-h">' + (hits.length ? hits.length + (hits.length === 1 ? ' setting' : ' settings') + ' match “' + q + '”' : 'No settings match “' + q + '”') + '</div>' +
    hits.map(({ e, i }) => '<div class="sshit" role="option" tabindex="0" data-act="sspick" data-i="' + i + '"><span class="grow"><b>' + esc(e[0]) + '</b><small>' + esc(e[3]) + '</small></span>' + I('right', 16) + '</div>').join('') + '</div>';
}
// Open the Settings page (and tab) an entry lives on.
function ssOpen(g, tab) {
  const phone = isPhone();
  if (g === 'scenes' || g === 'jukeboxpage' || g === 'getting') { if (g === 'getting') { go('settings'); } return openClassic(g); }
  go('settings');
  if (g === 'settings') { if (phone) S.psub = ''; return render(); }
  S.setGroup = g;
  if (phone) S.psub = g === 'zones' ? 'zonesadv' : g;
  if (g === 'music') S.musTab = tab || 'folders';
  if (g === 'pc') { S.pcTab = tab || 'accounts'; pc5?.load(true); }
  if (g === 'zones' || g === 'sound') set5.load();
  render();
}
function ssLocate(find) {
  const alts = find.split('|').map(ssNorm).filter(Boolean);
  const cards = [...root.querySelectorAll('.card, .glass, .sr2')].filter(e => e.offsetParent);
  for (const a of alts) {
    for (const c of cards) { const h = c.querySelector('h3'); if (h && ssNorm(h.textContent).trim().startsWith(a)) return c; }
    for (const c of cards) { const h = c.querySelector('.dh, b'); if (h && ssNorm(h.textContent).trim().startsWith(a)) return c; }
  }
  return null;
}
function ssReveal(find) {
  if (!find) return;
  let n = 0;
  const tick = () => {
    const el = ssLocate(find);
    if (el) {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      el.classList.remove('ss-hit'); void el.offsetWidth; el.classList.add('ss-hit');
      setTimeout(() => el.classList.remove('ss-hit'), 2400);
      return;
    }
    if (++n < 30) setTimeout(tick, 120);
  };
  setTimeout(tick, 80);
}
function ssClear(focus) {
  S.ssQ = '';
  root.querySelectorAll('[data-setsearch]').forEach(i => { i.value = ''; delete i.dataset.pmEdited; });
  render();
  if (focus) root.querySelector('[data-setsearch]')?.focus({ preventScroll: true });
}
function ssInstall() {
  root.addEventListener('input', e => { if (!e.target.matches?.('[data-setsearch]')) return; S.ssQ = e.target.value; render(); });
  root.addEventListener('keydown', e => {
    const t = e.target; if (!t.matches?.('[data-setsearch]')) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); ssClear(true); }
    else if (e.key === 'Enter') { e.preventDefault(); const h = ssHits()[0]; if (h) ssPick(h.i); }
    else if (e.key === 'ArrowDown') { const r = root.querySelector('.sshit'); if (r) { e.preventDefault(); r.focus(); } }
  });
  root.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('.sshit, .sspair .s5lnk, .s5apdiag .s5lnk')) { e.preventDefault(); e.target.click(); } });
}
function ssPick(i) {
  const e = SS_INDEX[i]; if (!e) return;
  S.ssQ = '';
  root.querySelectorAll('[data-setsearch]').forEach(i => { i.value = ''; delete i.dataset.pmEdited; });
  ssOpen(e[1], e[2]);
  ssReveal(e[5]);
}
// ---------------- Settings
const GROUPS = [['music', 'music', 'Music', 'Folders, shares, artwork, history'], ['zones', 'rooms', 'Devices &amp; zones', 'Pair, add, AirPlay, sync and calibrate'], ['sound', 'sound', 'Sound', 'Transitions, loudness, quality'], ['look', 'palette', 'Appearance', 'Theme, display size, effects'], ['share', 'users', 'Sharing &amp; access', 'Phones, away from home, HTTPS'], ['pc', 'system', 'This server', 'Backup, password, health, about']];
const GROUP_BODY = {
  zones: { d: 'Connect the gear you own. Everything works together: PCs, phones, AirPlay, Cast and DLNA speakers.', adv: ['Delay defaults', 'Paired devices &amp; tokens', 'Phone role', 'AirPlay boost', 'Spotify Connect boost'] },
  music: { d: 'Where your music lives and how WavWiz finds artwork.', cards: [['Music folders', 'Folders and network shares WavWiz scans.', 'library'], ['Network share logins', 'Saved NAS logins.', 'library'], ['Remote libraries', 'Other WavWiz or Subsonic servers.', 'library'], ['Library view', 'Tiles or list, tile size.', 'library']], adv: ['AcoustID / Chromaprint', 'Online art', 'Listening history', 'Last.fm'] },
  sound: { d: 'How songs flow and how loud they play.', cards: [['Crossfade', 'Blend the end of one song into the next.', 'playback'], ['Volume leveling', 'ReplayGain keeps songs at the same loudness.', 'playback'], ['Streaming quality', 'Quality for phones and remote players.', 'playback'], ['Live limiter', 'Stops sudden loud peaks.', 'playback']], adv: ['AirPlay / Spotify boost', 'EQ display style'] },
  look: { d: 'Make it yours.', cards: [['Theme', '10 presets plus Custom.', 'appearance'], ['Display size', 'Scale the whole app.', 'appearance'], ['Glass effects', 'Turn transparency off for a solid look.', 'glass']], adv: ['Effects', 'Slider style'] },
  share: { d: 'Phones, guests and away-from-home access.', cards: [['Pair a phone', 'Approve a phone or type its code.', 'devices'], ['Away from home', 'Tailscale and remote HTTPS.', 'network'], ['Jukebox', 'Now on the Jukebox page.', 'jukeboxpage'], ['Phone &amp; HTTPS set-up', 'Microphone and Announce on phones need HTTPS.', 'network']], adv: ['Home network Private / Public', 'Redirect'] },
  pc: { d: 'Backups, the admin password and health checks.', cards: [['Backup', 'Save or restore everything.', 'general'], ['Administrator password', 'Change the admin password.', 'general'], ['Diagnostics', 'Health checks and fixes.', 'diag'], ['About', PRODUCT.display(S.auth?.appVersion), 'about']], adv: ['Reset sections', 'Export settings'] },
};
function zonesSettingsTopCards() {
  return '<div class="card"><h3>Add a device</h3><div class="d">WavWiz finds what\'s on your network.</div><div class="addg"><div class="ab" data-act="classic" data-what="addspk"><span class="ic">' + I('cast', 20) + '</span><div>AirPlay or Cast<small>Found on network</small></div></div><div class="ab" data-act="classic" data-what="addspkdlna"><span class="ic">' + I('wifi', 20) + '</span><div>DLNA speaker<small>Found on network</small></div></div></div><div class="row" style="margin-top:14px"><span class="btn sm pri" data-act="classic" data-what="addspk">' + I('plus', 14) + 'Add a device</span></div></div>' +
    // HWMP-165: pairing lives in Sharing & access only (that card has the QR code and server address); this small link opens it.
    '<div class="sspair"><span class="s5lnk" role="link" tabindex="0" data-act="ssgo" data-g="share" data-find="Pair a phone or a PC player">' + I('users', 15) + 'Pair a phone or a PC player</span><small>Pairing codes, the QR code and the server address are in Sharing &amp; access.</small></div>';
}
function pageSettings() {
  const k = S.setGroup, G = GROUPS.find(x => x[0] === k), B = GROUP_BODY[k];
  let cards;
  if (k === 'zones') cards = zonesSettingsTopCards() + set5.zonesAdv(false);
  else if (k === 'sound') cards = set5.sound();
  else if (k === 'share') cards = share5.page();
  else if (k === 'look') cards = look5.basic() + look5.advanced();
  else if (k === 'music') cards = S.musTab === 'art' ? mus5.art() : mus5.folders();
  else if (k === 'pc') { const tb = S.pcTab || 'accounts'; cards = tb === 'about' ? pc5.about() : tb === 'diag' ? pc5.diag() : tb === 'backup' ? bk5.page() : (accounts ? accounts.html() : ''); }
  else if (k !== 'zones') cards = (k === 'pc' && accounts ? accounts.html() : '') + B.cards.map(([t, d, w]) => '<div class="card" data-act="' + (w === 'glass' ? 'glass' : 'classic') + '" data-what="' + w + '"><h3>' + t + '</h3><div class="d">' + d + '</div><div class="row" style="margin-top:14px"><span class="btn sm">' + (w === 'glass' ? (H.classList.contains('noglass') ? 'Turn glass on' : 'Turn glass off') : 'Open') + '</span></div></div>').join('');
  return '<section><div class="eyebrow">' + esc(PRODUCT.display(S.auth?.appVersion)) + '</div><h1>Settings</h1><div class="glass srch2">' + I('search', 18) + '<input class="pmin" data-setsearch placeholder="Search all settings"' + ssAttrs() + '><kbd>Ctrl K</kbd></div>' +
    GROUPS.map(([gk, ic, t, s]) => '<div class="g' + (gk === k ? ' on' : '') + '" data-setg="' + gk + '"><div class="gi">' + I(ic, 19) + '</div><div><b>' + t + '</b><small>' + s + '</small></div></div>').join('') +
    '</section>' +
    '<section><div class="phh"><div><div class="eyebrow">Settings</div><h1 style="margin:6px 0 0">' + G[2] + '</h1><p>' + (k === 'share' ? 'Phones, pairing, away-from-home access and HTTPS.' : k === 'look' ? 'Make it yours. Everything here applies to this device only.' : k === 'music' ? (S.musTab === 'art' ? 'Artwork, tag lookup and listening history.' : 'Where your music lives and how the Library looks.') : k === 'pc' ? ({ about: 'Version, what’s new, privacy and licenses.', diag: 'Health checks and fixes.', backup: 'Save or restore everything.', accounts: 'Who can use WavWiz: user accounts, roles, and paired devices.' })[S.pcTab || 'accounts'] : B.d) + '</p></div>' + (k === 'pc' ? pc5.tabs(S.pcTab || 'accounts') : k === 'music' ? mus5.tabs(S.musTab || 'folders') : '') + '</div>' +
    (ssActive() ? ssResultsHtml() : '<div class="cards">' + cards + '</div>') +
'</section>';
}
function pageHelp() {
  if (S.gsOpen && gs5) return gs5.page();   // Dec 25 2026 (Trevor): the detailed Getting started page
  const c = [['Getting started', 'Set up zones, add speakers and play your first song.', 'getting'], ['What\'s new', 'Changes in ' + PRODUCT.display(S.auth?.appVersion) + '.', 'about'], ['Keyboard shortcuts', 'Space play/pause · Ctrl K search · ← → seek · Ctrl Z undo queue change.', ''], ['Diagnostics', 'Health checks for speakers, network and helpers.', 'diag']];
  return '<div class="ph"><div><div class="eyebrow">Help</div><h1>Help</h1></div></div><div class="cards" style="display:grid;grid-template-columns:1fr 1fr;gap:20px">' + c.map(([t, d, w]) => '<div class="card"' + (w ? ' data-act="classic" data-what="' + w + '"' : '') + '><h3>' + t + '</h3><div class="d">' + d + '</div></div>').join('') + '</div>';
}
const PAGES = { home: pageHome, zones: pageZones, library: pageLibrary, queue: pageQueue, scenes: pageScenes, jukebox: pageJukebox, np: pageNp, settings: pageSettings, help: pageHelp };

// ------------------------------------------------------------------ phone (html.handset): phone renders, phone/src
const PTABS = [['home', 'home', 'Home'], ['zones', 'rooms', 'Devices'], ['library', 'library', 'Library'], ['queue', 'queue', 'Queue'], ['settings', 'sliders', 'Settings']];
function phoneTabs() { const a = S.route === 'accounts' ? 'settings' : S.route === 'scenes' ? 'zones' : S.route === 'np' ? 'home' : S.route; return '<nav class="glass tabs">' + PTABS.map(([k, i, l]) => '<div class="t' + (a === k ? ' on' : '') + '" data-go="' + k + '">' + I(i, 23) + '<span>' + l + '</span></div>').join('') + '</nav>'; }
function phoneMini() {
  const n = S.now, g = curGroup(), pct = n?.durationMs ? livePos() / n.durationMs * 100 : 0;
  return '<div class="glass mp" data-act="np"><div class="art" ' + (n?.item || n?.title || n?.liveTitle ? ' data-gk="album" data-gn="' + esc(n?.item?.album || nowTitle(n)) + '" data-ga="' + esc(n?.item?.artist || '') + '"' : zoneGen(g)) + ' style="--cover:' + artOf(n) + '"></div><div class="grow" style="min-width:0;overflow:hidden">' + ttl(nowTitle(n), 'font-size:13px;font-weight:600') + '<small>' + ttl([nowArtist(n)].filter(Boolean).join(' · ')) + '</small></div>' + speakerBtnHtml(S, I) + '<span class="pbtn" data-act="pp">' + I(isPlaying(n) ? 'pause' : 'play', 15) + '</span><span class="nx" data-act="next">' + I('next', 17) + '</span><i class="pg"><u style="width:' + pct + '%"></u></i></div>';
}
// Premium Phase 3 (Dec 19 2026, Trevor): phone Home is music-only too: no zone cards, no "Your zones", no scenes / + New / Pause all
// strip (Pause all, + New zone and + New scene stay on the Zones tab). Header keeps search, clock, pencil; the pencil opens Zones.
function phoneHome() {
  return '<div class="pg"><div class="hdr phhome"><div class="grow"><div class="eyebrow">' + timeOfDay() + '</div><h1>Home</h1></div><span class="ibtn" data-act="phsearch" aria-label="Search">' + I('search', 19) + '</span><span class="ibtn" data-act="classic" data-what="scenes" role="button" aria-label="Scenes, alarms & schedules" title="Scenes, alarms & schedules">' + I('clock', 19) + '</span><span class="ibtn" data-act="zoneedit" role="button" aria-label="Devices" title="Devices">' + I('pencil', 18) + '</span></div>' +
    homeShelves() + '</div>';
}
function phoneZonePanel(g) {
  const n = g.now || {}, sp = speakersOf(g);
  const sel = selSpk(g), d0 = sel; if (sel) zone5?.load(g); const o0 = d0 && outOf(d0), dp = S.dsp?.[d0?.activeDeviceId], dj = dp?.json, gr = dj?.graphicDb || [], room = dj?.room, fir = dj?.fir;
  const dly = o0 && !o0.notCalibrated ? o0.latencyMs : null, dpct = dly != null ? Math.max(0, Math.min(100, dly / 150 * 100)) : 0;
  const fmtDb = v => { const x = +(v || 0); return (x < 0 ? '−' : '') + Math.abs(x).toFixed(1); };
  const meas = o0?.measuredAt ? 'Last measured' + (o0.measuredWith === 'phone' ? ' by phone' : o0.measuredWith ? ' by microphone' : '') + ' · ' + new Date(o0.measuredAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '';
  const bp = !!o0?.bitPerfect, conn = d0 ? ({ usb: 'USB DAC' }[o0?.kind] || connOf(d0, false)) : '';
  return '<div class="scrim" style="position:absolute;inset:0" data-act="closezone"></div><div class="zsheet" data-zsheet-id="' + esc(g.id) + '"><div class="grab" data-act="closezone"></div><div class="sbody"><div class="shd"><div class="grow"><div class="eyebrow">Zone</div><h2>' + esc(g.name) + '</h2></div><span class="ibtn plain x" data-act="closezone">' + I('x', 20) + '</span></div>' +
    '<div class="row" style="gap:8px;margin-top:8px">' + playChip(g) + gchip(g, false) + fmtChip(fmtShort(S.now)) + '</div>' +
    zoneMoveRow(g) + (canTalk() ? '<div class="talk" data-act="talk" data-target="' + g.id + '"><span class="micb">' + I('mic', 20) + '</span><div class="grow"><b>' + (isPhone() ? 'Tap to talk to ' : 'Hold to talk to ') + esc(g.name) + '</b><small>' + (isPhone() ? 'Tap again to send · chime, then music turns down' : 'Release to send · chime, then music turns down') + '</small></div></div>' : '') +
    '<div class="fr"><div><div class="l">Volume <span>' + Math.round(g.volume || 0) + '</span></div><div data-act="gvol" data-id="' + g.id + '">' + track(Math.round(g.volume || 0)) + '</div></div>' + capCtl(g) + '<div class="row" style="gap:10px"><span class="btn sm" data-act="mute" data-id="' + g.id + '">' + I('vol', 14) + (g.muted ? 'Unmute' : 'Mute') + '</span><span class="btn sm" data-act="testsound" data-id="' + g.id + '">Test sound</span></div></div>' +
    '<h4 class="sec">Speakers in this zone</h4>' + sppHtml(g, true) + (sel ? '' : '<div class="zovph">' + zoneOverview(g) + '</div>') +
    (sel ? '<div class="r5 z5sheet">' + (zone5?.sheet(g) || '') + '</div>' : '<div class="nt wholenote">Sound, timing and output are set per speaker — pick one.</div>') +
    '<div style="height:40px"></div></div></div>';
}
function phoneNp() {
  const n = S.now, aq = activeQueueObj(S), qv = Math.round(aq?.volume || 0), pct = n?.durationMs ? livePos() / n.durationMs * 100 : 0;
  return '<div class="amb"><div class="b" data-gk="none" style="--cover:' + artOf(n) + '"></div><div class="s"></div></div><div class="npw"><div class="nph"><span class="ibtn" data-act="closenp">' + I('down', 20) + '</span>' + npPill() + '<span class="ibtn' + (sleepOn() ? ' slp-glow' : '') + '" data-act="npmore"' + (sleepOn() ? ' title="Sleep timer on"' : '') + '>' + I('dots', 20) + '</span></div>' +
    npStage(n, true) + '<div class="info"><h1>' + ttl(nowTitle(n)) + '</h1>' + npSubLine(n, true, true) + '</div>' +
    skHtml(n, pct) +
    '<div class="btns">' + tgb('shuffle', n?.shuffle, I('shuffle', 22), '', 'Shuffle') + '<span data-act="prev">' + I('prev', 28) + '</span><div class="big" data-act="pp">' + I(isPlaying(n) ? 'pause' : 'play', 28) + '</div><span data-act="next">' + I('next', 28) + '</span>' + repBtn(n, 22) + '</div>' +
    '<div class="vrow"><div class="bvol">' + I('vol', 19) + '<div style="flex:1" data-act="qvol" data-id="' + esc(aq.id) + '">' + track(qv) + '</div><span>' + qv + '</span></div>' + (canTalk() ? '<div class="ann"><span class="micb" data-act="talk" data-target="everywhere">' + I('mic', 20) + '</span><span class="arr" data-act="annpick">' + I('down', 14) + '</span><span class="tip' + (S.tipFirst ? '' : ' hidden') + '">Press to talk to all zones</span></div>' : '') + '</div></div>';
}
function phoneLibrary() {
  // Dec 15 2026: an open album / remote artist is a page of its own on the phone too (tap an album tile or row; Back or the edge swipe returns)
  if (S.la && S.libTab === 'music') return '<div class="pg">' + laBody() + '</div>';
  if (RM.open && S.libTab === 'music' && (S.libSearch || !srcRemoteOnly())) return '<div class="pg">' + rmOpenBody() + '</div>';
  if (S.libList && S.libTab === 'music') return '<div class="pg"><div class="hdr"><div class="grow"><div class="eyebrow">From Home</div><h1>' + esc(S.libList.title) + '</h1></div></div>' + libListBody() + '</div>';
  if (S.libTool && S.libTab === 'music' && !S.libSearch) return '<div class="pg">' + tools5.page() + '</div>';
  const songs = S.albums.reduce((a, x) => a + (x.tracks || 0), 0);
  // Dec 14 2026 (Trevor, iPhone: "After I search also the page gets misaligned"): the search state keeps EXACTLY the normal phone header
  // (eyebrow with the song count, title, one full-width search box, the tab row + ... on one row); only the body becomes the results.
  const tab = S.libTab, tq = (S.phQ && S.phQ[tab]) || '', music = tab === 'music';
  const eyebrow = music ? 'Your music · ' + songs.toLocaleString('en-US') + ' songs' : tab === 'playlists' ? plural5(S.playlists.length, 'playlist') : tab === 'radio' ? plural5(S.radio.length, 'saved station') : plural5(S.inputs.length, 'input');
  // HWMP-105: the pinned header wrapper is part of the phone Library markup (pinLibrary used to add it only to the live DOM), so a morph sees the
  // same structure as the page on screen; otherwise every morph put the header rows back out and replaced the artist hero and its covers.
  return '<div class="pg"><div class="lib-stick"><div class="hdr libhdr91"><div class="eyebrow">' + eyebrow + '</div><div class="libhline"><h1>Library</h1>' + (music ? phLibTools() : '') + '</div></div>' + phSearchBox(music ? (S.libSearch ? S.libSearch.q : '') : tq) +
    '<div class="t4row"><div class="tabs2 t4">' + [['music', 'music', 'Music'], ['playlists', 'list', 'Playlists'], ['radio', 'radio', 'Radio'], ['inputs', 'sound', 'Inputs']].map(([k, i, l]) => '<span class="' + (S.libTab === k ? 'on' : '') + '" data-lib="' + k + '">' + I(i) + l + '</span>').join('') + '</div><span class="ibtn libtools5" data-act="libtools" role="button" tabindex="0" aria-label="Library tools">' + I('sliders', 20) + '</span></div>' +
    (music ? '<div class="pills sc3">' + PILLS.map(([k, l]) => '<span class="' + (S.libPill === k ? 'on' : '') + '" data-pill="' + k + '">' + l + '</span>').join('') + '</div>' : '') + '</div>' +
    (tab === 'playlists' ? phonePlaylists(tq)
      : tab === 'radio' ? phoneRadio(tq)
      : tab === 'inputs' ? phoneInputs(tq)
      : S.libSearch ? searchResultsBody(S.libSearch)
      : srcRemoteOnly() ? remoteBody() : srcBoth() ? mergedBody() : lib5.sortCap() + lib5.body()) + '</div>' +
    (S.libSearch || !music || S.l5?.filter || RM.open ? '' : '<div class="glass abc' + (abcSortedAlpha() ? '' : ' abcoff') + '">' + [...'#ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map(c => '<span data-abc="' + c + '">' + c + '</span>').join('') + '</div>');
}
const plural5 = (n, w) => (n || 0).toLocaleString('en-US') + ' ' + w + (n === 1 ? '' : 's');
const phMatch = (q, ...xs) => { const l = lc(q); return !l || xs.some(x => lc(x).includes(l)); };
function phonePlaylists(q) {
  if (S.openPl) return playlistDetailBody();
  const rows = S.playlists.filter(p => phMatch(q, p.name)), top = plio5 ? plio5.phoneRow() : '';
  if (!rows.length) return top + '<div class="empty">' + (q ? 'No playlists match “' + esc(q) + '”.' : 'No playlists yet.') + '</div>';
  return top + '<div class="agrid">' + rows.map(p => '<div class="al" data-pl="' + p.id + '" data-act="openpl"><div class="art' + (p.artTrackId ? '' : ' noart') + '" data-gk="album" data-gn="' + esc(p.name) + '" style="--cover:' + artTrack(p.artTrackId) + '"></div><b>' + esc(p.name) + '</b><span>' + (p.count ?? '') + ' songs</span></div>').join('') + '</div>';
}
function phoneInputs(q) {
  // HWMP-118: only inputs that are turned on (a turned-off input is never listed as playable here; admins turn inputs on with "Turn on another input"),
  // drawn as the same redesigned cards as the desktop, one per row.
  const rows = inputsShown(S.inputs).filter(x => phMatch(q, x.name, x.pcName)), adm = role() === 'admin';
  const more = !q && adm ? '<div class="glass where" role="button" tabindex="0" data-act="inturnon" style="border-style:dashed"><span class="dot"></span><div class="grow"><b>Turn on another input</b><small>Admin · pick a PC input to show here</small></div>' + I('plus', 16) + '</div>' : '';
  const intro = q ? '' : '<div class="in5intro ph">' + I('info', 15) + '<span>' + esc(INPUTS_INTRO) + '</span></div>';
  if (!rows.length) return intro + '<div class="empty">' + (q ? 'No inputs match “' + esc(q) + '”.' : esc(S.inputsNote || 'No inputs are turned on yet.')) + '</div>' + more;
  const qNameOf = x => (S.qstate?.queues || []).find(q => q.id === x.groupId)?.name || activeQueueObj(S).name;
  return intro + '<div class="pg-inputs in5phone">' + rows.map(x => inputCardHtml(x, { I, esc, adm, queueName: qNameOf(x) })).join('') + '</div>' + more;
}
// Dec 14 2026 (Trevor, iPhone Library > Radio: typing "Lofi" showed the music filters and an empty page): saved stations (filtered by the
// search box) and the online Radio Browser directory, like the desktop "Find a station". Directory hits play (saved first) and can be saved.
function phoneRadio(q) {
  const playingId = isRadio(S.now?.item) ? (S.now.item.radioId ?? S.now.item.refId ?? null) : null;
  const saved = S.radio.filter(r => phMatch(q, r.name, r.genre, r.tags));
  let h = '<div class="sh"><h3>' + (q ? 'Saved stations' : 'Your stations') + ' <span class="dim">' + saved.length + '</span></h3><span class="quiet"><span data-act="classic" data-what="radioadd">' + I('plus', 15) + 'Add station</span></span></div>';
  h += saved.length ? '<div class="agrid">' + saved.map((r, i) => '<div class="al stn" data-act="playradio" data-id="' + r.id + '" title="' + stTip(r) + '"><div class="art" style="--stg:' + grad(i) + ';background:' + grad(i) + ';display:grid;place-items:center;font-size:30px;font-weight:700"><span>' + esc(initials(r.name)) + '</span>' + stLogo(r) + '<span class="tinyp rplay" role="button" tabindex="0" aria-label="Play ' + esc(r.name) + '" data-act="playradio" data-id="' + r.id + '">' + I('play') + '</span>' + '</div><b>' + esc(r.name) + '</b><span>' + (playingId === r.id ? 'Playing · ' : '') + esc(r.genre || r.tags || '') + '</span></div>').join('') + '</div>'
    : '<div class="empty">' + (q ? 'No saved stations match “' + esc(q) + '”.' : 'No saved stations yet. Search above to find stations online.') + '</div>';
  if (q && q.length >= 2) {
    h += '<div class="sh"><h3>Online directory</h3><span class="dim" style="font-size:13px">Radio Browser</span></div><div class="res phrres" id="pmres">' + (S.rfind && S.rfind.q === q ? radioResults() : '<div class="dim" style="padding:10px 2px">Searching…</div>') + '</div>';
  }
  return h;
}
// Dec 14 2026 (Trevor, iPhone: "Shows 10 songs but none showing here"): the list showed only the songs AFTER the current one, so a queue that is on its
// last song (an album played through, or a finished queue) showed "10 songs" over an empty list. Now: Now playing, then Up next (or a note when nothing follows),
// then the songs already played (open by default when nothing is up next). Rows are numbered by their place in the queue and a tap plays from that song.
function phoneQueue() {
  if (queueDetailId() == null) return queuesOverviewHtml(true);
  const g = curGroup(), q = S.queue, n = q.length, total = q.reduce((a, x) => a + (x.durationMs || 0), 0);
  const cur = n ? Math.min(Math.max(S.qIndex || 0, 0), n - 1) : -1, upO = n ? upOrder(cur + 1, n) : [], upn = upO.length, pulled = n ? shuffleNextBefore(cur, n) : -1;
  const played = []; for (let i = 0; i < cur; i++) if (i !== pulled) played.push(i);   // songs before the current one, minus the shuffle pick shown in Up next
  const playedOpen = S.qPlayedOpen ?? (upn === 0);
  const row = (x, i) => '<div class="qr' + (i === cur ? ' now' : '') + '" data-qi="' + i + '"' + (i === cur ? ' style="--cover:' + artItem(x) + '"' : '') + '>' + (i === cur ? '<span class="eqb' + (isPlaying(S.now) ? '' : ' paused') + '"><i></i><i></i><i></i></span>' : '<span class="n">' + (i + 1) + '</span>') +
    '<div class="art" data-gk="album" data-gn="' + esc(x.album || x.title) + '" data-ga="' + esc(x.artist || '') + '" style="--cover:' + artItem(x) + '"></div><div class="grow qti"><b>' + ttl(x.title) + '</b><small>' + esc(x.artist) + '</small></div><div class="qrt"><span class="chip' + (x.remote && !isLive(x) ? ' teal' : '') + '">' + (isLive(x) ? 'Streaming' : x.remote ? 'Remote' : 'Local') + '</span><small>' + (isLive(x) ? '' : fmt(x.durationMs)) + '</small></div><span class="gr">' + I('grip', 18) + '</span></div>';
  const rng = (a, b) => q.slice(a, b).map((x, k) => row(x, a + k)).join('');
  const body = !n ? '<div class="qend">Nothing is queued in this zone. Play something from the Library.</div>'
    : '<div class="lbl ql" style="margin-top:2px">Now playing</div>' + row(q[cur], cur) +
      '<div class="lbl ql">Up next' + (upn ? ' · ' + upn : '') + '</div>' + (upn ? upO.map(i => row(q[i], i)).join('') : '<div class="qend">That was the last song in the queue. Tap any song to play it again, or add more from the Library.</div>') +
      (played.length ? '<div class="lbl ql qplh" role="button" tabindex="0" data-act="qplayed">Played · ' + played.length + ' ' + I(playedOpen ? 'down' : 'right', 11) + '</div>' + (playedOpen ? played.map(i => row(q[i], i)).join('') : '') : '');
  return '<div class="pg qd5-page">' + queueDetailHeadHtml(true) + queueDetailVolHtml(S) +
    '<div class="qt"><span style="flex:1"></span>' + tgb('shuffle', S.now?.shuffle, I('shuffle', 17), 'ibtn s36', 'Shuffle') + repBtn(S.now, 17, 'ibtn s36') + '<span class="ibtn s36" data-act="savequeue">' + I('list', 17) + '</span>' + tgb('qlock', qLocked(), I('lock', 17), 'ibtn s36', qLocked() ? 'Queue locked' : 'Lock the queue order') + '<span class="btn sm ghost" data-act="clearq">Clear</span></div>' +
    (n ? '<div class="qsum">Song ' + (cur + 1) + ' of ' + n + ' · ' + (upn ? upn + ' up next' : 'nothing up next') + (S.now?.shuffle ? ' · shuffle on' : '') + '</div>' : '') + body + '</div>';
}
const srow = (ic, t, s, go, badge = '', cls = '') => '<div class="sr2' + cls + '" ' + go + '><span class="si">' + I(ic, 19) + '</span><div class="grow"><b>' + t + '</b><small>' + s + '</small></div>' + badge + I('right', 16) + '</div>';
// 0.1.9 live test (Trevor, phones): "cannot figure out how to change role" - a clear Plays audio / Remote only switch for this phone.
function phoneRoleCard() {
  const remote = localStorage.getItem('wavwiz.remoteOnly') === '1';
  return '<div class="glass devp ph-role dpc-role"><span class="grow" style="min-width:0">This phone</span><div class="seg"><span class="' + (remote ? '' : 'on') + '" role="button" tabindex="0" data-act="remote" data-v="0">Plays audio</span><span class="' + (remote ? 'on' : '') + '" role="button" tabindex="0" data-act="remote" data-v="1">Control only</span></div></div>';
}
function phoneSettings() {
  if (S.psub === 'sound' || S.psub === 'zonesadv' || S.psub === 'pc' || S.psub === 'music' || S.psub === 'look' || S.psub === 'share') return phoneSet5();
  const nz = S.groups.length, ns = S.devices.length;
  return '<div class="pg"><div class="hdr"><div class="grow"><div class="eyebrow">' + esc(PRODUCT.name) + '</div><h1>Settings</h1></div></div><div class="glass srch2">' + I('search', 18) + '<input class="pmin" data-setsearch placeholder="Search settings"' + ssAttrs() + '></div>' +
    (ssActive() ? ssResultsHtml() : phoneRoleCard() +
    '<div class="glass grp" style="margin-bottom:12px">' + srow('rooms', 'Devices &amp; zones', ns + ' device' + (ns === 1 ? '' : 's') + ' · ' + nz + ' zones · AirPlay, calibration &amp; setup', 'data-act="psub" data-v="zonesadv"', '<span class="dot"></span>', ' sr2wrap') + '</div>' +
    '<div class="glass acct" data-act="acct"><div class="av">' + avatarLetter() + '</div><div class="grow"><b>' + esc((S.auth?.userName || S.auth?.name || 'Guest') + ' · ' + roleLabel()) + '</b><small>' + esc(S.auth?.deviceName ? 'Signed in on ' + S.auth.deviceName : 'Signed in on this iPhone') + '</small></div><span class="role">' + roleLabel() + '</span>' + I('down', 16) + '</div>' +
    '<div class="glass grp">' + srow('music', 'Music', 'Folders, NAS logins, remote libraries', 'data-act="psub" data-v="music"') + srow('sound', 'Sound', 'Crossfade, volume leveling, quality', 'data-act="psub" data-v="sound"') + srow('palette', 'Appearance', 'Theme, Now Playing, display size', 'data-act="psub" data-v="look"') + srow('users', 'Sharing &amp; access', 'Pair a phone, HTTPS, away from home', 'data-act="psub" data-v="share"') + srow('system', 'This server', 'Accounts, backup, diagnostics, About', 'data-act="psub" data-v="pc"') + '</div>' +
    '<div class="glass grp" style="margin-top:12px">' + srow('calendar', 'Scenes &amp; schedules', S.scenes.map(s => s.name).slice(0, 2).concat(['alarms', 'sleep timer']).join(', '), 'data-act="classic" data-what="scenes"') + srow('party', 'Jukebox', S.jukebox?.running ? 'Running · guests are adding songs' : 'Zones, host PIN, start', 'data-act="classic" data-what="jukeboxpage"') + srow('help', 'Help', 'Guides and troubleshooting', 'data-act="classic" data-what="getting"') + '</div>' +
    '<div class="foot2">' + esc(PRODUCT.display(S.auth?.appVersion)) + ' · <span class="beta">BETA</span></div></div>') + '</div>';
}
function phoneZonesTab() {
  const sub = S.zSub === 'scenes' ? 'scenes' : 'zones';
  const total = (S.devices || []).length;
  const online = (S.devices || []).filter(d => d.connected).length;
  const body = sub === 'scenes'
    ? '<div class="ph-sc-wrap ph-sc-trim">' + pageScenes() + '</div>'
    : '<div class="ph-zlist">' +
      speakersGroupedHtml(S, I, { isPhone: true, canTalk: canTalk() }) + '</div>';
  return '<div class="pg ph-zpg"><div class="hdr"><div class="grow"><h1>Devices</h1><div class="dim spg-sub">' + online + ' online · ' + total + ' total</div></div></div>' +
    phoneRoleCard() +
    '<div class="spg-toprow dpc-top"><div class="zsub-seg"><button type="button" class="' + (sub === 'zones' ? 'on' : '') + '" data-act="zsub" data-v="zones">Devices</button><button type="button" class="' + (sub === 'scenes' ? 'on' : '') + '" data-act="zsub" data-v="scenes">Scenes</button></div>' +
    (sub === 'scenes' ? '' : '<button type="button" class="btn sm ghost spg-topbtn" data-act="addspk">' + I('plus', 14) + 'Add a device</button><button type="button" class="btn sm ghost spg-topbtn" data-act="newzone">' + I('plus', 14) + 'New zone</button>') + '</div>' +
    body + '</div>';
}
// Premium r5: phone Settings sub-pages (set5.js / share5.js / look5.js / mus5.js / pc5.js)
function phoneSet5() {
  if (S.psub === 'share') return '<div class="pg s5p"><div class="s5back" role="button" tabindex="0" data-act="navback" data-fb="settings" data-psubback>‹ ' + esc(navBackLabel('Settings')) + '</div>' + settingsEyebrow() + '<h1>Sharing &amp; access</h1><div class="s5cards" style="margin-top:14px">' + share5.page() + '</div></div>';
  if (S.psub === 'look') return '<div class="pg s5p"><div class="s5back" role="button" tabindex="0" data-act="navback" data-fb="settings" data-psubback>‹ ' + esc(navBackLabel('Settings')) + '</div>' + settingsEyebrow() + '<h1>Appearance</h1><div class="s5cards" style="margin-top:14px">' + look5.basic() + look5.advanced() + '</div></div>';
  if (S.psub === 'music') { const tb = S.musTab || 'folders'; return '<div class="pg s5p"><div class="s5back" role="button" tabindex="0" data-act="navback" data-fb="settings" data-psubback>‹ ' + esc(navBackLabel('Settings')) + '</div>' + settingsEyebrow() + '<h1>Music</h1>' + mus5.tabs(tb) + '<div class="s5cards" style="margin-top:14px">' + (tb === 'art' ? mus5.art() : mus5.folders()) + '</div></div>'; }
  if (S.psub === 'pc') { const tb = S.pcTab || 'accounts'; return '<div class="pg s5p"><div class="s5back" role="button" tabindex="0" data-act="navback" data-fb="settings" data-psubback>‹ ' + esc(navBackLabel('Settings')) + '</div>' + settingsEyebrow() + '<h1>This server</h1>' + pc5.tabs(tb) + '<div class="s5cards" style="margin-top:14px">' + (tb === 'about' ? pc5.about() : tb === 'diag' ? pc5.diag() : tb === 'backup' ? bk5.page() : (accounts ? accounts.html() : '')) + '</div></div>'; }
  if (S.psub === 'zonesadv') return '<div class="pg s5p"><div class="s5back" role="button" tabindex="0" data-act="navback" data-fb="settings" data-psubback>‹ ' + esc(navBackLabel('Settings')) + '</div>' + settingsEyebrow() + '<h1>Devices &amp; zones</h1><div class="s5cards" style="margin-top:14px">' + zonesSettingsTopCards() + set5.zonesAdv(true) + '</div></div>';
  return '<div class="pg s5p"><div class="s5back" role="button" tabindex="0" data-act="navback" data-fb="settings" data-psubback>‹ ' + esc(navBackLabel('Settings')) + '</div>' + settingsEyebrow() + '<h1>Sound</h1><div class="s5cards" style="margin-top:14px">' + set5.sound(true) + '</div></div>';
}
// Premium r5: phone Accounts sub-page (Settings › This computer › Accounts)
function phoneAccounts() { return '<div class="pacc"><span class="back" data-act="navback" data-fb="settings">‹ ' + esc(navBackLabel('Settings')) + '</span>' + (navBackLabel('Settings') === 'Settings' ? '' : '<div class="eyebrow">Settings · This computer</div>') + '<h1>Accounts</h1>' + (accounts ? accounts.html() : '') + '</div>'; }
// Premium r5: phone Scenes & schedules page (Settings > Scenes & schedules): the same cards as the desktop page, stacked; the editors open as bottom sheets
function phoneScenes() { return '<div class="pg s5p ph5sc"><div class="s5back" role="button" tabindex="0" data-act="navback" data-fb="settings">‹ ' + esc(navBackLabel('Settings')) + '</div>' + pageScenes() + '</div>'; }
const PPAGES = { help: () => gs5 ? gs5.page() : phoneSettings(), jukebox: () => jb5.page(), scenes: phoneScenes, accounts: phoneAccounts, home: phoneHome, library: phoneLibrary, queue: phoneQueue, settings: phoneSettings, zones: phoneZonesTab, np: phoneNp };

// ------------------------------------------------------------------ render
let root;
// Dec 13 2026 (Trevor: flashing, the cursor disappears from an empty text box, most things need two clicks, radio search returns nothing).
// Cause: the live socket sends a "tick" every second and refresh() rebuilt the whole page (root.innerHTML) even when nothing changed.
// Now the new markup is compared with what is on screen (seek bar positions ignored): nothing is rebuilt when nothing changed, and a
// seek-bar-only change is patched in place. While the pointer is down, a text field has focus, or a popover / sheet / panel is open,
// a changed background update waits and is applied when the pointer is released, focus leaves or the popover closes.
// Every field's typed value, focus and caret (empty fields too) is kept across a rebuild.
let touchScrolling = false, touchEndT = 0;
let lastHtml = null, renderPending = false, ptrDown = false, bgDepth = 0;
function bg(fn) { return async (...a) => { bgDepth++; try { return await fn(...a); } finally { bgDepth--; } }; }
const FIELD_SEL = 'input, textarea, select, [contenteditable=""], [contenteditable="true"]';
const isField = el => !!el && !!el.matches?.(FIELD_SEL);
const seekNorm = h => h.replace(/(<span class="pos">)[^<]*/g, '$1').replace(/(data-act="seek"><i style="width:)[\d.]+(%"><\/i><b style="left:)[\d.]+/g, '$1$2');
const overlayOpen = () => !!document.querySelector('.pm-pop:not(.pm-srch), .pm-sheet, .pm-panel, .pm-ask');
function renderBusy() { if (touchScrolling || window.__pmColorPicking) return true;
  const ae = document.activeElement;
  if (ptrDown) return true;
  if (isField(ae)) return true;
  if (overlayOpen()) return true;
  return false;
}
function patchSeek(html) {
  const t = document.createElement('template'); t.innerHTML = html;
  const a = root.querySelectorAll('.sk'), b = t.content.querySelectorAll('.sk');
  if (a.length !== b.length) return false;
  a.forEach((sk, i) => { const n = b[i]; sk.querySelectorAll('.pos:not(.eqd-val)').forEach((p, j) => { const q = n.querySelectorAll('.pos:not(.eqd-val)')[j]; if (q && p.textContent !== q.textContent) p.textContent = q.textContent; });
    const ti = sk.querySelector('[data-act="seek"] i'), ni = n.querySelector('[data-act="seek"] i'); if (ti && ni && ti.style.width !== ni.style.width) ti.style.width = ni.style.width;
    const tb = sk.querySelector('[data-act="seek"] b'), nb = n.querySelector('[data-act="seek"] b'); if (tb && nb && tb.style.left !== nb.style.left) tb.style.left = nb.style.left; });
  lastHtml = html; syncLiveWave(); return true;
}
const fieldKey = (el, all) => el.tagName + ':' + [...el.attributes].filter(x => !['value', 'style', 'class', 'data-pm-edited'].includes(x.name)).map(x => x.name + '=' + x.value).join('|') + '#' + all.filter(x => x.tagName === el.tagName).indexOf(el);
function safeSel(el, k) { try { return el[k]; } catch { return null; } }
let parkedFields = null;   // form fields of the Library page parked by this render (carried over to the page drawn beside it)
let libKeep = null, libRestoreScroll = false, libMusicShown = false;   // libMusicShown: the page currently drawn is the Library's Music page (the only page that gets parked)
const pmScrolled = new Map();   // elements that fired a scroll event -> [scrollTop, scrollLeft] (see scroll capture in render)
const pmHomeX = new Map();   // Dec 15 2026: Home shelf id -> scrollLeft of its row (kept by shelf, not by node position)
let pmWinScrolled = false;
function libCacheable() { return !!root.querySelector(isPhone() ? 'div.pg .al, div.pg .lb5t, div.pg .lb5r' : 'main.pg-library .al, main.pg-library .lb5t, main.pg-library .lb5r, main.pg-library .lb5tbl'); }
// querySelectorAll over the live page only: skips the parked Library nodes (~100k nodes with 3,000 albums), which are hidden and must not be scanned on every render
let jbKeep = null;   // Jukebox page parked (hidden, still connected) so its live Screen preview iframe is not removed and reloaded
const parkedNode = c => (libKeep && libKeep.parked && libKeep.nodes.includes(c)) || (jbKeep && jbKeep.parked && jbKeep.nodes.includes(c));
function liveAll(sel) {
  if (!((libKeep && libKeep.parked) || (jbKeep && jbKeep.parked))) return [...root.querySelectorAll(sel)];
  const out = []; for (const c of root.children) { if (parkedNode(c)) continue; if (c.matches(sel)) out.push(c); out.push(...c.querySelectorAll(sel)); } return out;
}
/** the part of a zone volume slider above its cap is chalked out: striped and dimmed (like the classic app) */
function paintChalk(scope) {
  (scope || document).querySelectorAll('[data-act="svol"]').forEach(el => {   // speaker cards in the Whole-zone overview: chalk above min(zone cap, speaker cap)
    const d = S.devices.find(x => String(x.id) === String(el.dataset.id)), g = S.groups.find(x => String(x.id) === String(el.dataset.g)), t = el.querySelector('.track'); if (!d || !t) return;
    const cap = spkCeil(d, g), u = t.querySelector(':scope > u.chalk');
    if (cap >= 100) { u?.remove(); return; }
    if (u) { u.style.left = cap + '%'; return; }
    const n = document.createElement('u'); n.className = 'chalk'; n.style.left = cap + '%'; t.append(n);
  });
  (scope || document).querySelectorAll('[data-act="gvol"]').forEach(el => {
    const g = S.groups.find(x => String(x.id) === String(el.dataset.id)), t = el.querySelector('.track'); if (!g || !t) return;
    const cap = zoneCeil(g), u = t.querySelector(':scope > u.chalk');
    if (cap >= 100) { u?.remove(); return; }
    if (u) { u.style.left = cap + '%'; return; }
    const n = document.createElement('u'); n.className = 'chalk'; n.style.left = cap + '%'; t.append(n);
  });
}
// ---------------------------------------------------------------- HWMP-58: patch the page instead of rebuilding it
// Trevor (iPhone): covers in the queue rows and the mini player flashed blank, and the Jukebox page jumped back to the top. Cause: every live-socket tick that
// changed ANY character of the page replaced the whole page with innerHTML, so every <img> / cover element was a brand new node (blank until decoded again) and
// every scroll box was a new, unscrolled node. Now, while the user stays on the same page (same navKey), the new markup is MORPHED into the live DOM:
// equal nodes are kept (same <img>, same cover element, same scroll box, same focus), only changed attributes and text are patched, a changed cover / image
// is decoded first and swapped in only when ready. Page changes still rebuild (fresh scroll position).
const MORPH_KEEP_CLS = new Set(['art-miss', 'scroll', 'ell', 'lw-on']);   // lw-on: livewave.js marks a radio position line   // classes the cover painter / title marquee add to live nodes
const MORPH_DYN = /^data-(art|gen|pm)/;                        // attributes the cover painter adds to live nodes
const morphDecoded = new Set();
const morphUrls = v => [...String(v || '').matchAll(/url\((?:"([^"]*)"|'([^']*)'|([^)]*))\)/g)].map(m => (m[1] ?? m[2] ?? m[3] ?? '').replace(/&amp;/g, '&')).filter(u => u && !/^data:/.test(u));
// (the art retry adds a cache-busting copy of a cover url to live nodes: that is not a change, so style is compared by its url set without rt=)
function morphAttrSig(el) { const parts = []; for (const a of el.attributes) { if (MORPH_DYN.test(a.name)) continue; let v = a.value; if (a.name === 'class') v = v.split(/\s+/).filter(c => c && !MORPH_KEEP_CLS.has(c)).sort().join(' '); else if (a.name === 'style') v = v.replace(/url\((?:"[^"]*"|'[^']*'|[^)]*)\)/g, '') + '|' + [...new Set(morphUrls(v).map(u => u.replace(/[?&]rt=\d+/, '')))].sort().join(','); parts.push(a.name + '=' + v); } return el.tagName + '\u0001' + parts.sort().join('\u0001'); }
const morphOpaque = el => el.nodeType === 1 && (el.hasAttribute('data-gk') || el.hasAttribute('data-vz5') || el.hasAttribute('data-z5k') || el.id === 'pmtool' || el.hasAttribute('data-jb5host') || el.hasAttribute('data-s5cal') || el.tagName === 'CANVAS');   // children owned by the cover painter / mounted views / drawing code
function morphSet(a, name, v) {   // set an attribute; a changed picture is decoded first and swapped in when ready (no blank frame)
  const key = '__pm_' + name; a[key] = (a[key] || 0) + 1; const tok = a[key], old = a.getAttribute(name) || '';
  if (old === v) return;
  const fresh = (name === 'src' ? [v] : morphUrls(v)).filter(u => !morphDecoded.has(u) && !morphUrls(old).includes(u) && !(name === 'src' && u === old));
  if (!fresh.length || !a.isConnected) { a.setAttribute(name, v); return; }
  const dec = fresh.map(u => { const im = new Image(); im.src = u; return (im.decode ? im.decode() : Promise.resolve()).then(() => morphDecoded.add(u)).catch(() => { }); });
  Promise.race([Promise.all(dec), new Promise(r => setTimeout(r, 1500))]).then(() => { if (a[key] === tok) a.setAttribute(name, v); });
}
function morphAttrs(a, b) {
  for (const at of [...b.attributes]) {
    const n = at.name; let v = at.value;
    if (n === 'class') { const keep = (a.getAttribute('class') || '').split(/\s+/).filter(c => MORPH_KEEP_CLS.has(c) && !v.split(/\s+/).includes(c)); if (keep.length) v = (v + ' ' + keep.join(' ')).trim(); }
    if (n === 'style' || (n === 'src' && a.tagName === 'IMG')) morphSet(a, n, v);
    else if (a.getAttribute(n) !== v) a.setAttribute(n, v);
  }
  for (const at of [...a.attributes]) if (!b.hasAttribute(at.name) && !MORPH_DYN.test(at.name)) { if (at.name === 'style') { a.__pm_style = (a.__pm_style || 0) + 1; } a.removeAttribute(at.name); }
  syncSpeakerRange(a, b);
  keepRangeFill(a, b);
}
// Dec 27 2026 (Trevor: the WavWiz Server volume knob sat at the right end while the number showed 75 %): once a range has been moved,
// changing its value ATTRIBUTE (what the morph above does) no longer moves the live knob in Chrome. Set the value PROPERTY too, so the knob
// follows the saved volume after a redraw. While the user is still holding this slider, leave the knob alone, but never let it sit past
// the Volume Lock cap (the crossed-out part of the track).
const rangeHeld = new WeakSet();
document.addEventListener('pointerdown', ev => { const el = ev.target?.closest?.('input[type=range]'); if (el) rangeHeld.add(el); }, true);
const releaseRange = () => { for (const el of document.querySelectorAll('input[type=range]')) rangeHeld.delete(el); };
document.addEventListener('pointerup', releaseRange, true);
document.addEventListener('pointercancel', releaseRange, true);
function syncSpeakerRange(a, b) {
  if (a.tagName !== 'INPUT' || a.type !== 'range' || a.dataset.act !== 'spkvol') return;
  const cap = a.dataset.cap != null && a.dataset.cap !== '' ? +a.dataset.cap : null;
  if (rangeHeld.has(a)) { if (cap != null && +a.value > cap) a.value = String(cap); return; }
  let want = b.getAttribute('value');
  if (want == null) return;
  if (cap != null && +want > cap) want = String(cap);
  if (a.value !== want) a.value = want;
}
// Dec 25 2026 (Trevor, phone Devices page: "When I adjust the volume on this page the all the volume sliders flash"): a native range shows its
// colored fill from --wp (background-size: var(--wp, 0%)). sliders5.js sets --wp on the live element; when the new markup has no --wp, the style
// copy / removal above wiped it and every slider dropped to an empty track until sliders5.js painted it again. Keep the live --wp in that case,
// then set it from the slider's current value, so the fill is right in the same step as the redraw (also while the slider is being dragged).
function keepRangeFill(a, b) {
  if (a.tagName !== 'INPUT' || a.type !== 'range' || a.classList.contains('npcolor-range')) return;
  const min = a.min === '' ? 0 : +a.min, max = a.max === '' ? 100 : +a.max, v = +a.value || 0;
  const p = max > min ? Math.max(0, Math.min(100, (v - min) / (max - min) * 100)) : 0;
  const s = p.toFixed(2) + '%';
  if (a.style.getPropertyValue('--wp') !== s) a.style.setProperty('--wp', s);
}
function morphNode(a, b) {   // returns the node that should sit at a's place (a itself when it could be patched)
  if (a.nodeType !== b.nodeType) return b;
  if (a.nodeType === 3) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return a; }
  if (a.nodeType !== 1) return a;
  if (a.tagName !== b.tagName) return b;
  if (morphOpaque(a) || morphOpaque(b)) {
    // Dec 26 2026 (Trevor, phone Settings > Devices & zones: a refresh "jumps me back up to calibration"): the inline Calibration card
    // adds its own classes (r5 cal5 c5inline accf) to its [data-s5cal] host once mounted, so the signature never matched the fresh empty
    // <div class="s5cal" data-s5cal> and every redraw swapped in that empty host. The Calibration card collapsed until it was mounted again,
    // the page got shorter and the scroll jumped up; where the browser has no scroll anchoring (iPhone) it stayed there. Keep the mounted host.
    if (a.hasAttribute('data-s5cal') && b.hasAttribute('data-s5cal')) return a;
    if (morphAttrSig(a) === morphAttrSig(b)) return a;
    // Same picture, only the look changed (a paused zone greys its cover): patch class / style in place and keep the painted node, so nothing flashes
    const idSig = el => [...el.attributes].filter(x => x.name.startsWith('data-') && !MORPH_DYN.test(x.name)).map(x => x.name + '=' + x.value).sort().join('&') + '|' + el.tagName;
    const urls = el => (el.getAttribute('style') || '').match(/url\((?:"[^"]*"|'[^']*'|[^)]*)\)/g)?.map(u => u.replace(/[?&]rt=\d+/, '')).sort().join(',') || '';
    if (a.tagName !== 'CANVAS' && !a.hasAttribute('data-vz5') && !b.hasAttribute('data-vz5') && a.hasAttribute('data-gk') && b.hasAttribute('data-gk') && idSig(a) === idSig(b) && urls(a) === urls(b)) { morphAttrs(a, b); return a; }
    return b;
  }
  morphAttrs(a, b);
  if (a.tagName === 'TEXTAREA') return a;
  morphKids(a, [...a.childNodes].filter(k => !(k.nodeType === 1 && k.classList.contains('livewave'))), [...b.childNodes]);   // the live radio wave canvas (livewave.js) is not part of the markup
  return a;
}
const morphKeyOf = (n, i) => n.nodeType === 1 && (n.hasAttribute('data-qi') || n.hasAttribute('data-mk')) ? 'q' + (n.getAttribute('data-qi') ?? 'mk' + n.getAttribute('data-mk')) : 'p' + i;
const morphKeyed = n => n.nodeType === 1 && (n.hasAttribute('data-qi') || n.hasAttribute('data-mk'));   // data-qi: queue rows; data-mk: children that come and go (e.g. the Home card's cover when a zone pauses)
function morphKids(parent, from, to, anchor = null) {   // anchor: where new nodes go (before it); the parked Library is the anchor while another page is drawn beside it
  if (from.some(morphKeyed) || to.some(morphKeyed)) {
    // keyed (queue rows): a row follows its song when Up next is reordered, so covers are moved, not redrawn
    const old = new Map(); from.forEach((n, i) => { const k = morphKeyOf(n, i); if (!old.has(k)) old.set(k, n); });
    const before = from.length ? from[0].previousSibling : (anchor ? anchor.previousSibling : parent.lastChild), used = new Set(), res = [];
    to.forEach((t, i) => { const m = old.get(morphKeyOf(t, i)); let r = t; if (m && !used.has(m)) { used.add(m); r = morphNode(m, t); } res.push(r); });
    from.forEach(n => { if (!used.has(n) || !res.includes(n)) n.remove(); });
    let prev = before; for (const want of res) { const at = prev ? prev.nextSibling : parent.firstChild; if (want !== at) parent.insertBefore(want, at); prev = want; }
    return;
  }
  // Dec 27 2026 (Trevor: "the volume sliders on hover are flashing and not keeping the hover look" / "Some of the other sliders are also
  // doing the same thing"): sliders5.js wraps each slider in spans added by script (.ft-wrap with - / + buttons, .sl-ft with hover - / +).
  // The fresh markup has no wrappers, so comparing children by position saw SPAN.ft-wrap where the markup has the slider, replaced the
  // wrapper with a brand-new slider, and sliders5 wrapped it again. The new slider is not the one under the pointer, so :hover (and its
  // glow) dropped until the next pointer move. Compare against the slider inside the wrappers and keep the wrappers and the slider.
  const live = from.map(n => ({ n, c: unwrapSliderWrap(n) }));
  const n = Math.min(live.length, to.length);
  for (let i = 0; i < n; i++) {
    const { n: holder, c } = live[i];
    if (c !== holder && sameSliderSlot(c, to[i])) { const r = morphNode(c, to[i]); if (r !== c) c.replaceWith(r); continue; }
    const r = morphNode(holder, to[i]); if (r !== holder) parent.replaceChild(r, holder);
  }
  for (let i = n; i < live.length; i++) live[i].n.remove();
  for (let i = n; i < to.length; i++) parent.insertBefore(to[i], anchor);
}
const SLIDER_WRAP = new Set(['ft-wrap', 'sl-ft']);
const SLIDER_WRAP_BTN = new Set(['ft-step', 'sl-pm']);
function unwrapSliderWrap(n) {
  while (n.nodeType === 1 && [...SLIDER_WRAP].some(c => n.classList.contains(c))) {
    const inner = [...n.children].find(c => ![...SLIDER_WRAP_BTN].some(b => c.classList.contains(b)));
    if (!inner) break;
    n = inner;
  }
  return n;
}
// same kind of control in the same place: same tag, and for a range / track the same data-act (or none)
function sameSliderSlot(a, b) {
  if (b.nodeType !== 1 || a.tagName !== b.tagName) return false;
  const ka = a.getAttribute('data-act') ?? a.getAttribute('data-z5r') ?? a.getAttribute('data-s5r') ?? '';
  const kb = b.getAttribute('data-act') ?? b.getAttribute('data-z5r') ?? b.getAttribute('data-s5r') ?? '';
  return ka === kb || a.classList.contains('vcap-wrap');
}
// 0.1.9 (Trevor): scrolling the Library keeps the categories, sort options and count bar pinned; only the artwork scrolls.
function pinLibrary() {
  try {
    const stick = root.querySelector('.lib-stick');
    // HWMP-91: a re-render (morph) puts the phone header rows back after .lib-stick, so gather them again; the phone search box is .srch2.
    if (stick) { let n = stick.nextElementSibling; while (n && (n.classList.contains('toolbar') || (isPhone() && n.matches('.pm-srch, .srch2, .t4row, .srcrow, .pills, .lb5tools')))) { const nx = n.nextElementSibling; stick.append(n); n = nx; } return; }
    const pg = root.querySelector('.scr > .pg');
    if (pg && S.route === 'library' && !pg.querySelector(':scope > .lib-stick')) {
      const hdr = pg.querySelector(':scope > .hdr'); if (!hdr) return;
      const wrap = document.createElement('div'); wrap.className = 'lib-stick';
      pg.insertBefore(wrap, hdr);
      let n = hdr;
      while (n && (n === hdr || n.matches('.pm-srch, .srch2, .t4row, .srcrow, .pills, .lb5tools'))) { const nx = n.nextElementSibling; wrap.append(n); n = nx; }
    }
  } catch { /* pinning is cosmetic */ }
}
let morphKeyPrev = null;
function render() {
  if (!root) return;
  navSync();
  if (composing || window.pmDragHold) { renderAfterCompose = true; return; }   // pmDragHold: a zone drag is moving cards in the DOM; redraw when it ends   // IME composition in progress: don't replace the input under it; render when it ends
  let html;
  if (isPhone()) {
    const r = PPAGES[S.route] ? S.route : 'home', g = S.open != null ? S.groups.find(x => String(x.id) === String(S.open)) : null;
    // Dec 14 2026 review: .scr is a fixed box and .pg is absolutely placed inside it, so a card placed before .pg in normal flow drew on top of the title and
    // search box. On the phone the card is now the first thing INSIDE the page (normal flow), and it is left out while Library search results are showing.
    let pgHtml = PPAGES[r](); const fsCard = S.libSearch && r === 'library' ? '' : firstSound();
    if (fsCard) pgHtml = /^<div class="pg[^"]*"[^>]*>/.test(pgHtml) ? pgHtml.replace(/^(<div class="pg[^"]*"[^>]*>)/, (m) => m + fsCard) : fsCard + pgHtml;
    const gSpk = g || (S.openSpk != null ? { id: 0, name: 'Devices', deviceIds: [S.openSpk] } : null);
    const showLegacyPanel = g && r !== 'zones';
    html = '<div class="scr">' + pgHtml +
      (showLegacyPanel ? phoneZonePanel(g) + (zone5?.Z.sub ? zone5.phone(g) : '') : (gSpk && zone5?.Z.sub ? zone5.phone(gSpk) : '')) +
      (S.spkOpen ? speakerChecklistHtml(S, I, true) : '') +
      '<div class="fade"></div>' + phoneTabs() + (r === 'np' || showLegacyPanel ? '' : phoneMini()) + '</div>';
  } else {
    const r = PAGES[S.route] ? S.route : 'home', g = S.open != null ? S.groups.find(x => String(x.id) === String(S.open)) : null;
    const spkOpenView = !!(S.openSpk != null && zone5);
    html = '<div class="app">' + rail() + '<main class="main pg-' + (r === 'library' ? (S.libTab === 'music' || S.libTab === 'playlists' ? 'library' : S.libTab) : r) + (g && !spkOpenView && !(selSpk(g) && zone5) && zoneArtBg(g) ? ' zd-fullbleed' : '') + '">' + (g && !spkOpenView && !(selSpk(g) && zone5) ? zoneMainBg(g) : '') + firstSound() + (g || spkOpenView ? desktopZoneDetailView(g) : PAGES[r]()) + '</main></div>' + (r === 'np' ? '' : bar()) +
      (S.spkOpen ? speakerChecklistHtml(S, I, false) : '');
  }
  if (root.firstElementChild && lastHtml !== null) {
    if (html === lastHtml) { renderPending = false; return; }
    const onlySeek = Math.abs(html.length - lastHtml.length) < 400 && seekNorm(html) === seekNorm(lastHtml);   // seek/position changes alter the markup by a few characters; skip the regex scan of a big Library page otherwise
    if (onlySeek && patchSeek(html)) return;
    if (bgDepth > 0 && renderBusy()) { renderPending = true; return; }
  }
  renderPending = false;
  // HWMP-58: stay on the same page -> patch the live DOM (see morphKids); a different page (or the big Music grid) is rebuilt as before
  const morphKey = navKey(navView()) + (isPhone() ? 'P' : 'D') + (S.zoneEdit ? 'E' : '');
  // HWMP-105 (Trevor, phone: the Artist page kept flashing after a search): the Music tab was never morphed, so every live-socket tick that
  // changed anything (the mini player / player bar while a song plays) rebuilt the whole page with innerHTML, and the artist / album hero and its
  // covers were brand-new nodes about once a second. The big Music grids still rebuild (as before); an open artist / genre / year, album or
  // Home list page is small, so it is patched in place like the other pages and its covers and header stay put.
  const libDetail = !!(S.l5?.filter || S.la || S.libList || RM.open);
  const canMorph = !!root.firstElementChild && lastHtml !== null && morphKeyPrev === morphKey && !(S.route === 'library' && S.libTab === 'music' && !S.libSearch && !S.libTool && !libDetail);
  // Dec 14 2026 (Trevor, desktop: coming back to the Library froze for seconds): render() rebuilds the whole page with innerHTML, so every return to the
  // Library parsed and laid out ~3,000 album tiles again and drew their generated covers again (1-1.5 s long tasks). Keep the Library page's DOM when leaving it
  // and put the same nodes back when the Library is rendered again with exactly the same markup (same albums, tab, pill, sort, search state).
  // Dec 14 2026 (freeze, re-entry long tasks ~200-250 ms): moving the kept Library back in (replaceChildren from a fragment) cost ~65 ms of
  // synchronous work plus the style/layout that followed, because taking ~100k nodes (3,000 tiles, ~2,500 generated SVG covers) out of the
  // document throws away their style and layout state. Now the Library's nodes are PARKED: left in #app, hidden with display:none, while the
  // other page is drawn next to them. Coming back only removes the other page and unhides the parked nodes, so their state is kept.
  parkedFields = null;
  if (libKeep && libKeep.parked && html === libKeep.html && libKeep.phone === isPhone()) {
    for (const n of [...root.childNodes]) if (!libKeep.nodes.includes(n) && !(jbKeep && jbKeep.parked && jbKeep.nodes.includes(n))) n.remove();
    for (const el of libKeep.nodes) { el.style.display = el.__pmDisp || ''; delete el.__pmDisp; }
    // the same markup is back, so its fields start from the markup again (a search box that was typed into while the page was parked must not keep that text)
    for (const f of libKeep.fields || []) { if (f.type === 'checkbox' || f.type === 'radio') f.checked = f.defaultChecked; else if (f.tagName === 'SELECT') [...f.options].forEach(o => { o.selected = o.defaultSelected; }); else f.value = f.defaultValue; }
    libKeep = null; lastHtml = html; window.__pmRenders = (window.__pmRenders || 0) + 1;
    libRestoreScroll = true; libMusicShown = true;
  } else {
    // Dec 14 2026 (freeze #2): the parked copy is the Library's Music page. It is only dropped when the Music page itself is drawn again with different
    // markup (sort, pill, filter). Other Library tabs (Playlists, Radio, Inputs), search results and tools are drawn BESIDE it, so coming back to Music
    // (or clearing a search) just unhides the same nodes instead of rebuilding ~3,000 tiles (that rebuild was the 350-580 ms long task).
    const newIsMusic = S.route === 'library' && S.libTab === 'music' && !S.libSearch && !S.libTool;
    if (libKeep && libKeep.parked && newIsMusic) { for (const el of libKeep.nodes) el.remove(); libKeep = null; }   // Music page rendered again with different markup: drop the parked copy
    parkedFields = null;
    const parking = !libKeep;
    // park only when LEAVING the Library page (the new markup is another page); a Library re-render with different markup (sort, pill, search) rebuilds as before
    const stayingInLibrary = newIsMusic;   // anything that is not the Music page itself (other route, other Library tab, search results, tools) parks the Music page
    if (parking && !stayingInLibrary && libMusicShown && lastHtml !== null && root.firstElementChild && libCacheable() && (/pg-library/.test(lastHtml) || (isPhone() && /class="[^"]*\babc\b/.test(lastHtml)))) {
      const nodes = [...root.children];
      for (const el of nodes) { el.__pmDisp = el.style.display; el.style.display = 'none'; }
      // the fields (search box and its caret) of the page being parked are still the ones to carry over to the next page
      parkedFields = nodes.flatMap(n => [...(n.matches(FIELD_SEL) ? [n] : []), ...n.querySelectorAll(FIELD_SEL)]);
      libKeep = { html: lastHtml, nodes, parked: true, phone: isPhone(), fields: parkedFields };
    }
    libRestoreScroll = false; libMusicShown = newIsMusic;
  }
  // Dec 13 2026 (Trevor, iPhone): keep the scroll position of EVERY scroll container (page, zone panel, sheets, lists), not just the first match.
  // Dec 14 2026 (Library tab switch froze ~27 s): track elements scrolled sideways so the capture above never reads scrollLeft on ~100k Library nodes.
  if (!window.__pmScrollXInit) { window.__pmScrollXInit = true; document.addEventListener('scroll', ev => { const t = ev.target; if (t && t.nodeType === 1) { if (t.scrollTop || t.scrollLeft) pmScrolled.set(t, [t.scrollTop, t.scrollLeft]); else pmScrolled.delete(t); if (t.classList.contains('hrow')) { const sid = t.closest('.hshelf')?.dataset.shelf; if (sid) { if (t.scrollLeft) pmHomeX.set(sid, t.scrollLeft); else pmHomeX.delete(sid); } } } else if (t === document && (scrollY || scrollX)) pmWinScrolled = true; }, true); }
  const scrollKey = (e, i) => e.tagName + '.' + String(e.className).replace(/\s+/g, '.') + '#' + i;
  const kept = new Map(); if (!libRestoreScroll) liveAll('*').forEach((e, i) => { if (pmScrolled.has(e)) kept.set(scrollKey(e, i), pmScrolled.get(e)); });   // a restored Library keeps its own scroll positions. Dec 14 2026: scrollLeft is only read for elements scrolled sideways (pmScrollX); reading it on every node of the big Library took ~27 s
  const keepWin = libRestoreScroll || !pmWinScrolled ? [0, 0] : [scrollX, scrollY];   // reading scrollX/scrollY lays out the whole restored Library (1-2 s with 3,000 albums)
  const keepRc = libRestoreScroll ? 0 : root.querySelector('.rc.r5, .z5p')?.scrollTop || 0;
  // keep every field's value (typed text, empty or not) and the focused one's caret / selection
  const before = parkedFields || liveAll(FIELD_SEL), ae = document.activeElement;
  const saved = before.map(i => ({ key: fieldKey(i, before), value: i.value, checked: i.checked, focused: i === ae,
    start: i === ae ? safeSel(i, 'selectionStart') : null, end: i === ae ? safeSel(i, 'selectionEnd') : null, dir: i === ae ? safeSel(i, 'selectionDirection') : null,
    edited: i.dataset.pmEdited === '1' }));
  const focusOutside = ae && ae !== document.body && !root.contains(ae) ? ae : null;
  document.documentElement.classList.toggle('pm-zedit', !!S.zoneEdit);   // Dec 14 2026 review: the bottom bar stays opaque while editing zones
  const jbHtml = /jb5pg|pg-jukebox/.test(html); let jbRestored = false;
  if (jbKeep && jbKeep.parked && jbHtml && jbKeep.phone === isPhone()) {
    // back on the Jukebox: show the parked page again (its preview iframe never left the document) and patch it to the current markup
    for (const n of [...root.childNodes]) if (!jbKeep.nodes.includes(n) && !(libKeep && libKeep.parked && libKeep.nodes.includes(n))) n.remove();
    for (const el of jbKeep.nodes) { el.style.display = el.__pmDisp || ''; delete el.__pmDisp; }
    const tpl = document.createElement('template'); tpl.innerHTML = html;
    morphKids(root, [...jbKeep.nodes], [...tpl.content.childNodes], libKeep && libKeep.parked ? libKeep.nodes[0] : null);
    jbKeep = null; jbRestored = true; lastHtml = html; window.__pmRenders = (window.__pmRenders || 0) + 1;
  } else {
    if (jbKeep && jbKeep.parked && jbKeep.phone !== isPhone()) { for (const el of jbKeep.nodes) el.remove(); jbKeep = null; }
    const showingJb = !jbHtml && [...root.children].some(el => !parkedNode(el) && el.querySelector && el.querySelector('[data-jb5pvif]'));
    if (showingJb && !(jbKeep && jbKeep.parked)) {
      const nodes = [...root.children].filter(el => !(libKeep && libKeep.parked && libKeep.nodes.includes(el)));
      for (const el of nodes) { el.__pmDisp = el.style.display; el.style.display = 'none'; }
      jbKeep = { nodes, parked: true, phone: isPhone() };
    }
  }
  const parkedAnchor = () => (libKeep && libKeep.parked && libKeep.nodes[0]) || (jbKeep && jbKeep.parked && jbKeep.nodes[0]) || null;
  if ((libKeep && libKeep.parked && !libRestoreScroll) || (jbKeep && jbKeep.parked)) {
    // draw the other page beside the parked Library (keep live nodes intact when morphing so sheets, scroll positions, color pickers & visualizers never re-mount!)
    const tpl = document.createElement('template'); tpl.innerHTML = html;
    const liveKids = [...root.childNodes].filter(n => !parkedNode(n));
    // the live page goes BEFORE the parked Library in document order, so document.querySelector / getElementById / locator.first reach the live nav, bar and ids, not the hidden copy
    if (canMorph && liveKids.length) {
      morphKids(root, liveKids, [...tpl.content.childNodes], parkedAnchor());
    } else {
      for (const n of liveKids) n.remove();
      root.insertBefore(tpl.content, parkedAnchor());
    }
    lastHtml = html; window.__pmRenders = (window.__pmRenders || 0) + 1;
  } else if (!libRestoreScroll && !jbRestored) {
    if (canMorph) { const tpl = document.createElement('template'); tpl.innerHTML = html; morphKids(root, [...root.childNodes], [...tpl.content.childNodes]); }
    else root.innerHTML = html;
    lastHtml = html; window.__pmRenders = (window.__pmRenders || 0) + 1;
  }
  pinLibrary();
  morphKeyPrev = morphKey;
  if (kept.size) liveAll('*').forEach((e, i) => { const v = kept.get(scrollKey(e, i)); if (v) { e.scrollTop = v[0]; e.scrollLeft = v[1]; } });
  if (keepWin[0] || keepWin[1]) scrollTo(keepWin[0], keepWin[1]);
  const rc5 = root.querySelector('.rc.r5, .z5p'); if (rc5) rc5.scrollTop = keepRc;
  if (pmHomeX.size) root.querySelectorAll('.hshelf[data-shelf] .hrow').forEach(r => { const v = pmHomeX.get(r.closest('.hshelf').dataset.shelf); if (v && Math.abs(r.scrollLeft - v) > 1) r.scrollLeft = v; });   // Dec 15 2026: a rebuilt Home put every row except the first back to the start (Phase 3: .hrow now sits in .hrowwrap)
  syncHomeArrows(root);
  resumeHomeArrowSlides();   // Dec 27 2026: a redraw that stopped a Home arrow slide restarts it toward the same target
  const after = liveAll(FIELD_SEL);
  for (const sv of saved) {
    const el = after.find(x => fieldKey(x, after) === sv.key); if (!el) continue;
    // Dec 27 2026: a speaker volume slider the user moved is marked edited too, and putting that old dragged value back here
    // undid the sync to the saved volume (the knob stayed at the end while the number showed the lock). Speaker volume follows the saved value.
    if (sv.edited && el.tagName !== 'SELECT' && el.value !== sv.value && !(el.type === 'range' && el.dataset.act === 'spkvol' && !rangeHeld.has(el))) { el.value = sv.value; el.dataset.pmEdited = '1'; }
    if (el.type === 'checkbox' || el.type === 'radio') el.checked = sv.checked;
    if (sv.focused) { el.focus({ preventScroll: true }); if (sv.start != null) { try { el.setSelectionRange(sv.start, sv.end, sv.dir || 'none'); } catch { } } }
  }
  if (focusOutside && focusOutside.isConnected && document.activeElement !== focusOutside) focusOutside.focus({ preventScroll: true });
  // Coming-soon entries (screens Wiz is designing) carry a tooltip; they never open the classic UI.
  root.querySelectorAll('[data-act="classic"]').forEach(el => { const w = el.dataset.what; if (!CLASSIC_WIRED.has(w) && !(w === 'scenes' && isPhone())) { el.title = (SOON_LABEL[w] || 'This screen') + ' · Coming in the next build'; el.setAttribute('aria-disabled', 'true'); } });
  tools5?.mount(root); jb5?.mount(root); jb5?.paintLook();
  cal5?.watchInline?.(); cal5?.mountInline?.(root);   // HWMP-108: inline Calibration card in Settings › Zones & speakers
  paintChalk(root);
  homeArtWatch(root);
  viz5?.sync(root);
  syncLiveWave();
  zone5?.syncKnobs(root);   // analog EQ knobs of the speaker sheet / zone panel
  requestAnimationFrame(() => marquee(root));
  abcFitSoon();
}
// Dec 16 2026: while a station plays, every Now Playing / player-bar position line becomes the classic live wave (livewave.js), in the theme accent.
const LW_HOSTS = '.sk > .track[data-act="seek"], .mp > i.pg';
const lwHosts = new Set();   // hosts that carry a wave (a host dropped by a rebuild is switched off so the loop can stop)
function syncLiveWave() {
  const n = S.now, radio = isRadio(n?.item), playing = isPlaying(n);
  const rm = H.classList.contains('pm-reduce') || !!matchMedia?.('(prefers-reduced-motion: reduce)').matches;   // Premium's Reduce motion holds the wave still, like the classic setting
  if (rm) H.dataset.rm = 'on'; else if (H.dataset.rm === 'on') delete H.dataset.rm;
  const live = new Set(root ? root.querySelectorAll(LW_HOSTS) : []);
  for (const h of lwHosts) if (!live.has(h) || !h.isConnected) { setLiveWave(h, false, playing); lwHosts.delete(h); }
  for (const h of live) {
    if (radio && h.classList.contains('lw-on') && !h.querySelector(':scope > canvas.livewave')) { h.classList.remove('lw-on'); setLiveWave(h, false, playing); lwHosts.delete(h); }
    setLiveWave(h, radio, playing); if (radio) lwHosts.add(h); else lwHosts.delete(h);
  }
}
function flushRender() { if (!renderPending || renderBusy()) return; renderPending = false; render(); }
let guardsInstalled = false;
function installRenderGuards() {
  if (guardsInstalled) return;
  guardsInstalled = true;
  addEventListener('pointerdown', () => { ptrDown = true; }, true);
  const up = () => { if (!ptrDown) return; ptrDown = false; setTimeout(flushRender, 0); };   // after the click that follows mouseup
  addEventListener('pointerup', up, true); addEventListener('pointercancel', up, true);
  addEventListener('focusout', () => setTimeout(flushRender, 0), true);
  // phone: never rebuild the page while a finger is scrolling (and for a moment after, while momentum runs)
  addEventListener('touchstart', () => { touchScrolling = true; }, { passive: true, capture: true });
  const touchDone = () => { touchEndT = Date.now(); setTimeout(() => { if (Date.now() - touchEndT >= 350) { touchScrolling = false; flushRender(); } }, 400); };
  addEventListener('touchend', touchDone, { passive: true, capture: true }); addEventListener('touchcancel', touchDone, { passive: true, capture: true });
  addEventListener('scroll', () => { if (touchScrolling) { touchEndT = Date.now(); setTimeout(() => { if (Date.now() - touchEndT >= 350) { touchScrolling = false; flushRender(); } }, 400); } }, { passive: true, capture: true });
  root.addEventListener('input', e => { if (isField(e.target)) e.target.dataset.pmEdited = '1'; }, true);
  new MutationObserver(() => flushRender()).observe(document.body, { childList: true });   // a popover / sheet closing lets a waiting update through
}
function tickPos() { root?.querySelectorAll('.pos:not(.eqd-val)').forEach(e => e.textContent = fmt(livePos())); }

// ------------------------------------------------------------------ actions
const sliderPct = (el, ev) => { const r = (el.querySelector('.track') || el).getBoundingClientRect(); return Math.round(Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)) * 100); };
const menuHtml = items => items.map(it => it === '-' ? '<hr>' : it.h ? '<div class="h">' + it.h + '</div>' : '<div data-i="' + items.indexOf(it) + '"' + (it.warn || it.on ? ' class="' + (it.warn ? 'warn' : '') + (it.on ? ' on' : '') + '"' : '') + (it.on ? ' aria-checked="true" role="menuitemradio"' : '') + '>' + (it.dot ? '<span class="sdot ' + it.dot + '"></span>' : it.icon ? I(it.icon) : '') + (it.sub ? '<span class="pl2"><b>' + esc(it.label) + '</b><small>' + esc(it.sub) + '</small></span>' : esc(it.label)) + (it.on ? '<span class="pk-end">' + I('check', 16) + '</span>' : it.more ? '<span class="pk-end">' + I('right', 15) + '</span>' : '') + '</div>').join('');
/** a menu at the pointer on the desktop, a bottom sheet on the phone (same rows either way) */
function showMenu(x, y, items) {
  if (!isPhone()) return pop(x, y, items);
  document.querySelectorAll('.pm-pop, .pm-sheet').forEach(p => p.remove());
  const w = document.createElement('div'); w.className = 'pm-sheet';
  w.innerHTML = '<div class="pm-sheet-bg"></div><div class="glass pm-pop pm-sheet-c"><div class="pm-sheet-grip"></div>' + menuHtml(items) + '</div>';
  document.body.append(w);
  w.onclick = e => { if (e.target.closest('.pm-sheet-bg')) return w.remove(); const d = e.target.closest('[data-i]'); if (!d) return; w.remove(); items[+d.dataset.i].run?.(); };
}
function pop(x, y, items) {
  document.querySelectorAll('.pm-pop').forEach(p => p.remove());
  const p = document.createElement('div'); p.className = 'glass pm-pop';
  p.innerHTML = menuHtml(items);
  document.body.append(p);
  const w = p.offsetWidth, h = p.offsetHeight; p.style.left = Math.max(8, Math.min(innerWidth - w - 8, x)) + 'px'; p.style.top = Math.max(8, Math.min(innerHeight - h - 8, y)) + 'px';
  p.onclick = e => { const d = e.target.closest('[data-i]'); if (!d) return; p.remove(); LAST.x = e.clientX || LAST.x; LAST.y = e.clientY || LAST.y; items[+d.dataset.i].run?.(); };
  setTimeout(() => document.addEventListener('pointerdown', function off(e) { if (!p.contains(e.target)) { p.remove(); document.removeEventListener('pointerdown', off, true); } }, true));
}
// ------------------------------------------------------------------ anchored popovers (desktop)
// Premium 0.1.0: on the desktop nothing opens in the middle of the screen. Name prompts (and anything else that asks for input) open as a
// small popover at the click point, or at the focused control when opened from the keyboard, clamped to stay on screen.
// The phone keeps its own layout (native input there is fine; bottom sheets stay as they are).
const LAST = { x: null, y: null, t: 0 };
addEventListener('pointerdown', e => { if (e.clientX || e.clientY) { LAST.x = e.clientX; LAST.y = e.clientY; LAST.t = Date.now(); } }, true);
addEventListener('contextmenu', e => { if (e.clientX || e.clientY) { LAST.x = e.clientX; LAST.y = e.clientY; LAST.t = Date.now(); } }, true);
function anchorPoint() {
  const a = document.activeElement;
  if (Date.now() - LAST.t > 1500 && a && a !== document.body && a.getBoundingClientRect) { const r = a.getBoundingClientRect(); if (r.width || r.height) return { x: r.left, y: r.bottom + 6 }; }
  if (LAST.x != null) return { x: LAST.x, y: LAST.y + 4 };
  if (a && a !== document.body && a.getBoundingClientRect) { const r = a.getBoundingClientRect(); return { x: r.left, y: r.bottom + 6 }; }
  return { x: innerWidth / 2, y: innerHeight / 2 };
}
function placeAt(p, at) {
  const top = H.classList.contains('pmtb') ? 40 : 8, maxH = Math.max(200, innerHeight - top - 16);
  if (p.classList.contains('pm-panel')) p.style.maxHeight = maxH + 'px';
  const w = p.offsetWidth, h = Math.min(p.offsetHeight, maxH);
  p.style.left = Math.max(8, Math.min(innerWidth - w - 8, at.x)) + 'px';
  let y = at.y; if (y + h > innerHeight - 8) y = at.y - h - 8;
  p.style.top = Math.max(top, Math.min(innerHeight - h - 8, y)) + 'px';
}
/** Ask for a name in a popover at the pointer / trigger. Resolves the trimmed text, or null when cancelled. */
function askName(title, { value = '', ok = 'Add', at, plainTitle = false } = {}) {
  if (isPhone()) return Promise.resolve((prompt(title) || '').trim() || null);
  at = at || anchorPoint();
  return new Promise(res => {
    document.querySelectorAll('.pm-pop').forEach(p => p.remove());
    const p = document.createElement('div'); p.className = 'glass pm-pop pm-ask'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', title);
    p.innerHTML = '<div class="h"' + (plainTitle ? ' style="text-transform:none;letter-spacing:normal"' : '') + '>' + esc(title) + '</div><input type="text" maxlength="80" value="' + esc(value) + '" autocomplete="off"><div class="pm-ask-b"><button type="button" data-c>Cancel</button><button type="button" class="pri" data-o>' + esc(ok) + '</button></div>';
    document.body.append(p); placeAt(p, at);
    const inp = p.querySelector('input'); let done = false;
    const fin = v => { if (done) return; done = true; p.remove(); document.removeEventListener('pointerdown', off, true); res(v); };
    const submit = () => { const v = inp.value.trim(); fin(v || null); };
    p.querySelector('[data-o]').onclick = submit; p.querySelector('[data-c]').onclick = () => fin(null);
    p.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fin(null); } });
    const off = e => { if (!p.contains(e.target)) fin(null); };
    setTimeout(() => document.addEventListener('pointerdown', off, true));
    inp.focus(); inp.select();
  });
}

// Dec 13 2026 (Trevor): an anchored yes/no popover (desktop and phone), same look as askName.
function askConfirm(title, text, { ok = 'OK', warn = false, at } = {}) {
  at = at || anchorPoint();
  return new Promise(res => {
    document.querySelectorAll('.pm-pop').forEach(p => p.remove());
    const p = document.createElement('div'); p.className = 'glass pm-pop pm-ask pm-confirm'; p.setAttribute('role', 'alertdialog'); p.setAttribute('aria-label', title);
    p.innerHTML = '<div class="h">' + esc(title) + '</div><p class="d">' + esc(text) + '</p><div class="pm-ask-b"><button type="button" data-c>Cancel</button><button type="button" class="pri' + (warn ? ' warn' : '') + '" data-o>' + esc(ok) + '</button></div>';
    document.body.append(p); placeAt(p, at);
    let done = false;
    const fin = v => { if (done) return; done = true; p.remove(); document.removeEventListener('pointerdown', off, true); res(v); };
    p.querySelector('[data-o]').onclick = () => fin(true); p.querySelector('[data-c]').onclick = () => fin(false);
    p.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fin(false); } });
    const off = e => { if (!p.contains(e.target)) fin(false); };
    setTimeout(() => document.addEventListener('pointerdown', off, true));
    p.querySelector('[data-c]').focus();
  });
}
// Dec 13 2026 (Trevor: "how do I remove an AirPlay speaker?"): Forget speaker = the 0.8.4 "Forget device" call, DELETE /players/{playerId} (admin).
// The server drops it from every zone, deletes the device, and for AirPlay / Cast / DLNA also forgets the saved speaker and tears the session down
// (TEARDOWN, PTP peer released), so Add speaker finds it again and pairs fresh.
async function forgetSpeaker(dev, at) {
  const d = S.devices.find(x => String(x.id) === String(dev)); if (!d) return;
  if (role() !== 'admin') return needAdmin(at, 'Only an administrator can forget a speaker.', () => forgetSpeaker(dev, at));
  const ext = /^(airplay|cast|dlna):/.test(d.playerId || '');
  const ok = await askConfirm('Forget ' + d.name + '?', 'It leaves every zone and disappears from WavWiz.' + (ext ? ' To use it again, choose Add speaker; it is found and paired again.' : ' It shows up again if its player app connects again.'), { ok: 'Forget', warn: true, at });
  if (!ok) return;
  try { await api('/players/' + encodeURIComponent(d.playerId), { method: 'DELETE' }); toast(d.name + ' was forgotten'); await refresh(); }
  catch (e) { if (e.status === 401 || e.status === 403) signInAdmin(at, 'Sign in as admin to forget speakers.', () => forgetSpeaker(dev, at)); else toast(e.message, true); }
}
// Dec 13 2026 (HWMP-54): a picture the online-art worker just found swaps in on the tiles that show it - only those elements, no render.
// Dec 14 2026: CSS background layers already fall through to the next cover / placeholder, but a cover the server fetches online
// later (204 "none yet", cached 2 min) only showed after a re-render. Remember misses and ask again a few times with a cache-busting
// parameter; when a picture exists, put it on top of that element's layers. Nothing here ever stores "no art" for good.
const ARTQ = { miss: new Map(), busy: 0, q: [], tries: new Map() };

// Dec 14 2026 (Trevor: "I'd rather have the theme covers from original WavWiz rather than the WavWiz logo"): music without a picture gets the original
// generated cover (js/gencover.js, unchanged): deterministic per name, theme gradient from --accent / --accent2, big initials, wave pattern, note glyph;
// artists without a photo get the round generated portrait. Radio stations keep their own initials tiles.
// Load behaviour as in original WavWiz: dark tile while the picture loads; the generated cover only after the picture failed or came back 204 (or when
// there is no picture URL at all); it is removed again once a real picture loads (a later retry / online-art arrival).
const GENSEL = '[data-gk="album"],[data-gk="artist"],[data-gk="cat"]';   // Phase 3: category tiles (Years / Genres / Folders)
function genPaint(el, state) {   // state: 'ok' real picture, 'miss' no picture, 'wait' still checking
  const old = el.querySelector(':scope > svg.gencover');
  el.classList.toggle('art-miss', state === 'miss');
  if (state !== 'miss') { old?.remove(); return; }
  if (old) return;
  const t = document.createElement('template');
  t.innerHTML = el.dataset.gk === 'artist' ? portraitSvg(el.dataset.gn || '') : el.dataset.gk === 'cat' ? categorySvg(el.dataset.gcat || 'genre', el.dataset.gn || '') : coverSvg(el.dataset.gn || '', el.dataset.ga || '');
  el.prepend(t.content.firstChild);
}
const genState = new WeakMap();
async function genCheck(el) {
  const style = el.getAttribute('style') || '';
  if (genState.get(el) === style) return;
  genState.set(el, style);
  const urls = artUrlsOf(el);
  if (!urls.length) { genPaint(el, 'miss'); return; }
  const known = artNoneHas(urls);
  genPaint(el, known ? 'miss' : 'wait');   // dark while loading, unless every picture is already known to be missing
  if (known) {
    // Phase 3: every picture is already known to be missing - the generated cover is drawn; do not ask the server again on every
    // render / scroll / revisit (it is asked again only when the server announces new art, which clears the remembered misses).
    el.dataset.artLoaded = '0'; return;
  }
  for (const u of urls) {
    if (await artProbe(u)) { if (el.isConnected) { el.dataset.artLoaded = '1'; genPaint(el, 'ok'); } return; }
  }
  if (!el.isConnected) return;
  el.dataset.artLoaded = '0'; genPaint(el, 'miss');
  ARTQ.miss.set(el, urls[0]);
}
// Dec 14 2026 (Trevor, desktop 0.1.3: the Library froze, and froze again after leaving and coming back): genScan runs on every DOM change and every
// 1.5 s, and it used to queue a genCheck job for EVERY cover tile every time, even tiles already checked. With ~3,000 albums the queue grew to
// hundreds of thousands of jobs; artPump drained them in one endless promise chain (no yield), which blocked the main thread for tens of seconds.
// Now a tile is queued only when it is new or its picture style changed, a tile already waiting in the queue is never queued twice, and the pump
// yields to the browser (setTimeout 0) after a short slice so clicks, scrolling and closing the window always get through.
const genQueued = new WeakMap();
function genScan() {
  document.querySelectorAll(GENSEL).forEach(el => { if (el.classList.contains('srar')) return;
    // known-missing art: generated cover now, not after the probe queue
    if (!el.querySelector(':scope > svg.gencover') && el.dataset.artLoaded !== '1') { const u = artUrlsOf(el); if (!u.length || artNoneHas(u)) genPaint(el, 'miss'); }
    const style = el.getAttribute('style') || '';
    if (genState.get(el) === style || genQueued.get(el) === style) return;
    genQueued.set(el, style);
    ARTQ.q.push(() => { if (genQueued.get(el) === style) genQueued.delete(el); return genCheck(el); }); });
  artPump();
}

const artUrlsOf = el => [...(el.getAttribute('style') || '').matchAll(/url\((?:"([^"]*)"|'([^']*)'|([^)]*))\)/g)].map(m => (m[1] ?? m[2] ?? m[3] ?? '').replace(/&amp;/g, '&')).filter(u => u.includes('/api/v1/art/'));
// Dec 14 2026 (Trevor, phone Library: albums with no art sit as blank dark tiles for a long time every time he comes back to the Library):
// remember art URLs that answered 204 / 404 / an error, in memory and in localStorage (about a day), so a tile whose art is known missing
// draws its generated cover at once instead of waiting for the probe again. Cleared when art arrives or the art cache is rebuilt.
const ARTNONE_KEY = 'pm.artNone', ARTNONE_TTL = 24 * 3600e3;
const artNone = (() => { try { const o = JSON.parse(localStorage.getItem(ARTNONE_KEY) || '{}'), t = Date.now(), m = new Map(); for (const [k, v] of Object.entries(o)) if (t - v < ARTNONE_TTL) m.set(k, v); return m; } catch { return new Map(); } })();
let artNoneSave = 0;
function artNoneStore() { clearTimeout(artNoneSave); artNoneSave = setTimeout(() => { try { localStorage.setItem(ARTNONE_KEY, JSON.stringify(Object.fromEntries(artNone))); } catch { } }, 300); }
const artKey = u => String(u).replace(/[?&]rt=\d+/, '');
function artNoneHas(urls) { const t = Date.now(); return urls.length > 0 && urls.every(u => { const v = artNone.get(artKey(u)); return v != null && t - v < ARTNONE_TTL; }); }
function artNoneSet(u, miss) { const k = artKey(u); if (miss && /\/api\/v1\/art\/(radio|remote)\//.test(k)) return; if (miss) { artNone.set(k, Date.now()); artNoneStore(); } else if (artNone.delete(k)) artNoneStore(); }
function artNoneClear(match) { let n = 0; for (const k of [...artNone.keys()]) if (!match || match(k)) { artNone.delete(k); n++; } if (n) artNoneStore(); }
function artProbe(url) {
  // Dec 14 2026: fetch, not <img>: the server answers 204 (no picture yet) and an <img> reports that as an error, while fetch lets us see the status.
  return fetch(url, { credentials: 'same-origin' }).then(r => {
    const ok = r.status === 200 && (r.headers.get('content-type') || '').startsWith('image/');
    if (ok || r.status === 204 || r.status === 404) artNoneSet(url, !ok);
    return ok;
  }).catch(() => false);
}
let artSlice = 0, artYield = false;
function artPump() {
  if (artYield) return;
  if (!ARTQ.busy && !artSlice) artSlice = performance.now();
  while (ARTQ.busy < 4 && ARTQ.q.length) {
    if (performance.now() - artSlice > 12 && ARTQ.busy > 0) { artYield = true; setTimeout(() => { artYield = false; artSlice = performance.now(); artPump(); }, 0); return; }
    const job = ARTQ.q.shift(); ARTQ.busy++; job().finally(() => { ARTQ.busy--; artPump(); });
  }
  if (!ARTQ.q.length) artSlice = performance.now();
}
async function artCheckEl(el) {
  const urls = artUrlsOf(el); if (!urls.length) return;
  if (artNoneHas(urls)) { el.dataset.artLoaded = '0'; return; }   // Phase 3: known missing - no repeat request while browsing
  for (const u of urls) { if (await artProbe(u)) { el.dataset.artLoaded = '1'; return; } }
  el.dataset.artLoaded = '0';
  ARTQ.miss.set(el, urls[0]);
}
function artScan() {
  document.querySelectorAll('[style*="/api/v1/art/"]').forEach(el => {
    if (el.dataset.artSeen === el.getAttribute('style')) return;
    el.dataset.artSeen = el.getAttribute('style');
    ARTQ.q.push(() => artCheckEl(el));
  });
  artPump();
}
async function artRetryMisses() {
  const t = Date.now();
  for (const [el, u] of [...ARTQ.miss]) {
    if (!el.isConnected) { ARTQ.miss.delete(el); continue; }
    const n = (ARTQ.tries.get(u) || 0) + 1; ARTQ.tries.set(u, n);
    if (n > 6) { ARTQ.miss.delete(el); continue; }
    const again = u + (u.includes('?') ? '&' : '?') + 'rt=' + t;
    if (await artProbe(again)) {
      const s = el.getAttribute('style') || '';
      el.setAttribute('style', s.replace(/--cover:\s*/, '--cover:url(\"' + again.replace(/"/g, '%22') + '\"),'));
      el.dataset.artLoaded = '1'; el.dataset.artSeen = el.getAttribute('style'); ARTQ.miss.delete(el); genState.delete(el); genPaint(el, 'ok');
    }
  }
}
// Phase 3 (Trevor): no automatic re-asking for missing art while browsing. Pictures found by the lookup after a scan (or by a manual lookup)
// arrive as an "art" event, which clears the remembered misses and lets the tiles check again.
void artRetryMisses;
setInterval(() => { if (!document.hidden) { artScan(); genScan(); } }, 1500);
new MutationObserver(() => genScanSoon()).observe(document.documentElement, { childList: true, subtree: true });
let genSoon = 0; function genScanSoon() { if (genSoon) return; genSoon = requestAnimationFrame(() => { genSoon = 0; genScan(); }); }
function artArrived(d) {
  // online art arrived / art rebuilt: forget remembered misses so the tiles ask again
  if (d && (d.kind === 'rebuild' || d.kind === 'retry')) artNoneClear(); else artNoneClear();
  // Phase 3: category tiles (one /art/category picture) and tiles without an artist name check again too
  { const t0 = Date.now(); root.querySelectorAll('[data-gk="cat"]').forEach(x => { const st = x.getAttribute('style') || '';
      x.setAttribute('style', st.replace(/(\/api\/v1\/art\/category[^)"']*?)(?:([?&])av=\d+)?(?=[)"'])/g, (m, u) => u + '&av=' + t0)); x.dataset.artLoaded = ''; genState.delete(x); });
    if (!(d && d.artist)) root.querySelectorAll('[data-gk][data-art-loaded="0"]').forEach(x => { x.dataset.artSeen = ''; genState.delete(x); });
    genScanSoon(); }
  const a = d.artist || '', b = d.album || ''; if (!a) return;
  const t = Date.now();
  root.querySelectorAll('[data-artist]').forEach(el => {
    if (el.dataset.artist !== a || (b && el.dataset.album && el.dataset.album !== b)) return;
    [el, ...el.querySelectorAll('[style*="/api/v1/art/"]')].forEach(x => { const s = x.getAttribute('style') || ''; if (!s.includes('/api/v1/art/')) return;
      x.setAttribute('style', s.replace(/(\/api\/v1\/art\/[^)"']*?)(?:([?&])av=\d+)?(?=[)"'])/g, (m, u) => u + (u.includes('?') ? '&' : '?') + 'av=' + t)); });
  });
}
// Add to playlist… (default, easy to change: ADD_TO_PLAYLIST_MODE). Adds the songs once as a snapshot; genre/year also offer a smart playlist.
export const ADD_TO_PLAYLIST_MODE = 'snapshot';
async function addToPlaylistPicker(x, y, ref, { smart } = {}) {
  const pls = (await safe('/playlists')) || [];
  const add = async id => { try { const ids = ref.ids || ((await api('/library/tracks?' + new URLSearchParams(ref.query || {}))) || []).map(t => t.id); await api('/playlists/' + id + '/items', { method: 'POST', body: { ids } }); toast('Added ' + ids.length + ' songs'); } catch (e) { toast(e.message, true); } };
  pop(x, y, [{ h: 'Add to playlist' }, ...pls.filter(p => !p.smart).slice(0, 12).map(p => ({ label: p.name, icon: 'list', run: () => add(p.id) })), '-',
    { label: 'New playlist…', icon: 'plus', run: async () => { const name = await askName('Playlist name'); if (!name) return; try { const r = await api('/playlists', { method: 'POST', body: { name } }); await add(r.id); } catch (e) { toast(e.message, true); } } },
    ...(smart ? [{ label: 'Make a smart playlist', icon: 'sparkle', run: () => openClassic('smart') }] : [])]);
}
const SOON_LABEL = { eq: 'EQ editor', calibrate: 'Room calibration', timing: 'Timing & sync', output: 'Output', bitperfect: 'Bit-perfect', direct: 'Direct (no processing)',
  inputs: 'Audio inputs', library: 'Library browser', radio: 'Radio stations & podcasts', scenes: 'Scenes, alarms & schedules', kiosk: 'Jukebox big screen', queue: 'Queue tools',
  smart: 'Smart playlists', getting: 'Getting started', diag: 'Diagnostics', about: 'About & what\'s new', settings: 'Advanced settings', playback: 'Sound settings', appearance: 'Themes & appearance',
  network: 'Sharing & network settings', general: 'Backup & server settings', devices: 'Device settings', jukebox: 'Jukebox settings' };
// Dec 13 2026: speaker / scene menu entries open Premium screens (never "coming soon").
const zoneOfDev = dev => S.groups.find(g => (g.deviceIds || []).map(String).includes(String(dev))) || null;
async function openSpeakerPanel(dev, tab, at) {
  const devId = (dev && typeof dev === 'object') ? dev.id : dev;
  const g = zoneOfDev(devId);
  const gEff = g || { id: 0, name: 'Devices', deviceIds: [Number(devId)] };
  S.open = g ? g.id : null; S.openSpk = Number(devId); if (g) S.zone = String(g.id); S.spkDetail = null;
  if (zone5) { zone5.pickSpeaker(devId); zone5.Z.tab = tab === 'timing' ? 'timing' : tab === 'output' ? 'output' : 'sound'; if (isPhone()) zone5.Z.sub = 'speaker'; zone5.load(gEff, true); }
  render();
  if (tab === 'calibrate') cal5.open(g || null, at);
}
// Dec 13 2026 (Trevor): speaker menu "Set as reference" (PUT /groups/{id}/reference, admin) - same call as zone5 Timing > Change the reference.
async function setReference(dev, at) {
  const g = zoneOfDev(dev); if (!g) { toast('Only speakers in a zone can be set as a zone reference.', true); return; }
  const d = S.devices.find(x => String(x.id) === String(dev)) || {};
  if (role() !== 'admin') return needAdmin(at, 'Only an administrator can change the reference.', () => setReference(dev, at));
  try { await api('/groups/' + g.id + '/reference', { method: 'PUT', body: { zoneId: +dev } }); toast((d.name || 'Speaker') + ' is now the reference for ' + g.name); await refresh(); }
  catch (e) { toast(e.message, true); }
}
// one list for the phone "..." sheet, the desktop right-click and the phone long-press (ctxmenu.js uses it too)
function speakerMenuItems(dev, at) {
  const d = S.devices.find(x => String(x.id) === String(dev)) || {}, from = zoneOfDev(dev), ref = from && isRef(d, from);
  const spq = (S.qstate?.speakers || []).find(x => String(x.id) === String(dev));
  const spqName = spq?.queueId ? ((S.qstate?.queues || []).find(q => String(q.id) === String(spq.queueId))?.name || spq.queueName || 'Queue') : 'No queue';
  return [{ h: d.name || 'Speaker' }, { label: 'Queue · ' + spqName, icon: 'queue', more: true, run: () => openSpeakerQueuePicker(dev, at) }, '-', { h: 'Move to' }, ...S.groups.filter(z => z !== from).map(z => ({ label: z.name, icon: 'rooms', admin: true, run: () => moveSpeaker(dev, z.id) })),
    ...(from ? [{ label: 'Remove from ' + from.name, icon: 'right', warn: true, admin: true, run: () => moveSpeaker(dev, null) }] : []), '-',
    { label: 'Test sound', icon: 'sound', run: () => act('/zones/' + dev + '/test-sound', {}, 'Playing a test sound') },
    ...(/^airplay:/.test(d.playerId || '') ? [{ label: 'Reconnect now', icon: 'link', run: () => reconnectNow(d) }] : []),
    { label: d.muted ? 'Unmute' : 'Mute', icon: 'vol', run: () => api('/zones/' + dev, { method: 'PATCH', body: { muted: !d.muted } }).then(() => refresh()).catch(e => toast(e.message, true)) }, '-',
    { label: 'EQ & sound', icon: 'eq', run: () => openSpeakerPanel(dev, 'sound', at) },
    { label: 'Timing & sync', icon: 'clock', run: () => openSpeakerPanel(dev, 'timing', at) },
    { label: 'Calibrate', icon: 'mic', run: () => openSpeakerPanel(dev, 'calibrate', at) },
    ...(from ? [{ label: ref ? 'Reference ✓' : 'Set as reference', icon: 'star', admin: true, run: () => ref ? toast((d.name || 'This speaker') + ' is already the reference') : setReference(dev, at) }] : []), '-',
    { label: 'Rename…', icon: 'pencil', admin: true, run: () => renameSpeaker(dev, at) },
    ...(d.playerId ? [{ label: 'Forget speaker…', icon: 'x', warn: true, admin: true, run: () => forgetSpeaker(dev, at) }] : [])];
}
async function renameSpeaker(dev, at) {
  const d = S.devices.find(x => String(x.id) === String(dev)); if (!d) return;
  const n = await askName('Rename speaker', { value: d.name, ok: 'Rename', at }); if (!n || n === d.name) return;
  try { await api('/zones/' + d.id, { method: 'PATCH', body: { name: n } }); toast('Renamed to ' + n); await refresh(); }
  catch (e) { if (e.status === 403 || e.status === 401) signInAdmin(at, 'Sign in as admin to rename speakers.', () => renameSpeaker(dev, at)); else toast(e.message, true); }
}
function openSceneEditor(id, at) { const sc = id != null ? S.scenes.find(x => String(x.id) === String(id)) : null; return sched5.scene(sc || null, at || anchorPoint()); }
function openScheduleEditor5(id, at) { const r = S.schedules.find(x => String(x.id) === String(id)); return sched5.schedule(r || null, r?.kind === 'alarm' || r?.alarm ? 'alarm' : 'schedule', at || anchorPoint()); }
// HWMP-108: every "classic" action that openClassic really handles (a Premium screen / panel). Anything else is a coming-soon stub.
const CLASSIC_WIRED = new Set(['jukeboxpage', 'scenes', 'schedules', 'addspk', 'addspkdlna', 'smart', 'radioadd', 'podcastadd', 'appearance', 'about', 'diag', 'getting', 'playback', 'network', 'settings', 'general', 'library', 'calibrate', 'timing', 'calphone', 'calear', 'caldefaults', 'zonescal']);
function openClassic(what, at, targetId) {
  // Premium 0.1.0 (Trevor): the classic UI never opens from Premium. Screens Wiz is still rendering say so; the rest are Premium panels.
  if (what === 'jukeboxpage' || (what === 'jukebox' && isPhone())) { go('jukebox'); return; }
  if (what === 'scenes' || what === 'schedules') { go('scenes'); return render(); }
  if (what === 'addspk') return addSpeakerPanel(at);
  if (what === 'smart') return tools5.smartEditor(null, at);
  if (what === 'radioadd' || what === 'podcastadd') return radd5.open(what === 'podcastadd' ? 'podcast' : 'station', at);
  if (what === 'appearance') { go('settings'); S.setGroup = 'look'; if (isPhone()) S.psub = 'look'; return render(); }
  if (what === 'getting' && gs5) return gs5.open();   // Dec 25 2026 (Trevor): Help > Getting started opens the detailed page, not Diagnostics
  if (what === 'about' || what === 'diag' || what === 'getting') { go('settings'); S.setGroup = 'pc'; S.pcTab = what === 'about' ? 'about' : 'diag'; if (isPhone()) S.psub = 'pc'; pc5.load(true); return render(); }   // Premium r5: This computer tabs
  if (what === 'playback') { go('settings'); S.setGroup = 'sound'; if (isPhone()) S.psub = 'sound'; set5.load(); return render(); }   // Premium r5: Settings › Sound
  if (what === 'network' || what === 'settings') { go('settings'); if (what === 'network' || S.setGroup === 'zones') { S.setGroup = 'zones'; S.adv = true; if (isPhone()) S.psub = 'zonesadv'; } else S.adv = true; set5.load(); return render(); }
  if (what === 'addspkdlna') return addSpeakerPanel(at, 'dlna');
  if (what === 'general') { go('settings'); S.setGroup = 'pc'; S.pcTab = 'backup'; if (isPhone()) S.psub = 'pc'; bk5.reload(); return render(); }   // Premium r5: Backup tab (bk5.js)
  if (what === 'library') return panelApi.musicFoldersPanel(at);   // Premium r5: Music folders (first sound)
  const og = S.open != null ? S.groups.find(x => String(x.id) === String(S.open)) : null;
  if (what === 'zonescal') { go('settings'); S.setGroup = 'zones'; if (isPhone()) { S.route = 'settings'; S.psub = 'zonesadv'; } set5.load(); render(); setTimeout(() => document.querySelector('[data-s5cal]')?.scrollIntoView?.({ block: 'center' }), 50); return; }   // HWMP-108: the inline Calibration card
  if (what === 'calibrate' || what === 'timing') return cal5.open(og, at, null, targetId != null ? { targetId } : null);   // Premium r5: the calibrate popover / sheet
  if (what === 'calphone') return cal5.phone(og, at, targetId);
  if (what === 'calear') return cal5.ear(og, at, targetId);
  if (what === 'caldefaults') return cal5.defaults(at);
  return comingSoon(SOON_LABEL[what] || 'This screen', at);
}
function comingSoon(label, at) {
  at = at || anchorPoint();
  document.querySelectorAll('.pm-pop').forEach(p => p.remove());
  const p = document.createElement('div'); p.className = 'glass pm-pop pm-soon'; p.setAttribute('role', 'status');
  p.innerHTML = '<div class="h">' + esc(label) + '</div><div class="pm-soon-t">Coming in the next build</div><div class="nt">This screen is being designed for ' + esc(PRODUCT.name) + '.</div>';
  document.body.append(p); placeAt(p, at);
  setTimeout(() => document.addEventListener('pointerdown', function off(e) { if (!p.contains(e.target)) { p.remove(); document.removeEventListener('pointerdown', off, true); } }, true));
  setTimeout(() => p.remove(), 4000);
}
// HWMP-58 item 6: push-to-talk. The zone card / zone sheet mic and the player bar mic now drive the classic announce engine (js/announce.js pageTalker):
// a mouse HOLDS (press = start, release = send), a finger TAPS (tap = start, tap again or the Send pill = send), same as the classic app. The target is set
// from the button (this zone or Everywhere) and the module is loaded ahead of time so the press itself starts the microphone inside the user gesture (iOS).
// The classic engines (announce, etc.) report through js/util.js toast(), which writes into #toasts. Premium has no such box, so those messages used to vanish
// (e.g. "No speaker is playing in that zone"). Keep a hidden #toasts and forward everything dropped into it to the Premium toast stack.
{ let box = document.getElementById('toasts'); if (!box) { box = document.createElement('div'); box.id = 'toasts'; box.hidden = true; document.body.append(box); }
  new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) { if (n.nodeType === 1 && n.classList?.contains('toast')) { const t = n.dataset.msg || n.textContent; n.remove(); if (t) toast(t, n.classList.contains('bad')); } } }).observe(box, { childList: true }); }
let Ann = null, annLoading = null, annPress = null, annPointer = '';
const annLoad = () => Ann ? Promise.resolve(Ann) : (annLoading = annLoading || import('/js/announce.js').then(m => (Ann = m)).catch(e => { annLoading = null; throw e; }));
// HWMP-102: a zone target is sent as "g:<zone id>" so the server looks up the queues that zone's speakers are checked onto. It used to send the
// zone's old playbackId ("default" under queue-first), so talking to a zone whose speakers play another queue said "No speaker is playing in that zone"
// (or talked to the Main Queue instead). The player-bar mic follows the "Announce to" picker: a picked zone talks to that zone, else all zones.
function annTarget(target) {   // pick the zone (or everywhere) for this announcement
  if (target === 'everywhere') {
    let pref = null, picked = null; try { pref = localStorage.getItem('wavwiz.announceTo'); picked = localStorage.getItem('pm.zone'); } catch { /* no storage */ }
    const pg = pref === 'zone' ? S.groups.find(x => String(x.id) === String(picked)) : null;
    if (pg) { setApiZone('g:' + pg.id); return true; }
    try { localStorage.setItem('wavwiz.announceTo', 'everywhere'); } catch { /* no storage */ }
    setApiZone(null); return true;
  }
  const g = S.groups.find(x => String(x.id) === String(target)) || curGroup(); if (!g) { toast('Pick a zone to talk to first.', true); return false; }
  try { localStorage.setItem('wavwiz.announceTo', 'zone'); } catch { /* no storage */ }
  setApiZone('g:' + g.id); return true;
}
function annReady() {
  if (role() === 'view') { toast('Your access is view-only.', true); return false; }
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) { Ann?.insecureSheet?.(); if (!Ann) toast('The microphone needs a secure (https) connection.', true); return false; }
  return true;
}
async function talkBegin(target, el, touch) {
  try {
    if (!Ann) await annLoad();
    if (!annReady() || !annTarget(target)) return;
    const t = Ann.pageTalker();
    if (touch) { const on = t.toggle(); (el?.closest('.ann, .talk') || el)?.classList.toggle('rec', !!on); return; }
    annPress = t.start('hold'); (el?.closest('.ann, .talk') || el)?.classList.add('rec');
  } catch (e) { toast('Announce could not start: ' + e.message, true); }
}
function talkEnd() {
  root.querySelectorAll('.ann.rec, .talk.rec').forEach(a => a.classList.remove('rec'));
  if (!annPress || !Ann) { annPress = null; return; }
  const p = annPress; annPress = null; try { Ann.pageTalker().stop(p); } catch { /* already ended */ }
}
let signInAdmin, needAdmin, addSpeakerPanel, backupPanel;   // panels.js (Premium-native sign-in as admin, Add a speaker, Backup)
function go(r, keepQueueView) { if (r === 'speakers') r = 'zones'; if (r === 'queue' && !keepQueueView) setQueueView(null); if (r === 'library') { S.libList = null; S.la = null; S.openPl = null; RM.open = null; } if (r === 'home') { loadHome(); if (S.route !== 'home') HREMOTE.sections = []; loadHomeRemote(true); } if (r !== 'library' || S.route !== 'library') { S.libSearch = null; SQ.seq++; SQ.page?.abort(); document.querySelectorAll('.pm-srch').forEach(p => p.remove()); } S.route = r; S.open = null; S.openSpk = null; S.psub = ''; history.replaceState(null, '', '#' + r); render(); if (r === 'jukebox') loadJb(); S.gsOpen = false; }   // Dec 25 2026: any navigation (incl. the Help menu) leaves the detailed Getting started page

// Rename a zone: ask for the new name, save it with PATCH /groups/{id} (admin-only on the server), then reload so the header and card update.
async function renameZone(id, at) {
  const zg = S.groups.find(x => String(x.id) === String(id));
  if (!zg) return;
  if (role() !== 'admin') return needAdmin(at, 'Sign in as admin to rename zones.', () => renameZone(id, at));
  const n = await askName('Rename zone', { value: zg.name, ok: 'Rename', at });
  if (!n || n === zg.name) return;
  try { await api('/groups/' + zg.id, { method: 'PATCH', body: { name: n } }); toast('Renamed to ' + n); await loadAll(); }
  catch (e) { if (e.status === 403 || e.status === 401) signInAdmin(at, 'Sign in as admin to rename zones.', () => renameZone(id, at)); else toast(e.message || 'Could not rename', true); }
}
async function onClick(ev) {
  const t = ev.target, goEl = t.closest('[data-go]'), libEl = t.closest('[data-lib]'), pill = t.closest('[data-pill]'), sg = t.closest('[data-setg]');
  const a = t.closest('[data-act]'), act_ = a?.dataset.act;
  if (libEl || pill) { S.libList = null; S.la = null; RM.open = null; }
  const z5el = t.closest('[data-z5]'), s5el = t.closest('[data-s5]');
  const t5el = t.closest('[data-t5]');
  if (t5el && tools5) { ev.stopPropagation(); tools5.act(t5el); return; }
  const lb5el = t.closest('[data-lb5]');
  if (lb5el && lib5 && !t.closest('[data-act]')) { ev.stopPropagation(); lib5.act(lb5el); return; }
  const bk5el = t.closest('[data-bk5]');
  if (bk5el && bk5) { ev.stopPropagation(); bk5.act(bk5el); return; }
  const sh5el = t.closest('[data-sh5]');
  if (sh5el && share5) { ev.stopPropagation(); share5.act(sh5el); return; }
  const l5el = t.closest('[data-l5]');
  if (l5el && look5) { ev.stopPropagation(); look5.act(l5el); return; }
  const m5el = t.closest('[data-m5]');
  if (m5el && mus5) { ev.stopPropagation(); await mus5.act(m5el); return; }
  const pc5el = t.closest('[data-pc5]');
  if (pc5el && pc5) { ev.stopPropagation(); await pc5.act(pc5el); return; }
  if (s5el && set5) { ev.stopPropagation(); await set5.act(s5el, ev); return; }
  if (z5el && zone5 && (S.open != null || S.openSpk != null)) { const zg = S.open != null ? S.groups.find(x => String(x.id) === String(S.open)) : { id: 0, name: 'Devices', deviceIds: [Number(S.openSpk)] }; if (zg) { ev.stopPropagation(); await zone5.act(z5el, ev, zg); return; } }   // Dec 21 2026: buttons on an ungrouped speaker's settings work too
  if (act_?.startsWith('acc-') && accounts) { await accounts.act(a, ev); return; }
  if (a && (act_ === 'talk')) return;
  if (act_ && !['np', 'openzone'].includes(act_) || !a) { /* fall through */ }
  if (goEl && !a?.closest('[data-go]')?.contains(goEl) === false && !a) { go(goEl.dataset.go); return; }
  if (goEl && (!a || goEl.contains(a) === false)) { if (goEl.dataset.go === 'queue' && S.route === 'np') { setQueueView(activeQueueId(S)); go('queue', true); return; } go(goEl.dataset.go); return; }
  const srA = ev.target.closest('[data-srart]');
  if (srA && !a) { const n = srA.dataset.srart; S.libSearch = null; S.libTab = 'music'; S.libTool = ''; S.libPill = 'albums'; S.l5 = S.l5 || {}; S.l5.filter = { k: 'artist', v: n, from: 'artists' }; go('library'); return; }
  if (libEl && !a) { S.libSearch = null; S.libTab = libEl.dataset.lib; S.libTool = ''; if (S.route !== 'library') S.route = 'library'; render(); return; }
  if (pill) { if (S.libSearch) { S.libSearch = null; SQ.seq++; SQ.page?.abort(); } S.libPill = pill.dataset.pill; lib5?.clearFilter(); render(); return; }
  if (sg) { S.setGroup = sg.dataset.setg; if (S.ssQ) { S.ssQ = ''; root.querySelectorAll('[data-setsearch]').forEach(i => { i.value = ''; delete i.dataset.pmEdited; }); } render(); return; }   // HWMP-165: picking a group leaves search
  const qrow = !a && isPhone() ? t.closest('.qr[data-qi]') : null;   // Dec 14 2026: a tap on a queue row plays from it
  if (qrow && !t.closest('.gr')) return act(zp('/stream/jump'), { index: +qrow.dataset.qi });
  // Dec 15 2026 (Trevor: could not open albums): a click or tap on a local album tile or row (not on one of its buttons) opens the album page.
  const alOpen = !a ? t.closest('.al[data-album]:not(.rmal), tr.lb5r[data-album]:not(.rmal)') : null;
  if (alOpen) return laOpen(alOpen.dataset.artist, alOpen.dataset.album);
  if (!a) return;
  const id = a.dataset.id, g = id ? S.groups.find(x => String(x.id) === String(id)) : curGroup();
  const n = S.now;
  if (gs5 && gs5.handles(act_)) { gs5.act(a, ev); return; }   // Dec 25 2026: detailed Getting started page buttons
  switch (act_) {
    case 'spktest': { ev.stopPropagation(); const d = S.devices.find(x => String(x.id) === String(a.dataset.dev)); return d ? testSpeaker(d) : undefined; }
    case 'hremote': {
      S.libTab = 'music'; S.libTool = null; S.libSearch = null; go('library');
      const opened = rmOpen('album', a.dataset.sid, a.dataset.v, a.dataset.n);
      if (RM.open) RM.open.fromHome = true;
      return opened;
    }
    case 'hopen': { const c = a.closest('[data-album]'); if (!c || !lib5) return; S.libTab = 'music'; go('library'); lib5.openFilter('artist', c.dataset.artist); return render(); }
    case 'hall': return homeSeeAll(a.dataset.id);
    case 'hscroll': { const row = a.closest('.hshelf')?.querySelector('.hrow'); if (row) hArrowPress(row, +a.dataset.d); return; }
    case 'hcat': { if (!lib5) return; S.libTab = 'music'; S.libTool = ''; go('library'); lib5.openFilter(a.dataset.k, a.dataset.v); return render(); }
    case 'hcatplay': { ev.stopPropagation(); return act(zp('/stream/play'), { kind: 'node', node: a.dataset.k + ':' + a.dataset.v }); }
    case 'hpl': { S.libTab = 'playlists'; return go('library'); }
    case 'hsmart': { S.libTab = 'playlists'; return go('library'); }
    case 'hsmartplay': return act(zp('/stream/play'), { kind: 'smart', id: a.dataset.id });
    case 'pp': { const m = jbZone() ? tNow() : n; return act(tzp(isPlaying(m) ? '/stream/pause' : m?.state === 'paused' ? '/stream/resume' : '/stream/play'), {}); }
    case 'next': return act(tzp('/stream/next')); case 'prev': return act(tzp('/stream/prev'));
    case 'shuffle': { const on = !n?.shuffle; if (S.now) { S.now.shuffle = on; render(); } return act(zp('/stream/shuffle'), { on }); }
    case 'repeat': { const next = { all: 'one', one: 'off', off: 'all' }[repMode(n)]; if (S.now) { S.now.repeat = next; render(); } return act(zp('/stream/repeat'), { mode: next }); }   // all -> one -> off -> all; the button updates at once and the page is patched, not rebuilt (no art redraw)
    case 'seek': if (liveNow(n)) return;   /* radio / receiver: not seekable */ if (n?.durationMs) { S.pos = sliderPct(a, ev) / 100 * n.durationMs; S.posAt = performance.now(); return act(tzp('/stream/seek'), { ms: Math.round(S.pos) }); } return;
    case 'gcap': case 'dcap': { const v = Math.max(10, sliderPct(a, ev)); return setCap(act_ === 'dcap' ? 'd' : 'g', a.dataset.id, v, v < 100, { x: ev.clientX, y: ev.clientY }); }
    case 'caplock': { const kd = a.dataset.kind, o = kd === 'd' ? S.devices.find(x => String(x.id) === String(a.dataset.id)) : S.groups.find(x => String(x.id) === String(a.dataset.id)); if (!o) return; const c = capInfo(kd === 'd' ? null : o, kd === 'd' ? o : null); return setCap(kd, a.dataset.id, c.cap, !c.locked, { x: ev.clientX, y: ev.clientY }); }
    case 'gvol': if (g) { g.volume = sliderPct(a, ev); render(); return act('/groups/' + g.id + '/volume', { set: g.volume }); } return;
    case 'master': return act('/zones/master', { set: sliderPct(a, ev) });
    case 'pauseall': {
      const playingIds = (S.qstate?.queues || []).filter(q => q.playing).map(q => q.id);
      const res = await api('/queues/pause-all', { method: 'POST', body: {} }).catch(() => null);
      S.pausedAllIds = (res?.pausedIds && res.pausedIds.length) ? res.pausedIds : playingIds;
      return refresh();
    }
    case 'playall': {
      const ids = S.pausedAllIds || [];
      await api('/queues/play-all', { method: 'POST', body: { queueIds: ids } }).catch(() => {});
      S.pausedAllIds = [];
      return refresh();
    }
    case 'zpickqueue': {
      ev.stopPropagation();
      const zid = +a.dataset.zid, zInfo = (S.qstate?.zones || []).find(z => z.id === zid) || {}, qs = S.qstate?.queues || [];
      const r = a.getBoundingClientRect();
      const items = [
        { h: 'Playing queue' },
        ...qs.map(x => ({
          label: x.name,
          icon: x.locked ? 'lock' : '',
          sub: plural5(x.deviceIds?.length || 0, 'device'),
          on: x.id === zInfo.queueId,
          run: async () => {
            try { const res = await api('/queues/' + encodeURIComponent(x.id) + '/zone', { method: 'POST', body: { zoneId: zid, assigned: true } }); if (res?.state) S.qstate = res.state; S.activeQueue = x.id; localStorage.setItem('pm.queue', x.id); refresh(); }
            catch (e) { toast(e.message || 'Could not switch queue', true); }
          }
        })),
        ...(zInfo.queueId ? ['-', {
          label: 'Leave queue (stop playing)', icon: 'pause', warn: true,
          run: async () => {
            try { const res = await api('/queues/' + encodeURIComponent(zInfo.queueId) + '/zone', { method: 'POST', body: { zoneId: zid, assigned: false } }); if (res?.state) S.qstate = res.state; refresh(); }
            catch (e) { toast(e.message || 'Could not leave queue', true); }
          }
        }] : []),
        '-',
        {
          label: '+ New queue', icon: 'plus',
          run: async () => {
            const nm = await askName('Queue name'); if (nm == null) return;
            const res = await api('/queues', { method: 'POST', body: { name: nm || undefined, zoneIds: [zid] } }).catch(e => { toast(e.message, true); return null; });
            if (res?.queue?.id) { S.activeQueue = res.queue.id; localStorage.setItem('pm.queue', S.activeQueue); if (res.state) S.qstate = res.state; refresh(); }
          }
        }
      ];
      return showMenu(r.left, r.bottom + 6, items);
    }
    case 'zaddspk': {
      ev.stopPropagation();
      const zid = +a.dataset.zid, r = a.getBoundingClientRect();
      const inZone = new Set(S.groups.flatMap(g => g.deviceIds || []));
      const unas = S.devices.filter(d => !inZone.has(d.id));
      if (unas.length) {
        const items = [
          { h: 'Add speaker to zone' },
          ...unas.map(d => ({ label: d.name, sub: speakerOutputLabel(d, isPhone(), S.apHealthByPlayer?.[d.playerId]), icon: 'plus', run: () => moveSpeaker(d.id, zid) })),
          '-',
          { label: 'Find network / browser speaker…', icon: 'cast', run: () => addSpeakerPanel({ x: r.left, y: r.bottom + 8 }) }
        ];
        return showMenu(r.left, r.bottom + 6, items);
      }
      return addSpeakerPanel({ x: r.left, y: r.bottom + 8 });
    }
    case 'zcal': {
      ev.stopPropagation();
      const zg = S.groups.find(x => String(x.id) === String(a.dataset.zid));
      const r = a.getBoundingClientRect();
      return cal5.open(zg || null, { x: r.left, y: r.bottom + 8 });
    }
    case 'zdelete': {
      ev.stopPropagation();
      const zid = +a.dataset.zid, zg = S.groups.find(x => x.id === zid);
      if (!zg) return;
      try { await api('/groups/' + zid, { method: 'DELETE' }); S.open = null; await loadAll(); toast('Zone deleted'); }
      catch (e) { adminErr(e, 'Sign in as admin to delete zones.'); }
      return;
    }
    case 'assignunassigned': {
      ev.stopPropagation();
      const did = +a.dataset.did, d = S.devices.find(x => x.id === did), r = a.getBoundingClientRect();
      if (!d) return;
      const items = [
        { h: 'Add ' + d.name + ' to' },
        ...S.groups.map(z => ({ label: z.name, icon: 'rooms', run: () => moveSpeaker(did, z.id) })),
        '-',
        { label: '+ New zone…', icon: 'plus', run: async () => { const nm = await askName('New zone name'); if (!nm) return; try { await api('/groups', { method: 'POST', body: { name: nm, deviceIds: [did], own: true } }); toast('Created ' + nm); refresh(); } catch (e) { adminErr(e, 'Sign in as admin to create zones.'); } } }
      ];
      return showMenu(r.left, r.bottom + 6, items);
    }
    case 'spksheet': ev.stopPropagation(); S.spkDetail = null; S.spkOpen = !S.spkOpen; S.spkAddOpen = false; return render();   // the Add speakers dropdown starts closed each time the sheet opens
    case 'closespksheet': S.spkOpen = false; S.spkAddOpen = false; return render();
    case 'spkaddtoggle': ev.stopPropagation(); S.spkAddOpen = !S.spkAddOpen; return render();   // Dec 25 2026 (Trevor): Add speakers dropdown in the queue Devices sheet
    case 'spkexp': { ev.stopPropagation(); const zid = a.dataset.zid; S.spkExp[zid] = !S.spkExp[zid]; return render(); }
    case 'zcol': { ev.stopPropagation(); const k = String(a.dataset.zid || ''); S.zCol = S.zCol || {}; S.zCol[k] = !S.zCol[k]; return render(); }
    case 'qall': {
      ev.stopPropagation();
      const qid = a.dataset.qid, want = a.dataset.on === '1';
      const q = (S.qstate?.queues || []).find(x => x.id === qid) || activeQueueObj(S);
      const curSet = new Set((q?.deviceIds || []).map(String));
      const spks = (S.qstate?.speakers || S.devices || []);
      try {
        let last = null;
        for (const sp of spks) {
          const has = curSet.has(String(sp.id));
          if (has !== want) last = await api('/queues/' + encodeURIComponent(qid) + '/speaker', { method: 'POST', body: { deviceId: +sp.id, assigned: want } });
        }
        if (last?.state) S.qstate = last.state;
        render(); refresh();
      } catch (e) { toast(e.message || 'Could not update speakers', true); }
      return;
    }
    case 'spkqpick': {
      ev.stopPropagation();
      return openSpeakerQueuePicker(+a.dataset.did, a.getBoundingClientRect());
    }
    case 'qzone': { ev.stopPropagation(); try { const r = await api('/queues/' + encodeURIComponent(a.dataset.qid) + '/zone', { method: 'POST', body: { zoneId: +a.dataset.zid, assigned: a.dataset.on === '1' } }); if (r?.state) S.qstate = r.state; render(); refresh(); } catch (e) { toast(e.message || 'Zone is locked', true); } return; }
    case 'qspk': { ev.stopPropagation(); try { const r = await api('/queues/' + encodeURIComponent(a.dataset.qid) + '/speaker', { method: 'POST', body: { deviceId: +a.dataset.did, assigned: a.dataset.on === '1' } }); if (r?.state) S.qstate = r.state; render(); refresh(); } catch (e) { toast(e.message || 'Speaker is locked', true); } return; }
    case 'spkmute5': { ev.stopPropagation(); const d = S.devices.find(x => String(x.id) === String(a.dataset.did)); if (!d) return; try { await api('/zones/' + encodeURIComponent(d.id), { method: 'PATCH', body: { muted: !d.muted } }); d.muted = !d.muted; } catch (e) { toast(e.message, true); } return refresh(); }   // Dec 27 2026: round Mute button on the Devices rows
    case 'spkvollock': { ev.stopPropagation(); await api('/zones/' + encodeURIComponent(a.dataset.did) + '/volumelock', { method: 'PUT', body: { locked: a.dataset.on === '1' } }).catch(e => toast(e.message, true)); return refresh(); }
    case 'qvollock': { ev.stopPropagation(); await api('/queues/' + encodeURIComponent(a.dataset.qid) + '/volumelock', { method: 'PUT', body: { locked: a.dataset.on === '1' } }).catch(e => toast(e.message, true)); return refresh(); }
    case 'zvollock': { ev.stopPropagation(); await api('/groups/' + a.dataset.zid + '/volumelock', { method: 'PUT', body: { locked: a.dataset.on === '1' } }).catch(e => toast(e.message, true)); return refresh(); }
    case 'zonelock': { ev.stopPropagation(); await api('/groups/' + a.dataset.zid + '/lock', { method: 'PUT', body: { locked: a.dataset.on === '1' } }).catch(e => toast(e.message, true)); return refresh(); }
    case 'selqueue': { ev.stopPropagation(); S.activeQueue = a.dataset.qid; localStorage.setItem('pm.queue', S.activeQueue); return refresh(); }
    // HWMP-123: queue cards -> queue detail
    case 'openqueue': { ev.stopPropagation(); setQueueView(a.dataset.qid); return refresh(); }
    case 'queuesback': { ev.stopPropagation(); S.newQueueOpen = false; setQueueView(null); return render(); }
    case 'qcardpp': {
      ev.stopPropagation();
      const qid = a.dataset.qid, zq = '?zoneId=' + encodeURIComponent(qid);
      const path = a.dataset.playing === '1' ? '/stream/pause' : a.dataset.state === 'paused' ? '/stream/resume' : '/stream/play';
      try { await api(path + zq, { method: 'POST', body: {} }); } catch (e) { toast(e.message, true); }
      return refresh();
    }
    // Dec 26 2026 (Trevor, t4266u): queue card Skip - next track for that card's queue (same /stream/next the mini player uses, with this queue's zoneId).
    case 'qcardskip': {
      ev.stopPropagation();
      if (a.disabled) return;
      try { await api('/stream/next?zoneId=' + encodeURIComponent(a.dataset.qid), { method: 'POST', body: {} }); } catch (e) { toast(e.message, true); }
      return refresh();
    }
    // Dec 26 2026 (Trevor, t4266u): the card's "N devices" pill is the speaker select - opens the existing queue Devices sheet for that queue.
    case 'qcardspk': {
      ev.stopPropagation();
      const qid = a.dataset.qid;
      if (qid && qid !== activeQueueId(S)) { S.activeQueue = qid; try { localStorage.setItem('pm.queue', qid); } catch { } }   // the Devices sheet shows the active queue
      S.spkDetail = null; S.spkOpen = true; S.spkAddOpen = false;
      return render();
    }
    case 'qswitch': { ev.stopPropagation(); const qs = S.qstate?.queues || [];   // HWMP-116 (t3575u): always the queue submenu (the queue(s) + New queue), even with only one queue; speakers are the speaker button's job
      const r = a.getBoundingClientRect(); const m = showMenu(Math.max(8, r.left), r.top - 8, [{ h: 'Active queues' }, ...qs.map(x => ({ label: x.name + ' (' + (x.deviceIds?.length || 0) + ')', icon: x.locked ? 'lock' : '', on: x.id === activeQueueId(S), run: () => { S.activeQueue = x.id; localStorage.setItem('pm.queue', x.id); refresh(); } })), '-', { label: '+ New queue', run: async () => { const nm = await askName('Queue name'); const res = await api('/queues', { method: 'POST', body: { name: nm || undefined } }).catch(e => { toast(e.message, true); return null; }); if (res?.queue?.id) { S.activeQueue = res.queue.id; localStorage.setItem('pm.queue', S.activeQueue); if (res.state) S.qstate = res.state; refresh(); } } }]); const pm = document.querySelector('body > .pm-pop'); if (pm) pm.style.top = Math.max(8, Math.min(innerHeight - pm.offsetHeight - 8, r.top - pm.offsetHeight - 8)) + 'px'; return m; }
    case 'newqueue': { ev.stopPropagation(); if (S.newQueueOpen) { S.newQueueOpen = false; } S.newQueueOpen = true; render(); setTimeout(() => document.querySelector('[data-newq]')?.focus(), 30); return; }
    case 'newqueuecancel': { S.newQueueOpen = false; return render(); }
    case 'newqueuecreate': return createQueueFromInput();
    case 'renamequeue': case 'queuemenu': {
      ev.stopPropagation();
      const qid = a.dataset.qid || activeQueueId(S); const qq = (S.qstate?.queues || []).find(x => x.id === qid); if (!qq) return;
      const rename = async () => { const nm = await askName('Rename queue', { value: qq.name, ok: 'Rename' }); if (!nm || nm === qq.name) return; try { const r = await api('/queues/' + encodeURIComponent(qid), { method: 'PATCH', body: { name: nm } }); if (r?.state) S.qstate = r.state; } catch (e) { toast(e.message, true); } refresh(); };
      if (act_ === 'renamequeue') { await rename(); return; }
      const r = a.getBoundingClientRect();
      return pop(r.left, r.bottom + 6, [{ h: qq.name }, { label: 'Rename…', icon: 'pencil', run: rename }, ...(S.route === 'queue' && queueDetailId() === qid ? [] : [{ label: 'Open queue', icon: 'list', run: () => { setQueueView(qid); go('queue', true); refresh(); } }]),
        { label: qq.playing ? 'Pause' : 'Play', icon: qq.playing ? 'pause' : 'play', run: async () => { const zq = '?zoneId=' + encodeURIComponent(qid); try { await api((qq.playing ? '/stream/pause' : qq.state === 'paused' ? '/stream/resume' : '/stream/play') + zq, { method: 'POST', body: {} }); } catch (e) { toast(e.message, true); } refresh(); } },
        { label: 'Clear queue', icon: 'x', run: async () => { if (qq.locked) return toast(QLOCK_HINT, true); try { await api('/queue/clear?zoneId=' + encodeURIComponent(qid), { method: 'POST', body: {} }); toast('Queue cleared'); } catch (e) { toast(e.message, true); } refresh(); } },
        ...((S.qstate?.queues?.length || 0) > 1 ? [{ label: 'Close queue', icon: 'x', run: async () => { await api('/queues/' + encodeURIComponent(qid), { method: 'DELETE' }).catch(e => toast(e.message, true)); if (S.qView === qid) setQueueView(null); await refreshOnce(); promoteQueue(qid); } }] : [])]);
    }
    // HWMP-122: after closing the active queue (Main Queue included), the first remaining queue becomes the active one.
    function promoteQueue(closedId) { const qs = S.qstate?.queues || []; if (!qs.length || qs.some(q => q.id === S.activeQueue)) return; if (S.activeQueue && S.activeQueue !== closedId && S.activeQueue !== 'default') return; S.activeQueue = qs[0].id; try { localStorage.setItem('pm.queue', qs[0].id); } catch { } render(); }
    case 'closequeue': { ev.stopPropagation(); if (S.qView === a.dataset.qid) setQueueView(null); await api('/queues/' + encodeURIComponent(a.dataset.qid), { method: 'DELETE' }).catch(e => toast(e.message, true)); await refreshOnce(); promoteQueue(a.dataset.qid); return; }
    case 'zsub': S.zSub = a.dataset.v === 'scenes' ? 'scenes' : 'zones'; S.open = null; return render();
    case 'openspksheet':
    case 'openspkdsp': {
      if (t.closest('[data-stop]') && !a.classList.contains('dsp-chip')) return;
      ev.stopPropagation();
      const dg = S.groups.find(x => String(x.id) === String(a.dataset.gid)) || null;
      const dd = S.devices.find(x => String(x.id) === String(a.dataset.did || a.dataset.dev));
      S.spkOpen = false; S.spkDetail = null;
      if (dd && zone5) {
        const gEff = dg || { id: 0, name: 'Devices', deviceIds: [dd.id] };
        S.open = dg ? dg.id : null;
        S.openSpk = dd.id;
        zone5.pickSpeaker(dd.id);
        zone5.Z.tab = a.dataset.tab === 'timing' ? 'timing' : a.dataset.tab === 'output' ? 'output' : 'sound';
        if (isPhone()) zone5.Z.sub = 'speaker';
        zone5.load(gEff, true);
        render();
      }
      return;
    }
    case 'closespkdetail': S.spkDetail = null; S.openSpk = null; if (zone5) zone5.Z.sub = null; return render();
    case 'zprev': case 'znext': { ev.stopPropagation(); const zg = S.groups.find(x => String(x.id) === String(id)); return zg?.playbackId ? act(zpOf(zg, a.dataset.act === 'znext' ? '/stream/next' : '/stream/prev'), {}) : undefined; }
    case 'spkrecon': { ev.stopPropagation(); const d = S.devices.find(x => String(x.id) === String(a.dataset.dev)); return d ? reconnectNow(d) : undefined; }
    case 'zqall': { S.zone = String(id); localStorage.setItem('pm.zone', S.zone); const zq = zoneQueueNow(S.groups.find(x => String(x.id) === String(id)) || {}); setQueueView(zq?.q?.id || activeQueueId(S)); return go('queue', true); }
    case 'zpp': ev.stopPropagation(); if (g?.playbackId) return act((isPlaying(g.now) ? '/stream/pause' : g.now?.state === 'paused' ? '/stream/resume' : '/stream/play') + '?zoneId=' + encodeURIComponent(g.playbackId), {}); return;
    case 'backspeakers': { ev.stopPropagation(); const zg = S.groups.find(x => String(x.id) === String(S.open)) || (S.openSpk != null ? { id: 0, name: 'Devices', deviceIds: [S.openSpk] } : null); if (zone5 && zg) { await zone5.save(zg); zone5.pickSpeaker(null); zone5.Z.sub = null; } S.open = null; S.openSpk = null; return render(); }
    case 'zdnp': {   // HWMP-115: Zone detail Now playing pill -> that zone's queue becomes the active queue and Now Playing opens
      const qid = a.dataset.qid; if (qid) { S.activeQueue = qid; localStorage.setItem('pm.queue', qid); }
      return go('np'); }
    case 'zdnppp': {   // HWMP-115: quick Play/Pause for the queue this zone plays
      ev.stopPropagation(); const qid = a.dataset.qid; if (!qid) return;
      const zq = '?zoneId=' + encodeURIComponent(qid);
      return act((a.dataset.state === 'playing' ? '/stream/pause' : '/stream/resume') + zq, {}); }
    case 'closezone': { const zg = S.groups.find(x => String(x.id) === String(S.open)); if (zone5 && zg) { await zone5.save(zg); zone5.Z.sub = null; } S.open = null; S.openSpk = null; return render(); }
    case 'spkset': if (zone5 && g) { zone5.pickSpeaker(a.dataset.dev); zone5.load(g, true); render(); } return;   // Premium 0.1.4: the whole row selects the speaker (phone and desktop)
    case 'profiles': { const r = a.getBoundingClientRect(); return zone5?.profile(g, { x: r.left, y: r.bottom + 6 }); }
    case 'spkwhole': if (zone5) { zone5.pickSpeaker(null); render(); } return;
    case 'selzone': S.zone = id; localStorage.setItem('pm.zone', id); return refresh();
    case 'qpick': { const r = a.getBoundingClientRect(); return pickZoneMenu(Math.max(8, r.right - 260), r.bottom + 8); }
    case 'zonepick': { const r = a.getBoundingClientRect(); return pop(r.left, r.bottom + 8, [{ h: 'Play in' }, ...S.groups.map(z => ({ label: z.name, icon: 'rooms', run: () => { S.zone = String(z.id); localStorage.setItem('pm.zone', S.zone); refresh(); } }))]); }
    case 'np': if (t.closest('[data-act]') !== a) return; return go('np');
    case 'closenp': return go('home');
    case 'mute': return act('/groups/' + id + '/mute', { muted: !g?.muted });
    case 'testsound': return act('/zones/' + (speakersOf(g)[0]?.id ?? id) + '/test-sound', {}, 'Playing a test sound');
    case 'scene': return act('/scenes/' + id + '/apply', {}, 'Scene started');
    case 'sc5new': { const r = a.getBoundingClientRect(); return sched5.scene(null, { x: r.left, y: r.bottom + 6 }); }
    case 'sc5edit': { const r = a.getBoundingClientRect(); return sched5.scene(S.scenes.find(x => String(x.id) === a.dataset.id), { x: r.left, y: r.bottom + 6 }); }
    case 'sch5': { const r = a.getBoundingClientRect(), row = a.dataset.id ? S.schedules.find(x => String(x.id) === a.dataset.id) : null; return sched5.schedule(row, row ? (isAlarm(row) ? 'play' : row.action) : a.dataset.k, { x: r.left, y: r.bottom + 6 }); }
    case 'sch5on': { const row = S.schedules.find(x => String(x.id) === a.dataset.id); if (!row) return; row.enabled = !row.enabled; render(); return api('/schedules/' + row.id, { method: 'PUT', body: { enabled: row.enabled } }).then(() => toast(row.enabled ? 'On' : 'Off')).catch(e => { row.enabled = !row.enabled; render(); toast(e.message, true); }); }
    case 'capture': return act('/scenes/capture', { name: 'Scene ' + (S.scenes.length + 1) }, 'Scene saved').then(loadAll);
    case 'newscene': { const r = a.getBoundingClientRect(); return sched5.scene(null, { x: r.left, y: r.bottom + 6 }); }
    case 'setsleep': return sleepStart(a.dataset.v);
    case 'sleepchange': sleepTargetsOpen = !sleepTargetsOpen; return render();
    case 'sleepzone': return sleepPickZone(a.dataset.k || '');   // HWMP-130: toggle Everywhere / one or more zones
    case 'sc5menu': {   // HWMP-110: Edit / Duplicate / Delete menu on scene, alarm and schedule cards
      ev.stopPropagation(); const kind = a.dataset.kind, id = a.dataset.id, r = a.getBoundingClientRect();
      if (kind === 'scene') { const sc = S.scenes.find(x => String(x.id) === id); if (!sc) return; return pop(r.right - 190, r.bottom + 6, [
        { label: 'Run scene', icon: 'play', run: () => act('/scenes/' + id + '/apply', {}, 'Scene started') },
        { label: 'Edit scene', icon: 'pencil', run: () => sched5.scene(sc, { x: r.left, y: r.bottom + 6 }) },
        { label: 'Delete scene\u2026', icon: 'x', run: async () => { if (!(await askConfirm('Delete scene', 'Delete \u201c' + (sc.name || 'scene') + '\u201d?', { ok: 'Delete', warn: true }))) return; try { await api('/scenes/' + id, { method: 'DELETE' }); toast('Scene deleted'); } catch (e) { if (e.status === 409 && await askConfirm('Delete scene', e.message + ' Delete it anyway?', { ok: 'Delete', warn: true })) { await api('/scenes/' + id + '?force=true', { method: 'DELETE' }).catch(er => toast(er.message, true)); } else if (e.status !== 409) toast(e.message, true); } loadAll(); } }]); }
      const row = S.schedules.find(x => String(x.id) === id); if (!row) return;
      const what = kind === 'alarm' ? 'alarm' : 'schedule';
      return pop(r.right - 190, r.bottom + 6, [
        { label: 'Edit ' + what, icon: 'pencil', run: () => sched5.schedule(row, isAlarm(row) ? 'play' : row.action, { x: r.left, y: r.bottom + 6 }) },
        { label: row.enabled ? 'Turn off' : 'Turn on', icon: 'clock', run: () => api('/schedules/' + id, { method: 'PUT', body: { enabled: !row.enabled } }).then(loadAll).catch(e => toast(e.message, true)) },
        { label: 'Delete ' + what + '\u2026', icon: 'x', run: async () => { if (!(await askConfirm('Delete ' + what, 'Delete \u201c' + (row.name || what) + '\u201d?', { ok: 'Delete', warn: true }))) return; try { await api('/schedules/' + id, { method: 'DELETE' }); toast((kind === 'alarm' ? 'Alarm' : 'Schedule') + ' deleted'); } catch (e) { toast(e.message, true); } loadAll(); } }]); }
    case 'sleep': return openSleepPop(a);   // HWMP-130: popover with multi-zone Applies to pills
    case 'npmore': { const r = a.getBoundingClientRect(); const slpSel = sleepSelKey(); return pop(r.left - 200, r.bottom + 6, [{ h: 'Sleep timer' }, ...[15, 30, 45, 60].map(m => ({ label: m + ' min', icon: 'moon', on: slpSel === String(m), run: () => sleepStart(String(m)) })), { label: 'End of song', on: slpSel === 'song', run: () => sleepStart('song') }, { label: 'Off', on: slpSel === 'off', run: () => sleepStart('off') }, '-', ...npQueueItems(), { label: 'Pick speakers…', icon: 'rooms', sub: plural5(activeQueueObj(S).deviceIds?.length || 0, 'device') + ' on ' + activeQueueObj(S).name, run: () => { S.spkOpen = true; render(); } }]); }
    case 'playalbum': { const al = a.closest('[data-album]'); return act(zp('/stream/play'), { kind: 'node', node: 'album:' + al.dataset.artist + '\u001f' + al.dataset.album }); }
    case 'queuealbum': { const al = a.closest('[data-album]'); return act(zp('/queue/add'), { kind: 'node', node: 'album:' + al.dataset.artist + '\u001f' + al.dataset.album }, 'Added to the queue'); }
    case 'fav': { const al = a.closest('[data-album]'); if (!al) return;
      // Dec 27 2026 (Trevor): the album heart used act(), which POSTs. Favorites are saved with PUT, so the server answered 404.
      // It also sent artist and album separately; an album favorite is stored as one ref, album artist + U+001F + album.
      const ref = (al.dataset.artist || '') + '\u001f' + (al.dataset.album || '');
      return api('/favorites', { method: 'PUT', body: { kind: 'album', ref, on: true } }).then(() => { toast('Added to Favorites'); setTimeout(refresh, 150); }).catch(e => toast(e.message || 'That did not work.', true)); }
    case 'almenu': { const al = a.closest('[data-album]'), r = a.getBoundingClientRect(), node = { kind: 'node', node: 'album:' + al.dataset.artist + '\u001f' + al.dataset.album };
      return pop(r.left, r.bottom + 6, [{ label: 'Play', icon: 'play', run: () => act(zp('/stream/play'), node) }, { label: 'Play next', icon: 'next', run: () => act(zp('/queue/add'), { ...node, next: true }, 'Will play next') }, { label: 'Add to queue', icon: 'queue', run: () => act(zp('/queue/add'), node, 'Added to the queue') }, { label: 'Add to queue in…', icon: 'queue', more: true, run: () => queueInMenu(r.left, r.bottom + 6, node) }, '-', { label: 'Add to playlist…', icon: 'list', run: () => addToPlaylistPicker(r.left, r.bottom, { query: { artist: al.dataset.artist, album: al.dataset.album } }) }]); }
    case 'playpl': ev.stopPropagation(); return act(zp('/stream/play'), { kind: 'playlist', id: +a.closest('[data-pl]').dataset.pl });
    case 'openpl': return openPlaylist(+a.closest('[data-pl]').dataset.pl);
    case 'plback': S.openPl = null; return render();
    case 'plplay': return act(zp('/stream/play'), { kind: 'playlist', id: +a.dataset.pl });
    case 'plshuf': return act(zp('/stream/play'), { kind: 'playlist', id: +a.dataset.pl, shuffle: true });
    case 'plmenu': { const r = a.getBoundingClientRect(); return void a.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left, clientY: r.bottom + 6 })); }
    case 'plqueue': return act(zp('/queue/add'), { kind: 'playlist', id: +a.dataset.pl }, 'Added to the queue');
    case 'plsong': { if (a.dataset.off) { toast(a.dataset.off, true); return; } return act(zp('/stream/play'), { kind: 'playlist', id: +a.dataset.pl, startIndex: +a.dataset.i }); }
    case 'plimport': return plio5?.chooseFile();
    case 'newpl': { const name = await askName('Playlist name'); if (name) { await act('/playlists', { name }); S.playlists = (await safe('/playlists')) || []; render(); } return; }
    case 'rfsave': return radioSaveFound(+a.dataset.i, false);
    case 'rfplay': return radioSaveFound(+a.dataset.i, true);
    case 'libsrcsheet': return srcSheet();
    case 'libsrcmenu': return srcMenuDesktop(a);
    case 'libsrc': { const sel = srcSel(), k = a.dataset.v; if (sel[k] && !(k === 'local' ? sel.remote : sel.local)) { toast('At least one source stays on.'); return; } sel[k] = !sel[k]; try { localStorage.setItem(SRC_KEY, JSON.stringify(sel)); } catch {} S.libSource = srcRemoteOnly() ? 'remote' : 'local'; S.libSearch = null; RM.open = null; S.la = null; return render(); }
    case 'rmpill': RM.pill = a.dataset.v; RM.open = null; S.la = null; return render();
    case 'rmback': if (RM.open?.fromHome) { RM.open = null; return go('home'); } RM.open = RM.open?.parent || null; return render();
    case 'alback': S.la = null; return render();
    case 'rmsrv': { const r = a.getBoundingClientRect(); return pop(r.left, r.bottom + 4, [{ h: 'Remote library' }, { label: 'All remote libraries', run: () => { RM.sid = 'all'; RM.open = null; S.la = null; render(); } }, ...(RM.servers || []).map(s => ({ label: s.label || s.url, run: () => { RM.sid = s.id; RM.open = null; S.la = null; render(); } }))]); }
    case 'rmalbum': return rmOpen('album', a.dataset.sid, a.dataset.v, a.dataset.n);
    case 'rmartist': return rmOpen('artist', a.dataset.sid, a.dataset.v, a.dataset.n);
    case 'rmplayalbum': ev.stopPropagation(); return act(zp('/stream/play'), { kind: 'remote', server: a.dataset.sid, album: a.dataset.v }, 'Playing');
    case 'alshuffle': { const ids = (S.l5?.alb?.ids || []).slice(); for (let i = ids.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [ids[i], ids[j]] = [ids[j], ids[i]]; } return ids.length ? act(zp('/stream/play'), { kind: 'tracks', ids }, 'Playing') : undefined; }
    case 'rmshuffle': case 'rmqueue': { const o = RM.open, songs = (o?.data?.songs || []).slice(); if (!songs.length) return;
      const body = s => ({ kind: 'remote', server: o.sid, songs: s.map(t => ({ id: t.id, title: t.title, artist: t.artist, album: t.album, durationMs: t.durationMs, coverArt: t.coverArt, trackNo: t.trackNo, year: t.year, genre: t.genre })) });
      if (act_ === 'rmqueue') return act(zp('/queue/add'), body(songs), 'Added to the queue');
      for (let i = songs.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [songs[i], songs[j]] = [songs[j], songs[i]]; } return act(zp('/stream/play'), body(songs), 'Playing'); }
    case 'songmenu': { const row = a.closest('tr, .srqrow'), r = a.getBoundingClientRect(); if (!row) return; return void row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left, clientY: r.bottom + 4 })); }
    case 'rmplaysong': { const o = RM.open, songs = o?.data?.songs || [], k = +a.dataset.i; return act(zp('/stream/play'), { kind: 'remote', server: a.dataset.sid, songs: songs.slice(k).map(t => ({ id: t.id, title: t.title, artist: t.artist, album: t.album, durationMs: t.durationMs, coverArt: t.coverArt, trackNo: t.trackNo, year: t.year, genre: t.genre })) }, 'Playing'); }
    case 'srclear': { SQ.seq++; SQ.page?.abort(); S.libSearch = null; const si = root.querySelector('[data-search]'); if (si) { si.value = ''; delete si.dataset.pmEdited; } return render(); }
    case 'srretry': return S.libSearch ? runSearch(S.libSearch.q, { full: true }) : undefined;
    case 'srmore': { const f = S.libSearch; if (!f) return; const k = a.dataset.k; f.shown[k] = (f.shown[k] || SHOW0[k]) + SHOWSTEP[k]; if (!f.full && !f.restBusy && f.data && (f.data[k]?.length || 0) >= FAST) f.loadRest?.(); return render(); }
    case 'rmretry': return remoteRetry(a.dataset.sid);
    case 'rmsrplay': { const r = S.libSearch?.remote?.[a.dataset.sid], k = +a.dataset.i; if (!r) return; return act(zp('/stream/play'), { kind: 'remote', server: a.dataset.sid, songs: (r.tracks || []).slice(k, k + 50).map(t => ({ id: t.id, title: t.title, artist: t.artist, album: t.album, durationMs: t.durationMs, coverArt: t.coverArt, trackNo: t.trackNo, year: t.year, genre: t.genre })) }, 'Playing'); }
    case 'qplayed': { const n = S.queue.length, cur = n ? Math.min(Math.max(S.qIndex || 0, 0), n - 1) : -1; S.qPlayedOpen = !(S.qPlayedOpen ?? (n ? upOrder(cur + 1, n).length === 0 : true)); return render(); }
    case 'srplay': return act(zp('/stream/play'), { kind: 'tracks', ids: [+id || +a.dataset.v] });
    case 'playradio': return act(zp('/stream/play'), { kind: 'radio', id: +id });
    case 'inplay': { const qid = activeQueueId(S); return act('/inputs/' + id + '/play', { queueId: qid, zoneId: qid }, 'Playing in ' + activeQueueObj(S).name); }
    case 'instop': return act('/inputs/' + id + '/stop', inp5.stopBody(S.inputs.find(x => String(x.id) === String(id))));
    case 'inset': { const r = a.getBoundingClientRect(); return inp5.settings(id, { x: r.right, y: r.bottom + 6 }); }
    case 'inturnon': { const r = a.getBoundingClientRect(); return inp5.turnOn({ x: r.left + r.width / 2, y: r.top + r.height / 2 }); }
    case 'jb5': { const r = a.getBoundingClientRect(), at = { x: r.right - 320, y: r.bottom + 8 }, v = a.dataset.v; return v === 'big' ? jb5.bigScreen(null, at) : v === 'pin' ? jb5.pin(at) : v === 'copy' ? jb5.copyLink(a) : jb5.start(at); }
    case 'qlock': return qLockToggle();
    case 'clearq': if (qLocked()) return toast(QLOCK_HINT, true); return act(zp('/queue/clear'), {}, 'Queue cleared');
    // Dec 25 2026 (Trevor): the queue save button always makes a NEW playlist with the typed name (Save as playlist), never writes over the playlist the queue came from.
    // POST /playlists { fromQueue } copies the whole queue, remote songs included; zp() keeps the save on the queue being viewed.
    case 'savequeue': { const name = await askName('Save queue as playlist', { ok: 'Save', plainTitle: true }); if (!name) return; await act(zp('/playlists'), { name, fromQueue: true }, 'Saved “' + name + '” to Playlists'); S.playlists = (await safe('/playlists')) || S.playlists; render(); return; }   // reload the playlist list so the new one shows in Library > Playlists and Home > Your playlists
    case 'libtools': { const r = a.getBoundingClientRect(); return pop(r.right - 250, r.bottom + 8, [...libQueueItems(), { label: 'Rescan folders', icon: 'sweep', run: () => act('/library/rescan', {}, 'Rescanning') }, ...(S.status?.ripAllowed !== false && !isPhone() ? [{ label: 'CD ripper', icon: 'rip', run: () => tools5.open('rip') }] : []), { label: 'Tag & cover fix', icon: 'tag', run: () => tools5.open('tags') }, { label: 'Tidy up library', icon: 'sweep', run: () => tools5.open('tidy') }, { label: 'Library health', icon: 'check', run: () => tools5.open('health') }, '-', { label: 'New smart playlist…', icon: 'sparkle', run: () => tools5.smartEditor(null, { x: r.right - 250, y: r.bottom + 8 }) }, { label: 'Music folders…', icon: 'folder', run: () => openClassic('library', { x: r.right - 250, y: r.bottom + 8 }) }]); }
    case 'signinadmin': return signInAdmin(null);
    case 'acct': { const r = a.getBoundingClientRect(), items = [{ h: roleLabel() + ((S.auth?.userName || S.auth?.name) ? ' · ' + (S.auth.userName || S.auth.name) : '') }];
      if (S.auth?.authenticated) items.push({ label: 'Switch user', icon: 'users', run: async () => { await api('/auth/logout', { method: 'POST', body: {} }).catch(() => {}); location.replace('/?who=1'); } });
      if (role() !== 'admin') items.push({ label: 'Sign in as admin', icon: 'lock', run: () => signInAdmin(null) });
      if (S.auth?.elevated) items.push({ label: 'Leave admin mode', icon: 'shield', run: () => act('/auth/leave-admin', {}).then(loadAll) });
      if (S.auth?.authenticated) items.push('-', { label: 'Sign out', icon: 'right', warn: true, run: async () => { await api('/auth/logout', { method: 'POST', body: {} }).catch(() => {}); location.reload(); } });
      return isPhone() ? pop(r.right - 236, r.bottom + 8, items) : pop(r.right + 10, r.top - 150, items); }
    case 'adv': S.adv = a.dataset.v === '1'; return render();
    case 'glass': H.classList.toggle('noglass'); localStorage.setItem('pm.noglass', H.classList.contains('noglass') ? '1' : '0'); return render();
    case 'psub': S.psub = a.dataset.v; S.route = 'settings'; history.replaceState(null, '', '#settings'); set5.load(); render(); window.scrollTo?.(0, 0); return;
    case 'remote': player5?.setPlays(a.dataset.v === '0'); return render();   // Dec 13 2026: starts / stops the browser speaker (was: only stored the flag)
    case 'npshow': localStorage.setItem('pm.npMode', a.dataset.v); if (a.dataset.v === 'viz' && !S.vizName) viz5.looks().then(({ list, cur }) => { S.vizName = (list.find(x => x[0] === cur) || [])[1]; render(); }).catch(() => { }); return render();
    case 'vizpick': { const r = a.getBoundingClientRect(); const { list, cur } = await viz5.looks(); return pop(Math.min(r.left, innerWidth - 230), r.bottom + 8, [{ h: 'Visualizer style' }, ...list.map(([k, t]) => ({ label: t, icon: k === cur ? 'check' : '', run: async () => { await viz5.pick(k); S.vizName = t; render(); } }))]); }
    case 'viz': localStorage.setItem('pm.viz', a.dataset.v); return render();
    case 'ssgo': { const d = a.dataset; S.ssQ = ''; root.querySelectorAll('[data-setsearch]').forEach(i => { i.value = ''; delete i.dataset.pmEdited; }); ssOpen(d.g, d.tab || ''); ssReveal(d.find || ''); return; }   // HWMP-165: links to Sharing & access / Diagnostics
    case 'sspick': ssPick(+a.dataset.i); return;
    case 'paircode': try { const r = await api('/pairing/code', { method: 'POST', body: {} }); S.pairCode = r.code; render(); } catch (e) { toast(e.message, true); } return;
    case 'navback': { if (navPrev()) { history.back(); return; } if (a.hasAttribute('data-psubback')) { S.psub = ''; render(); return; } go(a.dataset.fb || 'home'); return; }
    case 'newzone': { if (isPhone()) return newZoneSheet(); const name = await askName('Zone name'); if (name) return act('/groups', { name, own: true }, 'Zone added'); return; }
    case 'link': { const r = a.getBoundingClientRect(); return pop(r.left, r.bottom + 6, [{ h: 'Link to…' }, ...S.groups.filter(z => z !== g).map(z => ({ label: z.name, icon: 'link', run: () => act('/groups/' + id + '/link', { with: z.id }) }))]); }
    case 'unlink': return act('/groups/' + id + '/split', {});
    case 'annpick': { S.tipFirst = false; const r = a.getBoundingClientRect(); return pop(r.left - 200, r.top - 60 - 40 * S.groups.length, [{ h: 'Announce to' }, { label: 'All zones', icon: 'rooms', run: () => localStorage.setItem('wavwiz.announceTo', 'everywhere') }, ...S.groups.map(z => ({ label: z.name, icon: 'mic', run: () => { localStorage.setItem('wavwiz.announceTo', 'zone'); S.zone = String(z.id); localStorage.setItem('pm.zone', S.zone); } }))]); }
    case 'jbstyle': return api('/jukebox/config', { method: 'PUT', body: { style: a.dataset.v } }).then(() => { S.jukebox = { ...(S.jukebox || {}), style: a.dataset.v }; render(); }, e => toast(e.message, true));
    case 'jukebox': return act(S.jukebox?.running ? '/jukebox/stop' : '/jukebox/start', {}).then(() => go('jukebox'));
    case 'phsearch': {   // Dec 14 2026 (Trevor, phone Home): the magnifier opened the Music folders sheet (it was wired to openClassic('library')). It opens Library search with the box focused.
      S.libTab = 'music'; S.libTool = ''; go('library');
      const focus = () => { const i = root.querySelector('div.pg input[data-search], input[data-search]'); if (i) { i.focus({ preventScroll: true }); return true; } return false; };
      if (!focus()) setTimeout(focus, 150); return;
    }
    case 'spkmenu': { ev.stopPropagation(); const r = a.getBoundingClientRect(), dev = a.dataset.dev || a.dataset.did, at = { x: r.right - 222, y: r.bottom + 4 };
      return pop(at.x, at.y, speakerMenuItems(dev, at)); }
    // Dec 20 2026 (Trevor): the pencil next to the zone name on Zone detail (Zone settings card on desktop, header on phone) had
    // data-act="renamezone" but no handler, so clicking it did nothing. It now runs the same rename as the zone ••• menu.
    case 'renamezone': { ev.stopPropagation(); const r = a.getBoundingClientRect(); return renameZone(a.dataset.id, { x: r.left, y: r.bottom + 6 }); }
    case 'zonemenu': {
      ev.stopPropagation();
      return openZoneMenu(a.dataset.id, a);
    }
    case 'zoneedit': if (S.route === 'home') { S.zoneEdit = false; return go('zones'); } S.zoneEdit = !S.zoneEdit; return render();   // Dec 19 2026: Home has no zone cards, so the phone Home pencil opens the Zones tab
    case 'zonemove': return moveZone(+a.dataset.id, +a.dataset.d);
    case 'classic': return openClassic(a.dataset.what);
    case 'addspk': return openClassic('addspk');
    default: return;
  }
}
// HWMP-155: the speaker queue picker (was the card queue pill) - also opened from the speaker ••• menu's Queue row.
function openSpeakerQueuePicker(did, r) {
      did = +did;
      if (r && r.left == null) r = { left: r.x ?? innerWidth / 2, bottom: r.y ?? innerHeight / 2 };
      const qs = S.qstate?.queues || [];
      const spInfo = (S.qstate?.speakers || []).find(x => String(x.id) === String(did));
      const curQid = spInfo?.queueId || null;
      const items = [
        { h: 'Switch queue' },
        ...qs.map(x => ({
          label: x.name,
          icon: x.locked ? 'lock' : '',
          sub: plural5(x.deviceIds?.length || 0, 'device'),
          on: x.id === curQid,
          run: async () => {
            try { const res = await api('/queues/' + encodeURIComponent(x.id) + '/speaker', { method: 'POST', body: { deviceId: did, assigned: true } }); if (res?.state) S.qstate = res.state; S.activeQueue = x.id; localStorage.setItem('pm.queue', x.id); render(); refresh(); }
            catch (e) { toast(e.message || 'Could not switch queue', true); }
          }
        })),
        ...(curQid ? ['-', {
          label: 'Remove from queue', icon: 'pause', warn: true,
          run: async () => {
            try { const res = await api('/queues/' + encodeURIComponent(curQid) + '/speaker', { method: 'POST', body: { deviceId: did, assigned: false } }); if (res?.state) S.qstate = res.state; render(); refresh(); }
            catch (e) { toast(e.message || 'Could not remove from queue', true); }
          }
        }] : []),
        '-',
        {
          label: '+ New queue', icon: 'plus',
          run: async () => {
            const nm = await askName('Queue name'); if (nm == null) return;
            const res = await api('/queues', { method: 'POST', body: { name: nm || undefined, deviceIds: [did] } }).catch(e => { toast(e.message, true); return null; });
            if (res?.queue?.id) { S.activeQueue = res.queue.id; localStorage.setItem('pm.queue', S.activeQueue); if (res.state) S.qstate = res.state; render(); refresh(); }
          }
        }
      ];
      return showMenu(r.left, r.bottom + 6, items);
}
// Drag and drop (Zones & speakers): speakers between zones and from the tray; dropping on the Playlists tab opens the Add to playlist picker.
function installDnd() {
  let drag = null;
  // drag an album card toward a shelf's edge and the row scrolls on by itself (so it can be dropped on a zone / playlist further along)
  root.addEventListener('dragover', e => { const row = e.target.closest?.('.hrow'); if (!row) return; const r = row.getBoundingClientRect(), edge = 80; let dx = 0; if (e.clientX < r.left + edge) dx = -(r.left + edge - e.clientX); else if (e.clientX > r.right - edge) dx = e.clientX - (r.right - edge); if (dx) row.scrollLeft += Math.max(-26, Math.min(26, dx / 3)); });
  root.addEventListener('dragstart', e => { const s = e.target.closest('[data-dev]'); if (s) { drag = s.dataset.dev; e.dataTransfer.setData('text/plain', drag); } const al = e.target.closest('[data-album]'); if (al) e.dataTransfer.setData('application/x-wavwiz-album', JSON.stringify({ artist: al.dataset.artist, album: al.dataset.album })); });
  // Dec 14 2026: shared drag auto-scroll - a dragged speaker / album scrolls the page (or its scroll box) near the top or bottom edge
  document.addEventListener('dragover', e => { if (drag || e.dataTransfer?.types?.length) dragAutoScroll(dasScrollable(e.target), e.clientY); });
  document.addEventListener('dragend', () => { dragAutoScrollStop(); drag = null; });
  document.addEventListener('drop', () => dragAutoScrollStop(), true);
  root.addEventListener('dragover', e => { const z = e.target.closest('[data-zone],[data-lib="playlists"]'); if (z && !drag && z.hasAttribute('data-zone')) return; if (z) { e.preventDefault(); root.querySelectorAll('.rm.drop,.unas.drop,.tray.drop').forEach(x => x !== z && x.classList.remove('drop')); if (z.classList.contains('rm') || z.classList.contains('unas') || z.classList.contains('tray')) z.classList.add('drop'); } });   // Dec 13 2026: the Unassigned tray is a drop target (unassigns)
  root.addEventListener('drop', async e => { const z = e.target.closest('[data-zone]'), pl = e.target.closest('[data-lib="playlists"]'); e.preventDefault(); root.querySelectorAll('.rm.drop,.unas.drop,.tray.drop').forEach(x => x.classList.remove('drop'));
    if (pl) { const al = e.dataTransfer.getData('application/x-wavwiz-album'); if (al) { const v = JSON.parse(al); addToPlaylistPicker(e.clientX, e.clientY, { query: v }); } return; }
    if (z && drag) await moveSpeaker(drag, +z.dataset.zone || null); drag = null; });
}
// Move a speaker into a zone (toId) or out to "Not in a zone" (toId null). The server edits a zone with PATCH /groups/{id} {name, deviceIds}
// (a speaker belongs to one zone, so adding it to a zone takes it out of its old one). There is no POST /groups/{id}, which answered 404.
async function moveSpeaker(dev, toId) {
  dev = +dev; const from = S.groups.find(g => (g.deviceIds || []).includes(dev));
  try {
    if (toId) { const to = S.groups.find(g => g.id === toId); if (!to || from?.id === toId) return;
      await api('/groups/' + toId, { method: 'PATCH', body: { name: to.name, deviceIds: [...(to.deviceIds || []).filter(x => x !== dev), dev] } }); }
    else { if (!from) return; await api('/groups/' + from.id, { method: 'PATCH', body: { name: from.name, deviceIds: (from.deviceIds || []).filter(x => x !== dev) } }); }
    toast('Speaker moved');
  } catch (e) {
    if (e.status === 403 || e.status === 401) signInAdmin(null, 'Sign in as admin to change zones.', () => moveSpeaker(dev, toId));
    else toast(e.message || 'That did not work.', true);
  }
  setTimeout(refresh, 150);
}
// ------------------------------------------------------------------ boot
// full-screen Now Playing is laid out for 1496x1000 next to the rail; scale it to the real window (1280x720 ... 1920x1080)
function fitNp() { const w = innerWidth, h = innerHeight, rw = w <= 1400 ? 76 : 104; H.style.setProperty('--npk', Math.max(.5, Math.min((w - rw) / 1496, h / 1000, 1.3)).toFixed(4)); }
addEventListener('resize', fitNp); fitNp();
// Dec 13 2026 (Trevor, iPhone Home Screen app): after rotating to landscape and back, no button worked until the app was reopened.
// iOS standalone keeps the document scrolled / sized for the old orientation after a rotation (100vh and the scroll offset go stale), so the
// drawn page and where taps land drift apart. On every size or orientation change: pin the app height to the real viewport (--app-h), scroll the
// document back to 0,0 and close any floating menu placed for the old size. Runs again after iOS settles (it reports the new size late).
// Phone landscape shows a "Turn your phone upright" cover (CSS) with nothing tappable underneath.
function fixViewport() {
  try {
    const vv = window.visualViewport, h = Math.round(vv && isPhone() ? Math.max(vv.height, innerHeight) : innerHeight);
    H.style.setProperty('--app-h', h + 'px');
    if (scrollX || scrollY) scrollTo(0, 0);
    if (document.scrollingElement) { document.scrollingElement.scrollTop = 0; document.scrollingElement.scrollLeft = 0; }
    if (document.body) { document.body.scrollTop = 0; document.body.scrollLeft = 0; }
  } catch { /* never let a resize handler throw */ }
}
let rotW = innerWidth > innerHeight;
function onRotate() {
  fixViewport(); [120, 400, 900].forEach(ms => setTimeout(fixViewport, ms));
  const land = innerWidth > innerHeight; if (land === rotW || !isPhone()) { rotW = land; return; } rotW = land;
  try { document.querySelectorAll('.pm-pop:not(.pm-sheet), .pm-ctx').forEach(x => x.remove()); } catch { /* ignore */ }
}
addEventListener('resize', onRotate); addEventListener('orientationchange', onRotate);
try { screen.orientation?.addEventListener?.('change', onRotate); window.visualViewport?.addEventListener('resize', fixViewport); } catch { /* old Safari */ }
fixViewport();
export async function startPremium(el) {
  root = el; H.classList.add('pm');
  installSegFade5();
  ({ signInAdmin, needAdmin, addSpeakerPanel, backupPanel } = panelApi = installPanels({ S, isPhone, anchorPoint, placeAt, toast, refreshAll: loadAll, esc, isAdmin: () => role() === 'admin', role, askName }));
  cal5 = installCal5({ S, api, esc, I, toast, isPhone, panel: (t, at) => panelApi.panel(t, at), refresh: () => refresh(), menu: pop, goHttps: () => { S.setGroup = 'share'; S.route = 'settings'; if (isPhone()) S.psub = 'share'; render();
    // Scroll to the Phone & HTTPS card (QR code), not wherever the calibration page was scrolled. The card arrives after its data loads,
    // and the render keeps the old scroll position, so look again for a few seconds and scroll once the card is there.
    let tries = 0; const toQr = () => { const h = [...document.querySelectorAll('h3')].find(e => e.textContent.trim() === 'Phone & HTTPS' && e.offsetParent); if (h) { (h.closest('.card') || h).scrollIntoView({ block: 'start' }); return; } if (++tries < 30) setTimeout(toQr, 100); }; setTimeout(toQr, 50); } });
  set5 = installSet5({ S, api, esc, I, toast, render: () => render(), isAdmin: () => role() === 'admin', openClassic, menu: pop }); set5.install(document);
  inp5 = installInp5({ S, api, esc, toast, panel: (t, at) => panelApi.panel(t, at), refresh: () => refresh(), menu: pop });
  gs5 = installGs5({ S, api, esc, I, toast, render: () => render(), isPhone, role, go, openPremium: (w, at) => openClassic(w, at), musicFolders: at => panelApi.musicFoldersPanel(at) });
  pc5 = installPc5({ S, api, esc, I, toast, render: () => render(), PRODUCT, isAdmin: () => role() === 'admin', panel: (t, at) => panelApi.panel(t, at), askConfirm: (t, x, o) => askConfirm(t, x, o), refresh: () => refresh() });
  mus5 = installMus5({ S, api, esc, I, toast, render: () => render() });
  applyLook(); applyPmTileSize(); look5 = installLook5({ esc, I, toast, render: () => render(), isPhone }); look5.install(document);
  share5 = installShare5({ api, esc, I, toast, render: () => render(), isAdmin: () => role() === 'admin' });
  player5 = installPlayer5({ toast, refresh: () => refresh(), isPhone });
  viz5 = installViz5({ curGroup, selSpeaker: () => zone5?.selected ? (zone5.selected(S.groups.find(x => String(x.id) === String(S.open)) || { deviceIds: [] })?.id ?? null) : null });
  media5 = installMedia5({ S, api, zp, isPhone, refresh: () => refresh(), artUrl: it => { const m = /url\('([^']*)'\)/.exec(artItem(it, !!S.now?.liveArt)); return m ? m[1].replace(/&amp;/g, '&').replace(/%27/g, "'") : ''; } });
  installUnlock5({ S, isPhone });   // Dec 14 2026: no repeated full-screen tap-to-play prompt
  zone5 = installZone5({ S, api, esc, I, toast, render: () => render(), refresh: () => refresh(), isPhone, outOf, askName, menu: pop, openClassic, speakerTags, moveSpeaker, forgetSpeaker });
  zone5.install(document, () => S.open != null ? S.groups.find(x => String(x.id) === String(S.open)) : (S.openSpk != null ? { id: 0, name: 'Devices', deviceIds: [Number(S.openSpk)] } : null));   // ungrouped speaker: sliders / keys / wheel still reach it
  lib5 = installLib5({ S, api, esc, I, render: () => render(), pop, artTrack, albumTile, albumArt, hero: pmHero, artistPhoto, artistPhotoCss, playNode: (node, ids) => act(zp('/stream/play'), ids ? { kind: 'tracks', ids } : { kind: 'node', node }) });
  plio5 = installPlio5({ S, esc, I, isPhone, toast, placeAt, anchorPoint, refreshPlaylists: async () => { S.playlists = (await safe('/playlists')) || []; render(); } });   // HWMP-170
  tools5 = installTools5({ S, esc, I, render: () => render(), isPhone, loadAll: () => loadAll(), toast, placeAt, anchorPoint });
  sched5 = installSched5({ S, api, esc, I, toast, panel: (t, at) => panelApi.panel(t, at), loadAll: () => loadAll(), anchor: at => tools5.anchor(at) });
  jb5 = installJb5({ S, api, esc, toast, panel: (t, at) => panelApi.panel(t, at), isPhone, curZone: () => curGroup(), refresh: () => loadJb() });
  radd5 = installRadd5({ esc, api, toast, panel: (t, at) => panelApi.panel(t, at), refresh: () => loadAll() });
  bk5 = installBk5({ api, esc, I, toast, render: () => render(), isAdmin: () => role() === 'admin', isPhone, panel: (t, at) => panelApi.panel(t, at), needAdmin: (at, m, cb) => panelApi.needAdmin(at, m, cb), look: { reset: k => { if (k === 'libview') { saveLibPrefs(resetLibView(loadLibPrefs())); dispatchEvent(new CustomEvent('wavwiz:libprefs')); } else if (k === 'qlock') { plSave({ ...plLoad(true), locked: false }, true); } else { localStorage.removeItem('pm.look'); applyLook(); } } } });
  accounts = installAccounts({ S, I, esc, panel: panelApi.panel, pop, anchorPoint, toast, rerender: () => render(), isPhone });
  installPremiumTitlebar();   // Windows Player: page-drawn title bar (drag, min / max / close)
  if (localStorage.getItem('pm.noglass') === '1') H.classList.add('noglass');
  document.title = PRODUCT.name;
  const sp = await fetch('/premium/sprite.svg').then(r => r.text()).catch(() => ''); const d = document.createElement('div'); d.style.display = 'none'; d.innerHTML = sp; document.body.prepend(d);
  const rawH = location.hash.slice(1); const h = rawH === 'speakers' || rawH.startsWith('zones/') ? 'zones' : rawH; if (PAGES[h] || PPAGES[h]) S.route = h;
  else if (h.startsWith('queue/')) { S.route = 'queue'; try { S.qView = decodeURIComponent(h.slice(6)) || null; } catch { S.qView = null; } if (S.qView != null) { S.activeQueue = S.qView; try { localStorage.setItem('pm.queue', S.qView); } catch { } } }   // HWMP-123: #queue/<id> opens that queue's detail
  root.addEventListener('click', onClick);
  // Tile action buttons are keyboard reachable (Tab); Enter / Space activates them like a click.
  root.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') && e.target.matches?.('.srcpill5')) { e.preventDefault(); if (e.key !== 'ArrowDown' || !document.querySelector('.pm-pop.pm-srcmenu5')) srcMenuDesktop(e.target); return; } if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('.ov [role=button], .al[role=button], tr.lb5r[role=button], .srqrow[role=button], .hglass[role=button], .hc[role=listitem]')) { e.preventDefault(); e.target.click(); } });
  addEventListener('pointerdown', e => { annPointer = e.pointerType || 'mouse'; if (!Ann) annLoad().catch(() => { }); }, { capture: true, passive: true });   // load the announce engine on the first touch
  root.addEventListener('pointerdown', e => { const m = e.target.closest('[data-act="talk"]'); if (!m || annPointer === 'touch') return; e.preventDefault(); talkBegin(m.dataset.target, m, false); });
  root.addEventListener('click', e => { const m = e.target.closest('[data-act="talk"]'); if (m && annPointer === 'touch') { e.preventDefault(); talkBegin(m.dataset.target, m, true); } });
  addEventListener('pointerup', talkEnd); addEventListener('pointercancel', talkEnd);
  root.addEventListener('input', e => { if (e.target.matches('[data-search]')) clearTimeout(S._st), S._st = setTimeout(() => isPhone() ? phoneTyped(e.target) : search(e.target), isPhone() ? 220 : 250); if (e.target.matches('[data-rfind]')) clearTimeout(S._rt), S._rt = setTimeout(() => radioFind(e.target.value), 300); });
  addEventListener('keydown', e => {   // Dec 13 2026 (Trevor): Enter in the Library search shows ALL results in the Library view
    if (e.key === 'Enter' && e.target.matches?.('[data-search]')) { const q = e.target.value.trim(); if (q.length < 1) return; e.preventDefault(); clearTimeout(S._st); e.target.blur();
      // Dec 14 2026 (Trevor, phone: Enter on the Radio tab jumped back to Music): Radio / Playlists / Inputs search their own content and stay put
      if (S.route === 'library' && S.libTab && S.libTab !== 'music') { tabSearchEnter(q, e.target); return; }
      openSearchPage(q); return; }
    if (e.key === 'Escape' && S.libSearch && !document.querySelector('.pm-pop')) { S.libSearch = null; render(); }
  });
  addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); const i = root.querySelector('[data-search],[data-setsearch]'); if (i) i.focus(); else { go('library'); setTimeout(() => root.querySelector('[data-search]')?.focus(), 50); } } if (e.key === 'Escape') { if (S.open != null) { S.open = null; render(); } else if (S.route === 'np') go('home'); } });
  installDnd(); installZoneReorder(); installQueueReorder(); installRenderGuards();
  // HWMP-110: right-click a scene, alarm or schedule card opens its Edit / Delete menu
  document.addEventListener('contextmenu', e => { const card = e.target.closest?.('.sc5page [data-sc5kind][data-id]'); if (!card) return; const b = card.querySelector('[data-act="sc5menu"]'); if (!b) return; e.preventDefault(); e.stopPropagation(); b.click(); }, true);
  document.addEventListener('contextmenu', e => { const t = e.target.closest?.('[data-act="selqueue"][data-qid], [data-qmenu]'); if (!t) return; e.preventDefault(); e.stopPropagation(); const b = t.querySelector('[data-act="queuemenu"]'); if (b) b.click(); else { const qid = t.dataset.qid || t.dataset.qmenu; const qq = (S.qstate?.queues || []).find(x => x.id === qid); if (!qq) return; pop(e.clientX, e.clientY, [{ h: qq.name }, { label: 'Rename…', icon: 'pencil', run: async () => { const nm = await askName('Rename queue', { value: qq.name, ok: 'Rename' }); if (!nm || nm === qq.name) return; try { const r = await api('/queues/' + encodeURIComponent(qid), { method: 'PATCH', body: { name: nm } }); if (r?.state) S.qstate = r.state; } catch (er) { toast(er.message, true); } refresh(); } }]); } }, true);
  document.addEventListener('keydown', e => { if (!e.target.matches?.('[data-newq]')) return; if (e.key === 'Enter') { e.preventDefault(); createQueueFromInput(); } else if (e.key === 'Escape') { S.newQueueOpen = false; render(); } }, true); installVolumeSliders();
  installSheets5(); ssInstall();
  rate5 = installRate5({ S, isPhone, api, toast, I, esc, role,
    // keep the Favorites / Top rated Home rows and the Library Favorites list in step with a change made here
    onChanged: kind => { HOME.at = 0; loadHome(true); if (kind === 'favorites') lib5?.refresh?.(); } });
  installContextMenus({ rate5, queueInMenu, moveZone, zone5Of: () => zone5, openSpeakerPanel, renameSpeaker, speakerMenuItems, openSceneEditor, openScheduleEditor5, qLocked, tagEditor: (ids, at, title) => tools5.tagEditor(ids, at, title), plio5, smartEditor: (sp, at) => tools5.smartEditor(sp, at), accounts, root, S, isPhone, pop, I, esc, zp, act, api, toast, go, refresh, loadAll, moveSpeaker, addToPlaylistPicker, askName, needAdmin: (...a) => needAdmin(...a), RM, openClassic, curGroup, isAdmin: () => role() === 'admin' });
  navReady = true; navSync();
  await loadAll();
  if (S.route === 'jukebox') loadJb();   // 0.1.8: opening #jukebox directly (reload, bookmark) loads the Jukebox state too
  if (!window.__pmWs) {
    window.__pmWs = liveSocket('/ws', { onMessage: ev => { let m; try { m = JSON.parse(ev.data); } catch { return; } if (['now', 'queue', 'zones', 'tick', 'sleep'].includes(m.type)) refresh(); if (S.route === 'jukebox' && ['now', 'queue', 'jukebox'].includes(m.type)) loadJb(); else if (['scenes', 'schedules', 'playlists', 'library', 'radio', 'inputs'].includes(m.type)) { loadAll(); if (m.type === 'library') refreshHomeRemote(); if (m.type === 'library') lib5?.refresh?.(); } else if (m.type === 'ratings' || m.type === 'favorites') { rate5?.reload(); HOME.at = 0; loadHome(true); if (m.type === 'favorites') lib5?.refresh?.(); } else if (m.type === 'notice') toast(m.data?.message, true); else if (m.type === 'art') artArrived(m.data || {}); } });
    setInterval(tickPos, 1000);
    addEventListener('resize', () => marquee(root));
  }
}
// ------------------------------------------------------------------ Library search (rewritten Dec 14 2026)
// Trevor (iPhone): "search results in library take forever", "stuck searching", "app keeps freezing, especially after a search", "I have to press library again to
// get search results", and the desktop dropdown covering the search box on the phone. Causes found:
//  1. Enter asked the server for EVERY match (limit 10000: ~3 MB of JSON on a 100k-song library) and drew them all at once (120,000 DOM nodes, ~15 s with the page
//     frozen on a throttled phone), and the page markup was rebuilt from that huge list on every one-second tick.
//  2. No request had a timeout or was ever cancelled: a slow answer left "Searching…" up forever, a late dropdown answer popped up over the results page and took
//     the keyboard back, and a hung request held one of the phone's few connections so later taps queued behind it.
//  3. The phone used the desktop dropdown.
// Now: every request has a hard timeout and is cancelled when a newer search starts. The first answer is small (60 per kind) and fast; "everything else" is fetched
// in the background and drawn 60 rows at a time. What the phone already holds (albums, artists, playlists, radio) shows instantly. Remote libraries are asked in
// parallel and each one fills in (or says it did not answer) on its own, so they can never hold up the local results. On the phone the results are inline in the
// Library view under the search box (no popup); on the desktop the dropdown stays and "See all results" / Enter opens the same Library view.
const SQ = { seq: 0, dd: null, page: null };
const FAST = 60;
const SHOW0 = { get tracks() { return isPhone() ? 30 : 60; }, get albums() { return isPhone() ? 6 : 36; }, get artists() { return isPhone() ? 5 : 36; } }, SHOWSTEP = { tracks: 100, albums: 60, artists: 60 };
const SRCH_ATTR = ' enterkeyhint="search" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"';
const PH_PH = { radio: 'Search radio stations', playlists: 'Search playlists', inputs: 'Search inputs' };
const phSearchBox = q => '<div class="glass srch2">' + I('search', 18) + '<input class="pmin" data-search placeholder="' + (PH_PH[S.libTab] || 'Songs, albums, artists') + '"' + SRCH_ATTR + (q ? ' value="' + esc(q) + '"' : '') + '></div>';
/** GET /api/v1 + path as JSON with a hard timeout and an optional cancel signal. Errors: .timeout, .cancelled, or the server's message. */
function fetchJson(path, { signal, timeout = 8000 } = {}) {
  const ctl = new AbortController(); let timedOut = false;
  const t = setTimeout(() => { timedOut = true; ctl.abort(); }, timeout);
  const fwd = () => ctl.abort(); if (signal) { if (signal.aborted) ctl.abort(); else signal.addEventListener('abort', fwd, { once: true }); }
  return fetch('/api/v1' + path, { credentials: 'same-origin', signal: ctl.signal }).then(async r => {
    const text = await r.text(); let d = null; try { d = text ? JSON.parse(text) : null; } catch { /* not json */ }
    if (!r.ok) throw Object.assign(new Error((d && d.error) || 'The server answered ' + r.status + '.'), { status: r.status });
    return d;
  }).catch(e => { if (timedOut) throw Object.assign(new Error('no answer in ' + Math.round(timeout / 1000) + ' s'), { timeout: true }); if (e?.name === 'AbortError') throw Object.assign(new Error('cancelled'), { cancelled: true }); throw e; })
    .finally(() => { clearTimeout(t); signal?.removeEventListener('abort', fwd); });
}
const lc = s => String(s || '').toLowerCase();
/** What the phone already holds: albums and artists from the library list (instant, no request). */
function localMatches(q) {
  const ws = lc(q).split(/\s+/).filter(Boolean), hit = s => { const h = lc(s); return ws.every(w => h.includes(w)); };
  const albums = (S.albums || []).filter(a => hit(a.album + ' ' + a.artist)).slice(0, 200), am = new Map();
  for (const a of S.albums || []) if (hit(a.artist)) am.set(a.artist, (am.get(a.artist) || 0) + 1);
  return { albums, artists: [...am].slice(0, 100).map(([name, albums]) => ({ name, albums })) };
}
const phoneTyped = input => {   // phone: results appear inline as you type (after a short pause)
  const q = input.value.trim();
  if (S.route === 'library' && S.libTab !== 'music') {   // Dec 14 2026 (Trevor: "No way to search for radio stations"): each tab searches its own content
    S.phQ = S.phQ || {}; S.phQ[S.libTab] = q;
    if (S.libTab === 'radio') { render(); clearTimeout(S._rt); S._rt = setTimeout(() => radioFind(q), 300); } else render();
    return;
  }
  if (q.length < 2) { SQ.seq++; SQ.page?.abort(); if (S.libSearch) { S.libSearch = null; render(); } return; }
  if (S.libSearch?.q === q) return;
  runSearch(q);
};
/** Show the Library search view for q. full = also fetch every match in the background (Enter / See all). */
function runSearch(q, { full = false } = {}) {
  q = q.trim(); if (!q) return;
  const my = ++SQ.seq; SQ.dd?.abort(); SQ.page?.abort(); const ctl = SQ.page = new AbortController();
  document.querySelectorAll('.pm-pop.pm-srch').forEach(p => p.remove());
  const prev = S.libSearch && S.libSearch.q === q ? S.libSearch : null, enc = encodeURIComponent(q);
  const f = S.libSearch = { q, busy: true, err: null, data: prev?.data || null, local: localMatches(q), shown: prev?.shown || {}, remote: {}, full: false, restBusy: false };
  S.route = 'library'; S.libTab = 'music'; S.libTool = ''; if (location.hash !== '#library') history.replaceState(null, '', '#library');
  render();
  const alive = () => S.libSearch === f && SQ.seq === my, paint = () => { if (alive()) render(); };
  f.loadRest = () => {
    if (f.full || f.restBusy || !alive()) return;
    if (!srcSel().local) { f.full = true; return; }   // Remote only: nothing more to load from the local library
    f.restBusy = true; f.restErr = null; paint();
    fetchJson('/library/searchall?q=' + enc + '&limit=10000', { signal: ctl.signal, timeout: 30000 }).then(d => { if (!alive()) return; f.data = d || f.data; f.full = true; f.restBusy = false; paint(); })
      .catch(e => { if (!alive() || e.cancelled) return; f.restBusy = false; f.restErr = e.timeout ? 'The rest of the results are taking too long.' : e.message; paint(); });
  };
  const wantLocal = srcSel().local;   // Remote only: the local library is not asked (its results would not be shown anyway)
  if (!wantLocal) { f.data = {}; f.busy = false; }
  const guard = setTimeout(() => { if (alive() && f.busy) { f.busy = false; if (!f.data) f.err = 'The search is taking too long.'; paint(); } }, 15000);   // the spinner can never stay up
  if (wantLocal) fetchJson('/library/searchall?q=' + enc + '&limit=' + FAST, { signal: ctl.signal, timeout: 10000 }).then(d => {
    if (!alive()) return; f.data = d || {}; f.busy = false; paint();
    if (full) f.loadRest();
  }).catch(e => { if (!alive() || e.cancelled) return; f.busy = false; f.err = e.timeout ? 'The server did not answer in time.' : e.message; paint(); }).finally(() => clearTimeout(guard));
  // remote libraries: each asks on its own with its own timeout (only the checked remote libraries)
  searchServers(ctl.signal).then(list => {
    if (!alive() || !list?.length) return;
    list.forEach(sv => { f.remote[sv.id] = { label: sv.label || sv.url || 'Remote', busy: true }; }); paint();
    list.forEach(sv => remoteSearchOne(f, sv, enc, alive, paint));
  }).catch(() => { /* no remote libraries / not reachable: local results are unaffected */ });
}
const openSearchPage = q => runSearch(q, { full: true });
// Dec 14 2026 (Trevor, phone: "Remote · demo.navidrome.org did not answer (did not answer in time)" and it never filled in): the remote search gave up after 9 s,
// before the server's own 12 s Subsonic timeout, and was tied to the page's abort signal. It now waits up to 20 s (classic WavWiz has no client timeout at all),
// is not cancelled by unrelated page aborts, shows "Searching …" meanwhile and offers Retry on a real error or that timeout. Same endpoint as classic: /remote/{sid}/search?q=
const REMOTE_SEARCH_TIMEOUT = 20000;
function remoteSearchOne(f, sv, enc, alive, paint) {
  const label = sv.label || sv.url || 'Remote', my = (f.rseq = f.rseq || {}); const seq = my[sv.id] = (my[sv.id] || 0) + 1;
  f.remote[sv.id] = { label, busy: true }; paint();
  fetchJson('/remote/' + encodeURIComponent(sv.id) + '/search?q=' + enc, { timeout: REMOTE_SEARCH_TIMEOUT })
    .then(d => { if (!alive() || my[sv.id] !== seq) return; f.remote[sv.id] = { label, albums: (d?.albums || []).map(x => ({ ...x, _sid: sv.id })), tracks: d?.tracks || [], artists: d?.artists || [] }; paint(); })
    .catch(e => { if (!alive() || my[sv.id] !== seq) return; f.remote[sv.id] = { label, err: e.timeout ? 'did not answer within 20 s' : e.message }; paint(); });
}
function remoteRetry(sid) {
  const f = S.libSearch; if (!f || !srcSel().remote) return;
  const sv = (RM.servers || []).find(x => String(x.id) === String(sid)) || { id: sid, label: f.remote?.[sid]?.label };
  remoteSearchOne(f, sv, encodeURIComponent(f.q), () => S.libSearch === f, () => { if (S.libSearch === f) render(); });
}
function tabSearchEnter(q, input) {
  document.querySelectorAll('.pm-pop.pm-srch').forEach(p => p.remove());
  S.libSearch = null;
  if (isPhone()) { S.phQ = S.phQ || {}; S.phQ[S.libTab] = q; }
  else if (S.libTab === 'radio') { const rf = root.querySelector('[data-rfind]'); if (rf) rf.value = q; }
  else { S.tabQ = S.tabQ || {}; S.tabQ[S.libTab] = q; }
  if (S.libTab === 'radio') { clearTimeout(S._rt); if (q.length >= 2) radioFind(q); else { S.rfind = null; render(); } }
  render();
  const i = root.querySelector('input[data-search]'); if (i && document.activeElement !== i && !isPhone()) { /* keep blurred like Music Enter */ }
}
// ---- desktop dropdown (small, quick, cancellable)


// ------------------------------------------------------------------ volume sliders (Dec 14 2026)
// Trevor (phone: "All the volume sliders cannot be moved on phone. Or stick on pc"): the zone / mini player / Now Playing / zone sheet volume
// sliders, the Everywhere slider and the zone Max volume slider only reacted to a click, so a drag did nothing (and on the phone a finger drag
// scrolled the page instead). Now every one of them follows the finger or mouse: pointer events + pointer capture, touch-action none, tap to jump,
// API calls throttled to ~10 a second with the final value sent on release. While a slider is dragged (and for 1.2 s after) incoming server
// values for it are ignored, so a live update cannot snap it back.
const VSL = { sel: '[data-act="qvol"],[data-act="gvol"],[data-act="master"],[data-act="gcap"],[data-act="dcap"],[data-act="svol"]', cur: null, hold: new Map(), swallowClickUntil: 0 };
const vslKey = el => el.dataset.act === 'master' ? 'master' : el.dataset.act + ':' + el.dataset.id;
function vslPct(el, x) {
  const t = el.matches('.track') ? el : el.querySelector('.track') || el, r = t.getBoundingClientRect();
  let p = Math.round(Math.max(0, Math.min(1, (x - r.left) / Math.max(1, r.width))) * 100);
  if (el.dataset.act === 'gcap' || el.dataset.act === 'dcap') p = Math.max(10, p);
  if (el.dataset.act === 'gvol') { const g = S.groups.find(x => String(x.id) === String(el.dataset.id)); if (g) p = Math.min(p, zoneCeil(g)); }   // Premium 0.1.4: the slider stops at the cap
  if (el.dataset.act === 'svol') { const d = S.devices.find(x => String(x.id) === String(el.dataset.id)), g = S.groups.find(x => String(x.id) === String(el.dataset.g)); if (d) p = Math.min(p, spkCeil(d, g)); }   // a speaker card's slider stops at min(zone cap, speaker cap)
  return p;
}
function vslApply(key, v) {   // keep the local state in step so any redraw shows the dragged value
  if (key === 'master') return;
  const i = key.indexOf(':'); const kind = key.slice(0, i); const id = key.slice(i + 1);
  if (kind === 'qvol') { const q = (S.qstate?.queues || []).find(x => String(x.id) === String(id)); if (q) q.volume = v; return; }
  if (kind === 'svol') { const d = S.devices.find(x => String(x.id) === String(id)); if (d) d.volume = v; return; }
  if (kind === 'dcap') { const d = S.devices.find(x => String(x.id) === String(id)); if (d) { d.volCap = v; d.volLocked = v < 100; } return; }
  const g = S.groups.find(x => String(x.id) === String(id)); if (!g) return;
  if (kind === 'gvol') g.volume = Math.min(v, zoneCeil(g)); else { g.volCap = v; g.volLocked = v < 100; }
}
function vslPaint(key, v) {
  document.querySelectorAll(VSL.sel).forEach(el => {
    if (vslKey(el) !== key) return;
    const t = el.matches('.track') ? el : el.querySelector('.track'); if (!t) return;
    const i = t.querySelector('i'), b = t.querySelector('b'); if (i) i.style.width = v + '%'; if (b) b.style.left = v + '%';
    el.setAttribute('aria-valuenow', v);
    const kind = el.dataset.act, box = el.closest('.npvol, .vol, .bvol, .vrow, .fr > div, .capctl, .zsv');
    if (!box) return;
    if (kind === 'gcap' || kind === 'dcap') { const l = box.querySelector('.caplk'); if (l) l.childNodes.forEach(n => { if (n.nodeType === 3 && /\d/.test(n.textContent)) n.textContent = n.textContent.replace(/\d+/, v); }); }
    else { const sp = box.querySelector(':scope > b:last-child, :scope > span:last-child, .l > span'); if (sp && /^\d+$/.test(sp.textContent.trim())) sp.textContent = v; }
  });
  if (key === 'master') document.querySelectorAll('[data-act="master"]').forEach(el => { const sp = el.parentElement?.querySelector(':scope > span:last-child'); if (sp && /^\d+$/.test(sp.textContent.trim())) sp.textContent = v; });
}
function vslSend(d, final) {
  const v = d.value; d.sent = v; d.sentAt = performance.now();
  if (d.key === 'master') return api('/zones/master', { method: 'POST', body: { set: v } }).catch(e => final && toast(e.message, true));
  const i = d.key.indexOf(':'); const kind = d.key.slice(0, i); const id = d.key.slice(i + 1);
  if (kind === 'qvol') return api('/queues/' + encodeURIComponent(id) + '/volume', { method: 'POST', body: { level: v } }).catch(e => final && toast(e.message, true));
  if (kind === 'svol') return api('/zones/' + id, { method: 'PATCH', body: { volume: v } }).catch(e => final && toast(e.message, true));
  if (kind === 'gvol') return api('/groups/' + id + '/volume', { method: 'POST', body: { set: v } }).catch(e => final && toast(e.message, true));
  // Premium 0.1.4: a cap slider sets the cap AND locks it (below 100), so the server stops every volume write at it; dragging back to 100 releases it
  return api((kind === 'dcap' ? '/zones/' : '/groups/') + id + '/volcap', { method: 'PUT', body: { cap: v, locked: v < 100 } }).catch(e => final && toast(e.message, true));
}
function vslHeld(key) { const h = VSL.hold.get(key); if (!h) return null; if (!h.dragging && performance.now() > h.until) { VSL.hold.delete(key); return null; } return h; }
/** Called by refresh(): server values for a slider being dragged (or just released) are replaced by the dragged value. */
function vslKeepHeld(groups, devices) {
  if (!VSL.hold.size) return;
  for (const [key] of VSL.hold) { const h = vslHeld(key); if (!h || key === 'master') continue; const i = key.indexOf(':'); const kind = key.slice(0, i); const id = key.slice(i + 1);
    if (kind === 'svol') { const d = (devices || S.devices).find(x => String(x.id) === String(id)); if (d) d.volume = h.value; }
    else if (kind === 'gvol') { const g = (groups || S.groups).find(x => String(x.id) === String(id)); if (g) g.volume = h.value; }
    else if (kind === 'dcap') { const d = (devices || S.devices).find(x => String(x.id) === String(id)); if (d) { d.volCap = h.value; d.volLocked = h.value < 100; } }
    else { const g = (groups || S.groups).find(x => String(x.id) === String(id)); if (g) { g.volCap = h.value; g.volLocked = h.value < 100; } } }
}
function installVolumeSliders() {
  document.addEventListener('pointerdown', e => {
    if (e.button > 0 || VSL.cur) return;
    const el = e.target.closest?.(VSL.sel); if (!el) return;
    // HWMP-133 (Trevor: Queue volume slider in the Speakers popover ignored a click on the track and stuck while dragging):
    // the Speakers popover's Queue volume is a native <input type=range data-act=qvol>; this custom-track handler captured the press
    // (preventDefault stops the native slider) and painted a .track that the input does not have. Native ranges keep their own click + drag.
    if (el.matches('input')) return;
    if ((el.dataset.act === 'gcap' || el.dataset.act === 'dcap') && role() !== 'admin') return;   // the click handler asks an admin to sign in
    const key = vslKey(el);
    e.preventDefault(); e.stopPropagation();   // no long-press menu, no sheet drag, no text selection from this press
    try { el.setPointerCapture(e.pointerId); } catch { }
    const d = VSL.cur = { key, id: e.pointerId, el, value: vslPct(el, e.clientX), sent: null, sentAt: 0, timer: 0, moved: false, x0: e.clientX };
    VSL.hold.set(key, { value: d.value, dragging: true, until: Infinity });
    vslApply(key, d.value); vslPaint(key, d.value);
  }, true);
  document.addEventListener('pointermove', e => {
    const d = VSL.cur; if (!d || e.pointerId !== d.id) return;
    if (Math.abs(e.clientX - d.x0) > 2) d.moved = true;
    const v = vslPct(d.el.isConnected ? d.el : (document.querySelector(VSL.sel.split(',').map(s => s + (d.key === 'master' ? '' : '[data-id="' + d.key.slice(d.key.indexOf(':') + 1) + '"]')).join(',')) || d.el), e.clientX);
    if (v === d.value) return;
    d.value = v; VSL.hold.set(d.key, { value: v, dragging: true, until: Infinity }); vslApply(d.key, v); vslPaint(d.key, v);
    const wait = 100 - (performance.now() - d.sentAt);
    if (wait <= 0) { clearTimeout(d.timer); d.timer = 0; vslSend(d, false); }
    else if (!d.timer) d.timer = setTimeout(() => { d.timer = 0; if (VSL.cur === d && d.value !== d.sent) vslSend(d, false); }, wait);
    if (e.cancelable) e.preventDefault();
  }, true);
  const end = e => {
    const d = VSL.cur; if (!d || (e && e.pointerId !== d.id)) return;
    VSL.cur = null; clearTimeout(d.timer);
    if (e && e.type === 'pointerup' && d.el.isConnected) d.value = vslPct(d.el, e.clientX);
    vslApply(d.key, d.value); vslPaint(d.key, d.value);
    VSL.hold.set(d.key, { value: d.value, dragging: false, until: performance.now() + 1200 });
    VSL.swallowClickUntil = performance.now() + 700;
    Promise.resolve(vslSend(d, true)).then(() => setTimeout(() => refresh(), 1300));
  };
  document.addEventListener('pointerup', end, true);
  document.addEventListener('pointercancel', end, true);
  // the click that follows the press must not set the volume again (or open the zone card under a slider on the Home screen)
  document.addEventListener('click', e => { if (performance.now() < VSL.swallowClickUntil && !e.target.closest?.('input') && e.target.closest?.(VSL.sel + ',[data-act="openzone"]')) { VSL.swallowClickUntil = 0; e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); } }, true);
}


// Dec 14 2026 (Trevor, iPhone: Home "+ New" opened Scenes & alarms): "+ New" under "Your zones" now creates a new ZONE, in a phone bottom sheet:
// a name, then the speakers to put in it. The zone is created unlinked (own: true) with its own queue.
function newZoneSheet() {
  document.querySelectorAll('.pm-sheet.pm-newzone').forEach(p => p.remove());
  const w = document.createElement('div'); w.className = 'pm-sheet pm-newzone';
  const zoneOf = d => S.groups.find(g => (g.deviceIds || []).includes(d.id));
  w.innerHTML = '<div class="pm-sheet-bg"></div><div class="glass pm-pop pm-sheet-c"><div class="pm-sheet-grip"></div><div class="h">New zone</div>' +
    '<input class="pmin nzin" type="text" maxlength="40" placeholder="Zone name" autocomplete="off" enterkeyhint="done">' +
    '<div class="nzlbl">Speakers in this zone <small>(optional)</small></div><div class="nzlist">' + (S.devices.length ? S.devices.map(d => { const z = zoneOf(d); return '<label class="nzrow"><input type="checkbox" data-dev="' + d.id + '"><span class="grow"><b>' + esc(d.name || 'Speaker') + '</b><small>' + esc(z ? 'Now in ' + z.name : 'Unassigned') + '</small></span></label>'; }).join('') : '<div class="nzlbl">No devices yet.</div>') + '</div>' +
    '<div class="nzbtns"><button type="button" class="btn sm ghost" data-nzc>Cancel</button><button type="button" class="btn sm pri" data-nzo>Create zone</button></div></div>';
  document.body.append(w);
  const inp = w.querySelector('.nzin');
  const create = async () => {
    const name = inp.value.trim(); if (!name) { inp.focus(); toast('Give the zone a name.', true); return; }
    const ids = [...w.querySelectorAll('.nzrow input:checked')].map(x => +x.dataset.dev);
    w.remove();
    try {
      const g = await api('/groups', { method: 'POST', body: { name, own: true } });
      if (ids.length && g?.id != null) {
        for (const id of ids) { const from = S.groups.find(x => (x.deviceIds || []).includes(id)); if (from) await api('/groups/' + from.id, { method: 'PATCH', body: { name: from.name, deviceIds: from.deviceIds.filter(x => x !== id) } }); }
        await api('/groups/' + g.id, { method: 'PATCH', body: { name, deviceIds: ids } });
      }
      toast('Zone ' + name + ' added'); await loadAll();
    } catch (e) { toast(e.message || 'Could not add the zone.', true); }
  };
  w.onclick = e => { if (e.target.closest('.pm-sheet-bg') || e.target.closest('[data-nzc]')) return w.remove(); if (e.target.closest('[data-nzo]')) create(); };
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); create(); } });
  setTimeout(() => inp.focus({ preventScroll: true }), 350);
}

// ------------------------------------------------------------------ Back navigation (Dec 14 2026)
// Trevor (iPhone): Scenes & alarms opened from Home "+ New" could only go back to Settings. Any page opened from somewhere now remembers where it
// was opened from: each view is a history entry, so the in-page ‹ back, the iOS edge swipe and the browser Back all return to the previous view.
const NAVS = [];
let navIgnore = 0, navReady = false, navRestoring = false;
const navView = () => ({ route: S.route, psub: S.psub || '', open: S.open ?? null, libTool: S.libTool || '', libTab: S.libTab, libPill: S.libPill,
  filter: S.l5?.filter ? { ...S.l5.filter } : null, search: S.libSearch ? S.libSearch.q : null, rmOpen: RM.open ? { ...RM.open } : null, la: S.la ? { artist: S.la.artist, album: S.la.album } : null, zoneSub: zone5?.Z?.sub ?? null });
const navKey = v => JSON.stringify([v.route, v.psub, v.open, v.libTool, v.libTab, v.libPill, v.filter, v.search, v.rmOpen && [v.rmOpen.kind, v.rmOpen.id], v.la && [v.la.artist, v.la.album], v.zoneSub]);
const NAVLBL = { home: 'Home', library: 'Library', queue: 'Queue', settings: 'Settings', zones: 'Devices', np: 'Now Playing', jukebox: 'Jukebox', scenes: 'Scenes & alarms' };
function navSync() {
  if (!navReady) return;
  const v = navView(), k = navKey(v);
  if (!NAVS.length) { NAVS.push({ k, v }); try { history.replaceState({ ...(history.state || {}), pmNav: 0 }, ''); } catch { } return; }
  if (NAVS[NAVS.length - 1].k === k) return;
  if (navRestoring) { NAVS[NAVS.length - 1] = { k, v }; return; }
  // going back to a view that is already the one below: treat it as Back
  if (NAVS.length > 1 && NAVS[NAVS.length - 2].k === k) { NAVS.pop(); navIgnore++; try { history.back(); } catch { } return; }
  NAVS.push({ k, v }); try { history.pushState({ pmNav: NAVS.length - 1 }, ''); } catch { }
}
/** HWMP-124: keep the URL hash in step with the page on screen (#queue for the Queues grid, #queue/<id> for a queue detail). */
function syncRouteHash() {
  if (!S.route) return;
  const want = S.route === 'queue' && queueDetailId() != null ? '#queue/' + encodeURIComponent(queueDetailId()) : '#' + S.route;
  if (location.hash !== want && (location.hash !== '' || S.route !== 'home')) { try { history.replaceState(history.state, '', want); } catch { } }
}
function navRestore(v) {
  navRestoring = true;
  Object.assign(S, { route: v.route, psub: v.psub, open: v.open, libTool: v.libTool, libTab: v.libTab, libPill: v.libPill });
  S.l5 = S.l5 || {}; S.l5.filter = v.filter ? { ...v.filter } : null;
  if (!v.search) S.libSearch = null;
  RM.open = v.rmOpen ? { ...v.rmOpen } : null; S.la = v.la ? { ...v.la } : null;
  try { history.replaceState(history.state, '', '#' + v.route); } catch { }
  if (zone5?.Z) zone5.Z.sub = v.zoneSub;
  render(); navRestoring = false;
}
/** The view below the current one, if any. */
const navPrev = () => NAVS.length > 1 ? NAVS[NAVS.length - 2].v : null;
// Dec 19 2026 (Trevor): no repeated section word right under a '< Settings' back link.
const settingsEyebrow = () => navBackLabel('Settings') === 'Settings' ? '' : '<div class="eyebrow">Settings</div>';
function navBackLabel(fallback) { const p = navPrev(); if (!p) return fallback; return NAVLBL[p.route] || fallback; }
addEventListener('popstate', e => {
  if (window.pmSheetNavSkip) { window.pmSheetNavSkip--; return; }   // Dec 14 2026: a Back that closes a sheet (backdrop tap / swipe call history.back) must not also leave the page
  if (navIgnore) { navIgnore--; syncRouteHash(); return; }   // HWMP-124: the entry we stepped back onto may carry an older hash (e.g. #zones) while the Queues grid shows
  // a typed / linked #route (a new history entry the app did not push) opens that page; it is not a Back
  const rawHr = location.hash.slice(1);
  const hr = rawHr === 'speakers' || rawHr.startsWith('zones/') ? 'zones' : rawHr;
  if ((!e.state || (e.state.pmNav == null && e.state.pmSheet == null)) && (PAGES[hr] || PPAGES[hr]) && hr !== S.route) { go(hr); return; }
  if (document.querySelector('.pm-sheet:not(.pm-gone), .zsheet:not(.pm-gone)')) return;   // sheets5 closes the top sheet on Back
  if (NAVS.length > 1) { NAVS.pop(); navRestore(NAVS[NAVS.length - 1].v); }
});
async function search(input) {
  const q = input.value.trim(); SQ.dd?.abort();
  if (q.length < 2) {
    document.querySelectorAll('.pm-pop').forEach(p => p.remove());
    // Dec 14 2026: emptying the search box leaves the full results page (the parked Library comes straight back)
    if (!q && S.libSearch) { SQ.seq++; SQ.page?.abort(); S.libSearch = null; render(); }
    return;
  }
  const my = ++SQ.seq, ctl = SQ.dd = new AbortController(); SQ.page?.abort();
  const box = input.closest('.srch, .srch2').getBoundingClientRect(), ql = lc(q);
  // Dec 20 2026: declared before show(), which reads it; the first "Searching…" draw runs before this point's old place further down,
  // which threw "Cannot access 'wantLocal' before initialization" and the desktop search dropdown never opened.
  const wantLocal = srcSel().local;   // Remote only in the Source picker: local songs / albums / artists / playlists / radio stay out
  const show = (r, note) => {
    const live = root.contains(input) ? input : root.querySelector(inputSel(input)) || input;
    if (SQ.seq !== my || live.value.trim() !== q) return;   // a newer search or keystroke took over
    const items = [], grp = (h, arr, f) => { if (arr?.length) { items.push({ h }); arr.slice(0, 5).forEach(x => items.push(f(x))); } };
    const loc = wantLocal ? localMatches(q) : { albums: [], artists: [] };
    grp('Songs', r?.tracks || r?.songs, x => ({ label: x.title, sub: [x.artist, x.album].filter(Boolean).join(' · '), icon: 'music', run: () => act(zp('/stream/play'), { kind: 'tracks', ids: [x.id] }) }));
    grp('Albums', r?.albums || loc.albums, x => ({ label: x.album, sub: [x.artist, x.year].filter(Boolean).join(' · '), icon: 'disc', run: () => act(zp('/stream/play'), { kind: 'node', node: 'album:' + x.artist + '\u001f' + x.album }) }));
    grp('Artists', r?.artists || loc.artists, x => ({ label: x.name || x.artist || x, sub: x.albums != null ? x.albums + ' album' + (x.albums === 1 ? '' : 's') : '', icon: 'users', run: () => { S.libTab = 'music'; S.libTool = ''; S.libPill = 'albums'; S.l5.filter = { k: 'artist', v: x.name || x.artist || x, from: 'artists' }; go('library'); } }));
    if (wantLocal) grp('Playlists', S.playlists.filter(p => lc(p.name).includes(ql)), x => ({ label: x.name, icon: 'list', run: () => act(zp('/stream/play'), { kind: 'playlist', id: x.id }) }));
    if (wantLocal) grp('Radio', S.radio.filter(p => lc(p.name).includes(ql)), x => ({ label: x.name, icon: 'radio', run: () => act(zp('/stream/play'), { kind: 'radio', id: x.id }) }));
    if (note) items.push({ h: note });
    else if (!items.length) items.push({ h: 'No matches' });
    items.push('-', { label: 'See all results for “' + q + '”', icon: 'search', run: () => runSearch(q, { full: true }) });
    const had = document.activeElement === live; pop(box.left, box.bottom + 8, items);
    const sp = document.querySelector('.pm-pop'); if (sp) { sp.classList.add('pm-srch'); placeBelow(sp, box); }
    if (had && document.activeElement !== live) live.focus({ preventScroll: true });
  };
  show(null, 'Searching…');
  // Dec 14 2026 (Trevor: "Remote library search results are not populating"): the desktop dropdown only asked the local library, so a
  // song that is only on a remote library showed "No matches". Each saved remote library is now asked too and listed under its own heading.
  const rem = []; let local = null, note = null, pending = 0, localDone = false;
  const draw = () => { if (pending || !localDone) return; show(local, note); const sp = document.querySelector('.pm-pop.pm-srch'); if (!sp || !rem.length) return;
    const anchor = [...sp.children].find(x => x.textContent.startsWith('See all results'))?.previousElementSibling;
    const frag = document.createDocumentFragment();
    for (const r of rem) { const h = document.createElement('div'); h.className = 'h'; h.textContent = 'Remote · ' + r.label; frag.append(h);
      if (r.err) { const e = document.createElement('div'); e.className = 'h'; e.textContent = r.label + ' did not answer'; frag.append(e); continue; }
      for (const a of (r.albums || []).slice(0, 3)) { const d = document.createElement('div'); d.innerHTML = I('disc', 16) + '<span class="grow" style="min-width:0"><span style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(a.album) + '</span><small style="display:block;color:var(--dim)">' + esc([a.artist, 'Remote'].filter(Boolean).join(' · ')) + '</small></span>'; d.onclick = () => { sp.remove(); runSearch(q, { full: true }); }; frag.append(d); }
      for (const t of (r.tracks || []).slice(0, 5)) { const d = document.createElement('div'); d.innerHTML = I('music', 16) + '<span class="grow" style="min-width:0"><span style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(t.title) + '</span><small style="display:block;color:var(--dim)">' + esc([t.artist, t.album, 'Remote'].filter(Boolean).join(' · ')) + '</small></span>'; d.onclick = () => { sp.remove(); act(zp('/stream/play'), { kind: 'remote', server: r.sid, songs: (r.tracks || []).slice((r.tracks || []).indexOf(t), (r.tracks || []).indexOf(t) + 50).map(x => ({ id: x.id, title: x.title, artist: x.artist, album: x.album, durationMs: x.durationMs, coverArt: x.coverArt, trackNo: x.trackNo, year: x.year, genre: x.genre })) }, 'Playing'); }; frag.append(d); }
    }
    const nm = [...sp.children].find(x => x.textContent.trim() === 'No matches'); if (nm && rem.some(r => r.albums?.length || r.tracks?.length)) nm.remove();
    if (anchor) anchor.before(frag); else sp.append(frag);
    const live = root.querySelector(inputSel(input)); if (live) { const b = live.closest('.srch, .srch2').getBoundingClientRect(); placeBelow(sp, b); }
  };
  searchServers().then(list => {   // only the checked remote libraries
    if (!list?.length || SQ.seq !== my) return;
    pending = list.length;
    list.forEach(sv => fetchJson('/remote/' + encodeURIComponent(sv.id) + '/search?q=' + encodeURIComponent(q), { signal: ctl.signal, timeout: 9000 })
      .then(d => { rem.push({ sid: sv.id, label: sv.label || sv.url || 'Remote', albums: d?.albums || [], tracks: d?.tracks || [] }); })
      .catch(e => { if (!e.cancelled) rem.push({ sid: sv.id, label: sv.label || sv.url || 'Remote', err: true }); })
      .finally(() => { pending--; if (SQ.seq === my) draw(); }));
  }).catch(() => {});
  if (wantLocal) try { local = await fetchJson('/library/searchall?q=' + encodeURIComponent(q) + '&limit=8', { signal: ctl.signal, timeout: 6000 }); }
  catch (e) { if (e.cancelled) return; note = e.timeout ? 'The server is slow to answer. Press Enter to keep waiting.' : (e.message || 'Search failed.'); }
  localDone = true; draw();
}
// Dec 13 2026 (Trevor): the search results panel always opens BELOW the search box (never flipped over it), clamped to the screen;
// when there is little room below, it gets shorter and scrolls.
function placeBelow(p, box) {
  const gap = 8, top = box.bottom + gap, w = p.offsetWidth;
  p.style.top = top + 'px';
  p.style.maxHeight = Math.max(120, innerHeight - top - 8) + 'px'; p.style.overflowY = 'auto';
  p.style.left = Math.max(8, Math.min(innerWidth - w - 8, box.left)) + 'px';
}
// ---- the Library results view
// Dec 14 2026 (design review): desktop search results show the same round artist picture as the Artists list - the server's covers for the artist
// (artTrackIds / artTrackId), else the cover of one of their albums; no cover at all -> the generated portrait (data-gk="artist").
function srArtistArt(x, name) {
  let ids = [...new Set([...(x.artTrackIds || []), x.artTrackId].filter(Boolean))];
  if (!ids.length) ids = (S.albums || []).filter(a => a.artist === name && a.artTrackId).map(a => a.artTrackId).slice(0, 3);
  return ids.length ? ids.slice(0, 3).map(id => artTrack(id)).join(',') : artTrack(null);
}
function searchResultsPage() {
  const f = S.libSearch;
  return libHead('') + searchResultsBody(f);   // Dec 14 2026: libHead already has the header search box; the extra one here drew a second, empty box under it
}
function searchResultsBody(f) {
  if (srcBoth()) return mergedSearchBody(f);
  if (srcRemoteOnly()) return remoteOnlySearchBody(f);
  const d = f.data || {}, ql = lc(f.q), loc = f.local || {};
  const tracks = d.tracks || d.songs || [], albums = f.data ? (d.albums || []) : (loc.albums || []), artists = f.data ? (d.artists || []) : (loc.artists || []);
  const pls = (d.playlists && d.playlists.length ? d.playlists : S.playlists.filter(p => lc(p.name).includes(ql)));
  const rad = (d.radio && d.radio.length ? d.radio : S.radio.filter(p => lc(p.name).includes(ql)));
  const list = lib5.view() === 'list', ph = isPhone();
  const sh = f.shown || (f.shown = {}), nShow = k => sh[k] || SHOW0[k];
  const more = (k, arr) => arr.length > nShow(k) ? '<div class="srmore"><span class="btn sm ghost" role="button" tabindex="0" data-act="srmore" data-k="' + k + '">Show more · ' + (arr.length - nShow(k)) + ' left</span></div>'
    : (!f.full && !f.restBusy && f.data && arr.length >= FAST ? '<div class="srmore"><span class="btn sm ghost" role="button" tabindex="0" data-act="srmore" data-k="' + k + '">Show all results</span></div>' : '');
  // Dec 14 2026 review: the count also covers every remote library's albums and songs, and the "+" only shows when a local list hit the fast-search cap
  const remoteN = Object.values(f.remote || {}).reduce((a, r) => a + (r.err || r.busy ? 0 : (r.albums?.length || 0) + (r.tracks?.length || 0)), 0);
  const capped = !f.full && f.data && [tracks, albums, artists].some(a => a.length >= FAST);
  const count = tracks.length + albums.length + artists.length + pls.length + rad.length + remoteN;
  let h = '<div class="srq"><span class="chip teal srqchip" role="button" tabindex="0" data-act="srclear" title="Clear search">' + I('search', 13) + 'Search: “' + esc(f.q) + '” ' + I('x', 13) + '</span>' +
    '<span class="dim">' + (f.busy && !f.data ? 'searching…' : count + (capped ? '+' : '') + (count === 1 ? ' result' : ' results') + (f.busy || f.restBusy || Object.values(f.remote || {}).some(r => r.busy) ? ' · loading more…' : '')) + '</span></div>';
  if (f.err) h += '<div class="srerr">' + esc(f.err) + ' <span class="btn sm" role="button" tabindex="0" data-act="srretry">Retry</span></div>';
  else if (f.restErr) h += '<div class="srerr">' + esc(f.restErr) + ' <span class="btn sm" role="button" tabindex="0" data-act="srretry">Retry</span></div>';
  else if (f.busy && !f.data) h += '<div class="srbusy">Searching songs…</div>';
  const art = artists.slice(0, nShow('artists')), alb = albums.slice(0, nShow('albums'));
  if (artists.length) h += '<div class="sh"><h3>Artists <span class="dim">' + artists.length + '</span></h3></div>' + (list || ph
    ? '<div class="lb5list">' + art.map(x => { const n = x.name || x.artist || x; return '<div class="lb5row" role="button" tabindex="0" data-srart="' + esc(n) + '"><b>' + esc(n) + '</b><small>' + (x.albums != null ? x.albums + ' album' + (x.albums === 1 ? '' : 's') : '') + '</small></div>'; }).join('') + '</div>'
    : '<div class="agrid lb5g rd">' + art.map(x => { const n = x.name || x.artist || x; return '<div class="lb5t" role="button" tabindex="0" data-srart="' + esc(n) + '"><div class="art" data-gk="artist" data-gn="' + esc(n) + '" style="--cover:' + artistTileCss(n, srArtistArt(x, n)) + '"></div><b>' + esc(n) + '</b><span>' + (x.albums != null ? x.albums + ' album' + (x.albums === 1 ? '' : 's') : 'Artist') + '</span></div>'; }).join('') + '</div>') + more('artists', artists);
  if (albums.length) h += '<div class="sh"><h3>Albums <span class="dim">' + albums.length + '</span></h3></div>' + (list ? lib5.albumList(alb) : '<div class="agrid">' + alb.map(albumTile).join('') + '</div>') + more('albums', albums);
  if (tracks.length) {
    const tr = tracks.slice(0, nShow('tracks'));
    h += '<div class="sh"><h3>Songs <span class="dim">' + tracks.length + '</span></h3></div>' + (ph
      ? '<div class="srqlist">' + tr.map(t => '<div class="srqrow lb5r" data-lb5="track" data-v="' + t.id + '"><div class="grow"><b>' + esc(t.title || t.name || '') + '</b><small>' + esc([t.artist, t.album].filter(Boolean).join(' · ')) + '</small></div><span class="ibtn sm" role="button" tabindex="0" aria-label="Play" data-act="srplay" data-v="' + t.id + '">' + I('play', 14) + '</span></div>').join('') + '</div>'
      : '<table class="lb5t lb5tbl srqt"><tbody>' + tr.map((t, i) => '<tr class="lb5r" data-lb5="track" data-v="' + t.id + '"><td>' + (i + 1) + '</td><td><b>' + esc(t.title || t.name || '') + '</b></td><td>' + esc(t.artist || '') + '</td><td>' + esc(t.album || '') + '</td><td class="lb5a"><span class="ibtn sm" role="button" tabindex="0" aria-label="Play" data-act="srplay" data-v="' + t.id + '">' + I('play', 14) + '</span></td></tr>').join('') + '</tbody></table>') + more('tracks', tracks);
  }
  if (pls.length) h += '<div class="sh"><h3>Playlists <span class="dim">' + pls.length + '</span></h3></div><div class="agrid">' + pls.map(p => '<div class="al" data-pl="' + p.id + '"><div class="art' + (p.artTrackId ? '' : ' noart') + '" data-gk="album" data-gn="' + esc(p.name) + '" style="--cover:' + artTrack(p.artTrackId) + '"></div><b>' + esc(p.name) + '</b><span>Playlist</span></div>').join('') + '</div>';
  if (rad.length) h += '<div class="sh"><h3>Radio <span class="dim">' + rad.length + '</span></h3></div><div class="agrid">' + rad.map((r, i) => '<div class="al stn" data-act="playradio" data-id="' + r.id + '" title="' + stTip(r) + '"><div class="art noart srar"><span>' + esc(initials(r.name)) + '</span>' + stLogo(r) + '</div><b>' + esc(r.name) + '</b><span>Station</span></div>').join('') + '</div>';
  for (const [sid, r] of Object.entries(f.remote || {})) {
    h += '<div class="sh"><h3>Remote · ' + esc(r.label) + (r.busy || r.err ? '' : ' <span class="dim">' + ((r.albums?.length || 0) + (r.tracks?.length || 0)) + '</span>') + '</h3></div>';
    if (r.busy) h += '<div class="srbusy">Searching ' + esc(r.label) + '…</div>';
    else if (r.err) h += '<div class="srerr">' + esc(r.label) + ' did not answer (' + esc(r.err) + '). Your local results above are complete. <span class="btn sm" role="button" tabindex="0" data-act="rmretry" data-sid="' + esc(sid) + '">Retry</span></div>';
    else if (!(r.albums?.length || r.tracks?.length)) h += '<div class="srbusy">Nothing found there.</div>';
    else h += (r.albums?.length ? rmAlbumGrid(r.albums.slice(0, 24), Object.keys(f.remote).length > 1) : '') + (r.tracks?.length ? '<div class="srqlist">' + r.tracks.slice(0, 30).map((t, i) => '<div class="srqrow" role="button" tabindex="0" data-act="rmsrplay" data-sid="' + esc(sid) + '" data-i="' + i + '"><div class="grow"><b>' + esc(t.title || '') + '</b><small>' + esc([t.artist, t.album].filter(Boolean).join(' · ')) + ' · Remote</small></div>' + I('play', 14) + '</div>').join('') + '</div>' : '');
  }
  if (!f.busy && !f.err && !count && !Object.values(f.remote || {}).some(r => r.busy || r.albums?.length || r.tracks?.length)) h += '<div class="empty">No matches for “' + esc(f.q) + '”.</div>';
  return h;
}
// Dec 13 2026 (Trevor: "find a radio station does not work, doesn't return anything"): results live in S.rfind and are part of the
// Radio page markup, so a re-render keeps them. Each result: Save (POST /radio/finder/save, like classic) and Play (plays only, never saves; Dec 24 2026).
function radioResults() {
  const f = S.rfind; if (!f || !f.q || f.q.length < 2) return '';
  if (f.busy) return '<div class="dim" style="padding:10px 2px">Searching…</div>';
  if (f.err) return '<div class="dim" style="padding:10px 2px">' + esc(f.err) + '</div>';
  if (!f.rows.length) return '<div class="dim" style="padding:10px 2px">No stations found for “' + esc(f.q) + '”.</div>';
  return f.rows.map((s, i) => '<div class="rr" data-rf="' + i + '" title="' + stTip(s) + '"><div class="m" style="background:' + grad(i) + '"><span>' + esc(initials(s.name)) + '</span>' + stLogo(s) + '</div><div class="grow"><b>' + esc(s.name) + '</b><small>' + esc([s.tags, s.bitrate ? s.bitrate + ' kbps' : '', s.countrycode].filter(Boolean).join(' · ')) + '</small></div>' +
    (S.radio.some(x => x.name === s.name) ? '<span class="chip teal">Saved</span>' : '<span class="btn sm" role="button" tabindex="0" data-act="rfsave" data-i="' + i + '">' + I('plus', 14) + 'Save</span>') +
    '<span class="ibtn" role="button" tabindex="0" title="Play" aria-label="Play ' + esc(s.name) + '" data-act="rfplay" data-i="' + i + '">' + I('play', 16) + '</span></div>').join('');
}
// Dec 24 2026 (Trevor: "When radio stations are played its adding it to saved/fovorites. It should just play."): Play never saves first,
// like classic WavWiz (radiotab.js playHit). An unsaved directory station plays straight from its stream URL (kind 'url', no station id);
// one that is already saved plays by its saved id, so its favorite flag is untouched. Only the Save button (play = false) saves.
async function radioSaveFound(i, play) {
  const s = S.rfind?.rows?.[i]; if (!s) return;
  try {
    const have = (S.radio || []).find(x => x.name === s.name) || (S.radio || []).find(x => isSavedStation(s, [x]));
    if (play) {
      if (have) await act(zp('/stream/play'), { kind: 'radio', id: have.id });
      else await act(zp('/stream/play'), { kind: 'url', url: s.url || s.url_resolved || '', name: s.name || 'Station' });
      return;
    }
    if (!have) await api('/radio/finder/save', { method: 'POST', body: s });
    toast('Saved ' + s.name);
    await loadAll(); } catch (e) { toast(e.message || 'Could not save that station.', true); }
}
async function radioFind(q) {
  const el = $('#pmres'); if (!el && !isPhone()) return; if (q.length < 2) { S.rfind = null; if (el) el.innerHTML = ''; else if (isPhone()) render(); return; }
  S.rfind = { q, rows: [], busy: true }; if (el) el.innerHTML = radioResults(); else render();
  let r; try { r = await api('/radio/finder/search?name=' + encodeURIComponent(q) + '&tag=&country='); } catch (e) { if (S.rfind?.q === q) { S.rfind = { q, rows: [], err: e.message || 'The station directory did not answer.' }; const x = $('#pmres'); if (x) x.innerHTML = radioResults(); else if (isPhone()) render(); } return; }
  if (S.rfind?.q !== q) return;
  r = r || [];
  // same backend call as classic WavWiz (radiotab.js findMore: name/tag/country, server default limit 40, order=clickcount); like classic, stations already saved are left out of the directory list
  S.rfind = { q, rows: (Array.isArray(r) ? r : r.results || []).filter(x => !isSavedStation(x, S.radio || [])), err: null };
  const out = $('#pmres'); if (out) out.innerHTML = radioResults();   // the element may have been re-rendered while we waited
  else if (isPhone() && S.route === 'library' && S.libTab === 'radio') render();
}

// ---- Dec 14 2026 (Trevor, iPhone): the Library A-Z rail did nothing (no handler) and its X-Z sat behind the mini player and tab bar.
// Tap or slide a finger along the rail to jump to that letter. While sliding, the letter under the finger grows (iOS-style fisheye: the
// neighbours a little), a big letter bubble shows left of the finger, and a light tick plays on letter change where navigator.vibrate exists.
// On the phone the rail is position:fixed and fitted between the category chips and the top of the mini player.
// Dec 24 2026 (Trevor): hide the Library A-Z rail when the current sort is not alphabetical (see lib5.abcAlpha). Remote-only lists have no sort
// menu: Artists / Albums come back alphabeticalByName, Recently added is newest first.
const abcSortedAlpha = () => srcRemoteOnly() ? RM.pill !== 'recent' : !lib5?.abcAlpha || lib5.abcAlpha();
function abcScroller() { const pg = root.querySelector('div.pg'); if (isPhone() && pg) return pg; if (!pg) { const m = root.querySelector('main.main'); if (m) return m; } for (let e = pg; e; e = e.parentElement) { const o = getComputedStyle(e).overflowY; if ((o === 'auto' || o === 'scroll') && e.scrollHeight > e.clientHeight + 2) return e; } return document.scrollingElement || document.documentElement; }
function abcItems() {
  const pg = root.querySelector('div.pg') || root.querySelector('main.pg-library'); if (!pg) return [];   // Dec 14 2026: desktop Library is <main class="main pg-library">, so the desktop A-Z rail found no items and did nothing
  const out = [];
  pg.querySelectorAll('.lb5t[data-lb5=open], .lb5t.rmart, .agrid .al[data-album], .lb5tbl tr.lb5r').forEach(el => {
    // albums sorted by artist are lettered by artist (the rail follows the order on screen)
    const byArtist = el.matches('.al[data-album], tr.lb5r') && lib5?.sortKey?.() === 'artist';
    const name = el.dataset.k === 'artist' || el.dataset.k === 'genre' ? el.dataset.v : byArtist ? (el.dataset.artist || el.dataset.album || '') : el.dataset.album || el.querySelector('b')?.textContent || '';
    if (name) out.push({ el, name: String(name).trim() });
  });
  return out;
}
const abcLetter = name => { const c = (name.normalize('NFD').replace(/[\u0300-\u036f]/g, '')[0] || '#').toUpperCase(); return c >= 'A' && c <= 'Z' ? c : '#'; };
function abcJump(letter) {
  const items = abcItems(); if (!items.length) return false;
  let hit = items.find(x => abcLetter(x.name) === letter);
  const desc = lib5?.ascending && !lib5.ascending() && items.length > 1 && abcLetter(items[0].name) >= abcLetter(items[items.length - 1].name);   // Dec 14 2026: Z–A order, the rail follows it
  if (!hit && letter !== '#') {   // no entry for that letter: the next letter that has one (in display order)
    hit = desc ? items.find(x => { const c = abcLetter(x.name); return c !== '#' && c < letter; }) : items.find(x => abcLetter(x.name) > letter && abcLetter(x.name) !== '#');
  }
  if (!hit) hit = letter === '#' ? (desc ? items[items.length - 1] : items[0]) : (desc ? items[0] : items[items.length - 1]);
  const sc = abcScroller(), r = hit.el.getBoundingClientRect(), sr = sc.getBoundingClientRect();
  sc.scrollTop += r.top - sr.top - 8;
  // content-visibility tiles above the target swap their estimated height for the real one after the jump, which moved the target down;
  // settle it on the next frames (skipped if the user scrolls meanwhile)
  const el = hit.el; let want = null, n = 0;
  const settle = () => { if (!el.isConnected) return; if (want != null && Math.abs(sc.scrollTop - want) > 2) return; const d = el.getBoundingClientRect().top - sc.getBoundingClientRect().top - 8; if (Math.abs(d) > 1) sc.scrollTop += d; want = sc.scrollTop; if (++n < 8) requestAnimationFrame(settle); };
  requestAnimationFrame(settle);
  return true;
}
// HWMP-122 (Trevor, Dec 20 2026): the desktop A-Z rail was pinned to the vertical middle of the window (top:50%), so it rode up beside the Search bar
// and header tabs and stretched too tall. It now starts level with the top of the music grid / list (never above the Library toolbar) and ends above the
// bottom Now Playing bar; the letters spread evenly over that height.
function abcFitDesktop(rail) {
  const pg = rail.closest('main') || root;
  const stick = pg.querySelector('.lib-stick');
  const list = pg.querySelector('.agrid, .lb5tbl, .lb5list, .toolbar ~ *');
  const stickB = stick ? stick.getBoundingClientRect().bottom : 0;
  let top = list ? list.getBoundingClientRect().top : stickB + 8;
  top = Math.max(top, stickB + 6);
  let bottomLimit = innerHeight - 8;
  const bar = document.querySelector('.bar');
  if (bar && bar.offsetHeight && getComputedStyle(bar).display !== 'none' && getComputedStyle(bar).visibility !== 'hidden') { const t = bar.getBoundingClientRect().top; if (t > 0 && t < bottomLimit) bottomLimit = t; }
  rail.style.position = 'fixed';
  rail.style.transform = 'none';
  // Dec 24 2026 (Trevor, Display size Extra small / Large): getBoundingClientRect is in on-screen pixels, but a top / height written into
  // style is scaled again by the <html> zoom, so the rail sat high and short at Extra small and low and tall at Large. Divide by the zoom.
  const z = abcZoom();
  rail.style.top = Math.round(top / z) + 'px';
  rail.style.height = Math.max(80, Math.round((bottomLimit - 10 - top) / z)) + 'px';
  rail.style.bottom = 'auto';
  abcLiveSoon();
}
function abcFit() {
  const rail = root.querySelector('.abc'); if (!rail) return;
  if (!isPhone()) return abcFitDesktop(rail);
  // Dec 14 2026 (Trevor, phone): the rail always fits between the top of the list (or the safe top once the list header scrolled away) and the
  // top of the mini player / bottom nav, and the letters spread evenly over that height. The rail sits in .scr (a sibling of .pg), so it is fixed.
  const pg = root.querySelector('div.pg');
  const chips = root.querySelector('.pills.sc3');
  const list = pg && (pg.querySelector('.agrid, .lb5tbl, .lb5list') || chips);
  const safeTop = 8 + (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sat')) || 0);
  let top = safeTop;
  const anchor = list || chips;
  if (anchor) top = Math.max(safeTop, anchor.getBoundingClientRect().top - (anchor === chips ? -chips.offsetHeight - 8 : 6));
  // HWMP-146 (Trevor, Dec 22 2026, phone): scrolled down, the list top goes negative, so the rail fell back to the safe top and slid up over the
  // pinned Library header (.lib-stick). The rail now never starts above the bottom of that pinned header plus a small gap; at the top of the
  // list the old position (level with the list / under the chips) stays. No pinned header: unchanged behaviour. The phone rail only (desktop: abcFitDesktop).
  const stick = pg && pg.querySelector('.lib-stick');
  if (stick && stick.offsetHeight) top = Math.max(top, stick.getBoundingClientRect().bottom + 6);
  let bottomLimit = innerHeight - 8;
  for (const sel of ['.mp', '.tabs']) { const e = document.querySelector('.scr > ' + sel) || document.querySelector(sel); if (e && e.offsetHeight && getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden') { const t = e.getBoundingClientRect().top; if (t > 0 && t < bottomLimit) bottomLimit = t; } }
  rail.style.position = 'fixed';
  // Dec 24 2026 (Trevor, Display size Extra small / Large): same double-zoom correction as the desktop rail (see abcZoom).
  const z = abcZoom();
  rail.style.top = Math.round(top / z) + 'px';
  rail.style.height = Math.max(120, Math.round((bottomLimit - 8 - top) / z)) + 'px';
  rail.style.bottom = 'auto';
  abcLiveSoon();
}
// Display size zoom factor on <html> (1 at Default). Style lengths inside a zoomed <html> are multiplied by it when drawn.
function abcZoom() { const z = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--pm-zoom')); return z > 0 ? z : 1; }
// Dec 24 2026 (Trevor): while the Library scrolls, the rail letter of the items at the top of the visible list lights up (the same .on
// highlight as the letter under the finger while dragging the rail). Only the highlight changes; the list is never scrolled from here.
// Skipped while a finger / mouse button is on the rail (.sliding), so it never fights the drag highlight or fisheye; a hidden rail
// (.abc.abcoff, sort not alphabetical) gets no highlight.
function abcLiveLetter() {
  const rail = root.querySelector('.abc'); if (!rail) return;
  const spans = [...rail.querySelectorAll('span[data-abc]')];
  if (rail.classList.contains('sliding')) return;
  const clear = () => spans.forEach(s => s.classList.remove('on'));
  if (rail.classList.contains('abcoff') || !spans.length || getComputedStyle(rail).display === 'none') return clear();
  const items = abcItems(); if (!items.length) return clear();
  const sc = abcScroller(), sr = sc.getBoundingClientRect();
  let viewTop = sr.top;
  const stick = (sc.querySelector?.('.lib-stick')) || root.querySelector('.lib-stick');
  if (stick && stick.offsetHeight) { const b = stick.getBoundingClientRect().bottom; if (b > viewTop && b < sr.bottom) viewTop = b; }
  // the first item (in display order) that still reaches below the top of the visible list
  let hit = null;
  for (const it of items) { const r = it.el.getBoundingClientRect(); if (r.height > 0 && r.bottom > viewTop + 4) { hit = it; break; } }
  if (!hit) hit = items[items.length - 1];
  const L = abcLetter(hit.name);
  spans.forEach(s => s.classList.toggle('on', s.dataset.abc === L));
}
let abcLiveQ = 0, abcLiveT1 = 0, abcLiveT2 = 0;
// content-visibility tiles swap their estimated height for the real one a frame or two after a scroll / jump, which can move the top item
// into the next letter; re-check shortly after so the highlight settles even when no further scroll event follows.
const abcLiveSoon = () => {
  cancelAnimationFrame(abcLiveQ); abcLiveQ = requestAnimationFrame(abcLiveLetter);
  clearTimeout(abcLiveT1); clearTimeout(abcLiveT2);
  abcLiveT1 = setTimeout(abcLiveLetter, 120); abcLiveT2 = setTimeout(abcLiveLetter, 400);
};
let abcFitQ = 0;
const abcFitSoon = () => { cancelAnimationFrame(abcFitQ); abcFitQ = requestAnimationFrame(abcFit); };
addEventListener('resize', abcFitSoon);
document.addEventListener('scroll', e => { if (e.target?.classList?.contains('pg') || e.target?.classList?.contains('main')) abcFitSoon(); }, true);
addEventListener('orientationchange', abcFitSoon); window.visualViewport?.addEventListener('resize', abcFitSoon);
// the mini player / nav showing, hiding or changing size moves the rail's bottom edge
try { new ResizeObserver(abcFitSoon).observe(document.body); } catch { }
new MutationObserver(abcFitSoon).observe(document.body, { childList: true, subtree: false, attributes: true, attributeFilter: ['class'] });
function installAbcRail() {
  let st = null;
  const letterAt = (rail, y) => { const sp = [...rail.querySelectorAll('span[data-abc]')]; if (!sp.length) return null; let best = sp[0], bd = 1e9; for (const s of sp) { const r = s.getBoundingClientRect(), d = Math.abs(y - (r.top + r.height / 2)); if (d < bd) { bd = d; best = s; } } return best; };
  // Dec 14 2026 (Trevor): macOS Dock style fisheye. Scale by distance from the finger (continuous position, not the letter index) with a
  // raised-cosine falloff over ~2.6 letters each side; neighbours shift slightly away from the rail. Transform only, one update per frame.
  const mag = (rail, y) => {
    const sp = [...rail.querySelectorAll('span[data-abc]')]; if (!sp.length) return;
    const cs = sp.map(x => { const r = x.getBoundingClientRect(); return (r.top + r.bottom) / 2; });
    let fi;
    if (y <= cs[0]) fi = 0; else if (y >= cs[cs.length - 1]) fi = cs.length - 1;
    else { let i = 0; while (i < cs.length - 2 && cs[i + 1] < y) i++; fi = i + (y - cs[i]) / Math.max(1, cs[i + 1] - cs[i]); }
    const R = 2.6, MAX = 0.95;
    sp.forEach((x, k) => { const d = Math.abs(k - fi), t = d >= R ? 0 : 0.5 * (1 + Math.cos(Math.PI * d / R)); x.style.transform = t ? 'translateX(' + (-9 * t).toFixed(2) + 'px) scale(' + (1 + MAX * t).toFixed(3) + ')' : ''; x.style.zIndex = t ? String(10 + Math.round(t * 10)) : ''; });
  };
  const clearFx = rail => rail?.querySelectorAll('span').forEach(s => { s.style.transform = ''; s.style.zIndex = ''; s.classList.remove('on'); });
  let magQ = 0, magNext = null;
  const magSoon = (rail, y) => { magNext = [rail, y]; if (!magQ) magQ = requestAnimationFrame(() => { magQ = 0; if (magNext) mag(magNext[0], magNext[1]); }); };
  const bubble = (on, letter, y) => {
    let b = document.querySelector('.abc-bubble');
    if (!on) { b?.remove(); return; }
    if (!b) { b = document.createElement('div'); b.className = 'abc-bubble'; document.body.append(b); }
    b.textContent = letter; b.style.top = Math.round(y) + 'px';
  };
  const tick = () => { try { if (typeof navigator.vibrate === 'function') navigator.vibrate(8); } catch { /* not supported */ } };
  const pick = (rail, y, first) => {
    const s = letterAt(rail, y); if (!s) return;
    const L = s.dataset.abc;
    magSoon(rail, y);
    const r = s.getBoundingClientRect(); bubble(true, L, r.top + r.height / 2);
    if (st.letter !== L) { st.letter = L; abcJump(L); if (!first) tick(); }
    rail.querySelectorAll('span').forEach(x => x.classList.toggle('on', x === s));
  };
  document.addEventListener('pointerdown', e => {
    const rail = e.target.closest?.('.abc'); if (!rail || !rail.querySelector('[data-abc]') || e.button > 0) return;
    e.preventDefault(); e.stopPropagation();
    try { rail.setPointerCapture(e.pointerId); } catch { }
    st = { rail, id: e.pointerId, letter: null };
    rail.classList.add('sliding');
    pick(rail, e.clientY, true);
  }, true);
  document.addEventListener('pointermove', e => { if (!st || e.pointerId !== st.id) return; e.preventDefault(); pick(st.rail, e.clientY, false); }, { capture: true, passive: false });
  const end = e => { if (!st || (e.pointerId != null && e.pointerId !== st.id)) return; const rail = st.rail; st = null; magNext = null; clearFx(rail); rail.classList.remove('sliding'); bubble(false); abcLiveSoon(); };
  // desktop hover: the same fisheye follows the mouse over the rail
  document.addEventListener('pointermove', e => { if (st || e.pointerType === 'touch' || isPhone()) return; const rail = e.target.closest?.('.abc'); if (rail && rail.querySelector('[data-abc]')) magSoon(rail, e.clientY); }, { passive: true });
  document.addEventListener('pointerout', e => { if (st) return; const rail = e.target.closest?.('.abc'); if (rail && !(e.relatedTarget && rail.contains(e.relatedTarget))) { magNext = null; clearFx(rail); abcLiveSoon(); } }, { passive: true });
  document.addEventListener('pointerup', end, true);
  document.addEventListener('pointercancel', end, true);
  // a touch drag on the rail must not scroll the page
  document.addEventListener('touchmove', e => { if (st && e.cancelable) e.preventDefault(); }, { capture: true, passive: false });
}
installAbcRail();

// ------------------------------------------------------------------ zone order (Dec 14 2026)
// Trevor: the Home pencil enters an edit mode with drag handles; the zone sheet and the desktop zone right-click menu get Move up / Move down.
// The order is saved on the server (POST /groups/order -> zone_group.sort), so every client and page lists zones the same way.
function zoneMoveRow(g) {
  const i = S.groups.findIndex(x => x.id === g.id), n = S.groups.length;
  if (n < 2) return '';
  return '<div class="row zmove" style="gap:8px;margin-top:10px"><span class="btn sm' + (i <= 0 ? ' off" aria-disabled="true' : '') + '" role="button" tabindex="0" data-act="zonemove" data-id="' + g.id + '" data-d="-1">' + I('up', 14) + 'Move up</span>' +
    '<span class="btn sm' + (i >= n - 1 ? ' off" aria-disabled="true' : '') + '" role="button" tabindex="0" data-act="zonemove" data-id="' + g.id + '" data-d="1">' + I('down', 14) + 'Move down</span><small class="dim">Zone ' + (i + 1) + ' of ' + n + '</small></div>';
}
async function createQueueFromInput() {
  const inp = document.querySelector('[data-newq]'); const nm = (inp?.value || '').trim();
  S.newQueueOpen = false;
  const res = await api('/queues', { method: 'POST', body: { name: nm || undefined } }).catch(e => { toast(e.message, true); return null; });
  if (res?.queue?.id) { S.activeQueue = res.queue.id; localStorage.setItem('pm.queue', S.activeQueue); if (res.state) S.qstate = res.state; }
  refresh();
}
async function saveZoneOrder(ids) {
  const by = new Map(S.groups.map(g => [g.id, g])); S.groups = ids.map(i => by.get(i)).filter(Boolean).concat(S.groups.filter(g => !ids.includes(g.id))); render();
  try { await api('/groups/order', { method: 'POST', body: { ids } }); }
  catch (e) { toast(e.status === 403 || e.status === 401 ? 'Only an administrator can reorder zones.' : (e.message || 'Could not save the zone order.'), true); }
  setTimeout(refresh, 150);
}
function moveZone(id, d) {
  const ids = S.groups.map(g => g.id), i = ids.indexOf(id), j = i + d;
  if (i < 0 || j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]]; return saveZoneOrder(ids);
}
// Shared drag auto-scroll: while a drag is near the top or bottom edge of its scroll container, scroll it, faster the closer to the edge.
const DAS = { raf: 0, sc: null, y: 0, on: false };
function dasScrollable(el) {
  for (let e = el; e && e !== document.body; e = e.parentElement) { const o = getComputedStyle(e).overflowY; if ((o === 'auto' || o === 'scroll') && e.scrollHeight > e.clientHeight + 2) return e; }
  return document.scrollingElement || document.documentElement;
}
function dragAutoScroll(sc, y) { DAS.sc = sc; DAS.y = y; if (!DAS.on) { DAS.on = true; DAS.raf = requestAnimationFrame(dasStep); } }
function dragAutoScrollStop() { DAS.on = false; cancelAnimationFrame(DAS.raf); }
function dasStep() {
  if (!DAS.on || !DAS.sc) return;
  const sc = DAS.sc, doc = sc === document.scrollingElement || sc === document.documentElement, r = doc ? { top: 0, bottom: innerHeight } : sc.getBoundingClientRect();
  const edge = 72, top = DAS.y - r.top, bot = r.bottom - DAS.y; let dy = 0;
  if (top < edge) dy = -Math.ceil(22 * Math.pow(1 - Math.max(0, top) / edge, 1.5)) - 1;
  else if (bot < edge) dy = Math.ceil(22 * Math.pow(1 - Math.max(0, bot) / edge, 1.5)) + 1;
  if (dy) sc.scrollTop += dy;
  DAS.raf = requestAnimationFrame(dasStep);
}
// Dec 14 2026: phone queue drag reorder. The grips on the Up next rows were decoration; hold a grip (touch: 180 ms, so a swipe still
// scrolls) and drag the row. The list auto-scrolls near the edges (shared helper) and the drop is saved with /queue/move.
// Only Up next rows move (Now playing and Played stay put); a locked queue does not reorder.
// Dec 25 2026 (Trevor: "the visual grip where it moves with your hand like a grab and drag and it moves with your finger by lifting it",
// and "active sliding when it's in a new spot where everything slides"): the grabbed row lifts and follows the finger / pointer. The rows
// keep their places in the layout while dragging; the other Up next rows slide aside (transform) to open a gap where the lifted row would
// land, gliding on from wherever they are when the gap moves (same 220 ms slide as the zone cards). On release the lifted row settles into
// the gap, the DOM takes the new order and it is saved as before. Reduce motion: the rows still make room, without the glide.
// Rewrite the stored upcoming songs (from start to the end) into the order of original indices in desired, with as few /queue/move calls as needed.
async function saveUpOrder(start, desired) {
  const cur = []; for (let i = 0; i < desired.length; i++) cur.push(start + i);
  try {
    await api(zp('/queue/manual-order'), { method: 'POST', body: {} });
    for (let i = 0; i < desired.length; i++) {
      if (cur[i] === desired[i]) continue;
      const j = cur.indexOf(desired[i]); if (j < 0) break;
      await api(zp('/queue/move'), { method: 'POST', body: { from: start + j, to: start + i } });
      const [it] = cur.splice(j, 1); cur.splice(i, 0, it);
    }
  } catch (e) { toast(e.message || 'That did not work.', true); }
  setTimeout(refresh, 150);
}
function installQueueReorder() {
  let st = null;
  const upRows = () => [...root.querySelectorAll('.qr[data-qi]')].filter(r => +r.dataset.qi > (S.qIndex || 0));
  const reduce = () => document.documentElement.classList.contains('pm-reduce') || !!matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const zoom = () => (typeof abcZoom === 'function' ? abcZoom() : 1);
  const slideTo = (r, dy) => {   // dy: viewport px away from the row's layout place
    const want = dy ? 'translateY(' + (dy / zoom()) + 'px)' : '';
    if (r.style.transform === want) return;
    r.style.transition = reduce() ? 'none' : 'transform .22s cubic-bezier(.2,.8,.2,1)';
    r.style.transform = want;
  };
  const clearSlide = r => { r.style.transition = ''; r.style.transform = ''; };
  const place = () => {
    const s = st; if (!s || s.pending || s.settling) return;
    const z = zoom(), row = s.row;
    // the lifted row follows the finger, plus however far the list has scrolled since the grab
    const sc = s.sc ? s.sc.scrollTop : 0;
    const dyV = (s.y - s.y0) + (sc - s.sc0) * z;
    row.style.transform = 'translateY(' + (dyV / z) + 'px) scale(1.03)';
    // which gap the lifted row's middle is in, counted among the other rows' original places
    const mid = s.top0 + dyV + s.h / 2;
    const others = s.order0.filter(r => r !== row);
    let k = 0; for (const r of others) { if (mid > s.tops.get(r) + s.heights.get(r) / 2) k++; }
    s.k = k;
    // the other rows close up behind the dragged row and open a gap at k
    const from = s.order0.indexOf(row), pz = s.pitch * z;
    others.forEach((r, j) => {
      let shift = 0;
      if (k > from && j >= from && j < k) shift = -pz;        // dragged down: rows it passed move up
      else if (k < from && j >= k && j < from) shift = pz;   // dragged up: rows it passed move down
      slideTo(r, shift);
    });
    s.gapShift = (k - from) * s.pitch;   // CSS px: how far the dragged row's slot moved
  };
  const frame = () => { if (!st || st.pending || st.settling) return; place(); st.raf = requestAnimationFrame(frame); };
  const start = (row, e) => {
    const list = upRows();
    const tops = new Map(), heights = new Map();
    for (const r of list) { tops.set(r, r.getBoundingClientRect().top); heights.set(r, r.getBoundingClientRect().height); }
    const order0 = list.slice().sort((a, b) => tops.get(a) - tops.get(b));
    const idx = order0.indexOf(row);
    const nb = order0[idx + 1] || order0[idx - 1];
    const pitch = nb ? Math.abs(tops.get(nb) - tops.get(row)) / zoom() : row.getBoundingClientRect().height / zoom();
    const sc = dasScrollable(row.parentElement);
    st = { row, from: +row.dataset.qi, pid: e.pointerId, moved: false, list, order0, tops, heights, pitch, top0: tops.get(row), h: heights.get(row),
      y0: e.clientY, y: e.clientY, sc, sc0: sc ? sc.scrollTop : 0, k: idx, gapShift: 0, raf: 0, settling: false };
    row.classList.add('zdrag', 'qdrag-lift'); window.pmDragHold = true; try { row.setPointerCapture?.(e.pointerId); } catch { /* */ }
    row.style.transition = 'none'; row.style.transform = 'translateY(0) scale(1.03)';
    dragAutoScroll(sc, e.clientY);
    st.raf = requestAnimationFrame(frame);
  };
  root.addEventListener('pointerdown', e => {
    if (e.button > 0 || S.route !== 'queue') return;
    const h = e.target.closest('.qr[data-qi] .gr'); if (!h) return;
    const row = h.closest('.qr'); if (!row || +row.dataset.qi <= (S.qIndex || 0) || qLocked()) return;
    e.preventDefault(); e.stopPropagation();
    if (e.pointerType === 'touch') {
      const t = setTimeout(() => { if (st && st.pending === t) { st = null; start(row, e); try { navigator.vibrate?.(10); } catch { /* */ } } }, 180);
      st = { pending: t, x: e.clientX, y: e.clientY };
    } else start(row, e);
  }, true);
  root.addEventListener('pointermove', e => {
    if (!st) return;
    if (st.pending) { if (Math.hypot(e.clientX - st.x, e.clientY - st.y) > 10) { clearTimeout(st.pending); st = null; } return; }
    if (st.settling || (e.pointerId != null && st.pid != null && e.pointerId !== st.pid)) return;
    e.preventDefault(); st.moved = true; st.y = e.clientY; DAS.y = e.clientY;
    place();
  }, true);
  const cleanup = s => {
    cancelAnimationFrame(s.raf); dragAutoScrollStop(); window.pmDragHold = false;
    s.row.classList.remove('zdrag', 'qdrag-lift', 'qdrag-settle'); s.row.style.transform = ''; s.row.style.transition = '';
    for (const r of s.list) clearSlide(r);
  };
  const end = e => {
    if (!st) return;
    if (st.pending) { clearTimeout(st.pending); st = null; return; }
    if (st.settling) return;
    if (e && e.pointerId != null && st.pid != null && e.pointerId !== st.pid) return;
    const s = st; place();
    const row = s.row, from = s.from, moved = s.moved;
    // final order: the other rows in their original order, with the dragged row put into the gap
    const seq = s.order0.filter(r => r !== row); seq.splice(s.k, 0, row);
    const to = (S.qIndex || 0) + 1 + seq.indexOf(row);
    // Shuffle listed a later pick first: the visual slot is not the stored index. Save the order that was on screen instead.
    const curQi = S.qIndex || 0, pinNx = shuffleNextIndex(curQi, S.queue.length);
    const pinnedLater = !!S.now?.shuffle && pinNx > curQi;   // any shuffle pick after the current song can be pulled back to the top on redraw
    const visualChanged = moved && seq.some((r, i) => r !== s.order0[i]);
    const changed = pinnedLater ? visualChanged : (moved && to !== from && to >= 0);
    const finish = () => {
      cleanup(s);
      // put the rows into the new order before the transforms are gone, so nothing jumps
      if (changed) { const anchor = seq[seq.length - 1].nextElementSibling; for (const r of seq) row.parentElement.insertBefore(r, anchor); }
      st = null;
      if (changed && pinnedLater) {
        const start = curQi + 1, before = S.queue.slice(), desired = seq.map(r => +r.dataset.qi);
        const q = before.slice(); q.splice(start, desired.length, ...desired.map(i => before[i])); S.queue = q;   // optimistic: stored order becomes the dropped order
        if (S.now) S.now = { ...S.now, manualOrder: true };   // optimistic; the server hold is saved before the moves
        render();
        saveUpOrder(start, desired);
      } else if (changed) {
        const q = S.queue.slice(), [it] = q.splice(from, 1); q.splice(to, 0, it); S.queue = q;   // optimistic; the server's "queue" event confirms
        render(); act(zp('/queue/move'), { from, to });
      } else render();
    };
    if (reduce() || !moved) { finish(); return; }
    // settle: the lifted row glides from under the finger into its slot
    s.settling = true; cancelAnimationFrame(s.raf);
    const z = zoom(), sc = s.sc ? s.sc.scrollTop : 0;
    const dyV = (s.y - s.y0) + (sc - s.sc0) * z;
    const target = s.gapShift * z;
    row.classList.add('qdrag-settle');
    let done = false; const once = () => { if (done) return; done = true; finish(); };
    try {
      const a = row.animate([{ transform: 'translateY(' + (dyV / z) + 'px) scale(1.03)' }, { transform: 'translateY(' + (target / z) + 'px) scale(1)' }], { duration: 180, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' });
      a.onfinish = () => { try { a.cancel(); } catch { /* */ } once(); };
      setTimeout(once, 260);
    } catch { once(); }
  };
  root.addEventListener('pointerup', end, true); root.addEventListener('pointercancel', end, true);
}
function installZoneReorder() {
  let st = null;
  const cards = () => [...root.querySelectorAll('[data-zid]')].filter(e => e.offsetParent !== null || e.getClientRects().length);
  const start = (card, e) => {
    const list = cards(); st = { card, list, id: +card.dataset.zid, pid: e.pointerId, moved: false };
    card.classList.add('zdrag'); window.pmDragHold = true; try { card.setPointerCapture?.(e.pointerId); } catch { /* */ }
    dragAutoScroll(dasScrollable(card.parentElement), e.clientY);
  };
  root.addEventListener('pointerdown', e => {
    // Home edit mode handles (.zhd/.zgh) and, Dec 15 2026, the grip beside each zone name on Zones & speakers (.rm > .h > .gr).
    // This is a POINTER drag (no HTML5 drag events), so it can never reach the speaker drop targets (.rm / tray / Unassigned), which only
    // react to HTML5 drags of [data-dev] speaker rows; and a speaker drag never starts from this grip.
    if (e.button > 0) return;
    const h = (S.zoneEdit && e.target.closest('.zhd, .zgh')) || (S.route === 'zones' && e.target.closest('.rm > .h > .gr')); if (!h) return;
    const card = h.closest('[data-zid]'); if (!card) return;
    e.preventDefault(); e.stopPropagation();
    if (e.pointerType === 'touch') {   // touch: hold the handle briefly, so a normal swipe still scrolls
      const t = setTimeout(() => { if (pend === t) { pend = 0; start(card, e); try { navigator.vibrate?.(10); } catch { /* */ } } }, 180);
      var pend = t; st = { pending: t, x: e.clientX, y: e.clientY };
    } else start(card, e);
  }, true);
  root.addEventListener('pointermove', e => {
    if (!st) return;
    if (st.pending) { if (Math.hypot(e.clientX - st.x, e.clientY - st.y) > 10) { clearTimeout(st.pending); st = null; } return; }
    e.preventDefault(); st.moved = true; DAS.y = e.clientY; 
    // phone: one column, compare vertical centres; desktop grid: row by row, then left to right
    const others = st.list.filter(c => c !== st.card), grid = !isPhone();
    let before = null;
    for (const c of others) { const r = c.getBoundingClientRect();
      const above = e.clientY < r.top, inRow = e.clientY <= r.bottom;
      if (grid ? (above || (inRow && e.clientX < r.left + r.width / 2)) : e.clientY < r.top + r.height / 2) { before = c; break; } }
    const par = st.card.parentElement;
    const flipMove = fn => {   // 0.1.9: smooth slide (FLIP) instead of an instant snap
      const kids = [...par.children]; const first = new Map(kids.map(k => [k, k.getBoundingClientRect()]));
      fn();
      for (const k of kids) { if (k === st.card) continue; const a = first.get(k), b = k.getBoundingClientRect(); const dx = a.left - b.left, dy = a.top - b.top;
        if ((dx || dy) && k.animate) { try { k.animate([{ transform: 'translate(' + dx + 'px,' + dy + 'px)' }, { transform: 'none' }], { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' }); } catch { /* */ } } }
    };
    if (before) { if (st.card.nextElementSibling !== before && before.parentElement === par) flipMove(() => before.before(st.card)); }
    else { const last = others[others.length - 1]; if (last && last.nextElementSibling !== st.card && last.parentElement === par) flipMove(() => last.after(st.card)); }
  }, true);
  const end = () => {
    if (!st) return;
    if (st.pending) { clearTimeout(st.pending); st = null; return; }
    const card = st.card; card.classList.remove('zdrag'); dragAutoScrollStop(); window.pmDragHold = false;
    const ids = [...card.parentElement.querySelectorAll('[data-zid]')].map(c => +c.dataset.zid); const moved = st.moved; st = null;
    if (moved && ids.join() !== S.groups.map(g => g.id).join()) saveZoneOrder(ids); else render();
  };
  root.addEventListener('pointerup', end, true); root.addEventListener('pointercancel', end, true);
}

// Dec 14 2026 (Trevor): the Source chips are independent toggles (Local only, Remote only, both). With both on, browse and search show one
// merged list: remote items stream in after the local ones (the remote loads never block the local render), duplicates are folded into one
// item badged "Local + Remote", and every item carries a small source badge. Sorting applies across the merged list.
const SRC_KEY = 'wwp.libSources';
function srcSel() {
  if (!S.libSrc) { try { const v = JSON.parse(localStorage.getItem(SRC_KEY) || 'null'); S.libSrc = v && (v.local || v.remote) ? { local: !!v.local, remote: !!v.remote } : { local: S.libSource !== 'remote', remote: S.libSource === 'remote' }; } catch { S.libSrc = { local: true, remote: false }; } }
  return S.libSrc;
}
const srcBoth = () => { const s = srcSel(); return s.local && s.remote; };
const srcRemoteOnly = () => { const s = srcSel(); return s.remote && !s.local; };
const srcLocalOnly = () => { const s = srcSel(); return s.local && !s.remote; };
// Dec 20 2026 (Trevor: search still searched remote libraries when Remote was unchecked in the Source picker): both search boxes
// asked every saved remote library no matter what the Source chips said. A search now only asks the checked sources: remote
// libraries only while Remote is on, and only the remote library picked in the Remote browse picker (RM.sid) when one is picked.
const searchRemoteList = list => !srcSel().remote ? [] : (list || []).filter(s => RM.sid === 'all' || String(s.id) === String(RM.sid) || !(list || []).some(x => String(x.id) === String(RM.sid)));
const searchServers = signal => !srcSel().remote ? Promise.resolve([]) : (RM.servers ? Promise.resolve(RM.servers) : fetchJson('/remote/servers', signal ? { signal, timeout: 5000 } : { timeout: 5000 }).then(r => (RM.servers = r?.servers || []))).then(searchRemoteList);
const normK = x => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/^(the|a|an)\s+/, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const albKey = a => normK(a.album) + '|' + normK(a.albumArtist || a.artist);
const artKeyN = n => normK(n);
const trkKey = t => normK(t.title || t.name) + '|' + normK(t.artist);
const srcBadge = k => k === 'both' ? '<i class="srcb both" title="On this server and the remote library">Local + Remote</i>' : k === 'remote' ? '<i class="srcb rm" title="Remote library">Remote</i>' : '<i class="srcb" title="This server">Local</i>';
function withBadge(html, k) {   // put the badge at the end of the tile's caption line (or the row's first cell text)
  const b = srcBadge(k);
  if (/<\/span><\/div>$/.test(html) || /<\/span>$/.test(html)) return html.replace(/<\/span>(<\/div>)?$/, b + '</span>$1');
  return html;
}
// remote browse rows for a kind, loaded in the background (rmLoad renders when they arrive)
function rmBrowseRows(kind) {
  if (!RM.servers) { rmServers(); return null; }
  if (!RM.servers.length) return [];
  const key = kind + ':' + RM.sid;
  if (!RM.data[key]) { rmLoad(key, rmTargets().map(s => [s.id, '/remote/' + encodeURIComponent(s.id) + (kind === 'artists' ? '/artists' : '/albums?size=500&type=' + (kind === 'recent' ? 'newest' : 'alphabeticalByName')), s.label])); return null; }
  return RM.data[key];
}
function rmTileAlbum(a, multi, badge) {
  return '<div class="al rmal" role="button" tabindex="0" data-act="rmalbum" data-sid="' + esc(a._sid) + '" data-v="' + esc(a.id) + '" data-n="' + esc(a.album) + '" data-artist="' + esc(a.artist || '') + '" data-album="' + esc(a.album) + '"><div class="art' + (a.artUrl ? '' : ' noart') + '" data-gk="album" data-gn="' + esc(a.album) + '" data-ga="' + esc(a.artist || '') + '" style="--cover:' + rmArt(a.artUrl) + '"><div class="ov"><div class="tinyp" role="button" tabindex="0" aria-label="Play" data-act="rmplayalbum" data-sid="' + esc(a._sid) + '" data-v="' + esc(a.id) + '">' + I('play') + '</div></div></div><b>' + esc(a.album) + '</b>' + albSub(a.artist, a.year, a.tracks, (multi && a._label ? ' · ' + esc(a._label) : '') + (badge ? srcBadge('remote') : '')) + '</div>';
}
function rmTileArtist(a, badge) {
  return '<div class="lb5t rmart" role="button" tabindex="0" data-act="rmartist" data-sid="' + esc(a._sid) + '" data-v="' + esc(a.id) + '" data-n="' + esc(a.name) + '" data-artist="' + esc(a.name) + '"><div class="art" data-gk="artist" data-gn="' + esc(a.name) + '" style="--cover:' + rmArt(a.artUrl) + ';border-radius:50%"></div><b>' + esc(a.name) + '</b><span>' + (a.albums || 0) + ' albums' + (badge ? srcBadge('remote') : '') + '</span></div>';
}
// merged browse body for the Artists / Albums / Recently added pills
function mergedBody() {
  const p = S.libPill;
  if (!['artists', 'albums', 'recent'].includes(p) || (p === 'albums' && S.l5?.filter)) return lib5.body();
  const multi = (RM.servers?.length || 0) > 1, list = lib5.view() === 'list';
  const kind = p === 'artists' ? 'artists' : p === 'recent' ? 'recent' : 'albums';
  const rm = rmBrowseRows(kind);
  const wait = rm === null ? '<div class="dim srcwait">Loading remote libraries…</div>' : '';
  if (p === 'artists') {
    const loc = (S.l5.data.artists || null); if (!loc) return lib5.body() + wait;
    const map = new Map();
    loc.forEach(x => map.set(artKeyN(x.name), { ...x, _src: 'local' }));
    (rm || []).forEach(x => { const k = artKeyN(x.name), e = map.get(k); if (e) { e._src = e._src === 'local' ? 'both' : e._src; e._rm = e._rm || x; } else map.set(k, { ...x, _src: 'remote' }); });
    const rows = lib5.sorted('artists', [...map.values()]);
    if (!rows.length) return wait + '<div class="empty">Nothing here yet.</div>';
    if (list) return wait + '<table class="lb5tbl"><tr><th></th><th>Artist</th><th>Albums</th><th>Source</th></tr>' + rows.map(x => '<tr class="lb5r' + (x._src === 'remote' ? ' rmart' : '') + '"' + (x._src === 'remote' ? ' role="button" tabindex="0" data-act="rmartist" data-sid="' + esc(x._sid) + '" data-v="' + esc(x.id) + '" data-n="' + esc(x.name) + '"' : ' data-lb5="open" data-k="artist" data-v="' + esc(x.name) + '"') + '><td><span class="lb5th rd" data-gk="artist" data-gn="' + esc(x.name) + '" style="--cover:' + (x._src === 'remote' ? rmArt(x.artUrl) : artistTileCss(x.name, artTrack(x.artTrackId))) + '"></span></td><td><b>' + esc(x.name) + '</b></td><td>' + (x.albums ?? '') + '</td><td>' + srcBadge(x._src) + '</td></tr>').join('') + '</table>';
    return wait + '<div class="agrid lb5g rd">' + rows.map(x => x._src === 'remote' ? rmTileArtist(x, true) : withBadge('<div class="lb5t" role="button" tabindex="0" data-lb5="open" data-k="artist" data-v="' + esc(x.name) + '" data-artist="' + esc(x.name) + '"><div class="art" data-gk="artist" data-gn="' + esc(x.name) + '" style="--cover:' + artistTileCss(x.name, artTrack(([...(x.artTrackIds || []), x.artTrackId].filter(Boolean)[0]) || null)) + '"><div class="ov"><div class="tinyp" role="button" tabindex="0" aria-label="Play" data-lb5="play" data-k="artist" data-v="' + esc(x.name) + '">' + I('play') + '</div></div></div><b>' + esc(x.name) + '</b><span>' + (x.albums || 0) + ' album' + (x.albums === 1 ? '' : 's') + '</span></div>', x._src)).join('') + '</div>';
  }
  let loc;
  if (p === 'recent') { loc = S.l5.data.recent; if (!loc) return lib5.body() + wait; } else loc = S.albums || [];
  const map = new Map();
  loc.forEach(a => map.set(albKey(a), { ...a, _src: 'local' }));
  (rm || []).forEach(a => { const k = albKey(a), e = map.get(k); if (e) e._src = 'both'; else map.set(k, { ...a, _src: 'remote' }); });
  const rows = lib5.sorted('albums', [...map.values()]);
  if (!rows.length) return wait + '<div class="empty">No albums yet.</div>';
  if (list) return wait + '<table class="lb5tbl"><tr><th></th><th>Album</th><th>Artist</th><th>Year</th><th>Songs</th><th>Source</th></tr>' + rows.map(a => '<tr class="lb5r' + (a._src === 'remote' ? ' rmal' : '') + '" data-artist="' + esc(a.artist || '') + '" data-album="' + esc(a.album) + '"' + (a._src === 'remote' ? ' role="button" tabindex="0" data-act="rmalbum" data-sid="' + esc(a._sid) + '" data-v="' + esc(a.id) + '" data-n="' + esc(a.album) + '"' : '') + '><td><span class="lb5th" data-gk="album" data-gn="' + esc(a.album) + '" data-ga="' + esc(a.artist || '') + '" style="--cover:' + (a._src === 'remote' ? rmArt(a.artUrl) : albumArt(a)) + '"></span></td><td><b>' + esc(a.album) + '</b></td><td>' + esc(a.artist || '') + (a.tracks != null ? '<span class="phn"> · ' + songsLabel(a.tracks) + '</span>' : '') + '</td><td>' + (a.year || '') + '</td><td class="sgn">' + (a.tracks ?? '') + '</td><td>' + srcBadge(a._src) + '</td></tr>').join('') + '</table>';
  return wait + '<div class="agrid">' + rows.map(a => a._src === 'remote' ? rmTileAlbum(a, multi, true) : withBadge(albumTile(a), a._src)).join('') + '</div>';
}
// Merged search results (both sources on): remote albums / artists / songs fold into the local sections, de-duplicated by name (+ artist),
// each item badged. Remote rows stream in as each library answers; until then the local results show.
function mergedSearchBody(f) {
  const d = f.data || {}, ql = lc(f.q), loc = f.local || {};
  const tracks = d.tracks || d.songs || [], albums = f.data ? (d.albums || []) : (loc.albums || []), artists = f.data ? (d.artists || []) : (loc.artists || []);
  const rems = Object.entries(f.remote || {});
  const rAlb = [], rArt = [], rTrk = [];
  for (const [sid, r] of rems) { if (r.busy || r.err) continue; (r.albums || []).forEach(x => rAlb.push({ ...x, _sid: sid, _label: r.label })); (r.artists || []).forEach(x => rArt.push({ ...(typeof x === 'string' ? { name: x } : x), _sid: sid })); (r.tracks || []).forEach((x, i) => rTrk.push({ ...x, _sid: sid, _i: i })); }
  const coll = new Intl.Collator('en-US', { sensitivity: 'base', numeric: true });
  const am = new Map(); albums.forEach(a => am.set(albKey(a), { ...a, _src: 'local' })); rAlb.forEach(a => { const k = albKey(a), e = am.get(k); if (e) e._src = 'both'; else am.set(k, { ...a, _src: 'remote' }); });
  const M_alb = [...am.values()].sort((a, b) => coll.compare(a.album || '', b.album || ''));
  const nm = new Map(); artists.forEach(x => { const n = x.name || x.artist || x; nm.set(artKeyN(n), { ...(typeof x === 'string' ? { name: x } : x), name: n, _src: 'local' }); });
  rArt.forEach(x => { const k = artKeyN(x.name), e = nm.get(k); if (e) e._src = 'both'; else nm.set(k, { ...x, _src: 'remote' }); });
  const M_art = [...nm.values()].sort((a, b) => coll.compare(a.name || '', b.name || ''));
  const tm = new Map(); tracks.forEach(t => tm.set(trkKey(t), { ...t, _src: 'local' })); rTrk.forEach(t => { const k = trkKey(t), e = tm.get(k); if (e) e._src = 'both'; else tm.set(k, { ...t, _src: 'remote' }); });
  const M_trk = [...tm.values()].sort((a, b) => coll.compare(a.title || a.name || '', b.title || b.name || ''));
  const pls = (d.playlists && d.playlists.length ? d.playlists : S.playlists.filter(p => lc(p.name).includes(ql)));
  const rad = (d.radio && d.radio.length ? d.radio : S.radio.filter(p => lc(p.name).includes(ql)));
  const list = lib5.view() === 'list', ph = isPhone(), multi = rems.length > 1;
  const busyR = rems.some(([, r]) => r.busy);
  const count = M_trk.length + M_alb.length + M_art.length + pls.length + rad.length;
  let h = '<div class="srq"><span class="chip teal srqchip" role="button" tabindex="0" data-act="srclear" title="Clear search">' + I('search', 13) + 'Search: “' + esc(f.q) + '” ' + I('x', 13) + '</span>' +
    '<span class="dim">' + (f.busy && !f.data ? 'searching…' : count + (count === 1 ? ' result' : ' results') + (f.busy || busyR ? ' · loading more…' : '')) + '</span></div>';
  if (f.err) h += '<div class="srerr">' + esc(f.err) + ' <span class="btn sm" role="button" tabindex="0" data-act="srretry">Retry</span></div>';
  for (const [sid, r] of rems) {
    if (r.busy) h += '<div class="srbusy">Searching ' + esc(r.label) + '…</div>';
    else if (r.err) h += '<div class="srerr">' + esc(r.label) + ' did not answer (' + esc(r.err) + '). Your local results are complete. <span class="btn sm" role="button" tabindex="0" data-act="rmretry" data-sid="' + esc(sid) + '">Retry</span></div>';
  }
  if (M_art.length) h += '<div class="sh"><h3>Artists <span class="dim">' + M_art.length + '</span></h3></div>' + (list || ph
    ? '<div class="lb5list">' + M_art.map(x => '<div class="lb5row' + (x._src === 'remote' ? ' rmart' : '') + '" role="button" tabindex="0" ' + (x._src === 'remote' ? 'data-act="rmartist" data-sid="' + esc(x._sid) + '" data-v="' + esc(x.id) + '" data-n="' + esc(x.name) + '"' : 'data-srart="' + esc(x.name) + '"') + '><b>' + esc(x.name) + '</b><small>' + (x.albums != null ? x.albums + ' album' + (x.albums === 1 ? '' : 's') : '') + srcBadge(x._src) + '</small></div>').join('') + '</div>'
    : '<div class="agrid lb5g rd">' + M_art.map(x => x._src === 'remote' ? rmTileArtist(x, true) : withBadge('<div class="lb5t" role="button" tabindex="0" data-srart="' + esc(x.name) + '"><div class="art" data-gk="artist" data-gn="' + esc(x.name) + '" style="--cover:' + artistTileCss(x.name, srArtistArt(x, x.name)) + '"></div><b>' + esc(x.name) + '</b><span>' + (x.albums != null ? x.albums + ' album' + (x.albums === 1 ? '' : 's') : 'Artist') + '</span></div>', x._src)).join('') + '</div>');
  if (M_alb.length) h += '<div class="sh"><h3>Albums <span class="dim">' + M_alb.length + '</span></h3></div>' + (list
    ? '<table class="lb5tbl"><tr><th></th><th>Album</th><th>Artist</th><th>Year</th><th>Songs</th><th>Source</th></tr>' + M_alb.map(a => '<tr class="lb5r' + (a._src === 'remote' ? ' rmal' : '') + '" data-artist="' + esc(a.artist || '') + '" data-album="' + esc(a.album) + '"' + (a._src === 'remote' ? ' role="button" tabindex="0" data-act="rmalbum" data-sid="' + esc(a._sid) + '" data-v="' + esc(a.id) + '" data-n="' + esc(a.album) + '"' : '') + '><td><span class="lb5th" data-gk="album" data-gn="' + esc(a.album) + '" data-ga="' + esc(a.artist || '') + '" style="--cover:' + (a._src === 'remote' ? rmArt(a.artUrl) : albumArt(a)) + '"></span></td><td><b>' + esc(a.album) + '</b></td><td>' + esc(a.artist || '') + (a.tracks != null ? '<span class="phn"> · ' + songsLabel(a.tracks) + '</span>' : '') + '</td><td>' + (a.year || '') + '</td><td class="sgn">' + (a.tracks ?? '') + '</td><td>' + srcBadge(a._src) + '</td></tr>').join('') + '</table>'
    : '<div class="agrid">' + M_alb.map(a => a._src === 'remote' ? rmTileAlbum(a, multi, true) : withBadge(albumTile(a), a._src)).join('') + '</div>');
  if (M_trk.length) h += '<div class="sh"><h3>Songs <span class="dim">' + M_trk.length + '</span></h3></div>' + (ph
    ? '<div class="srqlist">' + M_trk.map(t => t._src === 'remote' ? '<div class="srqrow" role="button" tabindex="0" data-act="rmsrplay" data-sid="' + esc(t._sid) + '" data-i="' + t._i + '"><div class="grow"><b>' + esc(t.title || '') + '</b><small>' + esc([t.artist, t.album].filter(Boolean).join(' · ')) + srcBadge('remote') + '</small></div>' + I('play', 14) + '</div>' : '<div class="srqrow lb5r" data-lb5="track" data-v="' + t.id + '"><div class="grow"><b>' + esc(t.title || t.name || '') + '</b><small>' + esc([t.artist, t.album].filter(Boolean).join(' · ')) + srcBadge(t._src) + '</small></div><span class="ibtn sm" role="button" tabindex="0" aria-label="Play" data-act="srplay" data-v="' + t.id + '">' + I('play', 14) + '</span></div>').join('') + '</div>'
    : '<table class="lb5t lb5tbl srqt"><tbody>' + M_trk.map((t, i) => t._src === 'remote' ? '<tr class="lb5r" role="button" tabindex="0" data-act="rmsrplay" data-sid="' + esc(t._sid) + '" data-i="' + t._i + '"><td>' + (i + 1) + '</td><td><b>' + esc(t.title || '') + '</b></td><td>' + esc(t.artist || '') + '</td><td>' + esc(t.album || '') + '</td><td class="lb5a">' + srcBadge('remote') + '</td></tr>' : '<tr class="lb5r" data-lb5="track" data-v="' + t.id + '"><td>' + (i + 1) + '</td><td><b>' + esc(t.title || t.name || '') + '</b></td><td>' + esc(t.artist || '') + '</td><td>' + esc(t.album || '') + '</td><td class="lb5a">' + srcBadge(t._src) + '<span class="ibtn sm" role="button" tabindex="0" aria-label="Play" data-act="srplay" data-v="' + t.id + '">' + I('play', 14) + '</span></td></tr>').join('') + '</tbody></table>');
  if (pls.length) h += '<div class="sh"><h3>Playlists <span class="dim">' + pls.length + '</span></h3></div><div class="agrid">' + pls.map(p => '<div class="al" data-pl="' + p.id + '"><div class="art' + (p.artTrackId ? '' : ' noart') + '" data-gk="album" data-gn="' + esc(p.name) + '" style="--cover:' + artTrack(p.artTrackId) + '"></div><b>' + esc(p.name) + '</b><span>Playlist</span></div>').join('') + '</div>';
  if (rad.length) h += '<div class="sh"><h3>Radio <span class="dim">' + rad.length + '</span></h3></div><div class="agrid">' + rad.map(r => '<div class="al stn" data-act="playradio" data-id="' + r.id + '" title="' + stTip(r) + '"><div class="art noart srar"><span>' + esc(initials(r.name)) + '</span>' + stLogo(r) + '</div><b>' + esc(r.name) + '</b><span>Station</span></div>').join('') + '</div>';
  if (!f.busy && !f.err && !count && !busyR) h += '<div class="empty">No matches for “' + esc(f.q) + '”.</div>';
  return h;
}
// Remote only: just the remote libraries' results (same remote sections as before, with their status and Retry).
function remoteOnlySearchBody(f) {
  let h = '<div class="srq"><span class="chip teal srqchip" role="button" tabindex="0" data-act="srclear" title="Clear search">' + I('search', 13) + 'Search: “' + esc(f.q) + '” ' + I('x', 13) + '</span></div>';
  const rems = Object.entries(f.remote || {});
  if (!rems.length) h += '<div class="srbusy">' + (RM.servers && !RM.servers.length ? 'No remote library is saved.' : 'Searching remote libraries…') + '</div>';
  for (const [sid, r] of rems) {
    h += '<div class="sh"><h3>Remote · ' + esc(r.label) + (r.busy || r.err ? '' : ' <span class="dim">' + ((r.albums?.length || 0) + (r.tracks?.length || 0)) + '</span>') + '</h3></div>';
    if (r.busy) h += '<div class="srbusy">Searching ' + esc(r.label) + '…</div>';
    else if (r.err) h += '<div class="srerr">' + esc(r.label) + ' did not answer (' + esc(r.err) + '). <span class="btn sm" role="button" tabindex="0" data-act="rmretry" data-sid="' + esc(sid) + '">Retry</span></div>';
    else if (!(r.albums?.length || r.tracks?.length)) h += '<div class="srbusy">Nothing found there.</div>';
    else h += (r.albums?.length ? rmAlbumGrid(r.albums, rems.length > 1) : '') + (r.tracks?.length ? '<div class="srqlist">' + r.tracks.map((t, i) => '<div class="srqrow" role="button" tabindex="0" data-act="rmsrplay" data-sid="' + esc(sid) + '" data-i="' + i + '"><div class="grow"><b>' + esc(t.title || '') + '</b><small>' + esc([t.artist, t.album].filter(Boolean).join(' · ')) + ' · Remote</small></div>' + I('play', 14) + '</div>').join('') + '</div>' : '');
  }
  return h;
}



// Phase 2: live range slider & mouse-wheel handlers for Queue volume, Zone volume (Volume Lock), and per-speaker volume
const clampCap = (el, v) => el.dataset.cap != null ? Math.min(v, +el.dataset.cap) : v;
document.addEventListener('change', async ev => {
  const el = ev.target?.closest?.('input.pm-rng[data-act]');
  if (!el) return;
  const actName = el.dataset.act, val = clampCap(el, Math.max(0, Math.min(100, Math.round(+el.value || 0))));
  if (String(val) !== el.value) el.value = String(val);
  if (el.dataset.cap != null && +el.value > +el.dataset.cap) el.value = String(+el.dataset.cap);
  if (actName === 'spkvol') {
    await api('/zones/' + el.dataset.did, { method: 'PATCH', body: { volume: val } }).catch(e => toast(e.message, true));
    refresh();
  } else if (actName === 'zvolv2') {
    await api('/groups/' + el.dataset.zid + '/volume-lock-level', { method: 'POST', body: { level: val } }).catch(e => toast(e.message, true));
    refresh();
  } else if (actName === 'qvol') {
    await api('/queues/' + encodeURIComponent(el.dataset.qid) + '/volume', { method: 'POST', body: { level: val } }).catch(e => toast(e.message, true));
    refresh();
  }
});
document.addEventListener('input', ev => {
  const el = ev.target?.closest?.('input.pm-rng[data-act]');
  if (!el) return;
  const val = clampCap(el, Math.max(0, Math.min(100, Math.round(+el.value || 0))));
  if (String(val) !== el.value) el.value = String(val);
  if (el.dataset.cap != null && +el.value > +el.dataset.cap) el.value = String(+el.dataset.cap);
  const host = el.closest('.sl-ft') || el.closest('.vcap-wrap') || el;
  const pct = host.parentElement?.querySelector('.chk-pct')
    || host.closest('.spg-card')?.querySelector('.chk-pct');   // HWMP-126: desktop Speakers cards keep the % in the right-hand control column
  if (pct) pct.textContent = el.value + (pct.textContent.includes('%') ? '%' : '');
});
document.addEventListener('wheel', ev => {
  const el = ev.target?.closest?.('input.pm-rng.spk-wheel');
  if (!el) return;
  ev.preventDefault();
  const next = clampCap(el, Math.max(0, Math.min(100, Math.round((+el.value || 0) + (ev.deltaY < 0 ? 2 : -2)))));
  el.value = String(next);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  clearTimeout(el.__wt);
  el.__wt = setTimeout(() => el.dispatchEvent(new Event('change', { bubbles: true })), 120);
}, { passive: false });

// HWMP-104 (Trevor, Dec 20 2026): - / + buttons and mouse-wheel fine-tuning for the custom (div) volume sliders and the seek bar.
// Volume changes go through the same paint / hold / send path as a drag (VSL), so caps and the Volume Lock behave the same.
function vslNudge(el, delta) {
  if ((el.dataset.act === 'gcap' || el.dataset.act === 'dcap') && role() !== 'admin') return;
  const key = vslKey(el), t = el.matches('.track') ? el : el.querySelector('.track'); if (!t) return;
  const h = vslHeld(key);
  let cur = h ? h.value : Math.round(parseFloat(t.querySelector(':scope > i')?.style.width) || 0);
  let v = Math.max(0, Math.min(100, cur + delta));
  if (el.dataset.act === 'gcap' || el.dataset.act === 'dcap') v = Math.max(10, v);
  if (el.dataset.act === 'gvol') { const g = S.groups.find(x => String(x.id) === String(el.dataset.id)); if (g) v = Math.min(v, zoneCeil(g)); }
  if (el.dataset.act === 'svol') { const d = S.devices.find(x => String(x.id) === String(el.dataset.id)), g = S.groups.find(x => String(x.id) === String(el.dataset.g)); if (d) v = Math.min(v, spkCeil(d, g)); }
  if (v === cur) return;
  VSL.hold.set(key, { value: v, dragging: false, until: performance.now() + 1200 });
  vslApply(key, v); vslPaint(key, v);
  const d = { key, value: v };
  Promise.resolve(vslSend(d, true)).then(() => setTimeout(() => refresh(), 1300));
}
const seekNudgeTimers = new WeakMap();
function seekNudge(el, dir) {
  const n = S.now; if (!n?.durationMs || liveNow(n)) return;   // radio / receiver: not seekable
  const step = Math.max(5000, n.durationMs * 0.02);
  const base = seekNudgeTimers.has(el) ? seekNudgeTimers.get(el).pos : livePos();
  const pos = Math.max(0, Math.min(n.durationMs - 500, base + dir * step));
  const pct = pos / n.durationMs * 100, i = el.querySelector('i'), b = el.querySelector('b');
  if (i) i.style.width = pct + '%'; if (b) b.style.left = pct + '%';
  S.pos = pos; S.posAt = performance.now();
  const prev = seekNudgeTimers.get(el); if (prev) clearTimeout(prev.t);
  seekNudgeTimers.set(el, { pos, t: setTimeout(() => { seekNudgeTimers.delete(el); act(tzp('/stream/seek'), { ms: Math.round(pos) }); }, 350) });
}
installSliders5({ nudgeTrack: (el, delta) => vslNudge(el, delta), seekBy: seekNudge });
installSelect5();   // HWMP-133
// HWMP-155 (Trevor, Dec 23 2026): zone ••• menu as a short sheet (phone) / popover (PC): Send all to queue, Hold to talk, Calibrate,
// Zone settings, Add speaker to <zone>. Rename and Delete zone moved into Zone settings; the long inline speaker list became its own list.
const zmCloseAll = () => document.querySelectorAll('.pm-pop, .pm-sheet').forEach(p => p.remove());
function zmShell(cls, html, at) {
  zmCloseAll();
  let host, card;
  if (isPhone()) {
    host = document.createElement('div'); host.className = 'pm-sheet ' + cls;
    host.innerHTML = '<div class="pm-sheet-bg"></div><div class="glass pm-pop pm-sheet-c"><div class="pm-sheet-grip"></div>' + html + '</div>';
    document.body.append(host); card = host.querySelector('.pm-sheet-c');
    host.querySelector('.pm-sheet-bg').onclick = () => host.remove();
  } else {
    host = document.createElement('div'); host.className = 'glass pm-pop ' + cls; host.innerHTML = html;
    document.body.append(host); card = host;
    const w = host.offsetWidth, h = host.offsetHeight;
    host.style.left = Math.max(8, Math.min(innerWidth - w - 8, at.x - w)) + 'px';
    host.style.top = Math.max(8, Math.min(innerHeight - h - 8, at.y)) + 'px';
    setTimeout(() => document.addEventListener('pointerdown', function off(e) { if (!host.contains(e.target)) { host.remove(); document.removeEventListener('pointerdown', off, true); } }, true));
  }
  host.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); host.remove(); } });
  return { host, card };
}
const zmZoneQueueName = zg => { const z = (S.qstate?.zones || []).find(x => x.id === zg.id) || {}; return z.queueName || (z.queueId ? ((S.qstate?.queues || []).find(q => String(q.id) === String(z.queueId))?.name || 'Queue') : ''); };
function openZoneMenu(zid, btn) {
  const zg = S.groups.find(x => String(x.id) === String(zid)); if (!zg) return;
  const r = btn.getBoundingClientRect(), at = { x: r.right, y: r.bottom + 6, left: r.left, bottom: r.bottom + 6 };
  const n = (zg.deviceIds || []).length, qn = zmZoneQueueName(zg);
  const right = '<span class="pk-end">' + I('right', 15) + '</span>';
  const html = '<div class="zm-zh"><span class="zm-ic">' + I('rooms', isPhone() ? 22 : 20) + '</span><div class="zm-zt"><b>' + esc(zg.name) + '</b><small>Zone · ' + n + ' device' + (n === 1 ? '' : 's') + (qn ? ' · ' + esc(qn) : '') + '</small></div></div>' +
    '<div class="zm-r" role="button" tabindex="0" data-zm="sendq">' + I('queue') + '<span>Send all to queue</span>' + (qn ? '<span class="zm-val">' + esc(qn) + '</span>' : '') + right + '</div>' +
    (canTalk() ? '<div class="zm-r" role="button" tabindex="0" data-zm="talk" data-target="' + zg.id + '">' + I('mic') + '<span>' + (isPhone() ? 'Press to talk' : 'Hold to talk') + '</span></div>' : '') +
    '<div class="zm-r" role="button" tabindex="0" data-zm="cal">' + I('sliders') + '<span>Calibrate</span>' + right + '</div>' +
    '<div class="zm-r" role="button" tabindex="0" data-zm="settings">' + I('system') + '<span>Zone settings</span><span class="zm-val">Name, queue, lock</span>' + right + '</div>' +
    '<div class="zm-r" role="button" tabindex="0" data-zm="addspk">' + I('plus') + '<span>Add speaker to ' + esc(zg.name) + '</span>' + right + '</div>' +
    (() => { const zi = S.groups.findIndex(x => x.id === zg.id); if (zi < 0 || S.groups.length < 2) return '';
      return '<hr>' +
        (zi > 0 ? '<div class="zm-r" role="button" tabindex="0" data-zm="moveup">' + I('up') + '<span>Move up</span></div>' : '') +
        (zi < S.groups.length - 1 ? '<div class="zm-r" role="button" tabindex="0" data-zm="movedown">' + I('down') + '<span>Move down</span></div>' : ''); })();
  const { host, card } = zmShell('zm-menu', html, at);
  const trig = (sel, fn) => { const el = card.querySelector(sel); if (el) el.onclick = fn; };
  trig('[data-zm=sendq]', () => { host.remove(); openZoneQueuePicker(zg.id, at); });
  trig('[data-zm=cal]', () => { host.remove(); cal5.open(zg, at); });
  trig('[data-zm=settings]', () => { host.remove(); openZoneSettings(zg.id, at); });
  trig('[data-zm=addspk]', () => { host.remove(); openZoneAddSpeaker(zg.id, at); });
  const reorderZone = dir => { host.remove(); if (role() !== 'admin') return needAdmin(at, 'Only an administrator can reorder zones.', () => moveZone(zg.id, dir)); moveZone(zg.id, dir); };
  trig('[data-zm=moveup]', () => reorderZone(-1));
  trig('[data-zm=movedown]', () => reorderZone(1));
  // Hold to talk: the announce engine listens on #app, and this menu lives on <body>, so drive it from here.
  const tk = card.querySelector('[data-zm=talk]');
  if (tk) {
    tk.addEventListener('pointerdown', e => { if (e.pointerType === 'touch') return; e.preventDefault(); talkBegin(tk.dataset.target, tk, false); });
    tk.addEventListener('click', e => { if (annPointer === 'touch') { e.preventDefault(); talkBegin(tk.dataset.target, tk, true); } });
  }
}
function openZoneQueuePicker(zid, at) {
  const b = document.createElement('button'); b.dataset.act = 'zpickqueue'; b.dataset.zid = zid;
  b.getBoundingClientRect = () => ({ left: at.left ?? at.x, bottom: at.bottom ?? at.y, right: at.x, top: at.y, width: 0, height: 0 });
  onClick({ target: b, stopPropagation() {}, preventDefault() {} });
}
function openZoneAddSpeaker(zid, at) {
  const zg = S.groups.find(x => String(x.id) === String(zid)); if (!zg) return;
  const inZone = new Set(S.groups.flatMap(g => g.deviceIds || []));
  const unas = S.devices.filter(d => !inZone.has(d.id));
  const html = '<div class="zm-zh"><span class="zm-ic">' + I('plus', isPhone() ? 22 : 20) + '</span><div class="zm-zt"><b>Add speaker</b><small>To ' + esc(zg.name) + ' · speakers not in a zone</small></div></div>' +
    (unas.length ? unas.map(d => '<div class="zm-r" role="button" tabindex="0" data-add="' + d.id + '">' + I('speaker') + '<span class="zm-nm">' + esc(d.name) + '</span><span class="zm-val">Ungrouped</span>' + I('plus', 15) + '</div>').join('')
      : '<div class="zm-none">Every speaker is already in a zone.</div>') +
    '<hr><div class="zm-r" role="button" tabindex="0" data-addnew>' + I('plus') + '<span>Add a device…</span></div>';
  const { host, card } = zmShell('zm-menu zm-add', html, at);
  card.querySelectorAll('[data-add]').forEach(el => el.onclick = async () => { host.remove(); await moveSpeaker(el.dataset.add, zg.id); });
  card.querySelector('[data-addnew]').onclick = () => { host.remove(); addSpeakerPanel(at); };
}

function zoneSettingsHtml(zg) {
  const z = (S.qstate?.zones || []).find(x => x.id === zg.id) || {}, qn = zmZoneQueueName(zg), zLock = !!z.zoneLock;
  const n = (zg.deviceIds || []).length;
  return '<div class="pm-pn-h"><b>Zone settings</b><button type="button" class="pm-pn-x" aria-label="Close">✕</button></div>' +
    '<div class="zs-name"><span class="zm-ic">' + I('rooms', 18) + '</span><div class="zm-zt"><b>' + esc(zg.name) + '</b><small>Zone · ' + n + ' device' + (n === 1 ? '' : 's') + '</small></div>' +
    '<button type="button" class="ibtn sm zs-ren" data-zs="rename" title="Rename zone" aria-label="Rename zone">' + I('pencil', 14) + '</button></div>' +
    '<div class="eyebrow zs-lb">Playing queue</div>' +
    '<button type="button" class="zd-qpick zs-qp" data-zs="queue"><span class="zd-qp-l">' + (qn ? '<i class="sdot"></i>' : '') + '<span>' + esc(qn || 'Not playing') + '</span></span>' + I('down', 14) + '</button>' +
    '<div class="zd-tgl zs-lock"><div><b>Zone Lock</b><small>Other queues can’t take these speakers while locked</small></div><span class="sw' + (zLock ? ' on' : '') + '" role="switch" aria-checked="' + zLock + '" data-zs="lock"></span></div>' +
    '<div class="zd-tgl zs-lock zs-airplay"><div style="min-width:0;overflow-wrap:anywhere;pointer-events:none"><b>AirPlay</b><small data-zs-airplay-name>Shows as “WavWiz – ' + esc(String(zg.name || '').trim()) + '” on AirPlay</small><small data-zs-airplay-note>Needs a live speaker in this zone</small></div><span class="sw" role="switch" tabindex="0" aria-checked="false" aria-disabled="true" aria-label="AirPlay for ' + esc(zg.name) + '" data-zs="airplay"></span></div>' +
    '<hr class="zs-sep"><div class="zs-del" role="button" tabindex="0" data-zs="delete">' + I('x', 16) + '<span>Delete zone</span></div>' +
    '<div class="zs-foot"><button type="button" class="btn sm ghost" data-zs="done">Done</button></div>';
}
// Keep a reopened Zone settings dialog from reading the old value while a save is still in flight.
const zoneAirPlaySaves = new Map();
function openZoneSettings(zid, at) {
  const zg = S.groups.find(x => String(x.id) === String(zid)); if (!zg) return;
  zmCloseAll();
  let host, card;
  if (isPhone()) {
    host = document.createElement('div'); host.className = 'pm-sheet zs-host';
    host.innerHTML = '<div class="pm-sheet-bg"></div><div class="glass pm-pop pm-sheet-c zs-set" role="dialog" aria-label="Zone settings"><div class="pm-sheet-grip"></div>' + zoneSettingsHtml(zg) + '</div>';
    document.body.append(host); card = host.querySelector('.zs-set');
    host.querySelector('.pm-sheet-bg').onclick = () => host.remove();
  } else {
    host = document.createElement('div'); host.className = 'zs-ov'; document.body.append(host);
    card = document.createElement('div'); card.className = 'glass pm-pop pm-panel zs-set'; card.setAttribute('role', 'dialog'); card.setAttribute('aria-label', 'Zone settings');
    card.innerHTML = zoneSettingsHtml(zg); document.body.append(card);
    host.onclick = () => { host.remove(); card.remove(); };
  }
  const close = () => { host.remove(); card.remove(); };
  card.querySelector('.pm-pn-x').onclick = close;
  card.querySelector('[data-zs=done]').onclick = close;
  card.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
  card.querySelector('[data-zs=rename]').onclick = async e => { const rr = e.currentTarget.getBoundingClientRect(); close(); await renameZone(zg.id, { x: rr.left, y: rr.bottom + 6 }); };
  card.querySelector('[data-zs=queue]').onclick = e => { const rr = e.currentTarget.getBoundingClientRect(); close(); openZoneQueuePicker(zg.id, { left: rr.left, bottom: rr.bottom + 6, x: rr.left, y: rr.bottom + 6 }); };
  card.querySelector('[data-zs=lock]').onclick = async e => {
    const sw = e.currentTarget, on = !sw.classList.contains('on');
    try { await api('/groups/' + zg.id + '/lock', { method: 'PUT', body: { locked: on } }); sw.classList.toggle('on', on); sw.setAttribute('aria-checked', String(on)); await refresh(); }
    catch (err) { toast(err.message, true); }
  };
  // This zone's own AirPlay name. Reuse Zone Lock's switch and layout on phone and desktop.
  {
    const sw = card.querySelector('[data-zs=airplay]');
    const nameEl = card.querySelector('[data-zs-airplay-name]');
    const noteEl = card.querySelector('[data-zs-airplay-note]');
    const key = String(zg.id);
    let row = null, busy = true;
    const findRow = r => {
      const found = (r?.zones || []).find(z => String(z.zoneId) === key);
      if (!found) throw new Error('AirPlay settings are not available for this zone.');
      return found;
    };
    const draw = () => {
      const on = !!row?.airplay?.enabled;
      sw.classList.toggle('on', on);
      sw.setAttribute('aria-checked', String(on));
      sw.setAttribute('aria-disabled', String(busy));
      if (row) {
        if (row.name) nameEl.textContent = 'Shows as “' + row.name + '” on AirPlay';
        const live = speakersOf(zg).some(d => d.connected && !d.outputUnavailable);
        noteEl.textContent = row.airplay?.hint
          ? 'AirPlay is unavailable on this server (' + (row.airplay.shortHint || 'not installed') + ')'
          : on && !live ? 'Hidden until this zone has a live speaker'
          : 'Needs a live speaker in this zone';
      }
    };
    const load = async () => {
      busy = true; draw();
      try {
        if (zoneAirPlaySaves.has(key)) await zoneAirPlaySaves.get(key).catch(() => {});
        row = findRow(await api('/receivers/zones'));
      } catch (e) {
        row = null;
        noteEl.textContent = 'Could not load AirPlay setting. Use the switch to try again.';
      } finally { busy = false; draw(); }
    };
    const askAdmin = () => {
      close();
      needAdmin(at, 'Sign in as admin to change AirPlay for this zone.', () => openZoneSettings(zg.id, at));
    };
    sw.onclick = async () => {
      if (busy) return;
      if (!row) return load();
      if (role() !== 'admin') return askAdmin();
      const on = !row.airplay?.enabled;
      busy = true; draw();
      const save = api('/receivers/zones/' + encodeURIComponent(zg.id), { method: 'PUT', body: { airplay: on } });
      zoneAirPlaySaves.set(key, save);
      try {
        row = findRow(await save);
      } catch (e) {
        if ((e.status === 401 || e.status === 403) && card.isConnected) askAdmin();
        else toast(e.message || 'Could not change AirPlay for this zone.', true);
      } finally {
        if (zoneAirPlaySaves.get(key) === save) zoneAirPlaySaves.delete(key);
        busy = false; draw();
      }
    };
    sw.onkeydown = e => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault(); e.stopPropagation();
        if (!e.repeat) sw.click();
      }
    };
    load();
  }
  card.querySelector('[data-zs=delete]').onclick = async () => {
    try { await api('/groups/' + zg.id, { method: 'DELETE' }); close(); S.open = null; await loadAll(); toast('Zone deleted — speakers moved to Ungrouped'); }
    catch (e) { adminErr(e, 'Sign in as admin to delete zones.'); }
  };
}
