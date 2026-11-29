import { h, api, toast, ask, linkSettings } from './util.js';
import { isWindowsServer } from './serveros.js';
import { vizStats, webgl2Ok, vizPrefs, vizName } from './viz.js';
import { loadReact } from './vizcore.js';
import { airplayDevCard } from './airplaydev.js';
import { netCard, netWait, netWaits, netSkipped, setNetSkipped, phoneOpenBox, RECHECK_MS } from './netstep.js';   // F273
import { secureStep } from './securestep.js';   // F274

const ICON = { ok: '✓', warn: '!', fail: '✕', unknown: '?' };
export const roomPillClass = s => ({ ok: 'ok', idle: 'idle', buffering: 'warn', dropped: 'bad', reconnecting: 'bad', offline: 'offline' }[s] || 'idle');
export const roomPill = (z) => { const r = z.room; if (!r) return null; return h('span', { class: 'pill ' + roomPillClass(r.state), title: r.detail || r.text || '' }, ({ ok: 'Playing', idle: 'Idle', buffering: 'Buffering', dropped: 'Dropped', reconnecting: 'Reconnecting', offline: 'Offline' }[r.state] || r.state)); };

/** Visualizer check: WebGL ok, data arriving, current look, frames drawn, last error. */
export function vizReport() {
  const st = vizStats(), p = vizPrefs(), rows = [], gl = webgl2Ok();
  if (!st) { rows.push(['WebGL', gl ? 'ok' : 'warn', gl ? 'available (full 3D looks)' : 'not available on this device - a simpler 2D picture is shown']); }
  else rows.push(['WebGL', st.webgl ? 'ok' : 'warn', st.webgl ? `${st.webgl2 ? 'WebGL 2' : 'WebGL 1 (older graphics; everything still works)'}, ${st.hdr ? 'half-float glow buffers' : '8-bit buffers with dithering'}, ${st.instancing ? 'GPU particles' : 'CPU particles'}${st.renderer ? ' - ' + st.renderer : ''}` : 'not available on this device - a simpler 2D picture is shown']);
  if (!st) { rows.push(['Visualizer running', 'unknown', p.on ? 'not started yet - it starts when the Now Playing banner is on screen' : 'switched off on this device']); return rows; }
  rows.push(['Look', 'ok', `${vizName(st.engine)} (${st.mode === 'webgl' ? 'WebGL, one shared context' : st.mode === '2d-native' ? 'Canvas 2D' : st.mode === 'waiting' ? 'waiting for the graphics chip' : '2D fallback'}${st.particles ? ', ' + st.particles + ' particles' : ''})`]);
  const tierName = { tiny: 'Low (minimal)', min: 'Low (reduced)', low: 'Low', high: 'High', ultra: 'Ultra' }[st.tier] || st.tier;
  rows.push(['Quality', st.govSteps > 1 && st.tier === 'tiny' ? 'warn' : 'ok', st.quality === 'auto' ? `Auto - running at ${tierName}${st.govSteps ? ` (stepped ${st.govSteps}× to keep it smooth)` : ''}` : `${tierName} (set by you)`]);
  rows.push(['Frame time', !st.frameMs ? 'unknown' : st.frameMs > 40 ? 'warn' : 'ok', st.frameMs ? `${st.frameMs} ms between frames, ${st.workMs} ms of drawing each` : 'not measured yet']);
  rows.push(['Graphics context', st.contextLost ? 'warn' : 'ok', st.contextLost ? 'lost - restoring (the picture keeps its last frame)' : `healthy (context #${st.contextGen}${st.losses ? `, recovered ${st.losses}× from a graphics reset` : ''})`]);
  const r = loadReact();
  rows.push(['Reactivity', 'ok', `energy ${r.energy} %, sensitivity ${r.sensitivity} %, auto-gain ${r.autoGain ? r.autoGain + ' %' : 'off'} (gain x${st.gain ?? 1})${st.stereo ? ', stereo levels from the server' : ''}`]);
  rows.push(['Audio data arriving', st.dataArriving ? 'ok' : st.dataFrames ? 'warn' : 'unknown', st.dataArriving ? `yes (${st.dataFrames} windows received, last ${st.dataAgeMs} ms ago)` : st.dataFrames ? `stopped (last ${st.dataAgeMs} ms ago) - nothing is playing, or the feed was interrupted` : 'none yet - start some music (unknown, not a failure)']);
  rows.push(['Frames drawn', st.frames > 0 ? 'ok' : 'unknown', `${st.frames} (${st.fps} per second now) at ${st.canvas || '?'}${st.light ? ', light mode' : ''}`]);
  rows.push(['Last error', st.lastError ? 'warn' : 'ok', st.lastError || 'none']);
  return rows;
}
function vizCard() {
  const box = h('div', { class: 'card', id: 'diag-viz' }), out = h('div');
  const paint = () => out.replaceChildren(...vizReport().map(([t, s, d]) => h('div', { class: 'chk ' + (s === 'ok' ? 'done' : '') }, h('span', { class: 'mark ' + s }, ICON[s] || '?'), h('div', { class: 'grow' }, h('b', null, t), ' ', h('span', { class: 'dim' }, d)))));
  paint(); box.append(h('div', { class: 'row wrap' }, h('h3', { class: 'grow' }, 'Visualizer (this device)'), h('button', { class: 'btn', onclick: paint }, 'Refresh')), out);
  return box;
}

