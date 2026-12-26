// WavWiz Premium r5 Settings › Appearance (renders desktop-settings-appearance(-advanced), phone-settings-appearance(-2,-3), -advanced(-2,-3)).
// Everything here is per device (localStorage pm.look). Applied now: theme colors (--accent / --accent-hi / --teal), Custom colors, display size,
// glass effects + glass transparency, reduce motion, flat sliders. Themes are accent-only (no re-skin).
// Dec 13 2026 (Trevor): Now Playing styling is NOT part of the theme any more (track bar / buttons / art shape / color intensity removed, and
// purged from stored pm.look). Visualizer + EQ style are hidden until later; their keys (viz, eq, lockEq) stay stored for that.
// Dec 20 2026 (HWMP-113, Trevor): the dead leftover Appearance controls (panel / soft / mini) are gone (their keys are purged from pm.look),
// Glass effects gets a real Glass transparency slider, and Display size no longer leaves a gap or pushes the bottom bar off (see --pm-zoom).
// Dec 20 2026 (Trevor): the classic palettes restored from js/theme.js PRESETS: [key, name, accent, accent2, hl (Indicators / tags), ink (preset text)].
// Daylight's classic ink #14171C is for its light cream background; Premium keeps the dark #14171a background, so Daylight uses its warm cream #EDE9E3 as text.
export const THEMES = [['neon', 'Midnight Neon', '#FF3C00', '#12D6C2', '#FFCB3D', '#E8EDF0'], ['pepe', 'Pepecoin', '#269B4D', '#208241', '#C07A4E', '#FFFFFF'], ['ember', 'Ember', '#FF5A1F', '#FFB347', '#4FC3F7', '#E8EDF0'],
  ['arctic', 'Arctic', '#3BA7FF', '#A8E6FF', '#6EF7B2', '#E8EDF0'], ['violet', 'Violet Pulse', '#A855F7', '#C084FC', '#2EE6D6', '#F5F3FF'], ['mono', 'Monochrome', '#E8EDF0', '#8FB0C4', '#FF4D57', '#E8EDF0'],
  ['day', 'Daylight', '#D8C3A5', '#0B7A6E', '#5B3FD4', '#EDE9E3']/* HWMP-122: tan primary instead of orange (Trevor) */, ['nebula', 'Nebula', '#8B5CF6', '#2DD4BF', '#F472B6', '#EDE9FE'], ['crimson', 'Crimson Lounge', '#E84A5F', '#D4A574', '#F5E6C8', '#F8EDE8'],
  ['ocean', 'Ocean Abyss', '#2EC4B6', '#3D8BFF', '#FF8A5B', '#E6F1F8']];
// 0.2.1 F20: the classic Pepecoin brand note (js/themes.js pepeNote), shown on Appearance while the Pepecoin theme is picked. Text verbatim.
export const PEPE_LOGO = '/assets/pepecoin/Pepecoin_onDark_RGB.svg';
export const PEPE_TEXT = 'Colors from the Pepecoin brand guidelines (primary #269B4D, second #208241, highlight #C07A4E on #212121). WavWiz is not affiliated with Pepecoin.';
const DEF = { theme: 'neon', c1: '#FF3C00', c2: '#12D6C2', c3: '#FFCB3D', text: '', size: 'default', viz: 'Graphic EQ', glow: 50, motion: 50, refl: 50, reduce: false, eq: 'led', lockEq: true, slider: 'gradient', glass: 50 };
const NP_GONE = ['bar', 'btn', 'art', 'intensity', 'panel', 'soft', 'mini'];  // removed Now Playing style options + dead Appearance leftovers; dropped from any older saved pm.look
// Glass transparency 0-100 (default 50 = the look before the slider existed)
export const glassT = L => { const v = Number(L?.glass); return Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : DEF.glass; };
// HWMP-154 (Trevor, Dec 23 2026): separate glass transparency per group, plus theme tint for popups / slide-ups.
// Stored in the same per-device pm.look as the old single `glass` slider. A group that was never set follows the old `glass`
// value, so a device that had moved the old slider keeps that setting in every group.
export const GLASS_GROUPS = [['glassPop', 'Popup window glass', 'Menus, popovers, panels and dropdown lists that open over the page.'],
  ['glassNp', 'Now Playing glass', 'Bottom Now Playing bar on PC; mini player and tab bar on the phone.'],
  ['glassSheet', 'Slide-up glass', 'Phone slide-up sheets.'],
  ['glassOther', 'Other glass', 'Library header, cards, scene tiles, zone detail cards.']];
