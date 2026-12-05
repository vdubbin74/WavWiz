using System.Reflection;
using System.Runtime.InteropServices;
using NAudio.Wave;
using WavWiz.Player;
using static WavWiz.Player.ExclusiveFormats;
namespace WavWiz.PlayerFormat.Tests;

/// <summary>
/// 0.8.1 HWMP-36. Bit-perfect exclusive mode failed on 0.8.1-df14c7a with "Could not load type 'ExtensiblePcm' ... because the format is invalid":
/// 0.8.0's private WaveFormat subclass used [StructLayout(Sequential, Pack = 2)], and NAudio 3.1.0's WaveFormat is a LayoutKind.Auto class, which the CLR
/// will not extend with a sequential layout. These tests keep that from coming back and pin the bytes the driver gets (a real 40-byte WAVEFORMATEXTENSIBLE).
/// </summary>
public class ExclusiveFormatTests
{
    /// <summary>The native struct (mmreg.h WAVEFORMATEXTENSIBLE), packed to 2 like the Windows headers.</summary>
    [StructLayout(LayoutKind.Sequential, Pack = 2)]
    private struct WaveFormatExtensibleNative
    {
        public ushort wFormatTag; public ushort nChannels; public uint nSamplesPerSec; public uint nAvgBytesPerSec; public ushort nBlockAlign; public ushort wBitsPerSample; public ushort cbSize;
        public ushort wValidBitsPerSample; public uint dwChannelMask; public Guid SubFormat;
    }

    [Fact]
    public void Native_struct_is_40_bytes_with_the_documented_offsets()
    {
        Assert.Equal(40, Marshal.SizeOf<WaveFormatExtensibleNative>());
        var o = (string n) => (int)Marshal.OffsetOf<WaveFormatExtensibleNative>(n);
        Assert.Equal(new[] { 0, 2, 4, 8, 12, 14, 16, 18, 20, 24 },
            new[] { o("wFormatTag"), o("nChannels"), o("nSamplesPerSec"), o("nAvgBytesPerSec"), o("nBlockAlign"), o("wBitsPerSample"), o("cbSize"), o("wValidBitsPerSample"), o("dwChannelMask"), o("SubFormat") });
    }

    [Theory]
    [InlineData(44100, 32, 24, 2)]
    [InlineData(96000, 24, 24, 2)]
    [InlineData(192000, 32, 32, 2)]
    [InlineData(48000, 16, 16, 2)]
    [InlineData(48000, 32, 24, 6)]
    public void Build_serializes_to_a_40_byte_WAVEFORMATEXTENSIBLE(int rate, int container, int valid, int ch)
    {
        var wf = Build(rate, new Fmt(container, valid, ch));
        Assert.IsType<WaveFormatExtensible>(wf);
        var b = wf.ToWaveFormatExBytes();
        Assert.Equal(40, b.Length);
        var n = MemoryMarshal.Read<WaveFormatExtensibleNative>(b);
        Assert.Equal((ushort)0xFFFE, n.wFormatTag);
        Assert.Equal(ch, n.nChannels);
        Assert.Equal((uint)rate, n.nSamplesPerSec);
        Assert.Equal((ushort)(ch * container / 8), n.nBlockAlign);
        Assert.Equal((uint)(rate * ch * container / 8), n.nAvgBytesPerSec);
        Assert.Equal(container, n.wBitsPerSample);
        Assert.Equal(22, n.cbSize);
        Assert.Equal(valid, n.wValidBitsPerSample);
        Assert.Equal((uint)ChannelMask(ch), n.dwChannelMask);
        Assert.Equal(SubtypePcm, n.SubFormat);
    }

    [Fact]
    public void Build_round_trips_through_native_memory_like_AudioClient_does()
    {
        var wf = Build(88200, new Fmt(32, 24, 2));
        var p = WaveFormat.MarshalToPtr(wf);
        try
        {
            var back = WaveFormat.MarshalFromPtr(p);
            var ext = Assert.IsType<WaveFormatExtensible>(back);
            Assert.Equal(88200, ext.SampleRate); Assert.Equal(2, ext.Channels); Assert.Equal(32, ext.BitsPerSample); Assert.Equal(24, ext.ValidBitsPerSample);
            Assert.Equal(SubtypePcm, ext.SubFormat); Assert.Equal(3, (int)ext.ChannelMask);
        }
        finally { Marshal.FreeHGlobal(p); }
    }

