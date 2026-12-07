// WavWiz 0.8.1 (t2743u-t2745u) Announce talker: ONE state machine for the whole page, with every resource it opens tracked so the microphone
// always lets go. No imports: everything it touches (getUserMedia, the AudioContext, the WebSocket, the banner, the timers) is passed in, so
// tests drive it with mocks.
//
// What went wrong on the iPhone Home Screen app (0.8.1 0037461):
//  1. The talker lived inside each Announce BUTTON. The Devices list redraws (zones refresh) and makes a NEW button, so a press that began on
//     the old button lost its pointerup (the old button is gone), and the new button had no idea a session was running: its press started a
//     second session while the banner (on <body>) belonged to the first. Nothing left on screen could stop it.
//  2. start() awaited getUserMedia and AudioContext.resume() and only THEN built the graph and the banner. If the release came during either
//     await (iOS holds both for a moment on the second press), the banner and the audio nodes were created AFTER the release had run, so
//     nothing ever removed them. The new nodes also kept the shared AudioContext's microphone source alive (WebKit keeps the orange
//     indicator while a MediaStreamAudioSourceNode is connected), and the first session's nodes were never disconnected either.
//  3. The banner had no stop of its own, and a page that was hidden, an error, a closed socket, or a zone that went away did not end it.
// 0.8.1 (t2772u-t2773u) RECORD, THEN PLAY. Nothing is sent to the server while you talk. The page records the whole clip, lets go of the microphone
// (tracks stopped, graph disconnected, our AudioContext closed, the audio session back to "playback"), waits a moment for iOS to leave its
// play-and-record mode, and only then opens the socket and sends the finished clip. So no speaker, zone, browser player or this phone starts
// playing while the talker is still talking (that overlap is what made the Home Screen app choppy). A cancelled recording sends nothing.
// Now: one talker per page, a session object whose resources are all released by ONE idempotent teardown, every await re-checks whether the
// session is still current, and a late stream / context / socket is released the moment it arrives.
export const MAX_TALK_MS = 60000;        // safety: no announcement lasts longer than this (the server cuts at 90 s)
export const WATCHDOG_MS = 1000;
export const RESUME_WAIT_MS = 2000;      // iOS can leave AudioContext.resume() pending; never wait on it for ever
export const RELEASE_WAIT_MS = 400;      // after the microphone is released, let iOS leave play-and-record before anything is played
export const SEND_READY_MS = 8000;       // the server must say "ready" within this, or the send is given up
export const SEND_DONE_MS = 15000;       // after "end", wait this long for the server's "done" (a long clip on a slow link) before closing the socket
export const LIVE_FALLBACK_MS = 2500;   // 0.8.2: if the microphone only ever delivers silence, say "Recording" anyway after this long (a truly quiet room)
export const FRAME_SAMPLES = 24000;      // the clip goes out in frames of about half a second (48 KB)
/** Why a recording ended decides whether it is sent. Everything else (cancel, error, hidden page, zone gone, mis-tap) sends nothing. */
export const SEND_REASONS = ['stop', 'tap', 'banner', 'timeout'];

/** The recorded blocks (ArrayBuffers of 16-bit PCM) joined into frames of at most FRAME_SAMPLES samples. */
export function frames(chunks, size = FRAME_SAMPLES) {
  const out = []; let cur = [], n = 0;
  const flush = () => { if (!n) return; const u = new Uint8Array(n * 2); let o = 0; for (const c of cur) { u.set(new Uint8Array(c), o); o += c.byteLength; } out.push(u.buffer); cur = []; n = 0; };
  for (const c of chunks) { const k = c.byteLength >> 1; if (n && n + k > size) flush(); cur.push(c); n += k; }
  flush(); return out;
}

