// Premium Phase 3 (HWMP-74): song ratings popover. Opened by right-clicking the Now Playing album art on the desktop (bottom Now Playing bar art
// and the full Now Playing page art), by long-pressing that art on the phone (html.handset), or by "Rate & favorite ›" in any song's ••• /
// right-click / long-press menu. Contents: song title + artist, a Favorite toggle, 5 stars and Clear rating.
// Desktop: a .pm-pop glass popover anchored at the pointer / trigger and clamped on screen (never centered). Phone: a .pm-sheet bottom sheet, so
// swipe down / backdrop tap / Back dismiss it like every other Premium sheet (sheets5.js).
// Same server endpoints as the classic app: GET/PUT /ratings ({ trackId, stars }, 0 clears) and GET/PUT /favorites ({ kind:'track', ref, on }).
// same star outline as the classic ratings (js/rating.js STAR_PATH), copied so this module loads without the classic DOM helpers
const STAR_PATH = 'M12 3.6l2.5 5.3 5.8.8-4.2 4.1 1 5.8L12 16.7 6.9 19.6l1-5.8L3.7 9.7l5.8-.8z';

export const RATE_LABEL = 'Rate & favorite ›';

/** Pure: the library track id of a queue / now-playing item, or null when it can't be rated (radio, remote library, live streams).
 *  item.id is the queue row id, NOT the track - the track is refId (same rule as the Now Playing art). */
export function itemTrackId(it) {
  if (!it || typeof it !== 'object') return null;
  if (it.kind && it.kind !== 'track') return null;
  const id = Number(it.refId);
  return Number.isInteger(id) && id > 0 ? id : null;
}

/** Pure: where the desktop popover goes - at the trigger point, clamped inside the window (8 px margin, below a desktop title bar). Never centered. */
export function placePopover(x, y, w, h, vw, vh, topMin = 8) {
  const m = 8;
  let left = Number.isFinite(x) ? x : m, top = Number.isFinite(y) ? y : topMin;
  if (top + h > vh - m) top = (Number.isFinite(y) ? y : vh) - h - m;   // flip above the trigger when it would run off the bottom
  left = Math.max(m, Math.min(vw - w - m, left));
  top = Math.max(topMin, Math.min(vh - h - m, top));
  return { left, top };
}

/** Pure: the markup of the Favorite / stars / Clear part (repainted on every change). */
export function rateBodyHtml({ fav = false, stars = 0, canControl = true, I, star = starSvg } = {}) {
  const dis = canControl ? '' : ' disabled title="Only Control or Admin access can rate songs."';
  return '<button type="button" class="r5-fav' + (fav ? ' on' : '') + '" data-r5="fav" aria-pressed="' + fav + '"' + dis + '>' + I('heart', 18) +
    '<span>' + (fav ? 'Favorite' : 'Add to Favorites') + '</span>' + (fav ? '<span class="r5-chk">' + I('check', 16) + '</span>' : '') + '</button>' +
    '<div class="r5-stars" role="radiogroup" aria-label="Rating">' +
    [1, 2, 3, 4, 5].map(i => '<button type="button" class="r5-star' + (i <= stars ? ' on' : '') + '" role="radio" data-r5="star" data-n="' + i + '" aria-checked="' + (i === stars) + '" aria-label="' + i + (i === 1 ? ' star' : ' stars') + '"' + dis + '>' + star() + '</button>').join('') +
    '</div><div class="r5-foot"><span class="r5-lbl">' + (stars ? stars + ' of 5 stars' : 'Not rated') + '</span>' +
    '<button type="button" class="r5-clear" data-r5="clear"' + (stars && canControl ? '' : ' disabled') + '>Clear rating</button></div>';
}
export const starSvg = () => '<svg class="r5-st" viewBox="0 0 24 24" aria-hidden="true"><path d="' + STAR_PATH + '"/></svg>';

