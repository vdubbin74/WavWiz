// WavWiz Premium r5 Settings › This computer: About / Backup / Accounts & password / Diagnostics tabs (renders desktop-settings-about,
// desktop-settings-diagnostics, phone-settings-about(-2), phone-settings-diagnostics(-2,-3)). Real data: /status, /health/receivers, /zones;
// fixes: POST /health/airplay/restart, POST /health/orphans/clear. Licenses are the files the server ships under /licenses.
export function installPc5(ctx) {
  const { S, api, esc, I, toast, render, PRODUCT, isAdmin, panel, askConfirm, refresh } = ctx;
  const D = { st: null, rc: null, at: 0 };
  // About › What’s new: one general 0.9.2 entry covering everything since the last public release, 0.8.4 (the old per-build list and the extra feature notes are gone).
  // 0.9.3 (Dec 26 2026): a short entry for the fixes since 0.9.2, shown above the kept 0.9.2 notes.
  // 0.9.4 (Dec 27 2026): Jellyfin connector + Home shelves, album favorite fix, Devices/Library UI polish.
  const NEW_094 = [
    'Jellyfin: connect a Jellyfin server under Settings › Music › Remote libraries, report plays, sync favorites, and browse From Jellyfin shelves on Home.',
    'Favorites: fixed album favoriting.',
    'Devices: cleaner layout with the volume lock left of the slider, mute on the right, speaker icon before the zone count, and options aligned on the right edge.',
    'Library: the options button stays in place across Music, Playlists, Radio, and Inputs, back buttons sit above the header like “‹ Queues”, and returning from Library tools restores your tab and scroll position.',
  ];
  const NEW_093 = [
    'Phone Now Playing: the ring no longer shows behind the visualizers.',
    'Queue volume: the slider works again instead of saying “queue not found”.',
    'Sleep timer: the menu shows which choice is selected, and End of song and End of album follow the queue you are viewing. Everywhere still stops every queue.',
    'Queue: a song you drag to a new spot stays there, and every browser shows the same order.',
    'CD ripper: new desktop layout with a Genre field beside Year. Genre is saved in the ripped files, and the page scrolls when a long disc makes it longer.',
  ];
  const NEW_092 = [
    'Complete redesign of the app, with a new desktop and iPhone layout and queues kept separate from zones.',
    'Setup upgrades an existing 0.8.4 install in place, keeps a safety copy of the old data, and brings over the library, settings, speakers, and queues. Each old zone that had speakers becomes its own queue.',
    'Speakers, scenes, alarms, schedules, and the sleep timer were redesigned. Alarms and schedules now use scenes.',
    'Library updates include the A-Z rail, playlist import and export, and Recent radio stations on Home. Playing a station from the directory no longer saves it.',
    'AirPlay starts on the queue the speakers are already on, and speaker reconnects and the first Add a speaker search are fixed.',
    'Phone fixes include the lock screen, the PIN screen on short windows, and slide-up menus that close with a swipe.',
  ];
  const FILES = [['/licenses/LICENSE.txt', 'WavWiz license'], ['/licenses/THIRD-PARTY-NOTICES.txt', 'Third-party notices'], ['/licenses/FFMPEG-BUILD.txt', 'FFmpeg build configuration and source']];
  /** HWMP-58: raw text files (LICENSE ...) never replace the app (an installed iPhone Home Screen app has no Back button): they open in a sheet (phone) or panel (desktop) with Close, fetched and shown in a <pre>. */
  async function viewText(url, title, at) {
    const pn = panel(title || 'Document', at); pn.p.classList.add('lic5p'); pn.body.innerHTML = '<div class="d">Loading…</div>';
    try {
      const r = await fetch(url, { credentials: 'same-origin' }); if (!r.ok) throw new Error('Could not load ' + (title || 'the file') + ' (' + r.status + ').');
      const t = await r.text(); pn.body.innerHTML = '<div class="lic5w"><pre class="lic5" tabindex="0"></pre><div class="pf"><button type="button" class="btn pri" data-lic5-close>Close</button></div></div>';
      pn.body.querySelector('pre').textContent = t; pn.body.querySelector('[data-lic5-close]').onclick = () => pn.close(); pn.fit(); pn.body.querySelector('[data-lic5-close]').focus({ preventScroll: true });
    } catch (e) { pn.body.innerHTML = '<div class="lic5w"><div class="d"></div><div class="pf"><button type="button" class="btn pri" data-lic5-close>Close</button></div></div>'; pn.body.querySelector('.d').textContent = e.message; const cb = pn.body.querySelector('[data-lic5-close]'); cb.onclick = () => pn.close(); cb.focus({ preventScroll: true }); }
  }
  // Every other link: external pages open in a new window (never in the app itself), raw text files open in the viewer above.
  document.addEventListener('click', ev => {
    const a = ev.target.closest?.('a[href]'); if (!a || a.hasAttribute('download') || ev.defaultPrevented) return;
    const h = a.getAttribute('href') || ''; if (!h || /^(#|blob:|javascript:|mailto:|tel:)/i.test(h)) return;
    let u; try { u = new URL(h, location.href); } catch { return; }
    if (u.origin !== location.origin) { ev.preventDefault(); window.open(u.href, '_blank', 'noopener,noreferrer'); return; }
    if (/^\/licenses\//.test(u.pathname) || /\.(txt|md|log)$/i.test(u.pathname)) { ev.preventDefault(); const r = a.getBoundingClientRect(); viewText(u.pathname, (a.textContent || '').trim() || 'Document', { x: r.left, y: r.bottom + 6 }); }
  }, true);
  async function load(force) {
    if (!force && Date.now() - D.at < 10000) return; D.at = Date.now();
    const [st, rc, dv] = await Promise.all([api('/status').catch(() => null), api('/health/receivers').catch(() => null), isAdmin() ? api('/diagnostics/devices').catch(() => null) : null]); Object.assign(D, { st, rc, dv: Array.isArray(dv) ? dv : null }); render();
  }
  const ok = (good, t) => '<span class="chip' + (good ? ' teal' : ' warn') + '">' + (t || (good ? 'OK' : 'Check')) + '</span>';
  const row = (t, d, right = '') => '<div class="tgl"><div class="grow"><b>' + t + '</b><small>' + d + '</small></div>' + right + '</div>';
  function tabs(cur) { return '<div class="seg pc5tabs">' + [['accounts', 'Accounts &amp; password'], ['backup', 'Backup'], ['diag', 'Diagnostics'], ['about', 'About']].map(([k, l]) => '<span' + (cur === k ? ' class="on"' : '') + ' data-pc5="tab" data-v="' + k + '">' + l + '</span>').join('') + '</div>'; }
  function about() {
    const v = S.auth?.appVersion;
    return '<div class="card s5c s5wide"><h3>' + esc(PRODUCT.display(v)) + '</h3><div class="row" style="gap:14px;margin-top:12px"><img src="/premium/art/emblem.svg" alt="" style="width:40px;height:40px"><div><b>' + esc(PRODUCT.display(v)) + ' (BETA)</b><div class="d" style="margin:2px 0 0">' + esc(['Build ' + (D.st?.appVersion || v || ''), D.st?.channel, '© 2026 vdubbin74 · MIT license'].filter(Boolean).join(' · ')) + '</div></div></div></div>' +
      '<div class="card s5c"><h3>What’s new</h3><div class="d">Changes since 0.8.4.</div>' + '<div class="lr" style="align-items:flex-start"><span class="ic">' + I('sparkle', 15) + '</span><div class="grow"><b>0.9.4</b><ul style="margin:6px 0 0;padding-left:18px">' + NEW_094.map(t => '<li style="margin-top:4px"><small style="white-space:normal;overflow:visible;text-overflow:clip;line-height:1.45">' + esc(t) + '</small></li>').join('') + '</ul></div></div>' + '<div class="lr" style="align-items:flex-start;margin-top:12px"><span class="ic">' + I('sparkle', 15) + '</span><div class="grow"><b>0.9.3</b><ul style="margin:6px 0 0;padding-left:18px">' + NEW_093.map(t => '<li style="margin-top:4px"><small style="white-space:normal;overflow:visible;text-overflow:clip;line-height:1.45">' + esc(t) + '</small></li>').join('') + '</ul></div></div>' +  '<div class="lr" style="align-items:flex-start;margin-top:12px"><span class="ic">' + I('sparkle', 15) + '</span><div class="grow"><b>0.9.2</b><ul style="margin:6px 0 0;padding-left:18px">' + NEW_092.map(t => '<li style="margin-top:4px"><small style="white-space:normal;overflow:visible;text-overflow:clip;line-height:1.45">' + esc(t) + '</small></li>').join('') + '</ul></div></div></div>' +
      '<div class="card s5c"><h3>Privacy</h3><div class="d">' + esc(PRODUCT.name) + ' runs on your own PC. Nothing is sent anywhere except optional online art lookups (artist and album names only), Last.fm if you connect it, and Tailscale if you turn it on.</div></div>' +
      '<div class="card s5c"><h3>Credits</h3><div class="d">FFmpeg · .NET · SQLite · QRCoder · Microsoft Edge WebView2 · AirPlay receiver · Spotify Connect add-on (unofficial) · Inno Setup · Subsonic API · Home Assistant</div></div>' +
      '<div class="card s5c"><h3>Licenses and source</h3><div class="row" style="gap:8px;flex-wrap:wrap;margin-top:12px">' + FILES.map(([u, t]) => '<span class="btn sm" role="button" tabindex="0" data-pc5="doc" data-u="' + u + '" data-t="' + esc(t) + '">' + t + '</span>').join('') + '</div></div>';
  }
  function backup() {
    return '<div class="card s5c"><h3>Backup &amp; restore</h3><div class="d">Save everything (zones, speakers, EQ, playlists, accounts) to a file, or restore one.</div><div class="row" style="margin-top:14px"><span class="btn sm pri" data-act="classic" data-what="general">Open backup</span></div></div>';
  }
  function diag() {
    if (!D.st && !D.rc) { load(); return '<div class="card s5c s5wide"><div class="d">Checking…</div></div>'; }
    load(); const st = D.st || {}, rc = D.rc || {}, lib = st.library || {}, on = S.devices.filter(d => d.connected).length, off = S.devices.length - on;
    const steps = [['Choose a music folder', (lib.tracks || 0) > 0, 'library', 'Music folders'], ['Add a device', S.devices.length > 0, 'addspk', 'Add a device'], ['Calibrate (PC microphone first)', S.devices.some(d => (d.outputs || []).some(o => o.active && !o.notCalibrated && o.measuredWith)), 'zonescal', 'Calibrate…']];
    const left = steps.filter(s => !s[1]).length, ap = rc.airplay || {}, sp = rc.spotify || {}, orph = rc.orphans;
    const orphN = Array.isArray(orph) ? orph.length : (orph?.count ?? 0);
    const listen = st.listen?.addresses?.map(a => a.ip || a.address || a).filter(Boolean).slice(0, 3).join(', ') || st.bind || '';
    return '<div class="card s5c"><h3>Getting started' + (left ? ' (' + left + ' to go)' : '') + '</h3>' + steps.map(([t, done, w, b]) => '<div class="lr"><span class="ic">' + I(done ? 'check' : 'info', 15) + '</span><div class="grow"><b>' + t + '</b><small>' + (done ? 'Done' : 'Do this') + '</small></div>' + (done ? '' : '<span class="btn sm pri" data-act="classic" data-what="' + w + '">' + b + '</span>') + '</div>').join('') + '</div>' +
      '<div class="card s5c"><h3>Status</h3>' + row('Library', (lib.tracks ?? 0).toLocaleString() + ' songs · ' + (lib.scanning || st.library?.scanning ? 'scanning' : 'not scanning'), ok(true)) + row('Speakers', on + ' online · ' + off + ' offline', ok(on > 0)) +
        row('HTTPS', st.tls?.enabled ? 'On' + (st.tls?.state ? ' · ' + esc(st.tls.state) : '') : 'Off', ok(!!st.tls?.enabled, st.tls?.enabled ? 'OK' : 'Off')) + row('Version', esc(st.display || '') + ' · up ' + Math.round((st.uptimeSec || 0) / 3600) + ' h', '') +
        ((st.warnings || []).length ? '<div class="nt warn">' + (st.warnings || []).map(w => esc(w.text || w.message || w)).join('<br>') + '</div>' : '') + '<div class="row" style="gap:8px;margin-top:12px"><span class="btn sm" data-pc5="refresh">Refresh</span></div></div>' +
      '<div class="card s5c"><h3>Receivers (AirPlay &amp; Spotify)</h3>' + row('AirPlay', !ap.enabled ? 'Switched off' : (ap.running ? 'Running' : (rc.houseReady === false ? 'Stopped · hidden until a connected speaker is on a queue' : 'Stopped')) + (ap.feed?.targetMs ? ' · Buffer ' + Math.round(ap.feed.bufferedMs || 0) + ' ms of ' + ap.feed.targetMs + ' ms · drop-outs ' + (ap.feed.underruns || 0) : '') + (ap.lastError ? ' · ' + esc(ap.lastError) : ''), ap.enabled ? ok(ap.running && ap.ready) : '') +
        row('Spotify Connect', !sp.enabled ? 'Switched off' : (sp.running ? 'Running' : (rc.houseReady === false ? 'Stopped · hidden until a connected speaker is on a queue' : 'Stopped')) + (sp.lastError ? ' · ' + esc(sp.lastError) : ''), sp.enabled ? ok(sp.running) : '') +
        row('Orphaned sessions', orphN ? orphN + ' found' : 'None. Every connection is accounted for.', '') + (isAdmin() ? '<div class="row" style="gap:8px;margin-top:12px"><span class="btn sm" data-pc5="aprestart">Restart AirPlay</span><span class="btn sm" data-pc5="orphans">Clear orphans</span></div>' : '') + '</div>' +
      '<div class="card s5c"><h3>Network check</h3>' + row(esc(PRODUCT.name) + ' listens on', esc(listen || 'unknown') + (st.ports ? ' · port ' + st.ports.http : ''), '') + row('From this device', S.connected === false ? 'Reconnecting…' : 'Web connection OK', ok(S.connected !== false)) + '</div>' +
      '<div class="card s5c s5wide"><h3>Devices</h3>' + devicesHtml() + '</div>';
  }
  // Devices as small cards: name, type, status, IP address, and (admins) one action: Revoke for a speaker that signs in with a paired token,
  // Forget for AirPlay / Cast / DLNA speakers. Non-admins keep the plain list (the card details and actions are admin only).
  function devicesHtml() {
    const myId = (() => { try { return localStorage.getItem('wavwiz.webRoom.id'); } catch { return ''; } })();
    const remote = d => !!(d.isWeb && !d.connected && (d.remoteOnly || (myId && d.playerId === myId && localStorage.getItem('wavwiz.remoteOnly') === '1')));
    const typeOf = d => String(d.playerId || '').split(':')[0] === d.playerId ? (d.isWeb ? 'Browser' : 'WavWiz Player') : String(d.playerId).split(':')[0].replace('airplay', 'AirPlay').replace('cast', 'Cast').replace('dlna', 'DLNA');
    if (!isAdmin() || !D.dv) return '<table class="tbl pc5tbl"><tr><th>Speaker</th><th>Type</th><th>Status</th></tr>' + S.devices.map(d => '<tr><td>' + esc(d.name) + '</td><td>' + esc(typeOf(d)) + '</td><td>' + (d.connected ? 'Online' : remote(d) ? 'Remote' : 'Offline') + '</td></tr>').join('') + '</table>';
    const live = Object.fromEntries(S.devices.map(d => [d.playerId, d]));
    if (!D.dv.length) return '<div class="d">No devices yet.</div>';
    return '<div class="pc5devs">' + D.dv.map(k => {
      const d = live[k.playerId] || k;
      const status = d.connected ? 'Online' : remote(d) ? 'Remote' : k.externalState === 'standby' ? 'Standby' : 'Offline';
      const icon = k.type === 'Browser' ? 'users' : 'system';
      const btn = k.action === 'revoke' ? '<span class="btn sm dng" role="button" tabindex="0" data-pc5="devrevoke" data-tok="' + k.tokenId + '" data-pid="' + esc(k.playerId) + '">Revoke</span>'
        : k.action === 'forget' ? '<span class="btn sm dng" role="button" tabindex="0" data-pc5="devforget" data-pid="' + esc(k.playerId) + '">Forget</span>' : '';
      return '<div class="pc5dev" data-dev="' + esc(k.playerId) + '"><div class="pc5dev-h"><span class="ic">' + I(icon, 14) + '</span><b>' + esc(d.name || k.name) + '</b></div>' +
        '<div class="pc5dev-m"><span>' + esc(k.type) + '</span><span class="pc5dev-s' + (d.connected ? ' on' : '') + '">' + status + '</span>' + (k.ip ? '<span class="pc5dev-ip">' + esc(k.ip) + '</span>' : '') + '</div>' +
        (btn ? '<div class="pc5dev-a">' + btn + '</div>' : '') + '</div>';
    }).join('') + '</div>';
  }
  // Revoke / Forget from a Devices card. Both ask first, like the existing Revoke and Forget speaker buttons, and both are admin only (the server refuses anyone else).
  async function deviceAction(el, revoke) {
    if (!isAdmin()) return;
    const pid = el.dataset.pid, k = (D.dv || []).find(x => x.playerId === pid); if (!k) return;
    const r = el.getBoundingClientRect(), at = { x: r.left, y: r.bottom + 8 };
    const ext = /^(airplay|cast|dlna):/.test(pid);
    let ok;
    if (revoke) {
      const shared = k.isWeb && (D.dv || []).filter(x => x.action === 'revoke' && x.tokenId === k.tokenId).length > 1;
      ok = await askConfirm('Revoke ' + k.name + '?', 'This signs out the paired device it belongs to' + (k.tokenName && k.tokenName !== k.name ? ' (“' + k.tokenName + '”)' : '') + ' at once, and its browser speakers leave the device list.' + (shared ? ' Other speakers opened by the same sign-in are removed too.' : '') + (k.isWeb ? '' : ' A player that is still running will say “not paired” and offer to pair again.'), { ok: 'Revoke', warn: true, at });
    } else {
      ok = await askConfirm('Forget ' + k.name + '?', 'It leaves every zone and disappears from WavWiz.' + (ext ? ' To use it again, choose Add speaker; it is found and paired again.' : ' It shows up again if its player app connects again.'), { ok: 'Forget', warn: true, at });
    }
    if (!ok) return;
    try {
      // Revoke a player also takes it off the device list (?removeFromList=1), so the card goes away instead of staying as an offline leftover
      if (revoke) await api('/tokens/' + encodeURIComponent(el.dataset.tok) + (k.isWeb ? '' : '?removeFromList=1'), { method: 'DELETE' });
      else await api('/players/' + encodeURIComponent(pid), { method: 'DELETE' });
      toast(k.name + (revoke ? ' was revoked' : ' was forgotten'));
    } catch (e) { toast(e.message, true); }
    if (refresh) await refresh();
    await load(true);
  }
  async function act(el) {
    const k = el.dataset.pc5;
    if (k === 'tab') { S.pcTab = el.dataset.v; return render(); }
    if (k === 'allnew') { S.pcAllNew = !S.pcAllNew; return render(); }
    if (k === 'refresh') return load(true);
    if (k === 'devrevoke' || k === 'devforget') return deviceAction(el, k === 'devrevoke');
    if (k === 'doc') { const r = el.getBoundingClientRect(); return viewText(el.dataset.u, el.dataset.t, { x: r.left, y: r.bottom + 6 }); }
    try {
      if (k === 'aprestart') { const r = await api('/health/airplay/restart', { method: 'POST', body: {} }); toast(r.message || 'AirPlay restarted'); }
      if (k === 'orphans') { const r = await api('/health/orphans/clear', { method: 'POST', body: {} }); toast(r.message || 'Cleared'); }
    } catch (e) { toast(e.message, true); }
    load(true);
  }
  return { tabs, about, backup, diag, act, load };
}
