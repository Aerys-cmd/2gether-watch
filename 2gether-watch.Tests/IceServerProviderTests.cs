using System.Net;
using System.Text;
using _2gether_watch.Turn;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

namespace _2gether_watch.Tests;

public class IceServerProviderTests
{
    private const string CloudflareBody = """
        {"iceServers":[
          {"urls":["stun:stun.cloudflare.com:3478","stun:stun.cloudflare.com:53"]},
          {"urls":["turn:turn.cloudflare.com:3478?transport=udp","turn:turn.cloudflare.com:53?transport=udp","turns:turn.cloudflare.com:5349?transport=tcp"],
           "username":"u1","credential":"p1"}
        ]}
        """;

    private sealed class StubHandler(Func<HttpRequestMessage, HttpResponseMessage> respond) : HttpMessageHandler
    {
        public int Calls;
        public HttpRequestMessage? Last;
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Calls++;
            Last = request;
            return Task.FromResult(respond(request));
        }
    }

    private sealed class ManualTime : TimeProvider
    {
        public DateTimeOffset Now = new(2026, 12, 10, 0, 0, 0, TimeSpan.Zero);
        public override DateTimeOffset GetUtcNow() => Now;
    }

    private static (IceServerProvider, StubHandler, ManualTime) Create(
        TurnOptions options, Func<HttpRequestMessage, HttpResponseMessage>? respond = null, TurnServerOptions? own = null)
    {
        var handler = new StubHandler(respond ?? (_ => new HttpResponseMessage(HttpStatusCode.Created)
        {
            Content = new StringContent(CloudflareBody, Encoding.UTF8, "application/json"),
        }));
        var time = new ManualTime();
        var provider = new IceServerProvider(new HttpClient(handler), Options.Create(options),
            Options.Create(own ?? new TurnServerOptions()), time,
            NullLogger<IceServerProvider>.Instance);
        return (provider, handler, time);
    }

    private static TurnOptions Configured => new() { KeyId = "key", ApiToken = "secret", TtlSeconds = 3600 };

    [Fact]
    public async Task Unconfigured_ReturnsStunOnly_WithoutCallingCloudflare()
    {
        var (provider, handler, _) = Create(new TurnOptions());
        var servers = await provider.GetAsync(CancellationToken.None);
        Assert.Same(IceServerProvider.StunOnly, servers);
        Assert.Equal(0, handler.Calls);
    }

    [Fact]
    public async Task Configured_MintsWithBearerToken_AndDropsPort53()
    {
        var (provider, handler, _) = Create(Configured);
        var servers = await provider.GetAsync(CancellationToken.None);

        Assert.Equal("Bearer", handler.Last!.Headers.Authorization!.Scheme);
        Assert.Equal("secret", handler.Last.Headers.Authorization.Parameter);
        Assert.EndsWith("/v1/turn/keys/key/credentials/generate-ice-servers", handler.Last.RequestUri!.ToString());

        Assert.Equal(2, servers.Count);
        Assert.Equal(["stun:stun.cloudflare.com:3478"], servers[0].Urls);
        Assert.Equal(["turn:turn.cloudflare.com:3478?transport=udp", "turns:turn.cloudflare.com:5349?transport=tcp"], servers[1].Urls);
        Assert.Equal("u1", servers[1].Username);
        Assert.Equal("p1", servers[1].Credential);
    }

    [Fact]
    public async Task ReusesCredentials_ForHalfTheirLifetime()
    {
        var (provider, handler, time) = Create(Configured);
        await provider.GetAsync(CancellationToken.None);
        time.Now = time.Now.AddMinutes(29);
        await provider.GetAsync(CancellationToken.None);
        Assert.Equal(1, handler.Calls);

        time.Now = time.Now.AddMinutes(2);
        await provider.GetAsync(CancellationToken.None);
        Assert.Equal(2, handler.Calls);
    }

    [Fact]
    public async Task CloudflareError_FallsBackToStunOnly()
    {
        var (provider, _, _) = Create(Configured, _ => new HttpResponseMessage(HttpStatusCode.Unauthorized));
        Assert.Same(IceServerProvider.StunOnly, await provider.GetAsync(CancellationToken.None));
    }

    [Fact]
    public async Task NetworkFailure_FallsBackToStunOnly()
    {
        var (provider, _, _) = Create(Configured, _ => throw new HttpRequestException("down"));
        Assert.Same(IceServerProvider.StunOnly, await provider.GetAsync(CancellationToken.None));
    }

    private static TurnServerOptions Own => new()
    {
        Urls = "turn:turn.example.com:3478?transport=udp, turn:turn.example.com:443?transport=tcp,typo.example.com",
        Secret = "north",
        TtlSeconds = 3600,
    };

    [Fact]
    public async Task OwnServer_SignsTimeLimitedCredentials_AndWinsOverCloudflare()
    {
        var (provider, handler, time) = Create(Configured, own: Own);
        var servers = await provider.GetAsync(CancellationToken.None);

        Assert.Equal(0, handler.Calls);
        Assert.Equal(IceServerProvider.StunOnly[0], servers[0]);
        var turn = servers[^1];
        Assert.Equal(["turn:turn.example.com:3478?transport=udp", "turn:turn.example.com:443?transport=tcp"], turn.Urls);
        Assert.StartsWith($"{time.Now.ToUnixTimeSeconds() + 3600}:", turn.Username);
        var expected = Convert.ToBase64String(System.Security.Cryptography.HMACSHA1.HashData(
            "north"u8, Encoding.UTF8.GetBytes(turn.Username!)));
        Assert.Equal(expected, turn.Credential);
    }

    [Fact]
    public async Task OwnServer_GivesEachCallerTheirOwnUsername()
    {
        var (provider, _, _) = Create(new TurnOptions(), own: Own);
        var a = await provider.GetAsync(CancellationToken.None);
        var b = await provider.GetAsync(CancellationToken.None);
        Assert.NotEqual(a[^1].Username, b[^1].Username);
    }

    [Theory]
    [InlineData(null, "north")]
    [InlineData("turn:turn.example.com:3478", "")]
    [InlineData("turn.example.com", "north")]
    public async Task OwnServer_HalfConfigured_IsIgnored(string? urls, string secret)
    {
        var (provider, _, _) = Create(new TurnOptions(), own: new TurnServerOptions { Urls = urls, Secret = secret });
        Assert.Same(IceServerProvider.StunOnly, await provider.GetAsync(CancellationToken.None));
    }
}
