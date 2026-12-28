
=== scenes | Scenes, alarms, and schedules
Open **Scenes** on a computer. On a phone, open **Devices › Scenes**, tap the clock on **Home**, or go to **Settings › Scenes & schedules**.

[[fig:scenes|Scenes & schedules, with saved scenes, an alarm, schedules, and the sleep timer.]]

### Save a scene

A scene remembers which devices are on and how loud each one plays. It can also load a saved sound profile for a device.

1. Set up your devices and volumes the way you like them.
2. Select **From current setup**, or select **New** to build a scene yourself.
3. Give the scene a name and choose an icon.
4. Adjust which devices are on and their volumes. Select a zone name to select that whole zone.
5. Select **Save**.

Select **Run** on a scene to use it. **Edit** lets you change it, **Update from current setup**, **Duplicate** it, or delete it. WavWiz includes two built-in scenes, **Everywhere** and **All off**. Check which devices a built-in scene includes before using it for an alarm; open **Edit** to change them.

> **Tip:** Make a quiet **Morning** scene and a louder **Party** scene. If you change a scene later, the alarms and schedules that use it follow the updated scene.

=== alarms | Alarms, schedules, and the sleep timer
### Set an alarm

1. In **Scenes & schedules**, select **Alarm** under **Alarms & schedules**.
2. Choose a **Scene** and check the devices and volumes it will use.
3. Under **What to play**, choose a **Playlist**, **Album**, **Song**, or **Radio** station.
4. Set the time and choose the days: individual days, **Every day**, **Weekdays**, or **Date (once)**.
5. Choose **Fade in**, **Auto-stop**, and **Snooze**. Fade in gradually raises each device to the volume saved in the scene.
6. Make sure **Enabled** is on, then select **Save**.

Use **Test now** in the editor to try the alarm with a short ten-second fade. When an alarm rings, a banner offers **Snooze** and **Stop**.

### Set a schedule

A schedule applies a scene at a set time. Select **Schedule**, choose the scene, and set **Starts**, **Off time**, or both. **Starts** applies the scene to its devices. **Off time** stops playback on those devices. Then choose the days and save.

For example, a schedule can apply an **Evening** scene at 7:00 PM and turn those devices off at 11:00 PM.

> **Alarms use the server's clock.** The editor shows the server's current time. If an alarm goes off at the wrong hour, check the time and time zone on the computer running WavWiz Server. The server and the devices need to be on.

### Change or pause an alarm or schedule

Open the alarm or schedule's menu to turn it off or on, **Run now**, **Edit**, or **Delete**. Only an administrator can change alarms and schedules.

### Use the sleep timer

Select the **moon** in the playback bar or in Now Playing, or use **Sleep timer** at the bottom of **Scenes & schedules**.

- Choose **15**, **30**, **45**, or **60** minutes, or **After this song**.
- Check **Applies to** and use **Change** to choose **Everywhere** or a single zone.
- To stop the timer early, open it again and choose **Off**.

=== jukebox | Jukebox for parties
**Jukebox** is a party mode (beta). Guests scan a QR code and add songs from their phones, with no WavWiz account needed.

[[fig:jukebox|Jukebox controls, with the big-screen preview and guest rules.]]

### Start a Jukebox

1. Open **Jukebox** on a computer, or **Settings › Jukebox** on a phone.
2. Choose a **Look**: **Modern** or **Retro CD**.
3. Set the guest rules described below.
4. Select **Start Jukebox**, choose the devices under **Play on speakers**, and set a **Host PIN** of 4 to 8 digits.
5. Confirm with **Start Jukebox**. Select **Open big screen**, or **Copy link** to open that screen on a TV or another computer.
6. When the party is over, select **Stop Jukebox**. The devices return to the queues they were on before.

### Guest rules and screen options

| Setting | What it does |
|---|---|
| **Songs per guest** | Limits each guest to 1, 3, or 5 songs, or allows unlimited songs. |
| **Vote to skip** | Lets guests vote to skip a song. **Votes to skip** sets how many votes are needed. |
| **Auto-fill** | Keeps music going when guests haven't added anything. |
| **Background & cards** | Turn the live visualizer background on or off and adjust card transparency. |
| **Guest Wi-Fi & host PIN** | Shows the Wi-Fi name on the big screen and, if you enter a password, can show a QR code for joining Wi-Fi. The host PIN is needed to skip or stop from a phone and to leave the locked big screen. |

### What guests do

Guests connect to your home Wi-Fi and scan **Scan to add a song** on the big screen. They can enter a name, which appears on the big screen, then search and select **Add**. The **Queue** tab shows what's coming up. Guests can remove their own picks and vote to skip if voting is on.

=== sound | Adjust the sound of each device
In **Devices**, open a device's **•••** menu and choose **EQ & sound**, or select the device itself. Sound settings are separate for each device.

