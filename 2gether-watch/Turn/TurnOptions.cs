namespace _2gether_watch.Turn;

/// <summary>
/// Cloudflare Realtime TURN key. Both values come from the Cloudflare dashboard
/// (Realtime → TURN Server). When unset, the room falls back to public STUN only.
/// Bound from the "CloudflareTurn" section, so in Docker use CloudflareTurn__KeyId
/// and CloudflareTurn__ApiToken.
/// </summary>
public sealed class TurnOptions
{
    public const string SectionName = "CloudflareTurn";

    public string? KeyId { get; set; }
    public string? ApiToken { get; set; }

    /// <summary>Credential lifetime. Must outlast the longest expected watch session.</summary>
    public int TtlSeconds { get; set; } = 86400;

    public bool Enabled => !string.IsNullOrWhiteSpace(KeyId) && !string.IsNullOrWhiteSpace(ApiToken);
}
