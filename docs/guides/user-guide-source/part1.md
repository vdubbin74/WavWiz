
=== basics | Getting to know WavWiz
WavWiz plays music around your home. One computer runs the **WavWiz Server**, which holds your library, queues, and settings. You control it from a phone, tablet, or computer browser, or from the WavWiz Player. You don't need a music library to start: internet radio, AirPlay, and Spotify Connect work without one.

### Three things to know

| Term | What it means | Example |
|---|---|---|
| **Device** | Anything that plays audio: a computer, phone, Raspberry Pi, AirPlay speaker, Cast device, or DLNA TV. | Living room PC |
| **Zone** | A saved group of devices, usually the ones in one room. Devices that aren't in a zone appear under **Ungrouped**. | Living room |
| **Queue** | The music playing now and the songs coming next. Every device on the same queue plays the same music together. | Main Queue |

Zones and queues are separate. Moving a device to another queue changes what it plays, not which zone it belongs to. A device plays only one queue at a time.

### Finding your way around

| Screen | Navigation |
|---|---|
| **Desktop** | The menu on the left has **Home**, **Devices**, **Library**, **Queue**, **Scenes**, and **Jukebox**. **Settings**, **Help**, and your account are at the bottom. |
| **Phone** | The bottom tabs are **Home**, **Devices**, **Library**, **Queue**, and **Settings**. Open **Scenes** from **Devices** or from the clock icon on Home. **Jukebox** and **Help** are in **Settings**. |

The playback bar stays at the bottom as you browse. On a computer, it shows the name of the queue you're controlling; select that name to switch to another queue.

### Menus and gestures

- **Right-click** a song, album, playlist, or queue on a computer to see more actions. On a phone, **touch and hold** it.
- The three-dot button (**•••**) opens options for a zone, device, or queue.
- Close a phone menu by swiping it down from the top or tapping the dimmed area outside it.
- Some changes ask for the administrator password. Everyday playback doesn't require it.

> **A note on wording:** This guide uses **Devices**, as the main screens do. A few menus still say "speaker", for example **Add speaker to Living room** and **Forget speaker…**. Where this guide names one of those controls, it uses the words shown on screen.

=== first | Play your first music
### Quick start

1. Open **Devices** and check that the device you want to hear is **Online**. If it isn't listed yet, add it first; see **Add a device** on the next page.
2. Open **Queue** and choose a queue, such as **Main Queue**. Select the device count on that queue to choose which devices play it.
3. Open **Library**. Pick an album under **Music**, or choose a station under **Radio**.
4. Start with a low volume. Select **Play** on the album, or use the play button on the album's cover.
5. Use the playback bar at the bottom to pause, skip, or change the volume.

To stop music everywhere, use **Pause all** on desktop **Home**. Use **Play all** on **Queue** to start your queues again.

[[fig:home|Home on a computer, with recently played and frequently played albums.]]

### What Home shows

Home is a collection of music shelves. Select **See all** beside a shelf to see more of it.

- **Jump back in** returns to albums you played recently.
- **On repeat** shows your most-played albums from the last 30 days.
- **Recently added**, **Favorites**, **Genres**, **Years**, and **Your playlists** give you other ways back into your music.
- **Recent radio stations** shows saved stations, with the most recently played first.
- Depending on what you've listened to and rated, Home can also show **Top rated**, **Rediscover**, **Haven't heard in a while**, and **Your smart playlists**.

On a phone, the top of Home has **Search**, a clock for **Scenes, alarms & schedules**, and a pencil that opens **Devices**.

=== devices | Devices and zones
[[fig:devices|Devices grouped into Kitchen, Living room, and Bathroom, plus one ungrouped device.]]

### Add a device

1. Turn on the device and connect it to the same home network as your WavWiz server.
2. Open **Devices** and select **Add a device**. Sign in as an administrator if asked.
3. Choose **AirPlay**, **Cast**, **DLNA**, **WavWiz Player**, or **Browser**.
4. Under **Add to**, choose a zone or **New zone…**.
5. For a network device, use **Test** to check that you picked the right one, then select **Add**.

If a device doesn't appear, select **Search again**. For a Cast device, **Not listed? Add by IP address** lets you enter its address. Devices that require a PIN for pairing aren't supported yet.

### Make and arrange zones

- Select **New zone**, give it a name, and add devices to it.
- Open a zone's **•••** menu and choose **Add speaker to** that zone to add an existing device.
- Use a device's **•••** menu and **Move to** to move it to another zone, or choose **Remove from** its current zone.
- Reorder zones with **Move up** and **Move down** in the zone menu. Select the arrow beside a zone's name to collapse or expand it.

