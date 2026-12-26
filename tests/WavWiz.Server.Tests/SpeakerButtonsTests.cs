using System.Collections.Concurrent;
using System.Net;
using System.Text;
using WavWiz.Core.AirPlay;
using WavWiz.Server.AirPlay;
using Xunit;
namespace WavWiz.Server.Tests;

/// <summary>Premium 0.1.6 (Trevor, Sonos Era 100: its own play / pause / skip do not control WavWiz over AirPlay 2). MOCK ONLY: a fake zone, a fake clock and a fake Sonos AVTransport on loopback;
/// nothing here talks to a real speaker. Covers the transport -> zone mapping, echo suppression, the 1.5 s debounce, the not-our-source guard, track changes never being a skip, and the event-channel commands.</summary>
[Collection("sonos")]
public class SpeakerButtonsTests
{
    const string AirPlayUri = "x-sonos-vli:RINCON_542A1B1C2D3E01400,2:b6a3c0aa5a5f3f5c0d6a,airplay:8a1b6c9e-0000-4000-8000-1234567890ab";

    sealed class FakeZone : IButtonZone
    {
        public string ZoneName { get; set; } = "Bathroom"; public string GroupId { get; set; } = "p:airplay:bathroom";
        public string State { get; set; } = "playing"; public string? Title { get; set; } = "Night Owl"; public long TrackKey { get; set; } = 1;
        public readonly List<SpeakerAct> Done = new();
        public void Do(SpeakerAct a) { Done.Add(a); State = a switch { SpeakerAct.Pause => "paused", SpeakerAct.Resume => "playing", _ => State }; if (a is SpeakerAct.Next or SpeakerAct.Prev) TrackKey++; }
        public bool IsRadio { get; set; }
        public string? LiveTitle { get; set; }
        public readonly List<int> StationSteps = new();
        public bool StepStation(int dir) { StationSteps.Add(dir); return true; }
    }
    sealed class Rig
    {
        public readonly FakeZone Z = new(); public DateTimeOffset T = new(2026, 12, 15, 16, 0, 0, TimeSpan.Zero); public readonly List<string> Log = new(); public readonly SpeakerButtons B;
        public Rig() { B = new SpeakerButtons(pid => pid == "airplay:bathroom" ? Z : null, m => Log.Add(m), () => T); }
        public void Tick(string state, string uri = AirPlayUri, string? title = "Night Owl", bool healthy = true) => B.Tick("airplay:bathroom", "Bathroom", new SonosControl.Reading(state, "OK", uri, uri, title), healthy);
        public void Wait(double s) => T += TimeSpan.FromSeconds(s);
        /// <summary>Steady readings of one state for s seconds, polled every second like the server does.</summary>
        public void Hold(string state, double s, string uri = AirPlayUri, string? title = "Night Owl") { for (double t = 0; t <= s; t++) { Tick(state, uri, title); if (t < s) Wait(1); } }
        public bool Said(string part) => Log.Any(l => l.Contains(part));
    }

    [Fact]
    public void Sources_are_told_apart_and_only_an_AirPlay_URI_counts()
    {
        Assert.Equal("airplay", SpeakerButtons.Classify(AirPlayUri, AirPlayUri));
        Assert.Equal("airplay", SpeakerButtons.Classify("x-rincon-queue:RINCON_X#0", AirPlayUri));
        Assert.Equal("other:x-sonos-spotify", SpeakerButtons.Classify("x-sonos-spotify:spotify%3atrack%3a1?sid=9", "x-sonos-spotify:spotify%3atrack%3a1"));
        Assert.Equal("other:x-rincon-queue", SpeakerButtons.Classify("x-rincon-queue:RINCON_X#0", "x-rincon-queue:RINCON_X#0"));
        Assert.Equal("other:x-sonosapi-stream", SpeakerButtons.Classify("x-sonosapi-stream:s1234?sid=254", null));
        Assert.Equal("none", SpeakerButtons.Classify("", ""));
        Assert.Equal("unknown", SpeakerButtons.Classify(null, null));
        Assert.Equal("PAUSED_PLAYBACK", SpeakerButtons.Norm("paused_playback")); Assert.Equal("STOPPED", SpeakerButtons.Norm("NO_MEDIA_PRESENT"));
    }

