import { h, dialog } from './util.js';
import { wordmark } from './brand.js';
import { LOGO, emblem } from './logo.js';   // 0.7.0 item 4

export const WHATS_NEW_VERSION = '0.8.4';
// 0.2.0 item 25: shown once after the update (keyed on this version per browser) so nobody thinks something broke.
// 0.3.5 J9 #14: shown as a dismissible card at the top of the main screen (no popup).
export const WHATS_NEW = [
  // 0.8.4
  ['Keep playing follows your queue', 'Similar music looks at the recent songs you queued, weighted toward the latest, so one odd song or an earlier station no longer sends it to another genre. Replacing the queue reseeds it without turning Keep playing off and on.'],
  ['Home row arrows', 'On a PC the Library Home rows have thin half-moon arrow tabs at their edges, and the rows now reach the right edge of the panel.'],
  ['MASTER VOLUME', 'On a PC the Devices master row reads MASTER VOLUME and lines up with the buttons under it.'],
  ['Phone radio', 'On a phone, Shuffle and Repeat are hidden while live radio plays, and come back for normal tracks.'],
  // 0.8.3
  ['Pick several songs', 'On a PC, Ctrl-click or Shift-click songs in the Library, an album, search results or a playlist; a plain click still plays. On a phone, choose Select in a song\'s ⋯ menu, then tap more songs. A bar at the bottom has Play next, Add to queue, Add to playlist… and Clear. Dragging one picked song drags all of them.'],
  ['Faster Add to playlist', 'The picker now has New playlist… at the top: type a name and press Enter to make it and add the songs in one step. The last playlists you used show first under Recent, then the rest; a Find box appears when the list is long.'],
  ['More Home shelves', 'Home adds On repeat, Top rated and Haven\'t heard in a while, from the play counts and ratings you already have. A shelf with nothing to show is left out. Album pages get a More by this artist shelf of the artist\'s other albums.'],
  ['Hi-res chip', 'On Local Albums and Recently added, a Hi-res chip shows only lossless albums that are 24-bit or above 48 kHz. The count follows, and it is not remembered after you leave.'],
  ['Radio and Playlists', 'Radio search also looks up stations in the directory after two characters. Playlists has Playlists and Smart chips in the header, like Local\'s Artists and Albums. Radio and Playlists use the same search field and header height as Local. In a tight Library panel, Radio\'s + Add chip stays on screen.'],
  // 0.8.2
  ['Library Home', 'The Library opens on Home: shelves for Jump back in, Recently added, Rediscover and your smart playlists, plus new album and artist pages with Play, Shuffle and Start station.'],
  ['Search everything', 'One search box finds songs, albums, artists, playlists and radio stations, grouped under a Top result. It forgives typos and ignores accents and a leading "The".'],
  ['Playlists, ratings and stats', 'Import a playlist (M3U, PLS, XSPF or CSV) with a match report, export as M3U8 or CSV, rate songs 0–5 stars, and see play counts. Smart playlists get more rules, presets and a live preview.'],
  ['Artwork polish', 'Bigger album tiles with a play button on hover, sharper covers, placeholders while a page loads, and a collage on genre and year tiles.'],
  ['Fixes', 'On a TV, the leftover Now Playing band shows the album cover big. Speaker settings stay put when you nudge Delay. Sliders glow on hover so you can see when the wheel will fine-tune them. Announce no longer loses the first words, and Direct / Bit-perfect no longer look like two live switches.'],
  // 0.8.1
  ['Stereo pair', 'Each speaker has a Channel setting (Both, Left or Right) in Devices speaker settings. Put two speakers in one zone, set one to Left and one to Right, and use Trim to even out their levels.'],
  ['Visualizers on the phone', 'On phone Now Playing, tap the album art to swap it for your visualizer, drawn in the same square. Tap again for the cover.'],
  ['Two more visualizers', 'Octave EQ is a hi-fi deck style graphic EQ with ten octave columns, peak-hold blocks and frequency labels. Phosphor scope is an oscilloscope with two glowing traces (left and right) and phosphor afterglow. Pick them in Settings > Appearance > Visualizer.'],
  ['New looks', 'The Analog needle visualizer replaces Speaker cone, Analog dials is a fourth EQ look, and Record replaces the Jacket album art. Panels and buttons get a soft lacquered look with rounded buttons.'],
  ['Calmer defaults', 'Volume leveling (ReplayGain) is now Off by default, so files play exactly as they are. A mode you already picked stays.'],
  ['Fixes', 'The playing-zone edge wave stays inside the left stripe of the card as one seamless line (no steps, no glow outside the border), now closer to the edge and more pronounced. On the phone, the Now Playing transport buttons follow the Buttons setting in Appearance (Square, Round, Soft or Ring). Announce on the phone is now tap to start, tap to stop, with a Stop button on the Talking pill, and it always lets go of the microphone. The CD ripper list no longer jumps to the top while a rip runs, the phone mini player no longer jumps, and the phone Library menu stays pinned while you scroll.'],
  // 0.8.0
  ['Linux and Raspberry Pi speakers', 'WavWiz Player now runs on Linux and on a Raspberry Pi (Pi 3/4/5, 64-bit OS). Pair it and that PC or Pi becomes a synced speaker through its jack, HDMI or a USB DAC, with volume, delay, calibration and EQ from the server. Tested on a Raspberry Pi 4 (4 GB).'],
  ['AirPlay and Spotify on Linux', 'A Linux or Raspberry Pi server can now receive AirPlay (AirPlay 1) and Spotify Connect, like a Windows server. Tested on a Raspberry Pi 4 (4 GB).'],
  ['DLNA speakers', 'Receivers, smart TVs and network speakers that accept DLNA show up in a DLNA tab under Add speaker. Add one to a zone like any other speaker. Not yet verified with real DLNA devices.'],
  ['Bit-perfect per speaker', 'Speaker settings has a Bit-perfect card: a WavWiz Player plays the file\'s own samples at its own rate (up to 192 kHz) straight to the DAC. Volume moves to the DAC or stays at 100 %, and the EQ is grayed out while it is on. Not yet verified on real DACs.'],
  ['Inputs from any PC', 'Aux in, S/PDIF in, USB audio interfaces, microphones and a PC\'s own sound now work from any PC running WavWiz Player (Windows, Linux or Raspberry Pi), not only the server PC.'],
  ['Inputs stay in sync', 'Live inputs now carry timestamps, so Wi-Fi hiccups, clock drift between PCs and short dropouts no longer pull them out of step with your other speakers.'],
  ['Advanced EQ', 'Sound / EQ has a new Advanced card: up to 16 parametric bands, room correction imported from REW or Equalizer APO, an FIR filter from a .wav or text file (its delay is matched on the other speakers), and Classic, Equal-loudness or Gentle loudness curves.'],
  ['Easier Devices on a phone', 'Zones and speakers have small grip dots, the screen edge starts a zone drag, long presses no longer select text, and dragging near the top or bottom scrolls the list.'],
  ['iPhone lock screen fixed', 'The song progress on the iPhone lock screen no longer jumps back to 0 (not yet verified on a real iPhone). Phone calibration is no longer labeled as testing.'],
  ['Jukebox: clearer messages and guest Wi-Fi', 'The Jukebox says when the library has no songs, and a guest phone that can\'t reach it is told to join the same Wi-Fi instead of loading forever. Settings > Jukebox can show your guest Wi-Fi name, and an optional join QR, on the big screen.'],
  ['Antivirus hints', 'If a WavWiz helper (AirPlay, Spotify, ffmpeg, CD rip) is missing, Diagnostics names the file and, on Windows, explains how to get it back from antivirus quarantine.'],
  // 0.7.3
  ['Direct (no processing)', 'Speaker Settings has a Direct (no processing) switch: EQ, Bass / Treble, Balance, Trim, Loudness, pre-gain and the limiter are all off for that speaker, and your settings come back when you turn it off. Volume and Delay still work.'],
  ['Bass, Treble and EQ boosts stay loud', 'Turning up Bass or Treble, or picking an EQ preset such as Bass Boost, no longer makes the whole track quiet: Auto pre-gain now takes back only part of a boost (at most 6 dB) and the limiter catches the peaks. Loudness now really adds bass and treble when the volume is low.'],
  ['Phones: secure connection made simple', 'The secure connection for phones is now set up by itself when WavWiz starts. Getting started has an optional Make your phone secure step (only needed for the phone\'s microphone: calibrating, Announce, Check with phone): scan the QR code, follow the steps for that phone, and it says Secure connection ✓ and continues by itself. The PC lists the phones that are set up.'],
  ['Check your network first', 'Getting started now starts with Check your network: if Windows has your home network set to Public (so phones and other PCs can\'t find WavWiz), it shows how to switch it to Private, with an Open network settings button on the PC. The installer\'s last page checks it too.'],
  // 0.7.2
  ['Announce to the house', 'Hold Announce in Devices on a PC (or tap it on a phone) and talk. Nothing plays while you are still talking: when you let go (or tap Send) the recording is sent, a chime plays, the music turns down 12 dB (it never pauses) and every speaker in the zone - or Everywhere - hears it, then the music fades back. Cancel throws the recording away and sends nothing. On a phone, open WavWiz from its https:// address so the browser allows the microphone. The chime can be turned off in Settings > Playback.'],
  ['Volume mixer in Devices', 'The mixer button and Alt+V now turn the Devices panel into a volume mixer: every zone and speaker in the same order, one line each with volume, mute and a chevron for Max volume and Delay. Done or Esc goes back.'],
  ['New zone edge lights', 'Settings > Appearance > Zone edge light has Heartbeat, Heartthrob and Gradient instead of Clean comet, Pulse and Dual streak. If you picked one of those, you get its new counterpart automatically.'],
  ['Line up two zones with your phone', 'In a zone\'s settings, Timing vs house now has Check with phone: stand where you hear both zones and WavWiz plays a few chirps from each, measures which one is late and suggests the value that lines them up. An administrator taps Apply; nothing else changes.'],
  ['Play your record player, TV and PC sound', 'Aux in, S/PDIF in, microphones and what the server PC is playing show up under Library > Inputs once WavWiz Player runs on the server PC. Play one in a zone or Everywhere like a radio station; Stop brings your queue back paused. Turntable mode starts when the needle drops and stops after the side ends. An administrator turns inputs on in Settings > Devices > Audio inputs.'],
  ['No crackle on boosted AirPlay and Spotify', 'A limiter now catches loud peaks after the AirPlay / Spotify Connect boost, so a song that is already loud stays clean at +6 dB. It adds no delay and is on by default (Settings > Network).'],
  // 0.7.1
  ['Add speaker', 'AirPlay and Cast are no longer separate cards on Devices. The speaker button next to New zone opens one sheet to add WavWiz players, browsers, AirPlay and Cast to a zone. Already-added devices stay hidden until you turn on Show added.'],
  // 0.7.0
  ['Google Cast speakers', 'Nest speakers, Chromecast Audio and Cast TVs or soundbars on your network show up in a Cast speakers card under AirPlay speakers. Test with a chime, add one to a zone, then use it like any speaker. Sync with other speakers is close but approximate — fine-tune it with the speaker\'s delay.'],
  // 0.6.9
  ['Easier PC pairing', 'A new PC no longer needs a code: press Connect and approve it on any phone or PC signed in as administrator (check the 4-digit code). The Player window then opens signed in, every time.'],
  ['Waits for the server', 'After a restart the WavWiz window shows "Waiting for the WavWiz server…" and keeps trying by itself until the server is up.'],
  ['Library grids', 'Three columns on PC (Local Albums too), names wrap instead of being cut off, Genres and Years are square tiles, and Remote gets the A–Z rail.'],
  ['Arrange zone cards', 'Drag zone cards on Devices (Jukebox, Unassigned and AirPlay too) - the order is saved for every device.'],
  ['Sliders and EQ', 'Flat or Gradient now applies to every slider; Studio EQ faders are solid.'],
  ['Expanded Library player', 'The player beside the expanded Library is the real mini player.'],
  // 0.6.8
  ['CD ripper', 'Insert a disc and the artist, album, year and track names fill in from MusicBrainz (or from the disc itself). Pick a format — FLAC, AAC, WAV or MP3 — watch live progress, and Cancel if it stalls. Your own AirPlay outputs are hidden from the Find list.'],
  ['MP3 rips', 'LAME is bundled with WavWiz (LGPL). Choose VBR V0 (default), VBR V2 or CBR 320 kbps; tags and cover art are written into the files.'],
  ['Keep playing icon', 'Keep playing is an infinity icon on every queue — the docked and expanded desktop Queue, every zone queue, a pinned Queue, and the phone Queue. It matches the lock button: same outline when Off, the same glow when a mode is on; tap it for the menu.'],
  ['Radio Library', 'Your saved stations come first. Search below with genre and country pickers, and Add station / Add podcast open only when you ask.'],
  // 0.6.7
  ['Phone Queue header', 'Title and zone share one row; Keep playing sits under the info line; Save, Recent, Clear and Lock are matching 44 px squares in a 2×2 grid.'],
  ['Square close buttons', 'Close × controls are square with a white X. Focus uses your theme accent ring (Sound sheet keeps its ring on open).'],
  ['Now Playing zone pill', 'The “on …” zone pill on phone Now Playing sits centered in its chip.'],
  ['Master volume thumbs', 'Master volume thumbs stay centered; the mixer sheet holds its scroll while levels refresh.'],
  ['Queue art stays put', 'Phone Queue no longer flashes album art when the same queue paints again.'],
  ['Speaker Settings header', 'Phone Speaker Settings keeps the title and actions on one unclipped row.'],
  ['Phone chrome', 'Now Playing song actions, Queue grips, Library sources and Devices/Sound sheets follow the reviewed phone layouts.'],
  ['Upgrade keeps your bind', 'An opted-in server bind address (including 0.0.0.0) is preserved across upgrades.'],
  ['Home Screen certificate', 'Add to Home Screen certificates pick up real endpoint names so the icon trust prompt matches how you reach the server.'],
  // 0.6.6
  ['Library sources at the top', 'Local, Remote, Radio and Playlists are nice tabs above search. Expanding the Library keeps them on the same lines; Remote still has a server chip in the tools row.'],
  ['Remote albums match local', 'Remote album pages use the same sized cover and header as local albums — no giant full-width art.'],
  ['Quieter remote banner', 'On a phone set as remote, the status bar looks like the ANALOG/HDMI tags — outlined and on-theme — docks flush above the bottom menu on Now, Library and Devices, and stays under the hamburger.'],
  ['Favorites from the menu', 'Right-click a song in the Library or Queue to Add or Remove Favorites (local tracks).'],
  ['Home Screen logo on iPhone', 'Add to Home Screen shows the WavWiz logo again — delete the old icon and re-add after updating.'],
  ['Devices play/pause stays live', 'The Devices Now Playing title and idle state follow play and pause without sticking.'],
  ['AirPlay list scroll', 'The Speakers list keeps its scroll place while the Add AirPlay list refreshes.'],
  ['Menu pins match the panel', 'Menubar pin icons are square and match the panel pin size.'],
  // 0.6.5
  ['Speakers stay put', 'On Devices, the Speakers list keeps its place and expands or collapses smoothly, in Roomy and standard layouts.'],
  ['Repeat is simpler', 'Click Repeat to switch between Off and All. Long-press or Alt-click for Repeat One.'],
  ['Keep playing from Navidrome', 'Similar songs from a Navidrome library now carry on into your local library, and the Keep playing chip matches the icon height.'],
  ['Menu pin icons', 'Pin icons in the menubar file menu are back to normal size and line up with the menu rows.'],
  ['Scenes and Schedules polish', 'The clock and empty-state messages sit neatly inside their cards, and Devices no longer twitches when it refreshes.'],
  ['More Devices polish', 'Profile Save lines up properly, scrollbars stay steady, and other small layout fixes.'],
  // 0.6.3
  ['Keep playing menu', 'The Keep playing control is quieter when Off, and picks from a compact menu instead of a giant list.'],
  ['Devices and Settings polish', 'Flatter speaker rows, cleaner dividers, tidier remote-library and Away (Tailscale) settings.'],
  ['Export backup Save As', 'Export backup lets you pick where the zip goes with Save As when the browser supports it.'],
  ['Queue Source column', 'The desktop queue shows where each song comes from.'],
  ['More Now Playing pins', 'Pin up to eight shortcuts on Now Playing (was five).'],
  ['Settings dropdowns', 'Themed Settings menus (like Volume leveling) open and save again.'],
  ['Skip never crossfades', 'Skipping a song is always a hard cut; natural end can still crossfade.'],
  ['Phone polish', 'EQ switches line up with their labels; Queue titles get their width back (drag or long-press to reorder); speaker and Sound/EQ sheets scroll to the bottom.'],
  // 0.6.2
  ['Keep playing', 'When the queue runs out, WavWiz keeps going from a playlist, similar music, a radio station or a smart playlist.'],
  ['Undo and Recent queues', 'Undo after Clear or Play now, and bring back an earlier queue from Recent queues.'],
  ['Smart playlists', 'Lists that fill themselves from rules like genre, year, artist or recently added.'],
  ['Play history and Last.fm', 'WavWiz remembers what each zone played. Optional Last.fm scrobbling, off unless you turn it on.'],
  ['AirPlay only with a live speaker', 'Phone casting (AirPlay and Spotify) and Everywhere on AirPlay only show while a speaker is live.'],
  // 0.6.1 (only what shipped)
  ['Remote libraries in the Library menu', 'Each Navidrome / Subsonic server you add gets its own tab at the top of the Library, named by its label.'],
  ['Drag remote music to the queue', 'Drag remote albums and songs onto the queue. They mix with your local songs in one list.'],
  ['See where each song comes from', 'Queue rows show a small pill: Local, the remote server\'s name, or Radio.'],
  ['What\'s new is up to date', 'About and What\'s new now describe this release.'],
  // 0.6.0 (only what shipped)
  ['Remote libraries', 'Play from Navidrome and other Subsonic-compatible servers. Add one in Settings > Library > Remote libraries.'],
  ['Home Assistant', 'Control WavWiz from Home Assistant.'],
  ['Linux / Docker server', 'Run the WavWiz server on Linux (amd64) with the Docker Hub image.'],
  ['AirPlay speakers in zones', 'AirPlay outputs show up as Speakers you can add to a zone.'],
  ['Cleaner uninstall', 'Uninstall removes WavWiz from Programs, the Start Menu and Program Files.'],
  ['Library tiles and a tidier Tools menu', 'Artists, Genres, Years and Remote can show as tiles, and the ⋯ Tools menu holds only the tools.'],
  // 0.5.0 (only what shipped)
  ['Mix-and-match Now Playing', 'Settings > Appearance > Now Playing: pick a Track bar, Buttons, Album art (Square · Disc · Tape · Jacket) and Color intensity (Subtle · Spicy · Max). Mini players follow the same mix.'],
  ['Phone remote + Now Playing', 'Use as remote keeps the phone silent and in control. Phone Now Playing gets bigger hero art, cover bloom, cleaner Up next, and no dead overlay controls.'],
  ['Premium Tape & Jacket art', 'Cassette is a matte Tape shell with moving tape; Sleeve is a paper Jacket with grooved vinyl that slides out with the song.'],
  ['Premium Library, EQ & rails', 'Softer Library tiles and pill tabs, studio-style EQ with a live response curve, and Library/Devices rails that match the soft Devices tab chrome.'],
  ['AirPlay speakers as outputs', 'Join AirPlay speakers to a zone like any player (play, pause, seek, volume, delay). AirPlay 2 is experimental and off by default under Settings > Network.'],
  ['Settings cleaned up', 'Nine sections (Access folded into Network; admin password under General). File → Settings still opens Settings, with a flyout of every section.'],
  // 0.4.9 (only what shipped)
  ['Streaming quality', 'Settings > Playback > Streaming quality: Studio (24-bit / 48 kHz) or Studio Max (24-bit / 96 kHz). Players that can\'t play 96 kHz still get 48 kHz.'],
  ['Jukebox zone', 'The Jukebox shows in Devices, has its own default speakers in Settings > Jukebox, and lets you pick speakers when you start it. From the kiosk you can switch to the app and come back with "Return to Jukebox".'],
  ['Phone remote', 'On the phone, Now Playing is a full-screen remote with a simpler menu.'],
  ['Devices in your order', 'Active zones come first in an order you set, with a Move menu and compact rows for offline or empty zones.'],
  ['Smoother layout', 'Nothing jumps when panels slide, expand or collapse, the mixer sliders line up, and the mini player is no longer cut off.'],
  // 0.4.8 (only what shipped)
  ['Queue picker', 'Pick which zone\'s queue you see from the zone picker at the top of the Queue. A zone that is playing or paused says so ("· playing", "· paused").'],
  ['Volume mixer', 'The Devices panel turns into a volume mixer: every zone and speaker in the same order, one line per speaker with its volume, mute and a chevron for Delay and Max volume. Open it with the mixer button in the player bar or Alt+V; Done or Esc goes back.'],
  ['Scrolling song titles', 'Long titles and artists scroll so you can read them, everywhere, including the phone and the mini player.'],
  ['Live now playing', 'Zone and speaker cards show the current song right away.'],
  ['Tidier layout', 'A player bar for the full-screen Queue, Roomy uses the Classic Devices bar, a full-height expanded Devices with no player in the way, a vertical Devices count, a smaller Delay box, a + button in Devices, a mini player that fits at 200%, and full-screen sound settings on the phone.'],
  // 0.4.7 (only what shipped)
  ['Library tabs always show', 'The Library tabs show on the first start too, and the selected tab is easy to read in every theme.'],
  ['Devices full height again', 'With the Queue full screen, the Devices column runs all the way down again and the player bar stays beside it.'],
  // 0.4.6 (only what shipped)
  ['Drag zones to reorder them', 'Grab a zone by its name or its box title and drop it above or below another zone. The order is saved on this device. A plain click still opens the zone.'],
  ['Roomy stays Roomy', 'The Roomy layout now holds when you expand the Library or the Queue, and Now Playing stays a full-width bar at the bottom.'],
  ['Library tabs fit', 'The Library tabs stay on one line. Tabs that don\'t fit are under the "⋯" button.'],
  // 0.4.5 (only what shipped)
  ['Drag from the Library, everywhere', 'Drag songs, albums, artists, genres or folders onto any queue with a mouse, touch or a pen, also in the WavWiz Player window. Draggable rows show a grab hand.'],
  // 0.4.4 (only what shipped)
  ['Album art fixed', 'One album\'s cover no longer spreads across the library. Songs with missing tags show their real artist, and Settings has a "Rebuild album art" button.'],
  ['Mute and unmute any speaker', 'Every speaker row, the speaker page and the phone view have a mute toggle next to the volume, and tapping a MUTED tag unmutes it.'],
  ['Smoother Devices', 'Drag feedback in the Devices tree, click a zone title to control it, status tags jump to their setting, and the speaker page no longer jumps while you scroll.'],
  ['Queue and schedule fixes', 'Drop songs on the collapsed Queue strip, copy a queue to another zone, cleaner schedule rows and full-width volume sliders.'],
  // 0.4.3 (only what shipped)
  ['Visualizer and EQ meters are back', 'Since 0.4.1 every zone plays in its own group, and only the main group fed the visualizer, so it and the EQ meters stayed flat. Every zone now feeds them, and they follow the zone you control.'],
  ['EQ on phones and browsers', 'A phone, browser or TV used as a speaker now plays its EQ: saved presets, live previews, bass/treble, balance and trim, the same as the PC Player.'],
  ['Cleaner Devices panel', 'Sentence-case zone boxes with a speaker count, Link / Split under the ON switch, one MASTER row and a paused-at-start zone shown as idle.'],
  ['Speaker page and EQ fixes', 'EQ labels never overlap, exactly one preset is lit, the Home EQ adjusts the Controlling zone\'s speaker, and the speaker page shows its output and calibration.'],
  // 0.4.2 (only what shipped)
  ['Zones hold their own speakers', 'Each speaker belongs to exactly one zone, nested under it. Drag a speaker onto a zone, use "Move to zone", or right-click it. New speakers wait in an Unassigned group until you add them.'],
  ['One queue box per zone', 'Every zone is a "Queue: <Zone>" box with one now-playing line, one volume slider and mute. Linked zones share a single accent box marked IN SYNC, and followers say "Queue from <Leader>".'],
  ['Devices at a glance', 'A tree on the right, a detail pane in the middle (the Controlling zone by default) and Scenes & Schedules on the left. Speaker settings are one full page: Max volume, EQ with presets, delay and Calibrate.'],
  ['Right-click menus everywhere', 'Zones, speakers and Unassigned speakers have menus with icons, submenus (Link to, Move to zone) and keyboard control; long-press on the phone.'],
  ['Eight EQ presets', 'The list is trimmed to eight built-ins; presets you already use stay as your own. The EQ is never locked, and Save as preset is one click.'],
  ['Scenes remember zones', 'A scene saves your zone layout and links. Schedules and alarms target zones.'],
  // 0.4.1 (only what shipped)
  ['Smaller zones win', 'Play in a smaller zone and only its speakers play it; they are greyed on larger zones ("playing in Kitchen"), and come back when it stops. A zone card shows "2 of 6 playing here".'],
  ['Cleaner zone and speaker cards', 'A grip gutter on the left, a link icon instead of "LINKED WITH", and one shared now-playing box for linked zones. Drag a zone to reorder it, or drop it on the middle of another zone to link them. Right-click (or long-press) a card for its menu.'],
  ['Queue for any zone', 'The Queue panel has a zone picker, and "Send this queue to another zone" copies or moves it.'],
  ['Zone selector on the master panel', 'The same zone selector now sits next to the master volume, and in the mini and compact players.'],
  ['Mini player', 'Volume, transparency (with a label), smaller close button, and keyboard shortcuts: Space, N, P, Up, Down, M, Esc.'],
  ['Quicker calibration', 'Calibration takes one test per speaker by default (Thorough is still there), and a new speaker gets a one-tap "Calibrate this speaker".'],
  ['iPhone', 'An Add to Home Screen guide with pictures, and a note that the name, calibration and mic settings are remembered on this phone.'],
  ['Fixes', 'A deleted zone no longer leaves a stale group, an unknown zone falls back to the house, and repeated messages no longer pile up.'],
  // 0.4.0 (only what shipped)
  ['Zones that play their own music', 'Each zone can play its own music, or be linked with others. Pick a zone with the chip above the player; link, split off or link all from the Devices tab. Zones start linked, like before.'],
  ['Jukebox zone', 'The Jukebox has its own zone and its own speaker picker, separate from the other zones.'],
  ['Alarms and sleep timer per zone', 'An alarm or the sleep timer can target one zone, the Jukebox or every zone.'],
  ['AirPlay and Spotify Connect per zone', 'In a zone\'s settings, switch on Phone casting: the zone shows as "WavWiz – <zone>" on phones (AirPlay and Spotify Connect), and what a phone sends plays in that zone only. Off by default.'],
  ['Calibration', 'Calibrating a speaker pauses only its own zone; other zones keep playing.'],
  ['Lighter on the server', 'An idle zone uses no decoder or timer, and linked zones share one decode.'],
  // 0.3.9 (only what shipped)
  ['Devices, expanded', 'A "Now playing in each zone" strip, bordered Scenes, Zones and Speakers columns, a two-wide speaker card grid with the output device, zone and delay, large zone cards, and a roomy full-width master volume row. Click anywhere on a speaker or zone card to open it; the arrow is gone.'],
  ['Pins and resizing', 'The pins never overlap the transport or volume on a small or scaled window, and resizing the window no longer leaves the center blank.'],
  ['Mini player volume', 'A big themed volume bar with the percentage, the same as in the Devices tab, plus the mute button next to the transport.'],
  ['Tidier edges', 'The mini player under the Queue uses the standard panel border.'],
  // 0.3.8 (only what shipped)
  ['Keyboard shortcuts', 'Space plays or pauses, Ctrl+Right / Left is next / previous, M mutes, Alt+M shows or hides the mini player, Alt+H goes Home, Alt+E opens Sound / EQ, Alt+Q the Queue and Ctrl+, Settings. Hints show in the menus; Help > Keyboard shortcuts lists them. They stay quiet while you type or a window is open.'],
  ['Media keys', 'Play / Pause, Next, Previous, Mute and Volume up / down work from the keyboard even while WavWiz is minimized (Player), with a small on-screen volume indicator.'],
  ['Pins in one click', 'Up to five shortcuts next to Home. A pin icon on the Library, Queue and Devices title bars pins or unpins in one click. In the mini player window one click opens the target in the main window.'],
  ['Devices', 'Drag device and zone cards to reorder them. The Devices column has All off, All on and a master volume in the standard and the expanded view, and cards show what is playing when there are few devices.'],
  ['Cleaner layouts', 'The collapsed Devices bar is a full-height slim bar with the mini player button inside it, also while the Library is open. The mini player floats over the full-screen visualizer from a softly glowing button.'],
  ['One field style, themed locks', 'Every text field, search box and select shares one look in all themes, and every padlock follows the theme color. One padlock in the EQ title bar and one in Speaker Settings.'],
  // 0.3.7 (only what shipped)
  ['Calibration you can trust', 'Louder test sound with a Test volume slider, a mic level check before each measurement with advice (move the mic closer or raise the test volume), a silent speaker is retried and named, confidence is always 0-100%, and your music only resumes when you say so.'],
  ['Shortcuts and Home', 'Pin up to three shortcuts next to Home on the Now Playing bar and the mini player. Home brings you back to the default screen. Right-click a panel title or menu item to pin it.'],
  ['One Sound / EQ', 'Every EQ button opens the single center EQ, with all sound settings and purpose-based presets right under it and one padlock.'],
  ['Queue', 'Drag to reorder in every view including the phone. Lock the queue to lock sorting too. The sorted column is highlighted with a Sorted by chip, and the queue is restored after an unexpected exit.'],
  ['Pair with a QR code', 'Pair a Player shows a QR code and the server address. The phone page has Add to Home Screen steps for iPhone and Android.'],
  // 0.3.6 (only what shipped)
  ['Speaker settings', 'Open a speaker and its settings fill a fixed column on the right: volume, max volume, delay, balance, bass, treble, EQ and output. Save the whole set as a speaker profile and pick a profile per speaker in a scene.'],
  ['Playlist columns', 'Pick the columns, drag them into any order, resize them, click a heading to sort, and lock the layout.'],
  ['Menus that open things', 'Hover a menu item to see its choices. File > New makes a zone, scene, alarm or schedule (Ctrl+Shift+Z / S / A / H). Help > Keyboard shortcuts lists every shortcut (Space, Ctrl+Right / Left, M, Alt+M, Alt+H, Alt+E, Alt+Q, Ctrl+,). File > Run starts a scene or an alarm now. The Queue menu opens the playlist.'],
  ['Back up and restore', 'File > Back up now, Restore backup and Undo restore. Your settings, scenes and profiles come back in one step.'],
  ['Mini player in the Library', 'With the Library expanded, a full mini player sits at the bottom right under Devices. With Devices collapsed its rail shows the cover and progress, and pointing at it opens the full mini player.'],
  ['Look and feel', 'Thin chevrons, accent-edge rails, one smooth slide everywhere, themed VU meters, and LED bars for the EQ view with each band at its real frequency.'],
  // 0.3.5 (only what shipped)
  ['Devices, side by side', 'Expanded Devices shows Scenes & Schedules, Zones and Speakers, with Speakers on the right where they always are. Open a speaker card to change its output, max volume, delay and EQ right there.'],
  ['Scenes, schedules and alarms in place', 'Create and edit them right in the Scenes & Schedules column. The Devices menu opens it.'],
  ['Clearer device cards', 'Each speaker and zone card shows its name with an OFF | ON switch, one row of tags, and the volume bar with mute. A capped bar shows its limit and never slides past it.'],
  ['Library tabs', 'Playlists and Radio are tabs in the Library. CD ripper, Tag & cover fix and Tidy up library are tabs in the expanded Library. The playlist stays on the right while the Library is expanded, so you can drop songs exactly where you want.'],
  ['Jukebox', 'Jukebox starts with an empty playlist and puts yours back when it stops. Guests see how many plays they have left. The big screen fills any TV, and the tray menu can start and stop it.'],
  ['Fewer popups', 'Sleep timer is a button in Now Playing, and many small windows became inline. Every remaining window has the same width.'],
  // 0.3.4 (only what shipped)
  ['Install on your phone', 'Add WavWiz to your home screen (Share > Add to Home Screen on iPhone): it opens full screen with the WavWiz icon. Over https it also loads faster and always picks up a new version.'],
  ['Jukebox styles', 'Modern and Retro CD now look the way they should, and the style you pick is the one guests and the big screen get. Settings > Jukebox shows a preview of each style.'],
  ['Jukebox search and adding', 'Guest search keeps your typing (whole words, not one letter at a time), and adding a song or a whole album works.'],
  ['Volume sliders', 'Gradient is back to the two-color blend of your theme. Flat stays.'],
  ['Devices', 'Expanded Devices and Library no longer slide under the Now Playing bar, the speaker switches line up in their own column, and output names show again.'],
  ['Fixes', 'Playlist numbers from 10 up are no longer cut off. Scenes & Schedules headings match Zones and Speakers.'],
  // 0.3.3 (only what shipped)
  ['Jukebox starts again', 'Playback > Start Jukebox… works again: the Start and Stop buttons were blank and did nothing in 0.3.2.'],
  ['New Settings look', 'Settings is a clean list per section in your theme colors, and never wider than the center panel.'],
  ['Devices', 'The Devices panel is slimmer, so more speakers fit. Expanded shows Zones, Speakers (one line each, with the output name) and Scenes & Schedules side by side. Speakers that are not in a zone get + Add to zone.'],
  ['Volume slider style', 'Settings > Appearance > Theme (under Display size): Gradient (from your theme colors, the default) or Flat.'],
  ['Playlist drag and drop', 'Drag songs to reorder them (Ctrl / Shift to pick several, Ctrl+Z undoes), or drag songs, albums and folders from the Library to the spot you want.'],
  ['Now Playing and the Playlist', 'Expanding the Playlist slides Now Playing up with it. The Now Playing picker shows each style full width and to scale.'],
  ['Mini player', 'A mute button, a window transparency control (solid again when you point at it) and text that fits.'],
  ['Fixes', 'The Spectrum glow slider no longer sticks while you drag it.'],
  // 0.3.2 (only what shipped)
  ['Album art fixed', 'Covers show correctly again instead of scrambled or missing tiles. Old cached covers are cleared once after the update.'],
  ['Zones as cards', 'Zones now look like device cards, with their members, one volume bar and a mute button. Moving a zone keeps each speaker\'s offset. A muted zone shows an amber icon.'],
  ['Expanded Devices', 'Three columns of device cards, then Zones and Scenes & Schedules in the fourth column, all cards the same width.'],
  ['Playlist', 'The playlist sits under Now Playing at the center width. ˄ expands it upward, ˅ folds it back.'],
  ['Settings', 'Settings and other windows match the center panel width. Library and Network use two columns of cards with (i) help.'],
  ['Now Playing styles', 'The picker shows each style at its real size, two per row.'],
  ['Mini player', 'A small movable window with only the playback controls: cover, title, seek, previous / play / next, mute and volume. Pin it to keep it on top. Devices > Mini player, or the tray menu on a Player PC.'],
  ['Fixes', 'No more echo when the phone or PC is used as a speaker and toggled quickly. The window no longer goes black after snapping. The Library rail mirrors the Devices rail.'],
  // 0.3.1 fix pass (only what shipped)
  ['Guided calibration', 'Before each speaker: Step X of N, where to stand, then Ready (with an optional 5 s countdown). Skip keeps a speaker as it is; Retry measures just that speaker again. On the PC mic and the phone.'],
  ['Bluetooth speakers', 'Bluetooth outputs are tagged in Devices. When one reconnects, a hint offers Recalibrate. A wired speaker makes the best reference.'],
  ['Cleaner overlay controls', 'The center panel has one small icon group: Lock EQ, EQ/Visualizer, Looks and Full screen. Looks holds glow, intensity, speed, button transparency and overlay opacity. Lock EQ is always clickable.'],
  ['Settings that fit', 'A fixed-size Settings window on PC with no stray scroll bars, Reset this section beside the sub-tabs, live preview grids for themes, the visualizer, EQ and Now Playing styles, and Small, Default and Large display sizes.'],
  ['Devices panel fixes', 'Expand and Collapse use standard icons and labels, the folded rail lines up, master volume matches the device bars, Mute all has its own line, and a compact Scenes & Schedules section shows what runs next.'],
  ['Fixes', 'The EQ fits iPhone screens without scroll bars, artist pictures are no longer striped (bad pictures show initials instead), and the delay slider no longer sticks; the mouse wheel fine-tunes it by 1 ms (Shift: 10 ms).'],
  // 0.3.0
  ['Jukebox mode (beta)', 'Playback > Start Jukebox… turns a PC into a locked party screen. Guests scan the QR code and add songs from their phone, no app or sign-in. Only the host PIN gets out.'],
  ['Alarms (beta), sleep timer, crossfade', 'Scenes & Schedules is one window. Wake up to a playlist with a fade-in, snooze or skip the next alarm, fall asleep with a timer, and crossfade songs (Settings > Playback, off by default).'],
  ['EQ in the middle', 'Now Playing shows the live EQ by default. The toggle next to Looks switches to the visualizer, remembered on this device.'],
  ['Backup and restore', 'Settings > General > Backup saves your settings, playlists, scenes, alarms, EQ presets and device names in one file, with a preview before restoring.'],
  ['Easier Settings', 'Search in the header, Saved ✓ next to each change, Reset this section, and a Calibration tab under Devices.'],
  ['Tidier panels', 'Library and Devices fold to a slim rail or expand, with one arrow and one Expand button each. Keys: [ and ], Shift to expand, Esc to return.'],
  ['Steadier sliders', 'Sliders no longer jump back while you drag, and the mouse wheel fine-tunes every slider (Shift for bigger steps).'],
  ['iPhone mic page', 'The calibration mic page asks for the microphone straight from the Allow microphone tap and explains how to allow it if it was blocked. Works on iPhone and Android.'],   // 0.8.0 t2278u: no longer "in testing"
  // 0.2.5 (kept below the 0.3.0 items)
  ['Calibrate with your PC’s mic', 'Calibrate speakers now starts with the microphone on a WavWiz Player PC: a USB or headset mic, or the built-in one. Pick it, check the level, press Start. Bluetooth mics work too, with a warning: they add their own delay.'],
  ['iPhone calibration fixed', 'Scanning the calibration QR code opens a mic-only page that never plays music, so the iPhone asks for the microphone and measures. It stopped with an "AudioSession" error before.'],
  ['Phone: speaker or mic', 'A phone asks once whether to play music or be a calibration mic. Change it in Devices > Phone role. While a phone is the mic, Devices shows it at the top with Stop using as mic.'],
  ['Cleaner device cards', 'Tags next to the name, one status line, Mute on the right, and one Settings button with Output, Delay with Calibrate, Test sound, Sound / EQ and More.'],
  ['Wider Settings', 'Appearance sections are tabs under the main tabs, so previews use the full width. Settings grows to about 1200 px on large screens.'],
  ['Phone set-up page fixed', 'The phone set-up page works again when WavWiz sends other devices to the secure (HTTPS) address: the logo shows, the steps for your phone appear and Check my phone works.'],
  ['QR code goes straight to calibration', 'Scanning the Calibrate speakers QR code now takes your phone straight on to calibration, with a Continue to secure calibration button right on the page.'],
  ['Install steps when needed', 'If your phone does not trust WavWiz yet, the set-up page shows the download button and the install steps for your phone right away.'],
  ['Song title on phones', 'On a phone, Now Playing shows the song title and artist again, in every control panel style.'],
  ['Certificate says WavWiz', 'The security certificate and the phone profile are now named WavWiz everywhere. If your server still had an older certificate, it gets a new one: install and trust it on each phone once (open the set-up page from the QR code in Settings > Devices > Phone & HTTPS).'],
];

