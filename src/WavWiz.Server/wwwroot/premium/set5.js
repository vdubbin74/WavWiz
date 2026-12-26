// WavWiz Premium r5 Settings › Sound and Settings › Zones & speakers (Advanced) on the real settings APIs:
// GET/PUT /settings (playback.crossfadeSec, playback.replayGain, playback.streamRate, announce.chime, announce.levelDb, airplay.levelDb, spotify.levelDb,
// live.limiter, bt/wired.defaultLatencyMs, calibration.micDefault, calibration.testLevelDb, spotify.enabled), GET/POST /airplay/settings (AirPlay 2 speakers,
// buffered AAC, firewall rules), GET /receivers (AirPlay receiver state), GET /airplay/health (connected AirPlay 2 speakers).
// Renders: desktop-settings-sound, desktop-settings-zones-advanced, phone-settings-sound(-2), phone-settings-zones-advanced(-2,-3).
export function installSet5(ctx) {
  const { S, api, esc, I, toast, render, isAdmin, openClassic } = ctx;
  const D = { s: null, ap: null, rc: null, aph: [], loading: false };
  async function load() {
    if (D.loading) return; D.loading = true;
    const [s, ap, rc, aph] = await Promise.all([api('/settings').catch(() => ({})), api('/airplay/settings').catch(() => null), api('/receivers').catch(() => null), api('/airplay/health').catch(() => [])]);
    Object.assign(D, { s: s || {}, ap, rc, aph: aph || [], loading: false }); render();
  }
  const v = (k, d) => D.s && D.s[k] !== undefined && D.s[k] !== null ? D.s[k] : d;
  async function put(body, msg) { const old = { ...D.s }; Object.assign(D.s, body);
    // HWMP-108: a new test sound level restarts the inline calibration start screen so the next run uses it (never while a run is in progress)
    if ('calibration.testLevelDb' in body) { const h = document.querySelector('[data-s5cal]'); if (h && h.querySelector('[data-c5="start"]')) { h.__c5mounted = false; h.innerHTML = ''; } }
    render();
    try { await api('/settings', { method: 'PUT', body }); if (msg) toast(msg); } catch (e) { D.s = old; render(); toast(e.message, true); } }
  const sw = (on, k, lbl) => '<div class="sw' + (on ? ' on' : '') + '" role="switch" tabindex="0" aria-checked="' + !!on + '" aria-label="' + esc(lbl) + '" data-s5="' + k + '"></div>';
  const tgl = (t, d, on, k) => '<div class="tgl"><div class="grow"><b>' + t + '</b>' + (d ? '<small>' + d + '</small>' : '') + '</div>' + sw(on, k, t) + '</div>';
  const pct = (x, a, b) => Math.round((x - a) / (b - a) * 100);
  const slider = (k, x, a, b, step, lbl, val) => '<div class="s5rng"><div class="track grow" data-s5r="' + k + '" data-min="' + a + '" data-max="' + b + '" data-step="' + step + '" role="slider" tabindex="0" aria-label="' + esc(lbl) + '" aria-valuemin="' + a + '" aria-valuemax="' + b + '" aria-valuenow="' + x + '"><i style="width:' + pct(x, a, b) + '%"></i><b style="left:' + pct(x, a, b) + '%"></b></div><b class="s5v">' + val + '</b></div>';
  const card = (t, d, body, extra = '') => '<div class="card s5c"' + extra + '><div class="row" style="gap:10px"><h3 class="grow">' + t + '</h3>' + (isAdmin() ? '' : '<span class="chip">Admin</span>') + '</div>' + (d ? '<div class="d">' + d + '</div>' : '') + body + '</div>';
  const step = (k, x, lbl) => '<div class="s5st"><span class="ibtn sm" role="button" tabindex="0" aria-label="' + lbl + ' down" data-s5="dn" data-k="' + k + '">' + I('down', 16) + '</span><b>+' + x + ' dB</b><span class="ibtn sm" role="button" tabindex="0" aria-label="' + lbl + ' up" data-s5="up" data-k="' + k + '">' + I('up', 16) + '</span></div>';
  const RG = { off: 'Off (default) - play files exactly as they are', auto: 'Automatic - album in album order, song on shuffle', track: 'Song - every song at the same loudness', album: 'Album - keeps an album’s loud and quiet songs' };
  const xfLabel = x => x > 0 ? x + ' s' : 'Off';
  const lvl = x => (x > 0 ? '+' : x < 0 ? '−' : '') + Math.abs(x) + ' dB';

  // ---------------- Sound
  const httpsNote = '<div class="sh5note" style="margin-top:12px"><b>Need Tap to talk or phone mic?</b> Browsers require a secure HTTPS connection for the microphone. <span class="btn sm" role="button" tabindex="0" data-s5="gohttps" style="margin-left:6px">Phone &amp; HTTPS →</span></div>';
  function sound() {
    if (!D.s) { load(); return '<div class="card"><div class="d">Loading…</div></div>'; }
    const xf = +v('playback.crossfadeSec', 0), rg = v('playback.replayGain', 'off'), rate = String(v('playback.streamRate', '48000')), ch = v('announce.chime', true) !== false, al = +v('announce.levelDb', 0);
    let h = card('Crossfade', '', slider('playback.crossfadeSec', xf, 0, 12, 1, 'Crossfade', xfLabel(xf)) + '<div class="d">Blends the end of a song into the next one, 0 to 12 s. Songs of the same album stay gapless.</div>') +
      card('Volume leveling (ReplayGain)', '', '<div class="inp s5sel" role="button" tabindex="0" data-s5="rg">' + esc(RG[rg] || rg) + I('down') + '</div><div class="d">Options: Off · Automatic · Song · Album. Uses ReplayGain or R128 tags; never makes a song clip.</div>') +
      card('Streaming quality', 'How WavWiz sends music to your speakers. Applies from the next song.', [['48000', 'Studio (24-bit / 48 kHz)', 'Default. Works on every speaker.'], ['96000', 'Studio Max (24-bit / 96 kHz)', 'Uses about twice the network bandwidth. Best on wired or strong Wi-Fi.']].map(([k, t, d]) =>
        '<div class="s5rad' + (rate === k ? ' on' : '') + '" role="radio" tabindex="0" aria-checked="' + (rate === k) + '" data-s5="rate" data-v="' + k + '"><span class="rb"></span><div><b>' + t + '</b><small>' + d + '</small></div></div>').join('') + '<div class="d">Radio, AirPlay and Spotify always stream at 48 kHz.</div>') +
      card('Announcements', (document.documentElement.classList.contains('handset') ? 'Press to talk' : 'Hold to talk') + ' to a zone or the whole house.', tgl('Chime before announcements', '', ch, 'chime') + '<div class="row s5lbl"><span>Announcement loudness</span>' + slider('announce.levelDb', al, -12, 6, 1, 'Announcement loudness', lvl(al)) + '</div>' + httpsNote);
    return h;
  }
  // ---------------- Zones & speakers (Advanced)
  function zonesAdv(phone) {
    if (!D.s) { load(); return '<div class="card"><div class="d">Loading…</div></div>'; }
    const tl = +v('calibration.testLevelDb', -20), ap = D.ap, rc = D.rc?.airplay;
    const apOn = v('airplay.enabled', true) !== false;   // HWMP-156: AirPlay switch (setting airplay.enabled, on unless switched off)
    const apState = !apOn || rc?.enabled === false ? 'Switched off.' : !rc ? 'Status unknown.' : rc.hint ? rc.hint : rc.running && rc.ready ? (rc.inSession ? 'Playing from a phone or Mac now.' : 'Ready.') : !rc.installed ? 'Not installed on this PC.' : 'Starting…';
    return (   // HWMP-165: one AirPlay & Spotify Connect card: the AirPlay / Spotify Connect switches, the AirPlay 2 speaker options
      // (was its own "AirPlay 2 speakers" card) and the AirPlay / Spotify boost and limiter (was in Settings > Sound). Same keys, same saves.
      card('AirPlay &amp; Spotify Connect', 'Play from phones and Macs.',
        '<div class="tgl"><div class="grow"><b>AirPlay</b><small>“' + esc(S.productName || 'WavWiz') + ' – Everywhere” shows while a speaker in a zone is online. ' + esc(apState) + '</small></div>' + sw(apOn && rc?.enabled !== false, 'airplay', 'AirPlay') + '</div>' +
        tgl('Spotify Connect', 'Requires Spotify Premium.', v('spotify.enabled', false) === true, 'spotify') +
        '<div class="s5sub">AirPlay 2 speakers</div>' +
        (!ap ? '<div class="d">Only the administrator can change these.</div>' :
        tgl('AirPlay 2 speakers', 'On by default. Sonos, WiiM and some TVs need this on. Needs UDP 319/320 through the firewall.', ap.airPlay2Experimental, 'ap2') +
        tgl('Buffered audio (AAC)', 'Faster pause and seek. Off: uncompressed realtime audio.', ap.airPlay2Buffered, 'aac') +
        ((ap.firewall || []).length ? '<div class="row" style="margin-top:12px"><span class="btn sm" data-s5="fw">Windows firewall rules · Copy this command</span></div>' : '')) +
        '<div class="s5sub">Boost and limiter</div>' +
        '<div class="tgl"><div class="grow"><b>AirPlay boost</b><small>Extra level, 0 to +6 dB</small></div>' + step('airplay.levelDb', +v('airplay.levelDb', 0), 'AirPlay boost') + '</div>' +
        '<div class="tgl"><div class="grow"><b>Spotify Connect boost</b><small>Extra level, 0 to +6 dB</small></div>' + step('spotify.levelDb', +v('spotify.levelDb', 0), 'Spotify Connect boost') + '</div>' +
        tgl('Limiter on AirPlay, Spotify and inputs', 'Catches loud peaks after the boost. Adds no delay.', v('live.limiter', true) !== false, 'limiter') +
        '<div class="d s5apdiag">Receiver status, Restart AirPlay and Clear orphans are in <span class="s5lnk" role="link" tabindex="0" data-act="ssgo" data-g="pc" data-tab="diag" data-find="Receivers (AirPlay &amp; Spotify)">This server › Diagnostics</span>.</div>') +
      card('Delay defaults', 'Used until a speaker is calibrated (shown as “not calibrated”).',
        '<div class="tgl"><div class="grow"><b>Bluetooth speaker (typical)</b></div><input class="inp s5num" inputmode="numeric" data-s5n="bt.defaultLatencyMs" value="' + v('bt.defaultLatencyMs', 200) + '" aria-label="Bluetooth default delay"><span class="dim">ms</span></div>' +
        '<div class="tgl"><div class="grow"><b>Wired / HDMI / built-in</b></div><input class="inp s5num" inputmode="numeric" data-s5n="wired.defaultLatencyMs" value="' + v('wired.defaultLatencyMs', 0) + '" aria-label="Wired default delay"><span class="dim">ms</span></div>' +
        '<div class="tgl"><div class="grow"><b>AirPlay speaker (typical)</b></div><input class="inp s5num" inputmode="numeric" data-s5n="airplay.defaultLatencyMs" value="' + v('airplay.defaultLatencyMs', 0) + '" aria-label="AirPlay default delay"><span class="dim">ms</span></div>' +
        '<div class="tgl"><div class="grow"><b>DLNA speaker (typical)</b></div><input class="inp s5num" inputmode="numeric" data-s5n="dlna.defaultLatencyMs" value="' + v('dlna.defaultLatencyMs', 0) + '" aria-label="DLNA default delay"><span class="dim">ms</span></div>') +
      // HWMP-108: the ONE Calibration card. The mic choice (This PC's mic / Phone / By ear), microphone selector and Start calibration
      // are the real calibration flow, mounted inline by cal5.mountInline (no popover, no dead classic buttons).
      card('Calibration', 'Lines up the delay of every speaker so they play in sync. Pick This PC’s mic, Phone or By ear below, then Start calibration.',
        '<div class="row s5lbl"><span>Test sound level</span>' + slider('calibration.testLevelDb', tl, -40, -6, 1, 'Test sound level', lvl(tl)) + '</div>' +
        '<div class="s5cal" data-s5cal></div>') +
      (phone ? card('Phone role', 'Plays audio on this phone, or only controls playback.', '<div class="tgl"><div class="seg"><span' + (localStorage.getItem('wavwiz.remoteOnly') === '0' ? ' class="on"' : '') + ' data-act="remote" data-v="0">Plays audio</span><span' + (localStorage.getItem('wavwiz.remoteOnly') === '1' ? ' class="on"' : '') + ' data-act="remote" data-v="1">Control only</span></div></div>') : ''));
  }
  async function apSet(body) { try { D.ap = await api('/airplay/settings', { method: 'POST', body }); toast('Saved'); render(); } catch (e) { toast(e.message, true); } }
  async function act(el, ev) {
    const k = el.dataset.s5, at = { x: ev.clientX, y: ev.clientY };
    switch (k) {
      case 'rg': return ctx.menu(at.x, at.y, [{ h: 'Volume leveling' }, ...Object.entries(RG).map(([m, l]) => ({ label: l + (v('playback.replayGain', 'off') === m ? '  ✓' : ''), run: () => put({ 'playback.replayGain': m }, 'Volume leveling saved') }))]);
      case 'rate': return put({ 'playback.streamRate': el.dataset.v }, 'Streaming quality saved');
      case 'gohttps': S.setGroup = 'share'; S.route = 'settings'; if (document.documentElement.classList.contains('handset')) S.psub = 'share'; return render();
      case 'chime': return put({ 'announce.chime': !(v('announce.chime', true) !== false) });
      case 'limiter': return put({ 'live.limiter': !(v('live.limiter', true) !== false) });
      case 'airplay': return put({ 'airplay.enabled': !(v('airplay.enabled', true) !== false) }).then(() => load());   // HWMP-156
      case 'spotify': return put({ 'spotify.enabled': !(v('spotify.enabled', false) === true) });
      case 'up': case 'dn': { const key = el.dataset.k, x = Math.max(0, Math.min(6, +v(key, 0) + (k === 'up' ? 1 : -1))); return put({ [key]: x }); }
      case 'mic': return put({ 'calibration.micDefault': el.dataset.v });
      case 'ap2': return apSet({ airPlay2Experimental: !D.ap?.airPlay2Experimental });
      case 'aac': return apSet({ airPlay2Buffered: !D.ap?.airPlay2Buffered });
      case 'fw': { const t = (D.ap?.firewall || []).join('\n'); try { await navigator.clipboard.writeText(t); toast('Copied. Paste it in an administrator PowerShell window.'); } catch { toast(t); } return; }
    }
  }
  // sliders: drag, arrow keys; saves on release
  function install(root) {
    root.addEventListener('pointerdown', ev => { const tr = ev.target.closest('[data-s5r]'); if (!tr) return; ev.preventDefault();
      const a = +tr.dataset.min, b = +tr.dataset.max, st = +tr.dataset.step || 1;
      const val = e => { const r = tr.getBoundingClientRect(); return Math.round((a + Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * (b - a)) / st) * st; };
      const mv = e => { const x = val(e), p = pct(x, a, b); tr.querySelector('i').style.width = p + '%'; tr.querySelector('b').style.left = p + '%'; const o = tr.parentNode.querySelector('.s5v'); if (o) o.textContent = tr.dataset.s5r === 'playback.crossfadeSec' ? xfLabel(x) : lvl(x); };
      const up = e => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); put({ [tr.dataset.s5r]: val(e) }); };
      addEventListener('pointermove', mv); addEventListener('pointerup', up); mv(ev); });
    root.addEventListener('keydown', ev => {
      const tr = ev.target.closest?.('[data-s5r]');
      if (tr) { const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[ev.key]; if (!d) return; ev.preventDefault(); const x = Math.max(+tr.dataset.min, Math.min(+tr.dataset.max, +tr.getAttribute('aria-valuenow') + d * (+tr.dataset.step || 1))); put({ [tr.dataset.s5r]: x }).then(() => document.querySelector('[data-s5r="' + tr.dataset.s5r + '"]')?.focus()); return; }
      const b = ev.target.closest?.('[data-s5]'); if (b && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); b.click(); }
    });
    root.addEventListener('change', ev => { const n = ev.target.closest?.('[data-s5n]'); if (!n) return; const x = Math.max(0, Math.min(1000, Math.round(+n.value || 0))); put({ [n.dataset.s5n]: x }, 'Saved'); });
  }
  return { sound, zonesAdv, act, install, load, D };
}