    [Theory]
    [InlineData("PLAYING", "PAUSED_PLAYBACK", "airplay", "playing", false, true, true, SpeakerAct.Pause)]
    [InlineData("PLAYING", "STOPPED", "airplay", "playing", false, true, true, SpeakerAct.Pause)]
    [InlineData("PAUSED_PLAYBACK", "PLAYING", "airplay", "paused", false, true, true, SpeakerAct.Resume)]
    [InlineData("STOPPED", "PLAYING", "airplay", "paused", false, true, true, SpeakerAct.Resume)]
    [InlineData("PLAYING", "PAUSED_PLAYBACK", "airplay", "paused", false, true, true, null)]          // the zone is already paused
    [InlineData("PAUSED_PLAYBACK", "PLAYING", "airplay", "playing", false, true, true, null)]         // the zone already plays
    [InlineData("PAUSED_PLAYBACK", "PLAYING", "airplay", "stopped", false, true, true, null)]         // the zone is stopped: never start it from a speaker
    [InlineData("PLAYING", "PAUSED_PLAYBACK", "other:x-sonos-spotify", "playing", false, true, true, null)]   // the Sonos app / Spotify
    [InlineData("PLAYING", "PAUSED_PLAYBACK", "none", "playing", false, true, true, null)]
    [InlineData("PLAYING", "PAUSED_PLAYBACK", "unknown", "playing", false, true, true, null)]
    [InlineData("PLAYING", "PAUSED_PLAYBACK", "airplay", "playing", true, true, true, null)]          // WavWiz just did it: echo
    [InlineData("PAUSED_PLAYBACK", "PLAYING", "airplay", "paused", true, true, true, null)]
    [InlineData("PLAYING", "PAUSED_PLAYBACK", "airplay", "playing", false, false, true, null)]        // another AirPlay sender's title
    [InlineData("PLAYING", "PAUSED_PLAYBACK", "airplay", "playing", false, true, false, null)]        // our session is dead
    public void Decide_maps_a_held_transport_change_to_a_zone_action(string prev, string cur, string src, string group, bool ours, bool titleOk, bool healthy, SpeakerAct? want)
        => Assert.Equal(want, SpeakerButtons.Decide(new SpeakerButtons.Ctx(prev, cur, src, group, ours, titleOk, healthy)).Act);

    [Fact]
    public void The_speakers_pause_button_pauses_the_zone_after_the_debounce_and_logs_it()
    {
        var r = new Rig(); r.Hold("PLAYING", 3);
        r.Tick("PAUSED_PLAYBACK"); r.Wait(0.5); r.Tick("PAUSED_PLAYBACK");                // 0.5 s: still debouncing (0.6 s)
        Assert.Empty(r.Z.Done);
        r.Wait(0.5); r.Tick("PAUSED_PLAYBACK");                                            // 1 s >= 0.6 s
        Assert.Equal(new[] { SpeakerAct.Pause }, r.Z.Done); Assert.Equal("paused", r.Z.State);
        Assert.True(r.Said("sonos Bathroom: transport PLAYING -> PAUSED_PLAYBACK (source airplay, ours=no)"), string.Join("\n", r.Log));
        Assert.True(r.Said("sonos Bathroom: speaker button -> zone Bathroom pause"), string.Join("\n", r.Log));
        for (int i = 0; i < 6; i++) { r.Wait(1); r.Tick("PAUSED_PLAYBACK"); }              // it stays paused: nothing repeats, nothing bounces
        Assert.Single(r.Z.Done);
    }

    [Fact]
    public void A_flicker_shorter_than_the_debounce_is_ignored()
    {
        var r = new Rig(); r.Hold("PLAYING", 2);
        r.Wait(1); r.Tick("TRANSITIONING"); r.Wait(1); r.Tick("PAUSED_PLAYBACK"); r.Wait(1); r.Tick("PLAYING"); r.Wait(1); r.Hold("PLAYING", 4);
        Assert.Empty(r.Z.Done); Assert.False(r.Said("speaker button"));
        Assert.True(r.Said("transport PLAYING -> TRANSITIONING") && r.Said("TRANSITIONING -> PAUSED_PLAYBACK"));   // every change is still logged
    }

