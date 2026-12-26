// WavWiz 0.7.2 Announce: hold-to-talk from a PC (0.8.1: a phone TAPS to start and TAPS to stop). Hold the button and talk; when you let go (or tap Send) every speaker in the zone
// (or Everywhere) hears a chime (Settings > Playback, on by default) and then your recording, with the music turned down 12 dB - never paused or skipped - and faded back up.
// 0.8.1 (t2772u-t2773u): RECORD, THEN PLAY. The page records the whole clip first, lets go of the microphone, and only then sends it to the server (WebSocket /ws/announce,
// 16-bit mono PCM), so nothing plays anywhere while you are still talking. Cancel sends nothing. Browsers only open the microphone on a secure page, so a
// phone on plain http:// is offered the https:// address first. Control (and Admin) may announce; View may not.
import { h, toast, getApiZone } from './util.js';
import { icon } from './icons.js';
import { canControl } from './ui.js';
import * as Z from './zones40.js';
import { localPlaybackTargets, peekSharedCtx } from './room.js';
import { createTalker, MAX_TALK_MS } from './announcetalk.js';
import { notePhone } from './phonepause.js';   // Dec 25 2026: tell the lock-screen guard when this page's announcement microphone is open
import { isTapClick } from './hovermode.js';
import { wwSelect } from './wwselect.js';

export const ANNOUNCE_TITLE = 'Hold to announce';
export const TO_KEY = 'wavwiz.announceTo';
export const HOLD_MS = 250;              // a tap shorter than this is not an announcement (no chime for a mis-tap)
export const SHORT_HINT = 'Hold the button while you talk, then let go to send.';
export const INSECURE_TITLE = 'Your phone\'s microphone needs a secure connection';   // F274 W6
export const INSECURE_BODY = 'One-time setup, about 2 minutes. Music and controls keep working without it.';
export const SECURE_SETUP = '/tls/setup?next=app';
export const DUCK_TEXT = 'Your message is recorded first, then plays on the speakers. The music turns down 12 dB while it plays (it never pauses) and fades back after.';
export const VIEW_ONLY = 'Your access is view-only.';

// ---------------------------------------------------------------- pure parts (unit-tested)
/** Where an announcement goes: 'everywhere', or the zone this page controls (null = the house group). */
export const announceTarget = (pref, zone) => pref === 'everywhere' ? 'everywhere' : (zone || null);
/** The WebSocket address for a target, sample rate and chime choice (null = the server's setting). */
export function wsUrl(loc, target, rate, chime = null) {
  const q = new URLSearchParams(); if (target) q.set('zone', target); q.set('rate', String(Math.round(rate) || 48000)); if (chime != null) q.set('chime', chime ? '1' : '0');
  return `${loc.protocol === 'https:' ? 'wss:' : 'ws:'}//${loc.host}/ws/announce?${q}`;
}
/** Float samples (-1..1) to 16-bit little-endian PCM, clipped. */
export function toPcm16(f32) {
  const o = new Int16Array(f32.length);
  for (let i = 0; i < f32.length; i++) { const v = Math.max(-1, Math.min(1, f32[i])); o[i] = v < 0 ? Math.round(v * 32768) : Math.round(v * 32767); }
  return o;
}
/** Peak of a block as 0..1 for the little level bar. */
export const levelOf = f32 => { let p = 0; for (let i = 0; i < f32.length; i++) { const a = Math.abs(f32[i]); if (a > p) p = a; } return Math.min(1, p * 1.6); };
/** The secure address of this page on the server's HTTPS port (from /tls/info), or null when HTTPS is off. */
export const secureUrl = (info, loc) => info && info.enabled && info.httpsPort ? `https://${info.host || loc.hostname}:${info.httpsPort}/` : null;
/** The live label while recording (nothing plays until you send it). */
/** 0.8.2: shown from the press until the microphone delivers its first audio (iOS can take a second or two the first time). */
export const startLabel = () => 'Starting microphone…';
export const START_HINT = 'wait for Recording, then talk';
export const talkLabel = (target, zoneName) => target === 'everywhere' ? 'Recording for every zone' : `Recording for ${zoneName || 'this zone'}`;
/** The button tooltip, also for someone else announcing. */
export const buttonTitle = (busyBy, target, zoneName, tap = false) => busyBy ? `${busyBy} is announcing` : `${tap ? 'Tap to announce' : ANNOUNCE_TITLE} (${target === 'everywhere' ? 'every zone' : zoneName || 'this zone'})`;
const loadPref = () => { try { return localStorage.getItem(TO_KEY) === 'everywhere' ? 'everywhere' : 'zone'; } catch { return 'zone'; } };
const savePref = v => { try { localStorage.setItem(TO_KEY, v); } catch { /* private mode */ } };

