// WavWiz 0.3.0 §7: Settings polish helpers - inline "Saved ✓", "Learn more", Admin tags, Reset this section, the header search, friendly role
// names, Backup and restore, the Calibration sub-tab extras and the Jukebox tab.
import { wsel } from './wwselect.js';
import { h, api, toast, dialog, ask } from './util.js';
import { isWindowsServer } from './serveros.js';
import { adminOnly } from './ui.js';
import { jbPreview } from './jukebox-preview.js';
import { speakerPicker, applyJukeboxSpeakers, initialPick } from './jbspeakers.js';   // 0.4.9 F76
import { jbAutosave } from './jbcfg.js';   // 0.7.1 t2040u

export const THEME_RESET_KEYS = ['wavwiz.theme.v1', 'wavwiz.viz.v1', 'wavwiz.npstyle.v1', 'wavwiz.eqstyle.v1', 'wavwiz.uiscale', 'wavwiz.appsub', 'wavwiz.layout', 'wavwiz.softfx', 'wavwiz.edgelight'];
/** 0.8.1: Settings > Appearance "Reset this section" resets ONLY the open sub-tab. The browser keys each sub-tab's controls save to (the Theme
 *  page also holds Display size, Layout, Slider style, Zone edge light and the mini player's transparency). The Visualizer keys include the
 *  old v1 copies, or the one-time migrations would bring the old values back. A speaker's EQ gains and its EQ lock are never reset here. */
export const APP_RESET_KEYS = Object.freeze({
  theme: ['wavwiz.theme.v1', 'wavwiz.uiscale', 'wavwiz.layout', 'wavwiz.sliderstyle', 'wavwiz.edgelight', 'wavwiz.mini.opacity', 'wavwiz.softfx'],
  viz: ['wavwiz.viz.v1', 'wavwiz.viz.looks.v2', 'wavwiz.viz.looks.v1', 'wavwiz.viz.react.v2', 'wavwiz.viz.react.v1', 'wavwiz.viz.post.v1'],
  eq: ['wavwiz.eqstyle.v1'],
  np: ['wavwiz.npstyle.v1'],
});
export const APP_RESET_NAMES = Object.freeze({ theme: 'Theme', viz: 'Visualizer', eq: 'EQ', np: 'Now Playing' });
/** 0.8.1: the keys + toast name for an Appearance sub-tab id (unknown -> Theme, the page Appearance opens on). Pure. */
export const appResetFor = sub => { const id = APP_RESET_KEYS[sub] ? sub : 'theme'; return { keys: APP_RESET_KEYS[id].slice(), name: APP_RESET_NAMES[id] }; };
export const BACKUP_KEEP_NOTE = "Passwords and this server's certificates stay here (they are never in a backup). Pairings are not in the backup: after a restore onto a fresh install, pair each player again. Zones, names, EQ and delays reconnect by computer name (or the same speaker output) when that player is paired.";
export function backupRestoreNotes(pv) {
  const notes = [h('p', { class: 'small dim' }, (pv && pv.pairingNote) || BACKUP_KEEP_NOTE)];
  const re = (pv && pv.willReattach) || [];
  const need = (pv && pv.needPairing) || [];
  if (re.length) notes.push(h('p', { class: 'small' }, 'Already on this server and will reconnect: ' + re.join(', ') + '.'));
  if (need.length) notes.push(h('p', { class: 'small' }, 'Pair again to reconnect: ' + need.join(', ') + '.'));
  return notes;
}

export const ROLE_NAMES = [['view', 'View', 'can browse and see what plays'], ['control', 'Control', 'can play, pause and change volume'], ['admin', 'Admin', 'can change every setting']];

