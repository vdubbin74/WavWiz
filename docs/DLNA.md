# DLNA / UPnP speakers (0.8.0)

WavWiz can play to **DLNA / UPnP AV MediaRenderers**: network speakers, AV receivers, TVs and streamers that show up as a "DLNA" or "UPnP" renderer.
It uses plain HTTP and SOAP, so it needs no extra software, and the same code runs on Windows, Linux, Docker and the Raspberry Pi.
It has been tested against simulated renderers only: **not yet verified with real DLNA speakers or receivers, or on a real Pi**.

## How it works

1. **Search.** The server sends an SSDP `M-SEARCH` for `urn:schemas-upnp-org:device:MediaRenderer:1` to 239.255.255.250:1900. It then reads each
   renderer's device description to find its AVTransport and RenderingControl control URLs.
2. **Add.** The server gives the renderer a live stream URL, `http://<server>:47800/api/v1/dlna/stream/<token>.wav`, with
   `SetAVTransportURI` and then sends `Play`. The stream is an endless real-time 48 kHz / 16-bit stereo WAV, the same stream the Google Cast speakers use.
   If the renderer has RenderingControl, the speaker card's volume is sent with `SetVolume`. Otherwise WavWiz scales the stream itself.
3. **Stay on.** Every 10 s the server asks `GetTransportInfo`. If the renderer has dropped the stream (`STOPPED` or `NO_MEDIA_PRESENT`), the
   server starts it again. Added speakers are remembered in the `dlna.speakers` setting and reconnect after a restart.

## Limits

- **Sync:** a renderer does not report its buffer, so it starts with a 2 s estimate. Use ear calibration on the speaker card to line it up with the rest of the house.
- **Format:** some renderers can't play a live WAV (UPnP error 714 or 716). They report "It couldn't play WavWiz's stream".
- **Slow confirm:** some receivers and TVs (Onkyo, some LG webOS sets) show the title "WavWiz" and start fetching the live stream, but take many seconds to answer `SetAVTransportURI` or `Play`, or never finish that SOAP reply. Test succeeds once the renderer is pulling the stream. If SOAP times out with no stream, the card says "It took too long to confirm" (not "Couldn't reach it").
- **Network:** SSDP is multicast, so the renderer must be on the same subnet as the server. In Docker, use host networking (as for Cast and AirPlay).
  The renderer fetches the stream from the server's HTTP port (47800), so that port must be allowed by the firewall.
- **IPv4 only:** SSDP search is IPv4 (`239.255.255.250`). A renderer that is IPv6-only is not discovered.

## API (admin)

| Method | Path | |
|---|---|---|
| GET | `/api/v1/dlna/setup/devices[?refresh]` | Renderers found (a search runs the first time, or with `refresh`) |
| POST | `/api/v1/dlna/setup/query` | Search again |
| POST | `/api/v1/dlna/setup/test` `{key}` | Connect and play the setup chime |
| POST | `/api/v1/dlna/setup/add` `{key, groupId?, newZone?}` | Add as a speaker (`dlna:<udn>`) |
| POST | `/api/v1/dlna/setup/cancel`, `/api/v1/dlna/forget` `{key}` | Leave a test connection / forget a speaker |
| GET | `/api/v1/dev/dlna/outputs` | Live state and stream counters |
