using System.Net;
using System.Net.Sockets;
using System.Text;

namespace _2gether_watch.Subtitles;

/// <summary>
/// Downloads a subtitle file for the room when its host doesn't allow the browser to read it
/// (no CORS, or http on our https page). Guarded so it can't be used to reach our own network
/// or as a general proxy: http/https on ports 80/443 only, every connection (redirects too)
/// goes only to public IP addresses, 10 s, 2 MB, and the answer must look like subtitles.
/// </summary>
public sealed class SubtitleFetcher(HttpClient http, ILogger<SubtitleFetcher> logger)
{
    public const string HttpClientName = "subtitles";
    /// <summary>Same cap as the room app's file picker (<c>MAX_SUBTITLE_BYTES</c>).</summary>
    public const int MaxBytes = 2_000_000;
    public static readonly TimeSpan Timeout = TimeSpan.FromSeconds(10);

    public enum Status { Ok, BadUrl, TooBig, NotSubtitles, Failed }
    public sealed record Result(Status Status, byte[]? Bytes = null);

    /// <summary>An absolute http(s) URL on a default port with a host name or a public IP, no user:password.</summary>
    public static bool TryParseUrl(string? raw, out Uri url)
    {
        url = null!;
        if (string.IsNullOrWhiteSpace(raw) || raw.Length > 2048 || !Uri.TryCreate(raw.Trim(), UriKind.Absolute, out var u)) return false;
        if (u.Scheme is not ("http" or "https") || !u.IsDefaultPort || !string.IsNullOrEmpty(u.UserInfo) || u.Host.Length == 0) return false;
        if (IPAddress.TryParse(u.DnsSafeHost, out var ip) && !IsPublic(ip)) return false;
        url = u;
        return true;
    }

    /// <summary>False for loopback, private, link-local, CGNAT, multicast, documentation and other special ranges.</summary>
    public static bool IsPublic(IPAddress ip)
    {
        if (ip.IsIPv4MappedToIPv6) ip = ip.MapToIPv4();
        if (ip.AddressFamily == AddressFamily.InterNetwork)
        {
            var b = ip.GetAddressBytes();
            return !(b[0] == 0 || b[0] == 10 || b[0] == 127 || b[0] >= 224
                || (b[0] == 100 && b[1] >= 64 && b[1] < 128)     // CGNAT 100.64/10
                || (b[0] == 169 && b[1] == 254)                  // link-local (cloud metadata)
                || (b[0] == 172 && b[1] >= 16 && b[1] < 32)
                || (b[0] == 192 && b[1] == 168)
                || (b[0] == 192 && b[1] == 0 && (b[2] == 0 || b[2] == 2))
                || (b[0] == 198 && (b[1] == 18 || b[1] == 19))   // benchmarking
                || (b[0] == 198 && b[1] == 51 && b[2] == 100)
                || (b[0] == 203 && b[1] == 0 && b[2] == 113));
        }
        if (ip.AddressFamily == AddressFamily.InterNetworkV6)
        {
            if (IPAddress.IsLoopback(ip) || ip.Equals(IPAddress.IPv6None) || ip.IsIPv6LinkLocal || ip.IsIPv6SiteLocal
                || ip.IsIPv6Multicast || ip.IsIPv6UniqueLocal || ip.IsIPv6Teredo || ip.IsIPv6DocumentationPrefix()) return false;
            var b = ip.GetAddressBytes();
            if (b[0] == 0x00 && b[1] == 0x64 && b[2] == 0xff && b[3] == 0x9b) return false; // NAT64 can reach IPv4 inside
            if (b[0] == 0x20 && b[1] == 0x02) return false;                                 // 6to4, same
            return (b[0] & 0xe0) == 0x20; // only global unicast 2000::/3
        }
        return false;
    }

