// WavWiz Premium Jukebox: Host PIN and ONE Start Jukebox sheet (pick a normal zone, PIN, Start) - Dec 16 2026: the Jukebox is no longer a zone
// (the old Jukebox zones popover, speaker lists, Save as default and Jukebox zone on switch are gone). Open big screen: /?jukebox=tv, the classic locked big screen (Modern / Retro CD kiosk) - HWMP-98 (it used to open the bare /jukebox.html?j=<code>&tv=1 TV board).
import { rangeFillStyle } from './queues5.js';   // Dec 25 2026: slider fill (--wp) written into the markup so a redraw does not flash
export function installJb5(ctx) {
  const { S, api, esc, toast, panel, refresh, isPhone, curZone } = ctx;
  const cur0 = () => curZone?.() || null;
  const mk = (title, at) => { const pn = panel(title, at); pn.p.classList.add('acc-form', 'jb5'); pn.body.classList.add('accf'); pn.p.querySelector('.pm-sheet-c')?.classList.add('jb5'); return pn; };
  async function cfg() { return api('/jukebox/config').catch(() => ({})); }
  // 0.1.8 (Trevor): window.open(..., 'noopener') always returns null, so the "Allow pop-ups" message always showed, and the desktop app's
  // WebView2 swallowed new windows to its own pages. Now: the desktop app opens the big screen in the default browser on this PC (host handles
  // NewWindowRequested for /jukebox.html); a browser opens a new tab. The full link with the server's home-network address is always shown
  // next to the button, with Copy, so it can be opened on the TV.
  const BIG_PATH = '/?jukebox=tv';
  const loopback = h => /^(localhost|127\.\d+\.\d+\.\d+|\[?::1\]?)$/i.test(h);
  async function lanLink(path) {
    let host = location.hostname;
    if (loopback(host)) {
      const net = await api('/network').catch(() => null);
      const lan = net && !net.loopback && net.bind && !loopback(net.bind) ? net.bind : net?.suggested;
      if (lan && !loopback(lan)) host = lan;
    }
    if (host.includes(':') && !host.startsWith('[')) host = '[' + host + ']';
    return location.protocol + '//' + host + (location.port ? ':' + location.port : '') + path;
  }
  function linkPopover(at, url, opened) {
    const pn = mk('Big screen link', at); pn.p.classList.add('jb5link');
    pn.body.innerHTML = '<div class="sm">' + (opened ? 'The big screen opens in its own window. You can also open this link on the TV:' : 'The big screen could not open here. Open this link on the TV or in a browser:') + '</div>' +
      '<div class="jb5url mono" data-jb5url tabindex="0" aria-label="Big screen link" style="margin-top:8px;padding:8px 10px;border-radius:10px;background:rgba(255,255,255,.06);font-size:12.5px;word-break:break-all;user-select:all">' + esc(url) + '</div><div class="row" style="justify-content:flex-end;margin-top:8px"><button type="button" class="btn sm pri" data-jb5copy>Copy</button></div>';
    const inp = pn.body.querySelector('[data-jb5url]'); 
    pn.body.querySelector('[data-jb5copy]').onclick = async e => {
      let ok = false; try { await navigator.clipboard.writeText(url); ok = true; } catch { try { const rg = document.createRange(); rg.selectNodeContents(inp); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(rg); ok = document.execCommand('copy'); } catch { ok = false; } }
      e.target.textContent = ok ? 'Copied' : 'Select and copy';
    };
    pn.fit();
  }
  async function bigScreen(code, at) {
    // HWMP-98: the real interactive big screen (classic kiosk, Modern or Retro CD from the Look setting), not the view-only TV board.
    if (!S.jukebox?.running) return start(at || null, true);   // the big screen only shows while the Jukebox runs: start it first
    const path = BIG_PATH;
    const desk = !!window.chrome?.webview;
    let opened = false;
    try { const w = window.open(path, 'wavwiz-jukebox'); if (w) { opened = true; try { w.opener = null; } catch { /* cross-origin */ } } } catch { opened = false; }
    if (desk) opened = true;   // the desktop app hands its own pages' new windows to the default browser
    linkPopover(at, await lanLink(path), opened);
  }
  async function copyLink(btn) {
    const url = await lanLink(BIG_PATH); let ok = false;
    try { await navigator.clipboard.writeText(url); ok = true; } catch { try { const ta = document.createElement('textarea'); ta.value = url; ta.style.cssText = 'position:fixed;opacity:0'; document.body.append(ta); ta.select(); ok = document.execCommand('copy'); ta.remove(); } catch { ok = false; } }
    if (ok) { toast('Big screen link copied'); if (btn) { const t = btn.textContent; btn.textContent = 'Copied'; setTimeout(() => { btn.textContent = t; }, 1600); } }
    else linkPopover(btn ? (() => { const r = btn.getBoundingClientRect(); return { x: r.left, y: r.bottom + 8 }; })() : null, url, true);
  }
  async function pin(at) {
    const c = await cfg(), pn = mk('Host PIN', at);
    pn.body.innerHTML = '<input class="inp" data-pin type="password" inputmode="numeric" maxlength="8" autocomplete="new-password" placeholder="' + (c.hasPin ? 'Keep the current PIN' : 'New PIN (4–8 digits)') + '" aria-label="Host PIN">' +
      '<div class="sm">4–8 digits. Needed to skip or stop from a phone and to leave the big screen.</div><div class="pm-pn-msg"></div><div class="pf"><button class="btn ghost" data-x="cancel">Cancel</button><button class="btn pri" data-x="save">Save</button></div>';
    pn.body.addEventListener('click', async e => { const x = e.target.closest('[data-x]')?.dataset.x; if (!x) return; if (x === 'cancel') return pn.close();
      const v = pn.body.querySelector('[data-pin]').value.trim(); if (!v) return pn.close();
      try { await api('/jukebox/config', { method: 'PUT', body: { pin: v } }); toast('Host PIN saved'); pn.close(); } catch (err) { pn.body.querySelector('.pm-pn-msg').textContent = err.message; } });
    pn.fit(); setTimeout(() => pn.body.querySelector('[data-pin]')?.focus(), 30);
  }
  // HWMP-132 (Trevor, Dec 21 2026: "The jukebox isn't playing on the zone I selected. Is it wired to the old zone system still?"): yes it was - the
  // chosen zone's old conductor has no speakers in Premium (speakers follow their Queue). Start Jukebox now picks SPEAKERS, Speakers-first like the Queue
  // speaker picker and the Alarms editor: 1-tap Zone quick-select pills (Everywhere, Basement, Kitchen...) above individual speaker chips.
  // POST /jukebox/start {speakers:[ids]} routes those speakers onto the Jukebox's own conductor until Stop, then they go back to their queues.
  const zoneKey = g => 'g:' + g.id;
  const lastSpeakers = () => { try { const v = JSON.parse(localStorage.getItem('pm.jbSpeakers') || 'null'); return Array.isArray(v) ? v.map(String) : null; } catch { return null; } };
  const allSpeakers = () => (S.devices || []).filter(d => d && d.id != null);
  const zoneIds = g => (g?.deviceIds || []).map(String);
  /** Pure: zone pill state 'on' (all its speakers picked), 'part' (some) or ''. */
  function zState(ids, sel) { if (!ids.length) return ''; const hit = ids.filter(id => sel.has(id)).length; return hit === ids.length ? 'on' : hit > 0 ? 'part' : ''; }
  function pickerHtml(sel) {
    const devs = allSpeakers(), zones = (S.groups || []).filter(g => zoneIds(g).length > 0);
    const allOn = devs.length > 0 && devs.every(d => sel.has(String(d.id)));
    return '<div class="lb2">Play on speakers</div><div class="jb5zp" role="group" aria-label="Quick-select by zone">' +
      '<span class="' + (allOn ? 'on' : '') + '" data-jzk="" role="button" tabindex="0" aria-pressed="' + allOn + '">Everywhere</span>' +
      zones.map(g => { const ms = zState(zoneIds(g), sel); return '<span class="' + ms + '" data-jzk="' + esc(zoneKey(g)) + '" role="button" tabindex="0" aria-pressed="' + (ms === 'on') + '">' + esc(g.name) + '</span>'; }).join('') + '</div>' +
      '<div class="jb5spks" role="group" aria-label="Individual speakers">' + (devs.length ? devs.map(d => { const on = sel.has(String(d.id));
        return '<span class="jb5spk' + (on ? ' on' : '') + '" data-jspk="' + d.id + '" role="button" tabindex="0" aria-pressed="' + on + '">' + (on ? '✓ ' : '') + esc(d.name) + '</span>'; }).join('') : '<div class="sm">No devices connected yet.</div>') + '</div>';
  }
  async function start(at, big = true) {
    if (S.jukebox?.running) { try { await api('/jukebox/stop', { method: 'POST', body: {} }); toast('Jukebox stopped'); } catch (e) { toast(e.message, true); } return refresh(); }
    const c = await cfg(), pn = mk('Start Jukebox', at), devs = allSpeakers(), known = new Set(devs.map(d => String(d.id)));
    const cz = cur0();
    let sel = new Set((lastSpeakers() || (cz ? zoneIds(cz) : [])).filter(id => known.has(id)));
    if (!sel.size && devs.length === 1) sel.add(String(devs[0].id));
    const draw = () => { const box = pn.body.querySelector('[data-jbspkpick]'); if (box) box.outerHTML = '<div class="jb5pickbox" data-jbspkpick>' + pickerHtml(sel) + '</div>'; pn.fit(); };
    pn.body.innerHTML = '<div class="sm">Guests scan a QR code to add songs. Their songs play on the speakers you pick until the Jukebox stops, then those speakers go back to their queues.</div><div class="jb5pickbox" data-jbspkpick>' + pickerHtml(sel) + '</div>' +
      '<div class="lb2">Host PIN</div><input class="inp" data-pin type="password" inputmode="numeric" maxlength="8" autocomplete="new-password" placeholder="' + (c.hasPin ? 'Keep the current PIN' : 'New PIN (4–8 digits)') + '" aria-label="Host PIN">' +
      (isPhone?.() ? '' : '<label class="jb5r"><span class="grow"><b>Open the locked big screen on this PC</b></span><input type="checkbox" data-big' + (big ? ' checked' : '') + '></label>') +
      '<div class="pm-pn-msg"></div><div class="pf"><button class="btn ghost" data-x="cancel">Cancel</button><button class="btn pri" data-x="go">Start Jukebox</button></div>';
    const toggleZone = zk => {
      if (!zk) { const all = devs.every(d => sel.has(String(d.id))); sel = all ? new Set() : new Set(devs.map(d => String(d.id))); return; }
      const ids = zoneIds((S.groups || []).find(g => zoneKey(g) === zk)).filter(id => known.has(id));
      const all = ids.length > 0 && ids.every(id => sel.has(id));
      for (const id of ids) { if (all) sel.delete(id); else sel.add(id); }
    };
    const pick = e => {
      const z = e.target.closest?.('[data-jzk]'), sp = e.target.closest?.('[data-jspk]');
      if (z) { toggleZone(z.dataset.jzk); draw(); return true; }
      if (sp) { const id = String(sp.dataset.jspk); if (sel.has(id)) sel.delete(id); else sel.add(id); draw(); return true; }
      return false;
    };
    pn.body.addEventListener('keydown', e => { if ((e.key === ' ' || e.key === 'Enter') && e.target.closest?.('[data-jzk],[data-jspk]')) { e.preventDefault(); pick(e); } });
    pn.body.addEventListener('click', async e => {
      if (pick(e)) return;
      const x = e.target.closest('[data-x]')?.dataset.x; if (!x) return; if (x === 'cancel') return pn.close();
      const p = pn.body.querySelector('[data-pin]').value.trim(), msg = pn.body.querySelector('.pm-pn-msg');
      const speakers = devs.filter(d => sel.has(String(d.id))).map(d => Number(d.id));
      if (!speakers.length) { msg.textContent = 'Pick at least one speaker.'; return; }
      if (p && !/^\d{4,8}$/.test(p)) { msg.textContent = 'The PIN is 4–8 digits.'; return; }
      try { if (p) await api('/jukebox/config', { method: 'PUT', body: { pin: p } });
        const r = await api('/jukebox/start', { method: 'POST', body: { speakers } }); try { localStorage.setItem('pm.jbSpeakers', JSON.stringify(speakers.map(String))); } catch { }
        toast('Jukebox started'); pn.close(); await refresh();
        if (pn.body.querySelector('[data-big]')?.checked) bigScreen(r?.code || S.jukebox?.code); } catch (err) { msg.textContent = err.message; } });
    pn.fit();
  }
  /** Pure: "Plays on" readout - a zone name when the picked speakers are exactly one zone's speakers, else the speaker names. */
  function playsOn(ids, groups, devices) {
    const set = new Set((ids || []).map(String)); if (!set.size) return '';
    const name = id => (devices || []).find(d => String(d.id) === String(id))?.name;
    const names = [...set].map(name).filter(Boolean);
    const all = (devices || []).map(d => String(d.id));
    if (all.length > 1 && all.every(id => set.has(id)) && set.size === all.length) return 'Everywhere (' + all.length + ' devices)';
    for (const g of groups || []) { const z = zoneIds(g); if (z.length && z.length === set.size && z.every(id => set.has(id))) return g.name + ' (' + z.length + ' device' + (z.length === 1 ? '' : 's') + ')'; }
    return names.join(', ') || set.size + ' device' + (set.size === 1 ? '' : 's');
  }
  // ---- HWMP-58 item 8: Jukebox look + Guest Wi-Fi, inline cards that save as you go (PUT /jukebox/config). Kept across re-renders by mount() so typing is never lost.
  const EYE = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  const EYE_OFF = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 6.2A9.8 9.8 0 0 1 12 6c6.4 0 10 6 10 6a17 17 0 0 1-3.2 3.9M6.5 7.6C3.8 9.3 2 12 2 12s3.6 6 10 6c1.5 0 2.8-.3 4-.8"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';
  const put = async (body, msg) => { try { await api('/jukebox/config', { method: 'PUT', body }); if (msg) msg.textContent = ''; return true; } catch (e) { if (msg) msg.textContent = e.message; else toast(e.message, true); return false; } };
  /** Page-wide look vars: the card see-through amount is the server's (S.jukebox.cardTransparency), applied on <html> so a poll never resets a slider mid-drag. */
  function paintLook() { const t = S.jukebox?.cardTransparency; if (t != null && !paintLook.hold) document.documentElement.style.setProperty('--jbo', String((100 - t) / 100)); }
  async function look(host) {
    const c = await cfg(), t = c.cardTransparency ?? 30;
    host.innerHTML = '<h3>Background &amp; cards</h3><div class="jb5look">' +
      '<div class="tgl"><div class="grow"><b>Live visualizer background</b><small>The page glows with the music while it plays</small></div><div class="sw' + (c.vizBg !== false ? ' on' : '') + '" role="switch" tabindex="0" aria-checked="' + (c.vizBg !== false) + '" data-sw="vizBg" aria-label="Live visualizer background"></div></div>' +
      '<div class="tgl"><div class="grow"><b>Card transparency</b><small>How see-through the frosted-glass cards are</small></div><span class="val" data-v>' + t + '%</span></div>' +
      '<input class="rng jb5rng" type="range" min="0" max="90" step="5" value="' + t + '" data-cardt aria-label="Card transparency"' + rangeFillStyle(t, 0, 90) + '></div><div class="jbmsg"></div>';
    const msg = host.querySelector('.jbmsg'), r = host.querySelector('[data-cardt]'), val = host.querySelector('[data-v]');
    r.addEventListener('input', () => { paintLook.hold = true; val.textContent = r.value + '%'; document.documentElement.style.setProperty('--jbo', String((100 - +r.value) / 100)); });
    r.addEventListener('change', async () => { if (await put({ cardTransparency: +r.value }, msg)) { S.jukebox = { ...(S.jukebox || {}), cardTransparency: +r.value }; } paintLook.hold = false; paintLook(); });
    host.addEventListener('click', async e => { const sw = e.target.closest('[data-sw=vizBg]'); if (!sw) return; const on = !sw.classList.contains('on'); sw.classList.toggle('on', on); sw.setAttribute('aria-checked', on);
      if (await put({ vizBg: on }, msg)) { S.jukebox = { ...(S.jukebox || {}), vizBg: on }; refresh(); } else { sw.classList.toggle('on', !on); } });
  }
  async function guest(host) {
    const c = await cfg(), on = c.wifiQr !== false, ready = !!(c.wifiName && c.wifiPassword);
    host.innerHTML = '<h3>Guest Wi-Fi &amp; host PIN</h3><div class="jb5gw">' +
      '<label class="lb2" for="jbw-name">Wi-Fi name</label><input class="inp" id="jbw-name" data-k="wifiName" type="text" maxlength="64" autocomplete="off" spellcheck="false" placeholder="e.g. Home Wi-Fi" value="' + esc(c.wifiName || '') + '">' +
      '<label class="lb2" for="jbw-pw">Wi-Fi password</label><div class="pwrow"><input class="inp" id="jbw-pw" data-k="wifiPassword" type="password" maxlength="63" autocomplete="new-password" spellcheck="false" placeholder="Optional" value="' + esc(c.wifiPassword || '') + '"><button type="button" class="eye" data-eye aria-pressed="false" aria-label="Show Wi-Fi password">' + EYE + '</button></div>' +
      '<div class="sm">Shown on the big screen only, as “Join Wi-Fi: name”. Guest phones never receive the password.</div>' +
      '<div class="tgl"><div class="grow"><b>Wi-Fi join code (QR) on the big screen</b><small>Needs a name and a password. Turn it off to hide the code.</small></div><div class="sw' + (on ? ' on' : '') + '" role="switch" tabindex="0" aria-checked="' + on + '" data-sw="wifiQr" aria-label="Wi-Fi join code on the big screen"></div></div>' +
      '<div class="jbqr" data-qr' + (on && ready ? '' : ' hidden') + '><img alt="QR code to join the Wi-Fi" width="132" height="132"' + (on && ready ? ' src="/api/v1/jukebox/wifi-qr.svg?t=' + Date.now() + '"' : '') + '><small>What guests scan on the big screen</small></div>' +
      '<div class="tgl"><div class="grow"><b>Host PIN</b><small>Needed to skip or stop from a phone</small></div><span class="btn sm" data-act="jb5" data-v="pin"><svg class="i" style="width:14px;height:14px"><use href="#i-lock"/></svg>Change</span></div></div><div class="jbmsg"></div>';
    const msg = host.querySelector('.jbmsg'), name = host.querySelector('[data-k=wifiName]'), pw = host.querySelector('[data-k=wifiPassword]'), qr = host.querySelector('[data-qr]');
    const swOn = () => host.querySelector('[data-sw=wifiQr]').classList.contains('on');
    const qrPaint = () => { const show = swOn() && name.value.trim() && pw.value; qr.hidden = !show; const im = qr.querySelector('img'); if (show) im.src = '/api/v1/jukebox/wifi-qr.svg?t=' + Date.now(); else im.removeAttribute('src'); };
    const save = k => async () => { if (await put({ [k]: (k === 'wifiName' ? name : pw).value.trim() }, msg)) qrPaint(); };
    for (const [el, k] of [[name, 'wifiName'], [pw, 'wifiPassword']]) { let t; el.addEventListener('input', () => { clearTimeout(t); t = setTimeout(save(k), 800); }); el.addEventListener('change', () => { clearTimeout(t); save(k)(); }); }
    host.addEventListener('click', async e => {
      const eye = e.target.closest('[data-eye]');
      if (eye) { const show = pw.type === 'password'; pw.type = show ? 'text' : 'password'; eye.setAttribute('aria-pressed', String(show)); eye.setAttribute('aria-label', show ? 'Hide Wi-Fi password' : 'Show Wi-Fi password'); eye.innerHTML = show ? EYE_OFF : EYE; return; }
      const sw = e.target.closest('[data-sw=wifiQr]'); if (!sw) return; const v = !sw.classList.contains('on'); sw.classList.toggle('on', v); sw.setAttribute('aria-checked', v);
      if (await put({ wifiQr: v }, msg)) qrPaint(); else sw.classList.toggle('on', !v); });
  }
  const cache = new Map();
  function page() { const j = S.jukebox || {}, run = !!j.running, zn = run ? (playsOn(j.speakers, S.groups, S.devices) || (j.zoneKey ? (S.groups || []).find(g => zoneKey(g) === j.zoneKey)?.name : null)) : null;
    return '<div class="pg s5p jb5pg"><div class="s5back" role="button" tabindex="0" data-go="settings">‹ Settings</div><div class="eyebrow">Party mode · beta</div><h1>Jukebox</h1>' +
    '<div class="card jb5card jb5" data-jb5card="run"><div class="row"><h3 class="grow">' + (run ? 'Jukebox is running' : 'Jukebox is off') + '</h3>' + (run ? '<span class="chip teal"><span class="dot"></span>' + (j.guests || 0) + ' guests</span>' : '') + '</div>' +
    '<div class="sm">' + (run ? 'Guests are adding songs' + (zn ? ' · playing on ' + esc(zn) : '') + (j.code ? ' · code ' + esc(j.code) : '') + '.' : 'Pick speakers, then guests scan a QR code to add songs there.') + '</div>' +
    (run ? '<div class="jbqr jb5qr"><img src="/api/v1/jukebox/qr.svg" alt="QR code to join the Jukebox" width="132" height="132"><small>Scan to add a song</small></div>' : '') +
    '<div class="pf"><span class="btn" data-act="jb5" data-v="big">Open big screen</span>' + (run ? '<span class="btn dng" data-act="jb5" data-v="start">Stop Jukebox</span>' : '<span class="btn pri" data-act="jb5" data-v="start">Start Jukebox</span>') + '</div></div>' +
    previewHtml() + rulesHtml() +
    '<div class="card jb5card jb5" data-jb5host="look"></div><div class="card jb5card jb5" data-jb5host="guest"></div></div>'; }
  // ---- HWMP-98: live Screen preview. A same-origin iframe of the real big screen (/?jukebox=tv&preview=1, classic Modern / Retro CD kiosk),
  // laid out at 1280 x 720 and scaled down to the card, so it is exactly what the TV shows. pointer-events none: no pointer trap, no scrollbars.
  // The iframe lives in one kept node, so page re-renders never reload it; the kiosk inside follows Modern / Retro CD by itself (1 s poll).
  const PV_W = 1280, PV_H = 720;
  const styleName = () => S.jukebox?.style === 'retro' ? 'Retro CD' : 'Modern';
  function previewHtml() {
    return '<div class="card jb5card jb5 jb5pv" data-jb5host="preview"><div class="jb5pvh"><h3 class="grow">Screen preview</h3>' + (isPhone?.() ? '<div class="seg jb5pvseg"><span class="' + (styleName() === 'Modern' ? 'on' : '') + '" role="button" tabindex="0" data-act="jbstyle" data-v="modern">Modern</span><span class="' + (styleName() === 'Retro CD' ? 'on' : '') + '" role="button" tabindex="0" data-act="jbstyle" data-v="retro">Retro CD</span></div>' : '<span class="chip jb5pvstyle" data-jb5pvstyle>' + styleName() + '</span>') + '</div>' +
      '<div class="jb5pvf" data-jb5pvf><div class="jb5pvslot" data-jb5pvslot aria-hidden="true"></div>' +
      '<div class="jb5pvoff" data-jb5pvoff hidden>Start the Jukebox to see it live on the big screen</div></div>' +
      '<div class="jb5pva"><span class="sm grow">The ' + styleName() + ' big screen, as guests see it on the TV.</span><span class="btn sm" data-act="jb5" data-v="big">Open big screen</span><span class="btn sm" data-jb5copy2 role="button" tabindex="0">Copy link</span></div></div>';
  }
  // HWMP-121 kept the live preview iframe outside #app so page re-renders would not reload it.
  // That layer was position:fixed and followed the slot from scroll events, so on a phone the preview lagged and jumped while the page scrolled.
  // The iframe now lives inside the preview slot, so it scrolls with the page. Leaving the Jukebox parks that page (app.js) instead of removing it,
  // so the iframe stays connected and does not reload. Safari cannot move an iframe without reloading it, so the iframe is never reparented.
  let pvLayer = null;
  function previewLayer() {
    const slot = document.querySelector('#app [data-jb5pvf]');
    if (pvLayer && pvLayer.isConnected) return pvLayer;
    if (!slot) return null;
    const existing = slot.querySelector('iframe[data-jb5pvif]');
    if (existing) { pvLayer = existing; return pvLayer; }
    const ifr = document.createElement('iframe'); ifr.setAttribute('data-jb5pvif', ''); ifr.src = '/?jukebox=tv&preview=1'; ifr.title = 'Live preview of the Jukebox big screen';
    ifr.tabIndex = -1; ifr.setAttribute('scrolling', 'no'); ifr.setAttribute('aria-hidden', 'true'); ifr.loading = 'eager';
    slot.append(ifr); pvLayer = ifr;
    return pvLayer;
  }
  function placePreview() {
    const ifr = previewLayer(); if (!ifr) return;
    const slot = ifr.parentElement; if (!slot) return;
    const w = slot.clientWidth;
    if (w) ifr.style.transform = 'scale(' + (w / PV_W) + ')';
  }
  function fitPreview(f) { const w = f.clientWidth; if (!w) { placePreview(); return; } f.style.height = Math.round(PV_H * w / PV_W) + 'px'; previewLayer(); placePreview(); }
  function preview(host) {
    const f = host.querySelector('[data-jb5pvf]');
    fitPreview(f); try { new ResizeObserver(() => fitPreview(f)).observe(f); } catch { addEventListener('resize', () => fitPreview(f)); }
    requestAnimationFrame(() => fitPreview(f));
    host.querySelector('[data-jb5copy2]').onclick = e => copyLink(e.currentTarget);
    paintPreview(host);
  }
  function paintPreview(host) {
    const st = host.querySelector('[data-jb5pvstyle]'); if (st && st.textContent !== styleName()) st.textContent = styleName();
    host.querySelectorAll('.jb5pvseg [data-act=jbstyle]').forEach(x => x.classList.toggle('on', (x.dataset.v === 'retro') === (styleName() === 'Retro CD')));
    const sm = host.querySelector('.jb5pva .sm'); const t = 'The ' + styleName() + ' big screen, as guests see it on the TV.'; if (sm && sm.textContent !== t) sm.textContent = t;
  }
  // ---- HWMP-98: Guest rules (desktop card + phone card): Vote to skip toggle and the Votes to skip threshold (votesNeeded, 1-50), saved with PUT /jukebox/config.
  const VMIN = 1, VMAX = 50;
  function rulesHtml() {
    return '<div class="card s jb5 jb5card jb5rules" data-jb5host="rules"><h3>Guest rules</h3><div class="sm" style="margin-top:8px">Loading…</div></div>';
  }
  async function rules(host) {
    const c = await cfg(); let vs = c.voteSkip !== false, vn = Math.min(VMAX, Math.max(VMIN, +c.votesNeeded || 3));
    host.innerHTML = '<h3>Guest rules</h3><div class="sr"><div class="grow"><b>Allowed music</b><small>What guests can pick from</small></div><span class="chip">Library</span></div>' +
      '<div class="sr"><div class="grow"><b>Songs per guest</b></div><div class="seg"><span>1</span><span class="on">3</span><span>5</span><span>∞</span></div></div>' +
      '<div class="sr jb5vote"><div class="grow"><b>Vote to skip</b><small>Guests can skip together</small></div>' +
      '<div class="jb5vn" data-jb5vnwrap><span class="jb5vnl">Votes to skip</span><span class="jb5step" role="group" aria-label="Votes to skip"><button type="button" class="jb5sb" data-vn="-1" aria-label="Fewer votes to skip">−</button><input class="jb5svi" data-vninput type="text" inputmode="numeric" maxlength="2" aria-label="Votes to skip" value="' + vn + '"><button type="button" class="jb5sb" data-vn="1" aria-label="More votes to skip">+</button></span></div>' +
      '<div class="sw' + (vs ? ' on' : '') + '" role="switch" tabindex="0" aria-checked="' + vs + '" data-votesw aria-label="Vote to skip"></div></div>' +
      '<div class="sr"><div class="grow"><b>Auto-fill</b><small>Keep music going when the list is empty</small></div><div class="sw on"></div></div><div class="jbmsg"></div>';
    const msg = host.querySelector('.jbmsg'), sw = host.querySelector('[data-votesw]'), inp = host.querySelector('[data-vninput]'), wrap = host.querySelector('[data-jb5vnwrap]');
    const paint = () => { sw.classList.toggle('on', vs); sw.setAttribute('aria-checked', String(vs)); inp.value = String(vn); wrap.classList.toggle('off', !vs); wrap.setAttribute('aria-disabled', String(!vs));
      host.querySelector('[data-vn="-1"]').disabled = !vs || vn <= VMIN; host.querySelector('[data-vn="1"]').disabled = !vs || vn >= VMAX; inp.disabled = !vs; };
    paint();
    const saveVotes = async n => {
      n = Math.round(+n); if (!Number.isFinite(n)) { inp.value = String(vn); return; }
      n = Math.min(VMAX, Math.max(VMIN, n)); const prev = vn; vn = n; paint();
      const back = await put({ votesNeeded: n }, msg).then(ok => ok ? api('/jukebox/config').catch(() => null) : null);
      if (!back) { vn = prev; paint(); return; }
      vn = Math.min(VMAX, Math.max(VMIN, +back.votesNeeded || n)); paint();   // the server's saved (clamped) value
    };
    host.addEventListener('click', async e => {
      const b = e.target.closest('[data-vn]');
      if (b) { if (!vs) return; return saveVotes(vn + +b.dataset.vn); }
      if (!e.target.closest('[data-votesw]')) return;
      const prev = vs; vs = !vs; paint();
      if (!(await put({ voteSkip: vs }, msg))) { vs = prev; paint(); }
    });
    host.addEventListener('keydown', e => { if ((e.key === ' ' || e.key === 'Enter') && e.target.closest?.('[data-votesw]')) { e.preventDefault(); e.target.click(); } if (e.key === 'Enter' && e.target === inp) inp.blur(); });
    inp.addEventListener('change', () => saveVotes(inp.value.trim()));
  }
  function mount(root) {
    root.querySelectorAll('[data-jb5host]').forEach(h => { const k = h.dataset.jb5host + (h.dataset.jb5host === 'preview' ? '' : (S.jukebox?.running ? ':run' : ''));   // preview card is not rebuilt when the Jukebox starts or stops, so its live iframe stays
      if (cache.has(k)) { const kept = cache.get(k); if (h !== kept) h.replaceWith(kept);   // HWMP-121: never replace a kept card with itself (that detached + re-inserted it, reloading anything inside)
      if (k.startsWith('preview')) { paintPreview(kept); fitPreview(kept.querySelector('[data-jb5pvf]')); } return; }
      cache.set(k, h); if (k.startsWith('guest')) guest(h); else if (k.startsWith('look')) look(h); else if (k.startsWith('preview')) preview(h); else if (k.startsWith('rules')) rules(h); });
    placePreview();   // HWMP-121: show the kept preview over its slot on the Jukebox page, hide it on every other page
  }
  return { pin, start, bigScreen, playsOn, copyLink, page, mount, look, guest, paintLook, previewHtml, rulesHtml };
}
