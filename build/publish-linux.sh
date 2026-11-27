#!/usr/bin/env bash
# F166: publish WavWiz for Linux.  0.8.0: also the WavWiz Player (a speaker) and .deb packages.
#   build/publish-linux.sh [linux-x64|linux-arm64|all] [server|player|both]   (defaults: all, both)
# Output per rid: out/linux/<rid>/wavwiz-server/ + out/linux/wavwiz-server-<version>-<rid>.tar.gz (+ .deb when dpkg-deb exists)
#                 out/linux/<rid>/wavwiz-player/ + out/linux/wavwiz-player-<version>-<rid>.tar.gz (+ .deb)
# Self-contained (no .NET install needed on the target). The server needs ffmpeg on the target (install.sh / the .deb pull it in).
# 0.7.0: linux-arm64 = Raspberry Pi OS 64-bit (Pi 4 / Pi 5), see docs/RASPBERRY-PI.md. The tarballs carry the install script + systemd units.
set -euo pipefail
cd "$(dirname "$0")/.."
VER=$(sed -n 's:.*<WavWizVersion>\(.*\)</WavWizVersion>.*:\1:p' Directory.Build.props)
RIDS=("${1:-all}"); [[ "${RIDS[0]}" == all ]] && RIDS=(linux-x64 linux-arm64)
WHAT="${2:-both}"
pack() {   # pack <rid> <name>
  local rid=$1 name=$2
  tar --owner=0 --group=0 -C "out/linux/$rid" -czf "out/linux/$name-$VER-$rid.tar.gz" "$name"
  (cd out/linux && sha256sum "$name-$VER-$rid.tar.gz" > "$name-$VER-$rid.tar.gz.sha256")
  echo "-> out/linux/$name-$VER-$rid.tar.gz"
  if command -v dpkg-deb >/dev/null; then build/linux/make-deb.sh "${name#wavwiz-}" "$rid" "out/linux/$rid/$name" "$VER" out/linux; else echo "(dpkg-deb not found: no .deb)"; fi
}
for rid in "${RIDS[@]}"; do
  if [[ "$WHAT" == server || "$WHAT" == both ]]; then
    dest="out/linux/$rid/wavwiz-server"; rm -rf "$dest"
    dotnet publish src/WavWiz.Server/WavWiz.Server.csproj -c Release -r "$rid" --self-contained true -p:PublishSingleFile=false -p:DebugType=none -o "$dest"
    cp build/linux/wavwiz-server.service "$dest/"
    install -m 0755 build/linux/install.sh "$dest/install.sh"
    install -m 0755 build/linux/wavwiz-firewall.sh "$dest/wavwiz-firewall.sh"
    # 0.8.0: AirPlay 1 receiver + Spotify Connect helpers (build/build-receivers.sh $rid first); without them the server runs, minus those two
    rcv="${WAVWIZ_TOOLS_CACHE:-.cache}/receivers/out-$rid"
    if [ -x "$rcv/bin/wavwiz-airplay" ] && [ -x "$rcv/bin/librespot" ]; then
      mkdir -p "$dest/receivers"; cp -a "$rcv/bin/." "$dest/receivers/"; cp -a "$rcv/source" "$dest/receivers/source"; cp "$rcv/VERSIONS.txt" "$dest/receivers/"
    else echo "WARNING: no receivers for $rid in $rcv (run build/build-receivers.sh $rid): this tarball has no AirPlay receiver / Spotify Connect" >&2; fi
    chmod 0755 "$dest/wavwiz-server"
    pack "$rid" wavwiz-server
  fi
  if [[ "$WHAT" == player || "$WHAT" == both ]]; then
    dest="out/linux/$rid/wavwiz-player"; rm -rf "$dest"
    dotnet publish src/WavWiz.Player.Linux/WavWiz.Player.Linux.csproj -c Release -r "$rid" --self-contained true -p:PublishSingleFile=false -p:DebugType=none -o "$dest"
    cp build/linux/wavwiz-player.service build/linux/wavwiz-player.user.service "$dest/"
    install -m 0755 build/linux/install-player.sh "$dest/install-player.sh"
    install -m 0755 build/linux/wavwiz-player-system "$dest/wavwiz-player-system"
    chmod 0755 "$dest/wavwiz-player"
    pack "$rid" wavwiz-player
  fi
done
