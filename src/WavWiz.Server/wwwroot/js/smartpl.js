// Smart playlists: name + any number of rules (All or Any), an optional limit picked by random / most played / recently added / highest rated,
// presets and a live preview (0.8.2; approved mockup Dec 6 2026). Saved on the server; Play / Add to queue / Keep playing use the same rules on any zone.
import { h, api, toast, dialog, ask } from './util.js';
import { starsEl, rateChip } from './rating.js';
import { cover, trackArt } from './art.js';

/** Pure: form values -> the rules the server expects (blank fields are left out). */
export function rulesFrom(v) {
  const n = x => { const t = String(x ?? '').trim(); return t === '' || !isFinite(Number(t)) ? null : Math.round(Number(t)); };
  const s = x => { const t = String(x ?? '').trim(); return t || null; };
  return { genre: s(v.genre), genreMatch: v.genreMatch === 'equals' ? 'equals' : 'contains', yearMin: n(v.yearMin), yearMax: n(v.yearMax), addedDays: n(v.addedDays), notPlayedDays: n(v.notPlayedDays), artist: s(v.artist) };
}
/** Pure: how many rules are in use (the year range counts once). */
export const ruleCount = r => [r.genre, r.yearMin ?? r.yearMax, r.addedDays, r.notPlayedDays, r.artist].filter(x => x != null).length;
/** Pure: a short plain summary, e.g. "Genre has rock • 1990-1999" (0.8.1 form) or "Rating at least 4★ • Not played in 180 days" (0.8.2 rules). */
export function ruleSummary(r = {}) {
  if (Array.isArray(r.items) && r.items.length) {
    const t = r.items.map(ruleText).join(r.match === 'any' ? ' or ' : ' • ');
    return r.limit ? `${t} • ${r.limit} songs, ${SORT_TEXT[r.sort || 'random']}` : t;
  }
  const p = [];
  if (r.genre) p.push(`Genre ${r.genreMatch === 'equals' ? 'is' : 'has'} ${r.genre}`);
  if (r.yearMin != null || r.yearMax != null) p.push(r.yearMin != null && r.yearMax != null ? `${r.yearMin}-${r.yearMax}` : r.yearMin != null ? `${r.yearMin} or later` : `up to ${r.yearMax}`);
  if (r.addedDays != null) p.push(`Added in the last ${r.addedDays} days`);
  if (r.notPlayedDays != null) p.push(`Not played in ${r.notPlayedDays} days`);
  if (r.artist) p.push(`Artist has ${r.artist}`);
  return p.join(' • ');
}


