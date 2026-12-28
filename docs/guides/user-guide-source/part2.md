
=== playback | Playback and Now Playing
[[pair:np:phone-np|Now Playing on a computer and on a phone. The ring around the cover moves with the music.]]

Select the song information in the playback bar to open the full **Now Playing** screen. Close it with the **X** in the top-right corner, or press **Esc** on a computer.

| Control | What it does |
|---|---|
| **Play / Pause, Previous, Next** | Plays or pauses the current queue, or moves between songs. |
| **Progress bar** | Select or drag to move to another point in the song. |
| **Shuffle** | Plays the queue in a shuffled order. |
| **Repeat** | Repeats the whole queue or, when the button shows **1**, the current song. Turn it off to play through once. |
| **Volume** | In Now Playing, changes the volume of the current queue. |
| **Queue selector and device button** | Switches the queue you're controlling or changes which devices play it. |
| **Microphone / Moon** | Microphone: make an announcement; its arrow chooses the zones. Moon: open the sleep timer. |

### Cover or visualizer

Choose **Cover** to see the album art with a live ring around it. Choose **Visualizer** to show a moving display instead, then open the style menu to pick **Waveform river**, **Analog needle**, **Ring**, **Spectrum**, **VU meters**, **Graphic EQ**, **Octave EQ**, or **Phosphor scope**.

### Rate the current song

Open the menu for a queued song and choose **Rate & favorite ›** to give it one to five stars or mark it as a favorite. You can also right-click or touch and hold the cover in Now Playing.

> **Tip:** Rate songs as you listen. WavWiz uses ratings for the **Top rated** and **Rediscover** shelves on Home, and favorites are easy to find under **Library › Favorites**.

=== library | Your music library
[[fig:library|The Library, showing albums and the A–Z rail along the right edge.]]

**Library** has four tabs: **Music**, **Playlists**, **Radio**, and **Inputs**. Under **Music**, browse by **Artists**, **Albums**, **Genres**, **Years**, **Recently added**, **Folders**, or **Favorites**.

- Use **Sort** to change the order, such as by artist, name, year, or date added.
- Use the **A–Z** rail to jump through a long alphabetical list.
- Open an album to **Play** it, **Shuffle** it, **Add to queue**, or play an individual song.
- Switch between tiles and a list, and choose small, medium, or large tiles, in **Settings › Music › Folders & view › Library view**. These choices apply only to the device you're using.

### Search

Press **Ctrl+K** (**Command+K** on a Mac) to jump to search, or use the search box in Library. On a phone, Home also has a search button. In Library, press **Enter** to show all results. Searching while on **Playlists**, **Radio**, or **Inputs** searches that tab.

### Add your own music

1. Open **Settings › Music › Folders & view**.
2. If the music is on a network share that needs a login, save the login under **Network share logins (NAS)** first.
3. Enter the folder under **Music folders** and select **Add**. WavWiz scans it in the background.
4. After adding files later, select **Rescan now**, or choose **Rescan folders** from the Library's **•••** menu.

To use a Subsonic or OpenSubsonic server such as Navidrome, or a Jellyfin server, add it under **Remote libraries**. See **Remote libraries** on the next page.

=== remote | Remote libraries

### Add a remote library

1. Open **Settings › Music › Folders & view** and find **Remote libraries**.
2. Under **Server type**, choose **Navidrome / Subsonic** or **Jellyfin**.
3. Enter the server address, user name, and password. A label is optional.
4. Select **Add**. The server appears in the list, where you can test or remove it.

The source menu at the top of Library then lets you show **Local**, **Remote**, or **All**. Songs from a remote library show under **Library › Remote**.

### Jellyfin servers

For a Jellyfin server, the password is not saved. WavWiz keeps only a sign-in token, stored encrypted on this server. If the token is revoked, the server shows **sign in again**, and you enter the password to sign in again.

Each Jellyfin server has two switches, both on to start:

- **Report plays to Jellyfin** tells Jellyfin when a song starts, how far it plays, and when it stops.
- **Sync favorites** keeps hearts on songs from that server in sync both ways.

### Remote libraries on Home

