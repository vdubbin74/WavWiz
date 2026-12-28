// WavWiz Premium r5 Library tools on the classic engines (same APIs, same behavior), re-housed in Premium:
//  - ⋯ tools menu → full Library tool pages: CD ripper (rip.js ripView), Tag & cover fix (tags.js tagsView), Tidy up (cleanup.js cleanupView),
//    Library health (health.js healthView). Each view element is built once and re-mounted after every Premium re-render, so jobs and scroll survive.
//  - Tag editor (tagedit.js openTagEditor) and Smart playlist editor (smartpl.js openSmartEditor) open as anchored popovers on desktop
//    and bottom sheets on phones (the tag editor's classic <dialog> is shown in place by dlg5.js, never as a modal).
//  - Dec 26 2026: on the phone, Tag & cover fix / Tidy up / Library health use the redesigned plain-words pages (tidyphone5.js).
//  - Dec 26 2026 (Trevor): desktop gets the same redesigned pages, laid out in columns for a wide window. The CD ripper tab stays on desktop.
// Renders: library-cd-ripper, library-tag-cover-fix, library-tidy-up, library-library-health, tag-cover-editor, smart-playlist-editor.
import { ripView } from '../js/rip.js';
import { tagsView } from '../js/tags.js';
import { cleanupView } from '../js/cleanup.js';
import { healthView } from '../js/health.js';
import { openTagEditor } from '../js/tagedit.js';
import { installSmart5 } from './smart5.js';   // HWMP-112: Premium sheet / panel, no <dialog>
import { installTidyPhone5 } from './tidyphone5.js';
export function installTools5(ctx) {
  const { S, esc, I, render, isPhone, loadAll } = ctx;
  const TOOLS = { rip: ['CD ripper', 'Rip a disc into the library: matching album, tracks, format and jobs.', ripView], tags: ['Tag & cover fix', 'Scan for missing tags and covers, approve each change, undo any time.', tagsView], tidy: ['Tidy up', 'Missing tags, spelling merges and undo.', cleanupView], health: ['Library health', 'Duplicates, unreadable files, missing tags or art, hidden songs, CSV export.', healthView] };
  const PHONE_SUB = { tags: 'Fill in missing song info and covers.', tidy: 'Fix artist names that are spelled differently.', health: 'Check your library for problems.' };
  const cache = {};
  const phone = () => document.documentElement.classList.contains('handset');
  const tp = installTidyPhone5({ S, render, loadAll });
  const phoneTool = k => phone() && (k === 'tags' || k === 'tidy' || k === 'health');
  const madeTool = k => k === 'tags' || k === 'tidy' || k === 'health';   // redesigned pages on phone and desktop
  function page() {
    if (S.libTool === 'rip' && phone()) S.libTool = 'tidy';
    const t = TOOLS[S.libTool]; if (!t) return '';
    const ph = phone(), made = madeTool(S.libTool), finding = made && tp.isFind() && (S.libTool === 'tags' || S.libTool === 'tidy');
    // Dec 27 2026 (Trevor): "‹ Library" is the same plain-text back link as "‹ Queues" on the Queue page, on its own line above the header (phone and desktop).
    const back = '<span class="back-lnk qd5-back" role="button" tabindex="0" data-t5="back">‹ Library</span>';
    const title = finding ? 'Edit tags yourself' : t[0], sub = finding ? 'Find a song, then change its tags.' : (made && PHONE_SUB[S.libTool]) || t[1];
    const seg = finding ? '' : '<div class="seg t5seg' + (ph ? ' t5fit' : '') + '">' + Object.entries(TOOLS).filter(([k]) => k !== 'rip' || (S.status?.ripAllowed !== false && !ph)).map(([k, v]) => '<span' + (k === S.libTool ? ' class="on"' : '') + ' data-t5="open" data-v="' + k + '">' + v[0] + '</span>').join('') + '</div>';
    return '<div class="t5' + (made ? ' t5tm' : '') + (made && !ph ? ' t5tmdesk' : '') + '"><div class="t5backrow">' + back + '</div><div class="t5h"><div class="grow"><div class="eyebrow">Library tools</div><h1>' + title + '</h1><p class="dim">' + sub + '</p></div>' +
      seg + '</div>' +
      '<div class="' + (made ? 't5body t5tmbody' : 'glass t5body') + '" id="pmtool"></div></div>';
  }
  function mount(root) {
    const host = root.querySelector('#pmtool'); if (!host) return; const k = S.libTool, t = TOOLS[k]; if (!t) return;
    if (madeTool(k)) {
      const v = tp.view(k); if (!v) return; const key = (phone() ? 'p:' : 'd:') + (tp.isFind() && k !== 'health' ? 'find' : k);
      const el = cache[key] = v.el;
      if (el.parentNode !== host) host.replaceChildren(el);   // built once; each page reloads itself when it is opened
      return;
    }
    let el = cache[k]; if (!el) { try { const v = t[2](S); el = cache[k] = v instanceof Node ? v : v.el; v.reload?.(); } catch (e) { host.textContent = 'Could not open ' + t[0] + ': ' + e.message; return; } }
    if (el.parentNode !== host) host.append(el);
  }
  // Dec 27 2026 (Trevor): opening a Library tool switched the Library to Music, so "‹ Library" came back to Music instead of the
  // Playlists / Radio / Inputs tab he was on. Remember the tab (and the scroll position) before that switch, and put them back on "‹ Library".
  let libReturn = null;
  const shown = e => { for (let n = e; n && n.nodeType === 1; n = n.parentElement) { if (n.style && n.style.display === 'none') return false; } return true; };
  function libScrollers() {
    const out = [...document.querySelectorAll('main.main, .pg')].filter(e => shown(e) && /(auto|scroll)/.test(getComputedStyle(e).overflowY));
    return out;
  }
  function rememberLibrary() {
    libReturn = { tab: S.libTab || 'music', pill: S.libPill, win: [scrollX, scrollY],
      els: libScrollers().map(e => [e, e.scrollTop]), tops: libScrollers().map(e => e.scrollTop) };
  }
  function restoreLibrary() {
    const r = libReturn; libReturn = null; if (!r) return;
    S.libTab = r.tab; if (r.pill !== undefined) S.libPill = r.pill;
    render();
    const put = () => {
      r.els.forEach(([e, top]) => { if (e.isConnected && shown(e)) e.scrollTop = top; });
      // a rebuilt page (other tabs are not kept parked like Music) gets the saved positions by matching scroll containers in order
      const now = libScrollers();
      if (r.tops.some(t => t > 0) && !now.some(e => e.scrollTop > 0)) now.forEach((e, i) => { if (r.tops[i]) e.scrollTop = r.tops[i]; });
      if (r.win[1] || r.win[0]) scrollTo(r.win[0], r.win[1]);
    };
    put(); requestAnimationFrame(() => { put(); requestAnimationFrame(put); }); setTimeout(put, 120);
  }
  function open(k) { if (k === 'rip' && phone()) k = 'tidy'; if (!S.libTool) rememberLibrary(); tp.switched(); S.libTool = k; S.libTab = 'music'; render(); }   // Dec 14 2026 (Trevor): no CD ripper on the phone
  function act(el) { const k = el.dataset.t5; if (k === 'back') { if (tp.back()) return; S.libTool = ''; if (libReturn) return restoreLibrary(); return render(); } if (k === 'open') return open(el.dataset.v); }
  const smart5 = installSmart5(ctx);
  async function tagEditor(ids, at, title) { await openTagEditor(S, ids, { title, onSaved: () => loadAll() }); }   // dlg5.js houses the dialog as a panel / sheet
  function smartEditor(sp, at) { smart5.open(sp || null, at); }
  return { page, mount, open, act, tagEditor, smartEditor };
}
