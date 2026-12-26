// Dec 13 2026 (Trevor, iPhone Home Screen app): "Plays audio" only stored wavwiz.remoteOnly='0' - Premium never started the browser speaker, so the
// phone never showed up in Zones, Unassigned or Add speaker > Browser. This starts the same browser player classic 0.8.4 uses (js/room.js:
// /ws/room wire frames + /ws/clock sync, one live speaker per browser, the iOS "Tap anywhere to start sound" unlock), driven by the Premium switch.
// '0' = this device plays audio (joins as a speaker); anything else = remote only (silent). Never in the WavWiz Player window (it plays through Windows).
import { unlockTarget } from './unlockrule.js';
import { startPhoneAsDevice, stopPhoneDevice, unlockAudio, defaultRoomName, getPhoneDevice, isPlayerUa, peekSharedCtx as peekCtx } from '/js/room.js';
import { setPhoneRole } from '/js/calmic-core.js';

export const PLAYS_KEY = 'wavwiz.remoteOnly';
const WANT = 'wavwiz.webRoom.autojoin';
// HWMP-122 (Trevor, Dec 20 2026): "The player should default to playing audio and not be a remote" - unset means Plays audio; only an explicit Remote only ('1') is silent.
export const playsHere = () => { try { return localStorage.getItem(PLAYS_KEY) !== '1'; } catch { return true; } };

export function installPlayer5({ toast, refresh, isPhone, S }) {
  let retry = null;
  const start = () => {
    clearTimeout(retry);
    return startPhoneAsDevice(defaultRoomName())
      .then(() => refresh && refresh())
      .catch(e => { toast && toast((e && e.message) || 'This device could not join as a speaker.', true); retry = setTimeout(() => { if (playsHere() && !getPhoneDevice()?.running) start(); }, 5000); });
  };
  const mark = on => {
    try { localStorage.setItem(PLAYS_KEY, on ? '0' : '1'); localStorage.setItem(WANT, on ? '1' : '0'); } catch { /* private mode */ }
    if (isPhone()) setPhoneRole(localStorage, on ? 'speaker' : 'remote');
  };
  /** Call synchronously from the tap/click on "Plays audio" / "Remote only": unlocking audio needs the user's gesture on iOS. */
  function setPlays(on) {
    if (isPlayerUa()) {
      clearTimeout(retry);
      toast && toast('WavWiz Player already plays audio on this PC natively.');
      return Promise.resolve();
    }
    mark(on);
    if (on) { unlockAudio(); return start(); }
    clearTimeout(retry);
    return stopPhoneDevice().then(() => refresh && refresh()).catch(() => {});
  }
  // at load: rejoin if this device was set to play (iOS shows "Tap anywhere to start sound" until the first tap unlocks audio)
  if (!isPlayerUa() && playsHere()) setTimeout(start, 150);
  return { setPlays, playsHere, isPlayerApp: isPlayerUa, device: () => getPhoneDevice() };
}