    [Fact]
    public void Channel_masks_are_stereo_or_the_lowest_speaker_bits()
    {
        Assert.Equal(3, ChannelMask(2)); Assert.Equal(0x3F, ChannelMask(6)); Assert.Equal(0xFF, ChannelMask(8));
    }

    [Fact]
    public void Every_candidate_at_every_probe_rate_builds_a_consistent_format()
    {
        foreach (var ch in new[] { 2, 6, 8 })
            foreach (var f in Candidates(ch))
                foreach (var rate in ProbeRates)
                {
                    var wf = (WaveFormatExtensible)Build(rate, f);
                    Assert.Equal(f.Container / 8 * f.Channels, wf.BlockAlign);
                    Assert.Equal(rate * wf.BlockAlign, wf.AverageBytesPerSecond);
                    Assert.True(f.Valid <= f.Container); Assert.Equal(f.Valid, wf.ValidBitsPerSample);
                    Assert.Equal(40, wf.ToWaveFormatExBytes().Length);
                }
    }

    [Fact]
    public void Candidates_try_24_in_32_first_then_packed_24_then_32_then_16_bit_stereo_before_multichannel()
    {
        Assert.Equal(new[] { new Fmt(32, 24, 2), new Fmt(24, 24, 2), new Fmt(32, 32, 2), new Fmt(16, 16, 2) }, Candidates(2).ToArray());
        var six = Candidates(6).ToArray();
        Assert.Equal(8, six.Length); Assert.All(six.Take(4), f => Assert.Equal(2, f.Channels)); Assert.All(six.Skip(4), f => Assert.Equal(6, f.Channels));
    }

    /// <summary>The regression: the type itself loads, and nothing in the player may subclass WaveFormat with a [StructLayout] again.</summary>
    [Fact]
    public void No_type_extends_WaveFormat_with_a_StructLayout_and_all_types_load()
    {
        foreach (var t in typeof(ExclusiveFormats).Assembly.GetTypes())
        {
            TouchFields(t);
            if (typeof(WaveFormat).IsAssignableFrom(t) && t != typeof(WaveFormat)) Assert.False(t.IsLayoutSequential || t.IsExplicitLayout, t.FullName + " must not set a StructLayout");
        }
        Assert.Equal(TypeAttributes.AutoLayout, typeof(WaveFormat).Attributes & TypeAttributes.LayoutMask);   // NAudio's own base is auto layout: that is why a sequential subclass cannot load
    }
    static void TouchFields(Type t) { _ = t.GetFields(BindingFlags.Instance | BindingFlags.NonPublic | BindingFlags.Public).Length; }

    [Fact]
    public void Player_source_has_no_WaveFormat_subclass_with_a_StructLayout()
    {
        var dir = AppContext.BaseDirectory; string? root = null;
        for (var d = new DirectoryInfo(dir); d != null; d = d.Parent) if (File.Exists(Path.Combine(d.FullName, "WavWiz.sln"))) { root = d.FullName; break; }
        if (root == null) return;   // run outside the repo: nothing to scan
        foreach (var f in Directory.EnumerateFiles(Path.Combine(root, "src", "WavWiz.Player"), "*.cs", SearchOption.AllDirectories))
        {
            var text = File.ReadAllText(f);
            Assert.DoesNotMatch(@"StructLayout\([^\]]*\)\]\s*(?:private|public|internal)?\s*(?:sealed\s+)?class\s+\w+\s*:\s*WaveFormat\b", text);
        }
    }

    [Fact]
    public void Refused_rate_message_lists_what_the_DAC_does_accept()
    {
        Assert.Equal("this DAC can't play 192 kHz in exclusive mode (it accepts 44.1, 48, 96 kHz)", UnsupportedRate(192000, new[] { 44100, 48000, 96000 }));
        Assert.Equal("this DAC can't play 44.1 kHz in exclusive mode (it accepted none of 44.1, 48, 88.2, 96, 176.4, 192 kHz either)", UnsupportedRate(44100, Array.Empty<int>()));
        Assert.Equal("44.1", KHz(44100)); Assert.Equal("96", KHz(96000)); Assert.Equal("176.4", KHz(176400));
    }
}