// 0.8.0 t2561u: duck must write the AudioParam (GainNode.gain), not the GainNode. The t2558u
// helper set t.gain.value while localPlaybackTargets() passed the GainNode, so the phone's music
// stayed up for the whole hold and only got quieter when the server ducked the zone stream
// (-12 dB) once the announcement started. iOS Safari also ignores HTMLMediaElement.volume
// (the silent keeper and any media-element path); use .muted. Re-assert after play-and-record
// and getUserMedia, which can reset the graph or route around a stale param. Mute first, keep
// it muted while talking, then ramp back. Never restore a media element to volume 1.
export const RESTORE_RAMP_SEC = 0.2;
export const SILENT_EL_VOL = 0.01;     // designed volume of room.js's lock-screen keeper element
/** A saved <audio> volume: keep 0..just-under-1, never 1 (the session-switch reset). */
export const mediaVolumeToSave = v => (Number.isFinite(v) && v >= 0 && v < 1) ? v : SILENT_EL_VOL;
/** Accept a GainNode or its .gain AudioParam so duck always writes the param that is in the graph. */
export function asAudioParam(g) {
  if (!g) return null;
  const inner = g.gain;
  if (inner && typeof inner === 'object' && 'value' in inner) return inner;
  return g;
}
/** Force local output to 0 without replacing a previously saved restore level. */
export function holdLocal(targets, now = 0) {
  for (const t of targets || []) {
    if (t?.gain) {
      const g = asAudioParam(t.gain);
      try { g.cancelScheduledValues?.(now); } catch { /* old Web Audio */ }
      try { if (typeof g.setValueAtTime === 'function') g.setValueAtTime(0, now); } catch { /* old Web Audio */ }
      g.value = 0;
      if (t.room) t.room._announceDucked = true;
    }
    if (t?.element) {
      try { t.element.volume = 0; } catch { /* some browsers reject volume */ }
      try { t.element.muted = true; } catch { /* ignore */ }   // iOS Safari ignores .volume
    }
  }
}
/** Mute local phone playback immediately. Returns the handles restoreLocal needs. */
export function duckLocal(targets, now = 0) {
  const saved = [];
  for (const t of targets || []) {
    if (t?.gain) {
      const g = asAudioParam(t.gain), prev = Number.isFinite(g.value) ? g.value : 0;
      if (t.room) t.room._announceDucked = true;
      try { g.cancelScheduledValues?.(now); } catch { /* old Web Audio */ }
      try { if (typeof g.setValueAtTime === 'function') g.setValueAtTime(0, now); } catch { /* old Web Audio */ }
      g.value = 0;
      saved.push({ kind: 'gain', gain: g, prev, ctx: t.ctx, room: t.room });
    }
    if (t?.element) {
      const el = t.element, prev = mediaVolumeToSave(el.volume), wasMuted = !!el.muted;
      try { el.volume = 0; } catch { /* some browsers reject volume */ }
      try { el.muted = true; } catch { /* ignore */ }   // iOS Safari ignores .volume
      saved.push({ kind: 'element', element: el, prev, wasMuted });
    }
  }
  return saved;
}
/** Ramp local playback back after announce. Missing / invalid levels become 0 (gain) or SILENT_EL_VOL (element) — never 1. */
export function restoreLocal(saved, { now = 0, rampSec = RESTORE_RAMP_SEC } = {}) {
  for (const s of saved || []) {
    if (s.kind === 'gain' && s.gain) {
      if (s.room) s.room._announceDucked = false;
      const target = Number.isFinite(s.prev) ? s.prev : 0;
      try {
        s.gain.cancelScheduledValues?.(now);
        if (rampSec > 0 && typeof s.gain.linearRampToValueAtTime === 'function') {
          s.gain.setValueAtTime?.(0, now);
          s.gain.linearRampToValueAtTime(target, now + rampSec);
        } else s.gain.value = target;
      } catch { s.gain.value = target; }
    } else if (s.kind === 'element' && s.element) {
      try { s.element.volume = mediaVolumeToSave(s.prev); } catch { /* some browsers reject volume */ }
      try { s.element.muted = !!s.wasMuted; } catch { /* ignore */ }
    }
  }
}

