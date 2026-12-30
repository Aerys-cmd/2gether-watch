using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.Extensions.Options;

namespace _2gether_watch.Turn;

/// <summary>An RTCIceServer as the browser expects it.</summary>
public sealed record IceServer(
    [property: JsonPropertyName("urls")] string[] Urls,
    [property: JsonPropertyName("username"), JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Username = null,
    [property: JsonPropertyName("credential"), JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Credential = null);

/// <summary>
/// Hands out ICE servers for RTCPeerConnection. With our own TURN server configured it signs
/// time-limited credentials for it locally, new ones for every caller, so the server's
/// per-user quota counts one person. Otherwise, with a Cloudflare TURN key configured it
/// mints short-lived TURN credentials server-side (the key secret never reaches the
/// browser) and reuses them for half their lifetime, so a busy evening costs a handful
/// of Cloudflare API calls rather than one per join. Any failure falls back to STUN only:
/// a room that works for most people beats a room that does not load.
/// </summary>
public sealed partial class IceServerProvider
{
    public static readonly IReadOnlyList<IceServer> StunOnly =
    [
        new(["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"]),
    ];

    private readonly HttpClient _http;
    private readonly TurnOptions _options;
    private readonly TurnServerOptions _own;
    private readonly TimeProvider _time;
    private readonly ILogger<IceServerProvider> _logger;
    private readonly SemaphoreSlim _refreshLock = new(1, 1);

    private IReadOnlyList<IceServer>? _cached;
    private DateTimeOffset _refreshAfter;

    public IceServerProvider(HttpClient http, IOptions<TurnOptions> options,
        IOptions<TurnServerOptions> own, TimeProvider time,
        ILogger<IceServerProvider> logger)
    {
        _http = http;
        _options = options.Value;
        _own = own.Value;
        _time = time;
        _logger = logger;
    }

    public async Task<IReadOnlyList<IceServer>> GetAsync(CancellationToken ct)
    {
        if (_own.Enabled) return SignOwn();
        if (!_options.Enabled) return StunOnly;
        if (_cached is { } fresh && _time.GetUtcNow() < _refreshAfter) return fresh;

        await _refreshLock.WaitAsync(ct);
        try
        {
            if (_cached is { } again && _time.GetUtcNow() < _refreshAfter) return again;

            var minted = await MintAsync(ct);
            if (minted is null) return _cached ?? StunOnly;

            _cached = minted;
            _refreshAfter = _time.GetUtcNow().AddSeconds(_options.TtlSeconds / 2.0);
            return minted;
        }
        finally
        {
            _refreshLock.Release();
        }
    }

    /// <summary>
    /// coturn's use-auth-secret scheme (the "TURN REST API"): the username starts with the expiry
    /// as a Unix time, the password is base64(HMAC-SHA1(secret, username)).
    /// </summary>
    private IReadOnlyList<IceServer> SignOwn()
    {
        var expires = _time.GetUtcNow().AddSeconds(_own.TtlSeconds).ToUnixTimeSeconds();
        var username = $"{expires}:{Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(8))}";
        var password = Convert.ToBase64String(
            HMACSHA1.HashData(Encoding.UTF8.GetBytes(_own.Secret!), Encoding.UTF8.GetBytes(username)));
        return [.. StunOnly, new IceServer(_own.UrlList, username, password)];
    }

    private async Task<IReadOnlyList<IceServer>?> MintAsync(CancellationToken ct)
    {
        var url = $"https://rtc.live.cloudflare.com/v1/turn/keys/{Uri.EscapeDataString(_options.KeyId!)}/credentials/generate-ice-servers";
        using var request = new HttpRequestMessage(HttpMethod.Post, url)
        {
            Content = JsonContent.Create(new { ttl = _options.TtlSeconds }),
        };
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _options.ApiToken);

        try
        {
            using var response = await _http.SendAsync(request, ct);
            if (!response.IsSuccessStatusCode)
            {
                _logger.LogWarning("TURN credential request failed with HTTP {Status}", (int)response.StatusCode);
                return null;
            }

            var body = await response.Content.ReadFromJsonAsync<CloudflareResponse>(ct);
            var servers = body?.IceServers?
                .Where(s => s.Urls is { Length: > 0 })
                // Browsers block port 53 and Chrome logs a noisy error for it; drop such URLs.
                .Select(s => s with { Urls = [.. s.Urls.Where(u => !Port53().IsMatch(u))] })
                .Where(s => s.Urls.Length > 0)
                .ToList();

            if (servers is not { Count: > 0 })
            {
                _logger.LogWarning("TURN credential response had no ICE servers");
                return null;
            }

            _logger.LogInformation("Minted TURN credentials valid for {Ttl}s", _options.TtlSeconds);
            return servers;
        }
        catch (Exception ex) when (ex is HttpRequestException or JsonException or TaskCanceledException && !ct.IsCancellationRequested)
        {
            _logger.LogWarning(ex, "TURN credential request failed");
            return null;
        }
    }

    [System.Text.RegularExpressions.GeneratedRegex(@":53(\?|$)")]
    private static partial System.Text.RegularExpressions.Regex Port53();

    private sealed record CloudflareResponse([property: JsonPropertyName("iceServers")] IceServer[]? IceServers);
}
