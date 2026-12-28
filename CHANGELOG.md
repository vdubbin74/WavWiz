# Changelog

All notable changes to WavWiz are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project uses a **public beta** versioning scheme (0.x). Dates may be
approximate for early builds.

WavWiz is currently in **beta**. Breaking changes and rough edges are expected.

## [0.9.6] - 2026-12-27 (beta)

Changes since 0.9.3.

### Added

- **Jellyfin connector.** A Jellyfin library can be added as a remote library, and Home can show shelves from it.

### Changed

- **Installer.** On a PC that only had the player, Setup no longer offers the server. The option at the end of Setup opens the player.
- **Devices.** Play all / Pause all is on Queues, not on Devices. On a phone, the queue buttons on Devices fit their words instead of stretching.
- **Buttons.** Forget and the other bright or flat buttons use the quiet dark style with a thin theme outline, including the Done button in Input settings.
- **Library tiles.** Tiles size themselves to the window again and match across Artists, Albums, Genres, Years and the other categories. Play-only tiles put the play button in the bottom right, like Home, and the artist buttons sit inside the circles so they are not cut off. Artist tiles show the saved artist photo when there is one. Genre and Years tiles on the Windows server show the multi-album collage again. Radio stations show a play button on hover.

### Fixed

- **Player window.** The Windows player window starts on the app's own thread, so it no longer stays on the loading screen and stops responding.
- **Tray menu.** Clicking a tray menu item no longer crashes after the menu closes.
- **Jukebox.** The page stays where you scrolled instead of jumping back to the top.
- **Volume lock.** The older hidden volume limit moves onto the Volume Lock. Volume stops at the locked level, the locked bar is no longer grey, the lock follows the theme's indicator color, and sliders no longer flash on hover.
- **Input settings.** The gain slider matches the volume sliders.
- **Home shelf arrows.** Pressing an arrow again keeps moving a full page.
- **Library.** Album favorites, the Library options button, back buttons, and restoring the Library tab and scroll position.

## [0.9.3] - 2026-12-26 (beta)

Fixes since 0.9.2.

### Changed

- **CD ripper.** The page layout was redone, with a Genre field that is saved into the ripped files. The page stays scrollable as the track list grows.

### Fixed

- **Phone Now Playing.** The ring no longer shows behind the visualizers.
- **Queue volume** on the phone no longer says "queue not found".
- **Sleep timer** shows which choice is selected. Sleep Off and End of song work on the queue being viewed, including when there is no Main Queue.
- **Queue reorder.** A manual queue reorder is kept on the server, including with shuffle on.

## [0.9.2] - 2026-12-26 (beta)

The first public release of the new WavWiz desktop and iPhone layout. It follows 0.8.4.

### Added

- **New desktop and iPhone layout.** A left menu on a desktop and a floating tab bar on an iPhone, with Home, Devices, Library, Queue, Scenes, Jukebox and Settings. Queues are kept separate from zones: a queue holds the music, and each zone plays one queue.
- **Zone AirPlay switch.** Zone settings has an AirPlay switch for that zone. It is off until you turn it on, and then the zone shows up as its own AirPlay speaker ("WavWiz – " and the zone name).
- **Redesigned speakers, scenes, alarms, schedules and the sleep timer.** Alarms and schedules now use scenes. The sleep timer can apply to Everywhere or to chosen zones.
- **Library updates:** the A-Z rail, playlist import and export, and Recent radio stations on Home. Playing a station from the directory no longer saves it.
- **Compact mini player**, opened from the redesigned dark system tray menu.

### Changed

- **Upgrade from 0.8.4.** Setup upgrades an existing 0.8.4 install in place, keeps a safety copy of the old data, and brings over the library, settings, speakers and queues. Each old zone that had speakers becomes its own queue.
- **AirPlay** starts on the queue the speakers are already on.
- Tidy up, Tag & cover fix, Library health and tag editing follow the app theme and button style on phone and desktop.

### Fixed

- **Long queue names on the phone Devices page** no longer push the zone menu (•••) off the right edge. The queue picker shows only the queue name and shortens it when it is long.
- Speaker reconnects and the first Add a speaker search.
- House AirPlay and Spotify start when a queued speaker is online, and the Jukebox preview scrolls with the page.
- Phone fixes: the lock screen, the PIN screen on short windows, and slide-up menus that close with a swipe.
- The 6-digit pairing code box is wider, so all six digits stay visible at high display scaling.
- The Docker image includes the receiver helper and reports version 0.9.2.

## [0.8.4] - in progress (beta)

### Changed