const CREDITS = [
  ['FFmpeg (libavcodec, libavformat, libavfilter, libswresample, libswscale)', 'LGPL 2.1+ / 3', 'Decoding of music files and radio streams, cover thumbnails, and encoding ripped CD audio to FLAC, AAC and MP3. This product uses libraries from the FFmpeg project under the LGPL; no GPL or non-free parts (libcdio demuxer not enabled).', 'https://ffmpeg.org'],
  ['LAME (libmp3lame)', 'LGPL 2.0+', 'MP3 encoding for the CD ripper. Official 3.100 source from https://lame.sourceforge.io/ ; bundled as a replaceable shared library next to FFmpeg.', 'https://lame.sourceforge.io/'],
  ['libcdio / libcdio-paranoia (wavwiz-cdda helper)', 'LGPL 2.1+', 'Reading audio CDs (CDDA). Shipped as a separate helper (not inside FFmpeg — FFmpeg\'s libcdio demuxer is GPL-gated and is not enabled)', 'https://www.gnu.org/software/libcdio/'],
  ['Chromaprint (fpcalc)', 'LGPL 2.1+', 'Audio fingerprints for AcoustID tag lookup (optional; needs an AcoustID API key)', 'https://acoustid.org/chromaprint'],
  ['TagLib# (TagLibSharp)', 'LGPL 2.1', 'Reading song tags and embedded covers', 'https://github.com/mono/taglib-sharp'],
  ['NAudio', 'MIT', 'Audio output on Windows (WASAPI)', 'https://github.com/naudio/NAudio'],
  ['Microsoft Edge WebView2', 'Microsoft BSD-style license', 'Shows this page inside WavWiz Player', 'https://developer.microsoft.com/microsoft-edge/webview2/'],
  ['QRCoder', 'MIT', 'QR codes for phone set-up', 'https://github.com/codebude/QRCoder'],
  ['SQLite (Microsoft.Data.Sqlite)', 'Public domain / MIT', 'The library and settings database', 'https://www.sqlite.org'],
  ['.NET and ASP.NET Core', 'MIT', 'The runtime of the server and the player', 'https://dotnet.microsoft.com'],
  ['Nunito', 'SIL Open Font License 1.1', 'Letter shapes used in earlier wordmark experiments; not used in 0.6.0 UI', 'https://fonts.google.com/specimen/Nunito'],
  ['shairplay (wavwiz-airplay)', 'LGPL 2.1+ (ALAC decoder MIT, crypto BSD)', 'The AirPlay speaker. Runs as a separate program; source in the licenses folder', 'https://github.com/juhovh/shairplay'],
  ['librespot', 'MIT', 'Spotify Connect add-on (off by default). Runs as a separate program; unofficial, not made by Spotify', 'https://github.com/librespot-org/librespot'],
  ['Inno Setup', 'Inno Setup License', 'Builds the installer (not part of the installed app)', 'https://jrsoftware.org/isinfo.php'],
  ['Subsonic / OpenSubsonic API', 'Protocol (no code included)', 'Remote libraries: play from Navidrome and other Subsonic-compatible servers. Thanks to the Navidrome and OpenSubsonic projects.', 'https://opensubsonic.netlify.app'],
  ['Home Assistant', 'Integration via REST (no code included)', 'Control WavWiz from Home Assistant', 'https://www.home-assistant.io'],
  ['Debian FFmpeg (Docker image only)', 'GPL 2+ (Debian build)', 'Decoding in the Linux/Docker server; separate program', 'https://packages.debian.org/ffmpeg'],
];
const FILES = [['/licenses/LICENSE.txt', 'WavWiz license'], ['/licenses/THIRD-PARTY-NOTICES.txt', 'Third-party notices'], ['/licenses/FFMPEG-BUILD.txt', 'FFmpeg build configuration and source'], ['/licenses/COPYING.LGPLv2.1.txt', 'LGPL 2.1'], ['/licenses/LICENSE-shairplay.txt', 'shairplay license'], ['/licenses/LICENSE-librespot.txt', 'librespot license'], ['/licenses/COPYING.LGPLv3.txt', 'LGPL 3'], ['/licenses/PRIVACY.txt', 'Privacy note']];

