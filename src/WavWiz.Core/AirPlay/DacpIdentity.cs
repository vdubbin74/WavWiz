using System.Security.Cryptography;

namespace WavWiz.Core.AirPlay;

/// <summary>Premium 0.1.4 (Trevor: the Sonos Era 100's own play / pause / skip / back buttons did nothing). A receiver sends its transport buttons back to the SENDER over
/// DACP: it reads the sender's "DACP-ID" and "Active-Remote" from the RTSP requests, looks up the Bonjour service "_dacp._tcp" named "iTunes_Ctrl_&lt;DACP-ID&gt;" and calls
/// http://sender:port/ctrl-int/1/playpause (nextitem, previtem, ...) with the "Active-Remote" header (the same scheme OwnTone and pyatv use).
/// So every AirPlay session of this server must announce ONE stable identity (it used to be random per session, so the receiver could never find the service).</summary>
public static class DacpIdentity
{
    /// <summary>16 hex digits, the same for every session of this process.</summary>
    public static string Id { get; } = Convert.ToHexString(RandomNumberGenerator.GetBytes(8));
    /// <summary>Number sent in the "Active-Remote" header (a 32-bit unsigned decimal).</summary>
    public static uint ActiveRemote { get; } = (uint)Random.Shared.Next(1, int.MaxValue);
}
