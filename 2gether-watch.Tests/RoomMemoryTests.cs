using System.Text.Json;
using _2gether_watch.Rooms;
using Microsoft.Extensions.Logging.Abstractions;

namespace _2gether_watch.Tests;

public class RoomMemoryTests
{
    private const string Yt = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";

    private sealed class ManualTime : TimeProvider
    {
        public DateTimeOffset Now = new(2026, 12, 11, 12, 0, 0, TimeSpan.Zero);
        public override DateTimeOffset GetUtcNow() => Now;
    }

    private static (RoomMemory, ManualTime) Create()
    {
        var t = new ManualTime();
        return (new RoomMemory(t), t);
    }

    private static void Observe(RoomMemory m, string json, string room = "r1")
    {
        using var doc = JsonDocument.Parse(json);
        m.Observe(room, doc.RootElement);
    }

    private static JsonElement Recalled(RoomMemory m, string type, string room = "r1") =>
        m.Recall(room).Select(s => JsonDocument.Parse(s).RootElement).Single(e => e.GetProperty("type").GetString() == type);

    [Fact]
    public void RemembersTheVideo_AndHandsItBackPaused_WhereItWouldHaveBeen()
    {
        var (m, t) = Create();
        Observe(m, $$"""{"type":"sync","action":"load","url":"{{Yt}}","time":0,"playing":false,"rev":1,"rid":"a"}""");
        Observe(m, """{"type":"sync","action":"play","time":10,"rev":2,"rid":"a"}""");
        t.Now += TimeSpan.FromSeconds(30);
        m.RoomEmptied("r1");
        t.Now += TimeSpan.FromHours(2);

        var sync = Recalled(m, "sync");
        Assert.Equal("server", sync.GetProperty("from").GetString());
        Assert.Equal("load", sync.GetProperty("action").GetString());
        Assert.Equal(Yt, sync.GetProperty("url").GetString());
        Assert.Equal(40, sync.GetProperty("time").GetDouble(), 1);
        Assert.False(sync.GetProperty("playing").GetBoolean());
        Assert.Equal(2, sync.GetProperty("rev").GetInt64());
        Assert.True(sync.GetProperty("resumed").GetBoolean());
    }

    [Fact]
    public void ForgetsTheVideo_WhenSomeonePlaysALocalFile()
    {
        var (m, _) = Create();
        Observe(m, $$"""{"type":"sync","action":"load","url":"{{Yt}}","time":0,"playing":false,"rev":1,"rid":"a"}""");
        Observe(m, """{"type":"sync","action":"load","url":"local:abc12345?by=c1&d=60&n=holiday.mp4","time":0,"playing":false,"rev":2,"rid":"a"}""");
        Observe(m, """{"type":"sync","action":"play","time":10,"rev":3,"rid":"a"}""");
        m.RoomEmptied("r1");

        var recalled = m.Recall("r1").Select(s => JsonDocument.Parse(s).RootElement).ToList();
        Assert.DoesNotContain(recalled, e => e.GetProperty("type").GetString() == "sync");
        Assert.DoesNotContain("holiday", m.History("r1"));
        Assert.Contains("youtube", m.History("r1"));
    }

    [Fact]
    public void FollowsHeartbeats_PauseAndSeek()
    {
        var (m, _) = Create();
        Observe(m, $$"""{"type":"sync","action":"tick","url":"{{Yt}}","time":55,"playing":true,"rev":3,"rid":"a"}""");
        Observe(m, """{"type":"sync","action":"seek","time":120,"rev":4,"rid":"b"}""");
        Observe(m, """{"type":"sync","action":"pause","time":121,"rev":5,"rid":"b"}""");
        m.RoomEmptied("r1");
        var sync = Recalled(m, "sync");
        Assert.Equal(121, sync.GetProperty("time").GetDouble());
        Assert.Equal(5, sync.GetProperty("rev").GetInt64());
    }

    [Fact]
    public void IgnoresStaleActions_LikeTheClientsDo()
    {
        var (m, _) = Create();
        Observe(m, $$"""{"type":"sync","action":"load","url":"{{Yt}}","time":0,"rev":5,"rid":"m"}""");
        Observe(m, """{"type":"sync","action":"seek","time":99,"rev":4,"rid":"z"}""");
        Observe(m, """{"type":"sync","action":"seek","time":98,"rev":5,"rid":"a"}""");
        Assert.Equal(0, Recalled(m, "sync").GetProperty("time").GetDouble());
    }

    [Fact]
    public void RemembersTheQueue()
    {
        var (m, _) = Create();
        Observe(m, $$"""{"type":"queue","items":[{"id":"q1","url":"{{Yt}}"}],"rev":1,"rid":"a"}""");
        var q = Recalled(m, "queue");
        Assert.Equal("q1", q.GetProperty("items")[0].GetProperty("id").GetString());
    }

    [Theory]
    [InlineData("""{"type":"chat","text":"hi"}""")]
    [InlineData("""{"type":"sync","action":"play","time":3}""")] // nothing loaded yet
    [InlineData("""{"type":"hello","name":"x"}""")]
    [InlineData("""{"type":"sync","action":"load"}""")]
    public void IgnoresEverythingElse(string json)
    {
        var (m, _) = Create();
        Observe(m, json);
        Assert.Empty(m.Recall("r1"));
    }

    [Fact]
    public void ForgetsAfterADay()
    {
        var (m, t) = Create();
        Observe(m, $$"""{"type":"sync","action":"load","url":"{{Yt}}","time":0}""");
        t.Now += RoomMemory.Ttl + TimeSpan.FromMinutes(1);
        Assert.Empty(m.Recall("r1"));
        Assert.Equal(0, m.Count);
    }