/** §7.4: "Saved ✓" right beside the changed control, fading after ~1.5 s. */
export function savedMark(el) {
  if (!el || !el.isConnected || el === document.body) return;
  let host = el.closest('label,.row,.setrow,.field') || el.parentElement; if (!host) return;
  if (host.classList?.contains('switch')) host = host.parentElement?.closest('label,.row,.setrow,.field') || host.parentElement || host;   // 0.7.1: a <label class="switch"> is too small - mark its row
  host.querySelector(':scope > .savedok')?.remove();
  const m = h('span', { class: 'savedok', role: 'status', 'aria-live': 'polite' }, 'Saved ✓'); host.append(m);
  setTimeout(() => m.classList.add('fade'), 1100); setTimeout(() => m.remove(), 1600);
}
/** §7.7: one or two lines of help, the detail behind "Learn more". */
/** 0.3.2 F16: one dim line; the long help sits behind an (i) button (tooltip + click to show it in place, still found by Search). */
export const learn = (short, long) => {
  const more = long ? h('p', { class: 'dim small learnmore', hidden: true }, long) : null;
  const i = long ? h('button', { type: 'button', class: 'infoi', title: long, 'aria-label': 'More about this', 'aria-expanded': 'false', onclick: () => { more.hidden = !more.hidden; i.setAttribute('aria-expanded', String(!more.hidden)); } }, 'i') : null;
  return h('div', { class: 'help' }, h('p', { class: 'dim small' }, short, i ? ' ' : null, i), more);
};
/** §7.5: admin options are shown disabled with this tag for everyone else - never hidden. */
export const adminTag = () => h('span', { class: 'tag admintag', title: 'Only an administrator can change this.' }, 'Admin');

/** §7.6: "Reset this section" - same style and position on every section, with a confirm. */
export function resetBar(S, label, { admin, server = {}, local = null, done } = {}) {
  // 0.8.1: `local` may be a function, resolved at click time -> { keys, name } (Appearance: the open sub-tab's keys and name)
  const keys = Object.keys(server || {}); const serverOnly = keys.length > 0 && !local;
  if (!keys.length && !local && label !== 'Jukebox') return h('div', { class: 'secbar empty' });   // 0.3.5: sections with nothing to reset (Access, Diagnostics, About)
  // 0.3.5 J9 #15: resets at once, with Undo (no confirm popup)
  const b = h('button', { class: 'btn sm resetsec', type: 'button', onclick: async () => {
    try {
      const pick = typeof local === 'function' ? local() : null;
      const loc = pick ? pick.keys : local, what = pick?.name || label;
      const keep = {}; if (loc) for (const k of loc) try { keep[k] = localStorage.getItem(k); } catch { /* private mode */ }
      let before = null; try { before = keys.length ? await api('/settings') : null; } catch { /* no undo for server keys */ }
      let jbBefore = null; if (label === 'Jukebox') try { jbBefore = await api('/jukebox/config'); } catch { /* none */ }
      if (loc) for (const k of loc) try { localStorage.removeItem(k); } catch { /* private mode */ }
      const body = {}; for (const k of keys) if (server[k] !== null) body[k] = server[k];
      if (Object.keys(body).length) await api('/settings', { method: 'PUT', body });
      if (label === 'Jukebox') await api('/jukebox/config', { method: 'PUT', body: { reset: true } });
      undoToast(`${what} options are back to their defaults.`, async () => {
        if (loc) for (const [k, v] of Object.entries(keep)) try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* ignore */ }
        if (before) { const back = {}; for (const k of Object.keys(body)) if (k in before) back[k] = before[k]; if (Object.keys(back).length) await api('/settings', { method: 'PUT', body: back }); }
        if (jbBefore) { const { hasPin, ...cfg } = jbBefore; void hasPin; await api('/jukebox/config', { method: 'PUT', body: cfg }).catch(() => {}); }
        done?.();
      });
      done?.();
    } catch (e) { toast('Could not reset. ' + e.message, true); }
  } }, 'Reset this section');
  if (serverOnly || label === 'Jukebox') adminOnly(S, b, admin);
  return h('div', { class: 'secbar' }, h('span', { class: 'grow' }), b);
}
/** 0.3.5 J9: a toast with an Undo button (replaces "are you sure" popups for things that are easy to put back). */
export function undoToast(text, undo, ms = 8000) {
  document.querySelector('.undotoast')?.remove();
  const t = h('div', { class: 'undotoast', role: 'status' }, h('span', null, text), h('button', { class: 'btn sm', type: 'button', onclick: async () => { t.remove(); try { await undo(); } catch (e) { toast(e.message, true); } } }, 'Undo'));
  // 0.8.1: inside an open modal dialog (Settings) the toast must sit in the dialog's top layer, or the dialog covers Undo and it can't be clicked
  const host = [...document.querySelectorAll('dialog[open]')].pop() || document.body; host.append(t); setTimeout(() => t.remove(), ms); return t;
}

