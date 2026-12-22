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
        // "room-state:" ends a join. Wait for it before the next step, or what the server still sends
        // about one peer can land in the middle of the next one's welcome.
        await a.ReadRoomStateAsync(cts.Token);
        var (_, b, bTask) = Connect(mgr);
        await Join(b, "mem", cts.Token);
        await b.ReadRoomStateAsync(cts.Token);
        a.SendToServer($$"""{"type":"sync","action":"load","url":"{{Yt}}","time":0,"playing":false,"rev":1,"rid":"a"}""");
        a.SendToServer("""{"type":"sync","action":"seek","time":42,"rev":2,"rid":"a"}""");
        // The server remembers a message before relaying it, so once b has the seek both are in.
        while (!(await b.ReadFromServerAsync(cts.Token)).Contains("\"seek\"")) { }

        a.Disconnect(); b.Disconnect();
        await Task.WhenAll(aTask, bTask);

        var (_, c, cTask) = Connect(mgr);
        await Join(c, "mem", cts.Token);
        var recalled = JsonDocument.Parse(await c.ReadFromServerAsync(cts.Token)).RootElement;
        Assert.Equal("server", recalled.GetProperty("from").GetString());
        Assert.Equal(Yt, recalled.GetProperty("url").GetString());
        Assert.Equal(42, recalled.GetProperty("time").GetDouble());
        await c.ReadRoomStateAsync(cts.Token);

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

public class RoomMemorySubtitleTests
{
    private const string Yt = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";

    private sealed class ManualTime : TimeProvider
    {
        public DateTimeOffset Now = new(2026, 12, 16, 12, 0, 0, TimeSpan.Zero);
        public override DateTimeOffset GetUtcNow() => Now;
    }

    private static void Observe(RoomMemory m, string json, string room = "r1")
    {
        using var doc = JsonDocument.Parse(json);
        m.Observe(room, doc.RootElement);
    }

    private static string Part(int rev, string rid, int part, int parts, string text = "Merhaba", string url = Yt, string extra = "") =>
        $$"""{"type":"subs","rev":{{rev}},"rid":"{{rid}}","live":true,"url":"{{url}}","name":"film.srt","by":"Ayşe","part":{{part}},"parts":{{parts}},"cues":[[1000,2000,"{{text}}"]]{{extra}}}""";

    private static List<JsonElement> Subs(RoomMemory m, string room = "r1") =>
        m.Recall(room).Select(s => JsonDocument.Parse(s).RootElement).Where(e => e.GetProperty("type").GetString() == "subs").ToList();

    [Fact]
    public void KeepsAWholeTrack_AndHandsItBackAsServerRelays_WithoutTheLiveFlag()
    {
        var m = new RoomMemory(new ManualTime());
        Observe(m, $$"""{"type":"sync","action":"load","url":"{{Yt}}","time":0,"playing":false,"rev":1,"rid":"a"}""");
        Observe(m, Part(1, "a", 1, 2, "İkinci"));
        Assert.Empty(Subs(m)); // half a track is no use
        Observe(m, Part(1, "a", 0, 2, "Birinci"));

        var subs = Subs(m);
        Assert.Equal(2, subs.Count);
        Assert.All(subs, s =>
        {
            Assert.Equal("server", s.GetProperty("from").GetString());
            Assert.False(s.TryGetProperty("live", out _));
            Assert.Equal(1, s.GetProperty("rev").GetInt64());
        });
        Assert.Equal("Birinci", subs[0].GetProperty("cues")[0][2].GetString());
        Assert.Equal("İkinci", subs[1].GetProperty("cues")[0][2].GetString());
        Assert.Equal("Ayşe", subs[0].GetProperty("by").GetString());
    }

    [Fact]
    public void ReplaysTheLatestTimingFix_ForTheKeptTrackOnly()
    {
        var m = new RoomMemory(new ManualTime());
        Observe(m, Part(3, "a", 0, 1));
        Observe(m, """{"type":"subs","rev":3,"rid":"a","shift":true,"offset":1.5,"orev":2,"orid":"b"}""");
        Observe(m, """{"type":"subs","rev":3,"rid":"a","shift":true,"offset":0.5,"orev":1,"orid":"b"}"""); // older fix
        Observe(m, """{"type":"subs","rev":2,"rid":"a","shift":true,"offset":9,"orev":5,"orid":"b"}""");   // other track

        var subs = Subs(m);
        Assert.Equal(2, subs.Count);
        var shift = subs[1];
        Assert.True(shift.GetProperty("shift").GetBoolean());
        Assert.Equal(1.5, shift.GetProperty("offset").GetDouble());
        Assert.Equal(2, shift.GetProperty("orev").GetInt64());
    }

