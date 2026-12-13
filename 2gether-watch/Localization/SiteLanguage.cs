namespace _2gether_watch.Localization;

/// <summary>
/// A language the site speaks. English lives at the root; every other language has its own
/// path prefix (<c>/tr</c>, <c>/es</c>…) so each version can be indexed and linked with hreflang.
/// Keep the codes in step with <c>ClientApp/src/lib/i18n</c> (room UI).
/// </summary>
public sealed record SiteLanguage(string Code, string Name, string HrefLang, string Locale)
{
    /// <summary>Homepage path: "/" for English, "/tr" for Turkish, …</summary>
    public string HomePath => Code == "en" ? "/" : $"/{Code}";

    /// <summary>Blog in this language; the blog only exists in English and Turkish so far.</summary>
    public string BlogPath => Code == "tr" ? "/tr/blog" : "/blog";

    public string OgLocale => Locale.Replace('-', '_');

    public static readonly SiteLanguage En = new("en", "English", "en", "en-US");

    public static readonly IReadOnlyList<SiteLanguage> All =
    [
        En,
        new("tr", "Türkçe", "tr", "tr-TR"),
        new("es", "Español", "es", "es-ES"),
        new("pt", "Português", "pt", "pt-BR"),
        new("de", "Deutsch", "de", "de-DE"),
        new("fr", "Français", "fr", "fr-FR"),
    ];

    /// <summary>Route constraint for the non-English homepage paths.</summary>
    public const string PathPattern = "^(tr|es|pt|de|fr)$";

    public static SiteLanguage Find(string? code) =>
        All.FirstOrDefault(l => string.Equals(l.Code, code, StringComparison.OrdinalIgnoreCase)) ?? En;
}