export function aboutBody(S) {
  const v = S?.auth?.appVersion ?? '';
  return h('div', { class: 'about' },
    h('div', { class: 'aboutHead' }, (LOGO.about ? emblem('pf-emblem about-emblem') : h('img', { src: '/assets/logo-128.png', alt: '', width: 72, height: 72 })), h('div', null, wordmark('wordmark big'), h('div', { class: 'small dim', 'data-wwv': 'BETA {v}' }, `BETA ${v}`))),
    h('p', null, 'WavWiz plays your own music in sync on every speaker in the house: PCs with Bluetooth or wired speakers, phones, TVs and any browser. No cloud account, no analytics, no telemetry.'),
    h('div', { class: 'card' }, h('h3', null, 'Privacy'), h('ul', { class: 'small' },
      h('li', null, 'No cloud account, no analytics, no telemetry. WavWiz doesn\'t open ports to the internet; by default it only listens on your home network.'),
      h('li', null, 'WavWiz does use the internet for what you choose: internet radio (and the Radio finder), tag and cover lookups, and Spotify Connect if you switch it on.'),
      h('li', null, 'Your music files are only read, never changed. The library, passwords (stored as hashes) and settings stay in the WavWiz data folder on the server PC.'),
      h('li', null, 'Internet radio stations are contacted only when you play one. The Radio finder and tag auto-fill contact Radio Browser / MusicBrainz / Cover Art Archive / AcoustID only when you use those tools (AcoustID needs your own API key). Online covers and artist photos (MusicBrainz, Cover Art Archive, Wikidata / Wikimedia Commons, TheAudioDB) are looked up in the background unless you switch them off in Settings > Library. Phones and browsers talk to the server directly.'))),
    h('div', { class: 'card' }, h('h3', null, 'Credits'), h('p', { class: 'small dim' }, 'WavWiz is built with the open-source work of others. Thank you.'),
      h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Component', 'License', 'Used for'].map(x => h('th', null, x)))),
        h('tbody', null, CREDITS.map(([n, l, u, url]) => h('tr', null, h('td', null, h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, n)), h('td', null, l), h('td', { class: 'small' }, u)))))),
    h('div', { class: 'card' }, h('h3', null, 'Licenses and source'), h('p', { class: 'small' }, 'WavWiz itself is released under the license below. FFmpeg and TagLib# are used as separate libraries under the LGPL: you may replace them with your own build (the FFmpeg libraries are separate DLLs next to the server). The exact FFmpeg source and build configuration are listed in the FFmpeg build file.'),
      h('ul', { class: 'small' }, FILES.map(([u, t]) => h('li', null, h('a', { href: u, target: '_blank', rel: 'noopener' }, t))))),
    h('div', { class: 'row wrap' }, h('button', { class: 'btn', onclick: () => openWhatsNew() }, `What's new in ${WHATS_NEW_VERSION}`)));
}
export function openAbout(S) { return dialog('About WavWiz', aboutBody(S), [{ text: 'Close' }], { cls: 'page' }); }

