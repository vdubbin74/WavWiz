// 0.7.2 (t2145u / t2148u): the Volume Mixer is a MODE of the Devices panel, not a window. The Master volume button (player bars, Devices MASTER row,
// mini player), Alt+V, Menu > Master volume and the pinned shortcut open the Devices panel straight into it. In the mode the zones and speakers keep
// the Devices order (the same tree, the same cards); tags, now-playing lines and zone switches step aside and every speaker is ONE line:
// green dot + name, volume bar + %, mute, and a chevron the size of the zone card's that opens Max volume + Delay / sync offset under the row.
// A Volume Mixer bar (Done, or Esc) stays on screen at the top. Replaces the 0.4.8 F49 separate mixer window (nothing is shown twice).
// Kept from F49 / DIG: Max volume before Delay (Max = admin, PUT volcap; Delay = canTune, 0-600 ms, the speaker's active output, live),
// the drawer rows' rails (label | track | value) and the wheel gate (slider.js: in the mode the wheel only moves sliders in the zone box you touched last).
import { h, api, toast } from './util.js';
import { icon, setChev } from './icons.js';
import { canControl, canTune, isAdmin } from './ui.js';
import { clamp } from './mixer-core.js';
import { sendLatest } from './latest.js';   // 0.8.1 HWMP-31
import { zoneBpLocked } from './bitperfect.js';   // HWMP-36
import { volSpeaker, watchVol, markBusy, isBusy, speaker, shownLevel } from './volstore.js';   // 0.8.1 HWMP-35: one volume store; bars repaint in place

let on = false, ctlKey = null;
const openDr = new Set();
const fire = (n, detail) => { try { window.dispatchEvent(new CustomEvent(n, detail ? { detail } : undefined)); } catch { /* node */ } };
export const isMixerOpen = () => on;
/** The zone box (leader id) the wheel may move sliders in (DIG §11 focus, kept from the window). */
export const mixerCtlKey = () => ctlKey;
export const isDrawerOpen = id => on && openDr.has(String(id));
/** Turns the mode on / off; the Devices panel (and the phone page) redraw from it. Off forgets the open drawers and the wheel focus. */
export function setMixer(v) {
  v = !!v; if (v === on) return on; on = v;
  if (!on) { openDr.clear(); ctlKey = null; }
  try { document.documentElement.classList.toggle('mx-open', on); } catch { /* node */ }
  paintMixerButtons();
  fire('wavwiz:mixermode', { on }); fire('wavwiz:devredraw');
  return on;
}
/** 0.7.3 t2237u: every Volume mixer button shows the real mode (aria-pressed), not focus or a touch's sticky hover. */
export function paintMixerButtons(root = typeof document !== 'undefined' ? document : null) {
  root?.querySelectorAll?.('button.mixbtn[data-act="mixer"]').forEach(b => b.setAttribute('aria-pressed', String(on)));
}
export function mixerButton(cls = '') {
  return h('button', { type: 'button', class: 'mixbtn ' + cls, 'data-act': 'mixer', 'aria-pressed': String(on), 'aria-label': 'Volume mixer', title: 'Volume mixer: every zone and speaker in Devices (Alt+V)', onclick: ev => { ev.stopPropagation(); fire('wavwiz:mixer'); } }, icon('mixer'));
}
/** The Volume Mixer bar at the top of the Devices panel (sticky on PC, pinned under the header on the phone). */
export function mixerBar() {
  return h('div', { class: 'mx-bar', role: 'region', 'aria-label': 'Volume mixer' },
    h('b', { class: 'mx-bar-t' }, 'Volume mixer'), h('span', { class: 'small dim mx-bar-hint' }, 'Esc or Done to go back'), h('span', { class: 'grow' }),
    h('button', { type: 'button', class: 'btn sm primary mx-done', 'data-act': 'mixer-done', onclick: ev => { ev.stopPropagation(); setMixer(false); } }, 'Done'));
}

