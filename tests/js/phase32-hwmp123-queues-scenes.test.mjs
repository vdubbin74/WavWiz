// HWMP-123 (Trevor, Dec 21 2026): Queues card grid -> queue detail (t3640u/t3641u), Scene cards list speakers only (t3642u),
// onboarding copy no longer requires zones (t3645u). Sleep timer keeps its zone targets (t3643u).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { queueCardsHtml, queueCardHtml } from '../../src/WavWiz.Server/wwwroot/premium/queues5.js';

const prem = path.resolve('src/WavWiz.Server/wwwroot/premium');
const rd = f => fs.readFileSync(path.join(prem, f), 'utf8');
const app = rd('app.js'), css = rd('premium.css'), pc5 = rd('pc5.js'), ctx = rd('ctxmenu.js');
const fn = (src, name) => { const i = src.indexOf('function ' + name + '('); assert.ok(i >= 0, name + ' exists'); return src.slice(i, src.indexOf('\n}\n', i) + 3); };
const I = n => '<svg data-i="' + n + '"></svg>';
const cardCtx = { I, artOf: () => 'url(/art)', isRadio: x => x?.kind === 'radio', plural: (n, w) => n + ' ' + w + (n === 1 ? '' : 's') };

const S = {
  activeQueue: 'q:a',
  qstate: { queues: [
    { id: 'q:a', name: 'Basement', deviceIds: [1, 2, 3, 4], trackCount: 12, playing: true, state: 'playing' },
    { id: 'q:b', name: 'Sonos Speakers', deviceIds: [5, 6], trackCount: 3, playing: false, state: 'paused', nowTitle: 'Song B', nowArtist: 'Artist B' },
    { id: 'q:c', name: 'Empty One', deviceIds: [], trackCount: 0, playing: false, state: 'stopped' },
    { id: 'q:d', name: 'Idle With Songs', deviceIds: [7], trackCount: 3, playing: false, state: 'stopped' }
  ] },
  qNow: {
    'q:a': { state: 'playing', item: { kind: 'track', title: 'Song A', artist: 'Artist A', album: 'Album A' } },
    'q:b': { state: 'paused', item: { kind: 'track', title: 'Song B', artist: 'Artist B', album: 'Album B' } }
  }
};

test('Queues overview: card grid of all queues with art, now playing, speaker pill, Play/Pause and ••• menu', () => {
  const html = queueCardsHtml(S, cardCtx);
  assert.equal((html.match(/class="card qc5[ "]/g) || []).length, 5, '4 queue cards + New queue tile');
  assert.match(html, /data-act="openqueue" data-qid="q:a"/);
  assert.match(html, /<b>Basement<\/b>/);
  assert.match(html, /Now playing/);
  assert.match(html, /<b>Song A<\/b>/);
  assert.match(html, /4 speakers/);
  assert.match(html, /2 speakers/); assert.match(queueCardHtml({ id: 'x', name: 'One', deviceIds: [9], trackCount: 1 }, null, cardCtx), /1 speaker</, 'singular speaker count');
  assert.match(html, /data-act="qcardpp" data-qid="q:a" data-playing="1"/, 'playing card offers Pause');
  assert.match(html, /data-act="qcardpp" data-qid="q:b" data-playing="0"/, 'paused card offers Play');
  assert.match(html, /<b>3 songs<\/b>/, 'idle queue with songs shows its song count'); assert.match(html, /<b>Nothing queued<\/b>/);
  assert.equal((html.match(/data-act="queuemenu"/g) || []).length, 4);
  assert.match(html, /data-qmenu="q:b"/, 'right-click on a card opens the ••• menu');
  assert.match(html, /qc5-add" role="button" tabindex="0" data-act="newqueue"/);
  const empty = queueCardHtml(S.qstate.queues[2], null, cardCtx);
  assert.match(empty, /disabled/, 'no Play on an empty queue');
});

test('Queues page: overview by default, detail with ‹ Queues back link, no duplicate pills or right sidebar', () => {
  const over = fn(app, 'queuesOverviewHtml');
  assert.match(over, /<div class="eyebrow">Queues<\/div><h1>Queues<\/h1>/);
  assert.match(over, /data-act="newqueue"/);
  assert.match(over, /pausePlayAllBtn\(phone\)/);
  assert.match(over, /queueCardsHtml\(S, queueCtx\(\)\)/);
  assert.match(fn(app, 'pageQueue'), /if \(queueDetailId\(\) == null\) return queuesOverviewHtml\(false\);/);
  assert.match(fn(app, 'phoneQueue'), /if \(queueDetailId\(\) == null\) return queuesOverviewHtml\(true\);/);
  const pq = fn(app, 'pageQueue'), phq = fn(app, 'phoneQueue');
  for (const body of [pq, phq]) {
    assert.ok(!body.includes('queueTabsHtml('), 'no duplicate top queue pills');
    assert.ok(!body.includes('class="glass qc'), 'no right-hand QUEUES sidebar');
    assert.ok(!body.includes('class="cols"'), 'detail track list is full width');
  }
  const head = fn(app, 'queueDetailHeadHtml');
  assert.match(head, /data-act="queuesback">‹ Queues<\/button>/);
  assert.match(head, /speakerBtnHtml\(S, I\)/);
  assert.match(head, /data-act="renamequeue"/);
  assert.match(head, /data-act="closequeue"/);
  assert.match(pq, /data-act="savequeue"/);
  assert.match(pq, /data-act="clearq"/);
  assert.match(pq, /Drag songs, albums or folders here from the Library/);
});

