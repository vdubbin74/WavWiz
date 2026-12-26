// HWMP-170 (Trevor, Dec 24 2026: "Can we have a way to import and export playlists"): Premium playlist import and export.
// Import playlist button on the Playlists page (phone and desktop) -> file picker (M3U / M3U8 / PLS / XSPF / CSV) -> POST /playlists/import,
// then a simple Premium result (matched / need a look / not in your library) with the import report (Accept / Pick another / Skip / Undo,
// Accept all, export the missing list). Playlist menu: Export as M3U8 / Export as CSV (GET /playlists/{id}/export) and Re-open import report.
// Same API calls as the classic controls (js/plimport.js). Premium panel on the desktop, Premium bottom sheet on the phone; no browser <dialog>.
import { api } from '/js/util.js';

const ACCEPT = '.m3u,.m3u8,.pls,.xspf,.csv,audio/x-mpegurl,audio/mpegurl,application/vnd.apple.mpegurl,audio/x-scpls,application/xspf+xml,text/csv';
const EXTS = ['m3u', 'm3u8', 'pls', 'xspf', 'csv', 'txt'];
const extOf = n => { const m = /\.([a-z0-9]+)$/i.exec(String(n || '')); return m ? m[1].toLowerCase() : ''; };
const pl = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
const toBase64 = buf => { const b = new Uint8Array(buf); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); };
const standalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

