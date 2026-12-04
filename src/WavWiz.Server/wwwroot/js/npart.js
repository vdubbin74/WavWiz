// 0.5.0 F98: the Album art shell (Settings > Appearance > Now Playing > Album art) as a small reusable piece, so the condensed + standalone mini
// players and the compact Now Playing strips show the same square ring / spinning disc / turntable record (0.8.1) / cassette as the panel.
// Markup matches the panel (.pn-art > .pn-disc, .pn-cass, .pn-cover, .pn-ring) so the shared .pn-art-<id> rules in app.css apply; the box
// carries its own pn-art-<id> + .playing + --np-frac, so it works outside .np-ctlpanel too.
import { h } from './util.js';
import { loadNpPrefs, normNpPrefs, NP_KEY, recInitials, recArcText } from './npstyle.js';

const ARTS = ['square', 'disc', 'record', 'cassette'];   // 0.8.1: record replaced sleeve (Jacket)
/** 0.8.1 render 4: the turntable for the Record art - plinth, black grooved record whose label (the cover, --np-cover) spins at 33 1/3 rpm
 * while playing, and a tonearm that follows track time (--np-frac: outer groove -> inner groove). Animation only: the arm is never draggable.
 * Paused / stopped: the record stops and the arm lifts and swings out. Fixed square box, so nothing reflows. */
export const recordEl = () => h('div', { class: 'pn-rec', 'aria-hidden': 'true' },
  h('div', { class: 'pr-plat' }, recLabel(), h('i', { class: 'pr-hole' })),
  h('div', { class: 'pr-arm' }, h('i', { class: 'pr-rod' }), h('i', { class: 'pr-head' }), h('i', { class: 'pr-wt' })),
  h('i', { class: 'pr-base' }), h('span', { class: 'pr-rpm' }, '33⅓ RPM'), h('span', { class: 'pr-st' }));
/** 0.8.1 t2730u: no album art (or it failed to load) -> the record label shows the artist's initials (bold, above the spindle), the artist name
 *  curved along the lower arc and a small off-center mark, so the spin is visible. They sit UNDER the cover layer (.pr-lbl::after paints
 *  --np-cover on top), so a real cover hides them with no extra state. Pure helpers (initials, arc text) live in npstyle.js. */
/** t2731u: call set(url) with the cover picture that actually loaded inside `node` (an <img> or a cover box with fallbacks), set(null) when
 *  none has; follows later loads, failures and src changes. */
export function watchCover(node, set) {
  const imgs = () => (node.tagName === 'IMG' ? [node] : [...node.querySelectorAll('img')]).filter(im => im.complete && im.naturalWidth > 0 && im.isConnected !== false);
  const pick = () => { const im = imgs().pop(); set(im ? (im.currentSrc || im.src) : null); };
  set(null); pick();
  node.addEventListener('load', ev => { if (ev.target?.tagName === 'IMG' && ev.target.naturalWidth > 0) set(ev.target.currentSrc || ev.target.src); }, true);
  node.addEventListener('error', () => setTimeout(pick, 0), true);
  if (node.tagName === 'IMG' && typeof MutationObserver !== 'undefined') new MutationObserver(() => { if (!(node.complete && node.naturalWidth > 0)) set(null); }).observe(node, { attributes: true, attributeFilter: ['src'] });
}
let recN = 0;
const SVGNS = 'http://www.w3.org/2000/svg';
function recLabel() {
  const lbl = h('i', { class: 'pr-lbl' });
  if (typeof document === 'undefined' || !document.createElementNS) return lbl;
  const id = 'prarc' + (++recN), mk = (t, at) => { const e = document.createElementNS(SVGNS, t); for (const [k, v] of Object.entries(at)) e.setAttribute(k, v); return e; };
  const svg = mk('svg', { class: 'pr-lsvg', viewBox: '0 0 100 100' });
  const path = mk('path', { id, d: 'M 16.2 37.7 A 36 36 0 1 0 83.8 37.7', fill: 'none' });
  const ini = mk('text', { class: 'pr-ini', x: '50', y: '41', 'text-anchor': 'middle', 'dominant-baseline': 'central' });
  const arc = mk('text', { class: 'pr-arc', 'text-anchor': 'middle' }), tp = mk('textPath', { href: '#' + id, startOffset: '50%' }); arc.append(tp);
  const mark = mk('path', { class: 'pr-mark', d: 'M 76 55 l 7 4 l -7 4 z' });
  svg.append(path, ini, arc, mark); lbl.append(svg);
  return lbl;
}
/** t2730u: a cloned panel (Settings preview) loses or duplicates the arc path ids - give every record label in `root` its own again. */
export function reidRecords(root) {
  for (const svg of root?.querySelectorAll?.('.pr-lsvg') || []) { const id = 'prarc' + (++recN); svg.querySelector('path:not(.pr-mark)')?.setAttribute('id', id); svg.querySelector('.pr-arc textPath')?.setAttribute('href', '#' + id); }
}
/** Put the playing song's artist (title as the fallback) on every record label inside `root` (shown only while there is no cover). */
export function setRecordText(root, artist, title) {
  if (!root?.querySelectorAll) return;
  const ini = recInitials(artist, title), arc = recArcText(artist);
  for (const svg of root.querySelectorAll('.pr-lsvg')) {
    const t = svg.querySelector('.pr-ini'), tp = svg.querySelector('.pr-arc textPath');
    if (t && t.textContent !== ini) { t.textContent = ini; t.setAttribute('font-size', ini.length > 1 ? '30' : '36'); }
    if (tp && tp.textContent !== arc.text) { tp.textContent = arc.text; svg.querySelector('.pr-arc').setAttribute('font-size', String(arc.size));
      if (arc.fit) { tp.setAttribute('textLength', String(arc.fit)); tp.setAttribute('lengthAdjust', 'spacingAndGlyphs'); } else { tp.removeAttribute('textLength'); tp.removeAttribute('lengthAdjust'); } }   // a long name is squeezed to the arc, never cut off
  }
}
/** pure: the class list for an art box (one pn-art-<id>, plus playing). */
export const npArtBoxClass = (art, playing = false, extra = '') => ['npa-box', 'pn-art-' + (ARTS.includes(art) ? art : art === 'sleeve' ? 'record' : 'square'), playing ? 'playing' : '', extra].filter(Boolean).join(' ');

