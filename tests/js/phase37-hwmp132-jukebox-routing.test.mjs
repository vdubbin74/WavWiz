// HWMP-132: Start Jukebox picks speakers (Speakers-first: Zone 1-tap pills + speaker chips) and sends {speakers}; the Jukebox plays on its own
// conductor; the big screen's Join Wi-Fi QR is a small corner badge (Modern + Retro CD).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const www = path.resolve('src/WavWiz.Server/wwwroot');
const rd = f => fs.readFileSync(path.join(www, f), 'utf8');

test('Start Jukebox sheet picks speakers with Zone quick-select pills and posts {speakers}', () => {
  const jb = rd('premium/jb5.js');
  assert.match(jb, /Play on speakers/);
  assert.match(jb, /class="jb5zp" role="group" aria-label="Quick-select by zone"/);
  assert.match(jb, />Everywhere<\/span>/);
  assert.match(jb, /data-jzk=/);
  assert.match(jb, /class="jb5spk/);
  assert.match(jb, /data-jspk=/);
  assert.match(jb, /api\('\/jukebox\/start', \{ method: 'POST', body: \{ speakers \} \}\)/);
  assert.ok(!jb.includes('zoneId: z'), 'no longer starts on an old zone conductor');
  assert.ok(!jb.includes('Pick a zone.'));
  const css = rd('premium/premium.css');
  assert.match(css, /html\.pm \.jb5 \.jb5zp span\.on/);
  assert.match(css, /html\.pm \.jb5 \.jb5spk\.on/);
});

test('Jukebox page "Plays on" names the picked speakers or their zone', () => {
  const app = rd('premium/app.js');
  assert.match(app, /<b>Plays on<\/b>/);
  assert.match(app, /jb5\.playsOn\(j\.speakers, S\.groups, S\.devices\)/);
  assert.match(app, /S\.jukebox\.queueRouted \? 'jukebox'/);
  const jb = rd('premium/jb5.js');
  assert.match(jb, /function playsOn\(ids, groups, devices\)/);
  assert.match(jb, /playing on /);
});

test('Backend routes picked Jukebox speakers onto the Jukebox conductor and back on stop', () => {
  const q = fs.readFileSync(path.resolve('src/WavWiz.Server/Zones/QueueService.cs'), 'utf8');
  assert.match(q, /JukeboxSpeakers/);
  assert.match(q, /_reg\.Assign\(d\.PlayerId, JukeboxQueueId, "Jukebox"\)/);
  const api = fs.readFileSync(path.resolve('src/WavWiz.Server/Api/JukeboxApi.cs'), 'utf8');
  assert.match(api, /b\.LongList\("speakers"\)/);
  assert.match(api, /DevicesOf\(zk\)/);
});

test('Big screen Join Wi-Fi QR is a small badge tucked in a corner (Modern and Retro CD)', () => {
  const k = rd('js/jukebox-kiosk.js');
  assert.match(k, /class: 'jb-wificorner'/);
  // HWMP-133 (Trevor): the Modern badge moved into the bottom-right join row, just left of the big song QR (out of the UP NEXT column)
  assert.match(k, /jbr-wlbl/);
  const css = rd('jukebox.css');
  assert.match(css, /\.jb-stage \.jb-wificorner\{position:static;/); assert.match(k, /wifiBadge, jQr\)\)/);
  assert.match(css, /\.jb-stage \.jb-wificorner img\.jb-wifiqr\{[^}]*width:116px/);   // ~77 px on a 1280x720 screen
  assert.match(css, /\.jbr-wifiqr\{left:auto;right:18px;top:62px;bottom:auto/);
});
