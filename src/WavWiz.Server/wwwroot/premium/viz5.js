// Premium 0.1.4 (HWMP-58 item 7): Now Playing visuals.
//  - "ring": a live ring of bars around the cover art. It reads the server's shared analysis feed (/ws/viz, the same one the classic visualizer uses) through
//    spectrumTap(), so it moves with what is audible in the zone this page controls and settles to a thin resting ring when the zone is quiet.
//  - "viz": the classic visualizer (js/viz.js Viz) in place of the cover, with the same eight looks; the picked look is the classic one (wavwiz.viz.v1).
// Hosts are plain elements marked data-vz5="ring|viz". The page render keeps them (they are opaque to the morph); sync() runs after every render,
// mounts new hosts and tears down hosts that left the page, so nothing keeps drawing for a page that is gone.
export function installViz5({ curGroup, selSpeaker }) {
  const live = new Map();          // host -> { stop() }
  globalThis.__pmviz = live;       // read by the tests
  let mods = null, loading = null, lastKey;
  const load = () => mods ? Promise.resolve(mods) : (loading = loading || Promise.all([import('/js/viz.js'), import('/js/vizmath.js')]).then(([V, M]) => (mods = { V, M })).catch(e => { loading = null; throw e; }));

  // Dec 25 2026 (Trevor: "Also can we have the visualizers follow the theme?" / "Mainly just the ring one the rest seem to folllw"):
  // the ring was always the orange-to-teal of the default theme. It now uses the same theme colors as the classic visualizer in theme mode
  // (js/viz.js themeColors -> js/vizcore.js palette: --accent at the top, --accent2 at the bottom), read every frame so a theme change shows at once.
  // The middle stop stays a lighter shade of the top color, as #ff8a5a was a lighter #ff5a22.
  const rgbOf = hex => { const h = String(hex).trim().replace(/^#/, ''); const n = /^[0-9a-f]{6}$/i.test(h) ? parseInt(h, 16) : /^[0-9a-f]{3}$/i.test(h) ? parseInt(h.split('').map(c => c + c).join(''), 16) : null; return n == null ? null : [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const lighten = (c, t) => 'rgb(' + c.map(v => Math.round(v + (255 - v) * t)).join(',') + ')';
  function ringColors() {
    let a = '', b = '';
    try { const cs = getComputedStyle(document.documentElement); a = cs.getPropertyValue('--accent').trim(); b = (cs.getPropertyValue('--accent2').trim() || cs.getPropertyValue('--teal').trim()); } catch { /* default below */ }
    const top = rgbOf(a) || [255, 60, 0], bot = rgbOf(b) || [18, 214, 194];
    return { top: 'rgb(' + top.join(',') + ')', mid: lighten(top, 0.27), bot: 'rgb(' + bot.join(',') + ')', glow: 'rgba(' + top.join(',') + ',.55)' };
  }

  function mountRing(cv, { V, M }) {
    const N = 48, vals = new Float64Array(N), band = new Float64Array(N), mags = new Float64Array(512), beat = new M.Beat();
    let wave = null, audible = false, last = 0, raf = 0, dead = false;
    const off = V.spectrumTap((w, a) => { wave = w; audible = a; });
    const frame = now => {
      if (dead) return; raf = requestAnimationFrame(frame);
      if (document.hidden || !cv.isConnected || now - last < 33) return;
      const dt = last ? Math.min(100, now - last) : 33; last = now;
      if (wave && audible) { M.magnitudes(wave, mags); M.bands(mags, N, band); M.smooth(vals, band); beat.push((vals[0] + vals[1] + vals[2] + vals[3]) / 4, dt); }
      else { for (let i = 0; i < N; i++) vals[i] *= 0.88; beat.push(0, dt); }
      const dpr = Math.min(window.devicePixelRatio || 1, 2), s = Math.round((cv.clientWidth || 340) * dpr);
      if (cv.width !== s) { cv.width = s; cv.height = s; }
      const g = cv.getContext('2d'), u = s / 800, c = s / 2, r0 = 250 * u * (1 + 0.035 * beat.pulse);
      g.clearRect(0, 0, s, s);
      const rc = ringColors();
      const grad = g.createLinearGradient(0, c - 350 * u, 0, c + 350 * u); grad.addColorStop(0, rc.top); grad.addColorStop(0.5, rc.mid); grad.addColorStop(1, rc.bot);
      g.strokeStyle = grad; g.lineWidth = Math.max(2, 7 * u); g.lineCap = 'round'; g.shadowColor = rc.glow; g.shadowBlur = 16 * u;
      g.beginPath();
      for (let i = 0; i < 2 * N; i++) {   // mirrored left / right so the ring is symmetric; bass at the top
        const k = i < N ? i : 2 * N - 1 - i, a = -Math.PI / 2 + (i + 0.5) / (2 * N) * Math.PI * 2, len = (8 + 100 * Math.min(1, vals[k] * 1.15)) * u;
        g.moveTo(c + Math.cos(a) * r0, c + Math.sin(a) * r0); g.lineTo(c + Math.cos(a) * (r0 + len), c + Math.sin(a) * (r0 + len));
      }
      g.stroke(); cv.parentElement?.classList.add('live');
    };
    raf = requestAnimationFrame(frame);
    return { stop() { dead = true; cancelAnimationFrame(raf); try { off(); } catch { /* gone */ } } };
  }

  function mountViz(host, { V }) {
    // data-vzp: a page backdrop (small, 30 fps) rather than the Now Playing stage
    const v = new V.Viz(host, host.dataset.vzp ? { preview: true } : { crisp: true, transparent: true });   // HWMP-117: full-screen Now Playing visuals float over the blurred album art
    setTimeout(() => { if (!v.destroyed && !v.started) v.start(); }, 0);
    return { viz: v, stop() { try { v.destroy(); } catch { /* gone */ } host.replaceChildren(); } };
  }

  // HWMP-96 (Dec 20 2026): Queue-first plays every queue in its own playback group ("default", "q:<id>", "jukebox"), while the old per-zone groups
  // ("g:<zone id>" -> "zg:<id>") no longer carry the music. The feed key is therefore the QUEUE that is heard:
  //  - a zone / speaker settings page (desktop zone detail, phone zone page): the queue that zone's speakers are checked onto
  //    (the selected speaker's own queue when one is picked), "none" when the zone is on no queue;
  //  - everywhere else (Now Playing ring / visualizer, desktop and phone): the active queue, the one Now Playing shows.
  // Before the queue list has loaded (or on a server without queues) the old zone key is kept.
  const queues = S => S?.qstate?.queues?.length ? S.qstate.queues : null;
  function pageKey(S, g) {
    if (!queues(S)) return g ? 'g:' + g.id : null;
    if (S.open != null) {
      const spk = selSpeaker?.();
      const sq = spk != null ? (S.qstate.speakers || []).find(d => String(d.id) === String(spk)) : null;
      if (sq) return sq.queueId || 'none';
      const z = (S.qstate.zones || []).find(x => String(x.id) === String(S.open));
      if (z) return z.queueId || 'none';
    }
    const qs = S.qstate.queues;
    return S.activeQueue && qs.some(q => q.id === S.activeQueue) ? S.activeQueue : (qs[0]?.id || 'default');
  }
  // Jukebox page: the Jukebox session's own music only. Classic Premium Jukebox plays in the chosen zone's own group (zoneKey "g:<id>"), unless that
  // zone's speakers were moved onto the dedicated Jukebox queue - then the Jukebox queue is what they play. Jukebox off: idle ("none"), unless a
  // dedicated Jukebox queue exists (Queue-first), which is then the Jukebox's music.
  function jukeboxKey(S) {
    const jbQ = queues(S)?.find(q => q.isJukebox || q.id === 'jukebox');
    if (S.jukebox?.running && S.jukebox.zoneKey) {
      const m = /^g:(\d+)$/.exec(S.jukebox.zoneKey);
      const z = m ? (S.qstate?.zones || []).find(x => String(x.id) === m[1]) : null;
      if (jbQ && z && z.queueId === jbQ.id) return jbQ.id;
      return S.jukebox.zoneKey;
    }
    return jbQ ? jbQ.id : 'none';
  }

  // HWMP-163 (Trevor, Dec 23 2026): the Waveform river track line (its playback marker) never moved on Premium's Now Playing, because Premium never told
  // the classic visualizer where the song is. While a Now Playing visualizer is shown, feed it the active queue's playback fraction
  // (position / duration, clamped 0..1), the same rule the classic Now Playing uses: null (marker centered) for live sources or an unknown duration.
  // Position is S.pos / S.posAt, the value Premium's Now Playing seek bar shows (active queue, smoothed between updates, follows seeks).
  const isLiveItem = it => !!it && (it.kind === 'radio' || it.kind === 'airplay' || it.kind === 'spotify' || it.kind === 'input');
  let progTimer = 0;
  function feedProgress() {
    if (!mods?.V?.setVizProgress) return;
    const S = globalThis.__pm, n = S?.now; if (!n) return;
    const pos = Number.isFinite(S.pos) ? (n.state === 'playing' && Number.isFinite(S.posAt) ? S.pos + (performance.now() - S.posAt) : S.pos) : n.positionMs;
    const dur = Number.isFinite(n.durationMs) ? n.durationMs : 0;
    const f = !n.item || isLiveItem(n.item) || !(dur > 0) || !Number.isFinite(pos) ? null : Math.min(1, Math.max(0, pos / dur));
    mods.V.setVizProgress(f);
  }
  /** Called after every render. */
  function sync(root) {
    for (const [el, m] of live) if (!el.isConnected) { m.stop(); live.delete(el); }
    // 0.1.8 (Trevor): on the Jukebox page the visualizer shows the Jukebox session's own zone only, never the player bar's zone.
    // Jukebox off: pinned to a zone that does not exist with no fallback, so the backdrop stays idle instead of following another zone.
    const S = globalThis.__pm, jbPage = S?.route === 'jukebox';
    const g = curGroup(), key = jbPage ? jukeboxKey(S) : pageKey(S, g);
    if (key !== lastKey) { lastKey = key; globalThis.__wavwizZoneKey = key; try { dispatchEvent(new Event('wavwiz:zone')); } catch { /* no window */ } }
    // HWMP-163: keep the track line in step while a Now Playing visualizer is on screen (seek-bar-only updates don't re-render)
    const vzShown = !jbPage && [...(root || document).querySelectorAll('[data-vz5="viz"]')].some(el => !el.hasAttribute('data-vzp'));
    if (vzShown && !progTimer) progTimer = setInterval(feedProgress, 250);
    else if (!vzShown && progTimer) { clearInterval(progTimer); progTimer = 0; }
    if (vzShown) { if (mods) feedProgress(); else load().then(feedProgress).catch(() => { }); }
    const hosts = [...(root || document).querySelectorAll('[data-vz5]')].filter(el => !live.has(el));
    if (!hosts.length) return;
    for (const el of hosts) live.set(el, { stop() { } });   // claimed while the modules load
    load().then(m => { for (const el of hosts) { if (!el.isConnected) { live.delete(el); continue; } live.set(el, el.dataset.vz5 === 'viz' ? mountViz(el, m) : mountRing(el, m)); } })
      .catch(e => { console.warn('viz5:', e); for (const el of hosts) live.delete(el); });   // modules failed: the static ring stays
  }
  /** The classic looks: [[key, title], ...] and the current one. */
  const looks = async () => { const { V } = await load(); return { list: V.VIZ_LIST, cur: V.vizPrefs().engine }; };
  const pick = async k => { await load(); for (const m of live.values()) m.viz?.setEngine?.(k); if (!live.size || ![...live.values()].some(m => m.viz)) { const { V } = mods; const p = V.vizPrefs(); p.engine = k; V.saveVizPrefs(p); } };
  return { sync, looks, pick };
}
