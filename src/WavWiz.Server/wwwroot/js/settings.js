import { wsel } from './wwselect.js';
import { isWindowsServer, isLinuxServer } from './serveros.js';
import { h, api, toast, dialog, ask, chipIntoView } from './util.js';
import { confirmNear } from './popover.js';   // 0.7.1 t2035u
import { loadPlAsk, savePlAsk } from './plsave.js';
import { adminOnly, ADMIN_HINT } from './ui.js';
import { jbFlushAll } from './jbcfg.js';
import { appResetFor, savedMark, learn, adminTag, resetBar, settingsSearch, ROLE_NAMES, jukeboxPane, backupCard, calibrationExtras } from './settingsui.js';
import { networkCard, diagnosticsView } from './diag.js';
import { pulse, pulseSel } from './motion.js';
import { awayPanel } from './remote.js';   // 0.7.1 t2073
import { aboutBody } from './about.js';
import { appearancePane } from './appearance.js';
import { npPreview, npStyleThumb } from './nppreview.js';
import { loadLibPrefs, saveLibPrefs, resetLibView, TILE_SIZES, DEF_SORTS } from './libsort.js';
import { setArtCv } from './art.js';   // 0.4.4 F24
import { airplayOutCard } from './airplayout.js';   // 0.5.0 stage 10 (WIP)
import { changePhoneRole } from './room.js';   // F100
import { isPhoneUa } from './phonejoin.js';
import { canPickNative, pickFolder } from './folderpick.js';   // 0.6.9 #6
import { phoneRole } from './calmic-core.js';
import { historyCard, lastFmCard } from './history.js';
import { inputsCard } from './inputs.js';   // 0.7.2 audio inputs
import { announceSettingsRow, announceLevelRow } from './announce.js';   // 0.7.2 Announce: the chime switch
import { trustedLabel, SECURE_QR, SECURE_SETUP_PATH } from './securestep.js';   // F274

// 0.2.1 F8: four tabs - Appearance, Devices, Library, Network. The About tab is gone (Help > About); the Status card moved to Help > Diagnostics.
// 0.3.0 §7: General (Backup) · Appearance · Playback (crossfade, leveling) · Devices (sub-tabs Players & access | Calibration) · Library · Network · Jukebox
/** 0.3.2 F16: the two card columns stack on their own (like settings-cards.png): every card spans as many 2 px grid rows as it is tall,
 *  so a short card never leaves a gap beside a tall one. Re-measured whenever a card changes size (tab switch, help opened, list grew). */
function masonry(sections) {
  if (typeof ResizeObserver !== 'function') return;
  const fit = c => { if (!c.isConnected || !c.offsetParent || !c.parentElement?.matches('.settings-sec,.devsubsec')) return; c.style.gridRowEnd = ''; const hgt = c.getBoundingClientRect().height; if (hgt > 0) c.style.gridRowEnd = 'span ' + Math.ceil((hgt + 10) / 2); };
  const ro = new ResizeObserver(es => es.forEach(e => fit(e.target)));
  for (const sec of sections) sec.querySelectorAll?.(':scope > *, :scope > .devsubsec > *').forEach(c => ro.observe(c));
}
/** 0.7.1 t2075: what the AirPlay / Spotify Connect boost rows do (they were read as an AirPlay-out volume). */
export const BOOST_HINT = 'Makes music sent from a phone up to 6 dB louder, on top of the phone\'s volume. Applies to every WavWiz AirPlay / Spotify name a phone can pick. Not used when WavWiz plays to AirPlay speakers.';
// 0.7.2: one switch for the shared live limiter (setting live.limiter, default on). It sits under the AirPlay / Spotify boost rows and,
// later, on the Audio inputs card: both show the same setting.
export const LIMITER_LABEL = 'Limiter on AirPlay, Spotify and inputs';
export const LIMITER_HINT = 'Catches loud peaks after the boost so a song that is already loud does not crackle. Adds no delay.';
export function liveLimiterRow(settings, admin, put) {
  const on = settings['live.limiter'] !== false;
  return h('div', { class: 'setrow live-limiter' },
    h('div', { class: 'grow' }, h('div', null, LIMITER_LABEL), h('div', { class: 'small dim live-limiter-hint' }, LIMITER_HINT)),
    h('label', { class: 'switch' }, h('input', { type: 'checkbox', role: 'switch', checked: on, disabled: !admin, 'aria-label': LIMITER_LABEL, 'data-setting': 'live.limiter',
      onchange: async ev => { try { await put({ 'live.limiter': ev.target.checked }); } catch (e) { ev.target.checked = !ev.target.checked; toast(e.message, true); } } }), h('span', { 'aria-hidden': 'true' })));
}

export const GROUPS = [
  ['general', 'General'],
  ['appearance', 'Appearance'],
  ['playback', 'Playback'],
  ['library', 'Library'],
  ['devices', 'Devices'],
  ['network', 'Network'],   // F117: Away-from-home (Tailscale) lives here now - no Access tab
  ['jukebox', 'Jukebox'],
  ['diagnostics', 'Diagnostics'],
  ['about', 'About'],
];
/** 0.3.0 §7.6: what "Reset this section" puts back (server settings) - local looks are reset in the browser. */
export const RESET = {
  general: { 'ui.checklistDismissed': false },
  appearance: {},
  playback: { 'playback.crossfadeSec': 0, 'playback.replayGain': 'off', 'playback.streamRate': '48000' },
  devices: { 'bt.defaultLatencyMs': 200, 'wired.defaultLatencyMs': 0, 'tls.redirect': false, 'calibration.testLevelDb': -20 },
  library: { 'library.onlineArt': true },
  network: { 'airplay.levelDb': 0, 'spotify.levelDb': 0 },
  jukebox: { 'jukebox.config': null },
  diagnostics: {}, about: {},
};
/** 0.3.5 J9: which Settings section a deep link opens. Pure. */
export function sectionFor(section) {
  return section === 'players' || section === 'phone' || section === 'devices' || section === 'calibration' ? 'devices'
    : section === 'library' ? 'library' : section === 'network' || section === 'airplay' ? 'network' : section === 'playback' ? 'playback'
    : section === 'general' || section === 'backup' ? 'general' : section === 'jukebox' ? 'jukebox'
    : section === 'remote' || section === 'access' ? 'network' : section === 'diag' || section === 'diagnostics' ? 'diagnostics' : section === 'about' ? 'about'
    : 'appearance';
}