    [Fact]
    public void ANewerTrackReplacesTheOld_AndOlderPartsAreIgnored()
    {
        var m = new RoomMemory(new ManualTime());
        Observe(m, Part(1, "a", 0, 1, "Eski"));
        Observe(m, """{"type":"subs","rev":1,"rid":"a","shift":true,"offset":2,"orev":1,"orid":"a"}""");
        Observe(m, Part(2, "b", 0, 1, "Yeni"));
        Observe(m, Part(1, "z", 0, 1, "Geç kalan"));

        var subs = Subs(m);
        Assert.Single(subs); // the old timing fix went with the old track
        Assert.Equal("Yeni", subs[0].GetProperty("cues")[0][2].GetString());
    }

    [Fact]
    public void ANewcomersCatchUpCopy_DoesNotDoubleTheTrack()
    {
        var m = new RoomMemory(new ManualTime());
        Observe(m, Part(1, "a", 0, 1));
        var before = m.SubtitleBytes;
        Observe(m, Part(1, "a", 0, 1, extra: ""","to":"peer-2" """.TrimEnd()));
        Assert.Single(Subs(m));
        Assert.Equal(before, m.SubtitleBytes);
    }

    [Fact]
    public void RemovingSubtitles_ForgetsThem()
    {
        var m = new RoomMemory(new ManualTime());
        Observe(m, Part(1, "a", 0, 1));
        Assert.True(m.SubtitleBytes > 0);
        Observe(m, """{"type":"subs","rev":2,"rid":"a","clear":true}""");
        Assert.Empty(Subs(m));
        Assert.Equal(0, m.SubtitleBytes);
    }

    [Fact]
    public void DoesNotKeepSubtitles_ForAFileFromSomeonesDevice()
    {
        var m = new RoomMemory(new ManualTime());
        Observe(m, Part(1, "a", 0, 1, url: "local:abc12345?by=c1&d=60&n=film.mp4"));
        Assert.Empty(Subs(m));
        Assert.Equal(0, m.SubtitleBytes);
    }

    [Fact]
    public void DropsATrackTooBigToKeep()
    {
        var m = new RoomMemory(new ManualTime());
        var big = new string('a', 40_000);
        var parts = RoomMemory.MaxSubtitleBytes / 40_000 + 2;
        for (var i = 0; i < parts; i++) Observe(m, Part(1, "a", i, parts, big));
        Assert.Empty(Subs(m));
        Assert.Equal(0, m.SubtitleBytes);
    }

    [Fact]
    public void OverTheOverallBudget_TheLeastRecentlyUsedRoomLosesItsSubtitlesFirst()
    {
        var t = new ManualTime();
        var m = new RoomMemory(t, maxTotalSubtitleBytes: 2_500);
        var text = new string('x', 900);
        Observe(m, Part(1, "a", 0, 1, text), "old");
        t.Now += TimeSpan.FromMinutes(1);
        Observe(m, Part(1, "a", 0, 1, text), "mid");
        t.Now += TimeSpan.FromMinutes(1);
        Observe(m, Part(1, "a", 0, 1, text), "new");

        Assert.Empty(Subs(m, "old"));
        Assert.Single(Subs(m, "mid"));
        Assert.Single(Subs(m, "new"));
        Assert.True(m.SubtitleBytes <= 2_500);
    }

    [Fact]
    public void ForgetsSubtitlesWithTheRoom_AfterTheTtl()
    {
        var t = new ManualTime();
        var m = new RoomMemory(t);
        Observe(m, Part(1, "a", 0, 1));
        t.Now += RoomMemory.Ttl + TimeSpan.FromMinutes(1);
        Assert.Empty(Subs(m));
        Assert.Equal(0, m.SubtitleBytes);
    }
}
