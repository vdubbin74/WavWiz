import { h, api, toast, fmtTime } from './util.js';
import { cover, coverGlyph, trackArt, artistCover } from './art.js';
import { icon } from './icons.js';
import { pulse } from './motion.js';
import { attachItem, refTracks, refNode, albumNode, canControl, isAdmin, playNow, playShuffled, addToQueue, playNext, chunked, pickPlaylist, songsLabel, MIME } from './ui.js';
import { PD, pointerDropTarget } from './pdrag.js';
import { SORTS, loadLibPrefs, saveLibPrefs, sortRows, isLetterSort, letterIndex, LETTERS, fitAzLetters, visibleCssHeight, tabView, VIEW_TABS, blockColors, tileSpec, tileCount, byDecade } from './libsort.js';
import { heartBtn, albumRef, loadFavs } from './fav.js';
import { rateChip, loadRatings } from './rating.js';
import { openCtx } from './ctxmenu.js';
import { setRadioView } from './radiostation.js';
import { homePage, artistPage, moreByShelf, skeleton, applyLook, qualityBadge, stationBtn, rndBtn, moreMenu } from './libpremium.js';   // 0.8.2 library look
import { qualityOf, fmtTotal, tileLine, isHires } from './libquality.js';
import { openSmartEditor } from './smartpl.js';
import { selectionBar } from './selbar.js';
import { clearSel } from './selection.js';

const TABS = [['home', 'Home'], ['artists', 'Artists'], ['albums', 'Albums'], ['genres', 'Genres'], ['years', 'Years'], ['recent', 'Recently added'], ['folders', 'Folders'], ['favorites', '♥ Favorites'], ['playlists', 'Playlists'], ['radio', 'Radio'], ['remote', 'Remote']];
// 0.3.5 J9: Playlists + Radio were category tabs; F235 made them sources; F239 promotes sources to top xtabs above search.
// 0.8.2: + Library health (duplicates, missing tags / art, unreadable files, hidden songs)
const ALL_TOOL_TABS = [['rip', 'CD ripper'], ['tags', 'Tag & cover fix'], ['health', 'Library health'], ['cleanup', 'Tidy up library']];
// 0.4.8 F57: the CD ripper only exists in the PC app (this machine, not a phone/remote browser) - decided by client type, not screen width
let ripOk = false;
export function setRipAllowed(auth, ua = navigator.userAgent) { ripOk = !!auth?.thisMachine && (auth?.serverOs ?? 'windows') === 'windows' && !/iPhone|iPad|iPod|Android|Mobile/i.test(ua); document.documentElement.dataset.rip = ripOk ? '1' : '0'; TOOL_TABS = ALL_TOOL_TABS.filter(t => t[0] !== 'rip' || ripOk); return ripOk; }
export const ripAllowed = () => ripOk;
export let TOOL_TABS = ALL_TOOL_TABS.filter(t => t[0] !== 'rip');
export const EXTRA_TABS = new Set(['playlists', 'radio', 'inputs', 'rip', 'tags', 'health', 'cleanup']);
export const LIB_SOURCES = ['local', 'remote', 'radio', 'playlists', 'inputs'];
/** 0.7.2: sources that are one page of their own (no categories, sort or tiles switch): Radio, Playlists and the server PC's audio inputs. */
export const PAGE_SOURCES = new Set(['radio', 'playlists', 'inputs']);
/** 0.7.2: the Inputs source tab shows only when the server PC's Player has inputs (most homes never see it). */
export const showInputsTab = n => Number(n) > 0;
export const LIB_SOURCE_KEY = 'wavwiz.libSource';
export const LIB_RSID_KEY = 'wavwiz.libRsid';
const LOCAL_CATS = new Set(['home', 'artists', 'albums', 'genres', 'years', 'recent', 'folders', 'favorites']);
const REMOTE_CATS = new Set(['artists', 'albums', 'recent']);
const tabToRmode = k => k === 'recent' ? 'newest' : (k === 'artists' ? 'artists' : 'albums');
/** F235/F239: category strip by source. Radio / Playlists / Remote are top source tabs (never rs:*). Tools ⋯ Local-only. */
export function libTabs(expanded, source = 'local') {
  if (source === 'remote') {
    return expanded
      ? { main: ['artists', 'albums', 'recent'], more: [], tools: [] }
      : { main: ['artists', 'albums', 'recent'], row2: [], more: [], tools: [] };
  }
  // Local (default): Favorites / Folders stay; Radio + Playlists removed from the category strip
  // 0.6.9 #4: the sections line up with Remote - Artists, Albums, Recently added first on both sources, then Local's own Genres / Years / Folders / Favorites
  return expanded
    ? { main: ['home', 'artists', 'albums', 'recent', 'genres', 'years', 'folders', 'favorites'], more: [], tools: TOOL_TABS.map(t => t[0]) }
    : { main: ['home', 'artists', 'albums', 'recent', 'genres', 'folders'], row2: ['years', 'favorites'], more: [], tools: [] };   // 0.8.2: Home first (shelves)
}
/** 0.6.9 #4: the search box says the same thing on Local and Remote (both search songs, albums and artists); Radio filters My stations, Playlists the playlists. */
export const searchPlaceholder = (source, plKind) => source === 'radio' ? 'Search stations…' : source === 'playlists' ? (plKind === 'smart' ? 'Search smart playlists…' : 'Search playlists…') : 'Search songs, albums and artists…';
/** 0.6.9 #4: Remote Artists sort by artist name / album count (the shared Remote sort said "Album name"); Remote Recently added keeps the server's newest-first order unless picked. */
export const remoteSortKind = (rmode, stacked = false) => stacked ? 'remote' : rmode === 'artists' ? 'rartists' : rmode === 'newest' ? 'rrecent' : 'remote';
/** F174 leftover key "rs:{serverId}" — still recognized for saved-tab migration (F235 drops the tabs). */
export const isRsTab = k => typeof k === 'string' && k.startsWith('rs:');
const GRID_KINDS = new Set(['albums', 'recent', 'favorites', 'artists', 'genres', 'years', 'remote', 'radio', 'playlists']);
const COUNT_LABEL = { artists: 'artists', albums: 'albums', genres: 'genres', years: 'years', recent: 'albums', folders: 'folders', favorites: 'favorites', songs: 'songs', radio: 'stations', playlists: 'playlists', inputs: 'inputs' };

const folderGlyph = () => icon('folder', 'fold-ic');
/** 0.2.1 F13: round artist photo (MusicBrainz / Wikidata via the server, cached); a generated portrait until / unless one is found. */
const artistArt = a => artistCover(a.name, a.artTrackIds, 'lg rnd', 384);      // 0.2.2 T4d: photo, else album covers, else generated portrait
/** 0.2.1 F13: "Artist · 2021" under album tiles. */
export const albumSub = al => [al.artist, al.year || null].filter(Boolean).join(' · ');
/** 0.2.1 F13: album page header color = the cover's dominant color (average of its colorful pixels), applied as --dom. */
export function dominantColor(img) {
  try {
    const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, 32, 32);
    return dominantOf(g.getImageData(0, 0, 32, 32).data);
  } catch { return null; }
}
/** Pure part (tested): the most common colorful hue bucket of RGBA pixels, averaged; mostly gray pictures fall back to the overall average. */
export function dominantOf(d) {
  const B = Array.from({ length: 12 }, () => [0, 0, 0, 0]); let R = 0, G = 0, Bl = 0, n = 0;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b); R += r; G += g; Bl += b; n++;
    if (mx - mn < 40 || mx < 50) continue;
    let hh = mx === r ? (g - b) / (mx - mn) : mx === g ? 2 + (b - r) / (mx - mn) : 4 + (r - g) / (mx - mn); hh = ((hh * 60) + 360) % 360;
    const k = B[Math.floor(hh / 30) % 12], w = (mx - mn) / 255; k[0] += r * w; k[1] += g * w; k[2] += b * w; k[3] += w;
  }
  const best = B.reduce((a, k) => k[3] > a[3] ? k : a, [0, 0, 0, 0]);
  if (!n) return null;
  if (best[3] < n * 0.04) return `rgb(${Math.round(R / n)},${Math.round(G / n)},${Math.round(Bl / n)})`;
  return `rgb(${Math.round(best[0] / best[3])},${Math.round(best[1] / best[3])},${Math.round(best[2] / best[3])})`;
}

/** Tag-based library: grouping comes from the songs' tags (Artist/Album/Genre/Year), never from the folder layout. Folders is its own tab.
 * 0.2.0 items 13-16: sort + A-Z/Z-A flip on every tab (remembered per tab), letter strip on long name-sorted lists, hearts (server
 * favorites) on songs and albums with a Favorites tab, Albums as a cover grid or a list, and the Expanded view (setExpanded) with
 * every tab, a toolbar (filter, sort, flip, grid/list, count) and a big cover grid. */
/** 0.8.1: where each Library list was scrolled to, for this page session only (memory, so an app restart starts at the top). Keyed by
 *  layout + source + tab + search + open pages, so leaving the Library (another phone tab, the Library rail, Now Playing) and coming back,
 *  or Back from an album, lands where you were. */
