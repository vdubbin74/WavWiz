using WavWiz.Server.Receivers;
using WavWiz.Server.Zones;
namespace WavWiz.Server.Tests;

/// <summary>House AirPlay / Spotify Connect start while a connected speaker is checked onto a queue.</summary>
public class HouseQueueGateTests
{
    private static ZoneDto D(long id, bool online, List<long>? groups, bool unavailable = false) =>
        new(id, "d" + id, "p" + id, online, true, 0.5, false, null, null, "synced", "", null, null, null, null, null, null, null, null, new(), GroupIds: groups, OutputUnavailable: unavailable);

    [Fact]
    public void Connected_speaker_on_a_queue_opens_the_house_gate_even_outside_an_old_zone()
    {
        var devs = new[] { D(15, true, null), D(16, true, new()) };
        Assert.False(ZoneReceivers.AnyActiveSpeaker(devs));
        Assert.True(ZoneReceivers.AnyActiveSpeakerOnQueue(devs, new HashSet<long> { 15, 16 }));
    }

    [Fact]
    public void Offline_or_unavailable_or_not_on_a_queue_does_not_open_the_house_gate()
    {
        Assert.False(ZoneReceivers.AnyActiveSpeakerOnQueue(new[] { D(15, false, null) }, new HashSet<long> { 15 }));
        Assert.False(ZoneReceivers.AnyActiveSpeakerOnQueue(new[] { D(15, true, null, unavailable: true) }, new HashSet<long> { 15 }));
        Assert.False(ZoneReceivers.AnyActiveSpeakerOnQueue(new[] { D(13, true, new() { 7 }) }, new HashSet<long>()));
        Assert.False(ZoneReceivers.AnyActiveSpeakerOnQueue(new[] { D(13, true, new() { 7 }) }, new HashSet<long> { 99 }));
    }
}