When a remote library is connected and has albums for a shelf, Home adds a section for that server, such as **From Jellyfin**, below the local shelves and before **Your playlists**. The server's name appears under the heading and on each album.

- Jellyfin can show **Resume**, **Recently played**, and **Most played**. Resume albums show where they stopped, such as "Resume · 0:48 in".
- Navidrome and OpenSubsonic can show **From Navidrome** or **From OpenSubsonic**, with **Recently played** and **Most played**. They do not get a Resume shelf.

A remote shelf stays hidden unless that library is connected and has data for it. If a server is offline, its section doesn't appear, and the rest of Home stays the same.

=== libtools | Keep your library tidy
In **Library**, select the **•••** button at the end of the row of tabs. Besides choosing a queue, this menu opens the library tools.

| Tool | What it's for |
|---|---|
| **Tag & cover fix** | Looks online for missing titles, artists, albums, and covers. Review the suggestions before saving. |
| **Tidy up library** | Finds songs missing information and merges different spellings of the same artist. |
| **Library health** | Finds duplicate songs, missing information, albums without covers, files WavWiz can't play, and hidden songs. |
| **CD ripper** | Copies a CD into your library, matching the album and tracks. Available on desktop when ripping is enabled. |

### Fix tags and covers

1. Open **Tag & cover fix** and select **Find missing tags and covers**.
2. Review each suggested change. Choose which changes to approve.
3. Select **Save approved**. Nothing changes until you save.
4. To reverse a change, open **Past lookups** and use **Undo**.

To correct a song yourself, choose **Edit tags yourself**, or right-click a song and choose **Edit tags…**. You can change the title, artist, album, genre, year, and more.

> **Important:** Tag & cover fix offers an option to also write tags and covers into the music files. Undo restores WavWiz's own information, but it does not remove tags or pictures already written into those files.

### Merge artist names

In **Tidy up library**, look under **Same artist, spelled differently**. Choose the spelling to keep and select **Use this spelling**. This changes only how the names appear in WavWiz. Your music files stay the same, and you can undo a merge.

### Check library health

**Library health** groups problems into categories. **Hide** removes a song from view; you can show hidden songs again from the same tool. This screen never deletes or moves your music files. Use **Check again** to rerun the check, or **Save list to a file** to export the list.

### Artwork and listening history

In **Settings › Music › Artwork & history**, turn on online artwork, look up missing covers, or rebuild covers. **Listening history** keeps the last 500 plays. A song counts as played after half of it has played, or after four minutes. You can also connect **Last.fm** there if you have your own Last.fm API key.

=== playlists | Playlists and smart playlists
[[fig:playlists-crop|The Playlists tab, with buttons for creating and importing playlists.]]

### Make a playlist

- Open **Library › Playlists**, select **New playlist**, and name it.
- Right-click or touch and hold a song or album and choose **Add to playlist…**. This adds the songs as they are at that moment.
- In an open queue, select **Save as playlist**.

Right-click or touch and hold a playlist to **Play**, **Play next**, **Add to queue**, **Add to queue in…**, **Export as M3U8**, **Export as CSV**, **Rename…**, or **Delete playlist**.

### Smart playlists

A smart playlist fills itself using rules. Select **New smart playlist**, then start from a preset: **Recently added**, **Most played**, **Never played**, **Favorites**, or **Rediscover**. Or build your own rules, for example by genre, year, format, artist, or folder.

Choose whether songs must match **All** or **Any** of the rules. You can limit the number of songs and choose how they're picked, including **Random**. WavWiz shows which songs match as you edit. Name the playlist and select **Save**.

### Import and export

1. Select **Import playlist** in **Library › Playlists**.
2. Choose an **M3U**, **M3U8**, **PLS**, **XSPF**, or **CSV** file, up to 8 MB.
3. Review the import report. For a close match, choose **Accept**, **Pick another**, or **Skip**. You can export the list of songs that weren't found.

Importing matches the list to songs already in your library; it doesn't download music from another service. For a playlist from Spotify, Apple Music, or YouTube, convert it to CSV first.

> **Tip:** Use a regular playlist for a fixed party lineup. Use a smart playlist for a collection that should grow on its own, such as every song in a favorite genre.