// ---------- 0.8.2 rules (pure) ----------
/** Field id -> label, ops [id, label], value kind and unit. Order = the mockup's field list. */
export const FIELDS = [
  ['artist', 'Artist'], ['albumartist', 'Album artist'], ['album', 'Album'], ['genre', 'Genre'], ['year', 'Year / decade'], ['rating', 'Rating'], ['favorite', 'Favorite'],
  ['playcount', 'Play count'], ['lastplayed', 'Last played'], ['added', 'Date added'], ['length', 'Length'], ['format', 'Format'], ['folder', 'Folder'],
];
const TEXT_OPS = [['contains', 'contains'], ['notcontains', 'does not contain'], ['is', 'is'], ['isnot', 'is not'], ['startswith', 'starts with']];
export const OPS = {
  artist: TEXT_OPS, albumartist: TEXT_OPS, album: TEXT_OPS, genre: TEXT_OPS, folder: TEXT_OPS,
  year: [['is', 'is'], ['isnot', 'is not'], ['atleast', 'is in or after'], ['atmost', 'is in or before'], ['between', 'is between'], ['decade', 'is in the decade']],
  rating: [['atleast', 'is at least'], ['is', 'is exactly'], ['atmost', 'is at most'], ['unrated', 'is not rated']],
  favorite: [['is', 'is a favorite'], ['isnot', 'is not a favorite']],
  playcount: [['atleast', 'is at least'], ['atmost', 'is at most'], ['is', 'is exactly']],
  lastplayed: [['notinlast', 'is not in the last'], ['inlast', 'is in the last'], ['never', 'is never'], ['ever', 'is any time']],
  added: [['inlast', 'is in the last'], ['notinlast', 'is not in the last']],
  length: [['longer', 'is longer than'], ['shorter', 'is shorter than']],
  format: [['is', 'is'], ['isnot', 'is not']],
};
export const FORMATS = ['flac', 'mp3', 'm4a', 'aac', 'ogg', 'opus', 'wav', 'aiff', 'alac', 'wma', 'ape', 'wv', 'dsf'];
const UNIT = { playcount: 'plays', lastplayed: 'days', added: 'days', length: 'min' };
const DEFAULT_VALUE = { rating: '4', playcount: '1', lastplayed: '180', added: '30', length: '6', format: 'flac', year: '1990' };
/** Pure: what kind of value box a rule shows: none | text | number | stars | format | range | decade. */
export function valueKind(field, op) {
  if (field === 'favorite' || (field === 'rating' && op === 'unrated') || (field === 'lastplayed' && (op === 'never' || op === 'ever'))) return 'none';
  if (field === 'rating') return 'stars';
  if (field === 'format') return 'format';
  if (field === 'year') return op === 'between' ? 'range' : op === 'decade' ? 'decade' : 'number';
  if (['playcount', 'lastplayed', 'added'].includes(field)) return 'number';
  if (field === 'length') return 'text';   // minutes or m:ss
  return 'text';
}
export const unitOf = field => UNIT[field] || '';
/** Pure: a fresh rule for a field (first op, sensible default value). */
export const newRule = (field = 'genre') => ({ field, op: OPS[field][0][0], value: DEFAULT_VALUE[field] ?? '', value2: field === 'year' ? '1999' : '' });
export const SORTS = [['random', 'Random'], ['mostplayed', 'Most played'], ['recent', 'Recently added'], ['rating', 'Highest rated']];
const SORT_TEXT = { random: 'random pick', mostplayed: 'most played first', recent: 'newest first', rating: 'highest rated first' };
export const PRESETS = [
  { name: 'Recently added', rules: { match: 'all', items: [{ field: 'added', op: 'inlast', value: '30' }], limit: 200, sort: 'recent' } },
  { name: 'Most played', rules: { match: 'all', items: [{ field: 'playcount', op: 'atleast', value: '1' }], limit: 100, sort: 'mostplayed' } },
  { name: 'Never played', rules: { match: 'all', items: [{ field: 'lastplayed', op: 'never' }], limit: null, sort: null } },
  { name: 'Favorites', rules: { match: 'all', items: [{ field: 'favorite', op: 'is' }], limit: null, sort: null } },
  { name: 'Rediscover', rules: { match: 'all', items: [{ field: 'rating', op: 'atleast', value: '4' }, { field: 'lastplayed', op: 'notinlast', value: '180' }], limit: 100, sort: 'random' } },
];
/** Pure: one rule in words, e.g. "Rating at least 4★", "Last played not in the last 180 days". */
export function ruleText(x = {}) {
  if (x.field === 'favorite') return x.op === 'isnot' ? 'Not a favorite' : 'Favorite';
  if (x.field === 'lastplayed' && x.op === 'never') return 'Never played';
  if (x.field === 'lastplayed' && x.op === 'ever') return 'Played before';
  if (x.field === 'rating' && x.op === 'unrated') return 'Not rated';
  const f = (FIELDS.find(a => a[0] === x.field) || [, x.field])[1], o = ((OPS[x.field] || []).find(a => a[0] === x.op) || [, x.op])[1] || '';
  const k = valueKind(x.field, x.op), u = unitOf(x.field);
  const v = k === 'none' ? '' : k === 'stars' ? `${x.value}★` : k === 'range' ? `${x.value}–${x.value2}` : k === 'decade' ? `${x.value}s` : `${x.value ?? ''}${u ? ' ' + u : ''}`;
  return [f, o.replace(/^is (?!a |not a |never|any)/, ''), v].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}
