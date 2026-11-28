// 0.8.0 batch 6: the Sound / EQ "Advanced" card - parametric EQ, room correction, FIR, loudness curve (helpers + wiring + phone layout).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const www = process.env.WWW_DIR || new URL('../../src/WavWiz.Server/wwwroot', import.meta.url).pathname;
const js = process.env.JS_DIR || join(www, 'js');
const src = f => readFileSync(join(js, f), 'utf8');
const css = readFileSync(join(js, '..', 'app.css'), 'utf8');
globalThis.Element ??= class {}; globalThis.HTMLElement ??= class {};   // util.js / ui helpers look these up on import
let A = null; try { A = await import(pathToFileURL(join(js, 'eqadv.js')).href); } catch { /* needs a browser */ }

test('helpers: band text, Hz format, new band placement, gain only where it applies', { skip: !A && 'eqadv.js needs a DOM' }, () => {
  assert.equal(A.fmtHz(63.5), '63.5 Hz'); assert.equal(A.fmtHz(1200), '1.2 kHz'); assert.equal(A.fmtHz(16000), '16 kHz'); assert.equal(A.fmtHz(250), '250 Hz');
  assert.equal(A.bandText({ type: 'peak', hz: 63.5, gainDb: -8, q: 5 }), 'PK 63.5 Hz −8.0 dB Q 5');
  assert.equal(A.bandText({ type: 'highpass', hz: 28, gainDb: 0, q: 0.707 }), 'HP 28 Hz Q 0.71');
  assert.deepEqual(['peak', 'lowshelf', 'highshelf', 'lowpass', 'highpass', 'notch'].map(A.gainUsed), [true, true, true, false, false, false]);
  assert.equal(A.newBand([]).hz, 1000); assert.equal(A.newBand([{ hz: 1000 }]).hz, 2000); assert.equal(A.newBand([{ hz: 1100 }, { hz: 2000 }]).hz, 500);
  assert.deepEqual(Object.keys(A.CURVE_NAMES), ['classic', 'equal', 'gentle']);
});

test('FIR and room summaries: taps / rate / channels / delay, missing file, none', { skip: !A && 'eqadv.js needs a DOM' }, () => {
  assert.equal(A.firText({ enabled: false }, null), null);
  const t = A.firText({ hash: 'ab' }, { missing: false, taps: 8192, rate: 48000, channels: 2, latencyMs: 90.7 });
  assert.equal(t.text, '8,192 taps · 48 kHz · stereo'); assert.match(t.delay, /Adds 90\.7 ms/); assert.equal(t.bad, false);
  assert.equal(A.firText({ hash: 'ab' }, { missing: true }).bad, true);
  assert.equal(A.roomText({ bands: [{}, {}], preampDb: -4.5, source: 'REW (Generic)' }), '2 filters · preamp −4.5 dB · REW (Generic)');
  assert.equal(A.roomText({ bands: [] }), '');
});

test('wiring: the card sits under the shared controls, uses the import endpoints and the response FIR info', () => {
  const e = src('eq.js'), a = src('eqadv.js');
  assert.match(e, /mainHost, lower, adv\.el, footer/);
  assert.match(e, /adv\.setInfo\(lastResp\.fir\)/);
  assert.match(e, /peq: \[\], room: \{ enabled: false, bands: \[\], preampDb: 0 \}, fir: \{ enabled: false \}/);
  assert.match(e, /curve: 'classic', amount: 100/);
  assert.match(a, /'\/dsp\/import\/rew'/); assert.match(a, /\/dsp\/import\/fir\?name=/); assert.match(a, /raw: await f\.arrayBuffer\(\)/);
  assert.match(a, /PEQ_MAX/); assert.match(a, /min: 25, max: 150/);
});