    /// <summary>
    /// The handler for <see cref="HttpClientName"/>: resolves the host itself and connects only
    /// to a public address on 80/443, so a DNS name or redirect pointing inside is refused.
    /// </summary>
    public static SocketsHttpHandler CreateHandler() => new()
    {
        AllowAutoRedirect = true,
        MaxAutomaticRedirections = 3,
        UseCookies = false,
        UseProxy = false,
        AutomaticDecompression = DecompressionMethods.All,
        ConnectTimeout = TimeSpan.FromSeconds(5),
        ConnectCallback = async (ctx, ct) =>
        {
            var port = ctx.DnsEndPoint.Port;
            if (port is not (80 or 443)) throw new HttpRequestException("port not allowed");
            var addresses = await PublicAddressesAsync(ctx.DnsEndPoint.Host, ct);
            if (addresses.Length == 0) throw new HttpRequestException("no public address");
            var socket = new Socket(SocketType.Stream, ProtocolType.Tcp) { NoDelay = true };
            try
            {
                await socket.ConnectAsync(addresses, port, ct);
                return new NetworkStream(socket, ownsSocket: true);
            }
            catch
            {
                socket.Dispose();
                throw;
            }
        },
    };

    /// <summary>The host's addresses, or none at all if any of them is not public (a name that mixes is suspect).</summary>
    public static async Task<IPAddress[]> PublicAddressesAsync(string host, CancellationToken ct)
    {
        var all = IPAddress.TryParse(host, out var literal) ? [literal] : await Dns.GetHostAddressesAsync(host, ct);
        return all.Length > 0 && all.All(IsPublic) ? all : [];
    }

    /// <summary>True when the start of the file has a cue time line (SRT/VTT "-->") or an ASS event line.</summary>
    public static bool LooksLikeSubtitles(ReadOnlySpan<byte> bytes)
    {
        var head = bytes[..Math.Min(bytes.Length, 64 * 1024)];
        string text;
        if (head.Length >= 2 && head[0] == 0xff && head[1] == 0xfe) text = Encoding.Unicode.GetString(head);
        else if (head.Length >= 2 && head[0] == 0xfe && head[1] == 0xff) text = Encoding.BigEndianUnicode.GetString(head);
        else text = Encoding.Latin1.GetString(head); // every byte maps; the markers are ASCII
        return text.Contains("-->", StringComparison.Ordinal) || text.Contains("Dialogue:", StringComparison.Ordinal);
    }

    public async Task<Result> FetchAsync(string? raw, CancellationToken ct)
    {
        if (!TryParseUrl(raw, out var url)) return new(Status.BadUrl);
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        cts.CancelAfter(Timeout);
        try
        {
            using var req = new HttpRequestMessage(HttpMethod.Get, url);
            req.Headers.Accept.ParseAdd("text/plain, text/vtt, application/x-subrip, */*;q=0.5");
            using var res = await http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, cts.Token);
            if (!res.IsSuccessStatusCode) return new(Status.Failed);
            if (res.Content.Headers.ContentLength > MaxBytes) return new(Status.TooBig);
            await using var body = await res.Content.ReadAsStreamAsync(cts.Token);
            var buffer = new MemoryStream();
            var chunk = new byte[16 * 1024];
            int n;
            while ((n = await body.ReadAsync(chunk, cts.Token)) > 0)
            {
                if (buffer.Length + n > MaxBytes) return new(Status.TooBig);
                buffer.Write(chunk, 0, n);
            }
            var bytes = buffer.ToArray();
            return LooksLikeSubtitles(bytes) ? new(Status.Ok, bytes) : new(Status.NotSubtitles);
        }
        catch (Exception e) when (e is HttpRequestException or OperationCanceledException or IOException)
        {
            if (ct.IsCancellationRequested) throw;
            logger.LogInformation("Subtitle download failed: {Error}", e.GetType().Name);
            return new(Status.Failed);
        }
    }
}

internal static class IPAddressExtensions
{
    /// <summary>2001:db8::/32, the IPv6 documentation range.</summary>
    public static bool IsIPv6DocumentationPrefix(this IPAddress ip)
    {
        var b = ip.GetAddressBytes();
        return b[0] == 0x20 && b[1] == 0x01 && b[2] == 0x0d && b[3] == 0xb8;
    }
}
