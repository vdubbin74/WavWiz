// WavWiz Premium compact mini player (0.9.1)
// 540x60 single-row glass bar, 48x50 docked cover tab (left/right/top), themed right-click menu.
import { api, fmtTime } from '../js/util.js';
import { itemArtUrl, setArtCv } from '../js/art.js';
import { clampOpacity, loadOpacity, saveOpacity } from '../js/minifit.js';

const host = window.chrome?.webview;
const inHost = !!host;
if (inHost) document.body.classList.add('in-host');

function send(cmd, extra = {}) {
  try { host?.postMessage({ cmd, ...extra }); return inHost; } catch { return false; }
}

const I = (id, cls = '') => '<svg' + (cls ? ' class="' + cls + '"' : '') + ' viewBox="0 0 24 24"><use href="#pm-' + id + '"/></svg>';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const S = {
  activeQueue: localStorage.getItem('pm.queue') || 'default',
  qstate: null,
  zones: [],
  now: null,
  queue: [],
  qIndex: 0,
  posMs: 0,
  posAt: 0,
  vol: 65,
  muted: false,
  pinned: false,
  opacityPct: loadOpacity(), // 30..100 (100 = solid = 0% transparency)
  dock: '',                  // '' | 'left' | 'right' | 'top'
  hidden: false,             // true when docked and collapsed to 48x50 cover tab
  menuOpen: false,
  menuSub: null,             // null | 'queues' | 'speakers'
  menuClickX: -1,
  draggingVol: false,
  draggingSeek: false,
  draggingTrans: false,
  lastArtKey: '',
  lastUpArtKey: '',
};

const stage = document.getElementById('mini');

