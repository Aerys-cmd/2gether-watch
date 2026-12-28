using System.Net;
using Microsoft.Extensions.Options;

/// <summary>
/// The site's public address for canonical, og, hreflang and sitemap URLs. Behind
/// Cloudflare -> cloudflared -> Traefik the app sees plain http, so request-derived URLs
/// came out as http:// (sitemap, og:url). Set <c>Site__PublicUrl</c> to pin it; when unset,
/// any non-local host is assumed to be served over https.
/// </summary>
public sealed class SiteOptions
{
    public const string SectionName = "Site";
    public string? PublicUrl { get; set; }

    /// <summary>
    /// Other host names this site answers on (an old domain, <c>www</c>), comma separated. Page visits
    /// there go to the same path on <see cref="PublicUrl"/>. Nothing is redirected when unset.
    /// </summary>
    public string? RedirectHosts { get; set; }
}

public static class SiteUrl
{
    public static string PublicBaseUrl(this HttpRequest request)
    {
        var configured = request.HttpContext.RequestServices.GetService<IOptions<SiteOptions>>()?.Value.PublicUrl;
        if (!string.IsNullOrWhiteSpace(configured))
            return configured.TrimEnd('/');

        var host = request.Host.Host;
        var local = host is "localhost" || host.EndsWith(".localhost", StringComparison.OrdinalIgnoreCase) ||
                    (IPAddress.TryParse(host, out var ip) && (IPAddress.IsLoopback(ip) || IsPrivate(ip)));
        return $"{(local ? request.Scheme : "https")}://{request.Host}";
    }

    private static bool IsPrivate(IPAddress ip)
    {
        var b = ip.GetAddressBytes();
        return b.Length == 4 && (b[0] == 10 || (b[0] == 172 && b[1] is >= 16 and <= 31) || (b[0] == 192 && b[1] == 168));
    }
}
