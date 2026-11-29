#!/usr/bin/env bash
# 0.8.0: Debian packages (amd64 / arm64) from the published folders made by build/publish-linux.sh.
#   build/linux/make-deb.sh <server|player> <rid> <publish-folder> <version> <out-dir>
# Layout: /opt/wavwiz-<pkg>/ (program), systemd units in /usr/lib/systemd/{system,user}/, commands in /usr/bin/. Nothing is enabled by
# default (the server unit is enabled + started by postinst like install.sh does; the player needs pairing first). Built with dpkg-deb only.
set -euo pipefail
pkg=$1 rid=$2 pub=$3 ver=$4 out=$5
case "$rid" in linux-x64) arch=amd64;; linux-arm64) arch=arm64;; *) echo "unsupported rid $rid" >&2; exit 2;; esac
here="$(cd "$(dirname "$0")" && pwd)"; root="$(mktemp -d)"; trap 'rm -rf "$root"' EXIT
chmod 0755 "$root"; name="wavwiz-$pkg"; install -d "$root/DEBIAN" "$root/opt" "$root/usr/bin" "$root/usr/lib/systemd/system"
cp -a "$pub" "$root/opt/$name"
ln -s "/opt/$name/$name" "$root/usr/bin/$name"
if [ "$pkg" = server ]; then
  install -m 0644 "$here/wavwiz-server.service" "$root/usr/lib/systemd/system/wavwiz-server.service"
  depends="ffmpeg, ca-certificates, tzdata, libgssapi-krb5-2, libstdc++6, libgcc-s1, libssl3t64 | libssl3, libasound2t64 | libasound2, libicu76 | libicu74 | libicu72"
  desc="WavWiz music server (headless): multi-room synced playback, library, web app"
  cat > "$root/DEBIAN/postinst" <<'P'
#!/bin/sh
set -e
if [ "$1" = configure ]; then
  id wavwiz >/dev/null 2>&1 || useradd --system --home-dir /var/lib/wavwiz --shell /usr/sbin/nologin wavwiz
  getent group audio >/dev/null && usermod -aG audio wavwiz || true
  install -d -m 0750 -o wavwiz -g wavwiz /var/lib/wavwiz
  if [ -d /run/systemd/system ]; then
    systemctl daemon-reload
    systemctl enable wavwiz-server >/dev/null 2>&1 || true
    systemctl restart wavwiz-server || true
  fi
  http_port=47800
  ev=$(systemctl show -p Environment wavwiz-server --value 2>/dev/null || true)
  p=$(printf '%s' "$ev" | grep -oE 'WAVWIZ_HTTP_PORT=[0-9]+' | tail -1 | cut -d= -f2 || true)
  [ -n "$p" ] && http_port=$p
  echo "WavWiz server: open http://$(hostname -I 2>/dev/null | awk '{print $1}'):${http_port}/ (first-time code: sudo cat /var/lib/wavwiz/claim.txt)"
  echo "Firewall: sudo /opt/wavwiz-server/wavwiz-firewall.sh   (prints the ufw / firewalld commands; --apply to run them)"
fi
P
  cat > "$root/DEBIAN/prerm" <<'P'
#!/bin/sh
set -e
if [ -d /run/systemd/system ] && [ "$1" = remove ]; then systemctl disable --now wavwiz-server >/dev/null 2>&1 || true; fi
P
else
  install -d "$root/usr/lib/systemd/user"
  install -m 0644 "$here/wavwiz-player.service" "$root/usr/lib/systemd/system/wavwiz-player.service"
  install -m 0644 "$here/wavwiz-player.user.service" "$root/usr/lib/systemd/user/wavwiz-player.service"
  ln -s "/opt/$name/wavwiz-player-system" "$root/usr/bin/wavwiz-player-system"
  depends="libstdc++6, libgcc-s1, ca-certificates, libasound2t64 | libasound2"; recommends="Recommends: libpulse0"
  desc="WavWiz Player: makes this Linux PC or Raspberry Pi a synced WavWiz speaker"
  cat > "$root/DEBIAN/postinst" <<'P'
#!/bin/sh
set -e
if [ "$1" = configure ]; then
  id wavwiz-player >/dev/null 2>&1 || useradd --system --home-dir /var/lib/wavwiz-player --shell /usr/sbin/nologin wavwiz-player
  getent group audio >/dev/null && usermod -aG audio wavwiz-player || true
  install -d -m 0700 -o wavwiz-player -g wavwiz-player /var/lib/wavwiz-player
  [ -d /run/systemd/system ] && systemctl daemon-reload || true
  echo "WavWiz Player installed. Desktop: wavwiz-player pair <code> && systemctl --user enable --now wavwiz-player"
  echo "Speaker-only Pi: sudo wavwiz-player-system pair <code> && sudo systemctl enable --now wavwiz-player"
fi
P
  cat > "$root/DEBIAN/prerm" <<'P'
#!/bin/sh
set -e
if [ -d /run/systemd/system ] && [ "$1" = remove ]; then systemctl disable --now wavwiz-player >/dev/null 2>&1 || true; fi
P
fi
chmod 0755 "$root/DEBIAN/postinst" "$root/DEBIAN/prerm"
size=$(du -sk "$root/opt" | cut -f1)
cat > "$root/DEBIAN/control" <<C
Package: $name
Version: $ver
Architecture: $arch
Maintainer: WavWiz <noreply@wavwiz.invalid>
Installed-Size: $size
Depends: $depends
${recommends:-}
Section: sound
Priority: optional
Homepage: https://github.com/vdubbin74/WavWiz
Description: $desc
 Self-contained build (no .NET install needed). See /opt/$name and docs/LINUX.md.
C
sed -i '/^$/d' "$root/DEBIAN/control"
mkdir -p "$out"; deb="$out/${name}_${ver}_${arch}.deb"
dpkg-deb --root-owner-group -Zxz --build "$root" "$deb" >/dev/null
(cd "$out" && sha256sum "$(basename "$deb")" > "$(basename "$deb").sha256")
echo "-> $deb"
