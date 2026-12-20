namespace _2gether_watch.Blog;

/// <summary>
/// A blog post loaded from a Markdown file with front-matter. <see cref="Keyword"/>
/// is the primary SEO keyword this post targets — used for content-planning notes,
/// never rendered.
/// </summary>
public sealed record BlogPost(
    string Slug,
    string Title,
    string Description,
    string Keyword,
    DateOnly Date,
    bool Published,
    string Body)
{
    /// <summary>The body as written (Markdown, no front-matter). Feeds llms-full.txt.</summary>
    public string Markdown { get; init; } = "";

    /// <summary>"en" (Content/blog) or "tr" (Content/blog/tr).</summary>
    public string Lang { get; init; } = "en";

    /// <summary>Last real content change; sitemap lastmod and dateModified. Defaults to <see cref="Date"/>.</summary>
    public DateOnly Updated { get; init; }

    /// <summary>Grouping on the index and for related posts, e.g. "guide", "compare", "self-host".</summary>
    public string Category { get; init; } = "guide";

    /// <summary>Optional social/hero image path (site-relative). Falls back to the site's room screenshot.</summary>
    public string? Image { get; init; }

    /// <summary>Slug of the same post in the other language, for hreflang.</summary>
    public string? Translation { get; init; }

    public int ReadingMinutes { get; init; } = 1;

    /// <summary>The post's H2s, for the table of contents (id, text).</summary>
    public IReadOnlyList<(string Id, string Text)> Headings { get; init; } = [];

    /// <summary>Q&amp;A pairs from a "## FAQ" / "## SSS" section (H3 = question), for FAQPage structured data.</summary>
    public IReadOnlyList<(string Question, string Answer)> Faq { get; init; } = [];

    public bool IsLive(DateOnly today) => Published && Date <= today;

    /// <summary>Site-relative URL of the post.</summary>
    public string Path => Lang == "en" ? $"/blog/{Slug}" : $"/{Lang}/blog/{Slug}";
}