// 0.2.2 T2: deep links into the Appearance sub-sections
const APP_SECTION = { theme: 'theme', themes: 'theme', viz: 'viz', visualizer: 'viz', eq: 'eq', eqstyle: 'eq', np: 'np', npstyle: 'np', display: 'display' };
/** 0.3.5 J9 #15: after an Appearance reset (or its Undo) the looks are applied in place - no page reload, so Undo stays on screen. */
async function reapplyLooks() {
  try { const t = await import('./theme.js'); t.applyTheme(t.loadTheme()); } catch { /* ignore */ }
  try { const u = await import('./uiscale.js'); u.applyScale(u.loadScale()); } catch { /* ignore */ }
  try { const sl = await import('./sliderstyle.js'); sl.applySlider?.(sl.loadSlider()); } catch { /* ignore */ }
  try { const el = await import('./edgelight.js'); el.applyEdge?.(el.loadEdge()); } catch { /* ignore */ }   // 0.7.1 t2055u
  try { const lq = await import('./lacquer.js'); lq.applySoftFx?.(lq.loadSoftFx()); } catch { /* ignore */ }   // 0.8.1 render 1A: Soft effects
  try { window.dispatchEvent(new CustomEvent('wavwiz:viz')); window.dispatchEvent(new CustomEvent('wavwiz:eqstyle')); } catch { /* ignore */ }
  try { window.dispatchEvent(new Event('wavwiz:npstyle')); const p = await import('./panels.js'); window.dispatchEvent(new CustomEvent('wavwiz:layout', { detail: p.loadLayout() })); } catch { /* ignore */ }   // 0.8.1: Now Playing + Layout follow a reset / Undo too
}
export async function openSettings(S, refresh, nav, section) {
  const admin = S.auth.role === 'admin';
  const body = h('div', { class: 'settings-body' });
  // 0.2.1 F8: theme / viz open Appearance (one page) - the visualizer panel's Looks button unfolds the looks gallery there
  let app = null;
  const d = dialog('Settings', body, [{ text: 'Close' }], { cls: 'settings-dlg', onClose: () => { jbFlushAll(); app?.hide?.(); refresh?.(); } });   // t2040u: a Jukebox number still waiting for its pause is saved on close   // 0.2.5 C: up to ~1200 px wide
  let active = sectionFor(section);
  let devSub = section === 'phone' || section === 'calibration' ? 'calibration' : 'players';
  const search = settingsSearch(body, { show: g => { active = g; body._paint?.(); }, showSub: sub => { devSub = sub; body._paint?.(); } });
  d.el.querySelector('header .grow').after(search.el);
  const focusSec = section === 'phone' ? 'sec-phone' : section === 'players' ? 'sec-players' : section === 'remote' || section === 'access' ? 'sec-away' : section === 'airplay' ? 'sec-airplay-out' : null;   // F159: airplay   // F117

  const draw = async () => {
    let roots = [], st = null, settings = {}, tokens = [], rc = null;
    try {
      // F143: all five reads in parallel (were three serial round-trips - slow phones sat on an empty sheet)
      [roots, st, settings, rc, tokens] = await Promise.all([api('/library/roots'), api('/status'), api('/settings'), api('/receivers').catch(() => null), admin ? api('/tokens') : []]);
    } catch (e) { body.replaceChildren(h('p', { class: 'err' }, e.message)); return; }

    const panes = { general: [], appearance: [], playback: [], devices: [], library: [], network: [], jukebox: [], diagnostics: [], about: [] };
    // 0.3.5 J9: Away-from-home access, Diagnostics and About are Settings sections (no page popups)
    { const dv = diagnosticsView(S); panes.diagnostics.push(h('div', { class: 'card setpage', id: 'sec-diag' }, dv.el)); /* F111: diagnosticsView paints once on its own */ }
    panes.about.push(h('div', { class: 'card setpage', id: 'sec-about' }, aboutBody(S)));
    const cal = [], players = [];

    app?.hide?.(); app = appearancePane({ S, looks: section === 'viz', section: APP_SECTION[section], preview: () => npPreview(), npThumb: npStyleThumb });
    panes.appearance.push(app.el);

    // Devices: phone/https, pairing, tokens, delay defaults

    cal.push(...calibrationExtras(S, settings, { admin, put: putSettings, go: k => { d.close(); nav?.(k); } }));
    // F100: phones change speaker / remote / calibration mic here (reuses room.js's picker)
    if (isPhoneUa()) { const cur = phoneRole(localStorage); cal.push(h('div', { class: 'card', id: 'sec-phonerole' }, h('h3', null, 'Phone role'),
      h('p', { class: 'small' }, 'This phone is: ', h('b', null, { speaker: 'Playing music here', remote: 'Remote (silent)', mic: 'Calibration mic' }[cur] || 'Not chosen yet')),
      h('p', { class: 'small dim' }, 'Speaker, remote or calibration mic.'),
      h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => { d.close(); changePhoneRole(); } }, 'Change…')))); }
    // F261: remote HTTPS (Tailscale / own certificate) - status text; enabling Tailscale shows the Certificate Transparency disclosure once
    const remoteTls = r => h('div', { id: 'sec-remote-tls' }, h('p', { class: 'small' + (r.error ? ' warn-t' : '') }, r.text),
      r.caveat ? h('p', { class: 'small dim' }, r.caveat) : null,
      admin ? h('div', { class: 'row wrap' }, r.mode === 'off'
        ? h('button', { class: 'btn', onclick: async () => {
            if (!r.ctAcknowledged && !(await ask('Turn on remote HTTPS with Tailscale?', r.ctDisclosure, { ok: 'Turn on' }))) return;   // 0.7.0 item 5c: the app's own dialog (0.3.0 §7.10 - no native confirm())
            try { await api('/tls/remote', { method: 'POST', body: { mode: 'tailscale', acknowledgeCt: !r.ctAcknowledged } }); toast('Remote HTTPS turned on.'); draw(); } catch (e) { toast(e.message, true); } } }, 'Use Tailscale HTTPS for remote access…')
        : h('button', { class: 'btn ghost', onclick: async () => { try { await api('/tls/remote', { method: 'POST', body: { mode: 'off' } }); toast('Remote HTTPS turned off.'); draw(); } catch (e) { toast(e.message, true); } } }, 'Turn off remote HTTPS')) : null);
    cal.push(h('div', { class: 'card', id: 'sec-phone' }, h('h3', null, 'Phone & HTTPS'),
      learn('Everything works on a phone already. A secure connection is only needed for the phone\'s microphone: calibrating speakers, Announce and Check with phone. Set it up once on each phone (about 2 minutes).', 'WavWiz makes its own small certificate that is valid only for this PC\'s addresses, so it cannot be used for any other website.'),
      // F274: the secure connection is on by default (D1); "off" or "error" always says what still works and has one button
      st.tls.enabled ? h('div', null, h('p', { class: 'okc' }, 'Secure connection for phones is on.'),
        st.tls.renewalError && admin ? h('div', { class: 'small amber', role: 'note', id: 'sec-phone-again' }, 'Your PC\'s address changed, so phones need the secure connection set up again. ',
          h('button', { class: 'btn sm', onclick: async () => { if (!(await ask('Set up phones again?', 'WavWiz makes a new certificate. Each phone must repeat the steps, and remove the old WavWiz profile (iPhone: Settings > General > VPN & Device Management).', { ok: 'Set up again' }))) return; try { const r = await api('/tls/enable', { method: 'POST', body: { recreate: true } }); toast('New certificate made. ' + r.note); draw(); } catch (e) { toast(e.message, true); } } }, 'Set up secure connection again')) : null,
        h('div', { class: 'row wrap tls-qrrow', style: 'align-items:flex-start' }, h('div', { class: 'qr' }, h('img', { src: SECURE_QR, alt: 'QR code for the secure-connection set-up page', width: 200, height: 200 })),
          h('div', { class: 'grow' }, h('p', null, h('b', null, 'On the phone: '), 'point the camera at the code and tap the link. It shows the steps for that phone (about two minutes) and checks they worked.'),
            h('p', { class: 'small' }, 'No camera? Open ', h('a', { href: SECURE_SETUP_PATH, target: '_blank', rel: 'noopener' }, 'the set-up page'), ' on the phone by typing its address.'),
            h('p', { class: 'small', id: 'sec-phone-list' }, h('b', null, 'Phones with a secure connection: '), (st.tls.trustedDevices || []).length ? trustedLabel(st.tls.trustedDevices) : 'none yet.'),
            h('p', { class: 'small dim' }, 'Certificate fingerprint (SHA-256): ', h('span', { class: 'mono' }, st.tls.rootSha256 || '')))),   // 0.7.3 t2231u: only the hash may break anywhere
        isLinuxServer(S.auth) ? h('p', { class: 'small dim' }, 'On this Linux or Pi server, HTTPS is turned on automatically. The certificate already includes the .local hostname of this machine. Run sudo wavwiz-server https for the secure address and the phone trust steps. A phone Home Screen icon stays Not secure until that phone trusts the WavWiz certificate.') : null,
        admin ? h('div', { class: 'row wrap' }, h('button', { class: 'btn', onclick: async () => { try { const r = await api('/tls/enable', { method: 'POST', body: {} }); toast('Certificate refreshed. ' + r.note); draw(); } catch (e) { toast(e.message, true); } } }, 'Refresh certificate (after an address change)')) : null)
        : h('div', null, h('p', { class: 'small' + (st.tls.state === 'error' ? ' amber' : '') }, st.tls.state === 'error' ? `Secure connection for phones couldn't be set up: ${st.tls.error}. Music works normally.` : 'Off. Music works. Phones need it only for the microphone.'),
          h('div', { class: 'row' }, adminOnly(S, h('button', { class: 'btn primary', onclick: async () => { try { const r = await api('/tls/enable', { method: 'POST', body: {} }); toast('Secure connection is set up. ' + r.note); draw(); } catch (e) { toast(e.message, true); } } }, 'Set up secure connection')), admin ? null : adminTag())),
      // F274 W3: remote HTTPS (F261) is shown only when it is in use; otherwise it sits under Advanced > Secure remote access (Tailscale)
      st.tls.remote && st.tls.remote.mode !== 'off' ? remoteTls(st.tls.remote) : null,
      // 0.3.0 §7.2: the redirect option lives under Advanced, with a warning. Default stays off.
      h('details', { class: 'advanced', id: 'sec-redirect' }, h('summary', { class: 'small' }, 'Advanced'),
        st.tls.remote && st.tls.remote.mode === 'off' ? h('div', { class: 'small' }, h('b', null, 'Secure remote access (Tailscale)'), remoteTls(st.tls.remote)) : null,
        h('p', { class: 'warn-t small', role: 'note' }, 'Turning this on can stop phones and calibration from loading. Leave off unless you know you need it.'),
        h('label', { class: 'row', style: 'margin-top:8px' }, adminOnly(S, h('input', { type: 'checkbox', checked: settings['tls.redirect'] === true, onchange: ev => putSettings({ 'tls.redirect': ev.target.checked }) })), 'Send web browsers on other devices to the secure (HTTPS) address. (WavWiz Player on your PCs is never redirected.)', admin ? null : adminTag()))));

    {
      const out = h('div', { class: 'mono accent', style: 'font-size:32px;letter-spacing:6px', 'aria-live': 'polite' });
      // 0.3.7 L28: a QR beside the code - a phone scans it and lands on the setup page with the code already typed in. PCs still type the code.
      const qr = h('img', { class: 'pairqr', alt: 'QR code: scan with a phone to pair it', width: 160, height: 160, hidden: true });
      const qrNote = h('p', { class: 'small dim pairqr-note', hidden: true }, 'Phone: scan this to open the setup page with the code filled in. PC: type the code in WavWiz Player.');
      const qrAddr = h('div', { class: 'small mono pairqr-addr', hidden: true, 'aria-label': 'Server address for manual pairing' });
      const pairBox = h('div', { class: 'row pairbox', style: 'align-items:center;gap:16px' }, out, qr);
      players.push(h('div', { class: 'card', id: 'sec-players' }, h('h3', null, 'Pair a phone or a PC player ', admin ? null : adminTag()),
        learn('Show a code, then type it on the phone or in WavWiz Player on another PC.', 'The player finds this server by itself - the code is all it needs. The code works once and expires in a few minutes.'),
        adminOnly(S, h('button', { class: 'btn primary', onclick: async () => { try { const r = await api('/pairing/code', { method: 'POST' }); out.textContent = r.code; qr.src = `/tls/qr.svg?to=pair&code=${encodeURIComponent(r.code)}&t=${Date.now()}`; qr.hidden = false; qrNote.hidden = false; fetch('/tls/info').then(r => r.json()).then(i => { qrAddr.textContent = `Server address: http://${i.host}:${i.httpPort}`; qrAddr.hidden = false; }).catch(() => {}); } catch (e) { toast(e.message, true); } } }, 'Show a pairing code')), pairBox, qrAddr, qrNote));
      players.push(!admin ? h('div', { class: 'card', id: 'sec-tokens' }, h('h3', null, 'Paired devices & tokens ', adminTag()), h('p', { class: 'dim small' }, 'Only an administrator can see and revoke paired devices.'), h('div', { class: 'row tok-btns' }, adminOnly(S, h('button', { class: 'btn' }, 'Create API token…')))) : h('div', { class: 'card', id: 'sec-tokens' }, h('h3', null, 'Paired devices & tokens'),
        tokens.filter(t => !t.revoked).length ? h('table', { class: 'tbl toktbl' }, h('thead', null, h('tr', null, ['Name', 'Role', 'Last used', ''].map(x => h('th', null, x)))), h('tbody', null, tokens.filter(t => !t.revoked).map(t =>
          h('tr', null, h('td', { class: 'tok-name' }, t.name), h('td', { class: 'tok-role' }, t.role), h('td', { class: 'tok-used', 'data-l': 'Last used' }, t.lastUsedAt ? new Date(t.lastUsedAt).toLocaleString() : 'never'),   // 0.7.3 t2231u: classes = phone card layout
            h('td', { class: 'tok-act' }, h('button', { class: 'btn danger', onclick: () => revokeToken(t) }, 'Revoke')))))) : h('p', { class: 'dim' }, 'None.'),
        h('div', { class: 'row tok-btns', style: 'margin-top:8px' }, h('button', { class: 'btn', onclick: makeToken }, 'Create API token…'), h('button', { class: 'btn', onclick: makeHaToken, title: 'A Control token for Home Assistant (play, pause, volume, now playing). Revoke it here any time.' }, 'Home Assistant token…'))));
      const num = (key, label, def) => { const i = adminOnly(S, h('input', { type: 'number', min: 0, max: 1000, value: settings[key] ?? def, style: 'width:90px', onchange: () => putSettings({ [key]: +i.value }, i) })); return h('label', { class: 'row numrow' }, h('span', { class: 'numrow-l', style: 'min-width:260px' }, label), i, 'ms'); };   // 0.7.3 t2231u: numrow = wraps on the phone look
      cal.push(h('div', { class: 'card', id: 'sec-delaydefaults' }, h('h3', null, 'Delay defaults ', admin ? null : adminTag()),
        h('p', { class: 'dim small' }, 'Used until a speaker is calibrated (shown as “not calibrated”).'),
        num('bt.defaultLatencyMs', 'Bluetooth speaker (typical)', 200), num('wired.defaultLatencyMs', 'Wired / HDMI / built-in', 0)));
    }

    players.push(inputsCard(S, { admin }));   // 0.7.2: Devices > Players & access > Audio inputs (the server PC's Aux / S/PDIF in, mics, this PC's sound)
    panes.general.push(backupCard(S, { admin, done: () => draw() }));
    panes.jukebox.push(jukeboxPane(S, settings, { admin, put: putSettings }));
    panes.devices.push(h('nav', { class: 'appnav subtabs devsub', role: 'tablist', 'aria-label': 'Devices sections' }, [['players', 'Players & access'], ['calibration', 'Calibration']].map(([k, t]) => h('button', { type: 'button', role: 'tab', 'data-sub': k, 'aria-selected': String(devSub === k), class: devSub === k ? 'on' : '', onclick: () => { devSub = k; paint(); } }, t))),
      h('div', { class: 'devsubsec', 'data-sub': 'players' }, ...players), h('div', { class: 'devsubsec', 'data-sub': 'calibration' }, ...cal));

    // Library - 0.2.1 F8: the "Library view" card sits on top
    panes.library.push(libViewCard());
    const win = isWindowsServer(S.auth);
    const pathIn = h('input', { type: 'text', placeholder: win ? 'D:\\Music   or   \\\\NAS\\music' : '/mnt/music', class: 'grow', 'aria-label': 'Music folder path' });
    panes.library.push(h('div', { class: 'card', id: 'sec-library' }, h('h3', null, 'Music folders'),
      h('p', { class: 'dim small' }, win ? 'Folders are read from the server PC (a local drive or a network share the WavWiz service can read). Files are never modified.' : 'Folders are read from this server (a local path, or a share you have already mounted). On Linux, run sudo wavwiz-server add-share to mount an SMB or NFS share, then add the printed folder path here. Files are never modified.'),
      roots.map(r => h('div', { class: 'row', style: 'margin:4px 0' }, h('div', { class: 'grow' }, h('span', { class: 'mono' }, r.path), h('div', { class: 'small ' + (r.lastError ? 'err' : 'dim') }, r.lastError ? r.lastError : `${r.tracks} tracks`)),
        adminOnly(S, h('button', { class: 'btn danger', onclick: async () => { if (!(await ask('Remove folder', `Stop using ${r.path}? The files are not touched.`, { ok: 'Remove', danger: true }))) return; try { await api(`/library/roots/${r.id}`, { method: 'DELETE' }); draw(); } catch (e) { toast(e.message, true); } } }, 'Remove')))),
      admin ? h('div', { class: 'row', style: 'margin-top:8px' }, pathIn,
        canPickNative(S.auth) ? h('button', { class: 'btn', type: 'button', id: 'lib-browse', title: 'Choose the folder in Windows', onclick: async () => { const p = await pickFolder({ title: 'Choose a music folder for WavWiz', initial: pathIn.value }); if (p) { pathIn.value = p; pathIn.focus(); } } }, 'Browse…') : null,   // 0.6.9 #6
        h('button', { class: 'btn primary', onclick: async () => { try { await api('/library/roots', { method: 'POST', body: { path: pathIn.value } }); toast('Folder added. Scanning…'); draw(); } catch (e) { toast(e.message, true); } } }, 'Add')) : null,
      h('div', { class: 'row', style: 'margin-top:8px' }, h('button', { class: 'btn', onclick: async () => { try { await api('/library/rescan', { method: 'POST' }); toast('Scanning…'); } catch (e) { toast(e.message, true); } } }, 'Rescan now'),
        h('span', { class: 'dim small' }, st.library.scanning ? `Scanning${st.library.progress ? ` ${st.library.progress.done}/${st.library.progress.total}` : ''}…` : ''))));
    panes.library.push(admin ? (win ? nasCard() : linuxShareCard()) : h('div', { class: 'card', id: 'sec-nas' }, h('h3', null, win ? 'Network share logins (NAS) ' : 'Network shares ', adminTag()), h('p', { class: 'dim small' }, 'Only an administrator can add music folders or set up shares.')));
    panes.library.push(admin ? remoteCard() : h('div', { class: 'card', id: 'sec-remote-libs' }, h('h3', null, 'Remote libraries ', adminTag()), h('p', { class: 'dim small' }, 'Only an administrator can add remote libraries.')));   // F164
    panes.library.push(onlineArtCard(settings, admin));
    panes.playback.push(crossfadeCard(settings, admin), replayGainCard(settings), streamQualityCard(settings, admin));
    panes.playback.push(h('div', { class: 'card', id: 'sec-announce' }, h('h3', null, 'Announcements'), announceSettingsRow(settings, admin, putSettings), announceLevelRow(settings, admin, putSettings)));   // 0.7.2 hold-to-talk
    panes.library.push(acoustIdCard(settings));
    panes.library.push(historyCard(S), lastFmCard(admin));

    // Network
    // 0.7.1 t2073: ONE Home network card (it was a "Home network" card + a "Network" card, both saying where WavWiz listens), then the
    // Away-from-home panel, whose header replaces the old full-width button that only scrolled down to it. Local first, then remote (F117).
    panes.network.push(networkCard({ auth: { role: admin ? 'admin' : 'view' } }, { title: 'Home network',      // 0.1.3: Private/Public, re-detect, use the new address
      intro: 'WavWiz listens only on the address chosen at install (never “all interfaces” unless you opt in). Away-from-home access uses Tailscale only — nothing is opened to the public internet.' }));
    panes.network.push(awayPanel(S, { onLoad: () => search.reindex() }).el);
    // 0.1.2: AirPlay + Spotify Connect with level (0…+6 dB) arrows
    // 0.7.1 t2078u: the house name waits for a live speaker in a zone (houseReady false = hidden on phones, not broken)
    const apState = rc?.airplay ? (rc.airplay.hint ? rc.airplay.hint : rc.airplay.running && rc.airplay.ready ? (rc.airplay.inSession ? 'Playing from a phone or Mac now.' : 'Ready.') : !rc.airplay.installed ? 'Not installed on this PC.' : rc.houseReady === false ? 'Hidden until a speaker in a zone is online.' : 'Not running - see Diagnostics.') : '';
    const levelRow = (key, label, cur) => {
      let val = Math.max(0, Math.min(6, Math.round(Number(cur) || 0)));
      const shown = h('span', { class: 'mono', style: 'min-width:3.5em;text-align:center' }, `+${val} dB`);
      const set = async (n) => {
        const v = Math.max(0, Math.min(6, Math.round(n)));
        if (v === val) return;
        try { await putSettings({ [key]: v }); val = v; shown.textContent = `+${v} dB`; } catch (e) { toast(e.message, true); }
      };
      return h('div', { class: 'row boostrow', style: 'margin-top:8px;gap:8px;align-items:center' },   // 0.7.3 t2231u: boostrow = wraps on the phone look
        h('span', { class: 'boostrow-l', style: 'min-width:170px' }, label),
        h('button', { class: 'btn', 'aria-label': `${label} down 1 dB`, disabled: !admin, onclick: () => set(val - 1) }, '▼'),
        shown,
        h('button', { class: 'btn', 'aria-label': `${label} up 1 dB`, disabled: !admin, onclick: () => set(val + 1) }, '▲'),
        h('span', { class: 'dim small boost-range' }, 'Extra level, 0 to +6\u00a0dB'));
    };
    const apLv = typeof settings['airplay.levelDb'] === 'number' ? settings['airplay.levelDb'] : (rc?.airplay?.levelDb ?? 0);
    const spLv = typeof settings['spotify.levelDb'] === 'number' ? settings['spotify.levelDb'] : (rc?.spotify?.levelDb ?? 0);
    panes.network.push(h('div', { class: 'card', id: 'sec-airplay' }, h('h3', null, 'AirPlay & Spotify Connect'),
      h('p', null, h('b', null, 'AirPlay: '), '“WavWiz – Everywhere” shows while a speaker in a zone is online. On an iPhone, iPad or Mac, pick it in Control Center > AirPlay (or the AirPlay button in any app); it plays in every zone. ', h('span', { class: 'dim small' }, apState)),
      levelRow('airplay.levelDb', 'AirPlay boost', apLv),   // 0.7.1 t2075: was "AirPlay level" (read as AirPlay out)
      admin
        ? h('label', { class: 'row wrap spot-row', style: 'margin-top:12px' }, h('input', { type: 'checkbox', id: 'spotify-enabled', checked: settings['spotify.enabled'] === true, onchange: ev => putSettings({ 'spotify.enabled': ev.target.checked }) }), h('b', null, 'Spotify Connect'), h('span', { class: 'dim small' }, 'Requires Spotify Premium.' + (rc?.spotify?.hint ? ' ' + rc.spotify.hint : '')))
        : h('p', { class: 'spot-row', style: 'margin-top:12px' }, h('b', null, 'Spotify Connect: '), settings['spotify.enabled'] === true ? 'On' : 'Off', ' ', h('span', { class: 'dim small' }, 'Requires Spotify Premium.' + (rc?.spotify?.hint ? ' ' + rc.spotify.hint : ''))),
      levelRow('spotify.levelDb', 'Spotify Connect boost', spLv),
      h('p', { class: 'small dim boost-hint' }, BOOST_HINT),
      liveLimiterRow(settings, admin, putSettings)));   // 0.7.2: shared live limiter after the boost
    panes.network.push(airplayOutCard(admin));
    if (admin) {
      const curPw = h('input', { type: 'password', autocomplete: 'current-password', placeholder: 'Current password' });
      const nw = h('input', { type: 'password', autocomplete: 'new-password', placeholder: 'New password (≥8)' });
      const resetNw = h('input', { type: 'password', autocomplete: 'new-password', placeholder: 'New password (≥8)' });
      panes.general.push(h('div', { class: 'card', id: 'sec-adminpw' }, h('h3', null, 'Administrator password'),   // F117: moved from Network
        h('div', { class: 'row wrap' }, h('input', { type: 'password', hidden: true }), curPw, nw,
          h('button', { class: 'btn', onclick: async () => { try { await api('/auth/password', { method: 'POST', body: { current: curPw.value, password: nw.value } }); toast('Password changed'); curPw.value = nw.value = ''; } catch (e) { toast(e.message, true); } } }, 'Change')),
        h('p', { class: 'dim small', style: 'margin-top:12px' }, 'Forgot the password? On this server PC only you can set a new one without wiping the music library.'),
        h('div', { class: 'row wrap' }, resetNw,
          h('button', { class: 'btn danger', onclick: async () => {
            if (!resetNw.value || resetNw.value.length < 8) { toast('New password must be at least 8 characters.', true); return; }
            try { await api('/auth/reset-password', { method: 'POST', body: { password: resetNw.value } }); toast('Password reset'); resetNw.value = ''; }
            catch (e) { toast(e.message, true); }
          } }, 'Reset on this PC'))));
    }

    const navEl = h('div', { class: 'settings-nav', role: 'tablist', 'aria-label': 'Settings sections' }, GROUPS.map(([id, label]) =>
      h('button', { class: active === id ? 'on' : '', role: 'tab', id: 'stab-' + id, 'aria-controls': 'ssec-' + id, 'aria-selected': String(active === id), 'data-g': id, onclick: () => { if (active === id) { pulseSel(body.querySelector('.settings-sec.on')); return; } active = id; paint(); } }, label)));   // K15: the current tab pulses
    navEl.addEventListener('keydown', ev => { if (ev.key !== 'ArrowRight' && ev.key !== 'ArrowLeft') return; const i = GROUPS.findIndex(g => g[0] === active), n = (i + (ev.key === 'ArrowRight' ? 1 : -1) + GROUPS.length) % GROUPS.length; active = GROUPS[n][0]; paint(); navEl.children[n].focus(); });
    const sections = GROUPS.map(([id, label]) => h('div', { class: 'settings-sec' + (active === id ? ' on' : ''), 'data-g': id, id: 'ssec-' + id, role: 'tabpanel', 'aria-labelledby': 'stab-' + id },
      resetBar(S, label, { admin, server: RESET[id], local: id === 'appearance' ? () => appResetFor(app?.current?.()) : null, done: () => { if (id !== 'appearance') { draw(); return; } const sub = app?.current?.(); reapplyLooks(); draw().then(() => { if (sub) app?.select?.(sub); }); } }), ...panes[id]));   // 0.8.1: Appearance resets only the open sub-tab and stays on it
    // 0.3.1 B10: "Reset this section" gets a fixed slot - the right end of the sub-tab bar where a section has sub-tabs, else its own row
    for (const sec of sections) placeReset(sec);
    // 0.3.1 B12: one fixed-size shell - the tab menu stays pinned, only the content area below it scrolls
    body.replaceChildren(navEl, h('div', { class: 'settings-scroll' }, ...sections)); masonry(sections);
    body._paint = paint; search.reindex();
    if (focusSec) requestAnimationFrame(() => showSec(focusSec));
    d.el._goSec = sec => { active = sectionFor(sec); if (sec === 'phone' || sec === 'calibration') devSub = 'calibration'; paint(); requestAnimationFrame(() => showSec(sec === 'phone' ? 'sec-phone' : 'sec-' + sec)); };   // t2042u: a Phone & HTTPS link inside Settings switches in place

    paint();
    function paint() {
      navEl.querySelectorAll('button').forEach(b => { b.classList.toggle('on', b.dataset.g === active); b.setAttribute('aria-selected', String(b.dataset.g === active)); b.tabIndex = b.dataset.g === active ? 0 : -1; });
      body.querySelectorAll('.devsub button').forEach(b => { b.classList.toggle('on', b.dataset.sub === devSub); b.setAttribute('aria-selected', String(b.dataset.sub === devSub)); });
      requestAnimationFrame(() => chipIntoView(body.querySelector('.devsub button.on')));   // t2722u
      body.querySelectorAll('.devsubsec').forEach(x => { x.hidden = x.dataset.sub !== devSub; });
      body.querySelectorAll('.settings-sec').forEach(s => s.classList.toggle('on', s.dataset.g === active));
      if (active !== 'appearance') app?.hide?.(); else app?.resume?.();     // live visualizer previews run only while Appearance is shown
    }
  };

  /** 0.7.1 t2042u: scroll to a card and highlight it (the same pulse as File > New). */
  function showSec(id) { const el = body.querySelector('#' + id); if (!el) return; el._reveal?.(); el.scrollIntoView({ block: 'start' }); pulse(el); }   // t2073: opens a folded panel
  /** B10: move the section's reset bar into a flex row with its sub-tab bar (the tabs take the free space and scroll sideways; the button never overlaps). */
  function placeReset(sec) {
    const bar = sec.querySelector(':scope > .secbar'), sub = sec.querySelector('.subtabs');
    if (!bar || !sub) return;
    const btn = bar.querySelector('.resetsec'); if (!btn) return;
    const row = h('div', { class: 'subbar' }); sub.replaceWith(row); row.append(sub, h('span', { class: 'subbar-slot' }, btn)); bar.remove();
  }
  function revokeToken(t) {
    const rm = h('input', { type: 'checkbox', checked: true, id: 'rev-rm' });
    const go = async () => { try { await api(`/tokens/${t.id}${rm.checked ? '?removeFromList=1' : ''}`, { method: 'DELETE' }); toast('Revoked'); } catch (e) { toast(e.message, true); return false; } draw(); };
    const near = confirmNear(undefined, { title: `Revoke “${t.name}”?`, danger: true, ok: 'Revoke', text: 'This device is signed out at once and can no longer control WavWiz or play music. Speakers it opened in a browser leave the device list.', extra: h('label', { class: 'row small' }, rm, 'Also remove its WavWiz Player from the device list') });   // t2035u: next to its Revoke button
    if (near) return near.then(yes => { if (yes) go(); });
    dialog(`Revoke “${t.name}”?`, h('div', null, h('p', null, 'This device is signed out at once and can no longer control WavWiz or play music. A player that is still running will say “not paired” and offer to pair again.'),
      h('p', { class: 'small dim' }, 'Speakers it opened in a browser leave the device list at once, on every open page.'),
      h('label', { class: 'row' }, rm, 'Also remove its WavWiz Player from the device list')),
    [{ text: 'Revoke', cls: 'danger', onclick: async () => { try { await api(`/tokens/${t.id}${rm.checked ? '?removeFromList=1' : ''}`, { method: 'DELETE' }); toast('Revoked'); } catch (e) { toast(e.message, true); return false; } draw(); } }, { text: 'Cancel' }]);
  }
  // 0.3.0 §7.4: an inline "Saved ✓" beside the changed control; toasts only for errors
  async function putSettings(o, el = document.activeElement) { try { await api('/settings', { method: 'PUT', body: o }); savedMark(el); } catch (e) { toast('Not saved. ' + e.message, true); } }
  /** 0.3.5 J9 #11: Create API token is inline in the Paired devices & tokens card (no popup). */
  function makeToken(ev) {
    const card = ev?.target?.closest?.('.card') || document.getElementById('sec-tokens'); if (!card) return;
    card.querySelector('.tokform')?.remove();
    const name = h('input', { type: 'text', maxlength: 60, placeholder: 'e.g. Home Assistant', 'aria-label': 'Token name' }), role = wsel({ 'aria-label': 'Access' }, ROLE_NAMES.map(([r, t, d]) => h('option', { value: r, title: d }, `${t} - ${d}`)));
    const out = h('div', { class: 'mono small', style: 'word-break:break-all' });
    const form = h('div', { class: 'tokform inlineform' }, h('div', { class: 'field' }, h('label', null, 'Name'), name), h('div', { class: 'field' }, h('label', null, 'Access'), role), out,
      h('div', { class: 'row' }, h('span', { class: 'grow' }), h('button', { class: 'btn', type: 'button', onclick: () => { form.remove(); if (out.childNodes.length) draw(); } }, 'Done'),
        h('button', { class: 'btn primary', type: 'button', onclick: async () => { try { const r = await api('/tokens', { method: 'POST', body: { name: name.value, role: role.value } }); out.replaceChildren(h('p', { class: 'amber' }, r.note), h('code', null, r.token)); } catch (e) { toast(e.message, true); } } }, 'Create')));
    card.append(form); name.focus();
  }
  /** F165: one click → a Control token named "Home Assistant", shown once with the URL to paste. Revoke from the list above. */
  function makeHaToken(ev) {
    const card = ev?.target?.closest?.('.card') || document.getElementById('sec-tokens'); if (!card) return;
    card.querySelector('.tokform')?.remove();
    const out = h('div', { class: 'mono small', style: 'word-break:break-all' }, h('p', { class: 'dim small' }, 'Creates a Control token named "Home Assistant" (play, pause, next, volume, mute, now playing — no admin). Docs: docs/HOME-ASSISTANT.md.'));
    const form = h('div', { class: 'tokform inlineform' }, out,
      h('div', { class: 'row' }, h('span', { class: 'grow' }), h('button', { class: 'btn', type: 'button', onclick: () => { form.remove(); draw(); } }, 'Done'),
        h('button', { class: 'btn primary', type: 'button', onclick: async (e) => { try { const r = await api('/tokens/home-assistant', { method: 'POST' }); e.target.disabled = true;
          out.replaceChildren(h('p', { class: 'amber' }, r.note), h('p', null, 'Server URL: ', h('code', null, location.origin)), h('p', null, 'Token: ', h('code', null, r.token))); } catch (err) { toast(err.message, true); } } }, 'Create')));
    card.append(form);
  }
  /** 0.2.1 F8: Library view (this device) - how the Expanded Library opens. Saves at once; the Library redraws through 'wavwiz:libprefs'. */
  function libViewCard() {
    const box = h('div', { class: 'card', id: 'sec-libview' });
    const set = patch => { saveLibPrefs({ ...loadLibPrefs(), ...patch }); window.dispatchEvent(new CustomEvent('wavwiz:libprefs')); paintLib(); };
    const seg = (opts, cur, key, label) => h('div', { class: 'seg', role: 'group', 'aria-label': label }, opts.map(([v, t]) =>
      h('button', { type: 'button', class: cur === v ? 'on' : '', 'aria-pressed': String(cur === v), 'data-libpref': key + ':' + v, onclick: () => set({ [key]: v }) }, t)));
    function paintLib() {
      const p = loadLibPrefs();
      const sort = wsel({ 'aria-label': 'Default sort', 'data-libpref': 'defSort', onchange: ev => { const q = loadLibPrefs(); set({ defSort: ev.target.value, sort: { ...q.sort, albums: ev.target.value } }); } },
        DEF_SORTS.map(([v, t]) => h('option', { value: v, selected: p.defSort === v }, t)));
      const remember = h('label', { class: 'switch' }, h('input', { type: 'checkbox', role: 'switch', checked: p.remember, 'aria-label': 'Remember view per tab', 'data-libpref': 'remember', onchange: ev => set({ remember: ev.target.checked }) }), h('span', { 'aria-hidden': 'true' }));
      box.replaceChildren(h('h3', null, 'Library view'),
        h('p', { class: 'dim small' }, 'How the Library looks on this device. Tile size applies to the side panel, the expanded Library and the phone Library.'),
        h('div', { class: 'setrow' }, h('div', { class: 'grow' }, 'Default view'), seg([['grid', 'Tiles'], ['list', 'List']], p.defView, 'defView', 'Default view')),
        h('div', { class: 'setrow' }, h('div', { class: 'grow' }, 'Tile size'), seg(TILE_SIZES, p.tileSize, 'tileSize', 'Tile size')),
        h('div', { class: 'setrow' }, h('div', { class: 'grow' }, h('div', null, 'Default sort'), h('div', { class: 'small dim' }, 'Artist, Album, Recently added, or Year')), sort),
        h('div', { class: 'setrow' }, h('div', { class: 'grow' }, h('div', null, 'Remember view per tab'), h('div', { class: 'small dim' }, 'Switching a tab to List keeps it that way')), remember),
        // 0.8.3 playlist save upgrade: Clear asks Save / Save as new / Clear anyway when the queue has unsaved edits to its playlist (this device)
        h('div', { class: 'setrow' }, h('div', { class: 'grow' }, h('div', null, 'Ask to save playlist changes when clearing the queue'), h('div', { class: 'small dim' }, 'Only when the queue has edits that are not saved to its playlist')),
          h('label', { class: 'switch' }, h('input', { type: 'checkbox', role: 'switch', checked: loadPlAsk(), 'aria-label': 'Ask to save playlist changes when clearing the queue', 'data-libpref': 'plask', onchange: ev => savePlAsk(ev.target.checked) }), h('span', { 'aria-hidden': 'true' }))),
        h('div', { class: 'row', style: 'justify-content:flex-end;margin-top:6px' }, h('button', { class: 'linkbtn', onclick: () => { saveLibPrefs(resetLibView(loadLibPrefs())); window.dispatchEvent(new CustomEvent('wavwiz:libprefs')); paintLib(); } }, 'Reset to defaults')));
    }
    paintLib();
    return box;
  }
  function acoustIdCard(settings) {
    const key = typeof settings['acoustid.apiKey'] === 'string' ? settings['acoustid.apiKey'] : '';
    const inp = h('input', { type: 'password', autocomplete: 'off', maxlength: 80, placeholder: 'Paste AcoustID application API key', value: key, class: 'grow' });
    return h('div', { class: 'card', id: 'sec-acoustid' }, h('h3', null, 'AcoustID / Chromaprint (tag auto-fill)'),
      h('p', { class: 'dim small' }, 'When an AcoustID application API key is set, Tag & cover fix fingerprints tracks (Chromaprint / fpcalc) and looks up MusicBrainz recordings. Without a key, title/artist/album text search still works. Get a free key at acoustid.org for application owners.'),
      admin ? h('div', { class: 'row', style: 'margin-top:8px' }, inp, h('button', { class: 'btn primary', onclick: async () => { try { await putSettings({ 'acoustid.apiKey': inp.value.trim() }); draw(); } catch (e) { toast(e.message, true); } } }, 'Save')) : h('p', { class: 'dim' }, key ? 'A key is configured.' : 'Ask the administrator to set an AcoustID API key.'),
      h('p', { class: 'small dim' }, key ? 'Key is set — fingerprint lookup is enabled when Chromaprint (fpcalc) is available beside FFmpeg.' : 'No key yet — fingerprint lookup stays off until one is saved.'));
  }
  // F143: first paint is the tab row + a loading line, never an empty sheet under the search box
  if (!body.firstChild) body.replaceChildren(h('div', { class: 'settings-nav', 'aria-hidden': 'true' }, GROUPS.map(([id, label]) => h('button', { class: active === id ? 'on' : '', disabled: true, tabindex: -1 }, label))),
    h('div', { class: 'settings-scroll' }, h('p', { class: 'dim', role: 'status' }, 'Loading settings…')));
  draw();
}

