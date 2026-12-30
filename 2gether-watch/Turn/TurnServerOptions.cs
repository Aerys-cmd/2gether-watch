namespace _2gether_watch.Turn;

/// <summary>
/// Our own TURN server (coturn with use-auth-secret, see deploy/turn/setup.sh). When set it
/// is used instead of Cloudflare. Bound from the "Turn" section, so in Docker use Turn__Urls
/// and Turn__Secret.
/// </summary>
public sealed class TurnServerOptions
{
    public const string SectionName = "Turn";

    /// <summary>Comma-separated, e.g. "turn:turn.example.com:3478?transport=udp,turn:turn.example.com:443?transport=tcp".</summary>
    public string? Urls { get; set; }

    /// <summary>coturn's static-auth-secret. Signs credentials here; never sent to the browser.</summary>
    public string? Secret { get; set; }

    /// <summary>Credential lifetime. Must outlast the longest expected watch session.</summary>
    public int TtlSeconds { get; set; } = 86400;

    /// <summary>Only turn:/turns: entries: one malformed URL makes RTCPeerConnection throw for everyone.</summary>
    public string[] UrlList => (Urls ?? "")
        .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
        .Where(u => u.StartsWith("turn:", StringComparison.Ordinal) || u.StartsWith("turns:", StringComparison.Ordinal))
        .ToArray();

    public bool Enabled => !string.IsNullOrWhiteSpace(Secret) && UrlList.Length > 0;
}