    [Fact]
    public void A_pause_WavWiz_issued_itself_never_bounces_back()
    {
        var r = new Rig(); r.Hold("PLAYING", 3);
        r.Z.State = "paused";                                                               // somebody paused the zone in WavWiz (UI / API / schedule)
        r.Wait(1); r.Tick("PLAYING"); r.Wait(2); r.Hold("PAUSED_PLAYBACK", 4);              // the Sonos follows a few seconds later
        Assert.Empty(r.Z.Done); Assert.True(r.Said("PLAYING -> PAUSED_PLAYBACK (source airplay, ours=yes)"), string.Join("\n", r.Log));
        Assert.True(r.Said("no action (ours=yes"));
        // and the other way: WavWiz resumes, the Sonos goes back to PLAYING
        r.Wait(8); r.Z.State = "playing"; r.Wait(1); r.Tick("PAUSED_PLAYBACK"); r.Wait(2); r.Hold("PLAYING", 4);
        Assert.Empty(r.Z.Done);
    }

    [Fact]
    public void Speaker_play_resumes_a_paused_zone_once_the_echo_window_has_passed()
    {
        var r = new Rig(); r.Hold("PLAYING", 2); r.Hold("PAUSED_PLAYBACK", 3);              // the speaker's pause -> zone paused (by us)
        Assert.Equal(new[] { SpeakerAct.Pause }, r.Z.Done);
        r.Wait(10); r.Tick("PAUSED_PLAYBACK");                                              // quiet for a while
        r.Hold("PLAYING", 3);                                                               // the speaker's play button
        Assert.Equal(new[] { SpeakerAct.Pause, SpeakerAct.Resume }, r.Z.Done); Assert.Equal("playing", r.Z.State);
        Assert.True(r.Said("sonos Bathroom: speaker button -> zone Bathroom resume"));
    }

    [Fact]
    public void Another_source_on_the_speaker_never_touches_the_zone()
    {
        var r = new Rig(); r.Hold("PLAYING", 2);
        const string spotify = "x-sonos-spotify:spotify%3atrack%3a4uLU6hMCjMI75M1A2tKUQC?sid=9&flags=8232&sn=1";
        r.Hold("PLAYING", 2, spotify, "Some Song"); r.Hold("PAUSED_PLAYBACK", 4, spotify, "Some Song"); r.Hold("PLAYING", 4, spotify, "Some Song");
        r.Hold("STOPPED", 4, "x-rincon-queue:RINCON_542A1B1C2D3E01400#0", null);
        Assert.Empty(r.Z.Done); Assert.True(r.Said("source airplay -> other:x-sonos-spotify"), string.Join("\n", r.Log)); Assert.True(r.Said("not WavWiz's AirPlay source") || r.Said("settling after a dropout"), string.Join("\n", r.Log));   // leaving AirPlay now also starts settling, which is also refused
        // another AirPlay sender (an iPhone) on the same speaker: AirPlay URI, but its own title
        var r2 = new Rig(); r2.Z.State = "paused"; r2.Hold("PAUSED_PLAYBACK", 2, AirPlayUri, "Podcast Ep 12"); r2.Wait(40); r2.Hold("PLAYING", 4, AirPlayUri, "Podcast Ep 12");
        Assert.Empty(r2.Z.Done); Assert.True(r2.Said("different title") || r2.Said("settling after a dropout"), string.Join("\n", r2.Log));   // a 40 s gap in readings now counts as a dropout, which is also refused
        // our session is down: nothing
        var r3 = new Rig(); r3.Hold("PLAYING", 2); for (int i = 0; i < 4; i++) { r3.Wait(1); r3.Tick("PAUSED_PLAYBACK", healthy: false); }
        Assert.Empty(r3.Z.Done);
    }

    [Fact]
    public void The_zones_own_track_changes_never_count_as_a_skip_or_a_pause()
    {
        var r = new Rig(); r.Hold("PLAYING", 2);
        for (int n = 0; n < 3; n++)
        {
            r.Z.TrackKey++; r.Z.Title = "Song " + n;                                        // the zone moves on by itself
            r.Wait(1); r.Tick("TRANSITIONING", title: "Night Owl"); r.Wait(1); r.Tick("PAUSED_PLAYBACK", title: "Night Owl"); r.Wait(1); r.Tick("PAUSED_PLAYBACK", title: "Night Owl");
            r.Wait(1); r.Tick("PLAYING", title: "Song " + n); r.Wait(1);
        }
        r.Hold("PLAYING", 3, title: "Song 2");
        Assert.Empty(r.Z.Done);                                                              // no pause, and Tick can never produce next / previous at all
    }

