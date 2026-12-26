// Dec 26 2026 (Trevor approved the Tidy up makeover previews): phone Library tools pages redesigned in plain words.
//  - Tag & cover fix: "Edit tags yourself" card, "Fill in missing tags automatically" (same scan as before), "Past lookups" (same jobs, review / undo).
//  - Tidy up: artist spellings with "Use this spelling" (same alias merge, files never change), Songs missing info with "Show these songs" / "Edit their tags".
//  - Library health: the inner tab row becomes a plain list of the five problems; each opens the same section with its existing actions.
//  - Edit tags yourself: search any song and tap Edit, or start from songs missing info. Editing uses the existing tag editor (tagedit.js).
// Phone (html.handset) and, since Dec 26 2026 (Trevor), desktop too: desktop lays the same cards out in columns (deskCols / deskHealth below).
import { h, api, toast } from '../js/util.js';
import { canControl, isAdmin, ADMIN_HINT } from '../js/ui.js';
import { trackArt } from '../js/art.js';
import { healthView, HEALTH_SECTIONS } from '../js/health.js';
import { openTagEditor } from '../js/tagedit.js';

const fmt = n => Number(n || 0).toLocaleString();
const btn = (txt, cls, onclick, extra = {}) => h('button', { type: 'button', class: 'btn tm-btn' + (cls ? ' ' + cls : ''), onclick, ...extra }, txt);
const card = (...kids) => h('div', { class: 'card tm-card' }, kids);
const chev = () => h('span', { class: 'tm-chev', 'aria-hidden': 'true' }, '\u203a');

