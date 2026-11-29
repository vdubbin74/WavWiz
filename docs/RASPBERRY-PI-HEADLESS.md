# Headless Raspberry Pi setup (from a Windows PC)

A walkthrough for flashing **Raspberry Pi OS (64-bit)**, copying the WavWiz `.deb` packages from Windows with `scp`, installing the
server, and (if you already have a main WavWiz on the network) running a **second test server** on ports 48800–48805. Then you claim
it in the browser and, if you want, install the [WavWiz Player](LINUX-PLAYER.md) on the same Pi and pair it.

This is the same 0.8.0 arm64 server and player described in [RASPBERRY-PI.md](RASPBERRY-PI.md) and [LINUX.md](LINUX.md). Those builds
have been smoke-tested under QEMU; they are **not yet verified on real Pi hardware**. Please report what you find.

You need a Raspberry Pi 3, 4 or 5 (4 or 5 recommended for a server), an Ethernet connection if you can (Wi-Fi works, but adds jitter
for in-sync playback), and the arm64 packages:

- `wavwiz-server_0.8.0_arm64.deb`
- `wavwiz-player_0.8.0_arm64.deb` (only if this Pi will also be a speaker)

**32-bit Raspberry Pi OS is not supported.** In Imager, choose a **64-bit** image.

## 1. Flash the card with Raspberry Pi Imager

