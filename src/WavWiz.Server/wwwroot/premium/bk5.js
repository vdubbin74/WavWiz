// WavWiz Premium r5 Settings › This computer › Backup on the real backup APIs (admin only):
// POST /backup/now, GET /backup (export file), POST /backup/preview + /backup/import (file; PC only), GET /backup/list,
// POST /backup/preview-saved + /backup/restore-saved {name} (the server saves a "before restore" snapshot first; Undo restores that one).
// Renders: desktop-settings-backup, desktop-settings-restore-backup (popover at the Restore… button), phone-settings-backup(-2), phone-restore-backup (sheet).
export function installBk5(ctx) {
  const { api, esc, I, toast, render, isAdmin, isPhone, panel, needAdmin, look } = ctx;
  const D = { list: null, loading: false, undo: '' };
  async function load() { if (D.loading) return; D.loading = true; D.list = await api('/backup/list').catch(() => []); D.loading = false; render(); }
  const when = iso => { const d = new Date(iso), t = new Date(), y = new Date(t); y.setDate(t.getDate() - 1);
    const tm = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    return d.toDateString() === t.toDateString() ? 'Today ' + tm : d.toDateString() === y.toDateString() ? 'Yesterday ' + tm : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + ', ' + tm; };
  const card = (t, d, body, cls = '') => '<div class="card s5c bk5c' + cls + '"><div class="row" style="gap:10px"><h3 class="grow">' + t + '</h3>' + (isAdmin() ? '' : '<span class="chip">Admin</span>') + '</div>' + (d ? '<div class="d">' + d + '</div>' : '') + body + '</div>';
  const line = (t, s, b) => '<div class="tgl"><div class="grow"><b>' + t + '</b><small>' + s + '</small></div>' + b + '</div>';
  function page() {
    if (D.list === null && isAdmin()) load();
    const list = D.list || [];
    const rows = list.length ? list.map(x => '<div class="bk5row"><span class="ic">' + I('clock', 15) + '</span><div class="grow"><b>' + esc(when(x.createdAt)) + '</b><small>' + (x.kind === 'before-restore' ? 'Saved before a restore' : 'Back up now') + ' · ' + Math.max(1, Math.round((x.size || 0) / 1024)) + ' KB</small></div><button class="btn sm" data-bk5="restore" data-v="' + esc(x.name) + '" data-l="' + esc(when(x.createdAt)) + '">Restore…</button></div>').join('')
      : '<div class="d">' + (isAdmin() ? (D.list === null ? 'Loading…' : 'No saved backups yet. Use Back up now first.') : 'Only an administrator can see backups.') + '</div>';
    return '<div class="bk5grid">' +
      card('Back up now', 'Settings, playlists, scenes, schedules, alarms, EQ presets, device names and delays. Never passwords, certificates or tokens.',
        line('Save a backup on the server PC', 'The last 10 are kept there.', '<button class="btn pri" data-bk5="now">' + I('check', 15) + ' Back up now</button>')) +
      card('Export or import a file', 'Move your setup to another PC, or bring in a backup from an older WavWiz.',
        line('Export settings', 'Save one .wavwizbackup file', '<button class="btn sm" data-bk5="export">Export settings…</button>') +
        (isPhone() ? '' : line('Import settings', 'Choose a .wavwizbackup file, check what changes, then restore', '<button class="btn sm" data-bk5="import">Import settings…</button>')) + '<input type="file" accept=".wavwizbackup" hidden data-bk5file>') +
      card('Saved backups on this PC', 'Newest first. You can undo a restore right after it finishes.', (D.undo ? '<div class="sh5warn">Restore finished. ' + '<button class="btn sm" data-bk5="undo">Undo restore</button></div>' : '') + '<div class="bk5list">' + rows + '</div>', ' bk5wide') +
      card('Reset sections', 'Advanced', line('Reset a section to its defaults', 'Appearance, Library view and other sections each have a Reset this section button.', '<button class="btn sm" data-bk5="reset">Choose…</button>'), ' bk5wide') + '</div>';
  }
  const fmtPv = pv => '<table class="tbl bk5tbl"><tr><th></th><th>Now</th><th>In the backup</th></tr>' + (pv.sections || []).filter(s => s.current || s.incoming).map(s => '<tr><td>' + esc(s.label) + '</td><td>' + s.current + '</td><td>' + s.incoming + '</td></tr>').join('') + '</table>' +
    (pv.songsNotInLibrary ? '<div class="d">' + pv.songsNotInLibrary + ' playlist songs are not in this library yet.</div>' : '') + ((pv.needPairing || []).length ? '<div class="d">Pair again after restoring: ' + pv.needPairing.map(esc).join(', ') + '.</div>' : '');
  async function confirmRestore(at, title, sub, preview, doIt) {
    let pv; try { pv = await preview(); } catch (e) { return toast(e.message, true); }
    const pn = panel(title, at); pn.p.classList.add('acc-form', 'bk5pop'); pn.body.classList.add('accf'); pn.p.querySelector('.pm-sheet-c')?.classList.add('bk5pop');
    pn.body.innerHTML = '<div class="d">' + sub + (pv.appVersion ? ' (WavWiz ' + esc(pv.appVersion) + ')' : '') + '. These parts are replaced:</div>' + fmtPv(pv) +
      '<div class="pf"><button class="btn ghost" data-x>Cancel</button><button class="btn pri" data-go>Restore</button></div>';
    pn.body.querySelector('[data-x]').onclick = pn.close;
    pn.body.querySelector('[data-go]').onclick = async () => { try { const r = await doIt(); pn.close(); D.undo = r?.undo || ''; toast('Backup restored' + (r?.songsNotInLibrary ? ' · ' + r.songsNotInLibrary + ' songs not in this library' : '')); D.list = null; load(); } catch (e) { toast(e.message, true); } };
    pn.fit();
  }
  async function download(path, name) {
    const r = await fetch('/api/v1' + path, { credentials: 'same-origin' }); if (!r.ok) throw new Error('Could not download (' + r.status + ').');
    const url = URL.createObjectURL(await r.blob()); const a = document.createElement('a'); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
  async function act(el, ev) {
    const k = el.dataset.bk5, r = el.getBoundingClientRect(), at = { x: r.left, y: r.bottom + 6 };
    if (!isAdmin()) { if (needAdmin) needAdmin(at, 'Backups need the administrator. Enter the administrator password.', () => render()); return; }
    try {
      if (k === 'now') { const x = await api('/backup/now', { method: 'POST' }); toast('Backup saved on the server PC' + (x?.createdAt ? ', ' + when(x.createdAt) : '')); D.list = null; return load(); }
      if (k === 'export') { await download('/backup', 'WavWiz-' + new Date().toISOString().slice(0, 10) + '.wavwizbackup'); return toast('Settings exported'); }
      if (k === 'import') { const f = document.querySelector('[data-bk5file]'); f.onchange = async () => { const file = f.files?.[0]; f.value = ''; if (!file) return; const raw = await file.arrayBuffer();
          confirmRestore(at, 'Import settings', 'From ' + esc(file.name), () => api('/backup/preview', { method: 'POST', raw }), () => api('/backup/import', { method: 'POST', raw })); }; return f.click(); }
      if (k === 'restore') { const name = el.dataset.v; return confirmRestore(at, 'Restore backup', 'Backup from ' + esc(el.dataset.l || name), () => api('/backup/preview-saved', { method: 'POST', body: { name } }), () => api('/backup/restore-saved', { method: 'POST', body: { name } })); }
      if (k === 'undo') { const name = D.undo; return confirmRestore(at, 'Undo restore', 'Settings saved just before the restore', () => api('/backup/preview-saved', { method: 'POST', body: { name } }), () => api('/backup/restore-saved', { method: 'POST', body: { name } })).then(() => { }); }
      if (k === 'reset') { const pn = panel('Reset sections', at); pn.body.classList.add('accf');
        const SECT = [['look', 'Appearance', 'Theme, Now Playing style, display size (this device)'], ['libview', 'Library view', 'Tiles or list, tile size, sort, remember per tab (this device)'],
          ['sound', 'Sound', 'Crossfade, volume leveling, streaming quality, Announce and receiver levels'], ['delays', 'Zones advanced', 'Delay defaults and calibration test level / microphone'], ['qlock', 'Queue lock', 'Unlock the queue on this device']];
        const SRV = { sound: { 'playback.crossfadeSec': 0, 'playback.replayGain': 'off', 'playback.streamRate': '48000', 'announce.chime': true, 'announce.levelDb': 0, 'airplay.levelDb': 0, 'spotify.levelDb': 0, 'live.limiter': true },
          delays: { 'bt.defaultLatencyMs': 200, 'wired.defaultLatencyMs': 0, 'calibration.testLevelDb': -20, 'calibration.micDefault': 'pc' } };
        pn.body.innerHTML = '<div class="d">Each reset changes only that section.</div>' + SECT.map(([k, t, s]) => '<div class="tgl"><div class="grow"><b>' + t + '</b><small>' + s + '</small></div><button class="btn sm" data-rs="' + k + '">Reset</button></div>').join('');
        pn.body.addEventListener('click', async e => { const btn = e.target.closest('[data-rs]'); if (!btn) return; const k = btn.dataset.rs, t = SECT.find(x => x[0] === k)[1];
          if (btn.dataset.sure !== '1') { btn.dataset.sure = '1'; btn.textContent = 'Reset ' + t + '?'; return; }
          try { if (SRV[k]) await api('/settings', { method: 'PUT', body: SRV[k] }); else look?.reset?.(k); toast(t + ' reset to default'); pn.close(); render(); } catch (x) { toast(x.message, true); } });
        return pn.fit(); }
    } catch (e) { toast(e.message, true); }
  }
  return { page, act, reload: () => { D.list = null; return load(); } };
}
