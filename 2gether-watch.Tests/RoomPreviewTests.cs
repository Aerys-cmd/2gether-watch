using System.Net;
using System.Text.Json;
using _2gether_watch.Localization;
using _2gether_watch.Rooms;
using Microsoft.Extensions.Logging.Abstractions;

namespace _2gether_watch.Tests;

public class RoomPreviewTests
{
    private sealed class Handler(Func<HttpRequestMessage, HttpResponseMessage> respond) : HttpMessageHandler
    {
        public readonly List<string> Seen = [];
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Seen.Add(request.RequestUri!.ToString());
            return Task.FromResult(respond(request));
        }
    }

    private sealed class Factory(HttpMessageHandler h) : IHttpClientFactory
    {
        public HttpClient CreateClient(string name) => new(h, disposeHandler: false);
    }

    private static RoomMemory MemoryWith(string room, string url)
    {
        var m = new RoomMemory(TimeProvider.System);
        using var doc = JsonDocument.Parse(JsonSerializer.Serialize(new { type = "sync", action = "load", url, time = 0, playing = true, rev = 1, rid = "a" }));
        m.Observe(room, doc.RootElement);
        return m;
    }

    private static RoomPreview Create(RoomMemory m, Handler h) =>
        new(new Factory(h), m, TimeProvider.System, NullLogger<RoomPreview>.Instance);

    [Theory]
    [InlineData("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10", "dQw4w9WgXcQ")]
    [InlineData("https://youtu.be/dQw4w9WgXcQ", "dQw4w9WgXcQ")]
    [InlineData("https://m.youtube.com/shorts/dQw4w9WgXcQ", "dQw4w9WgXcQ")]
    [InlineData("https://www.youtube.com/watch?v=bad", null)]
    [InlineData("https://example.com/watch?v=dQw4w9WgXcQ", null)]
    public void Finds_youtube_ids(string url, string? id) => Assert.Equal(id, RoomPreview.YouTubeId(url));

    [Theory]
    [InlineData("https://vimeo.com/76979871", "https://vimeo.com/api/oembed.json")]
    [InlineData("https://soundcloud.com/a/b", "https://soundcloud.com/oembed")]
    [InlineData("https://www.youtube.com/watch?v=dQw4w9WgXcQ", "https://www.youtube.com/oembed")]
    [InlineData("https://cdn.example.com/movie.mp4", null)]
    [InlineData("http://vimeo.com/76979871", null)]
    public void Asks_only_known_oembed_endpoints(string url, string? endpoint) =>
        Assert.Equal(endpoint, RoomPreview.OEmbedEndpoint(url));

    [Fact]
    public async Task Bot_gets_title_and_youtube_thumbnail_and_lookup_is_cached()
    {
        const string url = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
        var h = new Handler(_ => new HttpResponseMessage(HttpStatusCode.OK)
        {
            Content = new StringContent("""{"title":"Big Buck Bunny","thumbnail_url":"https://i.ytimg.com/vi/dQw4w9WgXcQ/hq.jpg"}"""),
        });
        var p = Create(MemoryWith("r", url), h);

        var first = await p.ForRoomAsync("r", wait: true);
        var again = await p.ForRoomAsync("r", wait: false);

        Assert.Equal(new VideoPreview("Big Buck Bunny", "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg"), first);
        Assert.Equal(first, again);
        Assert.Single(h.Seen);
        Assert.StartsWith("https://www.youtube.com/oembed?format=json&url=https%3A%2F%2Fwww.youtube.com", h.Seen[0]);
    }

    [Fact]
    public async Task Failed_lookup_falls_back_and_empty_room_has_no_preview()
    {
        var h = new Handler(_ => new HttpResponseMessage(HttpStatusCode.NotFound));
        var p = Create(MemoryWith("r", "https://vimeo.com/76979871"), h);

        Assert.Equal(new VideoPreview(null, null), await p.ForRoomAsync("r", wait: true));
        Assert.Null(await p.ForRoomAsync("empty", wait: true));
    }

    [Fact]
    public async Task People_never_wait_for_a_lookup()
    {
        var h = new Handler(_ => throw new InvalidOperationException("must not be awaited"));
        var p = Create(MemoryWith("r", "https://cdn.example.com/movie.mp4"), h);
        // Direct files need no lookup at all: the answer is ready at once.
        Assert.Equal(new VideoPreview(null, null), await p.ForRoomAsync("r", wait: false));
        Assert.Empty(h.Seen);
    }

    [Fact]
    public void Share_text_exists_for_every_site_language()
    {
        foreach (var lang in SiteLanguage.All)
        {
            var text = RoomShareText.For(lang);
            Assert.Contains("{0}", text.TitleWithVideo);
            Assert.Contains("X", text.TitleFor("X"));
            Assert.Equal(text.Title, text.TitleFor(null));
        }
        Assert.Equal(SiteLanguage.All.Select(l => l.Code).Order(), RoomShareText.Codes.Order());
    }
}
