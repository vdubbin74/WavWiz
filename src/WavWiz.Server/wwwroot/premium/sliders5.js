
// HWMP-157 (Trevor, Dec 23 2026): "Any slider that needs a fine tune should also have + and -" / "Throughout the entire app" /
// "Use the same +- ones that are in the speaker page so they all match".
// Every settings slider (native <input type=range> volume / alarm / scene / Jukebox sliders and the custom .track sliders for tone,
// delay, calibration, settings and appearance) gets the compact round - / + buttons of the phone Speaker cards (button.spg-step),
// on phone and desktop, always visible. Each tap steps the slider by its own small unit through the same path as dragging it
// (input/change events for native ranges) or pressing its arrow key (custom tracks, which already step on the arrow keys).
// Not added: media seek / progress bars, the microphone level meter, EQ knobs (dials with their own drag / wheel), and sliders that
// already have step buttons (phone Speaker card volume, Scenes rows, Delay - / +).
const FT_TRACKS = '.track[data-z5r],.track[data-s5r],.track[data-l5r],.track[data-i5r],.track[data-c5r]:not(.c5mtr),[data-act="gvol"],[data-act="svol"],[data-act="master"],[data-act="gcap"],[data-act="dcap"],[data-act="qvol"]:not(input)';
const FT_SEL = 'input[type=range],' + FT_TRACKS;
const FT_VOLTRACK = '[data-act="gvol"],[data-act="svol"],[data-act="master"],[data-act="gcap"],[data-act="dcap"],[data-act="qvol"]:not(input)';

function ftPaint(el) {
  if (!(el instanceof HTMLInputElement) || el.type !== 'range' || el.classList.contains('npcolor-range')) return;
  const min = el.min === '' ? 0 : +el.min, max = el.max === '' ? 100 : +el.max, v = +el.value || 0;
  const p = max > min ? Math.max(0, Math.min(100, (v - min) / (max - min) * 100)) : 0;
  const s = p.toFixed(2) + '%'; if (el.style.getPropertyValue('--wp') !== s) el.style.setProperty('--wp', s);
}
function ftPaintAll(root) {
  const scope = root && root.querySelectorAll ? root : document;
  scope.querySelectorAll('input[type=range]').forEach(ftPaint);
  if (scope.matches?.('input[type=range]')) ftPaint(scope);
}
// keep the filled part in step with the value: drags / keys fire input; code that sets .value directly is caught by the observer below
document.addEventListener('input', e => { if (e.target instanceof HTMLInputElement) ftPaint(e.target); }, true);
document.addEventListener('change', e => { if (e.target instanceof HTMLInputElement) ftPaint(e.target); }, true);

function ftSkip(el) {
  if (el.matches('input.npcolor-range')) return true;
  if (el.closest('.mp, .jb5look, .mini')) return false;
  if (el.matches('input') && el.closest('.pspk-vol, .spg-pvol')?.querySelector(':scope > .spg-step')) return true;   // phone Speaker card already has them
  if (el.closest('.sc5r')?.querySelector('.sc5pm')) return true;                                             // Scenes rows already have - / +
  if (el.dataset?.z5r === 'delay') { const card = el.closest('.card, .z5sheet, .r5') || el.parentElement?.parentElement; if (card?.querySelector('[data-z5="dminus"]')) return true; }   // Delay already has - / +
  return false;
}
function ftBtn(dir, el) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'spg-step ft-step'; b.dataset.spgstep = String(dir); b.dataset.stop = '1'; b.tabIndex = -1;
  const what = (el.getAttribute('aria-label') || 'slider').replace(/\s+/g, ' ').trim();
  b.setAttribute('aria-label', (dir < 0 ? 'Decrease ' : 'Increase ') + what);
  b.title = (dir < 0 ? 'Decrease ' : 'Increase ') + what;
  b.textContent = dir < 0 ? '\u2212' : '+';
  return b;
}
function ftTargetOf(btn) {
  const w = btn.closest('.ft-wrap'); if (!w) return null;
  return [...w.children].find(c => !c.classList.contains('ft-step')) || null;
}
function ftDecorate(root) {
  const scope = root && root.querySelectorAll ? root : document;
  const list = [...scope.querySelectorAll(FT_SEL)];
  if (scope.matches?.(FT_SEL)) list.push(scope);
  for (const el of list) {
    if (!el.parentNode || el.closest('.ft-wrap')) continue;
    if (ftSkip(el)) continue;
    // desktop hover wrapper (.sl-ft) around volume sliders: put the buttons inside it, the hover .sl-pm buttons are hidden by CSS
    const host = el.parentElement?.classList?.contains('vcap-wrap') ? el.parentElement : el;
    const outer = host.parentElement?.classList?.contains('sl-ft') ? host.parentElement : host;
    const w = document.createElement('span'); w.className = 'ft-wrap';
    outer.parentNode.insertBefore(w, outer); w.append(ftBtn(-1, el), outer, ftBtn(1, el));
  }
}
function ftKey(el, key) { el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); }
function ftStep(btn) {
  const dir = +btn.dataset.spgstep || 1;
  let t = ftTargetOf(btn); if (!t) return;
  if (t.classList.contains('sl-ft') || t.classList.contains('vcap-wrap')) t = t.querySelector('input[type=range]') || t.querySelector(FT_TRACKS) || t;
  if (t.matches('input[type=range]')) { if (t.disabled) return; nudgeRangeRef?.(t, dir, 1); ftPaint(t); return; }
  if (t.getAttribute('aria-disabled') === 'true' || t.closest('.l5glass.off')) return;
  if (t.matches(FT_VOLTRACK) && nudgeTrackRef) { nudgeTrackRef(t.matches('.track') ? t : (t.querySelector('.track') ? t : t), dir); return; }
  ftKey(t, dir < 0 ? 'ArrowLeft' : 'ArrowRight');
}
let nudgeTrackRef = null, nudgeRangeRef = null;
// HWMP-104 (Trevor, Dec 20 2026): every slider / bar gets a vibrant theme-colored hover glow and mouse-wheel fine-tuning on desktop,
// and volume sliders get compact - / + fine-tune buttons that stay hidden (space reserved, so nothing moves) until the control is hovered
// or for ~2.5 s after it was adjusted by drag, wheel or the buttons.
// The buttons are added by script around each volume slider, so every render path (pages, popovers, sheets) gets them without template changes.

