// WavWiz 0.8.1 (t2704u): the CD ripper page is rebuilt on every 1 s job poll while a rip runs (and on rip events). The rebuild used to
// reset the Recent jobs list (and could reset the page) to the top while you scrolled, and dropped the focused field. keepView() keeps them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const js = process.env.JS_DIR || new URL('../../src/WavWiz.Server/wwwroot/js', import.meta.url).pathname;

// a tiny fake DOM: enough for keepView (className, scrollTop, parentElement, querySelectorAll by one class, contains, focus)
class El {
  constructor(cls, kids = []) { this.className = cls; this.nodeType = 1; this.tagName = 'DIV'; this.scrollTop = 0; this.scrollLeft = 0; this.kids = []; this.parentElement = null; kids.forEach(k => this.add(k)); }
  add(k) { k.parentElement = this; this.kids.push(k); return this; }
  all() { return this.kids.flatMap(k => [k, ...k.all()]); }
  querySelectorAll(sel) { const cs = sel.split(',').map(s => s.trim().replace(/^\./, '')); return this.all().filter(e => cs.some(c => String(e.className).split(/\s+/).includes(c))); }
  contains(e) { return e === this || this.all().includes(e); }
  replaceChildren(...ks) { this.kids.forEach(k => { k.parentElement = null; }); this.kids = []; ks.forEach(k => this.add(k)); }
  focus() { globalThis.document.activeElement = this; }
  setSelectionRange(s, e) { this.selectionStart = s; this.selectionEnd = e; }
}
const page = () => new El('rip-page', [new El('rip-layout', [new El('rip-artist'), new El('rip-tracks')]), new El('rip-jobs', [new El('rip-recent', [new El('rip-jlist')])])]);

test('0.8.1 ripper: a poll rebuild keeps the Recent jobs list, the page scroller and the focused field (with caret)', async () => {
  globalThis.document = { activeElement: null, scrollingElement: { scrollTop: 0 } };
  // pure helper, extracted from rip.js so it runs without util.js / a browser
  const src = readFileSync(`${js}/rip.js`, 'utf8'); const blk = src.slice(src.indexOf('export const KEEP_SCROLL'), src.indexOf('export function ripView'));
  const keepView = new Function(blk.replace(/export /g, '') + '\nreturn keepView;')();
  const pane = new El('libextra'), root = new El('rip-page'); pane.add(root);
  root.replaceChildren(page()); pane.scrollTop = 0; root.scrollTop = 420;
  root.querySelectorAll('.rip-jlist')[0].scrollTop = 96;
  const art = root.querySelectorAll('.rip-artist')[0]; art.selectionStart = 3; art.selectionEnd = 5; document.activeElement = art;
  // what the browser does on a rebuild: new nodes start at the top
  keepView(root, () => { root.replaceChildren(page()); root.scrollTop = 0; });
  assert.equal(root.querySelectorAll('.rip-jlist')[0].scrollTop, 96, 'Recent jobs list stays where it was');
  assert.equal(root.scrollTop, 420, 'the page (pane scroller) stays where it was');
  const art2 = root.querySelectorAll('.rip-artist')[0];
  assert.notEqual(art2, art); assert.equal(document.activeElement, art2, 'focus moves to the same field');
  assert.deepEqual([art2.selectionStart, art2.selectionEnd], [3, 5]);
  delete globalThis.document;
});

test('0.8.1 ripper: paint() goes through keepView (every poll / event repaint)', () => {
  const s = readFileSync(`${js}/rip.js`, 'utf8');
  assert.match(s, /keepView\(root, \(\) => root\.replaceChildren\(ripPage\(state, acts\)\)\)/);
  assert.equal((s.match(/root\.replaceChildren\(ripPage\(/g) || []).length, 1, 'no other bare rebuild');
  assert.match(s, /export const KEEP_SCROLL = '[^']*\.rip-jlist[^']*'/);
});
