// WavWiz 0.8.2 library look (approved mockups Dec 6 2026): Home shelves (Jump back in, Recently added, Rediscover, Your smart playlists),
// album cards, the album hero's cover tint + soft backdrop, the artist page, skeleton placeholders and the fade-in. library.js owns the
// pages and navigation; this module builds the pieces from what it is given (ctx = { S, openAlbum, openArtist, seeAll, pickTab, ... }).
import { h, api, toast, fmtTime } from './util.js';
import { cover, trackArt, artistArt } from './art.js';
import { genNode } from './gencover.js';
import { icon } from './icons.js';
import { canControl, playNow, refNode, albumNode, attachItem, refTracks, sheet, addToQueue, playNext, pickPlaylist } from './ui.js';
import { rateChip } from './rating.js';
import { openCtx } from './ctxmenu.js';
import { qualityOf, artistQuality, tileLine, playedLabel, addedLabel, lastPlayedLabel, playsLabel, ratedLabel, fmtTotal, tintOf } from './libquality.js';

/** Generated cover / portrait; null where SVG parsing is not available (never breaks a page). */
const gen = (...a) => { try { return genNode(...a); } catch { return null; } };
const handset = () => !!document.documentElement?.classList?.contains('handset');

// ---------- cover tint + backdrop (cheap, cached) ----------
// One 96 px thumbnail per album is drawn once into a 24x24 canvas: the tint is read from it and a 12x12 copy becomes the backdrop (the browser
// scales it up smoothly, so no big blur pass on a phone or a Pi). Results are kept in memory and in localStorage (max 240 albums, ~0.7 KB each),
// keyed by the art URL (it carries the art version, so "Rebuild album art" starts fresh).
const LOOK_KEY = 'wavwiz.coverLook.v1', LOOK_MAX = 240;
const LOOK = new Map(); let lookStore = null;
const store = () => { if (lookStore) return lookStore; try { lookStore = JSON.parse(localStorage.getItem(LOOK_KEY) || '{}') || {}; } catch { lookStore = {}; } return lookStore; };
let saveT = 0;
const saveStore = () => { clearTimeout(saveT); saveT = setTimeout(() => { try { const s = store(), k = Object.keys(s); if (k.length > LOOK_MAX) for (const x of k.slice(0, k.length - LOOK_MAX)) delete s[x]; localStorage.setItem(LOOK_KEY, JSON.stringify(s)); } catch { /* private mode / full */ } }, 400); };
export function coverLook(url) {
  if (!url) return Promise.resolve(null);
  if (LOOK.has(url)) return LOOK.get(url);
  const p = new Promise(res => {
    const hit = store()[url]; if (hit) { res(hit); return; }
    if (typeof Image === 'undefined') { res(null); return; }
    const img = new Image(); img.decoding = 'async';
    img.onload = () => {
      try {
        const c = document.createElement('canvas'); c.width = c.height = 24; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, 24, 24);
        const tint = tintOf(g.getImageData(0, 0, 24, 24).data);
        const s = document.createElement('canvas'); s.width = s.height = 12; s.getContext('2d').drawImage(c, 0, 0, 12, 12);
        const v = { tint, bd: s.toDataURL('image/jpeg', 0.72) }; store()[url] = v; saveStore(); res(v);
      } catch { res(null); }
    };
    img.onerror = () => res(null);
    img.src = url;
  });
  LOOK.set(url, p); return p;
}
/** Paints the tint (--tint on el) and the backdrop picture once the look is known. The hero is drawn at once with the theme colors. */
export function applyLook(el, bd, url) {
  coverLook(url).then(v => { if (!v || !el.isConnected && !el.parentNode) return; if (v.tint) el.style.setProperty('--tint', v.tint); if (bd && v.bd) { bd.style.backgroundImage = `url("${v.bd}")`; bd.classList.add('on'); } });
}

