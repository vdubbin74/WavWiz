// HWMP-151 (Trevor, Dec 22 2026, iPhone): Main Queue Speakers sheet said "1 of 4 speakers" with every checkbox empty.
// The count must only include speakers that still exist and are listed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { speakerChecklistHtml, speakerBtnHtml } from '../../src/WavWiz.Server/wwwroot/premium/queues5.js';
globalThis.Element = globalThis.Element || { prototype: {} };
const I = (name) => '<svg data-i="' + name + '"></svg>';

function trevor() {
  const speakers = [
    { id: 1, name: 'WavWiz-Pi', connected: true, volume: 96 },
    { id: 2, name: 'iPhone 18 Pro', connected: false, volume: 100 },
    { id: 3, name: 'iPhone', connected: true, volume: 70 },
    { id: 4, name: 'iPhone', connected: false, volume: 60 },
  ];
  const q = { id: 'default', name: 'Main Queue', deviceIds: [99], volume: 0 };   // 99 = a forgotten speaker
  return { activeQueue: 'default', devices: [], groups: [], qstate: { queues: [q], zones: [], speakers } };
}

test('stale forgotten speaker is not counted in the sheet header or the speaker button', () => {
  const S = trevor();
  const html = speakerChecklistHtml(S, I, true);
  assert.match(html, /0 of 4 speakers/);
  assert.doesNotMatch(html, /chk-box sm on/);
  assert.match(speakerBtnHtml(S, I), /<span>0<\/span>/);
});

test('checked speakers that exist, including offline ones, are still counted', () => {
  const S = trevor();
  S.qstate.queues[0].deviceIds = [2, 3, 99];
  const html = speakerChecklistHtml(S, I, true);
  assert.match(html, /2 of 4 speakers/);
  assert.equal((html.match(/chk-box sm on/g) || []).length, 2);
  assert.match(speakerBtnHtml(S, I), /<span>2<\/span>/);
  S.qstate.queues[0].deviceIds = [1, 2, 3, 4];
  assert.match(speakerChecklistHtml(S, I, false), /4 of 4 speakers/);
});
