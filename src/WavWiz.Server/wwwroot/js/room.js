import { speakerRegistry } from './speakerreg.js';
import { h, api, toast, dialog } from './util.js';
import { MSG, FrameParser, encodeJson, decodeJson, decodeAudio, decodeEpoch } from './wire.js';
import { OffsetEstimator, pairClocks, pairClocksEdge, outputDelaySec, ctxTimeFor, FrameScheduler, roomHealth, volumeToGain, retimeFrames } from './roomsched.js';
import { makeChirpPattern, scheduleChirpOnScheduler } from './chirppattern.js';
import { environment } from './calerrors.js';
import { openOnce, backoffMs } from './wsconn.js';
import { isPhoneUa, isTvUa, isPlayerUa, wantsAutoJoin, deviceName } from './phonejoin.js';
import { phoneRole, setPhoneRole } from './calmic-core.js';
import { isRemote } from './remotemode.js';
import { EqChain, eqPlan } from './roomeq.js';
import { notePhone } from './phonepause.js';
import { silentWav } from './silentwav.js';   // 0.8.0 t2279u   // 0.7.1 t2044u/t2045u: interruptions drop out only this phone
export { isPhoneUa, isTvUa, isPlayerUa, wantsAutoJoin, deviceName };

const sleep = ms => new Promise(r => setTimeout(r, ms));
const idKey = 'wavwiz.webRoom.id', nameKey = 'wavwiz.webRoom.name', wantKey = 'wavwiz.webRoom.autojoin';
export function roomId() { let id = localStorage.getItem(idKey); if (!id) { id = 'web-' + [...crypto.getRandomValues(new Uint8Array(6))].map(b => b.toString(16).padStart(2, '0')).join(''); localStorage.setItem(idKey, id); } return id; }
/** 0.7.1 t2044u: after a call / another app, start the silent element again so the phone keeps playing as media (rejoin). */
let silentHeld = false;   // HWMP-171: held = the controlled zone is paused / stopped (Premium phones), so the silent element stays paused
/** 0.7.1 t2044u: after a call / another app, start the silent element again so the phone keeps playing as media (rejoin). Not while the zone is paused (HWMP-171). */
export function resumeSilent() { try { if (!silentHeld && silentEl?.paused) { const p = silentEl.play(); p && p.catch(() => {}); } } catch { /* optional */ } }
/** HWMP-171 (Trevor, Dec 24 2026, iPhone lock screen showed Pause while the app was paused): on a phone that plays audio, this silent element is the page's
 * Now Playing media, and it kept looping after the zone was paused, so iOS kept showing Pause (and a 60 s timeline). Premium's media5.js reports the zone state (wavwiz:lockstate) from its
 * sync(): held = true while the controlled zone is not playing pauses the element (iOS then shows Play); held = false when it plays again restarts it.
 * Its pause event reaches phonepause.js like any other; Premium's lock-screen handlers are not filtered by phonepause.js. Classic never calls this, so it is unchanged. */
export function holdSilent(held) {
  held = !!held;
  const changed = held !== silentHeld;
  silentHeld = held;
  if (!silentEl) return;
  try {
    if (held) { if (!silentEl.paused) pauseSilentSelf(); }
    else if (changed && silentEl.paused) { const p = silentEl.play(); p && p.catch(() => {}); }
  } catch { /* optional */ }
}
// HWMP-171: Premium (premium/media5.js sync) reports whether the controlled zone plays; only Premium sends this, so classic is unchanged.
try { if (typeof window !== 'undefined') window.addEventListener?.('wavwiz:lockstate', e => holdSilent(!e?.detail?.playing)); } catch { /* optional */ }
function pauseSilentSelf() { if (!silentEl || silentEl.paused) return; try { silentEl.pause(); } catch { /* optional */ } }
/** 0.2.0 item 1: every browser names itself from its user agent ("LG TV browser", "iPhone", "Chrome on Windows"); an admin can rename it in Devices. */
export function defaultRoomName() { let n = null; try { n = localStorage.getItem(nameKey); } catch { /* ignore */ } return n || deviceName(); }

/**
 * The phone (or any browser) as a WavWiz device. It speaks the same wire frames as the Windows player over /ws/room, keeps its clock aligned to the
 * server through /ws/clock, and starts every 20 ms frame on the AudioContext timeline at (server playAt - the device's delay).
 * HONEST LIMITS (shown in the UI): a web page cannot keep playing when the phone locks or another app opens (iOS stops it within seconds; Android Chrome
 * often continues with a media notification). Sync depends on the Wi-Fi and on the delay you set by ear; typical error is a few ms to a few tens of ms.
 */
export class PhoneRoom {
  constructor({ name, onState }) { this.name = name; this.onState = onState || (() => {}); this.sched = new FrameScheduler(); this.est = new OffsetEstimator(40); this.zone = { volume: 1, muted: false, enabled: true, latencyMs: 0, source: 'none', notCalibrated: true }; this.buffered = 0; this.stats = { frames: 0, late: 0 }; this.epoch = 0; this.sources = []; this.state = { state: 'starting', text: 'Starting…' }; this.running = false; }

  emit(extra = {}) {
    const hs = roomHealth({ wsOpen: this.ws?.readyState === 1, ctxState: this.ctx?.state, hidden: document.hidden, bufferMs: this.buffered, clockReady: this.est.ready });
    this.state = { ...hs, ...extra }; this.onState({ ...this.state, zone: this.zone, rtt: this.est.rttUs, stats: { ...this.sched.stats, ...this.stats } });
  }

