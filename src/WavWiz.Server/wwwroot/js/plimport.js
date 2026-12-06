// 0.8.2 library batch: playlist import (button, phone file picker, PC drop-anywhere overlay, the three error sheets), the import report with
// Accept / Pick another / Skip / Undo, the "Pick another match" picker, and the playlist ⋯ menu (Play, Shuffle, Re-open import report, Export M3U8 / CSV,
// Rename, Delete). Built from the approved mockups (Dec 6 2026). The matching itself runs on the server (PlaylistImportService).
import { h, api, toast, dialog, ask } from './util.js';
import { cover } from './art.js';
import { openCtx } from './ctxmenu.js';
import { openSongSheet } from './songsheet.js';

export const FORMATS = ['M3U', 'M3U8', 'PLS', 'XSPF', 'CSV'];
const EXTS = ['m3u', 'm3u8', 'pls', 'xspf', 'csv', 'txt'];
export const ACCEPT = '.m3u,.m3u8,.pls,.xspf,.csv,audio/x-mpegurl,audio/mpegurl,application/vnd.apple.mpegurl,audio/x-scpls,application/xspf+xml,text/csv';
const IP = {   // icons drawn in the app's style (24 grid, 2px round stroke)
  import: 'M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14',
  export: 'M12 15V4M7.5 8.5 12 4l4.5 4.5M5 19.5h14',
  doc: 'M7 3.5h7l4 4v13H7zM14 3.5v4h4',
};
export function ico(n, cls = '') {
  const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) s.setAttribute(k, v);
  const p = document.createElementNS(NS, 'path'); p.setAttribute('d', IP[n]); s.append(p);
  return h('span', { class: 'lb-ico ' + cls }, s);
}
export const pill = (t, c = '') => h('span', { class: 'lb-pill ' + c }, t);
const isPhone = () => typeof document !== 'undefined' && !!document.documentElement?.classList?.contains('handset');

