# Network shares on a Linux or Raspberry Pi server (0.8.0)

Use this when the music lives on a NAS or another PC, and the WavWiz **server** is Linux or a Pi. Windows has a Settings > Library > Network share logins box; Linux does not (that box stores the password with Windows encryption). Mount the share on the server first, then add the mount folder in WavWiz.

## Before you start

- Create a **dedicated, read-only** account on the NAS or the Windows PC that holds the music. Do not use an administrator or your everyday login.
- Share **only the Music folder** with that account (not the whole disk or a home directory).
- Prefer a wired Ethernet path to the NAS when you can. Wi-Fi works, but a dropped share looks like a missing library.

## Mount the share

On the Linux or Pi server, as root:

```sh
sudo wavwiz-server add-share
```

The command asks whether the share is **SMB (CIFS)** or **NFS**, prompts for the path and (for SMB) the user name and password **without echoing the password**, writes a root-only credentials file (created `0600` under `/etc/wavwiz/cifs/`), replaces `/etc/fstab` atomically (keeps `/etc/fstab.wavwiz-bak`; it will **not** add a duplicate of the same source or mount point), tests the mount, and prints the folder path to add in **Settings > Library > Music folders**.

The fstab line uses `_netdev,nofail` so the server still boots if the NAS is off, and it sets the `uid`/`gid` of the `wavwiz` service user. The default is **read-only** (`ro`).

### SMB (a Windows PC or a NAS)

Typical source:

```
//192.168.1.20/Music
```

or `//PCBOXV2/Music`. Use the **IP address** if a `.local` hostname does not resolve from the Pi.

`domain=` matters:

- For a **local Windows account** (the account exists on that PC, not in a company domain), set `domain=` to the **PC name** (the host, without `.local`). The command defaults to that.
- For an Active Directory or NAS domain account, type that domain when asked.

### NFS

Typical source:

```
192.168.1.20:/export/music
```

Export the Music folder read-only to the Pi's address. No password file is written.

## Add the folder in WavWiz

After a successful mount, the command prints a path such as `/mnt/pcboxv2-music`. In the WavWiz web UI (or Player), open **Settings > Library > Music folders** and add that exact path. The placeholder on Linux is `/mnt/music`.

## Permission denied

If WavWiz cannot read the folder, or the command's test mount fails:

1. Confirm the dedicated account can browse the Music share from another machine, and that it is **read-only** and limited to that folder.
2. For SMB, confirm `domain=` is the PC name for a local Windows account (not a workgroup guess, and not blank).
3. If you used a `.local` hostname and it fails, use the **IP address** instead. Windows PowerShell often cannot resolve `.local` names (`ping PCBOXV2.local` fails there even when the Pi can); the same is true in the other direction if Avahi / mDNS is not running.
4. Check that the folder is owned or readable by the `wavwiz` user (`uid=wavwiz` is already in the fstab options). `ls -la /mnt/...` as that user (`sudo -u wavwiz ls ...`) should succeed.
5. Look at `dmesg` or `journalctl -u wavwiz-server` after a failed mount. Missing packages: Debian/Raspberry Pi OS needs `cifs-utils` for SMB and `nfs-common` for NFS (`sudo apt install cifs-utils nfs-common`).
6. Do not paste a second copy of the same fstab line by hand. Run `sudo wavwiz-server add-share` again; it will refuse a duplicate.

## See also

- [LINUX.md](LINUX.md) — Linux server install and HTTPS
- [RASPBERRY-PI-HEADLESS.md](RASPBERRY-PI-HEADLESS.md) — headless Pi first run
- [RASPBERRY-PI.md](RASPBERRY-PI.md) — Docker or tarball on a Pi