// ---------------------------------------------------------------- live state (one talker per page)
let busyBy = null;
if (typeof window !== 'undefined') window.addEventListener('wavwiz:announce', e => { const d = e.detail || {}; busyBy = d.active ? d.by || 'Someone' : null; document.querySelectorAll('.annbtn').forEach(b => { b.classList.toggle('busy', !!busyBy && !b.classList.contains('talking')); b.title = buttonTitle(busyBy, announceTarget(loadPref(), getApiZone()), Z.current?.()?.name, touchUi()); }); });

/** 0.7.2 t2166u: inside the desktop Player's window (the same test as viz.js inDesktopPlayer, kept here so this module stays light). */
export const inDesktopPlayer = (ua = globalThis.navigator?.userAgent || '') => /WavWizPlayer\//.test(ua);
export function insecureSheet(title = INSECURE_TITLE, again = 'then hold Announce again') {   // 0.7.2 D: also the zone timing check's
  const box = h('div', { class: 'ann-sheet', role: 'dialog', 'aria-label': title },
    h('b', null, title), h('p', { class: 'small' }, INSECURE_BODY + (again ? ` Then ${again.replace(/^then /, '')}.` : '')));   // F274 W6: what it means, what still works, one button
  if (inDesktopPlayer()) {   // 0.7.2 t2166u: no links that strand the desktop Player on the phone set-up page; the 0.7.2 Player allows the mic itself
    box.querySelector('p').textContent = 'This WavWiz Player cannot use the microphone yet. Update the Player to 0.7.2 or later, or use a phone or a browser.';
    box.append(h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn sm', onclick: () => box.remove() }, 'Close')));
    document.body.append(box); return;
  }
  const go = h('a', { class: 'btn sm', href: '#', hidden: true }, 'Switch to secure address');
  const close = h('button', { type: 'button', class: 'btn sm', onclick: () => box.remove() }, 'Close');
  box.append(h('div', { class: 'row wrap' }, h('a', { class: 'btn sm primary', href: SECURE_SETUP }, 'Set up secure connection'), go, close));
  document.body.append(box);
  fetch('/tls/info', { cache: 'no-store' }).then(r => r.json()).then(info => { const u = secureUrl(info, location); if (u) { go.href = u; go.hidden = false; } }).catch(() => { /* keep the check link */ });
}

/** 0.8.1 (t2743u-t2745u): true when this page is driven by touch - a phone or tablet. There a tap starts and the next tap stops (no hold, no pointer capture). */
export const touchUi = () => { try { return !!document.documentElement.classList.contains('handset') || !!globalThis.matchMedia?.('(pointer: coarse)')?.matches; } catch { return false; } };
export const TAP_TITLE = 'Tap to announce';
export const TAP_STOP_HINT = 'tap Send when done';
export const HOLD_STOP_HINT = 'let go to send';
export const STOP_LABEL = 'Send';
export const CANCEL_LABEL = 'Cancel';
export const SENDING_LABEL = 'Sending…';

/** ONE talker for the whole page (announcetalk.js has the state machine and the story of the stuck microphone). Buttons only bind to it. */
let talker = null;
export function pageTalker() {
  if (talker) return talker;
  const setButton = on => document.querySelectorAll('.annbtn').forEach(b => { b.classList.toggle('talking', on); b.setAttribute('aria-pressed', String(on)); });
  const showBanner = (label, onStop, onCancel) => {
    const bar = h('i', { class: 'ann-lvl' });
    const stopBtn = h('button', { type: 'button', class: 'ann-stop', 'aria-label': 'Send the announcement' }, h('span', { class: 'ann-x', 'aria-hidden': 'true' }, '➤'), h('span', { class: 'ann-stoplbl' }, STOP_LABEL));
    const cancelBtn = h('button', { type: 'button', class: 'ann-cancel', 'aria-label': 'Cancel the announcement (nothing is sent)' }, h('span', { class: 'ann-stoplbl' }, CANCEL_LABEL));
    const lbl = h('b', null, label), hint = h('span', { class: 'small dim ann-hint' }, START_HINT);
    const el = h('div', { class: 'ann-live starting', role: 'status', 'aria-live': 'polite', title: 'Tap to send' }, h('span', { class: 'ann-dot' }), lbl, hint, h('span', { class: 'ann-meter' }, bar), cancelBtn, stopBtn);
    el.addEventListener('click', ev => { ev.preventDefault(); ev.stopPropagation(); onStop(); });          // the whole pill and the Send button both send
    cancelBtn.addEventListener('click', ev => { ev.preventDefault(); ev.stopPropagation(); onCancel?.(); });
    el.addEventListener('pointerdown', ev => ev.stopPropagation());
    const esc = ev => { if (ev.key === 'Escape') { ev.preventDefault(); onCancel?.(); } };
    document.addEventListener('keydown', esc, true);                                                      // Esc cancels (a PC holding the button)
    document.body.append(el);
    const off = () => document.removeEventListener('keydown', esc, true);
    return {
      setLevel: p => { bar.style.width = Math.round(p * 100) + '%'; },
      setPhase: (kind, text) => {
        if (kind === 'live') { el.classList.remove('starting'); lbl.textContent = text || label; hint.textContent = touchUi() ? TAP_STOP_HINT : HOLD_STOP_HINT; return; }
        if (kind !== 'sending') return; off(); el.classList.add('sending'); el.title = ''; lbl.textContent = SENDING_LABEL; el.setAttribute('aria-label', SENDING_LABEL); bar.style.width = '0'; },   // the mic is released: a short "Sending…"
      close: () => { off(); el.classList.add('done'); el.setAttribute('aria-hidden', 'true'); setTimeout(() => el.remove(), 900); },
    };
  };
  const buildGraph = (ctx, stream, onBlock) => {
    const src = ctx.createMediaStreamSource(stream), proc = ctx.createScriptProcessor(2048, 1, 1), sink = ctx.createGain(); sink.gain.value = 0;
    src.connect(proc); proc.connect(sink); sink.connect(ctx.destination);     // a muted sink: the processor runs, nothing is played back
    proc.onaudioprocess = ev => onBlock(ev.inputBuffer.getChannelData(0));
    return { disconnect() { proc.onaudioprocess = null; for (const n of [src, proc, sink]) { try { n.disconnect(); } catch { /* gone */ } } } };   // WebKit keeps the mic indicator while a source node is connected
  };
  talker = createTalker({
    holdMs: HOLD_MS, maxMs: MAX_TALK_MS, shortHint: SHORT_HINT,
    now: () => Date.now(), setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: t => clearTimeout(t), setInterval: (f, ms) => setInterval(f, ms), clearInterval: t => clearInterval(t),
    secure: () => !!window.isSecureContext && !!navigator.mediaDevices?.getUserMedia, insecure: () => insecureSheet(),
    target: () => announceTarget(loadPref(), getApiZone()), startLabel, label: target => talkLabel(target, Z.current?.()?.name),
    targetAlive: target => { if (!target || target === 'everywhere') return true; const list = Z.choicesNow?.() || []; return !list.length || list.some(c => c.id === target || c.playbackId === target || c.key === target); },   // HWMP-102: Premium sends a zone as "g:<id>" (= the choice key)
    isHidden: () => document.visibilityState === 'hidden',
    toast, setButton, setSending: on => { notePhone(on ? 'announce-send' : 'announce-done'); document.querySelectorAll('.annbtn').forEach(b => b.classList.toggle('sending', on)); }, showBanner, buildGraph, level: levelOf, pcm: x => toPcm16(x).buffer,
    // Mute the phone's own music first (0.8.0 t2558u), then switch the session and ask for the mic in the same press (iOS keeps the user gesture).
    duck: () => duckLocal(localPlaybackTargets(), peekSharedCtx()?.currentTime || 0),
    hold: () => holdLocal(localPlaybackTargets(), peekSharedCtx()?.currentTime || 0),   // t2561u: the session switch / getUserMedia can reset the gain
    audioSession: type => { notePhone(type === 'play-and-record' ? 'announce-start' : 'announce-mic-end'); if (navigator.audioSession) navigator.audioSession.type = type; },
    restore: (saved, { ctx, shared }) => restoreLocal(saved, { now: shared ? (ctx?.currentTime || 0) : 0 }),
    getUserMedia: () => navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } }),
    // Reuse the phone speaker's AudioContext when it exists: a second context on iOS can glitch the first one's volume. Never close the shared one.
    context: () => {
      const shared = peekSharedCtx(); if (shared) return { ctx: shared, shared: true };
      const AC = window.AudioContext || window.webkitAudioContext;
      try { return { ctx: new AC({ sampleRate: 48000, latencyHint: 'interactive' }), shared: false }; } catch { return { ctx: new AC({ latencyHint: 'interactive' }), shared: false }; }
    },
    openWs: (target, rate) => { const ws = new WebSocket(wsUrl(location, target, rate)); ws.binaryType = 'arraybuffer'; return ws; },
  });
  // The microphone must not outlive the page being visible (a hidden page drops the recording, nothing is sent).
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') talker.onHidden(false); });
  window.addEventListener('pagehide', () => talker.onHidden());
  window.addEventListener('freeze', () => talker.onHidden());
  return talker;
}