  /** 0.0.7: the network side starts at once (no gesture needed); the sound starts as soon as the shared AudioContext is unlocked by a tap
   * anywhere (see unlockAudio). It never throws just because iOS has not unlocked audio yet: the device joins, shows "Tap to start sound"
   * and plays from the first tap. Only one AudioContext ever exists per page (iOS allows very few; 0.0.6 leaked one per attempt). */
  async start() {
    const env = environment();
    if (!env.hasCtx) throw new Error('This browser has no Web Audio, so it cannot play audio as a device.');
    this.ctx = sharedCtx();
    this.gain = this.ctx.createGain(); this.gain.connect(this.ctx.destination); this.applyGain();
    this.eq = new EqChain(this.ctx, this.gain); this.applyEq();      // 0.4.3 #10: the speaker's EQ (music only; the test chime stays dry)
    this._onCtx = () => { this.emit(); const st = this.ctx.state; notePhone('ctx', st); if (st === 'running' && this._lastSt && this._lastSt !== 'running') resumeSilent(); if (st === 'running' && this._lastSt && this._lastSt !== 'running') this.resync('ctx ' + this._lastSt + '>running'); this._lastSt = st; }; this._lastSt = this.ctx.state; this.ctx.addEventListener?.('statechange', this._onCtx);   // 0.4.6 F44: suspended / interrupted -> running re-measures
    this.running = true;
    notePhone('active', this.ctx.state);
    this.vis = () => { notePhone(document.hidden ? 'hidden' : 'shown'); this.emit(); if (!document.hidden) this.onVisible().catch(() => {}); };   // F244: a healthy foreground return must not restart scheduled audio
    document.addEventListener('visibilitychange', this.vis);
    this.hide = () => notePhone('hidden'); window.addEventListener?.('pagehide', this.hide);   // t2045u: app switch / leaving
    this.timer = setInterval(() => { this.pairNow(); this.watchdog(); this.sendStatus(); this.emit(); }, 1000);
    this.clockTimer = setInterval(() => this.pingClock(), 1000);
    await this.syncClock(); await this.connect(); this.resync('start');   // F44: the full re-measure runs in the background (start stays as fast as before)
  }
  get audioReady() { return this.ctx?.state === 'running'; }

  /** F244: visibility alone is not a discontinuity. Keep the epoch, offset and queued sources if
   * the context kept running and both links are recent. pairNow handles measured clock drift
   * with an edge re-pair (no schedule reset); real suspend/link loss retains the F44 hard recovery. */
  async onVisible() {
    if (!this.running || document.hidden) return;
    const now = Date.now(), suspended = this.ctx.state !== 'running';
    const recent = t => Number.isFinite(t) && now - t >= 0 && now - t <= 15000;
    const healthy = !suspended && this.ws?.readyState === 1 && this.cws?.readyState === 1 &&
      recent(this.rx) && recent(this.clockRx) && this.est.ready && this.pair;
    this.watchdog(); this.kickNet();
    if (healthy) { this.pairNow(); this.pingClock(); return; }
    if (suspended) { try { await this.ctx.resume(); } catch { return; } }
    if (!this.running || this.ctx.state !== 'running') return;
    await this.resync('visible recovery');
  }

  pairNow() { const reads = []; for (let i = 0; i < 6; i++) reads.push({ ctxSec: this.ctx.currentTime, perfMs: performance.now() }); const p = pairClocks(reads);
    if (!this.pair?.edge || this.ctx.state !== 'running') { this.pair = p; return; }
    // 0.4.6 F44: keep the edge-accurate pairing; only re-anchor when the cheap read disagrees by more than one IO step (the context was restarted)
    const drift = (p.perfUs - this.pair.perfUs) / 1000 - (p.ctxSec - this.pair.ctxSec) * 1000; if ((drift < -2 || drift > 45) && !this._pe) { this._pe = this.pairEdge().finally(() => { this._pe = null; }); }   // audio vs system clock drift: re-pair only (no reset, no gap)
  }
  /** 0.4.6 F44: edge-accurate pairing - polls currentTime for up to ~80 ms and pairs on the moment it steps. */
  async pairEdge() { const reads = [], t0 = performance.now(); while (performance.now() - t0 < 80) { reads.push({ ctxSec: this.ctx.currentTime, perfMs: performance.now() }); if (reads.length % 50 === 0) await new Promise(r => setTimeout(r, 0)); }
    this.pair = pairClocksEdge(reads); return this.pair; }
  /** 0.4.6 F44: every start / resume / wake re-measures (clock offset from fresh samples, edge pairing, output delay) and restarts the schedule,
   *  so the delay the user set stays the same launch after launch. The measurements are logged (console + the last 10 in localStorage). */
  async resync(why = 'start') {
    if (!this.running) return;
    if (this._rs) return this._rs;
    this._rs = (async () => { try {
      this.est.reset(); for (let i = 0; i < 12; i++) { this.pingClock(); await sleep(60); } await sleep(150);
      if (!this.running) return;
      if (this.ctx.state === 'running') await this.pairEdge(); else this.pairNow();
      if (!this.running) return;
      this.dropAudio?.(); this.sched?.reset(); this.epoch = null;
      const d = { at: new Date().toISOString(), why, offsetUs: Math.round(this.est.offsetUs ?? NaN), rttUs: Math.round(this.est.rttUs ?? NaN), samples: this.est.samples.map(x => [Math.round(x.off), Math.round(x.rtt)]),
        baseLatencyMs: +((this.ctx.baseLatency || 0) * 1000).toFixed(2), outputLatencyMs: +((this.ctx.outputLatency || 0) * 1000).toFixed(2), appliedOutMs: +(outputDelaySec(this.ctx) * 1000).toFixed(2),
        pairEdge: !!this.pair?.edge, pairErrMs: this.pair?.errMs ?? null, state: this.ctx.state, sampleRate: this.ctx.sampleRate, userDelayMs: this.zone.latencyMs };
      this.diag = d; try { console.info('[WavWiz sync]', JSON.stringify(d)); const k = 'wavwiz.sync.log', L = JSON.parse(localStorage.getItem(k) || '[]'); L.push(d); localStorage.setItem(k, JSON.stringify(L.slice(-10))); } catch { /* no storage */ }
      this.emit();
    } finally { this._rs = null; } })();
    return this._rs;
  }