/** 0.6.8-#9: "Home network + Tailscale/VPN: 192.168.1.20, 100.88.1.2 (Tailscale)" instead of a bare 0.0.0.0. */
export const listenText = (l, bind) => l?.addresses?.length ? `${l.label}: ${l.addresses.map(a => a.address + (a.kind === 'tailscale' ? ' (Tailscale)' : a.kind === 'vpn' ? ' (VPN)' : '')).join(', ')}` : (l?.label || bind || '');
const fmtAgo = sec => sec == null ? 'never' : sec < 90 ? `${sec} s ago` : sec < 5400 ? `${Math.round(sec / 60)} min ago` : `${Math.round(sec / 3600)} h ago`;
/** 0.1.3: AirPlay / Spotify buffer and drop-outs, orphaned sessions, with Restart AirPlay and Clear orphans. */
function receiversCard(S) {
  const box = h('div', { class: 'card', id: 'diag-receivers' }), out = h('div'), admin = S?.auth?.role === 'admin';
  const row = (name, r) => {
    if (!r.enabled && !r.running) return h('div', { class: 'small dim' }, `${name}: switched off`);
    const f = r.feed || {}, state = !r.running ? 'not running' : r.inSession ? (f.active ? 'playing' : 'connected, no audio') : 'ready, waiting for a phone';
    const health = !r.running ? 'bad' : f.underruns && f.lastUnderrunAgoSec != null && f.lastUnderrunAgoSec < 600 ? 'warn' : 'ok';
    return h('div', { class: 'rcv' }, h('div', { class: 'row wrap' }, h('b', { class: 'grow' }, name), h('span', { class: 'pill ' + health }, state)),
      h('div', { class: 'small dim' }, `Buffer ${f.bufferedMs ?? 0} ms of ${f.targetMs ?? '?'} ms • drop-outs ${f.underruns ?? 0}${f.underruns ? ` (last ${fmtAgo(f.lastUnderrunAgoSec)})` : ''} • restarted ${r.restarts}× • audio last arrived ${fmtAgo(f.dataAgeSec)}`),
      r.lastError ? h('div', { class: 'small warnc' }, r.lastError) : null,
      f.underruns > 5 ? h('div', { class: 'small warnc' }, 'Frequent drop-outs usually mean weak Wi-Fi between the phone and this PC. Move closer to the router, or connect this PC by cable.') : null);
  };
  const act = async (url, busy) => { try { const r = await api(url, { method: 'POST' }); toast(r.message || 'Done'); } catch (e) { toast(e.message, true); } setTimeout(paint, busy || 300); };
  async function paint() {
    let d; try { d = await api('/health/receivers'); } catch (e) { out.replaceChildren(h('p', { class: 'small dim' }, 'Receiver health is not available: ' + e.message)); return; }
    out.replaceChildren(row('AirPlay', d.airplay), row('Spotify Connect', d.spotify),
      h('div', { class: 'sec' }, 'Orphaned sessions'),
      d.orphans.length ? h('ul', { class: 'small' }, d.orphans.map(o => h('li', null, h('b', null, o.name), ' - ', o.detail))) : h('div', { class: 'small dim' }, 'None. Every connection is accounted for.'),
      admin ? h('div', { class: 'row wrap', style: 'margin-top:8px' },
        h('button', { class: 'btn', 'data-act': 'restart-airplay', onclick: () => act('/health/airplay/restart', 2500) }, 'Restart AirPlay'),
        h('button', { class: 'btn', 'data-act': 'clear-orphans', disabled: !d.orphans.length, onclick: () => act('/health/orphans/clear') }, 'Clear orphans')) : h('div', { class: 'small dim' }, 'Sign in as admin to restart AirPlay or clear orphans.'));
  }
  paint(); box.append(h('div', { class: 'row wrap' }, h('h3', { class: 'grow' }, 'Receivers (AirPlay & Spotify)'), h('button', { class: 'btn', onclick: paint }, 'Refresh')), out);
  return box;
}
/** 0.1.3: which address WavWiz listens on, Private/Public network, re-detect, use the new address. */
export function networkCard(S, { title = 'Network', intro = null } = {}) {   // 0.7.1 t2073: Settings > Network uses it as the one "Home network" card
  const box = h('div', { class: 'card', id: 'diag-network' }), out = h('div'), admin = S?.auth?.role === 'admin';
  async function use(addr) {
    if (!(await ask('Switch address', `Switch WavWiz to ${addr}? It restarts, and players reconnect on their own within a minute.`, { ok: 'Switch' }))) return;
    try { const r = await api('/network/bind', { method: 'POST', body: { address: addr } }); toast(r.message); if (r.restarting) out.prepend(h('p', { class: 'warnc' }, r.message, ' ', h('a', { href: r.url }, r.url))); } catch (e) { toast(e.message, true); }
  }
  async function paint(fresh) {
    let d; try { d = await api('/network' + (fresh ? '?fresh=true' : '')); } catch (e) { out.replaceChildren(h('p', { class: 'small dim' }, 'Network check is not available: ' + e.message)); return; }
    const win = isWindowsServer(S.auth);
    const prof = p => {
      if (!win) return null;   // Linux has no Private/Public profile; the Kind column already says Ethernet / Wi-Fi
      return p === 'Unknown' ? h('span', { class: 'pill' }, 'type unknown') : h('span', { class: 'pill ' + (p === 'Public' ? 'bad' : 'ok') }, p);
    };
    out.replaceChildren(
      h('div', { class: 'netlisten' }, 'WavWiz listens on ', h('b', null, listenText(d.listen, d.bind)), d.listen?.addresses?.length && d.listen.addresses[0].address !== d.bind ? h('span', { class: 'small dim mono' }, ` (${d.bind})`) : null, d.status === 'ok' ? h('span', { class: 'okc' }, ' - looks good.') : null),
      d.problems.length ? h('ul', { class: 'warnc' }, d.problems.map(p => h('li', null, p))) : null,
      d.fixes.length ? h('div', { class: 'small' }, h('b', null, 'What to do: '), h('ul', null, d.fixes.map(p => h('li', null, p)))) : null,
      h('div', { class: 'sec' }, win ? "This PC's home-network addresses" : "This machine's home-network addresses"),
      // 0.7.3 t2244u: one row per address; on the phone look it stacks (IP on one unbroken line, adapter + network type under it, a short Use on the right)
      d.adapters.length ? h('table', { class: 'tbl small nettbl' }, h('tbody', null, d.adapters.map(a => h('tr', null, h('td', { class: 'mono net-ip' }, a.address), h('td', { class: 'net-ad', title: `${a.kind}: ${a.name}` }, `${a.kind}: ${a.name}`), h('td', { class: 'net-pf' }, prof(a.profile)),
        h('td', { class: 'net-act' }, a.isBind ? h('b', null, 'in use') : admin && d.canRebind && a.kind !== 'Virtual' ? h('button', { class: 'btn', 'data-use': a.address, 'aria-label': `Use ${a.address}`, onclick: () => use(a.address) }, 'Use', h('span', { class: 'use-ip' }, ` ${a.address}`)) : ''))))) : h('div', { class: 'small dim' }, win ? 'No home-network address found. Is this PC connected to your router?' : 'No home-network address found. Is this machine connected to your router?'),
      h('p', { class: 'small dim' }, win ? 'WavWiz only opens its firewall ports on Private networks. If a network shows Public, Windows hides WavWiz from your phones and other PCs.' : 'If this machine has a firewall (ufw or firewalld), allow the home network through to WavWiz. On the server, run sudo /opt/wavwiz-server/wavwiz-firewall.sh to print the commands, or add --apply to run them.'));
  }
  paint(false); box.append(h('div', { class: 'row wrap' }, h('h3', { class: 'grow' }, title), h('button', { class: 'btn', 'data-act': 'redetect', onclick: () => paint(true) }, 'Re-detect')), intro ? h('p', { class: 'dim small' }, intro) : null, out);
  return box;
}

