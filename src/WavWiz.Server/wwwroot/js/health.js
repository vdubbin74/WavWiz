// 0.8.2 Library health: duplicates (with the file worth keeping marked), songs missing artist / title / album, albums with no cover,
// files WavWiz could not read, and the songs you hid. WavWiz NEVER deletes or moves a file: the strongest action is Hide (a WavWiz list,
// undone with Show again) plus a CSV list you can work through yourself. Fix tags hands the songs to the tag & art editor.
import { h, api, toast, ask } from './util.js';
import { canControl, isAdmin, ADMIN_HINT } from './ui.js';
import { trackArt } from './art.js';

export const HEALTH_SECTIONS = [['duplicates', 'Duplicates'], ['missingTags', 'Missing tags'], ['missingArt', 'Missing art'], ['broken', 'Unreadable files'], ['hidden', 'Hidden']];
const fmtSize = b => !b ? '' : b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : b >= 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.round(b / 1e3) + ' KB';
const fmtLen = ms => { const s = Math.round((ms || 0) / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
export const folderOf = p => { const s = String(p || ''), i = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\')); return i > 0 ? s.slice(0, i) : s; };
const fileOf = p => { const s = String(p || ''), i = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\')); return s.slice(i + 1); };
/** "Open folder": the server is a background service and cannot open Explorer on your screen, so the folder opens in WavWiz's own Folders view. */
export const openFolder = folder => window.dispatchEvent(new CustomEvent('wavwiz:openfolder', { detail: { folder } }));
async function copyPath(p) { try { await navigator.clipboard.writeText(p); toast('Path copied'); } catch { toast(p); } }

export function healthView(S) {
  const root = h('div', { class: 'hl-root' });
  let tab = 'duplicates', rep = null, busy = false;
  const admin = () => isAdmin(S);
  const adminBtn = (txt, on, cls = 'btn sm') => h('button', { type: 'button', class: cls + (admin() ? '' : ' ro'), disabled: !admin() || undefined, title: admin() ? undefined : ADMIN_HINT, onclick: on }, txt);
  const fixTags = (ids, title) => import('./tagedit.js').then(m => m.openTagEditor(S, ids, { title, onSaved: () => draw() }));
  async function hide(ids, paths, what) {
    if (!(await ask('Hide from the library?', `${what} will no longer show in WavWiz. The file stays where it is on disk - nothing is deleted. You can show it again from Hidden.`, { ok: 'Hide' }))) return;
    try { const r = await api('/library/hide', { method: 'POST', body: { ids, paths, reason: tab } }); toast(`Hidden: ${r.hidden}`); draw(); } catch (e) { toast(e.message, true); }
  }
  async function unhide(paths) { try { const r = await api('/library/unhide', { method: 'POST', body: { paths } }); toast(`Back in the library: ${r.shown}`); draw(); } catch (e) { toast(e.message, true); } }
  const folderBtns = p => [h('button', { type: 'button', class: 'btn sm', onclick: () => openFolder(folderOf(p)) }, 'Open folder'), h('button', { type: 'button', class: 'btn sm', onclick: () => copyPath(p) }, 'Copy path')];

  const dupCard = g => h('div', { class: 'card hl-dup' },
    h('div', { class: 'hl-dhead' }, h('b', { class: 'ell' }, g.title), h('span', { class: 'small dim ell' }, ` ${g.artist} · ${fmtLen(g.durationMs)} · ${g.files.length} copies`)),
    h('ul', { class: 'hl-files' }, g.files.map(f => h('li', { class: 'hl-file' + (f.keeper ? ' keep' : '') },
      h('img', { class: 'hl-art', src: trackArt(f.id, 96), alt: '', loading: 'lazy' }),
      h('div', { class: 't' }, h('div', { class: 't1 row' }, f.keeper ? h('span', { class: 'tag hl-keep' }, 'Keep') : null, h('span', { class: 'hl-q' }, f.quality), f.size ? h('span', { class: 'small dim' }, ' · ' + fmtSize(f.size)) : null, f.hasArt ? null : h('span', { class: 'small dim' }, ' · no cover')),
        h('div', { class: 't2 ell small', title: f.path }, f.album ? `${f.album} — ${fileOf(f.path)}` : fileOf(f.path)),
        h('div', { class: 'small dim ell hl-path', title: f.path }, f.folder)),
      h('div', { class: 'hl-acts row wrap' }, ...folderBtns(f.path), f.keeper ? null : adminBtn('Hide', () => hide([f.id], [], 'This copy')))))));

  const tagRow = t => h('li', { class: 'item hl-row' },
    h('div', { class: 't' }, h('div', { class: 't1 ell' }, t.title || fileOf(t.path)), h('div', { class: 't2 ell' }, [t.artist, t.album].filter(Boolean).join(' • ')),
      h('div', { class: 'small hl-miss' }, 'Missing: ' + t.missing.join(', ')), h('div', { class: 'small dim ell hl-path', title: t.path }, t.path)),
    h('div', { class: 'hl-acts row wrap' }, adminBtn('Fix tags', () => fixTags([t.id], t.title)), ...folderBtns(t.path), adminBtn('Hide', () => hide([t.id], [], 'This song'))));
  const artRow = a => h('li', { class: 'item hl-row' },
    h('span', { class: 'cover sm hl-noart', 'aria-hidden': 'true' }, '♫'),
    h('div', { class: 't' }, h('div', { class: 't1 ell' }, a.album), h('div', { class: 't2 ell' }, `${a.artist} • ${a.tracks} song${a.tracks === 1 ? '' : 's'}`), h('div', { class: 'small dim ell hl-path', title: a.folder }, a.folder)),
    h('div', { class: 'hl-acts row wrap' }, adminBtn('Add cover', () => fixTags(a.ids, a.album)), h('button', { type: 'button', class: 'btn sm', onclick: () => openFolder(a.folder) }, 'Open folder')));
  const brokenRow = b => h('li', { class: 'item hl-row' },
    h('div', { class: 't' }, h('div', { class: 't1 ell', title: b.path }, fileOf(b.path)), h('div', { class: 'small hl-err' }, b.error), h('div', { class: 'small dim ell hl-path', title: b.path }, folderOf(b.path))),
    h('div', { class: 'hl-acts row wrap' }, ...folderBtns(b.path), adminBtn('Hide', () => hide(b.id ? [b.id] : [], b.id ? [] : [b.path], 'This file'))));
  const hiddenRow = x => h('li', { class: 'item hl-row' },
    h('div', { class: 't' }, h('div', { class: 't1 ell' }, x.title || fileOf(x.path)), h('div', { class: 't2 ell' }, [x.artist, x.reason ? 'from ' + (HEALTH_SECTIONS.find(s => s[0] === x.reason)?.[1] || x.reason) : null].filter(Boolean).join(' • ')), h('div', { class: 'small dim ell hl-path', title: x.path }, x.path)),
    h('div', { class: 'hl-acts row wrap' }, adminBtn('Show again', () => unhide([x.path]))));

  const sectionBody = () => {
    const r = rep, n = r.counts;
    if (tab === 'duplicates') return r.duplicates.length ? [h('p', { class: 'small dim' }, `${n.duplicates} songs have more than one copy (${n.duplicateFiles} extra files). “Keep” marks the best one: lossless first, then higher bit rate, then the one with a cover.`), ...r.duplicates.map(dupCard)] : [h('p', { class: 'dim hl-none' }, 'No duplicates found.')];
    if (tab === 'missingTags') return r.missingTags.length ? [
      admin() && r.missingTags.length > 1 ? h('div', { class: 'row' }, adminBtn(`Fix tags for all ${Math.min(r.missingTags.length, 200)}`, () => fixTags(r.missingTags.slice(0, 200).map(t => t.id), ''), 'btn sm primary')) : null,
      h('ul', { class: 'list hl-list' }, r.missingTags.map(tagRow))] : [h('p', { class: 'dim hl-none' }, 'Every song has an artist, title and album.')];
    if (tab === 'missingArt') return r.missingArt.length ? [h('ul', { class: 'list hl-list' }, r.missingArt.map(artRow)), n.missingArt > r.missingArt.length ? h('p', { class: 'small dim' }, `Showing ${r.missingArt.length} of ${n.missingArt}.`) : null] : [h('p', { class: 'dim hl-none' }, 'Every album has a cover.')];
    if (tab === 'broken') return r.broken.length ? [h('ul', { class: 'list hl-list' }, r.broken.map(brokenRow))] : [h('p', { class: 'dim hl-none' }, 'WavWiz could read every file.')];
    return r.hidden.length ? [h('ul', { class: 'list hl-list' }, r.hidden.map(hiddenRow))] : [h('p', { class: 'dim hl-none' }, 'Nothing hidden.')];
  };
  function paint() {
    const n = rep.counts, cnt = { duplicates: n.duplicates, missingTags: n.missingTags, missingArt: n.missingArt, broken: n.broken, hidden: n.hidden };
    root.replaceChildren(
      h('div', { class: 'row wrap hl-head' }, h('h2', { class: 'grow hl-title' }, 'Library health'), h('span', { class: 'small dim' }, `${rep.tracks.toLocaleString()} songs checked`),
        h('a', { class: 'btn sm', href: '/api/v1/library/health.csv', download: 'wavwiz-library-health.csv' }, 'Download list (CSV)'),
        h('button', { type: 'button', class: 'btn sm', onclick: () => draw() }, 'Check again')),
      h('p', { class: 'small dim hl-note' }, rep.readOnlyNote),
      h('div', { class: 'tabs xtabs hl-tabs', role: 'tablist', 'aria-label': 'Library health' }, HEALTH_SECTIONS.map(([k, l]) =>
        h('button', { type: 'button', role: 'tab', 'data-k': k, class: tab === k ? 'on' : '', 'aria-selected': String(tab === k), onclick: () => { tab = k; paint(); } }, l, h('span', { class: 'hl-n' + (cnt[k] ? ' some' : '') }, String(cnt[k] ?? 0))))),
      h('div', { class: 'hl-body', 'data-k': tab }, sectionBody()));
  }
  async function draw() {
    if (!canControl(S)) { root.replaceChildren(h('p', { class: 'dim' }, 'Library health needs Control access.')); return; }
    if (busy) return; busy = true;
    if (!rep) root.replaceChildren(h('p', { class: 'dim' }, 'Checking the library…'));
    try { rep = await api('/library/health'); paint(); } catch (e) { root.replaceChildren(h('p', { class: 'err' }, e.message)); } finally { busy = false; }
  }
  return { el: root, reload: draw, setTab: k => { if (HEALTH_SECTIONS.some(s => s[0] === k)) tab = k; } };
}
