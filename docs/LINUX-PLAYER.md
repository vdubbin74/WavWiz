# WavWiz Player for Linux and Raspberry Pi

New in 0.8.0. The WavWiz Player makes a Linux PC or a Raspberry Pi (64-bit Raspberry Pi OS, Pi 3/4/5; a Pi 3 is low-end, so FIR filters are not advised on it) a synced WavWiz speaker, the same way
the Windows Player does: it pairs with your WavWiz server, joins as a zone, and gets volume, mute, per-speaker delay, calibration, EQ / DSP,
sync and output switching from the server. A Pi that is only a speaker no longer has to run a whole server.

You control everything from the WavWiz web app (open it in a browser, or run `wavwiz-player open` on a desktop).

## Install

Debian / Ubuntu / Raspberry Pi OS: install the package for your CPU (`amd64` for PCs, `arm64` for a Pi):

    sudo apt install ./wavwiz-player_<version>_arm64.deb

A full walkthrough for a headless Pi, including pairing with `--server host:48800` when the server is not on the default port, is in
[RASPBERRY-PI-HEADLESS.md](RASPBERRY-PI-HEADLESS.md).

Or from the tarball:

    tar -xzf wavwiz-player-<version>-linux-arm64.tar.gz
    sudo ./wavwiz-player/install-player.sh            # desktop (user service)
    sudo ./wavwiz-player/install-player.sh --system   # speaker-only Pi (system service)

## Pair and start

On the server, open **Settings > Devices > Pair a phone or a PC player** to get a 6-digit code. Then:

| | Desktop (logged-in user) | Speaker-only Pi (Pi OS Lite) |
|---|---|---|
| Pair | `wavwiz-player pair 123456` | `sudo wavwiz-player-system pair 123456` |
| Start | `systemctl --user enable --now wavwiz-player` | `sudo systemctl enable --now wavwiz-player` |
| Log | `journalctl --user -u wavwiz-player` | `journalctl -u wavwiz-player` |

No code? `wavwiz-player request` asks the administrator to approve the speaker on the admin screen.
More than one server, or none found? Add `--server 192.168.1.20` (and `:port` when it is not 47800). Name the speaker with `--name "Kitchen"`.

Other commands: `find`, `outputs`, `inputs`, `status`, `unpair`, `open`, `--version`.

## Outputs

The headphone jack, HDMI, USB DACs and "System default output" (on a desktop: your PipeWire / PulseAudio output, Bluetooth speakers included)
are listed with HDMI / USB / ANALOG tags and switched from the web app. Extra ALSA devices from `~/.asoundrc` or `/etc/asound.conf` can be
added to `alsaDevices` in `player.json`.

## Media keys

On a desktop the user service is an MPRIS media player ("WavWiz"): your keyboard's media keys, the lock-screen / panel media widget and
`playerctl` play, pause, skip and change the WavWiz master volume. Controlling needs the speaker's web session, which a player paired on the
server PC or approved by the administrator gets; with only a pairing code from another PC the widget shows the music but cannot control it.
Set `WAVWIZ_MPRIS=0` in the service to switch this off. A system service has no desktop session, so no media keys there.

## Inputs and calibration mic

USB line-ins, S/PDIF ins and microphones show up as WavWiz audio inputs and as calibration microphones. On a desktop the user service also offers
**This PC · Speakers (what you hear)** (the PipeWire / PulseAudio monitor of your default output). It is refused while WavWiz itself plays on
"System default output", because it would record WavWiz back into itself: choose a sound card as this PC's WavWiz output, or send the apps you
want to capture to a different output. The system service has no desktop sound session, so it offers ALSA inputs only.

## Files

Settings and the pairing token: `~/.config/wavwiz-player/` (desktop) or `/var/lib/wavwiz-player/` (system service). The token file is readable
only by its owner (0600).

## Firewall

The Player needs no open ports: it connects out to the server. If `find` finds nothing behind a strict firewall, pair with `--server`.
For the server, `sudo /opt/wavwiz-server/wavwiz-firewall.sh` prints the ufw / firewalld commands for the home network (`--apply` runs them).

## Not verified on real hardware yet

Built and tested on a PC without a sound card (ALSA "file" device, real `/proc/asound` samples). Real jacks, HDMI, USB DACs, capture devices and
PipeWire's monitor source still need a check on real machines.