    [Fact]
    public void Event_channel_commands_map_to_the_zone_with_the_same_guards()
    {
        var r = new Rig(); r.Hold("PLAYING", 1);
        r.B.OnCommand("airplay:bathroom", "Bathroom", "paus"); Assert.Equal(new[] { SpeakerAct.Pause }, r.Z.Done);
        Assert.True(r.Said("sonos Bathroom: speaker button -> zone Bathroom pause (via AirPlay event paus)"));
        r.B.OnCommand("airplay:bathroom", "Bathroom", "paus"); Assert.Single(r.Z.Done);                       // not playing any more: no action
        r.Wait(2); r.B.OnCommand("airplay:bathroom", "Bathroom", "play"); Assert.Equal(new[] { SpeakerAct.Pause, SpeakerAct.Resume }, r.Z.Done);
        r.B.OnCommand("airplay:bathroom", "Bathroom", "play"); Assert.Equal(2, r.Z.Done.Count);                // and a duplicate inside 1.5 s is swallowed even if state allowed it
        r.Wait(2); r.B.OnCommand("airplay:bathroom", "Bathroom", "nitm"); r.Wait(2); r.B.OnCommand("airplay:bathroom", "Bathroom", "pitm");
        Assert.Equal(new[] { SpeakerAct.Pause, SpeakerAct.Resume, SpeakerAct.Next, SpeakerAct.Prev }, r.Z.Done);
        r.Wait(2); r.B.OnCommand("airplay:bathroom", "Bathroom", "plps"); r.Wait(2); r.B.OnCommand("airplay:bathroom", "Bathroom", "plps");
        Assert.Equal(new[] { SpeakerAct.Pause, SpeakerAct.Resume, SpeakerAct.Next, SpeakerAct.Prev, SpeakerAct.Pause, SpeakerAct.Resume }, r.Z.Done);
        r.B.OnCommand("airplay:bathroom", "Bathroom", "dvlc"); Assert.Equal(6, r.Z.Done.Count); Assert.True(r.Said("'dvlc': no action"));
        r.B.OnCommand("airplay:nobody", "Nobody", "paus"); Assert.True(r.Said("no zone plays on this speaker"));
    }

    [Fact]
    public void A_button_pressed_over_the_event_channel_is_not_acted_on_twice_when_the_transport_follows()
    {
        var r = new Rig(); r.Hold("PLAYING", 2);
        r.B.OnCommand("airplay:bathroom", "Bathroom", "paus"); Assert.Single(r.Z.Done);
        r.Wait(1); r.Hold("PAUSED_PLAYBACK", 4);                                              // the transport then reports the same pause
        Assert.Single(r.Z.Done);
    }

    [Fact]
    public void Event_commands_are_ignored_while_the_speaker_plays_something_else()
    {
        var r = new Rig(); r.Hold("PLAYING", 1, "x-sonos-spotify:spotify%3atrack%3a1?sid=9", "Other");
        r.B.OnCommand("airplay:bathroom", "Bathroom", "paus"); Assert.Empty(r.Z.Done); Assert.True(r.Said("not WavWiz's source"));
    }