export function installRate5(ctx) {
  const { S, isPhone, api, toast, I, esc, role, onChanged } = ctx;
  const ratings = new Map(), favs = new Set();
  let loaded = null, openEl = null, openSong = null;
  let deskAt = null, deskEl = null;
  const canControl = () => role() !== 'view';
  const load = (force = false) => {
    if (loaded && !force) return loaded;
    loaded = Promise.all([
      api('/ratings').then(rows => { ratings.clear(); for (const r of rows || []) ratings.set(Number(r.trackId), Number(r.stars) || 0); }).catch(() => {}),
      api('/favorites').then(rows => { favs.clear(); for (const f of rows || []) if (f.kind === 'track') favs.add(String(f.ref)); }).catch(() => {}),
    ]).then(() => { paint(); });
    return loaded;
  };
  const reload = () => load(true);

  function paint() {
    if (!openEl || !openSong) return;
    const body = openEl.querySelector('.r5-body'); if (!body) return;
    body.innerHTML = rateBodyHtml({ fav: favs.has(String(openSong.id)), stars: ratings.get(openSong.id) || 0, canControl: canControl(), I });
  }

  /** Close every open menu / popover / sheet so only the ratings popover or sheet is open. */
  function closeOthers() { document.querySelectorAll('.pm-pop, .pm-sheet').forEach(p => p.remove()); }
  function close() {
    if (!openEl) return;
    const el = openEl; openEl = null; openSong = null;
    document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', escKey, true);
    el.remove();
  }
  const outside = e => { if (openEl && !openEl.contains(e.target)) close(); };
  const escKey = e => { if (e.key === 'Escape' && openEl && !isPhone()) { e.preventDefault(); close(); } };

  /** Desktop: put the popover at the trigger point, clamped on screen (never centered). */
  function place() {
    const p = deskEl, at = deskAt; if (!p || !at || p !== openEl || isPhone()) return;
    let x = at.x, y = at.y;
    if (!(x || y) && at.anchor?.getBoundingClientRect) { const r = at.anchor.getBoundingClientRect(); x = r.left; y = r.top - 8; }
    const pos = placePopover(x, y, p.offsetWidth, p.offsetHeight, innerWidth, innerHeight, document.documentElement.classList.contains('pmtb') ? 40 : 8);
    const bar = at.anchor?.closest?.('.bar');
    if (bar) { const br = bar.getBoundingClientRect(); if (pos.top + p.offsetHeight > br.top - 8) pos.top = Math.max(8, br.top - 8 - p.offsetHeight); }   // bottom bar: sit fully above it
    p.style.left = pos.left + 'px'; p.style.top = pos.top + 'px';
  }

  const headHtml = song => '<div class="r5-head"><b>' + esc(song.title || 'Song') + '</b>' + (song.artist ? '<small>' + esc(song.artist) + '</small>' : '') + '</div>';

  /** Open the ratings popover (desktop, anchored at `at`) or bottom sheet (phone) for { id, title, artist }. */
  function open(song, at = {}) {
    if (!song || !song.id) return false;
    close(); closeOthers();
    openSong = { id: Number(song.id), title: song.title || '', artist: song.artist || '' };
    if (isPhone()) {
      const w = document.createElement('div'); w.className = 'pm-sheet pm-rate5';
      w.setAttribute('role', 'dialog'); w.setAttribute('aria-label', 'Rate & favorite');
      w.innerHTML = '<div class="pm-sheet-bg"></div><div class="glass pm-pop pm-sheet-c r5-card"><div class="pm-sheet-grip"></div>' + headHtml(openSong) + '<div class="r5-body"></div></div>';
      document.body.append(w); openEl = w;
      w.addEventListener('click', e => { if (e.target.closest('.pm-sheet-bg')) w.remove(); else onClick(e); });
    } else {
      const p = document.createElement('div'); p.className = 'glass pm-pop pm-rate5 r5-card';
      p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', 'Rate & favorite');
      p.innerHTML = headHtml(openSong) + '<div class="r5-body"></div>';
      document.body.append(p); openEl = p;
      deskAt = at; deskEl = p;
      p.addEventListener('click', onClick);
      p.addEventListener('contextmenu', e => e.preventDefault());
      setTimeout(() => { if (openEl === p) { document.addEventListener('pointerdown', outside, true); document.addEventListener('keydown', escKey, true); } }, 0);
    }
    paint();
    place();   // measure after the body is painted, so a popover opened from the bottom bar flips fully above the art
    load().then(() => place());
    return true;
  }

  async function onClick(e) {
    const b = e.target.closest('[data-r5]'); if (!b || !openSong) return;
    e.stopPropagation();
    if (!canControl()) return toast('Only Control or Admin access can rate songs.', true);
    const id = openSong.id, k = String(id);
    if (b.dataset.r5 === 'fav') {
      const on = !favs.has(k); if (on) favs.add(k); else favs.delete(k); paint();
      try { await api('/favorites', { method: 'PUT', body: { kind: 'track', ref: k, on } }); onChanged?.('favorites'); }
      catch (err) { if (on) favs.delete(k); else favs.add(k); paint(); toast(err.message, true); }
      return;
    }
    const cur = ratings.get(id) || 0;
    let n = null;
    if (b.dataset.r5 === 'star') n = +b.dataset.n === cur ? 0 : +b.dataset.n;   // tapping the current rating again clears it
    else if (b.dataset.r5 === 'clear') { if (!cur) return; n = 0; }
    if (n == null) return;
    if (n) ratings.set(id, n); else ratings.delete(id); paint();
    try { await api('/ratings', { method: 'PUT', body: { trackId: id, stars: n } }); onChanged?.('ratings'); }
    catch (err) { if (cur) ratings.set(id, cur); else ratings.delete(id); paint(); toast(err.message, true); }
  }

  // a phone sheet removed by swipe / backdrop / Back: forget it
  new MutationObserver(() => { if (openEl && !openEl.isConnected) { openEl = null; openSong = null; } }).observe(document.body, { childList: true });

  return { open, close, reload, isOpen: () => !!openEl };
}