export function npArtBox({ cls = '', cover = null, live = true } = {}) {
  const spool = s => h('span', { class: 'pc-sp pc-' + s }, h('i', { class: 'pc-tape' }), h('i', { class: 'pc-hub' }));
  const cass = h('div', { class: 'pn-cass', 'aria-hidden': 'true' }, h('i', { class: 'pc-lbl' }),
    ...['tl', 'tr', 'bl', 'br', 'bc'].map(c => h('i', { class: 'pc-scr pc-' + c })), h('div', { class: 'pc-well' }, h('i', { class: 'pc-bridge' }), spool('l'), spool('r')), h('div', { class: 'pc-notch' }, h('i'), h('i'), h('i')));
  const disc = h('div', { class: 'pn-disc', 'aria-hidden': 'true' }, h('i'));
  const coverBox = h('div', { class: 'pn-cover' });
  const ring = h('span', { class: 'pn-ring', 'aria-hidden': 'true' });
  ring.innerHTML = '<svg viewBox="0 0 100 100" preserveAspectRatio="none"><rect class="trk" x="1.5" y="1.5" width="97" height="97" rx="9" pathLength="100"/><rect class="val" x="1.5" y="1.5" width="97" height="97" rx="9" pathLength="100"/></svg>';
  const val = ring.querySelector('.val');
  const art = h('div', { class: 'pn-art' }, disc, cass, coverBox, ring, recordEl());
  const el = h('div', { class: npArtBoxClass('square', false, cls) }, art);
  let a = 'square', playing = false;
  const paint = () => { el.className = npArtBoxClass(a, playing, cls); el.dataset.art = a; };
  const setArt = p => { a = normNpPrefs(typeof p === 'string' ? { art: p } : p).art; paint(); };
  // t2731u: the record label follows the picture that really loaded (track art OR the artist-photo fallback the Queue shows, and a later src
  // swap in the mini player) - it used to copy the first <img> src once, so a failed track cover left the label blank. Nothing loaded = none.
  const setCover = node => { if (!node) return; coverBox.replaceChildren(node); watchCover(node, u => art.style.setProperty('--np-cover', u ? `url("${u}")` : 'none')); };   // F104: Jacket label crop
  const setPlaying = on => { if (!!on !== playing) { playing = !!on; paint(); } };
  const setFrac = f => { f = Math.min(1, Math.max(0, +f || 0)); el.style.setProperty('--np-frac', f.toFixed(4)); val?.setAttribute('style', 'stroke-dashoffset:' + (100 - f * 100)); };
  if (cover) setCover(cover);
  setArt(loadNpPrefs());
  if (live && typeof window !== 'undefined') { window.addEventListener('wavwiz:npstyle', () => setArt(loadNpPrefs())); window.addEventListener('storage', ev => { if (ev.key === NP_KEY) setArt(loadNpPrefs()); }); }
  return { el, art, setArt, setCover, setPlaying, setFrac, get value() { return a; } };
}