> **Tip:** Name devices after where they sit, such as "Kitchen counter" or "Patio". Use **Rename…** in the device's menu. If you're not sure which device is which, choose **Test sound**.

=== zonemenu | Control a zone or a single device
### The zone menu

Select **•••** beside a zone for these options:

| Option | What it does |
|---|---|
| **Send all to queue** | Moves all of the zone's devices to a queue you choose. The queue name beside the zone does the same job. |
| **Hold to talk** | Makes a voice announcement in that zone. On a phone, this is called **Press to talk**. |
| **Calibrate** | Opens calibration to line up the timing of your devices. |
| **Zone settings** | Renames the zone, changes its queue, sets **Zone Lock** and **AirPlay**, or deletes the zone. |

Deleting a zone doesn't remove its devices from WavWiz. They move to **Ungrouped**.

### The device menu

Select **•••** beside a device to move it, play a **Test sound**, **Mute** it, or open **EQ & sound**, **Timing & sync**, and **Calibrate**. You can also choose **Set as reference**, **Rename…**, or **Forget speaker…**.

**Forget speaker…** removes the device from WavWiz and from every zone. To simply take a device out of a zone, use **Remove from** instead.

### Volume and locks

| Control | What it does |
|---|---|
| **Device volume** | Changes one device. Use the slider or the **−** and **+** buttons for small changes. |
| **Queue volume** | Changes all devices playing that queue together, keeping the balance between them. |
| **Volume Lock** | Set a device to the loudest level you want, then select its padlock. The device can still be turned down, but it won't go above that level. |
| **Zone Lock** | In **Zone settings**. Prevents other queues from taking the zone's devices. |
| **Queue lock** | The padlock inside an open queue. Locks the queue order and prevents removing songs or clearing the queue until you unlock it. |

> **Tip:** Use Volume Lock on a bedroom or children's room device before a party. Use Zone Lock when you want a room to keep playing its own music.

### Choose what this phone or computer does

At the top of **Devices**, **This device** (**This phone** on a phone) has two choices. **Plays audio** makes the current phone or computer a playback device. **Control only** uses it only to control other devices.

=== queues | Queues: choose what plays where
Each queue plays independently. For example, the Living room can play an album while the Kitchen plays radio.

[[fig:queues|Three queues, each with its own music, devices, and volume.]]

### Create a queue

1. Open **Queue** and select **New queue**.
2. Type a name and select **Create**.
3. Select the new queue's device count to open its device list.
4. Choose **Everywhere**, choose a zone, or open **Add speakers** and check individual devices.
5. Add music from the Library.

### Move devices between queues

Adding a device to a queue moves it off the queue it was on, unless a lock prevents the move. You can also use the queue selector beside a zone in **Devices**.

If you remove the last device from a queue, that queue pauses and keeps its songs. Add a device and press play to continue.

### Manage queues

Open a queue's **•••** menu, or right-click the queue, for **Rename…**, **Open queue**, **Play**, **Clear queue**, and **Close queue**. **Clear queue** removes the songs but keeps the queue. **Close queue** removes the queue itself. WavWiz always keeps at least one queue.

> **Tip:** Create one queue for each room where people often listen to different things, and keep **Main Queue** for music shared by several rooms.

=== queueedit | Edit the songs in a queue
[[fig:queue-detail-crop|An open queue. The highlighted song is the current song.]]

Open **Queue** and select a queue. On a phone, the list starts with **Now playing**, followed by **Up next**; songs you've already heard are under **Played**.

### Add music

Right-click or touch and hold a song, album, or playlist:

| Action | Result |
|---|---|
| **Play** / **Play now** | Starts playing the music now. |
| **Play next** | Puts it right after the current song. |
| **Add to queue** | Adds it to the end of the current queue. |
| **Add to queue in…** | Adds it to another queue that you choose. |
| **Add to playlist…** | Saves it to a playlist without changing what's playing. |

On a computer, you can also hover over an album cover for quick **Play**, **Add to queue**, **Favorite**, and **More** buttons, or drag songs, albums, and folders from the Library into a queue.

### Change the order

- Drag a song to a new position.
- Right-click or touch and hold a queued song for **Play from here**, **Move to top**, **Go to artist**, or **Remove from queue**.
- On a computer, **Ctrl+Z** undoes a queue change.

The toolbar above the songs has **Shuffle**, **Repeat**, **Save as playlist**, the queue lock, and **Clear**. Saving creates a new playlist and doesn't overwrite an existing one.

> **Tip:** To be reminded to save a queue before clearing it, turn on **Ask to save playlist changes when clearing the queue** in **Settings › Music › Folders & view**.