/** 0.2.2 T4e: Online art - found / not found / pending counts for artist photos and album covers, "Retry missing photos", the on/off switch
 * and the sources it uses. The counts refresh every few seconds while the card is open and something is still pending. */
export function onlineArtCard(settings, admin) {
  const box = h('div', { class: 'card', id: 'sec-onlineart' }), stat = h('div', { class: 'oastat', 'aria-live': 'polite' });
  const on = settings['library.onlineArt'] !== false && settings['library.onlineArt'] !== 'false';
  let timer = 0;
  const line = (label, k) => h('div', { class: 'setrow' }, h('div', { class: 'grow' }, label),
    h('span', { class: 'oachip ok', title: 'Found' }, `${k.found} found`), h('span', { class: 'oachip', title: 'Not found on any source' }, `${k.notFound} not found`), h('span', { class: 'oachip pend', title: 'Waiting for a lookup or a retry' }, `${k.pending} pending`));
  async function load() {
    clearTimeout(timer);
    let r; try { r = await api('/library/online-art'); } catch (e) { stat.replaceChildren(h('p', { class: 'small err' }, e.message)); return; }
    if (!r) { stat.replaceChildren(h('p', { class: 'small dim' }, 'Online art is not available on this server.')); return; }
    stat.replaceChildren(onlineArtSummary(r), line('Artist photos', r.artists), line('Album covers', r.albums));
    if ((r.artists.pending + r.albums.pending) > 0 && r.enabled && box.isConnected !== false) timer = setTimeout(() => { if (box.isConnected) load(); }, 5000);
  }
  box.append(h('h3', null, 'Online art'),
    h('p', { class: 'dim small' }, 'Looks up missing album covers and artist photos on the internet and keeps them on the server PC. Only artist and album names are sent. An artist with no photo shows their album covers instead.'),
    admin ? h('div', { class: 'setrow' }, h('div', { class: 'grow' }, 'Look up covers and photos online'),
      h('label', { class: 'switch' }, h('input', { type: 'checkbox', role: 'switch', checked: on, 'aria-label': 'Look up covers and photos online', onchange: async ev => { try { await api('/settings', { method: 'PUT', body: { 'library.onlineArt': ev.target.checked } }); toast('Saved'); load(); } catch (e) { toast(e.message, true); } } }), h('span', { 'aria-hidden': 'true' }))) : null,
    stat,
    admin ? h('div', { class: 'row', style: 'margin-top:8px;gap:8px' }, h('button', { class: 'btn', id: 'oa-retry', onclick: async () => { try { const r = await api('/library/online-art/retry', { method: 'POST' }); toast(`Looking again for ${r.queued} artist photo${r.queued === 1 ? '' : 's'}.`); load(); } catch (e) { toast(e.message, true); } } }, 'Retry missing photos'),
      // 0.4.4 F24: one wrong cover on many songs -> clear the cover cache and build it again from each song's own picture / its album folder
      h('button', { class: 'btn', id: 'art-rebuild', title: 'Clears every saved cover and builds them again from each song and its album folder', onclick: async ev => { const b = ev.currentTarget; b.disabled = true; try { const r = await api('/library/art/rebuild', { method: 'POST' }); setArtCv(r.artCv); toast('Album art is being rebuilt. Covers refresh as you browse.'); } catch (e) { toast(e.message, true); } finally { b.disabled = false; } } }, 'Rebuild album art')) : null,
    h('p', { class: 'small dim', style: 'margin-top:8px' }, 'Sources: MusicBrainz, Cover Art Archive, Wikidata and Wikimedia Commons, and TheAudioDB (theaudiodb.com). Pictures belong to their owners.'));
  load();
  return box;
}
/** The one-line summary above the counts. */
export function onlineArtSummary(r) {
  if (!r.enabled) return h('p', { class: 'small dim' }, 'Off. Albums without a picture show a generated cover.');
  const pend = r.artists.pending + r.albums.pending;
  return h('p', { class: 'small ' + (pend ? 'amber' : 'okc') }, pend ? `Looking up ${pend} picture${pend === 1 ? '' : 's'}. Tiles update by themselves.` : 'Up to date.');
}

