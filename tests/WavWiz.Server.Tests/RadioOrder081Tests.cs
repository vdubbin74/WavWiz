using System.Net;
using System.Text.Json;
using WavWiz.Server;
using WavWiz.Server.Features;
using WavWiz.Server.Host;
namespace WavWiz.Server.Tests;

/// <summary>0.8.1 t2732u: the My stations order is stored on the server (setting radio.stationOrder), the same for every client, and survives a restart.</summary>
public class RadioOrder081Tests
{
    static StringContent Body(object o) => new(JsonSerializer.Serialize(o), System.Text.Encoding.UTF8, "application/json");
    static async Task<List<string>> Names(HttpClient c) => (await c.GetJson("/api/v1/radio")).EnumerateArray().Select(e => e.GetProperty("name").GetString()!).ToList();
    static async Task<List<long>> Ids(HttpClient c) => (await c.GetJson("/api/v1/radio")).EnumerateArray().Select(e => e.GetProperty("id").GetInt64()).ToList();
    static async Task<List<long>> Saved(HttpClient c) => (await (await c.GetAsync("/api/v1/radio/order")).Json()).GetProperty("order").EnumerateArray().Select(e => e.GetInt64()).ToList();

    [Fact]
    public void Apply_puts_named_ids_first_and_keeps_unnamed_rows_in_their_incoming_order()
    {
        var rows = new[] { (id: 1L, name: "A"), (id: 2L, name: "B"), (id: 3L, name: "C") };
        Assert.Equal(new[] { 3L, 1L, 2L }, RadioOrder.Apply(rows, new long[] { 3, 1 }, r => r.id).Select(r => r.id));
        Assert.Equal(new[] { 1L, 2L, 3L }, RadioOrder.Apply(rows, Array.Empty<long>(), r => r.id).Select(r => r.id));
        Assert.Null(RadioOrder.Normalize(JsonDocument.Parse("\"nope\"").RootElement));
        Assert.Null(RadioOrder.Normalize(JsonDocument.Parse("[0]").RootElement));
        Assert.Null(RadioOrder.Normalize(JsonDocument.Parse("[1, \"x\"]").RootElement));
        Assert.Equal(new[] { 2L }, RadioOrder.Normalize(JsonDocument.Parse("[2,2,9]").RootElement, new HashSet<long> { 2 }));
        Assert.Empty(RadioOrder.Normalize(JsonDocument.Parse("[]").RootElement)!);
    }

    [Fact]
    public void Order_round_trips_on_the_database_and_an_empty_list_clears_it()
    {
        using var t = new TempDir(); var db = new Db(t.File("u.db")); db.Migrate();
        Assert.Empty(RadioOrder.Load(db));
        RadioOrder.Save(db, new() { 5, 1, 3 });
        Assert.Equal(new[] { 5L, 1L, 3L }, RadioOrder.Load(db));
        RadioOrder.Save(db, new());
        Assert.Empty(RadioOrder.Load(db));
        Assert.Null(db.Setting(RadioOrder.SettingKey));
    }

    [Fact]
    public async Task Http_put_is_control_get_radio_follows_the_saved_order_and_it_survives_a_restart()
    {
        await using var f = await ServerFixture.StartAsync();
        await f.SetupAdmin();
        var admin = f.As(f.Token(Role.Admin));
        var ctl = f.As(f.Token(Role.Control));
        var view = f.As(f.Token(Role.View));
        async Task<long> Add(string name, bool fav = false)
        {
            var r = await ctl.PostAsJsonAsync("/api/v1/radio", new { name, url = "https://" + name.Replace(" ", "").ToLowerInvariant() + ".example/stream", favorite = fav });
            r.EnsureSuccessStatusCode();
            return (await r.Json()).GetProperty("id").GetInt64();
        }
        var zebra = await Add("Zebra FM");
        var alpha = await Add("Alpha FM", fav: true);
        var mid = await Add("Mid FM");
        Assert.Equal(new[] { "Alpha FM", "Mid FM", "Zebra FM" }, await Names(view));  // with no custom order: favorites first, then A–Z
        Assert.Empty(await Saved(view));

        Assert.Equal(HttpStatusCode.Forbidden, (await view.PutAsync("/api/v1/radio/order", Body(new { order = new[] { zebra } }))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await ctl.PutAsync("/api/v1/radio/order", Body(new { order = "nope" }))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await ctl.PutAsync("/api/v1/radio/order", Body(new { order = new[] { 0 } }))).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await ctl.PutAsync("/api/v1/radio/order", Body(new { order = new long[] { zebra, mid, alpha, 99999 } }))).StatusCode);   // unknown ids are dropped
        Assert.Equal(new[] { zebra, mid, alpha }, await Saved(view));
        Assert.Equal(new[] { "Zebra FM", "Mid FM", "Alpha FM" }, await Names(view));
        Assert.Equal(await Names(ctl), await Names(admin));

        var extra = await Add("Bonus FM");
        Assert.Equal(new[] { "Zebra FM", "Mid FM", "Alpha FM", "Bonus FM" }, await Names(view));  // a newly saved station is added at the end

        await f.Server.DisposeAsync(); f.Http.Dispose();
        f.Server = await WavWizServer.StartAsync(f.Cfg); f.Base = f.Server.HttpUrl; f.Http = new HttpClient(new HttpClientHandler { UseCookies = false }) { BaseAddress = new Uri(f.Base) };
        var after = f.As(f.Token(Role.View));
        Assert.Equal(new[] { "Zebra FM", "Mid FM", "Alpha FM", "Bonus FM" }, await Names(after));
        Assert.Equal(new[] { zebra, mid, alpha }, await Saved(after));  // the saved list is the one that was put (the new station is only appended on read)

        Assert.Equal(HttpStatusCode.OK, (await f.As(f.Token(Role.Control)).PutAsync("/api/v1/radio/order", Body(new { order = Array.Empty<long>() }))).StatusCode);
        Assert.Empty(await Saved(f.As(f.Token(Role.View))));
        Assert.Equal(new[] { "Alpha FM", "Bonus FM", "Mid FM", "Zebra FM" }, await Names(f.As(f.Token(Role.View))));  // clearing the list restores favorites first, then A–Z
    }
}