test('phone layout is gated on html.handset; 44 px targets; desktop is a one-line table', () => {
  const start = css.indexOf('0.8.0 batch 6: Sound / EQ "Advanced" card');
  const end = css.indexOf('0.8.0 (review): the Advanced card made the EQ window taller');
  const block = css.slice(start, end > start ? end : undefined);
  assert.ok(block.length > 100);
  for (const line of block.split('\n').filter(l => /eqpeq-row\{grid-template-areas|eqpeq-nums\{display:grid/.test(l))) assert.match(line, /^html\.handset /);
  assert.match(block, /html\.handset \.eqpeq-row>\.eqpeq-x\{[^}]*min-height:44px/);
  assert.match(block, /html\.handset \.eqpeq-row input,html\.handset \.eqpeq-row select,html\.handset \.eqloud select\{min-height:44px;font-size:16px\}/);
  assert.doesNotMatch(block, /@media/);
  assert.match(block, /\n\.eqpeq-head,\.eqpeq-row\{display:grid;grid-template-columns:22px 40px/);
});

test('review fix: the EQ window footer (Flat / Revert / Save) sticks to the bottom on a solid background', () => {
  const m = css.match(/dialog\.eqdialog \.eqfoot\{([^}]*)\}/);
  assert.ok(m, 'rule exists');
  assert.match(m[1], /position:sticky/); assert.match(m[1], /bottom:-12px/); assert.match(m[1], /background:var\(--panel\)/); assert.match(m[1], /z-index:\d/);
  assert.match(m[1], /margin:0 -14px -12px/, 'edge to edge over dialog>.body padding (12px 14px)');
  assert.match(css, /dialog>\.body\{padding:12px 14px;overflow:auto/);
});

test('review fix 5: Sound header title stays one line; subtitle moves under it on a narrow screen; Lock EQ matches Close', () => {
  const e = src('eq.js');
  assert.match(e, /class: 'eqtitle'/);
  assert.match(e, /class: 'small dim eqsub'/);
  assert.match(css, /dialog\.eqdialog header \.eqtitle\{[^}]*white-space:nowrap/);
  assert.match(css, /dialog\.eqdialog header \.eqtitle\{[^}]*text-overflow:ellipsis/);
  const phone = [...css.matchAll(/@media \(max-width:700px\)\{([^]*?)\n\}/g)].map(m => m[1]).join('\n');
  assert.match(phone, /dialog\.eqdialog header \.grow\{display:contents\}/);
  assert.match(phone, /dialog\.eqdialog header \.eqsub\{flex:1 0 100%/);
  assert.match(css, /dialog\.eqdialog > header \.eqlockbox,dialog\.eqdialog > header \.ww-close\{[^}]*height:44px;min-height:44px/);
  assert.match(css, /dialog\.eqdialog > header \.eqlockbox,dialog\.eqdialog > header \.ww-close\{[^}]*border-radius:3px/);
});

test('review fix 5: Sound footer buttons share one height; short Save label on a narrow screen; padding keeps them off the edge', () => {
  const e = src('eq.js');
  assert.match(e, /title: 'Save & use on this speaker'/);
  assert.match(e, /'aria-label': 'Save & use on this speaker'/);
  assert.match(e, /class: 'eqsave-full'/);
  assert.match(e, /class: 'eqsave-short'[^\n]*'Save'/);
  const m = css.match(/dialog\.eqdialog \.eqfoot\{([^}]*)\}/);
  assert.ok(m, 'sticky footer rule exists');
  assert.match(m[1], /padding:12px 16px 20px/, 'desktop footer inset');
  assert.match(m[1], /position:sticky/);
  assert.match(m[1], /bottom:-12px/);
  assert.match(m[1], /margin:0 -14px -12px/);
  assert.match(css, /dialog\.eqdialog \.eqfoot \.btn\{[^}]*min-height:40px/);
  assert.match(css, /dialog\.eqdialog \.eqfoot \.btn\{[^}]*white-space:nowrap/);
  assert.match(css, /dialog\.eqdialog \.eqfoot \.btn\{[^}]*font-size:13px/);
  assert.match(css, /dialog\.eqdialog \.eqsave-short\{display:none\}/);
  const noneAt = css.indexOf('dialog.eqdialog .eqsave-short{display:none}');
  const showAt = css.indexOf('dialog.eqdialog .eqsave-short{display:inline}');
  assert.ok(noneAt >= 0 && showAt > noneAt, 'the default hide must come before the 700px show rule, or a later hide wins and the phone Save label is blank');
  assert.match(css, /dialog\.eqdialog \.eqsave-full\{display:none\}/);
  assert.match(css, /dialog\.eqdialog \.eqsave-short\{display:inline\}/);
  // Scoped to the Sound window, so speaker settings / mixer / the phone Now Playing sheet keep their own buttons.
  assert.match(css, /dialog\.eqdialog \.eqfoot \.btn\{/);
  assert.doesNotMatch(css, /(?<!dialog\.eqdialog )\.eqfoot \.btn\{/);
});
