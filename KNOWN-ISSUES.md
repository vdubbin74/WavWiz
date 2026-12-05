# Known issues

WavWiz is in public beta. These are the open issues we know about in the current release (0.8.1). Please report anything else via [GitHub Issues](https://github.com/vdubbin74/WavWiz/issues).

- **iPhone sign-in on the Docker server** (the Sign in page reloaded after **Pair** or **Administrator**) is fixed in 0.7.3 (the sign-in cookie is SameSite=Lax now; see [docs/DOCKER.md](docs/DOCKER.md)). It has not been re-checked on a real iPhone against a Docker server yet; please report it if it still happens.
- **Audio inputs** can come from any PC running WavWiz Player (Windows, Linux or Raspberry Pi) in 0.8.0, not only the server PC. Sync with WavWiz for a PC's own sound stays Windows-only. Echo-free capture of the PC's sound needs Windows 10 version 2004 or later; older Windows records the whole speaker device and refuses while WavWiz plays through those speakers. These inputs are not yet verified on hardware. See [docs/AUDIO-INPUTS.md](docs/AUDIO-INPUTS.md).
- **Bit-perfect playback is not yet verified on real DACs.** The 0.8.1 fix for exclusive mode (and the locked Fixed 100% Volume bar) is covered by tests, but it has not been heard on a real DAC.
- **iPhone touch behavior is not yet verified on a real phone** for the one-tap fixes, dragging a song in a saved playlist (including scrolling while you drag), and the new Speaker settings page that saves as you go. They are tested in simulated touch and desktop browsers.
- **Switching a speaker's output device or bit-perfect briefly interrupts its audio**, and Revert on Speaker settings does the same if you changed either.
- **DLNA discovery is IPv4 only.** SSDP search uses IPv4 multicast (239.255.255.250). A renderer that is IPv6-only will not be found. See [docs/DLNA.md](docs/DLNA.md).
- **Smart-TV browsers** are still in testing, and older LG webOS sets don't finish loading yet; for now use a PC or laptop connected to the TV.

The Windows installer is not code-signed yet, so SmartScreen may warn on first run (see the [README](README.md)).