// Build persistent DOM once (avoids flicker / art reload on 1s polls)
stage.innerHTML =
  '<div class="mini-bar" id="bar">' +
    '<div class="mini-cover" id="barCover">' + I('note') + '</div>' +
    '<div class="mini-meta">' +
      '<div class="mini-title" id="barTitle">Nothing playing</div>' +
      '<div class="mini-artist" id="barArtist">WavWiz</div>' +
      '<div class="mini-prog" id="barProg" title="Seek"><div class="mini-prog-bg"><i class="mini-prog-fill" id="barProgFill"></i></div></div>' +
    '</div>' +
    '<button type="button" class="mini-devices" id="btnDevices" title="Speakers">' + I('speaker') + '<span id="devCount">0</span></button>' +
    '<button type="button" class="mini-pp" id="btnPP" aria-label="Play or pause">' + I('play') + '</button>' +
    '<button type="button" class="mini-next" id="btnNext" aria-label="Next track">' + I('next') + '</button>' +
    '<div class="mini-sep"></div>' +
    '<div class="mini-vol">' +
      '<button type="button" class="mini-mute" id="btnMute" aria-label="Mute">' + I('vol') + '</button>' +
      '<div class="pm-track" id="volTrack" role="slider" aria-label="Volume" aria-valuemin="0" aria-valuemax="100">' +
        '<div class="pm-track-rail"><i class="pm-track-fill" id="volFill"></i><b class="pm-track-thumb" id="volThumb"></b></div>' +
      '</div>' +
    '</div>' +
  '</div>' +
  '<div class="mini-tab right hidden" id="tab" title="Hover or click to expand mini player">' +
    '<div class="mini-tab-art" id="tabArt">' + I('note') + '</div>' +
    '<span class="mini-tab-mark" id="tabMark">' + I('play') + '</span>' +
  '</div>' +
  '<div class="mini-menu hidden" id="menu" role="menu">' +
    '<div class="mm-seek">' +
      '<span id="mmPos">0:00</span>' +
      '<div class="pm-track grad" id="seekTrack" role="slider" aria-label="Seek" aria-valuemin="0" aria-valuemax="1000">' +
        '<div class="pm-track-rail"><i class="pm-track-fill" id="seekFill"></i><b class="pm-track-thumb" id="seekThumb"></b></div>' +
      '</div>' +
      '<span id="mmDur">0:00</span>' +
    '</div>' +
    '<div class="mm-transport">' +
      '<button type="button" class="mm-pill" id="btnShuffle">' + I('shuffle') + 'Shuffle</button>' +
      '<button type="button" class="mm-pill" id="btnPrev">' + I('prev') + 'Previous</button>' +
      '<button type="button" class="mm-pill" id="btnRepeat">' + I('repeat') + '<span id="repLbl">Repeat</span></button>' +
    '</div>' +
    '<div class="mm-hr"></div>' +
    '<button type="button" class="mm-row" id="rowQueues"><span class="mm-ic">' + I('queue') + '</span>Switch queue<span class="mm-val" id="valQueue">Queue</span>' + I('chev', 'mm-chev') + '</button>' +
    '<div class="mm-sub hidden" id="subQueues"></div>' +
    '<button type="button" class="mm-row" id="rowSpeakers"><span class="mm-ic">' + I('speaker') + '</span>Speakers<span class="mm-val" id="valSpeakers">0 devices</span>' + I('chev', 'mm-chev') + '</button>' +
    '<div class="mm-sub hidden" id="subSpeakers"></div>' +
    '<button type="button" class="mm-up" id="rowUpNext">' +
      '<div class="mm-up-th" id="upThumb">' + I('note') + '</div>' +
      '<div class="mm-up-txt"><small>Up next</small><b id="upTitle">End of queue</b><small id="upArtist"></small></div>' +
      I('chev', 'mm-chev') +
    '</button>' +
    '<div class="mm-hr"></div>' +
    '<div class="mm-row static">' +
      '<span class="mm-ic">' + I('glass') + '</span>Transparency' +
      '<div class="mm-trans">' +
        '<div class="pm-track" id="transTrack" role="slider" aria-label="Transparency" aria-valuemin="0" aria-valuemax="70">' +
          '<div class="pm-track-rail"><i class="pm-track-fill" id="transFill"></i><b class="pm-track-thumb" id="transThumb"></b></div>' +
        '</div>' +
        '<span class="mm-trans-pct" id="transPct">0%</span>' +
      '</div>' +
    '</div>' +
    '<button type="button" class="mm-row" id="rowPin"><span class="mm-ic">' + I('pin') + '</span>Keep on top<span class="mm-toggle" id="pinToggle"></span></button>' +
    '<div class="mm-hr"></div>' +
    '<div class="mm-footer">' +
      '<button type="button" class="mm-pill" id="btnFull">' + I('expand') + 'Open full app</button>' +
      '<button type="button" class="mm-pill" id="btnClose">' + I('close') + 'Close mini player</button>' +
    '</div>' +
  '</div>';

const el = id => document.getElementById(id);
const barEl = el('bar'), tabEl = el('tab'), menuEl = el('menu');

function zoneParam() {
  const qs = S.qstate?.queues || [];
  if (qs.length) {
    const q = qs.find(x => x.id === S.activeQueue) || qs[0];
    if (q) { S.activeQueue = q.id; return '?zoneId=' + encodeURIComponent(q.id); }
  }
  return '';
}
const zp = p => p + (zoneParam() ? (p.includes('?') ? '&' : '?') + zoneParam().slice(1) : '');

function currentPosMs() {
  if (!S.now) return 0;
  const dur = S.now.durationMs || 0;
  let pos = S.posMs;
  if (S.now.state === 'playing' && S.posAt) pos += (performance.now() - S.posAt);
  return dur > 0 ? Math.max(0, Math.min(dur, pos)) : Math.max(0, pos);
}

function setArt(container, url, cacheField) {
  const key = url || '';
  if (S[cacheField] === key) return;
  S[cacheField] = key;
  if (!key) { container.innerHTML = I('note'); return; }
  const img = document.createElement('img');
  img.alt = '';
  img.src = key;
  img.onerror = () => { container.innerHTML = I('note'); };
  container.innerHTML = '';
  container.appendChild(img);
}

