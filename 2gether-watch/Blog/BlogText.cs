using System.Globalization;

namespace _2gether_watch.Blog;

/// <summary>UI strings for the blog pages, per language ("en" / "tr").</summary>
public sealed class BlogText
{
    public required string Lang { get; init; }
    public required string Locale { get; init; }
    public required string BlogPath { get; init; }
    public required string IndexTitle { get; init; }
    public required string IndexDescription { get; init; }
    public required string IndexHeading { get; init; }
    public required string IndexLede { get; init; }
    public required string All { get; init; }
    public required string Latest { get; init; }
    public required string MinRead { get; init; }
    public required string Updated { get; init; }
    public required string OnThisPage { get; init; }
    public required string Related { get; init; }
    public required string CtaTitle { get; init; }
    public required string CtaText { get; init; }
    public required string CtaField { get; init; }
    public required string CtaButton { get; init; }
    public required string CtaFine { get; init; }
    public required string BadLink { get; init; }
    public required string StartRoom { get; init; }
    public required string OtherLanguage { get; init; }
    public required string ReadIn { get; init; }
    public required string NoPosts { get; init; }
    public required string ScheduledNote { get; init; }
    public required IReadOnlyDictionary<string, string> Categories { get; init; }

    public CultureInfo Culture => CultureInfo.GetCultureInfo(Locale);
    public string FormatDate(DateOnly d) => d.ToString(Lang == "tr" ? "d MMMM yyyy" : "MMMM d, yyyy", Culture);
    public string Category(string key) => Categories.GetValueOrDefault(key, key);

    public static BlogText For(string lang) => lang == "tr" ? Tr : En;

    /// <summary>"tr" when the request path is under /tr/, else "en".</summary>
    public static string LangFromPath(PathString path) =>
        path.StartsWithSegments("/tr", StringComparison.OrdinalIgnoreCase) ? "tr" : "en";

    public static readonly BlogText En = new()
    {
        Lang = "en",
        Locale = "en-US",
        BlogPath = "/blog",
        IndexTitle = "Watch Party Guides & Comparisons — 2gether Watch Blog",
        IndexDescription = "How to watch YouTube, movies and streams together online, compared honestly: watch party apps, no-sign-up options, self-hosting and long-distance movie nights.",
        IndexHeading = "Guides for watching together",
        IndexLede = "Short, honest answers on watching videos with friends who aren't in the same room.",
        All = "All",
        Latest = "Latest",
        MinRead = "min read",
        Updated = "Updated",
        OnThisPage = "On this page",
        Related = "Keep reading",
        CtaTitle = "Try it while you read",
        CtaText = "Start a room, send the link, press play. No sign-up, nothing to install.",
        CtaField = "Video link (optional)",
        CtaButton = "Start a room",
        CtaFine = "Free · no account · up to 10 people",
        BadLink = "That doesn't look like a video link. Paste a link, or leave it empty.",
        StartRoom = "Start a room",
        OtherLanguage = "Türkçe",
        ReadIn = "Bu yazıyı Türkçe oku",
        NoPosts = "No posts yet. Check back soon.",
        ScheduledNote = "Scheduled post: not listed and not indexed until",
        Categories = new Dictionary<string, string>
        {
            ["guide"] = "Guides",
            ["compare"] = "Comparisons",
            ["self-host"] = "Self-hosting",
        },
    };

    public static readonly BlogText Tr = new()
    {
        Lang = "tr",
        Locale = "tr-TR",
        BlogPath = "/tr/blog",
        IndexTitle = "Birlikte İzleme Rehberleri — 2gether Watch Blog",
        IndexDescription = "Arkadaşlarla online birlikte film, dizi ve YouTube izlemenin yolları: ücretsiz, üyeliksiz watch party araçları, uzak mesafe film geceleri ve dahası.",
        IndexHeading = "Birlikte izlemek için rehberler",
        IndexLede = "Aynı odada olmadığınız arkadaşlarınızla video izlemek üzerine kısa ve dürüst cevaplar.",
        All = "Tümü",
        Latest = "En yeni",
        MinRead = "dk okuma",
        Updated = "Güncellendi",
        OnThisPage = "Bu sayfada",
        Related = "Okumaya devam et",
        CtaTitle = "Okurken dene",
        CtaText = "Bir oda aç, linki gönder, oynat. Üyelik yok, kurulum yok.",
        CtaField = "Video linki (isteğe bağlı)",
        CtaButton = "Oda aç",
        CtaFine = "Ücretsiz · hesap yok · 10 kişiye kadar",
        BadLink = "Bu bir video linkine benzemiyor. Bir link yapıştır ya da boş bırak.",
        StartRoom = "Oda aç",
        OtherLanguage = "English",
        ReadIn = "Read this post in English",
        NoPosts = "Henüz yazı yok. Yakında burada.",
        ScheduledNote = "Zamanlanmış yazı: şu tarihe kadar listede yok ve indekslenmiyor:",
        Categories = new Dictionary<string, string>
        {
            ["guide"] = "Rehberler",
            ["compare"] = "Karşılaştırmalar",
            ["self-host"] = "Kendi sunucunda",
        },
    };
}