// ---------- small parts ----------
export const qualityBadge = (q, cls = '') => q ? h('span', { class: 'pm-q' + (q.lossless ? '' : ' plain') + (cls ? ' ' + cls : ''), title: [q.fmt, q.detail].filter(Boolean).join(' ') }, q.fmt, q.detail ? h('small', null, ' ' + q.detail) : null) : null;
const dot = () => h('span', { class: 'dot', 'aria-hidden': 'true' }, '•');
export function playBtn(onclick, label) {
  const b = h('button', { type: 'button', class: 'pm-play', 'aria-label': 'Play ' + label, title: 'Play', onclick: ev => { ev.stopPropagation(); onclick(); } });
  b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l12-7.5z"/></svg>'; return b;
}
const coverBox = (al, size = 384) => cover(trackArt(al.artTrackId, size), 'pmc', '♫', { album: al.album, artist: al.artist });
/** An album card for the shelves and the artist page: square cover, play on hover (PC), title / artist / a third line. */
export function albumCard(ctx, al, { t3 = '', badge = null } = {}) {
  const ref = refNode(albumNode(al.artist, al.album));
  const cov = h('div', { class: 'pm-cov' }, coverBox(al), badge ? h('span', { class: 'pm-badge' }, badge) : null, canControl(ctx.S) ? playBtn(() => playNow(ref), al.album) : null);
  const el = h('div', { class: 'pm-card', role: 'listitem', tabindex: '0', onclick: () => ctx.openAlbum(al), onkeydown: ev => { if (ev.key === 'Enter') ctx.openAlbum(al); } },
    cov, h('div', { class: 't1 pm-ell', title: al.album }, al.album), h('div', { class: 't2 pm-ell' }, al.artist), t3 ? h('div', { class: 't3 pm-ell' }, t3) : null);
  return attachItem(ctx.S, el, ref, al.album, { more: false, count: al.tracks ?? null, kind: 'Album' });
}
function smartCard(ctx, sp) {
  const cov = h('div', { class: 'pm-cov pm-gen' }, gen('album', sp.name, 'Smart playlist'), h('span', { class: 'pm-badge smart' }, 'SMART'),
    canControl(ctx.S) ? playBtn(() => api('/stream/play', { method: 'POST', body: { kind: 'smart', id: sp.id } }).catch(e => toast(e.message, true)), sp.name) : null);
  return h('div', { class: 'pm-card', role: 'listitem', tabindex: '0', onclick: () => ctx.openSmart?.(sp), onkeydown: ev => { if (ev.key === 'Enter') ctx.openSmart?.(sp); } },
    cov, h('div', { class: 't1 pm-ell', title: sp.name }, sp.name), h('div', { class: 't2 pm-ell' }, `${sp.count ?? 0} song${sp.count === 1 ? '' : 's'}`));
}
/** PC with a fine pointer (mouse / trackpad): a vertical wheel over a shelf can scroll it sideways. Phones and TVs stay on swipe / arrows. */
export function canShelfWheel() {
  const html = typeof document !== 'undefined' ? document.documentElement : null;
  if (!html || html.classList.contains('handset') || html.classList.contains('tv')) return false;
  if (typeof matchMedia === 'function' && !matchMedia('(hover: hover) and (pointer: fine)').matches) return false;
  return true;
}
/**
 * 0.8.4 (Trevor): on the full app (PC / desktop) a wheel or trackpad over a Home row no longer moves the row sideways.
 * Vertical wheel input is left alone so the page scrolls; only sideways input (trackpad swipe sideways, Shift+wheel) over a row that can scroll
 * sideways is swallowed. The overlay arrows move the row instead. Phones (html.handset) keep native touch swipe; TVs are unchanged.
 */