function setTrackPct(fillEl, thumbEl, pct) {
  const p = Math.max(0, Math.min(100, pct));
  fillEl.style.width = p + '%';
  if (thumbEl) thumbEl.style.left = p + '%';
}

function paintProgress() {
  const dur = S.now?.durationMs || 0;
  const pos = currentPosMs();
  const pct = dur > 0 ? (pos / dur) * 100 : 0;
  el('barProgFill').style.width = pct + '%';
  if (!S.draggingSeek) {
    el('mmPos').textContent = fmtTime(pos);
    el('mmDur').textContent = fmtTime(dur);
    setTrackPct(el('seekFill'), el('seekThumb'), pct);
  }
}

function paintBarAndTab() {
  const it = S.now?.item;
  const playing = S.now?.state === 'playing';
  el('barTitle').textContent = it?.title || 'Nothing playing';
  el('barArtist').textContent = it?.artist || (it ? '' : 'WavWiz');
  el('btnPP').innerHTML = I(playing ? 'pause' : 'play');
  el('tabMark').innerHTML = I(playing ? 'pause' : 'play');

  const artUrl = it ? itemArtUrl(it) : '';
  setArt(el('barCover'), artUrl, 'lastArtKey');
  const tabArt = el('tabArt');
  if (artUrl) {
    if (tabArt.dataset.src !== artUrl) {
      tabArt.dataset.src = artUrl;
      tabArt.innerHTML = '<img alt="" src="' + esc(artUrl) + '">';
    }
  } else if (tabArt.dataset.src) {
    tabArt.dataset.src = '';
    tabArt.innerHTML = I('note');
  }

  const enabledCount = S.zones.filter(z => z.enabled).length;
  el('devCount').textContent = String(enabledCount);
  el('valSpeakers').textContent = enabledCount === 1 ? '1 device' : enabledCount + ' devices';

  el('btnMute').innerHTML = I(S.muted ? 'muted' : 'vol');
  el('btnMute').classList.toggle('is-muted', S.muted);
  if (!S.draggingVol) setTrackPct(el('volFill'), el('volThumb'), S.muted ? 0 : S.vol);

  paintProgress();
}

function paintMenuState() {
  el('btnShuffle').classList.toggle('on', !!S.now?.shuffle);
  const rep = S.now?.repeat || 'off';
  el('btnRepeat').classList.toggle('on', rep !== 'off');
  el('repLbl').textContent = rep === 'one' ? 'Repeat 1' : 'Repeat';

  const qs = S.qstate?.queues || [];
  const curQ = qs.find(q => q.id === S.activeQueue) || qs[0];
  el('valQueue').textContent = curQ?.name || 'Main queue';

  // Up next
  let nextIt = null;
  if (S.queue.length > 0) {
    if (S.qIndex + 1 < S.queue.length) nextIt = S.queue[S.qIndex + 1];
    else if (rep === 'all' && S.queue.length > 1) nextIt = S.queue[0];
  }
  const upBtn = el('rowUpNext');
  if (nextIt) {
    upBtn.disabled = false;
    el('upTitle').textContent = nextIt.title || 'Untitled';
    el('upArtist').textContent = nextIt.artist || '';
    setArt(el('upThumb'), itemArtUrl(nextIt), 'lastUpArtKey');
  } else {
    upBtn.disabled = true;
    el('upTitle').textContent = 'End of queue';
    el('upArtist').textContent = '';
    setArt(el('upThumb'), '', 'lastUpArtKey');
  }

  // Transparency: 0% transparency = 100% opacity, 70% transparency = 30% opacity
  const transPct = Math.round(Math.max(0, Math.min(70, 100 - S.opacityPct)));
  if (!S.draggingTrans) {
    setTrackPct(el('transFill'), el('transThumb'), (transPct / 70) * 100);
    el('transPct').textContent = transPct + '%';
  }

  el('pinToggle').classList.toggle('on', S.pinned);

  // Sub-panels
  const qSub = el('subQueues'), sSub = el('subSpeakers');
  el('rowQueues').classList.toggle('open', S.menuSub === 'queues');
  el('rowSpeakers').classList.toggle('open', S.menuSub === 'speakers');
  qSub.classList.toggle('hidden', S.menuSub !== 'queues');
  sSub.classList.toggle('hidden', S.menuSub !== 'speakers');

  if (S.menuSub === 'queues') {
    qSub.innerHTML = qs.length
      ? qs.map(q => '<button type="button" class="mm-sub-it' + (q.id === S.activeQueue ? ' on' : '') + '" data-qid="' + esc(q.id) + '">' +
          I('check', 'sub-chk') + '<span>' + esc(q.name) + '</span><span class="sub-meta">' + (q.deviceIds?.length || 0) + ' dev</span></button>').join('')
      : '<div class="mm-sub-it">No queues</div>';
  }
  if (S.menuSub === 'speakers') {
    sSub.innerHTML = S.zones.length
      ? S.zones.map(z => '<button type="button" class="mm-sub-it' + (z.enabled ? ' on' : '') + '" data-zid="' + esc(z.id) + '">' +
          I('check', 'sub-chk') + '<span>' + esc(z.name) + '</span><span class="sub-meta">' + (z.muted ? 'Muted' : Math.round(z.volume ?? 0) + '%') + '</span></button>').join('')
      : '<div class="mm-sub-it">No speakers found</div>';
  }
}

