using System.Globalization;
using System.Xml.Linq;

using _2gether_watch.Localization;

namespace _2gether_watch.Blog;

/// <summary>sitemap.xml (with hreflang alternates) and per-language RSS feeds.</summary>
public static class BlogFeeds
{
    private static readonly XNamespace Sm = "http://www.sitemaps.org/schemas/sitemap/0.9";
    private static readonly XNamespace Xhtml = "http://www.w3.org/1999/xhtml";

    public static string Sitemap(string baseUrl, BlogService blog)
    {
        var all = blog.GetAllLanguages();
        string? Newest(string lang) => all.Where(p => p.Lang == lang).Select(p => p.Updated).DefaultIfEmpty().Max() is var d && d != default
            ? d.ToString("yyyy-MM-dd") : null;

        XElement[] indexAlts = all.Any(p => p.Lang == "tr")
            ? [Alt("en", $"{baseUrl}/blog"), Alt("tr", $"{baseUrl}/tr/blog")]
            : [];
        // Every homepage language, each listing all the others (hreflang needs the full set on every URL).
        XElement[] homeAlts =
        [
            .. SiteLanguage.All.Select(l => Alt(l.HrefLang, baseUrl + l.HomePath)),
            Alt("x-default", baseUrl + SiteLanguage.En.HomePath),
        ];
        var urls = new List<XElement>();
        urls.AddRange(SiteLanguage.All.Select(l => Url(baseUrl + l.HomePath, Newest("en"), homeAlts)));
        urls.Add(Url($"{baseUrl}/blog", Newest("en"), indexAlts));
        if (indexAlts.Length > 0)
            urls.Add(Url($"{baseUrl}/tr/blog", Newest("tr"), indexAlts));

        foreach (var post in all)
        {
            var alts = new List<XElement>();
            if (blog.GetTranslation(post) is { } other)
            {
                alts.Add(Alt(post.Lang, baseUrl + post.Path));
                alts.Add(Alt(other.Lang, baseUrl + other.Path));
            }
            urls.Add(Url(baseUrl + post.Path, post.Updated.ToString("yyyy-MM-dd"), [.. alts]));
        }

        var doc = new XDocument(new XDeclaration("1.0", "UTF-8", null),
            new XElement(Sm + "urlset", new XAttribute(XNamespace.Xmlns + "xhtml", Xhtml), urls));
        return doc.Declaration + "\n" + doc.Root;
    }

    public static string Rss(string baseUrl, BlogService blog, string lang)
    {
        var tr = lang == "tr";
        var home = tr ? $"{baseUrl}/tr/blog" : $"{baseUrl}/blog";
        var items = blog.GetAll(lang).Take(30).Select(p => new XElement("item",
            new XElement("title", p.Title),
            new XElement("link", baseUrl + p.Path),
            new XElement("guid", new XAttribute("isPermaLink", "true"), baseUrl + p.Path),
            new XElement("description", p.Description),
            new XElement("pubDate", p.Date.ToDateTime(new TimeOnly(9, 0), DateTimeKind.Utc).ToString("r", CultureInfo.InvariantCulture))));

        var doc = new XDocument(new XDeclaration("1.0", "UTF-8", null),
            new XElement("rss", new XAttribute("version", "2.0"),
                new XElement("channel",
                    new XElement("title", tr ? "2gether Watch Blog (Türkçe)" : "2gether Watch Blog"),
                    new XElement("link", home),
                    new XElement("description", tr
                        ? "Arkadaşlarla birlikte video izleme rehberleri."
                        : "Guides on watching videos together online."),
                    new XElement("language", tr ? "tr-TR" : "en-US"),
                    items)));
        return doc.Declaration + "\n" + doc.Root;
    }

    private static XElement Url(string loc, string? lastMod, params XElement[] alts) =>
        new(Sm + "url", new XElement(Sm + "loc", loc), lastMod is null ? null : new XElement(Sm + "lastmod", lastMod), alts);

    private static XElement Alt(string lang, string href) =>
        new(Xhtml + "link", new XAttribute("rel", "alternate"), new XAttribute("hreflang", lang), new XAttribute("href", href));
}
