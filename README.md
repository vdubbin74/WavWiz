<p align="center">
  <img src="assets/logo/wavwiz-256.png" width="128" alt="WavWiz logo">
</p>

# WavWiz

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Beta](https://img.shields.io/badge/status-public%20beta-orange.svg)](CHANGELOG.md)
[![Website](https://img.shields.io/badge/website-wavwiz.com-0b1020.svg)](https://wavwiz.com)

**Multi-zone audio for Windows.**

WavWiz is a free, MIT-licensed multi-zone music system. Run the server on an always-on Windows PC (or an optional Linux/Docker server on 64-bit Intel/AMD or a Raspberry Pi 3/4/5 with a 64-bit OS; Pi 4/5 recommended) and play through Windows WavWiz Players or any modern browser on phones, tablets, Macs and Linux PCs, with no app to install. Zones can play different music or link for sync. Each speaker gets its own delay, volume and EQ. Sources: local folders, NAS shares, internet radio, Subsonic/Navidrome. AirPlay in from iPhone, iPad and Mac; AirPlay 1 speaker output; AirPlay 2 output is experimental and off by default (HomePod and Apple TV unsupported). No cloud account, no analytics, no telemetry, and WavWiz doesn't open ports to the internet. (Internet radio, tag and cover lookups, online album covers and artist photos (which you can switch off), and the optional Spotify Connect reach the internet.)

> **Public beta.** Expect rough edges and frequent updates. The Windows installer is not code-signed yet (SmartScreen may warn; SHA-256 checksums are on the release). Please report bugs via [GitHub Issues](https://github.com/vdubbin74/WavWiz/issues).

**Download:** [latest Windows release](https://github.com/vdubbin74/WavWiz/releases/latest) · **Docker (amd64 and arm64 server):** [`vdubbin74/wavwiz-server`](https://hub.docker.com/r/vdubbin74/wavwiz-server) · **Website:** [wavwiz.com](https://wavwiz.com) · **Docs:** [First run](docs/FIRST-RUN.md) · [Known issues](KNOWN-ISSUES.md) · [Audio inputs / This PC's sound](docs/AUDIO-INPUTS.md) · [Docker](docs/DOCKER.md) · [Raspberry Pi](docs/RASPBERRY-PI.md) · [Home Assistant](docs/HOME-ASSISTANT.md)

---

## Screenshots

![WavWiz 0.5.0 main window: the library, the live LED EQ, the playlist, the compact Now Playing bar and six zones of speakers, each zone playing its own music](docs/img/wavwiz-main.png)

| Zones and speakers | Master volume | Jukebox zone |
| --- | --- | --- |
| ![Expanded Devices: scenes and schedules on the left, zone settings in the middle and every zone with its speakers on the right](docs/img/wavwiz-devices-zones.png) | ![Master volume mixer: the Everywhere slider on top, then each zone and its speakers](docs/img/wavwiz-master-volume.png) | ![Jukebox zone settings: its own queue and volume, and the speakers it plays on](docs/img/wavwiz-jukebox.png) |

| Speaker settings | Sound (EQ) with Lock EQ | Settings > Appearance > Theme |
| --- | --- | --- |
| ![Settings for one speaker in a zone: move to zone, profile, volume, max volume, delay, balance, bass, treble, its own LED EQ and output](docs/img/wavwiz-device-settings.png) | ![The full-screen 10-band LED EQ with Lock EQ on](docs/img/wavwiz-eq-lock.png) | ![Settings > Appearance with the theme cards](docs/img/wavwiz-appearance-theme.png) |

**Hover menus: the Sleep timer times appear when you hover over it**

![Playback menu with the Sleep timer submenu open: 15, 30, 45 and 60 minutes, End of song and Off](docs/img/wavwiz-menu-hover.png)

**Compact Now Playing bar: everything on one line**

![Compact Now Playing bar with cover, title, progress and every control on one line](docs/img/wavwiz-minimized-bar.png)

| Phone (browser) | Music folders |
| --- | --- |
| ![Now Playing on a phone, controlling the Kitchen zone](docs/img/wavwiz-phone.png) | ![Settings > Library: library view options and the music folders on the server PC](docs/img/wavwiz-settings-library.png) |

**Visualizers**

| Graphic EQ | Ring | Speaker cone | VU meters |
| --- | --- | --- | --- |
| ![Graphic EQ visualizer](docs/img/wavwiz-viz-graphic-eq.png) | ![Ring visualizer](docs/img/wavwiz-viz-ring.png) | ![Speaker cone visualizer](docs/img/wavwiz-viz-speaker-cone.png) | ![VU meters visualizer](docs/img/wavwiz-viz-vu-meters.png) |

**Themes**

| Ember | Arctic | Pepecoin | Violet Pulse |
| --- | --- | --- | --- |
| ![Ember theme](docs/img/wavwiz-theme-ember.png) | ![Arctic theme](docs/img/wavwiz-theme-arctic.png) | ![Pepecoin theme](docs/img/wavwiz-theme-pepecoin.png) | ![Violet Pulse theme](docs/img/wavwiz-theme-violet-pulse.png) |

**Installer**

![WavWiz Setup, welcome page](docs/img/wavwiz-installer.png)

---

## Who it's for

- Homes, shops, restaurants and offices with a Windows PC that stays on, that want multi-zone music without buying into a speaker ecosystem
- People who already own PCs, speakers, phones and tablets
- Linux/NAS owners who only need the headless server (pair Windows Players or browsers for sound), and Raspberry Pi 3/4/5 owners on 64-bit Pi OS (Pi 4/5 recommended). The published Docker image (`0.7.3`, `latest`) is a multi-arch `linux/amd64` + `linux/arm64` manifest; arm64 has been smoke-tested under QEMU only and is not yet verified on real Pi hardware. See [docs/DOCKER.md](docs/DOCKER.md) and [docs/RASPBERRY-PI.md](docs/RASPBERRY-PI.md)

## How it compares

| If you use… | How WavWiz differs |
| --- | --- |
| **Music Assistant** | Music Assistant works best alongside Home Assistant on HAOS/Linux. WavWiz is a native Windows app and server with its own browser UI; Home Assistant control is optional, via the REST API and a custom component in this repo (not on HACS yet). See [docs/HOME-ASSISTANT.md](docs/HOME-ASSISTANT.md). |
| **Snapcast** | Snapcast syncs an audio stream to clients; you add the music server and UI. WavWiz includes the library, zones, UI, AirPlay in and Windows Players. |
| **Lyrion (LMS)** | LMS is a mature, Linux-friendly server with a large plugin ecosystem. WavWiz is newer and Windows-first, aimed at a PC you already leave on. |
| **Roon** | Roon is a paid audiophile suite. WavWiz is free and MIT-licensed. |
| **Sonos** | Sonos is a hardware ecosystem. WavWiz plays to speakers you already own; AirPlay 2 output (including Sonos) is experimental and off by default. |

## Built with AI

AI coding agents wrote the code. The developer (vdubbin74) owns the idea, the design decisions and the testing. The docs and website were written with AI help too.

---

## Features

- **Multi-zone sync** — Every device plays the same stream against a shared clock, and WavWiz keeps correcting each device's drift: Windows PCs with WavWiz Player, plus phones, tablets, and Macs in the browser. Every browser that opens WavWiz joins as a speaker by itself. No sync measurements are published yet.
- **Devices, zones and scenes** — Master volume and Mute all, plus volume, Mute and on/off for every speaker. In the Expanded Devices view, each device card opens its settings in place, in a wide center column: volume, volume cap, delay, balance, bass, treble, EQ, audio output, connection, Rename, Set as reference, and Forget. Save these settings as a **profile** and load them on any device; a scene can pick a profile for each device. Balance is applied by WavWiz Player. The normal Devices list stays compact; tap a device's name to jump to its card. Expanded, the Devices panel shows three bordered columns (click anywhere on a card to open it; drag cards to reorder) with a **Now playing** strip and an All off / All on / master volume row: **Scenes & Schedules** (create and edit scenes, schedules and alarms right there), **Zones** (optional groups such as “Downstairs”, each with one volume bar, Mute and an OFF | ON switch for all its speakers), and **Speakers** on the right (grouped by zone, with an Unassigned group and **+ Add to zone**). Revoking a device removes it everywhere at once; it has to pair again.
- **Per-device delay (0–1000 ms)** — Live slider and number box so Bluetooth speakers and Wi-Fi PCs line up instead of echoing between devices; on PCs the delay is kept per audio output. **Calibrate speakers** first checks the microphone level at each spot and tells you how to fix a weak reading, then measures it with the microphone of a WavWiz Player PC (USB, headset or built-in mic; recommended), or with your phone as the microphone (scan a QR code; a mic-only page that walks the phone through the one-time secure-connection setup), or by ear. The music pauses while it measures. *Beta: phone-mic calibration on iPhone may not show the microphone prompt yet; use the PC mic for now.*
- **AirPlay, built in** — The server appears as the AirPlay speaker **WavWiz – Everywhere**. Send audio from apps on iPhone, iPad, or Mac; it plays on every device in sync, with title and artwork on Now Playing.
- **Optional Spotify Connect** — Off by default. Turn it on in Settings → Network; WavWiz appears in Spotify’s device list and streams to every device. **Requires your own Spotify Premium account.** Unofficial open-source client (librespot); not made or endorsed by Spotify.
- **Library** — Big cover tiles, album pages, artists, genres, and folders, with sorting and a letter strip on every tab, favorites (hearts), playlists, queue, internet radio, and optional CD ripping. Missing covers and artist photos are looked up online (MusicBrainz, Cover Art Archive, Wikidata / Wikimedia Commons, TheAudioDB; can be switched off), and anything still missing gets a generated cover in your theme colors. Missing tags/covers can be suggested from MusicBrainz (nothing is written until you approve it). Password-protected NAS shares, gapless album playback, and automatic volume leveling (ReplayGain / R128).
- **Now Playing** — Four control panel styles (Classic, Center, Stack, Horizon) with adjustable panel effects. Minimized, the whole panel fits on one line in your style and theme, and the minimized Playlist shows what's up next.
- **10-band EQ per speaker** — Shown live in the middle of Now Playing by default (one toggle switches to the visualizer). Three looks (LED bars, Studio faders, Spectrum curve) with LED level bars that follow the real level of each band, pre-gain, loudness and limiter. Auto pre-gain takes back only half of a Bass / Treble / EQ boost (at most 6 dB), so boosts no longer make the track quiet. **Direct (no processing)** (0.7.3) turns the EQ, Bass / Treble, Balance, Trim, Loudness, pre-gain and limiter off for one speaker and keeps those settings for later; it is not bit-perfect yet (planned for 0.8.0). One **All sound settings** button expands presets (by situation, speaker type and music style), Bass, Treble, Trim, Balance and more in place. **Lock EQ** keeps the mouse wheel and stray clicks from changing it.
- **Visualizers** — Eight original looks (Particle burst, Waveform river, Speaker cone, Ring, Neon tunnel, Spectrum, VU meters, Graphic EQ), each with its own 0–100% effect controls (50% default), a Quality setting (Auto / Low / High / Ultra), and GPU post effects.
- **Themes** — Ten presets plus Custom colors (Background, Main, Second, Highlight, Text). Settings → Appearance has live, pinned previews for Theme, Visualizer, EQ, and Now Playing.
- **Jukebox mode (beta)** — A locked party screen: guests scan a QR code and add songs from their phone (no app, no sign-in), within the rules you set (allowed music, songs per guest, vote to skip, auto-fill). Modern and Retro CD styles, with preview cards in Settings → Jukebox. Only the host PIN exits; for a fully locked public PC use Windows Assigned Access.
- **Control without playing** — Any phone, browser or PC can control the music without playing it: just leave its speaker switched off.
- **Mini player** — WavWiz Player opens a small window with cover, title, seek bar, previous / play / next, mute and a large volume bar. Alt+M shows or hides it; up to five pinned shortcuts and Home sit next to the controls. Pin it on top, make it slim, or make it see-through (solid again on hover).
- **Queue** — Reorder songs in every view (Ctrl/Shift multi-select, Ctrl+Z to undo), lock the queue and its sort order, and right-click (long-press on a phone) a song for Play next, Move to top, Remove and more. Drop songs, albums or folders from the Library right where you want them.
- **Audio inputs and Announce** — The server PC's Aux in (with Turntable mode), S/PDIF in, microphones and "This PC · Speakers" play like radio stations in any zone (Library → Inputs). This PC · Speakers records everything the server PC plays (YouTube, Spotify, games) except WavWiz itself, with Windows 10 2004+ per-process loopback (no Stereo Mix or virtual cable needed), and plays in Real time or **Sync with WavWiz**, in time with the house. Setup, requirements and troubleshooting: [docs/AUDIO-INPUTS.md](docs/AUDIO-INPUTS.md). Hold **Announce** in Devices on a PC, phone or the WavWiz Player to talk to a zone; the music ducks and comes back.
- **Max-volume lock** — An admin can cap any device's volume and lock it; nothing raises it above the cap (master, zones, scenes, alarms, the API). A capped bar shows a marker at the limit, and the device and zone show a **CAP 50%** tag with a lock.
- **Phone set-up** — Getting started begins with **Check your network** (a Public Windows network blocks phones; WavWiz shows how to make it Private and never changes it itself). The phones' secure connection (HTTPS, needed only for the phone's microphone) is turned on by itself when the server starts with a home-network address; every phone QR code opens the set-up page, which shows only that phone's steps and continues by itself once the phone says **Secure connection ✓**.
- **Add to home screen** — On a phone or tablet, add WavWiz to the home screen to open it like an app, full screen with its own icon.
- **Alarms (beta), sleep timer, crossfade** — Alarms with fade-in, snooze and skip in the Scenes & Schedules column of Expanded Devices, a Sleep button in Now Playing with fade-out, and optional crossfade (off by default; never inside an album).
- **Backup and restore** — File menu: Import settings, Restore backup, Export settings and Back up now. One file with settings, playlists, scenes, alarms, EQ presets and device names; no passwords or certificates in it. Restore shows a summary first and offers Undo restore.
- **Shortcuts and pins** — Space, Ctrl+Right / Left, M, Alt+M, Alt+H, Alt+E, Alt+Q and Ctrl+, (listed in Help → Keyboard shortcuts); media keys work with WavWiz Player on Windows. Pin up to five shortcuts next to Home with one click.
- **Menus that save clicks** — Choice lists open as hover submenus (Sleep timer, Sound / EQ, Playlists, and lists of your devices, zones and scenes). File → New creates a zone, scene, alarm or schedule (Ctrl+Shift+Z / S / A / H; some browsers reserve a few of these), and File → Run starts a scene, schedule or alarm.
- **Playlist columns** — Show or hide columns from the checklist icon (or right-click the header), drag to resize or reorder, click a header to sort, and lock the layout.
- **Admin mode** — File → Sign in as admin… unlocks house settings on any paired device without signing out; admin-only items are read-only (never hidden) for everyone else.
- **Privacy-first** — Local network only by default. Optional private remote access via Tailscale (you bring your own Tailscale setup); WavWiz does not open ports to the public internet for you.

AirPlay is a trademark of Apple Inc. Spotify is a trademark of Spotify AB. WavWiz is not affiliated with either.

---

## Requirements

| Role | Needs |
| --- | --- |
| **Server** | 64-bit Windows 10 (October 2018 Update or newer) or Windows 11, on a PC that stays on; admin rights to install (self-contained installer; nothing else to install for the core app) |
| **Players** | Windows PCs with speakers (WavWiz Player), or any modern browser on a PC, Mac, phone, or tablet on the same network. Smart-TV browsers are still in testing (they get a lighter layout and visualizer), and older LG webOS sets don't finish loading yet, so for now use a PC or laptop connected to the TV. Feedback on your TV is welcome |
| **Player window** | Microsoft Edge WebView2 Runtime (included with Windows 11 and current Windows 10); without it the player opens in your default browser |
| **Spotify Connect** (optional) | Listener’s own **Spotify Premium** account; feature off by default |
| **AirPlay** | iPhone, iPad, or Mac on the same home network (Private network profile recommended) |

The installer is **not Authenticode-signed yet**, so Windows SmartScreen may warn. Prefer downloads from the official [Releases](https://github.com/vdubbin74/WavWiz/releases) page only.

## Antivirus

Windows antivirus (Avast, Windows Defender and others) may quarantine unsigned helpers during Setup or later. If AirPlay or Spotify Connect says a receiver is not installed, or Setup fails with "Access is denied" while copying a file, check the antivirus quarantine, add an exception, then reinstall.

Exclude these folders **before** running the installer:

- The install folder, usually `C:\Program Files\WavWiz` (or the folder you choose in Setup), including `Server\receivers` and `Server\ffmpeg`
- `C:\ProgramData\WavWiz` (settings, logs, and a copy of `wavwiz-hook.exe`)
- The folder you downloaded `WavWiz-Setup-*.exe` into, plus your Temp folder (Setup extracts to a `.tmp` file there)

The helpers in `Server\receivers` are `wavwiz-airplay.exe`, `librespot.exe` and `wavwiz-hook.exe`. On Linux, 0.8.0+ ships the same programs (without `.exe`) in `/opt/wavwiz-server/receivers`.

---

## Quick install

1. Open [Releases](https://github.com/vdubbin74/WavWiz/releases/latest) and download the latest `WavWiz-Setup-*.exe`.
2. Verify the published SHA-256 if one is listed on the release.
3. Run the installer:
   - On the music PC: install **WavWiz Server**, keep the **Private / home-network** address (do not bind to all interfaces), finish, open the web UI, set an administrator password, and add music folders in **File → Settings… → Library**.
   - On each PC with speakers: install **WavWiz Player**; it discovers the server—approve it on an admin screen when the approval box appears, or type the 6-digit code from **Settings → Devices → Pair a phone or a PC player**.
   - On phones and tablets: open the server's web page in the browser on your home Wi-Fi.
4. Read [docs/FIRST-RUN.md](docs/FIRST-RUN.md) for Private network, devices and calibration, the menus and Settings, AirPlay, and optional Spotify Connect tips.
5. Check [KNOWN-ISSUES.md](KNOWN-ISSUES.md) for open issues in this release.

Upgrading? Run the new installer over the old one, even while WavWiz is running; it closes WavWiz first and keeps your library, settings, and pairings.

More detail: [wavwiz.com](https://wavwiz.com).

---

## Build from source

High-level overview (Windows or a cross-build environment with the tools described in the repo):

```text
dotnet build WavWiz.sln -c Release -warnaserror
dotnet test tests/WavWiz.Core.Tests -c Release
# also: Dsp, Measure, Sim, Server.Tests; tests/js/run.sh; installer script tests
build/build-ffmpeg-lgpl.sh          # LGPL-only FFmpeg (when rebuilding media stack)
pwsh build/build.ps1 -Installer     # win-x64 publish + Inno Setup installer
```

Project layout and deeper notes: see `docs/` in this repository (architecture, installer, [audio inputs](docs/AUDIO-INPUTS.md)). For first-time users of a binary install, start with [docs/FIRST-RUN.md](docs/FIRST-RUN.md). Third-party and LGPL obligations: [docs/THIRD-PARTY.md](docs/THIRD-PARTY.md) and [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt).

---

## Contributing & support

- Contributing: [CONTRIBUTING.md](CONTRIBUTING.md)
- Code of conduct: [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)
- Help / bugs: [SUPPORT.md](SUPPORT.md)
- Security: [SECURITY.md](SECURITY.md) — please **do not** file public issues for vulnerabilities
- Changelog: [CHANGELOG.md](CHANGELOG.md)
- Community: Discord server and r/WavWiz, coming soon.

---

## License

[MIT](LICENSE) — Copyright (c) 2026 vdubbin74

Third-party components keep their own licenses; see [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt) and [NOTICE](NOTICE).

---