function syncDockView() {
  const showTab = !!S.dock && S.hidden && !S.menuOpen;
  barEl.classList.toggle('hidden', showTab);
  tabEl.classList.toggle('hidden', !showTab);
  tabEl.classList.remove('left', 'right', 'top');
  tabEl.classList.add(S.dock || 'right');
}

function requestMenuResize() {
  if (!S.menuOpen) return;
  // Measure natural menu height
  menuEl.style.maxHeight = '';
  const h = Math.ceil(menuEl.scrollHeight);
  if (inHost) {
    send('menu-open', { w: 352, h, clickX: S.menuClickX, dpr: window.devicePixelRatio || 1 });
  } else {
    menuEl.style.left = Math.max(0, Math.min(540 - 352, S.menuClickX >= 0 ? S.menuClickX - 176 : 540 - 352)) + 'px';
    menuEl.style.top = '68px';
  }
}

function openMenu(clickX = -1, openSub = null) {
  S.menuOpen = true;
  S.menuSub = openSub;
  S.menuClickX = clickX;
  menuEl.classList.remove('hidden');
  syncDockView();
  paintMenuState();
  requestMenuResize();
}

function closeMenu(notifyHost = true) {
  if (!S.menuOpen) return;
  S.menuOpen = false;
  S.menuSub = null;
  menuEl.classList.add('hidden');
  barEl.style.left = '0px';
  barEl.style.top = '0px';
  if (notifyHost) send('menu-close');
  syncDockView();
}

// ---- Drag helper for custom sliders ----
function wireSlider(trackEl, onMove, onEnd) {
  const frac = ev => {
    const r = trackEl.getBoundingClientRect();
    return Math.max(0, Math.min(1, (ev.clientX - r.left) / Math.max(1, r.width)));
  };
  trackEl.addEventListener('pointerdown', ev => {
    if (ev.button !== 0) return;
    ev.stopPropagation();
    trackEl.setPointerCapture(ev.pointerId);
    onMove(frac(ev));
    const move = e => onMove(frac(e));
    const up = e => {
      trackEl.removeEventListener('pointermove', move);
      trackEl.removeEventListener('pointerup', up);
      trackEl.removeEventListener('pointercancel', up);
      onEnd?.(frac(e));
    };
    trackEl.addEventListener('pointermove', move);
    trackEl.addEventListener('pointerup', up);
    trackEl.addEventListener('pointercancel', up);
  });
}