=== radio | Radio, podcasts, and live inputs
### Listen to internet radio

1. Choose the queue you want to use.
2. Open **Library › Radio**.
3. Under **Find a station**, search by name, using at least two letters. You can narrow the results by **Genre** and **Country**.
4. Select **Play** to listen. Select **Save** if you want to keep the station.

Playing a station from the directory doesn't save it. Saved stations appear at the top of the Radio tab and on Home under **Recent radio stations**. Select a saved station to play it. Right-click or touch and hold it to **Rename…** or **Remove station**.

If you know a station's stream address, select **Add station** and paste the address, starting with **http://** or **https://**. For a podcast, select **Add podcast** and paste the podcast's RSS feed address.

Radio and the online directory need an internet connection on the server.

### Play live audio from a computer

**Library › Inputs** streams live audio from a computer running WavWiz Player. This can be the computer's own sound, a microphone, a line-in connection, or a digital S/PDIF input.

1. Open **Library › Inputs**.
2. If the input isn't listed, an administrator can select **Turn on another input**.
3. Select the gear on the input to open **Input settings**.
4. For a microphone, set **Mode** to **Live source** if it's currently set to **Muted (for Announce)**.
5. Select **Play** on the input. Select **Stop** when you're finished. The previous queue returns paused.

### Input settings worth knowing

- **Display name** gives the input a friendly name, such as "Turntable".
- **Turntable mode** can start playing automatically when the record starts. If the level is very low, check that the turntable's phono preamp is on.
- For a PC's own sound, choose **Sync with WavWiz** to hear the synced copy on that PC, or **Real time** for no added delay on that PC while other rooms play in sync.
- **Turn off this input** disables it.

> **Tip:** Keep a microphone away from the speakers playing it to avoid feedback. A Bluetooth headset microphone also switches the headset to lower call-quality sound while it's open.

=== airplay | AirPlay, Spotify Connect, and network devices
There are two directions to keep in mind. You can **send music to WavWiz** from a phone or computer, and WavWiz can **play music on** AirPlay, Cast, and DLNA devices that you've added.

### Send music to the whole house

1. In WavWiz, open **Settings › Devices & zones** and turn on **AirPlay** under **AirPlay & Spotify Connect**.
2. Make sure at least one connected device is assigned to a queue.
3. Connect your iPhone, iPad, or Mac to the same home network.
4. Open the AirPlay list on that device and choose **WavWiz – Everywhere**.

WavWiz starts the incoming music on the queue that has the most devices and brings in the devices from other queues for that session. When AirPlay ends, the previous queue returns. It resumes if it was playing before.

### Send music to one zone

[[side:zone-settings|Zone settings, with AirPlay directly below Zone Lock.]]

1. Open **Devices**, select **•••** beside the zone, and choose **Zone settings**.
2. Turn on **AirPlay**, directly below **Zone Lock**. This requires an administrator sign-in.
3. On your iPhone, iPad, or Mac, choose the zone's name from the AirPlay list, for example **WavWiz – Kitchen**.

Each zone's AirPlay switch is off by default. The name appears only while at least one device in that zone is connected and its audio output is available. Renaming the zone changes its AirPlay name too. Turn the switch off to hide that zone's name; turning it off during a session ends that session.

The zone switch controls AirPlay only. A zone named "Everywhere" appears as **WavWiz – Everywhere zone**, so it doesn't conflict with the whole-house name.

### Spotify Connect

Turn on **Spotify Connect** in **Settings › Devices & zones**. Spotify Connect requires a **Spotify Premium** subscription. In the Spotify app, open the list of devices and choose **WavWiz – Everywhere**.

### Play WavWiz on AirPlay, Cast, and DLNA devices

Add these devices with **Devices › Add a device**, then put them in zones and queues like any other device. Leave **AirPlay 2 speakers** on for devices that need it, such as Sonos, WiiM, and some TVs. **Buffered audio (AAC)** makes pause and seek faster; turning it off uses uncompressed realtime audio.

### If streamed music is too quiet

**AirPlay boost** and **Spotify Connect boost** add up to 6 dB. Leave **Limiter on AirPlay, Spotify and inputs** on to catch loud peaks.