/** Pure: the editor state -> the rules sent to the server ({ match, items, limit, sort }). Rules with a blank value are kept (the server says what to fill in). */
export function rulesFromForm(st) {
  return { match: st.match === 'any' ? 'any' : 'all', items: st.items.map(x => { const k = valueKind(x.field, x.op);
    return { field: x.field, op: x.op, value: k === 'none' ? null : String(x.value ?? '').trim(), value2: k === 'range' ? String(x.value2 ?? '').trim() : null }; }),
    limit: st.limited ? Math.max(1, Math.round(Number(st.limit) || 0)) || null : null, sort: st.limited ? st.sort || 'random' : null };
}
/** Pure: saved rules (0.8.2 form; the server upgrades 0.8.1 ones) -> editor state. */
export function formFromRules(r = {}) {
  const items = (r.items || []).map(x => ({ field: x.field, op: x.op, value: x.value ?? '', value2: x.value2 ?? '' }));
  return { match: r.match === 'any' ? 'any' : 'all', items: items.length ? items : [newRule('genre')], limited: r.limit != null, limit: r.limit ?? 100, sort: r.sort || 'random' };
}
export function ago(iso, now = Date.now()) {
  if (!iso) return 'Never played'; const d = Math.floor((now - new Date(iso).getTime()) / 86400000);
  if (!isFinite(d)) return ''; if (d < 1) return 'Today'; if (d === 1) return 'Yesterday'; if (d < 60) return `${d} days ago`;
  if (d < 365) return d < 240 ? `${d} days ago` : `${Math.round(d / 30.4)} months ago`;
  const y = Math.floor(d / 365); return y === 1 ? '1 year ago' : `${y} years ago`;
}
const durText = ms => { const m = Math.round((ms || 0) / 60000), hh = Math.floor(m / 60); return hh ? `${hh} h ${m % 60} min` : `${m} min`; };

