// 0.8.1 HWMP-35: ONE client volume store. Every volume control in the page reads the live levels from S.zones through here, writes through here,
// and is repainted IN PLACE from here - so a zone / Master move shows on every speaker bar at once (and a speaker move on its zone bar),
// on every open surface (Devices cards, the Volume Mixer, the phone sheet, remote, TV) without a re-render, a lost drawer or a jumping slider.
// - setLocal(): optimistic levels on the live S.zones rows; a server read that is older than the move cannot put them back for HOLD_MS (reconcile)
// - shiftZone() / scaleMaster(): the server's own math (ZoneManager.DevicesVolume = ZoneVolume.Shift/Valid/Real + room cap; ZoneManager.Master)
// - volSpeaker(): one speaker's level, latest-wins send (latest.js)
// - watchVol(el, paint, busy) + paintVolumes(): subscribed controls patch themselves; the one being dragged / typed in (busy) is left alone
import { api, toast } from './util.js';
import { sendLatest } from './latest.js';
import { isDragging } from './slider.js';
import { zoneBpLocked } from './bitperfect.js';   // 0.8.1 HWMP-36: a fixed 100 % bit-perfect speaker is not scaled (server: ZoneManager.IsFixedBitPerfect)

export const HOLD_MS = 1500, BUSY_MS = 700, GESTURE_MS = 1200;
let S = null;
const held = new Map();   // speaker id -> { v, until }: a local move the server has not echoed yet
const virt = new Map();   // zone id -> { ids, virt }: the server's virtual levels (offsets kept below 0 / above 100), mirrored
export const bindVol = st => { S = st; virt.clear(); held.clear(); };
const zonesNow = () => S?.zones || [];
export const speaker = id => zonesNow().find(z => String(z.id) === String(id)) || null;
/** The room cap that Patch applies to every write (locked max volume), else 100. */
export const capOf = z => (z && z.volLocked && z.volCap != null && +z.volCap < 100 ? Math.max(0, Math.min(100, +z.volCap)) : 100);
const r2 = v => Math.round(v * 100) / 100;
const clamp = (v, a = 0, b = 100) => Math.max(a, Math.min(b, +v || 0));
export const avgLevel = vols => (vols.length ? Math.round(vols.reduce((a, v) => a + v, 0) / vols.length) : 0);
export const maxLevel = vols => (vols.length ? Math.round(Math.max(...vols)) : 0);
/** The level a speaker's bar shows: 100 while it plays bit-perfect at a fixed 100 % (its saved level is kept underneath), else its own level. */
export const shownLevel = z => (zoneBpLocked(z) ? 100 : Math.round(z.volume));
/** Speakers a zone / Master / Now Playing move may change (a fixed 100 % bit-perfect speaker is left alone, its saved level kept). */
export const unlocked = zs => (zs || []).filter(z => z && !zoneBpLocked(z));
export const masterNow = () => maxLevel(unlocked(zonesNow().filter(z => z.enabled)).map(z => z.volume));

/** Server mirror (pure): DevicesVolume. prevVirt is reused only while every real level still equals its clamped virtual one (ZoneVolume.Valid). */
export function shiftZone(actual, target, caps = [], prevVirt = null) {
  if (!actual.length) return { virt: [], real: [] };
  const valid = Array.isArray(prevVirt) && prevVirt.length === actual.length && prevVirt.every((p, i) => Math.abs(clamp(p) - actual[i]) < 0.02);
  const base = valid ? prevVirt : actual.slice(), d = clamp(target) - base.reduce((a, v) => a + v, 0) / base.length;
  const nv = base.map(v => r2(v + d));
  return { virt: nv, real: nv.map((v, i) => r2(Math.min(clamp(v), caps[i] ?? 100))) };
}
/** Server mirror (pure): Master - every speaker that is on, in proportion to the loudest (all equal to target from silence), then the room cap. */
export function scaleMaster(vols, target, caps = []) {
  const loud = vols.length ? Math.max(...vols) : 0, t = clamp(target);
  return vols.map((v, i) => r2(Math.min(clamp(loud <= 0.0001 ? t : v * (t / loud)), caps[i] ?? 100)));
}

