using System.Collections.Concurrent;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace _2gether_watch.Rooms;

/// <summary>What a shared room link shows in WhatsApp, Telegram, Discord…: the video's title and picture.</summary>
public sealed record VideoPreview(string? Title, string? Image);

/// <summary>
/// Builds the invite link's preview from the room's current video (<see cref="RoomMemory"/>).
/// Titles and thumbnails come from the video sites' public oEmbed endpoints (YouTube, Vimeo,
/// SoundCloud) and are cached; only those fixed endpoints are ever called, with the video URL as
/// a query parameter. Link-preview bots wait for the lookup (a few seconds at most); people
/// opening the room never do, they get whatever is cached.
/// </summary>
public sealed partial class RoomPreview(IHttpClientFactory httpFactory, RoomMemory memory, TimeProvider time, ILogger<RoomPreview> log)
{
    public const string HttpClientName = "oembed";
    private static readonly TimeSpan CacheFor = TimeSpan.FromHours(12);
    private const int MaxCached = 2000;
    private const int MaxTitle = 200;

    private readonly ConcurrentDictionary<string, (Task<VideoPreview> Task, DateTimeOffset At)> _cache = new();

    /// <summary>The preview for the room's current video; null when it has none or the lookup isn't ready.</summary>
    public async Task<VideoPreview?> ForRoomAsync(string roomId, bool wait)
    {
        var url = memory.CurrentUrl(roomId);
        if (url is null) return null;
        var task = Lookup(url);
        if (task.IsCompleted) return await task;
        if (!wait) return null;
        // Bots give up after a few seconds; answer with what we have rather than nothing.
        var done = await Task.WhenAny(task, Task.Delay(TimeSpan.FromSeconds(3), time));
        return done == task ? await task : Fallback(url);
    }

    private Task<VideoPreview> Lookup(string url)
    {
        var now = time.GetUtcNow();
        if (_cache.TryGetValue(url, out var hit) && now - hit.At < CacheFor) return hit.Task;
        if (_cache.Count >= MaxCached) _cache.Clear(); // crude bound: a burst of new rooms just refetches
        var task = Fetch(url);
        _cache[url] = (task, now);
        return task;
    }

    private async Task<VideoPreview> Fetch(string url)
    {
        var fallback = Fallback(url);
        var endpoint = OEmbedEndpoint(url);
        if (endpoint is null) return fallback;
        try
        {
            var http = httpFactory.CreateClient(HttpClientName);
            using var res = await http.GetAsync($"{endpoint}?format=json&url={Uri.EscapeDataString(url)}");
            if (!res.IsSuccessStatusCode) return fallback;
            using var doc = await JsonDocument.ParseAsync(await res.Content.ReadAsStreamAsync());
            var title = Str(doc.RootElement, "title");
            var thumb = Str(doc.RootElement, "thumbnail_url");
            return new VideoPreview(
                title is { Length: > 0 } ? (title.Length > MaxTitle ? title[..MaxTitle] : title) : null,
                fallback.Image ?? (IsHttps(thumb) ? thumb : null));
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or JsonException)
        {
            log.LogDebug("oEmbed lookup failed: {Message}", ex.Message);
            return fallback;
        }
    }

    /// <summary>What we know without asking anyone: a YouTube video's thumbnail address.</summary>
    public static VideoPreview Fallback(string url) =>
        new(null, YouTubeId(url) is { } id ? $"https://i.ytimg.com/vi/{id}/hqdefault.jpg" : null);

    public static string? OEmbedEndpoint(string url)
    {
        if (!Uri.TryCreate(url, UriKind.Absolute, out var u) || u.Scheme != Uri.UriSchemeHttps) return null;
        var host = u.Host.ToLowerInvariant();
        if (host.StartsWith("www.")) host = host[4..];
        if (host.StartsWith("m.")) host = host[2..];
        return host switch
        {
            "youtube.com" or "youtu.be" or "music.youtube.com" => "https://www.youtube.com/oembed",
            "vimeo.com" or "player.vimeo.com" => "https://vimeo.com/api/oembed.json",
            "soundcloud.com" => "https://soundcloud.com/oembed",
            _ => null,
        };
    }

    public static string? YouTubeId(string url)
    {
        if (!Uri.TryCreate(url, UriKind.Absolute, out var u)) return null;
        var host = u.Host.ToLowerInvariant();
        string? id = null;
        if (host == "youtu.be") id = u.AbsolutePath.Trim('/').Split('/')[0];
        else if (host.EndsWith("youtube.com") || host.EndsWith("youtube-nocookie.com"))
        {
            var parts = u.AbsolutePath.Trim('/').Split('/');
            if (parts[0] == "watch")
                id = System.Web.HttpUtility.ParseQueryString(u.Query).Get("v");
            else if (parts.Length > 1 && parts[0] is "shorts" or "embed" or "live" or "v")
                id = parts[1];
        }
        return id is not null && YouTubeIdPattern().IsMatch(id) ? id : null;
    }

    private static bool IsHttps(string? s) =>
        s is not null && Uri.TryCreate(s, UriKind.Absolute, out var u) && u.Scheme == Uri.UriSchemeHttps;

    private static string? Str(JsonElement e, string name) =>
        e.ValueKind == JsonValueKind.Object && e.TryGetProperty(name, out var p) && p.ValueKind == JsonValueKind.String
            ? p.GetString()?.Trim() : null;

    [GeneratedRegex("^[A-Za-z0-9_-]{11}$")]
    private static partial Regex YouTubeIdPattern();

    /// <summary>Link-preview fetchers (chat apps, social sites, search engines), by User-Agent.</summary>
    [GeneratedRegex(@"facebookexternalhit|facebot|whatsapp|twitterbot|telegrambot|discordbot|slackbot|linkedinbot|skypeuripreview|iframely|embedly|redditbot|applebot|googlebot|bingbot|pinterest|vkshare|viber|signal|snapchat|mastodon|bluesky|preview", RegexOptions.IgnoreCase)]
    public static partial Regex PreviewBot();
}