function onShelfWheel(ev, row) {
  if (!canShelfWheel()) return;
  const dx = ev.deltaX || 0, dy = ev.deltaY || 0;
  if (!dx || Math.abs(dx) <= Math.abs(dy)) return;          // vertical (or none): the page scrolls
  ev.preventDefault();
}
/** One visible page of tiles, at least 200px (the step the header arrows always used). */
export const shelfPage = row => Math.max(200, (row.clientWidth || 0) * 0.85);
/** Pure: which overlay arrows to show. None when the row does not overflow; the left one hides at the start, the right one at the end. */
export function shelfArrowState(row) {
  const max = (row.scrollWidth || 0) - (row.clientWidth || 0), left = row.scrollLeft || 0;
  if (max <= 4) return { overflow: false, left: false, right: false };
  // the row's 2px side padding makes a row at its start report scrollLeft 2, so the end tolerance is 4px
  return { overflow: true, left: left > 4, right: left < max - 4 };
}
/** Left / right overlay arrows on the sides of a shelf row (PC only, see app.css). */
function overlayArrows(row, by) {
  const mk = (d, cls, label, ic) => h('button', { type: 'button', class: 'pm-ovl ' + cls, 'aria-label': label, hidden: true, onclick: ev => { ev.stopPropagation(); by(d); } }, icon(ic));
  const l = mk(-1, 'pm-ovl-l', 'Scroll left', 'chevL'), r = mk(1, 'pm-ovl-r', 'Scroll right', 'chevR');
  const sync = () => { const st = shelfArrowState(row); l.hidden = !st.left; r.hidden = !st.right;
    // 0.8.4 follow-up: at the end of the row (or no overflow) drop the right-edge fade so the last tile is not faded (app.css .pm-rowwrap[data-end])
    const wrap = row.parentNode; if (wrap && wrap.classList && wrap.classList.contains('pm-rowwrap')) { if (!st.right) wrap.setAttribute('data-end', ''); else wrap.removeAttribute('data-end'); } };
  row.addEventListener('scroll', sync, { passive: true });
  if (typeof ResizeObserver === 'function') { try { new ResizeObserver(sync).observe(row); } catch { /* old browser */ } }
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(sync); else setTimeout(sync, 0);
  for (const img of row.querySelectorAll ? row.querySelectorAll('img') : []) img.addEventListener('load', sync, { once: true });
  return [l, r, sync];
}
/** A shelf: title + subtitle, See all, scroll arrows (PC), one row of cards that scrolls sideways (mouse wheel on a PC, swipe on a phone). */
export function shelf(title, sub, cards, { onAll = null, empty = '' } = {}) {
  const row = h('div', { class: 'pm-row', role: 'list', 'aria-label': title }, cards);
  const by = d => row.scrollBy({ left: d * shelfPage(row), behavior: 'smooth' });
  row.addEventListener('wheel', ev => onShelfWheel(ev, row), { passive: false });
  const ovl = cards.length ? overlayArrows(row, by) : null;   // 0.8.4: overlay arrows on the sides of the row (PC)
  const body = cards.length ? h('div', { class: 'pm-rowwrap' }, row, ovl[0], ovl[1]) : h('p', { class: 'pm-empty' }, empty);
  return h('section', { class: 'pm-shelf' },
    h('div', { class: 'pm-sh' }, h('div', null, h('h2', null, title), sub ? h('div', { class: 'sub' }, sub) : null), h('span', { class: 'sp' }),
      onAll && cards.length ? h('button', { class: 'all', type: 'button', onclick: onAll }, 'See all ›') : null,
      cards.length > 3 ? h('span', { class: 'pm-arr' }, h('button', { type: 'button', 'aria-label': 'Scroll left', onclick: () => by(-1) }, '‹'), h('button', { type: 'button', 'aria-label': 'Scroll right', onclick: () => by(1) }, '›')) : null),
    body);
}

// ---------- More by this artist (album page, 0.8.3) ----------
/** Pure: the artist's other albums (the album being shown is left out; "Various Artists" never gets a shelf). */
export const otherAlbums = (albums, al) => /^various( artists)?$/i.test(String(al?.artist || '').trim()) ? [] : (Array.isArray(albums) ? albums : []).filter(x => !(x.artist === al.artist && x.album === al.album));
/** The "More by <artist>" shelf under an album's songs: the same shelf as Home. null (no shelf at all) when the artist has no other album. */
export function moreByShelf(ctx, al, albums) {
  const list = otherAlbums(albums, al);
  if (!list.length) return null;
  const title = `More by ${al.artist}`;
  return shelf(title, 'Other albums in your library', list.map(a => albumCard(ctx, a, { t3: tileLine(a) })), { onAll: () => ctx.seeAll(title, list) });
}