const pct = (v, d) => { const n = Number(v); return v === undefined || v === null || v === '' || !Number.isFinite(n) ? d : Math.max(0, Math.min(100, n)); };
export const glassGroupT = (L, k) => pct(L?.[k], glassT(L));
export const glassTintOn = L => L?.glassTint === true;
export const glassTintAmt = L => pct(L?.glassTintAmt, 30);
let glassMenuOpen = false;   // the hidden glass menu under the Glass effects toggle; collapsed by default, not saved
// Dec 15 2026: Text color presets (the third color option; '' = the built-in text color) and auto-contrast helpers.
export const TEXT_PRESETS = [['', 'Default'], ['#ffffff', 'White'], ['#f5ead8', 'Warm white'], ['#dff3ff', 'Ice'], ['#d8f5e6', 'Mint'], ['#c9ced3', 'Soft gray'], ['#ffd9a0', 'Amber'], ['#ffd9e0', 'Rose']];
const HEXRE = /^#[0-9a-f]{6}$/i;
const rgbOf = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const relLum = h => { const [r, g, b] = rgbOf(h).map(v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }); return .2126 * r + .7152 * g + .0722 * b; };
export const contrast = (a, b) => { const x = relLum(a), y = relLum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
// text color for something painted with these backgrounds (a button, chip, active pill): dark or white, whichever reads best on ALL of them
export const onColor = (...bgs) => { const ok = bgs.filter(c => HEXRE.test(c || '')); if (!ok.length) return '#ffffff'; const score = t => Math.min(...ok.map(c => contrast(t, c))); return score('#101316') >= score('#ffffff') ? '#101316' : '#ffffff'; };
export const APP_BG = '#14171a';
// the color lightened toward white until it reads on the dark panels (used for TEXT painted in the accent / second color; fills keep the real color)
export const readable = h => { if (!HEXRE.test(h || '')) return h; let [r, g, b] = rgbOf(h), hex = h, n = 0; const f = () => '#' + [r, g, b].map(v => Math.round(v).toString(16).padStart(2, '0')).join(''); while (contrast(hex, '#232930') < 4.6 && n++ < 12) { r += (255 - r) * .14; g += (255 - g) * .14; b += (255 - b) * .14; hex = f(); } return hex; };
export function getLook() {
  try { const s = JSON.parse(localStorage.getItem('pm.look') || '{}');
    if (NP_GONE.some(k => k in s)) { NP_GONE.forEach(k => delete s[k]); localStorage.setItem('pm.look', JSON.stringify(s)); }
    return { ...DEF, ...s }; } catch { return { ...DEF }; } }
export function applyLook(L = getLook()) {
  const H = document.documentElement, [a, b, c] = effColors(L), t = THEMES.find(x => x[0] === L.theme);
  H.style.setProperty('--accent', a); H.style.setProperty('--accent-hi', a); H.style.setProperty('--teal', b);
  H.style.setProperty('--accent2', b);
  // button / active-state text: picked from the accent so it is readable on every theme (dark on light accents, white on dark ones)
  H.style.setProperty('--accent-fg', readable(a)); H.style.setProperty('--teal-fg', readable(b));
  H.style.setProperty('--on-accent', onColor(a)); H.style.setProperty('--on-teal', onColor(b));
  // Dec 20 2026: the third color (classic Highlight) = Indicators / tags. --hl-fg is the readable text copy on dark pills, --on-hl the text on a solid --hl fill.
  H.style.setProperty('--hl', c); H.style.setProperty('--hl-fg', readable(c)); H.style.setProperty('--on-hl', onColor(c));
  // Text color: a picked Text color wins; otherwise the preset's own text color (classic ink); Custom / Default = the built-in text.
  const text = HEXRE.test(L.text || '') ? L.text : L.theme !== 'custom' && t?.[5] || '';
  // Text color: sets the main text variable; muted / secondary text is derived from it at lower opacity so the hierarchy holds
  if (text) { const [r, g, bl] = rgbOf(text); H.style.setProperty('--ink', text); H.style.setProperty('--ink-hi', text); H.style.setProperty('--dim', 'rgba(' + r + ',' + g + ',' + bl + ',.68)'); H.style.setProperty('--dim2', 'rgba(' + r + ',' + g + ',' + bl + ',.46)'); }
  else for (const v of ['--ink', '--ink-hi', '--dim', '--dim2']) H.style.removeProperty(v);   // Dec 14 2026: the generated covers (js/gencover.js) mix var(--accent) and var(--accent2), so they follow the theme
  // Display size zooms <html>; Chromium / WebView2 do not scale vh with zoom, so 100vh boxes stopped short (xs) or ran past the bottom (large).
  // premium.css divides the app shell heights by --pm-zoom so the shell always fills the window edge to edge.
  const zoom = L.size === 'xs' ? 0.88 : L.size === 'large' ? 1.12 : 1;
  H.style.zoom = zoom === 1 ? '' : String(zoom);
  H.style.setProperty('--pm-zoom', String(zoom));
  // Now Playing keeps its own rendered look: clear anything an older build set on <html>
  delete H.dataset.npbar; delete H.dataset.npbtn; delete H.dataset.npart; delete H.dataset.eqstyle; H.style.removeProperty('--np-intensity');
  // Glass transparency: 0 = solid panels, 50 = the original look (factor 1), 100 = most see-through (factor 0.3)
  const gt = glassT(L), gf = gt <= 50 ? 1 + (50 - gt) / 50 * 4 : 1 - (gt - 50) / 50 * 0.7;
  H.style.setProperty('--glass-t', String(gt)); H.style.setProperty('--glass-f', gf.toFixed(3));
  applyGlassGroups(L);
  H.classList.toggle('pm-reduce', !!L.reduce); H.classList.toggle('pm-flat', L.slider === 'flat');
  try { localStorage.setItem('pm.viz', L.viz); } catch { }
  syncThemeColor();
}
// HWMP-112 (iPhone Home Screen app: stuck white status bar): <meta name="theme-color"> follows the dark app background (themes are accent-only,
// the background stays dark), so the status bar area never turns white or accent-orange.
export function syncThemeColor() {
  if (typeof document === 'undefined') return;
  let m = document.querySelector('meta[name="theme-color"]');
  if (!m) { m = document.createElement('meta'); m.setAttribute('name', 'theme-color'); document.head.append(m); }
  const bg = (getComputedStyle(document.documentElement).getPropertyValue('--bg') || '').trim();
  m.setAttribute('content', /^#[0-9a-f]{6}$/i.test(bg) ? bg : APP_BG);
}
export const effColors = L => { const t = THEMES.find(x => x[0] === L.theme); return L.theme === 'custom' ? [L.c1, L.c2, HEXRE.test(L.c3 || '') ? L.c3 : DEF.c3] : [t?.[2] || DEF.c1, t?.[3] || DEF.c2, t?.[4] || DEF.c3]; };
// the text color actually in use (picked Text color, else the preset's text color, else '' = built-in)
export const effText = L => { const t = THEMES.find(x => x[0] === L.theme); return HEXRE.test(L.text || '') ? L.text : L.theme !== 'custom' && t?.[5] || ''; };
// HWMP-154: per-group glass variables read by the HWMP-154 rules at the end of premium.css.
// --g-pop-t / --g-np-t / --g-sheet-t: group slider 0-100. --g-np-dk: dark fill for the phone mini player / tab bar below 50%
// (0 at 50 and above, 1 at 0 = solid). --g-np-wf: white frost strength of the mini player / tab bar above 50% (1 at 50, 0.3 at 100).
// --g-tint / --g-tint2: theme tint strength (0 when tint is off) and 55% of it for the lower end of the tint gradient.
function applyGlassGroups(L = getLook(), over = {}) {
  const H = document.documentElement, v = k => k in over ? over[k] : glassGroupT(L, k);
  const pop = v('glassPop'), np = v('glassNp'), sh = v('glassSheet'), ot = v('glassOther');
  H.style.setProperty('--g-pop-t', String(pop)); H.style.setProperty('--g-np-t', String(np)); H.style.setProperty('--g-sheet-t', String(sh));
  H.style.setProperty('--g-np-a', (np <= 50 ? 1 - np / 100 : 0.5 - (np - 50) / 50 * 0.2).toFixed(3));   // PC bar: 1 at 0%, 0.5 at 50%, 0.3 at 100%
  H.style.setProperty('--g-np-dk', (np < 50 ? (50 - np) / 50 : 0).toFixed(3));
  H.style.setProperty('--g-np-wf', (np <= 50 ? 1 : 1 - (np - 50) / 50 * 0.7).toFixed(3));
  const of = ot <= 50 ? 1 + (50 - ot) / 50 * 4 : 1 - (ot - 50) / 50 * 0.7;   // Other glass keeps the old curve; --glass-f now follows it
  H.style.setProperty('--glass-f', of.toFixed(3)); H.style.setProperty('--g-other-t', String(ot));
  const tint = glassTintOn(L) ? ('glassTintAmt' in over ? over.glassTintAmt : glassTintAmt(L)) : 0;
  H.style.setProperty('--g-tint', tint + '%'); H.style.setProperty('--g-tint2', (tint * 0.55).toFixed(2) + '%');
}
const GLASS_KEYS = ['glassPop', 'glassNp', 'glassSheet', 'glassOther', 'glassTintAmt'];
// live preview while a glass slider is dragged (saved on release by save())
function applyGlassVars(gt, k = 'glass') { applyGlassGroups(getLook(), { [k]: gt }); }
export function installLook5(ctx) {
  const { esc, I, toast, render, isPhone } = ctx;
  const save = p => { const L = { ...getLook(), ...p }; localStorage.setItem('pm.look', JSON.stringify(L)); applyLook(L); render(); };
  const seg = (k, cur, opts) => '<div class="l5seg">' + opts.map(([v, l]) => '<span role="radio" tabindex="0" aria-checked="' + (cur === v) + '"' + (cur === v ? ' class="on"' : '') + ' data-l5="' + k + '" data-v="' + esc(v) + '">' + l + '</span>').join('') + '</div>';
  const rng = (k, v, l, off) => '<div class="row s5lbl"><span>' + l + '</span><div class="s5rng"><div class="track grow" data-l5r="' + k + '" data-min="0" data-max="100" role="slider"' + (off ? ' aria-disabled="true"' : ' tabindex="0"') + ' aria-label="' + l + '" aria-valuenow="' + v + '"><i style="width:' + v + '%"></i><b style="left:' + v + '%"></b></div><b class="s5v">' + v + '%</b></div></div>';
  const sw = (on, k, t, d) => '<div class="tgl"><div class="grow"><b>' + t + '</b>' + (d ? '<small>' + d + '</small>' : '') + '</div><div class="sw' + (on ? ' on' : '') + '" role="switch" tabindex="0" aria-checked="' + !!on + '" data-l5="' + k + '"></div></div>';
  const card = (t, d, b, wide) => '<div class="card s5c' + (wide ? ' s5wide' : '') + '"><h3>' + t + '</h3>' + (d ? '<div class="d">' + d + '</div>' : '') + b + '</div>';
  // crisp 3-stop bar: Accent | Second | Indicators
  const bars = (a, b, c) => 'linear-gradient(90deg,' + a + ' 0 33.34%,' + b + ' 33.34% 66.67%,' + c + ' 66.67% 100%)';
  const pepeNote = () => '<div class="pepe-note"><div class="pepe-logo" role="img" aria-label="Pepecoin"><img src="' + PEPE_LOGO + '" alt="" width="842" height="595" decoding="async"></div><p class="small pepe-text">' + esc(PEPE_TEXT) + '</p></div>';
  function basic() {
    const L = getLook(), glassOn = !document.documentElement.classList.contains('noglass'), ef = effColors(L);
    return card('Theme', '10 presets plus Custom.', '<div class="l5th">' + THEMES.map(([k, n, a, b, c]) => '<div class="l5t' + (L.theme === k ? ' on' : '') + '" role="radio" tabindex="0" aria-checked="' + (L.theme === k) + '" data-l5="theme" data-v="' + k + '"><i style="background:' + bars(a, b, c) + '"></i><span>' + n + '</span></div>').join('') +
        '<div class="l5t' + (L.theme === 'custom' ? ' on' : '') + '" role="radio" tabindex="0" aria-checked="' + (L.theme === 'custom') + '" data-l5="theme" data-v="custom"><i class="cu" style="background:' + bars(L.c1, L.c2, effColors({ ...L, theme: 'custom' })[2]) + '"></i><span>Custom</span></div></div>' +
        '<div class="l5cols3"><div class="row l5cu"><label>Accent <input type="color" data-l5c="c1" value="' + esc(ef[0]) + '"></label><label>Second <input type="color" data-l5c="c2" value="' + esc(ef[1]) + '"></label><label>Indicators <input type="color" data-l5c="c3" value="' + esc(ef[2]) + '" title="Indicator and tag color"></label><label>Text color <input type="color" data-l5c="text" value="' + esc(effText(L) || '#e8edf0') + '"></label></div>' +
          '<div class="l5txt" role="radiogroup" aria-label="Text color presets">' + TEXT_PRESETS.map(([v, n]) => '<span class="l5sw' + ((L.text || '') === v ? ' on' : '') + (v ? '' : ' def') + '" role="radio" tabindex="0" aria-checked="' + ((L.text || '') === v) + '" aria-label="' + n + '" title="' + n + '" data-l5="text" data-v="' + v + '"' + (v ? ' style="background:' + v + '"' : '') + '></span>').join('') +
          '<span class="btn sm" role="button" tabindex="0" data-l5="text" data-v="">Default</span></div>' +
          (effText(L) && contrast(effText(L), APP_BG) < 3 ? '<div class="d l5warn">That text color is hard to read on the dark background. Pick a lighter one.</div>' : '<div class="d">Text color sets the main text; secondary text follows it at lower opacity. Buttons keep readable text automatically.</div>') + (L.theme === 'pepe' ? pepeNote() : '') + '</div>' +
        '<div class="row" style="gap:8px;margin-top:12px"><span class="btn sm" role="button" tabindex="0" data-l5="theme" data-v="custom">' + I('palette', 14) + 'Custom colors…</span><span class="btn sm" role="button" tabindex="0" data-l5="reset">Reset to default</span></div><div class="d">Changes save automatically and apply to this device only.</div>', true) +
      card('Display size', '', seg('size', L.size, [['xs', 'Extra small'], ['default', 'Default'], ['large', 'Large']]) + '<div class="d">Makes the app larger or smaller on this phone or PC only.</div>') +
      card('Glass effects', 'See-through panels. Turn off for a solid look (faster on older PCs and TVs).', glassCard(L, glassOn));
  }
  // HWMP-154: Glass effects toggle + chevron; the group sliders and theme tint sit in a menu hidden under the toggle (collapsed by default).
  function glassCard(L, glassOn) {
    const open = glassOn && glassMenuOpen, tintOn = glassTintOn(L);
    const chev = '<span class="l5gchev' + (glassOn ? '' : ' off') + '" role="button"' + (glassOn ? ' tabindex="0"' : ' aria-disabled="true"') +
      ' aria-expanded="' + open + '" aria-controls="l5gmenu" aria-label="' + (open ? 'Hide' : 'Show') + ' glass settings" title="' + (glassOn ? 'Glass settings' : 'Turn Glass effects on to change the glass settings') + '" data-l5="gmenu">' +
      I(open ? 'up' : 'down', 16) + '</span>';
    const toggle = sw(glassOn, 'glass', 'Glass effects', '').replace(/<\/div>$/, chev + '</div>');
    if (!open) return toggle;
    const grp = (k, t, d) => '<div class="l5ggrp"><b>' + t + '</b><div class="d">' + d + '</div>' + rng(k, glassGroupT(L, k), 'Transparency', false) + '</div>';
    return toggle + '<div class="l5glass l5gmenu" id="l5gmenu">' +
      GLASS_GROUPS.map(([k, t, d]) => grp(k, t, d)).join('') +
      '<div class="l5ggrp">' + sw(tintOn, 'glassTint', 'Tint glass with theme', 'Mix the current theme\'s accent color into popup windows, menus and slide-up sheets.') +
      rng('glassTintAmt', glassTintAmt(L), 'Tint strength', false) + '</div>' +
      '<div class="d l5gnote">50% is the standard look. 0% is solid, 100% is the most see-through.</div></div>';
  }
  function advanced() {
    const L = getLook();
    // Effects + Controls side by side (one column on phone / under 900px). Visualizer + EQ style are hidden until later (keys kept);
    // the Now Playing effect sliders (glow / motion / reflection) went with the Now Playing style options.
    return '<div class="l5cols"><div class="l5col">' +
      card('Effects', '', sw(L.reduce, 'reduce', 'Reduce motion', 'Stops animations, scrolling titles, and the moving wave logo.')) + '</div><div class="l5col">' +
      card('Controls', '', '<div class="tgl"><div class="grow"><b>Slider style</b></div>' + seg('slider', L.slider, [['gradient', 'Gradient'], ['flat', 'Flat']]) + '</div>') + '</div></div>';
  }
  function act(el) {
    const k = el.dataset.l5, v = el.dataset.v, L = getLook();
    if (k === 'gmenu') { if (document.documentElement.classList.contains('noglass')) return; glassMenuOpen = !glassMenuOpen; return render(); }
    if (k === 'glassTint') return save({ glassTint: !glassTintOn(L) });
    if (k === 'glass') { glassMenuOpen = false; const H = document.documentElement; H.classList.toggle('noglass'); localStorage.setItem('pm.noglass', H.classList.contains('noglass') ? '1' : '0'); return render(); }
    if (k === 'reset') { localStorage.removeItem('pm.look'); applyLook(); toast('Appearance reset to default'); return render(); }
    if (['reduce', 'lockEq'].includes(k)) return save({ [k]: !L[k] });
    if (k === 'text' && v && L.theme !== 'custom') { const ef = effColors(L); return save({ text: v, c1: ef[0], c2: ef[1], c3: ef[2], theme: 'custom' }); }
    return save({ [k]: v });
  }
  function syncColorInPlace(root, L) {
    const cu = root.querySelector('.l5t[data-v="custom"]');
    if (cu) {
      if (L.theme === 'custom') {
        root.querySelectorAll('.l5t.on').forEach(x => { if (x !== cu) { x.classList.remove('on'); x.setAttribute('aria-checked', 'false'); } });
        cu.classList.add('on'); cu.setAttribute('aria-checked', 'true');
      }
      const sw = cu.querySelector('i.cu');
      if (sw) sw.style.background = bars(L.c1, L.c2, effColors({ ...L, theme: 'custom' })[2]);
    }
    const warnHost = root.querySelector('.l5cols3 .d');
    if (warnHost) {
      const low = !!(effText(L) && contrast(effText(L), APP_BG) < 3);
      warnHost.classList.toggle('l5warn', low);
      warnHost.textContent = low ? 'That text color is hard to read on the dark background. Pick a lighter one.' : 'Text color sets the main text; secondary text follows it at lower opacity. Buttons keep readable text automatically.';
    }
  }
  function applyColorInput(root, c) {
    const k = c.dataset.l5c, cur = getLook();
    const ef0 = effColors(cur);
    // HWMP-122 (Trevor, Dec 20 2026): "if I change a color on a default then it should go to custom" - any color edit (Accent, Second,
    // Indicators, Text) while a preset is active copies the preset's colors and switches the active theme to Custom.
    const fromPreset = cur.theme !== 'custom' ? { c1: ef0[0], c2: ef0[1], c3: ef0[2] } : {};
    const L = { ...cur, ...fromPreset, [k]: c.value, theme: 'custom' };
    localStorage.setItem('pm.look', JSON.stringify(L));
    applyLook(L);
    syncColorInPlace(root, L);
  }
  function install(root) {
    if (root.__l5Installed) return;
    root.__l5Installed = true;
    root.addEventListener('focusin', ev => { if (ev.target.closest?.('[data-l5c]')) window.__pmColorPicking = true; });
    root.addEventListener('focusout', ev => { if (ev.target.closest?.('[data-l5c]')) { window.__pmColorPicking = false; setTimeout(() => { if (!window.__pmColorPicking) render(); }, 120); } });
    root.addEventListener('input', ev => { const c = ev.target.closest?.('[data-l5c]'); if (c) applyColorInput(root, c); });
    root.addEventListener('change', ev => { const c = ev.target.closest?.('[data-l5c]'); if (c) applyColorInput(root, c); });
    root.addEventListener('pointerdown', ev => { const tr = ev.target.closest('[data-l5r]'); if (!tr || tr.closest('.l5glass.off')) return; ev.preventDefault();
      const val = e => { const r = tr.getBoundingClientRect(); return Math.round(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * 100); };
      const mv = e => { const x = val(e); tr.querySelector('i').style.width = x + '%'; tr.querySelector('b').style.left = x + '%'; const o = tr.parentNode.querySelector('.s5v'); if (o) o.textContent = x + '%';
        if (GLASS_KEYS.includes(tr.dataset.l5r)) applyGlassVars(x, tr.dataset.l5r); };
      const up = e => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); save({ [tr.dataset.l5r]: val(e) }); };
      addEventListener('pointermove', mv); addEventListener('pointerup', up); mv(ev); });
    root.addEventListener('keydown', ev => { const tr = ev.target.closest?.('[data-l5r]'); if (tr && tr.closest('.l5glass.off')) return;
      if (tr) { const d = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5 }[ev.key]; if (!d) return; ev.preventDefault(); save({ [tr.dataset.l5r]: Math.max(0, Math.min(100, +tr.getAttribute('aria-valuenow') + d)) }); document.querySelector('[data-l5r="' + tr.dataset.l5r + '"]')?.focus(); return; }
      const b = ev.target.closest?.('[data-l5]'); if (b && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); b.click(); } });
  }
  return { basic, advanced, act, install };
}