/** Opens the editor (sp = an existing smart playlist, or null for a new one). onSaved() after a save. */
export function openSmartEditor(sp, onSaved, S = null) {
  const st = formFromRules(sp?.rules); let preset = null;
  const name = h('input', { type: 'text', maxlength: 80, value: sp?.name || '', placeholder: 'Name', 'aria-label': 'Smart playlist name' });
  const sel = (opts, v, attrs, onch) => { const s = h('select', attrs, opts.map(([id, l]) => h('option', { value: id }, l))); s.value = v; s.onchange = () => onch(s.value); return s; };
  const presets = h('div', { class: 'lb-presets', role: 'group', 'aria-label': 'Presets' });
  const rules = h('div', { class: 'lb-rules' });
  const matchSel = sel([['all', 'All'], ['any', 'Any']], st.match, { 'aria-label': 'Match all or any rule' }, v => { st.match = v; later(); });
  const limCb = h('input', { type: 'checkbox', checked: st.limited, 'aria-label': 'Limit the number of songs', onchange: () => { st.limited = limCb.checked; limN.disabled = sortSel.disabled = !st.limited; later(); } });
  const limN = h('input', { type: 'text', inputmode: 'numeric', value: String(st.limit), 'aria-label': 'Limit', oninput: () => { st.limit = limN.value; later(); } });
  const sortSel = sel(SORTS, st.sort, { 'aria-label': 'Pick songs by' }, v => { st.sort = v; later(); });
  limN.disabled = sortSel.disabled = !st.limited;
  const prev = h('div', { class: 'lb-prev', role: 'status', 'aria-live': 'polite' });
  const paintPresets = () => presets.replaceChildren(...PRESETS.map(p => h('button', { type: 'button', class: 'lb-chipbtn' + (p.name === preset ? ' on' : ''), 'aria-pressed': String(p.name === preset), onclick: () => usePreset(p) }, p.name)));
  function usePreset(p) {
    const was = name.value.trim(); if (!was || PRESETS.some(x => x.name === was)) name.value = p.name;
    Object.assign(st, formFromRules(p.rules)); preset = p.name; matchSel.value = st.match; limCb.checked = st.limited; limN.value = String(st.limit); sortSel.value = st.sort; limN.disabled = sortSel.disabled = !st.limited;
    paintPresets(); paintRules(); later(0);
  }
  function ruleRow(x, i) {
    const k = valueKind(x.field, x.op), u = unitOf(x.field), changed = () => later();   // the preset chip stays lit: it says where the list started
    const f = sel(FIELDS, x.field, { class: 'f', 'aria-label': 'Field' }, v => { Object.assign(x, newRule(v)); changed(); paintRules(); });
    const o = sel(OPS[x.field], x.op, { class: 'o', 'aria-label': 'Condition' }, v => { x.op = v; if (valueKind(x.field, v) !== k) { const n = newRule(x.field); x.value = n.value; x.value2 = n.value2; } changed(); paintRules(); });
    const inp = (key, attrs = {}) => h('input', { type: 'text', value: x[key] ?? '', 'aria-label': 'Value', ...attrs, oninput: ev => { x[key] = ev.target.value; changed(); } });
    let val;
    if (k === 'stars') val = starsEl(S, { value: Number(x.value) || 0, label: 'Stars', onPick: n => { x.value = String(n || ''); changed(); } });
    else if (k === 'format') val = sel(FORMATS.map(fm => [fm, fm.toUpperCase()]), x.value || 'flac', { 'aria-label': 'Format' }, v => { x.value = v; changed(); });
    else if (k === 'range') val = [inp('value', { inputmode: 'numeric', placeholder: 'from' }), h('span', { class: 'u' }, 'and'), inp('value2', { inputmode: 'numeric', placeholder: 'to' })];
    else if (k === 'decade') val = inp('value', { inputmode: 'numeric', placeholder: 'e.g. 1990' });
    else if (k === 'number') val = inp('value', { inputmode: 'numeric' });
    else if (k === 'text') val = inp('value', x.field === 'length' ? { placeholder: 'm:ss or minutes' } : { placeholder: x.field === 'folder' ? 'part of a folder path' : 'type a name', class: 'wide' });
    return h('div', { class: 'lb-rule', 'data-i': i }, f, o, h('div', { class: 'val' }, val, u && k !== 'none' ? h('span', { class: 'u' }, u) : null),
      h('button', { type: 'button', class: 'btn rm', 'aria-label': 'Remove rule', disabled: st.items.length <= 1, onclick: () => { st.items.splice(i, 1); changed(); paintRules(); } }, '✕'));
  }
  const paintRules = () => rules.replaceChildren(...st.items.map(ruleRow));
  let t = 0, seq = 0; const later = (ms = 250) => { clearTimeout(t); t = setTimeout(preview, ms); };
  async function preview() {
    const my = ++seq, r = rulesFromForm(st); let p;
    try { p = await api('/smart/preview', { method: 'POST', body: { rules: r } }); } catch (e) { p = { error: e.message }; }
    if (my !== seq) return;
    if (p.error) { prev.replaceChildren(h('div', { class: 'hd' }, h('span', { class: 'dim' }, p.error))); return; }
    const pick = (SORT_TEXT[p.sort || 'random'] || 'random pick');
    prev.replaceChildren(
      h('div', { class: 'hd' }, h('b', null, `${p.count} song${p.count === 1 ? '' : 's'} match`), p.durationMs ? h('span', { class: 'dim' }, '· ' + durText(p.durationMs)) : null,
        h('span', { class: 'lb-pill', title: 'Smart playlists use your local library' }, 'Local only'), h('span', { class: 'live' }, 'Updates as you type')),
      (p.rows || []).map(x => h('div', { class: 'it' }, cover(trackArt(x.id, 96), 'sm', '♪', { album: x.album, artist: x.artist }), h('div', { class: 't' }, h('div', { class: 't1 ell' }, x.title), h('div', { class: 't2 ell' }, x.artist)), rateChip(x.id, x.rating), h('span', { class: 'lp' }, ago(x.lastPlayed)))),
      p.count ? h('div', { class: 'ft' }, p.limit ? `Showing ${p.rows.length} of the ${p.total} songs this playlist will hold (limit ${p.limit}, ${pick}).` : `Showing ${p.rows.length} of ${p.total} songs. The list updates as your library changes.`) : h('div', { class: 'ft' }, 'No songs match yet. Try Any instead of All, or loosen a rule.'));
  }
  const body = h('div', { class: 'smart-edit' }, name, h('div', { class: 'lb-lab' }, 'START FROM A PRESET'), presets,
    h('div', { class: 'lb-match' }, h('b', null, 'Songs must match'), matchSel, h('span', { class: 'dim' }, 'of these rules')), rules,
    h('button', { class: 'btn lb-add', type: 'button', onclick: () => { st.items.push(newRule('genre')); paintRules(); rules.lastElementChild?.querySelector('input,select')?.focus(); later(); } }, '＋ Add rule'),
    h('div', { class: 'lb-lab' }, 'LIMIT AND ORDER'),
    h('div', { class: 'lb-limit' }, h('label', { class: 'lb-lim' }, limCb, 'Limit to'), limN, h('span', null, 'songs, picked by'), sortSel), prev);
  const d = dialog(sp ? 'Edit smart playlist' : 'New smart playlist', body, [
    { text: 'Save', cls: 'primary', onclick: async () => { try { await api(sp ? `/smart/${sp.id}` : '/smart', { method: sp ? 'PUT' : 'POST', body: { name: name.value, rules: rulesFromForm(st) } }); toast('Smart playlist saved'); window.dispatchEvent(new CustomEvent('wavwiz:playlists')); onSaved?.(); return true; } catch (e) { toast(e.message, true); return false; } } },
    { text: 'Cancel' }], { cls: 'lb-smart' });
  paintPresets(); paintRules(); preview(); setTimeout(() => name.focus(), 0);
  return d;
}

