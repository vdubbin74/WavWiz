// 0.7.0 Raspberry Pi / linux-arm64 packaging: the build files and docs stay consistent (no hardware here; see docs/RASPBERRY-PI.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
const R = p => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

test('0.7.0 Pi: Dockerfile cross-builds amd64 + arm64 from the build CPU; runtime is the multi-arch aspnet:10.0; APT_HTTPS is opt-in', () => {
  const d = R('Dockerfile');
  assert.match(d, /FROM --platform=\$BUILDPLATFORM mcr\.microsoft\.com\/dotnet\/sdk:10\.0 AS build/);
  assert.match(d, /amd64\) RID=linux-x64;; arm64\) RID=linux-arm64;;/);
  assert.match(d, /FROM mcr\.microsoft\.com\/dotnet\/aspnet:10\.0 AS runtime/);
  assert.match(d, /ARG APT_HTTPS=0/);
  assert.match(d, /network_mode|5353\/udp/);
  assert.match(R('src/WavWiz.Server/WavWiz.Server.csproj'), /<RuntimeIdentifiers>[^<]*linux-arm64/);
});

test('0.7.0 Pi: the tarball carries install.sh + the systemd unit; install.sh refuses 32-bit Pi OS and never touches /var/lib/wavwiz data', () => {
  const p = R('build/publish-linux.sh'), i = R('build/linux/install.sh'), u = R('build/linux/wavwiz-premium-server.service')   /* HWMP-173: Premium unit name */;
  assert.match(p, /install -m 0755 build\/linux\/install\.sh "\$dest\/install\.sh"/);
  assert.match(p, /sha256sum/);
  assert.ok(statSync(new URL('../../build/linux/install.sh', import.meta.url)).mode & 0o100, 'install.sh is executable');
  assert.match(i, /32-bit Raspberry Pi OS is not supported/);
  assert.match(i, /b700\) want=aarch64;; 3e00\) want=x86_64;;/);
  assert.match(i, /libicu\[0-9\]\+/); assert.match(i, /libssl3t64/); assert.match(i, /tzdata/);   // self-contained .NET needs ICU + OpenSSL (Debian 13 has no ICU by default)
  assert.match(i, /--uninstall/); assert.doesNotMatch(i, /rm -rf "?\$DATA/);
  assert.match(u, /Environment=WAVWIZ_HEADLESS=1/); assert.match(u, /ReadWritePaths=\/var\/lib\/wavwiz-premium/);
  assert.match(u, /^AmbientCapabilities=CAP_NET_BIND_SERVICE$/m);   // 0.8.0: on by default (AirPlay 2 PTP ports 319/320)
});

test('0.7.0 Pi: docs are honest — published, tested on a Raspberry Pi 4, 32-bit unsupported; CHANGELOG has 0.7.0', () => {
  const pi = R('docs/RASPBERRY-PI.md');
  assert.match(pi, /Tested on a Raspberry Pi 4 \(4 GB\)/);
  assert.doesNotMatch(pi, /not yet verified on real Raspberry Pi hardware/);
  assert.match(pi, /32-bit Raspberry Pi OS is not supported/);
  assert.match(pi, /avahi-daemon/);
  const docker = R('docs/DOCKER.md');
  assert.match(docker, /Published image/);
  assert.match(docker, /docker\.io\/vdubbin74\/wavwiz-server/);
  assert.match(docker, /tested on a Raspberry Pi 4 \(4 GB\)/);
  assert.doesNotMatch(docker, /not yet verified on real Pi hardware/);
  assert.doesNotMatch(docker, /not on Docker Hub yet/);
  assert.match(R('docs/LINUX.md'), /RASPBERRY-PI\.md/);
  assert.match(R('docs/LINUX.md'), /Tested on a Raspberry Pi 4 \(4 GB\)/);
  assert.match(R('CHANGELOG.md'), /## \[0\.7\.0\] - 2026-11-13 \(beta\)[\s\S]*Raspberry Pi[\s\S]*## \[0\.6\.8\]/);
});
