// B6 radio finder leftovers (Radio Browser favorites + podcast RSS lists).
// 0.8.3: the Find stations form (name + genre + country + Search + empty state) moved to the Library header
// (search bar + Any genre / Any country chips). This file keeps Finder favorites and the podcast list.
import { h, api, toast } from './util.js';
import { canControl } from './ui.js';
import { radioPlayGuard, radioPlayTip } from './radiostation.js';
import { radioBlockedNow, RADIO_JB_TIP } from './zones40.js';
import { attachCtx } from './ctxmenu.js';

/** Pure: pin USA (US) at the top of a Radio Browser country list, after 'Any country' in the picker. */
export function pinCountries(cs, pinned = ['US', 'USA']) {
  const list = Array.isArray(cs) ? cs.slice() : [];
  const want = new Set(pinned.map(x => String(x).toUpperCase()));
  const pin = [], rest = [];
  for (const c of list) {
    const code = String(c?.code || '').toUpperCase(), name = String(c?.name || '').toUpperCase();
    if (want.has(code) || name === 'UNITED STATES' || name === 'USA' || name === 'UNITED STATES OF AMERICA') pin.push(c);
    else rest.push(c);
  }
  return [...pin, ...rest];
}

export function radioFinderView(S, act, { onSaved } = {}) {
  const root = h('div');
  const favs = h('div'); const pods = h('div');
  let savedUrls = new Set();

  function setSavedUrls(set) { savedUrls = set || new Set(); }

  async function loadFavs() {
    try {
      const rows = await api('/radio/finder/favorites');
      const kids = rows.length ? [h('div', { class: 'sec' }, 'Finder favorites')] : [];
      for (const r of rows) {
        const row = h('div', { class: 'row card' },
          h('div', { class: 'grow ell' }, r.name),
          canControl(S) ? h('button', { class: 'btn primary', title: radioPlayTip(r.name), onclick: radioPlayGuard(async () => {   // 0.6.9 #27
            try {
              const { id } = await api('/radio/finder/save', { method: 'POST', body: r });
              await act('/stream/play', { kind: 'radio', id });
              toast('Playing ' + (r.name || ''));
              onSaved?.();
            } catch (e) { toast(e.message, true); }
          }) }, '▶') : null);
        attachCtx(row, () => [
          { id: 'play', ic: 'play', label: 'Play', disabled: !canControl(S) || radioBlockedNow(), hint: radioBlockedNow() ? RADIO_JB_TIP : null, onclick: async () => {
            try { const { id } = await api('/radio/finder/save', { method: 'POST', body: r }); await act('/stream/play', { kind: 'radio', id }); onSaved?.(); }
            catch (e) { toast(e.message, true); }
          } },
          { id: 'unfav', ic: 'del', label: 'Remove from finder favorites', danger: true, disabled: !canControl(S),
            onclick: async () => { await api(`/radio/finder/favorites/${encodeURIComponent(r.stationuuid)}`, { method: 'DELETE' }); loadFavs(); } },
        ], r.name);
        kids.push(row);
      }
      favs.replaceChildren(...kids);
    } catch (e) { favs.replaceChildren(h('p', { class: 'err' }, e.message)); }
  }

  async function loadPods() {
    try {
      const rows = await api('/podcasts');
      const kids = rows.length ? [h('div', { class: 'sec' }, 'Podcasts (RSS)')] : [];
      for (const p of rows) {
        const eps = h('div', { class: 'podeps', hidden: true });
        const btn = h('button', { class: 'btn', 'aria-expanded': 'false', onclick: () => episodes(p, eps, btn, card) }, 'Episodes');
        const card = h('div', { class: 'card podrow', 'data-pod': String(p.id) }, h('div', { class: 'row' },
          h('b', { class: 'grow' }, p.title),
          btn,
          h('button', { class: 'btn ww-close', 'aria-label': 'Remove podcast ' + p.title, onclick: async () => { await api(`/podcasts/${p.id}`, { method: 'DELETE' }); loadPods(); } }, '✕')), eps);
        kids.push(card);
      }
      pods.replaceChildren(...kids);
    } catch (e) { pods.replaceChildren(h('p', { class: 'err' }, e.message)); }
  }

  async function episodes(p, host, btn, card) {
    if (!host.hidden) { host.hidden = true; btn.textContent = 'Episodes'; btn.setAttribute('aria-expanded', 'false'); card.classList.remove('open'); return; }
    let eps = [];
    try { eps = await api(`/podcasts/${p.id}/episodes`); } catch (e) { return toast(e.message, true); }
    host.replaceChildren(...(eps.length ? eps.map(e => h('div', { class: 'item podep', onclick: async () => {
        if (!canControl(S)) return toast('Your access is view-only.');
        if (radioBlockedNow()) return toast(RADIO_JB_TIP, true);   // 0.6.9 #27: an episode is a stream too
        try {
          const { id } = await api('/radio', { method: 'POST', body: { name: e.title, url: e.url, genre: 'podcast' } });
          await act('/stream/play', { kind: 'radio', id });
          toast('Playing episode');
          onSaved?.();
        } catch (err) { toast(err.message, true); }
      } }, h('span', { class: 'podplay', 'aria-hidden': 'true' }, '▶'), h('div', { class: 't' }, h('div', { class: 't1 ell' }, e.title)), h('span', { class: 'small dim' }, e.pubDate ? new Date(e.pubDate).toLocaleDateString() : '')))
      : [h('p', { class: 'dim' }, 'No episodes with audio enclosures.')]));
    host.hidden = false; btn.textContent = 'Hide episodes'; btn.setAttribute('aria-expanded', 'true'); card.classList.add('open');
  }

  function draw() {
    root.replaceChildren(favs, pods);
    loadFavs(); loadPods();
  }
  draw();
  return { el: root, reload: draw, reloadPods: loadPods, setSavedUrls };
}
