// 0.8.2: the tag & art editor - one song or many (an album, or the songs Library health picked). Extends Tag & cover fix (F153/F154):
// every save is a Tag fix job of its own, so "Undo last edit" and the Tag & cover fix list both undo it. Files on a read-only share
// are never touched: WavWiz keeps those edits in its own database (they stay after a rescan).
import { h, api, toast, dialog, undoToast } from './util.js';
import { isAdmin, ADMIN_HINT } from './ui.js';
import { trackArt } from './art.js';

export const EDIT_FIELDS = [
  ['title', 'Title'], ['artist', 'Artist'], ['albumArtist', 'Album artist'], ['album', 'Album'],
  ['trackNo', 'Track #'], ['discNo', 'Disc #'], ['year', 'Year'], ['genre', 'Genre'],
];
const NUM = new Set(['trackNo', 'discNo', 'year']);
const label = f => (EDIT_FIELDS.find(x => x[0] === f) || [f, f])[1];
const show = v => v == null || v === '' ? '—' : String(v);
const handset = () => typeof document !== 'undefined' && !!document.documentElement?.classList?.contains('handset');

/** Only the fields the user actually changed go to the server ("" clears a field; an untouched mixed field keeps each song's own value). */
export function changedFields(inputs) {
  const out = {};
  for (const [f, el] of Object.entries(inputs)) if (el.dataset.dirty === '1') out[f] = el.value.trim();
  return out;
}
/** Look it up -> per-song changes (only the values that differ from the song's current tags). */
export function proposalChanges(cand) {
  const tracks = [];
  for (const p of cand?.proposals || []) {
    const fields = {};
    for (const [f, v] of Object.entries(p.after || {})) if (v != null && String(v) !== String(p.before?.[f] ?? '')) fields[f] = String(v);
    if (Object.keys(fields).length) tracks.push({ id: p.id, fields });
  }
  return tracks;
}
/** The before / after rows the confirm table shows. */
export function diffRows(cand, titleOf = id => '#' + id) {
  const rows = [];
  for (const p of cand?.proposals || []) for (const [f, v] of Object.entries(p.after || {}))
    if (v != null && String(v) !== String(p.before?.[f] ?? '')) rows.push({ id: p.id, song: titleOf(p.id), field: f, before: p.before?.[f] ?? '', after: v });
  return rows;
}