/** 0.3.5 J9 #14: What's new is a dismissible card at the top of the main screen. */
export function openWhatsNew(onClose) {
  if (typeof document === 'undefined') return null;
  document.querySelector('.wncard')?.remove();
  const close = () => { card.remove(); onClose?.(); };
  const card = h('section', { class: 'wncard', role: 'region', 'aria-label': `What's new in WavWiz ${WHATS_NEW_VERSION}` },
    h('div', { class: 'wn-h' }, h('b', null, `What's new in WavWiz ${WHATS_NEW_VERSION} BETA`), h('span', { class: 'grow' }), h('button', { class: 'btn primary', type: 'button', onclick: close }, 'Got it'), h('button', { class: 'iconbtn ww-close', type: 'button', 'aria-label': 'Dismiss', onclick: close }, '✕')),
    h('ul', { class: 'wn-list' }, WHATS_NEW.slice(0, 6).map(([t, x]) => h('li', null, h('b', null, h('span', { class: 'newchip' }, 'NEW'), t), h('div', { class: 'small dim' }, x)))));
  const top = document.querySelector('.topbar'); if (top) top.after(card); else document.body.prepend(card);
  return { el: card, close };
}
export function openWhatsNewDialog(onClose) {
  return dialog(`What's new in WavWiz ${WHATS_NEW_VERSION} BETA`, h('div', { class: 'whatsnew' }, h('div', { class: 'row' }, wordmark('wordmark')), h('ul', null, WHATS_NEW.map(([t, x]) => h('li', null, h('b', null, h('span', { class: 'newchip' }, 'NEW'), t), h('div', { class: 'small dim' }, x))))),
    [{ text: 'Got it', cls: 'primary' }], { cls: 'whatsnew-dlg', onClose });
}
/** Compare dotted versions (pure). */
export const verCmp = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0 ? 1 : -1; } return 0; };
/** Shown once per device (keyed on the version in localStorage), never on the sign-in screens. */
export function maybeWhatsNew(S) {
  const key = 'wavwiz.whatsnew'; let seen = null; try { seen = localStorage.getItem(key); } catch { /* private mode */ return; }
  if (seen && verCmp(seen, WHATS_NEW_VERSION) >= 0) return;   // 0.3.5: seen this or a newer version (a downgrade does not show it again)
  openWhatsNew(); try { localStorage.setItem(key, WHATS_NEW_VERSION); } catch { /* ignore */ }
  void S;
}