    // ---------------------------------------------------------------- dropouts / reconnects must never count as a button (Dec 16 2026, 2:26 AM Kitchen)
    [Fact]
    public void A_dropout_then_reconnect_never_resumes_a_paused_zone()
    {
        // the 2:26 AM sequence: zone paused, speaker unreachable, speaker STOPPED with no source, WavWiz reconnects, speaker STOPPED -> PLAYING
        var r = new Rig(); r.Z.State = "paused"; r.Hold("PLAYING", 3);                        // paused zone, speaker still reports PLAYING on our AirPlay session
        r.Wait(45);                                                                            // network dropout: the speaker did not answer the poll
        r.Hold("STOPPED", 3, "", null);                                                        // source none
        r.Hold("PLAYING", 8);                                                                  // WavWiz's own reconnect brings AirPlay back
        Assert.Empty(r.Z.Done); Assert.Equal("paused", r.Z.State);
        Assert.True(r.Said("settling after a dropout / reconnect"), string.Join("\n", r.Log));
        // once settled, a real play press on the speaker still resumes the paused zone
        r.Hold("PAUSED_PLAYBACK", 3); r.Wait(8); r.Hold("PLAYING", 3);
        Assert.Equal(new[] { SpeakerAct.Resume }, r.Z.Done); Assert.Equal("playing", r.Z.State);
    }

    [Fact]
    public void A_reconnect_seen_through_session_health_or_the_event_channel_never_resumes_a_paused_zone()
    {
        // session unhealthy (keep-alive lost), new session connecting, then healthy again; STOPPED -> PLAYING on the way back
        var r = new Rig(); r.Z.State = "paused"; r.Hold("PLAYING", 3);
        for (int i = 0; i < 3; i++) { r.Wait(1); r.Tick("PLAYING", healthy: false); }
        for (int i = 0; i < 3; i++) { r.Wait(1); r.Tick("STOPPED", "", null, healthy: false); }
        r.Hold("PLAYING", 6);
        Assert.Empty(r.Z.Done);
        // the session reports its event channel closed / control connection dropped, and the speaker reports "play" on the new session
        var r2 = new Rig(); r2.Z.State = "paused"; r2.Hold("PLAYING", 3);
        r2.B.NoteSessionEvent("airplay:bathroom", "event-closed");
        r2.Wait(1); r2.B.OnCommand("airplay:bathroom", "Bathroom", "play");
        r2.Hold("STOPPED", 2, "", null); r2.Hold("PLAYING", 4);
        Assert.Empty(r2.Z.Done); Assert.True(r2.Said("'play' ignored (settling"), string.Join("\n", r2.Log));
    }

    [Fact]
    public void A_real_play_press_on_a_paused_zone_still_resumes_after_the_fix()
    {
        // transport: speaker paused, user presses play
        var r = new Rig(); r.Hold("PLAYING", 3); r.Hold("PAUSED_PLAYBACK", 3);
        Assert.Equal(new[] { SpeakerAct.Pause }, r.Z.Done);
        r.Wait(5); for (int i = 0; i < 5; i++) { r.Tick("PAUSED_PLAYBACK"); r.Wait(1); }      // quiet, polled every second
        r.Hold("PLAYING", 3);
        Assert.Equal(new[] { SpeakerAct.Pause, SpeakerAct.Resume }, r.Z.Done);
        // event channel: user presses play while the zone is paused
        var r2 = new Rig(); r2.Hold("PLAYING", 3); r2.B.OnCommand("airplay:bathroom", "Bathroom", "paus"); r2.Wait(3);
        r2.B.OnCommand("airplay:bathroom", "Bathroom", "play");
        Assert.Equal(new[] { SpeakerAct.Pause, SpeakerAct.Resume }, r2.Z.Done);
        r2.Wait(3); r2.B.OnCommand("airplay:bathroom", "Bathroom", "nitm");
        Assert.Equal(3, r2.Z.Done.Count);
    }

    // ---------------------------------------------------------------- radio (Dec 15 evening: pause worked, play did not restart the radio)
    [Fact]
    public void A_repeated_paus_on_paused_radio_resumes_the_station()
    {
        var r = new Rig(); r.Z.IsRadio = true; r.Z.Title = "1.FM - Absolute Country Hits Radio"; r.Hold("PLAYING", 2);
        r.B.OnCommand("airplay:bathroom", "Bathroom", "paus"); Assert.Equal(new[] { SpeakerAct.Pause }, r.Z.Done);   // 21:01:22
        r.Wait(18); r.B.OnCommand("airplay:bathroom", "Bathroom", "paus");                                          // 21:01:40: the Era 100 sends paus again
        Assert.Equal(new[] { SpeakerAct.Pause, SpeakerAct.Resume }, r.Z.Done); Assert.Equal("playing", r.Z.State);
        // a paused non-radio zone still ignores a repeated paus
        var p = new Rig(); p.Hold("PLAYING", 2); p.B.OnCommand("airplay:bathroom", "Bathroom", "paus"); p.Wait(5);
        p.B.OnCommand("airplay:bathroom", "Bathroom", "paus"); Assert.Equal(new[] { SpeakerAct.Pause }, p.Z.Done);
    }

