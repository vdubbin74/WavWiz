// Node test for the Tap-to-play chip rule (src/WavWiz.Server/wwwroot/premium/unlockrule.js). Run: node unlock-chip.mjs
import { unlockTarget } from '../../src/WavWiz.Server/wwwroot/premium/unlockrule.js';
let fails = 0; const ok = (c, n) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) fails++; };
const song = { state: 'playing', title: 'Time', artist: 'Komiku' }, none = { state: 'playing', title: null };
const devices = [{ id: 5, playerId: 'web-me' }, { id: 6, playerId: 'web-other' }];
const base = (o = {}) => ({ groups: [{ id: 1, name: 'Kitchen', deviceIds: [3], now: song }, { id: 4, name: 'Guest suite', deviceIds: [5], now: song }], devices, zone: 4, now: song, myPlayerId: 'web-me', running: true, plays: true, ...o });
ok(unlockTarget(base()) === true, 'phone in a playing zone, mini player agrees -> chip allowed');
ok(unlockTarget(base({ now: { state: 'stopped', title: null } })) === false, 'mini player says Nothing playing in the phone zone (Guest suite) -> no chip');
ok(unlockTarget(base({ now: { state: 'paused', title: 'Time' } })) === false, 'mini player paused in the phone zone -> no chip');
ok(unlockTarget(base({ groups: [{ id: 4, deviceIds: [5], now: none }], now: none })) === false, '"playing" with no song loaded -> no chip');
ok(unlockTarget(base({ groups: [{ id: 4, deviceIds: [5], now: { state: 'paused', title: 'Time' } }] })) === false, 'zone paused -> no chip');
ok(unlockTarget(base({ groups: [{ id: 1, deviceIds: [3], now: song }, { id: 4, deviceIds: [], now: song }] })) === false, 'phone is not in any playing zone -> no chip');
ok(unlockTarget(base({ zone: 1, now: song })) === true, 'app is showing another zone that plays; the phone zone also plays -> chip allowed');
ok(unlockTarget(base({ zone: 1, now: { state: 'stopped' }, groups: [{ id: 1, deviceIds: [3], now: { state: 'stopped' } }, { id: 4, deviceIds: [5], now: song }] })) === true, 'app shows an idle zone, the phone zone plays -> chip allowed (the phone zone is what counts)');
ok(unlockTarget(base({ running: false })) === false, 'phone speaker not running -> no chip');
ok(unlockTarget(base({ plays: false })) === false, 'phone set to remote only -> no chip');
ok(unlockTarget(base({ myPlayerId: 'web-nobody' })) === false, 'this phone is not a known device -> no chip');
console.log(fails ? 'RESULT FAIL (' + fails + ')' : 'RESULT PASS'); process.exit(fails ? 1 : 0);
