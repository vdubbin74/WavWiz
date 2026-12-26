// 0.8.0 batch 1: Linux / Pi Player packaging (tarball + .deb + systemd units + firewall helper). No hardware here; see docs/LINUX-PLAYER.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync, mkdtempSync, mkdirSync, writeFileSync, chmodSync, readdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const U = p => new URL('../../' + p, import.meta.url);
const R = p => readFileSync(U(p), 'utf8');
const SCRIPTS = ['build/publish-linux.sh', 'build/linux/install.sh', 'build/linux/install-player.sh', 'build/linux/make-deb.sh', 'build/linux/wavwiz-firewall.sh', 'build/linux/wavwiz-player-system'];

test('0.8.0 Linux Player: scripts are executable and parse (bash -n)', () => {
  for (const s of SCRIPTS) {
    assert.ok(statSync(U(s)).mode & 0o100, s + ' is executable');
    execFileSync('bash', ['-n', U(s).pathname]);
  }
});

test('0.8.0 Linux Player: publish-linux.sh publishes the server AND the player for x64 + arm64, with tarballs and .debs', () => {
  const p = R('build/publish-linux.sh');
  assert.match(p, /RIDS=\(linux-x64 linux-arm64\)/);
  assert.match(p, /src\/WavWiz\.Player\.Linux\/WavWiz\.Player\.Linux\.csproj -c Release -r "\$rid" --self-contained true/);
  assert.match(p, /wavwiz-premium-player\.service build\/linux\/wavwiz-premium-player\.user\.service/);
  assert.match(p, /make-deb\.sh/); assert.match(p, /wavwiz-firewall\.sh/);
  assert.match(R('src/WavWiz.Player.Linux/WavWiz.Player.Linux.csproj'), /<RuntimeIdentifiers>linux-x64;linux-arm64<\/RuntimeIdentifiers>/);
  assert.match(R('src/WavWiz.Player.Linux/WavWiz.Player.Linux.csproj'), /<AssemblyName>wavwiz-player<\/AssemblyName>/);
  assert.match(R('WavWiz.sln'), /WavWiz\.Player\.Linux\.csproj/);
});

test('0.8.0 Linux Player: units - system service runs as its own user in the audio group; unpaired (exit 3) is not restarted', () => {
  const s = R('build/linux/wavwiz-premium-player.service'), u = R('build/linux/wavwiz-premium-player.user.service');   // HWMP-173: Premium unit names
  assert.match(s, /User=wavwiz-player/); assert.match(s, /SupplementaryGroups=audio/); assert.match(s, /WAVWIZ_PLAYER_DIR=\/var\/lib\/wavwiz-premium-player/);
  assert.match(s, /ReadWritePaths=\/var\/lib\/wavwiz-premium-player/); assert.match(s, /WantedBy=multi-user\.target/);
  for (const x of [s, u]) { assert.match(x, /RestartPreventExitStatus=3/); assert.match(x, /ExecStart=\/opt\/wavwiz-premium-player\/wavwiz-player run/); }
  assert.match(u, /WantedBy=default\.target/); assert.doesNotMatch(u, /^User=/m);
  const i = R('build/linux/install-player.sh');
  assert.match(i, /--system/); assert.match(i, /32-bit Raspberry Pi OS is not supported/); assert.match(i, /libpulse0/);
  assert.doesNotMatch(i, /rm -rf "?\$DATA/);
});

test('0.8.0 firewall helper: home-network-only rules for ufw and firewalld, print-only unless --apply, PTP on by default (Premium: AirPlay 2 is on)', () => {
  const f = R('build/linux/wavwiz-firewall.sh');
  assert.match(f, /47900 47943 47901/); assert.match(f, /47902 47903 5353/); assert.match(f, /PTP=1/);   // Premium ports
  assert.match(f, /\[ "\$PTP" = 1 \] && UDP="\$UDP 319 320"/);
  assert.match(f, /ufw \$verb from "\$net"/); assert.match(f, /rich-rule="rule family=ipv4 source address=\$net/);
  assert.match(f, /if \[ "\$APPLY" = 1 \]; then echo "\+ \$\*"; "\$@"; else echo "\$\*"; fi/);
});

test('0.8.0 make-deb.sh builds a player .deb with the units, the commands and the right Depends (dummy payload)', { skip: (() => { try { execFileSync('dpkg-deb', ['--version']); return false; } catch { return 'no dpkg-deb'; } })() }, () => {
  const d = mkdtempSync(join(tmpdir(), 'wwdeb-')), pub = join(d, 'pub'); mkdirSync(pub);
  try {
    writeFileSync(join(pub, 'wavwiz-player'), '#!/bin/sh\n'); writeFileSync(join(pub, 'wavwiz-player-system'), '#!/bin/sh\n');
    chmodSync(join(pub, 'wavwiz-player'), 0o755);
    execFileSync(U('build/linux/make-deb.sh').pathname, ['player', 'linux-arm64', pub, '0.8.0', join(d, 'out')]);
    const deb = join(d, 'out', 'wavwiz-premium-player_0.8.0_arm64.deb');   // HWMP-173: Premium package name
    assert.ok(readdirSync(join(d, 'out')).includes('wavwiz-premium-player_0.8.0_arm64.deb.sha256'));
    const info = execFileSync('dpkg-deb', ['-I', deb]).toString(), files = execFileSync('dpkg-deb', ['-c', deb]).toString();
    assert.match(info, /Architecture: arm64/); assert.match(info, /Depends: .*libasound2t64 \| libasound2/); assert.match(info, /Recommends: libpulse0/);
    for (const f of ['./opt/wavwiz-premium-player/wavwiz-player', './usr/lib/systemd/system/wavwiz-premium-player.service', './usr/lib/systemd/user/wavwiz-premium-player.service', './usr/bin/wavwiz-premium-player ->', './usr/bin/wavwiz-premium-player-system ->'])
      assert.ok(files.includes(f), f);
    assert.match(files, /^drwxr-xr-x root\/root\s+0 \S+ \S+ \.\/$/m);   // package root is 0755, owned by root
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('0.8.0 docs: LINUX-PLAYER.md covers pairing for both service kinds and notes the Pi 4 test', () => {
  const m = R('docs/LINUX-PLAYER.md');
  assert.match(m, /wavwiz-player pair 123456/); assert.match(m, /sudo wavwiz-player-system pair 123456/);
  assert.match(m, /systemctl --user enable --now wavwiz-player/); assert.match(m, /Tested on a Raspberry Pi 4 \(4 GB\)/); assert.doesNotMatch(m, /Not verified on real hardware yet/);
  assert.match(R('docs/RASPBERRY-PI.md'), /LINUX-PLAYER\.md/);
});