/** Optimistic local levels {id: v}: the live rows take them now, stale reads keep them for HOLD_MS, every subscribed control repaints. */
export function setLocal(map, now = Date.now()) {
  // HWMP-36: never write the saved level of a fixed 100 % bit-perfect speaker (the bar shows 100; the saved level comes back when it unlocks)
  for (const [id, v] of Object.entries(map || {})) { const z = speaker(id); if (!z || zoneBpLocked(z)) continue; z.volume = v; held.set(String(id), { v, until: now + HOLD_MS }); }
  paintVolumes();
}
/** Levels already written onto the live rows by a caller (the phone max writer): hold + repaint them. */
export const touched = ids => setLocal(Object.fromEntries((ids || []).map(id => [id, speaker(id)?.volume]).filter(([, v]) => Number.isFinite(v))));
/** A fresh /zones read: a speaker moved here in the last HOLD_MS keeps the local level (the server echo follows); the rest is the server's. */
export function reconcile(fresh, now = Date.now()) {
  for (const z of fresh || []) { const k = String(z.id), hv = held.get(k); if (hv && now < hv.until) z.volume = hv.v; }
  for (const [k, hv] of held) if (now >= hv.until) held.delete(k);
  return fresh;
}
export const heldIds = (now = Date.now()) => [...held].filter(([, hv]) => now < hv.until).map(([k]) => k);

/** A zone slider (one zone, or the zones of a linked box: each moves its own speakers, like the server) - optimistic only; the caller sends. */
export function previewZone(groups, target) {
  const out = {};
  for (const g of groups || []) {
    const ids = (g?.deviceIds || []).filter(id => speaker(id) && !zoneBpLocked(speaker(id))); if (!ids.length) continue;
    const zs = ids.map(speaker), m = virt.get(String(g.id));
    const r = shiftZone(zs.map(z => +z.volume || 0), target, zs.map(capOf), m && m.ids.join() === ids.join() ? m.virt : null);
    virt.set(String(g.id), { ids, virt: r.virt }); ids.forEach((id, i) => { out[id] = r.real[i]; });
  }
  setLocal(out); return out;
}
/** Master (bar, mini, media keys) - optimistic only; the caller sends. One gesture scales from the levels it started on (no rounding drift). */
let mBase = null;
export function previewMaster(target, now = Date.now()) {
  if (!mBase || now - mBase.at > GESTURE_MS) { const on = zonesNow().filter(z => z.enabled && !zoneBpLocked(z)); mBase = { ids: on.map(z => z.id), vols: on.map(z => +z.volume || 0), caps: on.map(capOf) }; }
  mBase.at = now; const nv = scaleMaster(mBase.vols, target, mBase.caps), out = {};
  mBase.ids.forEach((id, i) => { out[id] = nv[i]; }); setLocal(out, now); return out;
}
/** One speaker: optimistic + a latest-wins PATCH (one in flight per speaker, the newest level follows). */
const tmr = new Map();
export function volSpeaker(id, v, delay = 90) {
  const z = speaker(id); if (zoneBpLocked(z)) return shownLevel(z);   // HWMP-36: locked - no move, no PATCH
  v = Math.round(Math.min(clamp(v), capOf(z))); setLocal({ [id]: v });
  clearTimeout(tmr.get(id)); tmr.set(id, setTimeout(() => { tmr.delete(id); sendLatest(`PATCH /zones/${id}`, () => api(`/zones/${id}`, { method: 'PATCH', body: { volume: v } }), e => { try { toast(e.message, true); } catch { /* node */ } }); }, delay));
  return v;
}

// ---- subscribers: any element with data-volw repaints from the store; an input the user is moving right now is skipped
export const markBusy = input => { if (input) input._volAt = Date.now(); };
export const isBusy = input => !!input && ((input._volAt && Date.now() - input._volAt < BUSY_MS) || isDragging(input));
export function watchVol(el, paint, busy) { el.setAttribute('data-volw', ''); el._volPaint = paint; el._volBusy = busy; return el; }
export function paintVolumes(root = typeof document !== 'undefined' ? document : null) {
  let n = 0;
  if (root?.querySelectorAll) for (const el of root.querySelectorAll('[data-volw]')) { try { if (el._volBusy?.()) continue; el._volPaint?.(); n++; } catch (e) { console.error(e); } }
  // the plain % on a Devices speaker row (no slider): its row carries the speaker id
  if (root?.querySelectorAll) for (const el of root.querySelectorAll('.sp42-v')) { let r = el.parentNode; while (r && !(r.getAttribute && r.getAttribute('data-device-id') != null)) r = r.parentNode; const z = r && speaker(r.getAttribute('data-device-id')); if (z) { const t = shownLevel(z) + '%'; if (el.textContent !== t) el.textContent = t; n++; } }
  try { window.dispatchEvent(new CustomEvent('wavwiz:vol')); } catch { /* node */ }
  return n;
}