  async syncClock() {
    let ws;
    try { ws = await openOnce('/ws/clock'); }
    catch (e) { throw new Error(location.protocol === 'https:' ? 'Could not open the clock connection (' + e.message + '). If this phone has not trusted the WavWiz certificate yet, open the phone set-up page.' : 'Could not open the clock connection to the server (' + e.message + ').'); }
    this.cws = ws; this.clockRx = Date.now();
    ws.onmessage = ev => { this.clockRx = Date.now(); let m; try { m = JSON.parse(ev.data); } catch { return; } if (m.type === 'clock.pong') this.est.add(m.t0, m.t1, m.t2, performance.now() * 1000); };
    ws.onclose = () => { if (this.cws === ws) this.cws = null; if (this.running) this.retryClock(); };
    for (let i = 0; i < 12; i++) { this.pingClock(); await sleep(70); }
    await sleep(300); this.pairNow();
    if (!this.est.ready) throw new Error('Only a few clock replies came back - the Wi-Fi is too unstable right now. Try again closer to the router.');
  }
  retryClock() { clearTimeout(this._crt); this._crt = setTimeout(() => { if (this.running && !this.cws) this.syncClock().then(() => { this.clockTries = 0; if (this.running) this.resync('clock reconnect'); }).catch(() => this.retryClock()); }, backoffMs(this.clockTries = (this.clockTries || 0) + 1)); }
  pingClock() { try { if (this.cws?.readyState === 1) this.cws.send(JSON.stringify({ type: 'clock.ping', seq: ++this.pseq || (this.pseq = 1), t0: performance.now() * 1000 })); } catch { /* reconnect logic handles it */ } }

  async connect() {
    if (!this.running) return;
    const ws = await openOnce('/ws/room', { binary: true }).catch(e => { throw new Error('Could not open the device connection to the server (' + e.message + ').'); });
    this.ws = ws; this.parser = new FrameParser(); this.seq = 0; this.rx = Date.now(); this.netTries = 0;
    ws.onmessage = ev => { this.rx = Date.now(); try { for (const f of this.parser.push(ev.data)) this.onFrame(f); } catch (e) { this.emit({ error: e.message }); try { ws.close(); } catch { /* closing */ } } };
    ws.onclose = () => { if (this.ws === ws) this.ws = null; this.emit(); this.dropAudio(); if (this.running) { this.reconnects = (this.reconnects || 0) + 1; this.retryNet(); } };
    this.send(MSG.Hello, { playerId: roomId(), deviceToken: null, appVersion: 'web', codecs: ['pcm24'], maxRate: 48000, linkType: 'wifi', name: this.name, machineName: 'Web page' });
    this.send(MSG.Outputs, { outputs: [{ endpointId: 'web-speaker', name: isTvUa() ? 'TV speakers' : isPhoneUa() ? 'Phone speaker' : 'Browser audio', kind: 'other', btAddress: null, connected: true, active: true, winLatencyMs: null, codec: null, containerId: null }], reason: 'hello' });
    this.emit();
  }
  retryNet(ms) { clearTimeout(this._nrt); this._nrt = setTimeout(() => { if (this.running && !this.ws) this.connect().catch(() => this.retryNet()); }, ms ?? backoffMs(this.netTries = (this.netTries || 0) + 1)); }
  kickNet() { if (!this.running) return; if (!this.ws) { this.netTries = 0; this.retryNet(50); } if (!this.cws) { this.clockTries = 0; this.retryClock(); } }
  /** The server sends a keepalive every 5 s; 15 s of silence means a half-open Wi-Fi link (common when an iPhone wakes): drop it and reconnect. */
  watchdog() {
    const now = Date.now();
    if (this.ws?.readyState === 1 && now - (this.rx || now) > 15000) { try { this.ws.close(); } catch { /* closing */ } }
    if (this.cws?.readyState === 1 && now - (this.clockRx || now) > 15000) { try { this.cws.close(); } catch { /* closing */ } }
  }
  send(type, body) { try { if (this.ws?.readyState === 1) this.ws.send(encodeJson(type, ++this.seq, body)); } catch { /* socket closing */ } }