/** §7.3: search in the Settings header - filters / jumps to matching options across tabs and sub-tabs and highlights the hit. */
export function settingsSearch(body, { show, showSub }) {
  const input = h('input', { type: 'search', class: 'setsearch', placeholder: 'Search settings', 'aria-label': 'Search settings' });
  const out = h('span', { class: 'small dim setsearch-n', 'aria-live': 'polite' });
  let idx = [];
  const reindex = () => { idx = [...body.querySelectorAll('.settings-sec .card, .settings-sec .appsec, .settings-sec details.advanced')].map(el => ({ el, g: el.closest('.settings-sec')?.dataset.g, sub: el.closest('.devsubsec')?.dataset.sub, text: el.textContent.toLowerCase() })); };
  const run = jump => {
    body.querySelectorAll('.sethit').forEach(x => x.classList.remove('sethit'));
    const q = input.value.trim().toLowerCase(); if (q.length < 2) { out.textContent = ''; return; }
    if (!idx.length) reindex();
    const hits = idx.filter(x => q.split(/\s+/).every(w => x.text.includes(w)));
    out.textContent = hits.length ? `${hits.length} found` : 'Nothing found';
    hits.forEach(x => x.el.classList.add('sethit'));
    if (hits[0] && jump !== false) { show(hits[0].g); if (hits[0].sub) showSub(hits[0].sub); const d = hits[0].el.closest('details'); if (d) d.open = true; hits[0].el.closest('[data-fold]')?._reveal?.();   /* 0.7.1 t2073: a hit inside the folded Away-from-home panel opens it */ requestAnimationFrame(() => hits[0].el.scrollIntoView({ block: 'center', behavior: 'smooth' })); }
  };
  input.addEventListener('input', () => run(true)); input.addEventListener('keydown', ev => { if (ev.key === 'Enter') run(true); });
  return { el: h('span', { class: 'row setsearch-w' }, input, out), reindex, run };
}

/** §7.1: Settings > General > Backup. Export one file; Import shows what will change, then asks. Admin only. */
/** Export backup: Save As (File System Access) first, then fetch /api/v1/backup into the picked file; old browser download where the picker is missing. Cancel is silent.
 *  0.7.3 t2241u: on a real phone the app page is never sent to the file (iOS showed a full-screen "….wavwizbackup / Open in…" viewer with no way
 *  back, worst in the Home Screen app): the file is fetched, then handed to the share sheet (Save to Files) where the phone can share files, else
 *  saved from a Blob URL with the download attribute in a new tab. Desktop browsers are unchanged. */
export const backupName = (d = new Date()) => { const p2 = n => String(n).padStart(2, '0'); return `WavWiz-${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}.wavwizbackup`; };
/** Pure: how this browser saves the backup - 'share' / 'blob' on a real phone, 'picker' (Save As) or 'link' (plain download) on a PC. */
export const exportMode = (w, handset) => handset
  ? (typeof w?.navigator?.share === 'function' && typeof w?.navigator?.canShare === 'function' && typeof w?.File === 'function' ? 'share' : 'blob')
  : (typeof w?.showSaveFilePicker === 'function' ? 'picker' : 'link');