const LIB_SCROLL = new Map();
export const libScrollKey = ({ layout, expanded, source, rsid, tab, q, stack }) => [layout, expanded ? 1 : 0, source, rsid || '', tab, q || '', (stack || []).map(p => p.title).join('/')].join('|');
export function libraryView(S, opts = {}) {
  const phone = !!opts.phone;            // F250-P2: opt-in full-page presentation, never desktop panels
  const compact = !!opts.compact;       // desktop left panel: ARTISTS / ALBUMS / GENRES / FOLDERS + a count, Years / Recently added / Favorites under "more"
  let expanded = false;
  let P = loadLibPrefs(); const seed = (Date.now() & 0xffff) || 1;
  const session = {};      // 0.2.1 F4: a Tiles/List pick that is not remembered (Remember view per tab off) lasts until the page reloads
  const st = { tab: (compact ? S.libTabC : S.libTab) || 'home', stack: [], q: '', count: null, kind: null, dirty: false };
  // 0.8.2: Home is the default landing. After the update it opens once on Home (each layout), then the Library remembers the last tab as before.
  try { const k = 'wavwiz.libHome082.' + (compact ? 'c' : phone ? 'p' : 'd'); if (!localStorage.getItem(k)) { st.tab = 'home'; localStorage.setItem(k, '1'); } } catch { /* private mode */ }
  const root = h('div', { class: compact ? 'lib compact' : (phone ? 'lib phone-library' : 'lib') }), head = h('div'), tools = h('div', { class: 'libtools' }), crumbs = h('div', { class: 'crumbs' }),
    content = h('div', { class: 'libcontent' }), strip = h('nav', { class: 'azstrip', 'aria-label': 'Jump to letter', hidden: true }), countEl = h('div', { class: 'libcount small dim' });
    const azBubble = h('div', { class: 'azbubble', hidden: true, 'aria-hidden': 'true' });
    const hideAzBubble = () => { azBubble.hidden = true; azBubble.textContent = ''; };
    const showAzBubble = (letter, ev) => {
      if (!letter) return hideAzBubble();
      azBubble.textContent = letter;
      azBubble.hidden = false;
      const r = strip.getBoundingClientRect();
      const y = (ev && (ev.clientY ?? ev.touches?.[0]?.clientY)) ?? (r.top + r.height / 2);
      azBubble.style.top = `${Math.max(8, Math.min(r.height - 8, y - r.top))}px`;
    };
    const azBtnAt = ev => {
      const pt = ev.touches?.[0] || ev.changedTouches?.[0] || ev;
      const y = pt.clientY, buttons = [...strip.querySelectorAll('button[data-letter]')];
      if (!buttons.length) return null;
      let best = null, bestD = Infinity;
      for (const b of buttons) {
        const r = b.getBoundingClientRect(), mid = (r.top + r.bottom) / 2, d = Math.abs(mid - y);
        if (d < bestD) { bestD = d; best = b; }
      }
      return best;
    };
    // sticky offsets are measured inside the scroller's padding (the phone page scroller has 8px), the header's own top:-8px cancels it
    const azScrollerPad = () => { for (let n = strip.parentElement; n && n !== document.documentElement; n = n.parentElement) { const cs = getComputedStyle(n); if (/auto|scroll/.test(cs.overflowY)) return parseFloat(cs.paddingTop) || 0; } return 0; };
    const azHeader = () => strip.closest?.('.lib')?.querySelector?.(':scope > .libtop') || null;   // phone only: the sticky header block
    const azClipHeight = el => {
      if (!el) return 0;
      const ch = el.clientHeight;
      const r = el.getBoundingClientRect?.();
      if (!r || !(r.height > 0)) return ch || 0;
      let vis = r.height;
      let lo = r.top, hi = r.bottom;   // 0.8.3: the visible band, kept so the phone header can be taken off its top
      const clip = (top, bot) => { vis = Math.min(vis, Math.max(0, Math.min(r.bottom, bot) - Math.max(r.top, top))); lo = Math.max(lo, top); hi = Math.min(hi, bot); };
      for (let n = el.parentElement; n && n !== document.documentElement; n = n.parentElement) {
        const oy = n.ownerDocument?.defaultView?.getComputedStyle?.(n)?.overflowY || '';
        if (oy === 'auto' || oy === 'scroll' || oy === 'hidden' || oy === 'clip') {
          const p = n.getBoundingClientRect();
          clip(p.top, p.bottom);
        }
      }
      const win = el.ownerDocument?.defaultView, vv = win?.visualViewport;
      if (vv) clip(vv.offsetTop, vv.offsetTop + vv.height);
      else if (win) clip(0, win.innerHeight);
      // 0.8.3: on the phone page the header (.libtop) is sticky over the list; the rail only gets the part of the list below it
      const hdr = azHeader();
      if (hdr) { const hb = hdr.getBoundingClientRect?.().bottom; if (hb > lo) vis = Math.min(vis, Math.max(0, hi - hb)); }
      return visibleCssHeight(ch, r.height, vis);
    };
    const paintAz = (idx) => {
      const hdr = azHeader(); strip.style.top = hdr ? Math.max(0, (hdr.offsetHeight || 0) - azScrollerPad()) + 'px' : '';   // 0.8.3: sticky offset = header height, so no letters hide under it
      const hgt = azClipHeight(strip.parentElement);
      const plan = fitAzLetters(hgt);
      const nLet = plan.filter(it => it.kind === 'letter').length;
      const fs = hgt && nLet ? Math.max(6, Math.min(11, (hgt - 8) / nLet)) : 10;
      strip.style.setProperty('--az-fs', fs + 'px');
      strip.replaceChildren(...plan.map(it => {
        if (it.kind === 'dot') return h('span', { class: 'azdot', 'aria-hidden': 'true' }, '·');
        const ch = it.ch, on = idx.has(ch);
        return h('button', { type: 'button', class: on ? '' : 'off', disabled: !on, 'data-letter': ch, 'aria-label': `Jump to ${ch}` }, ch);
      }), azBubble);
      strip.style.height = hgt ? hgt + 'px' : '';
    };
    let azScrub = false;
    const azFrom = (ev, hop) => {
      const btn = azBtnAt(ev); if (!btn) return;
      const l = btn.dataset.letter;
      showAzBubble(l, ev);
      if (hop && !btn.disabled) jump?.(l);
    };
    strip.addEventListener('pointerdown', ev => {
      if (ev.button != null && ev.button !== 0) return;
      const btn = ev.target.closest?.('button[data-letter]');
      azScrub = true;
      try { strip.setPointerCapture?.(ev.pointerId); } catch { /* ignore */ }
      if (btn) azFrom(ev, true);
      ev.preventDefault();
    });
    strip.addEventListener('pointermove', ev => { if (azScrub) azFrom(ev, true); });
    const endAz = ev => { if (!azScrub) return; azFrom(ev, true); azScrub = false; hideAzBubble(); };
    strip.addEventListener('pointerup', endAz);
    strip.addEventListener('pointercancel', endAz);
    strip.addEventListener('pointerleave', ev => { if (!azScrub) hideAzBubble(); });
    let azRaf = 0;
    const azResize = () => {
      const go = () => { azRaf = 0; if (!strip.hidden && strip._azIdx) paintAz(strip._azIdx); };
      if (typeof requestAnimationFrame === 'function') { if (azRaf) return; azRaf = requestAnimationFrame(go); }
      else go();
    };

  // 0.2.1 F5: the filter box is ONE persistent element. Redraws never re-create or re-parent it while you type (that dropped focus after
  // every keystroke); filtering is debounced, and focus + caret are restored if a layout switch ever has to move it.
  const runQuery = () => { clearTimeout(search._t); const q = search.value.trim(); if (q !== st.q) { setQuery(q); draw(); } };
  const search = h('input', { type: 'search', enterkeyhint: 'search', placeholder: searchPlaceholder('local'), 'aria-label': 'Search the library', oninput: () => { clearTimeout(search._t); search._t = setTimeout(runQuery, 250); } });
  // 0.7.1 t2049u: the iOS keyboard stayed up over the results. A <form> gives iOS a Search key; Search / Enter runs the search now and
  // closes the keyboard (blur). Touching or scrolling the results (phone) and opening a result also close it; while it is open the page
  // gets a spacer the keyboard's height (visualViewport) so the last row can scroll above it and the mini player / tab bar.
  const searchField = h('form', { class: 'field libsearch', role: 'search', action: '', onsubmit: ev => { ev.preventDefault(); runQuery(); search.blur(); } }, search);
  const kbPad = h('div', { class: 'lib-kbpad', 'aria-hidden': 'true' });
  const handset = () => !!document.documentElement?.classList?.contains('handset');
  const dropKb = () => { if (document.activeElement === search) search.blur(); };
  const kbInset = () => { const vv = window.visualViewport; return vv ? Math.max(0, Math.round(window.innerHeight - vv.height - (vv.offsetTop || 0))) : 0; };
  const paintKb = () => { const px = handset() && document.activeElement === search ? kbInset() : 0; kbPad.style.height = px ? px + 'px' : ''; kbPad.hidden = !px; };
  kbPad.hidden = true;
  search.addEventListener('focus', () => { paintKb(); setTimeout(paintKb, 350); });   // the keyboard animates in
  search.addEventListener('focusout', paintKb);
  // F239: source tabs (Local|Remote|Radio|Playlists) above search — xtabs underline chrome in compact + expanded
  const srcSlot = h('div', { class: 'libsrcslot' });
  const tabsSlot = h('div', { class: 'libtabslot' }), headRow = h('div', { class: 'row libhead' }, tabsSlot);
  head.append(headRow);
  const scrollEl = h('div', { class: 'libscroll', ontouchstart: () => { if (handset()) dropKb(); } }, content, strip);
  // 0.8.1: the phone Library page scrolls as a whole, so its top menu (sources, search, categories, sort / view, count, Back) sits in one
  // sticky block that stays pinned while the list scrolls under it. Desktop panels already scroll only the list.
  const topEl = phone ? h('div', { class: 'libtop' }, srcSlot, searchField, head, tools, countEl, crumbs) : null;
  const selBar = selectionBar(S);   // 0.8.3: multi-select songs - the sticky bar (hidden until something is picked)
  if (topEl) root.append(topEl, scrollEl, selBar, kbPad); else root.append(srcSlot, searchField, head, tools, countEl, crumbs, scrollEl, selBar, kbPad);
  if (typeof ResizeObserver !== 'undefined') { new ResizeObserver(azResize).observe(strip.parentElement); if (topEl) new ResizeObserver(azResize).observe(topEl); }   // 0.8.3: header height changes (chips, count line) move the rail's top
  if (typeof window !== 'undefined') {
    window.addEventListener('scroll', azResize, true);
    window.addEventListener('resize', azResize);
    window.visualViewport?.addEventListener('resize', azResize);
    window.visualViewport?.addEventListener('resize', paintKb);
    // t2049u: starting to scroll (a finger drag anywhere but the search box) closes the keyboard. Not 'scroll': iOS scrolls the page itself
    // to bring the focused box into view, which would close the keyboard the moment it opens.
    window.addEventListener('touchmove', ev => { if (handset() && document.activeElement === search && !searchField.contains(ev.target)) dropKb(); }, { passive: true, capture: true });
  }

  /** F239/t2544u: search always under source tabs — never into headRow (that jumped lines on expand). Preserve focus + caret. */
  const placeSearch = () => {
    if (searchField.previousElementSibling === srcSlot) return;   // 0.8.1: on phone both sit in the sticky .libtop
    const had = document.activeElement === search, a = search.selectionStart, b = search.selectionEnd;
    srcSlot.after(searchField);
    if (had) { search.focus({ preventScroll: true }); try { search.setSelectionRange(a, b); } catch { /* type=search */ } }
  };
  // 0.8.3: hover the Playlists tab for ~500 ms while dragging Library items to switch there and drop on a playlist.
  // PC only (html.handset / TV keep ⋯ / long-press). Stay on Playlists after a drop. Esc still cancels the drag.
  const SPRING_MS = 500;
  const springPark = h('div', { class: 'lib-drag-park', hidden: true, 'aria-hidden': 'true' });
  let springTimer = 0, springKeepSrc = false;
  const springOk = () => !document.documentElement.classList.contains('handset') && !document.documentElement.classList.contains('tv');
  const libDragOn = ev => {
    if (!springOk()) return false;
    if (PD.active?.payload?.lib) return true;
    if (ev?.dataTransfer?.types) return ev.dataTransfer.types.includes(MIME);
    return false;
  };
  const disarmSpring = () => { clearTimeout(springTimer); springTimer = 0; srcSlot.querySelector('[data-src=playlists]')?.classList.remove('lib-spring'); };
  function springToPlaylists() {
    disarmSpring();
    if (!springOk()) return;
    const onSmart = extras.playlists?.kind?.() === 'smart';
    if (st.source === 'playlists' && !onSmart) return;
    // 0.8.3: land on regular Playlists (smart lists are not drop targets)
    extras.playlists?.setKind?.('playlists');
    if (st.source === 'playlists') { Promise.resolve(draw()); return; }
    const row = root.querySelector('.dragging');
    if (row) springPark.append(row);   // keep pointer-capture / HTML5 drag source alive across the redraw
    st.source = 'playlists'; saveSource();
    st.stack = []; st.q = ''; search.value = '';
    springKeepSrc = true;
    Promise.resolve(draw()).finally(() => { springKeepSrc = false; });
  }
  function armSpring(btn) {
    if (!springOk()) return;
    if (st.source === 'playlists' && extras.playlists?.kind?.() !== 'smart') return;
    btn.classList.add('lib-spring');
    if (springTimer) return;
    springTimer = setTimeout(() => { springTimer = 0; springToPlaylists(); }, SPRING_MS);
  }
  const srcTabs = () => {
    const row = h('div', { class: 'tabs xtabs libsrc-tabs', role: 'tablist', 'aria-label': 'Library source' },
      ...[['local', 'Local'], ['remote', 'Remote'], ['radio', 'Radio'], ['playlists', 'Playlists'], ...(showInputsTab(inputsN) || st.source === 'inputs' ? [['inputs', 'Inputs']] : [])].map(([k, l]) =>
        h('button', { type: 'button', role: 'tab', 'data-src': k, class: st.source === k ? 'on' : '', 'aria-selected': String(st.source === k), onclick: () => setSource(k) }, l)));
    const pl = row.querySelector('[data-src=playlists]');
    if (pl && canControl(S)) {
      pl.addEventListener('dragenter', ev => { if (libDragOn(ev)) { ev.preventDefault(); armSpring(pl); } });
      pl.addEventListener('dragover', ev => { if (libDragOn(ev)) { ev.preventDefault(); ev.dataTransfer.dropEffect = 'copy'; armSpring(pl); } });
      pl.addEventListener('dragleave', ev => { if (!pl.contains(ev.relatedTarget)) disarmSpring(); });
      pl.addEventListener('drop', ev => { disarmSpring(); ev.preventDefault(); });   // drop belongs on a playlist row, not the tab
      pointerDropTarget(pl, {
        accept: p => !!p?.lib && st.source !== 'playlists' && springOk(),
        over: () => armSpring(pl),
        leave: () => disarmSpring(),
        drop: () => { disarmSpring(); },
      });
    }
    return row;
  };
  const clearSpringPark = () => { if (!PD.active) springPark.replaceChildren(); };
  root.append(springPark);
  if (typeof window !== 'undefined') {
    window.addEventListener('dragend', () => { disarmSpring(); clearSpringPark(); }, true);
    window.addEventListener('pointerup', () => setTimeout(clearSpringPark, 0), true);
    window.addEventListener('keydown', ev => { if (ev.key === 'Escape') disarmSpring(); }, true);
  }

  const extras = opts.extras || {};
  // 0.7.2: how many audio inputs the server PC has (the Inputs source tab appears only then); refreshed when the list changes
  let inputsN = 0;
  const loadInputsN = async () => { try { const r = await api('/inputs'), n = (r?.inputs || []).length, ch = n !== inputsN; inputsN = n; return ch; } catch { return false; } };
  let RS = [];      // F174/F235/F239: /remote/servers rows — server chip on tools row when Remote + 2+ servers (never source tabs)
  const RS_ALL = 'all';   // 0.8.2: the Remote dropdown's "All remote libraries" (saved in the same rsid pref)
  const rsById = id => RS.find(x => x.id === id) || null;
  const loadRS = async () => { try { const r = await api('/remote/servers'), nx = r?.servers || [], sig = l => JSON.stringify(l.map(x => [x.id, x.label, !!x.lastError])), ch = sig(nx) !== sig(RS); RS = nx; return ch; } catch { return false; } };
  const saveTab = () => { if (compact) S.libTabC = st.tab; else S.libTab = st.tab; };
  const saveSource = () => { try { localStorage.setItem(LIB_SOURCE_KEY, st.source); } catch { /* private mode */ } };
  const saveRsid = () => { try { if (st.rsid) localStorage.setItem(LIB_RSID_KEY, st.rsid); } catch { /* private mode */ } };
  // F235: migrate saved F174 rs:* / radio / playlists / bare remote tabs into source + category
  const seedTab = st.tab;
  let seedSource = 'local', seedRsid = null;
  try { const s = localStorage.getItem(LIB_SOURCE_KEY); if (LIB_SOURCES.includes(s)) seedSource = s; } catch { /* */ }
  try { seedRsid = localStorage.getItem(LIB_RSID_KEY) || null; } catch { /* */ }
  if (isRsTab(seedTab)) { seedSource = 'remote'; seedRsid = seedTab.slice(3); st.tab = 'artists'; }
  else if (seedTab === 'remote') { seedSource = 'remote'; st.tab = 'artists'; }
  else if (seedTab === 'radio') { seedSource = 'radio'; st.tab = compact ? 'artists' : 'albums'; }
  else if (seedTab === 'playlists') { seedSource = 'playlists'; st.tab = compact ? 'artists' : 'albums'; }
  else if (seedTab === 'inputs') { seedSource = 'inputs'; st.tab = compact ? 'artists' : 'albums'; }
  else if (!localStorage.getItem(LIB_SOURCE_KEY) && seedSource === 'local') { /* keep */ }
  st.source = seedSource; st.rsid = seedRsid; st.rmode = tabToRmode(st.tab);
  if (st.source === 'remote' && !REMOTE_CATS.has(st.tab)) { st.tab = 'artists'; st.rmode = 'artists'; }
  if (st.source === 'local' && !LOCAL_CATS.has(st.tab) && !TOOL_TABS.some(t => t[0] === st.tab)) { st.tab = compact ? 'artists' : 'albums'; }
  saveTab(); saveSource();
  const pick = k => {
    if (TOOL_TABS.some(t => t[0] === k)) { if (!expanded) k = 'artists'; st.source = 'local'; saveSource(); }
    st.tab = k; saveTab();
    if (st.source === 'remote') { st.rmode = tabToRmode(k); if (!REMOTE_CATS.has(k)) { st.tab = 'artists'; st.rmode = 'artists'; saveTab(); } }
    st.stack = []; st.q = ''; search.value = ''; draw();
  };
  const setSource = s => {
    if (!LIB_SOURCES.includes(s) || s === st.source) return;
    const prev = st.source; st.source = s; saveSource();
    st.stack = []; st.q = ''; search.value = '';
    if (s === 'remote') {
      if (!REMOTE_CATS.has(st.tab)) st.tab = 'artists';
      st.rmode = tabToRmode(st.tab); saveTab();
    } else if (s === 'local') {
      if (!LOCAL_CATS.has(st.tab) && !TOOL_TABS.some(t => t[0] === st.tab)) { st.tab = compact ? 'artists' : 'albums'; saveTab(); }
    } else { /* radio / playlists / inputs: leave last Local/Remote category prefs alone */ void prev; }
    draw();
  };
  const tname = k => (TABS.find(t => t[0] === k) || TOOL_TABS.find(t => t[0] === k) || [k, k])[1];
  const tabBtn = (k, cls = '') => h('button', { role: 'tab', 'data-tab': k, class: ((st.tab === k && !st.stack.length) ? 'on ' : '') + cls, 'aria-selected': String(st.tab === k), onclick: () => pick(k) }, tname(k));   // 0.8.3: title case everywhere (the panel used to upper-case its chips; Expanded did not)
  // 0.4.6 F40: no native <select> in the Library (WebView2 draws its open list in Windows colors): themed dropdown buttons that open the themed menu.
  const ddBtn = (cls, label, txt, opts, cur, onpick) => { const b = h('button', { type: 'button', class: 'wwdd ' + cls, 'aria-label': label, 'aria-haspopup': 'menu', title: label },
      h('span', { class: 'wwdd-t' }, txt), h('span', { class: 'wwdd-c', 'aria-hidden': 'true' }, '▾'));
    b.onclick = () => { const r = b.getBoundingClientRect(); openCtx(r.left, r.bottom + 2, opts.map(([v, t]) => ({ id: 'dd:' + v, label: (v === cur ? '✓ ' : '') + t, onclick: () => onpick(v) })), { label, from: b }); };
    return b; };
  const toolsSel = keys => ddBtn('moresel toolsel' + (keys.includes(st.tab) ? ' on' : ''), 'Tools', '⋯', keys.map(k => [k, tname(k)]), st.tab, k => pick(k));
  const moreSel = keys => ddBtn('moresel' + (keys.includes(st.tab) ? ' on' : ''), 'More ways to browse', '⋯', keys.map(k => [k, tname(k).replace('♥ ', '')]), st.tab, k => pick(k));
  // 0.4.6 F34: the side panel's tabs are ONE row that always fits the panel: tabs that do not fit at this width / scaling / theme go into the "⋯"
  // overflow, a tab-style button (themed like the tabs, never a native select) that opens the themed menu with them + Years / Recently added /
  // Favorites. Re-fitted whenever the panel changes size.
  const ctabRow = T => {
    const keys = [...T.main, ...T.row2], btns = keys.map(k => tabBtn(k));
    const more = h('button', { type: 'button', class: 'tabmore', role: 'tab', 'aria-haspopup': 'menu', 'aria-label': 'More ways to browse', title: 'More ways to browse' }, '⋯');
    const row = h('div', { class: 'tabs ctabs', role: 'tablist' }, btns, more), wrap = h('div', { class: 'ctabwrap' }, row);
    const hiddenKeys = () => keys.filter((k, i) => btns[i].hidden);
    const paintMore = () => { const inMore = [...hiddenKeys(), ...T.more].includes(st.tab) && !st.stack.length; more.classList.toggle('on', inMore); more.setAttribute('aria-selected', String(inMore)); };
    // 0.4.7: fit against the space the panel gives the row (the wrap), measured after layout. Not laid out yet (hidden panel, width 0, cold
    // load before the grid settles): show every tab and wait for the next measure, never push every tab into the overflow.
    // 0.4.9: the wrap is a content-sized flex item in the header, so once tabs were hidden (e.g. mid-way through the reopen-from-collapsed
    // animation) it stayed that narrow and never resized again: watch the panel itself, whose width does change, and re-fit on that too.
    let panelObs = false, ro = null;
    const fit = () => {
      if (!row.isConnected) return;
      if (!panelObs && ro) { const pan = wrap.closest('.libpanel'); if (pan) { ro.observe(pan); panelObs = true; } }
      btns.forEach(b => { b.hidden = false; });
      const room = wrap.clientWidth;
      if (!(room > 0) || !row.offsetParent) { paintMore(); return; }
      // 0.8.3: measure WITHOUT the "⋯" chip first: when every tab fits there is nothing for "⋯" to hold, so it is left out (no menu with only
      // the disabled "Tools in Expanded view" hint). Only when tabs overflow does the chip join the row and take its own width into account.
      more.hidden = !T.more.length;
      for (let i = btns.length - 1; i >= 0 && row.scrollWidth > row.clientWidth + 0.5; i--) {
        if (more.hidden) { more.hidden = false; i++; continue; }
        btns[i].hidden = true;
      }
      if (btns.length && btns.every(b => b.hidden)) btns[0].hidden = false;   // always keep at least the first tab on the row
      paintMore();
    };
    let fitQ = 0; const refit = () => { if (fitQ) return; fitQ = requestAnimationFrame(() => { fitQ = 0; if (!wrap.isConnected) { off(); return; } fit(); }); };
    const off = () => { ro?.disconnect(); window.removeEventListener('wavwiz:relayout', refit); window.removeEventListener('wavwiz:uiscale', refit); window.removeEventListener('resize', refit); };
    window.addEventListener('wavwiz:relayout', refit); window.addEventListener('wavwiz:uiscale', refit); window.addEventListener('resize', refit);
    try { document.fonts?.ready?.then(refit); document.fonts?.addEventListener?.('loadingdone', refit); } catch { /* no font API */ }
    more.onclick = () => { const r = more.getBoundingClientRect(), mk = k => ({ id: 'tab:' + k, label: (st.tab === k ? '✓ ' : '') + tname(k).replace('♥ ', ''), onclick: () => pick(k) });
      openCtx(r.left, r.bottom + 2, [...hiddenKeys().map(mk), ...T.more.map(mk), ...(hiddenKeys().length || T.more.length ? [{ sep: true }, { id: 'tools', label: 'Tools in Expanded view', disabled: true }] : [])], { label: 'More ways to browse', from: more }); };
    try { ro = new ResizeObserver(() => refit()); ro.observe(wrap); ro.observe(row); } catch { /* old browser: the events above re-fit */ }
    try { const io = new IntersectionObserver(() => refit()); io.observe(wrap); } catch { /* old browser */ }
    requestAnimationFrame(refit);
    return wrap;
  };
  const tabs = () => {
    if (PAGE_SOURCES.has(st.source)) return h('div', { class: 'tabs libsrc-only', hidden: true });
    const T = libTabs(expanded, st.source);
    if (compact && !expanded) return ctabRow(T);
    return h('div', { class: 'tabs' + (expanded ? ' xtabs' : ''), role: 'tablist' }, [...T.main, ...(T.row2 || [])].map(k => tabBtn(k)),
      T.tools.length ? toolsSel(T.tools) : null);   // F172: the "⋯" dropdown = Tools only (Local)
  };
  const push = page => { dropKb(); st.stack.push(page); draw(); };   // t2049u: opening a result closes the keyboard first
  // 0.7.1 t2046u-t2048u: an artist / album opened from search results is a page ON TOP of the results (Back returns to them). draw() used to
  // check the search first, so every tap redrew the same results. st.qBase = how many pages were open when the search started; a new or
  // cleared search drops only the pages opened from the results.
  function setQuery(q) { if (!st.q && q) st.qBase = st.stack.length; if (st.q) st.stack.length = Math.min(st.stack.length, st.qBase ?? 0); st.q = q; }
  const onResult = () => !!st.q && st.stack.length > (st.qBase ?? 0);   // a page opened from the search results is showing
  const back = () => { st.stack.pop(); draw(); };
  const save = () => saveLibPrefs(P);
  // 0.2.1 F4: Expanded = tiles on every tab by default (per-tab Tiles/List); the narrow panel keeps its own album grid/list choice.
  const gridOn = kind => (expanded ? tabView(P, kind, session) === 'grid' : P.compactView === 'grid' && GRID_KINDS.has(kind));
  const setView = (kind, v) => { if (expanded) { if (P.remember) { P.views[kind] = v; delete session[kind]; } else session[kind] = v; } else P.compactView = v; save(); draw(); };

  // ---- rows ----
  const nameRow = (title, sub, art, ref, onopen, glyph = '♪', rnd = false, extra = null, gen = null) => {
    const el = h('li', { class: 'item', onclick: onopen }, cover(art, 'sm' + (rnd ? ' rnd' : ''), glyph, gen), h('div', { class: 't' }, h('div', { class: 't1 ell' }, title), h('div', { class: 't2 ell' }, sub)), extra);
    return ref ? attachItem(S, el, ref, title) : el;
  };
  const artistRow = a => {
    const el = h('li', { class: 'item', onclick: () => openArtist(a.name) }, artistCover(a.name, a.artTrackIds, 'sm rnd', 96),
      h('div', { class: 't' }, h('div', { class: 't1 ell' }, a.name), h('div', { class: 't2 ell' }, `${a.albums} album${a.albums === 1 ? '' : 's'} • ${a.tracks} song${a.tracks === 1 ? '' : 's'}`)));
    return attachItem(S, el, refNode('artist:' + a.name), a.name, { count: a.tracks ?? null, kind: 'Artist' });
  };
  const openAlbum = al => push({ title: al.album, kind: 'songs', premium: true, load: () => tracksPage(al) });
  // 0.8.2: the artist page (photo banner, top songs, bio, albums newest first) replaces the plain album list of an artist
  const openArtist = name => push({ title: name, kind: 'artist', premium: true, load: () => artistPage(pctx, name) });
  const pctx = {
    S, openAlbum, openArtist, back: () => back(), pickTab: k => pick(k), openPlaylists: opts => { extras.playlists?.setKind?.(opts?.smart ? 'smart' : 'playlists'); if (st.source === 'playlists') draw(); else setSource('playlists'); },
    seeAll: (title, albums) => push({ title, kind: 'shelf', load: async () => { st.count = albums.length; return [gridOn('albums') ? h('ul', { class: 'tilegrid tg-albums' }, albums.map(albumTile)) : h('ul', { class: 'list' }, albums.map(albumRow))]; } }),
    trackIds: async name => (await api('/library/tracks?artist=' + encodeURIComponent(name))).map(t => t.id), playShuffled,
    openSmart: sp => openSmartEditor(sp, () => draw(), S),
  };
  const albumRow = al => nameRow(al.album, [al.artist, al.year || null, `${al.tracks} song${al.tracks === 1 ? '' : 's'}`].filter(Boolean).join(' • '), trackArt(al.artTrackId, 96), refNode(albumNode(al.artist, al.album)), () => openAlbum(al), '♫', false, heartBtn(S, 'album', albumRef(al.artist, al.album), al.album), { album: al.album, artist: al.artist });
  const playingAlbum = al => { const it = S.now?.item; return !!it && it.album === al.album && (it.albumArtist === al.artist || it.artist === al.artist); };
  const albumTile = al => {
    const ref = refNode(albumNode(al.artist, al.album));
    const el = h('li', { class: 'tile' + (playingAlbum(al) ? ' playing' : ''), onclick: () => openAlbum(al) },
      h('div', { class: 'tileart' }, cover(trackArt(al.artTrackId, 384), 'lg', '♫', { album: al.album, artist: al.artist }),
        playingAlbum(al) ? h('span', { class: 'tilebadge' }, '▮▮▮ Playing') : null,
        heartBtn(S, 'album', albumRef(al.artist, al.album), al.album),
        canControl(S) ? h('button', { type: 'button', class: 'tileplay', 'aria-label': `Play ${al.album}`, onclick: ev => { ev.stopPropagation(); playNow(ref); } }, '▶') : null),
      h('div', { class: 't1 ell', title: al.album }, al.album), h('div', { class: 't2 ell' }, al.artist), tileLine(al) ? h('div', { class: 't3 ell' }, tileLine(al)) : null);   // 0.8.2: title / artist / "2024 · FLAC 24-bit" (was artist · year + a song count)
    return attachItem(S, el, ref, al.album, { more: false, count: al.tracks ?? null, kind: 'Album' });   // tiles: right-click / long-press menu, no ⋯ row
  };
  // ---- 0.2.1 F4 / F13 tiles: artists (round), genres + years (color blocks with a cover collage), folders (2x2 mosaic) ----
  const playBtn = (ref, label) => canControl(S) ? h('button', { type: 'button', class: 'tileplay', 'aria-label': `Play ${label}`, onclick: ev => { ev.stopPropagation(); playNow(ref); } }, '▶') : null;
  const artistTile = a => {
    const ref = refNode('artist:' + a.name);
    const el = h('li', { class: 'tile atile', onclick: () => openArtist(a.name) },
      h('div', { class: 'tileart rnd' }, artistArt(a), playBtn(ref, a.name)),
      h('div', { class: 't1 ell', title: a.name }, a.name), h('div', { class: 't2 ell' }, `${a.albums} album${a.albums === 1 ? '' : 's'} · ${a.tracks} song${a.tracks === 1 ? '' : 's'}`));
    return attachItem(S, el, ref, a.name, { more: false, count: a.tracks ?? null, kind: 'Artist' });
  };
  // 0.3.5 J10: theme-colored tiles with a pattern per name (no album covers), a soft scrim behind the text, a bold title and a clear count
  const blockTile = key => n => {
    const ref = refNode(key + ':' + n.name), t = tileSpec(n.name), ga = gartEls(n.artTrackIds);
    const el = h('li', { class: 'tile btile', onclick: () => push({ title: n.name, kind: 'albums', load: () => albumsPage({ [key]: key === 'year' ? +n.name : n.name }) }) },
      h('div', { class: `gblock j10 p-${t.pattern} lead${t.lead}` + (ga ? ' ap' : ''), style: `--gmix:${t.mix}%` }, ...(ga || []), tilePattern(t),
        gnameEl(n.name), tileCountEl(n), playBtn(ref, n.name)));
    return attachItem(S, el, ref, n.name, { more: false, count: n.tracks ?? null, kind: key === 'year' ? 'Year' : 'Genre' });
  };
  // 0.8.2 art polish: a genre / year tile shows a collage of its own album covers under the theme tint (the pattern stays faint on top)
  const gartEls = ids => { const u = [...new Set((ids || []).filter(Number.isInteger))].slice(0, 4); if (!u.length) return null;
    return [h('div', { class: 'gart n' + u.length, 'aria-hidden': 'true' }, u.map(id => h('img', { src: trackArt(id, 384), alt: '', loading: 'lazy', decoding: 'async' }))), h('div', { class: 'gtint', 'aria-hidden': 'true' })]; };
  // 0.8.2: names wrap only between words; a long single word ("Instrumental") shrinks to fit the tile (--wl = its letters), "…" only as a last resort
  const gnameEl = name => { const wl = Math.max(0, ...String(name).split(/\s+/).map(w => w.length));
    return h('b', { class: 'gname ell', title: name }, h('span', { class: 'gnt' + (wl > 6 ? ' fit' : ''), style: wl > 6 ? `--wl:${wl}` : undefined }, name)); };
  const tileCountEl = n => h('span', { class: 'gsub gcount', title: tileCount(n) }, h('b', null, songsLabel(n.tracks)), h('span', { class: 'galb' }, ` · ${n.albums} album${n.albums === 1 ? '' : 's'}`));
  const genreTile = blockTile('genre');
  const yearTile = blockTile('year');
  const decadeTile = (n, rows) => { const t = tileSpec(n.name), ga = gartEls(rows.flatMap(r => r.artTrackIds || []));
    const el = h('li', { class: 'tile btile dtile', 'data-decade': n.name, onclick: () => push({ title: n.name, kind: 'years', load: async () => { st.decade = true; try { return [list('years', rows, countRow('📅', 'year'), yearTile)]; } finally { st.decade = false; } } }) },
      h('div', { class: `gblock j10 p-${t.pattern} lead${t.lead}` + (ga ? ' ap' : ''), style: `--gmix:${t.mix}%` }, ...(ga || []), tilePattern(t), gnameEl(n.name), tileCountEl(n)));
    return attachItem(S, el, refNode('decade:' + n.name), n.name, { more: false, count: n.tracks, kind: 'Decade' }); };
  const folderTile = f => {
    const ids = (f.artTrackIds || []).slice(0, 4), name = f.name.split(/[\\/]/).filter(Boolean).pop() || f.name;
    const el = h('li', { class: 'tile ftile', onclick: () => push({ title: name, kind: 'folders', load: () => foldersPage(f.path), folder: f.path }) },
      h('div', { class: 'tileart fmosaic' + (ids.length < 2 ? ' one' : '') }, ...(ids.length ? ids.map(id => cover(trackArt(id, 384), 'fm', '♫')) : [h('div', { class: 'cover fm' }, coverGlyph('folder'))]),
        h('span', { class: 'fbadge', 'aria-hidden': 'true' }, folderGlyph()), playBtn(refNode('folder:' + f.path), name)),
      h('div', { class: 't1 ell', title: f.name }, name), h('div', { class: 't2' }, `${f.tracks} track${f.tracks === 1 ? '' : 's'}`));
    return attachItem(S, el, refNode('folder:' + f.path), name, { more: false, count: f.tracks ?? null, kind: 'Folder' });
  };
  const countRow = (glyph, key) => n => nameRow(n.name, `${n.tracks} song${n.tracks === 1 ? '' : 's'} • ${n.albums} album${n.albums === 1 ? '' : 's'}`, null, refNode(key + ':' + n.name), () => push({ title: n.name, kind: 'albums', load: () => albumsPage({ [key]: key === 'year' ? +n.name : n.name }) }), glyph);

  // ---- lists (sorted, letter strip) ----
  let jump = null;
  // 0.8.3 Hi-res chip: a session filter for Local Albums / Recently added. Phone + side panel: in the count line (right end, the Remote library
  // dropdown's place, so no row gets taller); Expanded / wide: in the tools row after the order button.
  let hiresOnly = false;
  const hiresHere = k => st.source === 'local' && !st.q && (k === 'albums' || k === 'recent') && (expanded || phone || !compact || !st.stack.length);
  const hiresChip = () => h('button', { type: 'button', class: 'chipbtn libhires' + (hiresOnly ? ' on' : ''), 'aria-pressed': String(hiresOnly), title: 'Only hi-res albums (24-bit or more, or above 48 kHz)', onclick: () => { hiresOnly = !hiresOnly; draw(); } }, 'Hi-res');
  let stripPlan = null; // applied only after draw() commits, so a stale list() cannot leak the rail onto tool pages
  function list(kind, rows, make, tile = make === albumRow ? albumTile : null) {
    // 0.8.3 Hi-res chip: only hi-res albums on Local Albums / Recently added while the chip is on (the count follows)
    if (hiresOnly && hiresHere(kind)) {
      const all = rows.length; rows = rows.filter(isHires);
      if (!rows.length) { st.count = 0; st.kind = kind; return empty(all ? `No hi-res albums here (24-bit or above 48 kHz). Turn Hi-res off to see all ${all}.` : 'No albums here.'); }
    }
    const key = P.sort[kind], sorted = sortRows(kind, rows, key, P.flip[kind], seed); st.count = rows.length; st.kind = kind;
    const grid = !!tile && gridOn(kind);
    const mk = grid ? tile : make;
    if (grid && kind === 'years' && (key || 'name') === 'name' && !st.decade) {   // 0.3.5 J10/J11: Years open as decade tiles, then single years
      const ul = h('ul', { class: 'tilegrid tg-years tg-decades' });
      for (const g of byDecade(sorted)) { const sum = { name: g.key, tracks: g.rows.reduce((a, r) => a + (r.tracks || 0), 0), albums: g.rows.reduce((a, r) => a + (r.albums || 0), 0) };
        ul.append(decadeTile(sum, g.rows)); }
      return ul;
    }
    const ul = h('ul', { class: grid ? 'tilegrid tg-' + kind : 'list' }); const ch = chunked(ul, sorted, (row, i) => mk(row, i, sorted));
    if (isLetterSort(kind, key) && sorted.length > 0) {   // 0.8.4: every name-sorted list gets the A–Z rail (was 20 expanded / 40 otherwise)
      const idx = letterIndex(kind, sorted, key);
      jump = l => { const i = idx.get(l); if (i == null) return; ch?.upTo?.(i); ul.children[i]?.scrollIntoView({ block: 'start' }); };
      stripPlan = idx; // letterIndex map; painted after draw() commits so height is the visible list
    }
    return ul;
  }
  const empty = txt => h('p', { class: 'dim' }, txt);
  async function albumsPage(q) {
    const rows = await api('/library/albums?' + new URLSearchParams({ ...q, sort: 'artist' }).toString());
    return [rows.length ? list('albums', rows, albumRow) : empty('No albums here.')];
  }
  /** 0.2.1 F13 album page: header tinted with the cover's dominant color, big cover, ALBUM label, title, artist · year · songs, minutes,
   * round Play / Shuffle / heart (same round buttons as the F10 control panel), then the track list (# / Title / Time, playing row lit). */
  // 0.8.2 album page: big cover over a soft backdrop made from the cover (its tint colors the backdrop only; buttons keep the theme
  // accent), year / songs / length / a quality badge, Play / Shuffle / Start station / Like / more, then the song list with rating chips.
  async function tracksPage(al) {
    // 0.8.3: the artist's other albums (album artist = this album's artist) load alongside the songs for the More by shelf; a failure just means no shelf
    const [rows, others] = await Promise.all([api(`/library/tracks?artist=${encodeURIComponent(al.artist)}&album=${encodeURIComponent(al.album)}`),
      api(`/library/albums?artist=${encodeURIComponent(al.artist)}&sort=year&limit=40`).catch(() => [])]);
    const ids = rows.map(t => t.id), ref = refNode(albumNode(al.artist, al.album)), can = canControl(S);
    const year = al.year || rows.find(t => t.year)?.year, ms = rows.reduce((a, t) => a + (t.durationMs || 0), 0);
    const artId = al.artTrackId ?? ids[0], q = qualityOf(al), n = rows.length;
    const dot = () => h('span', { class: 'dot', 'aria-hidden': 'true' }, '•');
    const bd = h('div', { class: 'bd', 'aria-hidden': 'true' });
    const like = heartBtn(S, 'album', albumRef(al.artist, al.album), al.album, { round: true }); like.classList.add('rnd');
    const head = h('header', { class: 'pm-hero' }, bd,
      h('button', { class: 'pm-back', type: 'button', onclick: back }, icon('chevL'), 'Back'),
      h('div', { class: 'cv' }, cover(trackArt(artId, 640), 'pmc', '♫', { album: al.album, artist: al.artist })),
      h('div', { class: 'info' }, h('div', { class: 'pm-eyebrow' }, 'ALBUM'), h('h1', { title: al.album }, al.album),
        h('div', { class: 'pm-meta' }, h('a', { href: '#', class: 'art', onclick: ev => { ev.preventDefault(); openArtist(al.artist); } }, al.artist),
          year ? [dot(), h('span', null, String(year))] : null, dot(), h('span', null, `${n} song${n === 1 ? '' : 's'}, ${fmtTotal(ms)}`), qualityBadge(q)),
        h('div', { class: 'pm-acts' },
          can ? h('button', { type: 'button', class: 'btn primary', 'aria-label': `Play ${al.album}`, onclick: () => playNow(ref) }, icon('play'), h('span', null, 'Play')) : null,
          can ? rndBtn('shuffle', `Shuffle ${al.album}`, () => playShuffled(ids)) : null,
          can ? stationBtn(S, { artist: al.artist, album: al.album }) : null,
          like,
          can ? h('button', { type: 'button', class: 'rnd', 'aria-label': 'More', title: 'More', onclick: ev => moreMenu(ev.currentTarget, al.album, [
            { label: 'Play next', onclick: () => playNext(ref) }, { label: 'Add to queue', onclick: () => addToQueue(ref) },
            { label: 'Add to playlist…', onclick: () => pickPlaylist(S, ref) }, { label: 'Go to artist', onclick: () => openArtist(al.artist) },
            ...(isAdmin(S) ? [{ label: 'Edit album tags…', onclick: () => import('./tagedit.js').then(m => m.openTagEditor(S, ids, { title: al.album, onSaved: () => draw() })) }] : [])]) }, '⋯') : null)));   // 0.8.2 tag & art editor
    applyLook(head, bd, trackArt(artId, 96));
    const added = al.addedAt ? new Date(al.addedAt) : null;
    const foot = [`${n} song${n === 1 ? '' : 's'}`, fmtTotal(ms), q ? [q.fmt, q.detail].filter(Boolean).join(' ') : null,
      added && !isNaN(added) ? 'Added ' + added.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : null].filter(Boolean).join(' · ');
    return [h('div', { class: 'pm-root pm-albpage' }, head,
      h('div', { class: 'pm-th', 'aria-hidden': 'true' }, h('span', { class: 'num' }, '#'), h('span', { class: 'grow' }, 'TITLE'), h('span', { class: 'rt' }, 'RATING'), h('span', { class: 'dur' }, 'TIME')),
      trackList(rows, 'songs', true), h('div', { class: 'pm-foot' }, foot), moreByShelf(pctx, al, others))];
  }
  const isPlayingTrack = t => { const it = S.now?.item; return !!it && (it.refId === t.id || (it.kind === 'track' && it.id === t.id)) && it.kind !== 'radio'; };
  const trackList = (rows, kind = 'songs', albumPage = false) => list(kind, rows, songRow(albumPage));
  // 0.8.2: one song row maker for song lists and the search results (which keep their best-match order instead of the Songs sort)
  const songRow = albumPage => (t, i, shown) => {
    const on = isPlayingTrack(t);
    const el = h('li', { class: 'item songrow' + (on ? ' playing' : ''), onclick: ev => { if (on) pulse(ev.currentTarget); return canControl(S) ? playNow({ kind: 'tracks', ids: shown.map(x => x.id), index: i }) : toast('Your access is view-only.'); } }, h('span', { class: 'num' }, on ? '▮▮▮' : t.trackNo ?? i + 1), h('div', { class: 't' }, h('div', { class: 't1 ell' }, t.title), h('div', { class: 't2 ell' }, (albumPage ? [t.artist] : [t.artist, t.album]).filter(Boolean).join(' • '))),
      heartBtn(S, 'track', t.id, t.title), Number.isInteger(t.id) ? rateChip(t.id) : null, h('span', { class: 'dur' }, fmtTime(t.durationMs)));   // 0.8.2: star count chip before the length
    return attachItem(S, el, refTracks([t.id]), t.title, { phoneSong: phone ? { ...t, kind: 'track', refId: t.id } : null });
  };
  async function foldersPage(path) {
    const r = await api('/library/folders' + (path ? '?path=' + encodeURIComponent(path) : ''));
    const out = [];
    if (path) out.push(h('ul', { class: 'list' }, h('li', { class: 'item', onclick: () => { st.stack.pop(); draw(); } }, h('div', { class: 't' }, h('div', { class: 't1' }, '‹ Up')))));
    const folderRow = f => { const el = h('li', { class: 'item', onclick: () => push({ title: f.name.split(/[\\/]/).pop() || f.name, kind: 'folders', load: () => foldersPage(f.path), folder: f.path }) }, h('span', { class: 'cover sm' }, coverGlyph('folder')), h('div', { class: 't' }, h('div', { class: 't1 ell' }, f.name), h('div', { class: 't2' }, `${f.tracks} songs`))); return attachItem(S, el, refNode('folder:' + f.path), f.name); };
    if (r.folders.length) out.push(list('folders', r.folders, folderRow, folderTile));
    if (r.tracks.length) out.push(h('div', { class: 'sec' }, 'Songs in this folder'), trackList(r.tracks));
    if (!r.folders.length && !r.tracks.length) out.push(empty('This folder has no songs WavWiz can read.'));
    st.count = r.folders.length; st.kind = 'folders';
    return out;
  }
  async function favoritesPage() {
    await loadFavs(); loadRatings();
    const r = await api('/favorites/items'); const out = [];
    if (r.albums.length) out.push(h('div', { class: 'sec' }, 'Albums'), list('favorites', r.albums, albumRow));
    if (r.tracks.length) out.push(h('div', { class: 'sec' }, 'Songs'), trackList(r.tracks, 'favorites'));
    st.count = r.albums.length + r.tracks.length; st.kind = 'favorites';
    return out.length ? out : [empty(canControl(S) ? 'No favorites yet. Tap ♡ on a song or an album to add it here.' : 'No favorites yet.')];
  }
  // 0.8.2: one search box: the server's search index (typos, accents, case, a leading "The" and partial words all match) answers in
  // groups - a Top result, then Songs, Artists, Albums, Playlists and Radio. Songs keep their best-match order (not the Songs sort).
  async function findPage(q) {
    let r = null; try { r = await api('/library/searchall?q=' + encodeURIComponent(q) + '&limit=30'); } catch { /* an older server: plain find below */ }
    if (!r || Array.isArray(r) || !Array.isArray(r.tracks)) { const f = await api('/library/find?q=' + encodeURIComponent(q)); r = { top: null, tracks: f.tracks || [], albums: f.albums || [], artists: f.artists || [], playlists: [], radio: [] }; }
    const out = [], sec = (k, label, n) => h('div', { class: 'sec sr-sec', 'data-sr': k }, label, n > 0 ? h('span', { class: 'sr-n' }, String(n)) : null);
    const openPl = p => { if (p.smart) return canControl(S) ? playNow({ kind: 'smart', id: p.id }) : toast('Your access is view-only.'); extras.playlists?.open?.(p.id); setSource('playlists'); };
    const playRadio = x => canControl(S) ? playNow({ kind: 'radio', id: x.id }) : toast('Your access is view-only.');
    const plRow = p => h('li', { class: 'item sr-pl', tabindex: 0, onclick: () => openPl(p), onkeydown: ev => { if (ev.key === 'Enter') openPl(p); } }, h('span', { class: 'cover sm' }, coverGlyph(p.smart ? 'smart' : 'playlist')),
      h('div', { class: 't' }, h('div', { class: 't1 ell' }, p.name), h('div', { class: 't2 ell' }, [p.smart ? 'Smart playlist' : 'Playlist', p.count != null ? songsLabel(p.count) : null].filter(Boolean).join(' • '))),
      canControl(S) ? h('button', { type: 'button', class: 'btn sm', 'aria-label': `Play ${p.name}`, onclick: ev => { ev.stopPropagation(); playNow(p.smart ? { kind: 'smart', id: p.id } : { kind: 'playlist', id: p.id }); } }, '▶') : null);
    const radioRow = x => h('li', { class: 'item sr-radio', tabindex: 0, onclick: () => playRadio(x), onkeydown: ev => { if (ev.key === 'Enter') playRadio(x); } }, h('span', { class: 'cover sm' }, coverGlyph('radio')),
      h('div', { class: 't' }, h('div', { class: 't1 ell' }, x.name), h('div', { class: 't2 ell' }, ['Radio station', x.genre || null].filter(Boolean).join(' • '))));
    // Top result: the single best match, bigger, with its kind
    const t = r.top; let topEl = null;
    if (t) {
      const tr = t.kind === 'track' ? r.tracks.find(x => x.id === t.id) : null, al = t.kind === 'album' ? (r.albums.find(x => x.artist + '\u001f' + x.album === t.key) || r.albums[0]) : null, ar = t.kind === 'artist' ? r.artists.find(x => x.name === t.name) : null;
      const pl = t.kind === 'playlist' || t.kind === 'smart' ? r.playlists.find(x => x.id === t.id && !!x.smart === (t.kind === 'smart')) : null, ra = t.kind === 'radio' ? r.radio.find(x => x.id === t.id) : null;
      const art = tr ? cover(trackArt(tr.id, 192), 'lg sr-cv', '♪') : al ? cover(trackArt(al.artTrackId, 192), 'lg sr-cv', '♫', { album: al.album, artist: al.artist }) : ar ? artistCover(ar.name, ar.artTrackIds, 'lg rnd sr-cv', 192) : h('span', { class: 'cover lg sr-cv' }, coverGlyph(ra ? 'radio' : 'playlist'));
      const name = tr?.title ?? al?.album ?? ar?.name ?? pl?.name ?? ra?.name ?? t.name;
      const kindTxt = tr ? 'Song' : al ? 'Album' : ar ? 'Artist' : pl ? (pl.smart ? 'Smart playlist' : 'Playlist') : ra ? 'Radio station' : '';
      const sub = tr ? [tr.artist, tr.album].filter(Boolean).join(' • ') : al ? al.artist : ar ? `${ar.albums} album${ar.albums === 1 ? '' : 's'}` : '';
      const open = () => tr ? (canControl(S) ? playNow(refTracks([tr.id])) : toast('Your access is view-only.')) : al ? openAlbum(al) : ar ? openArtist(ar.name) : pl ? openPl(pl) : ra ? playRadio(ra) : null;
      const play = tr ? refTracks([tr.id]) : al ? refNode(albumNode(al.artist, al.album)) : ar ? refNode('artist:' + ar.name) : pl ? (pl.smart ? { kind: 'smart', id: pl.id } : { kind: 'playlist', id: pl.id }) : ra ? { kind: 'radio', id: ra.id } : null;
      if (kindTxt) {
        topEl = h('div', { class: 'sr-top', tabindex: 0, 'data-kind': t.kind, onclick: open, onkeydown: ev => { if (ev.key === 'Enter') open(); } }, art,
          h('div', { class: 't' }, h('div', { class: 'sr-kind' }, kindTxt), h('div', { class: 'sr-name ell' }, name), sub ? h('div', { class: 't2 ell' }, sub) : null),
          canControl(S) && play ? h('button', { type: 'button', class: 'btn primary sr-play', 'aria-label': `Play ${name}`, onclick: ev => { ev.stopPropagation(); playNow(play); } }, icon('play'), h('span', null, 'Play')) : null);
        if (tr) attachItem(S, topEl, refTracks([tr.id]), tr.title, { more: false, select: false, phoneSong: phone ? { ...tr, kind: 'track', refId: tr.id } : null });
        else if (al || ar) attachItem(S, topEl, play, name, { more: false, kind: al ? 'Album' : 'Artist' });
        out.push(sec('top', 'Top result', 0), topEl);
      }
    }
    if (r.tracks.length) {
      const SHOW = 8, ul = h('ul', { class: 'list sr-songs' }), mk = songRow(false), fill = n => ul.replaceChildren(...r.tracks.slice(0, n).map((x, i, a) => mk(x, i, a)));
      fill(SHOW); out.push(sec('songs', 'Songs', r.tracks.length), ul);
      if (r.tracks.length > SHOW) { const more = h('button', { type: 'button', class: 'btn sm sr-more', onclick: () => { fill(r.tracks.length); more.remove(); } }, `Show all ${r.tracks.length} songs`); out.push(more); }
    }
    if (r.artists.length) out.push(sec('artists', 'Artists', r.artists.length), h('ul', { class: 'list sr-artists' }, r.artists.slice(0, 12).map(artistRow)));
    if (r.albums.length) out.push(sec('albums', 'Albums', r.albums.length), h('ul', { class: 'list sr-albums' }, r.albums.slice(0, 20).map(albumRow)));
    if (r.playlists.length) out.push(sec('playlists', 'Playlists', r.playlists.length), h('ul', { class: 'list sr-pls' }, r.playlists.slice(0, 12).map(plRow)));
    if (r.radio.length) out.push(sec('radio', 'Radio', r.radio.length), h('ul', { class: 'list sr-radios' }, r.radio.slice(0, 12).map(radioRow)));
    st.kind = null; st.count = null;
    if (!out.length) return [empty(`Nothing found for “${q}”. Check the spelling, or try fewer words.`)];
    return [h('div', { class: 'sr-page' }, out)];
  }
  // ---- F164: Remote libraries (Subsonic / OpenSubsonic, e.g. Navidrome). WavWiz is the client; songs stream from the server, local library untouched. ----
  const rsong = x => ({ id: x.id, title: x.title, artist: x.artist, album: x.album, durationMs: x.durationMs, coverArt: x.coverArt, trackNo: x.trackNo, year: x.year, genre: x.genre });
  const rplay = (sid, songs, index = 0) => canControl(S) ? playNow({ kind: 'remote', server: sid, songs: songs.map(rsong), index }) : toast('Your access is view-only.');
  // F175 / 0.6.8: remote albums, artists and songs drag onto the WavWiz queue like local rows (queue drop POSTs the ref to /queue/add with the drop position)
  const rdrag = (el, sid, al, more = false) => attachItem(S, el, { kind: 'remote', server: sid, album: al.id }, al.album, { more, count: al.tracks ?? null, kind: 'Remote album' });
  const rartistDrag = (el, sid, a, more = false) => attachItem(S, el, { kind: 'remote', server: sid, artist: a.id }, a.name, { more, count: a.albums ?? null, kind: 'Remote artist' });
  const rsongDrag = (el, sid, t) => attachItem(S, el, { kind: 'remote', server: sid, songs: [rsong(t)] }, t.title, { more: !!phone, count: 1, kind: 'Remote song', phoneSong: phone ? { ...t, kind: 'remote' } : null });
  const rbadge = () => h('span', { class: 'small dim rbadge' }, ' · Remote');
  const ralbumRow = sid0 => al => { const sid = sid0 ?? al._sid; const el = h('li', { class: 'item', onclick: () => push({ title: al.album, kind: null, load: () => remoteAlbumPage(sid, al) }) }, cover(al.artUrl, 'sm', '♫', { album: al.album, artist: al.artist }),
      h('div', { class: 't' }, h('div', { class: 't1 ell' }, al.album), h('div', { class: 't2 ell' }, [al.artist, al.year || null, al.tracks != null ? `${al.tracks} song${al.tracks === 1 ? '' : 's'}` : null].filter(Boolean).join(' • '), rbadge())),
      canControl(S) ? h('button', { type: 'button', class: 'btn sm', 'aria-label': `Play ${al.album}`, onclick: ev => { ev.stopPropagation(); playNow({ kind: 'remote', server: sid, album: al.id }); } }, '▶') : null); return rdrag(el, sid, al, true); };
  const rartistRow = sid0 => a => { const sid = sid0 ?? a._sid; const el = h('li', { class: 'item', onclick: () => rartistOpen(sid, a) },
    cover(a.artUrl, 'sm rnd', '♪', { portrait: a.name }), h('div', { class: 't' }, h('div', { class: 't1 ell' }, a.name), h('div', { class: 't2 ell' }, `${a.albums} album${a.albums === 1 ? '' : 's'}`, rbadge()))); return rartistDrag(el, sid, a, true); };
  // F172: remote tiles (same tilegrid / tile size as the local Library): albums square, artists round
  const ralbumOpen = (sid, al) => push({ title: al.album, kind: null, load: () => remoteAlbumPage(sid, al) });
  const ralbumTile = sid0 => al => { const sid = sid0 ?? al._sid; return rdrag(h('li', { class: 'tile', onclick: () => ralbumOpen(sid, al) },
    h('div', { class: 'tileart' }, cover(al.artUrl, 'lg', '♫', { album: al.album, artist: al.artist }),
      canControl(S) ? h('button', { type: 'button', class: 'tileplay', 'aria-label': `Play ${al.album}`, onclick: ev => { ev.stopPropagation(); playNow({ kind: 'remote', server: sid, album: al.id }); } }, '▶') : null),
    h('div', { class: 't1 ell', title: al.album }, al.album), h('div', { class: 't2 ell' }, albumSub(al), rbadge())), sid, al); };
  const rartistOpen = (sid, a) => push({ title: a.name, kind: 'remote', load: async () => { const rows = await api(`/remote/${sid}/artist/${encodeURIComponent(a.id)}`); return [rows.length ? rlist(sid, 'albums', rows) : empty('No albums.')]; } });
  const rartistTile = sid0 => a => { const sid = sid0 ?? a._sid; return rartistDrag(h('li', { class: 'tile atile', onclick: () => rartistOpen(sid, a) },
    h('div', { class: 'tileart rnd' }, cover(a.artUrl, 'lg rnd', '♪', { portrait: a.name }), playBtn({ kind: 'remote', server: sid, artist: a.id }, a.name)),   // 0.8.3: same round accent play button as Local artist tiles (plays the artist's remote tracks: {kind:'remote', server, artist} is resolved by the server)
    h('div', { class: 't1 ell', title: a.name }, a.name), h('div', { class: 't2 ell' }, `${a.albums} album${a.albums === 1 ? '' : 's'}`, rbadge())), sid, a); };
  /** F172: remote Albums / Newest / Artists honor the Library view (own P.sort/flip/views.remote; never touches local views.artists / albums). */
  function rlist(sid, mode, rows) {
    st.kind = 'remote'; st.count = rows.length;
    // 0.6.9 #4: Artists / Recently added / Albums each read their own sort (remoteSortKind) - Artists no longer offer "Album name"
    const sk = remoteSortKind(mode), key = P.sort[sk], art = mode === 'artists';
    let sorted = rows.slice();
    if (art) { if (key !== 'server') sorted = sortRows('artists', rows, key === 'albums' ? 'albums' : 'name'); }
    else if (mode === 'newest') { if (key && key !== 'recent') sorted = sortRows('albums', rows, key); }
    else if (key !== 'server') sorted = sortRows('albums', rows, key);
    if (P.flip[sk]) sorted.reverse();
    const grid = gridOn('remote');
    const ul = h('ul', { class: grid ? 'tilegrid ' + (art ? 'tg-artists' : 'tg-albums') : 'list' }, sorted.map(art ? (grid ? rartistTile(sid) : rartistRow(sid)) : (grid ? ralbumTile(sid) : ralbumRow(sid))));
    if (sid == null) sorted.forEach((x, i) => { const li = ul.children[i]; if (li && x._lab) li.title = `${art ? x.name : x.album} - ${x._lab}`; });   // 0.8.2 All remote libraries: the library name rides in the tooltip, tile height untouched
    // 0.6.9 #1: the same A–Z rail as Local on a long name-sorted Remote list (album name / artist / artist name)
    const lk = art ? (key === 'name' ? 'name' : null) : (key === 'name' || key === 'artist' ? key : null);
    if (lk && sorted.length > 0) {   // 0.8.4: same rule as Local - every name-sorted Remote list gets the A–Z rail
      const idx = letterIndex(art ? 'artists' : 'albums', sorted, lk);
      jump = l => { const i = idx.get(l); if (i == null) return; ul.children[i]?.scrollIntoView({ block: 'start' }); };
      stripPlan = idx;
    }
    return ul;
  }
  const rsongList = (sid, rows, albumPage = false) => h('ul', { class: 'list' }, rows.map((t, i) => {
    const it = S.now?.item, on = !!it && it.kind === 'remote' && it.title === t.title && it.album === t.album;
    return rsongDrag(h('li', { class: 'item songrow' + (on ? ' playing' : ''), onclick: () => rplay(sid, rows, i) }, h('span', { class: 'num' }, on ? '▮▮▮' : t.trackNo ?? i + 1),
      h('div', { class: 't' }, h('div', { class: 't1 ell' }, t.title), h('div', { class: 't2 ell' }, (albumPage ? [t.artist] : [t.artist, t.album]).filter(Boolean).join(' • '))), h('span', { class: 'dur' }, fmtTime(t.durationMs))), sid, t); }));
  async function remoteAlbumPage(sid, al) {
    // F238: same albhead / albcover chrome as local tracksPage (not cover 'lg' — that is width:100% and giant)
    const r = await api(`/remote/${sid}/album/${encodeURIComponent(al.id)}`);
    const songs = r.songs, year = r.album.year || songs.find(t => t.year)?.year;
    const mins = Math.max(1, Math.round(songs.reduce((a, t) => a + (t.durationMs || 0), 0) / 60000));
    const art = cover(r.album.artUrl, 'albcover', '♫', { album: r.album.album, artist: r.album.artist });
    const head = h('header', { class: 'albhead' }, art,
      h('div', { class: 'albmeta' }, h('div', { class: 'albkind' }, 'ALBUM'), h('h2', { class: 'albtitle', title: r.album.album }, r.album.album),
        h('div', { class: 'albsub' }, h('b', null, r.album.artist), year ? h('span', null, ' · ' + year) : null, h('span', null, ` · ${songs.length} song${songs.length === 1 ? '' : 's'}, ${mins} min`), rbadge()),
        h('div', { class: 'albacts' },
          canControl(S) ? h('button', { type: 'button', class: 'tbtn albplay', 'aria-label': `Play ${r.album.album}`, title: 'Play', onclick: () => rplay(sid, songs) }, icon('play')) : null,
          canControl(S) ? h('button', { type: 'button', class: 'tbtn albround', 'aria-label': `Shuffle ${r.album.album}`, title: 'Shuffle', onclick: () => { const a = songs.slice(); for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } rplay(sid, a); } }, icon('shuffle')) : null,
          canControl(S) ? h('button', { type: 'button', class: 'linkbtn', onclick: () => api('/queue/add', { method: 'POST', body: { kind: 'remote', server: sid, songs: songs.map(rsong) } }).then(() => toast('Added to the queue'), e => toast(e.message, true)) }, 'Add to queue') : null)));
    const img = art.querySelector('img');
    const tint = () => { const c = dominantColor(img); if (c) head.style.setProperty('--dom', c); };
    if (img) img.addEventListener('load', () => img.naturalWidth && tint(), { once: true });
    return [h('div', { class: 'albpage' }, head,
      h('div', { class: 'albcols', 'aria-hidden': 'true' }, h('span', { class: 'num' }, '#'), h('span', { class: 'grow' }, 'TITLE'), h('span', { class: 'dur' }, 'TIME')),
      rsongList(sid, songs, true))];
  }
  async function remoteServerPage(sv) {
    st.rsid = sv.id; saveRsid();
    const mode = st.rmode || tabToRmode(st.tab) || 'albums'; st.rmode = mode;
    // F235: category strip (Artists / Albums / Recently added) replaces the in-page Albums A–Z / Newest / Artists seg
    // 0.8.2: no per-library header row (it pushed the tiles below Local's); the library lives in the dropdown on the count line
    try {
      if (mode === 'artists') { const rows = await api(`/remote/${sv.id}/artists`); st.count = rows.length; return [rows.length ? rlist(sv.id, 'artists', rows) : empty('No artists on this server.')]; }
      const rows = await api(`/remote/${sv.id}/albums?type=${mode === 'newest' ? 'newest' : 'alphabeticalByName'}&size=500`); st.count = rows.length;
      return [rows.length ? rlist(sv.id, mode === 'newest' ? 'newest' : 'albums', rows) : empty('No albums on this server.')];
    } catch (e) { loadRS().then(ch => { if (ch) draw(); });
      return [h('p', { class: 'dim roffline' }, `${sv.label}: ${e.message} Your local library is not affected.`)]; }
  }
  /** 0.8.2 "All remote libraries": every server's artists / albums merged into one list (each row keeps its server id in _sid, so play / menus / drag / open
   *  work as for one library; the library name is the tile's tooltip). A server that is offline is skipped; if none answers the message shows instead. */
  async function remoteAllPage() {
    const mode = st.rmode || tabToRmode(st.tab) || 'albums'; st.rmode = mode;
    const path = sv => mode === 'artists' ? `/remote/${sv.id}/artists` : `/remote/${sv.id}/albums?type=${mode === 'newest' ? 'newest' : 'alphabeticalByName'}&size=500`;
    const res = await Promise.allSettled(RS.map(sv => api(path(sv))));
    const rows = [], bad = [];
    res.forEach((r, i) => { if (r.status === 'fulfilled') for (const x of r.value || []) rows.push({ ...x, _sid: RS[i].id, _lab: RS[i].label }); else bad.push(`${RS[i].label}: ${r.reason?.message || 'offline'}`); });
    st.count = rows.length;
    if (!rows.length) return [bad.length ? h('p', { class: 'dim roffline' }, bad.join(' ') + ' Your local library is not affected.') : empty(mode === 'artists' ? 'No artists on these servers.' : 'No albums on these servers.')];
    return [rlist(null, mode === 'artists' ? 'artists' : mode === 'newest' ? 'newest' : 'albums', rows)];
  }
  /** F235 Remote source: 0 servers → Settings empty; 1 → auto; 2+ → selected chip (tools row). */
  async function remoteSourcePage() {
    await loadRS();
    if (!RS.length) { st.rsid = null; st.kind = null; return [empty('No remote libraries yet. An administrator can add a Navidrome (Subsonic / OpenSubsonic) server in Settings > Library > Remote libraries.')]; }
    if (st.rsid === RS_ALL && RS.length >= 2) { saveRsid(); return remoteAllPage(); }
    let sv = rsById(st.rsid);
    if (!sv) sv = RS.length === 1 ? RS[0] : (RS.find(x => !x.lastError) || RS[0]);
    st.rsid = sv.id; saveRsid();
    return remoteServerPage(sv);
  }
  async function remotePage() { return remoteSourcePage(); }
  async function remoteFindAll(q) {   // 0.8.2 All remote libraries: one result page, a list per section across every library; songs stay per library (one queue = one server)
    const got = await Promise.allSettled(RS.map(sv => api(`/remote/${sv.id}/search?q=${encodeURIComponent(q)}`).then(r => ({ sv, r })))), ok = got.filter(g => g.status === 'fulfilled').map(g => g.value);
    const tag = (rows, sv) => (rows || []).map(x => ({ ...x, _sid: sv.id, _lab: sv.label })), out = [];
    const artists = ok.flatMap(({ sv, r }) => tag(r.artists, sv)), albums = ok.flatMap(({ sv, r }) => tag(r.albums, sv));
    if (artists.length) out.push(h('div', { class: 'sec' }, 'Artists'), h('ul', { class: 'list' }, artists.map(rartistRow(null))));
    if (albums.length) out.push(h('div', { class: 'sec' }, 'Albums'), h('ul', { class: 'list' }, albums.map(ralbumRow(null))));
    for (const { sv, r } of ok) if (r.tracks?.length) out.push(h('div', { class: 'sec' }, ok.length > 1 ? `Songs - ${sv.label}` : 'Songs'), rsongList(sv.id, r.tracks));
    return out.length ? out : [empty(`Nothing found on the remote libraries for “${q}”.`)];
  }
  async function remoteFind(sid, q) {
    if (sid === RS_ALL) return remoteFindAll(q);
    const r = await api(`/remote/${sid}/search?q=${encodeURIComponent(q)}`), out = [];
    if (r.artists.length) out.push(h('div', { class: 'sec' }, 'Artists'), h('ul', { class: 'list' }, r.artists.map(rartistRow(sid))));
    if (r.albums.length) out.push(h('div', { class: 'sec' }, 'Albums'), h('ul', { class: 'list' }, r.albums.map(ralbumRow(sid))));
    if (r.tracks.length) out.push(h('div', { class: 'sec' }, 'Songs'), rsongList(sid, r.tracks));
    return out.length ? out : [empty(`Nothing found on the remote library for “${q}”.`)];
  }
  const rootPage = {
    home: async () => { st.kind = null; return homePage(pctx); },   // 0.8.2: shelves
    artists: async () => { const rows = await api('/library/artists'); return [rows.length ? list('artists', rows, artistRow, artistTile) : empty('No music yet. Add a music folder in Settings > Library.')]; },
    albums: async () => { const rows = await api('/library/albums?sort=artist'); return [rows.length ? list('albums', rows, albumRow) : empty('No albums yet.')]; },
    genres: async () => { const rows = await api('/library/genres'); return [rows.length ? list('genres', rows, countRow('♬', 'genre'), genreTile) : empty('No genre tags found. Songs without a genre appear under Cleanup.')]; },
    years: async () => { const rows = await api('/library/years'); return [rows.length ? list('years', rows, countRow('📅', 'year'), yearTile) : empty('No year tags found.')]; },
    recent: async () => { const rows = await api('/library/recent?limit=120'); return [rows.length ? list('recent', rows, albumRow) : empty('Nothing added yet.')]; },
    folders: async () => foldersPage(''),
    favorites: favoritesPage,
    remote: remotePage,
  };
  for (const k of EXTRA_TABS) rootPage[k] = async () => { const v = extras[k]; if (!v) return [empty('Not available here.')];
    // 0.6.9 #5: Radio follows the Library's Tiles / List pick for THIS panel (the side panel's own pick, or the Expanded per-tab / session pick) - it
    // used to read only the Expanded per-tab pref, so the List button in the side panel (or with Remember off) did nothing.
    // 0.6.9 #5 / 0.8.3: Radio and Playlists follow the Library Tiles / List pick on every layout, including the phone
    if (k === 'radio') setRadioView(gridOn('radio') ? 'grid' : 'list');
    if (k === 'playlists') v.setView?.(gridOn('playlists') ? 'grid' : 'list');   // 0.8.2: Tiles shows real playlist tiles (List = the rows, unchanged)
    // 0.6.9 #4: the search box above filters My stations / the playlists by name instead of saying "use the finder below"
    if (k === 'radio' || k === 'playlists') v.setFilter?.(st.source === k ? st.q : '');
    await v.reload?.();
    // 0.8.3: the Library count line (same spot as "1249 artists") shows "My stations · 37" / "12 playlists"
    if (k === 'radio' && typeof v.counts === 'function') { const c = v.counts(); st.kind = 'radio'; st.count = c ? c.all : null; }
    else if (k === 'playlists' && typeof v.counts === 'function') { const c = v.counts(); st.kind = c ? 'playlists' : null; st.count = c ? c.all : null; }
    else if (k === 'inputs' && v.count != null) { st.kind = 'inputs'; st.count = v.count; }
    else { st.kind = null; st.count = null; }
    if (k === 'radio' && v.el && !v._countHook) {
      v._countHook = true;
      v.el.addEventListener('wavwiz:radiocount', () => {
        if (st.source !== 'radio') return;
        const c = v.counts?.(); if (c) st.count = c.all;
        const onLine = (compact && !expanded && !st.stack.length) || phone;
        paintCount(onLine ? pageCountLabel() : '');
        if (expanded) drawTools('radio');
      });
    }
    return [h('div', { class: 'libextra', 'data-extra': k }, v.el)]; };
  const extraPage = k => rootPage[k]();
  const pageKind = () => {
    if (st.q && st.source !== 'radio' && st.source !== 'playlists') return null;
    if (st.stack.length) return st.stack[st.stack.length - 1].kind;
    if (st.source === 'radio') return 'radio';
    if (st.source === 'playlists') return 'playlists';
    if (st.source === 'inputs') return null;
    if (st.source === 'remote') return 'remote';
    if (EXTRA_TABS.has(st.tab)) return null;
    return st.tab;
  };

  /** 0.8.2: ONE Remote library dropdown (replaces the per-library header rows and the extra chip row): each library by name, plus "All remote libraries" when there are 2+.
   *  One library = a compact label, not a control. Saved in the same rsid pref. Only on a library's top level (a detail page has its own crumbs). */
  function rsPick() {
    if (st.source !== 'remote' || !RS.length || st.stack.length) return null;
    const many = RS.length >= 2, isAll = many && st.rsid === RS_ALL, cur = isAll ? null : (rsById(st.rsid) || RS[0]), off = !!cur?.lastError;
    if (!many) return h('span', { class: 'libsrv libsrvone small dim' + (off ? ' rsoff' : ''), title: 'Remote library' }, cur.label + (off ? ' (offline)' : ''));
    return ddBtn('libsrv' + (off ? ' rsoff' : ''), 'Remote library', isAll ? 'All remote libraries' : cur.label,
      [[RS_ALL, 'All remote libraries'], ...RS.map(sv => [sv.id, sv.label + (sv.lastError ? ' (offline)' : '')])], isAll ? RS_ALL : cur.id,
      id => { st.rsid = id; saveRsid(); st.stack = []; draw(); });
  }
  /** 0.8.3 (Trevor): every Library count line reads "N <noun>" with correct singular / plural ("37 stations", "1 station", "4 inputs"), never "My stations · 37". */
  // 0.8.3 amend (Trevor): the words after the number are Title Case ("37 Stations", "1 Station", "4 Inputs"); number formatting unchanged
  const titleCase = t => t.replace(/(^|[\s-])([a-z])/g, (m, a, b) => a + b.toUpperCase());
  const plural = (n, one, many = one + 's') => `${n} ${titleCase(Number(n) === 1 ? one : many)}`;
  function pageCountLabel() {
    if (st.source === 'radio' && !st.stack.length) {
      const c = extras.radio?.counts?.();
      if (!c) return st.count != null ? plural(st.count, 'station') : '';
      if (c.filtering) {
        if (c.more != null) return `${plural(c.shown, 'saved station')} · ${c.more} More`;
        return c.all !== c.shown ? `${c.shown} of ${plural(c.all, 'station')}` : plural(c.shown, 'station');
      }
      return plural(c.all, 'station');
    }
    if (st.source === 'playlists' && !st.stack.length) {
      const c = extras.playlists?.counts?.();
      const smart = c?.kind === 'smart' || extras.playlists?.kind?.() === 'smart';
      const unit = smart ? 'smart playlist' : 'playlist';
      if (!c) return st.count != null ? plural(st.count, unit) : '';
      return c.q ? `${c.shown} of ${plural(c.all, unit)}` : plural(c.all, unit);
    }
    if (st.source === 'inputs' && !st.stack.length) return st.count != null ? plural(st.count, 'input') : '';
    const lab = COUNT_LABEL[phone ? st.kind : st.tab] || (phone && st.kind === 'remote' ? 'results' : null);
    if (!lab || st.count == null) return '';
    return plural(st.count, lab.replace(/s$/, ''), lab);
  }
  /** The count line (phone / side panel): "36 results" on the left, the Remote library dropdown on the right of the SAME line. */
  function paintCount(txt) {
    const pk = expanded ? null : rsPick();
    const hi = !expanded && (phone || compact) && hiresHere(pageKind()) ? hiresChip() : null;   // 0.8.3
    countEl.classList.toggle('withrs', !!(pk || hi));
    countEl.replaceChildren(...(txt || pk || hi ? [h('span', { class: 'libcn' }, txt || ''), pk, hi] : []).filter(x => x != null));
  }
  /** F239: tools = Sort / flip / tiles — sources live in libsrcslot above search. */
  function drawTools(kind) {
    // Inputs has no sort or tiles/list. Radio and Playlists use the same tools row as Local, including on a phone.
    if (st.source === 'inputs') { tools.replaceChildren(); return; }
    const kids = [];
    const sk = kind === 'remote' && st.source === 'remote' && !st.q ? remoteSortKind(st.rmode, st.stack.length > 0) : kind;   // 0.6.9 #4
    if (sk && SORTS[sk]) {
      const sel = ddBtn('libsort', 'Sort', (SORTS[sk].find(([v]) => v === P.sort[sk]) || SORTS[sk][0])[1], SORTS[sk], P.sort[sk], v => { P.sort[sk] = v; if (sk === 'radio' && v === 'custom') P.flip.radio = false; save(); draw(); });
      const canFlip = sk !== 'radio' || (P.sort[sk] && P.sort[sk] !== 'custom');
      const flip = canFlip ? h('button', { type: 'button', class: 'chipbtn libflip' + (P.flip[sk] ? ' on' : ''), 'aria-pressed': String(P.flip[sk]), title: P.flip[sk] ? 'Reversed - tap for the normal order' : 'Tap to reverse the order', onclick: () => { P.flip[sk] = !P.flip[sk]; save(); draw(); } }, P.flip[sk] ? 'Z–A ↑' : 'A–Z ↓') : null;
      kids.push(expanded ? h('span', { class: 'small dim' }, 'Sort:') : null, sel, flip);
    }
    if ((expanded || !(phone || compact)) && hiresHere(kind)) kids.push(hiresChip());   // 0.8.3 Hi-res chip (the count-line copy serves the phone / side panel)
    const canGrid = kind && ((expanded ? VIEW_TABS.includes(kind) : GRID_KINDS.has(kind) || kind === 'albums'));
    if (canGrid) {
      const cur = gridOn(kind) ? 'grid' : 'list';
      kids.push(h('span', { class: 'seg libview', role: 'group', 'aria-label': 'Tiles or list' },
        h('button', { type: 'button', class: cur === 'grid' ? 'on' : '', 'aria-pressed': String(cur === 'grid'), 'aria-label': 'Tiles', title: 'Tiles', onclick: () => setView(kind, 'grid') }, '▦'),
        h('button', { type: 'button', class: cur === 'list' ? 'on' : '', 'aria-pressed': String(cur === 'list'), 'aria-label': 'List', title: 'List', onclick: () => setView(kind, 'list') }, '☰')));
    }
    kids.push(h('span', { class: 'grow' }));
    if (expanded) { const lab = pageCountLabel(); if (lab) kids.push(h('span', { class: 'small dim libn' }, lab)); }
    if (expanded) kids.push(rsPick());   // 0.8.2: the Remote library dropdown sits right of the results count (expanded: in the tools row; otherwise in the count line, paintCount)
    tools.replaceChildren(...kids.filter(x => x != null));
  }

  let drawing = 0;
  const visible = () => root.isConnected && root.getClientRects().length > 0;
  // 0.8.1: scroll memory. The scroller is the list (desktop panels) or the whole page (.desk on a phone). Scroll events are saved only while
  // this Library is on screen and not loading (a redraw or leaving empties the list, which scrolls it to 0 - that is not the user's spot).
  const scrollBox = () => { for (let n = content; n && n !== document.documentElement; n = n.parentElement) { const oy = getComputedStyle(n).overflowY; if (oy === 'auto' || oy === 'scroll') return n; } return null; };
  const myScrollKey = () => libScrollKey({ layout: compact ? 'c' : phone ? 'p' : 'd', expanded, source: st.source, rsid: st.rsid, tab: st.tab, q: st.q, stack: st.stack });
  let loading = true;
  if (typeof window !== 'undefined') window.addEventListener('scroll', ev => { if (loading || !visible()) return; const b = scrollBox(); if (b && ev.target === b) LIB_SCROLL.set(myScrollKey(), b.scrollTop); }, true);
  const restoreScroll = () => { const b = scrollBox(), want = LIB_SCROLL.get(myScrollKey()); if (b && want != null) b.scrollTop = want; };
  let lastKey = null;
  const loadingNode = (top, searching) => {
    if (searching) return skeleton('list');
    if (top) return skeleton(top.premium ? 'hero' : gridOn(top.kind) ? 'grid' : 'list');
    if (st.source !== 'local' || EXTRA_TABS.has(st.tab)) return h('p', { class: 'dim' }, 'Loading…');
    if (st.tab === 'home') return skeleton('home');
    return skeleton(GRID_KINDS.has(st.tab) && gridOn(st.tab) ? 'grid' : 'list');
  };
  async function draw() {
    if (!visible()) { st.dirty = true; return; }       // hidden copy (phone vs desktop layout): draw when it is shown
    st.dirty = false; const my = ++drawing; loading = true; st.count = null; jump = null; stripPlan = null;   // 0.8.4: the A–Z rail is not hidden here - it keeps its place until the new list commits, so the tiles do not grow and shrink on a re-sort
    if (phone) paintCount('');  // no stale count while a different source/detail loads
    root.classList.toggle('expanded', expanded); root.classList.toggle('compact', compact && !expanded); root.dataset.tiles = P.tileSize;
    root.dataset.source = st.source;
    if (springKeepSrc && srcSlot.querySelector('[data-src]')) {
      srcSlot.querySelectorAll('[data-src]').forEach(b => {
        const on = b.dataset.src === st.source;
        b.classList.toggle('on', on);
        b.setAttribute('aria-selected', String(on));
      });
    } else srcSlot.replaceChildren(srcTabs());
    // 0.8.3: Radio / Playlists / Inputs keep the same header slots as Local (search, chip row, sort, count)
    // so switching tabs does not jump. Radio chips = Any genre / Any country / + Add. Playlists chips = + New /
    // Save queue / Import…. Inputs has nothing to search or filter, so the field stays hidden and the chip row
    // is an empty spacer at the same height.
    const hideCats = PAGE_SOURCES.has(st.source);
    head.hidden = false;
    searchField.hidden = st.source === 'inputs';
    tabsSlot.hidden = st.source === 'inputs';   // 0.8.3 (Trevor): Inputs has no search and no empty chip spacer - the input cards move up
    if (!hideCats) tabsSlot.replaceChildren(tabs());
    else if (st.source === 'radio' && extras.radio?.chips) tabsSlot.replaceChildren(extras.radio.chips());
    else if (st.source === 'playlists' && extras.playlists?.chips) tabsSlot.replaceChildren(extras.playlists.chips());
    else tabsSlot.replaceChildren();
    placeSearch();
    search.placeholder = searchPlaceholder(st.source, st.source === 'playlists' ? extras.playlists?.kind?.() : null);   // 0.6.9 #4 / 0.8.3: Playlists vs Smart wording
    crumbs.replaceChildren();
    if (st.stack.length && !(st.q && !onResult()))   // t2046u: the results page itself has no Back (it would pop a page under the results)
      crumbs.append(h('button', { class: 'btn', onclick: back }, '‹ Back'), h('b', { class: 'ell' }, st.stack[st.stack.length - 1].title));
    // 0.8.2: Home / album / artist pages carry their own header (Back in the hero), so the tools row and crumbs step aside
    const top = st.stack[st.stack.length - 1], searching = !!st.q && !onResult();
    const premium = !searching && (top ? !!top.premium : st.source === 'local' && st.tab === 'home');
    root.classList.toggle('pm-page', premium);
    // 0.8.2: a new page shows skeleton placeholders shaped like what is coming (not "Loading…"); a refresh of the same page keeps what is on
    // screen until the new rows are ready (no flash)
    const key = myScrollKey(), fresh = key !== lastKey; lastKey = key;
    if (fresh) clearSel();   // 0.8.3: a different page (tab, album, search, …) starts with nothing picked; a refresh of the same page keeps the picks
    if (fresh || !content.firstChild) content.replaceChildren(loadingNode(top, searching));
    drawTools(pageKind());
    try {
      root.dataset.tab = st.tab;
      const onExtra = ((PAGE_SOURCES.has(st.source) && !st.stack.length) || (st.source === 'local' && EXTRA_TABS.has(st.tab) && !st.q && !st.stack.length));
      root.classList.toggle('extratab', onExtra);
      let nodes;
      if (st.q && !onResult()) {
        nodes = (st.source === 'remote' && st.rsid) ? await remoteFind(st.rsid, st.q) : (st.source === 'local' || st.source === 'remote' ? await findPage(st.q) : await extraPage(st.source));
      } else if (st.stack.length) nodes = await st.stack[st.stack.length - 1].load();
      else if (st.source === 'radio') nodes = await extraPage('radio');
      else if (st.source === 'playlists') nodes = await extraPage('playlists');
      else if (st.source === 'inputs') nodes = await extraPage('inputs');
      else if (st.source === 'remote') nodes = await remoteSourcePage();
      else nodes = await (rootPage[st.tab] || rootPage.artists)();
      if (my !== drawing) return;
      content.replaceChildren(...nodes); drawTools(pageKind());
      if (fresh) { content.classList.remove('pm-in'); void content.offsetWidth; content.classList.add('pm-in'); }   // 0.8.2: soft fade in (off on TV / reduced motion)
      if (stripPlan) { strip._azIdx = stripPlan; paintAz(stripPlan); strip.hidden = false; }
      else { strip._azIdx = null; strip.hidden = true; strip.replaceChildren(); hideAzBubble(); }
      content.classList.toggle('grid', !!content.querySelector('.tilegrid'));
      // 0.8.4 follow-up: Library Home has no A-Z rail, so it drops the rail's reserved space (app.css .libcontent.pm-homeview). A class instead of
      // :has() so the old LG legacy bundle (Chromium 34+) gets the same layout.
      content.classList.toggle('pm-homeview', !!content.querySelector('.pm-home'));
      restoreScroll(); requestAnimationFrame(() => { if (my !== drawing) return; restoreScroll(); loading = false; });   // 0.8.1: back where you were (again after layout)
      const onLine = (compact && !expanded && !st.stack.length) || phone;
      const allowQ = st.source === 'radio' || st.source === 'playlists';
      paintCount(onLine && (allowQ || !st.q) ? pageCountLabel() : '');
    } catch (e) { if (my === drawing) { content.replaceChildren(h('p', { class: 'err' }, e.message)); loading = false; } }
  }
  window.addEventListener('wavwiz:library', () => { loadRS().finally(() => draw()); });   // F174: servers added / removed / renamed -> tabs follow
  window.addEventListener('wavwiz:libprefs', () => { const e = P.expanded; P = loadLibPrefs(); P.expanded = e; for (const k of Object.keys(session)) delete session[k]; draw(); });   // Settings > Library view
  window.addEventListener('wavwiz:favs', () => { if (st.tab === 'favorites' && !st.stack.length && !st.q && visible()) { clearTimeout(draw._f); draw._f = setTimeout(draw, 300); } });
  let rzT = 0; window.addEventListener('resize', () => { clearTimeout(rzT); rzT = setTimeout(() => { if (st.dirty && visible()) draw(); }, 150); });   // 0.6.8e: a pending redraw waits until the drag ends (150 ms after the last resize), never mid-drag
  // 0.7.2: an input plugged in / the server PC's Player opening or closing shows or hides the Inputs tab (and leaves it if it was open and is now empty)
  window.addEventListener('wavwiz:plkind', () => { if (st.source === 'playlists') draw(); });
  window.addEventListener('wavwiz:inputs', () => { loadInputsN().then(ch => { if (!ch) return; if (st.source === 'inputs' && !showInputsTab(inputsN)) setSource('local'); else draw(); }); });
  loadFavs(); loadRatings(); draw(); loadRS().then(ch => { if (ch) draw(); }); loadInputsN().then(ch => { if (st.source === 'inputs' && !showInputsTab(inputsN)) setSource('local'); else if (ch) draw(); });   // saved on Inputs but they are gone
  return { el: root, reload: draw, get dirty() { return st.dirty; }, get expanded() { return expanded; },
    setExpanded(on) { expanded = !!on; P.expanded = expanded; if (!expanded && TOOL_TABS.some(t => t[0] === st.tab)) st.tab = 'artists'; save(); draw(); },
    /** 0.3.5 J9 / F235: open a category or source from a menu (Library > Playlists / Radio / tools). */
    showTab(k) {
      if (k === 'radio' || k === 'playlists' || k === 'inputs') { setSource(k); return; }
      if (k === 'remote') { setSource('remote'); return; }
      if (isRsTab(k)) { st.rsid = k.slice(3); saveRsid(); st.tab = 'artists'; st.rmode = 'artists'; saveTab(); if (st.source !== 'remote') setSource('remote'); else draw(); return; }
      if (TOOL_TABS.some(t => t[0] === k) || LOCAL_CATS.has(k)) { if (st.source !== 'local') { st.source = 'local'; saveSource(); } pick(k); return; }
      pick(k);
    },
    get tab() { return st.tab; }, get source() { return st.source; }, setSource,
    /** 0.8.2 Library health "Open folder": the folder in the Folders view (the server cannot open Explorer on your screen). */
    openFolder(path) {
      if (!path) return;
      if (st.source !== 'local') { st.source = 'local'; saveSource(); }
      st.tab = 'folders'; saveTab(); st.q = ''; search.value = '';
      st.stack = []; push({ title: String(path).split(/[\\/]/).pop() || path, kind: 'folders', load: () => foldersPage(path), folder: path });
    } };
}