  onFrame(f) {
    switch (f.type) {
      case MSG.Welcome: this.welcome = decodeJson(f.payload); this.emit(); break;
      case MSG.Audio: this.onAudio(decodeAudio(f.payload)); break;
      case MSG.Epoch: { const e = decodeEpoch(f.payload); if (e.epoch !== this.epoch || e.us !== this.epochStartUs) { this.epoch = e.epoch; this.epochStartUs = e.us; this.dropAudio(); this.sched.reset(); } break; }  // 0.4.4 F12: another group's epoch can carry the same number - the start time tells them apart
      case MSG.StopAt: { const s = decodeEpoch(f.payload); if (s.epoch !== this.epoch) break; this.stopAtUs = s.us; this.stopSoon(s.us); break; }  // 0.4.4 F12: ignore STOP_AT from a group we just left
      case MSG.ZoneUpdate: { const z = decodeJson(f.payload); const prevLat = this.zone.latencyMs; this.zone = { volume: z.volume ?? 1, muted: !!z.muted, enabled: z.enabled !== false, latencyMs: z.latencyMs ?? 0, source: z.latencySource, notCalibrated: !!z.notCalibrated }; this.applyGain(); this.applyEq(); if (this.zone.latencyMs !== prevLat) this.retime(); this.emit(); break; }
      case MSG.CalCmd: { const c = decodeJson(f.payload); this.onCal(c); break; }
      case MSG.Bye: {
        const b = decodeJson(f.payload); this.emit({ error: b.reason });
        // 0.2.3 U11: "unauthorized" = this speaker was forgotten or its session revoked. Stop for good instead of reconnecting at once (which put a
        // forgotten browser speaker straight back on every device list); it joins again the next time WavWiz is opened here (and paired, if revoked).
        if (/^unauthorized/i.test(b?.reason || '')) { this.removed = true; this.stop().then(() => this.onState({ state: 'stopped', text: 'Removed from WavWiz' })); }
        break;
      }
      case MSG.DspConfig: { this.dsp = decodeJson(f.payload); this.applyEq(); this.emit(); break; }      // 0.4.3 #10: saved EQ, preview and revert
      default: break;      // Outputs: not used by a phone speaker
    }
  }
  /** 0.4.3 #10: rebuild the filters only when the plan changes (loudness follows the volume). */
  /** 0.8.0 batch 6: the output's own delay plus the FIR's (its main peak): the speaker starts that much earlier. */
  outDelay() { return outputDelaySec(this.ctx) + (this.eq?.delaySec || 0); }
  applyEq() { if (!this.eq) return; const plan = eqPlan(this.dsp, this.zone.volume), key = JSON.stringify(plan); if (key === this._eqKey) return; this._eqKey = key; this.eq.set(plan); }
  applyGain() { if (this._announceDucked) return; if (this.gain) this.gain.gain.value = this.zone.enabled && !this.zone.muted ? volumeToGain(this.zone.volume) : 0; }