// ---- Playback actions ----
async function togglePlay() {
  const st = S.now?.state;
  const path = st === 'playing' ? '/stream/pause' : st === 'paused' ? '/stream/resume' : '/stream/play';
  try { await api(zp(path), { method: 'POST', body: {} }); poll(); } catch {}
}
async function nextTrack() { try { await api(zp('/stream/next'), { method: 'POST', body: {} }); poll(); } catch {} }
async function prevTrack() { try { await api(zp('/stream/prev'), { method: 'POST', body: {} }); poll(); } catch {} }
async function seekTo(ms) {
  S.posMs = ms; S.posAt = performance.now(); paintProgress();
  try { await api(zp('/stream/seek'), { method: 'POST', body: { ms: Math.round(ms) } }); } catch {}
}
async function setVolume(pct) {
  S.vol = Math.round(Math.max(0, Math.min(100, pct)));
  S.muted = false;
  setTrackPct(el('volFill'), el('volThumb'), S.vol);
  el('btnMute').innerHTML = I('vol');
  el('btnMute').classList.remove('is-muted');
  try { await api('/zones/master', { method: 'POST', body: { set: S.vol } }); } catch {}
}
async function toggleMute() {
  S.muted = !S.muted;
  paintBarAndTab();
  try { await api('/zones/mute-all', { method: 'POST', body: { muted: S.muted } }); poll(); } catch {}
}

// ---- Wire bar interactions ----
barEl.addEventListener('mousedown', ev => {
  if (ev.button !== 0) return;
  if (ev.target.closest('button, .pm-track, .mini-prog')) return;
  if (S.menuOpen) closeMenu(true);
  send('drag');
});

barEl.addEventListener('contextmenu', ev => {
  ev.preventDefault();
  const r = barEl.getBoundingClientRect();
  if (S.menuOpen) closeMenu(true);
  else openMenu(ev.clientX - r.left, null);
});

tabEl.addEventListener('mouseenter', () => { if (S.dock && S.hidden) send('dock-expand'); });
tabEl.addEventListener('click', () => { if (S.dock && S.hidden) send('dock-expand'); });
tabEl.addEventListener('contextmenu', ev => { ev.preventDefault(); openMenu(270, null); });

document.addEventListener('mouseenter', () => { if (S.dock) send('dock-hover', { inside: true }); });
document.addEventListener('mouseleave', () => { if (S.dock && !S.menuOpen) send('dock-hover', { inside: false }); });

el('btnPP').addEventListener('click', ev => { ev.stopPropagation(); togglePlay(); });
el('btnNext').addEventListener('click', ev => { ev.stopPropagation(); nextTrack(); });
el('btnMute').addEventListener('click', ev => { ev.stopPropagation(); toggleMute(); });
el('btnDevices').addEventListener('click', ev => {
  ev.stopPropagation();
  const r = barEl.getBoundingClientRect();
  if (S.menuOpen && S.menuSub === 'speakers') closeMenu(true);
  else openMenu(ev.clientX - r.left, 'speakers');
});

// Thin progress bar seek
wireSlider(el('barProg'), f => {
  if (!S.now?.durationMs) return;
  S.draggingSeek = true;
  el('barProgFill').style.width = (f * 100) + '%';
}, f => {
  S.draggingSeek = false;
  if (S.now?.durationMs) seekTo(f * S.now.durationMs);
});

// Volume slider
let volTimer = 0;
wireSlider(el('volTrack'), f => {
  S.draggingVol = true;
  const pct = Math.round(f * 100);
  S.vol = pct; S.muted = false;
  setTrackPct(el('volFill'), el('volThumb'), pct);
  clearTimeout(volTimer);
  volTimer = setTimeout(() => setVolume(pct), 45);
}, f => {
  S.draggingVol = false;
  clearTimeout(volTimer);
  setVolume(Math.round(f * 100));
});