/** A Blob saved without leaving the page: an <a download> on a Blob URL, opened in a new tab where download is not honored. */
export function saveBlob(blob, name, doc = document, U = URL) {
  const url = U.createObjectURL(blob), a = h('a', { href: url, download: name, target: '_blank', rel: 'noopener', hidden: true });
  doc.body.append(a); a.click(); a.remove(); const t = setTimeout(() => { try { U.revokeObjectURL(url); } catch { /* ignore */ } }, 60000); t?.unref?.();
}
/** Phone: share a File (iOS / Android "Save to Files"); falls back to saveBlob. A share that needs a fresh tap asks for one. Cancel is silent. */
export async function shareFile(blob, name, w = window) {
  const file = new w.File([blob], name, { type: 'application/octet-stream' });
  if (!w.navigator.canShare({ files: [file] })) { saveBlob(blob, name, w.document, w.URL); return 'blob'; }
  const go = async () => { try { await w.navigator.share({ files: [file], title: name }); return 'shared'; } catch (e) { if (e?.name === 'AbortError') return 'cancel'; throw e; } };
  try { return await go(); }
  catch (e) {
    if (e?.name !== 'NotAllowedError') { saveBlob(blob, name, w.document, w.URL); return 'blob'; }
    // the download took long enough that the phone wants a new tap before it opens the share sheet
    dialog('Your backup is ready', [h('p', null, `Tap Save, then pick Save to Files to keep ${name}.`)], [{ text: 'Save', cls: 'primary', onclick: () => { go().catch(() => saveBlob(blob, name, w.document, w.URL)); } }, { text: 'Cancel' }]);
    return 'ask';
  }
}
export async function exportBackup() {
  const name = backupName(), mode = exportMode(window, typeof document !== 'undefined' && !!document.documentElement?.classList?.contains('handset'));
  if (mode === 'link') {
    const a = h('a', { href: '/api/v1/backup', download: name }); document.body.append(a); a.click(); a.remove(); toast('Exporting your settings…'); return;
  }
  if (mode === 'share' || mode === 'blob') {   // 0.7.3 t2241u: a real phone - fetch, then share / save; the app page stays where it is
    try {
      toast('Preparing your backup…');
      const r = await fetch('/api/v1/backup', { credentials: 'same-origin' });
      if (!r.ok) throw new Error(`The server answered ${r.status}.`);
      const blob = await r.blob();
      if (mode === 'share') await shareFile(blob, name); else saveBlob(blob, name);
    } catch (e) { toast('Backup not saved. ' + (e?.message || ''), true); }
    return;
  }
  let handle;
  try { handle = await window.showSaveFilePicker({ suggestedName: name, types: [{ description: 'WavWiz backup', accept: { 'application/octet-stream': ['.wavwizbackup'] } }] }); }
  catch (e) { if (e?.name !== 'AbortError') toast('Could not open Save As. ' + (e?.message || ''), true); return; }
  try {
    const r = await fetch('/api/v1/backup', { credentials: 'same-origin' });
    if (!r.ok) throw new Error(`The server answered ${r.status}.`);
    const blob = await r.blob(), w = await handle.createWritable(); await w.write(blob); await w.close();
    toast('Backup saved.');
  } catch (e) { if (e?.name !== 'AbortError') toast('Backup not saved. ' + (e?.message || ''), true); }
}
export function backupCard(S, { admin, done } = {}) {
  const file = h('input', { type: 'file', accept: '.wavwizbackup', hidden: true });
  const info = h('div', { class: 'small', 'aria-live': 'polite' });
  file.addEventListener('change', async () => {
    const f = file.files?.[0]; file.value = ''; if (!f) return; const raw = await f.arrayBuffer();
    let pv; try { pv = await api('/backup/preview', { method: 'POST', raw }); } catch (e) { info.textContent = 'This file can’t be used. ' + e.message; return; }
    const rows = h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['', 'Now', 'In the file'].map(t => h('th', null, t)))), h('tbody', null, pv.sections.map(x => h('tr', null, h('td', null, x.label), h('td', null, String(x.current)), h('td', null, String(x.incoming))))));
    dialog('Import a backup', [h('p', null, `Backup from WavWiz ${pv.appVersion || '?'}${pv.createdAt ? ', ' + new Date(pv.createdAt).toLocaleString() : ''}. These parts are replaced:`), rows,
      pv.songsNotInLibrary ? h('p', { class: 'warn-t small' }, `${pv.songsNotInLibrary} playlist song(s) are not in this library yet. Add the music folders and let the scan finish, then import again to keep them.`) : null,
      ...backupRestoreNotes(pv)],
      [{ text: 'Import', cls: 'primary', onclick: async () => { try { const r = await api('/backup/import', { method: 'POST', raw }); info.textContent = `Imported. ${r.songsNotInLibrary ? r.songsNotInLibrary + ' song(s) skipped.' : ''}`; done?.(); } catch (e) { toast('Import failed. ' + e.message, true); return false; } } }, { text: 'Cancel' }]);
  });
  return h('div', { class: 'card', id: 'sec-backup' }, h('h3', null, 'Backup ', admin ? null : adminTag()),
    learn('Save your settings, playlists, scenes, schedules, alarms, EQ presets and device names and delays in one file.', 'The file never holds passwords, certificates, private keys or paired-device tokens. The Jukebox PIN is kept only as a hash. After a restore onto a fresh install, pair each player again; zones, names, EQ and delays reconnect by computer name. Import shows what will change before anything is replaced.'),
    h('div', { class: 'row wrap' }, adminOnly(S, h('button', { class: 'btn primary', type: 'button', 'aria-disabled': String(!admin), onclick: ev => { ev.preventDefault(); if (admin) exportBackup(); } }, 'Export backup…'), admin),
      adminOnly(S, h('button', { class: 'btn', type: 'button', onclick: () => file.click() }, 'Import backup…'), admin), file), info);
}