  onAudio(a) {
    if (!this.pair || this.est.offsetUs == null || !this.zone.enabled || this.ctx.state !== 'running') return;      // not unlocked yet / re-measuring (F44): the next tap starts the sound
    if (a.epoch !== this.epoch) { this.epoch = a.epoch; this.dropAudio(); this.sched.reset(); }
    const startCtx = ctxTimeFor(a.playAtUs, { pair: this.pair, offsetUs: this.est.offsetUs, latencyMs: this.zone.latencyMs, outputLatencySec: this.outDelay() });
    const now = this.ctx.currentTime, p = this.sched.plan(startCtx, now, a.epoch);
    this.buffered = Math.max(0, (this.sched.next ?? now) - now) * 1000;
    if (p.action === 'drop') { this.stats.late++; return; }
    const buf = this.ctx.createBuffer(2, a.count, 48000); buf.copyToChannel(a.l, 0); buf.copyToChannel(a.r, 1);
    const src = this.ctx.createBufferSource(); src.buffer = buf; src.playbackRate.value = p.rate; src.connect(this.eq?.input || this.gain); src.start(p.start); src._ww = { playAtUs: a.playAtUs, buf, start: p.start, epoch: a.epoch };
    this.sources.push(src); src.onended = () => { const i = this.sources.indexOf(src); if (i >= 0) this.sources.splice(i, 1); try { src.disconnect(); } catch { /* gone */ } };
    this.stats.frames++;
  }
  /** 0.4.4 F22: a new delay (Delay slider / calibration save) moves the already-queued frames now, without a restart. */
  retime() {
    if (!this.ctx || !this.pair || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime, keep = [], move = [];
    for (const s of this.sources) (s._ww && s._ww.start > now + 0.03 ? move : keep).push(s);
    if (!move.length) return;
    for (const s of move) { try { s.onended = null; s.stop(); s.disconnect(); } catch { /* ended */ } }
    const computeStart = us => ctxTimeFor(us, { pair: this.pair, offsetUs: this.est.offsetUs, latencyMs: this.zone.latencyMs, outputLatencySec: this.outDelay() });
    const plans = retimeFrames(move.map(s => s._ww), { nowCtx: now, computeStart, sched: this.sched, epoch: this.epoch });
    this.sources = keep;
    for (const p of plans) {
      if (p.action === 'drop') continue;
      const src = this.ctx.createBufferSource(); src.buffer = p.item.buf; src.playbackRate.value = p.rate; src.connect(this.eq?.input || this.gain); src.start(p.start);
      src._ww = { ...p.item, start: p.start }; this.sources.push(src);
      src.onended = () => { const i = this.sources.indexOf(src); if (i >= 0) this.sources.splice(i, 1); try { src.disconnect(); } catch { /* gone */ } };
    }
    this.stats.retimes = (this.stats.retimes || 0) + 1;
  }
  dropAudio() { for (const s of this.sources) { try { s.onended = null; s.stop(); s.disconnect(); } catch { /* already finished */ } } this.sources = []; this.buffered = 0; for (const s of this._calSources || []) { try { s.onended = null; s.stop(); s.disconnect(); } catch { /* ended */ } } this._calSources = []; }
  stopSoon(atUs) {
    if (!this.pair) return; const at = ctxTimeFor(atUs, { pair: this.pair, offsetUs: this.est.offsetUs, latencyMs: this.zone.latencyMs, outputLatencySec: this.outDelay() });
    for (const s of this.sources) { try { s.stop(Math.max(this.ctx.currentTime, at)); } catch { /* ended */ } }
  }

  onCal(c) {
    if (c.action === 'test-tone') { this.chime(c.atUs); this.send(MSG.CalResult, { sessionId: c.sessionId, status: 'ok', note: null }); return; }
    // 0.4.4 F22: play-pattern on the same synced FrameScheduler path as music (server timestamp, saved offset 0, EQ bypassed)
    if (c.action === 'play-pattern') { this.playPattern(c); return; }
    if (typeof c.action === 'string' && c.action.startsWith('mic-')) return; // PC-mic actions are for Windows Player only
    this.send(MSG.CalResult, { sessionId: c.sessionId, status: 'unsupported', note: 'This browser cannot handle calibration action ' + c.action });
  }
  /**
   * 0.4.4 F22: schedule the chirp pattern as 20 ms frames through FrameScheduler + ctxTimeFor (latencyMs = 0 so the mic
   * measures phone/Bluetooth output delay). Mirrors WavWiz.PlayerCore play-pattern ack (ok / no-clock / late / locked).
   */
  playPattern(c) {
    const clockOk = !!(this.est?.ready && this.pair && this.est.offsetUs != null);
    const audioOk = this.ctx?.state === 'running';
    let leadMs = 0;
    if (clockOk) {
      const nowServerUs = performance.now() * 1000 + this.est.offsetUs;
      leadMs = (c.atUs - nowServerUs) / 1000;
    }
    const ack = !clockOk ? 'no-clock' : !audioOk ? 'locked' : leadMs < 150 ? `late=${Math.round(leadMs)}` : `ok;lead=${Math.round(leadMs)}`;
    if (c.req) this.send(MSG.CalResult, { sessionId: c.sessionId, status: 'pattern-ack', note: ack, req: c.req });
    if (!this.ctx || !this.pair || !clockOk) return;
    if (!audioOk) { try { this.ctx.resume?.(); } catch { /* gesture needed */ } showUnlock('Tap to unlock sound so calibration chirps can play'); return; }
    try {
      const pat = makeChirpPattern(Number.isFinite(c.levelDb) ? c.levelDb : -20);
      // dry path (EQ bypassed); test volume when provided, else zone gain
      if (!this._calGain) { this._calGain = this.ctx.createGain(); this._calGain.connect(this.ctx.destination); }
      const tv = Number(c.testVolume);
      this._calGain.gain.value = tv >= 0 ? volumeToGain(tv) : (this.zone.enabled && !this.zone.muted ? volumeToGain(this.zone.volume) : volumeToGain(85));
      this.calSched ??= new FrameScheduler();
      // stop prior cal sources
      for (const s of this._calSources || []) { try { s.onended = null; s.stop(); s.disconnect(); } catch { /* ended */ } }
      this._calSources = [];
      const outLat = this.ctx.outputLatency || 0; // align first sample to DAC like the Player; BT/speaker path still measured by the mic
      const r = scheduleChirpOnScheduler(this.ctx, pat.signal, c.atUs, {
        pair: this.pair, offsetUs: this.est.offsetUs, outputLatencySec: outLat, latencyMs: 0,
        sched: this.calSched, ctxTimeFor, gainNode: this._calGain
      });
      this._calSources = r.sources;
      for (const src of r.sources) src.onended = () => { const i = this._calSources.indexOf(src); if (i >= 0) this._calSources.splice(i, 1); try { src.disconnect(); } catch { /* gone */ } };
      this.stats.frames = (this.stats.frames || 0) + r.played;
      this.stats.late = (this.stats.late || 0) + r.dropped;
      this._lastCal = { atUs: c.atUs, played: r.played, dropped: r.dropped, nFrames: r.nFrames, ack, lengthMs: pat.lengthMs };
    } catch (e) {
      if (c.req) this.send(MSG.CalResult, { sessionId: c.sessionId, status: 'pattern-ack', note: 'error=' + (e.message || 'play'), req: c.req });
    }
  }
  chime(atUs) {
    const when = this.pair ? Math.max(this.ctx.currentTime + 0.02, ctxTimeFor(atUs, { pair: this.pair, offsetUs: this.est.offsetUs, latencyMs: this.zone.latencyMs, outputLatencySec: this.outDelay() })) : this.ctx.currentTime + 0.1;
    [[659.25, 0], [880, 0.28]].forEach(([f, dt]) => { const o = this.ctx.createOscillator(), g = this.ctx.createGain(); o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(0, when + dt); g.gain.linearRampToValueAtTime(0.35, when + dt + 0.02); g.gain.exponentialRampToValueAtTime(0.001, when + dt + 0.5); o.connect(g); g.connect(this.gain); o.start(when + dt); o.stop(when + dt + 0.55); });
  }

  sendStatus() {
    if (!this.ctx) return;
    this.send(MSG.PlayerStatus, { bufferMs: this.buffered, clockOffsetUs: this.est.offsetUs ?? 0, clockSkewPpm: 0, rttUs: Math.round(this.est.rttUs ?? 0), syncErrorMs: 0, ratioPpm: 0, underruns: this.stats.late, hardResyncs: this.sched.stats.resyncs,
      activeOutputId: 'web-speaker', latencyMs: this.zone.latencyMs, linkType: 'wifi', dspLatencyUs: 0, limiterReductionDb: 0, clipCount: 0, playing: this.sources.length > 0, underrunEvents: this.stats.late, reconnects: this.reconnects || 0,
      note: 'Phone page: sync error is not measured (shown as unknown); the delay is the one you set for this phone.' });
  }

  async stop() {
    this.running = false; clearInterval(this.timer); clearInterval(this.clockTimer); clearTimeout(this._nrt); clearTimeout(this._crt); document.removeEventListener('visibilitychange', this.vis); window.removeEventListener?.('pagehide', this.hide); notePhone('inactive'); this.ctx?.removeEventListener?.('statechange', this._onCtx);
    try { this.send(MSG.Bye, { reason: 'closed by the user' }); } catch { /* socket gone */ }
    try { this.ws?.close(); } catch { /* ok */ } try { this.cws?.close(); } catch { /* ok */ }
    this.dropAudio(); this.eq?.disconnect(); this.eq = null; this._eqKey = undefined; try { this.gain?.disconnect(); } catch { /* ok */ }      // the shared AudioContext stays open for the next start (never closed: iOS)
    this.onState({ state: 'stopped', text: 'Stopped' });
  }
}

/* 0.2.0 item 2: the separate "This phone as a device" page is gone. Every browser joins as a speaker on its own; this device's
 * volume and mute sit on the Now Playing panel, and Settings > This device can switch joining off (or back on). */
export function thisDeviceToggle(refreshAll) {
  const on = () => !!sharedDevice?.running || !!starting;
  const btn = h('button', { class: 'btn', onclick: async () => {
    btn.disabled = true;
    try { if (on()) await stopPhoneDevice(); else { unlockAudio(); await startPhoneAsDevice(defaultRoomName()); } } catch (e) { toast(e.message, true); }
    btn.disabled = false; draw(); refreshAll && refreshAll();
  } });
  const draw = () => { btn.textContent = on() ? 'Stop playing on this device' : 'Play on this device'; };
  draw(); window.addEventListener('wavwiz:phone', draw);
  return btn;
}

/* ---------------------------------------------------------------- 0.0.7 phone audio unlock + auto-join
 * 0.0.6 regression: the auto-join and the device page BOTH started a PhoneRoom at load (no gesture), each created its own AudioContext, failed
 * after 1.5 s because iOS had not unlocked audio, and every retry made another context (iOS allows only a few) - and the WebSockets could not
 * authenticate on iOS Safari over http (now ticket-based, see wsconn.js). Now: ONE shared AudioContext, ONE PhoneRoom, the network joins at
 * once, and the first tap / click / key anywhere unlocks sound (touchend and click count as user gestures on iOS; pointerdown does not). */
let sharedDevice = null, unlockOverlay = null, ctx0 = null, starting = null, gestureInstalled = false, silentEl = null;

export function getPhoneDevice() { return sharedDevice; }
/** 0.8.0 t2558u: the live context if the phone is already a speaker, without creating one (Announce reuses it). */
export function peekSharedCtx() { return ctx0 && ctx0.state !== 'closed' ? ctx0 : null; }
/** 0.8.0 t2558u: the phone's Web Audio gain and the silent lock-screen <audio>, so Announce can mute them before getUserMedia. */
export function localPlaybackTargets() {
  const t = [];
  if (sharedDevice?.gain) t.push({ gain: sharedDevice.gain, ctx: sharedDevice.ctx, room: sharedDevice });
  if (silentEl) t.push({ element: silentEl });
  return t;
}
export function sharedCtx() {
  if (ctx0 && ctx0.state !== 'closed') return ctx0;
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) throw new Error('This browser has no Web Audio.');
  try { ctx0 = new AC({ latencyHint: 'interactive' }); } catch { ctx0 = new AC(); }
  try { navigator.audioSession && (navigator.audioSession.type = 'playback'); } catch { /* optional (Safari 16.4+) */ }
  ctx0.addEventListener?.('statechange', () => { if (ctx0.state === 'running') hideUnlock(); else if (sharedDevice?.running) showUnlock(); });
  return ctx0;
}
/** Call synchronously from a gesture handler. Resumes the shared context, plays one silent sample and starts a looping silent <audio>
 * (iOS then routes Web Audio as media playback, so it also plays with the ring/silent switch on, and keeps the page "playing"). */