    [Fact]
    public void KeepsABoundedNumberOfRooms()
    {
        var (m, t) = Create();
        for (var i = 0; i <= RoomMemory.MaxRooms; i++)
        {
            t.Now += TimeSpan.FromSeconds(1);
            Observe(m, $$"""{"type":"sync","action":"load","url":"{{Yt}}","time":0}""", $"room{i}");
        }
        Assert.Equal(RoomMemory.MaxRooms, m.Count);
        Assert.Empty(m.Recall("room0"));
        Assert.NotEmpty(m.Recall($"room{RoomMemory.MaxRooms}"));
    }

    [Fact]
    public void KeepsWhatTheRoomWatched_MostRecentFirst_EachOnce()
    {
        var (m, t) = Create();
        Assert.Null(m.History("r1"));
        const string vimeo = "https://vimeo.com/76979871";
        Observe(m, $$"""{"type":"sync","action":"load","url":"{{Yt}}","time":0,"playing":false,"rev":1,"rid":"a"}""");
        Observe(m, $$"""{"type":"sync","action":"tick","url":"{{Yt}}","time":9,"playing":true,"rev":1,"rid":"a"}""");
        t.Now += TimeSpan.FromMinutes(5);
        Observe(m, $$"""{"type":"sync","action":"load","url":"{{vimeo}}","time":0,"playing":true,"rev":2,"rid":"a"}""");
        Observe(m, $$"""{"type":"sync","action":"load","url":"{{Yt}}","time":0,"playing":true,"rev":3,"rid":"b"}""");

        var h = JsonDocument.Parse(m.History("r1")!).RootElement;
        Assert.Equal("server", h.GetProperty("from").GetString());
        var items = h.GetProperty("items").EnumerateArray().Select(i => i.GetProperty("url").GetString()).ToArray();
        Assert.Equal([Yt, vimeo], items);
        Assert.Equal(t.Now.ToUnixTimeMilliseconds(), h.GetProperty("items")[0].GetProperty("at").GetInt64());

        for (var i = 0; i < RoomMemory.MaxHistory + 5; i++)
            Observe(m, $$"""{"type":"sync","action":"load","url":"https://example.com/{{i}}.mp4","time":0,"playing":true,"rev":{{10 + i}},"rid":"a"}""");
        Assert.Equal(RoomMemory.MaxHistory, JsonDocument.Parse(m.History("r1")!).RootElement.GetProperty("items").GetArrayLength());

        t.Now += TimeSpan.FromDays(2);
        Assert.Null(m.History("r1"));
    }

    [Fact]
    public async Task FirstPersonBackInAnEmptyRoom_GetsWhatItWasWatching()
    {
        var mgr = new RoomManager(NullLogger<RoomManager>.Instance, Create().Item1);
        var cts = new CancellationTokenSource(TimeSpan.FromSeconds(5));

        var (_, a, aTask) = Connect(mgr);
        await Join(a, "mem", cts.Token);
        a.SendToServer($$"""{"type":"sync","action":"load","url":"{{Yt}}","time":0,"playing":false,"rev":1,"rid":"a"}""");
        a.SendToServer("""{"type":"sync","action":"seek","time":42,"rev":2,"rid":"a"}""");
        // Wait until the server has processed both (a second peer sees the relays).
        var (_, b, bTask) = Connect(mgr);
        await Join(b, "mem", cts.Token);
        b.SendToServer("""{"type":"chat","text":"ping"}""");
        while (!(await a.ReadFromServerAsync(cts.Token)).Contains("ping")) { }

        a.Disconnect(); b.Disconnect();
        await Task.WhenAll(aTask, bTask);

        var (_, c, cTask) = Connect(mgr);
        await Join(c, "mem", cts.Token);
        var recalled = JsonDocument.Parse(await c.ReadFromServerAsync(cts.Token)).RootElement;
        Assert.Equal("server", recalled.GetProperty("from").GetString());
        Assert.Equal(Yt, recalled.GetProperty("url").GetString());
        Assert.Equal(42, recalled.GetProperty("time").GetDouble());

        // Someone joining a room that still has people gets it from them, not from the server.
        var (_, d, dTask) = Connect(mgr);
        d.SendToServer("join:mem");
        Assert.StartsWith("self:", await d.ReadFromServerAsync(cts.Token));
        Assert.StartsWith("peers:", await d.ReadFromServerAsync(cts.Token));
        // ...except the list of what the room watched, which everyone gets.
        var history = JsonDocument.Parse(await d.ReadFromServerAsync(cts.Token)).RootElement;
        Assert.Equal("history", history.GetProperty("type").GetString());
        Assert.Equal(Yt, history.GetProperty("items")[0].GetProperty("url").GetString());
        c.SendToServer("""{"type":"chat","text":"after"}""");
        Assert.Contains("after", await d.ReadFromServerAsync(cts.Token));

        c.Disconnect(); d.Disconnect();
        await Task.WhenAll(cTask, dTask);
    }


    private static (FakeWebSocket server, FakeWebSocket client, Task task) Connect(RoomManager mgr)
    {
        var (server, client) = FakeWebSocket.CreatePair();
        return (server, client, mgr.HandleConnectionAsync(server));
    }

    private static async Task Join(FakeWebSocket client, string room, CancellationToken ct)
    {
        client.SendToServer($"join:{room}");
        Assert.StartsWith("self:", await client.ReadFromServerAsync(ct));
        Assert.StartsWith("peers:", await client.ReadFromServerAsync(ct));
    }
}
