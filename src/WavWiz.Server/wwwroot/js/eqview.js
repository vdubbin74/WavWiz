// 0.2.1 F12: the main area of the Sound (EQ) dialog in four looks (0.8.1: + Analog dials) - LED bars (default), Studio faders, Spectrum curve - plus the faint live
// spectrum glow and the response-curve overlay. Used by the dialog (interactive) and by the Settings > Appearance preview (static example).
// Every band is a real slider for keyboard / screen readers: Up/Down 0.5 dB, PageUp/PageDown 3 dB, Home/End ±12 dB, Left/Right next band;
// drag up/down or scroll the wheel to set the gain. Only the look differs - all four drive the same 10-band DSP (Analog dials: drag up/down relative to the press, double-click = 0 dB).
import { h } from './util.js';
import { reduceMotion } from './reducemotion.js';   // 0.8.3: in-app Reduce motion instead of the raw Windows media query
import { EQ_BANDS, EQ_LABELS, dbToFrac, fracToDb, keyStep, fmtDb, logX, colX, snapDb, approxResponse, wheelGain, dialDb, dialAngle } from './eqstyle.js';
import { iconSvg } from './icons.js';
import { magnitudes, smooth, eqBandLevels, eqBandsFromMags, EQ_HZ } from './vizmath.js';