export function createTalker(env) {
  let st = null, sending = null, seq = 0;
  const cur = my => st === my && !my.released;
  const safe = f => { try { return f(); } catch { return undefined; } };
  const state = () => st ? (st.live ? 'live' : 'starting') : sending ? 'sending' : 'idle';

  function start(mode = 'hold') {
    if (st) return st;                                   // one talker per page: a second press never opens a second microphone
    if (sending) { safe(() => env.toast('The last announcement is still being sent. One moment.')); return null; }   // the last clip is still going out (a moment): wait for it
    if (!env.secure()) { env.insecure(); return null; }
    const my = st = { id: ++seq, mode, t0: env.now(), target: env.target(), released: false, live: false, chunks: [], samples: 0, rate: 48000, miss: 0 };
    env.setButton(true);
    // the banner is up at once and always has a Send and a Cancel, but it says "Starting microphone…" (not "Recording") until the first real audio arrives (0.8.2)
    my.banner = safe(() => env.showBanner(env.startLabel ? env.startLabel(my.target) : env.label(my.target), () => stop(my, 'banner'), () => end(my, 'cancel')));
    my.maxT = env.setTimeout(() => { if (cur(my)) { env.toast('The announcement reached ' + Math.round(env.maxMs / 1000) + ' seconds, so it was sent.'); end(my, 'timeout'); } }, env.maxMs);
    my.dog = env.setInterval(() => watch(my), WATCHDOG_MS);
    run(my).catch(e => fail(my, e));
    return my;
  }

  async function run(my) {
    my.ducked = env.duck(); safe(() => env.audioSession('play-and-record')); env.hold();
    // 0.8.2 COLD START: the AudioContext is created and resumed NOW, inside the press (iOS only lets a context start from the gesture, and the first resume can sit
    // pending for seconds), while the microphone permission / session opens in parallel - they used to run one after the other, which is what ate the start of the first
    // announcement. The second press was fast because everything was already warm.
    const c = env.context(); my.ctx = c.ctx; my.shared = !!c.shared;
    let waitT; const resumed = Promise.race([Promise.resolve().then(() => c.ctx.resume?.()).catch(() => {}), new Promise(r => { waitT = env.setTimeout(r, RESUME_WAIT_MS); })]).then(() => env.clearTimeout(waitT));
    let stream;
    try { stream = await env.getUserMedia(); }
    catch (e) { if (cur(my)) { env.toast(e && e.name === 'NotAllowedError' ? 'The microphone is blocked for this page. Allow it in the browser, then try Announce again.' : 'Could not open the microphone: ' + (e?.message || e), true); teardown(my); } return; }
    my.stream = stream;                                  // recorded first, so teardown (now or already done) stops every track
    if (my.released) { stopTracks(stream); return; }     // let go while the permission / mic was opening: release the late stream
    env.hold();
    await resumed;
    if (my.released) return;                             // teardown already closed my.ctx (when ours) and stopped the stream
    my.rate = my.ctx.sampleRate || 48000;
    if (my.hiddenWhileOpening && env.isHidden?.()) { end(my, 'hidden'); return; }   // the page went away while the mic was opening and has not come back
    my.graph = env.buildGraph(my.ctx, stream, x => onBlock(my, x));
    my.live = true;
  }

  /** Recording only: keep the block (and show the level). Nothing leaves the page until the clip is finished. */
  function onBlock(my, x) {
    if (!cur(my)) return;
    try {
      const lv = env.level(x);
      if (!my.heard && lv > 0) { my.heard = true; my.heardMs = env.now() - my.t0; safe(() => my.banner?.setPhase?.('live', env.label(my.target))); }   // 0.8.2: "Recording" only once real audio frames are flowing
      my.banner?.setLevel(lv); my.chunks.push(env.pcm(x)); my.samples += x.length;   // every block is kept, including the first: nothing is dropped
    } catch (e) { fail(my, e); }
  }

  function watch(my) {
    if (!cur(my)) return;
    if (my.live && !my.heard && env.now() - my.t0 > LIVE_FALLBACK_MS) { my.heard = true; my.heardMs = env.now() - my.t0; safe(() => my.banner?.setPhase?.('live', env.label(my.target))); }   // a silent microphone: stop saying Starting
    if (env.targetAlive(my.target)) { my.miss = 0; return; }
    if (++my.miss >= 2) { env.toast('That zone is gone, so the announcement was cancelled.'); end(my, 'zone-gone'); }
  }

  /** The press ended (mouse / keyboard release, tap on the banner or the button). `sess` makes a late event from an OLD press harmless. */
  function stop(sess, reason = 'stop') {
    const my = st; if (!my || (sess && sess !== my)) return false;
    if (my.mode === 'hold' && reason === 'stop' && env.now() - my.t0 < env.holdMs) { teardown(my); env.toast(env.shortHint); return true; }   // a mis-tap sends nothing
    end(my, reason); return true;
  }
  /** Phone: a tap starts it, the next tap (button or banner) ends it and sends it. */
  function toggle() { if (st) { stop(st, 'tap'); return false; } start('tap'); return true; }
  /** Throw the recording away: nothing is sent, the microphone is released. */
  function cancel() { if (st) { end(st, 'cancel'); return true; } return false; }

  /** Recording is over. Release the microphone FIRST; then (for a finished recording) send the clip after a short wait. */
  function end(my, reason) {
    if (!cur(my)) return;
    my.reason = reason;
    const send = SEND_REASONS.includes(reason) && my.live && my.samples > 0;
    if (reason === 'cancel') env.toast('Announcement cancelled. Nothing was sent.');
    else if (!send && my.live && SEND_REASONS.includes(reason)) env.toast('Nothing was recorded, so nothing was sent.');
    if (!send) { teardown(my); return; }
    const clip = { chunks: my.chunks, rate: my.rate, target: my.target, ducked: my.ducked, ctx: my.ctx, shared: my.shared, banner: my.banner, done: false };
    my.ducked = null; my.banner = null;                  // the send phase owns these now
    teardown(my);
    beginSend(clip);
  }
  function fail(my, e) { if (cur(my)) { env.toast('The announcement stopped: ' + (e?.message || e), true); teardown(my); } else if (my) teardown(my); }

  /** ONE idempotent release of everything the RECORDING opened. Runs on stop, cancel, error, hidden page, timeout and zone loss. */
  function teardown(my) {
    if (!my) return;
    if (my.released) return;
    my.released = true;
    env.clearTimeout(my.maxT); env.clearInterval(my.dog);
    safe(() => my.graph?.disconnect()); my.graph = null;
    stopTracks(my.stream);                                  // every MediaStreamTrack
    if (my.ctx && !my.shared) safe(() => my.ctx.close());   // a context we opened; the phone speaker's shared one is never closed
    safe(() => env.audioSession('playback'));
    if (my.ducked) { safe(() => env.restore(my.ducked, { ctx: my.ctx, shared: my.shared })); my.ducked = null; }
    safe(() => my.banner?.close()); my.banner = null;
    if (st === my) st = null;
    env.setButton(false);
  }
  function stopTracks(stream) { if (stream) for (const t of safe(() => stream.getTracks()) || []) safe(() => t.stop()); }

  // ------------------------------------------------------------------ the send phase: the microphone is already released
  function beginSend(sd) {
    sending = sd;
    safe(() => sd.banner?.setPhase?.('sending'));
    safe(() => env.setSending?.(true));
    sd.waitT = env.setTimeout(() => openSend(sd), RELEASE_WAIT_MS);
  }
  function openSend(sd) {
    if (sending !== sd || sd.done) return;
    let ws;
    try { ws = env.openWs(sd.target, sd.rate); } catch (e) { sendFailed(sd, 'Could not reach the server to announce'); return; }
    sd.ws = ws;
    sd.readyT = env.setTimeout(() => sendFailed(sd, 'Could not reach the server to announce'), SEND_READY_MS);
    ws.onmessage = ev => {
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (sd.done) return;
      if (m.type === 'ready') {
        if (sd.sent) return;                              // a repeated "ready" never sends the clip twice
        env.clearTimeout(sd.readyT); sd.readyT = null; restoreLocal(sd);   // the server ducks the zone from here; the phone's own copy comes back up with it
        try { for (const f of frames(sd.chunks)) ws.send(f); ws.send('end'); } catch { sendFailed(sd, 'Could not send the announcement'); return; }
        sd.sent = true; sd.doneT = env.setTimeout(() => finishSend(sd), SEND_DONE_MS);
      }
      else if (m.type === 'error') { env.toast(m.message || 'Could not announce', true); finishSend(sd); }
      else if (m.type === 'done') finishSend(sd);
    };
    ws.onerror = () => { if (!sd.sent) env.toast('Could not reach the server to announce', true); finishSend(sd); };
    ws.onclose = () => { if (!sd.sent) env.toast('Could not reach the server to announce', true); finishSend(sd); };
  }
  function restoreLocal(sd) { if (sd.ducked) { const d = sd.ducked; sd.ducked = null; safe(() => env.restore(d, { ctx: sd.ctx, shared: sd.shared })); } }
  function sendFailed(sd, msg) { if (!sd.done) env.toast(msg, true); finishSend(sd); }
  function finishSend(sd) {
    if (sd.done) return; sd.done = true;
    for (const k of ['waitT', 'readyT', 'doneT']) if (sd[k]) { env.clearTimeout(sd[k]); sd[k] = null; }
    const ws = sd.ws; sd.ws = null; if (ws) { ws.onmessage = ws.onerror = ws.onclose = null; safe(() => ws.close()); }
    restoreLocal(sd);
    safe(() => sd.banner?.close()); sd.banner = null; sd.chunks = []; 
    safe(() => env.setSending?.(false));
    if (sending === sd) sending = null;
  }

  /** Page hidden / frozen / left (the iOS app switcher, a lock screen, pagehide): the microphone must not outlive the page being visible. The recording is dropped, not sent. */
  function onHidden(hard = true) {
    if (!st) return;
    // 0.8.1 (t2775u): iOS can flip the page to "hidden" for a moment while its microphone permission sheet is up. A soft hide while the mic is still opening only marks the
    // session; it is dropped when the mic arrives and the page is STILL hidden. A real page hide (pagehide / freeze) or a hide during recording cancels at once.
    if (!hard && !st.live) { st.hiddenWhileOpening = true; return; }
    end(st, 'hidden');
  }

  return { start, stop, toggle, cancel, onHidden, state, get session() { return st; }, get sendPhase() { return sending; } };
}