    [Fact]
    public void On_radio_the_speakers_song_title_is_not_taken_for_another_sender()
    {
        var r = new Rig(); r.Z.IsRadio = true; r.Z.Title = "1.FM - Absolute Country Hits Radio"; r.Z.State = "paused";
        r.Hold("PAUSED_PLAYBACK", 3, title: "Perfect Man");
        r.Wait(8); r.Hold("PLAYING", 3, title: "Perfect Man");                  // the speaker's play, reported over UPnP
        Assert.Equal(new[] { SpeakerAct.Resume }, r.Z.Done);
        // the station reports its song: a speaker showing a different song is another sender and is refused
        var o = new Rig(); o.Z.IsRadio = true; o.Z.Title = "1.FM - Absolute Country Hits Radio"; o.Z.LiveTitle = "Perfect Man"; o.Z.State = "paused";
        o.Hold("PAUSED_PLAYBACK", 3, title: "Podcast Ep 12"); o.Wait(8); o.Hold("PLAYING", 3, title: "Podcast Ep 12");
        Assert.Empty(o.Z.Done); Assert.True(o.Said("different title"), string.Join("\n", o.Log));
        var m = new Rig(); m.Z.IsRadio = true; m.Z.Title = "1.FM - Absolute Country Hits Radio"; m.Z.LiveTitle = "Artist - Perfect Man"; m.Z.State = "paused";
        m.Hold("PAUSED_PLAYBACK", 3, title: "Perfect Man"); m.Wait(8); m.Hold("PLAYING", 3, title: "Perfect Man");
        Assert.Equal(new[] { SpeakerAct.Resume }, m.Z.Done);
    }

    [Fact]
    public void A_reconnect_on_paused_radio_still_never_resumes()
    {
        var r = new Rig(); r.Z.IsRadio = true; r.Z.Title = "Radio ACID - Everything Chill."; r.Z.State = "paused"; r.Hold("PLAYING", 3);
        r.Wait(45); r.Hold("STOPPED", 3, "", null); r.Hold("PLAYING", 3, title: "Keep Tha Peace");   // still settling (needs 5 s steady)
        r.B.OnCommand("airplay:bathroom", "Bathroom", "paus");                    // even a paus from the speaker while settling
        Assert.Empty(r.Z.Done); Assert.Equal("paused", r.Z.State);
        r.Hold("PLAYING", 4, title: "Keep Tha Peace");                           // settled now
    }

    [Fact]
    public void Next_and_previous_on_radio_switch_stations_and_playlists_are_unchanged()
    {
        var r = new Rig(); r.Z.IsRadio = true; r.Hold("PLAYING", 2);
        r.B.OnCommand("airplay:bathroom", "Bathroom", "nitm"); r.Wait(2); r.B.OnCommand("airplay:bathroom", "Bathroom", "pitm");
        Assert.Equal(new[] { 1, -1 }, r.Z.StationSteps); Assert.Empty(r.Z.Done);   // never Conductor.Next / Prev on radio
        Assert.True(r.Said("next station") && r.Said("previous station"), string.Join("\n", r.Log));
        var p = new Rig(); p.Hold("PLAYING", 2);
        p.B.OnCommand("airplay:bathroom", "Bathroom", "nitm"); p.Wait(2); p.B.OnCommand("airplay:bathroom", "Bathroom", "pitm");
        Assert.Equal(new[] { SpeakerAct.Next, SpeakerAct.Prev }, p.Z.Done); Assert.Empty(p.Z.StationSteps);
    }