// ---------------------------------------------------------------- one tap starts it (iPhone Home Screen app, t2775u)
// The tap used to be handled by a click listener ON the button, and only when THAT button had seen the touch pointerdown. The Devices list redraws often (zones, status,
// the phone speaker unlocking on the first tap anywhere), which replaces the button: the pointerdown landed on the old one, the click on the new one, which had never
// seen a touch and ignored it - so the first tap did nothing and the second worked. Now the pointer type is remembered once per page and ONE capture-phase click
// listener on the document handles every Announce button, old or new. A mouse or pen still holds (pointerdown / pointerup) and a keyboard uses keydown / keyup.
let lastPointerType = '', tapInstalled = false;
export function installTapDelegate() {
  if (tapInstalled || typeof document === 'undefined') return; tapInstalled = true;
  document.addEventListener('pointerdown', ev => { lastPointerType = ev.pointerType || ''; }, { capture: true, passive: true });
  document.addEventListener('click', ev => {
    const b = ev.target?.closest?.('.annbtn'); if (!b || b.disabled || b.classList.contains('ro')) return;
    const pt = lastPointerType; lastPointerType = '';
    if (!isTapClick(pt, ev.pointerType, touchUi())) return;
    ev.preventDefault(); ev.stopPropagation(); pageTalker().toggle();
  }, true);
}

