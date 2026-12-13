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

    public async Task<IActionResult> OnGetAsync(string? id, string? l)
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
        ShareTitle = Share.TitleFor(preview?.Title);
        VideoImage = preview?.Image is not null;
        ShareImage = preview?.Image ?? $"{BaseUrl}/img/home/og-room.jpg";
        return Page();
    }
}
