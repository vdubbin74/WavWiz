// WavWiz Premium boot: picks the Premium UI, or the classic UI on TV only (kept in the repo for TV / kiosk screens).
import "/js/modok.js";   // must run before DOMContentLoaded (js/legacyboot.js checks the flag it sets)
// TV (webOS / Tizen / smart TV browsers and ?tv) and the jukebox kiosk keep today's UI (html.tv).
// Premium 0.1.0 (Trevor): on desktop and phone the classic UI never opens. ?classic=1 is ignored there, and sign-in / first-run are Premium screens.
import { PRODUCT } from './brand.js';
import { installDlg5 } from './dlg5.js';
import { syncThemeColor } from './look5.js';
const q = new URLSearchParams(location.search), ua = navigator.userAgent;
const tv = /Web0S|webOS|Tizen|SmartTV|SMART-TV|NetCast|BRAVIA|AFT[A-Z]/i.test(ua) || q.has('tv');
// HWMP-98: /?jukebox=tv is the classic locked big screen (Modern / Retro CD kiosk), so it keeps the classic UI on desktop and phone too.
const jbDisplay = q.get('jukebox') === 'tv';
const classic = tv || jbDisplay || /WavWizKiosk/.test(ua);
const phone = /iPhone|iPod|Android.+Mobile/i.test(ua) || matchMedia('(max-width: 600px)').matches;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function premiumCss() {
  if (!document.querySelector('link[href="/premium/premium.css"]')) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/premium/premium.css'; document.head.append(l); }
  document.querySelectorAll('link[rel=stylesheet]:not([href^="/premium/"])').forEach(x => x.disabled = true);   // classic styles off in Premium
  if (phone) document.documentElement.classList.add('handset');
  document.documentElement.classList.add('pm');
  installDlg5();   // HWMP-112: no modal <dialog> in Premium (top-layer dialogs left a white status bar on iPhone)
  syncThemeColor();
}
async function post(path, body) {
  const r = await fetch('/api/v1' + path, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  let d = null; try { d = await r.json(); } catch { /* no body */ }
  if (!r.ok) throw new Error((d && d.error) || 'Unexpected answer from the server (' + r.status + ').');
  return d;
}

// Premium sign-in / first-run (replaces the classic sign-in page on desktop and phone).
function gate(st) {
  const app = document.getElementById('app'); document.title = PRODUCT.name;
  const setup = !!st?.setupRequired, down = !st;
  const claim = setup && st?.claim && st.claim.codeRequired;
  app.innerHTML = '<div class="pm-gate"><form class="glass pm-gate-card">' +
    '<img src="/premium/art/emblem.svg" alt=""><h1>' + esc(PRODUCT.name) + '</h1>' +
    (down ? '<p>Can\'t reach the ' + esc(PRODUCT.name) + ' server. Check that it is running, then <a href="/">try again</a>.</p>'
      : setup ? '<p>' + (st.thisMachine || !st.claim ? 'Welcome. Choose the administrator password for this server (at least 8 characters).' : 'First-time setup is done on the PC that runs the server.') + '</p>' +
        (claim ? '<label>Setup code from claim.txt<input name="claimCode" autocomplete="off"></label>' : '') +
        '<label>New password<input name="password" type="password" autocomplete="new-password" minlength="8" required></label><label>Repeat password<input name="again" type="password" autocomplete="new-password" required></label>' +
        '<button class="pri" type="submit">Set password</button>'
      : '<p>Sign in to control ' + esc(PRODUCT.name) + '.</p><label>Administrator password<input name="password" type="password" autocomplete="current-password" required></label>' +
        '<button class="pri" type="submit">Sign in</button><button type="button" data-pair>Ask to be let in (approve on another screen)</button><div class="pm-gate-pair" hidden></div>') +
    '<div class="pm-gate-err" role="alert"></div></form></div>';
  const f = app.querySelector('form'), err = app.querySelector('.pm-gate-err');
  f.addEventListener('submit', async e => {
    e.preventDefault(); err.textContent = '';
    const pw = f.password?.value || '';
    try {
      if (setup) { if (pw !== f.again.value) throw new Error('The two passwords are not the same.'); await post('/auth/setup', { password: pw, claimCode: f.claimCode?.value || undefined }); }
      else await post('/auth/login', { password: pw });
      location.replace('/' + location.hash);
    } catch (x) { err.textContent = x.message; }
  });
  f.querySelector('[data-pair]')?.addEventListener('click', async () => {
    const box = f.querySelector('.pm-gate-pair'); box.hidden = false; box.textContent = 'Asking…';
    try {
      const r = await post('/auth/pair-request', { kind: 'window', name: phone ? 'Phone' : 'Browser' });
      box.innerHTML = 'Approve this on a signed-in screen. Code: <b>' + esc(r.match || '') + '</b>';
      const poll = async () => { try { const p = await post('/auth/pair-request/' + r.id + '/poll', { secret: r.secret }); if (p.status === 'approved') return location.replace('/'); if (p.status === 'denied' || p.status === 'expired') { box.textContent = 'That request was declined.'; return; } } catch (x) { box.textContent = x.message; return; } setTimeout(poll, 2000); };
      poll();
    } catch (x) { box.textContent = x.message; }
  });
  f.querySelector('input')?.focus();
}

// Premium r5: "Who's listening?" picker (user accounts). Picks a person, then a PIN pad or a password field.
function picker(users) {
  const app = document.getElementById('app'); document.title = PRODUCT.name;
  let sel = users.length === 1 ? users[0] : null, pin = '', usePw = false, busy = false;
  const draw = () => {
    const pw = sel && (sel.kind === 'password' || usePw);
    app.innerHTML = '<div class="pm-who"><img src="/premium/art/emblem.svg" alt=""><h1>Who’s listening?</h1><div class="pm-who-people">' +
      users.map(u => '<button type="button" class="who' + (sel && sel.id === u.id ? ' sel' : '') + '" data-u="' + u.id + '"><div class="uav ' + esc(u.color) + '">' + esc(u.initial) + '</div><b>' + esc(u.name) + '</b><small>' + (u.role === 'admin' ? 'Admin' : 'User') + '</small></button>').join('') + '</div>' +
      (sel ? '<form class="glass pm-who-card"><div class="t">' + (pw ? 'Enter ' + esc(sel.name) + '’s password' : 'Enter ' + esc(sel.name) + '’s PIN') + '</div>' +
        (pw ? '<input name="pw" type="password" autocomplete="current-password" required><button class="pri" type="submit">Sign in</button>'
          : '<div class="dots4">' + [0, 1, 2, 3].map(i => '<i' + (i < pin.length ? ' class="on"' : '') + '></i>').join('') + (pin.length > 4 ? '<b class="more">+' + (pin.length - 4) + '</b>' : '') + '</div><div class="pin">' + ['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(k => '<button type="button" data-k="' + k + '">' + k + '</button>').join('') + '<button type="button" class="t" data-k="c">Cancel</button><button type="button" data-k="0">0</button><button type="button" class="t" data-k="b" aria-label="Delete">⌫</button></div><button type="submit" class="pri pm-who-go"' + (pin.length < 4 ? ' disabled' : '') + '>Sign in</button>') +
        '<div class="pm-gate-err" role="alert"></div>' + (sel.kind === 'pin' ? '<a href="#" class="sm" data-pwmode>' + (usePw ? 'Use the PIN pad' : 'Use a password instead') + '</a>' : '') + '</form>' : '') + '</div>';
    app.querySelectorAll('[data-u]').forEach(b => b.onclick = () => { sel = users.find(u => u.id === +b.dataset.u); pin = ''; usePw = false; draw(); });
    const f = app.querySelector('form'); if (!f) return;
    const submit = async secret => {
      if (busy) return; busy = true; const err = f.querySelector('.pm-gate-err'); err.textContent = '';
      try { await post('/auth/user-login', { userId: sel.id, secret, device: phone ? 'Phone' : 'Browser' }); location.replace('/' + location.hash); }
      catch (x) { pin = ''; busy = false; draw(); app.querySelector('.pm-gate-err').textContent = x.message; }
    };
    f.onsubmit = e => { e.preventDefault(); submit(pw ? f.pw.value : pin); };
    f.querySelectorAll('[data-k]').forEach(b => b.onclick = () => { const k = b.dataset.k; if (k === 'c') { sel = users.length === 1 ? sel : null; pin = ''; } else if (k === 'b') pin = pin.slice(0, -1); else if (pin.length < 8) pin += k; draw(); });
    f.querySelector('[data-pwmode]')?.addEventListener('click', e => { e.preventDefault(); usePw = !usePw; draw(); });
    (f.pw || f.querySelector('.pm-who-go'))?.focus();
  };
  addEventListener('keydown', e => { const f = app.querySelector('.pm-who form'); if (!f || f.pw) return; if (/^\d$/.test(e.key) && pin.length < 8) { pin += e.key; draw(); } else if (e.key === 'Backspace') { pin = pin.slice(0, -1); draw(); } else if (e.key === 'Enter' && pin.length >= 4) f.requestSubmit(); });
  draw();
}

async function boot() {
  if (classic) { await import('/js/main.js'); return; }   // classic UI: TV and the jukebox kiosk only
  // HWMP-114: /?cal=CODE from the desktop Calibration QR code opens Premium's built-in phone calibration directly (no sign-in wall, no legacy calmic.html).
  const calCode = q.get('cal') || '';
  if (/^[A-Za-z0-9]{6}$/.test(calCode) || calCode === '1') { await premiumCss(); const { startLinkedCalibration } = await import('./cal5.js'); return startLinkedCalibration(document.getElementById('app'), calCode); }
  if (q.get('classic') === '1') { q.delete('classic'); history.replaceState(history.state, '', '/' + (q.toString() ? '?' + q : '') + location.hash); }
  let st = null; try { st = await (await fetch('/api/v1/auth/state', { credentials: 'same-origin' })).json(); } catch { /* server down */ }
  await premiumCss();
  if (st && st.authenticated && !st.setupRequired) { const { startPremium } = await import('./app.js'); return startPremium(document.getElementById('app')); }
  // Premium r5: accounts exist -> "Who's listening?" (the password page stays for first-run setup and when the server is down)
  if (st && !st.setupRequired) { try { const u = await (await fetch('/api/v1/users/picker', { credentials: 'same-origin' })).json(); if (Array.isArray(u) && u.length) return picker(u); } catch { /* older server: password page */ } }
  gate(st);
}
boot();