/** 0.3.5 J10: the tile pattern as a small inline SVG painted with theme colors (CSS variables), deterministic from the tile seed. */
function tilePattern(t) {
  let x = t.seed || 1; const r = () => ((x = (Math.imul(x, 1664525) + 1013904223) >>> 0) / 4294967296);
  let body = '';
  if (t.pattern === 'waves') for (let i = 0; i < 6; i++) { const y = 40 + i * 9, a = 4 + r() * 8; body += `<path d="M0 ${y} C 40 ${y - a}, 80 ${y + a}, 120 ${y} S 200 ${y - a}, 240 ${y}" fill="none" class="pl" stroke-width="1.2"/>`; }
  else if (t.pattern === 'bars') for (let i = 0; i < 16; i++) { const hgt = 10 + r() * 40; body += `<rect x="${6 + i * 14.5}" y="${100 - hgt}" width="8" height="${hgt}" class="pf"/>`; }
  else if (t.pattern === 'dots') for (let y = 8; y < 100; y += 14) for (let i = 0; i < 18; i++) body += `<circle cx="${8 + i * 13.5 + (y % 28 ? 6 : 0)}" cy="${y}" r="1.6" class="pf"/>`;
  else { const cx = 170 + r() * 50, cy = 60 + r() * 30; for (let i = 1; i < 9; i++) body += `<circle cx="${cx}" cy="${cy}" r="${i * 11}" fill="none" class="pl" stroke-width="1.2"/>`; }
  const el = h('div', { class: 'gpat', 'aria-hidden': 'true' }); el.innerHTML = `<svg viewBox="0 0 240 100" preserveAspectRatio="none">${body}</svg>`; return el;
}
