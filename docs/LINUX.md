# WavWiz server on Linux without Docker (0.8.0, F166)

Headless server. 0.7.0: the machine's own sound card (ALSA: analog, HDMI, USB DAC) is a WavWiz speaker; also pair a Windows Player,
phone/browser, Cast or AirPlay speakers.

**Supported:** **64-bit Intel/AMD** (`linux-x64` / `amd64`) on a Linux host such as a NAS or mini PC, and **64-bit ARM** (`linux-arm64`) for Raspberry Pi 3/4/5 (64-bit OS; Pi 4/5 recommended, a Pi 3 is low-end and FIR filters are not advised). GitHub Releases ship both tarballs, and the Docker Hub image is a multi-arch `linux/amd64` + `linux/arm64` manifest.

**ARM64 / Raspberry Pi:** `build/publish-linux.sh linux-arm64` produces a self-contained tarball for 64-bit Raspberry Pi OS (Pi 3/4/5; Pi 4/5 recommended) with `install.sh` and the systemd unit. Smoke-tested under QEMU only and **not yet verified on real Pi hardware**. See [RASPBERRY-PI.md](RASPBERRY-PI.md).
For flashing a Pi, copying the `.deb` packages from Windows PowerShell, and running a second test server on 488xx ports, see
[RASPBERRY-PI-HEADLESS.md](RASPBERRY-PI-HEADLESS.md).

## Build

```sh
build/publish-linux.sh linux-x64   # supported target (self-contained; no .NET needed on the host)
build/publish-linux.sh             # both linux-x64 and linux-arm64
build/publish-linux.sh linux-arm64 # Raspberry Pi 3/4/5 (64-bit OS) tarball only — not hardware-verified yet
```
Output: `out/linux/wavwiz-server-<version>-<rid>.tar.gz` (+ `.sha256`). The tarball contains `install.sh` and `wavwiz-server.service`. Official GitHub releases ship the Windows installer and the `linux-x64` and `linux-arm64` tarballs; this script rebuilds the tarballs from source.

## Install (systemd)

Easiest (x64 or arm64): `tar -xzf wavwiz-server-<version>-<rid>.tar.gz && sudo ./wavwiz-server/install.sh` (installs ffmpeg and the .NET runtime libraries such as ICU and OpenSSL, the `wavwiz` user, `/opt/wavwiz-server` and the service; `--uninstall` removes it and keeps `/var/lib/wavwiz`). By hand, for the `linux-x64` build:

```sh
sudo apt install ffmpeg ca-certificates tzdata libgssapi-krb5-2 libicu76 libssl3t64 libasound2t64   # Debian 12/Ubuntu 22.04: libicu72 libssl3 libasound2 (Ubuntu 24.04: libicu74 libssl3t64 libasound2t64)
sudo useradd --system --home /var/lib/wavwiz --shell /usr/sbin/nologin wavwiz
sudo usermod -aG audio wavwiz      # 0.7.0 local audio output (the unit also sets SupplementaryGroups=audio)
sudo tar -C /opt -xzf wavwiz-server-<version>-linux-x64.tar.gz
sudo install -d -o wavwiz -g wavwiz /var/lib/wavwiz
sudo cp /opt/wavwiz-server/wavwiz-server.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now wavwiz-server
journalctl -u wavwiz-server     # claim code
```

Run by hand: `WAVWIZ_DATA=~/wavwiz-data WAVWIZ_BIND=0.0.0.0 WAVWIZ_ALLOW_ALL_INTERFACES=1 /opt/wavwiz-server/wavwiz-server`
(or `--data-dir <path> --bind <lan-ip>`). Default data folder without settings: `~/.local/share/WavWiz-server`.

## First run, ports, music

Same as Docker, see [DOCKER.md](DOCKER.md): 15-minute LAN claim window or the code in `<data>/claim.txt`; ports 47800/47443/47801 TCP, 47802/47803/5353 UDP (open them in ufw/firewalld for your LAN); music = any readable folder (mount NAS shares at the OS level; `sudo wavwiz-server add-share`, see [LINUX-SHARES.md](LINUX-SHARES.md)). For a trusted phone Home Screen icon, see [HTTPS and the phone Home Screen](#https-and-the-phone-home-screen).

Saved passwords (remote libraries) use AES with `<data>/secret.key` (0600), weaker than Windows DPAPI.

## Local audio output (0.7.0)

With a sound card the server adds itself as a speaker named after the machine, with one Output per ALSA playback device
(`plughw:CARD=<id>,DEV=<n>`, tagged ANALOG / HDMI / USB / TOSLINK) plus "System default output". Volume, mute, delay, EQ and sync are the
normal speaker controls. `WAVWIZ_LOCAL_AUDIO=auto|on|off` (or `"localAudio"` in `server.json`), `WAVWIZ_ALSA_DEVICES="softvol;dmixed"` (or
`"alsaDevices": [...]`) for PCMs from `/etc/asound.conf`. On a desktop with PipeWire/PulseAudio the user session may hold the card:
choose "System default output" or run headless. Help > Diagnostics > "This machine's speakers (ALSA)" shows what was found. Not yet verified on real
hardware (tested with ALSA's null and file devices).

## Network shares (SMB and NFS)

Linux does not use the Windows **Network share logins** box. Mount the share on the server, then add the mount path in Settings > Library.
Run `sudo wavwiz-server add-share` (SMB or NFS, hidden password prompt, root-only credentials, a `_netdev,nofail` fstab line that is never duplicated).
Use a dedicated read-only account, share only the Music folder, and set `domain=` to the PC name for a local Windows account. If a `.local` name does not resolve, use the IP address. Full steps and troubleshooting: [LINUX-SHARES.md](LINUX-SHARES.md).

## HTTPS and the phone Home Screen

The Linux and Pi server turns HTTPS on automatically the first time it starts (it is not loopback-only). WavWiz makes a small local certificate authority and a server certificate that already includes `localhost`, `wavwiz.local`, this machine's hostname, and `hostname.local`.

A phone Home Screen icon stays **Not secure** until that phone trusts the WavWiz certificate. On the server, print the addresses and the trust steps:

```sh
sudo wavwiz-server https
```

Then, on the phone (Safari on iPhone), open the set-up page from Settings > Devices > Phone & HTTPS (or the `/phone` URL the command prints), install the certificate, and — on iPhone — also turn trust on under Settings > General > About > Certificate Trust Settings. After that, open the HTTPS address; the Home Screen app should show a lock, not Not secure.

Music and ordinary controls keep working over HTTP. The secure connection is required for the phone microphone (calibration, Announce, Check with phone) and for a trusted Home Screen icon.

## Limitations

CD ripping is hidden. AirPlay 2 / Sonos speaker output is Windows-only (AirPlay 1 works). Network share passwords are not stored in the Windows login box; use [add-share](LINUX-SHARES.md) instead. 0.8.0: the tarball and `.deb` include the AirPlay 1 receiver and
Spotify Connect, a USB mic on the server can calibrate, and a Linux PC or Pi can be a speaker with the [WavWiz Player](LINUX-PLAYER.md).
