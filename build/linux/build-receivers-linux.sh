#!/usr/bin/env bash
# 0.8.0: the receiver helpers for Linux (x64 or arm64 / Raspberry Pi), same sources and pins as the Windows build (build/build-receivers.sh):
#   wavwiz-airplay = shairplay (LGPL-2.1+, pinned commit, unmodified) + build/receivers/wavwiz-airplay.c (MIT)   -> AirPlay 1 / RAOP receiver
#   librespot      = librespot (MIT, pinned tag; same two WavWiz patches) with the pipe backend + built-in zeroconf/mDNS, rustls + OS CA store
#   wavwiz-hook    = build/receivers/wavwiz-hook.c (MIT; librespot --onevent forwarder)
#   build/linux/build-receivers-linux.sh <linux-x64|linux-arm64>
# Needs: gcc (or aarch64-linux-gnu-gcc for arm64 on an x64 machine), git, python3, rustup/cargo (installed into the tools cache if missing).
# Dynamically linked against glibc only; build on a system no newer than the oldest target (Debian 12 / Pi OS bookworm, glibc 2.36).
# Output: $WAVWIZ_TOOLS_CACHE/receivers/out-<rid>/{bin,source,VERSIONS.txt}; build/publish-linux.sh and the Dockerfile copy bin/ into receivers/.
set -euo pipefail
rid="${1:?linux-x64 or linux-arm64}"
here="$(cd "$(dirname "$0")/.." && pwd)"; cache="${WAVWIZ_TOOLS_CACHE:-$here/../.cache}/receivers"; out="$cache/out-$rid"
SHAIRPLAY_COMMIT=$(sed -n 's/^SHAIRPLAY_COMMIT=//p' "$here/build-receivers.sh"); LIBRESPOT_TAG=$(sed -n 's/^LIBRESPOT_TAG=//p' "$here/build-receivers.sh")
case "$rid" in
  linux-x64) triple=x86_64-unknown-linux-gnu; gnu=x86_64-linux-gnu;;
  linux-arm64) triple=aarch64-unknown-linux-gnu; gnu=aarch64-linux-gnu;;
  *) echo "unsupported rid $rid" >&2; exit 2;;
esac
# native compiler when the build machine is the target CPU, else the cross compiler
host="$(uname -m)"; CC=gcc; STRIP=strip
if { [ "$rid" = linux-arm64 ] && [ "$host" != aarch64 ]; } || { [ "$rid" = linux-x64 ] && [ "$host" != x86_64 ]; }; then CC="$gnu-gcc"; STRIP="$gnu-strip"; fi
command -v "$CC" >/dev/null || { echo "$CC not found (Debian: apt install gcc-${gnu/_/-} / gcc)" >&2; exit 1; }
mkdir -p "$cache" "$out/bin" "$out/source"; cd "$cache"

[ -d shairplay ] || git clone -q https://github.com/juhovh/shairplay.git
git -C shairplay checkout -q "$SHAIRPLAY_COMMIT"
L=shairplay/src/lib
"$CC" -O2 -s -Wno-incompatible-pointer-types -Wno-int-conversion -D_GNU_SOURCE -I shairplay/include -I shairplay/include/shairplay -I $L -I $L/crypto -I $L/alac -I $L/curve25519 -I $L/ed25519 \
  "$here/receivers/wavwiz-airplay.c" \
  $L/base64.c $L/digest.c $L/http_parser.c $L/http_request.c $L/http_response.c $L/httpd.c $L/logger.c $L/netutils.c $L/raop.c $L/raop_buffer.c \
  $L/raop_rtp.c $L/rsakey.c $L/rsapem.c $L/sdp.c $L/aes_ctr.c $L/pairing.c $L/utils.c $L/fairplay_dummy.c $L/plist.c \
  $L/crypto/bigint.c $L/crypto/aes.c $L/crypto/hmac.c $L/crypto/md5.c $L/crypto/rc4.c $L/crypto/sha1.c $L/alac/alac.c $L/curve25519/curve25519-donna.c \
  $L/ed25519/add_scalar.c $L/ed25519/fe.c $L/ed25519/ge.c $L/ed25519/keypair.c $L/ed25519/sc.c $L/ed25519/seed.c $L/ed25519/sha512.c $L/ed25519/sign.c $L/ed25519/verify.c \
  -o "$out/bin/wavwiz-airplay" -lpthread -lm
cp shairplay/airport.key "$out/bin/airport.key"
git -C shairplay archive --format=tar.gz --prefix=shairplay-$SHAIRPLAY_COMMIT/ -o "$out/source/shairplay-$SHAIRPLAY_COMMIT.tar.gz" HEAD
cp shairplay/LICENSE "$out/source/shairplay-LICENSE.txt"
"$CC" -O2 -s "$here/receivers/wavwiz-hook.c" -o "$out/bin/wavwiz-hook"

[ -d librespot ] || git clone -q https://github.com/librespot-org/librespot.git
git -C librespot fetch -q --tags || true; git -C librespot checkout -q -f "$LIBRESPOT_TAG"; git -C librespot archive --format=tar.gz --prefix=librespot-$LIBRESPOT_TAG/ -o "$out/source/librespot-$LIBRESPOT_TAG.tar.gz" HEAD
export RUSTUP_HOME="${RUSTUP_HOME:-$cache/../rustup}" CARGO_HOME="${CARGO_HOME:-$cache/../cargo}"; export PATH="$CARGO_HOME/bin:$PATH"
command -v cargo >/dev/null || { curl -fsSL https://sh.rustup.rs | sh -s -- -y --profile minimal --no-modify-path; }
rustup target add "$triple" >/dev/null
TU=$(echo "$triple" | tr 'a-z-' 'A-Z_'); export "CARGO_TARGET_${TU}_LINKER=$CC" "CC_${triple//-/_}=$CC"
( cd librespot && cargo fetch -q --target "$triple" )
src=$(ls -d "$CARGO_HOME"/registry/src/*/libmdns-0.10.1 | head -1); rm -rf libmdns-patched; cp -r "$src" libmdns-patched
python3 "$here/receivers/libmdns-join-any.py" libmdns-patched/src/address_family.rs
python3 "$here/receivers/librespot-zeroconf-nonfatal.py" librespot/discovery/src/lib.rs
git -C librespot diff > "$out/source/librespot-wavwiz.patch"
( cd librespot && cargo build --release --target "$triple" --no-default-features --features "rustls-tls-native-roots,with-libmdns" --config "patch.crates-io.libmdns.path=\"$cache/libmdns-patched\"" )
tar czf "$out/source/libmdns-0.10.1-wavwiz-patched.tar.gz" libmdns-patched
cp "librespot/target/$triple/release/librespot" "$out/bin/librespot"; "$STRIP" "$out/bin/librespot" || true
cp librespot/LICENSE "$out/source/librespot-LICENSE.txt"
chmod 0755 "$out/bin/wavwiz-airplay" "$out/bin/wavwiz-hook" "$out/bin/librespot"
echo "shairplay $SHAIRPLAY_COMMIT; librespot $LIBRESPOT_TAG (rustls-tls-native-roots); $rid" > "$out/VERSIONS.txt"
ls -l "$out/bin"