/** 0.3.0 §4: crossfade 0-12 s, 0 (off) by default. Never between consecutive songs of the same album (gapless stays). */
function crossfadeCard(settings, admin) {
  const v0 = typeof settings['playback.crossfadeSec'] === 'number' ? settings['playback.crossfadeSec'] : 0;
  const out = h('span', { class: 'mono', style: 'min-width:4em' }, v0 ? `${v0} s` : 'Off');
  const r = h('input', { type: 'range', min: 0, max: 12, step: 1, 'data-coarse': 3, value: v0, class: 'grow', id: 'xfade', 'aria-label': 'Crossfade in seconds', disabled: !admin, title: admin ? '' : ADMIN_HINT,
    oninput: ev => { out.textContent = +ev.target.value ? `${ev.target.value} s` : 'Off'; },
    onchange: async ev => { try { await api('/settings', { method: 'PUT', body: { 'playback.crossfadeSec': +ev.target.value } }); savedMark(ev.target); } catch (e) { toast('Not saved. ' + e.message, true); } } });
  return h('div', { class: 'card', id: 'sec-crossfade' }, h('h3', null, 'Crossfade ', admin ? null : adminTag()),
    learn('Blends the end of a song into the next one. Off (0 s) by default.', 'Songs of the same album that play in order stay gapless and are never crossfaded. Skipping a song is always a hard cut. All speakers stay in sync: the fade happens before the music is sent.'),
    h('div', { class: 'row' }, r, out));
}

