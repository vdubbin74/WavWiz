// WavWiz 0.8.1 item 8: NAS and Remote library forms - address (own line), user name + password (one line), label (own line)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const W = new URL('../../src/WavWiz.Server/wwwroot/', import.meta.url);
const js = readFileSync(new URL('js/settings.js', W), 'utf8'), css = readFileSync(new URL('app.css', W), 'utf8');

test('0.8.1: address and label inputs span the whole form row; user name + password share one', () => {
  assert.match(js, /const url = h\('input', \{ type: 'text', class: 'nl-full'/);
  assert.match(js, /const label = h\('input', \{ type: 'text', class: 'nl-full'/);
  assert.match(js, /const share = h\('input', \{ type: 'text', class: 'nl-full'/);
  assert.doesNotMatch(js, /const (user|pw) = h\('input', \{[^}]*nl-full/);
  assert.match(css, /\.nl-add\{display:grid!important;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(css, /\.settings-sec \.card\.naslist \.row\.wrap\.nl-add>\.nl-full\{grid-column:1\/-1\}/);
  assert.match(css, /dialog input\[type=password\]\{min-height:46px\}/);   // the password box is as tall as the user name box on a phone
});