/** The Announce button (hold to talk) + its "to" picker: This zone / Everywhere. View-only users see it disabled. */
export function announceButton(S, { compact = false } = {}) {
  const can = canControl(S), name = () => Z.current?.()?.name;
  const btn = h('button', { type: 'button', class: 'btn sm annbtn' + (compact ? ' compact' : ''), 'aria-label': ANNOUNCE_TITLE, 'aria-pressed': 'false', title: can ? buttonTitle(busyBy, announceTarget(loadPref(), getApiZone()), name(), touchUi()) : VIEW_ONLY },
    icon('mic'), compact ? null : h('span', { class: 'annlbl' }, 'Announce'));
  if (!can) { btn.disabled = true; btn.classList.add('ro'); btn.setAttribute('aria-disabled', 'true'); return h('span', { class: 'annwrap annpill' }, btn); }
  const t = pageTalker();
  // 0.8.1 (t2743u-t2745u): a phone TAPS (tap to start, tap again - or tap the banner / its Stop - to stop); a mouse, pen or keyboard still HOLDS.
  // The talker is shared by the whole page, so a Devices redraw that replaces this button can never orphan a running announcement.
  let lastType = 'mouse', press = null;
  if (touchUi()) { btn.setAttribute('aria-label', TAP_TITLE); }
  if (t.state() !== 'idle') { btn.classList.add('talking'); btn.setAttribute('aria-pressed', 'true'); }
  btn.addEventListener('pointerdown', ev => {
    lastType = ev.pointerType || 'mouse';
    if (lastType === 'touch') return;                                      // handled by click: a tap, not a hold (iOS never delivers a reliable pointerup here)
    if (ev.button !== 0) return; ev.preventDefault(); try { btn.setPointerCapture(ev.pointerId); } catch { /* old browser */ }
    press = t.start('hold');
  });
  for (const e of ['pointerup', 'pointercancel', 'lostpointercapture', 'touchcancel']) btn.addEventListener(e, () => { if (lastType !== 'touch' && press) { const p = press; t.stop(p); press = null; } });
  installTapDelegate();   // 0.8.1 (t2775u): a phone TAP is handled once for the whole page (below), so a Devices redraw between the finger going down and the click can never lose it
  btn.addEventListener('keydown', ev => { if (ev.key === ' ' || ev.key === 'Enter') { ev.preventDefault(); ev.stopPropagation(); if (!ev.repeat) press = t.start('hold'); } });
  btn.addEventListener('keyup', ev => { if (ev.key === ' ' || ev.key === 'Enter') { ev.preventDefault(); ev.stopPropagation(); if (press) { t.stop(press); press = null; } } });
  btn.addEventListener('contextmenu', ev => ev.preventDefault());
  const to = h('button', { type: 'button', class: 'btn sm anntobtn', 'aria-haspopup': 'menu', 'aria-label': 'Announce to', title: 'Announce to this zone or every zone' }, icon('chevD'));
  to.addEventListener('click', ev => {
    ev.stopPropagation(); document.querySelector('.ann-menu')?.remove();
    const pick = v => { savePref(v); m.remove(); btn.title = buttonTitle(busyBy, announceTarget(v, getApiZone()), name(), touchUi()); toast(v === 'everywhere' ? 'Announcements go to every zone' : 'Announcements go to the zone you control'); };
    const cur = loadPref(), r = to.getBoundingClientRect();
    const m = h('div', { class: 'ann-menu', role: 'menu' },
      h('button', { type: 'button', role: 'menuitemradio', 'aria-checked': String(cur === 'zone'), onclick: () => pick('zone') }, `This zone${name() ? ' (' + name() + ')' : ''}`),
      h('button', { type: 'button', role: 'menuitemradio', 'aria-checked': String(cur === 'everywhere'), onclick: () => pick('everywhere') }, 'Everywhere'),
      h('p', { class: 'small dim' }, DUCK_TEXT));
    m.style.top = Math.round(r.bottom + 4) + 'px'; m.style.right = Math.max(8, Math.round(window.innerWidth - r.right)) + 'px';
    document.body.append(m); setTimeout(() => document.addEventListener('pointerdown', function out(e) { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('pointerdown', out, true); } }, true));
  });
  return h('span', { class: 'annwrap annpill' }, btn, to);   // 0.8.1 (t2708u): one pill - Announce | divider | To arrow (still two real buttons)
}

