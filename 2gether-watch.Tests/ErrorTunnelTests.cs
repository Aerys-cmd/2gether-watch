using System.Net;
using System.Text;
using _2gether_watch.Errors;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

namespace _2gether_watch.Tests;

public class ErrorTunnelTests
{
    private const string Dsn = "https://abc123@glitchtip.example.com/7";

    private sealed class StubHandler(HttpStatusCode status = HttpStatusCode.OK) : HttpMessageHandler
    {
        public HttpRequestMessage? Last;
        public string? Body;
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Last = request;
            Body = await request.Content!.ReadAsStringAsync(ct);
            return new HttpResponseMessage(status);
        }
    }

    private static (ErrorTunnel, StubHandler) Create(string? dsn, HttpStatusCode status = HttpStatusCode.OK)
    {
        var handler = new StubHandler(status);
        var tunnel = new ErrorTunnel(new HttpClient(handler), Options.Create(new ErrorReportingOptions { Dsn = dsn }),
            NullLogger<ErrorTunnel>.Instance);
        return (tunnel, handler);
    }

    private static Stream Envelope(string header = """{"event_id":"e1","dsn":"https://public@errors.invalid/1"}""") =>
        new MemoryStream(Encoding.UTF8.GetBytes(header + "\n{\"type\":\"event\"}\n{\"message\":\"boom\"}\n"));

    [Theory]
    [InlineData("https://abc123@glitchtip.example.com/7", "https://glitchtip.example.com/api/7/envelope/?sentry_key=abc123")]
    [InlineData("https://abc123@example.com:8443/errors/12", "https://example.com:8443/errors/api/12/envelope/?sentry_key=abc123")]
    [InlineData("http://k@localhost:9000/3/", "http://localhost:9000/api/3/envelope/?sentry_key=k")]
    public void Dsn_ParsesToEnvelopeUrl(string dsn, string expected)
    {
        Assert.True(SentryDsn.TryParse(dsn, out var parsed));
        Assert.Equal(expected, parsed.EnvelopeUrl.ToString());
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("not a url")]
    [InlineData("https://glitchtip.example.com/7")] // no key
    [InlineData("ftp://k@glitchtip.example.com/7")]
    [InlineData("https://k@glitchtip.example.com/")] // no project
    public void Dsn_RejectsInvalid(string? dsn)
    {
        Assert.False(SentryDsn.TryParse(dsn, out _));
        Assert.False(new ErrorReportingOptions { Dsn = dsn }.Enabled);
    }

    [Fact]
    public async Task Unconfigured_IsDisabled_AndSendsNothing()
    {
        var (tunnel, handler) = Create(null);
        Assert.Equal(ErrorTunnel.Result.Disabled, await tunnel.ForwardAsync(Envelope(), CancellationToken.None));
        Assert.Null(handler.Last);
    }

    [Fact]
    public async Task Forwards_ToTheConfiguredProject_WithTheRealDsnSwappedIn()
    {
        var (tunnel, handler) = Create(Dsn);
        Assert.Equal(ErrorTunnel.Result.Forwarded, await tunnel.ForwardAsync(Envelope(), CancellationToken.None));
        Assert.Equal("https://glitchtip.example.com/api/7/envelope/?sentry_key=abc123", handler.Last!.RequestUri!.ToString());
        Assert.Equal("application/x-sentry-envelope", handler.Last.Content!.Headers.ContentType!.MediaType);
        var lines = handler.Body!.Split('\n');
        Assert.Contains($"\"dsn\":\"{Dsn}\"", lines[0]);
        Assert.Contains("\"event_id\":\"e1\"", lines[0]);
        Assert.DoesNotContain("errors.invalid", handler.Body);
        Assert.Equal("{\"message\":\"boom\"}", lines[2]);
    }

    [Fact]
    public async Task IgnoresWhereTheBrowserAsksToSend()
    {
        // A crafted envelope naming another server must still only reach our own project.
        var (tunnel, handler) = Create(Dsn);
        await tunnel.ForwardAsync(Envelope("""{"dsn":"https://evil@attacker.example/1"}"""), CancellationToken.None);
        Assert.Equal("glitchtip.example.com", handler.Last!.RequestUri!.Host);
        Assert.DoesNotContain("attacker", handler.Body);
    }

    [Theory]
    [InlineData("")]
    [InlineData("no newline at all")]
    [InlineData("[1,2]\n{}")]
    [InlineData("{broken\n{}")]
    public async Task RejectsWhatIsNotAnEnvelope(string body)
    {
        var (tunnel, handler) = Create(Dsn);
        var result = await tunnel.ForwardAsync(new MemoryStream(Encoding.UTF8.GetBytes(body)), CancellationToken.None);
        Assert.Equal(ErrorTunnel.Result.Rejected, result);
        Assert.Null(handler.Last);
    }

    [Fact]
    public async Task RejectsOversizedBodies()
    {
        var (tunnel, handler) = Create(Dsn);
        var big = "{}\n" + new string('x', ErrorTunnel.MaxEnvelopeBytes);
        var result = await tunnel.ForwardAsync(new MemoryStream(Encoding.UTF8.GetBytes(big)), CancellationToken.None);
        Assert.Equal(ErrorTunnel.Result.Rejected, result);
        Assert.Null(handler.Last);
    }

    [Fact]
    public async Task UpstreamFailure_IsReportedNotThrown()
    {
        var (tunnel, _) = Create(Dsn, HttpStatusCode.ServiceUnavailable);
        Assert.Equal(ErrorTunnel.Result.Failed, await tunnel.ForwardAsync(Envelope(), CancellationToken.None));
    }
}