/** §7.2: Calibration sub-tab - mic choice, test level and a Calibrate button, plain labels. */
export function calibrationExtras(S, settings, { admin, put, go }) {
  const mic = settings['calibration.micDefault'] || 'pc';
  const seg = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Microphone' }, [['pc', 'This PC’s microphone (recommended)'], ['phone', 'A phone'], ['ear', 'By ear']].map(([v, t]) =>
    adminOnly(S, h('button', { type: 'button', role: 'radio', 'aria-checked': String(mic === v), class: mic === v ? 'on' : '', onclick: ev => { seg.querySelectorAll('button').forEach(b => { b.classList.toggle('on', b === ev.currentTarget); b.setAttribute('aria-checked', String(b === ev.currentTarget)); }); put({ 'calibration.micDefault': v }, ev.currentTarget); } }, t), admin)));
  const lv = Number.isFinite(settings['calibration.testLevelDb']) ? settings['calibration.testLevelDb'] : -20;
  const lvOut = h('span', { class: 'mono' }, `${lv} dB`);
  const lvR = adminOnly(S, h('input', { type: 'range', min: -40, max: -6, step: 1, 'data-coarse': 5, value: lv, class: 'grow', 'aria-label': 'Test sound level', oninput: ev => { lvOut.textContent = `${ev.target.value} dB`; }, onchange: ev => put({ 'calibration.testLevelDb': +ev.target.value }, ev.target) }), admin);
  return [h('div', { class: 'card', id: 'sec-calibration' }, h('h3', null, 'Calibration ', admin ? null : adminTag()),
    learn('Lines up the delay of every speaker so they play in sync.', 'A USB or built-in microphone on a PC is the most exact and works without HTTPS. A phone needs the one-time HTTPS set-up below. By ear needs no microphone.'),
    h('div', { class: 'field' }, h('label', null, 'Microphone to start with'), seg),
    h('div', { class: 'field' }, h('label', null, 'Test sound level'), h('div', { class: 'row' }, lvR, lvOut)),
    h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'button', disabled: S?.auth?.role === 'view', onclick: () => go('calibrate') }, 'Calibrate speakers…')))];
}