// ---- one speaker row's mixer parts: volume (+ %), chevron and the Max volume / Delay drawer
const fill = r => r.style.setProperty('--v', (+r.value - +(r.min || 0)) / ((+r.max || 100) - +(r.min || 0)) * 100 + '%');
/** z = the live S.zones object (the value is set on it at once, so a redraw right after the drag shows the new level). */
export function mixVol(S, z) {
  const off = !z.connected, pct = h('span', { class: 'mx-pct' }, off ? '—' : shownLevel(z) + '%');
  const r = h('input', { type: 'range', class: 'mx-r', min: 0, max: 100, step: 1, value: shownLevel(z), 'aria-label': `${z.name} volume`, disabled: off || !canControl(S) || zoneBpLocked(z) || undefined });   // HWMP-36: fixed 100 % bit-perfect shows 100 and is locked
  fill(r);
  // 0.8.1: a locked max volume is the zone line's cap marker on this bar too, and the slider stops there
  const cap = z.volLocked && z.volCap != null && z.volCap < 100 && !zoneBpLocked(z) ? Math.max(0, Math.min(100, z.volCap)) : null;
  const bar = h('span', { class: 'vbar mx-vbar' + (cap != null ? ' capped' : ''), style: cap != null ? `--cap:${cap}%` : null }, r);
  // HWMP-35: the store paints the level everywhere (zone bar, Devices %, other surfaces) and sends latest-wins (HWMP-31: one in flight per speaker)
  r.addEventListener('input', () => { markBusy(r); if (cap != null && +r.value > cap) r.value = String(cap); const v = +r.value; fill(r); pct.textContent = v + '%'; z.volume = v; volSpeaker(z.id, v); });
  const wrap = h('span', { class: 'mx-vol', 'data-mx-id': z.id }, bar, pct);
  // HWMP-35: a zone / Master move (here or on another device) repaints this bar in place - hovering the zone no longer freezes it until the mixer is reopened
  return watchVol(wrap, () => { const lz = speaker(z.id) || z, v = shownLevel(lz), lock = zoneBpLocked(lz); r.disabled = !lz.connected || !canControl(S) || lock; if (+r.value !== v) r.value = String(v); fill(r); pct.textContent = lz.connected ? v + '%' : '—'; }, () => isBusy(r));
}
export function mixChev(z, drawer) {
  const open = isDrawerOpen(z.id);
  // HWMP-31: the chevron is always live (a dead '—' speaker still has a Max volume), and it toggles the drawer that is IN THE PAGE now:
  // a state push can swap this row for a fresh one whose drawer was never inserted, so the build-time `drawer` may be a detached copy.
  const b = h('button', { type: 'button', class: 'plus chv zfold42-t mx-chev' + (open ? ' open' : ''), 'data-act': 'mx-drawer', 'aria-expanded': String(open), 'aria-label': `Delay and max volume for ${z.name}`, title: 'Delay and max volume',
    onclick: ev => { ev.stopPropagation(); ev.preventDefault(); const o = !openDr.has(String(z.id)); o ? openDr.add(String(z.id)) : openDr.delete(String(z.id)); paintDrawer(b, o, drawer); } });
  setChev(b, open ? 'u' : 'd');
  return b;
}
/** The drawer that follows a mixer speaker row in the page (the row and its drawer are siblings). */
const liveDrawer = (row, id) => { const d = row?.nextElementSibling; return d && d.classList?.contains('mx-drawer') && String(d.dataset.id) === String(id) ? d : null; };
function paintDrawer(b, o, fallback) {
  b.classList.toggle('open', o); b.setAttribute('aria-expanded', String(o)); setChev(b, o ? 'u' : 'd');
  const d = liveDrawer(b.closest?.('.sp42'), b.closest?.('.sp42')?.dataset.deviceId) || fallback; if (d) d.hidden = !o;
}
/** HWMP-31: after any redraw / in-place patch, every mixer speaker's chevron and drawer show the remembered open state. Cheap and idempotent. */
export function syncMixerDrawers(root) {
  if (!on || !root?.querySelectorAll) return;
  for (const row of root.querySelectorAll('.sp42.mx-sp')) {
    const id = row.dataset.deviceId, o = openDr.has(String(id)), b = row.querySelector('.mx-chev'), d = liveDrawer(row, id);
    if (b && b.classList.contains('open') !== o) { b.classList.toggle('open', o); b.setAttribute('aria-expanded', String(o)); setChev(b, o ? 'u' : 'd'); }
    if (d && d.hidden === o) d.hidden = !o;
  }
}
/** Max volume first (matches Speaker settings / Devices), then Delay (length free). Same API calls as the F49 window drawer. */
export function mixDrawer(S, ctl, z) {
  const o = (z.outputs || []).find(x => x.active) || (z.outputs || []).find(x => x.deviceId === z.chosenDeviceId) || (z.outputs || [])[0], tune = !!o && canTune(S, z), admin = isAdmin(S);
  const lat = Math.round(o?.latencyMs ?? 0), cap = z.volCap ?? 100;
  const dRange = h('input', { type: 'range', class: 'mv-s mv-delay', min: 0, max: 600, step: 1, value: lat, 'aria-label': `${z.name} delay`, disabled: !tune || !z.connected || undefined }); fill(dRange);
  const num = h('input', { type: 'text', class: 'spk-num mono mv-dnum', inputmode: 'numeric', pattern: '[0-9]*', autocomplete: 'off', 'aria-label': `${z.name} delay in milliseconds`, value: String(lat), disabled: !tune || !z.connected || undefined });
  let t = 0; const send = v => { clearTimeout(t); t = setTimeout(() => { const c = (z.outputs || []).find(x => x.deviceId === o.deviceId) || o; sendLatest(`PUT latency ${c.deviceId}`, () => api(`/outputs/${encodeURIComponent(c.deviceId)}/latency`, { method: 'PUT', body: { latencyMs: v, playerId: z.playerId, live: true, method: 'manual' } }).then(() => ctl.refreshAll?.()), e => toast(e.message, true)); }, 300); };
  const setD = (v, from) => { v = Math.round(clamp(v, 0, 600)); if (from !== dRange) dRange.value = String(v); fill(dRange); if (from !== num) num.value = String(v); if (o) o.latencyMs = v; send(v); };
  dRange.addEventListener('input', () => setD(+dRange.value, dRange));
  const apply = () => { const v = parseInt(num.value, 10); if (Number.isFinite(v)) setD(v, null); else num.value = dRange.value; };
  num.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); apply(); } else if (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') { ev.preventDefault(); setD(+dRange.value + (ev.key === 'ArrowUp' ? 1 : -1), null); } });
  num.addEventListener('blur', apply);
  const fine = (d, txt) => h('button', { type: 'button', class: 'spk-fine', 'data-fine': d > 0 ? 'up' : 'down', 'aria-label': `Delay 1 ms ${d > 0 ? 'more' : 'less'}`, disabled: !tune || !z.connected || undefined, onclick: () => setD(+dRange.value + d, null) }, txt);
  const cPct = h('span', { class: 'mv-pct' }, cap + '%');
  const cRange = h('input', { type: 'range', class: 'mv-s mv-cap', min: 0, max: 100, step: 1, value: cap, 'aria-label': `${z.name} max volume`, disabled: !admin || undefined }); fill(cRange);
  cRange.addEventListener('input', () => { const v = +cRange.value; fill(cRange); cPct.textContent = v + '%'; clearTimeout(cRange._t); cRange._t = setTimeout(() => sendLatest(`PUT /zones/${z.id}/volcap`, () => api(`/zones/${z.id}/volcap`, { method: 'PUT', body: { cap: v, locked: v < 100 } }).then(() => ctl.refreshAll?.()), e => toast(e.message, true)), 250); });
  const dr = h('div', { class: 'mv-drawer mx-drawer', 'data-id': z.id },
    h('div', { class: 'mv-drow mv-caprow' }, h('span', { class: 'n' }, 'Max volume'), cRange, cPct),
    h('div', { class: 'mv-drow mv-delayrow' }, h('span', { class: 'n' }, 'Delay / sync offset'), dRange, h('span', { class: 'mv-numw' }, fine(-1, '−'), num, h('span', { class: 'small dim' }, 'ms'), fine(1, '+'))),
    h('div', { class: 'small dim' }, 'Same settings as Speaker settings.'));
  dr.hidden = !isDrawerOpen(z.id);
  return dr;
}

// ---- Esc leaves the mode; touching a zone box gives it the wheel (DIG §11)
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('keydown', ev => {
    if (!on || ev.key !== 'Escape' || ev.defaultPrevented) return;
    if (document.querySelector('dialog[open], .ctxmenu, .pd42-sheet') || ev.target?.closest?.('input[type=text], textarea, [contenteditable=true]')) return;
    ev.preventDefault(); setMixer(false);
  });
  document.addEventListener('pointerdown', ev => {
    if (!on) return; const box = ev.target?.closest?.('.tree42.mx-on section.qb42[data-leader-id]'); if (!box) return;
    const k = box.dataset.leaderId; if (k === ctlKey) return; ctlKey = k;
    box.closest('.tree42').querySelectorAll('section.qb42.mx-ctl').forEach(e => e.classList.remove('mx-ctl')); box.classList.add('mx-ctl');
  }, true);
}