// Dec 14 2026 (Trevor, iPhone Home Screen app: "It keeps asking tap to play as a speaker on my phone").
// Classic js/room.js shows its full-screen "Tap anywhere to start sound" overlay whenever the shared AudioContext is not running: right after
// joining on load, and again on every AudioContext statechange away from running (iOS suspends / interrupts it when the app goes to the
// background, a call comes in, another app plays...). In Premium that overlay is never shown. Instead:
// - any touch / click / key anywhere (capture phase) silently resumes the AudioContext and the silent media element (unlockAudio);
// - coming back to the app or a reconnect tries a silent resume, never a prompt;
// - a small chip "Tap to play on this phone" appears only if this phone is in a zone that is playing now AND the audio is still locked
//   2.5 s after that started (so the user had a chance to tap). Tapping it unlocks; its x dismisses it for this session until playback
//   to this phone stops and starts again.
const GRACE_MS = 2500;
export function installUnlock5({ S, isPhone }) {
  const premium = () => document.documentElement.classList.contains('pm');
  let chip = null, dismissed = false, wasTarget = false, since = 0, offSince = 0, timer = null, gestureSeen = false;
  const ctx = () => { try { return peekCtx(); } catch { return null; } };
  // 0.1.9 live test: a phone that plays here but whose AudioContext does not exist yet (never started after a reload) is locked too.
  const locked = () => { const c = ctx(); if (c) return c.state !== 'running'; return !!dev()?.running; };
  const dev = () => getPhoneDevice();
  function me() {
    let id = null; try { id = localStorage.getItem('wavwiz.webRoom.id'); } catch { /* private mode */ }
    return id && S ? (S.devices || []).find(d => d.playerId === id) : null;
  }
  /** this phone is assigned to a zone whose playback is playing right now */
  function target() {
    let id = null; try { id = localStorage.getItem('wavwiz.webRoom.id'); } catch { /* private mode */ }
    return unlockTarget({ groups: S.groups, devices: S.devices, zone: S.zone, now: S.now, myPlayerId: id, running: !!dev()?.running, plays: playsHere(), queues: S.qstate?.queues });
  }
  function hideChip() { chip?.remove(); chip = null; }
  function showChip() {
    if (chip) return;
    chip = document.createElement('div'); chip.className = 'pm-unlockchip'; chip.setAttribute('role', 'status');
    chip.innerHTML = '<button type="button" class="go">▶ Tap to play on this phone</button><button type="button" class="x" aria-label="Dismiss">✕</button>';
    chip.querySelector('.go').addEventListener('click', () => { unlockAudio(); setTimeout(update, 300); });
    chip.querySelector('.x').addEventListener('click', e => { e.stopPropagation(); dismissed = true; hideChip(); });
    document.body.append(chip);
  }
  function update() {
    clearTimeout(timer);
    if (!premium()) return;
    document.querySelectorAll('.phone-unlock').forEach(o => o.remove());   // the classic full-screen overlay never shows in Premium
    const t = target();
    if (t) {
      if (!wasTarget) { dismissed = false; since = Date.now(); }         // playback to this phone started (again): a new chance
      wasTarget = true; offSince = 0;
    } else if (wasTarget) {                                            // only a real stop (3 s) ends this playback, not a momentary state update
      if (!offSince) offSince = Date.now();
      else if (Date.now() - offSince > 3000) { wasTarget = false; offSince = 0; }
    }
    if (!t || !locked() || dismissed) { hideChip(); return; }
    const wait = GRACE_MS - (Date.now() - since);
    if (wait > 0) { hideChip(); timer = setTimeout(update, wait + 20); return; }
    showChip();
  }
  // silent unlock / resume on any user gesture, everywhere (capture phase, never blocks the tap)
  const onGesture = e => {
    if (!premium()) return;
    gestureSeen = true;
    const d = dev(); if (!d?.running && !ctx()) return;
    if (locked() || d?.running && !d.audioReady) unlockAudio();
    setTimeout(update, 250);
  };
  for (const ev of ['touchend', 'pointerup', 'click', 'keydown']) document.addEventListener(ev, onGesture, { capture: true, passive: true });
  // back from the background / reconnect: try to resume silently; iOS may refuse without a gesture, then the next tap resumes it
  const silentResume = () => { const c = ctx(); if (c && c.state !== 'running' && dev()?.running) { try { c.resume().catch(() => {}); } catch { /* needs a gesture */ } } setTimeout(update, 400); };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) silentResume(); });
  addEventListener('pageshow', silentResume);
  addEventListener('online', silentResume);
  new MutationObserver(() => { if (document.querySelector('.phone-unlock')) update(); }).observe(document.documentElement, { childList: true, subtree: true });
  setInterval(update, 1000);
  update();
  return { update, locked, target, gestureSeen: () => gestureSeen };
}
