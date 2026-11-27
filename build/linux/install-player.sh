#!/usr/bin/env bash
# 0.8.0: install / upgrade the WavWiz Player (a speaker) from this unpacked tarball (Linux x64, Raspberry Pi OS 64-bit).
#   tar -xzf wavwiz-player-<ver>-linux-arm64.tar.gz && sudo ./wavwiz-player/install-player.sh [--system]
# Default (desktop): installs /opt/wavwiz-player, the "wavwiz-player" command and a systemd USER service; then, as yourself:
#   wavwiz-player pair <code> && systemctl --user enable --now wavwiz-player
# --system (Pi OS Lite / a box that is only a speaker): also creates the "wavwiz-player" system user and the system service; then:
#   sudo wavwiz-player-system pair <code> && sudo systemctl enable --now wavwiz-player
# Other options: --no-apt (skip apt-get)   --uninstall (remove program + units; keeps settings)
set -euo pipefail
SRC="$(cd "$(dirname "$0")" && pwd)"; DEST=/opt/wavwiz-player; DATA=/var/lib/wavwiz-player
SYSTEM=0; APT=1; UNINSTALL=0
for a in "$@"; do case "$a" in --system) SYSTEM=1;; --no-apt) APT=0;; --uninstall) UNINSTALL=1;; -h|--help) sed -n '2,9p' "$0"; exit 0;; *) echo "unknown option $a" >&2; exit 2;; esac; done
[ "$(id -u)" = 0 ] || { echo "Run with sudo: sudo $0 $*" >&2; exit 1; }

if [ "$UNINSTALL" = 1 ]; then
  systemctl disable --now wavwiz-player 2>/dev/null || true
  rm -f /etc/systemd/system/wavwiz-player.service /etc/systemd/user/wavwiz-player.service /usr/local/bin/wavwiz-player /usr/local/bin/wavwiz-player-system
  systemctl daemon-reload 2>/dev/null || true; rm -rf "$DEST" "$DEST.prev"
  echo "WavWiz Player removed. Settings stay in $DATA and ~/.config/wavwiz-player (delete them yourself if you want)."; exit 0
fi

[ -f "$SRC/wavwiz-player" ] || { echo "Run this from the unpacked wavwiz-player folder." >&2; exit 1; }
arch="$(uname -m)"; want=""
case "$(head -c 20 "$SRC/wavwiz-player" | od -An -tx1 | tr -d ' \n' | cut -c37-40)" in b700) want=aarch64;; 3e00) want=x86_64;; esac
if [ -n "$want" ] && [ "$arch" != "$want" ]; then
  echo "This package is for $want but this machine is $arch." >&2
  { [ "$arch" = armv7l ] || [ "$arch" = armv6l ]; } && echo "32-bit Raspberry Pi OS is not supported: install Raspberry Pi OS (64-bit) on a Pi 3/4/5 (a Pi 3 is low-end: FIR filters are not advised)." >&2
  exit 1
fi

# OS packages: ALSA (always), libpulse0 for desktop capture through PipeWire / PulseAudio, and what a self-contained .NET app needs.
if [ "$APT" = 1 ] && command -v apt-get >/dev/null; then
  apt-get update -qq
  asound="$(apt-cache pkgnames libasound2 2>/dev/null | grep -qx libasound2t64 && echo libasound2t64 || echo libasound2)"
  DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends ca-certificates libstdc++6 libgcc-s1 "$asound" libpulse0
fi

systemctl stop wavwiz-player 2>/dev/null || true
if [ "$SRC" != "$DEST" ]; then [ -d "$DEST" ] && { rm -rf "$DEST.prev"; mv "$DEST" "$DEST.prev"; }; cp -a "$SRC" "$DEST"; fi
chown -R root:root "$DEST"; chmod 0755 "$DEST/wavwiz-player" "$DEST/wavwiz-player-system"
ln -sf "$DEST/wavwiz-player" /usr/local/bin/wavwiz-player
install -d /etc/systemd/user && install -m 0644 "$DEST/wavwiz-player.user.service" /etc/systemd/user/wavwiz-player.service

if [ "$SYSTEM" = 1 ]; then
  id wavwiz-player >/dev/null 2>&1 || useradd --system --home-dir "$DATA" --shell /usr/sbin/nologin wavwiz-player
  getent group audio >/dev/null && usermod -aG audio wavwiz-player
  install -d -m 0700 -o wavwiz-player -g wavwiz-player "$DATA"
  install -m 0755 "$DEST/wavwiz-player-system" /usr/local/bin/wavwiz-player-system
  install -m 0644 "$DEST/wavwiz-player.service" /etc/systemd/system/wavwiz-player.service
  systemctl daemon-reload
  echo "Installed. Pair it:   sudo wavwiz-player-system pair <6-digit code>   (Settings > Devices > Pair a phone or a PC player)"
  echo "Then start it:        sudo systemctl enable --now wavwiz-player       (log: journalctl -u wavwiz-player)"
else
  systemctl daemon-reload
  echo "Installed. As yourself (not sudo):"
  echo "  wavwiz-player pair <6-digit code>            (Settings > Devices > Pair a phone or a PC player; or: wavwiz-player request)"
  echo "  systemctl --user enable --now wavwiz-player  (log: journalctl --user -u wavwiz-player)"
fi