/** 0.1.3: ReplayGain - even out loudness between songs (server side, every zone). */
function replayGainCard(settings) {
  const cur = typeof settings['playback.replayGain'] === 'string' ? settings['playback.replayGain'] : 'off';   // 0.8.1: Off by default (a saved mode is kept)
  const opts = [['off', 'Off (default) - play files exactly as they are'], ['auto', 'Automatic - album levels when an album plays in order, song levels otherwise'], ['track', 'Song - every song at the same loudness'], ['album', 'Album - keep the loud and quiet songs of an album as mastered']];
  const sel = wsel({ 'aria-label': 'Volume leveling', id: 'rg-mode', onchange: async ev => { try { await api('/settings', { method: 'PUT', body: { 'playback.replayGain': ev.target.value } }); savedMark(ev.target); } catch (e) { toast(e.message, true); } } },
    opts.map(([v, t]) => h('option', { value: v, selected: v === cur }, t)));
  return h('div', { class: 'card', id: 'sec-replaygain' }, h('h3', null, 'Volume leveling (ReplayGain)'),
    h('p', { class: 'dim small' }, 'Uses the ReplayGain or R128 loudness tags in your files (taggers such as foobar2000 or MusicBrainz Picard add them). Songs without tags play unchanged. It never makes a song clip.'),
    h('div', { class: 'row wrap' }, sel));
}

