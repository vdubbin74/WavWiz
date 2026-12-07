// 0.8.3: the selection bar for multi-select songs (selection.js). It sits at the bottom of the Library (sticky while you scroll), shows
// the count and the actions - Play next, Add to queue, Add to playlist… - and a Clear button; Esc clears too. Songs go in list order.
import { h } from './util.js';
import { canControl, playNext, addToQueue, pickPlaylist, refTracks, songsLabel } from './ui.js';
import { selCount, selIds, clearSel, onSelChange, inListOrder, onScreenOrder } from './selection.js';

/** The picked songs as one ref (in the order they are on screen). */
export const selRef = () => refTracks(inListOrder(selIds(), onScreenOrder()));
export const selLabel = n => `${n} selected`;

let escBound = false;
/** Esc clears the selection (unless a menu, dialog or text field has its own Esc job). */
function bindEsc() {
  if (escBound || typeof document === 'undefined') return; escBound = true;
  document.addEventListener('keydown', ev => {
    if (ev.key !== 'Escape' || ev.defaultPrevented || !selCount()) return;
    if (ev.target?.closest?.('input,textarea,select')) return;
    if (document.querySelector('dialog[open],.sheet,.pldrop,.ctxmenu,.wwpop')) return;
    clearSel();
  });
}

/** Build the bar. Put it last in the Library root; it shows itself while something is picked (and hides with its Library). */
export function selectionBar(S) {
  bindEsc();
  const count = h('span', { class: 'selcount', 'aria-live': 'polite' });
  const run = fn => async () => { const ok = await fn(selRef()); if (ok !== false) clearSel(); };
  const bar = h('div', { class: 'selbar', role: 'toolbar', 'aria-label': 'Selected songs', hidden: true },
    h('div', { class: 'selhead' }, count, h('button', { type: 'button', class: 'btn sm selclear', 'data-act': 'clear', 'aria-label': 'Clear selection', title: 'Clear selection (Esc)', onclick: clearSel }, '✕ Clear')),
    h('div', { class: 'selacts' },
      h('button', { type: 'button', class: 'btn sm', 'data-act': 'next', onclick: run(playNext) }, 'Play next'),
      h('button', { type: 'button', class: 'btn sm', 'data-act': 'queue', onclick: run(addToQueue) }, 'Add to queue'),
      h('button', { type: 'button', class: 'btn sm primary', 'data-act': 'playlist', 'aria-haspopup': 'menu', onclick: () => { pickPlaylist(S, selRef(), `Add ${songsLabel(selCount())} to…`, null, () => clearSel()); } }, 'Add to playlist…')));
  const paint = () => { const n = selCount(); bar.hidden = !n || !canControl(S); count.textContent = selLabel(n); bar.setAttribute('data-count', selLabel(n)); };
  onSelChange(paint); paint();
  return bar;
}
