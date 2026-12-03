# First run (plain language)

This guide is for people who downloaded a **Windows installer** from [GitHub Releases](https://github.com/vdubbin74/WavWiz/releases). More product background: [wavwiz.com](https://wavwiz.com).

WavWiz is in **public beta**. SmartScreen may warn because the installer is not code-signed yet—only continue if you got the file from the official Releases page.

## 1. Pick Server vs Player

| Component | Install on | What it does |
| --- | --- | --- |
| **WavWiz Server** | One always-on Windows PC that holds (or can reach) your music | Windows service + web UI; library, queue, AirPlay speaker, optional Spotify Connect |
| **WavWiz Player** | Every Windows PC that has speakers you want in the sync (can be the same PC as the server) | Tray app; plays the house stream in sync |

Phones and tablets do **not** need an app: open the server’s web page in the browser on your Wi-Fi.

## 2. Use a Private network profile

On the server PC (and ideally player PCs), Windows should treat your home Wi-Fi/Ethernet as a **Private** network, not Public.

- Private: discovery, firewall rules, and AirPlay / Spotify Connect visibility work as designed.
- Public: Windows may block the ports WavWiz needs; devices may not find each other.

**0.7.3 (F273): "Check your network" is step 1 everywhere.** The installer's last page, the "What next" text and the app's **Getting started** all start with it:

- **Private:** a green row, `✓ Your network "Home-WiFi" is Private. Phones can connect.`
- **Public:** a high-contrast warning card naming the network, with three steps (Open network settings → click your network, or **Ethernet** → under **Network profile type** choose **Private**; only on your own home network), an **Open network settings** button and **Check again**. The app re-checks every 10 s while the card is open. The later steps are dimmed until it is fixed, or until you click **Skip for now** (the warning then stays as one red row). On the server PC a slim banner, `⚠ Phones and other PCs can't reach WavWiz: Windows has this network set to Public`, stays at the top until the network is Private (× hides it for 7 days), and Getting started opens by itself once per app start.
- **Open network settings** opens `ms-settings:network-wifi` (Wi-Fi), `ms-settings:network-ethernet` (Ethernet) or `ms-settings:network-status`. It is only offered on the server PC itself; a phone or another PC is told to fix it on the PC that runs WavWiz (Settings > Network & internet > your network > Private).
- **Work (domain) networks:** usually you can't change the type yourself. WavWiz explains it ("Ask whoever manages this PC") and doesn't hold back the other steps.
- WavWiz only looks at the network it actually uses (the bound adapter, or the best home-network adapter). Old saved networks, Hyper-V/WSL "vEthernet" and Tailscale/VPN adapters never trigger the warning. Setup and WavWiz never change a firewall rule or the network type for you.

In the installer, keep the suggested **home-network address**. Do **not** bind the server to “all interfaces” unless you know exactly why you need that (unsupported for typical home use).

If the PC’s address changes later (new router, new adapter), open **Settings → Network → Home network**: it shows whether Windows sees the network as Private or Public, can re-detect the address, and switches WavWiz to the new one.

## 3. Set the administrator password

After Server install, open **WavWiz Player** on the server PC (the last installer page offers it), or the WavWiz web page on that PC (shortcut or the address the wizard shows). Setting the password in the Player window keeps that window signed in.

1. Choose a strong **administrator password** when prompted.
2. You will need it for Settings that change the house (library folders, network options, Spotify Connect, and so on).
3. Ordinary listening from phones can use pairing / normal access without giving everyone the admin password.
4. On a paired device you can switch to admin at any time with **File → Sign in as admin…** (no sign-out, no new pairing code); **File → Leave admin mode** switches back. An **Admin** chip shows while it is on. Admin-only items stay visible but read-only for everyone else.

A short **Getting started** guide opens on first run; reopen it any time from **Help → Getting started**.

If you forget the admin password, use the **password reset** path documented for your version (reset on the **server PC only**; your music library files stay put).

## 4. Add music folders

In **File → Settings… → Library → Music folders**:

1. Add the folder(s) where your files live (local disks are simplest).
2. Let WavWiz scan; browse by artist / album / genre / folders.
3. Music on a NAS or another PC that asks for a user name and password: save the login under **Settings → Library → Network share logins (NAS)** first, then add the folder (for example `\\NAS\Music`). The password is encrypted by Windows for the WavWiz service and never shown again.
4. **Volume leveling (ReplayGain)** is Off by default (files play exactly as they are). Turn it on in Settings > Playback: Automatic, Song or Album use the ReplayGain or R128 tags in your files; songs without tags play unchanged. A mode you already picked is kept.

Internet radio and optional CD ripping are separate tools inside the app—they do not replace adding your library folders.

## 5. Pair players and phones

- **The Player on the server PC** pairs by itself, with no code. Once the administrator password exists its window opens signed in as a normal (non-admin) user; **File → Sign in as admin…** asks for the password when you need admin. If the window ever shows the sign-in page, the password box comes first there.
- **Player PCs:** install Player; it usually finds the server. Press **Connect** with no code: an approval box appears on every screen signed in as administrator—check that it shows the same 4-digit code as the Player and press **Approve**. Or type the 6-digit code from **Settings → Devices → Pair a phone or a PC player** (or **Devices → Pair a player…**).
- **Phones and browsers:** open the server's address on the same Wi-Fi (Getting started step 2, **Open it on your phone**, shows the QR code and the address) and complete pairing if prompted. The optional **Make your phone secure** step under it is only needed for the phone's microphone (calibrating, Announce, Check with phone): scan its QR code, follow the steps for that phone (on an iPhone the certificate trust switch is highlighted), and it ticks when the phone reports **Secure connection ✓**. **Settings → Devices → Phone & HTTPS** lists the phones that are set up. Every browser that opens WavWiz joins as a speaker by itself, with a readable name such as "Chrome on Windows". Sound on iPhone often needs a first tap to unlock audio.
- **Removing a device:** **Settings → Devices → Paired devices & tokens → Revoke** (or **Forget device…** in a device card's settings) removes it from the Devices list on every open page right away; it has to pair again to come back.

### Add WavWiz to your home screen

On an iPhone or iPad, open WavWiz in Safari, tap **Share** and choose **Add to Home Screen**. On Android, open it in Chrome and choose **Add to Home screen** (or **Install app**) from the menu; Chrome may only offer **Install app** over HTTPS. WavWiz then opens full screen with its own icon.

## 6. Devices, zones and delay

- **Devices → Devices & zones** opens the expanded Devices view. **Master volume** and **Mute all** sit at the top; every speaker has its own volume, Mute and on/off switch. The volume and Mute on the Now Playing panel control only the device you are using.
- **Zones** hold your speakers (for example "Living room" or "Downstairs"). A new install has no zones: every new speaker starts in **Unassigned** and stays silent until it is in a zone. Make your first zone with **+ Add zone** in Devices (or **Add to zone** on a speaker), then add speakers to it. Pick a zone to control it, or edit it in place.
- In the **Expanded** Devices view, each card shows the name with up to two tags (**REF** for the reference speaker, **MUTED**, **NO DELAY**, **OFFLINE**, **CAP 50%** with a lock for a capped volume, or a phone's **SPEAKER** role), one status line (playing · output · delay), and the volume with a round **Mute** button on the right. Its chevron button opens the device's settings in a wide center column (Scenes & Schedules folds into a bar and Zones slides left while it is open): **Volume**, **Volume cap**, **Delay** (slider, exact ms and **Calibrate**), **Balance**, **Bass**, **Treble**, the 10-band EQ, the **Output**, **Test sound** and **More** (Rename, Set as reference, Delay history, Forget). Balance is applied by WavWiz Player, so it has no effect on a browser speaker. Controls only an administrator may change stay visible but read-only for everyone else.
- **Click and drag:** click anywhere on a speaker card to open its settings, or anywhere on a zone card to expand it (there is no arrow). The On/Off switch, Mute, volume, delay, pencil and drag handle keep their own actions. Drag cards by the handle to reorder them; the order is remembered on that device. The master row has **All off**, **All on** and a master volume, and the **Now playing** strip shows the current song on zones that are playing (the whole house still shares one queue).
- **Profiles:** the row at the top of the speaker settings saves everything above as a named profile (**Save**, **Save as…**) and loads it on any device. A dot by the name shows unsaved changes. In the scene editor, each device can pick a profile; a scene never changes a max-volume cap.
- **Sound per speaker:** each speaker's settings have Bass, Treble, Balance, Trim, Loudness and a 10-band EQ. **Auto pre-gain** keeps boosts from clipping by taking back half of the biggest EQ / Bass / Treble boost between 40 Hz and 12 kHz (at most 6 dB); the limiter catches the rest. **Direct (no processing)** (0.7.3) turns all of that off for one speaker; your settings stay, grayed out, and come back when you turn it off. Volume, Max volume and Delay still work, and status chips say what still changes the sound (volume below 100%, resampling to 48 kHz, Windows or browser mixing). It is not bit-perfect; that is planned for 0.8.0.
- Use **per-device delay (0–1000 ms)** if Bluetooth speakers lag behind other devices. On PCs the delay is kept per audio output.

### Calibrate speakers

**Devices → Calibrate speakers…** measures each speaker's delay against the reference speaker. The music stays paused for the whole calibration and only resumes when you choose. Before each measurement WavWiz checks the microphone level at that spot and rates it (good, weak or too quiet) with advice such as moving the mic closer, raising the **Test volume** slider, or checking the Windows input; a live level meter stays visible while it measures. A speaker that stays silent is retried and then named in the result. There are three ways, in this order:

1. **Use this PC's microphone (recommended).** Works on any PC running WavWiz Player 0.2.5 with a mic: a USB mic, a headset or audio-interface mic, or the PC's built-in mic. Pick the PC and the mic (WavWiz remembers it), watch the live level, place the PC (or the mic) at your listening spot and press **Start**. A Bluetooth headset mic works too, but it adds its own delay, so WavWiz warns: a wired or USB mic is better. No mic? The card says so and offers **Check again**.
2. **Use your phone.** Scan the QR code with the phone. The phone opens a **mic-only page**: it never plays music and never joins as a speaker. The QR code first opens the secure set-up page: the first time, it walks that phone through trusting WavWiz's certificate (a phone only allows its microphone on a trusted HTTPS page) and then continues to the mic page by itself. Since 0.7.3 the server turns HTTPS on by itself at start when it has a home-network address; otherwise an admin turns it on in **Settings → Devices → Phone & HTTPS**. Tap **Start** and allow the microphone; the PC shows "Phone connected", each step and the results. While a phone is connected, Devices shows a **Calibration mic** line at the top with **Stop using as mic**.
3. **By ear.** No microphone at all: play two speakers together and move a slider until they sound like one.

A link made by an administrator lets the phone calibrate every speaker; other users can calibrate only their own device. Links expire after 20 minutes.

**Reference speakers.** Each zone has its own reference speaker: the one the others in that zone are measured against. Its delay stays fixed and it is never measured itself. An administrator chooses **Whole house** (every connected speaker against one reference, from one spot) or one zone at the top of Calibrate. The phone microphone page has the same choice: it starts on the zone chosen in Calibrate (or, when you open it on the phone, the zone selected there), so you can stand on the roof deck and calibrate just that zone against its own reference. WavWiz marks the best candidate **RECOMMENDED** with a short reason (a wired output on the server or a WavWiz player first, then a PC's wired output, a browser, AirPlay / Cast, and Bluetooth last); a zone without a reference shows it with a one-tap **Use**, and nothing is ever picked for you. If the reference leaves its zone, goes offline, or starts playing through a different output (for example wired to Bluetooth), the zone shows a note with the next best speaker and what to do. If a speaker turns out to be faster than the reference, Calibrate says so and offers to make it the reference. Each zone's settings also have **Timing vs house**, a small ± fine-tune for lining up zones you can hear at the same time (0 ms = exactly as calibrated).

**Phone role.** When you open WavWiz on a phone, it asks once: **Play music here** (the phone becomes a speaker) or **Use as a calibration mic**. Change it any time in **Devices → Phone role…**.

## 7. Settings and appearance

Menus do things, Settings sets things:

- **File:** Settings, **New** (zone, scene, alarm, schedule; Ctrl+Shift+Z / S / A / H, and some browsers reserve a few of these), **Run** (starts a scene, schedule or alarm), Import settings…, Restore backup…, Export settings, Back up now, Sign in as admin… / Leave admin mode, Sign out
- **Library:** Browse library (opens the Expanded library), Playlists, Queue (always opens the playlist expanded), Rescan folders, plus admin tools (Tidy up library, Tag & cover fix…, CD ripper…)
- **Playback:** Play / Pause, Next, Previous, Internet radio, Sound / EQ…, Start Jukebox… (admin)
- **Devices:** Devices & zones, Devices / Zones / Scenes (hover to list them and jump straight to one), Schedules & alarms, Calibrate speakers…, Phone role… (on a phone), Use as remote only, Pair a player…, Away-from-home…
- **Help:** Getting started, Diagnostics, What's new, About WavWiz…

**Hover menus:** menu items that open a list of choices show it beside the item when you hover (for example **Playback → Sleep timer** lists 15, 30, 45 and 60 minutes, End of song and Off), so one click picks one. **Pulse:** when a menu item or button points at something already on screen (the EQ, the playlist, a Settings tab), that spot pulses briefly in your accent color; it respects reduce-motion.

**Shortcuts:** Space plays or pauses, Ctrl+Right / Left is next / previous, M mutes, Alt+M shows or hides the mini player, Alt+H goes Home, Alt+E opens Sound / EQ, Alt+Q the Queue and Ctrl+, Settings (also under Help → Keyboard shortcuts). Media keys work with WavWiz Player on Windows. Pin up to five shortcuts next to Home with the pin icon on a title bar.

**Playlist columns:** the playlist title bar has a checklist icon (or right-click the header) to show or hide Title, Artist, Album, Year, Genre, Time and Track #, with **Reset columns**. Drag a column edge to resize, drag a header to reorder, click a header to sort (click again to reverse), and use the lock icon to freeze the layout. The narrow playlist beside an expanded Library shows fewer columns by default.

**EQ:** the LED bars behind the EQ follow the real level of each band's frequency, on all three EQ looks.

**Settings** has seven tabs: **General** (including Backup), **Appearance**, **Playback** (crossfade), **Devices** (sub-tabs **Players & access** and **Calibration**), **Library**, **Network** and **Jukebox**. Use the search box in the header to jump to an option. Changes save right away (a **Saved ✓** appears next to them); every section has **Reset this section**. Appearance has its own sub-tabs, in a row right under the main tabs: **Theme** (which includes **Display size**), **Visualizer**, **EQ** and **Now Playing**. Settings and every other window have the same fixed width as the center panel; content scrolls inside. The live previews on Theme, Visualizer, EQ and Now Playing stay pinned at the top while you scroll. Appearance choices apply to the device you are using.

**Narrow windows and phones (0.7.3):** a narrow PC window uses the phone layout (smaller header, tab bar on Now Playing, one-column Inputs, phone mixer rows) but keeps the PC's menus, pins and keyboard shortcuts. The **Queue** page has a small "Queue" label over the zone picker, which is the page title, and the rows are headed "Tracks · N".

**Lock EQ:** the Sound (EQ) window and **Appearance → EQ** have a **Lock EQ** checkbox. When it is checked, the EQ sliders ignore the mouse wheel, dragging, clicks and keys, so scrolling the page never changes the sound. Each device remembers it (off by default; unlocked, the wheel fine-tunes a slider in 0.5 dB steps). **Appearance → EQ** shows this speaker's real EQ and always opens locked; uncheck it to make changes, which are saved to the speaker's own preset.

### Mini player

Want just the playback controls in a small window? Choose **Devices → Mini player** or **Mini player** in the WavWiz Player tray menu. It shows the cover, title, a seek bar, previous / play / next, mute and volume. Drag it anywhere (drop it near the top edge and it parks there), pin it to keep it on top of other windows, make it slim, or go back to the full window. It remembers where you left it. Remote mode is gone: a phone or PC that should only control the music simply doesn't turn on its speaker.

### Max-volume lock

An admin can give any device a **max volume** in its Settings and lock it. While it is locked, nothing raises that device above the cap: not the master volume, a zone, a scene, schedule or alarm, the mini player or the API. Turning it down always works. Setting a cap locks it. A capped bar shows a marker at the limit and stops there, and the speaker (or its zone) shows a **CAP 50%** tag with a lock; the tooltip says "Volume capped at 50%".

### Jukebox (beta)

**Playback → Start Jukebox…** (admin) asks for a host PIN (4–8 digits) and opens the locked big screen. Guests scan the QR code to add songs. The phone must be on the **same Wi-Fi as the server**; if it is not, the page cannot be reached and will say so instead of hanging. Leave with the PIN: hold the WavWiz logo in the corner or press **Ctrl+Shift+J**. The Jukebox screen blocks Esc, Alt+Tab and right-click inside WavWiz, but Windows keys such as Ctrl+Alt+Del still work. For a public PC that must stay locked, set it up with **Windows Assigned Access** (kiosk mode) and run WavWiz Player as the kiosk app. Running the Jukebox big screen in a smart-TV browser is still in testing. If the library has no songs yet, Start Jukebox and the guest search say so and point to **Settings → Library**. Guests use the same HTTP/HTTPS ports already allowed by the installer firewall (Private network, local subnet). In **Settings → Jukebox** you can set a **Wi-Fi name to show guests**; the big screen then shows **Join Wi-Fi:** and that name above the QR code. An optional Wi-Fi password adds a join-network QR on the big screen only.

### Alarms, sleep timer and crossfade

**Devices → Scenes & Schedules…** opens Expanded Devices, where the Scenes & Schedules column holds scenes, schedules and alarms (beta); create and edit them right there. The **Sleep** button is in Now Playing. Crossfade is in **Settings → Playback** (0–12 s, off by default).

### Backup

**File → Back up now** saves a backup on the server (the last 10 are kept); **File → Restore backup…** picks one, shows a summary of what will change, then restores it, and an **Undo restore** button is offered right after. **File → Export settings** downloads a .wavwizbackup file and **File → Import settings…** reads one, with the same summary first. **Settings → General → Backup** (admin) exports and imports a file with a preview. Passwords, certificates and private keys are never included. Pairings are not in the backup either: after a restore onto a fresh install, pair each player again. Zones, names, EQ and delays reconnect by computer name (or the same speaker output) when that player is paired.

### Audio inputs (server PC)

The WavWiz Player on the server PC can play its own inputs to the house: Aux in (Turntable mode for a record player), S/PDIF in, microphones and **This PC · Speakers** (everything this PC plays, except WavWiz itself). The full guide, with requirements, how it works and troubleshooting, is [AUDIO-INPUTS.md](AUDIO-INPUTS.md). An administrator turns each one on in Settings → Devices → Audio inputs (rename, gain, Turntable). Then play it from Library → Inputs in the zone you control, or Everywhere.

- **Gain:** -12 to +6 dB; microphones go up to +24 dB for quiet headset mics. A limiter keeps a boosted input from clipping.
- **Microphone privacy:** if Windows' microphone privacy setting is set to Deny, the input says so. In the WavWiz Player, **Open microphone settings** opens the Windows page; turn on "Let desktop apps access your microphone". Any other problem shows the real error.
- **Announce:** hold Announce in the Devices header (PC, phone, or the WavWiz Player window) and talk. The zone hears a chime and your voice; the music is ducked, never stopped.

**This PC · Speakers: Real time or Sync with WavWiz**

This input is a *loopback*: no Stereo Mix or virtual cable is needed. It needs the WavWiz Player running on the server PC. On Windows 10 version 2004 or later it records every app except the WavWiz Player, so there is no echo. Older Windows records the whole speaker device and refuses while WavWiz plays through those same speakers. On a phone the input is named after its PC, for example **PCBOXV2 · Speakers**, and you can give it your own Display name (for example *Loopback*).


- **Real time:** the house hears this PC's sound as it plays. This PC keeps playing it on its own speakers at the Windows volume, so WavWiz does not play it a second time here.
- **Sync with WavWiz:** while the input plays, Windows' default output moves to a spare output nobody listens to, and this PC hears its apps through WavWiz, in time with the other rooms. The spare defaults to **optical / S/PDIF**, then HDMI or DisplayPort, then another unused output (a headphone jack only if nothing is plugged in). A headset in use is never picked; you can choose any output yourself. Calls stay on your headset.
- **Getting your speakers back:** Stop, closing the Player, signing out, and the next start after a crash put Windows' outputs back. If anything looks wrong, right-click the WavWiz Player tray icon → **Restore my speakers**. When Sync hands back, the speakers' Windows volume is turned down to the level you heard through WavWiz (never up).
- **Stopping:** Stop asks first: **Pause PC audio & stop** presses Play/Pause on that PC (only if something is playing there) so YouTube or Spotify stop before the sound returns to the PC speakers; **Stop** just stops; tick **Don't show again** to keep your choice.

### Dragging on a phone

Hold a speaker row in Devices, or an album, song, station or other Library item, then move your finger to drag it. Holding still opens its menu instead. Drop a Library item on the mini player or Now Playing to play it now in the zone you control; drop it on the queue or a playlist to add it.

## 8. AirPlay tip (VPN / isolation)

AirPlay discovery uses your **local** network (multicast / mDNS). Many **VPN** clients, “kill switches,” or “network isolation” modes hide LAN devices.

If **WavWiz – Everywhere** does not appear on iPhone, iPad, or Mac:

1. Check that at least one speaker is **in a zone and online** (Devices). WavWiz – Everywhere is hidden while every speaker is Unassigned or offline, because it would have nowhere to play.
2. Confirm the phone/Mac is on the **same home Wi-Fi** as the server (not guest Wi-Fi).
3. Pause or disconnect the **VPN** (or allow LAN access in the VPN app).
4. Confirm Windows network is **Private** and WavWiz Server is running.
5. Retry AirPlay from Control Center / the app’s AirPlay icon.
6. Still stuck? Open **Help → Diagnostics** and use **Restart AirPlay** (and **Clear orphans** if it lists leftover receiver processes).

AirPlay is built in for this beta; WavWiz is **not** affiliated with Apple. AirPlay is a trademark of Apple Inc.

## 9. Spotify Connect (optional, Premium)

Spotify Connect is **off by default**.

1. Sign in to Spotify on your phone with **Spotify Premium** (required).
2. In WavWiz, as admin, turn on **Spotify Connect** in **Settings → Network → AirPlay & Spotify Connect**.
3. Choose WavWiz in Spotify’s device list; audio should play through the house sync pipeline.

This uses an **unofficial** open-source client. WavWiz does not store your Spotify password. Spotify is a trademark of Spotify AB; WavWiz is not affiliated with Spotify.

## 10. When something goes wrong

Open **Help → Diagnostics** in the app, copy the text, and include it with your version and OS in a [GitHub Issue](https://github.com/vdubbin74/WavWiz/issues). See [SUPPORT.md](../SUPPORT.md).

## 11. Antivirus

Windows antivirus may quarantine the unsigned AirPlay and Spotify helpers (`wavwiz-airplay.exe`, `librespot.exe`, `wavwiz-hook.exe`) or `ffmpeg.exe` during Setup. Diagnostics names the missing file and, on Windows, tells you to check the quarantine, add an exception for the WavWiz folder, and reinstall. Add those exceptions before you run Setup: the install folder (usually `C:\Program Files\WavWiz`), `C:\ProgramData\WavWiz`, the folder that holds the Setup exe, and Temp. See the Antivirus section in the [README](../README.md).

Security problems: email **vdubbin74@proton.me** only — see [SECURITY.md](../SECURITY.md).
