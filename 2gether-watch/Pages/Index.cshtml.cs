using _2gether_watch.Localization;
using Microsoft.AspNetCore.Mvc.RazorPages;

namespace _2gether_watch.Pages;

public class IndexModel : PageModel
{
    public string BaseUrl { get; set; } = string.Empty;
    public SiteLanguage Lang { get; private set; } = SiteLanguage.En;
    public HomeText T { get; private set; } = HomeText.En;

    public void OnGet(string? lang)
    {
        Lang = SiteLanguage.Find(lang);
        T = HomeText.For(Lang);
        // Absolute URLs for canonical, hreflang and social meta tags.
        BaseUrl = HttpContext.Request.PublicBaseUrl();
    }

    /// <summary>Absolute homepage URL in a language ("https://host/" or "https://host/tr").</summary>
    public string HomeUrl(SiteLanguage l) => BaseUrl + l.HomePath;
}
