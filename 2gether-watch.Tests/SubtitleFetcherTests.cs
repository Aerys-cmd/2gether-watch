using System.Net;
using System.Text;
using _2gether_watch.Subtitles;
using Microsoft.Extensions.Logging.Abstractions;

namespace _2gether_watch.Tests;

public class SubtitleFetcherTests
{
    private const string Srt = "1\r\n00:00:01,000 --> 00:00:02,000\r\nMerhaba\r\n";

    private sealed class StubHandler(Func<HttpRequestMessage, HttpResponseMessage> respond) : HttpMessageHandler
    {
        public int Calls;
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Calls++;
            return Task.FromResult(respond(request));
        }
    }

    private static (SubtitleFetcher, StubHandler) Create(Func<HttpRequestMessage, HttpResponseMessage> respond)
    {
        var handler = new StubHandler(respond);
        return (new SubtitleFetcher(new HttpClient(handler), NullLogger<SubtitleFetcher>.Instance), handler);
    }

    private static HttpResponseMessage Ok(byte[] body) => new(HttpStatusCode.OK) { Content = new ByteArrayContent(body) };

    [Theory]
    [InlineData("https://example.com/film.srt")]
    [InlineData("http://example.com/a/b.vtt?x=1")]
    [InlineData("https://8.8.8.8/film.srt")]
    [InlineData("  https://example.com/film.srt  ")]
    public void TryParseUrl_AcceptsPublicHttpLinks(string raw) => Assert.True(SubtitleFetcher.TryParseUrl(raw, out _));

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("film.srt")]
    [InlineData("ftp://example.com/film.srt")]
    [InlineData("file:///etc/passwd")]
    [InlineData("https://example.com:8443/film.srt")]
    [InlineData("http://example.com:22/film.srt")]
    [InlineData("https://user:pw@example.com/film.srt")]
    [InlineData("http://127.0.0.1/film.srt")]
    [InlineData("http://10.0.0.5/film.srt")]
    [InlineData("http://169.254.169.254/latest/meta-data")]
    [InlineData("http://[::1]/film.srt")]
    [InlineData("http://[fd00::1]/film.srt")]
    [InlineData("http://[::ffff:192.168.1.1]/film.srt")]
    public void TryParseUrl_RefusesEverythingElse(string? raw) => Assert.False(SubtitleFetcher.TryParseUrl(raw, out _));

    [Theory]
    [InlineData("8.8.8.8", true)]
    [InlineData("1.1.1.1", true)]
    [InlineData("2606:4700:4700::1111", true)]
    [InlineData("0.0.0.0", false)]
    [InlineData("127.0.0.1", false)]
    [InlineData("10.1.2.3", false)]
    [InlineData("100.64.0.1", false)]
    [InlineData("169.254.169.254", false)]
    [InlineData("172.16.0.1", false)]
    [InlineData("172.31.255.255", false)]
    [InlineData("172.32.0.1", true)]
    [InlineData("192.168.0.1", false)]
    [InlineData("224.0.0.1", false)]
    [InlineData("255.255.255.255", false)]
    [InlineData("::1", false)]
    [InlineData("::", false)]
    [InlineData("fe80::1", false)]
    [InlineData("fc00::1", false)]
    [InlineData("::ffff:10.0.0.1", false)]
    [InlineData("64:ff9b::a00:1", false)]
    [InlineData("2002:a00:1::", false)]
    [InlineData("2001:db8::1", false)]
    public void IsPublic(string ip, bool expected) => Assert.Equal(expected, SubtitleFetcher.IsPublic(IPAddress.Parse(ip)));

    [Fact]
    public async Task PublicAddresses_NoneForLocalhost()
    {
        Assert.Empty(await SubtitleFetcher.PublicAddressesAsync("localhost", CancellationToken.None));
        Assert.Empty(await SubtitleFetcher.PublicAddressesAsync("127.0.0.1", CancellationToken.None));
    }

    [Fact]
    public async Task GuardedHandler_RefusesToConnectToLocalhost()
    {
        // A listener on loopback: a plain client would reach it; the guarded one must not.
        var listener = new System.Net.Sockets.TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        try
        {
            using var client = new HttpClient(SubtitleFetcher.CreateHandler());
            var port = ((IPEndPoint)listener.LocalEndpoint).Port;
            await Assert.ThrowsAsync<HttpRequestException>(() => client.GetAsync($"http://localhost:{port}/x.srt"));
            await Assert.ThrowsAsync<HttpRequestException>(() => client.GetAsync("http://localhost/x.srt"));
            Assert.False(listener.Pending());
        }
        finally { listener.Stop(); }
    }

    [Theory]
    [InlineData(Srt, true)]
    [InlineData("WEBVTT\n\n00:01.000 --> 00:02.000\nHi\n", true)]
    [InlineData("[Script Info]\n[Events]\nDialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,Hi\n", true)]
    [InlineData("<!doctype html><html><body>Download subtitles</body></html>", false)]
    [InlineData("", false)]
    public void LooksLikeSubtitles(string text, bool expected) =>
        Assert.Equal(expected, SubtitleFetcher.LooksLikeSubtitles(Encoding.UTF8.GetBytes(text)));

    [Fact]
    public void LooksLikeSubtitles_Utf16() =>
        Assert.True(SubtitleFetcher.LooksLikeSubtitles([0xff, 0xfe, .. Encoding.Unicode.GetBytes(Srt)]));

    [Fact]
    public async Task Fetch_ReturnsTheBytes()
    {
        var bytes = Encoding.GetEncoding("latin1").GetBytes(Srt + "Ýyi geceler\r\n");
        var (fetcher, _) = Create(_ => Ok(bytes));
        var result = await fetcher.FetchAsync("https://example.com/film.srt", CancellationToken.None);
        Assert.Equal(SubtitleFetcher.Status.Ok, result.Status);
        Assert.Equal(bytes, result.Bytes);
    }

    [Fact]
    public async Task Fetch_BadUrlNeverLeaves()
    {
        var (fetcher, handler) = Create(_ => Ok(Encoding.UTF8.GetBytes(Srt)));
        Assert.Equal(SubtitleFetcher.Status.BadUrl, (await fetcher.FetchAsync("http://192.168.1.1/a.srt", CancellationToken.None)).Status);
        Assert.Equal(0, handler.Calls);
    }

    [Fact]
    public async Task Fetch_TooBig_ByHeaderOrByBody()
    {
        var big = new byte[SubtitleFetcher.MaxBytes + 1];
        var (fetcher, _) = Create(_ => Ok(big));
        Assert.Equal(SubtitleFetcher.Status.TooBig, (await fetcher.FetchAsync("https://example.com/a.srt", CancellationToken.None)).Status);

        // No Content-Length (streamed): stops reading at the cap.
        var (streamed, _) = Create(_ => new HttpResponseMessage(HttpStatusCode.OK) { Content = new StreamContent(new UnseekableStream(big)) });
        Assert.Equal(SubtitleFetcher.Status.TooBig, (await streamed.FetchAsync("https://example.com/a.srt", CancellationToken.None)).Status);
    }

    [Fact]
    public async Task Fetch_HtmlPageIsNotSubtitles()
    {
        var (fetcher, _) = Create(_ => Ok(Encoding.UTF8.GetBytes("<html>nope</html>")));
        Assert.Equal(SubtitleFetcher.Status.NotSubtitles, (await fetcher.FetchAsync("https://example.com/a.srt", CancellationToken.None)).Status);
    }

    [Fact]
    public async Task Fetch_UpstreamErrorOrNetworkFailure()
    {
        var (notFound, _) = Create(_ => new HttpResponseMessage(HttpStatusCode.NotFound));
        Assert.Equal(SubtitleFetcher.Status.Failed, (await notFound.FetchAsync("https://example.com/a.srt", CancellationToken.None)).Status);
        var (broken, _) = Create(_ => throw new HttpRequestException("no public address"));
        Assert.Equal(SubtitleFetcher.Status.Failed, (await broken.FetchAsync("https://example.com/a.srt", CancellationToken.None)).Status);
    }

    private sealed class UnseekableStream(byte[] data) : MemoryStream(data)
    {
        public override bool CanSeek => false;
        public override long Length => throw new NotSupportedException();
    }
}