export function unlockAudio() {
  let c; try { c = sharedCtx(); } catch { return false; }
  try { c.resume().catch(() => {}); } catch { /* old Safari */ }
  try { const b = c.createBuffer(1, 1, c.sampleRate), s = c.createBufferSource(); s.buffer = b; s.connect(c.destination); s.start(0); } catch { /* ok */ }
  try {
    if (!silentEl) {
      const buf = silentWav();   // 0.8.0 t2279u: 60 s, not a 1 s loop (the iPhone lock-screen line jumped to 0 on every loop)
      silentEl = new Audio(URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }))); silentEl.loop = true; silentEl.setAttribute('playsinline', ''); silentEl.volume = 0.01;
      silentEl.addEventListener?.('pause', () => notePhone('silent-pause')); silentEl.addEventListener?.('playing', () => notePhone('silent-play'));   // t2045u: another app took the audio
      // 0.8.0 t2279u: a loop (seeked back to 0) or a restart lets iOS refresh the lock screen from this element; re-send the real position at once
      const relock = () => { try { window.dispatchEvent(new CustomEvent('wavwiz:silentloop')); } catch { /* old browser */ } };
      silentEl.addEventListener?.('seeked', relock); silentEl.addEventListener?.('playing', relock);
    }
    const p = silentEl.play();   // started inside the gesture, so iOS unlocks the element even while the zone is paused
    if (silentHeld) { if (p && p.then) p.then(() => { if (silentHeld) pauseSilentSelf(); }, () => {}); else pauseSilentSelf(); } else p && p.catch(() => {});   // HWMP-171
  } catch { /* optional */ }
  return true;
}
/** 0.2.0 item 1: every browser (desktop, phone, tablet, smart TV) joins as a speaker on load - except the WavWiz Player window, which
 * already plays through Windows (the server also refuses it). Switched off per browser with "Stop playing on this device". */
