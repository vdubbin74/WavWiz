// 0.8.1 t2726u: the MASTER VOLUME row's round Mute-all and Volume mixer buttons follow the theme accent like the speaker pill.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const css = readFileSync(new URL('../../src/WavWiz.Server/wwwroot/app.css', import.meta.url), 'utf8');
const S = '\\.dvol-master :is\\(\\.mastermute,\\.dmixbtn\\):not\\(\\.on\\):not\\(\\[aria-pressed=true\\]\\)';
test('t2726u: accent border + tint + icon, hover / press lean in; muted and open-mixer states untouched', () => {
  assert.match(css, new RegExp(S + '\\{border-color:var\\(--accent\\);background:color-mix\\(in srgb,var\\(--accent\\) 14%,var\\(--panel2\\)\\);color:var\\(--accent-text,var\\(--accent\\)\\)\\}'));
  assert.match(css, new RegExp(S + ':hover:not\\(\\[disabled\\]\\)\\{background:color-mix\\(in srgb,var\\(--accent\\) 26%'));
  assert.match(css, new RegExp(S + ':active:not\\(\\[disabled\\]\\)\\{background:color-mix\\(in srgb,var\\(--accent\\) 36%'));
  assert.match(css, /\.dvol-master \.mutebtn\.on\{background:color-mix\(in srgb,var\(--amber\) 16%,transparent\);border-color:var\(--amber\);color:var\(--amber\)\}/, 'muted stays amber');
  const blk = css.slice(css.indexOf('/* 0.8.1 t2726u'), css.indexOf('/* t2720u: on a real phone'));
  assert.doesNotMatch(blk.replace(/\/\*[\s\S]*?\*\//g, ''), /border-radius|width:|height:|#[0-9a-f]{3,6}\b/i, 'shape / size from the shared style, colors only from theme vars');
});