/** 0.6.8-#7: checks run FROM this device (browser / WavWiz Player) TO the server it is connected to - never localhost.
 * host = the server this page came from (location), so a Player on PC-B testing a server on PC-A tests PC-A. */
export async function clientChecks(S, server, { loc = globalThis.location, fetchFn = (...a) => fetch(...a), now = () => performance.now() } = {}) {
  const host = loc.hostname, name = server?.name || host, rows = [];
  rows.push({ id: 'c-server', title: 'Connected server', status: 'ok', detail: `${name} at ${loc.host}` });
  const ping = async url => { const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 4000), t0 = now(); try { const r = await fetchFn(url, { cache: 'no-store', signal: ctl.signal, mode: 'cors' }); const j = await r.json(); return j?.app === 'wavwiz' ? Math.round(now() - t0) : -1; } catch { return -1; } finally { clearTimeout(t); } };
  const ms = await ping(`${loc.protocol}//${loc.host}/api/v1/ping?t=${Date.now()}`);
  rows.push(ms >= 0 ? { id: 'c-web', title: 'Web connection from this device', status: ms > 800 ? 'warn' : 'ok', detail: `${name} answered in ${ms} ms.` }
    : { id: 'c-web', title: 'Web connection from this device', status: 'fail', detail: `${name} did not answer from this device.`, fix: 'Check that this device and the server are on the same network.' });
  const ws = S?.connected;
  rows.push({ id: 'c-live', title: 'Live updates (WebSocket)', status: ws ? 'ok' : ws === false ? 'warn' : 'unknown', detail: ws ? `Connected to ${name}.` : ws === false ? `Reconnecting to ${name}…` : 'Not known yet.' });
  if (server?.httpsPort) {
    if (loc.protocol === 'https:') rows.push({ id: 'c-https', title: 'HTTPS from this device', status: 'ok', detail: `This page is open over HTTPS and this device trusts ${name}'s certificate.` });
    else { const sm = await ping(`https://${host}:${server.httpsPort}/api/v1/ping?t=${Date.now()}`);
      rows.push(sm >= 0 ? { id: 'c-https', title: 'HTTPS from this device', status: 'ok', detail: `https://${host}:${server.httpsPort} answers and is trusted here.` }
        : { id: 'c-https', title: 'HTTPS from this device', status: 'warn', detail: `https://${host}:${server.httpsPort} was refused from this device: the certificate is not trusted here, or the port is blocked.`, fix: 'Only needed for phone microphones and phone speakers. Settings > Devices > Phone & HTTPS shows how to trust it.' }); }
  }
  return rows;
}
/** 0.6.8-#7: the Status line agrees with the rows below: problems among the checks are counted, never "Everything looks fine" next to a ✕. */
export function statusSummary(warnings, rows) {
  const fail = rows.filter(r => r.status === 'fail').length, warn = rows.filter(r => r.status === 'warn').length;
  if (fail || warn) return { cls: fail ? 'err' : 'warnc', text: [fail ? `${fail} problem${fail > 1 ? 's' : ''}` : null, warn ? `${warn} warning${warn > 1 ? 's' : ''}` : null].filter(Boolean).join(' and ') + ' - see the checks below.' };
  if (warnings?.length) return null;
  return { cls: 'okc', text: 'Everything looks fine.' };
}