export function installAutoJoin(S, refreshAll) {
  if (isPlayerUa()) return;
  if (isRemote()) return;          // 0.3.2 F3: always false now (Remote mode retired; a remembered choice is cleared at boot)
  let stored = null; try { stored = localStorage.getItem(wantKey); } catch { /* ignore */ }
  installGestureUnlock();
  const go = () => startPhoneAsDevice(defaultRoomName()).then(() => refreshAll && refreshAll()).catch(e => { showUnlock(e.message); setTimeout(() => { if (!sharedDevice?.running) go(); }, 4000); });
  // 0.2.5 phone role: a phone is either a speaker or a calibration mic. Asked once (fresh phones only), remembered, switchable in Devices > Phone role.
  if (isPhoneUa()) {
    let q = null; try { q = new URLSearchParams(location.search).get('role'); } catch { /* ignore */ }
    if (q === 'speaker' || q === 'remote' || q === 'mic') { setPhoneRole(localStorage, q); if (q === 'speaker') { try { localStorage.setItem(wantKey, '1'); } catch { /* ignore */ } stored = '1'; } }
    const role = phoneRole(localStorage);
    if (role === 'mic') { showMicBanner(); return; }                 // a calibration mic never joins as a speaker
    if (role === 'remote') { showRemoteBanner(); return; }           // 0.5.0 phone remote: silent, never joins as a speaker
    if (role == null && stored == null) { askPhoneRole(r => { if (r === 'speaker') { unlockAudio(); go(); } else if (r === 'remote') { showRemoteBanner(); goNow(); } else location.href = '/calmic.html'; }); return; }
  }
  if (!wantsAutoJoin(stored)) return;
  setTimeout(go, 150);
}
/** 0.2.5: the one-time question on a fresh phone. Nothing joins, plays or records until the user answers. */
export function askPhoneRole(done) {
  const pick = r => { setPhoneRole(localStorage, r); try { localStorage.setItem(wantKey, r === 'speaker' ? '1' : '0'); } catch { /* ignore */ } try { box.close?.(); } catch { /* ok */ } box.remove(); done(r); };
  // a modal <dialog> (top layer), so it sits above anything already open such as What's new; Escape does not dismiss it (an answer is needed)
  const box = h('dialog', { class: 'phone-role', 'aria-label': 'How do you want to use this phone?', oncancel: ev => ev.preventDefault() },
    h('div', { class: 'card' }, h('h2', null, 'How do you want to use this phone?'),
      h('button', { class: 'btn primary big', onclick: () => pick('speaker') }, 'Play music here'),
      h('p', { class: 'small dim' }, 'This phone plays in sync with your other speakers.'),
      h('button', { class: 'btn big', onclick: () => pick('remote') }, 'Use as remote'),
      h('p', { class: 'small dim' }, 'Control the music. This phone stays silent.'),
      h('button', { class: 'btn big', onclick: () => pick('mic') }, 'Use as a calibration mic'),
      h('p', { class: 'small dim' }, 'Listens only, to line up your speakers.'),
      h('p', { class: 'small dim' }, 'You can change this later in Settings → Phone role.')));
  const cur = phoneRole(localStorage); if (cur) box.querySelectorAll('.btn').forEach(b => b.classList.toggle('current', b.textContent === ROLE_LABEL[cur]));
  document.body.append(box); try { box.showModal(); } catch { box.setAttribute('open', ''); } return box;
}
const ROLE_LABEL = { speaker: 'Play music here', remote: 'Use as remote', mic: 'Use as a calibration mic' };
/** F241: dock role banners in #app immediately above .mini (or .tabbar) — in-flow phone chrome, not body fixed toast. */
function dockRoleBanner(el) {
  const app = document.getElementById('app');
  if (!app) { document.body.append(el); return; }
  const before = app.querySelector(':scope > .mini') || app.querySelector(':scope > .tabbar');
  if (before) app.insertBefore(el, before); else app.append(el);
}
/** 0.5.0 phone remote (phones only; the PC tray Remote mode stays retired): a slim banner while this phone is a silent remote. */
export function showRemoteBanner() {
  if (document.querySelector('.remote-banner')) return;
  // F240: dtag-style REMOTE chip + dim sentence + outlined Play music here (not Highlight toast)
  const bar = h('div', { class: 'remote-banner', role: 'status' },
    h('span', { class: 'dtag' }, 'REMOTE'),
    h('span', { class: 'grow' }, 'this phone is silent'),
    h('button', { class: 'btn', onclick: () => { setPhoneRole(localStorage, 'speaker'); try { localStorage.setItem(wantKey, '1'); } catch { /* ignore */ } bar.remove(); unlockAudio(); startPhoneAsDevice(defaultRoomName()).catch(e => showUnlock(e.message)); } }, 'Play music here'));
  dockRoleBanner(bar);
}
/** F92: after picking Use as remote, bring Now Playing (the F68 remote layout) to the front. main.js listens. */
function goNow() { try { window.dispatchEvent(new CustomEvent('wavwiz:go', { detail: 'now' })); } catch { /* ok */ } }
function hideRoleBanners() { document.querySelectorAll('.remote-banner,.mic-banner').forEach(b => b.remove()); }
function showMicBanner() {
  if (document.querySelector('.mic-banner')) return;
  const bar = h('div', { class: 'mic-banner', role: 'status' }, h('span', { class: 'grow' }, 'This phone is set as a calibration mic, so it does not play music.'),
    h('a', { class: 'btn primary', href: '/calmic.html' }, 'Open calibration mic'),
    h('button', { class: 'btn', onclick: () => { setPhoneRole(localStorage, 'speaker'); bar.remove(); unlockAudio(); startPhoneAsDevice(defaultRoomName()).catch(e => toast(e.message, true)); } }, 'Play music here'));
  dockRoleBanner(bar);
}
/** Menu > Phone role… (phones only): switch between speaker, remote and calibration mic. */
export function changePhoneRole() {
  askPhoneRole(async r => {
    hideRoleBanners();
    if (r === 'mic') { await stopPhoneDevice(); location.href = '/calmic.html'; }
    else if (r === 'remote') { await stopPhoneDevice(); showRemoteBanner(); goNow(); }
    else { unlockAudio(); startPhoneAsDevice(defaultRoomName()).catch(e => showUnlock(e.message)); }
  });
}
function installGestureUnlock() {
  if (gestureInstalled) return; gestureInstalled = true;
  const onGesture = () => { if (sharedDevice?.running && !sharedDevice.audioReady) unlockAudio(); else if (!ctx0 || ctx0.state !== 'running') { if (sharedDevice?.running) unlockAudio(); } };
  for (const ev of ['touchend', 'click', 'pointerup', 'keydown']) document.addEventListener(ev, onGesture, true);
}

