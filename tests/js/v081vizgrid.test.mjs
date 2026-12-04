// WavWiz 0.8.1 t2737u: EQ style is two per row; Visualizer is eight looks (two full rows of four) - Octave EQ and Phosphor scope were added.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const js = process.env.JS_DIR, imp = n => import(pathToFileURL(`${js}/${n}.js`).href), src = n => readFileSync(join(js, n), 'utf8'), css = readFileSync(join(js, '..', 'app.css'), 'utf8');
globalThis.Element ??= class {};
const memStore = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };

test('grids: EQ style = 2 per row (4 styles, a clean 2 x 2), Visualizer = 4 per row with 8 looks (two full rows)', async () => {
  const G = await imp('pgrid'), vc = await imp('vizcore'), eq = await imp('eqstyle');
  assert.equal(G.GRID_COLS.eq, 2); assert.equal(G.GRID_COLS.viz, 4);
  assert.equal(vc.VIZ_LIST.length % G.GRID_COLS.viz, 0, 'no orphaned looks on the last row');
  assert.equal(vc.VIZ_LIST.length, 8);
  assert.equal(eq.EQ_STYLES.length % G.GRID_COLS.eq, 0, 'no orphaned EQ style on the last row');
  // every desktop / mirror media block uses two EQ columns now, and none still says three
  assert.doesNotMatch(css, /pgrid-eq\{grid-template-columns:repeat\(3/);
  assert.equal((css.match(/pgrid-eq\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)\}/g) || []).length, 2);
  // wide cards on a desktop window / TV, the 16:10 two-up cards stay on a phone-look window
  assert.match(css, /html:not\(\.phonelook\) \.pgrid-eq>\[role=radio\]\{aspect-ratio:auto;max-height:none\}/);
  assert.match(css, /@media \(min-width:1101px\)\{ \.pgrid-eq>\[role=radio\]\{aspect-ratio:auto;max-height:none\}/);
  assert.doesNotMatch(css, /html\.handset[^{]*pgrid-eq/, 'phone-only rules are never keyed to a grid width');
});

test('registry: Octave EQ (second graphic EQ) and Phosphor scope are registered with blurbs, per-look settings and a distinct control set', async () => {
  const vc = await imp('vizcore');
  assert.deepEqual(vc.VIZ_LIST.slice(6), [['oeq', 'Octave EQ'], ['scope', 'Phosphor scope']]);
  for (const k of ['oeq', 'scope']) { assert.ok(vc.VIZ_BLURB[k] && vc.VIZ_BLURB[k].length > 40, k + ' blurb'); assert.ok(vc.FX[k].length >= 4, k + ' own controls'); assert.equal(vc.normEngine(k), k); }
  assert.notDeepEqual(vc.FX.oeq.map(d => d[0]), vc.FX.geq.map(d => d[0]));
  assert.equal(vc.DEFAULT_ENGINE, 'geq'); assert.equal(vc.normEngine('nope'), 'geq');
  // every level is 0-100 % with a 50 % default; choices default to their first-listed choice
  const st = memStore();
  assert.deepEqual(vc.loadSettings('oeq', st).fx, { gain: 50, segs: 50, caps: 50, glow: 50, labels: 'full' });
  assert.deepEqual(vc.loadSettings('scope', st).fx, { height: 50, persist: 50, glow: 50, grid: 50 });
  assert.deepEqual(vc.cleanFx('oeq', { gain: 900, segs: -5, labels: 'bogus' }), { gain: 100, segs: 0, caps: 50, glow: 50, labels: 'full' });
  // 50 % lands on the tuned defaults; 0 / 100 % on the ends
  const at = (k, key, p) => { const d = vc.FX[k].find(x => x[0] === key); return vc.pmap(p, d[2]); };
  assert.equal(at('oeq', 'segs', 50), 16); assert.equal(at('oeq', 'segs', 0), 10); assert.equal(at('oeq', 'segs', 100), 28);
  assert.equal(at('scope', 'persist', 50), 70); assert.ok(at('scope', 'persist', 0) <= 16, '0 % afterglow = crisp'); assert.equal(at('scope', 'height', 50), 1.15); assert.equal(at('scope', 'height', 100), 1.8);
  // settings are saved per look (device)
  vc.saveSettings('oeq', { fx: { labels: 'none', caps: 0 }, colorMode: 'custom', primary: '#112233' }, st); vc.saveSettings('scope', { fx: { persist: 80 } }, st);
  assert.equal(vc.loadSettings('oeq', st).fx.labels, 'none'); assert.equal(vc.loadSettings('oeq', st).colorMode, 'custom'); assert.equal(vc.loadSettings('scope', st).fx.persist, 80);
  assert.equal(vc.loadSettings('scope', st).colorMode, 'theme', 'the other look is untouched');
  const eff = vc.effectiveSettings('oeq', 50, st); assert.equal(eff.fx.labels, 'none'); assert.equal(eff.fx.caps, 0);
  assert.equal(vc.effectiveSettings('scope', 50, memStore()).fx.persist, 70);
});

test('wiring: both looks are Canvas 2D (no WebGL needed), follow the quality tier, show on the picker cards and in every Now Playing view through Viz', () => {
  const v = src('viz.js');
  assert.match(v, /const SCENES_2D = \{ oeq: OctaveEqScene, scope: ScopeScene \};/);
  assert.match(v, /if \(SCENES_2D\[this\.engine\]\) \{ this\.freeTarget\(\); this\.scene = new SCENES_2D\[this\.engine\]\(\{ settings: \{ \.\.\.settings, noGlow: isLight\(this\.tier\) \}, theme, q: this\.q, preview: this\.preview \}\); this\.mode = '2d-native'; return; \}/);
  assert.ok(v.indexOf("SCENES_2D[this.engine]") < v.indexOf('const g = sharedGL()'), 'chosen before any WebGL is created');
  assert.match(src('vizcore.js'), /this\.win = wave && wave\.length >= 1024 \? wave : null;/);
  assert.match(src('vizpage.js'), /VIZ_LIST\.map/);   // the Settings cards (with the blurbs) come from the list
  assert.doesNotMatch(src('vizdeck.js') + src('vizscope.js'), /getContext\('webgl|WebGLRenderingContext|sharedGL/);
});

test('Octave EQ: 64 analyzer bands -> 10 octave columns on the EQ slider frequencies', async () => {
  const d = await imp('vizdeck'), m = await imp('vizmath');
  assert.deepEqual(d.OCT_LABELS, ['31', '62', '125', '250', '500', '1k', '2k', '4k', '8k', '16k']); assert.equal(m.EQ_HZ.length, 10);
  assert.equal(d.OCT_GROUPS.length, 10); for (const g of d.OCT_GROUPS) assert.ok(g.length >= 1);
  const all = d.OCT_GROUPS.flat(); assert.equal(new Set(all).size, all.length, 'no band feeds two columns');
  // a band at a column's own frequency lights that column (and not the far ones)
  const bandNear = hz => { let best = 0; for (let b = 1; b < 64; b++) if (Math.abs(Math.log(d.bandHz(b) / hz)) < Math.abs(Math.log(d.bandHz(best) / hz))) best = b; return best; };
  for (let i = 0; i < 10; i++) { const bands = new Float64Array(64); bands[bandNear(m.EQ_HZ[i])] = 0.9; const lv = d.octaveLevels(bands); assert.ok(lv[i] > 0.5, `column ${i} lit`); assert.ok(lv.every((v, j) => Math.abs(j - i) < 2 || v === 0), `column ${i} stays local`); }
  assert.deepEqual([...d.octaveLevels(new Float64Array(64))], new Array(10).fill(0));
  assert.ok(d.octaveLevels(new Float64Array(64).fill(1)).every(v => Math.abs(v - 1) < 1e-9));
  // dB scale + block quantizer
  assert.equal(d.dbPos(0), 1); assert.equal(d.dbPos(-58), 0); assert.ok(d.dbPos(-6) > d.dbPos(-12));
  assert.deepEqual(d.litBlocks(0.5, 16), { whole: 8, part: 0 }); assert.deepEqual(d.litBlocks(1.4, 10), { whole: 10, part: 0 }); assert.equal(d.litBlocks(-1, 10).whole, 0);
  const lb = d.litBlocks(0.53, 16); assert.equal(lb.whole, 8); assert.ok(lb.part > 0.4 && lb.part < 0.5);
});

// a recording 2D context: counts the drawing calls and the text it writes
const fakeCtx = () => {
  const log = { text: [], fills: 0, strokes: 0, arcs: 0 }, noop = () => {}, grad = { addColorStop: noop };
  const ctx = new Proxy({ log }, {
    get: (t, k) => k in t ? t[k] : k === 'fillText' ? s => log.text.push(s) : k === 'fill' || k === 'fillRect' ? () => { log.fills++; } : k === 'stroke' ? () => { log.strokes++; } : k === 'arc' ? () => { log.arcs++; } :
      (k === 'createLinearGradient' || k === 'createRadialGradient') ? () => grad : noop,
    set: (t, k, v) => { t[k] = v; return true; } });
  return ctx;
};
const feat = (over = {}) => ({ bands: Float64Array.from({ length: 64 }, (_, i) => 0.25 + 0.6 * Math.abs(Math.sin(i / 5))), idle: false, kick: false, punch: 0.2, flash: 0.1, energy: 0.3, gain: 2, win: Uint8Array.from({ length: 1024 }, (_, i) => 128 + 90 * Math.sin(i / 20)), ...over });
const THEME = { accent: '#FF3C00', accent2: '#12D6C2', hot: '#FFB020', hl: '#FFD24A' };

test('Octave EQ scene draws (labels on, off, idle, tiny) with theme or custom colors and never throws', async () => {
  const { OctaveEqScene } = await imp('vizdeck'), vc = await imp('vizcore');
  const base = vc.effectiveSettings('oeq', 50, memStore());
  const run = (settings, f, w = 800, h = 500, preview = false) => { const sc = new OctaveEqScene({ settings, theme: THEME, preview, q: { tier: 'high' } }), ctx = fakeCtx(); for (let i = 0; i < 40; i++) sc.draw2d(ctx, w, h, 16.7, f); return { sc, log: ctx.log }; };
  const a = run(base, feat());
  for (const t of ['31', '62', '125', '250', '500', '1k', '2k', '4k', '8k', '16k', 'Hz', '0 dB', 'OCTAVE EQ']) assert.ok(a.log.text.includes(t), 'label ' + t);
  assert.ok(a.sc.v.some(v => v > 0.2) && a.sc.v.every(v => v >= 0 && v <= 1)); assert.ok(a.sc.cap.some((c, i) => c >= a.sc.v[i]));
  const freqOnly = run({ ...base, fx: { ...base.fx, labels: 'freq' } }, feat()); assert.ok(freqOnly.log.text.includes('1k') && !freqOnly.log.text.includes('0 dB'));
  const none = run({ ...base, fx: { ...base.fx, labels: 'none' } }, feat()); assert.deepEqual(none.log.text, []);
  const idle = run(base, feat({ idle: true, win: null })); assert.ok(idle.sc.v.every(v => v < 0.25), 'idle is calm');
  const tiny = run(base, feat(), 260, 160, true); assert.ok(!tiny.log.text.includes('0 dB'), 'a tiny preview drops the dB scale');
  const capsOff = run({ ...base, fx: { ...base.fx, caps: 0 } }, feat()); assert.ok(capsOff.log.fills < a.log.fills, 'Peak-hold off draws fewer blocks');
  const custom = run({ ...base, colorMode: 'custom', primary: '#0000FF', secondary: '#00FF00', accent: '#FFFFFF' }, feat()); assert.ok(custom.sc.C.p[2] > 150 && custom.sc.C.p[0] < 20 && custom.sc.C.p[1] < 20, 'Custom colors replace the theme');
  assert.ok(a.sc.C.p[0] > 150 && a.sc.C.p[2] < 60, 'theme mode follows the theme main color');
  const peak = run(base, feat({ bands: new Float64Array(64).fill(1) })); assert.ok(peak.sc.v.every(v => v <= 1));
});

test('Phosphor scope: rising-edge trigger holds a periodic wave, samples are soft-clipped, grid rows are even', async () => {
  const s = await imp('vizscope');
  const sine = (cyc, ph = 0, amp = 80) => Uint8Array.from({ length: 1024 }, (_, i) => Math.round(128 + amp * Math.sin(2 * Math.PI * (cyc * i / 1024) + ph)));
  const t1 = s.scopeTrigger(sine(16)); assert.equal(t1.trig, true);
  const x = (win, at) => ((win[at] ?? 128) - 128) / 128, w1 = sine(16); assert.ok(x(w1, t1.at - 1) <= 0.02 && x(w1, t1.at + 1) >= -0.02, 'the start sits on a rising zero crossing');
  // the same wave shifted by a phase still starts at the same shape: the traces line up frame to frame
  const a = s.scopeSamples(w1, t1.at, s.SCOPE_SPAN, 1, new Float32Array(64)), w2 = sine(16, 1.3), t2 = s.scopeTrigger(w2), b = s.scopeSamples(w2, t2.at, s.SCOPE_SPAN, 1, new Float32Array(64));
  let err = 0; for (let i = 0; i < 64; i++) err = Math.max(err, Math.abs(a[i] - b[i])); assert.ok(err < 0.12, 'phase-shifted windows draw the same trace (' + err.toFixed(3) + ')');
  // a busy mix with hiss still locks (trigger runs on a low-passed copy)
  const noisy = Uint8Array.from(sine(8), (v, i) => Math.max(0, Math.min(255, v + ((i * 7919) % 17) - 8))); assert.equal(s.scopeTrigger(noisy).trig, true);
  assert.deepEqual(s.scopeTrigger(new Uint8Array(1024).fill(128)), { at: 0, trig: false }); assert.deepEqual(s.scopeTrigger(null), { at: 0, trig: false }); assert.equal(s.scopeTrigger(new Uint8Array(40)).trig, false);
  const loud = s.scopeSamples(new Uint8Array(1024).fill(255), 0, 512, 6, new Float32Array(16)); assert.ok(loud.every(v => v > 0.9 && v <= 1), 'soft clip never leaves -1..1');
  assert.ok(Math.abs(s.scopeSamples(sine(16), 0, 512, 0.5, new Float32Array(64))[5]) < 0.4);
  for (const [w, h] of [[1000, 600], [400, 400], [1900, 700], [300, 900]]) { const r = s.gratRows(w, h); assert.ok(r >= 4 && r <= 8 && r % 2 === 0, `rows ${w}x${h} = ${r}`); }
});

const sineWin = (cyc, ph = 0, amp = 80) => Uint8Array.from({ length: 1024 }, (_, i) => Math.max(0, Math.min(255, Math.round(128 + amp * Math.sin(2 * Math.PI * (cyc * i / 1024) + ph)))));
const stereoFeat = (over = {}) => feat({ win: sineWin(16), winL: sineWin(16, 0, 90), winR: sineWin(11, 0.6, 70), ...over });

test('Phosphor scope scene draws (live, idle, glow off, crisp) with theme or custom colors and never throws', async () => {
  const { ScopeScene } = await imp('vizscope'), vc = await imp('vizcore');
  const base = vc.effectiveSettings('scope', 50, memStore());
  const run = (settings, f, w = 900, h = 520, preview = false, frames = 30) => { const sc = new ScopeScene({ settings, theme: THEME, preview, q: { tier: 'high' } }), ctx = fakeCtx(); for (let i = 0; i < frames; i++) sc.draw2d(ctx, w, h, 16.7, f); return { sc, log: ctx.log }; };
  const live = run(base, stereoFeat()); assert.ok(live.log.strokes > 20); assert.ok(live.log.text.includes('CH1 L') && live.log.text.includes('CH2 R') && live.log.text.includes("TRIG'D"));
  assert.ok(!live.log.text.includes('MONO') && !live.log.text.includes('DELAY'));
  assert.equal(live.sc.stereo, true); assert.equal(live.sc.fallback, false);
  assert.ok(live.sc.yL.some(v => Math.abs(v) > 0.1) && live.sc.yR.some(v => Math.abs(v) > 0.1));
  assert.ok(live.sc.yL.every(v => Math.abs(v) <= 1) && live.sc.yR.every(v => Math.abs(v) <= 1), 'both traces stay on screen');
  let diff = 0; for (let i = 0; i < 128; i++) diff = Math.max(diff, Math.abs(live.sc.yL[i] - live.sc.yR[i])); assert.ok(diff > 0.05, 'L and R are not the same trace');
  const idle = run(base, feat({ idle: true, win: null, winL: null, winR: null })); assert.ok(idle.sc.y.every(v => Math.abs(v) < 0.2), 'idle = a quiet, gently moving beam'); assert.equal(idle.sc.trig, false);
  assert.ok(idle.log.text.includes('CH1 L') && idle.log.text.includes('CH2 R') && !idle.log.text.includes('MONO'), 'idle does not claim a mono fallback');
  const noGrid = run({ ...base, fx: { ...base.fx, grid: 0 } }, stereoFeat()); assert.ok(noGrid.log.strokes < live.log.strokes, 'grid 0 % draws no graticule');
  const noGlow = run({ ...base, fx: { ...base.fx, glow: 0 } }, stereoFeat()); assert.ok(noGlow.log.strokes < live.log.strokes, 'glow 0 % drops the halo strokes');
  const low = run({ ...base, noGlow: true }, stereoFeat()); assert.ok(low.log.strokes < live.log.strokes, 'light quality drops the mid glow');
  const tiny = run(base, stereoFeat(), 240, 150, true); assert.ok(!tiny.log.text.includes('CH1'), 'tiny preview has no readouts');
  const custom = run({ ...base, colorMode: 'custom', primary: '#00FF00', secondary: '#0000FF', accent: '#FFFFFF' }, stereoFeat()); assert.ok(custom.sc.C.p[1] > 150 && custom.sc.C.p[0] < 20 && custom.sc.C.p[2] < 20);
  const crisp = run({ ...base, fx: { ...base.fx, persist: 0 } }, stereoFeat()); assert.ok(crisp.sc.fx.persist <= 16);
  const kick = run(base, stereoFeat({ kick: true })); assert.ok(kick.sc.pulse > 0.3, 'a kick brightens the beam');
});

test('Phosphor scope: real L/R from the feed; a mono-only packet falls back to a delayed trace labelled MONO / CH2 DELAY', async () => {
  const s = await imp('vizscope'), viz = await imp('viz');
  const L = sineWin(16, 0, 90), R = sineWin(11, 0.4, 70), mono = sineWin(16, 0, 80);
  const st = s.scopeChannels({ win: mono, winL: L, winR: R }); assert.equal(st.stereo, true); assert.equal(st.L, L); assert.equal(st.R, R);
  const fb = s.scopeChannels({ win: mono }); assert.equal(fb.stereo, false); assert.equal(fb.L, mono);
  assert.ok(fb.R && fb.R !== mono && fb.R[s.FALLBACK_DELAY] === mono[0] && fb.R[s.FALLBACK_DELAY + 20] === mono[20]);
  assert.deepEqual(s.scopeChannels({}), { L: null, R: null, stereo: false });
  const delayed = s.delayWin(mono, 8); assert.equal(delayed[0], mono[0]); assert.equal(delayed[8], mono[0]); assert.equal(delayed[100], mono[92]);
  // packet parse: older (pre-stereo) frames stay mono; a full frame yields copies of L and R
  const old = new Uint8Array(1040); old[0] = 1; assert.deepEqual(viz.vizStereoOf(old), { winL: null, winR: null, stereo: false });
  assert.deepEqual(viz.vizStereoOf(null), { winL: null, winR: null, stereo: false });
  const pkt = new Uint8Array(viz.VIZ_STEREO); pkt[0] = 1; pkt.set(L, viz.VIZ_LEFT); pkt.set(R, viz.VIZ_RIGHT);
  const got = viz.vizStereoOf(pkt); assert.equal(got.stereo, true); assert.deepEqual([...got.winL], [...L]); assert.deepEqual([...got.winR], [...R]);
  assert.match(src('viz.js'), /this\.features\.winL = fresh \? feed\.winL : null; this\.features\.winR = fresh \? feed\.winR : null;/);
  assert.match(src('viz.js'), /const st = vizStereoOf\(u\); feed\.winL = st\.winL && st\.winL\.slice\(\); feed\.winR = st\.winR && st\.winR\.slice\(\);/);
  const { ScopeScene } = s, vc = await imp('vizcore'), base = vc.effectiveSettings('scope', 50, memStore());
  const run = (f) => { const sc = new ScopeScene({ settings: base, theme: THEME, q: { tier: 'high' } }), ctx = fakeCtx(); for (let i = 0; i < 30; i++) sc.draw2d(ctx, 900, 520, 16.7, f); return { sc, log: ctx.log }; };
  const monoLive = run(feat({ win: mono, winL: null, winR: null }));
  assert.equal(monoLive.sc.stereo, false); assert.equal(monoLive.sc.fallback, true);
  assert.ok(monoLive.log.text.includes('CH2 DELAY') && monoLive.log.text.includes('MONO') && !monoLive.log.text.includes('CH1 L'));
  assert.ok(monoLive.sc.yL.some(v => Math.abs(v) > 0.1) && monoLive.sc.yR.some(v => Math.abs(v) > 0.05), 'fallback still draws two traces');
});

test('Features keeps the raw 1024-byte window for the scope and clears it when nothing is audible', async () => {
  const vc = await imp('vizcore'), f = new vc.Features(), win = Uint8Array.from({ length: 1024 }, (_, i) => 128 + 60 * Math.sin(i / 9));
  f.push(win, 33); assert.equal(f.win, win); f.push(null, 33); assert.equal(f.win, null);
});

test('docs: About what\'s-new and the changelog mention the two new looks and the 2-per-row EQ grid', () => {
  const cl = readFileSync(new URL('../../CHANGELOG.md', import.meta.url), 'utf8');
  assert.match(cl, /Octave EQ/); assert.match(cl, /Phosphor scope/); assert.match(cl, /two per row/i); assert.match(cl, /two traces|dual.trace|left and right/i);
  assert.match(src('about.js'), /\['Two more visualizers', '[^']*Octave EQ[^']*Phosphor scope/);
  assert.doesNotMatch(cl, /Six looks remain/);
});