export function diagnosticsView(S) {
  const root = h('div'); let timer = null;
  // 0.2.1 F8: the Status card (moved here from Settings) - shown to everyone, even when the detailed checks need Control access
  const statusCard = st => { const sum = d ? statusSummary(st.warnings, [...d.checks, ...cRows]) : (st.warnings.length ? null : { cls: 'okc', text: 'Everything looks fine.' });
    return h('div', { class: 'card', id: 'sec-status' }, h('h3', null, 'Status'),
      h('div', { class: 'small dim' }, `${st.display} • ${st.library.tracks} tracks • ${st.playersConnected} player(s) connected • listening on ${listenText(st.listen, st.bind)}`),
      st.warnings.length ? h('ul', null, st.warnings.map(w => h('li', { class: 'warnc' }, linkSettings(w)))) : null,
      sum ? h('p', { class: sum.cls, 'data-sum': '1' }, sum.text) : null); };
  // F111: build() once (and on manual Refresh); the 15 s interval calls refresh(), which patches Status / checks / Devices in place.
  // Viz / Receivers / Network / AirPlay (developer) cards are never recreated by the interval, so nothing flashes or loses scroll.
  let d = null, built = false, busy = false, cRows = [];
  const clientCard = h('div', { class: 'card', id: 'diag-client' });
  const statusSlot = h('div'), checkedP = h('p', { class: 'small dim' }), checksCard = h('div', { class: 'card' }), devSlot = h('div');
  const chkNodes = list => list.map(c => h('div', { class: 'chk ' + (c.status === 'ok' ? 'done' : '') }, h('span', { class: 'mark ' + c.status }, ICON[c.status] || '?'),
    h('div', { class: 'grow' }, h('div', null, h('b', null, c.title), ' ', h('span', { class: 'dim' }, c.detail)), c.fix ? h('div', { class: 'small warnc' }, 'What to do: ', linkSettings(c.fix)) : null)));
  const devNodes = () => {
    const open = new Set([...devSlot.querySelectorAll('details[open]')].map(x => x.dataset.dev));
    return d.devices.length ? d.devices.map(r => h('div', { class: 'card' }, h('div', { class: 'row wrap' }, h('b', { class: 'grow' }, r.name), h('span', { class: 'pill ' + roomPillClass(r.state) }, r.state), h('span', { class: 'pill' }, r.link || 'link unknown')),
      h('div', { class: 'small dim' }, `${r.remoteIp || 'not connected'} • dropped ${r.drops}× • reconnected ${r.reconnects}× • underrun events ${r.underrunEvents}${r.syncErrorMs != null ? ` • sync error ${r.syncErrorMs.toFixed(1)} ms` : ' • sync error unknown'}`),
      r.detail ? h('div', { class: 'small' }, r.detail) : null,
      r.events.length ? h('details', { 'data-dev': r.name, open: open.has(r.name) }, h('summary', { class: 'small' }, `Recent events (${r.events.length})`), h('table', { class: 'tbl' }, h('tbody', null, r.events.map(e => h('tr', null, h('td', { class: 'mono small' }, e.at), h('td', null, e.kind), h('td', null, e.text)))))) : null)) : [h('p', { class: 'dim' }, 'No devices yet.')];
  };
  const report = () => [`WavWiz ${d.version} ${d.channel} diagnostics ${d.generatedAt}`, d.os, '', ...vizReport().map(([t, s, x]) => `[VIZ ${s.toUpperCase()}] ${t}: ${x}`), '', ...[...d.checks, ...cRows].map(c => `[${c.status.toUpperCase()}] ${c.title}: ${c.detail}${c.fix ? '  -> ' + c.fix : ''}`), '', ...d.devices.map(r => `DEVICE ${r.name} (${r.link || 'link unknown'}, ${r.remoteIp || 'no ip'}): ${r.state}; drops ${r.drops}, reconnects ${r.reconnects}, underrun events ${r.underrunEvents}\n   ` + r.events.map(e => `${e.at} ${e.kind} ${e.text}`).join('\n   '))].join('\n');
  // keep the nearest scrolling ancestor (the Settings content pane) where the user left it
  const keepScroll = fn => { let sc = root.parentElement; while (sc && sc.scrollHeight <= sc.clientHeight) sc = sc.parentElement; const y = sc ? sc.scrollTop : 0; fn(); if (sc) sc.scrollTop = y; };
  async function fetchAll() {
    const st = await api('/status').catch(() => null);
    let dd = null, err = null; try { dd = await api('/diagnostics'); } catch (e) { err = e; }
    if (dd) cRows = await clientChecks(S, dd.server).catch(() => []);
    return { st, dd, err };
  }
  function patch(st) {
    keepScroll(() => {
      statusSlot.replaceChildren(...(st ? [statusCard(st)] : []));
      checkedP.textContent = `Checked ${d.generatedAt}. Nothing here leaves your network. “?” means WavWiz could not check it - never that it is fine.`;
      checksCard.replaceChildren(...chkNodes(d.checks));
      clientCard.replaceChildren(h('h3', null, `From this device to ${d.server?.name || location.hostname}`), ...chkNodes(cRows));
      devSlot.replaceChildren(...devNodes());
    });
  }
  /** Full rebuild: first paint and the manual Refresh button. */
  async function build() {
    if (busy) return; busy = true;
    try {
      const { st, dd, err } = await fetchAll();
      if (!dd) { built = false; root.replaceChildren(...(st ? [statusCard(st)] : []), h('p', { class: 'err' }, err?.status === 403 ? 'Diagnostics need Control or Admin access.' : err?.message || 'Diagnostics are not available.')); return; }
      d = dd; devSlot.replaceChildren(); patch(st);
      keepScroll(() => root.replaceChildren(h('div', { class: 'row wrap' }, h('h2', { class: 'grow' }, 'Diagnostics'), h('button', { class: 'btn', onclick: build }, 'Refresh'), h('button', { class: 'btn', onclick: async () => { try { await navigator.clipboard.writeText(report()); toast('Report copied'); } catch { toast('Could not copy automatically - select the text on the page.', true); } } }, 'Copy report')),
        statusSlot, checkedP, checksCard, clientCard,
        vizCard(), receiversCard(S), networkCard(S), ...[airplayDevCard(S)].filter(Boolean),
        h('h3', null, 'Devices'), devSlot));
      built = true;
    } finally { busy = false; }
  }
  /** Interval tick: patch Status, checks and Devices in place; never touches the other cards. */
  async function refresh() {
    if (!built) return build();
    if (busy) return; busy = true;
    try { const { st, dd } = await fetchAll(); if (dd) { d = dd; patch(st); } else statusSlot.replaceChildren(...(st ? [statusCard(st)] : [])); }
    finally { busy = false; }
  }
  build(); timer = setInterval(() => { if (document.body.contains(root)) refresh(); else clearInterval(timer); }, 15000);
  return { el: root, reload: build, refresh };
}

