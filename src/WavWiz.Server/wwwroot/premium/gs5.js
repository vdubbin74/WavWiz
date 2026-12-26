// Dec 25 2026 (Trevor: "Any way we can bring back the detailed getting started page?" ... "Yes"):
// Help > Getting started opens the detailed Getting started page again (the classic Help > Getting started checklist from js/diag.js
// gettingStartedBody), drawn in the Premium look. The short Getting started checklist on Settings > This server > Diagnostics (pc5.js) is unchanged.
// Steps and wording follow the classic dialog: Check your network (Windows server only), Open it on your phone (QR + address, and the optional
// "Make your phone secure" once a phone has opened WavWiz), Pick a music folder, Check that a speaker shows up in Devices,
// Play a test song or a test sound, Calibrate your speakers, More (optional), and "Don't open this by itself again".
// Every button goes to a Premium screen; the classic UI never opens from here.
import { thisDevice } from '/js/thisdevice.js';
import { netSkipped, setNetSkipped, netWaits, netUri, openNetSettings, RECHECK_MS, FIX_FIRST, ON_PC, ADMIN_LINE } from '/js/netstep.js';

const CHECK_KEY = 'wavwiz.checklist.dismissed';   // same key the classic Getting started uses
const dismissedLocal = () => { try { return localStorage.getItem(CHECK_KEY) === '1'; } catch { return false; } };
const PHONE_HTTPS = 'Settings > Devices > Phone & HTTPS';   // classic path text; shown as a link to Premium Settings > Sharing & access
const SKIP_IDS = ['server', 'library', 'speaker', 'test', 'calibrate', 'network', 'phone-open', 'phone'];