On your Windows PC, open [Raspberry Pi Imager](https://www.raspberrypi.com/software/).

1. Choose your Pi model, then **Raspberry Pi OS (64-bit)**. The Lite image is fine: there is no desktop on a headless server.
2. Choose the microSD card (or USB / SSD) you will boot from.
3. Open **OS customization** (the gear, or "Edit settings") **before** you write:
   - **Set hostname** — for example `WavWiz-Pi`. You will reach the Pi as `WavWiz-Pi.local`.
   - **Enable SSH**, and choose password authentication.
   - Set a **username and password**. Remember the username; you will use it in every `scp` and `ssh` command.
   - If the Pi will use **Wi-Fi**, fill in the network name (SSID), password, and country. Skip this if it will be on wired Ethernet.
   - Optionally set the time zone (alarms and schedules on the WavWiz server use the Pi's time zone).
4. Write the image, then put the card in the Pi and power it on. Wait a couple of minutes for the first boot.

## 2. Find the Pi by hostname

On the same home network, open **Windows PowerShell** and try:

```powershell
ping WavWiz-Pi.local
```

Use the hostname you set in Imager (the examples below keep `WavWiz-Pi`). Raspberry Pi OS runs Avahi, which is what makes the `.local`
name work. If ping does not resolve, check the router's device list for the Pi's address and use that instead (for example
`192.168.1.50`) in the commands below.

## 3. Copy the packages from Windows (`scp`)

Run **`scp` as its own command, on one line**, and press Enter. Wait until it finishes (you may be asked to trust the host, then for
the password) before you run anything else.

**Do not paste the `ssh` line in the same go as `scp`.** If both land in the same paste, PowerShell often shows a continuation
prompt (`>>`) and the copy never happens. If you already see `>>`, press `Ctrl+C` and start again with only the `scp` line. If the
command wrapped when you copied it, join it back into a single line first.

Replace `<pi-user>` **including the angle brackets** with the username you set in Imager (for example, `trevo@WavWiz-Pi.local`, not
`<trevo>@...` and not `<pi-user>@...`). Replace `<you>` the same way with your Windows account folder. Adjust the path if your
`.deb` files are not on the Desktop:

```powershell
scp C:\Users\<you>\Desktop\wavwiz-server_0.8.0_arm64.deb C:\Users\<you>\Desktop\wavwiz-player_0.8.0_arm64.deb <pi-user>@WavWiz-Pi.local:~/
```

The first time you connect, OpenSSH asks you to trust the host fingerprint. Type `yes` and press Enter (just Enter is not enough).

When it asks for the password, type it and press Enter. **Nothing appears as you type** — that is normal; the password is not echoed.

When `scp` has finished, open a shell on the Pi **as a separate command**:

```powershell
ssh <pi-user>@WavWiz-Pi.local
```

Then check the files arrived:

```sh
ls ~
```

You should see `wavwiz-server_0.8.0_arm64.deb` and, if you copied it, `wavwiz-player_0.8.0_arm64.deb`. The rest of this guide is run
**on the Pi** (in that SSH session).

## 4. A second test server (ports 48800–48805)

The packaged service listens on the usual WavWiz ports (HTTP **47800**, and the matching 478xx / 47443 ports). If you already have a
main WavWiz server on the network, those ports would clash, and phones or Players might find the wrong one.

To run this Pi as a **second test server** alongside the main one, add a systemd **drop-in** that sets the 488xx ports and a distinct
name **before** you install the package. Environment variables override `server.json` on every start, so this is the right way even
though `/var/lib/wavwiz/server.json` is only created later, when settings are saved. The packaged unit already binds `0.0.0.0` with
`WAVWIZ_ALLOW_ALL_INTERFACES=1`, which is what you want so a phone or PC on the LAN can claim the server — leave those as they are.

If this Pi is your **only** WavWiz server, skip the drop-in and go to [Install the server](#5-install-the-server). Use port **47800**
in the claim and pair steps instead of 48800.

Create the drop-in:

```sh
sudo mkdir -p /etc/systemd/system/wavwiz-server.service.d
sudo tee /etc/systemd/system/wavwiz-server.service.d/ports.conf >/dev/null <<'EOF'
[Service]
Environment=WAVWIZ_HTTP_PORT=48800
Environment=WAVWIZ_HTTPS_PORT=48443
Environment=WAVWIZ_AUDIO_PORT=48801
Environment=WAVWIZ_CLOCK_PORT=48802
Environment=WAVWIZ_DISCOVERY_PORT=48803
Environment=WAVWIZ_AIRPLAY_PORT=48804
Environment=WAVWIZ_SPOTIFY_PORT=48805
Environment="WAVWIZ_SERVER_NAME=WavWiz-Pi Test"
EOF
```

`WAVWIZ_SERVER_NAME` is what Players show until an administrator sets a name in Settings — and while this line is present it also
overrides a name saved in Settings. Remove the drop-in (see [below](#9-remove-the-test-override)) when you want the usual name and
ports back.

## 5. Install the server

The systemd unit is `wavwiz-server`. Installing the package creates the `wavwiz` user, enables the service, and starts it (so if you
created the drop-in first, the first start is already on the test ports).

```sh
cd ~
sudo apt update
sudo apt install ./wavwiz-server_0.8.0_arm64.deb
```

Check it is listening on the test ports:

```sh
systemctl status wavwiz-server
journalctl -u wavwiz-server -n 80 --no-pager
ss -lntup | grep 488
sudo cat /var/lib/wavwiz/claim.txt
```

If you added the drop-in **after** the package was already installed, load it and reopen the claim window with:

```sh
sudo systemctl daemon-reload
sudo systemctl restart wavwiz-server
```

The installer's closing message may still show `:47800` on 0.8.0 packages that were built before the postinst started printing the
configured port. Ignore that line and use the port you set (48800 with the drop-in, otherwise 47800).

## 6. Claim the server

From a phone or PC on the same home network, within **15 minutes** of the service starting, open:

```
http://WavWiz-Pi.local:48800/
```

(Use `:47800` if you did not install the drop-in.) Complete first-run setup and set the administrator password. If the 15-minute
window has closed, enter the claim code from `sudo cat /var/lib/wavwiz/claim.txt` on the Pi (or restart the service to open a new
window). After a successful claim, that file is removed.

Settings and the library database live in `/var/lib/wavwiz`. Music folders you add must be readable by the `wavwiz` user — see
[RASPBERRY-PI.md](RASPBERRY-PI.md#first-run). To mount music from a NAS or a Windows PC, run `sudo wavwiz-server add-share` (see [LINUX-SHARES.md](LINUX-SHARES.md)). For a phone Home Screen icon that is not marked Not secure, see [HTTPS below](#10-https-and-the-phone-home-screen).

## 7. Install the Player and pair it

Only if this Pi should also be a speaker. The player package does **not** start the service until you pair it and enable it.

```sh
sudo apt install ./wavwiz-player_0.8.0_arm64.deb
```

On the claimed server, open **Settings > Devices > Pair a phone or a PC player** and copy the 6-digit code. Then, on the Pi, pair
with **`--server` and the port**. If you omit the port, the player assumes **47800**, which is wrong for a 48800 test server:

```sh
sudo wavwiz-player-system pair <6-digit> --server WavWiz-Pi.local:48800
sudo systemctl enable --now wavwiz-player
sudo wavwiz-player-system status
```

`127.0.0.1:48800` also works when the player is on the same Pi as the server. Pairing is saved under `/var/lib/wavwiz-player/`
(`player.json` and a 0600 token file). The system service is `wavwiz-player`.

## 8. Firewall (only if ufw is on)

Raspberry Pi OS usually leaves **ufw** inactive, and then you do not need to open anything. Check with `sudo ufw status`. If it is
active, print the rules for your home network (review them, then add `--apply` to run them). With the test ports:

```sh
sudo WAVWIZ_FW_TCP="48800 48443 48801" WAVWIZ_FW_UDP="48802 48803 5353" /opt/wavwiz-server/wavwiz-firewall.sh
sudo WAVWIZ_FW_TCP="48800 48443 48801" WAVWIZ_FW_UDP="48802 48803 5353" /opt/wavwiz-server/wavwiz-firewall.sh --apply
```

Without the drop-in, run `sudo /opt/wavwiz-server/wavwiz-firewall.sh` as-is (it defaults to 47800 / 47443 / 47801 and the matching
UDP ports, plus 5353). Add `--airplay-out` if you want UDP 319/320 for AirPlay 2 speakers. AirPlay and Spotify receivers also pick
extra ports at run time; on a strict firewall the script tells you to allow the whole home subnet to the Pi.

The Player itself needs no open ports: it connects out to the server.

## 9. Remove the test override

When you no longer want the 488xx ports or the `WavWiz-Pi Test` name:

```sh
sudo rm -f /etc/systemd/system/wavwiz-server.service.d/ports.conf
sudo rmdir /etc/systemd/system/wavwiz-server.service.d 2>/dev/null || true
sudo systemctl daemon-reload
sudo systemctl restart wavwiz-server
```

The server returns to the default ports (47800 and the rest). Claim or open `http://WavWiz-Pi.local:47800/` after that. Pair the
player again with `--server WavWiz-Pi.local:47800` (or omit the port), then restart `wavwiz-player` if it was already enabled.

## 10. HTTPS and the phone Home Screen

The server turns HTTPS on automatically. The certificate already includes this Pi's hostname and `hostname.local`. A phone Home Screen icon stays **Not secure** until that phone trusts the WavWiz certificate.

```sh
sudo wavwiz-server https
```

That prints the HTTP and HTTPS addresses, the names on the certificate, and the phone trust steps (or open Settings > Devices > Phone & HTTPS). On iPhone, install the profile in Safari, then turn trust on under Settings > General > About > Certificate Trust Settings, and reopen the HTTPS address.

More detail: [LINUX.md](LINUX.md#https-and-the-phone-home-screen).

## See also

- [Raspberry Pi](RASPBERRY-PI.md) — Docker or tarball install, local speakers, troubleshooting
- [Linux server](LINUX.md) — systemd install without Docker (x64 or arm64)
- [Linux / Pi Player](LINUX-PLAYER.md) — pairing, outputs, and the user vs system service
- [Network shares](LINUX-SHARES.md) — `add-share`, SMB/NFS, domain=, and permission-denied troubleshooting
