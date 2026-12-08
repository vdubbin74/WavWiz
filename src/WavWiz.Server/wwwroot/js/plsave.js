// WavWiz 0.8.3 playlist save upgrade (Trevor, approved). The server remembers, per zone, the playlist the queue came from (queue DTO "playlist":
// { id, name, kind: playlist | smart | mixed, edited, canSave }). Real edits (add / insert / remove / move) mark it edited; shuffle, skips, the
// play history and Keep playing's own songs do not.
//  - the existing Save queue button gets a dot and an "Edited · <name>" note beside it; with edits on a plain playlist it opens a menu:
//    Save changes / Save as new. Smart and mixed queues (and unedited ones) only Save as new (the old inline name field).
//  - Clear asks Save / Save as new / Clear anyway, only when there are unsaved edits and Settings > Library view > "Ask to save playlist
//    changes when clearing the queue" is on (default on, per device). Otherwise Clear asks the usual "Clear N tracks?".
// util.js is loaded on first use (it touches the DOM at import), so the pure helpers below load in node tests too.
const U = () => import('./util.js');
const api = async (p, o) => (await U()).api(p, o);
const toast = (m, bad) => { U().then(u => u.toast(m, bad)).catch(() => {}); };

export const PL_ASK_KEY = 'wavwiz.plsave.ask';
/** Settings toggle (this device): ask to save playlist changes when clearing the queue. Default on. */
export function loadPlAsk(store = globalThis.localStorage) { try { return store?.getItem(PL_ASK_KEY) !== '0'; } catch { return true; } }
export function savePlAsk(on, store = globalThis.localStorage) { try { store?.setItem(PL_ASK_KEY, on ? '1' : '0'); } catch { /* private mode */ } return !!on; }

/** Pure: the note beside the save button ("" when there is nothing unsaved). */
export const plNote = pl => (pl && pl.edited && pl.name ? `Edited · ${pl.name}` : '');
/** Pure: what the save button offers. A plain playlist with edits: Save changes + Save as new; everything else: Save as new only. */
export const saveChoices = pl => (pl && pl.edited && pl.canSave ? ['save', 'new'] : ['new']);
/** Pure: does Clear ask about saving first? */
export const clearAsks = (pl, ask = true) => !!(ask && pl && pl.edited);
/** Pure: the Clear prompt's buttons (smart / mixed queues have no Save). */
export const clearChoices = pl => (pl && pl.canSave ? ['save', 'new', 'clear'] : ['new', 'clear']);

/** Save changes back over the source playlist. */
export async function saveChanges(pl, qapi = api) {
  await qapi('/queue/playlist/save', { method: 'POST', body: {} });
  toast(`Saved changes to “${pl?.name || 'the playlist'}”`);
  try { window.dispatchEvent(new CustomEvent('wavwiz:playlists')); } catch { /* node */ }
}
/** Save the queue as a new playlist (the queue then belongs to it). Returns true when saved. */
export async function saveAsNew(name, qapi = api) {
  const n = String(name || '').trim(); if (!n) { toast('Type a name first.', true); return false; }
  await qapi('/playlists', { method: 'POST', body: { name: n, fromQueue: true } });
  toast(`Saved as “${n}”`);
  try { window.dispatchEvent(new CustomEvent('wavwiz:playlists')); } catch { /* node */ }
  return true;
}

/** The save button's look: a dot while there are unsaved edits, and a matching tooltip. */
export function paintSaveBtn(btn, pl) {
  if (!btn) return btn;
  const ed = !!(pl && pl.edited);
  btn.classList.toggle('qpl-dot', ed);
  const t = ed ? (pl.canSave ? `Unsaved changes to “${pl.name}” - save them or save as a new playlist` : `Edited queue from “${pl.name}” - save as a new playlist`) : 'Save queue as a playlist';
  btn.title = t; btn.setAttribute('aria-label', t);
  return btn;
}
/** The "Edited · <name>" note (null when there is nothing unsaved). */
export function noteEl(pl) {
  const t = plNote(pl); if (!t) return null;
  const el = document.createElement('span'); el.className = 'qpl-note ell'; el.title = t; el.dataset.qpl = 'note'; el.textContent = t; return el;
}