// ---- Wire right-click menu interactions ----
wireSlider(el('seekTrack'), f => {
  if (!S.now?.durationMs) return;
  S.draggingSeek = true;
  const ms = f * S.now.durationMs;
  el('mmPos').textContent = fmtTime(ms);
  setTrackPct(el('seekFill'), el('seekThumb'), f * 100);
}, f => {
  S.draggingSeek = false;
  if (S.now?.durationMs) seekTo(f * S.now.durationMs);
});

el('btnShuffle').addEventListener('click', async () => {
  const on = !S.now?.shuffle;
  if (S.now) S.now.shuffle = on;
  paintMenuState();
  try { await api(zp('/stream/shuffle'), { method: 'POST', body: { on } }); poll(); } catch {}
});
el('btnPrev').addEventListener('click', prevTrack);
el('btnRepeat').addEventListener('click', async () => {
  const cur = S.now?.repeat || 'off';
  const next = cur === 'off' ? 'all' : cur === 'all' ? 'one' : 'off';
  if (S.now) S.now.repeat = next;
  paintMenuState();
  try { await api(zp('/stream/repeat'), { method: 'POST', body: { mode: next } }); poll(); } catch {}
});

el('rowQueues').addEventListener('click', () => {
  S.menuSub = S.menuSub === 'queues' ? null : 'queues';
  paintMenuState();
  requestMenuResize();
});
el('rowSpeakers').addEventListener('click', () => {
  S.menuSub = S.menuSub === 'speakers' ? null : 'speakers';
  paintMenuState();
  requestMenuResize();
});

el('subQueues').addEventListener('click', ev => {
  const btn = ev.target.closest('[data-qid]');
  if (!btn) return;
  S.activeQueue = btn.dataset.qid;
  try { localStorage.setItem('pm.queue', S.activeQueue); } catch {}
  paintMenuState();
  poll();
});

el('subSpeakers').addEventListener('click', async ev => {
  const btn = ev.target.closest('[data-zid]');
  if (!btn) return;
  const zid = Number(btn.dataset.zid);
  const z = S.zones.find(x => x.id === zid);
  if (!z) return;
  z.enabled = !z.enabled;
  paintBarAndTab();
  paintMenuState();
  try { await api('/zones/' + zid, { method: 'PATCH', body: { enabled: z.enabled } }); poll(); } catch {}
});

el('rowUpNext').addEventListener('click', () => {
  if (!el('rowUpNext').disabled) nextTrack();
});

wireSlider(el('transTrack'), f => {
  S.draggingTrans = true;
  const transPct = Math.round(f * 70);
  const opacPct = clampOpacity(100 - transPct);
  S.opacityPct = opacPct;
  setTrackPct(el('transFill'), el('transThumb'), (transPct / 70) * 100);
  el('transPct').textContent = transPct + '%';
  send('opacity', { value: opacPct / 100, save: opacPct / 100 });
}, f => {
  S.draggingTrans = false;
  const transPct = Math.round(f * 70);
  const opacPct = clampOpacity(100 - transPct);
  S.opacityPct = opacPct;
  saveOpacity(opacPct);
  send('opacity', { value: opacPct / 100, save: opacPct / 100 });
});

el('rowPin').addEventListener('click', () => {
  S.pinned = !S.pinned;
  paintMenuState();
  send('pin', { on: S.pinned });
});

el('btnFull').addEventListener('click', () => {
  closeMenu(true);
  if (!send('full')) window.open('/', 'wavwiz-main');
});

el('btnClose').addEventListener('click', () => {
  if (!send('close')) window.close();
});

// ---- Keyboard & host messages ----
document.addEventListener('keydown', ev => {
  if (ev.altKey && ev.key.toLowerCase() === 'm') { ev.preventDefault(); if (!send('close')) window.close(); return; }
  if (ev.altKey && ev.key.toLowerCase() === 'h') { ev.preventDefault(); if (!send('full')) window.open('/', 'wavwiz-main'); return; }
  if (ev.ctrlKey || ev.altKey || ev.metaKey) return;
  const k = ev.key.toLowerCase();
  if (k === 'escape') { if (S.menuOpen) closeMenu(true); else if (!send('close')) window.close(); }
  else if (k === ' ') { ev.preventDefault(); togglePlay(); }
  else if (k === 'arrowright' || k === 'n') nextTrack();
  else if (k === 'arrowleft' || k === 'p') prevTrack();
  else if (k === 'arrowup') setVolume(S.vol + 5);
  else if (k === 'arrowdown') setVolume(S.vol - 5);
  else if (k === 'm') toggleMute();
});