// ---------- Home ----------
export async function homePage(ctx) {
  const [d0, smart] = await Promise.all([api('/library/home'), api('/smart').catch(() => [])]); const d = d0 && typeof d0 === 'object' ? d0 : {};
  const r = h('div', { class: 'pm-root pm-home' });
  for (const k of ['jump', 'recent', 'rediscover', 'onRepeat', 'stale', 'topRated']) if (!Array.isArray(d?.[k])) d[k] = [];
  if (!d.recent.length) { r.append(h('p', { class: 'pm-empty' }, 'No music yet. Add a music folder in Settings > Library.')); return [r]; }
  const now = Date.now();
  r.append(shelf('Jump back in', 'Pick up where you left off', d.jump.map(x => albumCard(ctx, x.album, { t3: playedLabel(x.lastPlayed, now) })),
    { onAll: () => ctx.seeAll('Jump back in', d.jump.map(x => x.album)), empty: 'Albums you play show up here.' }));
  // 0.8.3: shelves from the play stats and ratings; each is left out when it has nothing (no empty-state text).
  // On repeat uses lifetime play counts for albums played in the last 30 days (WavWiz keeps a count and a last-played time per song, not every play's date).
  const extra = (title, sub, list, t3) => { if (list.length) r.append(shelf(title, sub, list.map(x => albumCard(ctx, x.album, { t3: t3(x) })), { onAll: () => ctx.seeAll(title, list.map(x => x.album)) })); };
  extra('On repeat', 'Most-played albums you’ve listened to in the last 30 days', d.onRepeat, x => playsLabel(x.plays));
  r.append(shelf('Recently added', 'New in your library', d.recent.map(x => x.album).map(a => albumCard(ctx, a, { t3: addedLabel(a.addedAt, now), badge: qualityOf(a)?.hires ? 'HI-RES' : null })),
    { onAll: () => ctx.pickTab('recent') }));
  extra('Top rated', 'Albums with your 4★ and 5★ songs', d.topRated, x => ratedLabel(x.plays));
  r.append(shelf('Rediscover', 'Songs you rated 4★ or more and haven’t played in 6 months', d.rediscover.map(x => albumCard(ctx, x.album, { t3: lastPlayedLabel(x.lastPlayed, now) })),
    { onAll: () => ctx.seeAll('Rediscover', d.rediscover.map(x => x.album)),
      empty: d.hasRatings ? 'Nothing to rediscover yet: your 4★ and 5★ songs have all played in the last 6 months.' : 'Rate songs 4★ or 5★ and the ones you haven’t heard in 6 months show up here.' }));
  extra('Haven’t heard in a while', 'Songs you played 3+ times but not in the last 3 months', d.stale, x => lastPlayedLabel(x.lastPlayed));
  if (smart?.length) r.append(shelf('Your smart playlists', 'Fill themselves from rules', smart.map(sp => smartCard(ctx, sp)), { onAll: () => ctx.openPlaylists?.({ smart: true }) }));
  return [r];
}

// ---------- skeletons ----------
const bar = (w, extra = '') => h('div', { class: 'bar', style: `width:${w}${extra}` }, h('i', { class: 'sh' }));
const skCard = i => h('div', { class: 'pm-card', 'aria-hidden': 'true', style: `--sx:${((i * 37) % 100) - 20}%` }, h('div', { class: 'pm-cov' }, h('i', { class: 'sh' })), bar(`${62 + (i * 13) % 28}%`), bar(`${36 + (i * 17) % 24}%`));
/** kind: 'home' (shelves), 'grid' (album tiles), 'hero' (album / artist page), else list rows. Screen readers hear "Loading". */
export function skeleton(kind, n = 12) {
  const r = h('div', { class: 'pm-root pm-sk', role: 'status', 'aria-label': 'Loading' }, h('span', { class: 'pm-sr' }, 'Loading…'));
  if (kind === 'home') for (let s = 0; s < 3; s++) r.append(h('section', { class: 'pm-shelf' }, h('div', { class: 'pm-sh' }, h('div', null, bar('150px', ';height:18px;margin:0'), bar('210px', ';margin-top:8px'))), h('div', { class: 'pm-row' }, Array.from({ length: 8 }, (_, i) => skCard(i + s * 3)))));
  else if (kind === 'grid') r.append(h('div', { class: 'pm-grid' }, Array.from({ length: n }, (_, i) => skCard(i))));
  else if (kind === 'hero') r.append(h('div', { class: 'pm-hero pm-skhero' }, h('div', { class: 'cv' }, h('i', { class: 'sh' })), h('div', { class: 'info' }, bar('60px'), bar('55%', ';height:30px;margin-top:12px'), bar('40%', ';margin-top:12px'))),
    h('div', { class: 'pm-sklist' }, Array.from({ length: 6 }, (_, i) => h('div', { class: 'pm-skrow' }, bar(`${40 + (i * 11) % 30}%`)))));
  else r.append(h('div', { class: 'pm-sklist' }, Array.from({ length: 8 }, (_, i) => h('div', { class: 'pm-skrow' }, h('div', { class: 'pm-skth' }, h('i', { class: 'sh' })), bar(`${45 + (i * 13) % 35}%`)))));
  return r;
}