// ---------------------------------------------------------------- §1.7 Jukebox tab (admin)
export const JB_DEFAULTS = { style: 'modern', folders: [], playlists: [], perGuest: 3, voteSkip: true, votesNeeded: 3, explicitFilter: false, artistCooldownMin: 0, autofill: { kind: 'playlist', id: null, genre: '' }, beat: 50, cdSound: false, showInDevices: true, defaultSpeakers: null, hasPin: false, wifiName: '', wifiPassword: '' };
export function jukeboxPane(S, settings, { admin }) {
  const box = h('div', { class: 'jbset' });
  let cfg = { ...JB_DEFAULTS }, roots = [], playlists = [], genres = [];
  // 0.7.1 t2040u: every change saves at once (typed numbers after a short pause, see jbAutosave); a failed save shows the error and the control goes back
  let lastEl = null; const saved = { ...JB_DEFAULTS };
  const sv = jbAutosave((patch, o) => api('/jukebox/config', { method: 'PUT', body: patch, keepalive: o?.keepalive }), {
    onSaved: patch => { Object.assign(saved, patch); savedMark(lastEl); paintPreview(); },
    onError: (e, patch) => { toast('Not saved. ' + e.message, true); cfg = { ...cfg, ...Object.fromEntries(Object.keys(patch).map(k => [k, saved[k]])) }; revert(patch); paintPreview(); }, owner: box });
  const save = (patch, el) => { cfg = { ...cfg, ...patch }; lastEl = el; return sv.now(patch); };
  const saveLater = (patch, el) => { cfg = { ...cfg, ...patch }; lastEl = el; sv.later(patch); };
  // put a control back to the saved value (switches and numbers carry data-jbk = their key)
  function revert(patch) { for (const k of Object.keys(patch)) box.querySelectorAll(`[data-jbk="${k}"]`).forEach(el => { if (el.type === 'checkbox') el.checked = k === 'showInDevices' ? saved[k] !== false : !!saved[k]; else el.value = saved[k]; }); }
  // 0.3.4 H4b: one preview card per style (true layout, scaled); picking a card switches the style
  const cards = h('div', { class: 'jbcards', role: 'radiogroup', 'aria-label': 'Display style' });
  function paintPreview() { cards.querySelectorAll('.jbcard').forEach(c => { const on = c.dataset.style === cfg.style; c.classList.toggle('on', on); c.setAttribute('aria-checked', String(on)); }); }
  async function load() {
    try { [cfg, roots, playlists, genres] = await Promise.all([api('/jukebox/config'), api('/library/roots').catch(() => []), api('/playlists').catch(() => []), api('/library/genres').catch(() => [])]); cfg = { ...JB_DEFAULTS, ...cfg }; Object.assign(saved, cfg); } catch (e) { box.replaceChildren(h('p', { class: 'err' }, 'Jukebox settings could not be loaded. ', h('button', { class: 'btn sm', onclick: load }, 'Retry'))); return; }
    const A = el => adminOnly(S, el, admin);
    const card = (v, t, sub) => A(h('button', { type: 'button', role: 'radio', class: 'jbcard' + (cfg.style === v ? ' on' : ''), 'data-style': v, 'aria-checked': String(cfg.style === v), 'aria-label': `${t} style`, onclick: ev => { if (cfg.style !== v) save({ style: v }, ev.currentTarget); } },
      jbPreview(v), h('span', { class: 'jbcard-l' }, h('span', { class: 'jbradio', 'aria-hidden': 'true' }), h('span', { class: 'grow' }, h('b', null, t), h('small', null, sub)), h('span', { class: 'jbcard-live' }, 'LIVE PREVIEW'))));
    const num = (k, min, max, l) => A(h('input', { type: 'number', min, max, value: cfg[k], style: 'width:80px', 'aria-label': l, 'data-jbk': k,
      oninput: ev => { const n = Math.round(+ev.target.value); if (ev.target.value !== '' && n >= min && n <= max) saveLater({ [k]: n }, ev.target); },   // t2040u: saved after a short pause while typing
      onchange: ev => { const n = Math.max(min, Math.min(max, Math.round(+ev.target.value) || min)); ev.target.value = n; save({ [k]: n }, ev.target); } }));
    const tog = (k, l) => h('label', { class: 'row' }, h('span', { class: 'switch' }, A(h('input', { type: 'checkbox', role: 'switch', checked: !!cfg[k], 'aria-label': l, 'data-jbk': k, onchange: ev => save({ [k]: ev.target.checked }, ev.target) })), h('span', { 'aria-hidden': 'true' })), l);
    const multi = (list, key, label, val, txt) => h('div', { class: 'jbsrc', role: 'group', 'aria-label': label }, list.length ? list.map(x => h('label', { class: 'row small' }, A(h('input', { type: 'checkbox', checked: (cfg[key] || []).includes(val(x)), onchange: ev => { const set = new Set(cfg[key] || []); ev.target.checked ? set.add(val(x)) : set.delete(val(x)); save({ [key]: [...set] }, ev.target); } })), txt(x))) : h('span', { class: 'small dim' }, 'None yet.'));
    const pin = A(h('input', { type: 'password', inputmode: 'numeric', autocomplete: 'new-password', maxlength: 8, placeholder: cfg.hasPin ? '•••• (set)' : '4-8 digits', 'aria-label': 'Host PIN', style: 'width:120px' }));
    // 0.6.8-#6a: the server fills from a playlist, a genre, or (neither) any allowed song - say so instead of a lone "Off"
    const af = cfg.autofill || {}, afVal = af.id != null ? 'p:' + af.id : af.genre ? 'g:' + af.genre : '';
    const fillSel = A(wsel({ 'aria-label': 'Auto-fill from', onchange: ev => { const v = ev.target.value; save({ autofill: v.startsWith('p:') ? { kind: 'playlist', id: +v.slice(2), genre: '' } : v.startsWith('g:') ? { kind: 'genre', id: null, genre: v.slice(2) } : { kind: 'playlist', id: null, genre: '' } }, ev.target); } },
      h('option', { value: '', selected: afVal === '' }, 'Any allowed song'),
      playlists.map((p, i) => h('option', { value: 'p:' + p.id, selected: afVal === 'p:' + p.id, 'data-group': i === 0 ? 'Playlists' : null }, p.name)),
      genres.map((g, i) => h('option', { value: 'g:' + g.name, selected: afVal === 'g:' + g.name, 'data-group': i === 0 ? 'Genres' : null }, g.name))));
    box.replaceChildren(
      h('div', { class: 'card jbstyle', id: 'sec-jbstyle' }, h('h3', null, 'Display style ', admin ? null : adminTag()), h('p', { class: 'small dim' }, 'How the guest TV screen looks. Guests’ phones follow the same style.'),
        (cards.replaceChildren(card('modern', 'Modern (default)', 'Clean, follows your theme'), card('retro', 'Retro CD', 'Chrome-and-neon CD jukebox')), cards),
        h('p', { class: 'small dim jbcards-hint' }, 'Click a card to switch · example data'),
        h('div', { class: 'jbretro-opts' }, h('div', { class: 'jbsub' }, 'RETRO CD OPTIONS'),
          h('div', { class: 'setrow' }, h('div', { class: 'grow' }, h('div', null, 'Bubble light pulse'), h('div', { class: 'small dim' }, 'Lights pulse with the beat. 50% default, 100% max.')),
            (() => { const out = h('span', { class: 'jbbeatv' }, (cfg.beat ?? 50) + '%'); return [A(h('input', { type: 'range', min: 0, max: 100, step: 1, value: cfg.beat ?? 50, class: 'jbbeat', 'aria-label': 'Bubble light pulse', oninput: ev => { out.textContent = ev.target.value + '%'; }, onchange: ev => save({ beat: +ev.target.value }, ev.target) })), out]; })()),
          h('div', { class: 'setrow' }, h('div', { class: 'grow' }, h('div', null, 'CD-changer sound'), h('div', { class: 'small dim' }, 'A soft click and whirr between songs. Off by default.')), h('label', { class: 'switch' }, A(h('input', { type: 'checkbox', role: 'switch', checked: !!cfg.cdSound, 'aria-label': 'CD-changer sound', 'data-jbk': 'cdSound', onchange: ev => save({ cdSound: ev.target.checked }, ev.target) })), h('span', { 'aria-hidden': 'true' })))),
        h('p', { class: 'small dim' }, 'The big screen and the guest page use this style and your theme colors.')),
      // 0.4.9 F76: the Jukebox zone - its default speakers (also applied to the zone now) and whether Devices lists it when the Jukebox is not running
      h('div', { class: 'card', id: 'sec-jbzone' }, h('h3', null, 'Jukebox zone ', admin ? null : adminTag()),
        h('div', { class: 'setrow' }, h('div', { class: 'grow' }, h('div', null, 'Show Jukebox zone in Devices'), h('div', { class: 'small dim' }, 'While the Jukebox is running it always shows.')),
          h('label', { class: 'switch' }, A(h('input', { type: 'checkbox', role: 'switch', checked: cfg.showInDevices !== false, 'aria-label': 'Show Jukebox zone in Devices', 'data-act': 'jb-show', 'data-jbk': 'showInDevices', onchange: ev => save({ showInDevices: ev.target.checked }, ev.target).then(() => window.dispatchEvent(new CustomEvent('wavwiz:zones-changed'))) })), h('span', { 'aria-hidden': 'true' }))),
        h('div', { class: 'setrow jbspkrow', style: 'align-items:flex-start' }, h('div', { class: 'grow' }, h('div', null, 'Default speakers'), h('div', { class: 'small dim' }, 'The Jukebox plays on these. Start Jukebox… starts with them picked.')),
          speakerPicker(S.zones || [], initialPick(cfg.defaultSpeakers, S.jb?.deviceIds, S.zones), async ids => { if (!admin) return; await save({ defaultSpeakers: ids }, box.querySelector('#sec-jbzone .jbspk76')); try { await applyJukeboxSpeakers(ids); } catch (e) { toast(e.message, true); } }, { disabled: !admin, label: 'Default speakers' }))),
      h('div', { class: 'card', id: 'sec-jbsources' }, h('h3', null, 'Allowed music ', admin ? null : adminTag()), learn('Guests can only search and add songs from these folders and playlists. Nothing ticked means the whole library.'),
        h('div', { class: 'row wrap jbsrcrow', style: 'align-items:flex-start;gap:20px' }, h('div', null, h('b', { class: 'small' }, 'Folders'), multi(roots, 'folders', 'Folders', r => r.path, r => r.path)), h('div', null, h('b', { class: 'small' }, 'Playlists'), multi(playlists, 'playlists', 'Playlists', p => p.id, p => p.name)))),
      h('div', { class: 'card', id: 'sec-jbrules' }, h('h3', null, 'Rules ', admin ? null : adminTag()),
        h('div', { class: 'setrow' }, h('div', { class: 'grow' }, 'Songs per guest in the queue'), num('perGuest', 1, 20, 'Songs per guest')),
        h('div', { class: 'setrow' }, h('div', { class: 'grow' }, tog('voteSkip', 'Vote to skip')), h('span', { class: 'small dim' }, 'Votes needed '), num('votesNeeded', 1, 50, 'Votes needed to skip')),
        h('div', { class: 'setrow' }, tog('explicitFilter', 'Hide songs marked explicit')),
        h('div', { class: 'setrow' }, h('div', { class: 'grow' }, 'Same artist again after (minutes, 0 = off)'), num('artistCooldownMin', 0, 240, 'Artist cooldown')),
        h('div', { class: 'setrow' }, h('div', { class: 'grow' }, 'When the queue runs dry, play from'), fillSel)),
      h('div', { class: 'card', id: 'sec-jbwifi' }, h('h3', null, 'Guest Wi-Fi ', admin ? null : adminTag()),
        learn('Shown on the big screen next to the QR code so guests can join the right network. Leave the name blank to hide it. The password is optional: if you set one, the screen also shows a join-network QR code. Guest phones never receive the password.'),
        h('div', { class: 'jbwifi-field' }, h('div', null, 'Wi-Fi name to show guests'), h('div', { class: 'small dim' }, 'Appears as “Join Wi-Fi: <name>” above the song QR.'),
          A(h('input', { type: 'text', maxlength: 64, autocomplete: 'off', spellcheck: 'false', placeholder: 'e.g. Home Wi-Fi', 'aria-label': 'Wi-Fi name to show guests', 'data-jbk': 'wifiName', value: cfg.wifiName || '',
            oninput: ev => saveLater({ wifiName: ev.target.value }, ev.target),
            onchange: ev => save({ wifiName: ev.target.value.trim() }, ev.target) }))),
        (() => {
          const pw = A(h('input', { type: 'password', maxlength: 63, autocomplete: 'new-password', spellcheck: 'false', placeholder: cfg.wifiPassword ? '•••• (set)' : 'Optional', 'aria-label': 'Wi-Fi password', 'data-jbk': 'wifiPassword', value: cfg.wifiPassword || '', style: 'min-width:12em',
            oninput: ev => saveLater({ wifiPassword: ev.target.value }, ev.target),
            onchange: ev => save({ wifiPassword: ev.target.value }, ev.target) }));
          const show = A(h('button', { type: 'button', class: 'btn sm', 'aria-pressed': 'false', 'aria-label': 'Show Wi-Fi password', onclick: ev => { const on = pw.type === 'password'; pw.type = on ? 'text' : 'password'; ev.currentTarget.textContent = on ? 'Hide' : 'Show'; ev.currentTarget.setAttribute('aria-pressed', String(on)); ev.currentTarget.setAttribute('aria-label', on ? 'Hide Wi-Fi password' : 'Show Wi-Fi password'); } }, 'Show'));
          return h('div', { class: 'jbwifi-field' }, h('div', null, 'Wi-Fi password'), h('div', { class: 'small dim' }, 'Off by default. Used only to make a join QR on the big screen.'), h('div', { class: 'row' }, pw, show));
        })()),
      h('div', { class: 'card', id: 'sec-jbpin' }, h('h3', null, 'Host PIN ', admin ? null : adminTag()), learn('Needed to leave the Jukebox screen.', 'Long-press the corner logo or press Ctrl+Shift+J, then type the PIN.' + (isWindowsServer() ? ' For a fully locked Windows PC also set up Windows Assigned Access (Windows only: WavWiz cannot block Ctrl+Alt+Del or the Windows key).' : '')),
        h('div', { class: 'row' }, pin, A(h('button', { class: 'btn', type: 'button', onclick: async ev => { if (!/^\d{4,8}$/.test(pin.value)) return toast('The PIN must be 4 to 8 digits.', true); await save({ pin: pin.value }, ev.currentTarget); pin.value = ''; pin.placeholder = '•••• (set)'; } }, 'Set PIN')))));
    paintPreview();
  }
  load(); return box;
}
