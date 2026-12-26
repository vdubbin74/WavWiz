// WavWiz 0.3.0 §1 Jukebox (beta): Playback > Start Jukebox…, the host "Jukebox on" chip and the locked big screen (kiosk).
import { h, api, toast, dialog, ask } from './util.js';
import { isAdmin, canControl } from './ui.js';
import { loadTheme } from './theme.js';
import { blockedKey, isExitChord, guestApi, plural, selNo, upNextLine, EMPTY_LIBRARY_HOST, JUKEBOX_FIREWALL_HINT, SAME_WIFI_HINT } from './jukebox-core.js';
import { RETRO_SVG } from './jukebox-retro.js';
import { artBox, setArt, rowsSig, artFailed } from './jukebox-view.js';
import { Viz, setVizZone } from './viz.js';
import { artCv } from './art.js';
import { speakerPicker, initialPick } from './jbspeakers.js';   // 0.4.9 F76
import { showTvInfo } from './jbtv.js';   // 0.6.9 #26

let kiosk = null;
/** m:ss like the approved renders (1:46 / 4:12). */
const mss = ms => { const t = Math.max(0, Math.floor((ms || 0) / 1000)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
/** 0.4.0: the Jukebox's own queue (its own zone once speakers are picked, else the house queue) - the host's Skip / Remove must not touch the zone being controlled in the app. */
// Premium (Dec 16 2026): a Jukebox started on a normal zone (playZone, e.g. "g:3") plays there; else the classic Jukebox zone / house queue.
let jbPlay = null; const jbZone = () => jbPlay || (jbOwn ? 'jukebox' : 'default');
const JBQ = p => p + (p.includes('?') ? '&' : '?') + 'zoneId=' + jbZone();
let jbOwn = false; const jbZoneLoad = () => api('/jukebox/zone').then(z => { jbOwn = !!z.own; jbPlay = z.playZone || null; }).catch(() => {});
jbZoneLoad();
export const kioskOpen = () => !!kiosk;
/** 0.6.9 #18 (t1845): how long the logo is held to open the host PIN pad (the fill bar runs this long), and its tooltip. */
export const HOLD_MS = 1200;
export const EXIT_TIP = 'Host: press and hold to exit · Ctrl+Shift+J';
/** 0.6.9 #18: the big screen in another PC's browser - the app's address with ?jukebox=tv (sign in or pair once; it then opens the big screen). */
export const DISPLAY = (() => { try { return new URLSearchParams(location.search).get('jukebox') === 'tv'; } catch { return false; } })();
/** HWMP-98: ?jukebox=tv&preview=1 is the Premium Jukebox page's live Screen preview (an iframe): the kiosk shows even while the Jukebox is off and never offers fullscreen. */
export const PREVIEW = (() => { try { const q = new URLSearchParams(location.search); return q.get('jukebox') === 'tv' && q.get('preview') === '1'; } catch { return false; } })();
export const displayUrl = joinUrl => { try { return new URL(joinUrl).origin + '/?jukebox=tv'; } catch { return ''; } };
let displayLeft = false;   // the host left the display with the PIN (Switch to app): do not reopen it by itself

/** Playback > Start Jukebox… (admin only). A host PIN is required so the big screen can be left. */
export async function startJukebox(S) {
  if (!isAdmin(S)) { toast('Only an administrator can start Jukebox. Sign in as admin first.', true); return; }   // 0.3.3 G13
  let cfg; try { cfg = await api('/jukebox/config'); } catch (e) { toast(e.message, true); return; }
  const pin = h('input', { type: 'password', inputmode: 'numeric', maxlength: '8', placeholder: cfg.hasPin ? 'Keep the current PIN' : '4–8 digits', 'aria-label': 'Host PIN' });
  const full = h('input', { type: 'checkbox', checked: true });
  // 0.6.9 #19: the Jukebox zone's saved OFF / ON (off by default): off = its speakers stay silent while it runs; ticked here = saved on
  const zoneOn = h('input', { type: 'checkbox', checked: cfg.zoneOn === true, 'data-act': 'jb-zone-on' });
  // 0.4.9 F76: which speakers the Jukebox plays on - prefilled with the default speakers, changeable here, optionally saved as the default
  let zones = S.zones || [], jbz = S.jb; try { [zones, jbz] = await Promise.all([api('/zones'), api('/jukebox/zone')]); } catch { /* keep what we have */ }
  const spk = speakerPicker(zones, initialPick(cfg.defaultSpeakers, jbz?.deviceIds, zones), () => { warn.hidden = true; }, { label: 'Speakers for the Jukebox' });
  const saveDef = h('input', { type: 'checkbox', checked: cfg.defaultSpeakers == null, 'data-act': 'jb-savedef' });
  const warn = h('p', { class: 'err jbwarn76', role: 'alert', hidden: true }, 'Pick at least one speaker for the Jukebox to play on.');
  const body = h('div', null,
    h('p', null, 'Guests scan a QR code to add songs. The screen locks; only the host PIN gets out.'),
    cfg.libraryEmpty ? h('p', { class: 'err', role: 'status' }, EMPTY_LIBRARY_HOST) : null,
    h('p', { class: 'small' }, `${plural(cfg.perGuest, 'song')} per guest · vote to skip ${cfg.voteSkip ? 'on' : 'off'} · ${cfg.style === 'retro' ? 'Retro CD' : 'Modern'} style. Change these in Settings > Jukebox.`),
    h('div', { class: 'fld jbstart76' }, h('span', null, 'Speakers'), spk, h('label', { class: 'row small' }, saveDef, h('span', null, 'Save as default'))), warn,
    h('label', { class: 'row' }, zoneOn, h('span', null, 'Jukebox zone on (play guests’ songs on these speakers)')),
    h('label', { class: 'fld' }, h('span', null, 'Host PIN'), pin),
    h('label', { class: 'row' }, full, h('span', null, 'Open the locked big screen on this PC')));
  const d = dialog('Start Jukebox', body, [
    // 0.3.3 G13: dialog() takes { text, onclick, cls, keep } - the old [label, fn, cls] arrays rendered blank, dead buttons
    { text: 'Cancel' },
    { text: 'Start Jukebox', cls: 'primary', keep: true, onclick: async () => {
      const p = pin.value.trim();
      if (!cfg.hasPin && !/^\d{4,8}$/.test(p)) { toast('Pick a host PIN (4–8 digits) first.', true); pin.focus(); return; }
      const ids = spk.value(); if (!ids.length) { warn.hidden = false; spk.querySelector('input')?.focus(); return; }
      try {
        if (saveDef.checked) await api('/jukebox/config', { method: 'PUT', body: { defaultSpeakers: ids } });
        if (zoneOn.checked !== (cfg.zoneOn === true)) await api('/jukebox/config', { method: 'PUT', body: { zoneOn: zoneOn.checked } });
        if (p) { if (!/^\d{4,8}$/.test(p)) { toast('The PIN is 4–8 digits.', true); return; } await api('/jukebox/config', { method: 'PUT', body: { pin: p } }); }
        const t = loadTheme(); await api('/jukebox/start', { method: 'POST', body: { deviceIds: ids, theme: { accent: t.accent, accent2: t.accent2, hl: t.hl, bg: t.bg, ink: t.ink } } });
        d.close(); if (full.checked) openKiosk(S);
      } catch (e) { toast(e.message, true); }
    } },
  ]);
}

/** Host top bar chip: "Jukebox on" + quick controls + Stop. */
export function jukeboxChip(S, st) {
  jbRunning = !!st?.running;
  try { window.chrome?.webview?.postMessage({ cmd: 'jukebox', running: jbRunning }); } catch { /* not the Player */ }   // 0.3.5 J15: tray Start / Stop
  let c = document.getElementById('jbchip');
  if (DISPLAY && !PREVIEW && !st?.running && !kiosk) document.documentElement.classList.remove('jb-prehide');   // HWMP-121: Jukebox off: the big screen shows the classic page, as before
  if (!st?.running) { c?.remove(); if (kiosk && !PREVIEW) closeKiosk(); if (PREVIEW && !kiosk) openKiosk(S); paintReturn(S); return; }   // HWMP-98: the preview shows the idle kiosk while the Jukebox is off
  if (!c) { c = h('button', { id: 'jbchip', class: 'chip jbchip', type: 'button', onclick: () => hostControls(S) }); (document.querySelector('.topbar .grow') || document.body).after(c); }
  // 0.6.9 #26 (t1876): icon + label spans - on a phone header only the ♫ shows (the label stays for screen readers / the tooltip), so it never wraps
  const lbl = st.locked ? 'Jukebox on · locked' : 'Jukebox on';
  if (c.dataset.lbl !== lbl) { c.dataset.lbl = lbl; c.replaceChildren(h('span', { class: 'jbc-ic', 'aria-hidden': 'true' }, '♫'), h('span', { class: 'jbc-t' }, ' ' + lbl)); c.setAttribute('aria-label', lbl + ' - Jukebox controls'); c.title = lbl + ' - Jukebox controls'; }
  paintReturn(S);
  if ((DISPLAY && st?.running || PREVIEW) && !kiosk && !displayLeft) openKiosk(S);   // HWMP-98: the preview shows the kiosk even while the Jukebox is off. 0.6.9 #18: ?jukebox=tv shows the big screen whenever the Jukebox runs
}
/** 0.3.5 J9 #13: Jukebox host controls are a small panel that drops down from the "Jukebox on" chip (no window). Ban guest and Stop Jukebox keep their confirms. */
async function hostControls(S) {
  const old = document.querySelector('.jbpanel'); if (old) { old._close(); return; }
  const chip = document.getElementById('jbchip'); const ctl = canControl(S);
  const panel = h('div', { class: 'jbpanel mpanel', role: 'group', 'aria-label': 'Jukebox' });
  const out = ev => { if (!panel.contains(ev.target) && !chip?.contains(ev.target) && !ev.target.closest?.('dialog')) close(); }, esc = ev => { if (ev.key === 'Escape' && !document.querySelector('dialog[open]')) close(); };
  function close() { panel.remove(); document.removeEventListener('pointerdown', out, true); document.removeEventListener('keydown', esc, true); }
  panel._close = close;
  let dispUrl = ''; try { dispUrl = displayUrl((await api('/jukebox/join')).url); } catch { /* not running */ }
  async function draw() {
    let b; try { b = await api('/jukebox/board'); } catch (e) { toast(e.message, true); close(); return; }
    const act = async (fn) => { try { await fn(); } catch (e) { toast(e.message, true); } draw(); };
    const rows = b.next.map(x => h('div', { class: 'row jbhost' }, h('span', { class: 'grow ell' }, x.title, x.by ? h('small', { class: 'jb-by' }, ' · ' + x.by) : null, x.filler ? h('small', { class: 'dim' }, ' · filler') : null),
      h('button', { class: 'btn sm', disabled: !ctl, onclick: () => act(() => api(JBQ('/queue/move'), { method: 'POST', body: { from: x.index, to: b.next[0].index } })) }, 'Pin next'),
      h('button', { class: 'btn sm', disabled: !ctl, onclick: () => act(() => api(JBQ(`/queue/${x.index}`), { method: 'DELETE' })) }, 'Remove'),
      x.guest ? h('button', { class: 'btn sm danger', disabled: !ctl, onclick: async () => { if (await ask('Ban this guest', `Stop requests from ${x.by || 'this guest'}?`, { ok: 'Ban', danger: true })) act(async () => { await api('/jukebox/ban', { method: 'POST', body: { guest: x.guest } }); toast('Banned.'); }); } }, 'Ban guest') : null));
    panel.replaceChildren(
      h('div', { class: 'row' }, h('b', { class: 'grow' }, 'Jukebox'), h('button', { type: 'button', class: 'btn sm ghost ww-close', 'aria-label': 'Close', onclick: close }, '✕')),
      h('div', { class: 'row wrap' },
        h('button', { class: 'btn sm', disabled: !ctl, onclick: () => act(() => api('/jukebox/lock', { method: 'POST', body: { locked: !b.locked } })) }, b.locked ? 'Unlock queue' : 'Lock queue'),
        // 0.6.9 J3: the song limit follows each phone's network address too (clearing the browser no longer resets it); this frees everyone again
        h('button', { class: 'btn sm', disabled: !ctl, 'data-act': 'jb-reset-guests', title: 'Lift bans and give every guest their full song allowance again', onclick: async () => { if (await ask('Reset guests', 'Every guest gets their full song allowance again and bans are lifted. Songs already queued stay.', { ok: 'Reset' })) act(async () => { await api('/jukebox/guests/reset', { method: 'POST' }); toast('Guests reset.'); }); } }, 'Reset guests'),
        h('button', { class: 'btn sm', onclick: () => { close(); openKiosk(S); } }, 'Open big screen'),
        h('button', { class: 'btn sm', type: 'button', 'data-act': 'jb-tv-info', title: 'The view-only TV address (it used to sit in the title bar)', onclick: () => { close(); showTvInfo(); } }, 'Show on a TV…'), h('span', { class: 'grow' }),   // 0.6.9 #26
        h('button', { class: 'btn sm danger', onclick: async () => { if (!(await ask('Stop Jukebox', 'Guests can no longer add songs. The music keeps playing.', { ok: 'Stop', danger: true }))) return; try { await stopWithPin(S); close(); toast('Jukebox stopped.'); } catch (e) { toast(e.message, true); } } }, 'Stop Jukebox')),
      // 0.6.9 #18 (t1845): the same big screen in another PC's browser (that browser signs in or pairs once; no host controls without them)
      dispUrl ? h('div', { class: 'jbother' }, h('div', { class: 'dlbl' }, 'OPEN ON ANOTHER SCREEN'),
        h('div', { class: 'row' }, h('code', { class: 'grow ell jbother-u', title: dispUrl }, dispUrl.replace(/^https?:\/\//, '')),
          h('button', { class: 'btn sm', type: 'button', 'data-act': 'jb-copy-display', onclick: async () => { try { await navigator.clipboard.writeText(dispUrl); toast('Address copied'); } catch { toast(dispUrl); } } }, 'Copy')),
        h('p', { class: 'small dim' }, 'Open it in a web browser on another PC or TV. It asks to sign in or pair the first time, then shows this big screen. The host PIN leaves it.')) : null,
      h('div', { class: 'dlbl' }, 'UP NEXT'), rows.length ? h('div', { class: 'jbrows' }, rows) : h('p', { class: 'small dim' }, 'Nothing queued yet.'));
  }
  document.body.append(panel);
  const r = chip?.getBoundingClientRect?.(), z = Number(getComputedStyle(document.documentElement).getPropertyValue('--z')) || 1;
  panel.style.top = ((r ? r.bottom : 50) / z + 6) + 'px'; panel.style.left = Math.max(8, Math.min((r ? r.left : 100) / z, innerWidth / z - 440)) + 'px';
  await draw();
  setTimeout(() => { document.addEventListener('pointerdown', out, true); document.addEventListener('keydown', esc, true); }, 0);
}
let jbRunning = false;
export const jukeboxRunning = () => jbRunning;
/** 0.3.5 J15: tray "Stop Jukebox..." - the usual confirm, then stop (admin; others are told to sign in). */
export async function askStopJukebox(S) {
  if (!isAdmin(S)) { toast('Only an administrator can stop Jukebox from here. Use the host PIN on the big screen, or sign in as admin.', true); return; }
  if (!(await ask('Stop Jukebox', 'Guests can no longer add songs. The music keeps playing.', { ok: 'Stop', danger: true, anchor: () => { const c = document.querySelector('#jbchip'); return c && c.offsetParent ? c : undefined; } }))) return;   // t2035u: tray / menu - next to the Jukebox chip, else the usual rule
  try { await stopWithPin(S); toast('Jukebox stopped.'); } catch (e) { toast(e.message, true); }
}
async function stopWithPin(S, pin) { await api('/jukebox/stop', { method: 'POST', body: { pin: pin || '' } }); }

/** The PIN pad. Resolves the PIN typed, or null on Cancel. */
function pinPad(host) {
  return new Promise(res => {
    let v = '';
    const dots = h('div', { class: 'jb-dots', 'aria-live': 'polite' });
    const paint = () => dots.replaceChildren(...[0, 1, 2, 3].map(i => h('i', { class: i < v.length ? 'on' : '' })));
    const done = r => { wrap.remove(); res(r); };
    const key = k => h('button', { class: 'btn', type: 'button', onclick: () => { if (v.length < 8) v += k; paint(); if (v.length >= 4) ok.disabled = false; } }, k);
    const ok = h('button', { class: 'btn primary', type: 'button', disabled: true, onclick: () => done(v) }, 'OK');
    const pad = h('div', { class: 'jb-pin', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Enter host PIN to exit Jukebox' }, h('b', null, 'Enter host PIN to exit Jukebox'), dots,
      h('div', { class: 'jb-keys' }, ...'123456789'.split('').map(key), h('button', { class: 'btn', type: 'button', onclick: () => done(null) }, 'Cancel'), key('0'), h('button', { class: 'btn', type: 'button', 'aria-label': 'Delete', onclick: () => { v = v.slice(0, -1); paint(); ok.disabled = v.length < 4; } }, '⌫')),
      h('div', { class: 'row', style: 'justify-content:center;margin-top:10px' }, ok));
    pad._key = e => { if (/^\d$/.test(e.key)) { if (v.length < 8) v += e.key; paint(); ok.disabled = v.length < 4; } else if (e.key === 'Backspace') { v = v.slice(0, -1); paint(); ok.disabled = v.length < 4; } else if (e.key === 'Enter' && v.length >= 4) done(v); };
    const wrap = h('div', { class: 'jb-dlg' }, pad); paint(); host.append(wrap); wrap._pad = pad;
  });
}

/** 0.4.9 F76: after the PIN - "Switch to app" (the Jukebox keeps running) or "Exit Jukebox" (stops it). Resolves 'app' | 'stop' | null (Cancel). */
function exitChoice(host) {
  return new Promise(res => {
    const done = r => { wrap.remove(); res(r); };
    const pad = h('div', { class: 'jb-pin jb-exit76', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Leave the Jukebox screen' }, h('b', null, 'Leave the Jukebox screen'),
      h('p', { class: 'small' }, 'Switch to the app and the Jukebox keeps running: guests can still add songs and the music plays on.'),
      h('div', { class: 'jb-exit76-b' },
        h('button', { class: 'btn primary', type: 'button', 'data-act': 'jb-switch', onclick: () => done('app') }, 'Switch to app'),
        h('button', { class: 'btn danger', type: 'button', 'data-act': 'jb-exit', onclick: () => done('stop') }, 'Exit Jukebox'),
        h('button', { class: 'btn', type: 'button', onclick: () => done(null) }, 'Cancel')));
    pad._key = e => { if (e.key === 'Escape') done(null); };
    const wrap = h('div', { class: 'jb-dlg' }, pad); host.append(wrap); wrap._pad = pad; pad.querySelector('button')?.focus();
  });
}
/** 0.4.9 F76: while the Jukebox runs and its screen is closed, an accent "Return to Jukebox" button in the header (admins; no PIN - already in the app). */
let retS = null;
export function paintReturn(S = retS) {
  retS = S || retS; let b = document.getElementById('jbreturn');
  const show = jbRunning && !kiosk && retS && isAdmin(retS);
  if (!show) { b?.remove(); return; }
  if (!b) { b = h('button', { id: 'jbreturn', class: 'btn primary jbreturn76', type: 'button', title: 'Back to the Jukebox screen (it is still running)', onclick: () => openKiosk(retS), 'aria-label': 'Return to Jukebox' }, h('span', { class: 'jbr-ic', 'aria-hidden': 'true' }, '♫'), h('span', { class: 'jbr-t' }, ' Return to Jukebox')); const chip = document.getElementById('jbchip'); (chip || document.querySelector('.topbar .grow') || document.body).after(b); }   // 0.6.9 #26: icon-only on a phone header
}
export function openKiosk(S) {
  if (kiosk) return;
  const root = h('div', { class: 'jb', role: 'application', 'aria-label': 'WavWiz Jukebox' });
  const bg = h('div', { class: 'jb-bg', 'aria-hidden': 'true' });
  let code = null, board = null, viz = null, iv = 0, pinOpen = false, picks = [], picksAt = 0, joinUrl = '';
  const block = e => {
    const pad = root.querySelector('.jb-dlg')?._pad;
    if (isExitChord(e)) { e.preventDefault(); askExit(); return; }
    if (pad) { pad._key(e); if (e.key === 'Escape') e.preventDefault(); return; }
    if (blockedKey(e)) { e.preventDefault(); e.stopImmediatePropagation(); }
  };
  const noMenu = e => e.preventDefault();
  async function askExit() {
    if (pinOpen) return; pinOpen = true;
    const pin = await pinPad(root); pinOpen = false; if (pin == null) return;
    try { await api('/jukebox/unlock', { method: 'POST', body: { pin } }); } catch { toast('That PIN isn’t right.', true); return; }
    // 0.4.9 F76: two ways out - back to the app with the Jukebox still running (queue, guest adds, playback go on), or stop it
    const how = await exitChoice(root); if (!how) return;
    if (how === 'stop') { try { await stopWithPin(S, pin); toast('Jukebox stopped.'); } catch (e) { toast(e.message, true); return; } }
    if (how === 'app') displayLeft = true;
    closeKiosk(); if (how === 'app') toast('The Jukebox keeps running. Use Return to Jukebox to go back.');
  }
  // 0.6.9 #18 (t1845): the way out is shown, quietly: a line under the logo ("Hold logo to exit", plus "· Ctrl+Shift+J" only where there is a
  // mouse / keyboard - CSS any-pointer:fine), a native tooltip, and a fill bar that runs along the logo while it is held, so the host sees it working.
  const logo = h('button', { class: 'jb-logo', type: 'button', title: EXIT_TIP, 'aria-label': 'Host: press and hold to exit, or press Ctrl+Shift+J' },
    h('b', null, h('span', { class: 'wm-wav' }, 'Wav'), h('span', { class: 'wm-wiz' }, 'Wiz')), h('br'),
    h('span', { class: 'jb-hint' }, h('span', { class: 'jb-hint-m' }, 'Hold logo to exit'), h('span', { class: 'jb-hint-r' }, 'Hold here to exit'), h('span', { class: 'jb-kbd' }, ' · Ctrl+Shift+J')));
  let lp = 0; const unhold = () => { clearTimeout(lp); logo.classList.remove('holding'); };
  logo.addEventListener('pointerdown', () => { unhold(); void logo.offsetWidth; logo.classList.add('holding'); lp = setTimeout(() => { unhold(); askExit(); }, HOLD_MS); });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(t => logo.addEventListener(t, unhold));
  // 0.6.9 #17 (t1843): no song search button on the big screen - a TV has no mouse and the screen would only get its own 3 picks; guests add from
  // their phones with the QR code ("Scan to add a song"). Host controls (hold the logo, the host panel) are unchanged.
  const qrSrc = () => '/api/v1/jukebox/qr.svg?t=' + encodeURIComponent(code || '');
  const wifiQrSrc = cv => '/api/v1/jukebox/wifi-qr.svg?t=' + encodeURIComponent(String(cv ?? ''));
  const joinWifiLabel = name => { name = (name || '').trim(); return name ? 'Join Wi-Fi: ' + name : ''; };
  // 0.6.9 J1: covers come from the Jukebox art endpoint (a song with no picture of its own gets its album's cover); no picture = the tidy
  // placeholder (artBox), never a broken-image icon. The build's art version keeps them in the browser cache.
  const jbArt = (id, size) => (id ? `/api/v1/jukebox/art/${id}?size=${size}${artCv() ? '&cv=' + encodeURIComponent(artCv()) : ''}` : '');
  // 0.6.9 #28 (t1878): a Remote library song's cover comes through the guest Remote route the board names (`art`), with this session's code
  const kArt = (x, size) => x?.trackId ? jbArt(x.trackId, size) : x?.art && code ? `${x.art}?size=${size}&j=${encodeURIComponent(code)}` : '';
  const thumb = x => artBox(kArt(x, 128), 'jb-th');

  // ---- Modern (bug fixes only): cover, now playing, progress, requester | Up next with art, QR ----
  // 0.6.9 J2: the frame is built ONCE and each second only its text / progress changes. The Up next rows are rebuilt only when the songs
  // change (rowsSig), so a row's cover <img> is never re-created and a song with no picture never flashes its placeholder every tick.
  const mod = h('div', { class: 'jbm' });
  let cover = artBox('', 'jb-cover');
  const disc = h('div', { class: 'jb-disc' }, cover);
  const mTitle = h('h1', { class: 'jb-title' }), mArtist = h('div', { class: 'jb-artist' }), mProg = h('div', { class: 'jb-prog' }, h('i'), h('b'));
  const mPos = h('small', { class: 'jb-dim' }), mDur = h('small', { class: 'jb-dim' }), mBy = h('div', { class: 'jb-by' });
  const left = h('div', { class: 'jb-left' }, disc, h('span', { class: 'jb-kick' }, 'NOW PLAYING'), mTitle, mArtist, mProg,
    h('div', { class: 'row jb-times' }, mPos, h('span', { class: 'grow' }), mDur), mBy);
  const nextBox = h('div', { class: 'jb-next' }), jUrl = h('code', { class: 'jb-url' }), jQr = h('img', { class: 'jb-qr', alt: 'QR code to join the Jukebox' });
  const jWifi = h('b', { class: 'jb-wifi', hidden: true }), jWifiQr = h('img', { class: 'jb-wifiqr', alt: 'QR code to join the Wi-Fi', hidden: true });
  const wifiBadge = h('div', { class: 'jb-wificorner', hidden: true }, jWifi, jWifiQr);   // HWMP-133: inside the bottom-right join row, left of the song QR
  const right = h('div', { class: 'jb-right' }, nextBox,
    h('div', { class: 'jb-join' }, h('div', { class: 'jb-jtxt' }, h('b', null, 'Add music')), wifiBadge, jQr));   // HWMP-133 (Trevor): small Join Wi-Fi QR badge sits just left of the big song QR, bottom-aligned; the troubleshooting lines under the URL are gone   // HWMP-158 layout 3 (Trevor, Dec 23 2026): the text reads "Add music" and sits under the song QR; the jukebox.html address (jUrl) is no longer shown on Modern
  const chips = h('div', { class: 'jb-chips' });
  let nextSig = null;
  mod.append(left, right);
  function drawModern(b) {
    cover = setArt(cover, kArt(b.now, 512));
    const pos = b.now ? b.now.positionMs : 0, dur = b.now?.durationMs || 0, pct = dur ? Math.min(100, pos / dur * 100) : 0;
    const txt = (e, t) => { if (e.textContent !== t) e.textContent = t; };
    txt(mTitle, b.now?.title || 'Add the first song'); txt(mArtist, b.now?.artist || ''); mProg.style.setProperty('--p', pct + '%');
    txt(mPos, mss(pos)); txt(mDur, mss(dur)); txt(mBy, b.now?.by ? `Requested by ${b.now.by}` : ''); mBy.hidden = !b.now?.by;
    const rows = b.next.slice(0, 5), sig = rowsSig(rows, upNextLine(b.next));
    if (sig !== nextSig) {
      nextSig = sig;
      nextBox.replaceChildren(h('h2', null, h('span', null, 'UP NEXT'), h('span', { class: 'jb-nmeta' }, upNextLine(b.next))),
        ...(rows.length ? rows.map((x, i) => h('div', { class: 'jb-nrow' }, h('span', { class: 'n' }, String(i + 1)), thumb(x), h('div', { class: 'jb-t' }, h('b', null, x.title), h('small', null, x.artist, x.by ? h('span', { class: 'by' }, ' · ' + x.by) : null))))
          : [h('p', { class: 'jb-dim' }, b.libraryEmpty ? EMPTY_LIBRARY_HOST : 'Nothing queued yet. Scan the code to add a song.')]));
    }
    txt(jUrl, joinUrl); if (jQr.getAttribute('src') !== qrSrc()) jQr.src = qrSrc();
    if (PREVIEW) jQr.onerror = () => jQr.classList.add('jb-qr-none');   // HWMP-98: no broken-image icon in the preview while the Jukebox is off
    if (b.cardTransparency != null) mod.style.setProperty('--jb-card-a', (100 - b.cardTransparency) + '%');   // Premium 0.1.4: the Up next card's see-through amount, set in Premium > Jukebox
    txt(jWifi, 'Join WiFi'); jWifi.hidden = false;   // HWMP-158 (Trevor, Dec 23 2026): the Modern badge label is just "Join WiFi", no network name; Retro keeps joinWifiLabel
    if (b.hasWifiQr) { const wsrc = wifiQrSrc(b.wifiQrCv); if (jWifiQr.getAttribute('src') !== wsrc) jWifiQr.src = wsrc; jWifiQr.hidden = false; }
    else { jWifiQr.removeAttribute('src'); jWifiQr.hidden = true; }
    wifiBadge.hidden = !b.hasWifiQr;
  }

  // ---- 0.3.4 H4 Retro CD: rebuilt to the approved render (980 x 551 design stage, scaled to the screen) ----
  const ret = h('div', { class: 'jbr' });
  ret.innerHTML = RETRO_SVG + `<div class="jbr-disc"><img alt=""><i class="jbr-sheen"></i><i class="jbr-hub"></i><i class="jbr-spindle"></i></div>
    <span class="jbr-badge l"></span><span class="jbr-badge r"></span>
    <div class="jbr-plac"><span class="jbr-kick">NOW&nbsp;&nbsp;PLAYING</span><span class="jbr-vfd"></span><div class="jbr-line"><b class="jbr-title"></b><span class="jbr-artist"></span></div><span class="jbr-by"></span></div>
    <div class="jbr-rack"><span class="jbr-h a">UP NEXT</span><span class="jbr-h b">MORE TO PICK</span><div class="jbr-col a"></div><div class="jbr-col b"></div></div>
    <div class="jbr-qr"><span class="jbr-joinwifi" hidden></span><span class="jbr-scan">Scan to pick<br>a song</span><img class="jbr-songqr" alt="QR code to join the Jukebox"><small></small></div>
    <div class="jbr-wifiqr" hidden><span class="jbr-wlbl">Join Wi-Fi</span><img alt="QR code to join the Wi-Fi"></div>`;
  const q = sel => ret.querySelector(sel);
  const strip = (cls, codeTxt, kids) => h('div', { class: 'jbr-strip ' + cls }, h('span', { class: 'jbr-code' }, codeTxt), h('span', { class: 'jbr-st' }, kids));
  async function loadPicks() { if (!code || Date.now() - picksAt < 45000) return; picksAt = Date.now(); try { picks = await guestApi(code)('/picks?n=5'); } catch { /* keep the old ones */ } }
  function drawRetro(b) {
    const n = b.now, img = q('.jbr-disc img');
    // 0.6.9 J1: Jukebox art endpoint (album cover fallback); a song with no picture hides the <img> (the disc face shows) and is not asked for again
    const u = kArt(n, 512);
    if (u && !artFailed.has(u)) { if (img.getAttribute('src') !== u) { img.hidden = true; img.onload = () => { if (img.naturalWidth) img.hidden = false; else artFailed.add(u); }; img.onerror = () => { artFailed.add(u); img.hidden = true; }; img.src = u; } } else { img.removeAttribute('src'); img.hidden = true; }
    q('.jbr-badge.l').textContent = `${plural(b.perGuest, 'pick')} per guest`;
    q('.jbr-badge.r').textContent = b.locked ? 'Requests paused' : `Vote to skip: ${b.voteSkip ? 'on' : 'off'}`;
    q('.jbr-title').textContent = n?.title || 'Add the first song'; q('.jbr-artist').textContent = n?.artist || '';
    q('.jbr-vfd').textContent = n ? `SEL ${selNo(n.trackId)} ${mss(n.positionMs)}/${mss(n.durationMs || 0)}` : 'SEL --- -:--/-:--';
    q('.jbr-by').textContent = n?.by ? `Requested by ${n.by}` : '';
    q('.jbr-col.a').replaceChildren(...[0, 1, 2, 3, 4].map(i => { const x = b.next[i]; return strip(x ? '' : 'empty', 'A' + (i + 1), x ? [h('span', { class: 'jbr-tt' }, x.title), x.by ? h('span', { class: 'jbr-who' }, ' · ' + x.by) : null] : ''); }));
    const more = picks.filter(p => !b.next.some(x => x.trackId === p.id)).slice(0, 5);
    q('.jbr-col.b').replaceChildren(...[0, 1, 2, 3, 4].map(i => { const p = more[i]; return strip('dim', 'B' + (i + 1), p ? `${p.title} · ${p.artist}` : ''); }));
    const qi = q('.jbr-songqr'); if (qi.getAttribute('src') !== qrSrc()) qi.src = qrSrc(); if (PREVIEW) qi.onerror = () => qi.classList.add('jb-qr-none'); q('.jbr-qr small').textContent = joinUrl ? joinUrl + ' · ' + SAME_WIFI_HINT : SAME_WIFI_HINT;
    const wifi = joinWifiLabel(b.wifiName), wlab = q('.jbr-joinwifi');
    // HWMP-132: the Wi-Fi name goes on the small corner Wi-Fi QR, not on top of the main "Scan to pick a song" card
    wlab.textContent = ''; wlab.hidden = true; q('.jbr-qr').classList.remove('has-name');
    const rl = q('.jbr-wifiqr .jbr-wlbl'); if (rl) rl.textContent = wifi || 'Join Wi-Fi';
    const wbox = q('.jbr-wifiqr'), wi = q('.jbr-wifiqr img');
    if (b.hasWifiQr) { const wsrc = wifiQrSrc(b.wifiQrCv); if (wi.getAttribute('src') !== wsrc) wi.src = wsrc; wbox.hidden = false; }
    else { wi.removeAttribute('src'); wbox.hidden = true; }
  }
  // 0.3.5 J14: both styles are fixed 16:9 stages scaled to the screen. The page zoom (Display size) is taken out first, so a TV or PC at any
  // size, resolution or pixel ratio gets a stage that fills it (Retro 980 x 551, Modern 1920 x 1080).
  function fit() { const f = root.clientWidth > 0 ? stageFit(root.clientWidth, root.clientHeight) : stageFit(innerWidth, innerHeight, Number(getComputedStyle(document.documentElement).getPropertyValue('--z')) || 1);   // the stage's own CSS px: right whatever the zoom support
    root.style.setProperty('--k', String(f.retro)); root.style.setProperty('--k2', String(f.modern)); root.style.setProperty('--kd', String(Math.max(1, f.modern))); }
  function draw() {
    const b = board; if (!b) return;
    const isRetro = b.style === 'retro';
    root.classList.toggle('retro', isRetro); root.classList.toggle('modern', !isRetro); root.classList.toggle('paused', b.now?.state !== 'playing');
    root.style.setProperty('--beat', String((b.beat ?? 50) / 100));
    const cs = [b.perGuest, b.voteSkip, b.locked].join('|');
    if (chips.dataset.sig !== cs) { chips.dataset.sig = cs; chips.replaceChildren(h('span', { class: 'jb-chip' }, `${plural(b.perGuest, 'song')} per guest`), h('span', { class: 'jb-chip' }, `Vote to skip: ${b.voteSkip ? 'on' : 'off'}`), b.locked ? h('span', { class: 'jb-chip' }, 'Requests paused') : null); }
    if (isRetro) { loadPicks().then(() => board === b && drawRetro(b)); drawRetro(b); } else drawModern(b);
  }
  async function refresh() { try { const [st, b] = await Promise.all([api('/jukebox'), api('/jukebox/board'), jbZoneLoad()]); if (!st.running && !PREVIEW) { closeKiosk(); return; }   // HWMP-98: the preview keeps the (idle) kiosk on screen
    code = st.code; board = b; draw(); } catch { /* keep the last picture */ } }
  // HWMP-132 (Trevor: "make the join WiFi and the WiFi qr code smaller and more off in the corner"): a quiet corner badge, Modern only (Retro has its own corner box)
  const stage = h('div', { class: 'jb-stage' }, mod, logo, chips);   // 0.3.5 J14
  root.append(bg, stage, ret);
  document.body.append(root); document.body.classList.add('jb-kiosk'); document.documentElement.classList.remove('jb-prehide');
  fit(); addEventListener('resize', fit);
  api('/jukebox/join').then(j => { joinUrl = j.url.replace(/^https?:\/\//, '').replace(/\?.*$/, ''); draw(); }).catch(() => {});
  document.addEventListener('keydown', block, true); document.addEventListener('contextmenu', noMenu, true);
  // 0.6.9 #18 (t1845): in a plain browser fullscreen needs a click or key press first (a page opened at ?jukebox=tv has none), and Esc - held,
  // once the keyboard lock is on - leaves it. Then a "Go fullscreen" button shows (big the first time, a small corner one after) instead of a
  // half-broken screen; the big screen itself keeps running. Not in the WavWiz Player window, which owns its own fullscreen.
  const player = !!window.chrome?.webview;
  let wasFull = false;
  const fsBtn = h('button', { class: 'jb-fs', type: 'button', hidden: true, 'data-act': 'jb-fullscreen', onclick: () => goFull() }, h('span', { 'aria-hidden': 'true' }, '⛶ '), h('span', { class: 'jb-fs-l' }, 'Go fullscreen'));
  function goFull() {
    try { const r = document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }); r?.then?.(() => { try { navigator.keyboard?.lock?.(['Escape', 'Tab', 'AltLeft', 'MetaLeft', 'F11'])?.catch?.(() => {}); } catch { /* not supported */ } }, () => paintFs()); } catch { paintFs(); }
  }
  function paintFs() {
    const full = !!document.fullscreenElement; if (full) wasFull = true;
    fsBtn.hidden = full || player || PREVIEW || !document.fullscreenEnabled;   // HWMP-98: no fullscreen button in the preview
    fsBtn.classList.toggle('again', wasFull);
    fsBtn.lastChild.textContent = wasFull ? 'Fullscreen' : 'Go fullscreen';
  }
  root.append(fsBtn); document.addEventListener('fullscreenchange', paintFs);
  if (!PREVIEW) goFull(); try { navigator.keyboard?.lock?.(['Escape', 'Tab', 'AltLeft', 'MetaLeft', 'F11'])?.catch?.(() => {}); } catch { /* not supported */ }
  setTimeout(() => { paintFs(); if (!fsBtn.hidden) fsBtn.focus(); }, 700);   // a TV remote's OK key presses it
  // 0.6.9 J5: the background visualizer shows the JUKEBOX's music. It used to follow the zone this PC controls in the app (say Basement), which
  // is quiet while the Jukebox plays in its own zone, so it sat in its idle picture: an empty bar grid with one lit row across the middle.
  // crisp: sized in real screen pixels under Display size (html zoom), so the picture is never a stretched low-resolution copy.
  setVizZone(jbPlay || (jbOwn ? 'jukebox' : 'default')); jbZoneLoad().then(() => { if (kiosk) setVizZone(jbPlay || (jbOwn ? 'jukebox' : 'default')); });
  try { viz = new Viz(bg, { preview: false, crisp: true }); requestAnimationFrame(() => viz?.start?.()); } catch { viz = null; }
  window.dispatchEvent(new CustomEvent('wavwiz:kiosk', { detail: true })); retS = S;
  refresh(); iv = setInterval(refresh, 1000);
  kiosk = { root, refresh, close: () => { clearInterval(iv); removeEventListener('resize', fit); viz?.destroy?.(); setVizZone(undefined); document.removeEventListener('keydown', block, true); document.removeEventListener('contextmenu', noMenu, true); document.removeEventListener('fullscreenchange', paintFs); root.remove(); document.body.classList.remove('jb-kiosk'); if (!PREVIEW) document.documentElement.classList.remove('jb-prehide'); try { navigator.keyboard?.unlock?.(); } catch { /* ignore */ } if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {}); window.dispatchEvent(new CustomEvent('wavwiz:kiosk', { detail: false })); } };
  paintReturn(S);   // F76: after kiosk is set, so the header's Return to Jukebox goes away
}
/** 0.3.5 J14: scale factors for the two stages from the window size in device px and the page zoom (pure). */
export function stageFit(w, hgt, z = 1) { const W = w / (z || 1), H = hgt / (z || 1); return { retro: Math.min(W / 980, H / 551), modern: Math.min(W / 1920, H / 1080) }; }
export function closeKiosk() { const k = kiosk; kiosk = null; k?.close(); paintReturn(); }