- **Keep playing follows the queue you have now.** Similar music judges each pick against a weighted profile of the recent session (the last 16 songs of the queue, recent songs count more, and songs Keep playing added itself count a quarter), not only the song playing when the queue ran dry. Related artists (from play history or shared playlists) only count when they are in the session's genre, and a whole album you queued no longer uses up the limit on that artist's songs. A Start station's fixed seed ends once you replace or change the queue, so a rap station left on earlier no longer steers a new Metallica queue to rap.
- **Home row arrows are half-moon edge tabs on a PC.** The overlay arrows sit flush against the row edges as thin, shallow elliptical tabs (17 x 56 px). Library Home has no A-Z rail, so it no longer keeps the hidden rail's space or the panel gutter, and the rows reach the right edge.
- **Devices MASTER VOLUME on a PC.** The desktop Devices master row reads "MASTER VOLUME" (the phone's wording), and the label and slider line up on the left with the All off / New zone buttons.

### Fixed

- **A-Z rail on every name-sorted Library list,** Remote too; re-sorting no longer shows a big-then-shrink jump, and Library Home art follows the Tile size setting.
- **Phone Queue** hides the "Now playing" summary.
- **Phone: Shuffle and Repeat are hidden while live radio plays,** because they do nothing for a stream. They come back for normal tracks. PC and TV are unchanged.

## [0.8.3] - 2026-12-07 (beta)

### Added

- **Hi-res chip on Local.** Albums and Recently added get a Hi-res chip that shows only lossless albums with a bit depth of 24 or more, or a sample rate above 48 kHz (the same test as the HI-RES badge); the album count follows, and turning it off shows everything again. It is a filter for the moment you are in (not remembered). On Expanded it sits in the sort row right after the A–Z button; on a phone and in the side panel it sits at the right end of the count line (where the Remote library dropdown lives), so no header gets taller and Artists / Albums / the other tabs stay lined up.

- **More by this artist on album pages.** Under an album's songs, a shelf lists the artist's other albums in your library (the open album is left out; it uses the album artist) with the same scrolling cards and See all as Home. If the artist has no other album, or the album is by Various Artists, there is no shelf.

- **Three more Home shelves.** *On repeat* (albums you've played the most, among those you played in the last 30 days), *Top rated* (albums with songs you rated 4★ or 5★) and *Haven't heard in a while* (songs you played 3+ times but not in the last 3 months). They are built from the play counts and ratings WavWiz already keeps, scroll and open like the other shelves (See all included), and a shelf with nothing to show is simply left out. Note: WavWiz keeps a total play count and the last-played time for each song, not a date for every play, so On repeat ranks by total plays among albums played in the last 30 days rather than counting only the last 30 days.

- **Add to playlist is faster.** The picker (for a song, an album, an artist, the queue, or several picked songs) now has New playlist… right at the top: type a name, press Enter, and it makes the playlist and adds the songs in one step. The last playlists you added to show first under Recent (up to five, remembered on each device), then All playlists; a Find box appears when you have more than eight playlists.

- **Pick several songs at once.** On a PC, Ctrl-click (or Cmd-click) song rows to pick them, Shift-click to pick a range, in the Library's songs lists, album pages, search results and the songs inside a playlist; a plain click still plays. On a phone, open a song's ⋯ menu and choose Select, then tap (or long-press) more songs. A bar at the bottom of the Library shows how many are picked with Play next, Add to queue, Add to playlist… and Clear (Esc also clears). Dragging any picked song drags all of them, in list order, to the queue or onto Playlists. Albums, artists and remote songs are not pickable.

- **Radio search also looks up the station directory.** The search box at the top of Radio still filters your saved stations first. After two characters, a More stations list appears underneath with matches from the same directory Find stations uses. Each result has Play (plays without saving) and Save (the heart starts off). Already-saved stations are left out. Phones and TVs can use the same list; Play and Save are keyboard-reachable.

### Changed

- **Smart playlists are a header chip, like Local's Artists / Albums.** The Playlists header has Playlists (regular, default) and Smart chips, plus a + New ▾ menu for a new playlist, a new smart playlist, Save queue and Import. The old Save queue and Import chips, and the Smart playlists section under the regular list, are gone. Tiles and List work the same in both views; smart tiles use a mosaic or a generated cover and a small Smart badge. Search and the count line follow the selected chip, and the pick is remembered. See all on Library Home's Your smart playlists shelf opens Playlists > Smart. Dragging onto the Playlists tab still lands on regular playlists.

- **Start station and Similar music put genre first.** Starting a station from a song, an artist or an album, and Keep playing's Similar music when the queue runs out, prefer songs in the same genre, then a nearby genre (for example Rock and Alternative Rock), and only then artist, year or tempo. The opening station queue aims for 20 songs, or as many as the library has, with no repeats. The same artist is not played twice in a row. Songs without a genre tag still use the previous similarity rules.

### Fixed

- **Radio's + Add chip stays on screen in a tight Library panel.** Any genre and Any country share the leftover width (the names shorten with an ellipsis) so + Add is always visible, on the same one-line row, including the default panel at 1280 CSS pixels (a 4K screen at 300% scaling) and the narrowest panel. The row does not get taller.

- **Playlists has a working Tiles view on a phone.** The Tiles/List buttons in the Playlists header now switch the list to the same cover tiles Albums uses (a 2×2 mosaic, play, ⋯, Imported / to-review pills) and back. On a phone the Library used to drop that pick, so Tiles did nothing. Phone and the compact PC panel share one Tiles/List choice across Playlists, Radio and Local, the same way Radio already did; the expanded Library still remembers Playlists on its own.

- **Radio and Playlists chips follow the theme's button corners.** Genre, country, + Add and + New use the same radius, padding and type as Local's Home/Artists chips, so a rounded theme no longer leaves them square. On a phone they stay pills, same as Local.

- **Radio header lines up with Local and Remote.** Radio uses the same search field at the top (same size, style and place; only the placeholder and what it searches are different). The chip row under it holds Any genre and Any country (the same size as Local's Home/Artists chips) and a + Add chip that opens a small popover (or a sheet on a phone) for a stream URL or podcast RSS. Typing in the search box, or picking a genre or country, filters your saved stations first and then shows More stations from the same directory Find stations used. Pasting a stream or feed URL offers Play / Add as a top result. The sort row and tiles/list buttons stay put, and the count line reads "My stations · 37" (or "N saved · M more" while searching) where Local shows "1249 artists". The large My stations heading and the old Find stations form are gone so the first row lines up with Local.
- **Drag onto the Playlists tab, and the Playlists header matches Local.** On a PC, dragging songs, albums or artists from the Library and hovering the Playlists tab for a moment opens regular Playlists so you can drop them on a playlist (smart playlists are not drop targets). After a drop you stay on Playlists. Esc cancels the drag. The hint now says what actually works (on a phone, use a song's ⋯ menu or long-press). Playlists uses the same search field, Playlists / Smart chips and a + New ▾ menu (new playlist, new smart playlist, Save queue, Import…), the same sort and tiles/list buttons, and a "12 playlists" (or "N smart playlists") count line; the large heading and create form are gone.

- **Library Home shelves scroll sideways with the mouse wheel.** On a PC, the wheel over a shelf (Jump back in, Recently added, Rediscover, Your smart playlists) moves the cards left and right. A trackpad or Shift+wheel already going sideways is left alone. When the shelf is at the end in that direction, the page scrolls as usual. Phones and TVs are unchanged (swipe and the arrows still work).

## [0.8.2] - 2026-12-06 (beta)

### Added

- **Playlist import with a match report.** Import M3U, M3U8, PLS, XSPF or CSV playlists (including CSVs from Exportify, Soundiiz and TuneMyMusic) from the Import button on Playlists, by dropping a file anywhere on the Playlists list on a PC, or with the file picker on a phone. Songs are matched against your library by file path (also after a drive or folder move), ISRC, or title, artist and length; close-but-not-sure matches are held for a look instead of guessed. The new playlist keeps everything that matched, and a match report shows Matched, Needs a look and Not in your library, with Accept, Pick another, Skip, Undo and Accept all. The report can be re-opened any time from the playlist's ⋯ menu, and the songs that were not found can be saved as a CSV. Clear messages for an empty file, an unknown format or an unreadable XSPF.
- **Playlist export.** Any playlist can be exported as M3U8 or CSV from its ⋯ menu.
- **Playlist ⋯ menu and pills.** Tapping a playlist row opens it; the ⋯ button has Play, Shuffle, Re-open import report, Export M3U8, Export CSV, Rename and Delete. Imported playlists show an "Imported" pill, and an "N to review" pill while the report still has songs to look at.
- **Star ratings (0-5).** Rate songs from the song menu on a PC (Rate row and Clear rating), the song sheet on a phone (big stars), or the Now Playing bar (stars after the heart on a PC; a star chip beside the heart on a phone that opens a small rate popover). Library rows show a small star chip. Ratings are saved on the server, so every device shows the same stars. Hearts and favorites are unchanged and kept.
- **Play stats.** The server now keeps a lifetime play count, last played date and skip count for every local song (a song counts as skipped when another one starts before it counted as played).
- **Library Home.** A new first tab and the Library's default page: big square-cover shelves for Jump back in (albums you played most recently), Recently added, Rediscover (songs rated 4★ or more that haven't played in 6 months) and Your smart playlists, with See all and scroll arrows on a PC and a swipe on a phone.
- **Album page.** A big cover over a soft backdrop made from the cover's colors, with the year, song count, total length and a quality badge (for example FLAC 24-bit / 96 kHz, or MP3 320 kbps), Play, Shuffle, Start station, the heart and a ⋯ menu, then the songs with their star chips. On a phone the header is compact and the buttons fit one row.
- **Artist page.** A photo banner (or a themed name card when there is no photo), a short bio from Wikipedia with a credit and a Read more link (only when online pictures are on; cached, and the page works offline without it), Top 5 songs by play count, the albums newest first, and Play, Shuffle and Start station.
- **Start station.** From an album or artist page: plays that album's or artist's best songs followed by similar music, and turns the zone's Keep playing to Similar music so it keeps going (the queue it replaced is saved in Queue history).
- **One search box for everything.** The Library search now finds songs, albums, artists, playlists (including smart playlists) and radio stations at once, grouped under a Top result, Songs, Artists, Albums, Playlists and Radio. It forgives typos ("beatls"), ignores accents, upper / lower case and a leading "The", and matches the start of a word ("midn" finds Midnight City). The server keeps a search index that is rebuilt after each rescan and answers in a few milliseconds, also on big libraries.
- **Start station from a song.** The song menu (PC) and the song sheet (phone) have Start station: a rolling queue from that song (same artist, similar genre, album artist and nearby years; favorites and higher-rated songs come up more often, songs played a lot a little less; a close tempo counts only when the files have a BPM tag). No song repeats and never the same artist twice in a row; Keep playing tops it up as it plays.
- **Library health** (Library > Library health, on a phone too). Finds duplicate songs (same artist, title and length, with the format and bit rate of each copy and the best one marked Keep), songs missing an artist, title or album, albums without a cover, and files WavWiz could not read. Hide takes a song out of the WavWiz library (Show again brings it back; it stays hidden after a rescan), Open folder shows the folder in Folders, Copy path copies it, Fix tags opens the tag editor, and Download list saves a CSV. WavWiz never deletes or moves your files.
- **Tag & art editor.** Edit title, artist, album artist, album, track and disc number, year and genre for one song (song menu > Edit tags…), a whole album (album ⋯ > Edit album tags…) or the songs Library health picked. Set a cover from a picture file, or press Look it up to find the album on MusicBrainz (one request a second) with its cover from the Cover Art Archive, check the before / after list, and save. The tags are written into the files with a backup, and Undo last edit puts them back. When the music is on a read-only share, WavWiz says so and keeps the edits in its own database instead (they stay after a rescan). Admin only; it extends Tag & cover fix (each edit is listed there too).
- **Playlists as tiles.** The Tiles button on Playlists now shows real tiles (same size as album tiles) with a 2×2 cover mosaic, the name, the song count and the Imported / to review pills; click, ⋯ menu, right-click, long-press and drag-onto still work. List view is unchanged and the choice is remembered.

### Changed

- **Album tiles** are bigger with more space between them, a soft shadow, a play button on hover (PC), and the artist and the year with the format (for example 2024 · FLAC 24-bit) under the title.
- **Loading** shows grey placeholders shaped like the page that is coming, and pages fade in instead of popping in.
- The library scan now also reads the bit depth of lossless files (once, on the first scan after the update) for the quality badges.
- **Smart playlists, improved.** Any number of rules, matched on All or Any, with rules on artist, album artist, album, genre, year or decade, rating, favorite, play count, last played, date added, length, format and folder. Optional limit with a sort (random, most played, recently added or highest rated), quick presets (Recently added, Most played, Never played, Favorites, Rediscover) and a live preview of the songs while you edit, on PC and phone. Smart playlists made in 0.8.1 and earlier are upgraded to the new rules automatically with the same songs.
- **Artwork polish.** Sharper covers, rounded corners and a soft shadow on tiles, a shimmer while a picture loads and a short fade-in (no motion on TV or with reduced motion). Genre and year tiles show a collage of their own album covers under the theme tint; playlist rows show a cover mosaic; artist photos only where already cached (otherwise the name card). The Remote library and Radio get the same treatment; a station without a logo shows the themed generated cover with its initials (numbers left out, so "KEXP 90.3" reads KE).
- **Genre and year tiles:** the song count sits in the bottom-right corner, so every tile looks the same whether the name takes one line or two.
- **Analog dials EQ:** the ring of ticks around each knob lights with that band's live music level (theme accent, brighter and glowing toward the top). The knobs, values and response curve work as before. The animation stays off on a TV and with reduced motion.

### Fixed

- **Big album cover on a TV.** On a TV page the visualizer is hidden, which left a large empty band above the Now Playing title and controls. That band now shows the current album cover, large, centered, and fitted so the whole picture is visible (no crop). It uses the same artwork (and the same fallback) as the thumbnail. If there is no picture, the usual placeholder is shown, or the band stays empty — never a broken image. Phones and regular PC layouts are unchanged.
- **Speaker settings no longer jump when you nudge the delay.** Changing Delay / sync offset by a millisecond (the slider, the +/− buttons, or a typed value) could bump the page up a little, because saving the new value refreshed the page and the “Saved” mark shifted the header. The scroll position now stays put, the field you are using keeps focus, and the same goes for the other auto-save sliders on that page (volume, EQ, and the rest).
- **Sliders glow on hover, so you can see when the mouse wheel will fine-tune them.** On a PC, hovering a range slider (Speaker settings, the mixer, volume, EQ, Calibrate, and visualizer settings) lights a short accent glow around the track and thumb. Phones and touch are unchanged. The existing keyboard and TV focus rings stay as they are. With “reduce motion” on, the glow does not transition.
- **Calibrate by ear starts at the saved delay, and tops out at 600 ms.** Opening By ear used to put the ms slider at 0 even when that speaker already had a delay, so a small nudge meant finding the old number again. The slider and the ms field now start at the speaker's already-saved extra delay versus the reference (0 if it has not been set yet). The range is 0–600 ms, the same as Delay / sync offset in Speaker settings and on the mixer; a typed value is clamped to that once you edit it. A delay saved by an older 0–1000 run is left as it is until you move the slider (opening the window does not rewrite it). Play and Save work as before (the number is still the extra delay on top of the reference). Skip and closing the window leave the saved value unchanged.
- **Older LG TVs (webOS 1-6) and other older browsers can open WavWiz again.** They only ever showed "WavWiz is still starting": the app's scripts and styles use newer syntax those browsers can't read. They now get a compatible copy automatically (same app, compiled for old engines, with flattened styles), while current browsers keep using the normal files. On the oldest TVs (about 2014-2017, webOS 1-3) Now Playing, the controls, menus, queue and the Jukebox pages work, but panels stack instead of sitting side by side and the Default theme colors are used. If a page still can't start, the "still starting" screen and the Jukebox page now show the actual error and the browser's version instead of a generic message, and the Jukebox no longer blames the Wi-Fi when it was the browser. On a TV page Now Playing now starts open (big cover, title and controls) until you pick otherwise.
- **Queue drag-and-drop on a PC.** Dragging songs in the Queue now follows the pointer at every Display size (80–300%): the dragged row stays under the pointer, one drop line shows exactly where it will land with a matching label (Move here: #N, Move K songs here, Stays at #N), the list scrolls when you drag near the top or bottom, and Esc or letting go outside cancels. Dragging from the Library into the Queue lines up too.
- Genre and year tile names no longer break in the middle of a word ("Downtemp-o", "Instrument-al"): names wrap only at spaces, a long single word shrinks to fit, and "…" is the last resort.
- **Song rows in a skinny Library.** With the Library as a narrow side panel (Windows scaling at 200–300 %, or a half-snapped window), search results broke every song title one letter per line and album tracks wrapped every word. Song rows there now stack: the title and artist get the full width on one line each (with …), and the heart, star rating and time sit under them. The Top result card also shrinks to fit. Wide windows and phones are unchanged.
- **Remote tab: one library dropdown.** The Remote tab no longer pushes its tiles down with a library header and an extra row of chips. There is one dropdown, on the same line as the results count ("36 results", right side), listing each remote library by name and, with two or more, "All remote libraries" (artists, albums and search merged; hover a tile to see which library it is from). Your choice is remembered. With one library its name is shown as a small label. Artists, Albums and Recently added now start at the same height as on Local.
- **Devices header on a phone.** The thin line under the DEVICES title is gone on phones, with the Master volume row kept exactly where it was (no jump). PC and TV layouts are unchanged.
- **New radio stations start un-favorited.** Saving a station from Find stations (Save or Play) used to turn its heart on. New stations now start with the heart off on every path (Find stations, + Add station by URL, podcasts, imports). Existing stations keep whatever heart they have, and the heart toggle and Favorites-first sort work as before.
- **Direct and Bit-perfect no longer look like two live switches.** While Bit-perfect is on and the device is playing exclusively, the Direct (no processing) card is grayed with its switch locked and the note "Bit-perfect already skips all processing"; your saved Direct choice is kept and comes back when Bit-perfect goes off. If the device could not be opened exclusively and Bit-perfect fell back to the normal path, Direct is live again and the card says it is the one that applies. The stale shared-mode chips (volume scaled, resampled, Windows shared mode) are hidden while Bit-perfect plays.
- **Bit-perfect card shows the volume once, and tells the truth about it.** The "DAC volume" status chip that repeated the DAC volume | Fixed 100 % control is gone, and a DAC with no volume control now highlights Fixed 100 % (your saved choice is not changed). The hint under Volume says "Bit-perfect: fixed at 100 %, use your amplifier's volume" when the volume really is locked, and only says "Volume moves the DAC's own control" when it does.
- **Bit-perfect vs shared sync: one definition of "when is this frame heard".** The Windows player now stamps DAC time for the shared and the bit-perfect (exclusive) outputs through the same code (queue ahead of the frame + the driver's stream latency, as documented), covered by tests, and logs one `output timing - …` line per open for each mode so the two can be compared on a real PC. The Linux/ALSA output already uses snd_pcm_delay (hardware latency included) in both modes. No offset was changed: any remaining shift on a particular DAC needs the logged numbers from that PC.
- **Announce: the first words are no longer lost on the first announcement.** The first announce of a series started recording before the iPhone had the microphone and audio engine ready, while the banner already said Recording. The banner now says "Starting microphone…" (amber) until real audio is flowing and only then "Recording"; the audio engine is created and resumed inside the same press, in parallel with the microphone permission instead of after it; no early block is dropped. On the speakers, a zone that is stopped (cold outputs) gets a 1.2 s lead-in before the chime and the bed starts that much earlier, so AirPlay, Cast and DLNA outputs are up before the voice and every zone still hears the chime at the same moment. The server logs one `announce: begin …` line per announcement (cold or warm, lead-in, start offset, level) so a first and a second announce can be compared.
- **Announce: the voice now lands at the music's level.** The recording was sent at unity gain (a phone microphone with auto-gain is hot, and about 18 dB above the ducked music) while the music in the zone is much quieter, so announcements blasted. The server now measures the music's level and the voice's level and sets the voice (and the chime, never louder than before) to match the music at the current zone volume, with a gentle soft clip on peaks. Settings > Playback > Announcements > Announcement loudness is an offset from that match (−6, −3, **0 = same as the music**, +3, +6 dB; stored as `announce.levelDb`, −12…+6). Ducking and the volume restore after the announcement are unchanged.

## [0.8.1] - 2026-12-05 (beta)

### Added

- **Two new visualizers: Octave EQ and Phosphor scope.** Octave EQ is a second Graphic EQ in the style of a hi-fi deck's analyzer: ten wide
  octave columns (31 Hz to 16 kHz, the same bands as the EQ sliders) of chunky LED blocks that light in three zones, a peak-hold block on every
  column, a dB scale and the frequency under each column. Phosphor scope is an oscilloscope screen with two traces: left in the theme main
  color and right in the second color, held still by a shared rising-edge trigger, each with glow and phosphor afterglow, slightly offset so
  they stay readable where they cross. The traces are the real left and right channels from the server visualizer feed (the same /ws/viz every
  client uses: the desktop app, the browser, a phone, a TV and the remote). An older server that only sends a mono mix falls back to a delayed
  second trace labelled CH2 DELAY / MONO, so stereo is never faked silently. Both looks follow the theme colors unless you switch them to Custom,
  keep their own settings on each device (every level 0-100%, 50% default; Octave EQ also has a Labels choice), show on the Settings cards and
  in Now Playing on a computer, a phone (tap the album art), a TV and the full-screen view, and need no WebGL, so they also run on a Raspberry
  Pi and older TVs.
- **Stereo pair.** Each speaker now has a Channel setting (Both, Left or Right) in Devices speaker settings. Put two speakers in one zone, set one to Left and one to Right, and use Trim to even out their levels. Works on the Windows player, the Pi/Linux player and the web speaker. The channel is applied first, before EQ, room correction and delay. It is not applied while Bit-perfect is on, or on AirPlay, Cast or DLNA outputs. Master volume is unchanged.

### Changed
- **Speaker settings save as you go; Done and Cancel are gone.** Every field on a speaker's settings page (name, output device, delay, channel, EQ, bit-perfect, lock, volume, and the rest) is written to the server when you change it: dropdowns and switches at once, sliders when you release them (Volume keeps moving live through the shared volume store, including the bit-perfect lock), the typed Delay number when you press Enter or leave the field, and EQ and tone changes about 0.6 seconds after the last change (a drag is one save, not one per step). Writes are coalesced: one request in flight per speaker, and the newest value wins. A field you are editing is not snapped back by a server refresh. A small Saved ✓ appears near the title and fades after about 1.5 seconds; if a write fails, the page keeps your value and shows “Couldn’t save, retry” until the next change. Close (and Back or Esc on the phone) just closes, after sending anything still waiting. A Revert button, off until something changes, puts every field back to what it was when you opened the page, and saves that: the output device is switched back first, then the delay, bit-perfect, EQ, channel, volume, max volume and name. Tested with a mocked server (burst of EQ changes = one save; Revert order; failed-save retry); not yet checked against a real DAC output switch or on a real iPhone.

- **Settings > Appearance grids.** EQ style shows its four looks two per row (a clean 2 x 2 with wider previews, no lone card on the second row),
  and Visualizer shows its eight looks four per row (two full rows). Phones, narrow windows and the 300% display size keep their layouts.
- **Visualizer feed carries left and right waveforms.** After the existing mono mix, stereo levels, octave bands and correlation byte, /ws/viz
  now also sends a 1024-sample left window and a 1024-sample right window. Older pages ignore the new bytes.
- **One button style everywhere.** Buttons now share one shape on every screen and theme (Lacquer included), on phones, PCs, TV and the mini player: text buttons are pills, small icon buttons are circles, and switches and segmented controls (OFF / ON, Library tabs and filters, EQ pickers) have rounded ends. The outlined tags (PLAYING, CAP, LEFT and so on) keep their square corners. Sizes, colors and tap targets are unchanged. If you picked Square buttons for Now Playing (Appearance > Now Playing), they stay square.
- **Zone OFF / ON switch and link button are round.** In Devices, the zone's OFF / ON switch is a pill and the link button is a circle, like the zone count pill.
- **Announce is one pill.** Announce (hold to talk) and its arrow are one rounded control with a thin divider. The arrow still opens This zone / Everywhere, and holding works as before.
- **Phone headers match the full app.** On a phone, the Devices and Library pages now use the same small header as the PC app (DEVICES, LIBRARY). Link all now sits next to All off and All on.
- **Settings sub-tabs on the phone.** Appearance (Theme, Visualizer, EQ, Now Playing) and Devices sub-tabs are one row that swipes sideways when it doesn't fit. Reset this section is on its own line below.
- **Phone track bar follows your style.** The track bar in the phone's full Now Playing view now uses the Track bar style picked in Settings > Appearance > Now Playing: Center wave, EQ bars, LED stack or Classic line. Tap to seek works as before.
- **Zone menu on right-click and long-press.** Right-click any zone card, or press and hold one on a phone, to open that zone's options. This now works for zones with speakers too. Speakers keep their own menu.
- **Master volume buttons match your theme.** The round Mute all and Volume mixer buttons beside the master volume slider now use the theme's accent, like the speaker picker next to them.
- **Records show who's playing when there's no cover.** With the Record album art, a song without a cover shows the artist's initials, the artist name around the label and a small mark, so you can see it spin. It works in every theme. The record in the mini player and Now Playing now also shows the artist photo when the song's own cover is missing, as the Queue does.
- **Reorder radio stations.** In My stations you can put stations in any order, in the list and in the large Tiles view: on a computer, drag the handle on a station or tile, or use Move up / Move down / Move to top / Move to bottom on the right-click menu. On a phone or TV, long-press (or the row or tile menu) has the same Move options — no drag handles on those rows. Sort (A to Z, Recently added, or Favorites first) rewrites the order. The order is saved on the server, so every device shows the same list and it is still there after a restart.
- **Visualizers on the phone:** on phone Now Playing, tap the album art to swap it for the visualizer you picked, drawn in the same
  square (tap again for the cover). It works with the Record art too, and with Graphic EQ, Analog needle and the other looks. Cover art
  is the default, and the choice lasts until you close the tab. The visualizer only runs while it is on screen (not on cover art,
  another page or a hidden tab) and follows your Quality setting (Auto stays light on phones). Settings > Appearance > Visualizer
  and View > Visualizer open on phones again. Narrow PC windows are unchanged.
- **First-run defaults** (new installs and browsers with nothing saved): Graphic EQ visualizer; Now Playing Soft buttons and Disc art
  (Classic line track bar, Spicy color and Midnight Neon stay). Saved picks are kept.
- **Volume leveling (ReplayGain) is Off by default**, so files play exactly as they are. A mode you already picked (Automatic, Song or
  Album) is kept.
- **Settings > Appearance > Reset this section** resets only the sub-tab you are on (Theme, Visualizer, EQ or Now Playing), and its
  Undo button can be clicked while Settings is open.

- **Analog needle visualizer replaces Speaker cone:** a brass level meter with left and right needles (theme colors) and peak lamps,
  plus a phase meter that shows how mono-safe the stereo mix is. On a tall phone screen the phase meter becomes a strip under the
  level dial. It is drawn without WebGL, so it runs the same on a Pi, a TV or an old phone. Anyone who had Speaker cone picked gets
  Analog needle. The visualizer feed adds one left/right correlation byte (older servers simply show the phase meter at center).
- **Analog dials, a fourth EQ look** (Settings > Appearance > EQ): one rotary dial per band with a ±135° sweep. The ring fills right in
  the theme accent for a boost and left in the second accent for a cut, with a small response graph under the dials. Drag a dial up or
  down, scroll, or use the keys; double-click puts a band back at 0 dB. Five dials per row on a phone. Lock EQ dims the dials, shows a
  padlock and ignores the wheel and dragging. LED bars stays the default.
- **Record replaces the Jacket album art** (Settings > Appearance > Now Playing > Album art): a turntable whose record label (the album
  cover) spins at 33⅓ rpm while playing, with a tonearm that follows the song from the outer groove to the inner groove. The arm is
  only an animation (it can't be dragged). When paused the record stops and the arm lifts and swings out. The box keeps its size, so
  nothing moves around it. It also shows in the phone's full Now Playing view. Anyone who had Jacket picked gets Record. Reduced motion
  keeps the record still.
- **Devices panel refresh:** each zone's expand button is now a count pill showing how many speakers are inside next to the arrow
  (down = closed, up = open, theme accent when open). A collapsed zone no longer repeats the count beside its name. The rows above
  the zones (Zones · Speakers, Link all, New zone / Add speaker / Announce) sit tighter, so the zones start about 20–30 px higher on
  PC, the narrow Player window and phones.
- **Lacquer look:** panels, zone cards, settings cards, dialogs and buttons get soft lacquered surfaces (rounded corners, a faint top
  highlight, soft shadows, a press effect) in your theme's own colors, with the same layout. Tags (PLAYING, CAP n%, HDMI…) keep their
  current style. New **Settings > Appearance > Theme > Soft effects** (Auto / On / Off): Auto turns blur and glow off on a TV browser
  or a Raspberry Pi; Off gives solid surfaces on any slow device.

### Fixed
- **Bit-perfect plays again on Windows, and Fixed 100 % really is 100 % (HWMP-36).** Turning Bit-perfect on showed "Bit-perfect not active: the device could not be opened exclusively (Could not load type 'ExtensiblePcm' ... because the format is invalid)", so the DAC was never opened exclusively and the Volume slider stayed where it was. The audio-format helper the player used to ask the DAC for 24-bit PCM was built the way 0.8.0 did, which the newer audio library no longer allows. It now asks with the library's own WAVEFORMATEXTENSIBLE format (a plain 40-byte block), so exclusive mode opens at the song's own rate again, and the short gap at a sample-rate change is unchanged. If a DAC does refuse a song's rate, the card now says which standard rates it does accept (for example "it accepts 44.1, 48, 96 kHz") and the song plays normally meanwhile. While Fixed 100 % is really active (or the DAC has no volume control), that speaker's Volume bar shows 100 % and is locked in Speaker settings, the Devices list and the mixer; its saved level is kept and comes back when Bit-perfect is turned off, and the zone, Master and Now Playing sliders leave it alone. "DAC volume" with a DAC that has its own volume control still follows the sliders, and a DAC that refused exclusive mode is not locked. Not yet verified on a real DAC (the fix is covered by tests that read the audio-format helper and the lock logic).
- **Opened playlists in the Library column (HWMP-37).** Opening a saved playlist in the narrow Library column (the normal side panel) stacked each song title one letter per line and shrank the name box to a few characters, including when Tiles view was on. The 0.6.9 "names wrap instead of ending in …" rule applied to those song rows, and in the narrow column the title was squeezed by the grip, art, time and move/remove buttons, so letters stacked; the name field had no minimum width next to Rename, Play and Delete. An opened playlist is always a normal song list: the title and artist stay on one line and ellipsize if they are long, in Tiles or List view, in the narrow column, the expanded Library, on the phone, the TV and the remote. The name field stays wide enough to read, and the buttons wrap under it when the column is tight. Expanding the Library was already fine and is unchanged.
- **Announce records first, then plays (HWMP-32).** Nothing plays anywhere while you are still talking: the page records the whole message, releases the microphone, and then sends it, so every speaker, zone and browser player (including the phone you are talking on) starts together. This fixes the choppy playback on the iPhone Home Screen app. The Announce bar now reads Recording with Cancel and Send, then Sending. Cancel sends nothing.
- **One tap everywhere on the iPhone (HWMP-32).** Many buttons and selection lists took two taps on the Home Screen app. iOS treats the first tap as "hover" whenever a hover style or a mouse-enter handler shows, hides or fades something, and then drops the tap. Every hover style that reveals, hides or fades something, and every mouse-enter / pointer-enter handler (menus and flyouts, the right-click menu and its submenus, theme cards, tile, row and zone play overlays, the … menu buttons, the mini player options) now applies only to a real mouse (a device that can hover), so a tap is just a tap. Touch gets plain tap versions where hover used to be the only way in (the zone settings pencil, the mini player volume and options pop-up). Desktop hover looks are unchanged. Announce on the phone also starts recording on the first tap, even right after the app comes back from the background. Checked in code and in simulated touch and desktop browsers; not yet verified on a real iPhone.
- **Announce reaches every zone together (HWMP-32).** The voice used to be mixed into each zone's next audio, which for a zone that is playing is already 3 to 4.5 seconds ahead (the speakers' buffers), while a stopped zone started a fresh stream under a second out, so stopped zones spoke first. The server now picks one start moment (the slowest zone's earliest moment plus 0.2 s) and every zone's voice starts there. Speakers of different kinds can still sound a few tens of milliseconds apart, depending on how each one buffers; the per-speaker Delay setting evens that out as it does for music.
- **Volume mixer stays open, and every bar follows the zone slider live (HWMP-35).** In a window 1100 px wide or less (and on 0.8.0) the Volume mixer closed itself about half a second after it opened: the phone Devices page's clean-up step ran on every zones refresh while that page was not the one shown, and it ended the mixer. It now stays open at every width and layout until Done, Esc or the mixer button. Moving a zone slider did not move its speakers' bars until the mixer was reopened: the zone writer ran only after a 100 ms pause, and the redraw that would show the new levels is held back while the pointer is over the zone. Volume now goes through one shared volume store in the page: a zone or Master move shows on every speaker bar and percentage at once (with the same math the server uses), a speaker move updates its zone bar, a server update from another device is patched into the bars in place, and a value you just moved is not snapped back by an older server read. The slider you are dragging and an open Max volume / Delay drawer are left alone. The volume keys use the same path.
- **Right-click and long-press on a zone open the zone menu again (HWMP-35).** On a zone with speakers, right-clicking the "Queue: <Zone>" header (or the space around the bars) showed the browser's own menu (Back, Refresh, Save as, Print, Inspect), and a long-press on the iPhone did nothing: only the inner zone name row had the WavWiz menu. Every zone box (with speakers, folded, offline, empty or linked) now opens its zone menu anywhere in it; speaker rows, the zone name row and the now-playing line keep their own menus. The browser's own right-click menu no longer shows anywhere in WavWiz except in text fields, where copy and paste still work.
- **The rest of the volume bars now move together (HWMP-35).** The Now Playing zone slider and this-device volume, the Jukebox zone bar, and Volume in Speaker settings all use the same volume store as the mixer: a move on one shows on the others at once. In Speaker settings, dragging Volume moves every other bar live (and is saved with the rest of that page, see above; Revert puts it back to the opening level). A change from another screen paints the idle slider; a drag in progress is not overwritten. A speaker locked at 100% for bit-perfect is left alone and its slider stays disabled. The separate mini player window is unchanged.

- **Volume mixer: no more 10-second waits, and the speaker chevrons always work (HWMP-31).** A volume change, a zone collapse or a chevron could take about 10 s, and dropdowns sometimes did not open. Causes: every server "zones" push and every 1 s tick started five fetches at once with no limit, so a slider drag filled the browser's connections and queued the volume PATCH and every click behind them; a zone collapse in the mixer was missing from the tree's change signature, so it redrew only on the next 10 s position tick; and each speaker's chevron could toggle a detached copy of its drawer after a state push, and was disabled on a speaker that was offline (the "—" iPhones). Volume writes are now latest-wins (one request in flight per speaker or zone, the newest value follows) and never awaited by the UI; refreshes run one at a time with one trailing run; the chevron toggles the drawer in the page, keeps its open state across redraws, and works on offline speakers (their Max volume; Delay stays off). The Volume mixer button also opens Devices in Roomy now. On the server, a volume change no longer starts one push and one reconnect per tick against a slow or dead DLNA / AirPlay / Cast speaker: each speaker has its own latest-wins slot with short time limits, and a zone or master volume move sends one "zones" event, not one per speaker.
- **Playing-zone edge wave:** on an expanded zone card (especially on an iPhone), the teal playing wave hung outside the left border, showed visible steps where its tiles met, a faint ghost copy to the right, and an orange glow bleeding past the rounded corner, and it ran over the speaker-row drag handle. The wave is now one seamless path (a 40 px tile whose ends meet) clipped inside the card's left stripe, the same from top to bottom whether the card is collapsed or expanded, with no glow outside the border. The wave now sits closer to the left edge of the card with a wider, curvier swing (still one seamless 40 px tile, still clipped inside the stripe, and still clear of the zone name and text).
- **Now Playing transport buttons:** on the phone (Home Screen app), the Shuffle, Previous, Play/Pause, Next and Repeat buttons now follow the Appearance > Now Playing > Buttons setting (Square, Round, Soft or Ring). Play stays the larger primary button in the same family, and Shuffle / Repeat still show when they are on. Desktop, TV and remote Now Playing already followed this setting. Other screens (Devices, Queue, Library, Settings) and the mini player are unchanged.
- **Radio tiles:** the gray drag-handle box on My Stations tiles is gone. On a desktop or browser, drag the whole tile to reorder (a click still plays); list rows keep their plain grip. The right-click Move menu, and the phone or TV long-press menu, are unchanged.
- **Radio sort:** the separate Sort button beside My Stations is gone. Name, Recently added, Favorites first and My order (the saved station order) now live in the Library sort dropdown, with the A–Z toggle hidden for My order. Dragging or moving a station while another sort is on switches to My order from that view. The same control is used on the phone, desktop, TV and the remote.
- **Radio sort leftover:** a second My order dropdown was still drawn on the My Stations heading on a phone or TV (the Library dropdown under the source tabs was already the real control). That header dropdown is gone, so Radio has exactly one sort control in every layout.
- **Saved playlist drag-to-reorder.** On an opened playlist, you can drag a song by the ☰ grip (mouse or touch, including the iPhone Home Screen app) to a new place. A line shows where it will land, and the list scrolls when you hold the song near the top or bottom, faster the closer you are to the edge, so you can move a track across a long playlist. A swipe on the rest of the row still scrolls the page; only the grip starts a drag. The ▲▼ buttons stay for a one-step nudge. The new order is saved with the existing playlist items API. Right-click a song (or press and hold on a phone) for Play now, Play next, Add to queue, Move up / down / to top / to bottom, Remove from playlist, Show in Library, and Add to / Remove from Favorites on a library song. There is no separate Go to album / Go to artist item — those are not in the Queue or library menus; Show in Library searches for the song, as the Queue already does. Tested with a simulated pointer and touch drag, edge scrolling and the menu in a browser; a real iPhone touch drag across a long playlist is not yet verified.
- **Radio tile dragging (HWMP-23).** After the grip on the artwork was removed, dragging a station to reorder it, or to drop it on the Queue or a zone, did nothing — the pointer showed the not-allowed cursor, including when the sort was already My order. Cause: the whole tile was set up only to rearrange, so the usual drag payload (the one the Queue and zones already accept) was never attached, and a drag on the artwork started the browser's own image drag instead. You can drag a tile or a list row again to reorder it or to add it to the Queue or a zone. A click still plays, and the right-click menu is unchanged. Dragging in any sort (Name, Recently added, Favorites first) switches the list to My order, starting from the order you see, and saves it. In the tile grid a vertical accent line shows between stations where the tile will land; in the list a horizontal line does. The six-dot handle stays off the artwork (list rows still have a plain grip). A long-press then drag also reorders on a touch screen.
- **Devices on the desktop:** All off, All on, Link all, New zone, Add speaker and Announce now sit in two rows of three, the same as on the phone — including Full, Roomy and a medium display size, and on TV and the remote. The zone and speaker counts sit under those rows. Button shapes are unchanged.
- **Announce on the phone (iPhone Home Screen app):** the microphone stayed on and the "Talking to ..." pill would not go away after an
  announcement, most often on the second one. On a phone, Announce is now tap to start and tap to stop (a mouse or keyboard still holds),
  and the pill has its own Stop button (tapping the pill stops too). One talker serves the whole page, so a Devices redraw can no longer
  orphan a running announcement. Every stop, cancel, error, hidden page, closed socket, zone that goes away and a 60 s safety limit now
  releases every microphone track, audio node and banner, and puts the music back. The server also ends an abandoned announcement
  (4 s of silence, or 90 s in all) and tells the page, so the zone's music always comes back up from the duck.
- **Phone Now Playing:** the collapse button left of "Now Playing" is round on every theme. Opening Now Playing no longer shows it
  as a square with an orange outline, and the keyboard focus ring is round too. The tap target is the same size.
- **CD ripper (server PC):** while a rip runs, the page refreshes every second. That refresh no longer jumps the Recent jobs list
  or the page back to the top while you scroll, and a field you are typing in keeps its focus.
- **Phone mini player:** the album art and the song text no longer jump when the artist line is empty (Nothing playing, a radio
  station between songs) or when the next song starts.
- **Library:** on a phone the top menu (sources, search, categories, sort and view) stays pinned while the list scrolls. The Library
  keeps its scroll position, tab, search and open album when you go to another tab or panel and come back (until the app restarts).

### Removed
- **Particle burst and Neon tunnel visualizers.** Anyone who had one picked now gets Graphic EQ. Eight looks remain: Waveform river,
  Analog needle, Ring, Spectrum, VU meters, Graphic EQ, Octave EQ and Phosphor scope. Without WebGL the plain 2D fallback is the Ring
  (Analog needle, Octave EQ and Phosphor scope never need WebGL).

## [0.8.0] - in progress (beta)

AirPlay 2 receiving and CD ripping on Linux are not in this release. Items marked *not yet verified on hardware* were built and tested
on PCs, in containers and with simulated devices only.

General fixes.

Open issues in this release are listed in [KNOWN-ISSUES.md](KNOWN-ISSUES.md).

### Added
- **WavWiz Player for Linux and Raspberry Pi** (Pi 3/4/5, 64-bit OS; a Pi 3 is low-end). A Linux PC or a Pi can be a synced speaker
  without running a server: pair it, then it plays through ALSA (jack, HDMI, USB DAC) with volume, delay, calibration, EQ and sync from the
  server. Media keys work on a Linux desktop (MPRIS). Packages: `.deb` and tarball for amd64 and arm64, with systemd units and
  `install-player.sh`. See [docs/LINUX-PLAYER.md](docs/LINUX-PLAYER.md). *Tested on a Raspberry Pi 4 (4 GB).*
- **AirPlay 1 and Spotify Connect receivers on Linux** (tarball, `.deb` and Docker, Pi included), like on Windows. The AirPlay sender can
  use UDP 319/320 on Linux. *Tested on a Raspberry Pi 4 (4 GB).*
- **DLNA / UPnP speakers.** Receivers, smart TVs and network speakers that accept DLNA show up in a DLNA tab under Add speaker. Add one to a
  zone like any speaker. See [docs/DLNA.md](docs/DLNA.md). *Not yet verified with real DLNA devices.*
- **Bit-perfect per speaker.** Speaker settings has a Bit-perfect card: a WavWiz Player plays the file's own samples at its own rate
  (44.1 to 192 kHz) through WASAPI exclusive mode on Windows or ALSA `hw` on Linux. Volume moves to the DAC (or stays fixed at 100 %), and
  the EQ and other sound processing are grayed out while it is on. *Not yet verified on real DACs.*
- **Inputs from any PC.** Aux in, S/PDIF in, USB audio interfaces, microphones and a PC's own sound can come from any PC running WavWiz
  Player (Windows, Linux or Raspberry Pi), not only the server PC. On Linux, USB line-in and audio interfaces count as Aux in.
  Sync with WavWiz for a PC's own sound stays Windows-only. *Not yet verified on hardware.*
- **Input sync.** Live inputs carry timestamps, so WavWiz smooths out network jitter, follows clock drift between PCs and fills short
  gaps with silence, keeping inputs in step with the other speakers.
- **EQ suite.** Sound / EQ has a new Advanced card:
  - **Parametric EQ**: up to 16 bands (peak, low / high shelf, low / high pass, notch) on top of the 10-band EQ.
  - **Room correction**: import the filter file REW or Equalizer APO makes (up to 20 filters and a preamp). It runs before the EQ and has
    its own switch.
  - **FIR filter**: import an impulse response (.wav or text, up to 16,384 taps, mono or stereo). It runs after the EQ. The card shows taps,
    rate and the delay it adds; the other speakers are held back by that delay so the house stays in sync. A preset whose FIR file is no
    longer on the server says so and plays without it. FIR is not advised on a Pi 3.
  - **Loudness curve**: Classic (as before), Equal-loudness (ISO 226) or Gentle, with an amount from 25 to 150 %.
  - Phone, browser and TV speakers use the same filters as WavWiz Player. Existing presets sound the same as before.
- **Jukebox guest Wi-Fi.** Settings > Jukebox has an optional "Wi-Fi name to show guests" (empty by default). When set, the big screen
  shows "Join Wi-Fi: <name>" above the song QR. An optional Wi-Fi password (hidden by default) adds a standard Wi-Fi join QR on the big
  screen only; guest phones never receive the password.
- **Linux network shares.** On a Linux or Raspberry Pi server, `sudo wavwiz-server add-share` mounts an SMB (CIFS) or NFS share for the
  wavwiz user: a hidden password prompt, a root-only credentials file (created 0600), a `_netdev,nofail` fstab line that is never
  duplicated (replaced atomically, with a `/etc/fstab.wavwiz-bak` copy), a test mount, and the folder path to add in Settings > Library.
  See [docs/LINUX-SHARES.md](docs/LINUX-SHARES.md).
- **Linux phone HTTPS helper.** `sudo wavwiz-server https` prints the secure address and the steps to trust the WavWiz certificate so a
  phone Home Screen icon is not left "Not secure".

### Changed
- **DLNA Test on slow receivers and TVs.** Some renderers (Onkyo receivers, some LG webOS TVs) show WavWiz and start playing the stream but take longer than a few seconds to confirm, or never finish the SOAP reply. Test no longer reports "Couldn't reach it" in that case; if the speaker is already pulling the stream, Test succeeds. If confirmation still times out with no stream, the card says "It took too long to confirm".
- **Phonelook at ≤1100 CSS px, including a Windows half-snap.** The Option C half-screen desktop stays removed. A window snapped to half of a regular 1080p monitor or a 4K screen at 200 % (~960 CSS px) uses the narrow phone look (bottom tabs, single column, phone Settings sheet), as does any window ≤1100 CSS px or a real phone (`html.handset`). Full screen at 1280, 1366, 1440 and 1920 stays desktop. A 4K TV at 200 % Windows scaling is 1920 CSS px (devicePixelRatio 2) when maximized, and Appearance > Layout > Roomy still applies. The layout uses the CSS viewport and does not divide it by the screen's pixel ratio (1920/2 = 960 would wrongly treat a maximized TV as a half-snap). The Windows player locks WebView2 page zoom so DPI is not applied twice. The Settings two-column card grid stays at 1280 CSS px and up.
- **Missing helpers and antivirus.** Diagnostics and Settings name a missing AirPlay, Spotify Connect, hook, ffmpeg or CD-rip helper by
  path. On Windows they also say it was likely blocked by antivirus: check the quarantine, add an exception for the WavWiz folder, then
  reinstall.
- **Jukebox messages.** If the library has no songs, Start Jukebox and guest search say so. If a guest phone cannot reach the Jukebox, the
  page says so after 8 seconds instead of hanging on Loading (the phone must be on the same Wi-Fi as the server). The QR code on the big
  screen has that hint.
- **Phone Devices.** Zones and speakers have small grip dots, an invisible band at the edge starts a zone drag, and long presses no longer
  select text or open the iPhone callout. Dragging near the top or bottom edge scrolls the list (touch and mouse).
- Phone calibration is no longer labeled as testing.
- The EQ window keeps Flat / Revert / Save visible at the bottom while you scroll.
- Sound / EQ buttons line up: Lock EQ and Close are the same height in the phone header; the title stays on one line
  (ellipsis if the speaker name is long) and the subtitle sits on its own line underneath. Flat, Revert and Save share one
  height and font, with a short Save label on a narrow screen (the full wording stays in the tooltip and for screen readers)
  and comfortable padding in the footer so the buttons are not on the edge.
- **Phone wrapping and button sizes.** On a real phone (not a narrow PC window): Library > Inputs cards keep the Off badge
  beside the name, a one-line source, and Play / Everywhere at the same height; zone Phone casting status sits under the
  label; Link to and Delete zone match; Remote libraries and NAS logins stack name, URL (ellipsis), user and buttons;
  Slider style (and other Settings segmented controls) sit under their description at full width; Speaker settings keeps
  one title and one Back/Done (Back still discards unsaved changes); Equalizer Loudness / Auto pre-gain / Limiter are each
  their own switch row, like the Sound dialog; What's new keeps Got it on one line at the same height as the close button.
- **Phone mini player art.** On a phone or a narrow phone-look window, album art (Square, Disc, Jacket and Tape) fills the
  left side of the bottom Now Playing banner at nearly full height, with a small even inset (6px from the left, top and
  bottom) and its own rounded corners, and the title, artist and on-zone line stay in one text column to the right with
  ellipsis. The desktop mini player is unchanged.
- **Linux Settings and Network.** The Windows Network share logins box, Private/Public network types, and "type unknown" tags are
  hidden or replaced with Linux wording (`sudo wavwiz-server add-share`, ufw / `wavwiz-firewall.sh`). Windows-only features
  (AirPlay 2, Assigned Access, and similar) are hidden or labeled Windows only.
- **Phone Now Playing.** The elapsed and remaining times sit below the seek bar, and the "All set up" checklist sits under the
  track bar on a real phone (`html.handset` / `html.phonelook`, not width alone) so Hide stays tappable.

### Fixed
- **iPhone lock screen:** the progress bar no longer jumps back to 0 during a song. *Not yet verified on a real iPhone.*
- **DLNA discovery:** when the server is bound to 0.0.0.0, SSDP M-SEARCH is sent on every eligible IPv4 network interface, not
  only out the one with the best metric (for example Tailscale). Discovery is IPv4 only (see Known issues).
- **Settings:** for an administrator the Settings dialog no longer stays on “Loading settings…”. The Remote libraries card
  no longer refers to a name that is out of scope.
- **Settings on a narrow or medium window:** the phone Settings sheet applies at ≤1100 CSS px (including a half-snapped
  ~960 CSS px window). The two-column card grid is desktop-only (1280 CSS px and up). Between 1101 and 1279, Settings
  uses the desktop chrome in one column so the two do not overlap. At phonelook widths Settings keeps the 10f833b
  phone row layout (label beside the control, descriptions wrap).

### Security
- The Jukebox Wi-Fi join QR (it holds the Wi-Fi password) is served only to an administrator or the big screen's own session.
- DLNA: a speaker's description is fetched only from the address that answered the discovery, and its size is capped.
- `add-share` creates the credentials directory 0700 and the credentials file 0600 at creation (the mode is checked afterwards,
  and a wider existing file is tightened before the password is written). `/etc/fstab` is replaced atomically (a temp file on the
  same filesystem, fsync, keep mode and owner, then replace).

## [0.7.3] - in progress (beta)

### Added
- Speaker Settings: **Direct (no processing)** per speaker. It turns off the EQ, Bass / Treble, Balance, Trim, Loudness, Auto pre-gain and the limiter (on a phone, browser or TV speaker also the clip guard); those settings are kept, grayed out, and come back when it is turned off. Volume, Max volume and Delay still work. It is saved with the speaker's own sound settings; older presets start with it off. Status chips say what still changes the sound: a volume below 100% scales the samples, music is resampled to 48 kHz (96 kHz with Studio Max), and Windows (shared mode) or the browser mixes the output. It is not bit-perfect: that is planned for 0.8.0. On a PC speaker the final 0 dBFS safety clamp stays.

- Getting started starts with **Check your network** (Windows only). If Windows has the home network set to Public, phones and other PCs can't reach WavWiz: a high-contrast card names the network, gives three steps and (on the server PC) an **Open network settings** button, re-checks every 10 seconds, and dims the later steps until it is fixed or you choose Skip for now. The server PC also shows a banner (hide it for 7 days) and a red "Network is Public" link in the status bar. A work (domain) network gets an info note instead. New step 2 **Open it on your phone** shows the QR code and the address. The installer's last page checks the connected network the same way (NetworkListManager, 10 s limit) and lists four what-next steps, network first. WavWiz never changes the network type or the firewall rules itself.
- **Phones: secure connection made simple.** The phones' secure connection (HTTPS) is set up by itself at the first start when the server has a home-network address (upgrades that have it are untouched; loopback or Docker bridge without WAVWIZ_ADVERTISE_ADDRESS stay manual; a failure shows as an error with the reason, never a silent "off"). Getting started has an optional **Make your phone secure** step under Open it on your phone; it ticks only when a phone reports **Secure connection ✓** (Settings > Devices > Phone & HTTPS lists them, e.g. "iPhone: Secure ✓ (Nov 26)"). The new QR always opens the plain set-up page, which checks silently, shows only that phone's steps (iPhone's trust switch highlighted), re-checks when you come back from Settings and continues to the secure address after 2 seconds. Every "HTTPS is off" message now says what still works and has one **Set up secure connection** button; "Remote HTTPS is off" is gone unless remote access is in use.
- **Audio inputs guide** ([docs/AUDIO-INPUTS.md](docs/AUDIO-INPUTS.md)): what **This PC · Speakers** (the PC's own sound, a Windows loopback) is, what it needs (WavWiz Player on the server PC; Windows 10 2004+ for echo-free per-process capture; no Stereo Mix or virtual cable), how to turn it on and play it in a zone, Real time vs Sync with WavWiz (and why Sync needs a spare output or VB-Cable), how the audio gets to the house, the other inputs, and troubleshooting. Settings > Devices > Audio inputs links to it, and so do the README, First run and Known issues.

### Changed
- Speaker and zone tags say **CAP 50%** (was CAPPED 50%), with the lock; the tooltip and screen readers say "Volume capped at 50%".
- **Queue header**: a small "Queue" label over the zone picker, which is now the page title; the rows are headed "Tracks · N".
- **A narrow PC window now looks like the phone**, including the newest phone changes: the smaller header, the tab bar on Now Playing (Sound moves into More playback controls), the one-line Announce button, one-column Inputs, the phone mixer rows and the docked Add speaker sheet. It keeps everything a PC has: pins, the full menus with keyboard shortcuts, and the PC-only menu items. Phone-only limits still apply only on a real phone.
- Docs brought up to date for 0.7.3: README (Direct, pre-gain, CAP tag, phone set-up), First run (phone secure step, Direct and pre-gain, narrow window and Queue header, This PC · Speakers requirements), Docker / Raspberry Pi / Linux (0.7.3 tags, no audio inputs on Linux, automatic phone HTTPS in bridge mode), Architecture (audio inputs, automatic HTTPS) and Known issues (the Docker iPhone sign-in is fixed; what audio inputs need).

### Fixed
- **iPhone sign-in on the Docker server**: Pair or Administrator was accepted but the page reloaded to the sign-in page, every time. The sign-in cookie was SameSite=Strict, which iPhone Safari does not use on a page opened from the Camera's QR code, Messages or a Home Screen icon (Docker phones open the plain-http QR link directly). The cookie is SameSite=Lax now (cross-site writes are still refused by the Origin check), signing in continues without a reload and drops the used pairing code from the address, and a browser that still drops the sign-in is told why instead of seeing the form again.
- The Calibrate speakers QR code (and its typed short link with HTTPS on) still opened the older certificate check page. It now opens the secure set-up page like every other phone QR code and continues to the calibration page by itself.
- The Queue zone picker marked the zone you had selected as "(playing)", even when it was stopped. A zone now says "· playing" or "· paused" only when it really is.
- Queue on a small phone (320 px): the track count and total time broke over three lines. They now stay whole, beside the queue buttons or on one line above them.
- Queue: with tracks queued and nothing playing, Up next said "Nothing queued after this". It now shows the first track.
- Devices and the Volume Mixer showed two lines beside each speaker (the speaker strip and an older thin guide line). There is now one line, and in the mixer it runs down the open Max volume / Delay settings without a break.
- Speaker Settings > More ▾ > **Rename** did nothing (on the phone it is the only Rename there; on a PC the same menu item was dead too, only the Rename button worked). It now turns the speaker's name at the top of the page into a text field, the same as the other renames.
- The phone set-up page said an address change never needs the phone steps again; that is only true for some addresses. It now says WavWiz may ask you to set up phones again, and how to avoid it.
- Library > Inputs, Now Playing and the queue named a PC's sound input "This PC · Speakers" on every device, so on a phone it was unclear which PC it was. Inputs now name their PC (for example "PCBOXV2 · Speakers (what you hear)"); only a browser on that same PC still says "This PC".
- Turning up Bass or Treble in Speaker Settings, or picking a boosting EQ preset such as Bass Boost, made the whole track much quieter. Auto pre-gain used to turn everything down by the full height of the boost (summed over every band, the Bass / Treble shelves and Loudness, all the way out to 20 Hz and 20 kHz), so Bass +12 cost the music 12 dB and Bass Boost about 9 dB. It now looks only at the EQ and Bass / Treble between 40 Hz and 12 kHz and takes back half the peak, at most 6 dB; the peak limiter catches what is left on a PC speaker, and a phone, browser or TV speaker gets a soft clip guard that adds no delay (it only rounds off peaks above -1.9 dBFS). Bass Boost now keeps 1 kHz within 5 dB.
- Loudness did almost nothing: Auto pre-gain turned the whole track down by exactly the bass it added. Loudness is no longer counted in the pre-gain, so below its reference volume it really adds bass and treble.
- Phone and narrow-window layout fixes: renaming a speaker in Speaker Settings gives the name field the whole row with just ✓ and ✕ (the Rename / Cancel / Done buttons no longer crowd it) and the tags now sit under the name; the Profile row gives the list room and keeps Save, + New and delete on one tidy row; Settings > Paired devices & tokens shows each device as a stacked row instead of breaking words in the middle; Settings > Audio inputs "Playback on this PC" and its warning fit the screen; the big gap under the Volume Mixer bar is gone; the Devices toolbar and zone rows use one button height. The same overflow and mid-word breaks were also fixed in Delay defaults, the AirPlay / Spotify boost row, the Phone & HTTPS QR card (certificate fingerprint) and the About licenses table.
- Settings > Audio inputs: each name box now has a "Display name" label (your custom name is kept; leave it empty to go back to the default) and a clear source line, for example "Source: PCBOXV2 · Speakers (what that PC plays)" or "Source: PCBOXV2 · Microphone"; only a browser on that PC says "This PC". Library > Inputs shows the same source line. On the phone the "Create API token…" and "Home Assistant token…" buttons are stacked full width instead of wrapping, and "Spotify Connect" stays on one line. Devices and the Volume Mixer: the empty gap under a zone box's volume slider is gone; in the mixer each speaker's grip strip runs down its whole block, including the open Max volume / Delay settings, and those sliders use the normal-size knob. The Volume mixer button now stays clearly highlighted (filled, white icon) the whole time the mixer is open, instead of a faint highlight that went away when you tapped somewhere else.
- On an iPhone (Safari or the Home Screen app), Settings > Export settings opened the backup file full screen ("….wavwizbackup / Open in…") with no way back to WavWiz. On a phone the backup now opens the share sheet (pick Save to Files), or downloads in a new tab where sharing files is not available; WavWiz stays open. PCs save it as before.
- Messages at the bottom of the screen were unreadable in light themes (dark text on a dark box). They now use the theme's colors and are easy to read in every theme, error messages too. Back up now also says where the backup went: "Backup saved on the server PC…".
- Settings > Home network on the phone: addresses no longer break in the middle ("192.168.1. / 169"). Each address is one row: the address, then the adapter and Private / Public under it, and a short Use button.

## [0.7.2] - 2026-11-21 (beta)

General fixes.

Open issues in this release are listed in [KNOWN-ISSUES.md](KNOWN-ISSUES.md).

### Changed
- Volume mixer: the Master volume button (player bar, Devices MASTER row, mini player), Alt+V, Menu > Master volume and its pin now open the Devices panel straight into a Volume Mixer mode instead of a separate window. Zones and speakers keep the Devices order; tags, now-playing lines and zone switches step aside; each speaker is one line (dot + name, volume bar + %, mute, and the zone card's chevron for Max volume and Delay / sync offset). A Volume Mixer bar with Done stays at the top (Esc also leaves). Max volume (admin), Delay (own speaker or admin) and the wheel only moving sliders in the zone you touched last work as before.
- Settings > Appearance > Zone edge light: three new styles replace Clean comet, Pulse and Dual streak. Heartbeat is a subtle lub-dub (two quick swells of the edge glow, the second softer, then rest; 72 bpm), Heartthrob a slow gentle throb like breathing (3.2 s, never fully dark) and Gradient lets the theme's main, second and highlight colors flow smoothly down the edge. A saved choice moves over by itself: Clean comet becomes Heartbeat, Pulse becomes Heartthrob and Dual streak becomes Gradient. As before they only move on playing zones, animate opacity / transform only, and stand still with reduced motion.

### Added
- AirPlay and Spotify Connect: a limiter after the 0 to +6 dB boost (setting `live.limiter`, on by default) so boosted loud tracks do not clip. It is the same zero-lookahead limiter each speaker's DSP already ends with, now a shared component that audio inputs will also use.
- Announce (hold-to-talk): anyone with Control rights holds Announce in the Devices header on a PC or a phone and talks. Every speaker in the zone the page controls (or Everywhere, from the arrow next to it) hears a chime (setting `announce.chime`, on by default; Settings > Playback) and then the voice; the music is ducked 12 dB, never paused, stopped or skipped, and fades back up over a second after the talker lets go. When nothing is playing a short voice-only stream starts and the queue, position and paused / stopped state are left exactly as they were. The voice is mixed into the house stream on the server (WebSocket `/ws/announce`, 16-bit mono PCM; `GET /api/v1/announce` shows who is talking), so all rooms hear it together, one buffer behind the talker. One talker at a time; a tap shorter than 250 ms rings no chime; 2 minutes at most. Browsers only open the microphone on a secure page, so a phone on http:// is offered the https:// address. View-only users see the button disabled.
- Zone timing check (Check with phone): the Timing vs house row in a zone's settings has a Check with phone button. Stand where you hear two zones at once; the other zone's speaker (by default the zone holding the house reference) plays the calibration chirps, then this zone's, each scheduled exactly like music, so the saved delays and both zones' Timing vs house values are included. One recording hears both, so the phone's own microphone delay cancels out. Three runs; the median says how much later or earlier the zone sounds there and suggests the Timing vs house value that lines them up. Anyone with Control rights can run it (music in both zones pauses and Resume is offered afterwards, as with calibration); only an administrator can Apply. Nothing is saved as a speaker delay. Needs a WavWiz speaker online in both zones (AirPlay and Cast cannot play the test sound) and, as for Announce, the secure https:// address on a phone. API: `POST /api/v1/groups/{id}/timing-check` (+ `/{session}/play`, `/capture?rate=`, `/end`).
- Audio inputs (M1, server PC): WavWiz Player on the server PC offers its Aux in, S/PDIF in, microphones / headset mics and "This PC · Speakers" (Windows 10 2004+ process loopback that excludes WavWiz's own sound; on older Windows a whole-device loopback that is refused when WavWiz plays through the same speakers). Library > Inputs shows a tile per input with a live meter and Playing / Muted / Turntable badges (the tab appears only when there are inputs); Settings > Devices > Audio inputs lets an administrator turn each one on, rename it, set gain (-12 to +6 dB; microphones up to +24 dB), turn on Turntable mode with needle-drop auto-start (stops 25 s after the side ends) and a phono-preamp warning, and let a microphone be a live source (otherwise it is Announce only and starts muted). Playing an input works like AirPlay: the zone's queue is set aside and comes back paused on Stop. Inputs go through the same live limiter. New audio-link messages (INPUT_AUDIO 13, INPUT_CMD 14) are only used when both sides announce the `inputs` capability, so older players and servers are unaffected. The Windows capture uses NAudio.Wasapi 3.1.0.

- This PC · Speakers: Real time or Sync with WavWiz (Settings > Devices > Audio inputs). Real time sends this PC's sound to the house as it plays; when it plays in this PC's own zone, WavWiz does not play it a second time on this PC (no echo or double level). Sync with WavWiz moves Windows' default output to a spare, unused output while the input plays, so the apps are heard on this PC's speakers through WavWiz, in time with the rest of the house. The spare output defaults to optical / S/PDIF, then HDMI or DisplayPort, then another unused line output or a headphone jack with nothing plugged in; a headset in use is never picked, and you can pick any output by hand. Play synced on defaults to the Windows default output (unless it is a headset). Calls stay on the headset when it is the communications device. Stopping, Exit, signing out, a lost link and the next start after a crash put the previous outputs back; the WavWiz Player tray menu has Restore my speakers. When Sync hands back, the speakers' Windows volume is lowered (never raised) to the level heard through WavWiz, so apps such as YouTube do not come back at 100%. A headset saved by an earlier 0.7.2 build is replaced by the safe default unless it was picked by hand.
- Stopping This PC · Speakers asks first: "PC audio will go back to this PC's own speakers." with Pause PC audio & stop (presses Play/Pause on that PC, only while it is making sound), Stop and Cancel, plus Don't show again.
- Microphone inputs: gain up to +24 dB for quiet headset mics (the limiter keeps a boosted mic from clipping); Aux, S/PDIF and This PC stay at +6 dB.
- Microphone errors: only when Windows' microphone privacy setting really says Deny does the input say so, with Open microphone settings in the WavWiz Player (on other devices the path to the setting is shown); any other failure shows the real error and its code.
- Announce in the WavWiz Player window on Windows: the Player's built-in browser may use the microphone on the plain-http server address, so hold-to-talk works there too.
- Phone drag: hold a speaker row in Devices, or a Library tile or row (albums, artists, songs, stations, genres, years, playlists), and move to drag it; holding still opens its menu instead, and the drag never selects text or opens the iOS callout. Dropping a Library item on the mini player or Now Playing plays it now in the current zone (same as Play now); the queue, playlists and zones still take drops as before.

## [0.7.1] - 2026-11-14 (beta)

### Changed
- Devices: AirPlay and Cast are no longer separate cards in the zone list. An Add speaker button (speaker icon) sits to the right of New zone and opens a sheet with WavWiz, Browser, AirPlay and Cast tabs. Each tab shows a count of new devices; already-added devices are hidden until you turn on Show added. Test, add to a zone, and Add stay on each row, with the previous card features (HomePod / Apple TV blocked, Needs PIN, AirPlay 2 experimental, TV Allow WavWiz steps, firewall and loopback hints, scan states, Cast Add by IP, Cast sync note). WavWiz and Browser tabs use already-known players (no invented LAN scan). A leftover `airplay` / `cast` card order is dropped.


## [0.7.0] - 2026-11-13 (beta)

General fixes (Devices/zones, AirPlay, radio, Cast, Linux and Raspberry Pi server).

### Added
- Google Cast speakers: Nest speakers, Chromecast Audio and Cast TVs or soundbars on your network appear in a new Cast speakers card directly below AirPlay speakers in Devices. Find, play a test chime, and add one to a zone; it then works like any speaker (volume, mute, on/off, delay, Forget, move between zones), is remembered, and reconnects after a restart or a drop. The device plays a live stream from the WavWiz server over your home network; sync with other speakers is close but approximate, fine-tuned with the speaker's delay. Not yet verified on real Cast hardware.
- Raspberry Pi (64-bit ARM): the server builds for `linux/arm64` — a multi-arch Docker image (amd64 + arm64) and a self-contained `linux-arm64` tarball with an `install.sh` that sets up ffmpeg, a `wavwiz` user and the systemd service. For Raspberry Pi 4 and 5 on 64-bit Raspberry Pi OS (trixie; bookworm legacy). Cast and AirPlay speaker output are included (the same code as on x86-64). At the time this was smoke-tested under QEMU emulation only; in 0.8.0 it was tested on a Raspberry Pi 4 (4 GB). The multi-arch Docker image (`0.7.0`, `latest`) and the linux-x64 / linux-arm64 tarballs are published. See docs/RASPBERRY-PI.md.

- Linux and Raspberry Pi local audio output: the server plays through the machine's own headphone jack, HDMI or USB DAC (ALSA). The machine appears in Devices as a speaker with ANALOG / HDMI / USB outputs, a USB DAC plugged in later appears within seconds, and volume, mute, per-output delay, EQ, calibration and sync work like any speaker. On by default when the machine has a sound card (`WAVWIZ_LOCAL_AUDIO=off` turns it off). Docker needs `--device /dev/snd --group-add <audio gid>`; `install.sh` installs libasound and adds the `wavwiz` user to the audio group, and the systemd unit sets `SupplementaryGroups=audio`. Tested with ALSA's null and file devices on x86-64 and under QEMU arm64 at the time; in 0.8.0 this was tested on a Raspberry Pi 4 (4 GB).
- Radio now-playing everywhere: the song a station names (ICY StreamTitle, and now also the titles in HLS `.m3u8` playlists) shows in the mini player, the queue (the playing station's row), Devices (each zone's now-playing line and tiles), the zone menu, the phone's Now playing card and bottom bar, and the phone lock screen / media keys (song, artist, station). Google Cast speakers keep a fixed title: the Cast receiver can only change it by reloading the stream, which would cut the audio at every song change.

- Windows server, least privilege: new installs keep running the WavWiz Server service as Local Service (CD ripping works through the service's own CD-drive grant). An upgrade never changes the account by itself; if your existing service runs as LocalSystem, Setup now offers an unticked "Switch WavWiz Server to Local Service" option on a "Service account" page (silent installs: `/LIMITEDSERVICE=1`). After switching, re-enter saved network-share logins, remote-library passwords and the remote-access certificate password, because Local Service cannot read secrets LocalSystem saved. A user account or NetworkService is never touched. Help > Diagnostics adds "Service account folder access", naming any music folder the service cannot read (or the CD rip folder it cannot write) with the exact icacls command to fix it. Not yet verified on a Windows PC.

- Cast speakers: **Add by IP address** on the Cast speakers card, for a device the network search can't see (another subnet or VLAN, or a router that blocks discovery). Type its IPv4 or IPv6 address (port 8009 unless you give one, e.g. `192.168.1.40:8009`) and an optional name; it then lists like a found speaker, opened at Play test sound, which is the real connection check, and can be added to a zone. Added devices are remembered by address and reconnect after a restart. Host names and partial or legacy-short addresses are refused with a plain message. Not yet verified on real Cast hardware.

### Changed
- Linux systemd unit: sets headless mode explicitly and documents the optional capability for experimental AirPlay 2 (UDP 319/320). The Linux publish script adds `install.sh` and a `.sha256` next to each tarball.
- Dockerfile: optional `APT_HTTPS=1` build argument for build machines whose proxy blocks plain-http package mirrors (default unchanged).

### Fixed
- AirPlay 2: a fresh Windows install that left "Allow AirPlay speakers through the firewall" unticked (the default) did not open UDP 319-320. An LG webOS TV could then show the song title (metadata goes over TCP) while the progress bar stayed at 0 and no audio played, because the TV never completed the PTP timing handshake. Setup now always adds the narrow PTP rule (the broader audio UDP rule stays optional). Settings > Network > AirPlay speakers explains the stuck-at-0 symptom, Diagnostics warns when the PTP rule is missing, and the server log records the timing clock and a hint if the speaker never answers it.
- Zones: a speaker in no zone is silent, as Devices says (it no longer plays the hidden house queue). A new setup puts its first speaker into a real zone named “Everywhere”; updating a house that never made a zone creates “Everywhere” with all of its speakers so the music carries on, and houses with zones keep them. Deleting a zone stops its music and takes it out of Queue and Now Playing at once (no ghost zone name, and nothing can be added to its queue any more). With one zone, its name still shows on Now Playing, Queue and the player (only the picker hides). The first speaker is no longer marked REF by itself; a speaker that is not the reference and has no measured delay shows NO DELAY, and Unassigned speakers show their tags on the line under the name.
- AirPlay speakers card: when it was open before a page reload it no longer sticks on “Looking…”; it searches again by itself, and a failed search says so instead of showing an empty list.
- Phones at the Large or Extra small display size: screen-height and screen-width sizes (Now Playing art, sheets, menus) now follow the display size, so nothing is cut off or oversized. No change at the default size.
- Turning on remote HTTPS with Tailscale asks in the app’s own themed dialog instead of the browser’s plain confirm box.
- Restore onto a fresh install no longer leaves zones unable to play or accept songs. A backup does not include pairings or this server's identity (its id and AirPlay address stay with the new install). After Import, speakers already paired on this server reconnect by computer name or the same speaker output, other speakers wait and reconnect when they are paired again, and the zone list is loaded so Queue add and drag work (no "no such zone"). The import preview says this plainly.


### Not on Linux / Raspberry Pi
- No CD ripper, no AirPlay receiver or Spotify Connect (Windows-only helpers), no saved Windows-share logins.
## [0.6.9] - 2026-11-12 (beta)

### Added
- 0.6.9 #15: Pairing a PC by approval. Connect with the code left empty asks the administrator; a card with Approve / Deny and a 4-digit match code appears at once on every admin screen. Approval gives the PC its Player (audio) token - which can never be elevated - and a normal paired session for the Player window, so the window opens signed in and never lands on the sign-in page again. Requests use a per-request secret, expire after 10 minutes, are capped per device, and tokens are handed out once. A Player window without a session shows "Use WavWiz on this PC" (asks for approval) instead of the sign-in tabs. Pairing codes still work and now also sign the window in.
- 0.6.9 #14: The Player window waits for a server that is still starting: "Waiting for the WavWiz server…" with a countdown, retries at 2/4/8/16 s then every 30 s, forever; Try now / Open in my browser stay available.
- 0.6.9 #6: Settings > Library > Music folders: Browse… opens the Windows folder dialog in the Windows app on the server PC. Browsers and phones keep the path field.
- 0.6.9 #12: Drag zone cards on Devices to reorder them (including Jukebox, Unassigned and AirPlay); the order is stored on the server for every device (admin).
- 0.6.9 #16: AirPlay "Looking…" state while the speaker list is searched.

### Changed
- 0.6.9 #1-#5: Library: three-column grids on PC including Local Albums; A–Z rail on Remote as well as Local; names wrap instead of being cut off; Genres and Years are square tiles; Local / Remote / Radio share one chrome; Radio list view works.
- 0.6.9 #7: Z–A sort chip is readable when on.
- 0.6.9 #8: Narrow PC Now Playing: Sleep, Master volume and your pins in one row of matching buttons (no Home, no duplicates).
- 0.6.9 #9: The player beside the expanded Library is the standalone mini player (Pop out / Back to Now Playing).
- 0.6.9 #10/#11: Studio EQ faders are solid; Flat / Gradient applies to every slider (volume, seek bars, EQ, settings).
- 0.6.9 #13: Expanded zone card no longer flickers on hover.
- 0.6.9 #17/#18: Installer check boxes no longer clipped at 200 %; title bar buttons keep their size when maximized at 200 % / 67 %.

## [0.6.8] - 2026-11-10 (beta)

- CD ripper follow-up: a rip left “Ripping” after a crash or reinstall is marked Interrupted at startup, and Cancel always clears it even if the helper is already gone, so the drive controls unlock. Disabled controls explain why (for example “A rip is in progress on E:”). Reading the disc retries with a short backoff, tries alternate drive-letter forms, and falls back to the tracks Windows can already see; a failed first read is not cached. Retry is on the page. The ripper uses the full Library width (disc + tracks side by side on a wide screen, jobs below). The A–Z letter rail is hidden on CD ripper, Tag & cover fix, Tidy up library, Radio and Playlists. The info control is a small circular icon immediately after the “CD ripper” heading.
- CD ripper: MusicBrainz (and CD-Text) fill in artist, album, year, track titles and cover art when a disc is inserted; the page updates on insert and eject. Mid-rip progress (track, percent, speed) and Cancel. A stalled drive or a filled FFmpeg log pipe can no longer leave a job stuck at 5% with no error — stdout/stderr are drained, and a 90-second watchdog stops a hung read with a clear message. The chosen format is the one that is written (including MP3).
- MP3 rips: LAME 3.100 is bundled in the LGPL FFmpeg build (`--enable-libmp3lame`, no `--enable-gpl`). Quality choices are VBR V0 (default), VBR V2 and CBR 320 kbps, with ID3v2 tags and embedded cover art.
- Add AirPlay speaker Find list: this server's own receivers are hidden (still recognised by the wwid marker so they cannot be added). Other WavWiz servers on the LAN stay listed.
- Desktop Queue: Keep playing is an infinity icon in the toolbar (accent glow when a mode is on). The zone picker and the icons share one bar on a narrow desktop window; UP NEXT stays on the line below. Phone layout is unchanged aside from a 44 px icon plus the mode name.

### Changed
- 0.6.8 review: docs now match the 0.6.7 correction — published Docker/Linux images are linux/amd64 only; ARM64 / Raspberry Pi waits for 0.7.0. What's new no longer lists the iPhone Home Screen icon (it shipped in F272). A zone that loses its reference still shows “Reference changed, re-check timing” even if only one speaker is left. The empty-queue UP NEXT / Nothing… line stays readable when the zone name is long (the name ellipsizes past 14em).
- 0.6.8-#17: Visualizers react more musically. A beat clock follows the groove (kick intervals folded to 80–200 BPM) and lands a softer predicted beat when a kick is missed in a dense mix. A bass punch (the kick's thump over the running bass level) is added to the bass every look sees, scaled by Energy. Every look answers: Particle burst (warp speed and softer rings), Waveform river, Speaker cone (flex and ripples), Ring (spin and rings), Neon tunnel (flight push and a dimmer ring each beat), Spectrum and Graphic EQ (bass bars lift), VU meters (needle nudge). Speaker cone, Particle burst and Ring were already registered looks and stay in the pickers and grids. Defaults unchanged (every setting 50 %, max 100 %).
- 0.6.8-#16: Windows app: themed title bar. WavWiz Player drops the Windows caption strip but keeps the frame styles, so Aero Snap, Win+Z, edge snapping and side/bottom resizing still work. The page's top bar (wordmark plus File/Library/Playback/Devices/Help menus) becomes the title bar, using WebView2 non-client regions (app-region: drag; double-click maximizes; right-click opens the system menu). It gets themed minimize / maximize-restore / close buttons with accent hover glow and a red close. The new player.json setting CustomTitleBar (default on; false brings back the classic frame) controls it. Phones and plain browsers are unchanged.
- 0.6.8-#15: Reference speaker per zone. Every zone has exactly one reference speaker (its timing clock) and calibrates against it. A reference moved into a zone that has one joins as a regular speaker, with an optional swap prompt. The zone it left picks a new one (wired, then online, then steadiest), re-bases the saved offsets (applied delays unchanged, so no recalibration) and shows a quiet "Reference changed, re-check timing" note. Any speaker can be made the reference. The old house reference migrates to its zone; other zones auto-pick.
- Keep playing "Similar music" has more variety: it also draws from the same genre, prefers a different artist from the one playing and the last few picks, and still never repeats a song within 6 hours.
- Zone cards: the "Link" word is now a square chain-link icon button right beside OFF/ON (desktop, compact and phone).
- Phone Now Playing: the More playback controls row keeps only Sleep, now a moon icon (with the countdown beside it while it runs) - the extra mixer and Home buttons and the pins are gone on actual phones (a narrow PC window keeps them); the minimize chevron sits centered in a square with the theme glow.
- Network: "Listening on" (Settings > Network, Diagnostics Status and Network) says what it means - e.g. "Home network + Tailscale/VPN: 192.168.1.20, 100.88.1.2 (Tailscale)" - with the addresses you can actually use, instead of 0.0.0.0 when WavWiz listens on all interfaces.
- Radio Library (0.6.8-#1): My stations come first in the Library tile/list style; a full-width station search with Genre and Country pickers and a friendly empty state sits below; Add station / Add podcast are small quiet buttons that open their forms on demand; the remove ✕ uses the themed close look instead of red.

### Fixed
- CD ripper page: track title boxes no longer get narrower down the list (every row uses the same checkbox / number / title / time grid). The track list is the only scroller, so the second scrollbar is gone and Start rip / Retry stay visible. Year and Format share a row properly, and the Format picker is no longer cut off. An old failed or cancelled job is not shown as the current rip (it can be cleared, and it hides when a new disc is loaded or a new rip starts); the format on the status bar matches the job it belongs to.
- CD ripper Retry: the page sent <code>refresh=1</code>, which ASP.NET Core rejects as HTTP 400 on the bool query parameter (shown as “Unexpected answer from the server (400).”). Retry now sends <code>refresh=true</code>, and the server also accepts 1/true/yes/on. A second disc read no longer kills a TOC helper that is still running.
- AirPlay setup Find: this server's own receivers (for example "WavWiz – Basement" and "WavWiz – Everywhere") show as "This server · AirPlay receiver broadcasting" and cannot be added, even when WavWiz is listening on all interfaces. The list shows a real LAN address instead of 0.0.0.0. Another WavWiz server on the same network stays listed and can be added.
- Phone set-up page: no longer says "All set" just because the page is HTTPS (it checks another of the server's certificate addresses, else keeps the install steps with an "Already installed? You're set" note); in the Home Screen app it tells you to open the set-up link in Safari with a Copy button; the set-up QR prefers the home-network address over Tailscale.
- Phone: nothing blurs over the top bar / status-bar strip in the installed (Home Screen) app; a new Home Screen install no longer shows up as a second iPhone in Devices (the Safari tab keeps its device id in the address for Add to Home Screen, and the server folds an offline twin with the same phone name and address into the new id, keeping its name, volume, groups and calibration).
- Desktop Queue beside the expanded Library: the zone name is no longer cut off, the second-row icons are right-aligned with Pin Queue to shortcuts as a boxed theme icon among them, the track count and total time sit on the Up next line at the right, and the Now Playing track info no longer shows a grab cursor.
- Radio Now Playing: iHeart-style station metadata (Artist - text="Title" song_spot=… amgArtworkURL="…" length=…) shows as the song title and artist instead of the raw string, with the song picture from amgArtworkURL (fetched by the server) or else the station logo; plain "Artist - Title" works as before.
- Diagnostics: a new "From this device to <server>" card checks the web connection, live updates and HTTPS from the browser or WavWiz Player to the server it is actually connected to (not localhost); the server's own port checks name the server PC and probe a real address when it listens on all interfaces; the Status line counts the problems and warnings below instead of saying "Everything looks fine" next to a ✕; check/warning/X badges use theme colours.
- Jukebox settings: "When the queue runs dry, play from" now lists Any allowed song, your playlists and genres, and its menu (like every themed dropdown) opens under the control at any Display size; the "Show Jukebox zone in Devices" toggle takes effect at once; the Jukebox zone section is tighter.
- Compact PC window (0.6.8-#5): one scrollbar (the page no longer scrolls behind the view); a narrow desktop window keeps the full File / Library / Playback / Devices / Help menus with pins in the ☰ menu, the Visualizer settings tab and the visualizer pop-out - phone-only rules now follow the device, not the window width.
- Phone (0.6.8-#4): the ⋯ song menus on Now Playing and in the Library (remote songs now have ⋯ too) no longer close right after opening - a routine zones refresh only closes them when the song or zone really changed, and the opening tap can't dismiss the sheet from its backdrop.
- Keep playing (0.6.8-#3): Next / Skip on the last song adds the next auto-pick and plays it instead of stopping (app, phone, media keys, Home Assistant).
- iPhone Add to Home Screen (F272): the shortcut shows the wizard logo instead of a letter “W” tile. The page hands iOS the icon as inline image data (iOS fetches the icon on its own and fails when the WavWiz certificate is trusted only for the page), root /apple-touch-icon.png and /apple-touch-icon-precomposed.png exist, 152/167/180 icons are linked from every player page and the manifest, and none are redirected to https.
- Mini player: with pins open or closed, shortcut icons stay on one title-bar line (overflow goes into the themed … menu at the pointer, no horizontal scrollbar); the close × no longer overlaps Expand; volume sits immediately left of the right-aligned transport (shuffle, previous, play/pause, next, repeat, mute); titles and the control row fill the window width.
- Panel headers (Library, Devices, Now Playing, Queue, and the others): the pin button sits on the right of the title, grouped with that panel’s expand / collapse icons, still using the themed pin.
- Menubar (File / Library / Playback / Devices / Help) and its flyouts and the narrow accordion: every row is a fixed grid — label | pin | shortcut | arrow — so pins line up in one column. Labels no longer wrap (the menu widens); pinned and unpinned markers are the same size.
- Library A–Z finder: a slim theme-colored rail of plain letters (no boxed buttons), sticky to the visible list and sized to the visible height (letter size scales, and a short pane shows every other letter with dots), with a reserved gutter clear of the scrollbar and row … menus; hover/scrub shows a larger accent bubble, empty letters are dimmed, and click-and-drag or touch-drag jumps live. On a phone the rail is a touch size; a narrow PC window does not get the phone rule.
- Library list placeholders (folders and generic note / radio / phone glyphs) are themed SVGs that follow the accent; real album and artist artwork is unchanged.
- Radio Browser country list: United States (US) is pinned at the top, just after “Any country.”
- Devices · Zones: the AirPlay speakers card sits at the bottom, below Unassigned, and uses the same zone-card chrome as a “Queue: …” card (collapsed and expanded). The header “AirPlay…” button next to + is gone; the card itself expands and collapses, and a Devices menu item can still open it (expand and scroll to the card).
- Phone Queue: the compact “Up next” line sits on its own row under the icon / track-count line, fully visible, and no longer overlaps the Now Playing card (a desktop-header rule was positioning it absolutely and shifting it off the left edge). A narrow PC window keeps the desktop Up next placement.
- Desktop Queue header: the compact tool icons (Keep playing, recent queues, save, clear, copy, columns, lock) stay right-aligned, immediately left of the pin and the expand/collapse chevrons, whether or not an Up next line is showing and for an empty, one-track, or many-track queue. Moving the pin into the right cluster had taken the header’s margin-left:auto with it, which left the icons beside the zone picker and track count. Phone Queue is unchanged.
- Desktop Queue (wide view): the header shows “Up next: <track>” in the gap after the zone picker, with the track count and duration immediately left of the right-aligned tool icons (and still there when nothing is up next). A long title ellipsizes; nothing wraps or overlaps. The narrow Library-expanded view keeps Up next on line 2, and Phone Queue is unchanged.
- CD ripper: Recent jobs stay in their own area under the Drive / Tracks grid (or stacked below on a narrow panel or window) and no longer overlay the form when several past jobs are listed. The Drive/Tracks block does not shrink below its content; if the page is taller than the pane, the library body scrolls.

- Devices · Zones: a long now-playing title no longer squeezes the zone name (for example “Basement” shrinking to “B.”). Collapsed zone cards put the now-playing line on a second row, with the same play/pause glyph and title · artist look as an expanded card; idle collapsed cards and the AirPlay card stay one row. The zone name also keeps its width in expanded “Queue: …” headers, the mini player’s “on <zone>”, zone rows, and on the phone.


### Added
- AirPlay setup: an "AirPlay speakers" card at the bottom of the Zones list (below Unassigned) opens Find / Test / Add to zone (rescan, test chime you confirm, pick or create a zone); added speakers show as regular speakers with an AIRPLAY tag; separate messages for can't-reach / refused (with TV approval steps and an explicit Retry) / pairing needed / unsupported; title, artist, album, cover art and progress are sent to the speaker (a speaker that rejects them is left alone); WavWiz's own receiver shows as "This server · AirPlay receiver broadcasting" and can't be added; Setup can add the AirPlay speakers firewall rules (opt-in, remembered, removed on uninstall).
- Jukebox TV view: while the Jukebox runs, a "Jukebox TV" chip in the top bar shows a view-only address (…/jukebox.html?j=CODE&tv=1) for a smart-TV browser - big Now playing, Up next and the join QR, no sign-in, no player, nothing added to Devices.

## [0.6.7] - 2026-11-06 (beta)

### Changed
- Display size (F270): the 75 % “Small” choice is removed (a saved Small opens at Default 100 %); the panels' fine brushed texture is drawn in zoom-corrected steps and left out at any size other than 100 %, so no banding lines at 67 %. (The 67 % Devices hover flicker is not fixed yet: it did not reproduce in headless Chrome.)
- Devices (F269): a dragged speaker lands in its new zone at once (optimistic move, no wait for the next poll or for the pointer to leave the list), and dragging it straight back to its previous zone works (the source zone is read when the drag starts).
- Installer (F268b): with “Home network + Tailscale/VPN” Setup no longer fails with exit code 1 — the readiness check probes http://127.0.0.1 instead of the wildcard listen address, and the first-run link and this PC's player use the LAN address (never 0.0.0.0).
- Installer network page (F268): two plain choices instead of typing an address — “Home network only (recommended)” (this PC's detected LAN address; the fresh-install default) and “Home network + Tailscale/VPN (all networks)” (bindAddress 0.0.0.0 + allowAllInterfaces + 100.64.0.0/10, plus a Tailscale/VPN web firewall rule; no number shown), with an “Advanced: a specific address” escape. Upgrades preselect what server.json already has and keep it; the detected LAN address never replaces an existing all-networks setting unless “Home network only” is picked. install.log names the choice.
- Devices (F267): an idle zone's “Nothing playing” line is the same full-width bar as a playing one, with an empty track and --:-- / --:--, so idle and playing cards line up.
- Devices (F266): every zone box, playing or idle, folds to one compact row (▸/▾ beside the zone title) with a green dot when a speaker is on and online; the fold is remembered per zone and keeps the Controlling accent. Replaces the idle “▸ n / ▾ speakers” toggle that misaligned the volume and Nothing-playing lines.
- Devices (PC app, F265): hovering anything in a playing zone (mute, now playing, ON/OFF, PLAYING, REF and other controls) no longer flickers the pointer or drops its tooltip on status updates; hover is detected from the real mouse, and nothing inside the hovered zone is swapped until the pointer leaves.
- Phone Speaker Settings (F264): More ▾ menu sized to its items and kept on screen; one-line “Zone” picker that updates (with the breadcrumb) right after a move; one Save beside the profile picker (name field only for ＋ New…); Rename moved into More ▾; repeated hint, SPEAKER chip and profile helper text removed; tighter spacing.
- Phone app is portrait-only (F262-fix): on a physically landscape phone (screen orientation, not a keyboard-shrunk viewport) a full-screen “Rotate your phone to portrait” overlay hides the app and blocks input (orientation lock where supported, manifest `portrait`); returning to portrait realigns an open Speaker Settings / Sound sheet without touching other scroll positions. Speaker Settings taps no longer land below the controls after rotating on iPhone (the sheet now pins the page with a real scroll lock and re-lays out over ~0.7 s after each rotation).
- Phone Queue header: title + zone on one row, meta line alone, Keep playing row, then a 2×2 of square 44 px Save / Recent / Clear / Lock (desktop unchanged).
- Close × buttons are square with a white X; focus ring uses the theme accent (Sound sheet keeps its ring on open).
- Phone Now Playing “on …” zone pill is vertically centered in its chip.
- Phone chrome through F250: Now Playing song actions, Queue grips/reorder, Library hierarchy, Devices and Sound sheets.
- Installer / upgrade: opted-in `bindAddress` (including `0.0.0.0`) is preserved; Home Screen certificates derive SANs from real endpoints.

### Fixed
- Master volume thumbs stay centered; mixer sheet scroll holds across paint.
- Phone Queue no longer flashes album art on identical re-paints.
- Phone Speaker Settings header no longer crunches the title and action buttons.
- Phone calibration mic page always has a way out: header close, Stop & exit and Back to player; exiting ends the session and stops the microphone (music stays paused, never auto-resumed).
- Devices hover hosts are kept across polls.

### Added
- Optional remote HTTPS identity (off by default): exact-name certificate from Tailscale (after a one-time Certificate Transparency notice) or your own PFX, served with its intermediates; WavWiz's own certificate stays the fallback.
- Opt-in `?diag=1` Speaker settings geometry capture (diagnostic tooling only, not a fix).

## [0.6.6] - 2026-11-04 (beta)

### Changed
- Library sources: Local | Remote | Radio | Playlists as top tabs above search (underline chrome; expand keeps the same lines). Remote server chip stays on the tools row when you have two or more servers.
- Remote album detail matches the local album page (sized cover + header — no giant full-width art).
- Phone remote banner uses quiet dtag-style chrome (like ANALOG / HDMI tags), docks flush above the bottom mini/tabbar on Now/Library/Devices, and sits under the hamburger menu.
- Radio stations use the same tiles/list look as Artists and Albums.
- Right-click Add / Remove Favorites on Library songs and Queue songs (local tracks).
- iPhone Add to Home Screen uses the WavWiz logo (180×180) instead of a letter “W”.

### Fixed
- Devices: Now Playing title and idle state follow play/pause live.
- Devices: Speakers scroll position holds while the Add AirPlay list refreshes.
- Menubar pin icons are square and match the panel pin size.

## [0.6.5] - 2026-11-04 (beta)

### Changed
- Repeat: a click switches between Off and All; Repeat One is a long-press or Alt-click.
- Keep playing: Similar songs from Navidrome continue into your local library; the Keep playing chip matches the icon height.
- Devices: the Speakers list stays put and expands or collapses smoothly (Roomy and standard layouts).

### Fixed
- Menubar file-menu pin icons are normal size again and match the menu rows.
- Scenes & Schedules clock and empty-state messages sit properly inside their cards.
- Devices no longer twitches when the page refreshes.
- Profile Save button lines up with its row; Devices scrollbars stay steady.

## [0.6.4] - 2026-11-04 (beta)

### Changed
- Devices and lock-screen polish: speaker boxes are back, zone mute toggles live, and lock-screen artwork stays stable.

## [0.6.3] - 2026-11-04 (beta)

### Changed
- Keep playing is quieter when Off and uses a compact menu instead of a long list.
- Devices and Settings polish: flatter speaker rows, cleaner dividers, tidier remote-library and Away (Tailscale) settings.
- Export backup uses Save As to pick where the zip goes, when the browser supports it.
- The desktop queue has a Source column showing where each song comes from.
- Now Playing holds up to eight pinned shortcuts (was five).
- Phone: EQ switches line up with their labels; Queue titles get their width back (drag or long-press to reorder; remove is a smaller ✕).

### Fixed
- Themed Settings dropdowns (like Volume leveling) open and save again.
- Skipping a song is always a hard cut, even with crossfade on.
- Phone: speaker settings and Sound / EQ sheets scroll all the way to the bottom again.

## [0.6.2] - 2026-11-04 (beta)

### Added
- Keep playing: when the queue runs out, add songs from a playlist, similar music, a radio station or a smart playlist.
- Undo after Clear or Play now, and Recent queues to bring back an earlier queue.
- Smart playlists: lists that fill themselves from rules like genre, year, artist or recently added. Play them, add them to the queue, or let Keep playing use one.
- Recently played: WavWiz remembers what each zone played (the last 500 songs). Optional Last.fm scrobbling, off unless you turn it on; your Last.fm keys stay on your server. Songs from a Navidrome or Subsonic library are also reported back to it.

### Changed
- Phone casting (AirPlay and Spotify) and "WavWiz – Everywhere" show on AirPlay only while a speaker is live.

## [0.6.1] - 2026-11-03 (beta)
- Remote libraries as named Library tabs.
- Drag remote albums and songs to the queue.
- Queue source pills (Local / remote name / Radio).
- About / What's new updated for 0.6.1.
- EQ faders readable in the narrow Devices card.
- Devices tree: solid borders for empty/offline zones; Unassigned looks like a normal holding zone.

## [0.6.0] - 2026-11-01 (beta)

### Added
- Remote libraries (Navidrome / Subsonic). See docs/REMOTE-LIBRARIES.md.
- Home Assistant control. See docs/HOME-ASSISTANT.md.
- Linux / Docker server. See docs/LINUX.md and docs/DOCKER.md.
- AirPlay outputs as Speakers in zones.
- Library tile and Remote view preferences.

### Fixed
- Cleaner Mix Cassette when Now Playing is collapsed.
- Clean uninstall from Apps & Features.

### Checksums
- `WavWiz-Setup-0.6.0.exe` - 103,928,970 bytes
- SHA-256: `4EC1CA1A9065B2B08B5627862C786E367CF3531516B825AE150280B8B3F98C8B`

## [0.5.2] - 2026-10-29 (beta)

### Added
- Devices: AirPlay speakers strip (experimental) - search and Add/Remove Sonos, WiiM and other AirPlay speakers when AirPlay 2 speakers is on in Settings -> Network.

### Changed
- Settings -> Network AirPlay hint names Sonos/WiiM and UDP 319/320; firewall commands get Copy buttons.
- Evening UI polish across Library, Devices, Queue and Now Playing.

### Checksums
- `WavWiz-Setup-0.5.2.exe` - 103,895,834 bytes
- SHA-256: `51DD1A89FA7B2DBAF16B64512C154FDF03EF07145AB493167F74DF6252E02E45`

## [0.5.1] - 2026-10-29 (beta)

### Fixed
- EQ: setting Glow to 0 now takes effect live.
- Calm mode: exiting now offers two clear buttons.
- Now Playing: the Play button is a tidier 64 px.
- Level meters stay quiet for silent zones and no longer show activity when the player and queue are on different zones.
- Settings > Appearance > Looks: dragging no longer freezes the UI.
- Queue: the # column grows with the digit count, so big queues (1000+ tracks) never clip track numbers, including with Library fully open.
- Queue: expand / collapse chevrons are hidden when Library is fully open.
- Shortcuts: the pin sleeve closes when the mouse leaves it.
- Library, Devices and Queue header pins use the same highlighted pin marker as the menus.

## [0.5.0] - 2026-10-28 (beta)

### Highlights
- **AirPlay speakers as WavWiz outputs.** An AirPlay speaker joins a zone like any WavWiz player and follows play, pause, seek, skip, group moves and the house timeline, with its own volume and delay.
  - AirPlay 1 (RAOP) speakers, unencrypted and RSA (AirPort Express), with resend of lost packets.
  - AirPlay 2 speakers (**experimental, off by default**): transient pairing, WavWiz acts as the speakers' PTP clock (several speakers share one clock), buffered AAC audio via the bundled ffmpeg for near-instant pause and seek, realtime ALAC fallback.
  - Settings > Network > "AirPlay speakers (experimental)": AirPlay 2 and buffered-audio switches, connected speakers, and Windows firewall rules (UDP 319/320 for PTP).
  - Help > Diagnostics (admin): AirPlay speakers found on the network with version, codecs and route, plus Connect / Disconnect for audio tests.
- **New Now Playing.** A flatter desktop panel: art left, title over a labeled Artist · Album line, thin progress, transport beside, "on Zone ▾" picker back next to the titles; mute, mixer, Sound / EQ and Sleep share that line. Slightly bigger art and transport.
- **Mix-and-match looks.** Settings > Appearance > Now Playing: pick Track bar (line · wave · led · eq), Buttons (round · soft · square · ring), Color intensity (Subtle · Spicy · Max) and Album art (square, spinning disc, record sleeve, Cassette, Tape, Jacket). Replaces Classic / Center / Stack / Horizon, and applies live to mini players and compact strips too.
- **Shortcuts strip.** The header pin row is now one Shortcuts button that slides a horizontal pin strip (pins + Home) in from the right on every Now Playing size, including collapsed and condensed; on expanded it opens on the title bar. Scrolls when full; drag / right-click reordering kept.
- **Standalone mini player redesign.** NOW PLAYING title bar with the Shortcuts pin and a Transparency toggle; volume slider left of the transport; play / prev / next docked to the right edge with Shuffle and Repeat (off → all → one). Transparency switches the same slider to window opacity (returns to volume after 6 s). Slim mode stays compact.
- **Phone as a remote.** A third phone role, Use as remote: silent, opens straight to Now Playing with a remote banner. Switch any time from the menu or Settings > Devices > Phone role.
- **Premium polish pass.** Phone Now Playing (bigger hero art with cover bloom, full-width Up next), Scenes & Schedules sheet, Library (rounded art and rows, pill tabs, better phone layout), and premium EQ looks (LED bars, console-style Studio faders, Spectrum) with live response curve and theme colors.

### Added
- Player: borderless fullscreen - F11 or Devices > Fullscreen; Esc exits. Always starts windowed.
- Queue: "Copy queue to zone" is a title-bar icon with a zone list and "Start playing it there"; Up next shows in the Queue title bar on every Queue form.
- Themes: Crimson Lounge and Ocean Abyss added; Daylight reworked for contrast. Blue Steel and Lime Circuit removed (saved picks load Midnight Neon).
- Now Playing / Up next: tracks with no cover show the artist photo, then a generated album cover, instead of a bare note icon.
- Phone: Sound / EQ opens a full-screen EQ sheet.

### Changed
- Settings reorganized: General · Appearance · Playback · Library · Devices · Network · Jukebox · Diagnostics · About; Access folded into Network; admin password under General; File > Settings lists the sections.
- "All sound settings" opens the speaker's settings page instead of a panel under the EQ; Trim, Auto pre-gain and Limiter now live there.
- Collapsed Library and Devices rails share one flat soft-tab look ("LIBRARY · N", "DEVICES · N ZONES").
- Installer: finish page offers "Open WavWiz Player" first (browser optional), "WavWiz Player (BETA)" desktop shortcut, refreshed info page, Private-network tip on the address page, and a WebView2 download offer when it is missing. FIRST-RUN.txt updated.
- Phone: Settings no longer scrolls sideways; Visualizer setting hidden on phone; Now Playing art sized so controls and Up next stay on screen.
- Pins use a solid accent chip when on, quiet outline when off.
- Diagnostics updates in place instead of rebuilding every 15 s.
- What's New / About say 0.5.0.

### Fixed
- Queue: drag-to-reorder works again in the WavWiz Player; Time column header stays pinned while scrolling.
- Now Playing LED / wave / EQ track bars advance again while playing.
- Condensed player: round buttons and cassette hubs no longer squash; more room for title/artist.
- Library: tabs and Expand / Collapse keep the theme style.
- Offline first load keeps Scenes, rails and EQ styling.

### Known limits
- AirPlay 2 output is experimental. Sonos, WiiM and similar AirPlay 2 speakers are still being tested. HomePod and Apple TV are not supported yet (they need a pairing flow), nor are FairPlay-only or NTP-timed AirPlay 2 speakers.

## [0.4.9] - 2026-10-23 (beta)
- Library: the tab row fits again after you collapse and reopen the Library.
- Roomy layout: Devices slides out over the side again from the narrow bar; click outside it or press Escape to fold it.
- Mixer: every slider in a card uses the same track, so they line up.
- Phone: a simpler 7-item menu and a slimmer Now Playing (no EQ or visualizer).
- Phone: Now Playing works as a full-screen remote.
- Devices: active zones come first in one saved order you set; offline and empty zones use compact rows; a Move menu, and click-to-map with a Back button; drag by the handle only.
- Devices: the master volume slider lines up with the other bars, and its buttons get their own space to the right of the track; speaker mute sits inside the card.
- Calibration: the test sound plays at full volume even past the volume caps, and your volume is always restored afterward.
- Queue: expanding or collapsing the Queue no longer shifts Devices.
- Queue: "Up next" shows the track shuffle will really play next.
- No scrollbar flash or Devices shift during any slide, expand or collapse.
- Mini player: no longer cut off when it opens narrow or on high-DPI displays.
- Jukebox: shows as a zone in Devices; Settings > Jukebox sets its default speakers and whether it shows in Devices; "Start Jukebox" lets you pick speakers; leaving the kiosk with the PIN offers "Switch to app" or "Exit", and "Return to Jukebox" takes you back.
- Streaming quality: Settings > Playback > Streaming quality picks Studio (24-bit / 48 kHz) or Studio Max (24-bit / 96 kHz). Players that can't play 96 kHz automatically get 48 kHz in sync with the rest; calibration, radio, AirPlay and Spotify stay at 48 kHz.
- AirPlay: the all-zones speaker is now called **WavWiz – Everywhere** (was "WavWiz – Whole House"); phones see the new name on the same speaker.
- AirPlay / Spotify Connect: sending to **WavWiz – Everywhere** plays in every zone again even when zones have their own music (they get it back when the phone stops); a zone's own name plays in that zone. The installer firewall rules now cover the per-zone receiver ports, and the log says when a phone connects but no audio arrives (firewall).
- Devices: while a phone casts to **WavWiz – Everywhere**, a "Casting: AirPlay Everywhere" bar on top of Devices shows the sender, title and artist with a Stop button, and the zones playing it get an AIRPLAY tag.
- Settings: the Settings window loads again after an AirPlay Everywhere session ends.
- AirPlay: casts to two zones play side by side; a zone's own AirPlay or Spotify cast keeps playing when someone casts to **WavWiz – Everywhere** (the zone joins in when its cast ends), and ending Everywhere puts the other zones back without touching a zone still casting.
- Volume Mixer: zone cards stack in one column so every slider is long, and a speaker's status tags (REF, OFFLINE, BT, MUTED) sit on their own line under its full name instead of running into the slider.
- Devices: the grab hand shows only on the ⋮ drag handles of zones and speakers; the rest of a zone card shows the normal pointer.
- Phone pages (Devices, Library, Queue, Mixer, Scenes) scroll again on iPhone: the phone Now Playing clip and forced layout now apply only on the Now page; the animation page clip has a hard timeout
- Devices keeps its scroll position: now-playing, progress, levels and cast (AirPlay / Spotify) updates are patched into the zone tree in place instead of rebuilding it; any redraw of a Devices panel (Classic, Roomy, Full, expanded, phone) restores every scroller, also when content fills in a moment later, and keeps focus; window.__wwScrollLog records each restore
- Queue beside the expanded Library: expanding the Library opens a collapsed queue in the right column (collapsing the Library restores it); that column has one show / hide button, and its header drops the Up next chip so the zone picker, pin, Copy and count fit at every scale
- Now Playing bar: album covers load instead of the black record placeholder; a cover that is not ready yet (online lookup, cache rebuild) is fetched again, also when the server announces new art, and follows every track change
- Now Playing bar (right column): the leftover Transparency chip is gone, the mixer button sits with the transport, and the freed row shows the Now Playing layout picked in Settings (Classic, Center, Stack, Horizon) in compact form, in the theme colors; click it to seek
- Player window: two rows instead of three - transport, mute, volume, %, Transparency and Home share one row, less padding; the window opens at and shrinks to the new height (about 89 CSS px) at any scale

## [0.4.8] - 2026-10-22 (beta)
- Queue: the full-screen Queue has its own player bar along the bottom.
- Master Volume mixer: every zone and speaker in one window, with each speaker's Delay and Max volume right there.
- Queue: "Up next" sits where it fits and never overlaps the pin button.
- Speakers: the Delay box is smaller and tidier.
- Devices: a + button to add a zone, and cleaner dividers in the list.
- Expanded Devices (Full and Roomy) runs full height with no now-playing player (Now Playing is on the home page); Scenes runs full height too and is as wide as the Devices panel.
- Player bars: the volume slider is gone from the play bars (the standalone mini player keeps its slider); a mixer button opens Master Volume instead.
- Mini player: fits at 200% display scaling, with small corner icons.
- Phone: "All sound settings" opens full screen with a Close button; the button stays small but is easy to tap (44 px).
- CD ripper: only offered on the PC running WavWiz, not on phones or other browsers.
- Roomy layout uses the same Devices bar as Classic.
- Devices: the collapsed Devices count reads vertically, in the same color as the Library count.
- Queue: a "Queue: [zone]" dropdown picks which zone's queue you see, in every size and on the phone, with "(playing)" next to the zone that's playing; the zone name no longer shows twice.
- Zone and speaker cards show what's playing right away instead of every ~10 seconds.
- Long song titles and artists scroll smoothly everywhere they are shown, including the phone and the mini player (off when "reduce motion" is on).
- Mixer: 2 columns, no overlaps, longer sliders. Nothing in the Master Volume window overlaps at any size, including 200% scaling at the 67% Display size, and narrow cards stack each speaker's slider under its name.

## [0.4.7] - 2026-10-21 (beta)
- Library: the side tab row (Artists / Albums / Genres / Folders) shows on a cold first start instead of an empty box. It is measured after layout and re-measured when the panel is shown, pinned, the layout or display size changes and fonts finish loading; with no width yet it shows every tab instead of moving them all into "⋯".
- Library: the selected tab's text uses the theme's on-accent color again (readable at 4.5:1 or better in every theme).
- With the Queue full screen, the Devices column (Full) and the Devices strip (Roomy) run full height down to the status bar again; the player bar stays left of it.

## [0.4.6] - 2026-10-20 (beta)
- Zones drag to reorder in the Devices tree; the tree trunk ends at the last elbow and the source zone redraws after a drag-out.
- Roomy layout holds through expanding the Library or Queue and through resizes; only Appearance > Layout changes it.
- The full-screen Queue keeps the full-width player bar; only the expanded Library shows the condensed player, which follows the chosen Now Playing layout and shows real art or a themed placeholder. The small corner "Now playing" box is gone.
- Expanded Devices: the Library rail runs full height and the player bar spans exactly the Devices area.
- Library: tabs fit on one row with a themed overflow menu; every Library control (Sort, More, inputs, buttons, menus) follows the theme, with no native dropdowns.
- iPhone: zone and speaker settings open as a full-width sheet with Back / Done that returns to the tree where you left it; no horizontal overflow at 390 px; the EQ header no longer overlaps the view buttons; 44 px touch targets; the menu has a Done button.
- Phone as a speaker: the clock and audio timing are re-measured on every start, resume and return from the background, so the delay you set stays right launch after launch.
- Delay / sync offset: fine-tune -/+ buttons (1 ms, hold to repeat) and a typed value box.
- The Queue can no longer be reordered by collapsing or expanding its panel.
- Scene editor: "Update from current setup" has its own row; Delete and Duplicate sit left, Cancel and Save right.
- One version number everywhere (refreshed from the server on reconnect).
- Build: removed the unneeded System.Security.Cryptography.ProtectedData package reference (NU1510).

## [0.4.5] - 2026-10-20 (beta)
- Library -> queue drag works in the WavWiz Player (WebView2) window and with touch and pen: a pointer-event drag path (no native HTML5 drag and drop needed); category rows (artist, album, genre, year, decade, folder) add all their songs; grab / grabbing cursor on draggable rows; works in the side panel, collapsed queue strip and expanded Library, into any zone's queue.

## [0.4.4] - 2026-10-19 (beta)
- Album art: one album's cover no longer bleeds over other albums/artists/folders (art keyed per track/real album; folder pictures only for single-album folders); missing artist tags fall back to album artist or the file name; admin "Rebuild album art" in Settings.
- Per-speaker mute/unmute toggle in Devices tree rows (panel and expanded), on the speaker page beside Volume and on phone; the MUTED tag unmutes.
- Devices: drag feedback in the tree, zone title selects Controlling, status tags open their setting, CONTROLLING chip on the collapsed Now Playing bar, speaker page keeps scroll/focus during status ticks, EQ preset dropdown on the speaker page, one tag size.
- Queue: Library drops onto the collapsed Queue strip, "Editing: <zone>" picker, Copy queue to zone; full-width volume sliders.
- Scenes & Schedules: schedule row grid, no horizontal overflow, wrapping scene subtitles; legacy presets migrate to My presets.
- Calibration: PC + mic pickers before Start; browser/phone speakers play calibration chirps; Delay applies live. Web speaker mid-song join fix.
- Collapsed Library rail count is vertical and themed.

## [0.4.3] - 2026-10-19 (beta)
- Fix: the visualizer and the EQ view's live meters were flat during zone playback on every device since 0.4.1 (only the house playback group fed them). Every group now feeds its own visualizer feed; `/ws/viz?zoneId=` follows the zone (and its links), the page follows the zone picker, and nothing is shown after stop. Idle groups do no analysis.
- Phone, browser and TV speakers now apply EQ (saved preset, live preview, revert, bypass, bass/treble, loudness, balance, trim; same math as the PC Player). The peak limiter stays PC-only.
- Devices panel matches the approved render: sentence-case zone boxes with an inline speaker count, grips and connector lines, inline tags, OFF/ON with Link/Split under it, no ⋯ button, one MASTER row (no CONTROLLING chip), and a zone paused at 0:00 shows as idle.
- EQ: band labels never overlap at any width, exactly one preset chip is lit, the Home EQ adjusts the Controlling zone's speaker by default with short picker labels.
- Speaker page: output picker and the calibration line (quick/thorough); Scenes & Schedules header on one line with the server PC clock; no dotted inner outline.

## [0.4.2] - 2026-10-19 (beta)
- Zones hold their own speakers (nested tree; each speaker in exactly one zone; Unassigned group; drag, "Move to zone" and right-click menus). Migrates existing sub-zone data safely.
- Every zone is a "Queue: <Zone> · PLAYING/IDLE" box with one now-playing line and volume; linked zones share one accent box "Queue: <Leader> · IN SYNC" (followers: "Queue from <Leader>"). The Controlling highlight wraps the whole zone box.
- Expanded Devices: Scenes & Schedules | detail pane (breadcrumb, defaults to the Controlling zone) | tree. Full inline speaker page (Max volume with CAPPED tag, EQ never locked, presets, Save as preset, rename, Move to zone, output, delay, Calibrate).
- EQ presets cut to 8 (retired ones kept for users on them). EQ view: lock in the top-right icon group, "All sound settings" on one line.
- Queue panel titles name the zone(s). Scenes save zone layout and links; schedules and alarms target zones only.
- Phone: same tree, Unassigned group, Move to zone, long-press menus, Thorough calibration toggle.
- Mini player: zone chip, small close, transparency, keyboard shortcuts, identical sizing at 100% and 200%. Shuffle is a play mode and no longer rewrites the queue.
- Fixes: pause/stop with an unknown zone no longer touches the house group; context-menu icons; grip gutter.

## [0.4.1] - 2026-10-18 (beta)
- The smaller zone takes precedence while it plays; its speakers are greyed on larger zones and the larger zone shows "N of M playing here". Split off explains when it would do nothing.
- Unknown zone ids fall back to the house group; every zone keeps its own playback group; stale groups are pruned; toasts are deduplicated and capped at 3.
- Zone and speaker cards: grip gutter, link icon, shared now-playing box for linked zones, right-click menus, drag to reorder, drop on the middle to link.
- Queue panel: zone picker and "Send this queue to another zone".
- Zone selector also on the master panel and in the mini and compact players.
- Mini player: volume, transparency button, smaller close, keyboard shortcuts.
- Calibration: Quick (one test per speaker) by default, Thorough optional; one-tap "Calibrate this speaker".
- iPhone: Add to Home Screen guide; per-device manifest so the Home Screen app opens as the same device.

## [0.4.0] - 2026-10-17 (beta)
- Zones can play their own music: zone chip, link / split off / link all, a now-playing line per zone. Zones start linked as before; each playback group is created lazily and shares decode and encode across linked zones (an idle zone runs no decoder, pump or timer).
- The Jukebox is its own zone with its own speaker picker.
- Alarms and the sleep timer can target a zone, the Jukebox or every zone.
- AirPlay and Spotify Connect: one name per zone ("WavWiz – <zone>"), switched on per zone in the zone editor (Phone casting). Receivers are AirPlay 1 / RAOP and librespot; AirPlay 2 is not included.
- Calibration pauses only the zones it measures.
- Reliable drag reordering.

## [0.3.9] - 2026-10-17 (beta)
This release rolls up 0.3.7, 0.3.8 and 0.3.9. The first two were test builds and were never published, so everything since 0.3.6 is listed here, grouped by theme.

### Devices
- Expanded Devices has three bordered columns (Scenes & Schedules, Zones, Speakers) with header bars, equal widths and equal gaps. Speaker cards sit in a two-wide grid and show the output device, status badge, zone chip and delay; the volume bar spans the full card width with the percentage at its right end, and Mute sits in the card's bottom-right corner. Zone cards are larger.
- A "Now playing in each zone" strip shows the current song on zones that are playing and "Nothing playing" on the others. WavWiz still has one queue for the whole house, so every zone shows the same song for now. Separate music per zone is planned for 0.4.0.
- Click anywhere on a speaker card to open its settings, or anywhere on a zone card to expand it. The expand arrow is gone; cards show a pointer and a hover highlight. The On/Off switch, Mute, volume, delay, pencil and drag handle keep their own actions.
- Master row in both Devices views: All off, All on and a master volume, with room between the slider and the buttons.
- Drag device and zone cards to reorder them (the order is remembered on each device). The standard Devices column uses large cards when there are few devices and compact cards when there are many.
- The collapsed Devices bar is a slim full-height bar with the mini player button built in, also while the Library is open. It stays visible outside the Queue column.

### Calibration
- A louder test sound with a Test volume slider.
- A mic check before each measurement, at every spot: it rates the level (good, weak or too quiet) and gives specific advice (move the mic closer, raise the test volume, check the Windows input). A live level meter stays visible during measurement.
- Your music stays paused for the whole calibration and only resumes when you choose.
- A silent speaker is retried automatically and named in the result instead of being skipped. Confidence always shows as 0-100% (readings above 100% in earlier builds were a display bug).
- Calibration with a wired PC microphone has now succeeded on more than one setup, including a remote PC. Phone-mic calibration on iPhone is still in testing.

### Queue
- The panel is now called Queue everywhere (Playlists stay in the Library).
- Drag to reorder in every view, including phones. While a sort is showing, dragging offers to apply that sort as the queue order.
- Locking the queue also locks sorting. The sorted column is highlighted, with a "Sorted by" chip you can clear (disabled while the queue is locked).
- Right-click (long-press on a phone) a queue item for Play now, Play next, Remove, Move to top or bottom, Add to playlist, Show in Library and Copy title. Remove and move are disabled while the queue is locked.
- Clear asks for confirmation and offers a short Undo. After an unexpected exit, the queue and current song are restored and playback starts paused.

### Sound and EQ
- One EQ for every entry point. An "All sound settings" button expands presets, Bass, Treble, Trim, Balance, Loudness, Limiter and Bypass in place. The same panel is in Speaker Settings.
- Purpose-based presets (by situation, speaker type and music style), shown in a plain select box that matches the output picker.
- One EQ lock keeps the whole panel from changing; the duplicate padlock is gone. Every padlock in the app now follows your theme color.

### Navigation, shortcuts and pins
- Keyboard shortcuts: Space (play/pause), Ctrl+Right / Left (next/previous), M (mute), Alt+M (show/hide the mini player), Alt+H (Home), Alt+E (Sound / EQ), Alt+Q (Queue) and Ctrl+, (Settings). Hints appear in the menus and Help > Keyboard shortcuts lists them. They stay quiet while you type or a window is open.
- Media keys on Windows (Play/Pause, Next, Previous, Mute, Volume up/down) work with WavWiz Player even while minimized, with a small on-screen volume indicator.
- Home returns to the default screen. Pin up to five shortcuts next to Home on the Now Playing bar and in both mini players; a pin icon on the Library, Queue and Devices title bars pins or unpins in one click. In the standalone mini player, one click opens the target in the main window.
- Every menu item and shortcut now brings its view to the front in its home spot (for example Sound / EQ and Queue work while the Library or Devices is expanded).
- Fixes: pins never overlap the transport controls on a small or scaled window (tested at 200% Windows scaling with 75% display size), and resizing the window no longer leaves the center blank.

### Now Playing and mini players
- The Now Playing bar sits in the center column under the Queue. The collapsed bar keeps elapsed and total time at 1366 px wide, and "Up next" text is centered.
- The standalone mini player has a large themed volume bar with the percentage, like the Devices tab, plus the Mute button next to the transport.
- Choosing Mini player from the menu opens the always-on-top mini player and minimizes the main window; Home on the mini restores the main window.
- A softly glowing button over the full-screen visualizer floats the mini player on hover. The hover mini player stays open while the pointer is on the button or the player.
- Removed the accent ring around the Now Playing bar and the extra outline on the Queue; panels share one border.

### Setup and look
- Pair a Player shows a QR code and the server address as text. The phone page has Add to Home Screen steps for iPhone and Android.
- Every text field, search box and select shares one style in all ten themes.

### Not yet confirmed on real hardware
Media keys and Alt shortcuts on more PCs, phone-mic calibration on iPhone, Balance (applied by WavWiz Player only), 4K screens, and TV browsers.

## [0.3.6] - 2026-10-15 (beta)
- Playlist: a compact icon title bar (Save, Clear, column picker, lock), a full-width table, and columns you can show or hide, resize, reorder and sort by clicking a header. The lock freezes the column layout and is themed like the speaker status tags. The same title bar appears in every playlist view.
- Chevrons and rails: clean thin chevrons on every expand and collapse control; the collapsed Library and Devices bars have an accent edge and a count badge (songs, devices online); title bars are slimmer (30 px); the Now Playing controls start collapsed into the narrow bar.
- Library: a dark placeholder and a quick fade-in for album covers (no more bright flash before the image loads).
- One shared 250 ms glide for every panel and slide, and one shared accent pulse when a menu item or button points at something already on screen (reduce-motion respected).
- Library expanded: the Library takes the whole left panel, the playlist stays on the right, and the real mini player sits under it. Devices collapsed becomes a slim rail with a small cover and progress line; hover opens the mini player. Queue in the Library menu always opens the playlist expanded.
- EQ: LED bars are permanent on every EQ look and follow the real level of each band's frequency (31 Hz to 16 kHz). The analog VU meter follows the theme (Pepecoin uses brand colors only). In visualizer mode, Power and Pop-out sit on the left so the swap button never moves.
- Expanded Devices: opening a speaker's settings gives it a wide center column (Scenes & Schedules collapses to a bar, Zones slides left, Speakers keep their width).
- Speaker profiles: save and load a speaker's volume, cap, delay, balance, bass, treble, EQ and output from the speaker settings; a scene can pick a profile per device. Scenes never change a max-volume cap. Balance is applied by WavWiz Player.
- Menus: hover submenus for choice lists (for example the Sleep timer times); File > New (zone, scene, alarm, schedule) with Ctrl+Shift+Z / S / A / H; File > Run starts scenes, schedules and alarms; the Devices menu lists devices, zones and scenes and jumps straight to them.
- Backup: File > Import settings, Restore backup, Export settings and Back up now. Restore shows a summary first and offers Undo restore. The last 10 saved backups are kept on the server.
- Fixes: a scene can no longer lift a max-volume lock through a profile; Save as no longer overwrites a profile with the same name; the scene editor shows newly saved profiles; the Speakers column no longer balloons in expanded Devices.
- Not yet confirmed on real hardware: Balance (it only affects Player-side audio), Ctrl+Shift+S / A / H (some browsers reserve them), the mini player hover pop-out with a real mouse, 4K screens, WebKit on a real iPhone, and the LED EQ and analog meter on a real GPU.

## [0.3.5] - 2026-10-14 (beta)
- Expanded Devices: Scenes & Schedules, Zones and Speakers side by side, with Speakers anchored on the right where they sit in the normal view. A speaker card opens in place to change its output, max volume, delay, EQ and name.
- Scenes, schedules and alarms are created and edited right in the Scenes & Schedules column; the Devices menu items open it (the separate window remains only on phones).
- Device cards: name with a labeled OFF | ON switch, one row of status tags, and the volume bar with mute. Zones use the same card.
- Max-volume lock fixed: setting a cap now locks it, and a capped bar shows a marker at the limit and stops there.
- Sleep timer is a button in Now Playing.
- Fewer popups: Playlists and Radio are Library tabs; CD ripper, Tag & cover fix and Tidy up library are tabs in the expanded Library; many small windows became inline. Every remaining window has the same fixed width.
- The playlist stays on the right while the Library is expanded, so songs can be dropped exactly where you want; the drop label shows the dragged count.
- Library Genres and Years tiles use artwork from the active theme colors with legible counts, at a smaller fixed tile size; years are grouped by decade.
- Display size moved into Settings > Appearance > Theme.
- One consistent look: shared window chrome, headings, tabs, buttons, labeled ON/OFF switches and tags in every theme, including the playlist table. The Pepecoin theme uses brand-kit colors only (copper replaces yellow and red).
- Jukebox: starts with an empty playlist and restores yours when it stops; plays random filler from the library until a guest picks (guest picks always come first); guests see how many plays they have left; the big screen scales to fill any TV, including 4K.
- WavWiz Player tray menu: Start Jukebox… / Stop Jukebox….
- Mini player: a clearly labeled transparency control (slider, Settings and the Player right-click menu) with a live preview.
- Not yet confirmed on real hardware: tray Jukebox, mini player window transparency, 4K in TV built-in browsers, and the plays-left counter with several phones at once.

## [0.3.4] - 2026-10-13 (beta)
- Installable web app: home-screen icon and iOS/Android home-screen support, a full web app manifest (192 px and maskable icons), and a versioned service worker that never caches the API or live connections; a new version replaces the old one.
- Playlist numbers 10 and up no longer wrap.
- The Gradient volume slider style is the two-color theme gradient again (Flat unchanged), and the fill follows every volume slider.
- Jukebox: Modern style fixed, Retro CD rebuilt (guest page and big screen), the chosen style applies everywhere, and Settings > Jukebox shows style preview cards. New GET /api/v1/jukebox/guest/picks.
- Adding an album from Jukebox search results works again.
- Jukebox guest search no longer loses focus or drops letters while typing; Add button styling fixed.
- The Now Playing bar docks in its own row under the expanded Library and Devices panels; speaker switches sit in their own column and output names show.
- Scenes & Schedules heading colors match Zones and Speakers.

## [0.3.3] - 2026-10-13 (beta)
- Settings and other center popups fit the live center column width (updated on resize, panel changes and Display size).
- Now Playing style picker: one style per row at full width, each preview laid out at the real panel width and scaled to fit.
- Settings redesign: unboxed list layout in theme colors; the Pepecoin theme uses brand-kit colors only.
- Mini player: icon-only master mute, window transparency (opaque by default, minimum 30 %, solid on hover, remembered), and text that fits.
- Expanding the Playlist slides Now Playing to the top of the center column; the EQ and visualizer pause while covered.
- Devices: volume bars reach the %, zone cards match device cards, "Speakers" wording, a slimmer standard panel, and a new expanded view (Zones | Speakers | Scenes & Schedules) with an Unassigned group and + Add to zone.
- Volume slider style: Gradient (theme) or Flat, in Settings > Appearance.
- Playlist drag and drop: reorder (multi-select, insertion line, auto-scroll, Ctrl+Z) and drop from the Library at a position (the server's /queue/add accepts "at").
- Jukebox Start and Stop dialogs fixed (validation keeps the dialog open; non-admins get a message).
- The Spectrum glow slider no longer sticks while dragging.

## [0.3.2] - 2026-10-12 (beta)

### Fixed

- **Album art:** covers were scrambled (magenta / green tiles) or missing after 0.3.0. The bundled ffmpeg's fast scaler produced garbage colors, and the 0.3.1 check that was meant to catch it relied on a part ffmpeg doesn't include, so it threw out every cover. Covers are now scaled bit-exact and checked by WavWiz itself; old cached covers are cleared once, and the app's cache is refreshed after an update.
- **Echo** when the phone or PC speaker was switched on and off quickly: only one speaker stream can exist per device now.
- **Black window** after snapping, maximizing or moving WavWiz Player to a screen with a different scale.
- The saved panel layout (folded Library, expanded Devices) is kept when the app starts.

### Added

- **Mini player** window (replaces Remote mode): cover, title, seek, previous / play / next, mute, volume, pin on top, slim size.
- **Zone cards** with members, one volume bar (keeps each speaker's offset) and a zone mute; a muted zone shows an amber icon.
- **Max-volume lock** per device (admin): nothing can raise a locked room above its cap; turning it down always works. Padlock by the volume bar.

### Changed

- **Expanded Devices:** three columns of device cards, then Zones and Scenes & Schedules in a fourth column; every card the same width.
- Status tags (REF, MUTED, OFFLINE, NO DELAY, Bluetooth…) sit on their own line under the volume bar.
- **Playlist** sits under Now Playing at the center width; ˄ expands it upward, ˅ folds it.
- Settings and other windows are as wide as the center panel. Library and Network use two columns of cards with (i) help.
- Now Playing styles are previewed at their real size, two per row.
- A locked EQ is no longer dimmed; the Lock button turns red (copper on Pepecoin).
- **Button transparency** now affects only the overlay buttons; the EQ and visualizer always draw at full strength.
- The collapsed Library rail mirrors the Devices rail. Round master mute.

### Removed

- **Remote mode** ("Use as remote only"). Use the Mini player, or just leave the speaker off.

## [0.3.1] - 2026-10-12 (beta)

### Added

- **Guided calibration:** before each speaker the calibration shows "Step X of N", the speaker's name and "Walk to <speaker>, hold the mic about 3 ft in front of it, then tap Ready". No test sound plays until Ready; an optional 5-second countdown can be turned on. Skip leaves a speaker's delay unchanged and says so in the summary; Retry measures only that speaker again. Works with the PC mic and the phone mic page.
- **Bluetooth outputs:** a Bluetooth tag on the device row, and a one-time "Bluetooth reconnected - recalibrate?" hint with Recalibrate when a Bluetooth output reconnects or changes. Calibration recommends a wired reference speaker.
- **Compact Scenes & Schedules** in the Devices panel: the next event with a countdown and Skip, Run buttons for scenes, and Open.

### Changed

- **Center-panel overlay controls:** one compact icon group (Lock EQ, EQ/Visualizer, Looks, Full screen; plus power and pop-out on the visualizer) with tooltips and a clear active outline. Looks is a popover (a bottom sheet on phones) with glow, intensity, speed, button transparency and overlay opacity, Reset and More…. Effects default to 50%.
- **Settings (PC):** a fixed-size window with the content scrolling inside, no scroll bar on the main tabs, and Reset this section beside the sub-tabs instead of on top of them.
- **Appearance:** themes, visualizer, EQ style and Now Playing style use the same live preview grid; Display size is Small, Default and Large (Medium and Extra large are kept or mapped to Large).
- **Devices panel:** standard Expand and Collapse icons, a label that goes back to "Expand", a lined-up folded rail, master volume that matches the device bars, and Mute all on its own line.
- **Delay slider:** a bigger handle, 1 ms steps, and the mouse wheel fine-tunes by 1 ms (Shift: 10 ms) and saves.

### Fixed

- Lock EQ could not be clicked under the glow and visualizer layers.
- The center EQ had scroll bars and was cut off on iPhone.
- Artist and album pictures could show magenta/green striped noise. Pictures are now decoded strictly and checked; a bad picture shows the artist's initials instead. The picture cache is rebuilt once after updating.
- The delay slider could stick or jump while the server sent updates.

## [0.3.0] - 2026-10-12 (beta)

### Added

- **Jukebox mode (beta):** Playback → Start Jukebox… (admin) turns a PC into a locked party screen: big cover art and Now Playing, the next songs with who asked for them, a QR code to join, and the visualizer behind. Guests scan the code and add songs from their phone with no app and no sign-in; search is grouped into Artists, Albums and Songs and only counts the music you allow. Rules in Settings → Jukebox: allowed folders and playlists, songs per guest (3 by default), vote to skip, an optional explicit filter (songs with "explicit" in the title or album), artist cooldown and auto-fill when the queue runs dry. Two styles: Modern and Retro CD. Esc, Alt+Tab and right-click do nothing on the Jukebox screen; only the host PIN gets out (hold the corner logo or press Ctrl+Shift+J). Windows itself can still be reached with Ctrl+Alt+Del or the Windows key: for a fully locked public PC, use Windows Assigned Access. The host keeps full control from the "Jukebox on" chip: pin next, remove, ban, lock the queue.
- **Remote mode:** use a phone, browser or PC as a remote only. It controls playback but plays no sound and is not a speaker card, and a banner in the Highlight color says so. Choose it on the connect screen, in Devices → Use as remote only, or with the **Remote mode** checkmark in the WavWiz Player tray menu. The choice is remembered.
- **Alarms (beta), sleep timer and crossfade:** Scenes & Schedules is one window with a server clock, a Next up strip, scene cards and a list of schedules and alarms sorted by next run. Alarms can play a playlist, song or radio station with a fade-in, on chosen days or once, with Snooze, Stop and Skip next. The sleep timer (15 to 90 minutes, end of song, end of album or custom) fades out over 30 seconds and shows a countdown on Now Playing. Crossfade (Settings → Playback, 0–12 s) is off by default and never crossfades between tracks of the same album.
- **EQ in the middle:** the center panel shows the live EQ by default (once, also after updating). The toggle next to Looks switches between EQ and Visualizer and is remembered on each device. The Sound window title names the speaker ("Sound · Kitchen").
- **Backup and restore:** Settings → General → Backup exports one .wavwizbackup file with your settings, playlists, scenes, schedules and alarms, EQ presets and device names and delays. Import shows what will change before anything is replaced. Certificates, private keys and passwords are never in the file.
- **Settings:** a search box in the header, an inline "Saved ✓" next to what you changed, a **Reset this section** button on every section, shorter help with **Learn more**, and friendly role names (View, Control, Admin). Calibration has its own sub-tab under Devices. The HTTPS redirect option moved under Advanced with a warning.
- **Mouse wheel on every slider:** one step per notch, Shift for bigger steps; Lock EQ is respected.

### Changed

- **Library and Devices panels:** each side panel folds to a slim rail with its icon and name, opens normally or expands. One arrow on the outer edge, one Expand button on the inner edge (it reads "⤡ Esc" while expanded), smooth 240 ms moves, and Now Playing keeps at least 420 px. Keys: `[` and `]` fold or open, Shift+`[` / Shift+`]` expand, Esc returns. Devices → Devices & zones opens Devices expanded.
- **Getting started** has a new step, "Calibrate your speakers".
- **Contrast:** text is at least 4.5:1 on all ten themes, with a visible focus ring on every control. Pepecoin uses only its brand colors.
- **Confirmations and errors** use the app's own dialogs (no browser pop-ups) with a plain sentence and a next step.

### Fixed

- **Sliders no longer jump back while you drag them** when other devices change things at the same time (most noticeable on the delay slider).
- **iPhone calibration mic page:** the microphone is now requested directly from the **Allow microphone** tap. If access is blocked, the page says how to allow it ("Settings > Safari > Microphone"), and it always shows the error and whether the page is secure, for bug reports. Opened over plain http, the page moves to the secure address or shows the setup step.

> **Still in testing:** phone-mic calibration on an iPhone. Calibrating with the PC's microphone (WavWiz Player) is recommended until a real iPhone passes.

## [0.2.5] - 2026-10-11 (beta)

Replaces 0.2.4, which was a test build and was not published; its fixes are listed under [0.2.4] below and are all included in 0.2.5.

### Fixed

- **iPhone calibration no longer joins as a speaker:** on a real iPhone, 0.2.4 stopped with "InvalidStateError: AudioSession category is not compatible with audio capture" and never asked for the microphone. The calibration QR code opened the normal WavWiz page, which joined the phone as a speaker first; that set the phone's audio session to playback-only and started audio, so iOS refused the microphone. The QR code now opens a separate **mic-only page** that never joins as a speaker and never plays: on the Start tap it sets the audio session to play-and-record, asks for the microphone first, and only then starts a record-only audio engine.

> **Still in testing:** phone-mic calibration on an iPhone may not show the microphone permission prompt yet. For now, calibrating with the PC's microphone (WavWiz Player) is recommended; a fix for the phone prompt is coming in a later update.

### Added

- **Calibrate with the PC's microphone (recommended):** WavWiz Player records with the PC's own mic (USB, headset, audio interface or built-in, through Windows audio), with a mic picker that remembers your choice and a live level meter. Bluetooth headset mics work but show a warning ("Bluetooth mics add their own delay, so results may be off. A wired or USB mic is recommended."). The Calibrate screen offers the PC mic first, then your phone, then by ear.
- **Phone role:** a phone asks once whether to **play music here** or be a **calibration mic**; change it in Devices → Phone role….
- **Calibration mic line:** while a phone (or a PC mic run) is the calibration mic, Devices shows it at the top with **Stop using as mic**.

### Changed

- **Device cards (Expanded):** tags right of the name (REF, MUTED, NO DELAY, OFFLINE, SPEAKER; at most two), one status line (playing · output · delay), volume row with the round Mute on the right, and one Settings button. Settings: Output, Delay (slider, exact ms and Calibrate, with "Measured with … · date"), Test sound, Sound / EQ and More (Rename, Set as reference, Delay history, Forget), and the connection on one line. Offline devices are grayed and show when they were last seen. Admin-only controls stay visible, read-only.
- **Settings is wider on a PC:** Appearance's sections (Theme, Visualizer, EQ, Now Playing, Display size) are sub-tabs under the main tabs, so the content uses the full width; the dialog grows to about 1200 px on large screens; pinned previews stay and scale to fit.

## [0.2.4] - 2026-10-11 (beta, test build, not published)

### Fixed

- **Phone set-up page works with the HTTPS redirect on:** with "send other devices to the secure (HTTPS) address" switched on, the set-up page's own logo and script were sent to the secure address and blocked, so the steps stayed hidden and Check my phone did nothing. The page's own files now load normally.
- **The calibration QR code goes straight to calibration:** the set-up page opened from Calibrate speakers shows a Continue to secure calibration button, so the hand-off works even if the page's script cannot run.
- **Install steps when the phone does not trust the certificate:** the iPhone / Android steps are always visible, and a phone that is not trusted yet gets its download button and highlighted install steps.
- **Song title and artist on phones:** on a phone, Now Playing showed the cover, time and controls but not the song title or artist. They show again in every control panel style.

### Changed

- **Certificate and profile names say WavWiz:** the downloaded certificate is wavwiz-root-ca.crt and the iPhone profile wavwiz-root-ca.mobileconfig (organization WavWiz). A server whose certificate still carried the old name gets a new WavWiz certificate on first start (the old files are kept as backups); phones need to install and trust the new certificate once.

## [0.2.3] - 2026-10-11 (beta)

First public release since 0.1.3. Versions 0.2.0, 0.2.1 and 0.2.2 were test builds and were not published on their own; their changes are listed below and are all included in 0.2.3.

### Changed

- **Minimized Now Playing is one line:** album thumbnail, title · artist over the progress bar (elapsed / total), then heart, shuffle, previous, Play / Pause, next, repeat, volume + %, mute and EQ, all on the Now Playing bar and scaled to fit (less important pieces drop out first on narrow columns). Nothing moves to the Playlist title bar any more, and Play / Pause is no longer forced to the center.
- **Minimized Playlist shows "Up next":** the next song in the queue (cover, title · artist), centered on the Now Playing column; the track count, Save as playlist and Clear stay at the right.
- **The one-line bar follows the selected control panel style and theme:** Classic (progress ring around the thumbnail, glowing round Play), Center (soft buttons, waveform seek, spinning record thumbnail), Stack (small LCD window, LED-block seek, squared buttons), Horizon (glowing thumbnail, seek line flowing from it, ring buttons), in the theme's Main / Second colors; the panel effect sliders apply.
- **Settings > Appearance > Display size** has no preview pane; the whole app already changes live.
- **Pinned previews:** the Theme, Visualizer, EQ and Now Playing live previews stay at the top of the page while the settings below scroll, at every Display size (the pinned preview shrinks on short windows).
- **Expand buttons** point the way the panel travels: Devices expands to the left and returns to the right; Library is the mirror image.
- **Devices header:** the DEVICES title sits at the right edge, a true mirror of LIBRARY.
- **Device cards open into their settings:** the ••• button on each device card is now a themed chevron **Settings** button (it matches the Library / Devices expand arrows). It opens the device's settings (sound check, exact delay, Sound / EQ, connection, Rename / Set as reference / Forget) downward under the card, in place, on the cards of the Expanded Devices view (and the Devices page on phones); the chevron flips, and the button or Esc closes them. Admin-only items stay visible but read-only for other users. Each card remembers being open for the browser session. The Standard Devices list stays compact (name, status, volume, Mute and on/off) and has no Settings button: tap a device's name there to open the Expanded view with its card highlighted.
- **Appearance > EQ shows the real EQ:** the preview mirrors this device's speaker (bands, preset, pre-gain, loudness), live, in the chosen style. It opens with Lock EQ checked every time; unchecked, changes play at once and are kept in the speaker's own preset ("<speaker> EQ").

### Added

- **Lock EQ:** a checkbox with a padlock in the Sound (EQ) window header and on the Appearance > EQ preview. Locked, the EQ sliders ignore the mouse wheel (the page scrolls instead), dragging, clicks and keys, and look slightly dimmed with a small lock. Remembered per device; off by default (the wheel still fine-adjusts in 0.5 dB steps).

### Fixed

- **Revoking a device removes it from the Devices list:** revoking a paired phone or browser (Settings > Devices > Paired devices & tokens) left the speakers it had opened in that browser on every Devices list, still connected and playing, because only WavWiz Player tokens were handled. Now everything the token owns leaves the list at once on every open page (Standard, Expanded, zones and the Devices page), its connections close, and it has to pair again. Forget device on a browser speaker no longer lets it rejoin straight away, and a list that was busy (a slider, menu or zone editor open) no longer keeps a removed device.
- **Open device settings stay put:** with a device card's Settings open, the section with Delay kept refreshing every few seconds, which closed dropdowns, reset a delay you were typing and interrupted slider drags. Device cards are now updated in place: live values (status, volume, mute, delay, connection) change without rebuilding the card, and nothing you are typing in or dragging is replaced. A removed device still leaves the list at once.

## [0.2.2] - 2026-10-10 (beta)

### Added

- **One-line Now Playing:** collapsing the control panel leaves a single strip with every control (heart, shuffle, previous, Play / Pause on the exact center line, next, repeat, volume + %, mute, EQ). The song (cover, title, artist, progress with times) moves into the Playlist title bar, lined up with the Now Playing column; the visualizer grows into the freed space. Works with all four panel styles.
- **Settings > Appearance sub-sections** with a left sub-nav: Theme, Visualizer, EQ, Now Playing, Display size. Theme and Visualizer are the 0.2.0 page layouts again (theme cards, look cards, Graphics, Reactivity, look settings); EQ gets a fuller page. Every sub-section has a live preview (app preview that recolors on hover, live mini visualizer, try-out EQ, panel preview, Display size slice).
- **Use your phone as the microphone** on Calibrate speakers: QR code + short link that goes through the one-time certificate check to the secure (HTTPS) calibration page, four numbered steps, and a live "Phone connected / waiting" line. A link made by an administrator also signs the phone in (one-time pairing code) and lets it calibrate every speaker. Links expire after 20 minutes.
- **Artist pictures from album covers:** artists without a photo show their album covers (2x2 mosaic with four or more, else one cover) before the generated portrait. TheAudioDB is a second source of artist photos; covers and photos appear live as they arrive.
- **Online art status** in Settings > Library: found / not found / pending counts for artists and albums, a switch, and Retry missing photos.
- Installer: `/NOCLOSE` switch; exit code `7` when a running WavWiz could not be closed.

### Changed

- The Devices header mirrors the Library header (Expand and the arrow on the outer edge, Esc hint, accent-colored title). One rule for both panels: the arrow while expanded returns to the normal layout first, then collapses.
- Menu > Devices > Devices & zones always opens the expanded Devices view on the desktop (the phone keeps its page).
- The status bar no longer repeats "Connected" (the top-right indicator stays); it shows "Reconnecting…" only when the connection drops.
- Online art: lookups are never dropped (unbounded queue), "not found" is retried after 7 days instead of never, and network errors back off from 1 hour to 1 day. The 0.2.1 "not found" marks are cleared once so everything is tried again.
- The Pepecoin logo in the Themes menu is about 20% smaller (same unedited brand-kit file).

### Fixed

- Installing over a running WavWiz no longer fails: the installer stops the service, asks the Player to exit (then forces it after a timeout), retries locked files, shows "Closing WavWiz…", and starts the service and Player again afterwards. Silent installs do the same and return non-zero only when WavWiz truly cannot be closed.
- Starting the WavWiz Player from the Start menu or a shortcut opens its window (only the sign-in auto-start stays in the tray); a second start brings the running window to the front.
- The EQ Auto pre-gain badge no longer overlaps the Loudness switch in the LED look.

## [0.2.1] - 2026-10-09 (beta)

### Added

- **Library makeover:** big tiles on every tab of the Expanded library, the year under each album, hover lift with a round Play and a heart, and a new album page (header tinted with the cover's color, Play, Shuffle, heart, track list).
- **Online covers and artist photos:** when a song has no embedded picture and no folder.jpg/cover.jpg, the server looks the album up on MusicBrainz and the Cover Art Archive; artist photos come from MusicBrainz and Wikidata/Wikimedia Commons. Lookups run in the background, one at a time, and are cached in the WavWiz data folder. Turn them off with `"onlineArt": false` in server.json or the `library.onlineArt` setting.
- **Generated covers and portraits:** albums without any picture get a unique cover in the theme colors (initials, wave pattern, note glyph); artists without a photo get a round generated portrait.
- **Zones sidebar** in Expanded Devices (pick a zone to filter the cards, edit it in place), **Mute all** on the master volume strip.
- **Device card settings** (••• button): Calibrate, Test sound, exact delay, Sound / EQ, delay history, connection, Rename, Set as reference, Forget.
- **Sound (EQ) dialog redesign** with three looks (LED bars, Studio faders, Spectrum curve) over the same 10-band EQ; **EQ style** on Settings > Appearance.
- **Settings > Appearance** as one page (Theme, Visualizer, Now Playing style with a live preview, EQ style, Display size); **Settings > Library > Library view** card.
- **Highlight**, a third theme color for small accents; Custom colors has five pickers.

### Changed

- Menus: File, Library, Playback, Devices, Help (View removed). Browse library always opens the expanded Library. Radio finder is a tab in Internet radio; the Status card moved to Help > Diagnostics.
- Devices panel: collapse arrow + Expand button instead of the three-size toggle.
- Now Playing panel: no ••• menu, Stop or status chips; an EQ button; the Classic heart matches the other controls. The visualizer panel has no title or look name.
- Theme order: Midnight Neon, Pepecoin, Ember, Arctic, Violet Pulse, Monochrome, Daylight, Nebula, Blue Steel, Lime Circuit, then Custom colors.
- The Pepecoin note uses the official onDark logo with wordmark from the brand kit, unedited.

### Removed

- The device Details pop-up (everything moved to the card's settings or the zones sidebar).

### Fixed

- The Library filter box lost focus after every keystroke.
- Menus now switch on hover while one is open, like Windows.
- The silent installer returned exit code 0 even when a setup step failed.

## [0.2.0] - 2026-10-08 (beta)

### Added

- **Every browser is a speaker:** any desktop, phone or tablet browser that opens WavWiz joins as a speaker by itself, with a readable name (for example "Chrome on Windows"). The separate "This phone as a device" page is gone.
- **Safe start for slower browsers:** the visualizer starts after the page is ready, a stall watchdog switches to a lighter mode if the page freezes, and `?lite` opens the light layout directly.
- **Getting started:** one short guide on first run and from Help > Getting started (speakers, test sound, next steps).
- **Sign in as admin / Leave admin mode** (File menu): unlock admin settings in place without signing out or pairing again; an Admin chip shows while it is on. Admin-only items are read-only for everyone else, never hidden.
- **Master volume** at the top of Devices, and a Mute button on every speaker.
- **Outputs:** each PC speaker shows its audio output, can switch it, and keeps its delay (0–1000 ms) per output.
- **Set as reference:** pick a house reference speaker once; calibration uses it by default.
- **Four Now Playing styles:** Classic (default), Center, Stack and Horizon, each with Panel effects sliders (50% default).
- **Ten theme presets**, including Blue Steel, an all-green Pepecoin, Nebula and Lime Circuit; custom themes with more color pickers.
- **Library:** sorting with a flip button and a letter strip on every tab, favorites (hearts) with a Favorites tab, a cover grid, and the big Expanded library view.
- **Spectrum visualizer** (smooth rounded bars in the theme colors with a glossy reflection), every effect 0–100% with a 50% default.
- **What's new** pop-up, shown once after an update.
- Transparent square app icons; silent-install switches, exit codes and upgrade behavior documented in [docs/INSTALLER.md](docs/INSTALLER.md).

### Changed

- The volume and Mute on the Now Playing panel control only the device you are using; the header chips only show status.
- Regular users can set the delay and output of their own device; house-wide settings stay with the administrator.
- **Calibration** pauses the music and resumes it afterwards, re-syncs the clock before every recording, and waits for you to walk to the next speaker, with a Wi-Fi meter.
- The About box and privacy note now say plainly which features reach the internet (internet radio, tag and cover lookups, Spotify Connect).
- MusicBrainz lookups identify themselves with the current WavWiz version.

### Removed

- The Terrain visualizer (a saved Terrain choice switches to Spectrum).

## [0.1.3] - 2026-10-07 (first public beta)

### Added

- **Receiver health and one-click recovery:** Diagnostics shows buffered milliseconds, underruns, and orphaned receiver sessions, with **Restart AirPlay** and **Clear orphans** buttons.
- **Network / bind helper** (Settings → Network → Home network): shows whether Windows treats the network as Private or Public, re-detects the PC's address, switches WavWiz to it, and explains in plain English what to fix.
- **NAS library logons:** save a user name and password for password-protected network shares (for example `\\NAS\Music`). The password is encrypted by Windows (DPAPI) for the WavWiz service and never shown again.
- **Volume leveling (ReplayGain / R128):** evens out loudness between songs using the tags in your files; **Automatic** by default; never clips; untagged songs play unchanged.
- **Gapless album playback** (including encoder-delay trimming for MP3/AAC files that carry it).
- **Graphic EQ visualizer** (classic graphic-equalizer bars, GPU-rendered, theme colors). It replaces Lightning, so there are still eight looks.
- **Visualizer Quality setting:** Auto / Low / High / Ultra. Auto keeps phones light and gives desktop GPUs full resolution, more particles, and longer trails.
- **GPU particles** (instanced) for Particle burst and Neon tunnel, scaled to the Quality setting.
- **Post-processing:** soft bloom, light streaks, subtle color fringing on big hits, and depth blur on Terrain and Ring. Each effect has its own 0–100% control and can be turned off.

### Changed

- Every visualizer setting, including each look's own effects, now runs **0–100% with a 50% default**. The default look has a bit more energy than 0.1.2. Saved settings from 0.1.2 are migrated to the new scale.
- Visualizers use **WebGL 2** (with half-float render targets for smoother gradients and real bloom) and fall back to WebGL 1 automatically on older devices.
- **VU meters reworked** and moved to the GPU: one bouncier needle per meter with a subtle glass reflection, and a level bar with bigger hits and deeper lows.
- Terrain rendering reworked.

### Removed

- Lightning visualizer (replaced by Graphic EQ).

## [0.1.2] - 2026-10-06

### Added

- AirPlay level control: up/down arrows, 0 dB default (base), +6 dB max (after phone volume)
- Spotify Connect level control: same arrow pattern, 0 dB default, +6 dB max
- Pepecoin theme (brand greens / earth tones from the public Pepecoin brand kit; not affiliated with Pepecoin or artists)
- Pepecoin community visualizer (calm default; adjustable effects; no third-party character art without permission)
- Streaming source chip on Now Playing (AirPlay or Spotify Connect, with sender device name when available)

### Changed

- AirPlay live-feed buffer target increased (~1400 ms → ~1800 ms)
- Terrain visualizer redo (more terrain; solid theme-matching colors)
- Now Playing polish: transport and master volume in their own solid panel that matches Library / Devices / Playlist; the visualizer panel grows when the controls are collapsed; followed-speaker status colors; themed collapse arrow
- Playlist collapses downward; Violet Pulse theme added

### Fixed

- Admin password reset on the server PC only (no manual SQLite; library kept)

## [0.1.1] - 2026-10

### Added

- **AirPlay** receiver: always-on AirPlay 1 (RAOP) speaker **WavWiz – Whole House** (shairplay-based separate process, WavWiz mDNS; no Bonjour install). Audio feeds the sync pipeline to all zones; metadata and artwork on Now Playing; sender pause / skip / volume honored. One whole-house speaker (not per-zone).
- **Optional Spotify Connect** (Settings → Network, admin; **off by default**; requires **Spotify Premium**). Unofficial librespot-based separate process into the same sync pipeline; title / artist / artwork; WavWiz mDNS fallback if needed.
- Diagnostics rows for AirPlay and Spotify Connect.

### Changed

- Desktop bottom Playlist collapses/slides like the side panels (saved per device); Library → Playlist toggles it; phone keeps the full Playlist page.
- Visualizers: calmer easing / decay / peaks / colors; default Sensitivity 0.8; global Mood (Calm / Balanced / Energetic, default Calm).

### Notes

- AirPlay is a trademark of Apple Inc. Spotify is a trademark of Spotify AB. WavWiz is not affiliated with either. Spotify Connect support is unofficial.

## [0.0.8] - 2026-09

### Added

- Per-device delay slider **0–1000 ms** (5 ms steps) with ms box and −/+ 1 ms; live while dragging.
- Eight visualizers: Particle burst (default), Waveform river, Speaker cone, Ring, Neon tunnel, Terrain, Lightning, VU meters — each with per-look effect controls.
- Stronger visualizer reactivity (auto-gain, Sensitivity, onset drive; server feed carries stereo levels; radio/network streams drive Viz like files).

### Changed

- Devices panel collapse; desktop toggles for Devices & zones and Browse library; US English throughout.
- Now Playing layout refresh; Display size zooms the whole UI live (saved per device).
- Theme consistency for buttons and native controls.

### Fixed

- Tray “Open player…” on the server PC uses the same address as the desktop shortcut (never loopback); blank gray WebView recovery (“Try again” / open in browser).
- Visualizer card taps no longer flash white or crash (shared WebGL context, loss/restore, 2D fallback).

## Earlier betas

Summaries only; see repository history for detail.

- **0.0.7** — Phone WebSocket reliability; four WebGL visualizers; MilkDrop/butterchurn removed.
- **0.0.6** — Menu/theme wiring; Particle burst default; phone auto-join improvements.
- **0.0.5** — UI chrome; CDDA via helper; AcoustID optional; scrub of personal LAN hints from UI.
- **0.0.4** — Follow-speaker, scenes, schedules, Radio Browser, Tailscale panel, CD ripper, tag auto-fill.
- **0.0.3** — In-place upgrade support.
- **0.0.2 / 0.0.1** — Early betas (pairing, library, visualizer experiments, installer).

---

[Unreleased]: https://github.com/vdubbin74/WavWiz/compare/v0.1.3...HEAD
[0.1.3]: https://github.com/vdubbin74/WavWiz/releases/tag/v0.1.3
[0.1.2]: https://github.com/vdubbin74/WavWiz/releases
[0.1.1]: https://github.com/vdubbin74/WavWiz/releases
[0.0.8]: https://github.com/vdubbin74/WavWiz/releases
