// 0.8.0 t2487u/t2488u: a playing zone's Devices edge light must keep animating after a
// mid-track pause→play. patchLive42 already updated the PLAYING title in place (sig42
// skips now.state; foldSig42 only rebuilds when idle flips) but did not toggle .playing,
// and the edge-light CSS is gated on .qb42.playing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { installDom } from './minidom.mjs';

const root = new URL('../../src/WavWiz.Server/wwwroot', import.meta.url).pathname;
const js = process.env.JS_DIR || `${root}/js`;
const cssDir = process.env.JS_DIR ? `${process.env.JS_DIR}/..` : root;
const css = readFileSync(`${cssDir}/app.css`, 'utf8');
const src = readFileSync(`${js}/devices.js`, 'utf8');

test('0.8.0: patchLive42 toggles .playing with play/pause (edge light gate)', () => {
  assert.match(src, /classList\.toggle\('playing', y\.classList\.contains\('playing'\)\)/);
});

test('0.8.0: default Waveform edge light animates only on .qb42.playing', () => {
  const W = ':is(html[data-edgelight="wave"], html:not([data-edgelight])) .tree42 .qb42.playing > .cgrip69';
  assert.match(css, new RegExp(W.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '::before'));
  assert.match(css, /animation: ww-lp-weave 1\.4s ease-in-out infinite alternate, ww-lp-drift 2\.8s linear infinite;/);
  assert.match(css, /@keyframes ww-lp-weave \{/);
  assert.match(css, /@keyframes ww-lp-drift \{/);
  assert.doesNotMatch(css, /\.qb42:not\(\.playing\)[^{]*cgrip69::(before|after)[^{]*\{[^}]*animation: ww-lp-/);
});

test('0.8.0: mid-track pause→play patches .playing in place so the edge can run', async () => {
  const doc = installDom();
  globalThis.CSS ??= {}; globalThis.CSS.escape ??= s => String(s).replace(/[^a-zA-Z0-9_-]/g, c => '\\' + c);
  const { Element } = globalThis;
  if (!Object.getOwnPropertyDescriptor(Element.prototype, 'outerHTML')) {
    Object.defineProperty(Element.prototype, 'outerHTML', {
      configurable: true,
      get() {
        const attrs = [...this._a.entries()].map(([k, v]) => ` ${k}="${String(v).replace(/"/g, '&quot;')}"`).join('');
        const inner = this.childNodes.map(c => c.nodeType === 3 ? c.data : c.outerHTML).join('');
        const t = this.tagName.toLowerCase();
        return `<${t}${attrs}>${inner}</${t}>`;
      },
    });
  }
  const { patchLive42 } = await import(pathToFileURL(`${js}/devices.js`).href);
  const mk = (state) => {
    const sec = doc.createElement('section');
    sec.className = 'qb42 solo' + (state === 'playing' ? ' playing' : '');
    sec.dataset.leaderId = '7';
    sec.setAttribute('aria-label', `Queue: Kitchen · ${state.toUpperCase()}`);
    const title = doc.createElement('div'); title.className = 'qb42-t';
    title.append(doc.createTextNode(`Queue: Kitchen · ${state.toUpperCase()}`));
    const now = doc.createElement('div'); now.className = 'zl-now';
    const vol = doc.createElement('div'); vol.className = 'dvol qb42-vol';
    sec.append(title, now, vol);
    const wrap = doc.createElement('div'); wrap.className = 'tree42'; wrap.append(sec); return wrap;
  };
  const cur = mk('paused');
  doc.body.append(cur);
  assert.equal(cur.querySelector('section.qb42').classList.contains('playing'), false);
  const r = patchLive42(cur, mk('playing'));
  assert.equal(r, 1, 'paused mid-track and playing share fold structure, so this is a live patch');
  assert.equal(cur.querySelector('section.qb42').classList.contains('playing'), true);
  assert.match(cur.querySelector('.qb42-t').textContent, /PLAYING/);
});

test('0.8.0 t2496u: reduced-motion freezes the playing edge only on html.handset, not desktop', () => {
  const i = css.indexOf('@media (prefers-reduced-motion: reduce) {\n  html.handset .tree42 .qb42.playing > .cgrip69');
  assert.ok(i > 0, 'phone-only freeze block');
  const b = css.slice(i, css.indexOf('\n}\n', i));
  assert.match(b, /html\.handset \.tree42 \.qb42\.playing/);
  assert.doesNotMatch(b, /html \.tree42 \.qb42\.playing > \.cgrip69, html \.tree42/);
  // The later idle-trim block must not set animation:none / opacity:0 on a desktop playing trim
  const needle = 'html.handset .tree42 .qb42.playing > .cgrip69::after {\n    opacity: 0 !important;';
  assert.ok(css.includes(needle), 'playing opacity:0 is handset-gated');
  assert.match(css, /html:not\(\.handset\) \.tree42 \.qb42:not\(\.playing\) > \.cgrip69::after/);
});