/** Settings > Playback: the chime switch (admins). */
export function announceSettingsRow(settings, admin, put) {
  const on = settings['announce.chime'] !== false;
  return h('div', { class: 'setrow', id: 'set-announce' },
    h('div', { class: 'grow' }, h('div', null, 'Chime before announcements'), h('div', { class: 'small dim' }, DUCK_TEXT + ' Hold Announce in Devices to talk.'),
      h('span', { class: 'setterms', hidden: true }, 'announce announcement intercom talk speak hold to talk chime ding duck page')),
    h('label', { class: 'switch' }, h('input', { type: 'checkbox', role: 'switch', checked: on, disabled: !admin, 'aria-label': 'Chime before announcements', 'data-setting': 'announce.chime',
      onchange: async ev => { try { await put({ 'announce.chime': ev.target.checked }); } catch (e) { ev.target.checked = !ev.target.checked; toast(e.message, true); } } }), h('span', { 'aria-hidden': 'true' })));
}

/** 0.8.2 Settings > Playback: how loud an announcement is next to the music. The server matches the chime and voice to the music's loudness (0 dB = about the same);
 *  this is only the offset. */
export const LEVEL_KEY = 'announce.levelDb';
export const LEVEL_CHOICES = [[-6, 'Quieter (−6 dB)'], [-3, 'A little quieter (−3 dB)'], [0, 'Same loudness as the music'], [3, 'A little louder (+3 dB)'], [6, 'Louder (+6 dB)']];
export const levelChoice = v => { const n = Number(v); if (!Number.isFinite(n)) return 0; return LEVEL_CHOICES.reduce((b, [d]) => Math.abs(d - n) < Math.abs(b - n) ? d : b, 0); };
export function announceLevelRow(settings, admin, put) {
  const sel = wwSelect({ label: 'Announcement loudness', value: levelChoice(settings?.[LEVEL_KEY]), disabled: !admin, options: LEVEL_CHOICES.map(([value, label]) => ({ value, label })),
    onChange: async (v, b) => { try { await put({ [LEVEL_KEY]: Number(v) }); } catch (e) { b.value = levelChoice(settings?.[LEVEL_KEY]); toast(e.message, true); } } });
  return h('div', { class: 'setrow', id: 'set-announce-level' },
    h('div', { class: 'grow' }, h('div', null, 'Announcement loudness'), h('div', { class: 'small dim' }, 'Announcements are matched to the music\'s loudness, so they are not much louder or quieter than what is playing. Nudge it here if your speakers need it.'),
      h('span', { class: 'setterms', hidden: true }, 'announce announcement loudness volume level quieter louder intercom page')), sel);
}