export function installPlio5(ctx) {
  const { S, esc, I, isPhone, toast, placeAt, anchorPoint, refreshPlaylists } = ctx;
  const canEdit = () => (S.auth?.role || 'view') !== 'view';

  // ---------- Premium panel (desktop) / bottom sheet (phone) ----------
  let host = null;
  function closePanel() { if (!host) return; const h = host; host = null; document.removeEventListener('keydown', h.onEsc, true); document.removeEventListener('pointerdown', h.outside, true); h.el.remove(); }
  function openPanel(title, at) {
    closePanel();
    const phone = isPhone(), el = document.createElement('div');
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', title);
    const head = '<div class="pm-pn-h"><b class="plio-title">' + esc(title) + '</b><button type="button" class="pm-pn-x" aria-label="Close">✕</button></div>';
    if (phone) { el.className = 'pm-sheet plio5host'; el.innerHTML = '<div class="pm-sheet-bg"></div><div class="glass pm-pop pm-sheet-c plio5"><div class="pm-sheet-grip"></div>' + head + '<div class="plio-body"></div><div class="plio-foot"></div></div>'; }
    else { el.className = 'glass pm-pop pm-panel plio5 plio5host'; el.innerHTML = head + '<div class="plio-body"></div><div class="plio-foot"></div>'; }
    document.body.append(el);
    const h = { el, phone };
    h.onEsc = e => { if (e.key === 'Escape' && host === h) { e.stopPropagation(); closePanel(); } };
    h.outside = e => { if (!el.isConnected) { document.removeEventListener('pointerdown', e && null); return; } if (!phone && !el.contains(e.target) && !e.target.closest?.('.pm-pop')) closePanel(); };
    document.addEventListener('keydown', h.onEsc, true);
    if (phone) el.querySelector('.pm-sheet-bg').onclick = closePanel; else setTimeout(() => host === h && document.addEventListener('pointerdown', h.outside, true));
    el.querySelector('.pm-pn-x').onclick = closePanel;
    host = h;
    if (!phone) placeAt(el, at || anchorPoint());
    const P = { el, at: at || anchorPoint(), body: el.querySelector('.plio-body'), foot: el.querySelector('.plio-foot'), setTitle: t => { el.querySelector('.plio-title').textContent = t; el.setAttribute('aria-label', t); },
      replace() { if (!phone) placeAt(el, P.at); } };
    return P;
  }

  // ---------- saving a file (export) ----------
  /** Fetches the file, then: iPhone / iPad Home Screen app -> the iOS share sheet (Save to Files); elsewhere -> a normal download. */
  async function saveUrl(url, fallbackName) {
    let res;
    try { res = await fetch(url, { credentials: 'same-origin' }); } catch { return toast('Cannot reach the WavWiz server.', true); }
    if (!res.ok) { let m = 'Could not export (' + res.status + ').'; try { m = (await res.json()).error || m; } catch { } return toast(m, true); }
    const blob = await res.blob(), cd = res.headers.get('content-disposition') || '';
    const star = /filename\*=UTF-8''([^;]+)/i.exec(cd), plain = /filename="([^"]+)"/i.exec(cd);
    let name = fallbackName; try { name = star ? decodeURIComponent(star[1]) : plain ? plain[1] : fallbackName; } catch { }
    const apple = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (apple && standalone() && navigator.canShare) {
      const file = new File([blob], name, { type: blob.type || 'application/octet-stream' });
      if (navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file] }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
      }
    }
    const a = document.createElement('a'), obj = URL.createObjectURL(blob);
    a.href = obj; a.download = name; a.style.display = 'none'; document.body.append(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(obj); a.remove(); }, 4000);
    toast('Saved ' + name);
  }
  const safeName = n => String(n || 'playlist').replace(/[<>:"/\\|?*]/g, '_');
  function exportPlaylist(p, fmt) { return saveUrl('/api/v1/playlists/' + p.id + '/export?format=' + (fmt === 'csv' ? 'csv' : 'm3u8'), safeName(p.name) + '.' + (fmt === 'csv' ? 'csv' : 'm3u8')); }

  // ---------- import ----------
  let picker = null;
  function chooseFile() {
    if (!canEdit()) return toast('Your access is view-only.', true);
    picker?.remove();
    picker = document.createElement('input'); picker.type = 'file'; picker.accept = ACCEPT;
    picker.style.cssText = 'position:fixed;left:-9999px;width:1px;height:1px;opacity:0'; picker.setAttribute('aria-hidden', 'true'); picker.tabIndex = -1;
    picker.onchange = () => { const f = picker.files?.[0]; picker.remove(); picker = null; if (f) importFile(f); };
    document.body.append(picker); picker.click();
  }
  function errorPanel(title, lines) {
    const p = openPanel(title);
    p.body.innerHTML = lines.map(t => '<p class="plio-p">' + esc(t) + '</p>').join('');
    p.foot.innerHTML = '<button type="button" data-c>Close</button><button type="button" class="pri" data-again>Choose another file</button>';
    p.foot.querySelector('[data-c]').onclick = closePanel; p.foot.querySelector('[data-again]').onclick = () => { closePanel(); chooseFile(); };
    p.replace();
  }
  async function importFile(file) {
    const e = extOf(file.name);
    if (e && !EXTS.includes(e)) return errorPanel('WavWiz can’t read that kind of file', ['“' + file.name + '” isn’t an M3U, M3U8, PLS, XSPF or CSV playlist.', 'If it came from Spotify, Apple Music or YouTube, convert it to CSV first (TuneMyMusic and Soundiiz both do), then import the CSV.']);
    if (file.size === 0) return errorPanel('That file is empty', ['“' + file.name + '” doesn’t have any songs in it.', 'Export the playlist again from the app it came from, then choose the new file.']);
    if (file.size > 8_000_000) return toast('That file is too large to import (8 MB max).', true);
    let r;
    try { r = await api('/playlists/import', { method: 'POST', body: { base64: toBase64(await file.arrayBuffer()), fileName: file.name } }); }
    catch (er) {
      const m = String(er.message || '');
      if (/empty|No songs were found/i.test(m)) return errorPanel('That file is empty', ['“' + file.name + '” doesn’t have any songs in it.', 'Export the playlist again from the app it came from, then choose the new file.']);
      if (/Use an M3U|M3U8, PLS, XSPF or CSV/i.test(m)) return errorPanel('WavWiz can’t read that kind of file', ['“' + file.name + '” isn’t an M3U, M3U8, PLS, XSPF or CSV playlist.']);
      if (/XSPF/i.test(m)) return errorPanel('That XSPF file can’t be read', ['“' + file.name + '” looks damaged.', 'Export it again from the original app, or save it as M3U8 and import that instead.']);
      return toast(m, true);
    }
    await refreshPlaylists?.();
    showResult(r);
  }

  const groups = rep => {
    const it = rep?.items || [];
    return { matched: it.filter(x => x.status === 'matched' || x.status === 'radio'),
      needs: it.filter(x => x.status === 'loose' || x.status === 'skipped' || x.status === 'accepted'),
      missing: it.filter(x => x.status === 'missing') };
  };
  const songOf = x => { const t = x.track || x.entry || {}; return '<b>' + esc(t.title || x.entry?.location || 'Unknown') + '</b>' + (t.artist ? '<span class="dim"> · ' + esc(t.artist) + '</span>' : ''); };

  function showResult(r) {
    const rep = r.report || {}, g = groups(rep), name = rep.name || 'the playlist';
    const p = openPanel('Playlist imported');
    const loose = g.needs.filter(x => x.status === 'loose').length;
    p.body.innerHTML = '<div class="plio-name">' + esc(name) + '</div>' +
      '<div class="plio-sum"><span class="ok">✓ ' + pl(r.matched ?? g.matched.length, 'song') + ' matched</span>' +
      (loose ? '<span class="warn">' + pl(loose, 'song') + ' need' + (loose === 1 ? 's' : '') + ' a look</span>' : '') +
      (g.missing.length ? '<span class="bad">' + pl(g.missing.length, 'song') + ' not in your library</span>' : '') + '</div>' +
      (g.missing.length ? '<div class="plio-lbl">NOT IN YOUR LIBRARY</div><div class="plio-list">' + g.missing.map(x => '<div class="plio-row"><span class="ln">#' + (x.index + 1) + '</span><span class="t">' + songOf({ entry: x.entry }) + '</span></div>').join('') + '</div>' : '') +
      (!loose && !g.missing.length ? '<p class="plio-p dim">Every song in the file was found and added to the playlist.</p>' : '<p class="plio-p dim">Matched songs are saved in the playlist.' + (loose ? ' Songs that need a look are close matches you can accept or change.' : '') + '</p>');
    p.foot.innerHTML = (loose || g.missing.length || g.needs.length ? '<button type="button" data-rep>See import report</button>' : '') + '<button type="button" class="pri" data-done>Done</button>';
    p.foot.querySelector('[data-done]').onclick = closePanel;
    const rb = p.foot.querySelector('[data-rep]'); if (rb) rb.onclick = () => showReport(rep);
    p.replace();
  }

  // ---------- import report ----------
  async function openReportFor(playlistId) {
    try { showReport(await api('/playlists/' + playlistId + '/import-report')); } catch (e) { toast(e.message, true); }
  }
  function showReport(rep, pick) {
    const p = openPanel('Import report');
    const paint = () => {
      if (pick) return paintPick();
      const g = groups(rep), m = g.matched.length, nl = g.needs.length, miss = g.missing.length, edit = canEdit();
      const pending = g.needs.filter(x => x.status === 'loose' && x.suggested).length;
      const btn = (x, a, label, pri) => '<button type="button" class="' + (pri ? 'pri' : '') + '" data-a="' + a + '" data-i="' + x.index + '"' + (a === 'accept' && !x.suggested ? ' disabled' : '') + '>' + label + '</button>';
      const needRow = x => {
        const t = x.status === 'accepted' ? x.track : x.suggested;
        const state = x.status === 'accepted' ? '<span class="ok">✓ Accepted</span>' + (edit ? btn(x, 'undo', 'Undo') : '')
          : x.status === 'skipped' ? '<span class="dim">Skipped</span>' + (edit ? btn(x, 'undo', 'Undo') : '')
          : edit ? btn(x, 'accept', 'Accept', true) + btn(x, 'pick', 'Pick another') + btn(x, 'skip', 'Skip') : '';
        return '<div class="plio-need"><div class="plio-from"><span class="plio-lbl">FROM YOUR FILE · LINE ' + (x.index + 1) + '</span>' + songOf({ entry: x.entry }) + '</div>' +
          '<div class="plio-sugg"><span class="plio-lbl">' + (x.status === 'accepted' && x.how === 'picked' ? 'YOUR PICK' : 'SUGGESTED IN YOUR LIBRARY') + '</span>' + (t ? songOf({ track: t }) : '<span class="dim">Nothing close in your library</span>') + '</div>' +
          '<div class="plio-acts">' + state + '</div></div>';
      };
      p.body.innerHTML = '<div class="plio-name">' + esc(rep.name) + '</div><div class="plio-src dim">' + esc([rep.fileName, String(rep.format || '').toUpperCase(), pl(rep.items.length, 'entry').replace('entrys', 'entries')].filter(Boolean).join(' · ')) + '</div>' +
        '<div class="plio-sum"><span class="ok">✓ ' + m + ' matched</span>' + (nl ? '<span class="warn">' + nl + ' need a look</span>' : '') + (miss ? '<span class="bad">' + miss + ' not in library</span>' : '') + '</div>' +
        (nl ? '<div class="plio-lbl plio-sech">NEEDS A LOOK' + (edit && pending ? '<button type="button" class="pri" data-all>Accept all (' + pending + ')</button>' : '') + '</div>' + g.needs.map(needRow).join('') : '') +
        (miss ? '<div class="plio-lbl plio-sech">NOT IN YOUR LIBRARY<button type="button" data-miss>Export list</button></div><div class="plio-list">' + g.missing.map(x => '<div class="plio-row"><span class="ln">#' + (x.index + 1) + '</span><span class="t">' + songOf({ entry: x.entry }) + '</span></div>').join('') + '</div>' : '') +
        '<details class="plio-matched"><summary>Matched · ' + m + '</summary><div class="plio-list">' + (g.matched.map(x => '<div class="plio-row"><span class="ln">#' + (x.index + 1) + '</span><span class="t">' + songOf(x) + '</span></div>').join('') || '<div class="plio-row dim">Nothing matched exactly.</div>') + '</div></details>';
      p.foot.innerHTML = '<button type="button" class="pri" data-done>Done</button>';
      p.foot.querySelector('[data-done]').onclick = closePanel;
      p.replace();
    };
    const act = async (i, a, trackId) => { try { const r = await api('/playlists/imports/' + rep.id + '/items/' + i, { method: 'POST', body: { action: a, trackId } }); if (r?.report) rep = r.report; await refreshPlaylists?.(); } catch (e) { toast(e.message, true); } pick = null; paint(); };
    let cands = [], sel = null, timer = 0, q = '';
    async function loadCands() {
      try { cands = await api('/playlists/imports/' + rep.id + '/items/' + pick.index + '/candidates' + (q ? '?q=' + encodeURIComponent(q) : '')) || []; } catch (e) { cands = []; toast(e.message, true); }
      if (!cands.some(c => c.id === sel)) sel = cands[0]?.id ?? null;
      const list = p.body.querySelector('.plio-cands'); if (!list) return;
      list.innerHTML = cands.length ? cands.map(c => '<div class="plio-cand' + (c.id === sel ? ' sel' : '') + '" role="radio" tabindex="0" aria-checked="' + (c.id === sel) + '" data-c="' + c.id + '"><span class="rad"></span><span class="t"><b>' + esc(c.title) + '</b><small class="dim">' + esc([c.artist, c.album].filter(Boolean).join(' · ')) + '</small></span></div>').join('')
        : '<p class="plio-p dim">' + (q ? 'No songs match that search.' : 'Nothing close. Search your library above.') + '</p>';
      p.replace();   // the list arrived after the panel was placed: keep it on screen
    }
    function paintPick() {
      const e = pick.entry;
      p.setTitle('Pick another match');
      p.body.innerHTML = '<div class="plio-from"><span class="plio-lbl">LOOKING FOR · LINE ' + (pick.index + 1) + '</span>' + songOf({ entry: e }) + '</div>' +
        '<input type="text" class="plio-q" placeholder="Search your library…" aria-label="Search your library">' +
        '<div class="plio-lbl">' + (q ? 'SEARCH RESULTS' : 'CLOSEST MATCHES') + '</div><div class="plio-cands" role="radiogroup" aria-label="Closest matches"></div>';
      p.foot.innerHTML = '<button type="button" data-back>Back</button><button type="button" class="pri" data-use>Use this one</button>';
      p.foot.querySelector('[data-back]').onclick = () => { pick = null; p.setTitle('Import report'); paint(); };
      p.foot.querySelector('[data-use]').onclick = () => { if (sel == null) return toast('Pick a song first.', true); act(pick.index, 'pick', sel); };
      const inp = p.body.querySelector('.plio-q'); inp.value = q;
      inp.oninput = () => { q = inp.value.trim(); clearTimeout(timer); timer = setTimeout(loadCands, 250); };
      loadCands(); p.replace();
    }
    p.el.addEventListener('click', async ev => {
      const c = ev.target.closest('[data-c]'); if (c) { sel = +c.dataset.c; p.body.querySelectorAll('.plio-cand').forEach(x => { const on = x === c; x.classList.toggle('sel', on); x.setAttribute('aria-checked', String(on)); }); return; }
      if (ev.target.closest('[data-all]')) { try { const r = await api('/playlists/imports/' + rep.id + '/accept-all', { method: 'POST', body: {} }); if (r?.report) rep = r.report; await refreshPlaylists?.(); } catch (e) { toast(e.message, true); } return paint(); }
      if (ev.target.closest('[data-miss]')) return saveUrl('/api/v1/playlists/imports/' + rep.id + '/missing.csv', safeName(rep.name + ' - not in library') + '.csv');
      const b = ev.target.closest('button[data-a]'); if (!b) return;
      const i = +b.dataset.i;
      if (b.dataset.a === 'pick') { pick = rep.items.find(x => x.index === i); sel = pick?.suggested?.id ?? null; q = ''; return paint(); }
      act(i, b.dataset.a);
    });
    paint();
  }

  // ---------- markup / menu items ----------
  const importIco = (s = 14) => '<svg viewBox="0 0 24 24" width="' + s + '" height="' + s + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14"/></svg>';
  /** Desktop: Import playlist next to New playlist. */
  const desktopBtn = () => canEdit() ? '<span class="btn sm ghost plio-imp" role="button" tabindex="0" data-act="plimport">' + importIco() + 'Import playlist</span>' : '';
  /** Phone: a row above the playlist tiles with New playlist + Import playlist (the phone had no New playlist button before). */
  const phoneRow = () => canEdit() ? '<div class="plio-phrow"><span class="btn sm" role="button" tabindex="0" data-act="newpl">' + I('plus', 14) + 'New playlist</span><span class="btn sm ghost plio-imp" role="button" tabindex="0" data-act="plimport">' + importIco() + 'Import playlist</span></div>' : '';
  function menuItems(p) {
    if (!p || p.smart) return [];
    return [...(p.imported ? [{ label: 'Import report…', icon: 'list', run: () => openReportFor(p.id) }] : []),
      { label: 'Export as M3U8', icon: 'folder', run: () => exportPlaylist(p, 'm3u8') },
      { label: 'Export as CSV', icon: 'folder', run: () => exportPlaylist(p, 'csv') }, '-'];
  }
  return { chooseFile, openReportFor, exportPlaylist, desktopBtn, phoneRow, menuItems, closePanel };
}
