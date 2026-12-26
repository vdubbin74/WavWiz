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
  // Dec 26 2026 (Trevor approved the phone "Edit tags" sheet): on the phone the editor is laid out like the approved preview -
  // Title | Artist, Album, Album artist | Genre, Year | Track # | Disc #, a Cover row with Change, and "Where to save" as two choices
  // ("Save into the music file" is the default; "Save in WavWiz only" leaves the file alone). Same fields, same save request.
  // Dec 26 2026 (Trevor): desktop Premium gets the same redesigned Edit tags layout, with "Save into the music file" as the default when writable.
  const premiumDesk = !handset() && !!document.documentElement?.classList?.contains('pm');
  if (handset() || premiumDesk) layoutPhone();
  if (premiumDesk) body.classList.add('te-mkdesk');
  function layoutPhone() {
    body.classList.add('te-mk');
    const order = ['title', 'artist', 'album', 'albumArtist', 'genre', 'year', 'trackNo', 'discNo'];
    const ph = { genre: 'Add genre', year: 'Add year', trackNo: '–', discNo: '–', albumArtist: 'Add album artist', album: 'Add album', artist: 'Add artist', title: 'Add title' };
    for (const f of order) { const inp = inputs[f]; if (inp && !inp.placeholder) inp.placeholder = ph[f]; }
    const fbox = h('div', { class: 'te-mkf' });
    const put = f => { const row = fields.querySelector('.te-f[data-f="' + f + '"]'); if (row) fbox.append(row); };
    put('title'); put('artist'); put('album');
    fbox.append(h('div', { class: 'te-mk2' }, ...['albumArtist', 'genre'].map(f => fields.querySelector('.te-f[data-f="' + f + '"]'))));
    fbox.append(h('div', { class: 'te-mk3' }, ...['year', 'trackNo', 'discNo'].map(f => fields.querySelector('.te-f[data-f="' + f + '"]'))));
    const cbtns = coverBox.querySelector('.te-cbtns');
    const change = h('button', { type: 'button', class: 'btn sm te-mkchange', onclick: () => { cbtns.hidden = !cbtns.hidden; } }, 'Change');
    cbtns.hidden = true;
    const coverRow = h('div', { class: 'te-mkcover' }, h('div', { class: 'te-mkart' }, img), h('div', { class: 't' }, h('b', null, 'Cover'), h('span', { class: 'small dim' }, coverNote.textContent || 'Choose a picture or look one up')), change);
    new MutationObserver(() => { coverRow.querySelector('.t span').textContent = coverNote.textContent || 'Choose a picture or look one up'; }).observe(coverNote, { childList: true, characterData: true, subtree: true });
    let whereEl;
    if (allRo) whereEl = where;
    else {
      // Dec 26 2026 7:35 AM (Trevor: "Yes pill toggle"): "Where to save" is the app's segmented pill toggle, the same control as
      // Phone role "Plays audio" / "Control only" (.seg, selected segment follows the theme). No radio buttons, no checkmarks.
      // The labels are long, so both explanations sit under the toggle, in the same order, with the selected one lit.
      // Same hidden "write" checkbox as before, so saving is unchanged.
      const mk = (val, t) => h('span', { role: 'radio', 'data-v': val, tabindex: '-1' }, t);
      const fileOpt = mk('file', 'Save into the music file');
      const libOpt = mk('lib', 'Save in WavWiz only');
      const opts = [fileOpt, libOpt];
      const fileNote = h('div', { class: 'te-mknote', 'data-v': 'file' }, h('b', null, 'Save into the music file'), h('span', null, 'Other music apps will see the change too. WavWiz keeps a backup so you can undo.'));
      const libNote = h('div', { class: 'te-mknote', 'data-v': 'lib' }, h('b', null, 'Save in WavWiz only'), h('span', null, 'The library shows your change. The music file stays the same.'));
      const seg = h('div', { class: 'seg te-mkseg', role: 'radiogroup', 'aria-label': 'Where to save' }, fileOpt, libOpt);
      const paint = () => {
        for (const o of opts) { const on = (o.dataset.v === 'file') === write.checked; o.classList.toggle('on', on); o.setAttribute('aria-checked', String(on)); o.tabIndex = on ? 0 : -1; }
        for (const n of [fileNote, libNote]) n.classList.toggle('on', (n.dataset.v === 'file') === write.checked);
      };
      const choose = (o, focus) => { write.checked = o.dataset.v === 'file'; paint(); if (focus) o.focus({ preventScroll: true }); };
      for (const o of opts) {
        o.addEventListener('click', () => choose(o, false));
        o.addEventListener('keydown', e => {
          if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); choose(o, true); }
          else if (['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft'].includes(e.key)) { e.preventDefault(); choose(opts[(opts.indexOf(o) + 1) % 2], true); }
        });
      }
      paint();
      whereEl = h('div', { class: 'te-mkwhere' }, h('div', { class: 'te-mkwh' }, 'Where to save'), seg, h('div', { class: 'te-mknotes' }, fileNote, libNote), someRo ? where.querySelector('.te-ro') : null);
    }
    const main = h('div', { class: 'te-main te-mkmain' }, fbox, coverRow, cbtns, coverNote, file, whereEl);
    coverNote.hidden = true;
    if (!many) songs.hidden = true;   // one song: the header already names it
    body.replaceChildren(main, look, songs);
  }
  const sub = many ? `${info.tracks.length} songs` : [title || info.tracks[0]?.title, info.tracks[0]?.artist].filter(Boolean).join(' · ');
  const head = handset() || premiumDesk ? h('span', { class: 'te-mkhead' }, h('span', { class: 'te-mkhic', 'aria-hidden': 'true' }, '♫'), h('span', { class: 'te-mkht' }, h('b', null, 'Edit tags'), h('span', null, sub)))
    : many ? `Edit tags · ${info.tracks.length} songs` : `Edit tags · ${title || info.tracks[0]?.title || ''}`;
  return dialog(head, body, [
    ...(info.lastEdit ? [{ text: 'Undo last edit', cls: 'te-undo', onclick: undoLast }] : []),
    { text: 'Cancel' },
    { text: 'Save', cls: 'primary', onclick: save },
  ], { cls: 'page tagedit-dlg' });
}