// ---------- shared hero bits ----------
export function moreMenu(btn, title, items) {
  if (handset()) { sheet(title, items.map(x => ({ text: x.label, onclick: x.onclick }))); return; }
  const r = btn.getBoundingClientRect(); openCtx(r.left, r.bottom + 4, items.map((x, i) => ({ id: 'pm:' + i, label: x.label, onclick: x.onclick })), { label: title, from: btn });
}
/** "Start station": a rolling queue seeded from an album or an artist (server: the seed's best songs + Keep playing's Similar music picks). */
export async function startStation(S, seed) {
  if (!canControl(S)) { toast('Your access is view-only.'); return; }
  try {
    const r = await api('/stream/station', { method: 'POST', body: seed });
    toast(r.keepWas === 'similar' ? `Station started: ${r.queued} songs, more keep coming` : 'Station started. Keep playing is now set to Similar music, so it keeps going.');
  } catch (e) { toast(e.message, true); }
}
export const stationBtn = (S, seed) => h('button', { type: 'button', class: 'btn pm-station', 'aria-label': 'Start station', title: 'Start station', disabled: !canControl(S) || undefined, onclick: () => startStation(S, seed) }, icon('radio'), h('span', { class: 'lb' }, 'Start station'));
export const rndBtn = (name, label, onclick, extra = {}) => h('button', { type: 'button', class: 'rnd', 'aria-label': label, title: label, onclick, ...extra }, icon(name));

// ---------- artist page ----------
/** The artist page. ctx: { S, openAlbum, back, trackIds(name) }. Photo + bio come from free sources through the server (cached); without
 *  them the banner is a themed name card and the About block is left out. */
