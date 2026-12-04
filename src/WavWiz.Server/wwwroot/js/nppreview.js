// 0.2.1 F9: live preview of the Now Playing control panel inside Settings > Appearance (desktop and phone).
// It clones the real panel (same markup, same CSS = same rendering code), drops in example track info, applies the picked style and
// effects plus the current theme colors, and scales it down to fit the card. Updates instantly on each pick. Never interactive.
import { h } from './util.js';
import { iconSvg } from './icons.js';
import { NP_SEEKS, NP_BUTTONS, NP_ARTS, loadNpPrefs, npVars, waveBars, eqBars, applyNpClasses, normNpPrefs } from './npstyle.js';
import { npPanelTemplate } from './now.js';
import { reidRecords, setRecordText } from './npart.js';   // t2730u: the Record label in the preview
import { loadTheme, PRESETS } from './theme.js';

export const PREVIEW_SAMPLE = Object.freeze({ title: 'Glass Harbor', artist: 'Lumen', elapsed: '0:14', remain: '-3:06', total: '3:20', frac: 0.07, track: 'TRACK 03' });
const W = 760;      // the panel is laid out at a typical desktop width, then scaled to the card

export function fillSample(panel, p = loadNpPrefs(), { keepSong = false } = {}) {
  const S0 = PREVIEW_SAMPLE, q = sel => panel.querySelectorAll(sel), set = (sel, t) => q(sel).forEach(e => { e.textContent = t; });
  panel.removeAttribute('id'); q('[id]').forEach(e => e.removeAttribute('id'));
  panel.classList.remove('collapsed'); panel.classList.add('playing', 'npprev-panel');
  applyNpClasses(panel, p);   // F95
  for (const [k, v] of Object.entries(npVars(p))) panel.style.setProperty(k, v);
  reidRecords(panel);   // t2730u: ids were just stripped - the curved name needs its own arc path
  if (keepSong) { panel.style.setProperty('--npprev', '1'); return panel; }   // 0.3.1 B14: the clone already shows the playing song
  set('.np-tabletitles .t1', S0.title); set('.np-tabletitles .t2', S0.artist); set('.np-ctlnow', '');
  set('.np-elv,.pn-pel,.pn-cval', S0.elapsed); set('.np-rev,.pn-lrev', S0.remain); set('.pn-pdur', S0.total); set('.pn-trk', S0.track);
  set('.volpct', '60%'); q('input[type=range]').forEach(r => { r.value = 60; r.disabled = false; });
  q('.prog .fill,.pn-ledfill').forEach(e => { e.style.width = S0.frac * 100 + '%'; }); q('.prog .knob').forEach(e => { e.style.left = S0.frac * 100 + '%'; });
  q('.pn-ring .val').forEach(e => { e.style.strokeDashoffset = String(100 - S0.frac * 100); }); panel.style.setProperty('--np-frac', String(S0.frac));   // F96 sleeve
  q('.pn-wclip').forEach(e => { e.style.clipPath = `inset(0 ${100 - S0.frac * 100}% 0 0)`; });
  const eb = eqBars(S0.title); q('.np-tablemeta .pn-eqbars').forEach(b => b.replaceChildren(...eb.map(v => h('i', { style: `height:${Math.round(v * 100)}%` }))));
  const bars = waveBars(S0.title); q('.pn-wbars').forEach(b => b.replaceChildren(...bars.map(v => h('i', { style: `height:${Math.round(v * 100)}%` }))));
  q('.pn-art').forEach(a => a.style.setProperty('--np-cover', 'none')); setRecordText(panel, S0.artist, S0.title);   // t2730u: the sample has no cover -> initials label
  q('.pn-cover,.pn-refl').forEach(c => c.replaceChildren(h('div', { class: 'cover md npprev-art', 'aria-hidden': 'true' }, h('span', null, '♪'))));
  q('.np-heartslot').forEach(s => { const b = h('button', { class: s.classList.contains('np-xheart') ? 'heart tbtn ico' : 'heart', tabindex: -1, 'aria-hidden': 'true' }); if (b.classList.contains('ico')) b.innerHTML = iconSvg('heart'); else b.textContent = '♡'; s.replaceChildren(b); });
  q('.np-volpop').forEach(e => { e.hidden = true; });
  q('.mutedtag,.np-mutedtag').forEach(e => { e.hidden = true; });
  const play = panel.querySelector('.np-tablexport .play'); play?.classList.add('playing');
  return panel;
}