/** The Smart playlists card list for the Playlists page. */
export async function smartSection(can, onChange, S = null, filter = '') {
  let list = []; try { list = await api('/smart') || []; } catch { return null; }
  const q = String(filter || '').trim().toLowerCase();
  if (q) list = list.filter(sp => String(sp.name || '').toLowerCase().includes(q));
  const act = async (fn, ok) => { try { await fn(); if (ok) toast(ok); } catch (e) { toast(e.message, true); } };
  return h('div', { class: 'smart-sec' }, h('h3', null, 'Smart playlists'),
    can ? h('button', { class: 'btn', 'data-act': 'newsmart', onclick: () => openSmartEditor(null, onChange, S) }, 'New smart playlist…') : null,
    list.length ? list.map(sp => h('div', { class: 'card item', style: 'cursor:default' },
      h('div', { class: 't' }, h('div', { class: 't1 ell' }, h('span', { class: 'qsrcpill smart', title: 'Smart playlist (rules)' }, 'Smart'), sp.name), h('div', { class: 't2 ell' }, `${sp.count} song${sp.count === 1 ? '' : 's'} • ${ruleSummary(sp.rules)}`)),
      can ? [h('button', { class: 'btn primary', 'aria-label': 'Play ' + sp.name, onclick: () => act(() => api('/stream/play', { method: 'POST', body: { kind: 'smart', id: sp.id } })) }, '▶'),
        h('button', { class: 'btn', 'aria-label': 'Add ' + sp.name + ' to the queue', onclick: () => act(() => api('/queue/add', { method: 'POST', body: { kind: 'smart', id: sp.id } }), 'Added to the queue') }, '＋'),
        h('button', { class: 'btn', onclick: () => openSmartEditor(sp, onChange, S) }, 'Edit'),
        h('button', { class: 'btn danger', 'aria-label': 'Delete ' + sp.name, onclick: async () => { if (await ask(`Delete “${sp.name}”?`, 'The songs stay in your library.', { ok: 'Delete', danger: true })) act(async () => { await api('/smart/' + sp.id, { method: 'DELETE' }); onChange?.(); }); } }, '✕')] : null))
      : h('p', { class: 'dim small' }, q ? `No smart playlist matches “${filter}”.` : 'No smart playlists yet. They fill themselves from rules like genre, year or recently added.'));
}