/** 0.4.9 F77: the house stream's rate. Studio (24-bit / 48 kHz) by default; Studio Max (24-bit / 96 kHz) for music files. Players that can’t take
 * 96 kHz (older players, web speakers, a 44.1/48 kHz output) get a 48 kHz copy and stay in sync. Applies from the next song, seek or play. */
export function streamQualityCard(settings, admin) {
  const cur = String(settings['playback.streamRate'] ?? '48000') === '96000' ? '96000' : '48000';
  const opt = (v, title, note) => h('label', { class: 'sq77-opt' + (v === cur ? ' on' : ''), 'data-rate': v },
    h('input', { type: 'radio', name: 'sq77', value: v, checked: v === cur, disabled: !admin, onchange: async ev => {
      const box = ev.target.closest('.sq77'); box.querySelectorAll('.sq77-opt').forEach(o => o.classList.toggle('on', o.dataset.rate === v));
      try { await api('/settings', { method: 'PUT', body: { 'playback.streamRate': v } }); savedMark(ev.target.closest('label')); } catch (e) { toast('Not saved. ' + e.message, true); } } }),
    h('span', { class: 'sq77-txt' }, h('span', { class: 'sq77-t' }, title), note ? h('span', { class: 'sq77-note small dim' }, note) : null));
  return h('div', { class: 'card', id: 'sec-streamquality' }, h('h3', null, 'Streaming quality ', admin ? null : adminTag()),
    h('p', { class: 'dim small' }, 'How WavWiz sends music to your speakers. A change applies from the next song, seek or play.'),
    h('div', { class: 'sq77', role: 'radiogroup', 'aria-label': 'Streaming quality' },
      opt('48000', 'Studio (24-bit / 48 kHz)', 'Default. Works on every speaker.'),
      opt('96000', 'Studio Max (24-bit / 96 kHz)', 'Uses about twice the network bandwidth. Best on wired or strong Wi-Fi.')),
    h('p', { class: 'small dim sq77-foot' }, 'Speakers that can’t play 96 kHz (web speakers, older players, or an output set to 44.1/48 kHz) get 48 kHz and stay in sync with the rest. Radio, AirPlay and Spotify always stream at 48 kHz.'));
}

