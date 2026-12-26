// 0.8.0 batch 2: AirPlay 1 + Spotify Connect receivers for Linux (tarball, .deb, Docker) and the AirPlay sender's PTP ports on Linux.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { createSocket } from 'node:dgram';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const U = p => new URL('../../' + p, import.meta.url);
const R = p => readFileSync(U(p), 'utf8');

test('0.8.0 receivers: build-receivers.sh keeps the Windows build and adds linux-x64 / linux-arm64 with the same pins', () => {
  const w = R('build/build-receivers.sh'), l = R('build/linux/build-receivers-linux.sh');
  assert.match(w, /TARGET="\$\{1:-win\}"/); assert.match(w, /linux-x64\|linux-arm64\) exec "\$here\/linux\/build-receivers-linux\.sh"/);
  assert.match(w, /x86_64-w64-mingw32-gcc/);   // Windows path unchanged
  assert.match(l, /SHAIRPLAY_COMMIT=\$\(sed -n 's\/\^SHAIRPLAY_COMMIT=\/\/p'/); assert.match(l, /LIBRESPOT_TAG=\$\(sed -n/);
  assert.match(l, /--no-default-features --features "rustls-tls-native-roots,with-libmdns"/);
  assert.match(l, /libmdns-join-any\.py/); assert.match(l, /librespot-zeroconf-nonfatal\.py/);
  assert.match(l, /aarch64-unknown-linux-gnu/); assert.match(l, /-o "\$out\/bin\/wavwiz-airplay" -lpthread -lm/);
  assert.ok(statSync(U('build/linux/build-receivers-linux.sh')).mode & 0o100);
  execFileSync('bash', ['-n', U('build/linux/build-receivers-linux.sh').pathname]); execFileSync('bash', ['-n', U('build/build-receivers.sh').pathname]);
});

test('0.8.0 receivers: the tarball and the Docker image carry them; the image allows PTP 319/320 for the non-root user', () => {
  const p = R('build/publish-linux.sh'), d = R('Dockerfile'), i = R('.dockerignore');
  assert.match(p, /receivers\/out-\$rid/); assert.match(p, /cp -a "\$rcv\/bin\/\." "\$dest\/receivers\/"/);
  assert.match(d, /FROM --platform=\$BUILDPLATFORM rust:1-bookworm AS receivers/);
  assert.match(d, /build\/linux\/build-receivers-linux\.sh "\$RID"/);
  assert.match(d, /COPY --from=receivers \/out\/ \/opt\/wavwiz-premium-server\/receivers\//);
  assert.match(d, /setcap cap_net_bind_service=\+ep "\$\(readlink -f \/usr\/bin\/dotnet\)"/);
  assert.match(d, /ARG RECEIVERS=1/);
  for (const x of ['!build/build-receivers.sh', '!build/linux/build-receivers-linux.sh', '!build/receivers/']) assert.ok(i.includes(x), x);
  assert.match(R('build/linux/wavwiz-premium-server.service')   /* HWMP-173: Premium unit name */, /^AmbientCapabilities=CAP_NET_BIND_SERVICE$/m);
});

test('0.8.0 receivers: server code uses the Linux helper names and Linux hints', () => {
  const sp = R('src/WavWiz.Server/Receivers/SpotifyReceiver.cs'), ap = R('src/WavWiz.Server/Receivers/AirPlayReceiver.cs');
  assert.match(sp, /HookFileName\(bool windows\) => windows \? "wavwiz-hook\.exe" : "wavwiz-hook"/);
  assert.match(sp, /File\.SetUnixFileMode\(dst/);
  assert.match(ap, /OperatingSystem\.IsWindows\(\) \? "wavwiz-airplay\.exe" : "wavwiz-airplay"/);
  assert.match(R('src/WavWiz.Server/Api/DiagnosticsApi.cs'), /ReinstallHint => WavWiz\.Server\.Receivers\.HelperHints\.AntivirusFix\(OperatingSystem\.IsWindows\(\)\)/);
  const o = R('src/WavWiz.Server/AirPlay/AirPlayOutputs.cs');
  assert.match(o, /when \(!OperatingSystem\.IsWindows\(\) && e\.SocketErrorCode == System\.Net\.Sockets\.SocketError\.AccessDenied\)/);
  assert.match(o, /LinuxPtpHint/);
});

test('0.8.0 wavwiz-hook builds with the system C compiler on Linux and forwards a librespot event', { skip: spawnSync('gcc', ['--version']).status === 0 ? false : 'no gcc' }, async () => {
  const d = mkdtempSync(join(tmpdir(), 'wwhook-')), exe = join(d, 'wavwiz-hook');
  try {
    execFileSync('gcc', ['-O2', '-Wall', '-Werror', U('build/receivers/wavwiz-hook.c').pathname, '-o', exe]);
    const sock = createSocket('udp4'); await new Promise(r => sock.bind(0, '127.0.0.1', r));
    const got = new Promise((res, rej) => { sock.on('message', m => res(m.toString())); setTimeout(() => rej(new Error('no datagram')), 3000); });
    execFileSync(exe, [String(sock.address().port), 'tok1'], { env: { ...process.env, PLAYER_EVENT: 'track_changed', NAME: 'A\nB' } });
    const m = await got; sock.close();
    assert.match(m, /^WAVWIZ tok1\n/); assert.match(m, /PLAYER_EVENT=track_changed\n/); assert.match(m, /NAME=A\tB\n/);
  } finally { rmSync(d, { recursive: true, force: true }); }
});
