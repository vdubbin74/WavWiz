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
// Now: one talker per page, a session object whose resources are all released by ONE idempotent teardown, every await re-checks whether the
// session is still current, and a late stream / context / socket is released the moment it arrives.
export const MAX_TALK_MS = 60000;        // safety: no announcement lasts longer than this (the server cuts at 90 s)
export const WATCHDOG_MS = 1000;
export const RESUME_WAIT_MS = 2000;      // iOS can leave AudioContext.resume() pending; never wait on it for ever
export const WS_GRACE_MS = 1500;         // after "end", wait this long for the server's "done" before closing the socket

export function createTalker(env) {
  let st = null, seq = 0;
  const cur = my => st === my && !my.released;
  const safe = f => { try { return f(); } catch { return undefined; } };
  const state = () => !st ? 'idle' : st.live ? 'live' : 'starting';

  function start(mode = 'hold') {
    if (st) return st;                                   // one talker per page: a second press never opens a second microphone
    if (!env.secure()) { env.insecure(); return null; }
    const my = st = { id: ++seq, mode, t0: env.now(), target: env.target(), released: false, live: false, ready: false, ending: false, q: [], miss: 0 };
    env.setButton(true);
    my.banner = safe(() => env.showBanner(env.label(my.target), () => stop(my, 'banner')));       // the banner is up at once and always has a stop
    my.maxT = env.setTimeout(() => { if (cur(my)) { env.toast('The announcement was stopped after ' + Math.round(env.maxMs / 1000) + ' seconds.'); end(my, 'timeout'); } }, env.maxMs);
    my.dog = env.setInterval(() => watch(my), WATCHDOG_MS);
    run(my).catch(e => fail(my, e));
    return my;
  }

  async function run(my) {
    my.ducked = env.duck(); safe(() => env.audioSession('play-and-record')); env.hold();
    let stream;
    try { stream = await env.getUserMedia(); }
    catch (e) { if (cur(my)) { env.toast(e && e.name === 'NotAllowedError' ? 'The microphone is blocked for this page. Allow it in the browser, then try Announce again.' : 'Could not open the microphone: ' + (e?.message || e), true); teardown(my); } return; }
    my.stream = stream;                                  // recorded first, so teardown (now or already done) stops every track
    if (my.released) { stopTracks(stream); return; }     // let go while the permission / mic was opening: release the late stream
    env.hold();
    const c = env.context(); my.ctx = c.ctx; my.shared = !!c.shared;
    let waitT; await Promise.race([Promise.resolve().then(() => c.ctx.resume?.()).catch(() => {}), new Promise(r => { waitT = env.setTimeout(r, RESUME_WAIT_MS); })]); env.clearTimeout(waitT);
    if (my.released) return;                             // teardown already closed my.ctx (when ours) and stopped the stream
    my.graph = env.buildGraph(my.ctx, stream, x => onBlock(my, x));
    my.live = true;
    const wait = my.mode === 'hold' ? Math.max(0, env.holdMs - (env.now() - my.t0)) : 0;
    my.wsT = env.setTimeout(() => openWs(my), wait);
  }

  function onBlock(my, x) {
    if (!cur(my)) return;
    try {
      my.banner?.setLevel(env.level(x));
      const pcm = env.pcm(x);
      if (my.ready && my.ws?.readyState === 1) my.ws.send(pcm); else if (!my.ending) { my.q.push(pcm); if (my.q.length > 40) my.q.shift(); }
    } catch (e) { fail(my, e); }
  }

  function openWs(my) {
    if (!cur(my) || my.ending) return;
    let ws;
    try { ws = env.openWs(my.target, my.ctx?.sampleRate); } catch (e) { fail(my, e); return; }
    my.ws = ws;
    ws.onmessage = ev => {
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (m.type === 'ready') { my.ready = true; if (cur(my)) { for (const b of my.q) ws.send(b); my.q = []; } else if (my.ending) safe(() => ws.send('end')); }
      else if (m.type === 'error') { if (cur(my)) { env.toast(m.message || 'Could not announce', true); teardown(my); } else closeWs(my); }
      else if (m.type === 'done') { closeWs(my); if (cur(my)) teardown(my); }   // the server ended it (timeout, someone else) or confirmed our "end"
    };
    ws.onerror = () => { if (cur(my) && !my.ready) env.toast('Could not reach the server to announce', true); if (cur(my)) teardown(my); };
    ws.onclose = () => { if (cur(my)) teardown(my); };              // the socket went away under a live announcement
  }

  function watch(my) {
    if (!cur(my)) return;
    if (env.targetAlive(my.target)) { my.miss = 0; return; }
    if (++my.miss >= 2) { env.toast('That zone is gone, so the announcement stopped.'); end(my, 'zone-gone'); }
  }

  /** The press ended (mouse / keyboard release, tap on the banner or the button). `sess` makes a late event from an OLD press harmless. */
  function stop(sess, reason = 'stop') {
    const my = st; if (!my || (sess && sess !== my)) return false;
    if (my.mode === 'hold' && reason === 'stop' && env.now() - my.t0 < env.holdMs && !my.ws) { teardown(my); env.toast(env.shortHint); return true; }   // a mis-tap rings no chime
    end(my, reason); return true;
  }
  /** Phone: a tap starts it, the next tap (button or banner) ends it. */
  function toggle() { if (st) { stop(st, 'tap'); return false; } start('tap'); return true; }

  /** End politely: tell the server, let it play the voice out and restore the music, and release every local resource right now. */
  function end(my, reason) {
    if (!cur(my)) return;
    my.ending = true; my.reason = reason;
    if (my.ready && my.ws?.readyState === 1) safe(() => my.ws.send('end'));
    teardown(my, { keepWs: !!my.ws });
  }
  function fail(my, e) { if (cur(my)) { env.toast('The announcement stopped: ' + (e?.message || e), true); teardown(my); } else if (my) teardown(my); }

  function closeWs(my) { if (my.wsGrace) { env.clearTimeout(my.wsGrace); my.wsGrace = null; } const ws = my.ws; my.ws = null; if (ws) { ws.onmessage = ws.onerror = ws.onclose = null; safe(() => ws.close()); } }

  /** ONE idempotent release of everything this session opened. Runs on stop, cancel, error, hidden page, timeout, server end and zone loss. */
  function teardown(my, { keepWs = false } = {}) {
    if (!my) return;
    const first = !my.released; my.released = true;
    if (first) {
      env.clearTimeout(my.maxT); env.clearTimeout(my.wsT); env.clearInterval(my.dog);
      safe(() => my.graph?.disconnect()); my.graph = null;
      stopTracks(my.stream);                                  // every MediaStreamTrack
      if (my.ctx && !my.shared) safe(() => my.ctx.close());   // a context we opened; the phone speaker's shared one is never closed
      safe(() => env.audioSession('playback'));
      safe(() => env.restore(my.ducked, { ctx: my.ctx, shared: my.shared })); my.ducked = null;
      safe(() => my.banner?.close()); my.banner = null;
      my.q = [];
      if (st === my) st = null;
      env.setButton(false);
    }
    if (!keepWs) closeWs(my);
    else if (my.ws && !my.wsGrace) my.wsGrace = env.setTimeout(() => closeWs(my), WS_GRACE_MS);   // the server answers "done"; close either way
  }
  function stopTracks(stream) { if (stream) for (const t of safe(() => stream.getTracks()) || []) safe(() => t.stop()); }

  /** Page hidden / frozen / left (the iOS app switcher, a lock screen, pagehide): the microphone must not outlive the page being visible. */
  function onHidden() { if (st) end(st, 'hidden'); }
  /** The server says no announcement is active any more, but ours is still up: it ended (idle, 90 s cap, replaced). */
  function onServerIdle() { if (st?.ready && cur(st)) teardown(st); }

  return { start, stop, toggle, onHidden, onServerIdle, state, get session() { return st; } };
}