    // ---------------------------------------------------------------- the UPnP reads against a fake Sonos
    sealed class FakeTransport : IDisposable
    {
        readonly HttpListener _l = new(); public string State = "PLAYING"; public string Uri = AirPlayUri; public string Title = "Night &amp; Day"; public readonly ConcurrentQueue<string> Calls = new(); public int Port;
        public FakeTransport() { Port = AirPlayRejoinTests.FreePort(); _l.Prefixes.Add($"http://127.0.0.1:{Port}/"); _l.Start(); _ = Task.Run(Loop); }
        async Task Loop()
        {
            while (true)
            {
                HttpListenerContext c; try { c = await _l.GetContextAsync(); } catch { return; }
                try
                {
                    var act = (c.Request.Headers["SOAPACTION"] ?? "").Trim('"'); Calls.Enqueue(c.Request.Url!.AbsolutePath + " " + act); string res;
                    if (act.EndsWith("#GetTransportInfo")) res = "<u:GetTransportInfoResponse xmlns:u=\"urn:schemas-upnp-org:service:AVTransport:1\"><CurrentTransportState>" + State + "</CurrentTransportState><CurrentTransportStatus>OK</CurrentTransportStatus><CurrentSpeed>1</CurrentSpeed></u:GetTransportInfoResponse>";
                    else if (act.EndsWith("#GetMediaInfo")) res = "<u:GetMediaInfoResponse><NrTracks>1</NrTracks><CurrentURI>" + System.Security.SecurityElement.Escape(Uri) + "</CurrentURI></u:GetMediaInfoResponse>";
                    else if (act.EndsWith("#GetPositionInfo")) res = "<u:GetPositionInfoResponse><Track>1</Track><TrackURI>" + System.Security.SecurityElement.Escape(Uri) + "</TrackURI><TrackMetaData>&lt;DIDL-Lite&gt;&lt;item&gt;&lt;dc:title&gt;" + Title + "&lt;/dc:title&gt;&lt;/item&gt;&lt;/DIDL-Lite&gt;</TrackMetaData></u:GetPositionInfoResponse>";
                    else { c.Response.StatusCode = 500; res = ""; }
                    var b = Encoding.UTF8.GetBytes("<s:Envelope xmlns:s=\"http://schemas.xmlsoap.org/soap/envelope/\"><s:Body>" + res + "</s:Body></s:Envelope>"); c.Response.ContentType = "text/xml"; await c.Response.OutputStream.WriteAsync(b); c.Response.Close();
                }
                catch { }
            }
        }
        public void Dispose() { try { _l.Stop(); _l.Close(); } catch { } }
    }

    [Fact]
    public async Task The_transport_is_read_from_the_AVTransport_service_without_ever_setting_anything()
    {
        using var f = new FakeTransport(); SonosControl.Port = f.Port;
        var env = SonosControl.Envelope(SonosControl.TransportType, "GetTransportInfo", ("InstanceID", "0"));
        Assert.Contains("<u:GetTransportInfo xmlns:u=\"urn:schemas-upnp-org:service:AVTransport:1\"><InstanceID>0</InstanceID></u:GetTransportInfo>", env);
        var r = await SonosControl.ReadAsync("127.0.0.1", true);
        Assert.NotNull(r); Assert.Equal("PLAYING", r!.State); Assert.Equal("OK", r.Status); Assert.Equal(AirPlayUri, r.Uri); Assert.Equal(AirPlayUri, r.TrackUri); Assert.Equal("Night & Day", r.Title);
        Assert.Equal("airplay", SpeakerButtons.Classify(r.Uri, r.TrackUri));
        f.State = "PAUSED_PLAYBACK"; f.Uri = "x-sonos-spotify:spotify%3atrack%3a1?sid=9";
        var r2 = await SonosControl.ReadAsync("127.0.0.1", false); Assert.Equal("PAUSED_PLAYBACK", r2!.State); Assert.Null(r2.Uri);     // the cheap read is one call
        Assert.Equal("other:x-sonos-spotify", SpeakerButtons.Classify((await SonosControl.ReadAsync("127.0.0.1", true))!.Uri, null));
        Assert.All(f.Calls, c => { Assert.StartsWith(SonosControl.TransportPath + " urn:schemas-upnp-org:service:AVTransport:1#Get", c); });   // only Get* actions, never Play / Pause / Set*
    }

    [Fact]
    public async Task An_unreachable_speaker_reads_as_null()
    {
        SonosControl.Port = AirPlayRejoinTests.FreePort(); Assert.Null(await SonosControl.ReadAsync("127.0.0.1", true));
    }
}