function showUnlock(detail) {
  if (unlockOverlay || ctx0?.state === 'running' && !detail) return;
  unlockOverlay = h('div', { class: 'phone-unlock', role: 'button', tabindex: 0, 'aria-label': 'Tap or press OK to start the sound on this device', onclick: () => { unlockAudio(); if (!sharedDevice?.running) startPhoneAsDevice(defaultRoomName()).catch(() => {}); if (ctx0?.state === 'running' || !detail) hideUnlock(); } },
    h('div', { class: 'card' }, h('div', { class: 'unlock-icon', 'aria-hidden': 'true' }, '▶'), h('h2', null, isTvUa() ? 'Press OK to start sound' : 'Tap anywhere to start sound'), h('p', { class: 'dim' }, 'This device will play in sync with your other speakers.'), detail ? h('p', { class: 'small dim' }, detail) : null));
  document.body.append(unlockOverlay);
}
function hideUnlock() { unlockOverlay?.remove(); unlockOverlay = null; }

// 0.3.2 F2: one queue, one live speaker (see speakerreg.js) - no orphan stream after Remote mode / mini player toggles
const speakers = speakerRegistry(name => new PhoneRoom({ name: name || defaultRoomName(), onState: st => { try { window.dispatchEvent(new CustomEvent('wavwiz:phone', { detail: st })); } catch { /* ignore */ } } }));
export const speakerCount = () => speakers.liveCount;
export async function startPhoneAsDevice(name) {
  if (sharedDevice?.running && speakers.liveCount <= 1) return sharedDevice;
  const dev = await speakers.start(name);
  sharedDevice = dev;
  try { localStorage.setItem(wantKey, '1'); } catch { /* ignore */ }
  if (dev.audioReady) hideUnlock(); else showUnlock();
  return dev;
}
export async function stopPhoneDevice() { sharedDevice = null; hideUnlock(); try { localStorage.setItem(wantKey, '0'); } catch { /* ignore */ } await speakers.stop(); }
export const installPhoneAutoJoin = installAutoJoin;   // 0.1.x name