const RANGE_VOL = 'input[type=range][data-act="spkvol"],input[type=range][data-act="qvol"]';
const TRACK_VOL = '[data-act="gvol"],[data-act="svol"],[data-act="master"]';
const VOL = RANGE_VOL + ',' + TRACK_VOL;
// custom (div) sliders that already step with the arrow keys: the wheel sends them the same arrow key
const KEY_SLIDERS = '[data-s5r],[data-l5r],[data-i5r],[data-c5r]:not(.c5mtr)';
const SHOW_MS = 2500;

export function installSliders5({ nudgeTrack, seekBy } = {}) {
  nudgeTrackRef = nudgeTrack;
  nudgeRangeRef = nudgeRange;
  const fine = () => matchMedia('(hover: hover) and (pointer: fine)').matches;
  const recent = new Map();   // slider key -> time until which the - / + buttons stay visible after an adjustment
  const keyOf = el => el.matches('input')
    ? 'r:' + el.dataset.act + ':' + (el.dataset.did ?? el.dataset.zid ?? el.dataset.qid ?? '')
    : 't:' + el.dataset.act + ':' + (el.dataset.id ?? '');
  const wrapOf = el => el.closest?.('.sl-ft') || null;

  function markAdjusted(el) {
    const w = el && wrapOf(el); if (!w) return;
    const until = performance.now() + SHOW_MS; recent.set(w.dataset.slk, until);
    w.classList.add('sl-show');
    clearTimeout(w.__slT);
    w.__slT = setTimeout(() => { if (performance.now() >= (recent.get(w.dataset.slk) || 0) - 5) w.classList.remove('sl-show'); }, SHOW_MS + 20);
  }

  function button(dir) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'sl-pm'; b.dataset.slpm = String(dir); b.tabIndex = -1;
    b.setAttribute('aria-label', dir < 0 ? 'Volume down 1%' : 'Volume up 1%');
    b.title = dir < 0 ? 'Volume −1%' : 'Volume +1%';
    b.textContent = dir < 0 ? '\u2212' : '+';
    return b;
  }

  function decorate(root) {
    if (!fine()) return;
    const scope = root && root.querySelectorAll ? root : document;
    const list = [...scope.querySelectorAll(VOL)];
    if (scope.matches?.(VOL)) list.push(scope);
    for (const el of list) {
      if (wrapOf(el) || !el.parentNode) continue;
      const target = el.parentElement?.classList?.contains('vcap-wrap') ? el.parentElement : el;
      const w = document.createElement('span'); w.className = 'sl-ft'; w.dataset.slk = keyOf(el);
      target.parentNode.insertBefore(w, target); w.append(button(-1), target, button(1));
      const until = recent.get(w.dataset.slk); if (until && performance.now() < until) { w.classList.add('sl-show'); clearTimeout(w.__slT); w.__slT = setTimeout(() => w.classList.remove('sl-show'), until - performance.now() + 20); }
    }
  }
  let queued = false;
  const soon = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; decorate(document); ftDecorate(document); ftPaintAll(document); }); };
  ftDecorate(document); ftPaintAll(document);
  // .value set from script does not fire input events and does not change attributes: poll cheaply on a timer as well
  setInterval(() => ftPaintAll(document), 400);
  decorate(document);
  // Dec 25 2026 (Trevor: volume sliders flash on the phone Devices page): paint the fill of ranges a redraw adds or whose style it rewrites
  // right away, in the observer (before the browser paints), instead of waiting for the animation frame below. Buttons are still added on that frame.
  new MutationObserver(ms => {
    for (const m of ms) {
      if (m.type === 'attributes') { if (m.target instanceof HTMLInputElement) ftPaint(m.target); continue; }
      for (const n of m.addedNodes) if (n.nodeType === 1) ftPaintAll(n);
    }
    soon();
  }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] });

  // - / + buttons: nudge by 1%, through the same handlers as dragging
  document.addEventListener('pointerdown', e => { if (e.target.closest?.('.sl-pm')) { e.stopPropagation(); } }, true);
  // HWMP-139: phone Speaker card - / + buttons (queues5 phoneStepBtnHtml), 1% per tap through the same path as the slider
  document.addEventListener('pointerdown', e => { if (e.target.closest?.('.spg-step')) e.stopPropagation(); }, true);
  document.addEventListener('click', e => {
    const sb = e.target.closest?.('.spg-step'); if (!sb) return;
    e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
    if (sb.classList.contains('ft-step')) { ftStep(sb); return; }   // HWMP-157: fine-tune buttons added beside other settings sliders
    const row = sb.closest('.pspk-vol, .spg-pvol'), el = row && row.querySelector('input[type=range][data-act="spkvol"]'); if (!el) return;
    nudgeRange(el, +sb.dataset.spgstep || 1, 1);
  }, true);
  document.addEventListener('click', e => {
    const b = e.target.closest?.('.sl-pm'); if (!b) return;
    e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
    const w = b.closest('.sl-ft'), el = w && w.querySelector(VOL); if (!el) return;
    const dir = +b.dataset.slpm || 1;
    if (el.matches('input')) nudgeRange(el, dir, 1); else nudgeTrack?.(el, dir);
    markAdjusted(el);
  }, true);

  function nudgeRange(el, dir, stepMul) {
    if (el.disabled) return;
    const min = el.min === '' ? 0 : +el.min, rawMax = el.max === '' ? 100 : +el.max, max = el.dataset.cap != null ? Math.min(rawMax, +el.dataset.cap) : rawMax;
    const st = el.step && el.step !== 'any' ? +el.step : 1;
    const step = el.matches('.pm-rng') ? 1 : st;
    let next = (+el.value || 0) + dir * step * (stepMul || 1);
    next = Math.max(min, Math.min(max, Math.round(next / st) * st));
    if (String(next) === el.value) return;
    el.value = String(next);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    clearTimeout(el.__slc);
    el.__slc = setTimeout(() => el.dispatchEvent(new Event('change', { bubbles: true })), 140);
  }

  // mouse wheel over a slider (desktop): one step per notch; small trackpad deltas add up to one step
  let acc = 0, accEl = null, accAt = 0;
  document.addEventListener('wheel', ev => {
    if (!fine() || ev.ctrlKey) return;
    const t = ev.target; if (!t?.closest) return;
    const w = t.closest('.sl-ft');
    const rng = t.closest('input[type=range]');
    const trk = t.closest(TRACK_VOL + ',[data-act="gcap"],[data-act="dcap"]');
    const seek = t.closest('.track[data-act="seek"]');
    const keys = t.closest(KEY_SLIDERS);
    const el = rng || trk || seek || keys || (w && w.querySelector(VOL));
    if (!el) return;
    if (el.matches?.('input.pm-rng.spk-wheel') || el.matches?.('[data-z5r]') || el.hasAttribute?.('data-v')) return;   // these already fine-tune on the wheel
    if (el.disabled || el.getAttribute?.('aria-disabled') === 'true' || el.closest('.l5glass.off')) return;
    ev.preventDefault();
    const d = Math.abs(ev.deltaX) > Math.abs(ev.deltaY) ? -ev.deltaX : -ev.deltaY;   // wheel up / right = louder / later
    const now = performance.now();
    if (accEl !== el || now - accAt > 400) acc = 0;
    accEl = el; accAt = now; acc += d * (ev.deltaMode === 1 ? 33 : ev.deltaMode === 2 ? 300 : 1);
    if (Math.abs(acc) < 30) return;
    const dir = acc > 0 ? 1 : -1; acc = 0;
    if (el.matches('input[type=range]')) nudgeRange(el, dir, el.matches('.pm-rng') ? 2 : 1);
    else if (el.matches(TRACK_VOL + ',[data-act="gcap"],[data-act="dcap"]')) nudgeTrack?.(el, dir * 2, true);
    else if (seek) seekBy?.(seek, dir);
    else if (keys) keys.dispatchEvent(new KeyboardEvent('keydown', { key: dir > 0 ? 'ArrowRight' : 'ArrowLeft', bubbles: true, cancelable: true }));
    const v = el.closest?.(VOL) || (w && el); if (v) markAdjusted(v.matches?.(VOL) ? v : el);
  }, { passive: false });

  // after a drag / tap on a volume slider, keep its - / + buttons visible for a moment
  document.addEventListener('pointerup', e => { const el = e.target.closest?.(VOL) || e.target.closest?.('.sl-ft')?.querySelector(VOL); if (el) markAdjusted(el); }, true);
  document.addEventListener('input', e => { const el = e.target.closest?.(RANGE_VOL); if (el) markAdjusted(el); }, true);
}