const SVGNS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}) => { const e = document.createElementNS(SVGNS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
const SEGS = 24, LEDS = 34;   // 0.3.6 K11: LEDS = segments of each live level bar
const TITLES = { led: ['10-BAND EQ', '±12 dB · 0.5 dB steps · drag a cap'], faders: ['GRAPHIC EQ', '10 bands · ±12 dB · 0.5 dB steps'], curve: ['SPECTRUM', '20 Hz to 20 kHz · ±12 dB · drag a node'], dials: ['10-BAND EQ', '±12 dB · drag a dial up or down'] };
const hzText = i => (EQ_BANDS[i] >= 1000 ? EQ_LABELS[i] : EQ_LABELS[i] + ' Hz');
const valCls = v => (v > 0 ? 'pos' : v < 0 ? 'neg' : 'zero');
/** 0.3.6 K11: LED bar colors per theme (CSS --led-lo / --led-mid / --led-hi, set in theme.js derive()); parsed once per look. */
const hexRgb = c => { c = String(c || '').trim(); const m = /^#([0-9a-f]{6})$/i.exec(c); if (m) { const n = parseInt(m[1], 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; } const r = /rgba?\((\d+)[ ,]+(\d+)[ ,]+(\d+)/.exec(c); return r ? [+r[1], +r[2], +r[3]] : [61, 220, 132]; };
const satBoost = (c, k = 1.15) => { const m = (c[0] + c[1] + c[2]) / 3; return c.map(v => Math.max(0, Math.min(255, Math.round(m + (v - m) * k)))); };   // F108: punch theme mid/hi
const ledRamp = (lo, mid, hi, u) => { const [a, b, t] = u < 0.62 ? [lo, mid, u / 0.62] : [mid, hi, (u - 0.62) / 0.38]; return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(',')})`; };

export function eqArea({ style = 'led', gains = new Array(10).fill(0), glow = 50, interactive = true, locked = false, onChange = () => {}, onSelect = () => {} } = {}) {
  let isLocked = !!locked;
  let g = gains.slice(), sel = -1, glowLvl = glow, untap = null, meter = new Float64Array(10), peaks = new Float64Array(10), peakAt = new Float64Array(10), ledKey = '', ramp = null;
  // 0.8.2 Analog dials: the tick ring around each dial is a live level meter (reuses the per-band meter below; no new audio path).
  const rings = [], RN = 27, RSWEEP = 270;   // 27 ticks, 10 deg apart, 7:30 -> 4:30 clockwise; just the live level, no peak-hold tick
  let rl = new Float64Array(10), rT = 0, rCol = null, rColAt = -1e9, ringMq = null;
  const leds = [], mkLed = i => { const c = h('canvas', { class: 'eqled', 'aria-hidden': 'true', 'data-led': i }); leds.push(c); return c; };
  const xOf = style === 'curve' ? hz => logX(hz) : hz => colX(hz);
  const flatChip = h('span', { class: 'eqa-flat', hidden: true, title: 'All bands at 0 dB' }, 'Flat');   // F107
  const live = h('span', { class: 'eqa-live', hidden: true }, h('i', { 'aria-hidden': 'true' }), 'Live music');
  // 0.2.3 U9: small padlock shown on the area while Lock EQ is on
  const lockMark = h('span', { class: 'eqa-lock', title: 'Lock EQ is on - uncheck it to change the EQ', hidden: true }); lockMark.innerHTML = iconSvg('lock');
  const head = h('div', { class: 'eqa-h' }, h('b', null, TITLES[style][0]), h('span', { class: 'small dim' }, TITLES[style][1]), h('span', { class: 'grow' }), flatChip, live, lockMark);
  const grid = h('div', { class: 'eqa-grid', 'aria-hidden': 'true' }, [12, 6, 0, -6, -12].map(db => h('i', { class: db === 0 ? 'zero' : '', style: `top:${dbToFrac(db) * 100}%` })));
  const scale = h('div', { class: 'eqa-scale', 'aria-hidden': 'true' }, [12, 6, 0, -6, -12].map(db => h('span', { style: `top:${dbToFrac(db) * 100}%` }, db === 0 ? '0 dB' : (db > 0 ? '+' : '') + db)));
  const curve = svg('svg', { class: 'eqa-curve', viewBox: '0 0 1000 1000', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
  const under = svg('path', { class: 'eqa-under' }), path = svg('path', { class: 'eqa-line', 'vector-effect': 'non-scaling-stroke' }); curve.append(under, path);   // F107: soft under-fill to 0 dB
  const tip = h('div', { class: 'eqa-tip', hidden: true, role: 'status', 'aria-live': 'polite' });
  const field = h('div', { class: 'eqa-field' }, grid);
  const bandEls = [];

  // --- the 10 bands -------------------------------------------------------------------------------------------------
  const sliderAttrs = i => ({ role: 'slider', tabindex: interactive ? 0 : -1, 'aria-label': `${hzText(i)} band`, 'aria-valuemin': -12, 'aria-valuemax': 12, 'data-band': i });
  if (style === 'curve') {
    const vgrid = h('div', { class: 'eqa-vgrid', 'aria-hidden': 'true' }, [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000].map(f => h('i', { style: `left:${logX(f) * 100}%` }, h('span', null, f >= 1000 ? f / 1000 + 'k' : String(f)))));
    field.append(vgrid, curve);
    EQ_BANDS.forEach((hz, i) => { const led = mkLed(i); led.style.left = logX(hz) * 100 + '%'; field.append(led); });
    EQ_BANDS.forEach((hz, i) => { const n = h('div', { class: 'eqn', ...sliderAttrs(i), style: `left:${logX(hz) * 100}%` }, String(i + 1)); bandEls.push(n); field.append(n); });
  } else if (style === 'dials') {
    // 0.8.1 render 3: Analog dials - one rotary dial per band, ±135° sweep. The ring fills right in the accent for a boost and left in the
    // second accent for a cut (theme colors). A small response graph sits under the dials. Drag up/down (relative), wheel, keys; double-click = 0 dB.
    const dials = h('div', { class: 'eqa-dials' });
    EQ_BANDS.forEach((hz, i) => {
      const ring = svg('svg', { class: 'eqd-ring', viewBox: '0 0 100 100', 'aria-hidden': 'true' });
      for (let k = 0; k <= 10; k++) { const a = (-135 + k * 27) * Math.PI / 180, r2 = k === 5 ? 49.5 : 48; ring.append(svg('line', { class: k === 5 ? 'z' : '', x1: (50 + 44 * Math.sin(a)).toFixed(2), y1: (50 - 44 * Math.cos(a)).toFixed(2), x2: (50 + r2 * Math.sin(a)).toFixed(2), y2: (50 - r2 * Math.cos(a)).toFixed(2) })); }
      ring.append(svg('path', { class: 'eqd-arc' }), svg('circle', { class: 'eqd-tipdot', r: 2.6, cx: 50, cy: 10 }));
      const lk = h('span', { class: 'eqd-lock', 'aria-hidden': 'true' }); lk.innerHTML = iconSvg('lock');
      const rc = h('canvas', { class: 'eqd-leds', 'aria-hidden': 'true', 'data-ring': i }); rings.push(rc);   // pointer-events:none in CSS
      const knob = h('div', { class: 'eqd-knob', 'aria-hidden': 'true' }, ring, rc, h('span', { class: 'eqd-body' }, h('i', { class: 'eqd-ptr' }), h('b', { class: 'eqd-cap' })), lk);
      const col = h('div', { class: 'eqd', ...sliderAttrs(i) }, knob, h('span', { class: 'eqd-hz', title: hzText(i) }, EQ_LABELS[i]), h('span', { class: 'eqd-val' }));
      bandEls.push(col); dials.append(col);
    });
    EQ_BANDS.forEach((hz, i) => field.append(h('i', { class: 'eqd-dot', 'aria-hidden': 'true', style: `left:${colX(hz) * 100}%` })));
    field.append(curve);
    field._dials = dials;
  } else {
    const cols = h('div', { class: 'eqa-cols' });
    EQ_BANDS.forEach((hz, i) => {
      const val = h('span', { class: 'eqb-val' }), hzl = h('span', { class: 'eqb-hz', title: hzText(i) }, EQ_LABELS[i], hz < 1000 ? h('span', { class: 'eqb-hzu' }, ' Hz') : null);   // 0.4.3 #3: the ' Hz' unit drops out when the graph is narrow
      let col;
      if (style === 'led') {
        const segs = h('div', { class: 'eqb-segs', 'aria-hidden': 'true' }, Array.from({ length: SEGS }, () => h('i')));
        col = h('div', { class: 'eqb', ...sliderAttrs(i) }, val, segs, mkLed(i), h('span', { class: 'eqb-cap', 'aria-hidden': 'true' }), hzl);
      } else {
        const ticks = h('div', { class: 'eqb-ticks', 'aria-hidden': 'true' }, Array.from({ length: 9 }, (_, k) => h('i', { style: `top:${k * 12.5}%` })));
        col = h('div', { class: 'eqb', ...sliderAttrs(i) }, val, ticks, h('span', { class: 'eqb-slot', 'aria-hidden': 'true' }), h('span', { class: 'eqb-fill', 'aria-hidden': 'true' }), mkLed(i), h('span', { class: 'eqb-knob', 'aria-hidden': 'true' }), hzl);
      }
      bandEls.push(col); cols.append(col);
    });
    field.append(cols, curve);
  }
  field.append(tip);
  const chips = style === 'curve' ? h('div', { class: 'eqchips' }, EQ_BANDS.map((_, i) => h('button', { type: 'button', class: 'eqchip', tabindex: interactive ? 0 : -1, 'data-band': i, onclick: () => { select(i); bandEls[i].focus(); } }, h('b', null, String(i + 1)), h('span', null, EQ_LABELS[i]), h('span', { class: 'v' })))) : null;
  const plot = style === 'dials' ? h('div', { class: 'eqa-plot' }, field._dials, h('div', { class: 'eqa-resp' }, h('span', { class: 'eqa-resp-h', 'aria-hidden': 'true' }, h('b', null, 'RESPONSE'), h('span', null, '+12 / 0 / −12 dB')), field)) : h('div', { class: 'eqa-plot' }, scale, field);
  const el = h('div', { class: 'eqarea', 'data-eqstyle': style }, head, plot, chips);
  if (!interactive) el.setAttribute('inert', '');

  function paintBand(i) {
    const v = g[i], b = bandEls[i], y = dbToFrac(v) * 100, z = dbToFrac(0) * 100;
    b.setAttribute('aria-valuenow', String(v)); b.setAttribute('aria-valuetext', `${fmtDb(v)} dB at ${hzText(i)}`);
    b.classList.toggle('sel', i === sel);
    if (style === 'dials') {
      const a = dialAngle(v), r = a * Math.PI / 180, ex = (50 + 40 * Math.sin(r)).toFixed(2), ey = (50 - 40 * Math.cos(r)).toFixed(2);
      b.style.setProperty('--a', a + 'deg'); b.dataset.dir = valCls(v);
      b.querySelector('.eqd-arc').setAttribute('d', Math.abs(a) < 0.5 ? '' : `M50 10A40 40 0 0 ${a > 0 ? 1 : 0} ${ex} ${ey}`);
      const td = b.querySelector('.eqd-tipdot'); td.setAttribute('cx', ex); td.setAttribute('cy', ey);
      const val = b.querySelector('.eqd-val'); val.textContent = fmtDb(v); val.className = 'eqd-val ' + valCls(v);
      const dot = field.querySelectorAll('.eqd-dot')[i]; if (dot) dot.style.top = y + '%';
    } else if (style === 'curve') {
      b.style.top = y + '%';
      const c = chips.children[i]; c.classList.toggle('on', i === sel); const vs = c.querySelector('.v'); vs.textContent = fmtDb(v); vs.className = 'v ' + valCls(v);
    } else {
      const val = b.querySelector('.eqb-val'); val.textContent = fmtDb(v); val.className = 'eqb-val ' + valCls(v);
      b.style.setProperty('--y', y + '%'); b.style.setProperty('--z', z + '%');
      if (style === 'led') {
        const segs = b.querySelector('.eqb-segs').children;
        for (let k = 0; k < SEGS; k++) { const top = 12 - k, bot = top - 1, lit = v > 0 ? bot >= 0 && top <= v + 0.25 : v < 0 ? top <= 0 && bot >= v - 0.25 : false; segs[k].className = lit ? (v > 0 ? 'lit up' : 'lit dn') : ''; }
      } else {
        const f = b.querySelector('.eqb-fill'); f.style.top = Math.min(y, z) + '%'; f.style.height = Math.abs(y - z) + '%';
      }
    }
  }
  function paintTip() {
    if (sel < 0) { tip.hidden = true; return; }
    tip.hidden = false; tip.textContent = `${hzText(sel)} · ${fmtDb(g[sel])} dB`;
    const x = style === 'curve' ? logX(EQ_BANDS[sel]) : (sel + 0.5) / 10;
    tip.style.left = `clamp(60px, ${x * 100}%, calc(100% - 60px))`; tip.style.top = dbToFrac(g[sel]) * 100 + '%';
  }
  // F107: flat state = quiet chip + thin 0-line; any moved band drops it
  function paintFlat() { const flat = g.every(v => Math.abs(v) < 0.05); flatChip.hidden = !flat; el.classList.toggle('isflat', flat); }
  function setGains(n) { g = n.map(snapDb); g.forEach((_, i) => paintBand(i)); paintTip(); paintFlat(); setResponse(null); }
  // F107 A: redraw the local approxResponse right away so the line follows the drag; the server /dsp/response replaces it when it lands
  function set(i, db, fire = true) { db = snapDb(db); if (db === g[i]) return; g[i] = db; paintBand(i); paintTip(); paintFlat(); setResponse(null); if (fire) onChange(i, db); }
  function select(i) { const was = sel; sel = i; if (was >= 0) paintBand(was); if (i >= 0) paintBand(i); paintTip(); onSelect(i); }
  function setResponse(r) {
    if (!r?.hz?.length) r = approxResponse(g);
    // draw the EQ's shape: the server curve includes the automatic pre-gain (a flat level drop) - add it back so the line meets the bands
    const pg = Number(r.preGainDb) || 0;
    let d = ''; r.hz.forEach((hz, k) => { const x = xOf(hz); if (style !== 'curve' && (x < 0 || x > 1)) return; d += (d ? 'L' : 'M') + (Math.max(0, Math.min(1, x)) * 1000).toFixed(1) + ' ' + (dbToFrac(r.db[k] - pg) * 1000).toFixed(1); });
    path.setAttribute('d', d);
    const z0 = (dbToFrac(0) * 1000).toFixed(1), m = d.match(/^M([\d.]+)/), e = d.match(/L?([\d.]+) [\d.]+$/);
    under.setAttribute('d', d && m && e ? `M${m[1]} ${z0}L${d.slice(1)}L${e[1]} ${z0}Z` : '');
  }

  // --- interaction --------------------------------------------------------------------------------------------------
  if (interactive) bandEls.forEach((b, i) => {
    const at = ev => { const r = field.getBoundingClientRect(); return fracToDb((ev.clientY - r.top) / r.height); };
    // 0.8.1 dials: relative drag (0.15 dB per pixel up/down from where the press started); a press alone changes nothing
    b.addEventListener('pointerdown', ev => { if (isLocked) return; ev.preventDefault(); b.focus({ preventScroll: true }); select(i); b.setPointerCapture?.(ev.pointerId); b._drag = true; b._y0 = ev.clientY; b._g0 = g[i]; if (style !== 'dials') set(i, at(ev)); el.classList.add('dragging'); });
    b.addEventListener('pointermove', ev => { if (b._drag) set(i, style === 'dials' ? dialDb(b._g0, b._y0 - ev.clientY) : at(ev)); });
    if (style === 'dials') b.addEventListener('dblclick', ev => { if (isLocked) return; ev.preventDefault(); set(i, 0); });
    const end = () => { b._drag = false; el.classList.remove('dragging'); };
    b.addEventListener('pointerup', end); b.addEventListener('pointercancel', end);
    // wheel fine-adjusts by default; with Lock EQ on it is left alone, so the page scrolls instead (U9)
    b.addEventListener('wheel', ev => { const v = wheelGain(isLocked, g[i], ev.deltaY); if (v == null) return; ev.preventDefault(); select(i); set(i, v); }, { passive: false });
    b.addEventListener('focus', () => select(i));
    b.addEventListener('blur', () => { if (sel === i && !b._drag) { sel = -1; paintBand(i); paintTip(); } });
    b.addEventListener('keydown', ev => {
      if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') { ev.preventDefault(); const n = bandEls[Math.max(0, Math.min(9, i + (ev.key === 'ArrowRight' ? 1 : -1)))]; n.focus(); return; }
      if (isLocked) return;
      const v = keyStep(ev.key, g[i]); if (v == null) return; ev.preventDefault(); set(i, v);
    });
  });

  // --- live LED bars (0.3.6 K11) ------------------------------------------------------------------------------------
  // Permanent vertical LED bars (34 segments) on every band slider. Each bar shows the REAL level of its own band (centered on the slider label),
  // with a peak-hold dot that falls slowly and a soft glow (the look's Glow setting). The spectrum glow behind the EQ is gone.
  function colors() {
    const cs = getComputedStyle(el), lo = cs.getPropertyValue('--led-lo'), mid = cs.getPropertyValue('--led-mid'), hi = cs.getPropertyValue('--led-hi'), key = lo + mid + hi;
    if (key !== ledKey || !ramp) { ledKey = key; const L = hexRgb(lo), M = satBoost(hexRgb(mid)), H = satBoost(hexRgb(hi), 1.2); ramp = Array.from({ length: LEDS }, (_, k) => ledRamp(L, M, H, k / (LEDS - 1))); }
    return ramp;
  }
  function drawGlow() { paintMeters(); }   // kept for the callers that redraw after a resize / glow change: it repaints the bars now
  function paintMeters() {
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1), cols = colors(), glowK = glowLvl / 100;
    leds.forEach((c, i) => {
      const w = c.clientWidth, hh = c.clientHeight; if (!w || !hh) return;
      if (c.width !== Math.round(w * dpr) || c.height !== Math.round(hh * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(hh * dpr); }
      const x = c.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, hh);
      const gap = Math.max(1, hh / 260), segH = (hh - (LEDS - 1) * gap) / LEDS, lit = Math.round(meter[i] * LEDS), pk = peaks[i] > 0.02 ? Math.min(LEDS - 1, Math.max(0, Math.round(peaks[i] * LEDS) - 1)) : -1, inset = Math.max(0, w * 0.12);
      for (let k = 0; k < LEDS; k++) {
        const y = hh - (k + 1) * segH - k * gap, on = k < lit; x.fillStyle = cols[k]; x.globalAlpha = on ? 1 : 0.1;
        if (on && glowK > 0) { x.shadowColor = cols[k]; x.shadowBlur = 7 * glowK; } else x.shadowBlur = 0;
        x.fillRect(inset, y, w - 2 * inset, Math.max(1, segH));
      }
      x.shadowBlur = 0;
      if (pk >= 0) { const y = hh - (pk + 1) * segH - pk * gap + segH / 2; x.globalAlpha = 1; x.fillStyle = '#fff'; if (glowK > 0) { x.shadowColor = '#fff'; x.shadowBlur = 8 * glowK; } x.beginPath(); x.arc(w / 2, y, Math.max(2.2, Math.min(w * 0.22, 4)), 0, Math.PI * 2); x.fill(); x.shadowBlur = 0; }
      x.globalAlpha = 1;
    });
    if (rings.length) paintRings();
  }
  // --- Analog dials: live tick rings -------------------------------------------------------------------------------
  // Animated only when the page is not a TV and the user has not asked for reduced motion; then the static 11 ticks give way to 27 live ticks
  // (lit clockwise from the minimum in proportion to the band's level, accent colored, brighter + glowing toward the top).
  const ringsOn = () => style === 'dials' && !globalThis.document?.documentElement.classList.contains('tv') && !reduceMotion();   // TV: still off; Windows 'Animation effects' off no longer freezes the ticks
  function syncRingMode() { el.classList.toggle('eqr-on', ringsOn()); }
  const mixW = (c, t) => c.map(v => Math.round(v + (255 - v) * t));
  function ringColors(now) {
    if (!rCol || now - rColAt > 600) { rColAt = now; const cs = getComputedStyle(el); const bg = hexRgb(cs.getPropertyValue('--bg') || '#14171a'); rCol = { a: hexRgb(cs.getPropertyValue('--accent')), hl: hexRgb(cs.getPropertyValue('--hl') || '#e8c87a'), light: (bg[0] * 299 + bg[1] * 587 + bg[2] * 114) / 1000 > 140 }; }   // light themes: no white-hot top
    return rCol;
  }
  function paintRings() {
    if (!el.classList.contains('eqr-on') || globalThis.document?.hidden) return;
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1), now = performance.now(), { a, hl, light } = ringColors(now), noblur = globalThis.document.documentElement.classList.contains('noblur'), glowK = noblur ? 0 : glowLvl / 100;
    rings.forEach((c, i) => {
      const w = c.clientWidth, hh = c.clientHeight; if (!w || !hh) return;
      if (c.width !== Math.round(w * dpr) || c.height !== Math.round(hh * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(hh * dpr); }
      const x = c.getContext('2d'), u = w / 118;   // the canvas is 118 units wide: the dial's 100-unit box plus room for the glow
      x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, hh); x.translate(w / 2, hh / 2); x.lineCap = 'round';
      const tick = (k, r1, r2, lw, rgb, alpha, glow) => {
        const t = (-RSWEEP / 2 + k * RSWEEP / (RN - 1)) * Math.PI / 180, sn = Math.sin(t), cn = -Math.cos(t);
        x.strokeStyle = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`; x.globalAlpha = alpha; x.lineWidth = lw * u;
        if (glow > 0) { x.shadowColor = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`; x.shadowBlur = glow * u; } else x.shadowBlur = 0;
        x.beginPath(); x.moveTo(sn * r1 * u, cn * r1 * u); x.lineTo(sn * r2 * u, cn * r2 * u); x.stroke();
      };
      const pos = rl[i] * RN;
      for (let k = 0; k < RN; k++) {
        const f = Math.max(0, Math.min(1, pos - k)), top = k / (RN - 1), z = k === (RN - 1) / 2;
        if (f <= 0) { tick(k, z ? 43.5 : 45, z ? 51 : 50, z ? 2.8 : 2.2, z ? mixW(hl, 0.35) : hl, z ? 0.85 : 0.3, 0); continue; }
        const rgb = light ? a : mixW(a, Math.max(0, top - 0.45) * 1.5);   // the top ~45% fades toward white-hot
        tick(k, z ? 43.5 : 45, z ? 51 : 50, z ? 2.8 : 2.4, rgb, 0.45 + 0.55 * f, glowK > 0 ? (3 + 7 * top) * glowK * f : 0);
      }
      x.shadowBlur = 0; x.globalAlpha = 1;
    });
  }
  /** Smooth attack / release for the rings (on top of the shared meter smoothing). */
  function stepRings(now) {
    const dt = Math.max(0.005, Math.min(0.1, rT ? (now - rT) / 1000 : 0.033)); rT = now;
    const ka = 1 - Math.exp(-dt / 0.03), kr = 1 - Math.exp(-dt / 0.1);
    for (let i = 0; i < 10; i++) { const t = meter[i]; rl[i] += (t - rl[i]) * (t > rl[i] ? ka : kr); }
  }
  const tmp10 = new Float64Array(10);
  function onFrame(win, audible, bandBytes) {
    live.hidden = !audible;
    if (win && bandBytes) smooth(meter, eqBandLevels(bandBytes, tmp10));                    // the server's real 8192-point octave bands
    else if (win) smooth(meter, eqBandsFromMags(magnitudes(win), tmp10));                    // older server: browser FFT, same band centers
    else smooth(meter, tmp10.fill(0));
    const now = performance.now();
    for (let i = 0; i < 10; i++) { if (meter[i] >= peaks[i]) { peaks[i] = meter[i]; peakAt[i] = now; } else if (now - peakAt[i] > 700) peaks[i] = Math.max(meter[i], peaks[i] - 0.012); }
    if (rings.length) stepRings(now);
    paintMeters();
  }
  /** A still example spectrum (Appearance preview, or before the first live frame). */
  function exampleSpectrum() { for (let i = 0; i < 10; i++) { meter[i] = Math.max(0.1, 0.8 - i * 0.06 + (i % 3) * 0.05); peaks[i] = Math.min(1, meter[i] + 0.1); rl[i] = meter[i]; } }
  function setGlow(v) { glowLvl = v; drawGlow(); }
  /** U9: Lock EQ - bands ignore wheel / drag / click / keys and look slightly dimmed with a small lock. */
  function setLocked(v) {
    isLocked = !!v; el.classList.toggle('locked', isLocked); lockMark.hidden = true; if (isLocked) el.title = 'EQ locked'; else el.removeAttribute('title');   // 0.3.2 F19: no dimming, no mark on the EQ itself
    bandEls.forEach(b => { if (isLocked) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled'); if (isLocked && b._drag) { b._drag = false; el.classList.remove('dragging'); } });
  }
  function startLive(tap) { if (untap || !tap) return; syncRingMode(); untap = tap(onFrame); }
  function stopLive() { untap?.(); untap = null; }   // 0.3.1 B15: off-screen previews stop listening
  function destroy() { untap?.(); untap = null; ro?.disconnect(); ringMq?.removeEventListener?.('change', syncRingMode); ringMq = null; }
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => paintMeters()) : null; ro?.observe(field);
  // 0.5.1 fix: also watch each LED canvas + the EQ root; paintMeters() skips a 0-size canvas, so a canvas that
  // only gets its height later (large EQ window / DPI change) never repainted when only the field was watched.
  if (ro) { leds.forEach(c => ro.observe(c)); rings.forEach(c => ro.observe(c)); ro.observe(el); }
  if (rings.length) { syncRingMode(); try { ringMq = globalThis.matchMedia('(prefers-reduced-motion: reduce)'); ringMq.addEventListener?.('change', syncRingMode); globalThis.addEventListener?.('wavwiz:reducemotion', syncRingMode); } catch { ringMq = null; } }
  // 0.8.3 (Trevor: the dial tick LEDs went dark for a while, then came back by themselves together with the CD / record art). With the live rings on, the
  // static ticks are hidden, so a ring canvas that was never painted (no spectrum frame yet, 0-size when built, a hidden / occluded window that skipped
  // painting) showed nothing. Paint the rings once now and again whenever the page comes back (visibility / focus / pageshow / resume) or is resized.
  if (rings.length) {
    const repaint = () => { try { syncRingMode(); paintMeters(); } catch { /* torn down */ } };
    requestAnimationFrame(repaint);
    const doc = globalThis.document;
    doc?.addEventListener?.('visibilitychange', () => { if (!doc.hidden) repaint(); });
    globalThis.addEventListener?.('focus', repaint); globalThis.addEventListener?.('pageshow', repaint); doc?.addEventListener?.('resume', repaint);
    globalThis.addEventListener?.('wavwiz:reducemotion', repaint);
  }
  setGains(g); if (interactive) setLocked(isLocked);
  if (!interactive) { exampleSpectrum(); paintMeters(); requestAnimationFrame(paintMeters); }
  return { el, setGains, setResponse, setGlow, setLocked, get locked() { return isLocked; }, select, startLive, stopLive, destroy, exampleSpectrum: () => { exampleSpectrum(); drawGlow(); paintMeters(); }, get gains() { return g.slice(); } };
}

/** 0.2.3 U9: the "Lock EQ" checkbox (padlock icon + label), used in the Sound (EQ) dialog header and on the Appearance > EQ preview. */
export function eqLockBox(checked, onToggle) {
  const i = h('input', { type: 'checkbox', checked: !!checked, 'data-eqlock': '1', onchange: ev => onToggle(ev.target.checked) });
  const ic = h('span', { class: 'eqlock-ic', 'aria-hidden': 'true' }); ic.innerHTML = iconSvg('lock');
  const el = h('label', { class: 'eqlockbox', title: 'Lock EQ: the sliders ignore the mouse wheel, dragging and clicks, so scrolling never changes the sound' }, i, ic, h('span', null, 'Lock EQ'));
  return { el, input: i, set: v => { i.checked = !!v; } };
}