export const CHECK_KEY = 'wavwiz.checklist.dismissed';
export function checklistDismissedLocal() {
  try { return localStorage.getItem(CHECK_KEY) === '1'; } catch { return false; }
}
async function dismissChecklist(S, on = true) {
  try { localStorage.setItem(CHECK_KEY, on ? '1' : '0'); } catch { /* ignore */ }
  try { if (S.auth.role === 'admin') await api('/settings', { method: 'PUT', body: { 'ui.checklistDismissed': on } }); } catch { /* local only */ }
  window.dispatchEvent(new CustomEvent('wavwiz:checklist'));
}

/** The first-run checklist card (shown at the top of Devices/Now Playing until everything is done or dismissed). */
export async function checklistCard(S, go, force = false) {
  let c; try { c = await api('/checklist'); } catch { return null; }
  const local = checklistDismissedLocal();
  if (!force && (c.dismissed || local)) return null;
  const dismiss = () => dismissChecklist(S);
  return h('div', { class: 'card', style: 'border-color:var(--accent)' }, h('div', { class: 'row' }, h('h3', { class: 'grow' }, c.done ? 'All set up 🎉' : `Getting started (${c.remaining} to go)`), h('button', { class: 'btn', onclick: dismiss }, c.done ? 'Hide' : 'Hide this')),
    c.items.map(i => h('div', { class: 'chk ' + (i.done ? 'done' : '') }, h('span', { class: 'mark' }, i.done ? '✓' : ''), h('div', { class: 'grow' }, h('div', null, h('b', null, i.title), i.required ? '' : h('span', { class: 'dim small' }, ' (optional)')), h('div', { class: 'small dim' }, linkSettings(i.detail)), !i.done && i.action ? h('button', { class: 'btn', style: 'margin-top:6px', onclick: () => go(i.action) }, 'Do this') : null))));
}