// ---------- pure helpers (tests/js/plimport.test.mjs) ----------
export const extOf = name => { const m = /\.([a-z0-9]+)$/i.exec(String(name || '')); return m ? m[1].toLowerCase() : ''; };
/** Pure: true when the file name is obviously not a playlist (a .zip, .mp3, .json…). No extension = let the server sniff it. */
export const notPlaylistName = name => { const e = extOf(name); return !!e && !EXTS.includes(e); };
/** Pure: server error text -> which error sheet to show (or null = a plain toast). */
export function errorKind(msg) {
  const m = String(msg || '');
  if (/empty|No songs were found/i.test(m)) return 'empty';
  if (/Use an M3U|M3U8, PLS, XSPF or CSV/i.test(m)) return 'unknown';   // before the XSPF check: this text names XSPF too
  if (/XSPF/i.test(m)) return 'xspf';
  return null;
}
const norm = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const clock = ms => { const s = Math.round(Math.abs(ms) / 1000); return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s} s`; };
/** Pure: the short reason a song "needs a look" (the amber pill), from what the file said vs the suggested library song. */
export function whyLoose(entry = {}, t = null) {
  if (!t) return 'No close match';
  const et = norm(entry.title), tt = norm(t.title);
  if (et && tt && et !== tt && et.startsWith(tt) && /\b(live|remaster(ed)?|demo|acoustic|edit|version|mono|stereo|mix)\b/.test(et.slice(tt.length))) return /\blive\b/.test(et) ? 'Studio version found' : 'Different version';
  if (entry.durationMs > 0 && t.durationMs > 0 && Math.abs(entry.durationMs - t.durationMs) >= 1500) return 'Length differs by ' + clock(entry.durationMs - t.durationMs);
  if (entry.artist && norm(entry.artist) !== norm(t.artist)) return 'Artist name differs';
  if (et && et !== tt) return 'Title differs';
  if (entry.album && norm(entry.album) !== norm(t.album)) return 'Different album';
  return 'Close match';
}
/** Pure: the format pill text + bitrate/length line for a library song. */
export function fmtInfo(t = {}) {
  const ext = extOf(t.path).toUpperCase(), fmt = ext || String(t.codec || '').toUpperCase() || '?';
  const br = t.bitrate ? `${Number(t.bitrate).toLocaleString('en-US')} kbps` : '';
  return { fmt, lossless: ['FLAC', 'WAV', 'ALAC', 'AIFF', 'APE', 'WV', 'DSF'].includes(fmt), line: [br, t.durationMs ? clock0(t.durationMs) : ''].filter(Boolean).join(' · ') };
}
const clock0 = ms => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
/** Pure: the three report groups. Needs a look keeps reviewed rows (Accepted / Skipped, with Undo); Not in library = still missing. */
export function reportGroups(rep) {
  const it = rep?.items || [];
  const matched = it.filter(x => x.status === 'matched' || x.status === 'radio');
  const needs = it.filter(x => x.status === 'loose' || x.status === 'skipped' || (x.status === 'accepted'));
  const missing = it.filter(x => x.status === 'missing');
  return { matched, needs, missing, pending: needs.filter(x => x.status === 'loose' && x.suggested).length, waiting: needs.filter(x => x.status === 'loose').length };
}
export const exportUrl = (id, fmt) => `/api/v1/playlists/${id}/export?format=${fmt === 'csv' ? 'csv' : 'm3u8'}`;
const when = iso => { const d = new Date(iso); if (isNaN(d)) return ''; const today = new Date().toDateString() === d.toDateString(); const t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); return today ? `today at ${t}` : `${d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })} at ${t}`; };

// ---------- import ----------
function toBase64(buf) { const b = new Uint8Array(buf); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); }
let picker = null;
/** Opens the system file picker (the phone's Files sheet on iPhone). */
export function chooseFile(S, onDone) {
  picker?.remove();
  picker = h('input', { type: 'file', accept: ACCEPT, style: 'position:fixed;left:-9999px;width:1px;height:1px;opacity:0', 'aria-hidden': 'true', tabindex: '-1',
    onchange: () => { const f = picker.files?.[0]; picker.remove(); picker = null; if (f) importFile(S, f, onDone); } });
  document.body.append(picker); picker.click();
}
/** Reads the file, sends it to the server, then shows the report (or the right error sheet). */
export async function importFile(S, file, onDone) {
  if (notPlaylistName(file.name)) return errorSheet('unknown', file.name, () => chooseFile(S, onDone));
  if (file.size === 0) return errorSheet('empty', file.name, () => chooseFile(S, onDone));
  if (file.size > 8_000_000) return toast('That file is too large to import (8 MB max).', true);
  let r;
  try { r = await api('/playlists/import', { method: 'POST', body: { base64: toBase64(await file.arrayBuffer()), fileName: file.name } }); }
  catch (e) { const k = errorKind(e.message); if (k) return errorSheet(k, file.name, () => chooseFile(S, onDone)); return toast(e.message, true); }
  onDone?.(r.id);
  if (r.loose || r.missing) openReport(S, r.report, onDone);
  else toast(`Imported ${r.matched} song${r.matched === 1 ? '' : 's'} into “${r.report?.name || 'the playlist'}”`);
}

// ---------- error sheets ----------
const ERR = {
  empty: { title: 'That file is empty', text: f => [`“${f}” doesn’t have any songs in it.`, 'Export the playlist again from the app it came from, then choose the new file.'] },
  unknown: { title: 'WavWiz can’t read that kind of file', text: f => [`“${f}” isn’t an M3U, M3U8, PLS, XSPF or CSV playlist.`, 'If it came from Spotify, Apple Music or YouTube, convert it to CSV first (TuneMyMusic and Soundiiz both do), then import the CSV.'] },
  xspf: { title: 'That XSPF file can’t be read', text: f => [`“${f}” looks damaged, or uses features WavWiz doesn’t allow for safety.`, 'Export it again from the original app, or save it as M3U8 and import that instead.'] },
};
export function errorSheet(kind, fileName, retry) {
  const e = ERR[kind]; if (!e) return null;
  document.querySelector('.sheet.lb-err')?.remove();
  const close = () => { wrap.remove(); document.removeEventListener('keydown', esc, true); };
  const esc = ev => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); close(); } };
  const again = h('button', { type: 'button', class: 'btn primary', onclick: () => { close(); retry?.(); } }, 'Choose another file');
  const wrap = h('div', { class: 'sheet lb-err', role: 'alertdialog', 'aria-modal': 'true', 'aria-label': e.title }, h('div', { class: 'scrim', onclick: close }),
    h('div', { class: 'panel' },
      h('div', { class: 'row lb-err-row' }, ico('doc', 'warn'),
        h('div', { class: 'grow' }, h('div', { class: 'lb-err-title' }, e.title), e.text(fileName || 'That file').map(t => h('p', { class: 'dim' }, t)))),
      h('div', { class: 'row lb-err-btns' }, h('button', { type: 'button', class: 'btn', onclick: close }, 'Close'), again)));
  document.body.append(wrap); document.addEventListener('keydown', esc, true); again.focus({ preventScroll: true });
  return { el: wrap, close };
}

// ---------- PC: drop a playlist file anywhere ----------
/** While one of the registered Playlists lists is on screen (`visible()`), dragging a file over the window shows the drop overlay; dropping imports it.
 *  Library drags (no files) are ignored. Each Playlists view registers itself (the page view and the Library panel's tab are separate views). */
const dropRegs = [];
export function attachDropImport(S, visible, onDone) {
  if (typeof document === 'undefined') return;
  dropRegs.push({ visible, onDone });
  if (document.body?._lbDrop) return; document.body._lbDrop = true;
  let ov = null, depth = 0;
  const files = ev => [...(ev.dataTransfer?.types || [])].includes('Files');
  const reg = () => dropRegs.find(r => { try { return r.visible(); } catch { return false; } });
  const ok = ev => files(ev) && !isPhone() && !!reg() && !document.querySelector('dialog[open]');
  const show = () => { if (ov) return; ov = h('div', { class: 'lb-drop', role: 'status', 'aria-live': 'polite' }, h('div', { class: 'box' }, h('div', { class: 'big' }, ico('import')),
    h('h2', null, 'Drop a playlist to import'), h('div', { class: 'dim' }, 'Release the file to add it to your Playlists.'), h('div', { class: 'fmts' }, FORMATS.map(f => pill(f, 'accent'))))); document.body.append(ov); };
  const hide = () => { depth = 0; ov?.remove(); ov = null; };
  document.addEventListener('dragenter', ev => { if (!ok(ev)) return; depth++; show(); });
  document.addEventListener('dragover', ev => { if (!ok(ev)) return; ev.preventDefault(); ev.dataTransfer.dropEffect = 'copy'; show(); });
  document.addEventListener('dragleave', ev => { if (!ov) return; if (--depth <= 0 || !ev.relatedTarget) hide(); });
  document.addEventListener('drop', ev => { if (!ov) return; ev.preventDefault(); hide(); const f = ev.dataTransfer.files?.[0], r = reg(); if (f) importFile(S, f, r?.onDone); });
  window.addEventListener('blur', hide);
}

// ---------- import report ----------
/** rep = a report object, or { playlistId } to load the latest report of a playlist. */
export async function openReport(S, rep, onChange) {
  const can = S?.auth && S.auth.role !== 'view';
  if (!rep?.items) { try { rep = await api(`/playlists/${rep.playlistId}/import-report`); } catch (e) { return toast(e.message, true); } }
  const NOTE = 'Matched songs are saved in the playlist. Re-open this report any time from the playlist’s ⋯ menu.';
  const body = h('div', { class: 'lb-report-body' }), open = { needs: true, missing: true, matched: false };
  const act = async (fn) => { try { const r = await fn(); if (r?.report) { rep = r.report; paint(); onChange?.(rep.playlistId); } return r; } catch (e) { toast(e.message, true); return null; } };
  const doItem = (x, action, trackId) => act(() => api(`/playlists/imports/${rep.id}/items/${x.index}`, { method: 'POST', body: { action, trackId } }));
  const col = (lbl, t, extra) => h('div', { class: 'lb-col' }, h('div', { class: 'lbl' }, lbl), h('div', { class: 'ti ell' }, t?.title || '—'), h('div', { class: 'su ell' }, [t?.artist, t?.album].filter(Boolean).join(' · ')), extra);
  function needRow(x) {
    const e = x.entry, t = x.status === 'accepted' ? x.track : x.suggested, fi = fmtInfo(t || {});
    const left = col('FROM YOUR FILE · LINE ' + (x.index + 1), e, h('div', { class: 'su' }, e.durationMs ? clock0(e.durationMs) : ''));
    const right = col(x.status === 'accepted' && x.how === 'picked' ? 'YOUR PICK' : 'SUGGESTED IN YOUR LIBRARY', t,
      t ? [h('div', { class: 'fmt' }, pill(fi.fmt, fi.lossless ? 'ok' : ''), fi.line ? h('span', { class: 'dim small' }, fi.line) : null, x.status === 'accepted' && x.how === 'picked' ? null : pill(whyLoose(e, t), 'warn')),
        h('div', { class: 'path', title: t.path }, h('bdi', null, t.path))] : h('div', { class: 'su' }, 'Nothing close in your library'));
    let a;
    if (x.status === 'accepted') a = h('div', { class: 'lb-state' }, '✓ Accepted', can ? h('button', { type: 'button', class: 'btn sm', onclick: () => doItem(x, 'undo') }, 'Undo') : null);
    else if (x.status === 'skipped') a = h('div', { class: 'lb-state sk' }, 'Skipped', can ? h('button', { type: 'button', class: 'btn sm', onclick: () => doItem(x, 'undo') }, 'Undo') : null);
    else a = can ? h('div', { class: 'lb-act' }, h('button', { type: 'button', class: 'btn primary', disabled: !x.suggested, onclick: () => doItem(x, 'accept') }, 'Accept'),
      h('button', { type: 'button', class: 'btn', 'data-pick': x.index, onclick: () => openPick(S, rep, x, tid => doItem(x, 'pick', tid)) }, 'Pick another'), h('button', { type: 'button', class: 'btn', onclick: () => doItem(x, 'skip') }, 'Skip')) : h('div');
    return h('div', { class: 'lb-row ' + (x.status === 'accepted' ? 'done' : x.status === 'skipped' ? 'skip' : ''), 'data-i': x.index }, left, h('div', { class: 'lb-arrow', 'aria-hidden': 'true' }, '→'), right, a);
  }
  const sec = (key, cls, title, n, sub, btn, kids) => { const d = h('details', { class: 'lb-sec ' + cls, 'data-sec': key, ontoggle: () => { open[key] = d.open; } },
    h('summary', null, h('span', null, title), h('span', { class: 'n' }, n), h('span', { class: 'sub' }, sub), h('span', { class: 'sp' }), btn), kids); if (open[key]) d.setAttribute('open', ''); return d; };
  function paint() {
    const g = reportGroups(rep), m = g.matched.length, nl = g.needs.length, miss = g.missing.length, total = rep.items.length;
    const songs = g.matched.filter(x => x.status === 'matched').length + g.needs.filter(x => x.status === 'accepted').length;
    const sum = h('div', null,
      h('div', { class: 'lb-sum' }, cover(null, 'lg', '♪', { album: rep.name, artist: 'Imported' }),
        h('div', { class: 'meta' }, h('div', { class: 'nm ell' }, rep.name), h('div', { class: 'src' }, [rep.fileName, String(rep.format || '').toUpperCase(), `${total} entr${total === 1 ? 'y' : 'ies'}`, 'imported ' + when(rep.createdAt)].filter(Boolean).join(' · ')))),
      h('div', { class: 'lb-bar', role: 'img', 'aria-label': `${m} matched, ${nl} need a look, ${miss} not in your library` }, h('i', { class: 'g', style: `flex:${m}` }), h('i', { class: 'a', style: `flex:${nl}` }), h('i', { class: 'r', style: `flex:${miss}` })),
      h('div', { class: 'lb-counts' }, h('span', null, h('span', { class: 'dot g' }), h('b', null, m), ' matched'), h('span', null, h('span', { class: 'dot a' }), h('b', null, nl), ' need a look'), h('span', null, h('span', { class: 'dot r' }), h('b', null, miss), ' not in library')));
    const kids = [sum, h('div', { class: 'lb-gap' }),
      sec('matched', 'good', 'Matched', m, songs === m ? 'Already in the playlist' : `Already in the playlist · ${songs} songs in total`, null,
        m ? g.matched.slice(0, 500).map(x => h('div', { class: 'lb-miss' }, h('span', { class: 'ln' }, '#' + (x.index + 1)), h('span', { class: 'ell' }, h('b', null, x.track?.title || x.entry.title || 'Radio station'), h('span', { class: 'dim' }, x.track?.artist ? ' · ' + x.track.artist : '')), h('span', { class: 'ell dim al' }, x.track?.album || ''), h('span', { class: 'd' }, x.track?.durationMs ? clock0(x.track.durationMs) : '')))
          : h('div', { class: 'lb-miss' }, 'Nothing matched exactly.')),
      nl ? sec('needs', 'warn', 'Needs a look', nl, g.waiting ? `${g.waiting} waiting` : 'All reviewed', can && g.pending ? h('button', { type: 'button', class: 'btn primary lb-hbtn', onclick: ev => { ev.preventDefault(); act(() => api(`/playlists/imports/${rep.id}/accept-all`, { method: 'POST', body: {} })); } }, `Accept all (${g.pending})`) : null, g.needs.map(needRow)) : null,
      miss ? sec('missing', 'bad', 'Not in your library', miss, 'Left out of the playlist — export the list to see what to add',
        h('a', { class: 'btn lb-hbtn', href: `/api/v1/playlists/imports/${rep.id}/missing.csv`, download: '', onclick: ev => ev.stopPropagation() }, ico('export'), 'Export CSV'),
        g.missing.map(x => h('div', { class: 'lb-miss' }, h('span', { class: 'ln' }, '#' + (x.index + 1)), h('span', { class: 'ell' }, h('b', null, x.entry.title || x.entry.location || 'Unknown'), h('span', { class: 'dim' }, x.entry.artist ? ' · ' + x.entry.artist : '')), h('span', { class: 'ell dim al' }, x.entry.album || ''), h('span', { class: 'd' }, x.entry.durationMs ? clock0(x.entry.durationMs) : '')))) : null,
      h('div', { class: 'lb-endnote' }, NOTE)];
    const y = d?.el.querySelector('.body')?.scrollTop; body.replaceChildren(...kids.filter(Boolean)); if (y != null) d.el.querySelector('.body').scrollTop = y;
  }
  let d = null; paint();
  d = dialog('Import report', body, [{ text: 'Done', cls: 'primary' }], { cls: 'lb-report' });
  d.el.querySelector('footer')?.prepend(h('span', { class: 'lb-foot-note' }, NOTE));
  return d;
}

// ---------- Pick another match ----------
export function openPick(S, rep, x, onPick) {
  const e = x.entry; let cands = [], sel = x.suggested?.id ?? null, t = 0;
  const list = h('div', { class: 'lb-cands', role: 'radiogroup', 'aria-label': 'Closest matches' }), head = h('h4', null, 'CLOSEST MATCHES');
  const q = h('input', { type: 'text', placeholder: 'Search your library…', 'aria-label': 'Search your library', oninput: () => { clearTimeout(t); t = setTimeout(load, 250); } });
  const paint = () => {
    list.replaceChildren(...(cands.length ? cands.map(c => { const fi = fmtInfo(c), on = c.id === sel;
      return h('div', { class: 'lb-cand' + (on ? ' sel' : ''), role: 'radio', tabindex: '0', 'aria-checked': String(on), onclick: () => { sel = c.id; paint(); }, onkeydown: ev => { if (ev.key === ' ' || ev.key === 'Enter') { ev.preventDefault(); sel = c.id; paint(); } } },
        h('span', { class: 'rad' }), cover(null, 'sm', '♪', { album: c.album, artist: c.artist }),
        h('div', { class: 't' }, h('div', { class: 't1 ell' }, c.title, c.id === x.suggested?.id ? h('span', { class: 'lb-tag' }, pill('Suggested', 'accent')) : null), h('div', { class: 't2 ell' }, [c.artist, c.album].filter(Boolean).join(' · ')),
          h('div', { class: 'path', title: c.path }, h('bdi', null, c.path)), h('div', { class: 'lb-mini' }, pill(fi.fmt, fi.lossless ? 'ok' : ''), h('span', { class: 'dim small' }, fi.line))),
        h('div', { class: 'meta' }, pill(fi.fmt, fi.lossless ? 'ok' : ''), h('span', { class: 'dim small' }, fi.line))); }) : [h('p', { class: 'dim small' }, q.value.trim() ? 'No songs match that search.' : 'Nothing close. Search your library above.')]));
  };
  async function load() {
    const s = q.value.trim(); head.textContent = s ? 'SEARCH RESULTS' : 'CLOSEST MATCHES';
    try { cands = await api(`/playlists/imports/${rep.id}/items/${x.index}/candidates${s ? '?q=' + encodeURIComponent(s) : ''}`) || []; } catch (er) { cands = []; toast(er.message, true); }
    if (!cands.some(c => c.id === sel)) sel = cands[0]?.id ?? null; paint();
  }
  const body = h('div', null, h('div', { class: 'for' }, h('div', { class: 'lbl' }, 'LOOKING FOR · LINE ' + (x.index + 1)), h('div', { class: 'ti' }, e.title || e.location || 'Unknown'),
    h('div', { class: 'dim small' }, [e.artist, e.album, e.durationMs ? clock0(e.durationMs) : ''].filter(Boolean).join(' · '))), q, head, list);
  const d = dialog('Pick another match', body, [{ text: 'Use this one', cls: 'primary', onclick: async () => { if (sel == null) { toast('Pick a song first.', true); return false; } await onPick(sel); } }, { text: 'Cancel' }], { cls: 'lb-pick' });
  load(); return d;
}

// ---------- the playlist ⋯ menu ----------
export function playlistMenuItems(p, can) {
  return [
    { id: 'play', ic: 'play', label: 'Play', disabled: !can || !p.count },
    { id: 'shuffle', label: 'Shuffle', disabled: !can || !p.count },
    { sep: true },
    p.imported ? { id: 'report', label: 'Re-open import report' } : null,
    { id: 'm3u8', label: 'Export as M3U8', disabled: !p.count },
    { id: 'csv', label: 'Export as CSV', disabled: !p.count },
    { sep: true },
    { id: 'rename', ic: 'rename', label: 'Rename', disabled: !can },
    { id: 'delete', ic: 'del', label: 'Delete', danger: true, disabled: !can },
  ].filter(Boolean);
}
function download(url) { const a = h('a', { href: url, download: '', style: 'display:none' }); document.body.append(a); a.click(); setTimeout(() => a.remove(), 0); }
export function openPlaylistMenu(S, p, from, onChange) {
  const can = S?.auth && S.auth.role !== 'view';
  const run = async it => {
    try {
      if (it.id === 'play') await api('/stream/play', { method: 'POST', body: { kind: 'playlist', id: p.id } });
      else if (it.id === 'shuffle') { await api('/stream/shuffle', { method: 'POST', body: { on: true } }); await api('/stream/play', { method: 'POST', body: { kind: 'playlist', id: p.id, index: Math.floor(Math.random() * Math.max(1, p.count)) } }); }   // shuffle on, start on a random song
      else if (it.id === 'report') openReport(S, { playlistId: p.id }, onChange);
      else if (it.id === 'm3u8' || it.id === 'csv') download(exportUrl(p.id, it.id));
      else if (it.id === 'rename') renamePlaylist(p, onChange);
      else if (it.id === 'delete') { if (await ask('Delete playlist', `Delete the playlist “${p.name}”? The songs stay in your library.`, { ok: 'Delete', danger: true })) { await api('/playlists/' + p.id, { method: 'DELETE' }); toast('Deleted'); onChange?.(); } }
    } catch (e) { toast(e.message, true); }
  };
  const items = playlistMenuItems(p, can);
  if (isPhone()) return openSongSheet({ item: { title: p.name, artist: `${p.count} song${p.count === 1 ? '' : 's'}${p.importedFrom ? ' · Imported from ' + p.importedFrom : ''}` }, label: 'Playlist actions', items: () => items.filter(x => !x.sep), run, from });
  const r = from.getBoundingClientRect();
  return openCtx(r.right, r.bottom + 2, items.map(it => it.sep ? it : { ...it, onclick: () => run(it) }), { label: p.name, from });
}
function renamePlaylist(p, onChange) {
  const inp = h('input', { type: 'text', value: p.name, maxlength: 80, 'aria-label': 'Playlist name' });
  dialog('Rename playlist', inp, [{ text: 'Rename', cls: 'primary', onclick: async () => { const name = inp.value.trim(); if (!name) { toast('Type a name first.', true); return false; } try { await api('/playlists/' + p.id, { method: 'PUT', body: { name } }); toast('Renamed'); onChange?.(); } catch (e) { toast(e.message, true); return false; } } }, { text: 'Cancel' }]);
  setTimeout(() => { inp.focus(); inp.select(); }, 0);
}