export function npPreview() {
  const stage = h('div', { class: 'npprev-stage' }), label = h('span', { class: 'small dim' });
  const el = h('div', { class: 'npprev pinprev', 'data-preview': 'np', 'aria-label': 'Live preview of the Now Playing panel' },
    h('div', { class: 'npprev-h' }, h('span', { class: 'npprev-live' }, h('i', { 'aria-hidden': 'true' }), 'LIVE PREVIEW'), label, h('span', { class: 'grow' }), h('span', { class: 'npprev-ex' }, 'EXAMPLE DATA')),
    stage, h('div', { class: 'small dim npprev-foot' }, 'Updates as you pick.'));
  let panel = null;
  // scale by the panel's real laid-out width (a style may need more than W), so nothing is ever clipped on the right
  const fit = () => { if (!panel) return; const w = Math.max(W, panel.scrollWidth), s = Math.min(1, (stage.clientWidth || w) / w); panel.style.width = w + 'px'; panel.style.transform = `scale(${s})`; stage.style.height = Math.ceil(panel.offsetHeight * s) + 'px'; };
  function update() {
    const p = loadNpPrefs(), t = loadTheme();
    { const n = normNpPrefs(p); label.textContent = `${NP_SEEKS.find(x => x[0] === n.seek)?.[1]} + ${NP_BUTTONS.find(x => x[0] === n.buttons)?.[1]} + ${NP_ARTS.find(x => x[0] === n.art)?.[1]} · ${PRESETS[t.preset]?.name ?? 'Custom'}`; }
    const tpl = npPanelTemplate();
    if (!tpl) { stage.replaceChildren(h('p', { class: 'small dim' }, 'The preview appears once the player has loaded.')); panel = null; return; }
    panel = fillSample(tpl.cloneNode(true), p);
    panel.querySelectorAll('.vizhost,.viz,canvas.viz,.np-viz').forEach(e => e.remove()); panel.setAttribute('inert', ''); panel.setAttribute('aria-hidden', 'true'); panel.style.width = W + 'px';
    stage.replaceChildren(panel);
    requestAnimationFrame(fit);
  }
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(fit).observe(stage);
  let seen = false;
  const onTheme = () => { if (el.isConnected) { seen = true; update(); } else if (seen) { window.removeEventListener('wavwiz:theme', onTheme); window.removeEventListener('wavwiz:npstyle', onTheme); } };
  window.addEventListener('wavwiz:theme', onTheme); window.addEventListener('wavwiz:npstyle', onTheme);
  update();
  return { el, update };
}

/** 0.3.1 B14: one style as a small live card preview - the real panel cloned with the playing song (example song when nothing plays),
 *  scaled to the card. update() re-clones (called about once a second while the card is on screen). */
/** F95: override = partial prefs ({ seek } / { buttons }) on top of the saved ones; null = the saved mix as-is. */
export function npStyleThumb(override = null, playing = () => false) {
  const stage = h('div', { class: 'npthumb' }); let panel = null;
  // 0.3.3 G2: the panel is laid out at its TRUE in-app width (the live Now Playing panel, else the center column) so buttons, glow and
  // waveform keep their real proportions, then the whole thing is scaled down with transform: scale() to the card; the card clips (overflow hidden).
  const fit = () => { if (!panel) return; const sw = stage.clientWidth || 543, w = trueNpWidth(), s = thumbScale(w, sw); panel.style.width = w + 'px'; panel.style.transform = s < 1 ? `scale(${s})` : ''; stage.style.height = Math.ceil(panel.offsetHeight * s) + 'px'; };
  function update() {
    const tpl = npPanelTemplate(); if (!tpl) { stage.replaceChildren(); panel = null; return; }
    panel = fillSample(tpl.cloneNode(true), { ...loadNpPrefs(), ...(override || {}) }, { keepSong: playing() });
    panel.setAttribute('inert', ''); panel.setAttribute('aria-hidden', 'true'); panel.style.width = W + 'px'; panel.style.transformOrigin = '0 0';
    stage.replaceChildren(panel); requestAnimationFrame(fit);
  }
  update();
  return { el: stage, update };
}

/** 0.3.3 G2: width of the real Now Playing panel in the app (CSS px), else the center popup width, else 760. */
export function trueNpWidth() {
  if (typeof document === 'undefined') return W;
  const live = document.querySelector('.np-ctlpanel:not(.npprev-panel)'); const lw = live?.offsetWidth || 0;
  if (lw > 300) return lw;
  const cw = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--centerw')); return cw > 300 ? Math.round(cw - 24) : W;
}
/** 0.3.3 G2: scale factor for a preview laid out at trueW shown in a cardW-wide card. Never scales up. Pure. */
export const thumbScale = (trueW, cardW) => (trueW > 0 && cardW > 0 ? Math.min(1, cardW / trueW) : 1);