[[fig:sound|Sound settings for one device, with the ten-band equalizer and tone controls.]]

### Equalizer and tone

- **Equalizer · 10 bands** adjusts the sound from deep bass to high treble. Drag a knob up or down. Double-click a knob to return it to 0 dB.
- Choose a preset, or select **Save EQ preset…** to keep your own.
- **Bass** and **Treble** make quick tone changes. **Balance** shifts sound left or right.
- **Trim** evens out the level between devices. **Auto pre-gain** reduces part of a boost to help prevent distortion.
- **Loudness** adds bass and treble at low volumes.

Changes play live so you can hear them. Select **Done** to save, or **Revert** to discard them. Use **Lock** to prevent scrolling or accidental touches from changing the sound settings.

### Advanced sound options

**Parametric EQ** adds up to 16 precise bands. **Room correction** imports filter files from REW or Equalizer APO, and **FIR filter** imports an impulse response. **Direct (no processing)** turns off the sound processing while keeping your settings for later.

### Output and stereo pairs

Open **Output & sync** to choose the device's **Output device**, play a test sound, and set **Channel**. Set one device to **Left** and another in the same zone to **Right** to make a stereo pair; otherwise leave the channel on **Both**.

**Bit-perfect** plays files at their native rate and turns off EQ and other processing while it's on. If your EQ seems to have no effect, check whether **Bit-perfect** or **Direct** is on, or whether **EQ on** is off.

=== calibration | Sync your devices and make announcements
### Calibrate timing

Different devices take slightly different amounts of time to play sound. Calibration lines them up so you don't hear an echo between rooms.

1. Open **Devices**, select a zone's **•••** menu, and choose **Calibrate**. You can also use **Settings › Devices & zones › Calibration**.
2. Check the **Reference**. This device stays as it is, and the others are lined up to it. Select **Change** to pick another.
3. Select the devices to calibrate.
4. Choose **Use your phone**, **This PC's mic**, or **By ear**.
5. Set a comfortable **Test volume**. Turn on **Thorough mode** for three tests per device plus a drift check; leave it off for a quicker test.
6. Follow the on-screen steps. Music pauses during measurement and resumes afterward.
7. Review the measured delays and select **Save delays**.

Keep the room quiet during the test. If you use a phone, hold it at ear height where you normally listen and keep WavWiz open on screen. A phone microphone needs the secure HTTPS connection described later in this guide.

**By ear** plays paired clicks on the reference and each device; adjust the delay until the clicks sound like one. For a manual adjustment, open the device's **Output & sync** and change **Delay / sync offset**. The same screen has **Check with phone** and **Line up by ear**.

> **Tip:** If one reading has low confidence, line that device up by ear instead of saving a weak measurement. Recalibrate after moving devices or changing their audio output.

### Make an announcement

- To talk to all zones, hold the **microphone** in the playback bar or in Now Playing.
- Use the arrow beside the microphone to choose **All zones** or one zone.
- In **Devices**, use **Hold to talk** beside a zone on a computer, or **Press to talk** in the zone's menu on a phone.

Wait until WavWiz shows that it's recording, then speak. Release the button to send. If you're using tap-to-talk, tap **Send** when you're done, or **Cancel**. The music turns down during the announcement and comes back up afterward.

In **Settings › Sound › Announcements**, turn the **Chime before announcements** on or off and adjust **Announcement loudness**.

=== settings | Settings and appearance
On a computer, open **Settings** from the left menu. Type in **Search all settings** to find an option; selecting a result takes you to it and highlights it. On a phone, **Settings** also links to Scenes, Jukebox, and Help.

| Section | What's inside |
|---|---|
| **Music** | Music folders, network share logins, remote libraries, Library view, artwork, and listening history. |
| **Devices & zones** | Adding devices, AirPlay and Spotify Connect, delay defaults, and calibration. |
| **Sound** | Crossfade, volume leveling, streaming quality, and announcements. |
| **Appearance** | Theme, colors, display size, glass effects, motion, and slider style. |
| **Sharing & access** | Home network, secure connection, pairing, and away-from-home access. |
| **This server** | Accounts and password, backup, diagnostics, and About. |

### Sound settings for all music

- **Crossfade** blends the end of one song into the next, from off to 12 seconds. Songs from the same album stay gapless.
- **Volume leveling (ReplayGain)** evens out loudness using information stored in music files. **Off** plays files as they are. **Song** makes every song a similar loudness. **Album** keeps the differences between loud and quiet songs on an album. **Automatic** uses album leveling when playing an album in order and song leveling when shuffling.
- **Streaming quality** offers **Studio (24-bit / 48 kHz)**, the default, and **Studio Max (24-bit / 96 kHz)**. Studio Max uses about twice the network bandwidth and works best on wired or strong Wi-Fi. The change applies from the next song.