/** Save button click: the menu (Save changes / Save as new) when there is something to save back, else straight to Save as new. */
export async function onSaveClick(anchor, pl, { qapi = api, saveNew, phone = false } = {}) {
  const ch = saveChoices(pl);
  if (ch.length === 1) return saveNew();
  const items = [{ id: 'save', label: `Save changes to “${pl.name}”` }, { id: 'new', label: 'Save as new playlist…' }];
  const run = id => (id === 'save' ? saveChanges(pl, qapi).catch(e => toast(e.message, true)) : saveNew());
  if (phone) { const { openSongSheet } = await import('./songsheet.js'); return openSongSheet({ item: { title: 'Save queue' }, label: 'Save queue', items: () => items, run: async it => run(it.id), from: anchor }); }
  const { openCtx } = await import('./ctxmenu.js'); const r = anchor.getBoundingClientRect();
  return openCtx(r.left, r.bottom + 2, items.map(it => ({ id: 'qpl:' + it.id, label: it.label, onclick: () => run(it.id) })), { label: 'Save queue', from: anchor });
}

/** Clear with unsaved edits: Save / Save as new / Clear anyway next to the Clear button (a sheet on a phone). Resolves true when the queue
 *  should now be cleared (after saving, or Clear anyway), false when the user backed out. Save as new asks for the name in the same popover. */
export async function clearPrompt(anchor, pl, { qapi = api } = {}) {
  const { popAt } = await import('./popover.js'); const { h } = await U();
  return new Promise(res => {
    let v = false;
    const btn = (id, label, cls, fn) => h('button', { type: 'button', class: 'btn sm ' + cls, 'data-act': 'qpl-' + id, onclick: fn }, label);
    const done = ok => { v = ok; p.close('done'); };
    const ch = clearChoices(pl);
    const text = h('p', { class: 'wwpop-t' }, ch.includes('save') ? `The queue has changes that are not saved to “${pl.name}”.` : `This queue (from “${pl.name}”) has changes. Save it as a new playlist first?`);
    const foot = h('div', { class: 'wwpop-f qpl-clearf' },
      ch.includes('save') ? btn('save', 'Save', 'primary', async () => { try { await saveChanges(pl, qapi); done(true); } catch (e) { toast(e.message, true); } }) : null,
      btn('new', 'Save as new', ch.includes('save') ? '' : 'primary', () => askName()),
      btn('clear', 'Clear anyway', 'danger', () => done(true)));
    const body = h('div', { class: 'qpl-clear' }, text, foot);
    function askName() {
      const nm = h('input', { type: 'text', class: 'grow', maxlength: 80, placeholder: 'New playlist name', 'aria-label': 'New playlist name', value: pl.name ? `${pl.name} (edited)` : '' });
      const go = async () => { try { if (await saveAsNew(nm.value, qapi)) done(true); } catch (e) { toast(e.message, true); } };
      nm.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); go(); } });
      body.replaceChildren(h('div', { class: 'field' }, nm), h('div', { class: 'wwpop-f qpl-clearf' }, h('button', { type: 'button', class: 'btn sm', onclick: () => done(false) }, 'Cancel'), h('button', { type: 'button', class: 'btn sm primary', 'data-act': 'qpl-newgo', onclick: go }, 'Save and clear')));
      nm.focus(); nm.select?.();
    }
    const p = popAt(anchor, body, { title: 'Clear the queue?', cls: 'wwpop-confirm qpl-clearpop', onClose: () => res(v), initialFocus: '[data-act="qpl-' + ch[0] + '"]' });
  });
}
