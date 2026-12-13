using _2gether_watch.Localization;
using _2gether_watch.Rooms;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;

namespace _2gether_watch.Pages;

/// <summary>Hosts the Svelte room app (ClientApp), and the invite link's preview card.</summary>
public class RoomModel(RoomPreview previews) : PageModel
{
    public string RoomId { get; set; } = string.Empty;
    public string BaseUrl { get; private set; } = string.Empty;
    public SiteLanguage Lang { get; private set; } = SiteLanguage.En;
    public RoomShareText Share { get; private set; } = RoomShareText.For(SiteLanguage.En);
    public string ShareTitle { get; private set; } = string.Empty;
    public string ShareImage { get; private set; } = string.Empty;
    /// <summary>True when the image is the video's own thumbnail (its size is unknown).</summary>
    public bool VideoImage { get; private set; }

    public async Task<IActionResult> OnGetAsync(string? id, string? l, long? at, int? tz)
    {
        if (string.IsNullOrWhiteSpace(id) || !RoomValidation.RoomIdPattern().IsMatch(id))
            return RedirectToPage("/Index");

        RoomId = id;
        BaseUrl = Request.PublicBaseUrl();
        Lang = SiteLanguage.Find(l);
        Share = RoomShareText.For(Lang);

        // Only link-preview bots wait for a title lookup; people get the room right away.
        var bot = RoomPreview.PreviewBot().IsMatch(Request.Headers.UserAgent.ToString());
        var preview = await previews.ForRoomAsync(id, wait: bot);
        var when = PlannedStart(at, tz, Lang);
        ShareTitle = when is null ? Share.TitleFor(preview?.Title) : Share.TitleFor(preview?.Title, when);
        VideoImage = preview?.Image is not null;
        ShareImage = preview?.Image ?? $"{BaseUrl}/img/home/og-room.jpg";
        return Page();
    }

    /// <summary>
    /// A planned watch party's start (the invite link's <c>?at=</c> unix seconds), in the inviter's
    /// time zone (<c>tz</c> = their JS getTimezoneOffset) and language: "Fri 18 Dec 21:00".
    /// Null when absent, far off, or long past.
    /// </summary>
    public static string? PlannedStart(long? at, int? tz, SiteLanguage lang, DateTimeOffset? now = null)
    {
        if (at is not long secs || tz is not int offset || Math.Abs(offset) > 14 * 60) return null;
        var start = DateTimeOffset.FromUnixTimeSeconds(Math.Clamp(secs, 0, 253402300799));
        var n = now ?? DateTimeOffset.UtcNow;
        if (start < n.AddHours(-6) || start > n.AddDays(60)) return null;
        var local = start.ToOffset(TimeSpan.FromMinutes(-offset));
        return local.ToString("ddd d MMM HH:mm", System.Globalization.CultureInfo.GetCultureInfo(lang.Locale));
    }
}