export function installTidyPhone5(ctx) {
  const { S, loadAll, render } = ctx;
  let find = false;            // "Edit tags yourself" search page is open (from Tag & cover fix or Tidy up)
  let findFrom = 'tags';
  const views = {};
  const desk = () => !document.documentElement.classList.contains('handset');
  // Desktop: move the page's pieces into two columns (phone DOM is left exactly as it was).
  function deskCols(root, sideOf) {
    if (!desk() || !root.children.length || root.querySelector(':scope > .tm-cols')) return;
    const cols = h('div', { class: 'tm-cols' }, h('div', { class: 'tm-col tm-col-a' }), h('div', { class: 'tm-col tm-col-b' }));
    for (const c of [...root.children]) cols.children[sideOf(c)].append(c);
    root.append(cols); root.classList.add('tm-desk');
  }

  const edit = (ids, title) => openTagEditor(S, ids, { title, onSaved: () => { loadAll?.(); views.tidy?.reload?.(); views.health?.reload?.(); } });

  // ---------------- Tag & cover fix ----------------
  function tagsView() {
    const root = h('div', { class: 'tm tm-tags' });
    const past = h('div', { class: 'tm-past', hidden: true });
    let jobs = [];
    async function scan(b) {
      b.disabled = true; toast('Looking up missing tags and covers\u2026 (this can take a minute)');
      try { const j = await api('/tags/scan', { method: 'POST', body: { limit: 30, writeFiles: false } }); toast('Ready for you to look over'); await openJob(j.id); await draw(); }
      catch (e) { toast(e.message, true); } finally { b.disabled = false; }
    }
    // Same job dialog as the classic Tag & cover fix (approve each change, Save approved, Undo).
    async function openJob(id) {
      let j; try { j = await api('/tags/jobs/' + id); } catch (e) { return toast(e.message, true); }
      const box = h('div');
      const paint = () => {
        box.replaceChildren(
          h('p', { class: 'small dim' }, j.summary || ''),
          h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: j.writeFiles, onchange: async ev => { await api('/tags/jobs/' + id + '/approvals', { method: 'POST', body: { writeFiles: ev.target.checked } }); j.writeFiles = ev.target.checked; } }), 'Also write tags and covers into the music files (undo restores the database and removes saved covers from the library cache; it does not strip tags or pictures from files)'),
          h('div', { class: 'row wrap', style: 'margin:8px 0' },
            h('button', { class: 'btn', onclick: async () => { await api('/tags/jobs/' + id + '/approvals', { method: 'POST', body: { all: true } }); j = await api('/tags/jobs/' + id); paint(); } }, 'Approve all'),
            h('button', { class: 'btn', onclick: async () => { await api('/tags/jobs/' + id + '/approvals', { method: 'POST', body: { all: false } }); j = await api('/tags/jobs/' + id); paint(); } }, 'Approve none'),
            j.status !== 'applied' ? h('button', { class: 'btn primary', onclick: async () => { try { await api('/tags/jobs/' + id + '/apply', { method: 'POST' }); toast('Saved'); j = await api('/tags/jobs/' + id); paint(); draw(); } catch (e) { toast(e.message, true); } } }, 'Save approved') : null,
            j.status === 'applied' ? h('button', { class: 'btn', onclick: async () => { try { await api('/tags/jobs/' + id + '/undo', { method: 'POST' }); toast('Undone'); j = await api('/tags/jobs/' + id); paint(); draw(); } catch (e) { toast(e.message, true); } } }, 'Undo') : null),
          h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['', 'Track', 'Field', 'Old', 'New'].map(x => h('th', null, x)))),
            h('tbody', null, (j.items || []).map(it => h('tr', null,
              h('td', null, h('input', { type: 'checkbox', checked: it.approved, disabled: it.applied, onchange: async ev => { await api('/tags/jobs/' + id + '/approvals', { method: 'POST', body: { items: [{ id: it.id, approved: ev.target.checked }] } }); } })),
              h('td', null, h('div', null, it.title || 'Untitled'), h('div', { class: 'small dim' }, [it.artist, it.field === 'cover' ? it.album : null].filter(Boolean).join(' \u00b7 '))), h('td', null, it.field), h('td', { class: 'small' }, it.field === 'cover' ? (it.oldValue || 'No cover') : (it.oldValue || '\u2014')), h('td', { class: 'small' }, it.field === 'cover' ? (it.artUrl ? h('img', { src: it.artUrl, alt: 'Proposed cover', loading: 'lazy', style: 'width:48px;height:48px;object-fit:cover;border-radius:4px' }) : '\u2014') : (it.newValue || '\u2014')))))));
      };
      paint();
      const { dialog } = await import('../js/util.js');
      dialog('Lookup #' + id, box, [{ text: 'Close' }], { cls: 'page' });
    }
    const statusWord = s => ({ applied: 'Saved', undone: 'Undone', pending: 'Waiting for review', ready: 'Waiting for review' }[s] || s || '');
    function paintPast() {
      past.replaceChildren(h('div', { class: 'tm-sect' }, 'Past lookups'),
        jobs.length ? h('div', { class: 'card tm-card tm-list' }, jobs.map(j => h('div', { class: 'tm-row', role: 'button', tabindex: 0, onclick: () => openJob(j.id) },
          h('div', { class: 'tm-t' }, h('b', null, 'Lookup #' + j.id + (statusWord(j.status) ? ' \u00b7 ' + statusWord(j.status) : '')), h('span', null, [j.createdAt, j.summary].filter(Boolean).join(' \u00b7 ') || 'Tap to review or undo')), chev())))
          : h('p', { class: 'dim' }, 'No lookups yet.'));
    }
    async function draw() {
      if (!canControl(S)) { root.replaceChildren(h('p', { class: 'dim' }, 'Tag fixing needs Control access.')); return; }
      try { jobs = await api('/tags/jobs'); } catch (e) { jobs = []; }
      const scanBtn = btn('Find missing tags and covers', 'primary full', ev => scan(ev.currentTarget));
      const editCard = h('div', { class: 'tm-edit', role: 'button', tabindex: 0, onclick: () => openFind('tags') },
        h('div', { class: 'tm-ic', 'aria-hidden': 'true' }, h('span', { html: '' })),
        h('div', { class: 'tm-tx' }, h('b', null, 'Edit tags yourself'), h('span', null, 'Find any song and change its title, artist, album, genre, year and more.')),
        chev());
      editCard.querySelector('.tm-ic').innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
      const pastRow = h('div', { class: 'card tm-card tm-pastrow', role: 'button', tabindex: 0, 'aria-expanded': String(!past.hidden), onclick: () => { past.hidden = !past.hidden; pastRow.setAttribute('aria-expanded', String(!past.hidden)); if (!past.hidden) past.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } },
        h('div', { class: 'tm-t' }, h('b', null, 'Past lookups'), h('span', null, jobs.length ? 'Review or undo an earlier lookup (' + jobs.length + ')' : 'Review or undo an earlier lookup')), chev());
      paintPast();
      root.replaceChildren(editCard,
        card(h('h2', null, 'Fill in missing tags automatically'),
          h('p', null, 'WavWiz looks online for songs that are missing a title, artist, album or cover, and suggests what to fill in.'),
          h('div', { class: 'tm-inner' }, 'Nothing changes until you look over the suggestions and tap ', h('b', null, 'Save approved'), '.'),
          scanBtn),
        pastRow, past);
      deskCols(root, c => c === pastRow || c === past ? 1 : 0);
    }
    draw();
    return { el: root, reload: draw };
  }

  // ---------------- Edit tags yourself (search) ----------------
  function findView() {
    const root = h('div', { class: 'tm tm-find' });
    const input = h('input', { type: 'search', class: 'tm-q', placeholder: 'Type a song, artist or album', autocomplete: 'off', 'aria-label': 'Find a song' });
    const res = h('div', { class: 'tm-res' });
    const miss = h('div', { class: 'tm-miss' });
    let seq = 0, missingIds = [], missingRows = [];
    async function search() {
      const q = input.value.trim(), me = ++seq;
      if (!q) { res.replaceChildren(); return; }
      let rows; try { rows = await api('/library/search?q=' + encodeURIComponent(q) + '&limit=40'); } catch (e) { if (me === seq) res.replaceChildren(h('p', { class: 'err' }, e.message)); return; }
      if (me !== seq) return;
      res.replaceChildren(rows.length ? rows.map(t => songRow(t)) : h('p', { class: 'dim' }, 'No songs found.'));
    }
    const songRow = (t, sub) => h('div', { class: 'tm-song' },
      h('img', { class: 'tm-art', src: trackArt(t.id, 96), alt: '', loading: 'lazy' }),
      h('div', { class: 'tm-t' }, h('b', null, t.title || 'Untitled'), h('span', null, sub ?? [t.artist, t.album].filter(Boolean).join(' \u00b7 '))),
      btn('Edit', 'primary sm', () => edit([t.id], t.title)));
    input.addEventListener('input', () => { clearTimeout(input._t); input._t = setTimeout(search, 180); });
    const showMiss = btn('Show songs missing info', 'full', () => {
      if (!missingRows.length) return toast('No songs are missing info.');
      miss.replaceChildren(h('div', { class: 'tm-sect' }, 'Songs missing info (' + fmt(missingRows.length) + ')'),
        missingRows.length > 1 && isAdmin(S) ? btn('Edit all ' + Math.min(missingRows.length, 200) + ' together', 'sm', () => edit(missingIds.slice(0, 200), '')) : null,
        missingRows.map(r => songRow(r, 'Missing: ' + (r.missing || []).join(', '))));
    });
    async function draw() {
      try { const c = await api('/library/cleanup'); missingRows = c.missingSample || []; missingIds = missingRows.map(r => r.id); } catch { missingRows = []; }
      root.replaceChildren(h('label', { class: 'tm-search' }, h('span', { class: 'tm-sic', 'aria-hidden': 'true' }), input), res,
        card(h('h2', null, 'Or start from songs missing info'), h('p', null, 'Shows only songs that are missing a title, artist, album, genre or year.'), showMiss), miss);
      root.querySelector('.tm-sic').innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#a3a1b3" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';
      if (input.value.trim()) search();
      deskCols(root, c => c === miss || c.classList.contains('tm-card') ? 1 : 0);
    }
    draw();
    return { el: root, reload: draw, focus: () => setTimeout(() => input.focus({ preventScroll: true }), 50), showMissing: () => { draw().then(() => showMiss.click()); } };
  }

  // ---------------- Tidy up ----------------
  function tidyView() {
    const root = h('div', { class: 'tm tm-tidy' });
    const admin = () => isAdmin(S);
    async function draw() {
      let c; try { c = await api('/library/cleanup'); } catch (e) { root.replaceChildren(h('p', { class: 'err' }, e.status === 403 ? 'Tidy up needs Control or Admin access.' : e.message)); return; }
      const m = c.missingCounts || {}, mc = [['title', 'Title'], ['artist', 'Artist'], ['album', 'Album'], ['genre', 'Genre'], ['year', 'Year'], ['trackNo', 'Track no.']];
      const groups = (c.duplicateArtists || []).map(g => {
        const pick = { v: g.suggested };
        const list = h('div', { class: 'tm-inner tm-vars' }, g.variants.map(v => {
          // Dec 26 2026 (Trevor: no radio buttons): checkmark rows like the Default sort sheet instead of round radios.
          const row = h('div', { class: 'tm-row tm-var', role: 'radio', tabindex: '-1', 'aria-disabled': admin() ? null : 'true' },
            h('span', { class: 'ck', 'aria-hidden': 'true' }), h('div', { class: 'tm-t' }, h('b', null, v.name)), h('span', { class: 'tm-n' }, fmt(v.tracks) + ' songs' + (v.isAlias ? ' \u00b7 already merged' : '')));
          row._name = v.name;
          return row;
        }));
        const rows = [...list.children];
        const checkSvg = () => { const t = document.createElement('template'); t.innerHTML = '<svg class="i" style="width:17px;height:17px" aria-hidden="true"><use href="#i-check"/></svg>'; return t.content.firstChild; };
        const paint = () => { for (const o of rows) { const on = o._name === pick.v; o.classList.toggle('on', on); o.setAttribute('aria-checked', String(on)); o.tabIndex = on && admin() ? 0 : -1; o.querySelector('.ck').replaceChildren(...(on ? [checkSvg()] : [])); } };
        const choose = (o, focus) => { if (!admin()) return; pick.v = o._name; paint(); if (focus) o.focus({ preventScroll: true }); };
        rows.forEach((o, k) => {
          o.addEventListener('click', () => choose(o, false));
          o.addEventListener('keydown', e => {
            if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); choose(o, true); }
            else if (['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft'].includes(e.key)) { e.preventDefault(); const d = (e.key === 'ArrowDown' || e.key === 'ArrowRight') ? 1 : -1; choose(rows[(k + d + rows.length) % rows.length], true); }
          });
        });
        list.setAttribute('role', 'radiogroup'); list.setAttribute('aria-label', 'Spelling to keep');
        paint();
        const use = btn('Use this spelling', 'primary full', async () => {
          try { for (const v of g.variants) if (v.name !== pick.v && !v.isAlias) await api('/library/aliases', { method: 'POST', body: { from: v.name, to: pick.v } }); toast('Done. Your files were not changed.'); window.dispatchEvent(new CustomEvent('wavwiz:library')); draw(); } catch (e) { toast(e.message, true); }
        }, admin() ? {} : { disabled: true, title: ADMIN_HINT });
        return card(h('p', null, 'These look like the same artist. Tap the spelling you want to keep, then tap ', h('b', { class: 'tm-w' }, 'Use this spelling'), '. The other spellings will show under that name.'), list, use);
      });
      const sample = c.missingSample || [];
      const list = h('div', { class: 'tm-misslist', hidden: true });
      const show = btn('Show these songs', '', () => {
        list.hidden = !list.hidden; show.textContent = list.hidden ? 'Show these songs' : 'Hide these songs';
        if (!list.hidden) list.replaceChildren(sample.length ? sample.map(r => h('div', { class: 'tm-song' },
          h('div', { class: 'tm-t' }, h('b', null, r.title || 'Untitled'), h('span', null, [r.artist, 'Missing: ' + (r.missing || []).join(', ')].filter(Boolean).join(' \u00b7 '))),
          btn('Edit', 'primary sm', () => edit([r.id], r.title)))) : h('p', { class: 'dim' }, 'Nothing to show.'));
      });
      const editAll = btn('Edit their tags', 'primary', () => sample.length ? edit(sample.slice(0, 200).map(r => r.id), '') : toast('No songs are missing info.'), isAdmin(S) ? {} : { disabled: true, title: ADMIN_HINT });
      const missing = card(h('h2', null, 'Songs missing info'),
        c.tracksWithProblems ? h('p', null, fmt(c.tracksWithProblems) + ' song' + (c.tracksWithProblems === 1 ? ' is' : 's are') + ' missing a title, artist, album, genre or year.') : h('p', { class: 'okc' }, 'Every song has the basic tags.'),
        h('div', { class: 'tm-counts' }, mc.map(([k, t]) => h('div', null, h('small', null, t), h('b', null, fmt(m[k]))))),
        c.tracksWithProblems ? h('div', { class: 'tm-two' }, show, editAll) : null,
        c.tracksWithProblems && sample.length < c.tracksWithProblems ? h('p', { class: 'small dim' }, 'Showing the first ' + fmt(sample.length) + ' of ' + fmt(c.tracksWithProblems) + '.') : null,
        list);
      const merged = (c.aliases || []).length ? card(h('h2', null, 'Merged names'), h('div', { class: 'tm-list' }, c.aliases.map(a => h('div', { class: 'tm-row' },
        h('div', { class: 'tm-t' }, h('b', null, a.from), h('span', null, 'shows as ' + a.to)),
        admin() ? btn('Undo', 'sm', async () => { try { await api('/library/aliases/remove', { method: 'POST', body: { from: a.from } }); window.dispatchEvent(new CustomEvent('wavwiz:library')); draw(); } catch (e) { toast(e.message, true); } }) : null)))) : null;
      root.replaceChildren(
        h('div', { class: 'tm-note' }, h('span', null, 'This only changes how names look in WavWiz. Your music files stay the same, and you can undo any merge.')),
        c.unscanned ? card(fmt(c.unscanned) + ' songs have not been re-read since the update yet; a rescan is running or needed (Settings > Library > Rescan).') : null,
        h('div', { class: 'tm-sect' }, 'Same artist, spelled differently (' + fmt((c.duplicateArtists || []).length) + ')'),
        groups.length ? groups : h('p', { class: 'okc dim' }, 'No look-alike artist names found.'),
        !admin() && groups.length ? h('p', { class: 'small dim' }, 'Only the administrator can change spellings.') : null,
        merged,
        missing);
      deskCols(root, c => c === missing ? 1 : 0);
    }
    draw();
    return { el: root, reload: draw };
  }

  // ---------------- Library health ----------------
  const HEALTH_WORDS = {
    duplicates: ['Songs saved more than once', 'Extra copies of the same song'],
    missingTags: ['Songs missing a title, artist or album', "Tap a song to type in what's missing"],
    missingArt: ['Albums with no cover', 'Add a picture yourself or look one up'],
    broken: ["Files WavWiz can't play", 'Damaged or unsupported files'],
    hidden: ['Songs you hid', 'Show them again here'],
  };
  function healthPhoneView() {
    const root = h('div', { class: 'tm tm-health' });
    const hv = healthView(S);   // the classic health view keeps doing the work (Hide, Show again, Fix tags, Open folder, Copy path)
    let open = null;
    const detail = h('div', { class: 'tm-hdetail', hidden: true });
    detail.append(hv.el);
    const list = h('div');
    function showList() { open = null; list.hidden = false; detail.hidden = true; paintList(); }
    function showSection(k) { open = k; hv.setTab(k); hv.reload(); list.hidden = !desk(); detail.hidden = false; markSel(); }
    // Desktop: the chosen problem is highlighted in the list beside its details.
    function markSel() { if (!desk()) return; for (const r of list.querySelectorAll('.tm-row[data-k]')) { const on = r.dataset.k === open; r.classList.toggle('tm-selon', on); r.setAttribute('aria-pressed', String(on)); } }
    async function paintList() {
      let rep = null; try { rep = await api('/library/health'); } catch (e) { list.replaceChildren(h('p', { class: 'err' }, e.message)); return; }
      const n = rep.counts || {};
      const cnt = k => n[k] == null ? null : h('span', { class: 'tm-cnt' + (n[k] ? ' has' : '') }, fmt(n[k]));
      list.replaceChildren(
        h('div', { class: 'tm-note' }, h('span', null, 'WavWiz never deletes or moves your files. ', h('b', null, 'Hide'), ' only removes a song from view, and you can show it again.')),
        h('div', { class: 'card tm-card tm-list' }, HEALTH_SECTIONS.map(([k]) => { const w = HEALTH_WORDS[k] || [k, ''];
          return h('div', { class: 'tm-row', role: 'button', tabindex: 0, 'data-k': k, onclick: () => showSection(k) },
            h('div', { class: 'tm-t' }, h('b', null, w[0]), h('span', null, w[1])), desk() ? cnt(k) : null, desk() ? null : chev()); })),
        desk() && rep.tracks != null ? h('p', { class: 'small dim tm-checked' }, fmt(rep.tracks) + ' songs checked') : null,
        h('div', { class: 'tm-two' }, btn('Check again', '', () => paintList()), h('a', { class: 'btn tm-btn', href: '/api/v1/library/health.csv', download: 'wavwiz-library-health.csv' }, 'Save list to a file')));
    }
    const back = btn('\u2039 All problems', 'sm tm-hback', () => showList());
    detail.prepend(back);
    if (!canControl(S)) { root.replaceChildren(h('p', { class: 'dim' }, 'Library health needs Control access.')); return { el: root, reload: () => {} }; }
    root.replaceChildren(list, detail);
    if (desk()) {
      // Wide window: the list of problems stays on the left and the chosen problem opens beside it (the first one to start with).
      root.classList.add('tm-desk');
      paintList().then(() => { if (!open) showSection(HEALTH_SECTIONS[0][0]); else markSel(); });
    } else paintList();
    return { el: root, reload: () => { if (open) { hv.reload(); if (desk()) paintList().then(markSel); } else if (desk()) paintList().then(() => { if (!open) showSection(HEALTH_SECTIONS[0][0]); }); else paintList(); }, showList };
  }

  function view(k) {
    if (find && (k === 'tags' || k === 'tidy')) { if (!views.find) views.find = findView(); return views.find; }
    if (k === 'tags') return views.tags ||= tagsView();
    if (k === 'tidy') return views.tidy ||= tidyView();
    if (k === 'health') return views.health ||= healthPhoneView();
    return null;
  }
  function openFind(from, missing) { findFrom = from || 'tags'; find = true; S.libTool = findFrom; S.libTab = 'music'; render(); const v = views.find; if (v) { v.reload(); if (missing) v.showMissing(); } }
  /** Back button: from the search page go back to where it was opened; otherwise false (caller goes to Library). */
  function back() { if (!find) return false; find = false; render(); return true; }
  function switched() { find = false; }
  return { view, openFind, back, switched, isFind: () => find, findFrom: () => findFrom };
}