export async function openTagEditor(S, ids, { title = '', onSaved } = {}) {
  ids = [...new Set((ids || []).filter(x => Number.isInteger(x)))];
  if (!ids.length) return toast('Pick at least one song.', true);
  if (!isAdmin(S)) return toast(ADMIN_HINT, true);
  let info;
  try { info = await api('/tags/edit?ids=' + ids.join(',')); } catch (e) { return toast(e.message, true); }
  const many = info.tracks.length > 1, byId = new Map(info.tracks.map(t => [t.id, t]));
  const titleOf = id => byId.get(id)?.title || ('#' + id);
  const allRo = info.writable === 0, someRo = info.readOnly > 0 && !allRo;

  // ---- fields ----
  const inputs = {};
  const fieldEl = ([f, l]) => {
    const mixed = (info.mixed || []).includes(f), v = info.common?.[f];
    const inp = h('input', { type: NUM.has(f) ? 'number' : 'text', inputmode: NUM.has(f) ? 'numeric' : undefined, min: NUM.has(f) ? '0' : undefined, name: f, 'data-f': f,
      value: mixed ? '' : (v ?? ''), placeholder: mixed ? 'Mixed - leave as is to keep each song\u2019s own' : '', autocomplete: 'off',
      oninput: () => { inp.dataset.dirty = '1'; row.classList.add('dirty'); } });
    inputs[f] = inp;
    const row = h('label', { class: 'te-f' + (mixed ? ' mixed' : ''), 'data-f': f }, h('span', { class: 'te-l' }, l), inp);
    return row;
  };
  // one title for many songs is almost never wanted: shown, but only when you choose to edit it
  const fields = h('div', { class: 'te-fields' }, EDIT_FIELDS.filter(([f]) => !(many && f === 'title')).map(fieldEl));

  // ---- cover ----
  let cover = null;   // { data } (a picked file, data URL) or { url } (Cover Art Archive)
  const img = h('img', { class: 'te-img', alt: 'Cover', loading: 'lazy', src: info.coverTrackId ? trackArt(info.coverTrackId, 300) : '' });
  const coverNote = h('div', { class: 'small dim te-cnote' }, info.albums > 1 ? `${info.albums} albums: a new cover goes on each of them.` : '');
  const file = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', hidden: true, onchange: () => {
    const f = file.files?.[0]; if (!f) return;
    if (f.size > 12_000_000) return toast('That picture is too big (12 MB at most).', true);
    const r = new FileReader(); r.onload = () => { cover = { data: String(r.result) }; img.src = cover.data; coverNote.textContent = 'New cover: ' + f.name; }; r.readAsDataURL(f);
  } });
  const coverBox = h('div', { class: 'te-cover' }, h('div', { class: 'te-art' }, img), coverNote,
    h('div', { class: 'row wrap te-cbtns' },
      h('button', { type: 'button', class: 'btn sm', onclick: () => file.click() }, 'Choose picture…'),
      h('button', { type: 'button', class: 'btn sm', 'data-act': 'lookup', onclick: () => lookup() }, 'Look it up')), file);

  // ---- look it up (MusicBrainz + Cover Art Archive; the server keeps it to one request a second) ----
  let perTrack = [];   // proposals the user accepted: [{ id, fields }]
  const look = h('div', { class: 'te-look', hidden: true });
  async function lookup() {
    look.hidden = false; look.replaceChildren(h('p', { class: 'small dim' }, 'Looking it up on MusicBrainz… (one request a second, so a big album can take a few seconds)'));
    let r; try { r = await api('/tags/lookup', { method: 'POST', body: { ids: info.tracks.map(t => t.id) } }); } catch (e) { look.replaceChildren(h('p', { class: 'err' }, e.message)); return; }
    if (!r.candidates?.length) { look.replaceChildren(h('p', { class: 'small dim' }, r.note || 'No match found.')); return; }
    look.replaceChildren(h('div', { class: 'sec te-sec' }, 'Matches'), r.note ? h('p', { class: 'small dim' }, r.note) : null,
      h('ul', { class: 'list te-cands' }, r.candidates.map((c, i) => h('li', { class: 'item te-cand', tabindex: 0, 'data-i': i, onclick: () => compare(c), onkeydown: ev => { if (ev.key === 'Enter') compare(c); } },
        c.coverUrl ? h('img', { class: 'te-cimg', src: c.coverUrl, alt: '', loading: 'lazy' }) : h('span', { class: 'te-cimg ph' }, '♫'),
        h('div', { class: 't' }, h('div', { class: 't1 ell' }, c.title), h('div', { class: 't2 ell' }, [c.artist, c.date, c.country, c.kind === 'release' ? `${c.matched}/${info.tracks.length} songs matched` : null].filter(Boolean).join(' • '))),
        h('span', { class: 'small dim' }, `${c.score}%`)))));
  }
  function compare(c) {
    const rows = diffRows(c, titleOf);
    const useCover = h('input', { type: 'checkbox', checked: !!c.coverUrl, disabled: !c.coverUrl });
    look.replaceChildren(h('div', { class: 'sec te-sec' }, 'Before → after'),
      rows.length ? h('div', { class: 'te-diffwrap' }, h('table', { class: 'tbl te-diff' }, h('thead', null, h('tr', null, ['Song', 'Field', 'Before', 'After'].map(x => h('th', null, x)))),
        h('tbody', null, rows.map(x => h('tr', null, h('td', { class: 'ell' }, x.song), h('td', null, label(x.field)), h('td', { class: 'te-b' }, show(x.before)), h('td', { class: 'te-a' }, show(x.after))))))) : h('p', { class: 'small dim' }, 'The tags already match.'),
      c.coverUrl ? h('label', { class: 'row te-usecover' }, useCover, h('img', { class: 'te-cimg', src: c.coverUrl, alt: '' }), 'Use this cover') : null,
      h('div', { class: 'row wrap' },
        h('button', { type: 'button', class: 'btn primary sm', 'data-act': 'use', onclick: () => {
          perTrack = proposalChanges(c);
          if (useCover.checked && c.coverUrl) { cover = { url: c.coverUrl }; img.src = c.coverUrl; coverNote.textContent = 'New cover from the Cover Art Archive'; }
          look.replaceChildren(h('p', { class: 'small te-ok' }, `Ready: ${perTrack.length} song${perTrack.length === 1 ? '' : 's'} will change${cover?.url ? ' + the cover' : ''}. Press Save to write it.`));
        } }, 'Use these'),
        h('button', { type: 'button', class: 'btn sm', onclick: lookup }, 'Back to matches')));
  }

  // ---- where it is saved ----
  const write = h('input', { type: 'checkbox', checked: !allRo, disabled: allRo });
  const where = allRo
    ? h('p', { class: 'te-ro', role: 'note' }, h('b', null, 'These files are read-only'), ` (${info.readOnlyReason || 'a read-only share'}). WavWiz saves your changes in its own database instead - the library shows them and they stay after a rescan. The files are not changed.`)
    : h('div', null, h('label', { class: 'row te-write' }, write, 'Write the tags into the music files (WavWiz keeps a backup, so Undo can put them back)'),
      someRo ? h('p', { class: 'small dim te-ro' }, `${info.readOnly} of ${info.tracks.length} files are read-only (${info.readOnlyReason}); their changes are saved in WavWiz instead.`) : null);

  const songs = h('details', { class: 'te-songs' }, h('summary', null, `${info.tracks.length} song${many ? 's' : ''}`),
    h('ul', { class: 'small te-slist' }, info.tracks.slice(0, 200).map(t => h('li', { class: 'ell', title: t.path }, `${t.trackNo ? t.trackNo + '. ' : ''}${t.title} — ${t.file}`))));
  const body = h('div', { class: 'te-body' + (handset() ? ' te-phone' : '') }, h('div', { class: 'te-grid' }, coverBox, h('div', { class: 'te-main' }, fields, where)), look, songs);

  const save = async () => {
    const changed = changedFields(inputs);
    if (!Object.keys(changed).length && !perTrack.length && !cover) { toast('Nothing changed yet.'); return false; }
    const req = { ids: info.tracks.map(t => t.id), fields: changed, tracks: perTrack, writeFiles: write.checked };
    if (cover?.data) req.coverData = cover.data; else if (cover?.url) req.coverUrl = cover.url;
    let r; try { r = await api('/tags/edit', { method: 'POST', body: req }); } catch (e) { toast(e.message, true); return false; }
    undoToast(r.summary || 'Saved', async () => { await api(`/tags/jobs/${r.jobId}/undo`, { method: 'POST' }); toast('Edit undone'); onSaved?.(); }, 8000);
    onSaved?.(r); return true;
  };
  const undoLast = async () => {
    if (!info.lastEdit) return false;
    try { await api(`/tags/jobs/${info.lastEdit}/undo`, { method: 'POST' }); toast('Last edit undone'); onSaved?.(); } catch (e) { toast(e.message, true); return false; }
    return true;
  };
  const head = many ? `Edit tags · ${info.tracks.length} songs` : `Edit tags · ${title || info.tracks[0]?.title || ''}`;
  return dialog(head, body, [
    ...(info.lastEdit ? [{ text: 'Undo last edit', cls: 'te-undo', onclick: undoLast }] : []),
    { text: 'Cancel' },
    { text: 'Save', cls: 'primary', onclick: save },
  ], { cls: 'page tagedit-dlg' });
}
