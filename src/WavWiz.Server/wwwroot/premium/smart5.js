// HWMP-112 (Trevor, Dec 20 2026): New smart playlist / Edit smart playlist in Premium. No browser <dialog>: a Premium anchored
// .pm-pop .pm-panel on the desktop, the standard .pm-sheet slide-up bottom sheet on the phone (sheets5.js: slide up/down, drag the grip,
// backdrop tap, Back). Same rules, presets, live preview and save calls as the classic editor (js/smartpl.js pure helpers are reused).
import { api } from '/js/util.js';
import { FIELDS, OPS, FORMATS, PRESETS, SORTS, valueKind, unitOf, newRule, formFromRules, rulesFromForm } from '../js/smartpl.js';

const CHEV = '<svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const durText = ms => { const m = Math.round((ms || 0) / 60000), hh = Math.floor(m / 60); return hh ? `${hh} h ${m % 60} min` : `${m} min`; };

export function installSmart5(ctx) {
  const { S, esc, isPhone, placeAt, anchorPoint, toast, loadAll } = ctx;

  function open(sp, at) {
    document.querySelectorAll('.sm5host').forEach(p => p.remove());
    const st = formFromRules(sp?.rules); let preset = null, pick = null, name = sp?.name || '', timer = 0, seq = 0, prev = null;
    const phone = isPhone(), title = sp ? 'Edit smart playlist' : 'New smart playlist';
    const host = document.createElement('div'); host.classList.add('sm5host');
    host.setAttribute('role', 'dialog'); host.setAttribute('aria-label', title);
    const head = '<div class="pm-pn-h"><b>' + esc(title) + '</b><button type="button" class="pm-pn-x" aria-label="Close">✕</button></div>';
    if (phone) { host.className = 'pm-sheet sm5host'; host.innerHTML = '<div class="pm-sheet-bg"></div><div class="glass pm-pop pm-sheet-c sm5"><div class="pm-sheet-grip"></div>' + head + '<div class="sm5-scroll"></div><div class="sm5-foot"></div></div>'; }
    else { host.className = 'glass pm-pop pm-panel sm5 sm5host'; host.innerHTML = head + '<div class="sm5-scroll"></div><div class="sm5-foot"></div>'; }
    document.body.append(host);
    const box = phone ? host.querySelector('.pm-sheet-c') : host;
    const scroll = host.querySelector('.sm5-scroll'), foot = host.querySelector('.sm5-foot');
    const close = () => { clearTimeout(timer); document.removeEventListener('keydown', onEsc, true); host.remove(); document.removeEventListener('pointerdown', outside, true); };
    function outside(e) { if (!host.isConnected) { document.removeEventListener('pointerdown', outside, true); return; } if (!phone && !host.contains(e.target)) close(); }
    if (phone) host.querySelector('.pm-sheet-bg').onclick = close; else setTimeout(() => document.addEventListener('pointerdown', outside, true));
    host.querySelector('.pm-pn-x').onclick = close;
    const onEsc = e => { if (e.key !== 'Escape' || !host.isConnected || e.defaultPrevented) return; e.stopPropagation(); if (pick) { pick = null; paint(); } else close(); };
    document.addEventListener('keydown', onEsc, true);
    const fit = () => { if (phone) return; const a = at || anchorPoint(); placeAt(host, a); };

    // ---- dark Premium picker (button + listbox), never the native <select> popup ----
    const picker = (key, opts, cur, label, cls = '') => {
      const lab = (opts.find(([v]) => String(v) === String(cur)) || opts[0] || ['', ''])[1];
      return '<div class="sm5pk ' + cls + (pick === key ? ' open' : '') + '"><button type="button" class="sm5pkb" data-pk="' + esc(key) + '" aria-haspopup="listbox" aria-expanded="' + (pick === key) + '" aria-label="' + esc(label) + '"><span>' + esc(lab) + '</span>' + CHEV + '</button>' +
        (pick === key ? '<div class="sm5pkm" role="listbox" aria-label="' + esc(label) + '">' + opts.map(([v, l]) => '<div role="option" tabindex="-1" data-pkv="' + esc(String(v)) + '" data-pk="' + esc(key) + '" aria-selected="' + (String(v) === String(cur)) + '"' + (String(v) === String(cur) ? ' class="on"' : '') + '><span>' + esc(l) + '</span>' + (String(v) === String(cur) ? '<i aria-hidden="true">✓</i>' : '') + '</div>').join('') + '</div>' : '') + '</div>';
    };
    const choose = (key, v) => {
      if (key === 'sort') st.sort = v;
      else { const [i, part] = key.split(':').map((x, n) => n ? x : +x); const x = st.items[i]; if (!x) return;
        if (part === 'f') Object.assign(x, newRule(v));
        else if (part === 'o') { const k = valueKind(x.field, x.op); x.op = v; if (valueKind(x.field, v) !== k) { const n = newRule(x.field); x.value = n.value; x.value2 = n.value2; } }
        else if (part === 'v') x.value = v; }
      pick = null; paint(); later();
    };

    function ruleHtml(x, i) {
      const k = valueKind(x.field, x.op), u = unitOf(x.field);
      const inp = (key, attrs = '') => '<input type="text" class="sm5in" data-v="' + i + '" data-k="' + key + '" value="' + esc(x[key] ?? '') + '" aria-label="Value" ' + attrs + '>';
      let val = '';
      if (k === 'none') val = '';
      else if (k === 'stars') val = '<span class="sm5stars" role="radiogroup" aria-label="Stars">' + [1, 2, 3, 4, 5].map(n => '<button type="button" role="radio" aria-checked="' + (n === +x.value) + '" class="' + (n <= +x.value ? 'on' : '') + '" data-star="' + n + '" data-v="' + i + '" aria-label="' + n + (n === 1 ? ' star' : ' stars') + '">★</button>').join('') + '</span>';
      else if (k === 'format') val = picker(i + ':v', FORMATS.map(f => [f, f.toUpperCase()]), x.value || 'flac', 'Format', 'sm5fv');
      else if (k === 'range') val = inp('value', 'inputmode="numeric" placeholder="from"') + '<span class="sm5u">and</span>' + inp('value2', 'inputmode="numeric" placeholder="to"');
      else if (k === 'decade') val = inp('value', 'inputmode="numeric" placeholder="e.g. 1990"');
      else if (k === 'number') val = inp('value', 'inputmode="numeric"');
      else val = inp('value', 'placeholder="' + (x.field === 'length' ? 'm:ss or minutes' : x.field === 'folder' ? 'part of a folder path' : 'type a name') + '"');
      return '<div class="sm5rule" data-i="' + i + '"><div class="sm5rr">' + picker(i + ':f', FIELDS, x.field, 'Field', 'sm5f') + picker(i + ':o', OPS[x.field] || [], x.op, 'Condition', 'sm5o') +
        '<button type="button" class="sm5rm" data-rm="' + i + '" aria-label="Remove rule"' + (st.items.length <= 1 ? ' disabled' : '') + '>✕</button></div>' +
        (val ? '<div class="sm5rv">' + val + (u && k !== 'none' && k !== 'stars' ? '<span class="sm5u">' + esc(u) + '</span>' : '') + '</div>' : '') + '</div>';
    }
    function prevHtml() {
      if (!prev) return '<div class="sm5prev" role="status"><span class="dim">Checking which songs match…</span></div>';
      if (prev.error) return '<div class="sm5prev hint" role="status"><span class="dim">' + esc(prev.error) + '</span></div>';
      const n = prev.count || 0;
      return '<div class="sm5prev" role="status" aria-live="polite"><div class="sm5ph"><b>' + n + ' song' + (n === 1 ? '' : 's') + ' match</b>' + (prev.durationMs ? '<span class="dim">· ' + durText(prev.durationMs) + '</span>' : '') + '<span class="sm5live">Updates as you type</span></div>' +
        (prev.rows || []).slice(0, 4).map(x => '<div class="sm5pi"><span class="t1">' + esc(x.title || '') + '</span><span class="t2">' + esc(x.artist || '') + '</span></div>').join('') +
        (n ? '' : '<div class="dim sm5pf">No songs match yet. Try Any instead of All, or loosen a rule.</div>') + '</div>';
    }
    function paint(focusSel) {
      const top = scroll.scrollTop;
      scroll.innerHTML = '<input type="text" class="sm5in sm5name" maxlength="80" placeholder="Name" aria-label="Smart playlist name" value="' + esc(name) + '">' +
        '<div class="sm5lab">Start from a preset</div><div class="sm5presets" role="group" aria-label="Presets">' + PRESETS.map(p => '<button type="button" class="sm5chip' + (p.name === preset ? ' on' : '') + '" aria-pressed="' + (p.name === preset) + '" data-preset="' + esc(p.name) + '">' + esc(p.name) + '</button>').join('') + '</div>' +
        '<div class="sm5match"><span>Songs must match</span><div class="sm5seg" role="radiogroup" aria-label="Match all or any rule">' + [['all', 'All'], ['any', 'Any']].map(([v, l]) => '<button type="button" role="radio" aria-checked="' + (st.match === v) + '" class="' + (st.match === v ? 'on' : '') + '" data-match="' + v + '">' + l + '</button>').join('') + '</div><span class="dim">of these rules</span></div>' +
        '<div class="sm5rules">' + st.items.map(ruleHtml).join('') + '</div>' +
        '<button type="button" class="sm5add" data-add>＋ Add rule</button>' +
        '<div class="sm5lab">Limit and order</div><div class="sm5limit"><button type="button" class="sm5chk' + (st.limited ? ' on' : '') + '" role="checkbox" aria-checked="' + st.limited + '" data-lim><i aria-hidden="true">' + (st.limited ? '✓' : '') + '</i>Limit to</button>' +
        '<input type="text" class="sm5in sm5n" inputmode="numeric" value="' + esc(String(st.limit)) + '" aria-label="Limit" data-limn' + (st.limited ? '' : ' disabled') + '><span>songs, picked by</span>' +
        picker('sort', SORTS, st.sort || 'random', 'Pick songs by', 'sm5sort' + (st.limited ? '' : ' off')) + '</div>' + prevHtml();
      foot.innerHTML = (phone ? '<span class="sm5fc" role="status">' + (prev && !prev.error ? '<b>' + (prev.count || 0) + '</b> song' + (prev.count === 1 ? '' : 's') + ' match' : '') + '</span>' : '') + '<button type="button" class="sm5btn" data-cancel>Cancel</button><button type="button" class="sm5btn pri" data-save>Save</button>';
      scroll.scrollTop = top;
      if (pick) { const m = scroll.querySelector('.sm5pkm'); if (m) { (m.querySelector('.on') || m.firstElementChild)?.focus({ preventScroll: true }); placeMenu(m); } }
      if (focusSel) { const el = scroll.querySelector(focusSel); el?.focus({ preventScroll: true }); }
      fit();
    }
    // keep an open picker list inside the sheet / panel
    function placeMenu(m) { m.classList.remove('up'); const hr = host.getBoundingClientRect(), mr = m.getBoundingClientRect(); if (mr.bottom > hr.bottom - 8 && mr.top - mr.height - 40 > hr.top) m.classList.add('up'); }

    const later = (ms = 250) => { clearTimeout(timer); timer = setTimeout(preview, ms); };
    async function preview() {
      const my = ++seq; let p;
      try { p = await api('/smart/preview', { method: 'POST', body: { rules: rulesFromForm(st) } }); } catch (e) { p = { error: e.message }; }
      if (my !== seq || !host.isConnected) return;
      prev = p; const old = scroll.querySelector('.sm5prev'); if (old) old.outerHTML = prevHtml(); fit(); const fc = foot.querySelector('.sm5fc'); if (fc) fc.innerHTML = prev && !prev.error ? '<b>' + (prev.count || 0) + '</b> song' + (prev.count === 1 ? '' : 's') + ' match' : '';
    }
    async function save() {
      const b = foot.querySelector('[data-save]'); if (b) b.disabled = true;
      try { await api(sp ? '/smart/' + sp.id : '/smart', { method: sp ? 'PUT' : 'POST', body: { name, rules: rulesFromForm(st) } }); toast('Smart playlist saved'); window.dispatchEvent(new CustomEvent('wavwiz:playlists')); close(); loadAll?.(); }
      catch (e) { toast(e.message, true); if (b) b.disabled = false; }
    }

    host.addEventListener('input', e => {
      const t = e.target;
      if (t.classList.contains('sm5name')) { name = t.value; return; }
      if (t.hasAttribute('data-limn')) { st.limit = t.value; later(); return; }
      if (t.hasAttribute('data-v')) { const x = st.items[+t.dataset.v]; if (x) { x[t.dataset.k] = t.value; later(); } }
    });
    host.addEventListener('click', e => {
      const t = e.target;
      const opt = t.closest('[data-pkv]'); if (opt) { choose(opt.dataset.pk, opt.dataset.pkv); return; }
      const pb = t.closest('[data-pk]'); if (pb) { if (pb.closest('.sm5pk.off')) return; pick = pick === pb.dataset.pk ? null : pb.dataset.pk; paint(); return; }
      if (pick && !t.closest('.sm5pkm')) { pick = null; paint(); }
      const c = t.closest('button'); if (!c || !host.contains(c)) return;
      if (c.hasAttribute('data-cancel')) return close();
      if (c.hasAttribute('data-save')) return save();
      if (c.dataset.preset) { const p = PRESETS.find(x => x.name === c.dataset.preset); if (!p) return; if (!name.trim() || PRESETS.some(x => x.name === name.trim())) name = p.name; Object.assign(st, formFromRules(p.rules)); preset = p.name; paint(); return later(0); }
      if (c.dataset.match) { st.match = c.dataset.match; paint(); return later(); }
      if (c.hasAttribute('data-add')) { st.items.push(newRule('genre')); paint('[data-i="' + (st.items.length - 1) + '"] .sm5rv input'); return later(); }
      if (c.hasAttribute('data-rm')) { st.items.splice(+c.dataset.rm, 1); paint(); return later(); }
      if (c.hasAttribute('data-lim')) { st.limited = !st.limited; paint(); return later(); }
      if (c.hasAttribute('data-star')) { const x = st.items[+c.dataset.v]; if (x) { x.value = String(+c.dataset.star === +x.value ? '' : c.dataset.star); paint(); later(); } }
    });
    host.addEventListener('keydown', e => {
      if (e.key === 'Enter' && e.target.classList?.contains('sm5name')) { e.preventDefault(); save(); }
      const o = e.target.closest?.('[role=option]');
      if (o && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); choose(o.dataset.pk, o.dataset.pkv); }
      if (o && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); (e.key === 'ArrowDown' ? o.nextElementSibling : o.previousElementSibling)?.focus(); }
    });
    paint();
    preview();
    if (!phone) setTimeout(() => scroll.querySelector('.sm5name')?.focus({ preventScroll: true }), 0);
    return { el: host, close };
  }
  return { open };
}
