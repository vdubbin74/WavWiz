# Remote libraries (Subsonic / OpenSubsonic and Jellyfin)

WavWiz can play music from a **Subsonic-compatible server** such as **Navidrome** (primary target), Airsonic-Advanced, Gonic or Funkwhale, or from a **Jellyfin** server.

**WavWiz is the client, not a Subsonic server.** It browses the server and streams songs to your speakers; other Subsonic apps cannot connect to WavWiz.

## Add a server (admin)
1. Settings → Music → Folders & view → **Remote libraries**.
2. Under **Server type**, choose **Navidrome / Subsonic**.
3. Address: e.g. `http://192.168.1.20:4533` (Navidrome's default port is 4533; a trailing `/rest` is fine).
4. User name and password of your Navidrome account; optional label (e.g. "NAS").
5. **Add** — WavWiz checks the server first and only saves a working login.

The password is encrypted with Windows DPAPI for the WavWiz service on this PC (same as NAS share logins) and is never returned by the API. Login uses the Subsonic token (`t = md5(password + salt)`, fresh salt per request); servers that refuse tokens fall back to the legacy hex password automatically.

## Jellyfin servers (admin)
1. Settings → Music → Folders & view → **Remote libraries**.
2. Under **Server type**, choose **Jellyfin**.
3. Address: e.g. `http://192.168.1.20:8096` (Jellyfin's default port is 8096).
4. User name and password of your Jellyfin account; optional label.
5. **Add** — WavWiz signs in to Jellyfin and saves the server only if the sign-in works.

The password is used only to sign in and is **not saved**. WavWiz keeps only the sign-in token Jellyfin returns, stored encrypted, and the token is never returned by the API. If the token is revoked or stops working, the server shows **sign in again**; enter the password there and select **Sign in**. The server keeps its place in saved queues and playlists.

Each Jellyfin server has two switches, both on to start:
- **Report plays to Jellyfin** — Tells Jellyfin when a song starts, how far it plays, and when it stops.
- **Sync favorites** — Hearts on songs from this server stay in sync both ways.

Jellyfin songs are browsed and played like other remote songs, and they show under Library → Remote.

## Remote libraries on Home
Each connected remote server can add its own section on Home, below the local shelves and before **Your playlists**. The heading is **From Jellyfin**, **From Navidrome**, or **From OpenSubsonic**, with the server's name underneath; the server's name also appears on each album card.
- **Jellyfin:** **Resume**, **Recently played**, and **Most played**. Resume cards show where the album stopped, for example "Resume · 0:48 in".
- **Navidrome / OpenSubsonic:** **Recently played** and **Most played**. There is no Resume shelf, because WavWiz does not read Subsonic bookmarks.

A remote shelf is hidden unless that server is connected and the shelf has albums. An offline or removed server has no section, and the local Home shelves are not changed. Loading Home only reads from the remote servers.

## Browse and play
The **Source** menu at the top of Library (left of the search box on a computer; a chip on a phone) offers **Local**, **Remote**, or **All** (Local + Remote together). Choose **Remote** or **All** to see remote songs. With no remote library saved, Remote shows that none is saved and points to Settings → Music → Folders & view → Remote libraries. Remote categories: **Artists · Albums · Recently added** (Newest). Favorites / Folders stay under Local; Radio and Playlists are their own sources (not category tabs). The filter box searches the selected server (`search3`). Tap a song or ▶ on an album to play; songs stream through ffmpeg like radio but are seekable. Covers come from `getCoverArt` and are cached under the data folder (`artcache/remote`).

Older builds put each remote library on its own top tab (`rs:{id}` named by label). That is gone — sources + server chip replace it.

## Offline
If the server is unreachable the server chip is dimmed and browse shows the error; the local library is never changed or rescanned. Saved queues keep remote songs (`subsonic:{server}:{song}`, no secret) and the stream link is created again at play time.

**Drag to queue (F175):** drag remote albums and songs onto the queue (body or header strip) to drop them at that spot. The queue is WavWiz's own, so local and remote songs (from any server) intermix in one list; Navidrome's play queue is never used. Since 0.8.3 remote songs can also go into WavWiz playlists, mixed with local songs (Add to playlist, drag onto a playlist, or Save queue).

**Queue source pills (F176):** in a mixed queue every row shows a small pill before the title: **Local**, the remote server's name (e.g. **Navidrome**; **Remote** if that server was removed), or **Radio**.

Not included yet for Subsonic / OpenSubsonic servers: ratings/stars write-back, scrobbling, two-way playlist sync. Jellyfin servers can report plays and sync favorites (see above).

---

*Navidrome, Subsonic and Jellyfin are trademarks of their owners; thanks to the Navidrome, OpenSubsonic and Jellyfin projects. WavWiz is not affiliated with them.*