### Make WavWiz look the way you like

**Settings › Appearance** applies only to the phone or computer you're using and saves automatically.

- Choose one of ten themes, including the light **Daylight** theme, or **Custom** to set your own colors.
- Set **Display size** to **Extra small**, **Default**, or **Large**. Try **Large** on a TV across the room.
- Turn off **Glass effects** for solid panels, which can be faster on older computers and TVs.
- Turn on **Reduce motion** to stop animations and scrolling titles.
- Choose **Gradient** or **Flat** under **Slider style**.

=== sharing | Share WavWiz and back it up
### Pair a phone or another computer

1. Connect the phone or computer to the same home network.
2. In WavWiz, open **Settings › Sharing & access**.
3. Under **Pair a phone or a PC player**, select **Show a pairing code**.
4. Scan the QR code with the phone's camera, or enter the code on the other device. The code works once and expires in a few minutes.

### Turn on the phone microphone

Normal music playback and controls work without a secure connection. To use a phone's microphone for calibration, announcements, or **Check with phone**, open **Settings › Sharing & access › Phone & HTTPS** and select **Set up secure connection**. Follow the steps on the phone. On an iPhone, after installing the profile, open the iPhone's **Settings › General › About › Certificate Trust Settings** and turn on WavWiz.

### Use WavWiz away from home

WavWiz supports away-from-home access through **Tailscale**. With Tailscale connected on the server and on your phone or computer, use the Tailscale address shown in **Settings › Sharing & access**. WavWiz doesn't open ports on your router or expose itself to the public internet.

### Give people their own accounts

Open **Settings › This server › Accounts & password** and select **Add user**.

- An **Admin** can change every setting and manage users.
- A **User** can play, pause, and change volume. Under **Can control zones**, you can limit a user to certain zones; leaving all unselected allows every zone.
- Guests don't need an account to use Jukebox.

Use **Revoke** beside a paired device to remove its access. To change who is using the current screen, open the account menu and choose **Switch user** or **Sign out**.

### Back up and restore

Open **Settings › This server › Backup**.

- **Back up now** saves a backup on the server. The last 10 are kept.
- **Export settings…** downloads a **.wavwizbackup** file, which you can keep somewhere else or use to move to another computer.
- **Import settings…** and **Restore…** show what will change before restoring. WavWiz saves the current settings first so you can undo a restore.

Backups include settings, playlists, scenes, schedules, alarms, EQ presets, device names, and delays. They don't include passwords, certificates, or tokens, and they aren't a copy of your music files. Keep a separate backup of your music.

=== phone | Use WavWiz on your phone
[[phones:phone-home:phone-queue:phone-np|Phone screens: Home, an open queue, and Now Playing.]]

### Add WavWiz to your iPhone Home Screen

1. Open WavWiz in **Safari**.
2. Tap **Share**, the square with an arrow pointing up.
3. Scroll and tap **Add to Home Screen**, then tap **Add**.
4. Open WavWiz from its new icon. It opens full screen, like an app.

The Home Screen app may ask you to sign in once, even if you were already signed in Safari. It keeps the same device name and calibration settings.

### Choose whether the phone plays audio

In **Devices**, or at the top of **Settings** on a phone, choose:

- **Plays audio** to use this phone as one of your WavWiz devices.
- **Control only** to use the phone just as a remote for your other devices.

If the phone is playing audio, tap the screen once if it asks you to start sound. Keep WavWiz open on an iPhone that's playing audio: iOS can stop web audio when the phone locks or you switch apps. For music that should continue with the phone locked, play it on other devices and use the phone in **Control only**, or send audio with AirPlay.

### Lock screen controls

After you've tapped once in WavWiz, the phone's lock screen can show the song and cover and let you play, pause, skip, or move through the song.

=== desktop | Use WavWiz on a computer
You can use WavWiz in any supported desktop browser by opening the server's address. On Windows, WavWiz Player also has its own window and a menu in the system tray, near the clock.

### The Windows tray menu

The tray menu includes **Open player**, **Start Jukebox** or **Stop Jukebox**, **Mini player**, **Calibrate speakers**, **Open in my web browser**, **Server & pairing**, **Open log folder**, and **Exit**.

### Mini player

Open **Mini player** from the Windows tray menu, or press **Alt+M**. It shows the current song, playback controls, volume, and what's up next, and lets you switch queues and choose devices.

Right-click the mini player for more options:

- **Keep on top** keeps the mini player above other windows.
- **Transparency** changes how see-through it is.
- **Open full app** returns to the full WavWiz window.
- **Close mini player** closes the small window. Closing it doesn't stop the music.

### Use a computer as a remote only

At the top of **Devices**, set **This device** to **Control only** if that computer or browser shouldn't play audio itself. Choose **Plays audio** to make it a playback device.