host?.addEventListener('message', ev => {
  const m = ev.data || {};
  if (m.cmd === 'init') {
    S.pinned = !!m.pinned;
    if (typeof m.opacity === 'number') S.opacityPct = clampOpacity(Math.round(m.opacity * 100));
    S.dock = m.dock || '';
    S.hidden = !!m.hidden;
    syncDockView();
    if (S.menuOpen) paintMenuState();
  } else if (m.cmd === 'dock') {
    S.dock = m.edge || '';
    S.hidden = !!m.hidden;
    syncDockView();
  } else if (m.cmd === 'menu-layout') {
    barEl.style.left = Math.round(m.barX || 0) + 'px';
    barEl.style.top = Math.round(m.barY || 0) + 'px';
    menuEl.style.left = Math.round(m.menuX || 0) + 'px';
    menuEl.style.top = Math.round(m.menuY || 0) + 'px';
    if (m.maxMenuH) menuEl.style.maxHeight = Math.floor(m.maxMenuH) + 'px';
  } else if (m.cmd === 'menu-close') {
    closeMenu(false);
  } else if (m.cmd === 'pin') {
    S.pinned = !!m.on;
    if (S.menuOpen) paintMenuState();
  } else if (m.cmd === 'opacity' && typeof m.value === 'number') {
    S.opacityPct = clampOpacity(Math.round(m.value * 100));
    if (S.menuOpen) paintMenuState();
  } else if (m.cmd === 'media') {
    if (m.key === 'playpause') togglePlay();
    else if (m.key === 'next') nextTrack();
    else if (m.key === 'prev') prevTrack();
    else if (m.key === 'stop' && S.now?.state === 'playing') togglePlay();
  }
});

// ---- Polling & smooth progress tick ----
async function poll() {
  try {
    const [qs, zs] = await Promise.all([
      api('/queues').catch(() => S.qstate),
      api('/zones').catch(() => S.zones),
    ]);
    if (qs) S.qstate = qs;
    if (Array.isArray(zs)) {
      S.zones = zs;
      const on = zs.filter(z => z.enabled);
      if (!S.draggingVol) {
        S.vol = on.length ? Math.round(Math.max(...on.map(z => z.volume ?? 0))) : 0;
        S.muted = zs.length > 0 && zs.every(z => z.muted);
      }
    }
    const r = await api(zp('/stream'));
    if (r) {
      S.now = r.now || null;
      S.queue = r.queue?.items || [];
      S.qIndex = r.queue?.index ?? 0;
      S.posMs = S.now?.positionMs || 0;
      S.posAt = performance.now();
    }
    paintBarAndTab();
    if (S.menuOpen) paintMenuState();
  } catch {
    el('barTitle').textContent = 'Not connected';
    el('barArtist').textContent = 'WavWiz';
  }
}

// Queue sync from main window
try {
  window.addEventListener('storage', ev => {
    if (ev.key === 'pm.queue' && ev.newValue) { S.activeQueue = ev.newValue; poll(); }
  });
} catch {}

(async () => {
  try { const st = await api('/auth/state'); if (st?.artCv) setArtCv(st.artCv); } catch {}
  send('ready', { dpr: window.devicePixelRatio || 1 });
  send('size', { w: 540, h: 60, dpr: window.devicePixelRatio || 1 });
  await poll();
  setInterval(poll, 1000);
  setInterval(() => { if (S.now?.state === 'playing') paintProgress(); }, 250);
})();