test('Queue navigation: card opens detail, back returns to cards, rail / tab Queues always shows the card grid', () => {
  assert.match(app, /case 'openqueue': \{ ev\.stopPropagation\(\); setQueueView\(a\.dataset\.qid\); return refresh\(\); \}/);
  assert.match(app, /case 'queuesback': \{[^}]*setQueueView\(null\); return render\(\); \}/);
  assert.match(app, /function go\(r, keepQueueView\) \{[^}]*if \(r === 'queue' && !keepQueueView\) setQueueView\(null\);/, 'rail / tabs Queues resets to the card grid');
  assert.match(app, /case 'qcardpp': \{/, 'quick Play/Pause on a card');
  assert.match(app, /goEl\.dataset\.go === 'queue' && S\.route === 'np'\) \{ setQueueView\(activeQueueId\(S\)\); go\('queue', true\)/, 'Now Playing queue button opens the active queue detail');
  assert.match(ctx, /label: 'Show queue'[^\n]*S\.qView = [^\n]*go\('queue', true\)/, 'Now Playing "Show queue" opens the active queue detail');
  assert.match(app, /h\.startsWith\('queue\/'\)/, '#queue/<id> opens that queue detail');
  // ••• / right-click menu: Rename, Play/Pause, Clear queue, Close queue
  assert.match(app, /label: qq\.playing \? 'Pause' : 'Play'/);
  assert.match(app, /label: 'Clear queue'/);
  assert.match(app, /\[data-act="selqueue"\]\[data-qid\], \[data-qmenu\]/, 'right-click handler covers queue cards');
});

test('Scene cards list speakers only, never zones; Sleep timer still targets zones', () => {
  const tgt = fn(app, 'sceneSpeakerTargets');
  assert.ok(!/esc\(g\.name\)/.test(tgt), 'zone names are not rendered');
  assert.match(tgt, /for \(const did of g\?\.deviceIds \|\| \[\]\) add\(did/, 'a saved zone is expanded to its speakers');
  // HWMP-173: 0.1.17 scene speaker chips add a class on the volume tag when the speaker is off: esc(name) + ' <i' + (off ? ... ) + '>'.
  // The chip still shows the speaker name followed by its saved volume / Off.
  assert.match(tgt, /esc\(name\) \+ ' <i[>']/);
  const det = fn(app, 'sceneDetailHtml');
  assert.match(det, /const targets = sceneSpeakerTargets\(s\);/);
  assert.ok(!det.includes('devName('), 'members are no longer collapsed to their zone name');
  assert.match(fn(app, 'pageScenes'), /sleepCardHtml\(\)/);
  assert.match(fn(app, 'sleepCardHtml') + fn(app, 'sleepTargetsHtml'), /zoneTargetKeys\(S\.groups/, 'Sleep timer keeps zone targets (t3643u)');
  assert.match(css, /HWMP-123: Scene cards list speakers only/);
});

test('Onboarding: no zone-required banners; only "Add a speaker" when there are no speakers at all', () => {
  const fs1 = fn(app, 'firstSound');
  assert.ok(!fs1.includes('Make your first zone'));
  assert.ok(!app.includes('Put a speaker in a zone'));
  assert.match(fs1, /if \(!S\.devices\.length\) return card\('Add a speaker', 'Connect a computer, phone, or smart speaker to start listening\.'/);
  assert.ok(!pc5.includes('Put a speaker in a zone'));
  assert.match(pc5, /\['Add a speaker', S\.devices\.length > 0, 'addspk', 'Add speaker'\]/);
});

test('Queue cards follow the theme and lay out on desktop and phone', () => {
  assert.match(css, /html\.pm \.qc5-pp\{[^}]*var\(--accent\)/);
  assert.match(css, /html\.pm \.qc5-new\{[^}]*var\(--on-accent\)/);
  assert.match(css, /html\.pm\.handset \.qc5-grid\{grid-template-columns:1fr/);
});