/** F164: Subsonic / OpenSubsonic servers (Navidrome, Airsonic, Gonic…). WavWiz is the client; the password is stored encrypted (Windows DPAPI on Windows, a server key file on Linux). */
function remoteCard() {
  const box = h('div', { class: 'card naslist', id: 'sec-remote-libs' }), list = h('div');
  // 0.8.1: the form is address (own line), user name + password (one line), label (own line), then the button - on every layout
  const url = h('input', { type: 'text', class: 'nl-full', placeholder: 'http://192.168.1.20:4533', 'aria-label': 'Server address' });
  const user = h('input', { type: 'text', placeholder: 'User name', autocomplete: 'off', 'aria-label': 'User name' });
  const pw = h('input', { type: 'password', placeholder: 'Password', autocomplete: 'new-password', 'aria-label': 'Password' });
  const label = h('input', { type: 'text', class: 'nl-full', placeholder: 'Label (optional)', 'aria-label': 'Label' });
  async function load() {
    let r; try { r = await api('/remote/servers'); } catch (e) { list.replaceChildren(h('p', { class: 'small err' }, e.message)); return; }
    if (!r.available) list.replaceChildren(h('p', { class: 'small dim' }, 'Saved remote library logins need the server to run on Windows.'));
    else list.replaceChildren(...(r.servers.length ? r.servers.map(x => h('div', { class: 'row wrap nl-saved' + (x.lastError ? ' dim' : ''), style: 'margin:4px 0' },
      h('div', { class: 'grow nl-meta' }, h('b', { class: 'nl-name' }, x.label), h('span', { class: 'mono small dim nl-url', title: x.url }, x.url), h('span', { class: 'nl-user' }, 'as ', h('b', null, x.user)), h('div', { class: 'small nl-st ' + (x.lastError ? 'err' : 'dim') }, x.lastError || (x.online ? 'Online' : 'Saved'))),
      h('div', { class: 'nl-acts' },
        h('button', { class: 'btn', onclick: async () => { try { const t = await api('/remote/servers/test', { method: 'POST', body: { id: x.id } }); toast(t.ok ? 'Connected' : t.error, !t.ok); load(); } catch (e) { toast(e.message, true); } } }, 'Test'),
        h('button', { class: 'btn danger', onclick: async () => { try { await api('/remote/servers/remove', { method: 'POST', body: { id: x.id } }); load(); } catch (e) { toast(e.message, true); } } }, 'Remove')))) : [h('p', { class: 'small dim' }, 'No remote libraries.')]));
  }
  box.append(h('h3', null, 'Remote libraries'),
    h('p', { class: 'dim small' }, 'Play music from a Subsonic / OpenSubsonic server such as Navidrome. WavWiz connects as a client (it is not a Subsonic server); songs stream from the server and show under Library > Remote. Your local folders are never changed. ' + (isWindowsServer() ? 'The password is encrypted by Windows for the WavWiz service on this PC and is never shown again.' : 'The password is stored encrypted on this server and is never shown again.')),
    list, h('div', { class: 'row wrap nl-add', style: 'margin-top:8px;gap:6px' }, url, user, pw, label,
      h('button', { class: 'btn primary', onclick: async ev => { const b = ev.currentTarget; b.disabled = true; try { const r = await api('/remote/servers', { method: 'POST', body: { url: url.value, user: user.value, password: pw.value, label: label.value } }); pw.value = ''; toast(r.message); load(); } catch (e) { toast(e.message, true); } finally { b.disabled = false; } } }, 'Connect & save')));
  load(); return box;
}