### Keyboard shortcuts

| Key | Action |
|---|---|
| **Space** | Play or pause |
| **Left / Right arrow** | Move backward or forward in the song |
| **Ctrl+K** or **Command+K** | Search; in Settings, search all settings |
| **Enter** in Library search | Show all search results |
| **Ctrl+Z** | Undo a queue change |
| **Esc** | Close Now Playing or an open menu |
| **Alt+M** | Open or close the mini player in Windows |

> **Tip:** If WavWiz is on a large TV used as a monitor, adjust **Settings › Appearance › Display size** until the text and buttons are comfortable to read from where you sit.

=== tips | Tips and tricks for everyday listening
| What you want to do | How to do it |
|---|---|
| **Play the same music in several rooms** | Open the queue's device list and select **Everywhere**, or select the zones you want. |
| **Play different music in each room** | Create a separate queue for each room and assign that room's devices to it. |
| **Take the music with you to another room** | Add the new room's device to the same queue, then remove the device you left behind. |
| **Hear one song next without losing the queue** | Right-click or touch and hold the song and choose **Play next**. |
| **Keep a good mix** | Open the queue and select **Save as playlist**. |
| **Try a radio station without saving it** | Select **Play** in the radio directory. Only **Save** adds it to your stations. |
| **Stop guests from making things too loud** | Set each device's maximum with its volume padlock, and let guests add songs through **Jukebox**. |
| **Keep one room on its own music** | Turn on **Zone Lock** in that zone's **Zone settings**. |
| **Send audio from your iPhone to one room** | Turn on **AirPlay** in that zone's **Zone settings**, then choose that zone, such as **WavWiz – Kitchen**, on your iPhone. |
| **Avoid sudden jumps in volume** | Set **Settings › Sound › Volume leveling (ReplayGain)** to **Automatic**. |
| **Blend one song into another** | Set a **Crossfade** of a few seconds in **Settings › Sound**. |
| **Wake up to music** | Create a morning scene, then create an **Alarm** that uses it with **Fade in**. |
| **Fall asleep to music** | Use the **Sleep timer**, or create a schedule with an **Off time**. |
| **Find music you forgot about** | Rate songs as you listen and look at **Rediscover** and **Haven't heard in a while** on Home. |
| **Fix an artist listed twice** | Merge the spellings in **Library › ••• › Tidy up library**. |
| **Give each family member a different look** | Set **Appearance** separately on each person's phone or computer. |
| **Move your setup to another server** | Use **Settings › This server › Backup › Export settings…**. |

=== trouble | Troubleshooting
| Problem | What to try |
|---|---|
| **The phone can't open WavWiz** | Connect the phone to the same home Wi-Fi, not a guest network. Check that the server is on. On Windows, the home network should be set to **Private**. See **Settings › Sharing & access**. |
| **A device is offline or missing** | Check that it's powered on and on the same network. In **Add a device**, select **Search again**. For Cast, try **Not listed? Add by IP address**. |
| **A device is online but silent** | Check that it's assigned to a queue, isn't muted, and has its volume up. Use **Test sound** in its menu. Check **Output & sync** for the correct output. |
| **Music plays in the wrong room** | Check which queue is selected in the playback bar, then open that queue's device list. |
| **A device won't move to another queue** | Check **Zone Lock** in its **Zone settings**. |
| **Can't remove songs from a queue** | Open the queue and unlock the padlock above the songs. |
| **Rooms sound out of sync** | Run **Calibrate**. Use wired or strong Wi-Fi where possible. |
| **WavWiz doesn't appear in AirPlay** | Turn on AirPlay in **Settings › Devices & zones**, or for a single zone in **Zone settings**. Check that a device is connected and assigned. If needed, use **Restart AirPlay** in **Settings › This server › Diagnostics**. |
| **Spotify doesn't show WavWiz** | Turn on **Spotify Connect** and check that your Spotify account has Spotify Premium. |
| **The phone microphone doesn't work** | Set up the secure connection in **Settings › Sharing & access › Phone & HTTPS**, allow microphone access, and use Safari, Chrome, or the Home Screen app. |
| **New music doesn't appear** | Choose **Rescan folders** from the Library's **•••** menu. Check that the folder or network share is available to the server. |
| **Radio or audio drops out** | Check the network connection. If you use **Studio Max**, try **Studio** in **Settings › Sound**. |
| **An alarm doesn't play** | Check that the alarm is **Enabled**, that its scene includes devices, and that the server's clock and time zone are correct. |

### Get more help

On a computer, open **Help**. On a phone, open **Settings › Help**. **Getting started** reopens the setup checklist, **What's new** lists recent changes, and **Diagnostics** checks devices, the network, and AirPlay and Spotify receivers. You can find your WavWiz version in **Settings › This server › About**.