/** 0.2.0 items 11 + 24: the ONE Getting started dialog. Opens by itself on first run (until done or dismissed) and ALWAYS from
 * Help > Getting started, even after it was dismissed. Three guided steps on top (music folder, a speaker in Devices, a test sound), the rest of
 * the checklist below. Steps an administrator must do stay visible and read-only for everyone else. */
export async function gettingStartedBody(S, go, { close, fresh = false } = {}) {
  let c; try { c = await api('/checklist' + (fresh ? '?fresh=true' : '')); } catch (e) { return h('p', { class: 'err' }, e.message); }
  const { isAdmin, canControl, thisDevice, ADMIN_HINT } = await import('./ui.js');
  const item = id => c.items.find(i => i.id === id) || { done: false, detail: '' };
  const admin = isAdmin(S), control = canControl(S), me = thisDevice(S);
  const goClose = k => { close?.(); go(k); };
  const step = (n, it, title, actions, roNote) => h('div', { class: 'gs-step chk ' + (it.done ? 'done' : '') },
    h('span', { class: 'mark', 'aria-hidden': 'true' }, it.done ? '✓' : String(n)),
    h('div', { class: 'grow' }, h('b', null, title), h('div', { class: 'small dim' }, linkSettings(it.detail)), roNote ? h('div', { class: 'small warn' }, roNote) : null,
      actions ? h('div', { class: 'row wrap', style: 'margin-top:6px;gap:6px' }, actions) : null));
  const folderBtn = h('button', { class: 'btn', onclick: () => goClose('settings:library') }, 'Choose a music folder…');
  if (!admin) { folderBtn.disabled = true; folderBtn.title = ADMIN_HINT; }
  const testBtn = h('button', { class: 'btn', disabled: !control || !me?.connected, onclick: async () => {
    testBtn.disabled = true;
    try { await api(`/zones/${me.id}/test-sound`, { method: 'POST' }); toast('Test sound sent to ' + me.name); } catch (e) { toast(e.message, true); }
    testBtn.disabled = false; refresh();
  } }, me ? `Play a test sound on ${me.name}` : 'Play a test sound');
  // F273: 1 Check your network (Windows server only), 2 Open it on your phone, 3 music folder, 4 speaker, 5 test sound, 6 calibrate
  const net = c.items.find(i => i.id === 'network') || null, here = !!S?.auth?.thisMachine, wait = netWaits(net);
  let n = 0; const next = () => ++n;
  let lanUrl = (typeof location !== 'undefined' ? location.origin : '') + '/';
  try { const i = await (await fetch('/tls/info')).json(); if (i && i.host) lanUrl = `http://${i.host}:${i.httpPort}/`; } catch { /* the page's own address */ }
  const netStep = net ? h('div', { class: 'gs-step chk gs-net ' + (net.done ? 'done' : ''), 'data-step': 'network' },
    h('span', { class: 'mark', 'aria-hidden': 'true' }, net.done ? '✓' : String(next())),
    h('div', { class: 'grow' }, h('b', null, 'Check your network'),
      netCard(net, { thisMachine: here, skipped: netSkipped(), onCheck: () => refresh(true), onFix: () => { setNetSkipped(false); refresh(true); } }))) : null;
  if (net?.done) n++;
  const later = [
    step(next(), item('phone-open'), 'Open it on your phone', null),
    step(next(), item('library'), 'Pick a music folder', [folderBtn], admin ? null : 'An administrator adds music folders (File > Sign in as admin…).'),
    step(next(), item('speaker'), 'Check that a speaker shows up in Devices', [h('button', { class: 'btn', onclick: () => goClose('devices') }, 'Open Devices')]),
    step(next(), item('test'), 'Play a test song or a test sound', [testBtn, h('button', { class: 'btn', disabled: !control, onclick: () => goClose('library') }, 'Pick a song')], control ? null : 'Your access is view-only, so you can browse but not play.'),
    // 0.3.0 §7.9: calibrate (the PC microphone first; a phone works too)
    step(next(), item('calibrate'), 'Calibrate your speakers', [h('button', { class: 'btn', disabled: !control, onclick: () => goClose('calibrate') }, 'Calibrate (PC microphone first)')], control ? 'Lines up the delay of every speaker. A USB or built-in PC microphone works best.' : 'Your access is view-only, so you can browse but not calibrate.'),
  ];
  later[0].querySelector('.grow')?.append(phoneOpenBox(lanUrl));
  // F274 3.3: once a phone has opened WavWiz, the optional "Make your phone secure" sub-step (done only when a phone reported Secure ✓)
  if (item('phone-open').done || item('phone').done) later[0].querySelector('.grow')?.append(secureStep(item('phone'), { onPhone: typeof document !== 'undefined' && !!document.documentElement?.classList?.contains('handset') }));
  const steps = [netStep, ...(wait ? [netWait(later, { onSkip: () => refresh(false) })] : later)];
  const rest = c.items.filter(i => !['server', 'library', 'speaker', 'test', 'calibrate', 'network', 'phone-open', 'phone'].includes(i.id));   // F274: phone = the sub-step above
  const body = h('div', { class: 'gs' },
    h('p', { class: 'dim' }, c.done ? 'Everything essential is set up. The optional steps below can wait.' : 'A few quick steps and WavWiz is playing in sync on your speakers.'),
    steps,
    rest.length ? h('details', { open: c.done }, h('summary', { class: 'small' }, 'More (optional)'), rest.map(i => h('div', { class: 'chk ' + (i.done ? 'done' : '') }, h('span', { class: 'mark' }, i.done ? '✓' : ''),
      h('div', { class: 'grow' }, h('b', null, i.title), h('div', { class: 'small dim' }, linkSettings(i.detail)), !i.done && i.action ? h('button', { class: 'btn', style: 'margin-top:6px', onclick: () => goClose(i.action) }, 'Do this') : null)))) : null,
    h('label', { class: 'row small', style: 'gap:6px;margin-top:10px' }, h('input', { type: 'checkbox', checked: c.dismissed || checklistDismissedLocal(), onchange: ev => dismissChecklist(S, ev.target.checked) }), "Don't open this by itself again (Help > Getting started always opens it)"));
  const holder = h('div', null, body); let timer = 0;
  async function refresh(fresh = false) {
    if (timer) { clearInterval(timer); timer = 0; }   // the new body runs its own re-check
    if (fresh) holder.querySelectorAll('[data-act="net-check"]').forEach(b => { b.disabled = true; b.textContent = 'Checking…'; });
    const nb = await gettingStartedBody(S, go, { close, fresh }); holder.replaceChildren(nb);
  }
  // F273: while the Public card is on screen, re-check every 10 s (switching to Private turns step 1 green and un-dims the rest)
  if (net?.state === 'public' && typeof setInterval === 'function') {
    let ticks = 0;
    timer = setInterval(async () => {
      if (!holder.isConnected) { if (holder._seen || ++ticks > 3) { clearInterval(timer); timer = 0; } return; } holder._seen = true;   // the dialog closed (or never opened)
      let c2; try { c2 = await api('/checklist?fresh=true'); } catch { return; }
      const n2 = c2?.items?.find(i => i.id === 'network');
      if (timer && (!n2 || n2.state !== net.state)) refresh(false);
    }, RECHECK_MS);
  }
  return holder;
}

/** Should Getting started open by itself? First run on this browser, essentials not done, not dismissed (here or by an admin). */
export function shouldAutoOpenSetup(c, local, shownBefore) { return !!c && !c.done && !c.dismissed && !local && !shownBefore; }