/** 0.1.3: logins for password-protected network shares. Stored encrypted (Windows DPAPI); the password is never shown again. */
function linuxShareCard() {
  return h('div', { class: 'card', id: 'sec-nas' },
    h('h3', null, 'Network shares'),
    h('p', { class: 'dim small' }, 'Linux and Raspberry Pi do not use the Windows "Network share logins" box (that stores a password with Windows encryption). Mount the share on this server, then add the mount path under Music folders above.'),
    h('p', { class: 'dim small' }, 'In a terminal on the server, run:'),
    h('pre', { class: 'mono small', style: 'white-space:pre-wrap' }, 'sudo wavwiz-server add-share'),
    h('p', { class: 'dim small' }, 'That command asks for SMB (CIFS) or NFS, prompts for the password without echoing it, writes a root-only credentials file (chmod 600), adds a nofail fstab line (it will not add a duplicate), tests the mount, and prints the folder path to add here. Prefer a dedicated read-only account that can see only the Music folder. For a local Windows account, domain= should be the PC name. If a .local hostname does not resolve from the Pi, use the PC IP address instead (Windows PowerShell often cannot resolve .local). See docs/LINUX-SHARES.md for troubleshooting.'));
}

function nasCard() {
  const box = h('div', { class: 'card naslist', id: 'sec-nas' }), list = h('div');
  // 0.8.1: the form is share address (own line), user name + password (one line), then the button - on every layout
  const share = h('input', { type: 'text', class: 'nl-full', placeholder: '\\\\NAS\\Music', 'aria-label': 'Network share' });
  const user = h('input', { type: 'text', placeholder: 'User name', autocomplete: 'off', 'aria-label': 'User name' });
  const pw = h('input', { type: 'password', placeholder: 'Password', autocomplete: 'new-password', 'aria-label': 'Password' });
  async function load() {
    let r; try { r = await api('/library/nas'); } catch (e) { list.replaceChildren(h('p', { class: 'small err' }, e.message)); return; }
    if (!r.available) list.replaceChildren(h('p', { class: 'small dim' }, 'Saved network-share logins need the server to run on Windows.'));
    else list.replaceChildren(...(r.shares.length ? r.shares.map(x => h('div', { class: 'row wrap nl-saved', style: 'margin:4px 0' },
      h('div', { class: 'grow nl-meta' }, h('span', { class: 'mono nl-url', title: x.share }, x.share), h('span', { class: 'nl-user' }, 'as ', h('b', null, x.user)), h('div', { class: 'small nl-st ' + (x.lastError ? 'err' : 'dim') }, x.lastError || (x.connected ? 'Connected' : 'Saved'))),
      h('div', { class: 'nl-acts' },
        h('button', { class: 'btn', onclick: async () => { try { const t = await api('/library/nas/test', { method: 'POST', body: { share: x.share } }); toast(t.ok ? 'Connected' : t.error, !t.ok); load(); } catch (e) { toast(e.message, true); } } }, 'Test'),
        h('button', { class: 'btn danger', onclick: async () => { try { await api('/library/nas/remove', { method: 'POST', body: { share: x.share } }); load(); } catch (e) { toast(e.message, true); } } }, 'Forget')))) : [h('p', { class: 'small dim' }, 'No saved logins.')]));
  }
  box.append(h('h3', null, 'Network share logins (NAS)'),
    h('p', { class: 'dim small' }, 'If your music is on a NAS or another PC that asks for a user name and password, save it here first, then add the folder above. The password is encrypted by Windows for the WavWiz service on this PC and is never shown again or sent anywhere.'),
    list, h('div', { class: 'row wrap nl-add', style: 'margin-top:8px;gap:6px' }, share, user, pw,
      h('button', { class: 'btn primary', onclick: async () => { try { const r = await api('/library/nas', { method: 'POST', body: { share: share.value, user: user.value, password: pw.value } }); pw.value = ''; toast(r.message); load(); } catch (e) { toast(e.message, true); } } }, 'Connect & save')));
  load(); return box;
}