export function installGs5(ctx) {
  const { S, api, esc, I, toast, render, isPhone, role, go, openPremium, musicFolders } = ctx;
  const D = { c: null, err: '', lanUrl: '', loading: false, timer: 0, seq: 0 };
  const admin = () => role() === 'admin', control = () => role() !== 'view';
  const me = () => thisDevice({ zones: S.devices || [] });

  async function load(fresh = false) {
    const seq = ++D.seq; D.loading = true;
    try { const c = await api('/checklist' + (fresh ? '?fresh=true' : '')); if (seq === D.seq) { D.c = c; D.err = ''; } }
    catch (e) { if (seq === D.seq) D.err = e.message || 'Could not load Getting started.'; }
    if (!D.lanUrl) {
      D.lanUrl = location.origin + '/';
      try { const i = await (await fetch('/tls/info')).json(); if (i && i.host) D.lanUrl = 'http://' + i.host + ':' + i.httpPort + '/'; } catch { /* the page's own address */ }
    }
    D.loading = false;
    if (S.gsOpen) render();
    scheduleNet();
  }
  function open() { go('help'); S.gsOpen = true; window.scrollTo?.(0, 0); load(false); }
  function stopTimer() { if (D.timer) { clearInterval(D.timer); D.timer = 0; } }
  // While the Public network card is on screen, re-check every 10 s (same as the classic dialog).
  function scheduleNet() {
    stopTimer();
    const net = D.c?.items?.find(i => i.id === 'network');
    if (!S.gsOpen || S.route !== 'help' || net?.state !== 'public') return;
    D.timer = setInterval(() => {
      if (!S.gsOpen || S.route !== 'help' || !document.querySelector('.gs5')) return stopTimer();
      load(false);
    }, RECHECK_MS);
  }

  const detail = text => {
    const s = String(text ?? ''), i = s.indexOf(PHONE_HTTPS);
    if (i < 0) return esc(s);
    return esc(s.slice(0, i)) + '<a href="#settings" class="gs5-link" data-act="gsgo" data-to="phonehttps">' + esc(PHONE_HTTPS.replace('Settings > Devices', 'Settings > Sharing &amp; access')) + '</a>' + detail(s.slice(i + PHONE_HTTPS.length));
  };
  const btn = (label, attrs, { pri = false, disabled = false, title = '' } = {}) =>
    '<button type="button" class="btn sm' + (pri ? ' pri' : '') + '" ' + attrs + (disabled ? ' disabled' : '') + (title ? ' title="' + esc(title) + '"' : '') + '>' + label + '</button>';
  const step = (n, it, title, body, actions, note) =>
    '<div class="gs5-step' + (it.done ? ' done' : '') + '"><span class="gs5-mark" aria-hidden="true">' + (it.done ? I('check', 15) : String(n)) + '</span>' +
    '<div class="gs5-body"><b>' + esc(title) + '</b>' + (body || '') + (note ? '<div class="gs5-note">' + esc(note) + '</div>' : '') +
    (actions ? '<div class="gs5-acts">' + actions + '</div>' : '') + '</div></div>';
  const det = it => it && it.detail ? '<div class="gs5-d">' + detail(it.detail) + '</div>' : '';

  function netHtml(net, n) {
    const name = net.network || 'your network', st = net.state || 'unknown', here = !!S.auth?.thisMachine, skipped = netSkipped();
    let inner;
    if (st === 'private') inner = '<div class="gs5-net ok">✓ Your network “' + esc(name) + '” is Private. Phones can connect.</div>';
    else if (st === 'domain') inner = '<div class="gs5-net dom">ℹ This PC is on a work (domain) network, so phones may not find WavWiz. Ask whoever manages this PC.</div>';
    else if (st !== 'public') inner = '<div class="gs5-net">Couldn’t check your network type. If your phone can’t connect, make sure Windows has it set to Private.</div>';
    else if (skipped) inner = '<div class="gs5-net bad"><span>⚠ Network is Public: phones won’t connect.</span> ' + btn('Fix', 'data-act="gsnetfix"') + '</div>';
    else {
      const eth = net.kind === 'Ethernet';
      inner = '<div class="gs5-net pub" role="alert"><b>⚠ Your network “' + esc(name) + '” is set to Public, so phones and other devices can’t find WavWiz.</b>' +
        (here ? '<p>Switch it to Private (only on your own home network):</p><ol><li>Click <b>Open network settings</b>.</li><li>' + (eth ? 'Click <b>Ethernet</b>.' : 'Click your network (“' + esc(name) + '”).') + '</li><li>Under <b>Network profile type</b>, choose <b>Private</b>.</li></ol><p class="gs5-small">' + esc(ADMIN_LINE) + '</p>'
          : '<p>' + esc(ON_PC) + '</p>') +
        '<div class="gs5-acts">' + (here ? btn('Open network settings', 'data-act="gsnetopen" data-uri="' + esc(net.settingsUri || netUri(net.kind)) + '"', { pri: true }) : '') + btn('Check again', 'data-act="gsnetcheck"') + '</div></div>';
    }
    return '<div class="gs5-step gs5-netstep' + (net.done ? ' done' : '') + '" data-step="network"><span class="gs5-mark" aria-hidden="true">' + (net.done ? I('check', 15) : String(n)) + '</span><div class="gs5-body"><b>Check your network</b>' + inner + '</div></div>';
  }

  function phoneBox() {
    return '<div class="gs5-phone"><img class="gs5-qr" src="/tls/qr.svg?to=app" alt="QR code for the WavWiz web app" width="120" height="120">' +
      '<div class="gs5-urlbox"><span class="gs5-d">Scan it with the phone camera, or type this address in the phone’s browser:</span><code class="gs5-url">' + esc(D.lanUrl) + '</code>' +
      btn('Copy address', 'data-act="gscopy"') + '</div></div>';
  }
  function secureHtml(it) {
    const devices = it?.devices || [], done = devices.length > 0 || !!it?.done, onPhone = isPhone();
    const day = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); };
    const list = devices.filter(d => d && d.name).map(d => esc(d.name) + ': Secure ✓' + (d.lastSeen ? ' (' + esc(day(d.lastSeen)) + ')' : '')).join(' · ');
    const link = (label, cls) => '<a class="btn sm' + (cls || '') + '" href="/tls/setup?next=app"' + (onPhone ? '' : ' target="_blank" rel="noopener"') + '>' + label + '</a>';
    return '<div class="gs5-secure' + (done ? ' done' : '') + '" data-step="phone-secure"><b>' + (done ? '🔒 ' : '') + 'Make your phone secure</b> <span class="gs5-d">(optional, about 2 minutes)</span>' +
      (done ? '<div class="gs5-d">' + list + '</div>' : '<div class="gs5-d">Only needed to use your phone’s microphone: calibrating speakers, Announce and Check with phone. Everything else already works.</div>') +
      (onPhone ? '<div class="gs5-acts">' + link(done ? 'Set up another phone' : 'Set up secure connection', done ? '' : ' pri') + '</div>'
        : '<div class="gs5-phone"><img class="gs5-qr" src="/tls/qr.svg?to=secure" alt="QR code for the secure-connection set-up page" width="120" height="120"><div class="gs5-urlbox"><span class="gs5-d">' +
          (done ? 'Another phone? Scan this with its camera.' : 'Scan this with the phone’s camera. The page shows the steps for that phone and checks that they worked.') + '</span>' + link('Set up secure connection') + '</div></div>') + '</div>';
  }

  function body() {
    if (!D.c) return '<div class="card gs5-card"><div class="d">' + (D.err ? esc(D.err) : 'Loading…') + '</div></div>';
    const c = D.c, items = c.items || [], item = id => items.find(i => i.id === id) || { done: false, detail: '' };
    const net = items.find(i => i.id === 'network') || null, wait = netWaits(net);
    let n = 0; const next = () => ++n;
    let html = net ? netHtml(net, next()) : '';
    if (net?.done) n++;
    const dev = me();
    const later = [];
    const po = item('phone-open');
    later.push(step(next(), po, 'Open it on your phone', det(po) + phoneBox() + (po.done || item('phone').done ? secureHtml(item('phone')) : '')));
    later.push(step(next(), item('library'), 'Pick a music folder', det(item('library')),
      btn('Choose a music folder…', 'data-act="gsgo" data-to="library"', { pri: !item('library').done, disabled: !admin(), title: admin() ? '' : 'Only an administrator can change this.' }),
      admin() ? null : 'An administrator adds music folders.'));
    later.push(step(next(), item('speaker'), 'Check that a speaker shows up in Devices', det(item('speaker')), btn('Open Devices', 'data-act="gsgo" data-to="devices"')));
    later.push(step(next(), item('test'), 'Play a test song or a test sound', det(item('test')),
      btn(dev ? 'Play a test sound on ' + esc(dev.name) : 'Play a test sound', 'data-act="gstest"', { disabled: !control() || !dev?.connected }) +
      btn('Pick a song', 'data-act="gsgo" data-to="song"', { disabled: !control() }),
      control() ? null : 'Your access is view-only, so you can browse but not play.'));
    later.push(step(next(), item('calibrate'), 'Calibrate your speakers', det(item('calibrate')),
      btn('Calibrate (PC microphone first)', 'data-act="gsgo" data-to="calibrate"', { disabled: !control() }),
      control() ? 'Lines up the delay of every speaker. A USB or built-in PC microphone works best.' : 'Your access is view-only, so you can browse but not calibrate.'));
    const laterHtml = later.join('');
    html += wait
      ? '<div class="gs5-wait"><div class="gs5-waitnote"><b>' + esc(FIX_FIRST) + '</b> · <button type="button" class="gs5-link" data-act="gsnetskip">Skip for now</button></div><div class="gs5-later" aria-disabled="true">' + laterHtml.replace(/<(button|input) /g, '<$1 disabled ') + '</div></div>'
      : laterHtml;
    const rest = items.filter(i => !SKIP_IDS.includes(i.id));
    const more = rest.length ? '<details class="gs5-more"' + (c.done ? ' open' : '') + '><summary>More (optional)</summary>' + rest.map(i =>
      '<div class="gs5-step gs5-opt' + (i.done ? ' done' : '') + '"><span class="gs5-mark" aria-hidden="true">' + (i.done ? I('check', 15) : '') + '</span><div class="gs5-body"><b>' + esc(i.title) + '</b>' + det(i) +
      (!i.done && i.action && canGo(i.action) ? '<div class="gs5-acts">' + btn('Do this', 'data-act="gsgo" data-to="action" data-a="' + esc(i.action) + '"') + '</div>' : '') + '</div></div>').join('') + '</details>' : '';
    const left = c.remaining ? ' (' + c.remaining + ' to go)' : '';
    return '<div class="card gs5-card"><div class="gs5-lead"><b>' + (c.done ? 'All set up 🎉' : 'Getting started' + left) + '</b><span class="gs5-d">' +
      (c.done ? 'Everything essential is set up. The optional steps below can wait.' : 'A few quick steps and WavWiz is playing in sync on your speakers.') + '</span></div>' +
      html + more +
      '<label class="gs5-dismiss"><input type="checkbox" data-act="gsdismiss"' + (c.dismissed || dismissedLocal() ? ' checked' : '') + '> Don’t open this by itself again (Help &gt; Getting started always opens it)</label></div>';
  }
  const canGo = a => ['settings:library', 'devices', 'library', 'settings:phone', 'calibrate'].includes(a);

  function page() {
    const back = isPhone()
      ? '<div class="s5back" role="button" tabindex="0" data-act="gsback">‹ Settings</div>'
      : '<button type="button" class="back-lnk" data-act="gsback">‹ Help</button>';
    const head = isPhone()
      ? '<div class="pg s5p gs5p">' + back + '<div class="eyebrow">Help</div><h1>Getting started</h1><div class="gs5">' + body() + '</div></div>'
      : '<section class="gs5"><div class="phh gs5-h"><div>' + back + '<div class="eyebrow">Help</div><h1 style="margin:6px 0 0">Getting started</h1></div></div>' + body() + '</section>';
    return head;
  }

  async function act(a, ev) {
    const k = a.dataset.act;
    if (k === 'gsback') { S.gsOpen = false; stopTimer(); if (isPhone()) { go('settings'); } else { go('help'); } return true; }
    if (k === 'gscopy') { try { await navigator.clipboard.writeText(D.lanUrl); toast('Address copied'); } catch { toast(D.lanUrl); } return true; }
    if (k === 'gstest') {
      const dev = me(); if (!dev) return true;
      a.disabled = true;
      try { await api('/zones/' + dev.id + '/test-sound', { method: 'POST', body: {} }); toast('Test sound sent to ' + dev.name); } catch (e) { toast(e.message, true); }
      a.disabled = false; load(false); return true;
    }
    if (k === 'gsnetcheck') { a.disabled = true; a.textContent = 'Checking…'; load(true); return true; }
    if (k === 'gsnetopen') { openNetSettings(a.dataset.uri); return true; }
    if (k === 'gsnetskip') { setNetSkipped(true); render(); return true; }
    if (k === 'gsnetfix') { setNetSkipped(false); load(true); return true; }
    if (k === 'gsdismiss') {
      const on = !!a.checked;
      try { localStorage.setItem(CHECK_KEY, on ? '1' : '0'); } catch { /* ignore */ }
      try { if (admin()) await api('/settings', { method: 'PUT', body: { 'ui.checklistDismissed': on } }); } catch { /* local only */ }
      return true;
    }
    if (k === 'gsgo') {
      let to = a.dataset.to;
      if (to === 'action') to = ({ 'settings:library': 'library', devices: 'devices', library: 'song', 'settings:phone': 'phonehttps', calibrate: 'calibrate' })[a.dataset.a] || '';
      const r = a.getBoundingClientRect(), at = { x: r.left, y: r.bottom + 6 };
      if (to === 'library') { if (!admin()) return true; musicFolders(at); return true; }
      S.gsOpen = false; stopTimer();
      if (to === 'devices') { go('zones'); return true; }
      if (to === 'song') { go('library'); return true; }
      if (to === 'phonehttps') { go('settings'); S.setGroup = 'share'; if (isPhone()) S.psub = 'share'; render(); return true; }
      if (to === 'calibrate') { openPremium('calibrate', at); return true; }
      return true;
    }
    return false;
  }
  // the checkbox: a click on its label text toggles it without a click on the input itself, so save on change
  document.addEventListener('change', ev => { const el = ev.target; if (el?.dataset?.act === 'gsdismiss' && el.closest('.gs5')) act(el, ev); });
  const handles = k => ['gsback', 'gscopy', 'gstest', 'gsnetcheck', 'gsnetopen', 'gsnetskip', 'gsnetfix', 'gsdismiss', 'gsgo'].includes(k);
  return { open, page, act, handles, load };
}