export async function artistPage(ctx, name) {
  const d = await api('/library/artist?name=' + encodeURIComponent(name));
  const r = h('div', { class: 'pm-root pm-artist' });
  const S = ctx.S, can = canControl(S), aref = refNode('artist:' + name);
  const q = artistQuality(d.formats);
  const ban = h('header', { class: 'pm-ban loading acover', 'data-artist': name });
  const info = h('div', { class: 'info' }, h('div', { class: 'pm-eyebrow' }, 'ARTIST'), h('h1', { title: name }, name),
    h('div', { class: 'pm-meta' }, h('b', null, `${d.tracks} song${d.tracks === 1 ? '' : 's'}`), dot(), h('span', null, `${d.albumCount} album${d.albumCount === 1 ? '' : 's'}`), dot(), h('span', null, fmtTotal(d.durationMs)), qualityBadge(q)),
    h('div', { class: 'pm-acts' },
      can ? h('button', { type: 'button', class: 'btn primary', onclick: () => playNow(aref) }, icon('play'), h('span', null, 'Play')) : null,
      can ? rndBtn('shuffle', 'Shuffle', async () => { try { const ids = await ctx.trackIds(name); await ctx.playShuffled(ids); } catch (e) { toast(e.message, true); } }) : null,
      can ? stationBtn(S, { artist: name }) : null,
      h('button', { type: 'button', class: 'rnd', 'aria-label': 'More', title: 'More', onclick: ev => moreMenu(ev.currentTarget, name, [
        ...(can ? [{ label: 'Play next', onclick: () => playNext(aref) }, { label: 'Add to queue', onclick: () => addToQueue(aref) }, { label: 'Add to playlist…', onclick: () => pickPlaylist(S, aref) }] : []),
        { label: 'Shuffle all songs', onclick: async () => { const ids = await ctx.trackIds(name); ctx.playShuffled(ids); } }]) }, '⋯')));
  const port = h('div', { class: 'port', 'aria-hidden': 'true' });
  ban.append(h('button', { class: 'pm-back', type: 'button', onclick: ctx.back }, icon('chevL'), 'Back'), port, info);
  const photo = bust => {
    const u = artistArt(name, 640); if (!u || typeof Image === 'undefined') { noPhoto(); return; }
    const img = new Image(); img.decoding = 'async';
    img.onload = () => { if (!img.naturalWidth) { noPhoto(); return; } ban.querySelector('.ph')?.remove(); const ph = h('div', { class: 'ph', 'aria-hidden': 'true' }); ph.style.backgroundImage = `url("${img.src}")`; ban.prepend(ph); ban.classList.remove('loading', 'nophoto'); ban.classList.add('photo'); requestAnimationFrame(() => ph.classList.add('on')); };
    img.onerror = noPhoto; img.src = bust ? `${u}&v=${bust}` : u;
  };
  const noPhoto = () => { if (ban.classList.contains('photo')) return; ban.classList.remove('loading'); ban.classList.add('nophoto'); if (!port._card) { port._card = true; const g = gen('artist', name); if (g) port.append(g); } };
  ban._wwReload = () => photo(Date.now());   // the server found a photo later (art push): swap it in
  photo();
  r.append(ban);
  // Top songs + About
  const top = h('div', { class: 'pm-sec pm-top' }, h('h3', null, 'Top songs'));
  const ids = d.top.map(x => x.track.id);
  d.top.forEach((x, i) => {
    const t = x.track;
    const el = h('div', { class: 'pm-tr', onclick: () => can ? playNow({ kind: 'tracks', ids, index: i }) : toast('Your access is view-only.') },
      h('span', { class: 'n' }, String(i + 1)), h('div', { class: 'pm-mini' }, cover(trackArt(t.id, 96), 'pmc', '♫', { album: t.album, artist: t.artist })),
      h('div', { class: 'tt' }, h('div', { class: 't1 pm-ell' }, t.title), h('div', { class: 't2 pm-ell' }, t.album, x.plays ? h('span', { class: 'pc' }, `${x.plays.toLocaleString()} play${x.plays === 1 ? '' : 's'}`) : null)),
      rateChip(t.id), h('span', { class: 'd' }, fmtTime(t.durationMs)));
    top.append(attachItem(S, el, refTracks([t.id]), t.title, { phoneSong: handset() ? { ...t, kind: 'track', refId: t.id } : null }));
  });
  if (!d.top.length) top.append(h('p', { class: 'pm-empty' }, 'No songs.'));
  const about = h('div', { class: 'pm-sec pm-about', hidden: true });
  const two = h('div', { class: 'pm-two' }, top, about);
  r.append(two);
  const paintBio = res => {
    if (res?.bio?.text) {
      about.replaceChildren(h('h3', null, 'About'), h('p', { class: 'pm-bio' }, res.bio.text),
        h('div', { class: 'pm-credit' }, h('span', null, 'Bio from Wikipedia (CC BY-SA)'), res.bio.url ? h('a', { href: res.bio.url, target: '_blank', rel: 'noopener noreferrer' }, 'Read more') : null));
      about.hidden = false; two.classList.remove('one');
    } else { about.hidden = true; two.classList.add('one'); }   // 0.8.3 (Trevor): no skeleton while a lookup runs - About appears only once real text has arrived; not found = hidden quietly
  };
  two.classList.add('one');
  const loadBio = () => api('/library/artist-bio?name=' + encodeURIComponent(name)).then(paintBio, () => paintBio(null));
  loadBio();
  const norm = s => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const onArt = ev => { if (!r.isConnected) { window.removeEventListener('wavwiz:art', onArt); return; } const x = ev.detail; if (x?.kind === 'bio' && norm(x.artist) === norm(name)) loadBio(); };
  window.addEventListener('wavwiz:art', onArt);
  setTimeout(() => { if (r.isConnected && about.querySelector('.pm-sk')) loadBio().then(() => { if (about.querySelector('.pm-sk')) paintBio(null); }); }, 20000);   // offline / slow: give up quietly
  // Albums, newest first
  if (d.albums.length) {
    const g = h('div', { class: 'pm-grid', role: 'list' }, d.albums.map(a => albumCard(ctx, a, { t3: [a.year || null, `${a.tracks} song${a.tracks === 1 ? '' : 's'}`].filter(Boolean).join(' · ') })));
    r.append(h('section', { class: 'pm-shelf pm-albums' }, h('div', { class: 'pm-sh' }, h('div', null, h('h2', null, 'Albums'), h('div', { class: 'sub' }, 'Newest first')), h('span', { class: 'sp' })), g));
  }
  return [r];
}
export { tileLine };
