// WavWiz Premium r5 Settings › Sharing & access on the real APIs:
// GET /network (?fresh=true re-detect), POST /network/bind {address}; GET /status (tls: enabled, trustedDevices, rootSha256, remote);
// POST /tls/enable ({recreate}); POST /tls/remote {mode, acknowledgeCt}; POST /pairing/code; GET /remote (Tailscale); PUT /settings {tls.redirect}.
// QR codes come from /tls/qr.svg (to=secure for the phone HTTPS steps, to=pair&code= for pairing).
// Renders: desktop-settings-sharing, phone-settings-sharing(-2,-3). Network type (Private/Public) is a Windows setting: shown, not changed here.
export function installShare5(ctx) {
  const { api, esc, I, toast, render, isAdmin } = ctx;
  const D = { net: null, st: null, rem: null, set: null, code: '', exp: 0, ack: false, pick: false, loading: false };
  async function load(fresh) {
    if (D.loading) return; D.loading = true;
    const [net, st, rem, set, rcv] = await Promise.all([api('/network' + (fresh ? '?fresh=true' : '')).catch(() => null), api('/status').catch(() => null), api('/remote').catch(() => null), api('/settings').catch(() => ({})), api('/receivers').catch(() => null)]);
    Object.assign(D, { net, st, rem, set: set || {}, rcv, loading: false }); render();
  }
  const card = (t, d, body, cls = '') => '<div class="card s5c sh5c' + cls + '"><div class="row" style="gap:10px"><h3 class="grow">' + t + '</h3>' + (isAdmin() ? '' : '<span class="chip">Admin</span>') + '</div>' + (d ? '<div class="d">' + d + '</div>' : '') + body + '</div>';
  const btn = (k, l, cls = '', extra = '') => '<button class="btn sm' + cls + '" data-sh5="' + k + '"' + extra + '>' + l + '</button>';
  const chip = (on, l) => '<span class="chip sh5chip' + (on ? ' ok' : '') + '"><i></i>' + esc(l) + '</span>';

  function home() {
    const n = D.net; if (!n) return card('Home network', '', '<div class="d">Could not read the network.</div>');
    const ad = (n.adapters || []).find(a => a.isBind) || (n.adapters || []).find(a => a.address === n.bind);
    const prof = (ad?.profile || n.net?.state || '').toString(), priv = /private/i.test(prof), pub = /public/i.test(prof);
    const good = n.status === 'ok' || n.status === 'good';
    const where = esc(n.bind) + (ad ? ' (' + esc(ad.kind || ad.name) + ')' : n.loopback ? ' (this PC only)' : '') + (good ? ' - looks good.' : '');
    let b = '<div class="tgl"><div class="grow"><b>WavWiz listens on</b><small class="mono">' + where + '</small></div>' + (n.loopback ? chip(false, 'This PC only') : chip(priv, priv ? 'Private' : pub ? 'Public' : 'Unknown')) + '</div>' + '<!--also-->' +
      '<div class="tgl"><div class="grow"><b>Network type</b><small>Set in Windows network settings.</small></div><div class="seg"><span' + (priv ? ' class="on"' : '') + ' data-sh5="nettype">Private</span><span' + (pub ? ' class="on"' : '') + ' data-sh5="nettype">Public</span></div></div>';
    b = b.replace('<!--also-->', alsoBlock(n));   // Dec 25 2026: "Also on this computer" sits between "WavWiz listens on" and "Network type"
    if ((n.problems || []).length) b += '<div class="sh5warn">' + n.problems.map(esc).join('<br>') + '</div>';
    b += portsBlock(n);
    // Dec 25 2026 (approved preview): Re-detect and Switch address moved below the Ports list.
    b += '<div class="row" style="gap:8px;margin-top:12px">' + btn('redetect', 'Re-detect') + btn('switch', 'Switch address') + '</div>';
    if (D.pick) b += '<div class="sh5pick">' + (n.adapters || []).map(a => '<button class="btn sm' + (a.address === n.bind ? ' on' : '') + '" data-sh5="bind" data-v="' + esc(a.address) + '">' + esc(a.address) + ' · ' + esc(a.kind || a.name) + '</button>').join('') + (n.canRebind ? '' : '<div class="d">Changing the address from here only works on Windows. Edit bindAddress in server.json instead.</div>') + '</div>';
    return card('Home network', 'Listens only on the address chosen at install. Away-from-home uses Tailscale only.', b);
  }
  // Dec 25 2026 (Trevor: "Love this" on the Sharing & access preview): local network + Tailscale addresses of this computer, and the Ports list.
  // Addresses and ports come from the server (GET /network: also, ports). An older server without those fields falls back to what the
  // existing APIs already report (/network adapters + listen, /remote Tailscale, /status ports, /receivers); nothing is made up.
  const isTsIp = h => { const m = /^100\.(\d+)\./.exec(h || ''); return !!m && +m[1] >= 64 && +m[1] <= 127; };
  const isLoopIp = h => h === '127.0.0.1' || h === '::1' || h === 'localhost';
  const isAllIp = h => h === '0.0.0.0' || h === '::' || h === '[::]' || h === '*';
  function alsoList(n) {
    if (Array.isArray(n.also)) return n.also.filter(a => a && a.address).map(a => ({ address: a.address, kind: a.kind, listening: !!a.listening }));
    const bind = String(n.bind || ''), covers = a => !n.loopback && (n.allInterfaces || isAllIp(bind) || a === bind);
    const out = [], seen = new Set();
    const add = (a, kind) => { if (!a || seen.has(a) || isLoopIp(a) || isAllIp(a)) return; seen.add(a); out.push({ address: a, kind, listening: covers(a) }); };
    for (const a of n.adapters || []) if (a.kind !== 'Virtual' && !isTsIp(a.address)) add(a.address, 'local');
    for (const a of n.listen?.addresses || []) if (a.kind === 'lan' && !isTsIp(a.address)) add(a.address, 'local');
    if (n.suggested && !isTsIp(n.suggested)) add(n.suggested, 'local');
    if (!n.loopback && !n.allInterfaces && bind && !isTsIp(bind)) add(bind, 'local');
    for (const a of n.adapters || []) if (isTsIp(a.address)) add(a.address, 'tailscale');
    for (const a of n.listen?.addresses || []) if (a.kind === 'tailscale' || isTsIp(a.address)) add(a.address, 'tailscale');
    for (const a of D.rem?.tailscale?.addresses || []) add(tsAddrText(a), 'tailscale');
    if (!n.loopback && isTsIp(bind)) add(bind, 'tailscale');
    return out;
  }
  function alsoBlock(n) {
    const list = alsoList(n); if (!list.length) return '';
    const row = a => '<div class="sh5ar"><span class="sh5al">' + (a.kind === 'tailscale' ? 'Tailscale address' : 'Local network address') + '</span><span class="mono sh5aa">' + esc(a.address) + '</span><span class="sh5as' + (a.listening ? ' on' : '') + '">' + (a.listening ? 'Listening' : 'Not listening') + '</span></div>';
    return '<div class="sh5also"><b>Also on this computer</b>' + list.filter(a => a.kind !== 'tailscale').map(row).join('') + list.filter(a => a.kind === 'tailscale').map(row).join('') + '</div>';
  }
  function portList(n) {
    if (Array.isArray(n.ports) && n.ports.length) return n.ports;
    const p = D.st?.ports || {}, r = D.rcv || {}, out = [];
    if (p.http) out.push({ id: 'http', port: p.http, proto: 'TCP', state: 'listening' });
    if (p.https) out.push({ id: 'https', port: p.https, proto: 'TCP', state: 'listening' });
    if (p.audio) out.push({ id: 'audio', port: p.audio, proto: 'TCP', state: 'listening' });
    if (p.clock) out.push({ id: 'clock', port: p.clock, proto: 'UDP', state: 'listening' });
    if (r.airplay?.port) out.push({ id: 'airplay', port: r.airplay.port, proto: 'TCP', state: r.airplay.enabled ? 'listening' : 'off' });
    if (r.spotify?.port) out.push({ id: 'spotify', port: r.spotify.port, proto: 'TCP', state: r.spotify.enabled ? 'listening' : 'off' });
    return out;
  }
  function portsBlock(n) {
    const list = portList(n); if (!list.length) return '';
    const names = { http: 'Web (HTTP)', https: 'HTTPS', audio: 'Audio', clock: 'Clock', discovery: 'Discovery', buttons: 'Speaker buttons', airplay: 'AirPlay receiver', spotify: 'Spotify Connect' };
    const bind = String(n.bind || '');
    const listenTxt = n.allInterfaces || isAllIp(bind) ? 'Listening on all addresses' : 'Listening on ' + bind;
    const stat = p => p.state === 'speakers' ? 'If AirPlay speakers are set up' : p.state === 'off' ? (n.loopback ? 'Off while this PC only' : 'Off') : listenTxt;
    return '<div class="sh5ports"><b>Ports</b>' + list.filter(p => names[p.id] && p.port).map(p => '<div class="sh5pr"><span class="mono sh5pn">' + esc(p.port) + '</span><span class="sh5pl">' + names[p.id] + ' · ' + esc(p.proto || '') + '</span><span class="sh5ps">' + esc(stat(p)) + '</span></div>').join('') + '</div>';
  }
  // Phone & HTTPS link: show an address a phone can type. Never 0.0.0.0 / :: , and prefer the PC's local home-network
  // address over Tailscale (100.64-100.127.x), even when the page itself was opened through Tailscale.
  function httpsHost() {
    const bad = h => !h || h === '0.0.0.0' || h === '::' || h === '[::]';
    const loop = h => h === 'localhost' || h === '127.0.0.1' || h === '::1';
    const ts = h => { const m = /^100\.(\d+)\./.exec(h || ''); return !!m && +m[1] >= 64 && +m[1] <= 127; };
    const ok = h => !bad(h) && !loop(h);
    const listen = D.net?.listen?.addresses || [];
    const lan = listen.find(a => a.kind === 'lan' && ok(a.address) && !ts(a.address))?.address;
    if (lan) return lan;
    const bind = D.net?.bind;
    if (bind && ok(bind) && !D.net.loopback && !ts(bind)) return bind;
    const ad = (D.net?.adapters || []).find(a => ok(a.address) && !ts(a.address) && !/tailscale|virtual/i.test(a.kind || ''))?.address;
    if (ad) return ad;
    const sug = D.net?.suggested; if (sug && ok(sug) && !ts(sug)) return sug;
    if (ok(location.hostname) && !ts(location.hostname)) return location.hostname;
    return pairHost();
  }
  function httpsLink() {
    const host = httpsHost();
    const hp = D.st?.ports?.https || 8443;
    return 'https://' + host + ':' + hp + '/';
  }
  function copyText(txt) {
    if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(txt).then(() => true).catch(() => copyFallback(txt));
    return Promise.resolve(copyFallback(txt));
  }
  function copyFallback(txt) {
    try { const ta = document.createElement('textarea'); ta.value = txt; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;left:-9999px;opacity:0'; document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); return ok; } catch { return false; }
  }
  function phone() {
    const t = D.st?.tls || {}; let b;
    if (t.enabled) {
      const tr = (t.trustedDevices || []).filter(d => d && d.name).map(d => esc(d.name)).join(', ');
      const url = httpsLink();
      b = '<div class="d">Secure connection for phones is on.</div>' + (t.renewalError && isAdmin() ? '<div class="sh5warn">Your PC’s address changed, so phones need the secure connection set up again. ' + btn('again', 'Set up again…') + '</div>' : '') +
        '<div class="sh5qr"><img src="/tls/qr.svg?to=secure" alt="QR code for the secure-connection set-up page" width="132" height="132"><div class="grow"><p><b>On the phone:</b> point the camera at the code or tap <b>Open on this phone</b> below (about two minutes).</p>' +
        '<p class="mono" style="font-size:12px;word-break:break-all">' + esc(url) + '</p>' +
        '<p><b>Phones with a secure connection:</b> ' + (tr || 'none yet') + '.</p><p class="mono sh5fp">Fingerprint (SHA-256): ' + esc(t.rootSha256 || '') + '</p></div></div>' +
        '<div class="row" style="gap:8px;flex-wrap:wrap;margin-top:10px"><a class="btn sm pri" href="/tls/setup?next=app">Open on this phone</a>' + btn('copyhttps', 'Copy link') + btn('refresh', 'Refresh certificate') + '</div>' +
        '<div class="sh5note"><b>On iPhone:</b> after installing the profile, open <b>Settings › General › About › Certificate Trust Settings</b> and turn on WavWiz.</div>';
    } else b = '<div class="d">' + (t.state === 'error' ? 'Secure connection for phones couldn’t be set up: ' + esc(t.error || '') + '. Music works normally.' : 'Off. Music works. Phones need it only for the microphone.') + '</div><div class="row" style="margin-top:10px">' + btn('enable', 'Set up secure connection', ' pri') + '</div>';
    return card('Phone &amp; HTTPS', 'Needed only for the phone microphone: calibrating, Announce and Check with phone.', b);
  }
  // HWMP-122: /remote lists Tailscale addresses as objects ({ interfaceName, ip }); show the IP, never the object text.
  const tsAddrText = a => typeof a === 'string' ? a : (a && (a.ip || a.address || a.host)) || '';
  // HWMP-122: manual pairing address: never 0.0.0.0 / :: (all interfaces) - use the page address when it is a real host, else the server's LAN address.
  function pairHost() {
    const bad = h => !h || h === '0.0.0.0' || h === '::' || h === '[::]';
    const loop = h => h === 'localhost' || h === '127.0.0.1' || h === '::1';
    const bind = D.net?.bind;
    if (bind && !bad(bind) && !D.net.loopback && !loop(bind)) return bind;
    if (!bad(location.hostname) && !loop(location.hostname)) return location.hostname;
    const sug = D.net?.suggested; if (sug && !bad(sug)) return sug;
    const ad = (D.net?.adapters || []).map(x => x.address).find(x => x && !bad(x) && !loop(x)); if (ad) return ad;
    return location.hostname;
  }
  function pair() {
    const c = D.code && Date.now() < D.exp ? D.code : '';
    const digits = (c || '------').split('').map(x => '<span>' + (x === '-' ? '' : esc(x)) + '</span>').join('');
    const host = pairHost(), port = location.port || (location.protocol === 'https:' ? '443' : '80');
    return card('Pair a phone or a PC player', 'The code works once and expires in a few minutes.',
      '<div class="sh5pair"><div class="sh5dig" aria-live="polite">' + digits + '</div>' + (c ? '<img src="/tls/qr.svg?to=pair&code=' + encodeURIComponent(c) + '" alt="QR code with the pairing code" width="96" height="96">' : '') + '</div>' +
      '<div class="row" style="margin-top:10px">' + btn('code', c ? 'Show a new code' : 'Show a pairing code', ' pri') + '</div>' +
      '<div class="d">Server address for manual pairing: <span class="mono">' + esc(location.protocol + '//' + host + ':' + port) + '</span></div>');
  }
  function away() {
    const ts = D.rem?.tailscale || {}, addr = (ts.addresses || [])[0], r = D.st?.tls?.remote || null;
    let b = '<div class="tgl"><div class="grow"><b>Tailscale</b><small>' + (addr ? 'Connected · ' + esc(tsAddrText(addr)) : ts.installed ? 'Installed, not connected' : 'Not installed on this PC') + '</small></div>' + chip(!!addr, addr ? 'On' : 'Off') + '</div>';
    if (r) {
      const on = r.mode && r.mode !== 'off';
      b += '<div class="tgl"><div class="grow"><b>Remote HTTPS with Tailscale</b><small>' + esc(r.text || (on ? 'On' : 'Shows a Certificate Transparency notice the first time')) + '</small></div>' + (on ? btn('remoteoff', 'Turn off') : btn('remoteon', 'Use Tailscale HTTPS…')) + '</div>';
      if (D.ack && !on) b += '<div class="sh5warn">' + esc(r.ctDisclosure || 'Your Tailscale name is published in public Certificate Transparency logs.') + '<div class="row" style="gap:8px;margin-top:8px">' + btn('remoteack', 'Turn on', ' pri') + btn('remotecancel', 'Cancel') + '</div></div>';
    } else if (!addr) b += '<div class="d">' + esc(ts.help || '') + '</div>';
    b += '<div class="sh5note"><b>What WavWiz will not do:</b> open ports on your router or expose anything to the public internet.</div>';
    return card('Away-from-home access (Tailscale)', '', b);
  }
  function advanced() {
    const on = D.set?.['tls.redirect'] === true;
    return card('Advanced', '', '<div class="tgl"><div class="grow"><b>Send web browsers on other devices to the secure (HTTPS) address</b><small>Turning this on can stop phones and calibration from loading. WavWiz Player is never redirected.</small></div><div class="sw' + (on ? ' on' : '') + '" role="switch" tabindex="0" aria-checked="' + on + '" aria-label="HTTPS redirect" data-sh5="redirect"></div></div>', ' sh5wide');
  }
  function page() {
    if (!D.st && !D.net) { load(); return '<div class="card"><div class="d">Loading…</div></div>'; }
    return '<div class="sh5grid">' + home() + phone() + pair() + away() + advanced() + '</div>';
  }
  async function act(el) {
    const k = el.dataset.sh5;
    const run = async (f, ok) => { try { const r = await f(); if (ok) toast(typeof ok === 'function' ? ok(r) : ok); await load(); } catch (e) { toast(e.message, true); } };
    if (k === 'copyhttps') { const ok = await copyText(httpsLink()); toast(ok ? 'HTTPS link copied' : 'Copy failed — copy the address shown above.', !ok); return; }
    if (k === 'redetect') { toast('Checking the network…'); return load(true); }
    if (k === 'switch') { D.pick = !D.pick; return render(); }
    if (k === 'bind') return run(() => api('/network/bind', { method: 'POST', body: { address: el.dataset.v } }), r => r.message || 'Saved.');
    if (k === 'nettype') return toast('Change Private / Public in Windows: Settings › Network & internet. WavWiz needs Private.');
    if (k === 'enable' || k === 'refresh') return run(() => api('/tls/enable', { method: 'POST', body: {} }), r => (k === 'enable' ? 'Secure connection is set up. ' : 'Certificate refreshed. ') + (r.note || ''));
    if (k === 'again') return run(() => api('/tls/enable', { method: 'POST', body: { recreate: true } }), 'New certificate made. Each phone sets it up again.');
    if (k === 'code') { try { const r = await api('/pairing/code', { method: 'POST' }); D.code = String(r.code); D.exp = r.expires ? Date.parse(r.expires) || Date.now() + 300000 : Date.now() + 300000; render(); } catch (e) { toast(e.message, true); } return; }
    if (k === 'remoteon') { const r = D.st?.tls?.remote; if (r && !r.ctAcknowledged) { D.ack = true; return render(); } return run(() => api('/tls/remote', { method: 'POST', body: { mode: 'tailscale' } }), 'Remote HTTPS turned on.'); }
    if (k === 'remoteack') { D.ack = false; return run(() => api('/tls/remote', { method: 'POST', body: { mode: 'tailscale', acknowledgeCt: true } }), 'Remote HTTPS turned on.'); }
    if (k === 'remotecancel') { D.ack = false; return render(); }
    if (k === 'remoteoff') return run(() => api('/tls/remote', { method: 'POST', body: { mode: 'off' } }), 'Remote HTTPS turned off.');
    if (k === 'redirect') { const on = !(D.set?.['tls.redirect'] === true); D.set['tls.redirect'] = on; render();
      try { await api('/settings', { method: 'PUT', body: { 'tls.redirect': on } }); } catch (e) { D.set['tls.redirect'] = !on; render(); toast(e.message, true); } }
  }
  return { page, act, reload: () => load() };
}
