// On the TV page (html.tv) Now Playing starts open until the user picks; elsewhere it starts collapsed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';

const js = join(import.meta.dirname, '../../src/WavWiz.Server/wwwroot/js');
const imp = () => import(pathToFileURL(`${js}/panels.js`).href);

test('TV page defaults Now Playing open; a saved choice still wins', async () => {
  const P = await imp();
  assert.equal(P.normPanels({}).ctl, 'collapsed');
  globalThis.document = { documentElement: { classList: { contains: c => c === 'tv' } } };
  try {
    assert.equal(P.normPanels({}).ctl, 'open');
    assert.equal(P.normPanels({ ctl: 'collapsed', ctlSet: true }).ctl, 'collapsed');
    assert.equal(P.normPanels({ ctl: 'open', ctlSet: true }).ctl, 'open');
  } finally { delete globalThis.document; }
  assert.equal(P.normPanels({}).ctl, 'collapsed');
});
